// Runs untrusted code in a throw-away Docker container.
// Isolation comes straight from the kernel features Docker exposes:
//   - network namespace:  NetworkMode "none"      -> no Internet, no access to our services
//   - cgroups:            Memory / NanoCpus / PidsLimit -> MLE, CPU cap, fork-bomb protection
//   - union filesystem:   ReadonlyRootfs + small tmpfs  -> cannot modify the image
//   - users & capabilities: runs as "nobody", all Linux capabilities dropped
const crypto = require('crypto');
const config = require('./config');
const docker = require('./docker');

const SANDBOX_LABEL = 'codearena.sandbox';
const b64 = (s) => Buffer.from(s, 'utf8').toString('base64');
const fromB64 = (s) => Buffer.from(s || '', 'base64').toString('utf8');

function parseHarnessOutput(stdout) {
  const results = [];
  let compileError = null;
  let done = false;
  for (const line of stdout.split('\n')) {
    if (line.startsWith('COMPILE_ERROR ')) compileError = fromB64(line.slice(14));
    else if (line.startsWith('RESULT ')) {
      const [, index, exitCode, elapsedMs, out, err] = line.split(' ');
      results.push({
        index: Number(index),
        exitCode: Number(exitCode),
        elapsedMs: Number(elapsedMs),
        stdout: fromB64(out),
        stderr: fromB64(err),
      });
    } else if (line.trim() === 'DONE') done = true;
  }
  return { results, compileError, done };
}

async function runInSandbox({ submissionId, language, code, inputs, timeLimitMs, memoryLimitMb }) {
  const image = config.runnerImages[language];
  if (!image) throw new Error(`No runner image for language "${language}"`);

  const env = [`CODE_B64=${b64(code)}`, `NTESTS=${inputs.length}`, `TL=${(timeLimitMs / 1000).toFixed(2)}`];
  inputs.forEach((input, i) => env.push(`IN_${i}=${b64(input)}`));

  const memoryBytes = memoryLimitMb * 1024 * 1024;
  const name = `codearena-sbx-${submissionId}-${crypto.randomBytes(3).toString('hex')}`;

  const { Id: id } = await docker.createContainer(name, {
    Image: image,
    Env: env,
    User: '65534:65534',
    WorkingDir: '/box',
    NetworkDisabled: true,
    Labels: { [SANDBOX_LABEL]: '1', 'codearena.submission': String(submissionId), 'codearena.worker': config.workerId },
    HostConfig: {
      NetworkMode: 'none',
      Memory: memoryBytes,
      MemorySwap: memoryBytes, // no swap: exceeding memory => OOM kill
      NanoCpus: Math.round(config.sandbox.cpus * 1e9),
      PidsLimit: config.sandbox.pidsLimit,
      ReadonlyRootfs: true,
      Tmpfs: {
        '/box': 'rw,exec,nosuid,size=64m,mode=1777',
        '/tmp': 'rw,exec,nosuid,size=64m,mode=1777',
      },
      CapDrop: ['ALL'],
      SecurityOpt: ['no-new-privileges'],
      LogConfig: { Type: 'json-file', Config: {} }, // we read the verdict back from the logs
    },
  });

  // Hard wall-clock budget for the whole container (compile + all tests).
  const wallBudgetMs = config.sandbox.compileBudgetMs + inputs.length * (timeLimitMs + 1500);
  let wallTimeout = false;
  try {
    await docker.startContainer(id);
    try {
      await docker.waitContainer(id, wallBudgetMs);
    } catch (err) {
      wallTimeout = true;
      await docker.killContainer(id).catch(() => {});
    }
    const { stdout } = await docker.containerLogs(id);
    return { ...parseHarnessOutput(stdout), wallTimeout };
  } finally {
    await docker.removeContainer(id).catch(() => {});
  }
}

// Containers left behind by a worker that crashed mid-judge.
// Only touch old, non-running ones so we never race with another live worker.
async function cleanupStaleSandboxes() {
  const all = await docker.listContainers(`${SANDBOX_LABEL}=1`);
  const nowSec = Date.now() / 1000;
  const stale = all.filter((c) => c.State !== 'running' && nowSec - c.Created > 120);
  await Promise.all(stale.map((c) => docker.removeContainer(c.Id).catch(() => {})));
  if (stale.length) console.log(`[sandbox] removed ${stale.length} stale sandbox containers`);
}

async function checkRunnerImages() {
  for (const [language, image] of Object.entries(config.runnerImages)) {
    const ok = await docker.imageExists(image);
    console.log(`[sandbox] runner ${language.padEnd(10)} ${image} ${ok ? 'OK' : 'MISSING (run: docker compose build)'}`);
  }
}

module.exports = { runInSandbox, cleanupStaleSandboxes, checkRunnerImages };
