// Queue-based autoscaler for Docker Swarm.
// Swarm keeps the number of replicas you ask for, but it cannot decide that number by itself.
// This service closes the loop: every few seconds it reads the RabbitMQ queue depth and
// updates the replica count of the judge-worker service through the Docker Engine API.
//
//   desired = clamp(ceil(queueDepth / JOBS_PER_WORKER), MIN_WORKERS, MAX_WORKERS)
//   - scale UP immediately (exam rush!)
//   - scale DOWN only after the queue stayed low for SCALE_DOWN_DELAY_MS (avoid flapping)
const http = require('http');
const amqp = require('amqplib');
const Redis = require('ioredis');

const cfg = {
  amqpUrl: process.env.AMQP_URL || 'amqp://codearena:codearena@localhost:5672',
  redisUrl: process.env.REDIS_URL || 'redis://localhost:6379',
  queueName: 'submissions',
  service: process.env.WORKER_SERVICE || 'codearena_worker',
  minWorkers: Number(process.env.MIN_WORKERS || 1),
  maxWorkers: Number(process.env.MAX_WORKERS || 8),
  jobsPerWorker: Number(process.env.JOBS_PER_WORKER || 5),
  intervalMs: Number(process.env.INTERVAL_MS || 3000),
  scaleDownDelayMs: Number(process.env.SCALE_DOWN_DELAY_MS || 20000),
  dockerSocket: process.env.DOCKER_SOCKET || '/var/run/docker.sock',
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function dockerApi(method, path, body) {
  return new Promise((resolve, reject) => {
    const payload = body ? Buffer.from(JSON.stringify(body)) : null;
    const req = http.request(
      {
        socketPath: cfg.dockerSocket,
        path,
        method,
        headers: payload ? { 'Content-Type': 'application/json', 'Content-Length': payload.length } : {},
      },
      (res) => {
        let text = '';
        res.on('data', (c) => { text += c; });
        res.on('end', () => {
          if (res.statusCode >= 400) return reject(new Error(`Docker ${method} ${path} -> ${res.statusCode}: ${text.slice(0, 200)}`));
          resolve(text ? JSON.parse(text) : null);
        });
      },
    );
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

async function getReplicas() {
  const svc = await dockerApi('GET', `/services/${cfg.service}`);
  return { svc, replicas: svc.Spec.Mode.Replicated.Replicas };
}

async function setReplicas(svc, replicas) {
  const spec = { ...svc.Spec, Mode: { Replicated: { Replicas: replicas } } };
  await dockerApi('POST', `/services/${svc.ID}/update?version=${svc.Version.Index}`, spec);
}

async function connectRabbit() {
  for (;;) {
    try {
      const conn = await amqp.connect(cfg.amqpUrl);
      conn.on('close', () => { console.error('[autoscaler] RabbitMQ connection closed, exiting'); process.exit(1); });
      const ch = await conn.createChannel();
      await ch.assertQueue(cfg.queueName, { durable: true });
      return ch;
    } catch (err) {
      console.warn(`[autoscaler] RabbitMQ not ready (${err.message}), retrying`);
      await sleep(3000);
    }
  }
}

async function main() {
  const info = await dockerApi('GET', '/info');
  if (info.Swarm?.LocalNodeState !== 'active' || !info.Swarm?.ControlAvailable) {
    console.log('[autoscaler] not running on a Swarm manager - nothing to do (use docker-stack.yml)');
    for (;;) await sleep(60000);
  }

  const redis = new Redis(cfg.redisUrl);
  redis.on('error', (err) => console.error('[redis]', err.message));
  const ch = await connectRabbit();
  console.log(`[autoscaler] watching queue "${cfg.queueName}" -> service "${cfg.service}"`, cfg);

  let lowSince = null;
  let lastAction = 'idle';

  for (;;) {
    try {
      const q = await ch.checkQueue(cfg.queueName);
      const { svc, replicas } = await getReplicas();
      const desired = Math.min(cfg.maxWorkers, Math.max(cfg.minWorkers, Math.ceil(q.messageCount / cfg.jobsPerWorker)));

      if (desired > replicas) {
        await setReplicas(svc, desired);
        lastAction = `scaled up ${replicas} -> ${desired} (queue ${q.messageCount})`;
        console.log(`[autoscaler] ${lastAction}`);
        lowSince = null;
      } else if (desired < replicas) {
        lowSince ??= Date.now();
        if (Date.now() - lowSince >= cfg.scaleDownDelayMs) {
          await setReplicas(svc, desired);
          lastAction = `scaled down ${replicas} -> ${desired}`;
          console.log(`[autoscaler] ${lastAction}`);
          lowSince = null;
        }
      } else {
        lowSince = null;
      }

      await redis.set('autoscaler:status', JSON.stringify({
        service: cfg.service,
        queue: q.messageCount,
        consumers: q.consumerCount,
        current: replicas,
        desired,
        min: cfg.minWorkers,
        max: cfg.maxWorkers,
        lastAction,
        updatedAt: Date.now(),
      }), 'EX', 60);
    } catch (err) {
      console.error('[autoscaler]', err.message);
    }
    await sleep(cfg.intervalMs);
  }
}

main().catch((err) => {
  console.error('[autoscaler] fatal:', err);
  process.exit(1);
});
