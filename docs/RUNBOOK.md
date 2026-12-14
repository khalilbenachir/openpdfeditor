# Runbook

One server, Docker Compose, everything in `deploy/`. Log in with `ssh deploy@<server>`, then `cd openpdfeditor`. Shortcut used below:

```sh
alias dc='docker compose -f deploy/compose.yml --env-file deploy/.env'
```

Where to look: Sentry (errors, with the tool and queue as tags), Grafana dashboard "OpenPDFEditor overview" (`ssh -L 3001:localhost:3001 deploy@<server>`, then http://localhost:3001), `dc logs -f --since 10m <service>`, `dc ps`.

Browser tools (Edit PDF and the page tools) run on the visitor's device and keep working when every server part is down. Only Word to PDF, files too large for the device, and accounts need the server.

## The queue is stuck

Alert: "Queue backlog", "No workers on a queue" or "Jobs failing". Users see "waiting" for a long time.

1. `dc ps`: is `worker-fast` or `worker-convert` restarting or missing? `dc logs --since 15m worker-convert`.
2. Grafana: "Running jobs" at the worker count and "Job time" climbing means the workers are busy, not stuck. Add capacity: raise `CONVERT_CONCURRENCY` (one LibreOffice per job, about 1 CPU and 500 MB each) in `deploy/.env`, then `dc up -d worker-convert`.
3. Workers connected but nothing finishes: restart them, `dc restart worker-convert worker-fast`. Jobs that were running go back to the queue by themselves after 30 s (stalled job) and are retried once.
4. Workers cannot reach storage (Sentry or logs show `ECONNREFUSED`, `403` or squid `TCP_DENIED`): `dc logs egress`, check the R2 token in `deploy/.env` and that R2 is up (cloudflarestatus.com).
5. Redis full or down: `dc exec redis redis-cli info memory`. Redis is set to refuse writes instead of dropping jobs when full (`noeviction`, 1 GB). `dc restart redis` keeps queued jobs (append-only file).
6. To stop taking server jobs while you fix it (the site shows "busy, try later"): `dc exec redis redis-cli set ope:server-jobs:off 1`. Turn back on with `del ope:server-jobs:off`.
7. A bad deploy: `deploy/scripts/deploy.sh <previous commit>` (find it with `git log --oneline`).

## Costs are spiking

What costs money: the Hetzner server (fixed), Cloudflare R2 storage and operations (files live 1 hour, then the sweeper and a 1-day bucket rule delete them), Sentry events, and email. Bandwidth from R2 is free.

1. Grafana "Server jobs today" and "Jobs created per minute": a jump from one tool or a steady flat rate at night usually means a bot.
2. Cloudflare dashboard, Security > Events and Analytics: top IPs, countries, user agents on `api.` hostname.
3. Slow it down, from least to most drastic:
   - Lower `RATE_LIMIT_PER_HOUR` (per IP, default 30) or `DAILY_JOB_BUDGET` (everyone, default 20000) in `deploy/.env`, then `dc up -d api`.
   - Cloudflare: block the IPs, ASN or country in a custom WAF rule, or turn on "Under Attack" mode for `api.` only (a configuration rule).
   - Stop server jobs: `dc exec redis redis-cli set ope:server-jobs:off 1`.
4. Check that Turnstile is on: the API refuses to start in production without `TURNSTILE_SECRET`, and Grafana "Refusals per minute" shows 403s (failed captchas) rising when bots are turned away.
5. R2 bill: Cloudflare > R2 > the bucket > Metrics. Objects should stay near "jobs in the last hour". If they grow, the sweeper is not running: `dc logs worker-fast | grep sweep`, and check the bucket's lifecycle rule (`docker/r2-lifecycle.json`).
6. Sentry quota: a crash loop can send thousands of events. Sentry > Settings > Spike protection is on by default; fix or roll back the cause.

## A service is down

Alert: "Service down", "API errors" or the Sentry uptime monitor.

1. `dc ps` and `dc logs --since 10m <service>`. `dc up -d` starts anything that stopped.
2. The API refuses to start with "Refusing to start in production": a setting in `deploy/.env` is missing; the log lists which.
3. Visitors get Cloudflare error 521/522: Caddy is down or the server is off (`dc ps caddy`, Hetzner console). 526: the origin certificate in `deploy/certs/` is wrong or expired.
4. Memory alert: `docker stats --no-stream`. LibreOffice is capped per container (`CONVERT_MEM`); lower `CONVERT_CONCURRENCY` if the server swaps.

## Disk full

`df -h /`, `docker system df`. Clean old images and build cache: `docker image prune -af && docker builder prune -af`. Logs are capped at 100 MB per container. Postgres grows with accounts and job rows; old job rows are deleted by the sweeper.

## Backups

Nightly at 03:00 UTC to the R2 backups bucket, kept 14 days; a Sentry cron monitor alerts when one is missed. List: `dc exec backup restore.sh`. Test a restore every month into a scratch database: `dc exec -e RESTORE_DB=ope_check backup restore.sh postgres/<file>.dump`. Real restore (overwrites the live database, stop the API first): `dc stop api && dc exec backup restore.sh postgres/<file>.dump && dc start api`.
