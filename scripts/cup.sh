#!/usr/bin/env bash
# Kiem tra mat khau user (mac dinh admin@coteccons.vn / admin123456).
# Dung: bash scripts/cup.sh [email] [password]
# Luu vao /app/uploads (khong dung /tmp - la tmpfs, docker cp ghi khong vao
# duoc dung mount do), roi tu xoa ngay sau khi chay vi thu muc nay duoc
# public qua /uploads/.
set -euo pipefail
DEST=/app/uploads/.cup-$$.cjs
docker compose cp scripts/cup.cjs "api:${DEST}"
docker compose exec api node "$DEST" "$@"
docker compose exec api rm -f "$DEST"
