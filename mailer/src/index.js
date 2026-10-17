// Mailer service: second asynchronous pipeline of CodeArena.
//   API --(RabbitMQ "emails" queue)--> mailer --(SMTP)--> Mailpit (dev inbox) / real SMTP server
// The API answers the user immediately; if the SMTP server is down, jobs simply wait
// in the queue and are delivered as soon as it comes back.
const os = require('os');
const amqp = require('amqplib');
const nodemailer = require('nodemailer');
const { render } = require('./templates');

const cfg = {
  amqpUrl: process.env.AMQP_URL || 'amqp://codearena:codearena@localhost:5672',
  queueName: 'emails',
  smtpHost: process.env.SMTP_HOST || 'localhost',
  smtpPort: Number(process.env.SMTP_PORT || 1025),
  smtpSecure: process.env.SMTP_SECURE === 'true',
  smtpUser: process.env.SMTP_USER || '',
  smtpPass: process.env.SMTP_PASS || '',
  from: process.env.MAIL_FROM || 'CodeArena <no-reply@codearena.local>',
  retryDelayMs: 5000,
};
const MAILER_ID = `mailer@${os.hostname()}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const transport = nodemailer.createTransport({
  host: cfg.smtpHost,
  port: cfg.smtpPort,
  secure: cfg.smtpSecure,
  auth: cfg.smtpUser ? { user: cfg.smtpUser, pass: cfg.smtpPass } : undefined,
  // Fail fast when the SMTP server is down (default is 2 minutes), the job is retried anyway.
  connectionTimeout: 5000,
  greetingTimeout: 5000,
  socketTimeout: 15000,
});

async function connect() {
  for (let i = 1; ; i++) {
    try {
      return await amqp.connect(cfg.amqpUrl);
    } catch (err) {
      console.warn(`[rabbitmq] not ready (${err.message}), retry ${i}`);
      await sleep(2000);
    }
  }
}

// Check the SMTP settings once at start-up so a wrong password shows up clearly in the logs.
async function verifySmtp() {
  if (cfg.smtpUser && !cfg.smtpPass) {
    console.warn('[smtp] SMTP_USER is set but SMTP_PASS is empty: fill it in the .env file');
  }
  try {
    await transport.verify();
    console.log(`[smtp] connected to ${cfg.smtpHost}:${cfg.smtpPort}${cfg.smtpUser ? ` as ${cfg.smtpUser}` : ''}, sending as "${cfg.from}"`);
  } catch (err) {
    const hint = /Invalid login|Username and Password not accepted|535/i.test(err.message)
      ? ' -> wrong SMTP_USER / SMTP_PASS (Gmail needs an App Password, not your normal password)'
      : '';
    console.error(`[smtp] cannot use ${cfg.smtpHost}:${cfg.smtpPort}: ${err.message}${hint}`);
    console.error('[smtp] e-mails will stay in the queue and be retried until this is fixed');
  }
}

async function main() {
  await verifySmtp();
  const conn = await connect();
  let shuttingDown = false;
  conn.on('close', () => {
    if (shuttingDown) return;
    console.error('[rabbitmq] connection closed, exiting so Docker can restart the container');
    process.exit(1);
  });

  const channel = await conn.createChannel();
  await channel.assertQueue(cfg.queueName, { durable: true });
  await channel.prefetch(5);

  await channel.consume(cfg.queueName, async (msg) => {
    if (!msg) return;
    let job;
    try {
      job = JSON.parse(msg.content.toString());
      const mail = render(job);
      const info = await transport.sendMail({ from: cfg.from, to: job.to, ...mail });
      console.log(`[mail] ${job.type} -> ${job.to} (${info.messageId})`);
      channel.ack(msg);
    } catch (err) {
      if (!job || err.message.startsWith('Unknown e-mail type')) {
        console.error('[mail] dropping invalid job:', err.message);
        return channel.ack(msg);
      }
      // SMTP problem: keep the job, try again a bit later.
      console.error(`[mail] ${job.type} -> ${job.to} failed (${err.message}), retrying in ${cfg.retryDelayMs / 1000}s`);
      await sleep(cfg.retryDelayMs);
      channel.nack(msg, false, true);
    }
  });
  console.log(`[mailer] ${MAILER_ID} waiting for e-mail jobs (SMTP ${cfg.smtpHost}:${cfg.smtpPort})`);

  const shutdown = async () => {
    shuttingDown = true;
    await conn.close().catch(() => {});
    process.exit(0);
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

main().catch((err) => {
  console.error('[mailer] failed to start:', err);
  process.exit(1);
});
