# Hướng dẫn chạy IT Request Portal

## Yêu cầu

- [Docker Desktop](https://www.docker.com/products/docker-desktop/) (Windows/Mac/Linux)
- Không cần cài Node.js — Docker lo hết
- **Production DB** (`ems_db`) phải đang chạy trên máy host (xem Bước 0)

---

## Bước 0 — Đảm bảo prod postgres đang chạy

Stack này dùng **database production** (`ems_db`) thay vì DB dev riêng. Prod postgres nằm trong project `it-request-portal` (cùng thư mục), expose port `5433` lên host qua `docker-compose.override.yml`.

Chạy lần đầu hoặc sau khi máy restart:

```powershell
# Từ thư mục it-request-portal
$env:PGBOUNCER_DB_PASSWORD = Get-Content secrets/postgres_password.txt
docker compose -f docker-compose.yml -f docker-compose.override.yml up -d postgres
```

Kiểm tra healthy:
```powershell
docker inspect it-request-portal-postgres-1 --format '{{.State.Health.Status}}'
# Phải ra: healthy
```

> File `secrets/postgres_password.txt` chứa password DB — không commit lên git.

---

## Bước 1 — Tạo file env

```bash
cp packages/api/.env.example  packages/api/.env.dev
cp .env.example               .env.dev
```

### Điền vào `packages/api/.env.dev` (bắt buộc):

```
DATABASE_URL="postgresql://ems_app:<password>@host.docker.internal:5433/ems_db?sslmode=disable"
DIRECT_DATABASE_URL="postgresql://ems_app:<password>@host.docker.internal:5433/ems_db?sslmode=disable"
INTERNAL_API_SECRET=<tạo bằng: openssl rand -base64 32>
PUBLIC_TRACK_TOKEN_SECRET=<tạo bằng: openssl rand -base64 32>
ALLOWED_EMAIL_DOMAINS=coteccons.vn,unicons.vn,vsol.vn
FRONTEND_URL=https://192.168.53.33:3003
ALLOWED_ORIGINS=https://192.168.53.33:3003
```

> `<password>` lấy từ `secrets/postgres_password.txt`.
> `host.docker.internal` là hostname đặc biệt để container trỏ về máy host.

### Điền vào `.env.dev` (bắt buộc):

```
NEXTAUTH_SECRET=<tạo bằng: openssl rand -base64 32>
NEXTAUTH_URL=https://192.168.53.33:3003
AZURE_AD_CLIENT_ID=<lấy từ Azure Portal>
AZURE_AD_CLIENT_SECRET=<lấy từ Azure Portal>
AZURE_AD_TENANT_ID=<lấy từ Azure Portal>
INTERNAL_API_SECRET=<cùng giá trị với packages/api/.env.dev>
PUBLIC_TRACK_TOKEN_SECRET=<cùng giá trị với packages/api/.env.dev>
ALLOWED_EMAIL_DOMAINS=coteccons.vn,unicons.vn,vsol.vn
NEXT_PUBLIC_ALLOWED_EMAIL_DOMAINS=coteccons.vn,unicons.vn,vsol.vn
```

> Nếu chưa có Azure AD, xem mục **Tạo Azure AD App** bên dưới.

---

## Bước 2 — Tạo SSL cert cho HTTPS

App chạy HTTPS trên port 3003. Cert tự ký cho IP LAN:

```bash
mkdir -p nginx/certs
openssl req -x509 -newkey rsa:2048 -nodes \
  -keyout nginx/certs/key.pem \
  -out nginx/certs/cert.pem \
  -days 3650 \
  -subj "/CN=192.168.53.33" \
  -addext "subjectAltName=IP:192.168.53.33,IP:127.0.0.1"
```

> Thay `192.168.53.33` bằng IP LAN thực tế của máy chủ.

---

## Bước 3 — Chạy

### Cách nhanh (PowerShell — tự động kiểm tra prod postgres):

```powershell
.\start-dev.ps1
```

Script tự động:
1. Kiểm tra prod postgres có healthy chưa, nếu chưa thì khởi động
2. Khởi động dev stack (redis, api, web, nginx)

### Hoặc chạy thủ công:

```powershell
# 1. Đảm bảo prod postgres đang chạy (xem Bước 0)
# 2. Khởi động dev stack
docker compose -f docker-compose.dev.yml up -d
```

Lần đầu build mất ~5-10 phút.

---

## Bước 4 — Truy cập

| Service | URL |
|---|---|
| Portal (HTTPS) | https://192.168.53.33:3003 |
| API (trực tiếp) | http://192.168.53.33:3001 |
| DB prod | localhost:5433, user: `ems_app`, db: `ems_db` |

> Trình duyệt sẽ cảnh báo cert tự ký — chọn "Advanced → Proceed" để tiếp tục.

---

## Tạo Azure AD App (nếu chưa có)

1. Vào [Azure Portal](https://portal.azure.com) → **Azure Active Directory** → **App registrations** → **New registration**
2. Name: `IT Portal`, Redirect URI: `https://192.168.53.33:3003/api/auth/callback/azure-ad`
3. Sau khi tạo xong, copy **Application (client) ID** → `AZURE_AD_CLIENT_ID`
4. Copy **Directory (tenant) ID** → `AZURE_AD_TENANT_ID`
5. Vào **Certificates & secrets** → **New client secret** → copy value → `AZURE_AD_CLIENT_SECRET`

---

## Tắt app

```powershell
docker compose -f docker-compose.dev.yml down
```

> Prod postgres vẫn chạy sau khi tắt dev stack (giữ data). Để tắt cả prod postgres:
> ```powershell
> $env:PGBOUNCER_DB_PASSWORD = Get-Content secrets/postgres_password.txt
> docker compose -f docker-compose.yml -f docker-compose.override.yml down
> ```

---

## Cấu hình tùy chọn

### Email notification (Power Automate)
Điền vào `packages/api/.env.dev`:
```
POWERAUTOMATE_EMAIL_URL=<URL PA flow gửi email>
```

### Bot Teams / Zalo
Điền vào `packages/api/.env.dev`:
```
BOT_TEAMS_INBOUND_WEBHOOK_SECRET=<secret HMAC>
BOT_TEAMS_REPLY_WEBHOOK_URL=<URL PA flow reply>
BOT_ZALO_OA_ID=<Zalo OA ID>
BOT_ZALO_APP_SECRET=<Zalo App Secret>
```

Xem chi tiết: `docs/pa-flow-setup.md` và `docs/bot-integration-plan.md`

### AI tự sinh tiêu đề yêu cầu
```
AI_API_KEY=<API key>
AI_API_BASE_URL=https://apipool.n8ntinhdao.com/v1
```
Nếu để trống, title sẽ lấy 80 ký tự đầu của mô tả.
