const http = require('http');
const express = require('express');
const config = require('./config');
const db = require('./db');
const redisModule = require('./redis');
const queue = require('./queue');
const realtime = require('./realtime');
const leaderboard = require('./leaderboard');
const { optionalAuth } = require('./auth');

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', true);
app.use(express.json({ limit: '256kb' }));

// Every response says which replica produced it -> load balancing is visible in the browser.
app.use((req, res, next) => {
  const start = Date.now();
  res.set('X-Served-By', config.instanceId);
  res.on('finish', () => {
    if (req.path !== '/api/health') {
      console.log(`${req.method} ${req.originalUrl} ${res.statusCode} ${Date.now() - start}ms`);
    }
  });
  next();
});

app.get('/api/health', (_req, res) => res.json({ status: 'ok', servedBy: config.instanceId }));

app.use('/api', optionalAuth);
app.use('/api/auth', require('./routes/auth'));
app.use('/api/problems', require('./routes/problems'));
app.use('/api/submissions', require('./routes/submissions'));
app.use('/api/leaderboard', require('./routes/leaderboard'));
app.use('/api/system', require('./routes/system'));

app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found' }));

// Express 5 forwards errors thrown in async handlers here automatically.
app.use((err, _req, res, _next) => {
  const status = err.status || 500;
  if (status >= 500) console.error(err);
  res.status(status).json({ error: status >= 500 ? 'Internal server error' : err.message });
});

async function main() {
  await db.init();
  await redisModule.init();
  await queue.init();
  await leaderboard.rebuildIfMissing();

  const server = http.createServer(app);
  realtime.attach(server);
  server.listen(config.port, () => console.log(`[api] ${config.instanceId} listening on :${config.port}`));

  const shutdown = () => {
    console.log('[api] shutting down');
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 5000).unref();
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

main().catch((err) => {
  console.error('[api] failed to start:', err);
  process.exit(1);
});
