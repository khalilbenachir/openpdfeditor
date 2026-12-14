# Launch (Phase 11)

How the site runs in production, the decisions taken for launch, and the steps only the owner can do (accounts, payments, keys). Day-to-day problems: [RUNBOOK.md](RUNBOOK.md).

## How it runs

```
visitor ── Cloudflare (DNS, CDN, WAF, Turnstile) ──> Hetzner server, Docker Compose (deploy/compose.yml)
                                                     caddy :443 ─> web  (Next.js, openpdfeditor.com)
                                                                └> api  (NestJS, api.openpdfeditor.com)
                                                     api ─> postgres, redis ─> worker-fast, worker-convert
                                                     workers ─> egress proxy ─> R2 and Sentry only
browser ── presigned links ──> Cloudflare R2 (uploads and downloads never pass through the server)
```

- One Hetzner Cloud server runs everything: Caddy, the website, the API, Postgres, Redis, both workers, backups, Prometheus and Grafana.
- Cloudflare proxies both hostnames. Caddy accepts only Cloudflare's addresses, uses a Cloudflare Origin CA certificate, and takes the visitor's IP from `CF-Connecting-IP` (rate limits are per visitor, not per Cloudflare edge).
- Workers have no internet. A Squid proxy lets them reach R2 and Sentry only, so a malicious Word file cannot call out from LibreOffice.
- Errors go to Sentry from the browser (through the site itself, so ad blockers do not drop them), the Next.js server, the API and the workers. Reports carry the error and stack only: no files, IPs, cookies, headers or query strings.
- Metrics (queue length, workers per queue, job times, failures, refusals, budget, CPU, memory, disk) go to Prometheus; Grafana shows them and emails alerts. Each alert links to a section of the runbook.
- Postgres is dumped nightly to a separate R2 bucket (14 days) with a Sentry cron check-in, so a missed backup alerts.
- The API refuses to start in production while a development value is left in place (no Turnstile secret, default storage keys, fake billing, no SMTP, http origins).

## Decisions for launch

| Question | Decision | Why |
|---|---|---|
| Website on Cloudflare Workers or on the server | On the server (Next.js standalone in Docker), behind Cloudflare's CDN | One place to deploy and debug; no adapter between Next.js 16 and Workers; static files are still cached at Cloudflare's edge. Move later if traffic needs it. |
| One server or two | One Hetzner CPX42 (8 vCPU, 16 GB) to start, about €20 to €30 a month | Most tools run in the browser; the server only converts Word files and handles very large files. The compose file sets per-worker CPU and memory caps, and the workers can move to a second server later. |
| Region | Hetzner Falkenstein or Nuremberg (Germany), R2 with the EU jurisdiction | Main audience is Europe, the Arab world and Latin America; Germany is close to Europe and North Africa, and EU storage keeps GDPR simple. |
| Device size limit before server fallback | Keep the current limits: 200 MB for Edit PDF, 100 MB for page tools; above that the server takes over (up to 500 MB a file) | Load tests and the Phase 8 E2E tests show the browser handles these sizes; revisit with Sentry's out-of-memory reports from phones. |
| Load test targets | API create call p95 under 300 ms at 100 calls/s; Word to PDF p95 under 30 s | See `loadtest/README.md` for the numbers measured before launch. |
| Builds | Built on the server by `deploy/scripts/deploy.sh`; GitHub Actions stays manual | Matches "no automatic builds while developing". Turning CI back on for pushes to main is a later step, asked first. |

## What only you can do

Do these in order. Anything marked **costs money** is your call.

### 1. Domain and Cloudflare
1. Buy `openpdfeditor.com` (**costs money**, about €11 a year at Namecheap). Add the site to a Cloudflare account (free plan) and switch the domain's nameservers to Cloudflare.
2. SSL/TLS: mode **Full (strict)**; Edge Certificates: Always Use HTTPS on, minimum TLS 1.2, HSTS on.
3. SSL/TLS > Origin Server > Create Certificate for `openpdfeditor.com, *.openpdfeditor.com` (15 years). Save the two texts as `deploy/certs/origin.pem` and `deploy/certs/origin.key` on the server.
4. DNS (after the server exists): `A openpdfeditor.com`, `A api`, `A www` to the server's IPv4 (plus `AAAA` for IPv6), all **proxied** (orange cloud).
5. Turnstile: add a widget for `openpdfeditor.com`, mode "Managed". Copy the site key and secret into `deploy/.env`.
6. Security > WAF:
   - Managed rules: turn on the Cloudflare Free Managed Ruleset.
   - Rate limiting rule (the free plan has one): hostname `api.openpdfeditor.com` and method POST and path starts with `/jobs` or `/auth`, 20 requests per 10 seconds per IP, action Block for 10 seconds.
   - Custom rule: skip all security features for `api.openpdfeditor.com/billing/webhook` (Paddle must always get through).
   - Bot Fight Mode: leave **off**; it challenges API calls and the Paddle webhook. Turnstile already guards server jobs.
7. R2 (**costs money** above the free tier: 10 GB stored, 1 M writes and 10 M reads a month free; expected well inside it):
   - Create bucket `ope-jobs` with location **EU**. Add the CORS rule from `deploy/r2-cors.json` and the lifecycle rule from `docker/r2-lifecycle.json` (delete `jobs/` after 1 day).
   - Create bucket `ope-backups` (EU), with no public access.
   - Create two R2 API tokens, "Object Read & Write", each limited to one bucket. Put them in `deploy/.env`.
8. Cache: Caching > Configuration > leave defaults (Next.js marks its static files immutable; Cloudflare caches them by extension).

### 2. Server (Hetzner)
1. Create a Hetzner Cloud project, then a server (**costs money**): CPX42, Ubuntu 24.04, location Falkenstein or Nuremberg, your SSH key, IPv4 on, Backups on (+20%, daily server snapshots on top of the database dumps).
2. Hetzner Cloud Firewall: allow inbound 22 from your IP only, 80 and 443 from anywhere (Caddy drops non-Cloudflare visitors itself).
3. As root: `bash setup-server.sh "<your SSH public key>"` (`deploy/scripts/setup-server.sh`). From then on log in as `deploy`.
4. `git clone https://github.com/khalilbenachir/openpdfeditor.git && cd openpdfeditor`, `cp deploy/.env.example deploy/.env`, fill it in (step 3 below), add the certificate files, then `deploy/scripts/deploy.sh`. It builds, starts, and runs `deploy/scripts/smoke.sh`.

### 3. Keys for `deploy/.env`
- Random values: `POSTGRES_PASSWORD`, `IP_SALT`, `GRAFANA_ADMIN_PASSWORD` (`openssl rand -base64 32 | tr -d '/+=' | cut -c1-32`).
- Email (sign-in links and alert emails): an SMTP provider such as Postmark, Brevo or Amazon SES (**may cost money**), with the domain verified (SPF and DKIM records in Cloudflare DNS). `SMTP_URL`, `MAIL_FROM`, and the same account for `GRAFANA_SMTP_*`. `ALERT_EMAIL` is where alerts go.
- Google sign-in: Google Cloud console, OAuth client "Web", redirect URI `https://api.openpdfeditor.com/auth/google/callback`.
- Paddle: API key, webhook secret (destination `https://api.openpdfeditor.com/billing/webhook`), client-side token, the two price ids. Start with `PADDLE_ENV=sandbox` and sandbox keys, switch to production once Paddle approves the account.
- Sentry (free Developer plan is enough to start): two projects, "Next.js" (`SENTRY_DSN_WEB`) and "Node.js" (`SENTRY_DSN_SERVER`). Data region EU if offered. Then:
  - Alerts: the default "new issue" email alert on both projects.
  - Crons: a monitor "postgres-backup", schedule daily 03:00 UTC, grace 60 minutes. Copy its check-in URL (without `?status=`) into `SENTRY_CRON_URL`.
  - Uptime: monitors for `https://openpdfeditor.com/en` and `https://api.openpdfeditor.com/health`.
  - Optional: an auth token (`SENTRY_AUTH_TOKEN`, `SENTRY_ORG`, `SENTRY_PROJECT_WEB`) so browser errors show original source lines.

### 4. Before announcing
1. Run the load tests against the live API once, at night, with limits raised for your IP only for the test (`loadtest/README.md`), then put the limits back.
2. Restore drill: `dc exec -e RESTORE_DB=ope_check backup restore.sh postgres/<newest>.dump`.
3. Walk through Edit PDF and the 9 tools on a phone and a laptop on the real domain; trigger one error on purpose and see it in Sentry.
4. Privacy page: a "Services we use" section now names Cloudflare, Sentry and Paddle. The French, Spanish, Portuguese, Dutch and Arabic texts are machine drafts; have them checked like the other Phase 9 pages.

## Later
- Turn CI back on for pushes to main and build images in GitHub Actions (to GHCR) instead of on the server, once deploys are regular. Ask first.
- Second server for workers when the convert queue stays busy (Grafana "Wait before start").
