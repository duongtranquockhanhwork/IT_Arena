const amqp = require('amqplib');
const config = require('./config');
const { retry } = require('./util');

let channel;

async function init() {
  const conn = await retry('rabbitmq', () => amqp.connect(config.amqpUrl));
  // Crash-only design: if the broker connection is lost, exit and let Docker restart us.
  conn.on('close', () => {
    console.error('[rabbitmq] connection closed, exiting so Docker can restart the container');
    process.exit(1);
  });
  conn.on('error', (err) => console.error('[rabbitmq]', err.message));

  // Confirm channel: the broker acknowledges every message after it is safely stored.
  channel = await conn.createConfirmChannel();
  await channel.assertQueue(config.queueName, { durable: true });
  await channel.assertQueue(config.emailQueueName, { durable: true });
  console.log('[rabbitmq] connected, queues ready');
}

function publish(queueName, payload) {
  const body = Buffer.from(JSON.stringify(payload));
  return new Promise((resolve, reject) => {
    channel.sendToQueue(
      queueName,
      body,
      { persistent: true, contentType: 'application/json' },
      (err) => (err ? reject(err) : resolve()),
    );
  });
}

const publishSubmission = (submissionId) => publish(config.queueName, { submissionId });

// E-mails are sent by the separate "mailer" service: the API never waits for SMTP.
const publishEmail = (job) => publish(config.emailQueueName, { ...job, createdAt: new Date().toISOString() });

async function queueInfo() {
  const q = await channel.checkQueue(config.queueName);
  return { name: config.queueName, messages: q.messageCount, consumers: q.consumerCount };
}

module.exports = { init, publishSubmission, publishEmail, queueInfo };
