// Shared steps of the server-job flow, as the website does them:
// create -> PUT the file to storage -> start -> poll until the job ends.
import http from 'k6/http';
import { check, sleep } from 'k6';
import { Counter, Trend } from 'k6/metrics';

export const API = (__ENV.API_URL || 'http://localhost:4000').replace(/\/$/, '');
// Cloudflare's always-passes test token, for a staging API whose TURNSTILE_SECRET
// is the matching test secret (1x0000000000000000000000000000000AA).
const TOKEN = __ENV.TURNSTILE_TOKEN || 'XXXX.DUMMY.TOKEN.XXXX';
/**
 * Options every script shares. RESOLVE=host:ip points a hostname at an address
 * (a staging server before DNS); INSECURE=1 accepts a self-signed certificate.
 */
export const common = {
  insecureSkipTLSVerify: __ENV.INSECURE === '1',
  hosts: __ENV.RESOLVE
    ? { [__ENV.RESOLVE.split(':')[0]]: __ENV.RESOLVE.split(':').slice(1).join(':') }
    : {},
  summaryTrendStats: ['avg', 'p(50)', 'p(95)', 'max'],
};

const JSON_HEADERS = { 'content-type': 'application/json' };

export const jobTime = new Trend('ope_job_total_ms', true);
export const jobsDone = new Counter('ope_jobs_done');
export const jobsFailed = new Counter('ope_jobs_failed');
export const refused = new Counter('ope_jobs_refused');

/** Creates a job; returns the response body, or null when refused (429/503). */
export function create(tool, files, options) {
  const res = http.post(
    `${API}/jobs`,
    JSON.stringify({ tool, files, options, turnstileToken: TOKEN }),
    { headers: JSON_HEADERS, tags: { step: 'create' } },
  );
  if (res.status === 429 || res.status === 503) {
    refused.add(1, { status: String(res.status) });
    return null;
  }
  check(res, { 'create 201': (r) => r.status === 201 });
  return res.status === 201 ? res.json() : null;
}

/** The whole flow for one job; records the time from create to done. */
export function runJob(tool, name, bytes, options, timeoutS = 300) {
  const t0 = Date.now();
  const job = create(tool, [{ name, size: bytes.byteLength }], options);
  if (!job) return;
  const up = job.uploads[0];
  const put = http.put(up.url, bytes, { headers: up.headers, tags: { step: 'upload' } });
  if (!check(put, { 'upload 200': (r) => r.status === 200 })) return;
  const start = http.post(`${API}/jobs/${job.id}/start`, null, { tags: { step: 'start' } });
  if (!check(start, { 'start 200': (r) => r.status === 200 })) return;
  for (let waited = 0; waited < timeoutS; waited += 1) {
    sleep(1);
    const s = http.get(`${API}/jobs/${job.id}`, { tags: { step: 'poll' } });
    const state = s.status === 200 ? s.json('state') : 'unknown';
    if (state === 'done') {
      jobTime.add(Date.now() - t0, { tool });
      jobsDone.add(1, { tool });
      check(s, { 'job done': () => true });
      return;
    }
    if (state === 'failed' || state === 'expired') {
      jobsFailed.add(1, { tool });
      check(s, { 'job done': () => false });
      return;
    }
  }
  jobsFailed.add(1, { tool, reason: 'timeout' });
  check(null, { 'job done': () => false });
}
