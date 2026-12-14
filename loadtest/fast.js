// The fast queue end to end: Compress on a large PDF (what the browser sends to
// the server when a file is too big for the device).
//   k6 run -e API_URL=https://api.staging.example loadtest/fast.js
import { common, runJob } from './lib.js';

const PDF = open(__ENV.PDF || '../corpus/public/nist-sp800-63b-large.pdf', 'b');
const VUS = Number(__ENV.VUS || 10);

export const options = {
  ...common,
  scenarios: {
    fast: {
      executor: 'ramping-vus',
      startVUs: 1,
      stages: [
        { target: VUS, duration: __ENV.RAMP || '1m' },
        { target: VUS, duration: __ENV.HOLD || '3m' },
        { target: 0, duration: '30s' },
      ],
      gracefulRampDown: '5m',
    },
  },
  thresholds: {
    'ope_job_total_ms{tool:pdf-tool}': ['p(95)<60000'],
    ope_jobs_failed: ['count<1'],
    checks: ['rate>0.99'],
  },
};

export default function () {
  runJob('pdf-tool', 'big.pdf', PDF, { fn: 'compress', args: [{ $file: 0 }, 'recommended'] });
}
