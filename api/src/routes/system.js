const os = require('os');
const express = require('express');
const config = require('../config');
const db = require('../db');
const queue = require('../queue');
const { redis } = require('../redis');
const { requireAdmin } = require('../auth');
const { createSubmission } = require('../submission-service');
const { HttpError } = require('../util');

const router = express.Router();
const startedAt = Date.now();

// Live numbers for the System dashboard (polled every second by the front-end).
router.get('/stats', async (_req, res) => {
  const [q, counts, judges, autoscaler] = await Promise.all([
    queue.queueInfo(),
    db.query(
      `SELECT COUNT(*)::int AS total,
              COUNT(*) FILTER (WHERE status = 'QUEUED')::int AS queued,
              COUNT(*) FILTER (WHERE status = 'RUNNING')::int AS running,
              COUNT(*) FILTER (WHERE judged_at > now() - interval '60 seconds')::int AS judged_last_minute
         FROM submissions`,
    ),
    db.query(
      `SELECT judged_by, COUNT(*)::int AS n
         FROM submissions
        WHERE judged_at > now() - interval '5 minutes' AND judged_by IS NOT NULL
        GROUP BY judged_by ORDER BY n DESC`,
    ),
    redis.get('autoscaler:status'),
  ]);

  res.json({
    servedBy: config.instanceId,
    instance: { hostname: os.hostname(), uptimeSec: Math.round((Date.now() - startedAt) / 1000) },
    queue: q,
    submissions: counts.rows[0],
    judgesLast5Min: judges.rows,
    autoscaler: autoscaler ? JSON.parse(autoscaler) : null,
  });
});

// Demo helper: enqueue N correct reference solutions to create a burst of load
// (used to show worker scaling / autoscaling in the video without extra tools).
router.post('/burst', requireAdmin, async (req, res) => {
  const count = Number(req.body?.count) || 20;
  if (count < 1 || count > 300) throw new HttpError(400, 'count must be between 1 and 300');

  const { rows: problems } = await db.query(
    `SELECT id, slug, title, reference_solution FROM problems WHERE reference_solution ? 'python'`,
  );
  if (problems.length === 0) throw new HttpError(500, 'No reference solutions available');

  const ids = [];
  for (let i = 0; i < count; i++) {
    const p = problems[i % problems.length];
    const s = await createSubmission({ user: req.user, problem: p, language: 'python', code: p.reference_solution.python });
    ids.push(s.id);
  }
  res.status(201).json({ created: ids.length, firstId: ids[0], lastId: ids[ids.length - 1] });
});

module.exports = router;
