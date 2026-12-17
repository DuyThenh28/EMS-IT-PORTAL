#!/usr/bin/env bash
# Dien SYNC_ORGS_OLD_URL / SYNC_ORGS_NEW_URL / SYNC_EMPLOYEES_URL / SYNC_API_KEY
# vao packages/api/.env.production tu 1 file "key=value" (khong commit secret
# vao git). Chay tren HOST (khong phai trong container).
#
# Dung awk thay vi sed -i "s|...|${VAL}|" vi cac URL Power Automate co ky tu
# "&" - trong phan replacement cua sed, "&" nghia la "toan bo chuoi khop",
# nen se bi sed tu chen lai ten bien vao giua URL, pha hong URL (da gap loi
# nay thuc te: PA tra ve 400 ApiVersionInvalid vi URL bi chen chu rac).
#
# Dung: bash scripts/set-sync.sh /tmp/sync.env
set -euo pipefail
SRC="${1:?Dung: bash scripts/set-sync.sh <duong-dan-file-sync.env>}"
FILE=packages/api/.env.production

get() { grep "^$1=" "$SRC" | cut -d= -f2-; }

ORGS_OLD=$(get SYNC_ORGS_OLD_URL)
ORGS_NEW=$(get SYNC_ORGS_NEW_URL)
EMPLOYEES=$(get SYNC_EMPLOYEES_URL)
API_KEY=$(get SYNC_API_KEY)

awk -v old="$ORGS_OLD" -v new="$ORGS_NEW" -v emp="$EMPLOYEES" -v key="$API_KEY" '
  /^SYNC_ORGS_OLD_URL=/  { print "SYNC_ORGS_OLD_URL=" old;  next }
  /^SYNC_ORGS_NEW_URL=/  { print "SYNC_ORGS_NEW_URL=" new;  next }
  /^SYNC_EMPLOYEES_URL=/ { print "SYNC_EMPLOYEES_URL=" emp; next }
  /^SYNC_API_KEY=/       { print "SYNC_API_KEY=" key;       next }
  { print }
' "$FILE" > "${FILE}.tmp" && mv "${FILE}.tmp" "$FILE"

echo "Da dien xong SYNC_* vao $FILE"
grep "^SYNC_" "$FILE" | sed 's/=.*/=(da dien)/'
