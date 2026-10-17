const os = require('os');

module.exports = {
  port: Number(process.env.PORT || 3000),
  databaseUrl: process.env.DATABASE_URL || 'postgres://codearena:codearena@localhost:5432/codearena',
  redisUrl: process.env.REDIS_URL || 'redis://localhost:6379',
  amqpUrl: process.env.AMQP_URL || 'amqp://codearena:codearena@localhost:5672',
  jwtSecret: process.env.JWT_SECRET || 'codearena-dev-secret-change-me',
  adminUsername: process.env.ADMIN_USERNAME || 'admin',
  adminPassword: process.env.ADMIN_PASSWORD || 'Admin@123',
  submitRateLimit: Number(process.env.SUBMIT_RATE_LIMIT || 20), // submissions per minute per student
  queueName: 'submissions',
  emailQueueName: 'emails',
  otp: {
    ttlSec: 10 * 60, // a reset code is valid for 10 minutes
    maxAttempts: 5, // wrong guesses before the code is destroyed
    cooldownSec: 60, // one new code per e-mail address per minute
  },
  languages: ['python', 'cpp', 'javascript'],
  // Container hostname = container ID, so every replica has a unique, visible identity.
  instanceId: `api@${os.hostname()}`,
};
