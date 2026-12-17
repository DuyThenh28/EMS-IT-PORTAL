# KẾ HOẠCH TRIỂN KHAI — MODULE QUẢN LÝ ĐỒNG PHỤC

> **Dự án:** EMS-IT-Portal · **Người phụ trách:** Thy (thynm@coteccons.vn)
> **Phiên bản:** 2.0 · Cập nhật 21/09/2026
> **Đầu vào:** `00-uniform-business-spec.md`, `01-codebase-survey.md`,
> `03-technical-design.md`, `04-employee-data-source.md`, `05-policy-data.md`
> **Trạng thái:** Đề xuất — cần Thy chốt 5 quyết định ở Mục 3 trước khi mở PR đầu tiên.

> **Thay đổi so với bản 1.0:** bản 1.0 lên kế hoạch dựng thêm hạ tầng (Graph mail client,
> framework test mới cho `packages/api`, lớp đồng bộ nhân viên riêng, entity độc lập với
> `Request` kéo theo phải tự làm audit/comment/đính kèm). **Bản 2.0 bỏ toàn bộ phần đó** —
> nền tảng đã có sẵn trong repo và chạy production. Kế hoạch này chỉ còn code nghiệp vụ.
> Kết quả: **12 tuần → 7 tuần**, 9 PR → 7 PR, và số file hạ tầng phải tạo mới **bằng 0**.

---

## 1. TÓM TẮT ĐIỀU HÀNH

Hai kết luận định hình kế hoạch này:

**(1) Dữ liệu nhân viên đã có đủ — không cần Workday.** EMS đã đồng bộ sẵn cả 3 chiều mà bảng
định mức cần (Khối × Giới tính × Nhóm HĐ) trong `asset_employees` / `asset_orgs`. Chi tiết
bằng chứng ở Mục 2.1. Workday rời khỏi đường găng của giai đoạn 1.

**(2) Toàn bộ hạ tầng đã có — chỉ code nghiệp vụ.** Auth, proxy, audit, bình luận, đính kèm,
người theo dõi, email idempotent, hàng đợi nền, bộ UI primitive — tất cả đã chạy production.
Module đồng phục **tái dùng nguyên trạng**, không tạo mới. Kiểm kê chi tiết ở Mục 2.2.

Việc còn lại thuần nghiệp vụ, gói gọn trong **5 khối**:

| Khối nghiệp vụ | Bản chất | PR |
|---|---|---|
| Danh mục + bảng định mức | Dữ liệu chính sách của HC | PR-01 |
| **Engine tính định mức** | Logic thuần — *phần rủi ro nhất* | PR-02 |
| Quy đổi hồ sơ nhân viên → 3 chiều tra bảng | Hàm ánh xạ, không phải đồng bộ | PR-03 |
| Sổ kho theo Item × Size | Sổ cái cộng dồn | PR-04 |
| Luồng yêu cầu → chốt → cấp nhiều đợt → nhận | Máy trạng thái | PR-05, PR-06 |

Cộng PR-07 (báo cáo + dữ liệu lịch sử). **Tổng 7 tuần cho 1 dev fullstack.**

**Ba việc phải làm ngay tuần này** (Mục 4): chạy kiểm kê dữ liệu · gửi HC 6 câu hỏi ·
Thy chốt 5 quyết định ở Mục 3.

---

## 2. NỀN TẢNG ĐÃ CÓ — KHÔNG VIẾT LẠI

### 2.1 Dữ liệu nhân viên: đủ cả 3 chiều tra bảng định mức

Bảng định mức (`05-policy-data.md` §3) tra theo khoá `Khối + Giới tính + Nhóm HĐ`.
Cả ba đã có trong dữ liệu Power Automate đang chạy production:

| Chiều cần | Nguồn sẵn có | Bằng chứng trong code |
|---|---|---|
| **Nhóm HĐ** (THU_VIEC / CHINH_THUC) | `AssetEmployee.officialDate` — quy tắc: `officialDate ≤ hôm nay` ⇒ chính thức, ngược lại ⇒ thử việc | `packages/api/src/routes/assets.ts:738-741` · `packages/web/src/app/(portal)/assets/employees/page.tsx:60-67`. **Đang chạy production, có badge "Thử việc"/"Chính thức" trên UI** |
| **Khối** (VP / SITE) | `AssetEmployee.orgStructureId` → `AssetOrg.dept` (Boolean). Comment trong schema ghi thẳng: `true = phòng ban, false = công trường` | `packages/api/prisma/schema.prisma:1011` |
| **Giới tính** | `AssetEmployee.gender`, đã chuẩn hoá `"nam"` / `"nu"` ngay tại tầng đồng bộ | `schema.prisma:1033` |
| *(phụ)* Pháp nhân CTD / UNC | `AssetEmployee.businessUnit` | `schema.prisma:1044` |
| *(phụ)* Ngày vào làm / nghỉ việc | `dateEmployment` / `dateQuit` | `schema.prisma:1041-1043` |

Hệ quả: **không viết SOAP client, không viết job đồng bộ, không tạo bảng nhân viên mới.**
Việc còn lại chỉ là một hàm ánh xạ ~80 dòng (PR-03).

Các quy tắc sau trong business spec **không cần triển khai ở giai đoạn 1**: BR-27
(đọc `Extended_End_Date`, xử lý ca gia hạn thử việc), BR-34 + BR-35 (đối chiếu chéo loại
hợp đồng), BR-29 (đọc `Location_Type_ID`), BR-70 → BR-74 (phân trang SOAP, log đồng bộ).
Chúng thuộc về PR-Workday tuỳ chọn ở Mục 6.

### 2.2 Hạ tầng: kiểm kê tái dùng

| Nhu cầu của module | Tái dùng cái gì | Phải viết mới |
|---|---|---|
| Xác thực, phân quyền | Proxy Next.js + `middleware/auth.ts` + `requireRole()` + `User.extraRoles` | **0** — chỉ một helper quy tắc phạm vi (BR-01), là nghiệp vụ |
| Ghi vết thay đổi (BR-02) | `lib/audit.ts` → `logAudit(tx, {...})` + bảng `audit_logs` | **0** — có được nhờ quyết định D1 |
| Bình luận, đính kèm, người theo dõi | `Comment`, `RequestAttachment`, `RequestWatcher` | **0** — có được nhờ D1 |
| Email + chống gửi trùng (BR-36) | `lib/mailer.ts` + `emailQueue` + `lib/email-delivery-log.ts` (`idempotencyKey`) | **0** — xem D3 |
| Job định kỳ | BullMQ `upsertJobScheduler`, pattern `sla.worker.ts` | ~5 dòng khai `uniformQueue` |
| Đồng bộ nhân viên | 3 route `SYNC_*` + `AssetEmployee`/`AssetOrg` + van `manualOverride` | **0** |
| UI primitive | `components/ui/`: `Modal`, `Badge`, `Button`, `EmptyState`, `Toast`, `Skeleton`, `Spinner`, `FilterChip`, `MultiSelectFilter` | **0** |
| State phía web | SWR + `lib/fetcher.ts`, pattern `hooks/useRequests.ts` | **0** — chỉ hook mới của module |
| Khung trang | `app/(portal)/layout.tsx` + menu sẵn có | **0** — chỉ thêm route con |
| Test | Pattern `*.selfcheck.ts` (35 file đang dùng) | **0** — xem D4 |

**Tổng số file hạ tầng phải tạo mới: 0.** Mọi file mới đều là nghiệp vụ đồng phục.

---

## 3. NĂM QUYẾT ĐỊNH CẦN THY CHỐT

Nếu đồng ý toàn bộ, trả lời "OK cả 5" là đủ để khởi công.

### D1 — Gắn `UniformRequest` vào `Request` sẵn có ✅ *(đổi so với bản 1.0)*

**Đề xuất: phương án LAI** — mỗi yêu cầu đồng phục tạo **một bản ghi `Request` làm vỏ**,
kèm **một `UniformRequest` 1:1** chứa cấu trúc thật (nhiều nhân viên × nhiều item × nhiều size).

```
Request (có sẵn)                          ← vỏ: audit, bình luận, đính kèm, người theo dõi
  └─1:1─ UniformRequest (mới)             ← nghiệp vụ
           └── UniformRequestLine (nhiều)  1 NV × 1 item × 1 size
                   └── UniformIssue (nhiều) mỗi đợt cấp thực tế
```

Bản 1.0 đề xuất tách độc lập. **Đổi lại vì đúng yêu cầu tái dùng:** `lib/audit.ts` bắt buộc
`requestId` trỏ về `Request` (`packages/api/src/lib/audit.ts:15`), và `Comment` /
`RequestAttachment` / `RequestWatcher` cũng đều gắn FK vào `Request`. Tách độc lập nghĩa là
phải viết lại cả bốn thứ đó — đúng thứ vừa được yêu cầu không làm.

**Ba chốt chặn bắt buộc** để yêu cầu đồng phục không làm nhiễu hệ ticket đang chạy:

1. ❌ **Không set `slaDeadline` / `slaRespondDeadline`.** `sla.worker.ts` lọc theo
   `slaDeadline: { lte: now }` nên bản ghi null không bao giờ bị quét — đã kiểm tra.
2. ✅ Dùng **`category = "UNIFORM"` cố định** + một `ServiceCatalogItem` riêng thuộc phòng
   Hành chính, để lọc ra/vào khỏi hàng đợi ticket chung một cách tường minh.
3. ❌ **Không dùng engine workflow đồ hoạ** (`WorkflowDefinition`/`WorkflowInstance`) cho
   bước HC chốt số lượng. Engine đó chỉ có approve/reject một cấp, **không có khái niệm số
   lượng**, trong khi HC chốt từng dòng với số lượng khác nhau. Bước chốt là thao tác dữ liệu
   trên `UniformRequestLine`, có máy trạng thái riêng (business spec Mục 6).

### D2 — Vai trò SECRETARY / ADMIN_HC

**Đề xuất: dùng `User.extraRoles` sẵn có**, không thêm role lõi.
Giá trị: `UNIFORM_SECRETARY`, `UNIFORM_HC`, `UNIFORM_ADMIN`.

Không đụng `lib/roles.ts` / `api-proxy-policy.ts` / `ROLE_MATRIX.md` ⇒ không có rủi ro ảnh
hưởng các module đang chạy. Chỉ thêm `lib/uniform-authz.ts` viết theo đúng pattern
`lib/request-authz.ts` — file này là **nghiệp vụ** (quy tắc phạm vi thư ký, BR-01), không phải hạ tầng.

Vai trò `MANAGER` (chỉ xem báo cáo) xử lý bằng phạm vi dữ liệu, không cần role mới.

### D3 — Email: dùng hạ tầng sẵn có, hoãn Microsoft Graph ✅ *(đổi so với bản 1.0)*

**Đề xuất: dùng `lib/mailer.ts` + `emailQueue` + `lib/email-delivery-log.ts` đang chạy.**

`03-technical-design.md` ADR-02 chốt gửi qua Microsoft Graph. Nhưng việc đó đòi **viết mới
một client hạ tầng** (`graph-app-client.ts`: client-credentials flow, cache token, xử lý 429,
Application Access Policy) và phụ thuộc IT/Azure AD cấp quyền — thuần hạ tầng, đúng thứ cần bỏ
khỏi phạm vi này.

Hạ tầng sẵn có **đã đáp ứng đủ yêu cầu nghiệp vụ**, kể cả điểm khó nhất là BR-36 (nhắc lặp
3 ngày/lần rất dễ gửi trùng): `lib/email-delivery-log.ts` đã khoá theo `idempotencyKey`.

👉 **Đề nghị tách ADR-02 thành một task hạ tầng riêng**, làm khi nào chuyển cả
`lib/mailer.ts` sang Graph — lúc đó module đồng phục hưởng lợi mà không phải sửa dòng nào,
vì nó gọi qua `mailer.ts` chứ không gọi thẳng transport.

*Nếu Thy vẫn muốn Graph ngay:* để nguyên PR-06, thêm một task hạ tầng độc lập ~3 ngày,
điều kiện là IT xác nhận 3 điểm (quyền `Mail.Send` **Application** đã admin-consent ·
địa chỉ hộp thư gửi · **đã có Application Access Policy** giới hạn app chỉ gửi từ hộp thư
đó — thiếu policy thì app gửi được dưới danh nghĩa bất kỳ mailbox nào trong tenant).

### D4 — Test engine định mức: theo convention sẵn có ✅ *(đổi so với bản 1.0)*

**Đề xuất: viết `uniform-entitlement.selfcheck.ts` theo đúng pattern 35 file `*.selfcheck.ts`
đang có**, dùng `node:assert/strict`, cộng **một dòng script** `"check:uniform"` trong
`packages/api/package.json`.

Bản 1.0 đề xuất thêm Vitest vào `packages/api`. Đó là dựng framework — bỏ theo yêu cầu.

**Tradeoff nói thẳng:** cách này **không có CI gate**, test chỉ chạy khi có người gõ lệnh.
Bù lại bằng quy trình: chạy `pnpm --filter @ctd/api check:uniform` là **mục bắt buộc trong
checklist review của PR-02 và mọi PR sau đó chạm vào engine**. Engine được thiết kế thuần hàm
(không chạm prisma) nên chạy mất vài giây, không cần DB.

### D5 — Mô hình định mức: hỗ trợ cả hai chế độ ngay từ đầu (OQ-26)

**Đề xuất: schema chứa cả hai, mặc định chạy `FIXED_PER_ITEM`.**

`05-policy-data.md` §7 chỉ ra đây là câu quan trọng nhất và chưa có lời đáp: VB-1 viết
*"05 áo thun (tối đa 03 áo sơ mi)"* + *"đăng ký theo nhu cầu"* — đọc như trần tổng có trần phụ;
còn BẢNG-A/B của HC ghi cố định 2 thun + 3 sơ mi. Hai cách hiểu cho hai engine khác nhau.

Chốt sai rồi sửa = viết lại engine + migration + tính lại lịch sử. Hỗ trợ cả hai ngay chỉ tốn
2 cột nullable và một nhánh `if`:

```prisma
model UniformPolicyGroup { mode String;  maxTotal Int? }   // FIXED_PER_ITEM | TOTAL_CAP
model UniformPolicyLine  { quantity Int; maxPerItem Int? }
```

---

## 4. TUẦN 1 — GỠ RÀO (không code sản phẩm)

### 4.1 Kiểm kê dữ liệu — việc quan trọng nhất

`packages/api/scripts/uniform-data-audit.ts`, read-only, chạy trên DB thật:

| # | Đo cái gì | Vì sao cần |
|---|---|---|
| A1 | Số nhân viên đang làm việc (`dateQuit` null hoặc > hôm nay) | Quy mô thật |
| A2 | % có `gender` ∈ {nam, nu} | Thiếu ⇒ không tính được định mức (BR-20) |
| A3 | % có `officialDate` khác null | Null ⇒ bị xếp thử việc, cấp thiếu áo |
| A4 | % có `orgStructureId` khớp được `AssetOrg` | Không khớp ⇒ không xác định được VP/SITE |
| A5 | Phân bố VP / SITE sau khi map qua `AssetOrg.dept` | Đối chiếu với hình dung của HC |
| A6 | % có `businessEmail` | Quyết định U-01 tra bằng gì (BR-33b) |
| **A7** | **% có đủ CẢ BA chiều** | **Con số quan trọng nhất — % nhân viên phục vụ được ngay** |
| A8 | Phân bố `businessUnit` CTD / UNC | Quy mô Unicons (OQ-37) |
| A9 | Phân bố tiền tố mã (`EE…`, `S…`, `MB…`, `IC…`) + coverage từng nhóm | Đối chiếu khảo sát Workday ở BR-33 |
| A10 | Số cặp nghi trùng người (cùng `idNumber` hoặc `businessEmail`, khác `id`) | Quy mô bài toán mã cũ/mới |

**Output:** `docs/uniform/07-data-audit-result.md`.
Nếu **A7 < 80%** thì dừng, quay lại bàn với HC/HR — module sẽ không dùng được cho phần lớn nhân viên.

### 4.2 Sáu câu hỏi gửi HC

Business spec có ~30 OQ; chỉ 6 câu dưới đây **chặn thật**, gom vào một trang:

| # | Câu hỏi | Chặn | OQ gốc |
|---|---|---|---|
| **Q1** | Xác nhận & ký duyệt bảng định mức `05-policy-data.md` §4 và §5. Riêng ô "Công trường/Nam" và "Văn phòng/Nam" của chính sách mới cần đọc lại từ bản gốc HR-RE.1400 (ảnh mờ) | PR-01 | OQ-04 |
| **Q2** | "05 áo thun (tối đa 03 áo sơ mi)" là **tổng 5 áo tự chọn cơ cấu** hay **cố định 2 thun + 3 sơ mi**? | PR-02 | OQ-26 |
| **Q3** | Nhân viên không có ngày chính thức trong hệ thống (vào làm 2003–2008) — coi là **chính thức**? | PR-02 | OQ-33 |
| **Q4** | Người onboard trước 01/07/2025 áp chính sách cũ **vĩnh viễn**, hay từ FY2027 chuyển hết sang chính sách mới? | PR-02 | OQ-31 |
| **Q5** | Unicons dùng chung định mức với Coteccons hay có bảng riêng? | PR-01 | OQ-37 / OQ-27 |
| **Q6** | Nhân sự Mắt Bão: HC đang quản lý danh sách bằng gì, bao nhiêu người? (hệ thống sẽ cho nhập tay) | PR-03 | OQ-28 / OQ-44 |

Các OQ còn lại (OQ-05 → OQ-14, OQ-23, OQ-25, OQ-30, OQ-39, OQ-42, OQ-46, OQ-47…) để lại dạng
**cấu hình có giá trị mặc định + `// TODO(BUSINESS): OQ-xx`**, đúng như business spec Mục 0
yêu cầu — không tự quyết, cũng không để chặn tiến độ.

### 4.3 Xác minh giả định nền (rủi ro R1)

Lấy mẫu **30 người** đối chiếu `officialDate` với HR: trường này có thật sự là *ngày chính
thức sau thử việc* không? Cả kế hoạch đứng trên giả định này. Code EMS đang dùng nó với đúng
nghĩa đó và hiển thị ra UI, nhưng cần HR xác nhận trước khi cam kết lịch.

---

## 5. LỘ TRÌNH PR

Mỗi PR một nhánh riêng từ `main` (business spec Mục 12, nguyên tắc 8).

### PR-01 · Danh mục + Bảng định mức + Seed
*Điều kiện: Q1, Q2, Q5, D5 · 4 ngày*

- Migration: `uniform_items`, `uniform_sizes`, `uniform_policies`, `uniform_policy_groups`,
  `uniform_policy_lines`, `uniform_combos`, `uniform_combo_lines`.
- 🔴 **Sửa khoá tra cứu so với `03-technical-design.md` §2.3.** Bản đó dùng
  `(policyId, employmentGroup, workArea, grantEvent, itemId)`, nhưng `05-policy-data.md` §3
  chứng minh chiều tra thật là **Khối × Giới tính × Nhóm HĐ**. Khoá đúng:
  `(policyId, khoi, gender, employmentGroup, itemId)` — bỏ chiều `grantEvent`.
- Seed `prisma/seed-uniform-policy.ts`: nhập nguyên hai bảng ở `05-policy-data.md` §4 và §5,
  dùng `upsert` (idempotent, theo pattern seed hiện có). Mỗi dòng ghi kèm `sourceDoc`
  (`VB-1`/`VB-2`/`VB-3`) để truy ngược căn cứ pháp lý.
- CRUD: `routes/uniform-catalog.ts`, `routes/uniform-policy.ts` (route → service → prisma,
  Zod v4 phía api).
- Màn hình **U-09** Chính sách & Combo, dựng bằng `components/ui/` sẵn có.

🔴 **Chốt chặn:** không có con số định mức nào trong file `.ts` ngoài file seed (BR-12).

### PR-02 · Engine định mức + selfcheck 🔴 *phần rủi ro nhất*
*Điều kiện: PR-01, Q2, Q3, Q4, D4, D5 · 5 ngày*

Viết test trước, code sau (business spec Mục 10).

`services/uniform-entitlement.service.ts` — **thuần hàm, không chạm prisma**, nhận vào dữ liệu
đã tải sẵn, trả ra kết quả. Nhờ vậy selfcheck chạy không cần DB:

```ts
computeEntitlement(input: {
  profile: UniformEmployeeProfile;
  fiscalYear: number;
  policy: ResolvedPolicy;
  issued:      Record<itemId, number>;   // đã cấp trong FY
  pending:     Record<itemId, number>;   // đang chờ cấp
  adjustments: Record<itemId, number>;   // ngoại lệ có người duyệt
}): {
  perItem: Array<{ itemId; entitled; adjustment; issued; pending; remaining; isOverIssued }>;
  explain: { policyCode; policyMode; khoi; gender; employmentGroup; fiscalYear };  // BR-25
  blocked?: { reason: "MISSING_GENDER" | "MISSING_KHOI" | "NO_POLICY_LINE" };
}
```

- `lib/uniform-fiscal-year.ts` — tháng bắt đầu FY là **cấu hình** (`UNIFORM_FY_START_MONTH=7`),
  không hardcode (BR-12).
- `resolvePolicy(profile, fiscalYear)` để ở **một chỗ duy nhất** — Q4 (OQ-31) chưa chốt thì
  đây là nơi duy nhất phải sửa khi có câu trả lời. Mặc định `BY_FY` + `// TODO(BUSINESS): OQ-31`.
- 12 test case TC-01 → TC-12 của business spec, cộng thêm:

| Mã | Kịch bản | Mong đợi |
|---|---|---|
| TC-13 | Profile thiếu `gender` | Trả `blocked`, **không** trả định mức = 0 (hai thứ khác hẳn nhau về nghiệp vụ) |
| TC-14 | Chế độ `TOTAL_CAP`, VP Nam xin 5 thun / 0 sơ mi | Cho phép |
| TC-15 | Chế độ `FIXED_PER_ITEM`, cùng đầu vào | Chặn ở 2 thun |
| TC-16 | `officialDate = null` | Theo đúng câu trả lời Q3 |

**Định nghĩa "xong":** 16/16 assert xanh. **TC-03 là test bảo vệ quan trọng nhất** (bù cho đủ,
không cộng dồn) — nếu ra "thun 2 / sơ mi 3" là engine sai hoàn toàn.

### PR-03 · Quy đổi hồ sơ nhân viên + khối Mắt Bão
*Điều kiện: PR-02, Q6 · 3 ngày*

Không có code đồng bộ — chỉ ánh xạ dữ liệu đã có sang 3 chiều tra bảng.

- `services/uniform-employee.service.ts` — đọc `AssetEmployee` + `AssetOrg`, trả:

```ts
type UniformEmployeeProfile = {
  employeeKey; code; fullName; email;
  khoi: "VP" | "SITE" | "MAT_BAO";
  gender: "NAM" | "NU" | null;
  employmentGroup: "THU_VIEC" | "CHINH_THUC" | null;
  legalEntity: "CTD" | "UNC" | null;
  hireDate; isActive;
  source: "PA" | "MANUAL";
  missingFields: string[];     // để UI nói rõ vì sao không tính được
};
```

- Bảng `uniform_external_employee` cho khối MAT_BAO (nhập tay, có `logAudit`) + màn hình admin.
  Hàm quy đổi gộp hai nguồn, ưu tiên PA.
- `uniform_employee_alias` — khung cho bài toán mã cũ/mới (`04-employee-data-source.md` §4),
  chưa cần UI ở PR này.
- Màn hình **U-03** Tra cứu nhân viên: tra bằng **email, mã nhân viên, và họ tên** — cả ba,
  không chỉ email (BR-33b). Hiện bảng định mức/đã cấp/còn lại **theo từng món** kèm phần
  "vì sao ra con số này" (BR-25).
- Thiếu trường ⇒ cảnh báo rõ *"Chưa có giới tính trong hệ thống nhân sự — không tính được
  định mức"*. ❌ Không im lặng trả 0.

### PR-04 · Sổ kho
*Điều kiện: PR-01 · 3 ngày*

- `uniform_stock_transactions` là **bảng ghi duy nhất** (BR-51). Tồn kho là tổng hợp cộng dồn,
  ❌ không có bảng số dư sửa tay được.
- `services/uniform-stock.service.ts`: `receipt` · `issue` · `return` · `adjust` · `getBalance`.
- Chặn tồn âm ở tầng service **và** ràng buộc DB; báo lỗi kèm số tồn thực tế (BR-52).
- Màn hình **U-07**: nhập kho, tồn theo Item × Size, lịch sử giao dịch.

### PR-05 · Thư ký tạo yêu cầu
*Điều kiện: PR-02, PR-03, D1, D2 · 6 ngày*

- `uniform_requests` + `uniform_request_lines`, máy trạng thái theo business spec Mục 6,
  bảng lịch sử trạng thái (BR-60).
- Tạo `Request` vỏ theo D1 — **nhớ đủ 3 chốt chặn** (không SLA · `category="UNIFORM"` ·
  không dùng engine workflow). Ghi vết bằng `logAudit` sẵn có.
- `lib/uniform-authz.ts`: thư ký chỉ thấy nhân viên trong phạm vi được gán, lưu ở
  `uniform_secretary_scope`, ❌ **không suy ra từ dữ liệu nhân sự** (BR-01).
- Màn hình **U-01**: tra nhân viên → hiện định mức → chọn combo hoặc item lẻ →
  "Thêm vào danh sách" → làm tiếp người khác → gửi. Một yêu cầu nhiều người nhiều dòng (BR-31).
- Ô chọn size hiển thị **bảng số đo tham chiếu ngay cạnh** (BR-41) — thư ký chọn hộ người khác
  nên rất dễ sai. Size lưu `employee_uniform_sizes`, lần sau tự điền (BR-40).
- Màn hình **U-02** Yêu cầu của tôi.

### PR-06 · HC chốt + cấp nhiều đợt + xác nhận nhận + email nhắc
*Điều kiện: PR-04, PR-05, D3 · 6 ngày*

- `uniform_issues` + `uniform_receipts`.
- **Đợt bổ sung tạo Issue mới gắn vào RequestLine cũ, ❌ không tạo Request mới** (BR-34).
- ❌ Không giữ hàng khi thư ký gửi; kho chỉ bị trừ khi HC tạo Issue (BR-33).
- 🔴 Ghi kho và ghi Issue phải **trong cùng một transaction** — nếu không sẽ có lúc trừ kho mà
  không có issue, hoặc ngược lại.
- Màn hình **U-04** hộp yêu cầu đến · **U-05** chi tiết & cấp phát (hiện tồn theo size **ngay
  cạnh ô chốt số lượng**) · **U-06** xác nhận đã nhận.
- Tự đóng Request khi mọi dòng `RECEIVED`/`CANCELLED` (BR-35).
- Nhắc 3 ngày/lần (BR-36): `uniformQueue` + `upsertJobScheduler` theo pattern `sla.worker.ts`,
  gửi qua `lib/mailer.ts`, **bọc `idempotencyKey`** của `email-delivery-log.ts`.
- Bổ sung selfcheck mức service có DB: TC-04, TC-05, TC-06, TC-11, TC-12.

🎯 **Mốc quan trọng:** hết PR-06 là **hệ thống dùng được thật** — cho HC chạy thử song song
với Excel một đợt cấp phát.

### PR-07 · Báo cáo + Dữ liệu lịch sử
*Điều kiện: PR-06 · 5 ngày*

- Màn hình **U-08**: hiện trạng cấp phát theo FY · Nhập–Xuất–Tồn theo FY · phân quyền theo
  phạm vi cho vai trò MANAGER.
- **Xuất CSV (Excel mở trực tiếp), không thêm thư viện xlsx.** Repo hiện không có `xlsx`/`exceljs`;
  thêm dependency chỉ để xuất bảng là chi phí hạ tầng không đáng. Nếu HC bắt buộc phải có
  `.xlsx` thật (nhiều sheet, định dạng) thì tách thành task riêng.
- Nhập dữ liệu Excel của HC từ 01/07/2025 dưới dạng **issue đã hoàn tất** của FY tương ứng,
  để công thức BR-23 vẫn đúng (BR-84).
- Ghép theo thứ tự ưu tiên: email → họ tên + phòng ban → họ tên (BR-81).
- Màn hình **U-10**: dòng nào không ghép được đưa vào hàng chờ cho HC xác nhận tay.
  ❌ **Cấm bỏ qua im lặng** (BR-82).
- Đã cấp vượt định mức ⇒ `remaining = 0`, `isOverIssued = true`, không ra số âm (BR-24).

---

## 6. NGOÀI PHẠM VI — TASK HẠ TẦNG RIÊNG

Ba việc dưới đây **là hạ tầng, không phải nghiệp vụ đồng phục**. Tách khỏi kế hoạch này,
làm khi có nhu cầu độc lập. Module đồng phục hưởng lợi mà không phải sửa code, vì nó gọi
qua lớp trừu tượng sẵn có.

| Task | Nội dung | Khi nào cần |
|---|---|---|
| **INFRA-A** — Graph mail | `lib/graph-app-client.ts` (client credentials, cache token, 429/`Retry-After`), chuyển `lib/mailer.ts` sang Graph | Khi quyết chuyển **cả app** khỏi SMTP (ADR-02 / OQ-21) |
| **INFRA-B** — Test framework cho `packages/api` | Vitest + CI gate cho toàn `packages/api` | Khi muốn có coverage gate cho backend nói chung |
| **INFRA-C** — Nguồn Workday | `WorkdayEmployeeSource` implement đúng interface `UniformEmployeeProfile` ở PR-03. Ưu tiên **RaaS (JSON/CSV)** hơn SOAP — repo chưa có hạ tầng XML/SOAP, còn RaaS tái dùng gần như nguyên xi pattern `fetchPaJson`. Khi đó BR-27/BR-34/BR-35 mới cần triển khai | Khi có tenant PROD + tài khoản ISU (OQ-41), hoặc khi kiểm kê §4.1 cho thấy dữ liệu PA không đủ |

*Bảo mật cho INFRA-C:* credential chỉ từ biến môi trường · che `<wsse:Password>` trong log ·
❌ không bật `Include_Compensation`/`Include_Benefit_*`/`Include_Photo` · ❌ không ghi
`Birth_Date`/`National_ID`/`Passport_ID`/`Address`/`Phone` vào DB.

---

## 7. LỊCH

| Tuần | Nội dung | Bàn giao |
|---|---|---|
| 1 | Gỡ rào (Mục 4) | Kết quả kiểm kê · HC trả lời Q1–Q6 · Thy chốt D1–D5 |
| 2 | PR-01 | Danh mục + chính sách đã seed, xem được trên UI |
| 3 | PR-02 | **Engine định mức, 16 assert xanh** |
| 4 | PR-03 + PR-04 | Tra cứu được định mức người thật · Kho chạy được |
| 5–6 | PR-05 | Thư ký tạo được yêu cầu |
| 6–7 | PR-06 | **HC cấp phát được — hệ thống dùng được thật** |
| 7 | PR-07 | Báo cáo + dữ liệu lịch sử |

**Tổng: 7 tuần cho 1 dev fullstack** (bản 1.0: 12 tuần — chênh lệch là phần hạ tầng đã cắt).
Hai dev (tách API / web từ PR-04) rút còn ~5 tuần; PR-02 không tách được vì là logic thuần.

⚠️ Lịch giả định HC trả lời Q1–Q6 trong tuần 1. **Mỗi tuần HC chậm trả lời Q1/Q2 là một tuần
trượt lịch** — PR-01 và PR-02 nằm trên đường găng.

---

## 8. QUY TẮC BÁM CONVENTION REPO

Rút từ `01-codebase-survey.md`:

| Hạng mục | Quy tắc |
|---|---|
| Khoá chính | `String @id @default(cuid())` — xuyên suốt repo, không auto-increment |
| Tên bảng | `@@map("uniform_...")` snake_case số nhiều |
| Tên cột | camelCase giữ nguyên, **không** snake_case hoá |
| Enum | ❌ Không tạo enum Prisma — dùng `String` + hằng số trong `lib/`, như `User.role` |
| Layering | route (Express + Zod) → `services/*.service.ts` (logic + prisma) → JSON thô. Không thêm lớp repository |
| State web | SWR + hook riêng theo module, pattern `hooks/useRequests.ts`. Không Redux/Zustand |
| Zod | api **v4**, web **v3** — ❌ không chia sẻ schema giữa hai package |
| Auth | Mọi route mới **bắt buộc qua proxy** `web/src/app/api/[...path]/route.ts`. ❌ Không thêm path uniform vào allowlist public |
| Migration | Phải có `down` chạy ngược được |
| Job nền | `upsertJobScheduler` pattern `sla.worker.ts` — không thêm cron |
| Audit | Mọi thay đổi ghi qua `logAudit` sẵn có (BR-02) |
| Git | Nhánh riêng + PR, ❌ không commit thẳng `main` |

---

## 9. SỔ RỦI RO

| # | Rủi ro | Khả năng | Hậu quả | Xử lý |
|---|---|---|---|---|
| **R1** | `officialDate` từ PA không thật sự là "ngày hết thử việc" | Trung bình | **Sai nhóm HĐ ⇒ sai định mức toàn hệ thống** | §4.3 — lấy mẫu 30 người đối chiếu HR ngay tuần 1. Là giả định nền của cả kế hoạch |
| **R2** | Kiểm kê A7 (đủ 3 chiều) thấp, ví dụ < 60% | Trung bình | Module không phục vụ được phần lớn nhân viên | Đo tuần 1. Nếu thấp: thêm màn hình HC nhập bù giới tính/ngày chính thức, có audit, chỉ cho nhóm thiếu |
| **R3** | Q2 (OQ-26) trả lời "trần tổng" sau khi engine đã xong | Thấp nhờ D5 | Viết lại engine | D5 bọc sẵn cả hai chế độ — đó là lý do D5 tồn tại |
| **R4** | Q4 (OQ-31) trả lời muộn hoặc đổi ý | Trung bình | Tính sai định mức ~3.400 người | `resolvePolicy()` ở một chỗ duy nhất, đổi là đổi cấu hình |
| **R5** | `Request` vỏ làm nhiễu hàng đợi ticket / báo cáo SLA | Thấp | Nhiễu vận hành cho IT | 3 chốt chặn ở D1. Đã kiểm: `sla.worker.ts` lọc `slaDeadline: { lte: now }` nên bản ghi null không bị quét |
| **R6** | Luồng PA `SYNC_EMPLOYEES_URL` do bên khác quản lý, đổi payload hoặc ngừng | Thấp | Dữ liệu nhân viên cũ dần | Đồng bộ hiện là **thủ công** (admin bấm nút), không có lịch tự động — cân nhắc thêm job đêm ở PR-03 |
| **R7** | Nhân sự Mắt Bão không có ở đâu, HC cũng không có danh sách | Trung bình | Thiếu một khối trong bảng định mức | Q6 hỏi sớm. Nhập tay là đủ nếu quy mô nhỏ |
| **R8** | Mã cũ/mới sinh bản ghi trùng người | Thấp–TB | Định mức bị chia đôi, cấp thiếu | A10 đo quy mô · `uniform_employee_alias` + màn hình U-10 ở PR-07 |
| **R9** | Engine không có CI gate (hệ quả của D4) | Trung bình | Test mục dần, hồi quy lọt lưới | Chạy `check:uniform` là **mục bắt buộc trong checklist review** mọi PR chạm engine. Nếu về sau thấy không đủ → nâng lên INFRA-B |

---

## 10. HAI ĐIỂM CẦN SỬA TRONG TÀI LIỆU CŨ

Phát hiện khi đối chiếu chéo các tài liệu — sửa trước khi có người code theo bản cũ:

1. 🔴 **`03-technical-design.md` §2.3 có model `UniformEntitlementGrant` — mâu thuẫn với BR-20.**
   Model đó lưu từng lần *phát sinh* định mức, ngụ ý định mức = tổng các grant (mô hình **cộng dồn**).
   Nhưng `00-uniform-business-spec.md` §5.4 ghi rõ *"Không có bảng lưu định mức của từng người —
   định mức luôn được tra ra từ `uniform_policy_line` tại thời điểm tính"*, và BR-20/BR-22
   (HC xác nhận 21/09/2026) là mô hình **bù cho đủ**. Bản thiết kế viết trước lần xác nhận đó và
   chưa cập nhật. **Kế hoạch này bỏ `UniformEntitlementGrant`**, chỉ giữ
   `uniform_entitlement_adjustment` cho ngoại lệ có người duyệt.

2. **`00-uniform-business-spec.md` có trùng mã BR.** BR-30 → BR-35 xuất hiện hai lần (một ở §4.2
   dữ liệu Workday, một ở §4.3 luồng yêu cầu); BR-33/BR-34 cũng trùng. Spec yêu cầu trích mã BR
   trong code và test, mã trùng sẽ gây nhầm. Đề nghị đánh lại nhóm §4.3 thành BR-90 → BR-96.

---

## 11. VIỆC TIẾP THEO NGAY

1. ☐ Thy trả lời **D1–D5** (Mục 3) — gọn nhất là "OK cả 5"
2. ☐ Viết & chạy `uniform-data-audit.ts` (§4.1) → `07-data-audit-result.md`
3. ☐ Lấy mẫu 30 người đối chiếu `officialDate` với HR (§4.3 — rủi ro R1)
4. ☐ Gửi HC 6 câu hỏi (§4.2), hẹn buổi làm việc trong tuần
5. ☐ Có D1–D5 + Q1/Q2 → mở nhánh `uniform/pr-01-catalog-policy`

---

*Bản 2.0. Cập nhật lại sau khi có kết quả kiểm kê dữ liệu và câu trả lời của HC.*
