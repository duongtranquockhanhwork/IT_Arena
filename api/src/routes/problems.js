const express = require('express');
const db = require('../db');
const { HttpError } = require('../util');

const router = express.Router();

router.get('/', async (req, res) => {
  const { rows } = await db.query(
    `SELECT p.id, p.slug, p.title, p.difficulty,
            COUNT(s.id) FILTER (WHERE s.status NOT IN ('QUEUED', 'RUNNING'))::int AS attempts,
            COUNT(s.id) FILTER (WHERE s.status = 'AC')::int AS accepted,
            EXISTS (SELECT 1 FROM solved sv WHERE sv.problem_id = p.id AND sv.user_id = $1) AS solved
       FROM problems p
       LEFT JOIN submissions s ON s.problem_id = p.id
      GROUP BY p.id
      ORDER BY p.id`,
    [req.user?.id ?? null],
  );
  res.json({ problems: rows });
});

router.get('/:slug', async (req, res) => {
  const { rows } = await db.query(
    `SELECT id, slug, title, difficulty, statement, time_limit_ms, memory_limit_mb
       FROM problems WHERE slug = $1`,
    [req.params.slug],
  );
  if (rows.length === 0) throw new HttpError(404, 'Problem not found');
  const problem = rows[0];
  const samples = await db.query(
    'SELECT input, expected_output FROM testcases WHERE problem_id = $1 AND is_sample ORDER BY ord',
    [problem.id],
  );
  const total = await db.query('SELECT COUNT(*)::int AS n FROM testcases WHERE problem_id = $1', [problem.id]);
  res.json({ problem: { ...problem, samples: samples.rows, testCount: total.rows[0].n } });
});

module.exports = router;
