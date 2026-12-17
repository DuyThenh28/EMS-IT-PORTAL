#!/usr/bin/env bash
# deploy.sh — one-command production deploy for IT Request Portal (EMS)
# Chạy trên server Ubuntu 22.04, sau khi đã: git clone git@code.vsol.vn:khainv/ems.git
#
# Dùng:
#   ./deploy.sh <domain-or-ip>
#   ví dụ: ./deploy.sh 10.0.5.20
#          ./deploy.sh portal.coteccons.vn
#
# Lần đầu chạy sẽ tạo secrets + .env.production template (ENABLE_TEST_AUTH=true,
# không cần Azure AD / Power Automate để chạy test) rồi DỪNG lại. Chạy lại lần 2
# để build + up + migrate + seed. Trước khi dùng thật: điền Azure AD (SSO) và
# POWERAUTOMATE_EMAIL_URL (gửi mail) trong packages/{api,web}/.env.production.

set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"

HOST="${1:-}"
if [[ -z "$HOST" ]]; then
  echo "Cách dùng: ./deploy.sh <domain-hoặc-ip-cua-server>"
  exit 1
fi

echo "==> Kiểm tra Docker..."
if ! command -v docker &>/dev/null; then
  echo "Docker chưa cài. Cài Docker Engine + Compose plugin:"
  cat <<'EOF'
  curl -fsSL https://get.docker.com | sh
  sudo usermod -aG docker $USER   # rồi logout/login lại
EOF
  exit 1
fi
if ! docker compose version &>/dev/null; then
  echo "Thiếu docker compose plugin (v2). Cài: sudo apt install docker-compose-plugin"
  exit 1
fi

mkdir -p backups nginx/certs secrets

echo "==> Bước 1: Secrets..."
NEW_SECRETS=false
gen_secret() {
  local file="secrets/$1"
  if [[ ! -f "$file" ]]; then
    openssl rand -hex 20 | tr -d '\n' > "$file"
    # 644 not 600: these are bind-mounted into containers running as fixed
    # numeric UIDs (redis=999, etc.) that don't match the host user running
    # this script — 600 makes the file unreadable inside those containers.
    # Isolation comes from Docker's mount namespace, not host permission bits.
    chmod 644 "$file"
    echo "    tạo mới: $file"
    NEW_SECRETS=true
  fi
}
gen_secret postgres_password.txt
gen_secret redis_password.txt

PG_PASS=$(cat secrets/postgres_password.txt)
REDIS_PASS=$(cat secrets/redis_password.txt)
export PGBOUNCER_DB_PASSWORD="$PG_PASS"
# Also persist to .env (git-ignored) so PGBOUNCER_DB_PASSWORD is picked up by
# `docker compose` automatically in future shells too — not just this script's
# own process (`export` alone only lives for this run).
echo "PGBOUNCER_DB_PASSWORD=${PG_PASS}" > .env

echo "==> Bước 2: SSL certificate (self-signed, sửa lại nếu dùng Let's Encrypt)..."
if [[ ! -f nginx/certs/cert.pem || ! -f nginx/certs/key.pem ]]; then
  openssl req -x509 -nodes -days 825 -newkey rsa:2048 \
    -keyout nginx/certs/key.pem \
    -out nginx/certs/cert.pem \
    -subj "/C=VN/O=Coteccons/CN=${HOST}" \
    -addext "subjectAltName=DNS:${HOST},IP:${HOST}" 2>/dev/null || \
  openssl req -x509 -nodes -days 825 -newkey rsa:2048 \
    -keyout nginx/certs/key.pem \
    -out nginx/certs/cert.pem \
    -subj "/C=VN/O=Coteccons/CN=${HOST}"
  # nginx container has cap_drop:ALL without DAC_OVERRIDE, so even its root
  # user can't bypass a restrictive umask (e.g. 077) on this key file —
  # make it readable, same reasoning as the secrets/ files above.
  chmod 644 nginx/certs/key.pem nginx/certs/cert.pem
  echo "    tạo mới: nginx/certs/cert.pem + key.pem (CN=${HOST})"
fi

echo "==> Bước 3: .env.production files..."
API_ENV="packages/api/.env.production"
WEB_ENV="packages/web/.env.production"

if [[ ! -f "$API_ENV" ]]; then
  INTERNAL_SECRET=$(openssl rand -base64 32)
  TRACK_SECRET=$(openssl rand -base64 32)
  cat > "$API_ENV" <<EOF
DATABASE_URL="postgresql://ems_app:${PG_PASS}@pgbouncer:5432/ems_db?pgbouncer=true&connection_limit=1"
DIRECT_DATABASE_URL="postgresql://ems_app:${PG_PASS}@postgres:5432/ems_db"
REDIS_URL="redis://:${REDIS_PASS}@redis:6379"
INTERNAL_API_SECRET="${INTERNAL_SECRET}"
PUBLIC_TRACK_TOKEN_SECRET="${TRACK_SECRET}"

# Cho phép /api/internal/users/by-email — API tự kiểm tra biến này, phải khớp
# với ENABLE_TEST_AUTH bên packages/web/.env.production hoặc test-mode sẽ báo
# CredentialsSignin dù web đã bật test-mode. Đổi về false trước khi dùng thật.
ENABLE_TEST_AUTH=true

# ─── Điền sau khi cấu hình Power Automate (chưa cần để deploy test) ───────
# Gửi mail (approve/complete/claim/status) — bắt buộc để gửi mail thật, để trống thì mail sẽ lỗi khi gửi (không crash app)
POWERAUTOMATE_EMAIL_URL=
# Teams notify khi đổi trạng thái / cảnh báo SLA — để trống thì worker Teams tự bỏ qua job, không lỗi
PA_TEAMS_WEBHOOK_URL=
PA_SLA_WEBHOOK_URL=
PA_NEW_REQUEST_FORM_URL=
# Đồng bộ CMDB (org/nhân sự) qua Power Automate — để trống nếu chưa dùng
SYNC_API_KEY=
SYNC_ORGS_OLD_URL=
SYNC_ORGS_NEW_URL=
SYNC_EMPLOYEES_URL=
# Tự sinh tiêu đề request bằng AI (tuỳ chọn)
AI_API_KEY=

ALLOWED_ORIGINS=https://${HOST}
ALLOWED_EMAIL_DOMAINS=coteccons.vn,unicons.vn,vsol.vn
HOLIDAY_DATES=2026-01-01,2026-04-30,2026-05-01,2026-09-02

PORT=3001
FRONTEND_URL=https://${HOST}
NODE_ENV=production
LOG_LEVEL=info
EOF
  echo "    tạo mới: $API_ENV — điền POWERAUTOMATE_EMAIL_URL / PA_*_WEBHOOK_URL trước khi dùng thật (không bắt buộc để chạy test)"
  NEW_SECRETS=true
fi

if [[ ! -f "$WEB_ENV" ]]; then
  # dùng lại INTERNAL_API_SECRET vừa tạo ở trên nếu có, không thì đọc lại từ file api
  INTERNAL_SECRET=$(grep '^INTERNAL_API_SECRET=' "$API_ENV" | cut -d'"' -f2)
  NEXTAUTH_SECRET=$(openssl rand -base64 32)
  cat > "$WEB_ENV" <<EOF
NEXTAUTH_SECRET="${NEXTAUTH_SECRET}"
NEXTAUTH_URL="https://${HOST}"

# ─── Điền sau khi có Azure Portal > App registrations (chưa cần để deploy test) ─
AZURE_AD_CLIENT_ID="CHANGE_ME"
AZURE_AD_CLIENT_SECRET="CHANGE_ME"
AZURE_AD_TENANT_ID="CHANGE_ME"

BACKEND_URL="http://api:3001"
INTERNAL_API_SECRET="${INTERNAL_SECRET}"

# Cho phép đăng nhập bằng email có sẵn trong DB (không cần mật khẩu/Azure AD) — CHỈ dùng để test.
# Đổi về false trước khi đưa cho người dùng thật, rồi điền AZURE_AD_* ở trên.
ENABLE_TEST_AUTH=false
NEXT_PUBLIC_ENABLE_TEST_AUTH=false
EOF
  echo "    tạo mới: $WEB_ENV — ENABLE_TEST_AUTH=false (đăng nhập test bằng email seed, vd admin@coteccons.vn). Điền AZURE_AD_* + đổi về false trước khi dùng thật."
  NEW_SECRETS=true
fi

# NEXT_PUBLIC_* vars must be baked in at `docker compose build` time (Next.js
# inlines them into the static JS bundle) — sync from $WEB_ENV into the root
# .env file every run so a manual edit there (e.g. flipping ENABLE_TEST_AUTH
# to false before going live) takes effect on the next build, not just the
# .env.production copy the server reads at runtime.
TEST_AUTH_VALUE=$(grep '^ENABLE_TEST_AUTH=' "$WEB_ENV" | cut -d= -f2)
echo "NEXT_PUBLIC_ENABLE_TEST_AUTH=${TEST_AUTH_VALUE:-false}" >> .env

if $NEW_SECRETS; then
  echo ""
  echo "=================================================================="
  echo " Đã tạo secrets + .env.production lần đầu."
  echo " Không cần điền gì thêm để chạy TEST (ENABLE_TEST_AUTH=true, đăng nhập"
  echo " bằng email seed sẵn, vd admin@coteccons.vn — xem HUONG_DAN_SU_DUNG.md)."
  echo " Trước khi dùng THẬT, mở và điền:"
  echo "   - $API_ENV   (POWERAUTOMATE_EMAIL_URL, PA_*_WEBHOOK_URL)"
  echo "   - $WEB_ENV   (AZURE_AD_CLIENT_ID/SECRET/TENANT_ID, rồi đổi ENABLE_TEST_AUTH=false)"
  echo " Chạy lại để build + up + migrate + seed: ./deploy.sh ${HOST}"
  echo "=================================================================="
  exit 0
fi

echo "==> Bước 4: Build images (--no-cache)..."
docker compose build --no-cache

echo "==> Bước 5: docker compose up -d..."
docker compose up -d

echo "==> Bước 6: Chờ api + web healthy..."
HEALTHY=false
for i in $(seq 1 40); do
  API_STATUS=$(docker compose ps --format '{{.Service}} {{.Health}}' | awk '$1=="api"{print $2}')
  WEB_STATUS=$(docker compose ps --format '{{.Service}} {{.Health}}' | awk '$1=="web"{print $2}')
  if [[ "$API_STATUS" == "healthy" && "$WEB_STATUS" == "healthy" ]]; then
    echo "    api + web: healthy"
    HEALTHY=true
    break
  fi
  echo "    ... đang chờ (api=$API_STATUS web=$WEB_STATUS) [$i/40]"
  sleep 10
done

if ! $HEALTHY; then
  echo ""
  echo "LỖI: api/web chưa healthy sau ~6-7 phút (api=$API_STATUS web=$WEB_STATUS)."
  echo "Xem log để tìm nguyên nhân trước khi chạy migrate:"
  echo "  docker compose logs api --tail=80"
  echo "  docker compose logs web --tail=80"
  echo "  docker compose ps"
  exit 1
fi

echo "==> Bước 7: Chạy database migrations..."
# npx không có trong image production (đã gỡ để giảm kích thước/bề mặt tấn
# công) — dùng thẳng binary đã cài. Container api cũng tự chạy migrate deploy
# mỗi lần start (xem CMD trong Dockerfile), bước này chỉ để xác nhận rõ ràng.
docker compose exec -T api node_modules/.bin/prisma migrate deploy --schema=./prisma/schema.prisma

if [[ ! -f secrets/.seeded ]]; then
  echo "==> Bước 8: Seed dữ liệu ban đầu (chỉ chạy 1 lần)..."
  # `prisma db seed` cần ts-node (không có trong image prod) — chạy bản đã
  # compile sẵn (xem tsconfig.seed.json trong api Dockerfile) bằng node thường.
  docker compose exec -T api node dist/prisma/seed.js && touch secrets/.seeded
fi

echo ""
echo "Xong. Truy cập: https://${HOST}"
echo "Xem log:  docker compose logs -f"
echo "Trạng thái: docker compose ps"
