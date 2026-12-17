#!/usr/bin/env bash
# Generate Docker secret files for local / production use.
# Run once before: docker compose up

set -euo pipefail
DIR="$(cd "$(dirname "$0")/.." && pwd)/secrets"
mkdir -p "$DIR"

gen() {
  local file="$DIR/$1"
  if [[ -f "$file" ]]; then
    echo "  ⚠️  $1 already exists — skipping"
  else
    openssl rand -base64 32 | tr -d '\n' > "$file"
    chmod 600 "$file"
    echo "  ✅ Generated $1"
  fi
}

echo "Generating secrets in $DIR ..."
gen postgres_password.txt
gen redis_password.txt
echo ""
echo "Done. Keep these files secure and never commit them to git."
