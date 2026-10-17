const Redis = require('ioredis');
const config = require('./config');
const { retry } = require('./util');

// ioredis connects in the background and reconnects automatically.
const redis = new Redis(config.redisUrl);
redis.on('error', (err) => console.error('[redis]', err.message));

async function init() {
  await retry('redis', () => redis.ping());
  console.log('[redis] connected');
}

module.exports = { redis, init };
