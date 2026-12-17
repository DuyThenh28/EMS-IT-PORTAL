#!/bin/sh
set -eu

password="$(tr -d '\r\n' < /run/secrets/redis_password)"
if [ -z "$password" ]; then
  echo "redis_password secret is empty" >&2
  exit 1
fi
response="$(REDISCLI_AUTH="$password" redis-cli -h 127.0.0.1 -p 6379 --raw ping 2>/dev/null)"

test "$response" = "PONG"
