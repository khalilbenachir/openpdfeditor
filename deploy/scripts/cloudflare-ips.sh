#!/usr/bin/env bash
# Prints Cloudflare's current address ranges as one line for CLOUDFLARE_IPS in
# deploy/.env. Cloudflare rarely changes them; run it every few months.
#   deploy/scripts/cloudflare-ips.sh            print
#   deploy/scripts/cloudflare-ips.sh --write    update deploy/.env in place
set -euo pipefail
ips="$(curl -fsS https://www.cloudflare.com/ips-v4; echo; curl -fsS https://www.cloudflare.com/ips-v6)"
line="$(echo "$ips" | grep -v '^$' | tr '\n' ' ' | sed 's/ $//')"
if [[ "${1:-}" == "--write" ]]; then
  env="$(dirname "$0")/../.env"
  sed -i.bak "s#^CLOUDFLARE_IPS=.*#CLOUDFLARE_IPS=\"$line\"#" "$env"
  echo "updated $env (restart caddy: docker compose -f deploy/compose.yml --env-file deploy/.env restart caddy)"
else
  echo "$line"
fi
