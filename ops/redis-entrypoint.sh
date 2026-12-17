#!/bin/sh
set -eu

password="$(tr -d '\r\n' < /run/secrets/redis_password)"
if [ -z "$password" ]; then
  echo "redis_password secret is empty" >&2
  exit 1
fi
escaped_password="$(printf '%s' "$password" | sed 's/[\\"]/\\&/g')"
config_file="/tmp/redis.conf"

umask 077
cat > "$config_file" <<EOF
requirepass "$escaped_password"
maxmemory 256mb
maxmemory-policy noeviction
save ""
bind 0.0.0.0
EOF

exec redis-server "$config_file"
