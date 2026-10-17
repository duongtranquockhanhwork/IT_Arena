const express = require('express');
const bcrypt = require('bcryptjs');
const config = require('../config');
const db = require('../db');
const otp = require('../otp');
const queue = require('../queue');
const { signToken, requireAuth } = require('../auth');
const { HttpError } = require('../util');

const router = express.Router();
const publicUser = (u) => ({ id: u.id, username: u.username, role: u.role });
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function normalizeEmail(value) {
  const email = String(value || '').trim().toLowerCase();
  if (email.length > 254 || !EMAIL_RE.test(email)) throw new HttpError(400, 'Please enter a valid e-mail address');
  return email;
}

function checkPassword(password) {
  if (typeof password !== 'string' || password.length < 6) {
    throw new HttpError(400, 'Password must be at least 6 characters');
  }
}

// Queue an e-mail without making the HTTP request depend on it.
function sendEmail(job) {
  queue.publishEmail(job).catch((err) => console.error('[email] could not queue', job.type, err.message));
}

router.post('/register', async (req, res) => {
  const { username, password } = req.body || {};
  if (!/^[a-zA-Z0-9_]{3,32}$/.test(username || '')) {
    throw new HttpError(400, 'Username must be 3-32 characters: letters, digits or _');
  }
  const email = normalizeEmail(req.body?.email);
  checkPassword(password);

  const taken = await db.query('SELECT username, lower(email) AS email FROM users WHERE username = $1 OR lower(email) = $2', [username, email]);
  if (taken.rows.some((r) => r.username === username)) throw new HttpError(409, 'Username is already taken');
  if (taken.rows.length) throw new HttpError(409, 'This e-mail is already registered');

  const hash = await bcrypt.hash(password, 10);
  const { rows } = await db.query(
    `INSERT INTO users (username, email, password_hash) VALUES ($1, $2, $3)
     ON CONFLICT DO NOTHING RETURNING id, username, role`,
    [username, email, hash],
  );
  if (rows.length === 0) throw new HttpError(409, 'Username or e-mail is already taken');

  sendEmail({ type: 'welcome', to: email, username });
  res.status(201).json({ token: signToken(rows[0]), user: publicUser(rows[0]) });
});

// "login" accepts either the username or the e-mail address.
router.post('/login', async (req, res) => {
  const { username, password } = req.body || {};
  const login = String(username || '').trim();
  const { rows } = await db.query('SELECT * FROM users WHERE username = $1 OR lower(email) = lower($1) LIMIT 1', [login]);
  const user = rows[0];
  if (!user || !(await bcrypt.compare(password || '', user.password_hash))) {
    throw new HttpError(401, 'Wrong username / e-mail or password');
  }
  res.json({ token: signToken(user), user: publicUser(user) });
});

router.get('/me', requireAuth, (req, res) => {
  res.json({ user: publicUser(req.user) });
});

// Step 1 of the reset: always answers the same way, so nobody can find out
// which e-mail addresses have an account.
router.post('/forgot-password', async (req, res) => {
  const email = normalizeEmail(req.body?.email);
  const response = {
    message: 'If an account exists for this e-mail, a 6-digit code is on its way.',
    cooldownSec: config.otp.cooldownSec,
    expiresInSec: config.otp.ttlSec,
  };

  if (!(await otp.takeCooldown(email))) {
    return res.status(429).json({ ...response, error: `Please wait ${config.otp.cooldownSec} seconds before asking for a new code` });
  }
  const { rows } = await db.query('SELECT username FROM users WHERE lower(email) = $1', [email]);
  if (rows.length) {
    const code = await otp.issue(email);
    sendEmail({ type: 'password-reset', to: email, username: rows[0].username, code, expiresInMin: config.otp.ttlSec / 60 });
  }
  res.json(response);
});

// Step 2: code + new password -> password changed, user logged in.
router.post('/reset-password', async (req, res) => {
  const email = normalizeEmail(req.body?.email);
  const code = String(req.body?.code || '').trim();
  if (!/^\d{6}$/.test(code)) throw new HttpError(400, 'The code has 6 digits');
  checkPassword(req.body?.password);

  const check = await otp.verify(email, code);
  if (!check.ok) {
    const messages = {
      expired: 'This code has expired or was already used. Ask for a new one.',
      locked: 'Too many wrong attempts. Ask for a new code.',
      invalid: `Wrong code. ${check.attemptsLeft} attempt${check.attemptsLeft === 1 ? '' : 's'} left.`,
    };
    throw new HttpError(400, messages[check.reason]);
  }

  const hash = await bcrypt.hash(req.body.password, 10);
  const { rows } = await db.query(
    'UPDATE users SET password_hash = $2 WHERE lower(email) = $1 RETURNING id, username, role',
    [email, hash],
  );
  if (rows.length === 0) throw new HttpError(400, 'Account not found');

  sendEmail({ type: 'password-changed', to: email, username: rows[0].username });
  res.json({ message: 'Password changed', token: signToken(rows[0]), user: publicUser(rows[0]) });
});

module.exports = router;
