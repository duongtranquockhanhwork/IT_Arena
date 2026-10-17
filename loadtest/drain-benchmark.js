// Throughput benchmark for the judging pipeline (run on the host, Node.js 18+):
//
//   node loadtest/drain-benchmark.js [count] [baseUrl]
//   e.g. node loadtest/drain-benchmark.js 100 http://localhost:8080
//
// It logs in as admin, enqueues <count> reference solutions in one burst, then measures how
// long the worker pool needs to drain the queue. Repeat with different worker counts:
//   docker compose up -d --scale worker=1   (then 2, 4 ...)
const count = Number(process.argv[2] || 100);
const base = (process.argv[3] || 'http://localhost:8080').replace(/\/$/, '');
const admin = { username: process.env.ADMIN_USERNAME || 'admin', password: process.env.ADMIN_PASSWORD || 'Admin@123' };

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function call(path, { method = 'GET', body, token } = {}) {
  const res = await fetch(`${base}/api${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json();
  if (!res.ok) throw new Error(`${path}: ${data.error || res.status}`);
  return data;
}

(async () => {
  const { token } = await call('/auth/login', { method: 'POST', body: admin });
  const before = await call('/system/stats');
  console.log(`Workers (queue consumers): ${before.queue.consumers}`);
  console.log(`Enqueuing ${count} submissions...`);

  const t0 = Date.now();
  const burst = await call('/system/burst', { method: 'POST', body: { count }, token });
  const enqueueMs = Date.now() - t0;

  let peakQueue = 0;
  for (;;) {
    const s = await call('/system/stats');
    peakQueue = Math.max(peakQueue, s.queue.messages);
    const done = await call(`/submissions/${burst.lastId}`);
    if (s.queue.messages === 0 && s.submissions.running === 0 && !['QUEUED', 'RUNNING'].includes(done.submission.status)) break;
    process.stdout.write(`\r  queue=${String(s.queue.messages).padStart(4)}  running=${s.submissions.running}  workers=${s.queue.consumers}   `);
    await sleep(500);
  }
  const totalMs = Date.now() - t0;

  console.log('\n----------------------------------------');
  console.log(`Submissions        : ${count}`);
  console.log(`Workers            : ${before.queue.consumers}`);
  console.log(`Enqueue time (API) : ${enqueueMs} ms`);
  console.log(`Peak queue depth   : ${peakQueue}`);
  console.log(`Total drain time   : ${(totalMs / 1000).toFixed(1)} s`);
  console.log(`Throughput         : ${((count * 1000) / totalMs).toFixed(2)} submissions/s`);
})().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
