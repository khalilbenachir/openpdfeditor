// API only: how many "create job" calls a second the API, Postgres and Redis
// take (no files, no workers). Jobs left in "uploading" are swept after the TTL.
//   k6 run -e API_URL=https://api.staging.example loadtest/api.js
// The API must allow it: RATE_LIMIT_PER_HOUR and DAILY_JOB_BUDGET raised, or
// every call after the 30th is a 429.
import http from 'k6/http';
import { check } from 'k6';
import { API, common, create } from './lib.js';

const RATE = Number(__ENV.RATE || 100);

export const options = {
  ...common,
  scenarios: {
    create: {
      executor: 'ramping-arrival-rate',
      startRate: 5,
      timeUnit: '1s',
      preAllocatedVUs: 50,
      maxVUs: 400,
      stages: [
        { target: RATE, duration: __ENV.RAMP || '1m' },
        { target: RATE, duration: __ENV.HOLD || '2m' },
        { target: 0, duration: '15s' },
      ],
    },
  },
  thresholds: {
    'http_req_duration{step:create}': ['p(95)<300'],
    http_req_failed: ['rate<0.01'],
    checks: ['rate>0.99'],
  },
};

export default function () {
  if (Math.random() < 0.2)
    check(http.get(`${API}/health`), { 'health 200': (r) => r.status === 200 });
  create('word-to-pdf', [{ name: 'load.docx', size: 10_000 }]);
}
