# Plan 009: Server pipeline (Phase 8)

Written and executed on 2026-12-14 on `main`, from commit `6070a36`.

## Goal

The first server tool, Word to PDF, with the job pipeline later tools reuse, and the server fallback for the page tools when a file is too large for the device.

## What was built

- `packages/jobs` (`@ope/jobs`, built with tsc; the API and workers load `dist/`):
  - `.` (browser safe): queues (`fast`, `convert`, `ocr`), job states (`uploading → queued → running → done / failed`, then `expired`), error codes, `SERVER_TOOLS` with each tool's queue, file types, file count and size limits, and `pdfCall`, the zod schema of every page tool call with file references (`{ $file: n }`) in place of bytes. `extractFiles` / `injectFiles` swap byte arrays and references both ways.
  - `./server`: `loadConfig` (env, defaults match `docker-compose.yml`), Drizzle `jobs` table with a CHECK on the state and `JobsRepo` (each state change guarded by the state it leaves), `Storage` (S3 API: signed PUT links that only accept the declared size, signed GET links with the file name, list and delete), BullMQ queue setup, and `sweep()`.
  - Migrations in `packages/jobs/drizzle` (`pnpm --filter @ope/jobs db:generate`); the API runs them at start.
- `apps/api` (NestJS, Express): `POST /jobs` (tool, options, file names and sizes, Turnstile token → job id and upload links), `POST /jobs/:id/start` (checks every upload is there with its size, then queues), `GET /jobs/:id` (polling), `GET /jobs/:id/events` (server-sent events until the job ends), `GET /jobs/:id/download/:n` (redirect to a fresh link). Limits: 30 jobs per IP per hour (salted IP hash in Redis and Postgres, never the address), a daily budget for everyone (`DAILY_JOB_BUDGET`, 0 turns jobs off), an off switch (`ope:server-jobs:off` in Redis), per-tool size and file count limits, page cap (`MAX_PAGES`, checked by the worker). Options (which can hold passwords) stay in Redis between create and start, then only in the BullMQ job, which is removed when it ends; they never reach Postgres.
- `apps/worker` (bundled with esbuild so it can include the `@ope/pdf-ops` source): one process per set of queues (`QUEUES`). `convert`: Word, ODT and RTF to PDF with LibreOffice headless (`soffice.ts`: own process group, killed after `CONVERT_TIMEOUT_MS`, one reused profile per concurrent conversion, the file written under a neutral name). `fast`: the page tool call, run with the same pdf-ops functions as the browser's tools worker. A file the tool cannot handle (wrong password, not a PDF, LibreOffice gives up) fails at once with its reason; anything else is retried once. A crashed worker's job goes back to the queue after `LOCK_MS` (BullMQ stalled jobs) and another worker finishes it. `sweep`: a BullMQ job scheduler (every 5 minutes) deletes the files of jobs older than `FILE_TTL_SECONDS` (1 hour), marks them expired, and deletes stray uploads; `docker/r2-lifecycle.json` is the bucket rule that backs it up.
- `docker-compose.yml` + `docker/Dockerfile`: Postgres 18, Redis 8, RustFS 1.0.7 (S3 storage standing in for R2; the `minio/minio` image is no longer on Docker Hub), the API, `worker-fast` (`fast,sweep`) and `worker-convert` (Ubuntu 24.04 with LibreOffice Writer and Carlito, Caladea, Liberation, DejaVu and Noto fonts). Workers run as uid 1000 with a read-only root, `/tmp` as tmpfs, no capabilities, no-new-privileges, CPU, memory and process limits, on an internal network with no route to the internet.
- Web:
  - `/word-to-pdf` (on the home page): the shared tool page with `accept: 'word'` and `server: 'always'`. While it runs, the status line shows Uploading n%, Waiting for a free server, Working on it, Getting your file.
  - `src/tools/server.ts`: create, upload with progress (XHR to the signed links), start, follow the events (polling when the stream fails), download. `RemoteToolsClient` has the same `call()` as the on-device `ToolsClient`, so each page tool's `run()` works unchanged on the server.
  - Page tools: a file over the device limit (100 MB, Merge 200 MB, pictures 50 MB) and under 500 MB now goes to the server; the options panel says so, and the privacy line says files are deleted within an hour. Tests lower the device limit with `localStorage["ope.deviceMaxBytes"]`.
  - Turnstile (`src/tools/turnstile.ts`) only when `NEXT_PUBLIC_TURNSTILE_SITE_KEY` is set; the API checks tokens only when `TURNSTILE_SECRET` is set.
  - Messages in the six languages (machine draft, reviewed in Phase 9). No "free" in the copy.
- Corpus: `gen-word-report.docx` (headings, list, table, page break, Calibri, accents) and `gen-word-arabic.docx`, written by `apps/worker/scripts/corpus-docx.ts`.

## Verification

- `packages/jobs/test/calls.test.ts`: references in and out, every page tool call accepted, bad calls refused.
- `apps/worker`: `soffice.test.ts` (converts, time limit, broken file; skipped without LibreOffice), `process.test.ts` (retry or fail, error codes). `test/pipeline.test.ts` (INTEGRATION=1): a worker killed with SIGKILL mid-job, the job finished by a second worker (2 attempts); a bad file fails once without retry; the sweeper with a 2 s time limit removes the job's files and a stray upload and marks the job expired.
- `apps/api/test/jobs.e2e.test.ts` (INTEGRATION=1): full create, upload (wrong size refused by storage), start, status and events; request checks; per-IP limit; off switch; CORS.
- E2E with `docker compose up` and `E2E_SERVER=1`: `e2e/server/word-to-pdf.spec.ts` (report: 2 pages, text, Carlito embedded; Arabic; polling when events are blocked; job stages; wrong type; broken file; hourly limit and unreachable server messages) and every page tool test again as `chromium-server` through the server. Run here: 63 passed (Word 7, page tools 28 on the server, 28 on the device).

## Known limits

- Sign and Edit PDF have no server fallback (the editor keeps the file on the device).
- The OCR queue exists but has no tool yet.
- The convert image has no CJK fonts.
- MuPDF's text extraction splits a few Arabic words of LibreOffice's output (the PDF itself is right).
- Production settings to choose in Phase 11: `IP_SALT`, `TRUST_PROXY`, `WEB_ORIGINS`, `NEXT_PUBLIC_API_URL`, Turnstile keys, R2 keys and the lifecycle rule.
