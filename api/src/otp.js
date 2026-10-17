// One-time codes for password reset, stored in Redis with a TTL.
// Only a SHA-256 hash of the code is stored, never the code itself.
const crypto = require('crypto');
const config = require('./config');
const { redis } = require('./redis');

const codeKey = (email) => `otp:reset:${email}`;
const cooldownKey = (email) => `otp:cooldown:${email}`;
const sha256 = (s) => crypto.createHash('sha256').update(String(s)).digest();

// Returns false if a code was already requested for this address in the last minute.
async function takeCooldown(email) {
  const ok = await redis.set(cooldownKey(email), '1', 'EX', config.otp.cooldownSec, 'NX');
  return ok === 'OK';
}

async function issue(email) {
  const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  await redis
    .multi()
    .del(codeKey(email))
    .hset(codeKey(email), 'hash', sha256(code).toString('hex'), 'attempts', 0)
    .expire(codeKey(email), config.otp.ttlSec)
    .exec();
  return code;
}

// -> { ok: true } | { ok: false, reason: 'expired' | 'invalid' | 'locked', attemptsLeft? }
async function verify(email, code) {
  const key = codeKey(email);
  const stored = await redis.hget(key, 'hash');
  if (!stored) return { ok: false, reason: 'expired' };

  if (crypto.timingSafeEqual(Buffer.from(stored, 'hex'), sha256(code))) {
    await redis.del(key); // single use
    return { ok: true };
  }

  const [[, attempts], [, ttl]] = await redis.multi().hincrby(key, 'attempts', 1).ttl(key).exec();
  if (ttl < 0) {
    // The key expired between the two calls: HINCRBY re-created it without a TTL.
    await redis.del(key);
    return { ok: false, reason: 'expired' };
  }
  const attemptsLeft = config.otp.maxAttempts - attempts;
  if (attemptsLeft <= 0) {
    await redis.del(key);
    return { ok: false, reason: 'locked' };
  }
  return { ok: false, reason: 'invalid', attemptsLeft };
}

module.exports = { takeCooldown, issue, verify };
