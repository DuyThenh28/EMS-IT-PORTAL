#!/usr/bin/env bash
# Dựng môi trường dev cho module đồng phục và chạy tới lúc xem được trên trình duyệt.
#
#   bash scripts/uniform-dev-up.sh
#
# Script làm gì:
#   1. Kiểm tra Docker engine đã chạy chưa
#   2. Bật postgres + pgbouncer + redis (chỉ 3 service, không dựng api/web/nginx)
#   3. Chờ database sẵn sàng
#   4. Áp migration + sinh Prisma client
#   5. Seed dữ liệu lõi và bảng định mức đồng phục
#   6. Chạy kiểm kê dữ liệu nhân viên
#
# Sau đó chạy `pnpm dev` ở thư mục gốc để bật api + web.
#
# An toàn: chỉ thao tác trên database dev trong Docker. Không đụng dữ liệu thật.
#
# ── SỰ CỐ ĐÃ BIẾT khi dựng DB TỪ ĐẦU ────────────────────────────────────────
# 1. `prisma migrate deploy` chết ở 20260908020000_add_request_step_multi_assignees
#    với lỗi `relation "_RequestStepAssignees" already exists`.
#    Lý do: migration 20260907180000 đã tạo đúng bảng đó (bản idempotent), migration
#    20260908020000 tạo lại lần nữa (bản Prisma sinh thô). Hai file vào repo cùng một
#    commit import từ GitLab nên DB thật không bị — chỉ DB dựng mới mới chết.
#    Cách qua (chỉ DB dev): schema sau khi áp là giống hệt, nên đánh dấu đã áp:
#      pnpm --filter @ctd/api exec prisma migrate resolve #        --applied 20260908020000_add_request_step_multi_assignees
#    Sửa gốc thì phải viết lại file migration 20260908020000 cho idempotent — việc đó
#    đụng lịch sử migration đã chạy production, cần cân nhắc riêng.
#
# 2. Web chạy HTTPS, cần nginx/certs/{key,cert}.pem. Chưa có thì sinh chứng chỉ tự ký:
#      cd nginx/certs && openssl req -x509 -nodes -days 825 -newkey rsa:2048 #        -keyout key.pem -out cert.pem -config openssl.cnf
# ─────────────────────────────────────────────────────────────────────────────

set -euo pipefail
cd "$(dirname "$0")/.."

# Docker Desktop trên Windows thường không thêm docker vào PATH của Git Bash.
DOCKER_BIN="$HOME/AppData/Local/Programs/DockerDesktop/resources/bin"
[[ -d "$DOCKER_BIN" ]] && export PATH="$PATH:$DOCKER_BIN"

# pnpm cài qua corepack shim (không có quyền admin để ghi vào C:\Program Files\nodejs)
# cũng không nằm trong PATH mặc định. Dùng shim ở thư mục người dùng nếu có.
PNPM_SHIM="$HOME/AppData/Local/pnpm-shim"
[[ -d "$PNPM_SHIM" ]] && export PATH="$PATH:$PNPM_SHIM"
export COREPACK_ENABLE_DOWNLOAD_PROMPT=0

command -v pnpm >/dev/null 2>&1 || {
  cat >&2 <<'MSG'
✗ Không tìm thấy pnpm.

  Node đã có corepack sẵn. Cài shim vào thư mục người dùng (không cần admin),
  chạy trong PowerShell:
    corepack enable --install-directory "$env:LOCALAPPDATA\pnpm-shim"
  Rồi chạy lại script này.
MSG
  exit 1
}

COMPOSE=(docker compose -f docker-compose.yml -f docker-compose.local.yml)
API=(pnpm --filter @ctd/api)

step() { printf "\n\033[1;36m▶ %s\033[0m\n" "$1"; }
fail() { printf "\n\033[1;31m✗ %s\033[0m\n" "$1" >&2; exit 1; }

# ─── 1. Docker ───────────────────────────────────────────────────────────────
step "Kiểm tra Docker engine"
command -v docker >/dev/null 2>&1 || fail "Không tìm thấy lệnh docker. Mở Docker Desktop rồi chạy lại."

if ! docker info >/dev/null 2>&1; then
  cat >&2 <<'MSG'
✗ Docker engine chưa chạy.

  Nếu Docker Desktop báo "stopped" và `wsl --version` nói chưa cài WSL:
    1. Mở PowerShell với quyền Administrator
    2. wsl --install
    3. Khởi động lại máy
    4. Mở Docker Desktop, chờ biểu tượng chuyển xanh
    5. Chạy lại script này
MSG
  exit 1
fi
echo "  ✓ Engine: $(docker version --format '{{.Server.Version}}')"

# ─── 2. Secrets ──────────────────────────────────────────────────────────────
step "Kiểm tra secrets"
[[ -f secrets/postgres_password.txt ]] || fail "Thiếu secrets/postgres_password.txt — chạy: bash scripts/generate-secrets.sh"
[[ -f secrets/redis_password.txt ]] || fail "Thiếu secrets/redis_password.txt — chạy: bash scripts/generate-secrets.sh"

# PgBouncer xác thực bằng biến môi trường, Postgres bằng file secret.
# Hai giá trị lệch nhau thì pgbouncer kết nối được nhưng báo "password authentication failed"
# rất khó đoán — kiểm trước cho chắc.
ENV_PW="$(grep '^PGBOUNCER_DB_PASSWORD=' .env 2>/dev/null | cut -d= -f2- || true)"
SECRET_PW="$(cat secrets/postgres_password.txt)"
if [[ -n "$ENV_PW" && "$ENV_PW" != "$SECRET_PW" ]]; then
  fail "PGBOUNCER_DB_PASSWORD trong .env KHÁC secrets/postgres_password.txt.
   PgBouncer sẽ báo lỗi xác thực. Sửa một trong hai cho khớp rồi chạy lại."
fi
echo "  ✓ Secrets khớp nhau"

# ─── 3. Hạ tầng ──────────────────────────────────────────────────────────────
step "Bật postgres + pgbouncer + redis"
"${COMPOSE[@]}" up -d postgres pgbouncer redis

step "Chờ database sẵn sàng"
for i in $(seq 1 60); do
  if "${COMPOSE[@]}" exec -T postgres pg_isready -U ems_app -d ems_db >/dev/null 2>&1; then
    echo "  ✓ Postgres sẵn sàng sau ${i}s"
    break
  fi
  [[ $i -eq 60 ]] && fail "Postgres không lên sau 60s. Xem log: ${COMPOSE[*]} logs postgres"
  sleep 1
done

# ─── 4. Schema ───────────────────────────────────────────────────────────────
step "Sinh Prisma client"
"${API[@]}" run db:generate

step "Áp migration"
# migrate deploy dùng DIRECT_DATABASE_URL (nối thẳng Postgres) vì PgBouncer ở chế độ
# transaction pooling không chạy được DDL.
"${API[@]}" run db:migrate

# ─── 5. Dữ liệu ──────────────────────────────────────────────────────────────
step "Seed dữ liệu lõi (phòng ban + tài khoản admin)"
"${API[@]}" run db:seed

step "Seed danh mục & bảng định mức đồng phục"
"${API[@]}" run db:seed-uniform

# ─── 6. Kiểm kê ──────────────────────────────────────────────────────────────
step "Kiểm kê dữ liệu nhân viên"
# Chưa đồng bộ Power Automate thì bảng asset_employees rỗng — script sẽ báo rõ,
# không phải lỗi.
"${API[@]}" run uniform:audit || true

cat <<'DONE'

═══════════════════════════════════════════════════════════════════════
  XONG. Bước tiếp theo:

    pnpm dev                     # bật api (3001) + web (3003, HTTPS)

  Rồi mở (trình duyệt sẽ cảnh báo chứng chỉ tự ký — bấm "Advanced → Proceed"):
    https://localhost:3003/uniform            Yêu cầu đồng phục
    https://localhost:3003/uniform/policies   Chính sách  ← KÍCH HOẠT Ở ĐÂY

  ⚠️ Hai chính sách đang ở trạng thái DRAFT. Engine TỪ CHỐI tính định mức
     cho tới khi bấm "Kích hoạt" ở màn hình Chính sách.

  ⚠️ Danh sách nhân viên lấy từ Power Automate. Nếu chưa đồng bộ, vào
     /assets/sync bấm "Nhân viên" trước, nếu không màn hình tra cứu sẽ rỗng.

  Dừng hạ tầng:
    docker compose -f docker-compose.yml -f docker-compose.local.yml down
═══════════════════════════════════════════════════════════════════════
DONE
