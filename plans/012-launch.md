# 012: Launch prep (Phase 11)

Status: DONE in code on 2026-12-14. Going live waits on the owner's steps in [docs/LAUNCH.md](../docs/LAUNCH.md).

## Goal

Everything needed to run Edit PDF and the 9 tools on the real domain, with error tracking and alerts, that does not need the owner's accounts, money or keys; plus an exact list of what does.

## Done

- `deploy/compose.yml`: one-server production stack (Caddy, web, API, both workers, Squid egress proxy, Postgres, Redis, backups, Prometheus, node-exporter, Grafana). Settings in `deploy/.env` (`.env.example`).
- Web image: Next.js standalone (`docker/Dockerfile` target `web`), `NEXT_PUBLIC_*` as build args.
- Caddy: Cloudflare Origin CA certificate, drops anyone but Cloudflare, visitor IP from `CF-Connecting-IP` passed as `X-Forwarded-For` (API `TRUST_PROXY=1`), security headers, 2 MB body limit on the API.
- Workers: no internet except R2 and Sentry through Squid. `Storage` uses proxy-aware agents when `HTTPS_PROXY` is set.
- Sentry (only with a DSN): browser through a same-site tunnel, Next.js server, NestJS (`SentryGlobalFilter`, non-HTTP errors only), workers (unexpected job errors and stalls; wrong passwords and bad files are not reported). No IPs, cookies, headers, bodies or query strings.
- Metrics: API on `METRICS_PORT` (queue jobs by state, workers per queue, jobs created, responses by area and status, jobs today vs budget, off switch); workers (job time and wait by queue, tool and result). Grafana dashboard and 8 email alerts, each linked to a runbook section.
- The API refuses to start in production with development settings (`apps/api/src/production.ts`, tested).
- Backups: nightly `pg_dump` to an R2 bucket, 14 days, Sentry cron check-in; `restore.sh` with a scratch-database drill.
- Server scripts: `setup-server.sh`, `deploy.sh` (also rollback), `smoke.sh`, `cloudflare-ips.sh`.
- Load tests (`loadtest/`, k6) and their results before launch.
- `docs/RUNBOOK.md` ("the queue is stuck", "costs are spiking", service down, disk, backups) and `docs/LAUNCH.md` (architecture, decisions, owner's steps).
- Privacy page: "Services we use" (Cloudflare, Sentry, Paddle), 6 languages (machine drafts outside English).

## Decisions (see LAUNCH.md for reasons)

- Website runs on the server behind Cloudflare's CDN, not on Cloudflare Workers.
- One Hetzner CPX42 in Germany; R2 buckets in the EU jurisdiction.
- Device size limits unchanged (200 MB Edit PDF, 100 MB page tools).
- CI stays manual; images are built on the server by `deploy.sh`.

## Verified

- The whole stack built and ran locally (RustFS standing in for R2, Caddy with its own certificate): Caddy drops non-Cloudflare addresses, the per-IP limit follows `CF-Connecting-IP` and ignores a forged `X-Forwarded-For`, the egress proxy refuses other hosts, Prometheus scrapes all targets, Grafana loads the dashboard and 8 alert rules, backup and restore into a scratch database work, the browser Sentry tunnel forwards to the DSN's host, the API reports an unexpected 500 to Sentry.
- Load tests: see `loadtest/README.md`.
- Unit, integration and lint/typecheck suites; chromium E2E for the site, smoke and merge.

## Not done (needs the owner)

Domain, Cloudflare (DNS, certificate, WAF rules, Turnstile, R2 buckets and tokens), Hetzner server, Sentry projects, SMTP, Google OAuth, Paddle keys. Exact steps in `docs/LAUNCH.md`.
