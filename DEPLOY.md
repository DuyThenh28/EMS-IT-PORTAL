# Hướng dẫn Deploy — IT Request Portal (EMS)

> Cập nhật lần cuối: 2026-06-22

---

## Mục lục

1. [Yêu cầu server](#1-yêu-cầu-server)
2. [Chuẩn bị lần đầu](#2-chuẩn-bị-lần-đầu)
3. [Cấu hình secrets](#3-cấu-hình-secrets)
4. [Cấu hình biến môi trường](#4-cấu-hình-biến-môi-trường)
5. [SSL Certificate](#5-ssl-certificate)
6. [Deploy lần đầu](#6-deploy-lần-đầu)
7. [Cập nhật / Redeploy](#7-cập-nhật--redeploy)
8. [Database migrations](#8-database-migrations)
9. [Kiểm tra sau deploy](#9-kiểm-tra-sau-deploy)
10. [Xoay secrets (Secret Rotation)](#10-xoay-secrets-secret-rotation)
11. [Backup & Restore](#11-backup--restore)
12. [Troubleshooting](#12-troubleshooting)

---

## 1. Yêu cầu server

| Thành phần | Tối thiểu | Khuyến nghị |
|---|---|---|
| OS | Ubuntu 22.04 LTS | Ubuntu 24.04 LTS |
| CPU | 2 vCPU | 4 vCPU |
| RAM | 4 GB | 8 GB |
| Disk | 40 GB SSD | 100 GB SSD |
| Docker Engine | 24+ | 27+ |
| Docker Compose | v2.20+ | v2.27+ |

**Cổng cần mở trên firewall:**

| Cổng | Dịch vụ | Ghi chú |
|---|---|---|
| 8443 (TCP) | Nginx HTTPS | Cổng chính cho người dùng |
| 80 (TCP) | Nginx HTTP | Tự redirect sang 8443 |
| 22 (TCP) | SSH | Để quản trị, hạn chế IP nếu được |

Các cổng nội bộ (5432, 5433, 6379, 3001, 3000, 9000) **không** expose ra ngoài — Docker internal network xử lý.

---

## 2. Chuẩn bị lần đầu

```bash
# 1. Clone repo
git clone <repo-url> /opt/ems
cd /opt/ems/it-request-portal

# 2. Tạo thư mục cần thiết
mkdir -p backups nginx/certs secrets

# 3. Đảm bảo secrets/ không bao giờ vào git (đã có trong .gitignore)
cat .gitignore | grep secrets   # phải thấy "secrets/"
```

---

## 3. Cấu hình secrets

Secrets được lưu dưới dạng plain-text file, Docker Swarm Secrets mount vào `/run/secrets/` trong container. **Không commit những file này lên git.**

```bash
# Tạo password ngẫu nhiên (ví dụ)
openssl rand -hex 20 > secrets/postgres_password.txt
openssl rand -hex 20 > secrets/redis_password.txt

# Xem lại giá trị để điền vào cấu hình
cat secrets/postgres_password.txt
cat secrets/redis_password.txt
```

> **Production secrets:** giữ giá trị thật trong `secrets/*.txt` trên máy deploy hoặc secret manager.
> Không commit password literal vào tài liệu hoặc compose.

---

## 4. Cấu hình biến môi trường

### File `.env` (Thư mục gốc)

Tạo file `.env` (có thể copy từ `.env.example`):

```env
PGBOUNCER_DB_PASSWORD="<postgres_password>"
```

### `packages/api/.env.production`

```env
# Database — password phải khớp với secrets/postgres_password.txt
DATABASE_URL="postgresql://ems_app:<postgres_password>@pgbouncer:5432/ems_db?pgbouncer=true&connection_limit=1"
DIRECT_DATABASE_URL="postgresql://ems_app:<postgres_password>@postgres:5432/ems_db"

# Redis — password phải khớp với secrets/redis_password.txt
REDIS_URL="redis://:<redis_password>@redis:6379"

# Internal secret — phải khớp với packages/web/.env.production
# Generate: openssl rand -base64 32
INTERNAL_API_SECRET="<generate-new>"

# Email (Office 365)
SMTP_HOST=smtp.office365.com
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=it-support@coteccons.vn
SMTP_PASS=<smtp-password>
SMTP_FROM=it-support@coteccons.vn

# Teams (để trống nếu chưa dùng)
TEAMS_WEBHOOK_URL=

# CORS — địa chỉ frontend
ALLOWED_ORIGINS=https://<server-ip>:8443

ALLOWED_EMAIL_DOMAINS=coteccons.vn,unicons.vn,vsol.vn

# Ngày lễ — cập nhật hàng năm
HOLIDAY_DATES=2026-01-01,2026-04-30,2026-05-01,2026-09-02

PORT=3001
FRONTEND_URL=https://<server-ip>:8443
NODE_ENV=production
LOG_LEVEL=info
PUBLIC_TRACK_TOKEN_SECRET="<generate-new>"
```

### `packages/web/.env.production`

```env
# Generate: openssl rand -base64 32
NEXTAUTH_SECRET="<generate-new>"
NEXTAUTH_URL="https://<server-ip>:8443"

# Azure AD App Registration
AZURE_AD_CLIENT_ID="<client-id>"
AZURE_AD_CLIENT_SECRET="<client-secret>"
AZURE_AD_TENANT_ID="<tenant-id>"

BACKEND_URL="http://api:3001"

# Phải khớp với packages/api/.env.production
INTERNAL_API_SECRET="<same-as-api>"

ENABLE_TEST_AUTH=false
NEXT_PUBLIC_ENABLE_TEST_AUTH=false
```

---

## 5. SSL Certificate

### Option A — Self-signed (nội bộ, nhanh nhất)

```bash
mkdir -p nginx/certs
openssl req -x509 -nodes -days 365 -newkey rsa:2048 \
  -keyout nginx/certs/key.pem \
  -out nginx/certs/cert.pem \
  -subj "/C=VN/ST=HCM/O=Coteccons/CN=192.168.52.40"
```

### Option B — Let's Encrypt (nếu có domain public)

```bash
apt install certbot -y
certbot certonly --standalone -d portal.coteccons.vn
# Copy cert vào nginx/certs/
cp /etc/letsencrypt/live/portal.coteccons.vn/fullchain.pem nginx/certs/cert.pem
cp /etc/letsencrypt/live/portal.coteccons.vn/privkey.pem  nginx/certs/key.pem
```

Đảm bảo `nginx/nginx.conf` trỏ đúng:
```nginx
ssl_certificate     /etc/nginx/certs/cert.pem;
ssl_certificate_key /etc/nginx/certs/key.pem;
```

---

## 6. Deploy lần đầu

```bash
cd /opt/ems/it-request-portal

# 1. Build images
docker compose build --no-cache

# 2. Khởi động toàn bộ stack
docker compose up -d

# 3. Theo dõi quá trình khởi động (Ctrl+C để thoát)
docker compose logs -f

# 4. Chờ tất cả healthy (khoảng 2-3 phút do ClamAV cần update virus db)
docker compose ps

# 5. Chạy database migrations
docker compose exec api npx prisma migrate deploy

# 6. Seed dữ liệu ban đầu (chỉ lần đầu)
docker compose exec api npx prisma db seed
```

Truy cập: `https://<server-ip>:8443`

---

## 7. Cập nhật / Redeploy

Khi có code mới (pull từ git hoặc copy file lên server):

```bash
cd /opt/ems/it-request-portal

# 1. Pull code mới
git pull origin main

# 2. Build lại images (chỉ rebuild service thay đổi)
docker compose build api web

# 3. Restart với zero-downtime (rolling update)
docker compose up -d --no-deps api
docker compose up -d --no-deps web

# 4. Nếu có schema migration
docker compose exec api npx prisma migrate deploy

# 5. Kiểm tra health
docker compose ps
```

> **Nếu muốn restart toàn bộ:**
> ```bash
> docker compose down && docker compose up -d
> ```

---

## 8. Database migrations

```bash
# Xem migration status
docker compose exec api npx prisma migrate status

# Chạy migration pending
docker compose exec api npx prisma migrate deploy

# Tạo migration mới (chỉ trong môi trường dev)
docker compose exec api npx prisma migrate dev --name <tên-migration>

# Reset database (CỰC KỲ NGUY HIỂM — chỉ dùng khi dev, xóa hết data)
# docker compose exec api npx prisma migrate reset
```

---

## 9. Kiểm tra sau deploy

```bash
# Tất cả service phải ở trạng thái "healthy"
docker compose ps

# Health check API
curl -k https://localhost:8443/api/health

# Kiểm tra logs API (không có ERROR level)
docker compose logs api --tail=50

# Kiểm tra logs nginx
docker compose logs nginx --tail=20

# Test kết nối Redis
docker compose exec redis redis-cli -a $(cat secrets/redis_password.txt) ping
# Kết quả mong đợi: PONG

# Test kết nối PostgreSQL
docker compose exec postgres psql -U ems_app -d ems_db -c "SELECT COUNT(*) FROM users;"
```

**Checklist nhanh:**

- [ ] `https://<server-ip>:8443` load được trang login
- [ ] Login bằng Azure AD SSO thành công
- [ ] Tạo request thử → nhận email xác nhận
- [ ] IT Staff vào `/it/queue` thấy request
- [ ] Không có ERROR trong `docker compose logs api`

---

## 10. Xoay secrets (Secret Rotation)

Làm định kỳ khi có nghi ngờ lộ credentials, hoặc khi nhân sự thay đổi.

### Bước 1 — Tạo giá trị mới

```bash
# Tạo password mới
NEW_PG_PASS=$(openssl rand -hex 20)
NEW_REDIS_PASS=$(openssl rand -hex 20)
NEW_INTERNAL=$(openssl rand -base64 32)
NEW_NEXTAUTH=$(openssl rand -base64 32)

echo "PG:       $NEW_PG_PASS"
echo "Redis:    $NEW_REDIS_PASS"
echo "Internal: $NEW_INTERNAL"
echo "NextAuth: $NEW_NEXTAUTH"
```

### Bước 2 — Cập nhật files

```bash
# Cập nhật secrets files
echo -n "$NEW_PG_PASS"    > secrets/postgres_password.txt
echo -n "$NEW_REDIS_PASS" > secrets/redis_password.txt

# Cập nhật .env.production (API) — thay password trong DATABASE_URL và REDIS_URL
nano packages/api/.env.production

# Cập nhật .env.production (Web) — thay NEXTAUTH_SECRET và INTERNAL_API_SECRET
nano packages/web/.env.production
```

### Bước 3 — Áp dụng lên database

```bash
# Đổi password PostgreSQL user
docker compose exec postgres psql -U ems_app -d ems_db \
  -c "ALTER USER ems_app WITH PASSWORD '$NEW_PG_PASS';"
```

### Bước 4 — Restart services

```bash
# Restart Redis (load password mới)
docker compose restart redis

# Restart API và Web (load .env mới)
docker compose up -d --no-deps api
docker compose up -d --no-deps web
```

### Bước 5 — Xác nhận

```bash
# Test Redis với password mới
docker compose exec redis redis-cli -a "$NEW_REDIS_PASS" ping

# Kiểm tra API healthy
docker compose ps
curl -k https://localhost:8443/api/health
```

**Lịch sử rotation:**

| Ngày | Người thực hiện | Lý do |
|---|---|---|
| 2026-06-22 | hungnld | Rotation ban đầu sau security audit |

---

## 11. Backup & Restore

### Backup tự động

Service `postgres-backup` chạy tự động mỗi 24 giờ, giữ 7 ngày gần nhất:

```bash
# Xem danh sách backup
ls -lh backups/

# Xem log backup gần nhất
docker compose logs postgres-backup --tail=10
```

### Backup thủ công ngay lập tức

```bash
docker compose exec postgres-backup sh -c \
  "PGPASSWORD=\$(cat /run/secrets/postgres_password) \
   pg_dump -h postgres -U ems_app ems_db | \
   gzip > /backups/manual_$(date +%Y%m%d_%H%M%S).sql.gz"
```

### Restore từ backup

```bash
# Dừng API để không có write mới
docker compose stop api web

# Restore (thay <filename> bằng tên file backup)
gunzip -c backups/<filename>.sql.gz | \
  docker compose exec -T postgres \
  psql -U ems_app -d ems_db

# Khởi động lại
docker compose start api web

# Chạy lại migrations nếu cần
docker compose exec api npx prisma migrate deploy
```

---

## 12. Troubleshooting

### Container không start / crash loop

```bash
# Xem logs chi tiết
docker compose logs <service-name> --tail=100

# Xem exit code
docker compose ps -a
```

### API lỗi "Cannot connect to database"

```bash
# Kiểm tra pgbouncer healthy
docker compose ps pgbouncer

# Test kết nối trực tiếp
docker compose exec api sh -c \
  "npx prisma db execute --stdin <<< 'SELECT 1'"
```

### Redis lỗi "NOAUTH Authentication required"

Password trong `REDIS_URL` không khớp với `secrets/redis_password.txt`. Kiểm tra:

```bash
cat secrets/redis_password.txt
# So sánh với REDIS_URL trong packages/api/.env.production
grep REDIS_URL packages/api/.env.production
```

### ClamAV chưa healthy (thường sau lần đầu deploy)

ClamAV cần ~2-5 phút để download virus database lần đầu. API sẽ không start cho đến khi ClamAV healthy.

```bash
# Theo dõi quá trình update
docker compose logs clamav -f
# Chờ thấy dòng: "Clamd successfully started and listening"
```

### Nginx 502 Bad Gateway

Web hoặc API chưa healthy:

```bash
docker compose ps
# Chờ api và web sang trạng thái healthy
# Nếu cần force restart:
docker compose restart api web
```

### Reset hoàn toàn (NGUY HIỂM — mất hết data)

```bash
docker compose down -v   # xóa cả volumes
docker compose up -d
docker compose exec api npx prisma migrate deploy
docker compose exec api npx prisma db seed
```

---

## Cấu trúc services

```
Internet
    │ 8443/80
    ▼
 [nginx]          ← Rate limiting, SSL termination, security headers
    │
    ├──► [web]    ← Next.js frontend (port 3000, internal)
    │       │
    │       └──► [api]       ← Express backend (port 3001, internal)
    │               │
    │               ├──► [pgbouncer] ──► [postgres]  ← Primary DB
    │               ├──► [redis]                     ← Queue + cache
    │               └──► [clamav]                    ← Antivirus scan
    │
    └── [postgres-backup]  ← Cron backup mỗi 24h → ./backups/
```
