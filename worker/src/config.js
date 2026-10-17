const os = require('os');

module.exports = {
  databaseUrl: process.env.DATABASE_URL || 'postgres://codearena:codearena@localhost:5432/codearena',
  redisUrl: process.env.REDIS_URL || 'redis://localhost:6379',
  amqpUrl: process.env.AMQP_URL || 'amqp://codearena:codearena@localhost:5672',
  queueName: 'submissions',
  prefetch: Number(process.env.WORKER_PREFETCH || 1), // jobs judged in parallel by one worker
  dockerSocket: process.env.DOCKER_SOCKET || '/var/run/docker.sock',
  runnerImages: {
    python: process.env.RUNNER_IMAGE_PYTHON || 'codearena/runner-python:1.0',
    cpp: process.env.RUNNER_IMAGE_CPP || 'codearena/runner-cpp:1.0',
    javascript: process.env.RUNNER_IMAGE_JAVASCRIPT || 'codearena/runner-javascript:1.0',
  },
  sandbox: {
    cpus: Number(process.env.SANDBOX_CPUS || 1),
    pidsLimit: 64,
    compileBudgetMs: 20000,
  },
  workerId: `worker@${os.hostname()}`,
};
