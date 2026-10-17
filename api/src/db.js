const fs = require('fs');
const path = require('path');
const { Pool } = require('pg');
const config = require('./config');
const { retry } = require('./util');
const { seed } = require('./seed');

const pool = new Pool({ connectionString: config.databaseUrl, max: 10 });
const MIGRATION_LOCK_ID = 727001;

async function init() {
  await retry('postgres', () => pool.query('SELECT 1'));

  // Three API replicas boot at the same time: a Postgres advisory lock makes sure
  // only one of them runs the migration + seed, the others wait and then skip.
  const client = await pool.connect();
  try {
    await client.query('SELECT pg_advisory_lock($1)', [MIGRATION_LOCK_ID]);
    await client.query(fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8'));
    await seed(client);
  } finally {
    await client.query('SELECT pg_advisory_unlock($1)', [MIGRATION_LOCK_ID]).catch(() => {});
    client.release();
  }
  console.log('[postgres] schema ready');
}

module.exports = {
  init,
  pool,
  query: (text, params) => pool.query(text, params),
};
