const express = require('express');
const config = require('../config');
const db = require('../db');
const { redis } = require('../redis');
const { requireAuth } = require('../auth');
const { createSubmission } = require('../submission-service');
const { HttpError } = require('../util');

const router = express.Router();
const MAX_CODE_BYTES = 64 * 1024;

// Fixed-window rate limit stored in Redis, so the limit is shared by all API replicas.
async function enforceRateLimit(user) {
  if (user.role === 'admin') return;
  const key = `ratelimit:submit:${user.id}:${Math.floor(Date.now() / 60000)}`;
  const count = await redis.incr(key);
  if (count === 1) await redis.expire(key, 60);
  if (count > config.submitRateLimit) {
    throw new HttpError(429, `Too many submissions: max ${config.submitRateLimit} per minute`);
  }
}

router.post('/', requireAuth, async (req, res) => {
  const { problemSlug, language, code } = req.body || {};
  if (!config.languages.includes(language)) throw new HttpError(400, `Language must be one of: ${config.languages.join(', ')}`);
  if (typeof code !== 'string' || code.trim() === '') throw new HttpError(400, 'Code is empty');
  if (Buffer.byteLength(code) > MAX_CODE_BYTES) throw new HttpError(400, 'Code is larger than 64 KB');

  const { rows } = await db.query('SELECT id, slug, title FROM problems WHERE slug = $1', [problemSlug || '']);
  if (rows.length === 0) throw new HttpError(404, 'Problem not found');

  await enforceRateLimit(req.user);
  const submission = await createSubmission({ user: req.user, problem: rows[0], language, code });
  res.status(201).json({ submission });
});

router.get('/', async (req, res) => {
  const limit = Math.min(Number(req.query.limit) || 30, 100);
  const params = [limit];
  const where = [];
  if (req.query.mine === '1') {
    if (!req.user) throw new HttpError(401, 'Please log in first');
    params.push(req.user.id);
    where.push(`s.user_id = $${params.length}`);
  }
  if (req.query.problem) {
    params.push(req.query.problem);
    where.push(`p.slug = $${params.length}`);
  }
  const { rows } = await db.query(
    `SELECT s.id, s.language, s.status, s.score, s.passed, s.total, s.time_ms,
            s.served_by, s.judged_by, s.created_at, s.judged_at,
            u.username, p.slug AS problem_slug, p.title AS problem_title
       FROM submissions s
       JOIN users u ON u.id = s.user_id
       JOIN problems p ON p.id = s.problem_id
      ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
      ORDER BY s.id DESC
      LIMIT $1`,
    params,
  );
  res.json({ submissions: rows });
});

router.get('/:id', async (req, res) => {
  const { rows } = await db.query(
    `SELECT s.*, u.username, p.slug AS problem_slug, p.title AS problem_title
       FROM submissions s
       JOIN users u ON u.id = s.user_id
       JOIN problems p ON p.id = s.problem_id
      WHERE s.id = $1`,
    [Number(req.params.id) || 0],
  );
  if (rows.length === 0) throw new HttpError(404, 'Submission not found');
  const s = rows[0];
  const canSeeCode = req.user && (req.user.id === s.user_id || req.user.role === 'admin');
  if (!canSeeCode) {
    delete s.code;
    delete s.results;
    delete s.compile_output;
  }
  res.json({ submission: s });
});

module.exports = router;
