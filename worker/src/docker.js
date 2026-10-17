// Minimal Docker Engine REST API client over the Unix socket.
// This is exactly what the "docker" CLI does under the hood: client -> dockerd REST API.
const http = require('http');
const config = require('./config');

function request(method, path, { body, raw = false, timeoutMs = 30000 } = {}) {
  return new Promise((resolve, reject) => {
    const payload = body ? Buffer.from(JSON.stringify(body)) : null;
    const req = http.request(
      {
        socketPath: config.dockerSocket,
        path,
        method,
        headers: payload ? { 'Content-Type': 'application/json', 'Content-Length': payload.length } : {},
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const buf = Buffer.concat(chunks);
          if (res.statusCode >= 400) {
            const err = new Error(`Docker ${method} ${path} -> ${res.statusCode}: ${buf.toString().slice(0, 300)}`);
            err.statusCode = res.statusCode;
            return reject(err);
          }
          if (raw) return resolve(buf);
          const text = buf.toString();
          resolve(text ? JSON.parse(text) : null);
        });
      },
    );
    req.on('error', reject);
    req.setTimeout(timeoutMs, () => req.destroy(new Error(`Docker ${method} ${path} timed out`)));
    if (payload) req.write(payload);
    req.end();
  });
}

// Container logs come back multiplexed: [stream type, 0, 0, 0, size (uint32 BE)] + payload.
function demux(buf) {
  let stdout = '';
  let stderr = '';
  let i = 0;
  while (i + 8 <= buf.length) {
    const type = buf[i];
    const size = buf.readUInt32BE(i + 4);
    const chunk = buf.subarray(i + 8, i + 8 + size).toString('utf8');
    if (type === 2) stderr += chunk;
    else stdout += chunk;
    i += 8 + size;
  }
  return { stdout, stderr };
}

module.exports = {
  ping: () => request('GET', '/_ping', { raw: true }),
  imageExists: (name) => request('GET', `/images/${name}/json`).then(() => true, () => false),
  createContainer: (name, spec) => request('POST', `/containers/create?name=${encodeURIComponent(name)}`, { body: spec }),
  startContainer: (id) => request('POST', `/containers/${id}/start`),
  waitContainer: (id, timeoutMs) => request('POST', `/containers/${id}/wait`, { timeoutMs }),
  killContainer: (id) => request('POST', `/containers/${id}/kill`),
  removeContainer: (id) => request('DELETE', `/containers/${id}?force=1`),
  containerLogs: async (id) => demux(await request('GET', `/containers/${id}/logs?stdout=1&stderr=1`, { raw: true, timeoutMs: 60000 })),
  listContainers: (labelFilter) =>
    request('GET', `/containers/json?all=1&filters=${encodeURIComponent(JSON.stringify({ label: [labelFilter] }))}`),
};
