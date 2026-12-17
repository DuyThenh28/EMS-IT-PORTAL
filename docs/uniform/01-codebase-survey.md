# Khảo sát codebase EMS-IT-Portal — chuẩn bị module Quản lý đồng phục

> Khảo sát read-only, không sửa file nào trong lượt này. Mốc thời gian: 2026-09-21, dựa trên nhánh làm việc hiện tại (`thynm`), migration mới nhất `20260918093735_add_missing_columns`.
> Chỗ nào không xác nhận được từ code thì ghi rõ "không chắc" / "chưa xác nhận" thay vì đoán.

## 1. Kiến trúc tổng thể

**Monorepo:** pnpm workspaces (`pnpm-workspace.yaml`, `pnpm@9.12.0`), 2 package:

| Package | Tên | Vai trò |
|---|---|---|
| `packages/api` | `@ctd/api` | Backend Express + Prisma + PostgreSQL |
| `packages/web` | `@ctd/web` | Frontend Next.js 15 (App Router) |

Lệnh gốc (`package.json` root): `pnpm dev` chạy song song cả hai qua `concurrently`; `pnpm seed` = `pnpm --filter @ctd/api run db:seed`; `pnpm test` / `pnpm test:e2e` chỉ chạy phía web (xem mục 9).

**Web ↔ API giao tiếp qua một proxy Next.js duy nhất, không gọi thẳng từ browser:**
- `packages/web/src/app/api/[...path]/route.ts` — catch-all route, nhận mọi method (GET/HEAD/POST/PUT/PATCH/DELETE/OPTIONS). Với path không nằm trong allowlist public (`packages/web/src/lib/api-proxy-policy.ts`), nó gọi `getServerSession(authOptions)`, rồi forward request sang `BACKEND_URL` (mặc định `http://localhost:3001`, trong Docker là `http://api:3001`) kèm:
  - `x-internal-secret` = `INTERNAL_API_SECRET` (secret dùng chung web↔api)
  - `x-user-id`, `x-user-role`, `x-user-email`, `x-user-name`, `x-user-dept`, `x-user-extra-roles` — lấy từ session NextAuth, KHÔNG phải JWT được API tự verify
  - `authorization: Bearer <accessToken>` — access token Azure AD thật của user (dùng cho các lệnh gọi MS Graph phía API)
- Phía API, `packages/api/src/middleware/auth.ts` **không tự verify JWT** — nó tin các header `x-user-*` ở trên, với điều kiện `x-internal-secret` khớp (so sánh bằng `timingSafeEqual`). Comment trong code ghi rõ: Nginx có nhiệm vụ strip các header `x-user-*` khỏi mọi request đến trực tiếp từ client ngoài — nghĩa là **API tin tưởng lớp mạng nội bộ (Docker network + Nginx), không có auth độc lập ở tầng API**. Cần nhớ điều này khi thêm module mới: mọi route API mới vẫn phải đi qua proxy này để có identity đáng tin.
- Route `/api/approvals/decide` và `/api/auth/[...nextauth]` và `/api/upload` có route Next.js riêng (không qua catch-all).

**Stack & phiên bản chính** (từ `package.json` từng package):

| Layer | Công nghệ | Version |
|---|---|---|
| Backend runtime | Node + Express | `express ^4.21.2` |
| ORM | Prisma | `prisma` / `@prisma/client ^5.22.0` |
| DB | PostgreSQL (qua PgBouncer) | `postgres:16-alpine` (docker-compose) |
| Queue/cache | Redis + BullMQ | `ioredis ^5.6.1`, `bullmq ^5.51.0` |
| Frontend | Next.js (App Router) | `15.5.21` |
| Auth frontend | NextAuth | `4.24.15` |
| UI data fetch | SWR | `^2.4.1` |
| Validation | Zod | api dùng `zod ^4.4.3`, web dùng `zod ^3.23.8` — **hai major khác nhau giữa 2 package, không dùng chung** |
| Styling | Tailwind | `^3.4.1` |
| Test web | Vitest + Playwright | `vitest ^4.1.10`, `@playwright/test ^1.60.0` |
| Diagram/flow UI | `@xyflow/react` | `^12.11.1` (dùng cho workflow builder) |

**Hạ tầng chạy (docker-compose.yml):** `postgres`, `postgres-backup`, `pgbouncer`, `redis`, `api`, `web`, `nginx` (reverse proxy, TLS). Postgres không expose port ra ngoài; API kết nối qua PgBouncer (`DATABASE_URL`) và có `DIRECT_DATABASE_URL` riêng (bypass PgBouncer) dùng cho `prisma migrate`.

## 2. Tầng dữ liệu

**ORM:** Prisma 5, schema tại `packages/api/prisma/schema.prisma` (1255 dòng, 52 model, 1 enum duy nhất là `UploadFinalizationStatus`).

**Migration:** `packages/api/prisma/migrations/<timestamp>_<mo_ta_snake_case>/migration.sql` — quy ước Prisma chuẩn, timestamp `YYYYMMDDHHMMSS`. Có 40 thư mục migration tính đến `20260918093735_add_missing_columns`. Chạy bằng `pnpm --filter @ctd/api db:migrate` (prod, `prisma migrate deploy`) hoặc `db:migrate:dev`. File `ems_diff.sql` nằm cạnh migrations — **không xác nhận** mục đích chính xác (không đọc nội dung), khả năng là bản diff thủ công dùng lúc đối soát schema, không phải migration chính thức.

**Convention đặt tên bảng/cột — KHÔNG đồng nhất tuyệt đối, cần biết trước khi thêm model mới:**
- Đa số model (44/52) có `@@map("snake_case_so_nhieu")`, ví dụ `Department → departments`, `RequestStep → request_steps`, `Asset → assets`, `AssetTransfer → asset_transfers`.
- 8 model **không có `@@map`**, dùng thẳng tên PascalCase của model làm tên bảng (case-sensitive, quoted identifier trong Postgres): `User`, `Request`, `RequestAttachment`, `BotIdentityMapping`, `BotInboundEvent`, `BotBindPending`, `BotChannelToken`, `BotSideEffect`. Đây là các model cũ/lõi (Request, User) hoặc nhóm bot mới thêm sau — có vẻ là do lịch sử phát triển hơn là chủ đích thiết kế; **không chắc** có quy ước bắt buộc phải theo, nhưng đa số model MỚI trong repo đều có `@@map` snake_case, nên đây nên là default khi thêm model cho module đồng phục.
- Field/cột: hầu hết camelCase, Prisma tự map sang cột DB camelCase-as-is (chỉ 1 dòng `@map(` ở cấp field trong toàn schema) — nghĩa là cột DB giữ nguyên camelCase, không tự động snake_case hoá.
- ID: `String @id @default(cuid())` xuyên suốt — không dùng auto-increment int.
- Index: rất nhiều composite index tối ưu theo pattern lọc thật (`@@index([departmentId, status, createdAt])` kiểu vậy) — nên soi các model gần giống (Request, Asset) để bắt chước pattern index khi query theo dept/status/employee.

**Seed dữ liệu:** không có 1 file seed duy nhất — nhiều script độc lập trong `packages/api/prisma/`:
`seed.ts` (chạy mặc định qua `pnpm run db:seed`, tạo 1 department + 1 admin user bằng `upsert` với ID cố định), `seed-admins.ts`, `seed-bookings.ts`, `seed-catalog.ts`, `seed-document-templates.ts`, `seed-group-members.ts`, `seed-requests.ts`, `seed-rooms.ts` (+ `seed-rooms.sql`), `seed-test-users.ts`. Chạy bằng `ts-node --project tsconfig.seed.json <file>`, hầu hết dùng pattern `prisma.<model>.upsert({ where: <business key hoặc id cố định>, update:{}, create:{...} })` — idempotent, an toàn chạy lại nhiều lần. Không có seed cho asset hay uniform.

## 3. Trace module `requests` từ DB đến UI

Đã chọn `requests` (ưu tiên theo yêu cầu, module này đầy đủ và trưởng thành nhất). Danh sách file chính xác theo từng lớp:

| Lớp | File |
|---|---|
| DB (Prisma model) | `packages/api/prisma/schema.prisma` — `model Request` (dòng 174), bảng vật lý tên `Request` (không có `@@map`, xem mục 2) |
| Service | `packages/api/src/services/requests.service.ts` (rất lớn — `listRequests`, `createRequest`, `getRequest`, `getRequestWithGraph`, `patchRequest`, `addRequestStep`, `editRequestStep`, ...) |
| Route/API | `packages/api/src/routes/requests.ts` (`GET /`, `POST /`, `GET /:id`, `PATCH /:id`, ...), gắn vào app tại `app.use("/api/requests", apiRateLimit, requestsRouter)` trong `packages/api/src/index.ts` |
| Proxy web | `packages/web/src/app/api/[...path]/route.ts` (forward `/api/requests/*` sang backend, xem mục 1) |
| State phía web | `packages/web/src/hooks/useRequests.ts` (`useRequests()`, `useRequest(id)`, `refreshRequests()` — dùng SWR + `packages/web/src/lib/fetcher.ts`) |
| Component UI | `packages/web/src/components/requests/` — `RequestCard.tsx`, `RequestDetail.tsx`, `RequestForm.tsx`, `CreateRequestModal.tsx`, `ServiceDeskRequestForm.tsx`, `CreateCalendarRequestModal.tsx`, `CommentThread.tsx`, `AuditTimeline.tsx`, `BulkActionBar.tsx`, `RequestMilestone.tsx`, `WatcherButton.tsx` |
| Type dùng chung | `packages/web/src/types/index.ts` (type `Request` phía web) |

**Pattern layering rút ra để bám theo cho module đồng phục:** route (Express Router, xác thực + parse query/body bằng Zod schema ở `packages/api/src/schemas.ts`) → gọi hàm ở `services/<module>.service.ts` (chứa toàn bộ logic nghiệp vụ + gọi `prisma` trực tiếp, KHÔNG có thêm lớp repository riêng) → trả JSON thô. Phía web: 1 file hook riêng theo module dùng SWR (`useXxx`) → gọi qua `fetcher.ts` → tới component. Không có Redux/Zustand — SWR cache + `mutate` là cơ chế state chính.

## 4. Cơ chế workflow/duyệt (`components/workflow`)

Có **hai cơ chế duyệt độc lập, không phải một**, cần phân biệt rõ trước khi thiết kế đồng phục:

### 4a. Engine đồ hoạ `WorkflowDefinition` / `WorkflowInstance` (cái nằm trong `components/workflow`)
- UI: `packages/web/src/components/workflow/WorkflowCanvas.tsx` (canvas kéo-thả dùng `@xyflow/react`), `NodePanel.tsx` (palette: `start`, `end`, `approval`, `condition`, `notify`, `assign`), `ConfigPanel.tsx` (form cấu hình node đang chọn), `nodes/{StartNode,EndNode,ApprovalNode,ConditionNode,NotifyNode,AssignNode}.tsx`. Type hợp đồng: `packages/web/src/types/workflow.ts`.
- API: `packages/api/src/routes/workflow-definitions.ts` (CRUD definition, validate Zod, ràng buộc theo `departmentId`), `packages/api/src/routes/workflow-instances.ts` (đọc instance theo request, `POST /:id/resume` để con người quyết định — đẩy job vào `workflowQueue` chứ không chạy đồng bộ), `packages/api/src/services/workflow.service.ts` (interpreter thật: `triggerWorkflowOnCreate/OnStatusChange`, `startInstance`, `executeNode`, `resumeWorkflow`), `packages/api/src/workers/workflow.worker.ts` (BullMQ worker queue `"workflow"`).
- Model Prisma (`schema.prisma` dòng ~1058–1139): `WorkflowDefinition { nodes Json, edges Json, trigger, departmentId }`, `WorkflowInstance { status, currentNodeId, context Json, requestId }`, `WorkflowStepLog`, `WorkflowApproval { approverId — MỘT user duy nhất, status PENDING/APPROVED/REJECTED }`.
- **Đặc điểm quan trọng:** engine này gắn cứng vào entity `Request` (được trigger từ sự kiện tạo/đổi trạng thái `Request`, node `condition` chỉ đọc field của `Request`). Mỗi node `approval` chỉ có **một** approver, và instance tạm dừng đến khi có quyết định — không có khái niệm số lượng, đợt cấp, hay lặp lại.

### 4b. Cơ chế `RequestStep` (nơi migration `multi_assignee_request_steps` bạn thấy nằm ở đây, KHÔNG thuộc engine 4a)
- Model `RequestStep` (`schema.prisma` dòng 355, bảng `request_steps`): mỗi bước có `order`, `status` (chuỗi tự do), `assigneeId` (cũ, đơn) + quan hệ nhiều-nhiều `assignees User[]` (thêm bởi 2 migration `20260907180000` và `20260908020000`). Đây là checklist thủ công (agent/admin tự thêm từng bước theo thứ tự trên 1 request cụ thể) — không đi qua đồ thị node/condition/notify nào cả. Logic nằm trong `requests.service.ts` (`addRequestStep`, `editRequestStep`).

### Trả lời thẳng: có tái dùng được cho "thư ký gửi → hành chính chốt → cấp nhiều đợt" không?

**Tái dùng được một phần (chỉ cấu hình) cho 2 bước đầu, KHÔNG tái dùng được cho "cấp nhiều đợt" nếu không viết thêm code/model mới.**

- "Thư ký gửi → hành chính chốt": nếu việc gửi được mô hình hoá thành tạo một `Request` (qua Service Catalog), thì chỉ cần tạo một `WorkflowDefinition` với `trigger: ON_CREATE`, node `start → approval(approverType: role/dynamic) → notify → end` — **không cần sửa code**, dùng nguyên `workflow-definitions.ts`, `workflow-instances.ts`, `workflow.service.ts`, `workflow.worker.ts`, và UI `WorkflowCanvas`/`ConfigPanel`.
- "Cấp nhiều đợt": engine 4a không có khái niệm số lượng/đợt/lặp lại — mỗi `WorkflowInstance` chạy một lượt duy nhất qua đồ thị rồi kết thúc (còn có ràng buộc unique ngăn nhiều instance chạy song song cho cùng request). Muốn cấp theo nhiều đợt (VD: cấp đồng phục hè, rồi đợt bổ sung sau vài tháng), cần **model mới** kiểu `UniformIssuanceBatch`/`UniformIssuanceLine` (số lượng, size, ngày cấp, người nhận) tham chiếu tới `Request`/`WorkflowInstance` đã duyệt, cộng route/service mới để ghi nhận từng đợt — không có sẵn.
- **Không dùng `RequestStep` (4b) cho việc này** — nó là checklist tuần tự thủ công cho một ticket đơn lẻ, không có logic điều kiện/thông báo/số lượng, và không thiết kế để lặp lại theo đợt.

## 5. Module `assets`

**Đây là hệ tài sản vật lý được đánh mã từng đơn vị (serialized asset tracking), KHÔNG phải hệ tồn kho theo số lượng.** Bằng chứng trực tiếp từ `schema.prisma`:

- `model Asset` (dòng 688, bảng `assets`): `assetTag` **unique**, `rfidTag` **unique**, `serialNumber?`, `status` (`IN_STOCK|IN_USE|MAINTENANCE|RETIRED|DISPOSED|IN_TRANSIT`), `assignedToId?` (1 user) hoặc `assignedDeptId?` (1 phòng ban) — **không có field `quantity` ở bất kỳ đâu trong model này**.
- `model AssetTransfer` (dòng 928) + `model AssetTransferItem` (dòng 987, `@@unique([transferId, assetId])`) — mỗi dòng transfer-item là **một** asset vật lý cụ thể đang được chuyển, xác nhận bằng RFID scan từng cái một (`RFIDScanModal.tsx`, code kiểm `scannedItemIds.length === transfer.items.length`).
- Logic nằm thẳng trong `packages/api/src/routes/assets.ts` (không có `services/assets.service.ts` riêng — chỉ có `services/assetEmail.ts` cho email). File hỗ trợ: `packages/api/src/lib/asset-org-department.ts` (map cây tổ chức PA → Department, không phải logic tồn kho).
- UI: `packages/web/src/components/assets/` (`CreateTransferModal.tsx` chọn từng asset theo `assetTag`/`rfidTag`, `RFIDScanModal.tsx`, `TransferMilestone.tsx`) và `packages/web/src/app/asset-approval/[token]/page.tsx` + `.../it/[token]/page.tsx` (trang duyệt qua token trong email, không cần đăng nhập — cơ chế duyệt 2 bước quản lý→IT riêng, KHÔNG dùng chung engine workflow ở mục 4a).

**Trả lời thẳng: có tái dùng cho kho đồng phục được không? Không tái dùng được nguyên trạng — cần mô hình dữ liệu mới.**

Đồng phục cần "SKU + size + số lượng tồn theo size + cấp theo đợt" — đây là mô hình *quantity-based*, còn `Asset` là mô hình *unit-based* (mỗi dòng = một món cụ thể, không đếm được "còn bao nhiêu size M"). Thêm field `quantity` vào `Asset` sẽ phá vỡ toàn bộ ràng buộc hiện có (`AssetTransferItem` unique theo từng asset, logic khoá/đếm số lượng asset bị lock khi transfer). Khuyến nghị: coi `AssetTransfer` (duyệt 2 bước qua email-token + trạng thái) là **tham khảo về pattern quy trình**, nhưng dựng bảng mới riêng cho đồng phục (kiểu `UniformItem` + `UniformStock(itemId, locationId/deptId, size, quantity)` + `UniformIssuance/IssuanceLine`), không kế thừa trực tiếp từ `Asset`.

## 6. Auth & phân quyền

- **Đăng nhập:** NextAuth (`packages/web/src/lib/auth.ts`) với 3 provider: Azure AD SSO (chính thức, `next-auth/providers/azure-ad`), Credentials (email+password cho user không SSO — POST `/api/internal/auth/credentials`, so khớp bằng `bcryptjs` với `User.passwordHash`), và `test-credentials` chỉ bật khi `ENABLE_TEST_AUTH=true` (dùng cho Playwright, không bao giờ bật ở production).
- **Phía API không tự verify JWT** — tin header `x-user-*` do proxy Next.js gắn vào sau khi đã tự xác thực session (xem mục 1). Mọi request tới API bắt buộc có `x-internal-secret` đúng.
- **Vai trò (role):** lưu dạng `String` trên `User.role` + `User.extraRoles` (chuỗi phân tách bằng dấu phẩy) — **không có `enum Role` trong Prisma schema**, quy ước 6 giá trị hợp lệ: `USER, AGENT, IT, ADMIN, DEPT_ADMIN, SECURITY`, khai báo tập hợp hợp lệ ở `packages/api/src/lib/roles.ts` (`normalizeRole`, `isAdminRole`, `isAgentRole`) và ở proxy web `VALID_PROXY_ROLES` trong `api-proxy-policy.ts`.
- **Phân quyền là CẢ role-based lẫn scope-based (theo phạm vi dữ liệu):**
  - Role-based: `requireRole("AGENT","IT","ADMIN")` kiểu middleware ở route (`packages/api/src/middleware/auth.ts`), route-level gate ở `packages/web/src/middleware.ts` (`/admin`, `/workspaces`, `/dept-admin` yêu cầu role cụ thể).
  - Scope-based: `packages/api/src/lib/request-authz.ts` — `canViewRequest`/`canClaimRequest` kiểm theo `requesterId`/`assigneeId`/`departmentId` (AGENT chỉ thấy ticket phòng ban mình hoặc được gán; DEPT_ADMIN/USER chỉ thấy của chính mình).
- **Nơi khai báo chính sách đọc-được:** `ROLE_MATRIX.md` (gốc repo) — bảng ma trận role × khu vực chức năng, quy tắc SSO (không tự nâng quyền), quy tắc duyệt theo `directSupervisorId`/`seniorManagerId`. Đây là tài liệu tham khảo quan trọng nhất khi thiết kế phân quyền cho module đồng phục (VD: ai được duyệt, ai chỉ xem của mình).
- **Lưu ý cho module mới:** file `ROLE_MATRIX.md` ghi "mail phải qua Power Automate, app không được tự gửi SMTP" nhưng code hiện tại (`mailer.ts`) gửi SMTP trực tiếp — tài liệu này có chỗ đã lỗi thời so với code, xem thêm mục 8.

## 7. Tích hợp hệ thống ngoài & credential

Tất cả tích hợp đều là **client tự viết riêng lẻ (bespoke)** — không tìm thấy lớp HTTP client dùng chung nào (không có class `HttpClient`, không dùng `axios`, mỗi integration tự `fetch()` với timeout/retry riêng).

| Hệ ngoài | File chính | Giao thức | Credential (env) |
|---|---|---|---|
| Zalo OA (chatbot) | `packages/api/src/lib/zalo.ts` | REST | `BOT_ZALO_APP_ID`, `BOT_ZALO_APP_SECRET`; token OA lưu mã hoá AES-256-GCM trong DB (`BotChannelToken`), key từ `BOT_TOKEN_ENCRYPTION_KEY` |
| Microsoft Graph (đặt lịch phòng họp) | `packages/api/src/services/graph.service.ts` | REST | Không dùng app secret riêng — dùng access token Azure AD của chính user (forward từ NextAuth session) |
| Teams/Zalo/n8n chatbot | `packages/api/src/lib/bot-notifier.ts`, `routes/bot.ts`, `services/bot.service.ts` | Webhook (Power Automate) | `BOT_TEAMS_INBOUND_WEBHOOK_SECRET`, `BOT_TEAMS_REPLY_WEBHOOK_URL/SECRET` |
| Power Automate — đồng bộ org/employee (CMDB) | `packages/api/src/routes/assets.ts` | REST/webhook trigger | `SYNC_ORGS_OLD_URL`, `SYNC_ORGS_NEW_URL`, `SYNC_EMPLOYEES_URL`, `SYNC_API_KEY` (header `x-api-key`) |
| Power Automate — thông báo Teams | `packages/api/src/workers/teams.worker.ts` | Webhook | `PA_TEAMS_WEBHOOK_URL`, `PA_SLA_WEBHOOK_URL` |
| AI (sinh tiêu đề request) | (dùng trong `lib/ai.ts`, không đọc sâu) | REST OpenAI-compatible | `AI_API_BASE_URL`, `AI_API_KEY`, `AI_MODEL` |

**Không có SOAP/XML client nào trong repo** (đã tìm không thấy). Credential nạp qua biến môi trường (`.env`, xem `packages/api/.env.example`), không có vault/secret-manager riêng ngoài thư mục `secrets/` (dùng cho Docker secrets của Postgres/Redis password). **Không có HTTP client dùng chung** — nếu module đồng phục cần gọi hệ ngoài, sẽ phải viết client riêng theo đúng pattern hiện có (mỗi integration một file trong `lib/` hoặc `services/`).

## 8. Gửi email & job nền/scheduler

- **Có service mailer dùng chung:** `packages/api/src/lib/mailer.ts` — các hàm gửi theo nghiệp vụ (`sendApprovalRequestEmail`, `sendStatusChangeEmail`, `sendCompletionEmail`, `sendGenericNotification`...), tất cả bọc qua `packages/api/src/lib/email-delivery-log.ts` để đảm bảo **idempotent** (khoá theo `idempotencyKey`, chống gửi trùng, ghi log vào bảng `email_delivery_logs`).
- **Transport thật:** `packages/api/src/services/assetEmail.ts` dùng `nodemailer` gửi SMTP trực tiếp qua Office 365 (`SMTP_HOST/PORT/USER/PASS`).
- ⚠️ **Có mâu thuẫn tài liệu cần biết:** `MAIL_FLOW_DESIGN_NOTES.md` (gốc repo) ghi rõ đây là **thiết kế tương lai, chưa áp dụng** ("Scope: future Power Automate-only design. Not part of the current request-form hardening goal.") — mục tiêu cuối là mọi mail phải qua Power Automate, EMS không tự gửi SMTP. Nhưng code hiện tại (`mailer.ts`/`assetEmail.ts`) **đang** gửi SMTP trực tiếp, và `.env.example` ghi chú SMTP "replaces Power Automate, blocked by PA webhook". Tức là: **hiện trạng = SMTP trực tiếp; định hướng dài hạn = chuyển hết sang Power Automate.** Khi thiết kế email cho module đồng phục, nên hỏi người phụ trách xem có bắt phải theo hướng PA-only ngay từ đầu không, hoặc tạm dùng theo pattern SMTP hiện tại như các module khác — **không tự quyết, đây là quyết định kiến trúc đã có ghi chú riêng**.
- **Job nền/queue:** BullMQ trên Redis. `packages/api/src/lib/queue.ts` định nghĩa các queue: `emailQueue`, `teamsQueue`, `slaQueue`, `botReplyQueue`, `botReconcilerQueue`, `botTokenQueue`, `workflowQueue`, `licenseQueue`. Worker tương ứng nằm ở `packages/api/src/workers/*.worker.ts` (email, sla, teams, report, workflow, bot-reply, bot-reconciler, bot-token, license).
- **Scheduler:** không có cron/systemd timer riêng — dùng chính cơ chế lặp lại của BullMQ (`queue.add(..., { repeat: { every: ms } })` hoặc `queue.upsertJobScheduler(...)`), ví dụ `sla.worker.ts` quét mỗi 15 phút, `bot-reconciler.worker.ts` mỗi 30s, `license.worker.ts` theo lịch riêng. Nếu module đồng phục cần việc định kỳ (VD: nhắc duyệt tồn, cảnh báo hết size), nên dùng đúng pattern `upsertJobScheduler` này, không cần thêm hạ tầng cron mới.

## 9. Test

- **Web (`packages/web`):** Vitest (unit/component, `vitest.config.ts`, môi trường jsdom) + Playwright (e2e, `playwright.config.ts`). Chạy bằng `pnpm test` (vitest) / `pnpm test:e2e` (playwright), có trong `.github/workflows/ci.yml`.
  - 9 file test unit/component trong `packages/web/src/tests/{unit,components}` — chủ yếu component UI cơ bản (Badge, Button, EmptyState, RequestDetail) và logic thuần (api-proxy-policy, attachment-url, utils).
  - 5 file e2e trong `packages/web/src/tests/e2e` (login, requests, it-queue, admin, workspaces).
  - `vitest.config.ts` có bật coverage provider `v8` nhưng **không đặt ngưỡng (threshold)** — không có coverage gate, và CI không chạy `--coverage`.
- **API (`packages/api`):** **không có framework test chuẩn nào** (không Jest/Vitest/Mocha, không file `*.test.ts`/`*.spec.ts`, không script `test` trong `package.json`). Thay vào đó có 35 file `*.selfcheck.ts` + 1 file `*.fullcheck.ts` rải trong `lib/`, `services/`, `routes/`, `middleware/`, `workers/` — đây là **script assert thủ công** (dùng `node:assert/strict`, chạy tay bằng `ts-node`), không có runner tự động nào gọi chúng, không nằm trong CI. `*.fullcheck.ts` (ví dụ `license.worker.fullcheck.ts`) còn đụng DB thật, không an toàn chạy tuỳ tiện.
- **Độ phủ hiện tại: không có số liệu coverage nào được đo/ghi lại** — không nên đoán %. Nhận định định tính: phạm vi test rất hẹp so với quy mô ứng dụng (nhiều module lớn như workflow, assets, licenses, bot hầu như không có test tự động). Nếu module đồng phục cần test, nên viết theo đúng 2 kiểu đã có: vitest cho unit phía web, `*.selfcheck.ts` kiểu assert cho logic thuần phía API (biết rằng đây không phải CI gate).

## 10. Tài liệu liên quan trong `docs/` và `.llmwiki/`

- `docs/` chỉ có 4 file, **toàn bộ liên quan tới tích hợp chatbot/Teams/Zalo**, không liên quan trực tiếp tới request-core, workflow, assets hay đồng phục: `bot-integration-plan.md`, `CHATBOT_SETUP.md`, `deploy-checklist-bot.md`, `pa-flow-setup.md`.
- `.llmwiki/wiki/` — `concepts/`, `entities/`, `sources/adr/`, `sources/draft/` đều **rỗng**. `sources/provenance/` chỉ có 2 file log phiên làm việc tự sinh (không phải tài liệu nghiệp vụ). `index.md` chỉ liệt kê 2 file provenance đó. Nói cách khác: **chưa có wiki tri thức nào được viết cho repo này** — không có tài liệu kiến trúc/thiết kế đã được distill.
- **Không có tài liệu nào về đồng phục/tồn kho** — xác nhận không tồn tại, đúng như dự đoán.
- Tài liệu ở gốc repo (ngoài `docs/` và `.llmwiki/`, nhưng đáng đọc trước khi code): `ROLE_MATRIX.md` (auth/phân quyền, đã tóm tắt ở mục 6), `MAIL_FLOW_DESIGN_NOTES.md` (định hướng email, mục 8), `CAPABILITIES.md`, `DEPLOY.md`, `SETUP.md`, `HUONG_DAN_SU_DUNG.md` (hướng dẫn dùng bằng tiếng Việt) — các file này chưa được đọc sâu trong khảo sát này, chỉ xác nhận tồn tại.

---

## Tổng hợp khuyến nghị nhanh cho module đồng phục (dựa trên khảo sát trên, không phải quyết định cuối)

1. **DB:** thêm model mới theo đúng convention snake_case `@@map`, `id String @default(cuid())`, index composite theo pattern của `Request`/`Asset`. Không mở rộng `Asset` — dựng bảng riêng cho tồn kho theo size/số lượng.
2. **Duyệt "thư ký gửi → hành chính chốt":** cấu hình được bằng `WorkflowDefinition` có sẵn nếu việc gửi là tạo một `Request`; không cần code mới cho bước duyệt 1 cấp.
3. **"Cấp nhiều đợt":** cần model + route/service mới (không có sẵn ở cả engine workflow lẫn module assets).
4. **Auth:** dùng lại `requireAuth`/`requireRole` + viết file `*-authz.ts` kiểu `request-authz.ts` nếu cần scope theo phòng ban.
5. **Email:** theo pattern SMTP+BullMQ hiện tại cho nhất quán với phần còn lại của app, nhưng cần xác nhận với chủ dự án về định hướng Power-Automate-only trong `MAIL_FLOW_DESIGN_NOTES.md` trước khi quyết.
6. **Test:** viết vitest cho phần UI/logic web, cân nhắc `*.selfcheck.ts` cho logic authz/state-machine phía API theo đúng convention hiện có.
