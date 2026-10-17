// HTTP load test for the API tier (k6). No install needed, run k6 in a container:
//
//   docker run --rm -i -e BASE_URL=http://host.docker.internal:8080 grafana/k6:0.54.0 run - < loadtest/api-load.js
//
// Compare 1 vs 3 API replicas:
//   docker compose up -d --scale api=1   -> run test, note p95 latency / req/s
//   docker compose up -d --scale api=3   -> run test again
import http from 'k6/http';
import { check } from 'k6';
import { Counter } from 'k6/metrics';

const BASE = __ENV.BASE_URL || 'http://host.docker.internal:8080';
const servedBy = new Counter('served_by');

export const options = {
  stages: [
    { duration: '10s', target: 50 },
    { duration: '30s', target: 50 },
    { duration: '5s', target: 0 },
  ],
  thresholds: {
    http_req_failed: ['rate<0.01'],
    http_req_duration: ['p(95)<500'],
  },
};

export default function () {
  const res = http.get(`${BASE}/api/problems`);
  check(res, { 'status is 200': (r) => r.status === 200 });
  servedBy.add(1, { replica: res.headers['X-Served-By'] || 'unknown' });
}
