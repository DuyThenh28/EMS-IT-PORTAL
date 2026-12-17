#!/usr/bin/env bash
# Tat ENABLE_TEST_AUTH o ca api va web, dong bo lai .env goc (build-arg),
# roi build lai web (NEXT_PUBLIC_* duoc inline luc build) va restart.
# Dung: bash scripts/test-mode-off.sh
set -euo pipefail
sed -i 's/_AUTH=true/_AUTH=false/' packages/api/.env.production packages/web/.env.production
sed -i '/^NEXT_PUBLIC_ENABLE_TEST_AUTH=/d' .env
echo 'NEXT_PUBLIC_ENABLE_TEST_AUTH=false' >> .env
echo "--- packages/api/.env.production ---"
grep ENABLE_TEST_AUTH packages/api/.env.production
echo "--- packages/web/.env.production ---"
grep ENABLE_TEST_AUTH packages/web/.env.production
docker compose build web
docker compose up -d
