# deploy/

Production on one server with Docker Compose. Start with [docs/LAUNCH.md](../docs/LAUNCH.md) (setup and what to sign up for) and keep [docs/RUNBOOK.md](../docs/RUNBOOK.md) at hand.

| Path | What |
|---|---|
| `compose.yml` | The stack: caddy, web, api, worker-fast, worker-convert, egress, postgres, redis, backup, prometheus, node-exporter, grafana |
| `.env.example` | Every setting; copy to `.env` on the server |
| `caddy/Caddyfile` | TLS with the Cloudflare origin certificate, Cloudflare-only access, real visitor IPs, security headers |
| `egress/squid.conf` | The workers' only way out: R2 and Sentry |
| `backup/` | Nightly `pg_dump` to R2 and the restore script |
| `monitoring/` | Prometheus scrape config, Grafana dashboard and alert rules (emailed) |
| `r2-cors.json` | CORS rule for the R2 jobs bucket |
| `scripts/setup-server.sh` | One-time server setup (Docker, firewall, SSH, swap, updates) |
| `scripts/deploy.sh` | Pull, build, restart, smoke test; `deploy.sh <commit>` rolls back |
| `scripts/smoke.sh` | Checks a running stack |
| `scripts/cloudflare-ips.sh` | Refreshes Cloudflare's address ranges in `.env` |
