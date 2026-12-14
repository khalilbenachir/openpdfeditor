#!/usr/bin/env bash
# Checks a running stack from the server itself (inside the Docker network)
# and, when DOMAIN resolves, from the internet through Cloudflare.
set -euo pipefail
cd "$(dirname "$0")/../.."
compose() { docker compose -f deploy/compose.yml --env-file deploy/.env "$@"; }
# shellcheck disable=SC1091
DOMAIN="$(grep '^DOMAIN=' deploy/.env | cut -d= -f2)"
fail=0
check() { if eval "$2" >/dev/null 2>&1; then echo "ok    $1"; else echo "FAIL  $1"; fail=1; fi; }

for i in $(seq 1 60); do
  [[ "$(compose ps --format '{{.Health}}' api web | grep -c healthy)" == 2 ]] && break
  sleep 2
done
check "api healthy" "compose exec -T api node -e \"fetch('http://localhost:4000/health').then(r=>process.exit(r.ok?0:1))\""
check "web healthy" "compose exec -T web node -e \"fetch('http://localhost:3000/en').then(r=>process.exit(r.ok?0:1))\""
check "workers connected (fast, convert)" "compose exec -T api node -e \"fetch('http://localhost:9464/metrics').then(r=>r.text()).then(t=>process.exit(/ope_queue_workers\\{queue=\\\"fast\\\"\\} [1-9]/.test(t)&&/ope_queue_workers\\{queue=\\\"convert\\\"\\} [1-9]/.test(t)?0:1))\""
check "worker reaches storage through the proxy" "compose exec -T worker-fast node -e \"fetch(process.env.S3_ENDPOINT).then(()=>process.exit(0),()=>process.exit(1))\""
check "egress proxy refuses other hosts" "! compose exec -T worker-fast node -e \"fetch('https://example.com').then(()=>process.exit(0),()=>process.exit(1))\""
if getent hosts "$DOMAIN" >/dev/null; then
  check "https://$DOMAIN/en" "curl -fsS -o /dev/null https://$DOMAIN/en"
  check "https://api.$DOMAIN/health" "curl -fsS https://api.$DOMAIN/health"
  check "origin refuses direct visits" "! curl -fsS -m 5 -o /dev/null --resolve $DOMAIN:443:$(curl -fsS -4 https://ifconfig.me 2>/dev/null || echo 127.0.0.1) https://$DOMAIN/en"
fi
exit $fail
