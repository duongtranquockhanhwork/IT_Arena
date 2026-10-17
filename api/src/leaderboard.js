const db = require('./db');
const { redis } = require('./redis');

// Redis Sorted Set = fast leaderboard. Postgres ("solved" table) stays the source of truth,
// so the set can always be rebuilt (e.g. after Redis restarts with an empty memory).
const KEY = 'leaderboard:solved';

async function rebuildIfMissing() {
  if (await redis.exists(KEY)) return;
  const { rows } = await db.query('SELECT user_id, COUNT(*)::int AS solved FROM solved GROUP BY user_id');
  if (rows.length === 0) return;
  const args = rows.flatMap((r) => [r.solved, String(r.user_id)]);
  await redis.zadd(KEY, ...args);
  console.log(`[leaderboard] rebuilt from Postgres (${rows.length} users)`);
}

async function top(limit = 50) {
  await rebuildIfMissing();
  const raw = await redis.zrevrange(KEY, 0, limit - 1, 'WITHSCORES');
  const entries = [];
  for (let i = 0; i < raw.length; i += 2) entries.push({ userId: Number(raw[i]), solved: Number(raw[i + 1]) });
  if (entries.length === 0) return [];

  const { rows } = await db.query('SELECT id, username FROM users WHERE id = ANY($1::int[])', [entries.map((e) => e.userId)]);
  const names = new Map(rows.map((r) => [r.id, r.username]));
  return entries.map((e, i) => ({ rank: i + 1, username: names.get(e.userId) || `user#${e.userId}`, solved: e.solved }));
}

module.exports = { KEY, rebuildIfMissing, top };
