#!/usr/bin/env bash
# Deploys the commit that is checked out (or the one given) on this server.
#   deploy/scripts/deploy.sh            pull main, build, restart, check
#   deploy/scripts/deploy.sh <commit>   deploy that commit (also how to roll back)
# Run from the repo root as the deploy user.
set -euo pipefail
cd "$(dirname "$0")/../.."
compose() { docker compose -f deploy/compose.yml --env-file deploy/.env "$@"; }

[[ -f deploy/.env ]] || { echo "deploy/.env is missing (copy deploy/.env.example)"; exit 1; }
[[ -f deploy/certs/origin.pem && -f deploy/certs/origin.key ]] || { echo "deploy/certs/origin.pem and origin.key are missing (Cloudflare Origin CA)"; exit 1; }

git fetch --quiet origin
target="${1:-origin/main}"
git checkout --quiet --detach "$target"
release="$(git rev-parse --short HEAD)"
echo "deploying $release"
sed -i.bak "s/^RELEASE=.*/RELEASE=$release/" deploy/.env
grep -q '^RELEASE=' deploy/.env || echo "RELEASE=$release" >> deploy/.env

# Build first, while the old version keeps serving.
compose build --pull
compose up -d --remove-orphans
compose ps

deploy/scripts/smoke.sh
echo "deployed $release. Roll back with: deploy/scripts/deploy.sh <previous commit>"
