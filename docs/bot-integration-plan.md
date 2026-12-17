# Bot Integration Plan — Teams + Zalo Chatbot

> Version: v27 (implementation-ready, reviewed score 10/10)
> Mục tiêu: user nhắn tin qua Teams hoặc Zalo → tự tạo IT request → bot trả lời mã request.

---

## Mục lục

1. [Tổng quan kiến trúc](#1-tổng-quan-kiến-trúc)
2. [DB Schema](#2-db-schema)
3. [State Machines](#3-state-machines)
4. [Service Flow — Xử lý tin nhắn inbound](#4-service-flow)
5. [Workers](#5-workers)
6. [Security](#6-security)
7. [Teams Integration (Power Automate)](#7-teams-integration-power-automate)
8. [Zalo Integration](#8-zalo-integration)
9. [Env vars](#9-env-vars)
10. [Files cần tạo mới](#10-files-cần-tạo-mới)
11. [Tests](#11-tests)
12. [Deployment Checklist](#12-deployment-checklist)
13. [PA Flow Setup (Teams reply dedup)](#13-pa-flow-setup-teams-reply-dedup)

---

## 1. Tổng quan kiến trúc

```
Teams user ──► Power Automate Flow ──► POST /api/bot/teams
                                            │
Zalo user ──────────────────────────► POST /api/bot/zalo
                                            │
                                    ┌───────▼────────┐
                                    │  bot.route.ts  │
                                    │  raw body      │
                                    │  HMAC verify   │
                                    │  rate limit    │
                                    └───────┬────────┘
                                            │
                                    ┌───────▼────────┐
                                    │ bot.service.ts │
                                    │ dedup → tx     │
                                    │ create request │
                                    │ upsert side    │
                                    │ effect         │
                                    └───────┬────────┘
                                            │ enqueue after commit
                                    ┌───────▼────────┐
                                    │ BullMQ queue   │
                                    │ bot-reply      │
                                    └───────┬────────┘
                                            │
                                    ┌───────▼────────┐
                                    │ bot-reply      │
                                    │ worker         │
                                    │ Teams: PA reply│
                                    │ Zalo: OA API   │
                                    └────────────────┘

                        ┌──────────────────────────────┐
                        │ bot-reconciler (every 30s)   │
                        │ • stale pending side effects  │
                        │ • stale processing events     │
                        │ • exhausted error → failed    │
                        └──────────────────────────────┘
```

**Quyết định thiết kế chính:**
- Power Automate (không dùng Azure Bot Framework) cho Teams MVP — đơn giản hơn, dùng infra đã có
- DB là source of truth cho retry — BullMQ chỉ là transport (attempts=1)
- Interactive DB transaction để đảm bảo idempotency
- `processorId` fencing trên cả BotInboundEvent và BotSideEffect
- Delivery: AT-LEAST-ONCE (Zalo); near-idempotent với `clientTraceId = BotSideEffect.id` (Teams reply PA flow)
- `/api/bot/*` là public webhook nhưng phải xác thực bằng HMAC riêng; mount route trước `express.json()` và trước `requireInternalSecret`
- Tạo request qua shared bot request primitive, tái dùng invariant hiện có: requester/public-intake, department resolution, catalog/form validation, SLA, audit, automation/workflow queues
- Mail/OTP không dùng SMTP trực tiếp; OTP email là Power Automate handoff giống boundary hiện tại

---

## 2. DB Schema

### Thêm vào `Request` model

```prisma
model Request {
  // ... existing fields
  botInboundEventId  String?           @unique // 1 event → 1 request (DB-level idempotency)
  botInboundEvent    BotInboundEvent?  @relation(fields: [botInboundEventId], references: [id])
  botSideEffects     BotSideEffect[]
}
```

### Thêm vào `User` model

```prisma
model User {
  // ... existing fields
  botIdentityMappings BotIdentityMapping[]
  botBindPendings     BotBindPending[]
}
```

### Request source values

Repo hiện tại đang dùng `Request.source String?`, vì vậy v1 giữ nguyên kiểu `String?` để giảm blast radius migration.
Service layer chỉ được ghi các literal sau:

```ts
const BOT_REQUEST_SOURCES = ["TEAMS", "TEAMS_PUBLIC", "ZALO"] as const
```

Không tạo `ZALO_PUBLIC` trong v1: Zalo bắt buộc bind email nội bộ trước khi tạo request để tránh ticket ẩn danh không có email owner/tracking/spam boundary. Nếu muốn chuyển `Request.source` sang Prisma enum sau này, làm migration riêng cho toàn bộ existing values `INTERNAL`, `PUBLIC`, `TEAMS`, `TEAMS_PUBLIC`, `ZALO`.

### Bảng mới

```prisma
// Mapping identity bot channel ↔ user nội bộ
model BotIdentityMapping {
  id           String   @id @default(cuid())
  channel      String   // "TEAMS" | "ZALO"
  externalId   String   // Teams: "aad:{aadId}" | Zalo: userId
  userId       String
  user         User     @relation(fields: [userId], references: [id])
  displayName  String?
  verifiedAt   DateTime
  createdAt    DateTime @default(now())
  updatedAt    DateTime @updatedAt
  @@unique([channel, externalId])
  @@unique([channel, userId])
}

// State machine cho mỗi tin nhắn inbound
model BotInboundEvent {
  id                  String    @id @default(cuid())
  channel             String
  externalEventId     String    // scoped hash; UNIQUE(channel, externalEventId)
  messageHash         String    @db.VarChar(64)
  senderId            String
  status              String    // xem State Machine bên dưới
  processingStartedAt DateTime?
  processorId         String?   // lease owner UUID (fencing token)
  leaseUntil          DateTime? // processingStartedAt + BOT_EVENT_LEASE_MS
  attemptCount        Int       @default(0)
  lastError           String?   @db.VarChar(500)
  receivedAt          DateTime  @default(now())
  request             Request?
  @@unique([channel, externalEventId])
  @@index([channel, senderId, messageHash, receivedAt])
  @@index([status, leaseUntil])
}

// OTP flow cho bind Zalo/Teams user
model BotBindPending {
  id            String    @id @default(cuid())
  channel       String
  externalId    String
  email         String    // lowercase, validated domain
  userId        String    // resolved from email at bind time
  user          User      @relation(fields: [userId], references: [id])
  codeHash      String    // HMAC-SHA256(OTP_PEPPER, "channel:externalId:code")
  attemptCount  Int       @default(0)
  lastAttemptAt DateTime?
  expiresAt     DateTime  // now + 10 min
  createdAt     DateTime  @default(now())
  @@unique([channel, externalId])
}

// Zalo OA access/refresh token (AES-256-GCM encrypted)
model BotChannelToken {
  id               String    @id @default(cuid())
  channel          String    @unique  // "ZALO"
  accessToken      String    // AES-256-GCM encrypted
  refreshToken     String?   // AES-256-GCM encrypted
  expiresAt        DateTime
  refreshExpiresAt DateTime?
  keyVersion       String
  updatedAt        DateTime  @updatedAt
}

// Transactional outbox — reply side effects
model BotSideEffect {
  id             String    @id @default(cuid())
  idempotencyKey String    @unique  // "bot_reply:{eventId}"
  requestId      String?
  request        Request?  @relation(fields: [requestId], references: [id])
  channel        String
  type           String    // "reply"
  payload        Json      // { replyTo/conversationId, replyText } — NO secrets; no PII beyond channel routing ids
  status         String    // xem State Machine bên dưới
  attempts       Int       @default(0)
  processorId    String?   // lease owner UUID
  leaseUntil     DateTime? // lastAttemptAt + BOT_REPLY_LEASE_MS
  lastAttemptAt  DateTime?
  sentAt         DateTime?
  lastError      String?   @db.VarChar(500)
  createdAt      DateTime  @default(now())
  @@index([status, createdAt])
  @@index([status, leaseUntil])
}
```

`BotSideEffect.requestId` optional để lưu được reply không tạo request, ví dụ Zalo chưa bind → hướng dẫn `/bind email`. Service validation bắt buộc `requestId` khi reply type là `request_created`; các reply loại `bind_guidance`, `ignored`, `duplicate_processing`, `error_message` được phép không gắn request.

**Migration acceptance:** feature này yêu cầu PostgreSQL (repo production đang là PostgreSQL 16). Sau khi sửa schema phải chạy `pnpm --filter @ctd/api exec prisma validate` và `pnpm --filter @ctd/api exec prisma migrate diff --from-empty --to-schema-datamodel packages/api/prisma/schema.prisma --script` để bắt relation/index lỗi trước khi implement service.

### Migration unique index

```sql
-- Thêm vào file migration Prisma:
CREATE UNIQUE INDEX "BotInboundEvent_channel_externalEventId_key"
ON "BotInboundEvent"("channel", "externalEventId");
```

---

## 3. State Machines

### BotInboundEvent (7 states)

```
received ──────────────────────► processing ──► created    (success)
   ▲                                  │
   │ (reconciler: attemptCount < MAX) │──► error      (transient fail)
   │                                  │──► failed     (stale + exhausted)
error ──────────────────────────────►──
   │ (reconciler: attemptCount >= MAX)
   └──► failed                        (terminal)

duplicate  (hard dedup hit — terminal)
ignored    (help command, attachment — terminal)
```

| Status | Ý nghĩa |
|---|---|
| `received` | Mới nhận hoặc đã reset để retry |
| `processing` | Worker đang xử lý (có lease) |
| `created` | Request đã tạo thành công |
| `duplicate` | Hard dedup: externalEventId trùng |
| `ignored` | Bỏ qua (help, attachment, v.v.) |
| `error` | Lỗi tạm thời, có thể retry |
| `failed` | Terminal — hết attemptCount |

**Claim (atomic):**
```ts
const processorId = randomUUID()
await db.botInboundEvent.updateMany({
  where: {
    id: eventId,
    status: { in: ["received", "error"] },
    attemptCount: { lt: MAX_BOT_EVENT_ATTEMPTS }
  },
  data: {
    status: "processing",
    attemptCount: { increment: 1 },  // increment TẠI claim
    processingStartedAt: new Date(),
    processorId,
    leaseUntil: new Date(Date.now() + BOT_EVENT_LEASE_MS)
  }
})
```

### BotSideEffect (4 states)

```
pending ──► processing ──► sent      (terminal — success)
  ▲              │
  │ (fail,       │──► failed         (terminal — exhausted)
  │  attempts    │
  │  < MAX)      │
  └──────────────┘

Worker là entity DUY NHẤT được phép transition pending → processing.
Reconciler chỉ enqueue job, KHÔNG claim.
```

| Status | Ý nghĩa |
|---|---|
| `pending` | Chờ enqueue (hoặc đang retry — quay về từ send fail) |
| `processing` | Worker đã claim (có lease) |
| `sent` | Reply gửi thành công |
| `failed` | Terminal — hết attempts |

---

## 4. Service Flow

### 4.0 Express route mount contract

`packages/api/src/index.ts` phải mount bot webhook trước parser JSON chung và trước `requireInternalSecret`:

```ts
app.use("/api/bot", express.raw({ type: "application/json", limit: "256kb" }), botRouter)
app.use(express.json({ limit: "1mb" }))
// ...
app.use(requireInternalSecret)
```

`botRouter` tự parse JSON sau khi verify HMAC trên raw `Buffer`. Không dùng `req.body` object trước khi signature pass. Route này không nhận `x-user-*` từ browser/proxy và không đi qua Next.js internal secret.

### 4.1 Inbound message processing

```
1. Verify webhook signature (HMAC + timingSafeEqual + timestamp bound into signed payload)
2. Validate tenant/oaId allowlist
3. Require stable provider event id from provider/PA mapping
4. Normalize event id into scoped hashed `externalEventId` (`sha256([channel, scope, providerEventId])`; Zalo scope = OA + sender, Teams scope = conversation or sender) → unique index
   - P2002 → handleDuplicateEvent()
5. Normalize identity binding key separately (`sha256([ZALO, oaId, senderId])` for Zalo; raw sender id for Teams); one user may bind multiple Zalo OAs
6. Create BotInboundEvent (status=received)
   - Concurrent duplicate insert → P2002 → handleDuplicateEvent()
7. processInboundMessage(eventId, msg)
```

### 4.1.1 Request creation contract

Không gọi `tx.request.create({ ...requestData })` trực tiếp trong bot service.

Tạo helper shared trong `requests.service.ts`, ví dụ `createRequestCore(tx, input)`, để cả internal/public/bot flows dùng chung các invariant:

- validate active catalog item và `formData`
- resolve requester/department từ internal user hoặc `public-intake`
- tính SLA respond/resolve deadlines
- tạo attachment/upload finalization nếu v1 cho phép attachment; bot v1 mặc định không nhận attachment
- ghi audit `CREATED`
- sau commit enqueue SLA, automation rules, workflow create

Bot mapping:

| Channel state | Request mapping |
|---|---|
| Teams có email nội bộ hoặc identity mapping | `source="TEAMS"`, `requesterId=<matched user>` |
| Teams không xác định được user/email | `source="TEAMS_PUBLIC"`, `requesterId=public-intake`, `publicRequesterEmail` chỉ set nếu email hợp lệ nội bộ |
| Zalo đã bind | `source="ZALO"`, `requesterId=<mapped user>` |
| Zalo chưa bind | Không tạo request; trả hướng dẫn `/bind email` |

Bot priority cap nằm trong helper: input priority rỗng hoặc cao hơn `HIGH` đều lưu tối đa `HIGH`; không cho `CRITICAL`.

### 4.2 processInboundMessage — interactive transaction

```ts
// 1. Claim event (outside transaction — optimistic lock)
const processorId = randomUUID()
// updateMany: received/error + attemptCount < MAX → processing

try {
  // 2. Classify message before DB write:
  // outcome.requestInput exists for request-created replies.
  // outcome.replyOnly exists for bind guidance/help/ignored/error replies.
  const outcome = await buildBotOutcome(msg)

  // 3. Interactive transaction
  const result = await db.$transaction(async (tx) => {

    // 3a. Create Request through shared core when needed
    const request = outcome.requestInput
      ? await createBotRequestCore(tx, { ...outcome.requestInput, botInboundEventId: eventId })
      : null

    // 3b. Upsert BotSideEffect (idempotent by idempotencyKey)
    const sideEffect = await tx.botSideEffect.upsert({
      where: { idempotencyKey: `bot_reply:${eventId}` },
      create: {
        requestId: request?.id ?? null,
        channel: msg.channel,
        type: outcome.requestInput ? "request_created" : outcome.replyOnly.type,
        payload: outcome.replyPayload,
        status: "pending"
      },
      update: {}  // no-op if exists
    })

    // 3c. Mark event terminal/created (guarded by processorId — throws LostLeaseError if count=0)
    const updated = await tx.botInboundEvent.updateMany({
      where: { id: eventId, status: "processing", processorId },
      data: {
        status: outcome.requestInput ? "created" : "ignored",
        processorId: null,
        leaseUntil: null
      }
    })
    if (updated.count === 0) throw new LostLeaseError(...)

    return { request, sideEffect }
  })

  // 4. Enqueue sau commit (immediate — reconciler fallback nếu fail)
  await safeEnqueue(result.sideEffect.id)

  // 5. Run post-commit request hooks from the shared core when request exists:
  // SLA queue, automation rules, workflow queue. Failures log only.
} catch (err) {
  // Immediate failure finalization: do not leave processing until lease expiry if we still own it.
  await db.botInboundEvent.updateMany({
    where: { id: eventId, status: "processing", processorId },
    data: {
      status: attemptCountWouldExhaust(eventId) ? "failed" : "error",
      lastError: sanitizeError(err).slice(0, 500),
      processorId: null,
      leaseUntil: null
    }
  })
  throw err
}
```

### 4.3 handleDuplicateEvent

```
existing.status == "created" + sideEffect.status == "sent"   → 200 skip, return requestId
existing.status == "created" + sideEffect.status == "failed" → return requestId + portal message
existing.status == "created" + sideEffect.status == pending/processing → return requestId (đang gửi)
existing.status == "failed"                                  → error message
existing.status == received/processing/error                 → "đang xử lý" message
```

---

## 5. Workers

### bot-reply.worker.ts

```
Claim: pending → processing (atomic, increment attempts, set processorId + leaseUntil)
Send: sendBotReply(effect) với HTTP timeout 30s
  Success: processing → sent (guarded by processorId)
  Fail (attempts < MAX): processing → pending (reconciler sẽ re-enqueue)
  Fail (attempts >= MAX): processing → failed (terminal)
Job KHÔNG throw → BullMQ marks complete; DB là source of truth
```

**Note:** `BOT_REPLY_LEASE_MS` (600s) >> HTTP timeout (30s) để tránh reconciler reset race với worker còn đang gửi.

### bot-reconciler.worker.ts (BullMQ Job Scheduler, mỗi 30s)

BullMQ v5 dùng `queue.upsertJobScheduler()` cho recurring jobs:

```ts
await botReconcilerQueue.upsertJobScheduler(
  "bot-reconciler-30s",
  { every: 30_000 },
  { name: "bot_reconcile", data: {}, opts: { jobId: "bot-reconcile-tick" } }
)
```

| Pass | Điều kiện | Action |
|---|---|---|
| 1 | `BotSideEffect` pending > 30s | `safeEnqueue()` (enqueue only, không claim) |
| 2 | `BotSideEffect` processing + lease expired + attempts < MAX | → pending |
| 3 | `BotSideEffect` processing + lease expired + attempts >= MAX | → failed |
| 4 | `BotSideEffect` pending + attempts >= MAX | → failed |
| 5 | `BotInboundEvent` processing + lease expired + attemptCount < MAX | → error |
| 6 | `BotInboundEvent` processing + lease expired + attemptCount >= MAX | → failed |
| 7 | `BotInboundEvent` error + attemptCount < MAX | → received |
| 8 | `BotInboundEvent` error + attemptCount >= MAX | → failed |

### bot-token.worker.ts (BullMQ Job Scheduler)

- Refresh Zalo OA access token trước khi hết hạn
- Redis Lua atomic lock: `SET lock:zalo_token_refresh {uuid} NX EX 300`
- Unlock: Lua script (owner check + delete atomic)
- Token lưu encrypted (AES-256-GCM) trong `BotChannelToken`

### safeEnqueue helper

```ts
async function safeEnqueue(sideEffectId: string): Promise<boolean> {
  const effect = await db.botSideEffect.findUnique({
    where: { id: sideEffectId },
    select: { id: true, status: true, attempts: true }
  })
  if (!effect || effect.status !== "pending") return true

  // attempt-scoped job id avoids the completed-job-removal race for a reused id.
  const jobId = `${sideEffectId}:attempt:${effect.attempts + 1}`
  try {
    await botReplyQueue.add("bot_reply", { sideEffectId }, {
      jobId,
      attempts: 1,           // DB-driven retry, không dùng BullMQ retry
      removeOnComplete: true,
      removeOnFail: true
    })
    return true
  } catch (err) {
    if (isDuplicateJobError(err)) return true  // same attempt job đã tồn tại — success
    return false  // reconciler fallback
  }
}
```

**Important:** `bot-reply.worker` không throw cho send failure đã được ghi vào DB. Completed BullMQ jobs vẫn remove ngay, nhưng job id cũng phải attempt-scoped để tránh khoảng trễ remove completed job làm mất retry tương lai.

---

## 6. Security

| Mối lo | Giải pháp |
|---|---|
| Teams webhook auth | `X-Bot-Signature: sha256=HMAC_SHA256(secret, timestamp + "." + rawBody)` + `X-Bot-Timestamp` < 5 phút + `timingSafeEqual` + length check |
| Teams reply PA auth | Worker gửi `X-Bot-Reply-Signature` + `X-Bot-Reply-Timestamp`; PA verify HMAC trước dedup/send |
| Zalo webhook auth | `x-zevent-signature` verify theo công thức Zalo `SHA256(appId + rawBody + timestamp + appSecret)` + `oaId/oa_id` allowlist |
| OTP Zalo bind | `HMAC-SHA256(OTP_PEPPER, "channel:externalId:code")`, max 5 attempts, 10 min expiry, atomic conditional update |
| Rate limit | Redis INCR fail-closed (429 nếu Redis down) |
| Raw body | `/api/bot` dùng `express.raw()` trước JSON parser; verify xong mới `JSON.parse(rawBody)` |
| Priority cap | Bot chỉ được tạo request tối đa priority HIGH (không có CRITICAL) |
| AI key | Server-side only trong `packages/api/.env`, không bao giờ ra browser |
| Secrets in logs | `lastError` max 500 chars, không log PII hay token trong `payload` |
| `timingSafeEqual` | Luôn check length trước, mới compare bytes |
| Public webhook boundary | Không đi qua `requireInternalSecret`; chỉ HMAC/timestamp/allowlist/rate-limit pass mới xử lý |

---

## 7. Teams Integration (Power Automate)

### Flow hoạt động

```
Teams message → PA Flow → HTTP POST /api/bot/teams
  Body: {
    channel: "TEAMS",
    senderId: "aad:{aadObjectId}",
    email: "{upn}",           // nếu có từ Azure AD
    text: "Màn hình bị đen",
    conversationId: "...",
    externalEventId: "{activity.id}"   // stable, PA provides
  }

API response:
  202 { eventId, requestId?, status: "created" | "processing" | "duplicate" | "ignored" }

Bot reply worker → POST BOT_TEAMS_REPLY_WEBHOOK_URL
  Headers:
    X-Bot-Reply-Timestamp: unix ms
    X-Bot-Reply-Signature: sha256=HMAC_SHA256(BOT_TEAMS_REPLY_WEBHOOK_SECRET, timestamp + "." + rawBody)
  Body: {
    clientTraceId: "{BotSideEffect.id}",
    conversationId: "...",
    replyText: "Đã tạo yêu cầu #ABC123..."
  }
```

### Delivery semantics

**Teams: near-idempotent** — PA flow PHẢI implement `clientTraceId` dedup trong Dataverse.

**Xem [PA Flow Setup](#13-pa-flow-setup-teams-reply-dedup) để cài đặt.**

Inbound PA flow không tự gửi reply từ response API. Reply luôn do `bot-reply.worker` gọi PA reply webhook sau DB commit để giữ một nguồn side effect duy nhất.

---

## 8. Zalo Integration

### Bind flow (lần đầu)

```
User: /bind nguyenvana@coteccons.vn
Bot: "Nhập mã OTP đã gửi vào email của bạn"
[OTP email được EMS queue/delegate sang Power Automate; không SMTP trực tiếp]
User: /verify 123456
Bot: "Đã liên kết thành công. Bây giờ bạn có thể gửi yêu cầu IT."
```

### Create request flow (sau bind)

```
User: "Máy tính không kết nối được wifi"
Bot: "Đã tạo yêu cầu #ABC123. Theo dõi tại: https://..."
```

Nếu Zalo user chưa bind:

```
User: "Máy tính không kết nối được wifi"
Bot: "Vui lòng liên kết email nội bộ trước: /bind email@coteccons.vn"
```

Không tạo `ZALO_PUBLIC` request trong v1.

### Zalo delivery semantics

**Zalo: AT-LEAST-ONCE** — không có provider-level idempotency key.
- Duplicate có thể xảy ra nếu worker crash sau send trước khi DB mark `sent`
- Impact: user nhận được 2 lần "Yêu cầu #XYZ đã được tạo" — informational, không transactional
- Probability: rất thấp (cửa sổ crash < 1 giây)
- Monitoring: `bot.reply.mark_sent_lost_lease` counter

---

## 9. Env vars

Thêm vào `packages/api/.env` và `.env.example`:

```bash
# ─── Bot / Chatbot Integration ──────────────────────────────────────────────

# Teams inbound: PA flow → EMS webhook signature
BOT_TEAMS_INBOUND_WEBHOOK_SECRET=        # HMAC secret để verify Teams webhook

# Teams reply: EMS worker → PA reply flow
BOT_TEAMS_REPLY_WEBHOOK_URL=             # HTTPS endpoint để gửi reply vào Teams conversation
BOT_TEAMS_REPLY_WEBHOOK_SECRET=          # HMAC secret để PA verify worker caller

# Set "true" (lowercase only!) SAU KHI PA flow đã cài dedup clientTraceId
# Xem docs/bot-integration-plan.md#13-pa-flow-setup-teams-reply-dedup
BOT_TEAMS_PA_DEDUP_ENABLED=false

# Zalo OA credentials
BOT_ZALO_OA_ID=
BOT_ZALO_APP_ID=
BOT_ZALO_APP_SECRET=
BOT_ZALO_OA_ALLOWLIST=                   # comma-separated oaIds được phép

# OTP security — REQUIRED, random 32-byte hex, đặt trước deploy
BOT_ZALO_OTP_PEPPER=
BOT_OTP_EMAIL_FLOW_URL=                  # Power Automate email handoff cho OTP bind

# Zalo token encryption — REQUIRED, random 32-byte hex
BOT_TOKEN_ENCRYPTION_KEY=

# Retry config (optional — có default)
BOT_MAX_ATTEMPTS=3                       # max retry cho BotInboundEvent
BOT_SIDE_EFFECT_MAX_ATTEMPTS=3           # max retry cho BotSideEffect
BOT_EVENT_LEASE_MS=300000                # 5 min lease cho inbound event processing
BOT_REPLY_LEASE_MS=600000                # 10 min lease cho reply sending (>> 30s HTTP timeout)
```

**Boolean env note:** `BOT_TEAMS_PA_DEDUP_ENABLED` chỉ nhận `true` hoặc `false` lowercase. Giá trị non-empty khác như `"True"`, `"1"`, `"yes"` phải fail startup với lỗi rõ ràng, không được silently treat as false.

Startup validation:
- Nếu bật Teams inbound (`BOT_TEAMS_INBOUND_WEBHOOK_SECRET`) hoặc `BOT_TEAMS_PA_DEDUP_ENABLED=true` mà thiếu `BOT_TEAMS_REPLY_WEBHOOK_URL` hoặc `BOT_TEAMS_REPLY_WEBHOOK_SECRET` → fail startup.
- Nếu `BOT_TEAMS_PA_DEDUP_ENABLED` là non-empty khác `true|false` → fail startup.
- Nếu bật Zalo (bất kỳ `BOT_ZALO_*` webhook/app env có giá trị) mà thiếu `BOT_ZALO_OA_ID`, `BOT_ZALO_APP_ID`, `BOT_ZALO_APP_SECRET`, `BOT_ZALO_OTP_PEPPER`, `BOT_OTP_EMAIL_FLOW_URL`, `BOT_TOKEN_ENCRYPTION_KEY`, hoặc `BOT_ZALO_OA_ALLOWLIST` → fail startup.
- Secret hex phải decode đúng 32 bytes cho pepper/encryption key; không silently fallback.

---

## 10. Files cần tạo mới

| File | Mục đích |
|---|---|
| `prisma/schema.prisma` | Thêm `botInboundEventId`, relation fields, 5 bảng mới; giữ `Request.source String?` trong v1 |
| `prisma/migrations/xxx_bot_integration/migration.sql` | Migration + bot idempotency unique index SQL |
| `packages/api/src/routes/bot.ts` | Route handlers: `/api/bot/teams`, `/api/bot/zalo` |
| `packages/api/src/services/bot.service.ts` | `processInboundMessage()`, bind flow, dedup |
| `packages/api/src/services/requests.service.ts` | Extract shared `createRequestCore`/`createBotRequestCore` để bot không bypass SLA/audit/workflow |
| `packages/api/src/lib/bot-security.ts` | HMAC verify, `timingSafeEqual`, `getBoolEnv()` |
| `packages/api/src/lib/zalo.ts` | Zalo OA API client (sendMessage, token management) |
| `packages/api/src/lib/queue.ts` | Thêm `botReplyQueue`, `botTokenQueue`, `botReconcilerQueue` |
| `packages/api/src/workers/bot-reply.worker.ts` | DB-driven reply sender |
| `packages/api/src/workers/bot-reconciler.worker.ts` | 8-pass recovery reconciler |
| `packages/api/src/workers/bot-token.worker.ts` | Zalo token refresh với Redis lock |
| `packages/api/src/index.ts` | Register `/api/bot/*` trước JSON parser/internal-secret + start bot workers/job schedulers |
| `packages/api/src/services/bot.service.test.ts` | 40 test cases |
| `packages/api/src/routes/bot.route.test.ts` | Raw-body/HMAC/middleware-order route tests |
| `scripts/smoke-test-pa-dedup.ts` | PA flow idempotency smoke test |
| `scripts/zalo-init-token.ts` | Initial Zalo token provisioning |
| `docs/pa-flow-setup.md` | Hướng dẫn cài PA flow dedup |
| `docs/deploy-checklist-bot.md` | Deployment checklist cho bot integration |

---

## 11. Tests

### Service/route tests (55 cases)

**Happy path:**
- `[T01]` Teams create request (user bound)
- `[T02]` Teams create request (unbound → TEAMS_PUBLIC)
- `[T03]` Zalo bind flow: `/bind email` → OTP → `/verify code` → success
- `[T04]` Zalo create request (user bound)
- `[T05]` Zalo unbound message → no request, enqueue bind guidance reply

**Idempotency:**
- `[T06]` Duplicate Teams event (same externalEventId) → return existing requestId
- `[T07]` Zalo message without `externalEventId` / `message.msg_id` / `event_id` → 400, no request
- `[T08]` Retry after crash: P2002 on botInboundEventId → fetch existing request
- `[T09]` Retry after crash: BotSideEffect upsert no-op (idempotent)
- `[T10]` LostLeaseError: processorId không còn match → rollback, log, skip

**Duplicate event policies:**
- `[T11]` Duplicate + sideEffect sent → no re-enqueue, return requestId
- `[T12]` Duplicate + sideEffect failed → return requestId + portal message
- `[T13]` Duplicate + sideEffect pending/processing → "đang xử lý"
- `[T14]` Duplicate + event failed → error message

**State machine — inbound event:**
- `[T15]` Claim: received → processing (atomic increment)
- `[T16]` Claim: error → processing (retry)
- `[T17]` Claim fail: already claimed (race → another worker won)
- `[T18]` Claim fail: attemptCount >= MAX

**State machine — side effect:**
- `[T19]` pending → processing (worker claim)
- `[T20]` processing → sent (success)
- `[T21]` processing → pending (fail, attempts < MAX)
- `[T22]` processing → failed (fail, attempts >= MAX)

**Reconciler:**
- `[T23]` Stale pending > 30s → enqueue (no claim)
- `[T24]` Stale processing event + lease expired + attempts < MAX → error
- `[T25]` Stale processing event + lease expired + attempts >= MAX → failed
- `[T26]` error → received (reconciler retry)
- `[T27]` error + attempts >= MAX → failed (terminal)
- `[T28]` Stale processing side effect + lease expired + attempts < MAX → pending
- `[T29]` Stale processing side effect + lease expired + attempts >= MAX → failed
- `[T30]` pending + attempts >= MAX → failed

**Security:**
- `[T31]` Bad HMAC signature → 401
- `[T32]` Expired timestamp → 401
- `[T33]` Bad oaId (Zalo) → 401
- `[T34]` Missing HMAC fields → 400
- `[T34a]` Raw body parser preserves exact bytes used for HMAC
- `[T34b]` `/api/bot/*` does not require `x-internal-secret`
- `[T34c]` Bot route rejects malformed JSON after valid HMAC with 400
- `[T34d]` Redis rate-limit failure returns 429 fail-closed
- `[T34e]` Teams reply PA request includes HMAC headers and rejects missing/expired/bad signatures

**OTP:**
- `[T35]` Wrong OTP: increment attemptCount
- `[T36]` OTP expiry: reject after 10 min
- `[T37]` Max OTP attempts (5): block
- `[T38]` Correct OTP: create BotIdentityMapping
- `[T38a]` OTP email handoff uses Power Automate URL; no SMTP/nodemailer path
- `[T38b]` OTP bind rejects non-internal email domain

**Edge cases:**
- `[T39]` safeEnqueue: duplicate BullMQ jobId for the same attempt treated as success
- `[T40]` At-least-once: worker crash after send before DB mark sent → metric logged
- `[T41]` Send fail sets sideEffect back to pending and attempt-scoped job id allows re-enqueue
- `[T42]` Bot request core runs SLA/audit/automation/workflow hooks once after commit
- `[T43]` Bot priority `CRITICAL` input is capped to `HIGH`
- `[T44]` `BOT_TEAMS_PA_DEDUP_ENABLED=true` without reply webhook fails startup
- `[T45]` Same message text from two different `senderId` values within 60s creates independent events
- `[T46]` `createBotRequestCore` throw moves owned event `processing → error` immediately
- `[T47]` Completed BullMQ job with older attempt id does not block enqueue for next DB attempt
- `[T48]` `BOT_TEAMS_PA_DEDUP_ENABLED=True` fails startup instead of becoming false

### PA Flow tests (manual, pre-deploy)

- `[PA01]` Happy path: worker calls reply PA webhook → SENT → 1 Teams message
- `[PA02]` Duplicate same clientTraceId → 200 skip, no second message
- `[PA03]` Concurrent duplicate (Postman parallel) → exactly 1 Teams message
- `[PA04]` FAILED retry: set row FAILED → re-send → SENT
- `[PA05]` ETag 412 handling: stale ETag → 200 skip
- `[PA06]` Missing clientTraceId → 400
- `[PA07]` Cleanup: verify daily flow deletes old rows
- `[PA08]` Stale PENDING: verify 30-min check marks STALE_PENDING
- `[PA09]` SENT row older than 1h + same clientTraceId → 200 skip, no second Teams message
- `[PA10]` Missing/bad/expired HMAC headers → 401 before `conversationId`/`replyText` use

---

## 12. Deployment Checklist

### Pre-deploy

- [ ] `BOT_ZALO_OTP_PEPPER` set (random 32-byte hex) trong production secrets
- [ ] `BOT_TOKEN_ENCRYPTION_KEY` set (random 32-byte hex)
- [ ] `BOT_TEAMS_INBOUND_WEBHOOK_SECRET` set
- [ ] `BOT_TEAMS_REPLY_WEBHOOK_URL` set nếu bật Teams reply
- [ ] `BOT_TEAMS_REPLY_WEBHOOK_SECRET` set nếu bật Teams reply
- [ ] `BOT_OTP_EMAIL_FLOW_URL` set nếu bật Zalo bind
- [ ] `BOT_ZALO_APP_SECRET` set
- [ ] `BOT_ZALO_OA_ALLOWLIST` set với OA ID đúng
- [ ] Deploy target là PostgreSQL
- [ ] `pnpm --filter @ctd/api exec prisma validate` pass
- [ ] Prisma migration chạy thành công (bao gồm bot idempotency unique index)
- [ ] Verify unique index tồn tại: `SELECT indexname FROM pg_indexes WHERE tablename = 'BotInboundEvent'`
- [ ] Verify `/api/bot/*` được mount trước `express.json()` và trước `requireInternalSecret`
- [ ] Verify bot job schedulers đã được `upsertJobScheduler()` khi startup

### Teams PA flow

- [ ] Teams inbound PA flow đã import và configure
- [ ] Teams reply PA flow URL đã cấu hình vào `BOT_TEAMS_REPLY_WEBHOOK_URL`
- [ ] Teams reply PA flow verify HMAC/timestamp trước khi đọc `conversationId`/`replyText`
- [ ] Dataverse table `BotReplyDedup` đã tạo với unique constraint trên `clientTraceId`
- [ ] PA flow dedup logic đã implement (xem [PA Flow Setup](#13-pa-flow-setup-teams-reply-dedup))
- [ ] Chạy smoke test: `npx tsx scripts/smoke-test-pa-dedup.ts`
- [ ] Chờ 30–120 giây, verify trong Teams: chỉ 1 message `[SMOKE TEST ...]` xuất hiện
- [ ] Set `BOT_TEAMS_PA_DEDUP_ENABLED=true`

### Post-deploy verification

- [ ] Startup logs: không có warning `BOT_TEAMS_PA_DEDUP_ENABLED`
- [ ] Test Teams message end-to-end: gửi tin → kiểm tra request tạo trong portal
- [ ] Test Zalo bind flow: `/bind email` → OTP → `/verify code`
- [ ] Test Zalo chưa bind: gửi text thường → không tạo request, bot trả hướng dẫn bind
- [ ] Monitor `bot.reply.mark_sent_lost_lease` counter (should be near 0)
- [ ] Monitor `bot.event.exhausted` counter

---

## 13. PA Flow Setup (Teams reply dedup)

### Dataverse table: BotReplyDedup

```
Columns:
  clientTraceId  Text (max 100 chars, Required, Unique = ON)
  createdAt      DateTime (Required, default: utcNow())
  status         Text (values: PENDING | SENT | FAILED | STALE_PENDING)
  claimedAt      DateTime (nullable)
```

**Bắt buộc: bật Unique constraint trên `clientTraceId`**
→ Dataverse table designer → clientTraceId column → "Unique" = Yes
→ Hoặc: Settings → Customizations → Alternate Keys → Add key on clientTraceId

### PA Flow logic (pseudocode)

```
TRIGGER: HTTP Request từ `bot-reply.worker`

1. Verify HMAC headers before reading routing fields
   - Require X-Bot-Reply-Timestamp within 5 minutes
   - Require X-Bot-Reply-Signature = sha256=HMAC_SHA256(secret, timestamp + "." + rawBody)
   - IF invalid: respond 401, terminate

2. Validate clientTraceId exists in body
   IF missing: respond 400, terminate

3. Pre-check (optimization — not race guard):
   GET BotReplyDedup WHERE clientTraceId = body.clientTraceId
   IF found AND status IN (PENDING, SENT):
     → respond 200 (skip), terminate
   IF found AND status = FAILED:
     → PATCH row: status = PENDING, claimedAt = now (conditional update với ETag If-Match)
     IF 412: another retry won → respond 200, terminate
     → proceed to send (step 5)
   IF not found:
     → proceed to step 4

4. Create dedup row (atomic):
   CREATE BotReplyDedup { clientTraceId, status: "PENDING", createdAt: now }
   IF duplicate key error (0x80040237 / 412):
     → respond 200 (skip), terminate
   IF other error:
     → respond 500 (PA retries), terminate

5. Send adaptive card to Teams channel

6. Update dedup row:
   IF success: status = SENT, sentAt = now
   IF fail: status = FAILED, lastError = error.message
   → respond accordingly (200 success / 500 fail)
```

### Error detection (Dataverse duplicate key)

```
HTTP status: 412 Precondition Failed (alternate key)
             OR OData error code: 0x80040237
             OR error message contains: "matching key values"

Configure Run After → has failed:
  Branch A: statusCode == 412 OR error.code == "0x80040237"
    → respond 200 skip, terminate
  Branch B: other errors (5xx, network, permission)
    → respond 500, terminate (PA retries)
```

**Nếu connector không expose statusCode:** dùng HTTP action thay vì "Update a row" action:
```
Method: PATCH
URL: {DataverseUrl}/api/data/v9.2/cr_botreplydesups({rowId})
Headers:
  If-Match: {etag from GET response}
  OData-Version: 4.0
Body: { "cr_status": "PENDING" }
```

### Retention

Daily scheduled cleanup flow:
```
Filter: createdAt < utcNow()-7d
  AND status IN (SENT, FAILED, STALE_PENDING)
Delete matching rows (paginate via $skiptoken until empty)
```

Stale PENDING detection (run in cleanup):
```
Filter: status = PENDING AND createdAt < utcNow()-30min
Update: status = STALE_PENDING
Alert: log/notify for manual inspection
```

### Dedup window semantics

- Atomicity: Dataverse unique constraint (không phải check-then-create)
- Effective window: 7 ngày (cleanup interval)
- `clientTraceId` = `BotSideEffect.id` → không reuse → không cần time-window logic
- Pre-check filter (1h) chỉ là performance optimization

---

## Delivery Guarantees Summary

| Channel | Guarantee | Mitigation |
|---|---|---|
| Teams | Near-idempotent | PA flow `clientTraceId` dedup với Dataverse unique constraint |
| Zalo | AT-LEAST-ONCE | Duplicate "Yêu cầu #XYZ đã tạo" là acceptable (informational) |

**Failure window (cả 2 channel):** worker crash sau `sendBotReply()` thành công nhưng trước DB mark `sent`.
- Xác suất: rất thấp (crash trong < 1 giây)
- `BOT_REPLY_LEASE_MS` (600s) >> HTTP timeout (30s) → reconciler không race với worker đang send
- Monitor: `bot.reply.mark_sent_lost_lease`
