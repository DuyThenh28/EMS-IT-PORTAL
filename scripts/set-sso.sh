#!/usr/bin/env bash
# Dien AZURE_AD_CLIENT_ID/SECRET/TENANT_ID vao packages/web/.env.production
# tu 1 file "key=value" (khong commit gia tri that vao git). Chay tren HOST
# (khong phai trong container - file .env.production nam o host).
#
# Dung awk thay vi sed -i "s|...|${VAL}|" - neu gia tri (vd client secret)
# co ky tu "&" thi phan replacement cua sed se hieu "&" la "toan bo chuoi
# khop" va tu chen rac vao gia tri, lam sai secret (da gap loi tuong tu voi
# scripts/set-sync.sh, sua luon o day cho chac).
#
# Dung: bash scripts/set-sso.sh /tmp/sso.env
set -euo pipefail
SRC="${1:?Dung: bash scripts/set-sso.sh <duong-dan-file-sso.env>}"
FILE=packages/web/.env.production

CLIENT_ID=$(grep '^CLIENT_ID=' "$SRC" | cut -d= -f2-)
CLIENT_SECRET=$(grep '^CLIENT_SECRET=' "$SRC" | cut -d= -f2-)
TENANT_ID=$(grep '^TENANT_ID=' "$SRC" | cut -d= -f2-)

awk -v id="$CLIENT_ID" -v secret="$CLIENT_SECRET" -v tenant="$TENANT_ID" '
  /^AZURE_AD_CLIENT_ID=/     { print "AZURE_AD_CLIENT_ID=\"" id "\"";         next }
  /^AZURE_AD_CLIENT_SECRET=/ { print "AZURE_AD_CLIENT_SECRET=\"" secret "\""; next }
  /^AZURE_AD_TENANT_ID=/     { print "AZURE_AD_TENANT_ID=\"" tenant "\"";     next }
  { print }
' "$FILE" > "${FILE}.tmp" && mv "${FILE}.tmp" "$FILE"

echo "Da dien xong AZURE_AD_* vao $FILE"
grep '^AZURE_AD_CLIENT_ID=\|^AZURE_AD_TENANT_ID=' "$FILE"
