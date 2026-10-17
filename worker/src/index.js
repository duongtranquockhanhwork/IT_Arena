// Consumer side of the asynchronous pipeline.
// API --(RabbitMQ "submissions" queue)--> worker --(sandbox container)--> verdict
//                                            \--(Redis emitter)--> browsers via any API replica
const amqp = require('amqplib');
const { Pool } = require('pg');
const Redis = require('ioredis');
const { Emitter } = require('@socket.io/redis-emitter');
const config = require('./config');
const docker = require('./docker');
const { judgeSubmission } = require('./judge');
const { cleanupStaleSandboxes, checkRunnerImages } = require('./sandbox');

const LEADERBOARD_KEY = 'leaderboard:solved';
const FINAL_STATUSES = ['AC', 'WA', 'TLE', 'MLE', 'RE', 'CE', 'SE'];

const db = new Pool({ connectionString: config.databaseUrl, max: 4 });
const redis = new Redis(config.redisUrl);
redis.on('error', (err) => console.error('[redis]', err.message));
const emitter = new Emitter(redis);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function retry(name, fn, attempts = 40) {
  for (let i = 1; ; i++) {
    try {
      return await fn();
    } catch (err) {
      if (i >= attempts) throw err;
      console.warn(`[${name}] not ready (${err.message}), retry ${i}/${attempts}`);
      await sleep(2000);
    }
  }
}

let inFlight = 0;
let shuttingDown = false;

function emitUpdate(sub, payload) {
  const event = {
    id: sub.id,
    username: sub.username,
    problemSlug: sub.problem_slug,
    problemTitle: sub.problem_title,
    language: sub.language,
    judgedBy: config.workerId,
    ...payload,
  };
  emitter.to(`user:${sub.user_id}`).emit('submission:update', event);
  emitter.emit('submission:feed', event);
}

async function markSolved(sub) {
  const { rowCount } = await db.query(
    'INSERT INTO solved (user_id, problem_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
    [sub.user_id, sub.problem_id],
  );
  if (rowCount === 1) {
    await redis.zincrby(LEADERBOARD_KEY, 1, String(sub.user_id));
    emitter.emit('leaderboard:update', { username: sub.username });
  }
}

async function handleMessage(channel, msg) {
  const { submissionId } = JSON.parse(msg.content.toString());
  const { rows } = await db.query(
    `SELECT s.*, u.username, p.slug AS problem_slug, p.title AS problem_title,
            p.time_limit_ms, p.memory_limit_mb
       FROM submissions s
       JOIN users u ON u.id = s.user_id
       JOIN problems p ON p.id = s.problem_id
      WHERE s.id = $1`,
    [submissionId],
  );
  const sub = rows[0];
  // Idempotency: RabbitMQ guarantees "at least once", so a job may arrive twice.
  if (!sub || FINAL_STATUSES.includes(sub.status)) return channel.ack(msg);

  await db.query(`UPDATE submissions SET status = 'RUNNING', judged_by = $2 WHERE id = $1`, [sub.id, config.workerId]);
  emitUpdate(sub, { status: 'RUNNING' });

  const tests = (
    await db.query('SELECT input, expected_output, is_sample FROM testcases WHERE problem_id = $1 ORDER BY ord', [sub.problem_id])
  ).rows;

  const started = Date.now();
  const verdict = await judgeSubmission(sub, sub, tests);

  await db.query(
    `UPDATE submissions
        SET status = $2, score = $3, passed = $4, total = $5, time_ms = $6,
            results = $7, compile_output = $8, judged_by = $9, judged_at = now()
      WHERE id = $1`,
    [sub.id, verdict.status, verdict.score, verdict.passed, verdict.total, verdict.timeMs,
      JSON.stringify(verdict.results), verdict.compileOutput, config.workerId],
  );
  if (verdict.status === 'AC') await markSolved(sub);

  emitUpdate(sub, {
    status: verdict.status,
    score: verdict.score,
    passed: verdict.passed,
    total: verdict.total,
    timeMs: verdict.timeMs,
    judgeMs: Date.now() - started,
  });
  console.log(`[judge] #${sub.id} ${sub.language} ${sub.problem_slug} -> ${verdict.status} (${verdict.passed}/${verdict.total}) in ${Date.now() - started}ms`);
  channel.ack(msg);
}

async function onMessage(channel, msg) {
  inFlight++;
  try {
    await handleMessage(channel, msg);
  } catch (err) {
    console.error('[judge] failed:', err.message);
    if (!msg.fields.redelivered) {
      // First failure: put it back so another worker can retry.
      channel.nack(msg, false, true);
    } else {
      // Second failure: give up and mark it as System Error.
      const { submissionId } = JSON.parse(msg.content.toString());
      await db.query(`UPDATE submissions SET status = 'SE', judged_at = now(), judged_by = $2 WHERE id = $1`, [submissionId, config.workerId]).catch(() => {});
      channel.ack(msg);
    }
  } finally {
    inFlight--;
  }
}

async function main() {
  console.log(`[worker] ${config.workerId} starting`);
  await retry('docker', () => docker.ping());
  await checkRunnerImages();
  await cleanupStaleSandboxes().catch((err) => console.warn('[sandbox] cleanup failed:', err.message));
  await retry('postgres', () => db.query('SELECT 1 FROM submissions LIMIT 1'));
  await retry('redis', () => redis.ping());

  const conn = await retry('rabbitmq', () => amqp.connect(config.amqpUrl));
  conn.on('close', () => {
    if (shuttingDown) return;
    console.error('[rabbitmq] connection closed, exiting so Docker can restart the container');
    process.exit(1);
  });
  conn.on('error', (err) => console.error('[rabbitmq]', err.message));

  const channel = await conn.createChannel();
  await channel.assertQueue(config.queueName, { durable: true });
  // prefetch = how many unacknowledged jobs RabbitMQ hands to this worker at once.
  await channel.prefetch(config.prefetch);
  const { consumerTag } = await channel.consume(config.queueName, (msg) => msg && onMessage(channel, msg), { noAck: false });
  console.log(`[worker] ${config.workerId} waiting for jobs (prefetch=${config.prefetch})`);

  // Graceful shutdown (docker stop / Swarm scale-down sends SIGTERM):
  // stop taking new jobs, finish the current one, then exit. Unfinished jobs are
  // never lost: un-acked messages go back to the queue automatically.
  const shutdown = async () => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[worker] SIGTERM: draining ${inFlight} in-flight job(s)`);
    await channel.cancel(consumerTag).catch(() => {});
    const deadline = Date.now() + 25000;
    while (inFlight > 0 && Date.now() < deadline) await sleep(200);
    await conn.close().catch(() => {});
    process.exit(0);
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

main().catch((err) => {
  console.error('[worker] failed to start:', err);
  process.exit(1);
});
