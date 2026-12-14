// The convert queue end to end: Word to PDF with LibreOffice, VUs ramping up.
// Shows how many conversions a minute the convert worker keeps up with, and
// how long people wait when it cannot.
//   k6 run -e API_URL=https://api.staging.example loadtest/convert.js
import { common, runJob } from './lib.js';

const DOC = open(__ENV.DOCX || '../corpus/public/gen-word-report.docx', 'b');
const VUS = Number(__ENV.VUS || 20);

export const options = {
  ...common,
  scenarios: {
    convert: {
      executor: 'ramping-vus',
      startVUs: 1,
      stages: [
        { target: Math.ceil(VUS / 4), duration: __ENV.RAMP || '1m' },
        { target: VUS, duration: __ENV.RAMP || '1m' },
        { target: VUS, duration: __ENV.HOLD || '3m' },
        { target: 0, duration: '30s' },
      ],
      gracefulRampDown: '5m',
    },
  },
  thresholds: {
    // Someone converting a Word file should have the PDF within 30 seconds.
    'ope_job_total_ms{tool:word-to-pdf}': ['p(95)<30000'],
    ope_jobs_failed: ['count<1'],
    checks: ['rate>0.99'],
  },
};

export default function () {
  runJob('word-to-pdf', 'report.docx', DOC);
}
