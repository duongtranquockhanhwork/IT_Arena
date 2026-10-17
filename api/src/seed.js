const bcrypt = require('bcryptjs');
const config = require('./config');
const problems = require('./problems');

const DEMO_STUDENTS = ['alice', 'bob', 'charlie'];
const DEMO_PASSWORD = 'Student@123';

async function seedUsers(client) {
  const users = [
    { username: config.adminUsername, password: config.adminPassword, role: 'admin' },
    ...DEMO_STUDENTS.map((username) => ({ username, password: DEMO_PASSWORD, role: 'student' })),
  ];
  for (const u of users) {
    const email = `${u.username}@codearena.local`;
    await client.query(
      `INSERT INTO users (username, email, password_hash, role) VALUES ($1, $2, $3, $4)
       ON CONFLICT (username) DO NOTHING`,
      [u.username, email, bcrypt.hashSync(u.password, 10), u.role],
    );
    // Databases created before the e-mail feature: give the demo accounts an address too.
    await client.query('UPDATE users SET email = $2 WHERE username = $1 AND email IS NULL', [u.username, email]);
  }
}

async function seedProblems(client) {
  for (const p of problems) {
    const { rows } = await client.query(
      `INSERT INTO problems (slug, title, difficulty, statement, time_limit_ms, memory_limit_mb, reference_solution)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (slug) DO NOTHING
       RETURNING id`,
      [p.slug, p.title, p.difficulty, p.statement, p.timeLimitMs, p.memoryLimitMb, JSON.stringify(p.reference)],
    );
    if (rows.length === 0) continue; // already seeded
    const problemId = rows[0].id;
    for (const [ord, t] of p.tests.entries()) {
      await client.query(
        `INSERT INTO testcases (problem_id, ord, input, expected_output, is_sample) VALUES ($1, $2, $3, $4, $5)`,
        [problemId, ord, t.input, t.output, t.sample],
      );
    }
    console.log(`[seed] problem "${p.slug}" with ${p.tests.length} testcases`);
  }
}

async function seed(client) {
  await seedUsers(client);
  await seedProblems(client);
}

module.exports = { seed };
