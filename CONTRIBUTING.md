# Contributing to OpenPDFEditor

## Setup

Node 24 (see `.nvmrc`) and pnpm via Corepack:

```bash
nvm use
corepack enable
pnpm install
pnpm --filter web exec playwright install
```

## Commands

| Purpose   | Command          |
| --------- | ---------------- |
| Dev (all) | `pnpm dev`       |
| Build     | `pnpm build`     |
| Typecheck | `pnpm typecheck` |
| Lint      | `pnpm lint`      |
| Tests     | `pnpm test`      |
| All above | `pnpm check`     |
| E2E       | `pnpm e2e`       |
| Server integration tests | `pnpm test:integration` (needs the services below) |

`pnpm check` and `pnpm e2e` must pass before merging into `main`.

## Server stack (Phase 8)

Word to PDF, and the page tools on files too large for the device, run on the server: the NestJS API, BullMQ workers, Postgres, Redis and S3 storage (Cloudflare R2 in production, [RustFS](https://github.com/rustfs/rustfs) locally, since the `minio/minio` image is no longer on Docker Hub). Docker Desktop is enough:

```bash
docker compose up --build -d      # everything, API on http://localhost:4000
docker compose up -d postgres redis storage   # only the services: run `pnpm dev`
```

The defaults in `packages/jobs/src/server/config.ts` match the compose file, so `pnpm dev` needs no `.env`. LibreOffice runs only in the `worker-convert` container (non-root, read-only files, no network, CPU, memory and time limits). The web app calls `NEXT_PUBLIC_API_URL` (default `http://localhost:4000`; set it when building for production, with `NEXT_PUBLIC_TURNSTILE_SITE_KEY` and the API's `TURNSTILE_SECRET`).

Server E2E tests: with the stack up, `RATE_LIMIT_PER_HOUR=100000 docker compose up -d` (the tests make more than 30 jobs), then `E2E_SERVER=1 pnpm e2e`. That adds `e2e/server/` and runs every page tool test again as `chromium-server`, with a 1-byte device limit so each one goes through the server.

Accounts and billing E2E tests: run the API with the fake payment provider and the test outbox, then only those tests (they switch the paywall for the whole site):

```sh
pnpm --filter api build && cd apps/api
DEV_OUTBOX=1 BILLING_PROVIDER=fake SETTINGS_CACHE_MS=0 WEB_URL=http://localhost:3100 node dist/main.js &
cd ../web && E2E_ACCOUNTS=1 pnpm e2e
```

Paywall and plans (no deploy needed; the API picks a change up within 15 seconds):

```sh
pnpm --filter api settings show
pnpm --filter api settings paywall soft --ends 2027-02-01   # off | soft | on
pnpm --filter api settings plans '{"pro":{"price":{"month":"€7","year":"€60"}}}'
pnpm --filter api settings plans reset
```

Turn all server jobs off: `docker compose exec redis redis-cli set ope:server-jobs:off 1` (`del` to turn them on). In production the bucket also needs a lifecycle rule that deletes `jobs/` after a day, as a backup to the sweeper: `docker/r2-lifecycle.json`.

## Layout

- `apps/web` — Next.js site and browser tools. Languages: en (main), fr, es, pt, nl, ar. All UI text lives in `apps/web/messages/<locale>.json`; lint fails on hard-coded text in JSX.
- `apps/api` — NestJS API (default Express adapter, no Fastify): jobs, uploads, status events, rate limits.
- `apps/worker` — BullMQ workers (`fast`: pdf-ops; `convert`: LibreOffice; `sweep`: deletes files after an hour). Bundled with esbuild.
- `packages/jobs` — what the web app, API and workers share about server jobs: tools, limits, states, the Postgres schema (Drizzle; migrations in `packages/jobs/drizzle`), storage and queues.
- `packages/pdf-ops` — edit-operation schema and MuPDF code shared by web and worker.
- `packages/ui` — shared React components.
- `packages/config` — shared TypeScript, ESLint and Tailwind theme.

## Rules

- Every operation gets an end-to-end test in `apps/web/e2e/` that checks the downloaded PDF. Track it in `apps/web/e2e/OPERATIONS.md`.
- Use logical CSS (`ms-`, `me-`, `ps-`, `pe-`, `start-`, `end-`) so Arabic mirrors correctly.
- The plan lives in `docs/PLAN.md`; step-by-step task plans in `plans/`.

## Licence

AGPL-3.0. By contributing you agree your contribution is licensed under it.
