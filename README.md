# Coteccons IT Request Portal

Internal IT support request management system for Coteccons. Employees submit IT requests directly from the web without logging in. IT staff and Admins sign in via Azure AD SSO to manage the queue.

---

## User Flows

| Role | Flow |
|------|------|
| **Employee (User)** | Visit `/` → fill in email + request details → submit. No account needed. Track public requests through a signed email magic link. |
| **IT Staff** | Sign in at `/login` (Azure AD) → `/it/queue` → claim requests, mark complete (queues Power Automate email). |
| **Admin** | Everything IT Staff can do + manage user roles + view IT performance dashboard. |

> Public form only accepts **@coteccons.vn**, **@unicons.vn**, **@vsol.vn**, and **@anpr.com.vn** email addresses.

---

## Architecture

```
  Browser (public form / IT portal)
              │
              ▼
  ┌───────────────────────────────────────┐
  │        Nginx 1.27  (:80)              │  ← single entry point
  │   least_conn upstream · gzip          │     reverse proxy + load balancer
  └───────────┬───────────────────────────┘
              │                 │
              │ /api/*          │ /*
              ▼                 ▼
  ┌─────────────────┐  ┌────────────────────┐
  │  Express API    │  │   Next.js 14        │
  │  (port 3001)    │  │   (port 3000)       │
  │  ×2 replicas    │  │   App Router        │
  │  Helmet · Pino  │  │   NextAuth · SWR    │
  └───────┬─────────┘  └────────────────────┘
          │  Docker DNS round-robins across replicas
          └───────────────┬───────────────────
                          │
              ┌───────────┴───────────┐
              ▼                       ▼
  ┌───────────────┐         ┌─────────────────┐
  │  PgBouncer    │         │    Redis 7       │  ← rate-limit store
  │  transaction  │         │                 │     + BullMQ broker
  │  1000 max     │         └────────┬────────┘
  │  30 pool size │                  │
  └───────┬───────┘         ┌────────▼────────┐
          │                 │  Email Worker   │  ← concurrency 5
          ▼                 │  BullMQ         │     3 retries, exp. backoff
  ┌───────────────┐         └────────┬────────┘
  │ PostgreSQL 16 │                  │
  └───────────────┘                  ▼
                           Power Automate HTTP email flow
```

NextAuth lives entirely in the Next.js layer. The Express API never handles cookies — it trusts `x-user-*` headers forwarded by the proxy, protected by a shared `INTERNAL_API_SECRET`.

---

## Tech Stack

### Frontend — `packages/web`

| Layer | Technology |
|-------|-----------|
| Framework | Next.js 14 (App Router) + TypeScript |
| Auth | NextAuth.js v4 + Azure AD provider (single-tenant) |
| Styling | Tailwind CSS (custom Navy `#16315E` + Turquoise `#10CFC9` tokens) |
| Data fetching | SWR (client-side cache) |
| Testing | Vitest (unit/component) + Playwright (E2E) |

### Backend — `packages/api`

| Layer | Technology |
|-------|-----------|
| Framework | Express 4 + TypeScript |
| ORM | Prisma 5 + PostgreSQL 16 |
| Connection pool | PgBouncer (transaction mode, 20 server conns, 500 client conns) |
| Cache / queue broker | Redis 7 (ioredis) |
| Job queue | BullMQ — async notification jobs, 3 retries, exponential backoff (5 s base) |
| Email | Power Automate HTTP flow via `POWERAUTOMATE_EMAIL_URL` |
| Validation | Zod |
| Logging | Pino (JSON in prod, pino-pretty in dev) + pino-http request logs |
| Security | Helmet (security headers) + express-rate-limit + rate-limit-redis |
| Rate limits | Public form: 20 req / 15 min per IP. API: 200 req / min per IP. |

### Monorepo

| Tool | Purpose |
|------|---------|
| pnpm workspaces | Shared `node_modules`, cross-package scripts |
| Docker Compose | Full stack: postgres + pgbouncer + redis + api + web |

---

## Prerequisites

- Node.js 20+
- pnpm (`npm install -g pnpm`)
- Docker + Docker Compose (for the full stack)
- Azure AD App Registration (for SSO — optional in dev with test auth)

---

## Local Development

### 1. Install dependencies

```bash
pnpm install
```

### 2. Configure environment

```bash
# API
cp packages/api/.env.example packages/api/.env

# Web
cp packages/web/.env.example packages/web/.env
```

**`packages/api/.env`** — key variables:

```env
DATABASE_URL="postgresql://postgres:postgres@localhost:5433/itportal"
DIRECT_DATABASE_URL="postgresql://postgres:postgres@localhost:5433/itportal"
REDIS_URL="redis://localhost:6379"
INTERNAL_API_SECRET="dev-secret-change-in-production"
PORT=3001
FRONTEND_URL=http://localhost:3002
NODE_ENV=development
```

**`packages/web/.env`** — key variables:

```env
NEXTAUTH_SECRET="run: openssl rand -base64 32"
NEXTAUTH_URL="http://localhost:3002"
BACKEND_URL="http://localhost:3001"
INTERNAL_API_SECRET="dev-secret-change-in-production"

# Azure AD — not required if ENABLE_TEST_AUTH=true
AZURE_AD_CLIENT_ID="your-client-id"
AZURE_AD_CLIENT_SECRET="your-client-secret"
AZURE_AD_TENANT_ID="your-tenant-id"

# Skip Azure AD in dev
ENABLE_TEST_AUTH="true"
```

> `ENABLE_TEST_AUTH=true` activates a credentials provider so you can log in with any seeded user (no Azure AD needed). Automatically disabled in `NODE_ENV=production`.

### 3. Start Postgres + Redis (Docker)

```bash
docker run -d --name itportal-pg  -p 127.0.0.1:5433:5432 -e POSTGRES_DB=itportal -e POSTGRES_USER=postgres -e POSTGRES_PASSWORD=postgres postgres:16-alpine
docker run -d --name itportal-redis -p 127.0.0.1:6379:6379 redis:7-alpine
```

### 4. Migrate and seed

```bash
pnpm --filter @ctd/api exec prisma migrate dev
pnpm --filter @ctd/api db:seed
```

### 5. Run dev servers

```bash
pnpm dev
# Starts both packages/api (port 3001) and packages/web (port 3002) concurrently
```

Open [http://localhost:3002](http://localhost:3002).

---

## Email Delivery

Notification and approval emails are delivered by the configured Power Automate flow. Set `POWERAUTOMATE_EMAIL_URL` in `packages/api/.env`; the API no longer sends mail through SMTP.

---

## Scripts

Run from the repo root:

```bash
pnpm dev                          # Start both web (3002) + api (3001)
pnpm build                        # Build both packages
pnpm lint                         # ESLint across all packages

# Scoped commands
pnpm --filter @ctd/api  dev       # API only
pnpm --filter @ctd/web  dev       # Web only
pnpm --filter @ctd/web  test      # Vitest unit tests
pnpm --filter @ctd/web  test:e2e  # Playwright E2E tests
pnpm --filter @ctd/api  db:migrate:dev   # Prisma migrate dev
pnpm --filter @ctd/api  db:seed          # Seed test data
```

---

## Docker (Production)

```bash
# Build and start (single API instance)
docker compose up --build

# Scale API to 2 replicas (recommended for production)
docker compose up --build --scale api=2

# First deploy — run migrations
docker compose exec api pnpm exec prisma migrate deploy
```

Services started by `docker-compose.yml`:

| Service | Image | Role |
|---------|-------|------|
| `nginx` | nginx:1.27-alpine | Reverse proxy + load balancer (**port 80**, public) |
| `web` | packages/web/Dockerfile | Next.js frontend (port 3000, internal) |
| `api` | packages/api/Dockerfile | Express REST API (port 3001, internal, scalable) |
| `pgbouncer` | bitnami/pgbouncer:1.23.1 | Connection pooler — transaction mode, 1000 max / 30 pool |
| `postgres` | postgres:16-alpine | Primary database |
| `redis` | redis:7-alpine | Rate-limit store + BullMQ broker |

App runs on [http://localhost](http://localhost) (port 80 via Nginx).

---

## Project Structure

```
it-request-portal/
├── packages/
│   ├── api/                         # Express backend
│   │   ├── prisma/
│   │   │   ├── schema.prisma        # PostgreSQL schema (User, Request)
│   │   │   └── seed.ts
│   │   └── src/
│   │       ├── index.ts             # App entry + middleware stack + graceful shutdown
│   │       ├── lib/
│   │       │   ├── logger.ts        # Pino structured logger
│   │       │   ├── prisma.ts        # Prisma singleton
│   │       │   ├── redis.ts         # ioredis client
│   │       │   ├── queue.ts         # BullMQ notification queue
│   │       │   ├── mailer.ts        # Power Automate HTTP mail sender
│   │       │   └── app-error.ts
│   │       ├── middleware/
│   │       │   ├── auth.ts          # x-internal-secret + x-user-* header extraction
│   │       │   └── rate-limit.ts    # Redis-backed rate limiters
│   │       ├── routes/
│   │       │   ├── health.ts        # GET /api/health (no auth)
│   │       │   ├── public.ts        # POST/GET /api/public/requests (no auth)
│   │       │   ├── internal.ts      # /api/internal/* (NextAuth callbacks)
│   │       │   ├── requests.ts      # /api/requests
│   │       │   ├── users.ts         # /api/users
│   │       │   ├── admin.ts         # /api/admin
│   │       │   └── stats.ts         # /api/stats
│   │       ├── services/            # Business logic
│   │       ├── workers/
│   │       │   └── email.worker.ts  # BullMQ worker (concurrency 5)
│   │       └── schemas.ts           # Zod schemas + domain validation
│   │
│   └── web/                         # Next.js frontend
│       └── src/
│           ├── app/
│           │   ├── page.tsx                    # Public form (no auth)
│           │   ├── (auth)/login/page.tsx        # Azure AD login
│           │   ├── (portal)/                   # Authenticated shell (IT/Admin)
│           │   │   ├── it/queue/page.tsx
│           │   │   └── admin/
│           │   └── api/
│           │       └── [...path]/route.ts       # Catch-all proxy → Express API
│           ├── components/
│           │   ├── public/          # PublicForm, PublicRequestList
│           │   ├── auth/            # LoginCard, ParticleCanvas
│           │   ├── layout/          # Sidebar, TopBar
│           │   ├── requests/        # RequestCard, RequestDetail, RequestForm
│           │   └── ui/              # Button, Modal, Toast, Badge, Spinner
│           ├── hooks/               # SWR data fetching hooks
│           ├── lib/
│           │   ├── auth.ts          # NextAuth config (calls Express /api/internal/*)
│           │   └── fetcher.ts
│           ├── middleware.ts         # Edge route protection (/it/*, /admin/*)
│           └── tests/               # Vitest unit + Playwright E2E
│
├── docker-compose.yml
├── pnpm-workspace.yaml
└── package.json                     # Root scripts (dev, build, lint)
```

---

## API Endpoints

All routes other than `/api/health` require the `x-internal-secret` header (set automatically by the Next.js proxy).

### Public (no user auth)

| Method | Path | Rate limit | Description |
|--------|------|-----------|-------------|
| GET | `/api/health` | — | Health check: Postgres + Redis status |
| POST | `/api/public/requests` | 20 / 15 min per IP | Submit request (email domain validated) |
| POST | `/api/public/requests/track-link` | 20 / 15 min per IP | Send Power Automate tracking link to a verified internal email |
| GET | `/api/public/requests?token=` | 20 / 15 min per IP | Look up requests with a signed tracking token |

### Authenticated (forwarded via Next.js proxy with `x-user-*` headers)

| Method | Path | Role | Description |
|--------|------|------|-------------|
| GET | `/api/requests` | Any | List requests (Users see own, IT/Admin see all) |
| POST | `/api/requests` | Any | Create request |
| GET | `/api/requests/:id` | Any | Get single request |
| PATCH | `/api/requests/:id` | IT/Admin | Update notes |
| POST | `/api/requests/:id/claim` | IT/Admin | Claim → IN_PROGRESS |
| POST | `/api/requests/:id/complete` | IT/Admin | Resolve + enqueue completion email |
| GET | `/api/users` | Admin | List users |
| PATCH | `/api/users/:id` | Admin | Change role |
| DELETE | `/api/users/:id` | Admin | Delete user |
| GET | `/api/admin/performance` | Admin | IT staff performance stats |
| GET | `/api/stats` | IT/Admin | Request counts by status |

### Internal (Next.js → Express only, never exposed to browser)

| Method | Path | Description |
|--------|------|-------------|
| POST | `/api/internal/users/upsert` | Upsert user on Azure AD sign-in |
| GET | `/api/internal/users/by-azure/:azureId` | Fetch user by Azure ID (JWT callback) |
| GET | `/api/internal/users/by-id/:id/role` | Refresh role (JWT refresh) |
| POST | `/api/internal/users/by-email` | Credential lookup (test auth only) |

---

## Security

- **Helmet** — sets `X-Frame-Options`, `Content-Security-Policy`, `X-Content-Type-Options`, etc.
- **Rate limiting** — Redis-backed, survives restarts and horizontal scale-out
- **Domain restriction** — public form rejects emails outside `@coteccons.vn` / `@unicons.vn` / `@vsol.vn` / `@anpr.com.vn`
- **Internal secret** — all Express routes except `/api/health` require `x-internal-secret`; browser can never reach `/api/internal/*` (blocked at proxy level)
- **Trust proxy** — `app.set("trust proxy", 1)` for correct IP detection behind nginx/Docker

---

## CI/CD

GitLab CI/CD on [code.vsol.vn](https://code.vsol.vn) — self-hosted shell-executor runner (tag `ems`). Runs on every Merge Request and every push to `main`:

1. **test** — Prisma generate, `tsc --noEmit` (api + web), ESLint, Vitest unit tests
2. **build** — Prisma generate, build both packages
3. **deploy** (`main` only) — SSH into the production VM, `git fetch` + `git reset --hard` to latest `main`, `docker compose build` + `up -d --no-deps` for `api`/`web`

"Pipelines must succeed" is enabled on Merge requests — a failing pipeline blocks the Merge button.

See [`.gitlab-ci.yml`](.gitlab-ci.yml) for the pipeline definition and [`CICD_SETUP.md`](CICD_SETUP.md) for the full setup + troubleshooting runbook.
