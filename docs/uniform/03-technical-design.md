# THIẾT KẾ KỸ THUẬT — MODULE ĐỒNG PHỤC

> Bản này ánh xạ `00-business-spec.md` vào codebase thật của EMS-IT-Portal,
> dựa trên `01-codebase-survey.md` (khảo sát 21/09/2026).
> **Phiên bản 0.1 — Draft.** Mọi mục đánh dấu ⛔ là quyết định chưa chốt, cấm tự quyết.

---

## 1. QUYẾT ĐỊNH KIẾN TRÚC

### ADR-01 ⛔ — Yêu cầu đồng phục có gắn với entity `Request` không?

**Bối cảnh.** Engine `WorkflowDefinition`/`WorkflowInstance` chỉ trigger được từ
entity `Request` (theo khảo sát mục 4a). Ngược lại, `Request` là mô hình ticket đơn,
không có cấu trúc nhiều dòng (nhiều nhân viên × nhiều item × nhiều size).

**Phương án đề xuất (chờ duyệt): LAI.**

```
Request (có sẵn, 1 bản ghi)
   │  └── WorkflowInstance   → duyệt 1 cấp: thư ký gửi → HC chốt
   │  └── Comment / Audit / Attachment / Watcher  (tái sử dụng)
   │
   └─1:1─ UniformRequest (mới)
             └── UniformRequestLine (nhiều)   1 NV × 1 item × 1 size
                     └── UniformIssue (nhiều) mỗi đợt cấp thực tế
```

- Workflow chỉ phụ trách **bước duyệt**, kết thúc ngay sau khi HC chốt.
- Việc cấp đợt 1 / đợt 2 / đợt 3 là **thao tác dữ liệu sau duyệt**, không đi qua
  workflow → không vướng ràng buộc "một instance mỗi request".

**Phương án thay thế:** `UniformRequest` hoàn toàn độc lập, tự làm duyệt và thông báo.
Sạch hơn về mô hình, nhưng mất toàn bộ phần bình luận / audit / thông báo có sẵn.

**Cần ai duyệt:** người phụ trách kiến trúc EMS-IT-Portal.

---

### ADR-02 ✅ ĐÃ CHỐT — Email gửi qua Microsoft Graph

**Quyết định (21/09/2026, Thy):** module đồng phục gửi email bằng **Microsoft Graph
API**, không dùng SMTP trực tiếp (`services/assetEmail.ts`) và không dùng Power Automate.

**Bối cảnh.** Repo hiện có 3 hướng khác nhau: code đang gửi SMTP qua nodemailer;
`MAIL_FLOW_DESIGN_NOTES.md` ghi định hướng PA-only; `services/graph.service.ts` đã
dùng Graph nhưng chỉ cho đặt phòng họp. Module này đi theo Graph.

#### ⚠️ Điểm mấu chốt: cần APPLICATION permission, không dùng lại được token hiện tại

`graph.service.ts` hiện gọi Graph bằng **access token delegated của chính user**
(forward từ NextAuth session qua header `authorization`). Cách đó **không dùng được**
cho email của module này, vì phần lớn email do job nền gửi khi **không có user nào
đăng nhập**:

| Email | Trigger | Có user context? |
|---|---|---|
| Có yêu cầu mới | Thư ký bấm gửi | ✅ |
| **Nhắc 3 ngày/lần (BR-36)** | BullMQ job | ❌ |
| Đã cấp hàng | HC bấm | ✅ |
| Cảnh báo tồn kho thấp | BullMQ job | ❌ |

⇒ Phải dùng **client credentials flow** với **application permission `Mail.Send`**.

#### Hạ tầng Graph — đã có sẵn, cần xác nhận 3 điểm

**Cập nhật 21/09/2026 (Thy):** công ty **đã có sẵn** đăng ký Microsoft Graph, không
cần xin cấp mới. Email module đồng phục gửi qua **hộp thư thông báo ứng dụng dùng chung**
(mail app notification) đã có sẵn.

⚠️ **Vẫn phải xác nhận 3 điểm sau trước khi lập kế hoạch PR-07**, vì "tenant có Graph"
và "app EMS gửi được mail tự động" là hai chuyện khác nhau:

| # | Cần xác nhận | Vì sao quan trọng |
|---|---|---|
| 1 | App EMS có quyền **`Mail.Send` loại Application** (không phải Delegated) và đã admin consent chưa? | `graph.service.ts` hiện chỉ dùng token **delegated** của user (đặt phòng họp). Delegated **không** gửi được khi job nền chạy lúc không có ai đăng nhập |
| 2 | Địa chỉ hộp thư gửi đi là gì? | Ghi vào `UNIFORM_MAIL_SENDER` |
| 3 | Đã có **Application Access Policy** giới hạn app chỉ gửi từ hộp thư đó chưa? | Không có policy, `Mail.Send` (Application) cho phép gửi dưới danh nghĩa **bất kỳ mailbox nào trong tenant** — rủi ro bảo mật nghiêm trọng, sẽ bị nêu khi audit |

Thông tin cần lấy về: `AZURE_TENANT_ID`, `GRAPH_APP_CLIENT_ID`, credential
(ưu tiên certificate hơn client secret), địa chỉ hộp thư gửi.

Nếu dùng client secret: ghi lại ngày hết hạn và đặt lịch nhắc gia hạn — secret hết hạn
là toàn bộ email **im lặng ngừng chạy**, không báo lỗi gì cho người dùng.

#### Yêu cầu triển khai

- Viết client mới `packages/api/src/lib/graph-app-client.ts` — lấy token bằng
  client credentials, **cache token** (hiệu lực ~1 giờ), tự refresh khi hết hạn.
  ❌ Không sửa `graph.service.ts` (đó là luồng delegated cho đặt phòng, giữ nguyên).
- Gửi bằng `POST /users/{senderUpn}/sendMail`.
- **Bọc qua `lib/email-delivery-log.ts`** để có `idempotencyKey` — bắt buộc,
  vì job nhắc lặp 3 ngày/lần rất dễ gửi trùng (BR-36).
- Đẩy qua `emailQueue` (BullMQ) như mọi email khác. Không gọi Graph trực tiếp
  từ service nghiệp vụ.
- **Xử lý throttling:** Graph/Exchange Online có giới hạn số mail mỗi phút và mỗi ngày
  trên một mailbox (cần tra lại con số hiện hành trước khi cấu hình). Gửi hàng loạt
  (nhắc nhiều thư ký cùng lúc) phải: bắt lỗi **HTTP 429**, đọc header `Retry-After`,
  retry theo backoff — dùng cơ chế retry sẵn có của BullMQ, và giới hạn tốc độ worker.
- `sendMail` không trả về message id. Nếu cần lưu id để tra cứu, dùng cách
  tạo draft rồi send. Chỉ làm nếu nghiệp vụ thực sự cần.
- Biến môi trường mới, thêm vào `packages/api/.env.example` với giá trị rỗng:
  `AZURE_TENANT_ID`, `GRAPH_APP_CLIENT_ID`, `GRAPH_APP_CLIENT_SECRET`
  (hoặc `GRAPH_APP_CERT_*`), `UNIFORM_MAIL_SENDER`.

#### ⛔ Câu hỏi còn lại (OQ-21)

Quyết định này mới áp cho module đồng phục, trong khi phần còn lại của app vẫn
gửi SMTP và tài liệu vẫn ghi định hướng PA-only. Cần hỏi người phụ trách kiến trúc:
có nên chuyển cả `lib/mailer.ts` sang Graph luôn không, hay để module đồng phục
chạy Graph riêng trước rồi đánh giá sau?

---

### ADR-03 ⛔ — Vai trò mới khai ở đâu?

**Bối cảnh.** Hệ thống có 6 vai trò dạng chuỗi: `USER, AGENT, IT, ADMIN, DEPT_ADMIN,
SECURITY` (`packages/api/src/lib/roles.ts`, `api-proxy-policy.ts`, `ROLE_MATRIX.md`).
Không có vai trò Thư ký và Hành chính.

| Phương án | Ưu | Nhược |
|---|---|---|
| **A.** Thêm role lõi mới | Rõ ràng, dùng được `requireRole()` | Đụng `roles.ts` + `api-proxy-policy.ts` + `ROLE_MATRIX.md`, ảnh hưởng toàn hệ thống |
| **B.** Dùng `User.extraRoles` (đã có) | Không đụng lõi, rủi ro thấp | Phải tự viết helper kiểm quyền cho module |

**Đề xuất: B**, kèm helper `packages/api/src/lib/uniform-authz.ts` viết theo đúng
pattern của `lib/request-authz.ts`.

**Cần ai duyệt:** người giữ `ROLE_MATRIX.md`.

---

### ADR-04 ⛔ — Nguồn dữ liệu nhân viên: Workday SOAP hay Power Automate có sẵn?

**Bối cảnh — phát hiện quan trọng.** `packages/api/src/routes/assets.ts` đã có đồng bộ
org/employee qua Power Automate với các biến môi trường:
`SYNC_ORGS_OLD_URL`, `SYNC_ORGS_NEW_URL`, `SYNC_EMPLOYEES_URL`, `SYNC_API_KEY`.

Hai biến `ORGS_OLD` / `ORGS_NEW` gợi ý hệ thống **đã từng xử lý bài toán tổ chức
cũ ↔ mới**, có thể liên quan trực tiếp tới vấn đề mã nhân viên cũ/mới (BR-80).

**Phải điều tra trước khi viết bất kỳ dòng SOAP client nào.** Câu hỏi:
1. Luồng Power Automate đó lấy dữ liệu từ đâu? Có phải từ Workday không?
2. Nó mang về những trường gì? Ghi vào bảng nào?
3. Có sẵn mã nhân viên cũ trong đó không?
4. Mở rộng luồng đó để lấy thêm trường có dễ hơn viết SOAP client mới không?

Repo hiện **không có bất kỳ SOAP/XML client nào** (khảo sát mục 7) — module đồng phục
sẽ là cái đầu tiên. Đó là lý do nữa để ưu tiên đi qua Power Automate hoặc Workday RaaS
(trả JSON/CSV) thay vì SOAP.

---

### ADR-05 ⛔ — Test cho engine định mức

**Bối cảnh.** `packages/api` **không có framework test nào** — chỉ có 35 script
`*.selfcheck.ts` chạy tay, không nằm trong CI, không có coverage gate.

Engine định mức (BR-20 → BR-25) là logic thuần, nhiều quy tắc, dễ sai — loại code
**bắt buộc phải có test tự động**. Hai lựa chọn:

| Phương án | Đánh giá |
|---|---|
| **A.** Thêm Vitest cho `packages/api` | Đúng chuẩn, chạy được trong CI. Là thay đổi về convention của repo → cần người phụ trách đồng ý |
| **B.** Viết `uniform-entitlement.selfcheck.ts` theo pattern hiện có | Nhất quán với repo, nhưng không ai chạy tự động → test sẽ mục dần |

**Đề xuất: A**, giới hạn phạm vi chỉ trong `src/services/uniform*` để không ảnh hưởng
phần còn lại. Đây là khoản đầu tư nhỏ nhưng trả lại rất nhiều — 12 test case ở
Mục 10 của business spec là thứ bảo vệ bạn khỏi lỗi tính sai định mức.

---

## 2. MÔ HÌNH DỮ LIỆU — PRISMA

### 2.1 Quy ước bám theo codebase

| Quy ước | Giá trị (theo khảo sát mục 2) |
|---|---|
| Khóa chính | `String @id @default(cuid())` — không dùng auto-increment |
| Tên bảng | `@@map("snake_case_so_nhieu")` — bắt buộc cho model mới |
| Tên cột | camelCase giữ nguyên, **không** snake_case hoá |
| Index | Composite theo pattern lọc thật, xem `Request` / `Asset` để bắt chước |
| Enum | Repo chỉ có 1 enum → **dùng String + hằng số trong `lib/`**, đúng như cách `User.role` đang làm |
| Migration | `pnpm --filter @ctd/api db:migrate:dev`, tên snake_case |
| Seed | Script riêng `prisma/seed-uniform.ts`, dùng `upsert` để idempotent |

### 2.2 ⛔ Câu hỏi kỹ thuật phải trả lời trước khi viết schema

**Nhân viên được lưu ở model nào?** Khảo sát nhắc tới `User` (tài khoản đăng nhập),
`Department`, và `lib/asset-org-department.ts` (map cây tổ chức Power Automate → Department).
Nhưng **chưa xác nhận** có model `Employee` riêng hay không.

- Nếu **có** model `Employee` → `UniformRequestLine.employeeId` trỏ vào đó.
- Nếu **không**, mọi thứ gắn vào `User` → phải kiểm tra `User` có đủ trường nghiệp vụ
  (ngày vào làm, nhóm hợp đồng, location) không, hoặc phải tạo bảng mở rộng.

Schema dưới đây tạm dùng `employeeId String` và **chưa khai quan hệ** — phải chốt
câu hỏi trên trước.

### 2.3 Schema đề xuất

```prisma
// ---------- Danh mục ----------

model UniformItem {
  id        String   @id @default(cuid())
  code      String   @unique
  name      String
  hasSize   Boolean  @default(true)
  unit      String   @default("cai")
  isActive  Boolean  @default(true)
  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt

  sizes        UniformSize[]
  comboLines   UniformComboLine[]
  policyLines  UniformPolicyLine[]
  grants       UniformEntitlementGrant[]
  requestLines UniformRequestLine[]
  stockTrx     UniformStockTransaction[]

  @@map("uniform_items")
}

model UniformSize {
  id              String @id @default(cuid())
  itemId          String
  code            String              // S, M, L, XL...
  sortOrder       Int    @default(0)
  measurementNote String?             // "Nguc 96-100cm" - hien thi khi chon size (BR-41)

  item         UniformItem          @relation(fields: [itemId], references: [id])
  requestLines UniformRequestLine[]
  stockTrx     UniformStockTransaction[]

  @@unique([itemId, code])
  @@index([itemId, sortOrder])
  @@map("uniform_sizes")
}

// ---------- Chinh sach & dinh muc ----------

model UniformPolicy {
  id            String    @id @default(cuid())
  code          String    @unique
  name          String
  effectiveFrom DateTime
  effectiveTo   DateTime?               // null = con hieu luc
  createdAt     DateTime  @default(now())

  lines UniformPolicyLine[]

  @@index([effectiveFrom, effectiveTo])
  @@map("uniform_policies")
}

model UniformPolicyLine {
  id              String @id @default(cuid())
  policyId        String
  employmentGroup String            // THU_VIEC | CHINH_THUC | ... (OQ-02)
  workArea        String            // VP | SITE
  grantEvent      String            // ONBOARD | PASS_PROBATION | FY_START
  itemId          String
  quantity        Int

  policy UniformPolicy @relation(fields: [policyId], references: [id])
  item   UniformItem   @relation(fields: [itemId], references: [id])
  grants UniformEntitlementGrant[]

  @@unique([policyId, employmentGroup, workArea, grantEvent, itemId])
  @@index([policyId, employmentGroup, workArea])
  @@map("uniform_policy_lines")
}

model UniformCombo {
  id            String    @id @default(cuid())
  code          String    @unique
  name          String
  workArea      String?
  effectiveFrom DateTime
  effectiveTo   DateTime?
  isActive      Boolean   @default(true)

  lines UniformComboLine[]

  @@map("uniform_combos")
}

model UniformComboLine {
  id       String @id @default(cuid())
  comboId  String
  itemId   String
  quantity Int

  combo UniformCombo @relation(fields: [comboId], references: [id])
  item  UniformItem  @relation(fields: [itemId], references: [id])

  @@unique([comboId, itemId])
  @@map("uniform_combo_lines")
}

// ---------- Dinh muc phat sinh (BR-20 -> BR-25) ----------
// KHONG co bang "so du". So du LUON tinh ra tu grant tru issue.

model UniformEntitlementGrant {
  id           String   @id @default(cuid())
  employeeId   String
  fiscalYear   Int                    // FY2027 = 01/07/2026 -> 30/06/2027
  itemId       String
  quantity     Int
  sourceEvent  String                 // ONBOARD | PASS_PROBATION | FY_START | MANUAL
  sourceDate   DateTime
  sourceRef    String?                // tham chieu su kien goc, de truy vet
  policyLineId String?
  createdAt    DateTime @default(now())
  createdBy    String?

  item       UniformItem        @relation(fields: [itemId], references: [id])
  policyLine UniformPolicyLine? @relation(fields: [policyLineId], references: [id])

  @@unique([employeeId, fiscalYear, itemId, sourceEvent, sourceDate])  // chong tao trung khi job chay lai
  @@index([employeeId, fiscalYear])
  @@index([fiscalYear, itemId])
  @@map("uniform_entitlement_grants")
}

// ---------- Yeu cau & cap phat ----------

model UniformRequest {
  id          String    @id @default(cuid())
  requestId   String    @unique          // 1:1 voi Request co san (ADR-01)
  code        String    @unique
  fiscalYear  Int
  createdById String
  status      String    @default("DRAFT")
  submittedAt DateTime?
  closedAt    DateTime?
  note        String?
  createdAt   DateTime  @default(now())
  updatedAt   DateTime  @updatedAt

  lines    UniformRequestLine[]
  receipts UniformReceipt[]

  @@index([status, fiscalYear, createdAt])
  @@index([createdById, status])
  @@map("uniform_requests")
}

model UniformRequestLine {
  id             String @id @default(cuid())
  uniformRequestId String
  employeeId     String
  itemId         String
  sizeId         String?
  qtyRequested   Int                    // thu ky de xuat
  qtyApproved    Int    @default(0)     // HC chot (BR-32)
  qtyIssued      Int    @default(0)     // tu cong tu cac Issue
  status         String @default("PENDING")

  uniformRequest UniformRequest @relation(fields: [uniformRequestId], references: [id])
  item           UniformItem    @relation(fields: [itemId], references: [id])
  size           UniformSize?   @relation(fields: [sizeId], references: [id])
  issues         UniformIssue[]

  @@index([uniformRequestId, status])
  @@index([employeeId, itemId])
  @@map("uniform_request_lines")
}

model UniformIssue {
  id                  String   @id @default(cuid())
  requestLineId       String
  batchNo             Int                    // dot 1, 2, 3... (BR-34)
  quantity            Int
  issuedById          String
  issuedAt            DateTime @default(now())
  stockTransactionId  String?  @unique
  note                String?

  requestLine      UniformRequestLine       @relation(fields: [requestLineId], references: [id])
  stockTransaction UniformStockTransaction? @relation(fields: [stockTransactionId], references: [id])

  @@unique([requestLineId, batchNo])
  @@index([issuedAt])
  @@map("uniform_issues")
}

model UniformReceipt {
  id               String   @id @default(cuid())
  uniformRequestId String
  confirmedById    String              // thu ky bam "Da nhan" (BR-35)
  confirmedAt      DateTime @default(now())
  note             String?

  uniformRequest UniformRequest @relation(fields: [uniformRequestId], references: [id])

  @@map("uniform_receipts")
}

// ---------- Kho (BR-50 -> BR-52) ----------
// MOI bien dong kho di qua DUY NHAT bang nay. Ton = tong giao dich.

model UniformStockTransaction {
  id        String   @id @default(cuid())
  itemId    String
  sizeId    String?
  trxType   String                     // RECEIPT | ISSUE | RETURN | ADJUST
  quantity  Int                        // duong = tang, am = giam
  refType   String?                    // UNIFORM_ISSUE | PURCHASE | STOCKTAKE
  refId     String?
  trxDate   DateTime @default(now())
  createdById String
  note      String?

  item  UniformItem   @relation(fields: [itemId], references: [id])
  size  UniformSize?  @relation(fields: [sizeId], references: [id])
  issue UniformIssue?

  @@index([itemId, sizeId, trxDate])
  @@index([trxType, trxDate])
  @@map("uniform_stock_transactions")
}

// ---------- Ho so nhan vien (BR-40, BR-80) ----------

model EmployeeUniformSize {
  id         String   @id @default(cuid())
  employeeId String
  itemId     String
  sizeId     String
  updatedById String
  updatedAt  DateTime @updatedAt

  @@unique([employeeId, itemId])
  @@map("employee_uniform_sizes")
}

model EmployeeLegacyCode {
  id          String    @id @default(cuid())
  employeeId  String
  legacyCode  String
  source      String                  // HC_EXCEL | PA_SYNC | MANUAL
  matchMethod String?                 // EMAIL | NAME_DEPT | NAME | MANUAL
  verifiedById String?
  verifiedAt  DateTime?
  createdAt   DateTime  @default(now())

  @@unique([legacyCode])
  @@index([employeeId])
  @@map("employee_legacy_codes")
}
```

> **Tồn kho** không làm thành bảng. Tạo view hoặc hàm tổng hợp từ
> `uniform_stock_transactions` để đảm bảo BR-51 (không nơi nào sửa thẳng số tồn).

---

## 3. BỐ CỤC CODE

Bám đúng pattern `requests` (khảo sát mục 3): **route → service → prisma**,
không có lớp repository.

### Backend — `packages/api/src`

```
routes/
  uniform-catalog.ts       danh muc item, size, combo
  uniform-policy.ts        chinh sach & dinh muc
  uniform-requests.ts      tao / xem / chot / cap phat
  uniform-stock.ts         nhap kho, ton kho, lich su giao dich
  uniform-reports.ts       bao cao theo nam tai chinh
services/
  uniform-entitlement.service.ts   ENGINE DINH MUC - loi, phai co test
  uniform-request.service.ts
  uniform-stock.service.ts
  uniform-sync.service.ts          dong bo nhan vien (cho ADR-04)
lib/
  uniform-authz.ts         theo pattern request-authz.ts
  fiscal-year.ts           helper FY (01/07 la cau hinh, khong hardcode - BR-12)
workers/
  uniform.worker.ts        job dong bo + job nhac mail
schemas.ts                 them Zod schema cho uniform (zod v4 phia api)
```

Đăng ký route trong `packages/api/src/index.ts` theo đúng mẫu hiện có:
```ts
app.use("/api/uniform/requests", apiRateLimit, uniformRequestsRouter);
```

### Frontend — `packages/web/src`

```
hooks/
  useUniformRequests.ts    SWR, theo mau useRequests.ts
  useUniformStock.ts
  useEmployeeEntitlement.ts
components/uniform/
  CreateUniformRequestModal.tsx   U-01 - go email -> hien dinh muc -> chon combo
  EmployeeEntitlementCard.tsx     bang dinh muc / da cap / con lai
  UniformRequestDetail.tsx        U-05 - HC chot so luong + nut Bo sung
  UniformIssueBatchPanel.tsx      lich su cac dot cap
  UniformStockTable.tsx           U-07 - ton theo item x size
app/uniform/...                   trang Next.js App Router
types/uniform.ts
```

⚠️ **Zod:** api dùng zod v4, web dùng zod v3 → **không chia sẻ schema giữa hai package**.
Viết riêng mỗi bên.

---

## 4. JOB NỀN & LỊCH CHẠY

Tái sử dụng BullMQ có sẵn. Thêm queue mới trong `packages/api/src/lib/queue.ts`:

```ts
export const uniformQueue = new Queue("uniform", { connection });
```

| Job | Lịch | Việc |
|---|---|---|
| `sync-employees` | mỗi đêm | Đồng bộ nhân viên (nguồn tùy ADR-04) |
| `grant-fy-entitlement` | 01/07 hằng năm | Tạo grant `FY_START` cho toàn bộ NV đang làm việc |
| `grant-on-probation-pass` | mỗi ngày | Quét NV vừa pass thử việc → tạo grant `PASS_PROBATION` *(phụ thuộc OQ-01)* |
| `remind-pending-request` | mỗi 3 ngày | Nhắc thư ký yêu cầu chưa xử lý (BR-36) |

Dùng `queue.upsertJobScheduler(...)` theo đúng pattern `sla.worker.ts`
(khảo sát mục 8) — **không thêm cron hay hạ tầng mới**.

⚠️ Job tạo grant phải **idempotent**: chạy lại không được tạo grant trùng.
Ràng buộc `@@unique` trên `UniformEntitlementGrant` ở Mục 2.3 lo việc này.

---

## 5. BẢO MẬT & TÍCH HỢP

**Lưu ý quan trọng về kiến trúc auth** (khảo sát mục 1): API **không tự verify JWT** —
nó tin các header `x-user-*` do proxy Next.js gắn, với điều kiện `x-internal-secret`
khớp; Nginx chịu trách nhiệm strip header đó khỏi request từ ngoài.

⇒ Mọi route API mới của module đồng phục **bắt buộc đi qua proxy**
`packages/web/src/app/api/[...path]/route.ts`. Không tạo đường vòng.
Không thêm path uniform vào allowlist public trong `api-proxy-policy.ts`.

**Credential Workday** (nếu ADR-04 chọn đường SOAP):
- Chỉ đọc từ biến môi trường, thêm vào `packages/api/.env.example` với giá trị rỗng
- ❌ Không commit
- ✅ Che `<wsse:Password>` trong mọi log
- ❌ Không bật `Include_Compensation` / `Include_Benefit_*` / `Include_Photo`

---

## 6. CÂU HỎI MỚI PHÁT SINH TỪ KHẢO SÁT

Bổ sung vào Mục 11 của business spec:

| Mã | Câu hỏi | Hỏi ai |
|---|---|---|
| **OQ-15** | Luồng Power Automate `SYNC_EMPLOYEES_URL` / `SYNC_ORGS_OLD_URL` / `SYNC_ORGS_NEW_URL` lấy dữ liệu từ đâu, mang về trường gì, ghi vào bảng nào? Có sẵn mã nhân viên cũ không? | Người xây EMS-IT-Portal |
| **OQ-16** | Nhân viên lưu ở model `Employee` riêng hay dùng chung `User`? | Người xây EMS-IT-Portal |
| ~~OQ-17~~ | ~~Email theo SMTP hay Power Automate?~~ → **ĐÃ CHỐT: Microsoft Graph** (ADR-02) | — |
| **OQ-21** | Chỉ module đồng phục dùng Graph, hay chuyển cả `lib/mailer.ts` sang Graph? → ADR-02 | Người phụ trách kiến trúc |
| **OQ-22** | Graph đã có sẵn — nhưng cần xác nhận: quyền là Application hay Delegated? Địa chỉ hộp thư gửi? Đã có Application Access Policy chưa? (3 điểm ở ADR-02) | IT / Azure AD admin |
| **OQ-18** | Vai trò Thư ký / HC: thêm role lõi hay dùng `extraRoles`? → ADR-03 | Người giữ `ROLE_MATRIX.md` |
| **OQ-19** | Có được thêm Vitest vào `packages/api` cho engine định mức không? → ADR-05 | Người phụ trách kỹ thuật |
| **OQ-20** | `ROLE_MATRIX.md` nhắc tới duyệt theo `directSupervisorId`/`seniorManagerId` — luồng duyệt đồng phục có cần đi qua quản lý trực tiếp không, hay thư ký gửi thẳng HC? | HC |

---

## 7. THỨ TỰ TRIỂN KHAI ĐỀ XUẤT

| PR | Nội dung | Điều kiện tiên quyết |
|---|---|---|
| 1 | Danh mục + chính sách + combo (schema, seed, CRUD admin) | OQ-02, OQ-04 |
| 2 | **Engine định mức + 12 test case** | OQ-01, OQ-07, OQ-08, OQ-09, ADR-05 |
| 3 | Đồng bộ nhân viên | ADR-04, OQ-15, OQ-16 |
| 4 | Kho: nhập kho, giao dịch, view tồn | — |
| 5 | Tạo yêu cầu (thư ký) + màn hình tra cứu định mức | ADR-01, ADR-03 |
| 6 | HC chốt số lượng + cấp nhiều đợt + xác nhận nhận hàng | PR 4, PR 5 |
| 7 | Email nhắc + job định kỳ | ADR-02 |
| 8 | Báo cáo theo năm tài chính + xuất Excel | PR 6 |
| 9 | Chuyển đổi dữ liệu cũ + màn hình đối soát mã cũ | PR 1–6, OQ-15 |

**PR 2 là phần rủi ro nhất** — làm sớm, làm kỹ, có test đầy đủ.

---

*Bản 0.1. Cập nhật lại sau khi ADR-01 → ADR-05 được duyệt.*
