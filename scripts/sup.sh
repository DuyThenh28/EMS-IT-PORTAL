#!/usr/bin/env bash
# Set mat khau user (mac dinh admin@coteccons.vn / admin123456).
# Dung: bash scripts/sup.sh [email] [password]
set -euo pipefail
DEST=/app/uploads/.sup-$$.cjs
docker compose cp scripts/sup.cjs "api:${DEST}"
docker compose exec api node "$DEST" "$@"
docker compose exec api rm -f "$DEST"
