# Load tests

[k6](https://k6.io) scripts for the server side. Browser tools never touch the server, so these cover only what does: the API, the fast queue (large files) and the convert queue (Word to PDF).

| Script | What it does | Pass when |
|---|---|---|
| `api.js` | "Create job" calls at a rising rate (default up to 100 a second), no files | p95 under 300 ms, no errors |
| `convert.js` | Word to PDF end to end (create, upload, start, wait), up to 20 people at once | p95 under 30 s from create to done, no failed job |
| `fast.js` | Compress on a 1.5 MB, 80-page PDF through the server, up to 10 at once | p95 under 60 s, no failed job |

## Running

With k6 installed (`brew install k6`) or through Docker (`docker run --rm -i -v "$PWD:/repo" -w /repo/loadtest grafana/k6 run ...`), from this folder:

```sh
k6 run -e API_URL=https://api.openpdfeditor.com convert.js
k6 run -e API_URL=https://api.openpdfeditor.com -e RATE=200 api.js
```

Options: `VUS`, `RATE`, `RAMP`, `HOLD` (durations like `30s`), `RESOLVE=host:ip` (test a server before DNS points at it), `INSECURE=1` (self-signed certificate), `TURNSTILE_TOKEN`.

The API counts every test job against the per-IP limit (30 an hour) and the daily budget. For a test, raise `RATE_LIMIT_PER_HOUR` and `DAILY_JOB_BUDGET` in `deploy/.env` and `dc up -d api`, and set `TURNSTILE_SECRET` to Cloudflare's test secret `1x0000000000000000000000000000000AA` (the scripts send the matching test token). Put all three back afterwards. Run at night; the jobs are real work for the workers.

## Results before launch (2026-12-14)

The full production stack (`deploy/compose.yml`: Caddy with TLS, the API, Postgres, Redis, both workers behind the egress proxy, RustFS standing in for R2) in a 4-vCPU cloud container, through Caddy over HTTPS. Workers at their default limits (2 CPUs, concurrency 2 each).

| Test | Load | Result |
|---|---|---|
| `api.js` | 100 calls/s for 1 min | 9,981 requests, 0 errors, create p95 8 ms |
| `api.js` | 400 calls/s for 45 s | 32,549 requests, 0 errors, create p95 9 ms |
| `convert.js` | 12 people converting non-stop, 2.5 min | 261 Word files, 0 failed, create-to-done p95 6.1 s (about 100 a minute) |
| `fast.js` | 6 people compressing non-stop, 2 min | 308 PDFs, 0 failed, create-to-done p95 3.0 s |

Times include the scripts' 1-second polling. The first `convert.js` run failed 92% of conversions: LibreOffice leaves helper processes that Node (as PID 1) never reaped, and the zombies used up the container's process limit ("Cannot fork"). The worker containers now run with an init process (`init: true`), in both compose files.

What this means for launch: the API is far from a limit; the convert queue is the bottleneck at about 50 conversions a minute per worker CPU. On a CPX42, raise `CONVERT_CONCURRENCY` and `CONVERT_CPUS` to 4 if Grafana's "Wait before start" climbs.
