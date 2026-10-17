const config = require('./config');
const db = require('./db');
const queue = require('./queue');
const { getIO } = require('./realtime');

// Producer side of the asynchronous pipeline:
// save the submission as QUEUED, hand a tiny job message to RabbitMQ and return at once.
// Judging (seconds) happens later in a worker, so the API stays fast under load.
async function createSubmission({ user, problem, language, code }) {
  const { rows } = await db.query(
    `INSERT INTO submissions (user_id, problem_id, language, code, status, served_by)
     VALUES ($1, $2, $3, $4, 'QUEUED', $5)
     RETURNING id, status, created_at`,
    [user.id, problem.id, language, code, config.instanceId],
  );
  const submission = rows[0];

  try {
    await queue.publishSubmission(submission.id);
  } catch (err) {
    await db.query(`UPDATE submissions SET status = 'SE' WHERE id = $1`, [submission.id]);
    throw err;
  }

  getIO()?.emit('submission:feed', {
    id: submission.id,
    username: user.username,
    problemSlug: problem.slug,
    problemTitle: problem.title,
    language,
    status: 'QUEUED',
    servedBy: config.instanceId,
  });

  return submission;
}

module.exports = { createSubmission };
