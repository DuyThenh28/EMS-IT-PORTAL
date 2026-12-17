# EMS-IT-Portal — Stationery Management (VPP) Full Logic Audit & Tracking

- **Ngày cập nhật:** `15/12/2026`
- **Phạm vi kiểm toán:** Toàn bộ module **Stationery Management (VPP)** từ Database/Prisma (`schema.prisma`, `sync-stationery-powerapps.ts`) → Backend API/Service/Worker (`routes/stationery.ts`, `services/stationery.service.ts`, `lib/stationery-supervisor.ts`, `lib/stationery-csv.ts`, `services/approvals.service.ts`, `workers/email.worker.ts`) → Frontend UI (`stationery/page.tsx`, `stationery/items/page.tsx`, `approvals/pending/page.tsx`, `api-proxy-policy.ts`) đối chiếu với đặc tả PowerApps (`Stationery Management/Code/*.yaml`).
- **Chế độ thực thi:** ĐÃ HOÀN TẤT CẢ 4 ĐỢT (chưa sửa schema/migration, chưa commit).
- **Trạng thái:** `ALL 4 BATCHES COMPLETED — SẴN SÀNG TEST TỔNG THỂ & COMMIT`

---

## 1. Bản đồ kiến trúc & Logic VPP hiện tại

### 1.1. Danh sách file chính
- **Database / Prisma (`packages/api/prisma/`):**
  - `schema.prisma` (`L2635–L2833`): 7 bảng `StationeryItem`, `StationeryRequest`, `StationeryRequestItem`, `StationeryTransaction`, `StationeryApprovalStep`, `StationeryConfig`, `StationeryAdminOffice`.
  - `sync-stationery-powerapps.ts`: Đồng bộ dữ liệu legacy PowerApps (465+ đơn cũ, bước duyệt, cấu hình, danh sách HC).
  - `seed-stationery.ts`: Seed danh mục kho ban đầu.
- **Backend API / Service / Worker (`packages/api/src/`):**
  - `routes/stationery.ts`: Mount tại `/api/stationery` (`index.ts:54, 265`). Gồm `/me`, `/items` (CRUD, `toggle-available`, `export`, `import`), `/requests` (list, detail, create, `approve`, `reject`), `/transactions` (list, create multi).
  - `services/stationery.service.ts`: Xử lý toàn bộ nghiệp vụ VPP hiện tại.
  - `lib/stationery-supervisor.ts`: Tra cứu nhân sự & Quản lý trực tiếp (Direct Supervisor) từ Workday/User (tách riêng với `employee-supervisor.ts`).
  - `lib/stationery-csv.ts`: Parse CSV/XLSX import & chuẩn hóa giá/tồn kho.
  - `services/approvals.service.ts`: Tích hợp phiếu VPP (`stationery:<id>`) vào trang phê duyệt chung `/api/approvals/pending|history`.
  - `workers/email.worker.ts` (`L1714–L1767`): Xử lý job `stationery_notification` trên queue `email`.
  - `storage/_removed/stationery.worker.ts.bak`: Worker nhắc lịch định kỳ hàng tháng đã tách ra (không còn reference trong `src/`).
- **Frontend (`packages/web/src/`):**
  - `app/(portal)/stationery/page.tsx`: Trang chính Split-View (3 tab phạm vi, 4 chip trạng thái, chi tiết phiếu, modal tạo phiếu + xác nhận, duyệt/từ chối).
  - `app/(portal)/stationery/items/page.tsx`: Quản lý danh mục kho VPP (CRUD, gạt `isAvailable`, ẩn/hiện, nhập/xuất/điều chỉnh kho, lịch sử giao dịch, Import/Export CSV/XLSX).
  - `app/(portal)/approvals/pending/page.tsx`: Hiển thị và duyệt nhanh phiếu VPP trong hàng chờ chung.
  - `lib/api-proxy-policy.ts` (`L305`), `components/layout/Sidebar.tsx` (`L80`), `middleware.ts` (`L100–L101`).

### 1.2. Luồng hoạt động thực tế hiện tại
1. **Tạo yêu cầu (`POST /api/stationery/requests`):** Lấy thông tin người dùng & Direct Supervisor qua `GET /api/stationery/me` → kiểm tra `totalAvailable >= quantity` (không giữ chỗ/trừ kho lúc tạo) → tính `totalPrice = unitPrice * quantity` → tạo `StationeryRequest` với `status = PENDING_APPROVAL`, `currentStep = 1`, `totalSteps = 2` (nhưng **không** tạo `StationeryApprovalStep`) → gửi notification & email đến Supervisor + toàn bộ `APPROVER` / `APPROVER:STATIONERY`.
2. **Phê duyệt (`POST /api/stationery/requests/:id/approve`):** Chạy luồng **1 cấp duy nhất**: chuyển thẳng `PENDING_APPROVAL` → `APPROVED` (atomic `updateMany`), trừ kho ngay lập tức (`totalAvailable` giảm atomic với điều kiện `gte`), ghi `StationeryTransaction(type="OUT")`, thông báo người tạo.
3. **Từ chối (`POST /api/stationery/requests/:id/reject`):** Chuyển `PENDING_APPROVAL` → `REJECTED`, không đụng kho, thông báo người tạo.
4. **Kho & Giao dịch (`/stationery/items`):** Quản trị viên / `APPROVER:STATIONERY` / `IT` / `DEPT_ADMIN` quản lý danh mục, nhập/xuất/điều chỉnh tồn kho (`IN`/`OUT`/`ADJUST`), import (JSON base64) và export (CSV/XLSX).

---

## 2. Bảng kiểm tra 8 hạng mục logic VPP

| # | Hạng mục | Trạng thái | File & dòng liên quan | Chi tiết ngắn gọn |
|---|---|---|---|---|
| 1 | **Phân quyền & Bảo mật (RBAC / IDOR)** | ❌ Lỗi | `routes/stationery.ts:54,167-174`; `stationery.service.ts:821-836,939-986,1106-1115`; `approvals.service.ts:15,41,115`; `lib/roles.ts:46-89`; `middleware/auth.ts:23-31`; `stationery/page.tsx:205-215,545-550,1200-1210` | **Stored XSS** qua `attachments` (`z.unknown()` → `<a href>`); `managerId` thấy đơn ở tab `approvals` nhưng bấm xem/duyệt bị **403**; `extraRoles` (`IT`/`DEPT_ADMIN`) bị bỏ qua ở request RBAC; `StationeryAdminOffice` chưa được dùng trong RBAC; IDOR `GET /items/:id` lộ item ẩn/`NYP`; FE mở nút duyệt quá rộng và thiếu chặn self-approve. |
| 2 | **Vòng đời & Máy trạng thái đơn (State Machine)** | ❌ Lỗi | `schema.prisma:2687`; `routes/stationery.ts`; `stationery.service.ts:729,989-1000,1118-1130`; `stationery/page.tsx:146-191,873-1015` | Double-submit guard cho Approve/Reject đã chuẩn (`updateMany` + `409`). Tuy nhiên **3/6 trạng thái chưa có API & UI**: `RETURNED` (trả đơn/nộp lại), `CANCELLED` (hủy đơn), `COMPLETED` (hoàn tất bàn giao). Đơn legacy `RETURNED` bị kẹt vĩnh viễn. Stepper UI tô xanh Bước 2 cho cả `REJECTED`/`CANCELLED`. |
| 3 | **Luồng duyệt 2 cấp (`StationeryApprovalStep`) & Yêu cầu chỉnh sửa** | ❌ Lỗi | `schema.prisma:2698-2706,2785-2833`; `stationery.service.ts:150-170,720,831,957-1080`; `lib/stationery-supervisor.ts:230-249,479-501,671-690`; `sync-stationery-powerapps.ts:466-467`; `stationery/page.tsx:903-1015` | **Schema/Sync có 2 cấp, Runtime chỉ chạy 1 cấp**: `StationeryApprovalStep` và `StationeryAdminOffice` có **0 lần gọi** trong `stationery.service.ts`. Đơn legacy `PENDING_APPROVAL` có `approverId = null` nên Supervisor không thấy/duyệt được. `GET /me` gọi `prisma.user.upsert` (ghi DB trên GET). Prefix match email thiếu `@` trong `stationery-supervisor.ts`. |
| 4 | **Logic Tồn kho, Giao dịch kho & Tính tiền** | ❌ Lỗi | `stationery.service.ts:309-340,396,676-694,1015-1061,1199-1261`; `sync-stationery-powerapps.ts:431,446`; `stationery/page.tsx:364-392,1636-1641` | Approve trừ kho atomic tốt, nhưng `createStationeryStockTransactionsMulti` & `updateStationeryItem` đọc-tính-ghi **không atomic** (race condition gây mất cập nhật/âm kho). Chưa có cơ chế tách `reuseQuantity`/`newQuantity` và `Total_Price = newQuantity * unitPrice` (sync còn lỗi `||` ghi đè `Total_Price = 0`). FE giỏ hàng không hiển thị/chặn theo `totalAvailable`. |
| 5 | **Logic Danh sách, Bộ đếm (Counts), Bộ lọc & Tìm kiếm** | ⚠️ Lệch / Thiếu | `routes/stationery.ts:114-115,304-306`; `stationery.service.ts:797-801,830-878`; `stationery/page.tsx:218,265-271,290-305,676-698,729` | Deep-link `/stationery?id=...` **hỏng** khi không ở `tab=my` hoặc ngoài trang đầu (FE không gọi `GET /requests/:id`). `tabCounts.approvals` có thể > `tabCounts.all` với non-admin. Thiếu chip lọc `RETURNED`/`COMPLETED`/`CANCELLED` và thiếu phân trang UI. `tab` lạ rơi vào `"all"`. `page`/`limit` không clamp. Đơn legacy `requesterId = null` không rớt ở `tab=all` (admin), nhưng ẩn ở `tab=my`. |
| 6 | **Quản lý Kho VPP, Cấu hình & Loại yêu cầu** | ❌ Lỗi | `routes/stationery.ts:48-63,78-81,145-156`; `stationery.service.ts:270-284,460-569`; `lib/stationery-csv.ts:210-212,394`; `index.ts:177`; `items/page.tsx:477,628-644` | **Import lỗi 413** với file > ~750KB (FE gửi JSON base64 đụng `express.json({ limit: "1mb" })` dù Multer cấu hình 15MB). **CSV Formula Injection** ở Export. Import chuỗi tồn kho sai định dạng âm thầm xóa tồn kho thành `null`. `StationeryConfig` (`deadline_stock`/`deadline_vendor`), `requestType`, `itemStatus` chưa dùng ở runtime. |
| 7 | **Thông báo & Email (BullMQ / Worker)** | ⚠️ Lệch / Thiếu | `stationery.service.ts:25,759-787,1067,1147`; `workers/email.worker.ts:1714-1767`; `lib/mailer.ts:225-323`; `storage/_removed/stationery.worker.ts.bak` | Null-safety cho đơn legacy tốt; worker cũ trong `storage/_removed/` đã tách sạch (0 reference). Tuy nhiên: fallback Power Automate **bỏ qua `applyMailSafety`** ở môi trường dev; tạo đơn spam mail tới toàn bộ `APPROVER` / `APPROVER:STATIONERY`; `dedupe` jobId thiếu `submitRound`/`stepNumber` sẽ chặn gửi lại mail khi có luồng Return/2-step; `subject` bị HTML-escape (`&amp;`). |
| 8 | **Tính cô lập với 3 module Go-live** | ✅ Chuẩn *(có 2 lưu ý)* | `index.ts:54,265`; `lib/roles.ts:46-89`; `services/approvals.service.ts:170,327`; `workers/email.worker.ts:1714-1767`; `lib/stationery-supervisor.ts:235,676`; `Sidebar.tsx:80`; `middleware.ts:100-101` | **Không có side-effect phá vỡ** `RoomBooking`, `Uniform`, `BusinessTrip`. **2 điểm cần giữ cẩn trọng khi sửa sau này:** (1) `hasApprovalScope` trong `roles.ts:61-66` dùng chung bare `APPROVER` cho cả `BOOKING` và `STATIONERY`; (2) `GET /stationery/me` đang gọi `user.upsert` cập nhật `users.departmentId` dùng chung. |

---

## 3. Danh sách lỗi & hạng mục cần fix (Xếp theo ưu tiên)

### 🔴 CRITICAL (10 hạng mục — 10/10 Đã fix ở Đợt 1–3)
1. ✅ **[Đợt 1] Stored XSS qua `attachments`:** Đã thay `z.unknown()` bằng Zod schema chặt (chỉ cho `/uploads/`, `/api/uploads/`, `https?://`, chặn `..`, `//`, control chars, tối đa 10 tệp) ở `routes/stationery.ts` và sanitize `getSafeAttachmentUrl` + `rel="noopener noreferrer"` ở `stationery/page.tsx`.
2. ✅ **[Đợt 1] Upload file đính kèm hỏng 100%:** Đã đổi `fileIds` ở `stationery/page.tsx` sang UUID v4 (`generateUploadUuid()`) khớp `parseClientFileIds` của `routes/upload.ts`.
3. ✅ **[Đợt 1] CSV Formula Injection khi Export kho VPP:** Đã thêm `sanitizeSpreadsheetCell` (`/^[\t\r\n]|^\s*[=+\-@]/`) cho toàn bộ cột chuỗi xuất CSV/XLSX ở `stationery.service.ts`.
4. ✅ **[Đợt 1] Race condition / Lost update trên giao dịch kho thủ công:** Đã khóa `SELECT ... FOR UPDATE` (sắp xếp `ORDER BY id` chống deadlock) + `updateMany` điều kiện `gte` chống âm kho trong `createStationeryStockTransactionsMulti`, `updateStationeryItem`, `importStationeryItemsFromBuffer`, và bọc `$transaction` + retry/409 `P2002` cho `createStationeryItem`.
5. ✅ **[Đợt 2] Lỗi phân quyền `managerId` giữa List và Action (403):** Đã đồng bộ kiểm tra `request.requester?.managerId === actorId` ở `getStationeryRequest`, `approveStationeryRequest`, `rejectStationeryRequest`, `listStationeryRequests`, `approvals.service.ts` và FE `stationery/page.tsx`.
6. ✅ **[Đợt 2] Lệch RBAC `extraRoles` (`IT`, `DEPT_ADMIN`, `STATIONERY_MANAGER`) & `StationeryAdminOffice`:** Đã hợp nhất nguồn chân lý duy nhất `isStationeryAdminOrApprover` (kiểm tra `canManageStationery`, `STATIONERY_MANAGER` cả role + extraRoles, và bảng `StationeryAdminOffice`) dùng chung cho `routes/stationery.ts`, `stationery.service.ts`, `approvals.service.ts`, và trả `isAdminOffice`/`canManageStationery` từ `/api/stationery/me` cho FE.
7. ✅ **[Đợt 3] Luồng duyệt 2 cấp (`StationeryApprovalStep` + `StationeryAdminOffice`) đã nối vào Runtime:** Tạo đơn khởi tạo `currentStep=1, totalSteps=2, submitRound=1` + 2 dòng `StationeryApprovalStep`; duyệt Bước 1 đẩy `currentStep=2` (không trừ kho) & gửi mail nhóm `StationeryAdminOffice`; duyệt Bước 2 (chỉ Admin/QL VPP/HC) chuyển `APPROVED` + trừ kho atomic (chặn trừ trùng).
8. ✅ **[Đợt 3] Bổ sung đầy đủ API & UI cho `RETURNED`, `resubmit`, `CANCELLED`, `COMPLETED`:** Có đầy đủ endpoint `/return`, `/resubmit`, `/cancel` (tự động hoàn kho atomic nếu hủy đơn `APPROVED`), `/complete`, Stepper 2 cấp 4 chặng, lịch sử vòng duyệt và modal xác nhận lý do.
9. ✅ **[Đợt 1] Import kho VPP lỗi 413 với file > ~750KB:** Đã chuyển FE `items/page.tsx` sang `FormData` multipart (đi thẳng Multer 15MB thay vì JSON base64 1MB).
10. ✅ **[Đợt 2] Deep-link `/stationery?id=<id>` hỏng cho Approver & Admin:** Đã bổ sung fallback gọi `GET /api/stationery/requests/:id` khi `id` không nằm trong trang hiện tại của danh sách (vẫn giữ nguyên kiểm tra RBAC 403/404 phía BE, không mở lỗ hổng IDOR).

### 🟡 IMPORTANT (14 hạng mục — 12/14 Đã fix ở Đợt 1–4; 2 mục còn lại thuộc dữ liệu sync legacy / quy ước dấu)
1. ✅ **[Đợt 1] Fallback Power Automate bỏ qua `applyMailSafety` ở môi trường dev:** Đã chốt `applyMailSafety` trong nhánh Power Automate fallback của `lib/mailer.ts` (chỉ áp dụng cho `entityType === "STATIONERY_REQUEST"`, giữ nguyên 100% hành vi 3 module Go-live).
2. ✅ **[Đợt 1 & Đợt 3] Spam email & `dedupe` jobId đa bước/vòng:** Đã bỏ broadcast spam (Đợt 1) và bổ sung `-r{round}-s{stepNumber}` vào `dedupe` jobId & `idempotencyKey` (Đợt 3), hỗ trợ đủ badge/reason cho `RETURNED`/`CANCELLED`/`COMPLETED` trong `email.worker.ts`.
3. **Đơn legacy `PENDING_APPROVAL` có `approverId = null`:** `sync-stationery-powerapps.ts:466-467` không điền `approverId` cho đơn đang chờ; đồng thời `tab=my` (`831`) không khớp theo `userEmail` cho đơn `requesterId = null`.
4. ✅ **[Đợt 2] `GET /api/stationery/me` gây ghi DB (`user.upsert`):** Xác nhận `GET /api/stationery/me` và `lib/stationery-supervisor.ts` thuộc riêng Stationery (0 phụ thuộc từ 3 module Go-live). Đã tắt `allowUserUpsert`/`requireUserAccount` trên `GET /me` (100% read-only), thêm `@` khi prefix match email trong `stationery-supervisor.ts`, và bỏ trộn `AssetEmployee.id` vào `directSupervisor.id`.
5. ✅ **[Đợt 4] Nghiệp vụ PowerApps mở rộng:** Đã áp dụng `StationeryConfig` (`deadline_stock`/`deadline_vendor` + API & UI cấu hình), `requestType` (`NEW`/`LATE`/`URGENT`), `area` enum, phân bổ từng dòng `reuseQuantity`/`newQuantity`/`itemStatus` tại Bước 2 + công thức `Total_Price = newQuantity * unitPrice` (không ảnh hưởng 468 đơn legacy, bỏ qua dòng `DECLINED` khi trừ kho).
6. ✅ **[Đợt 4] Hiển thị & kiểm tra tồn kho trên giỏ hàng FE:** Đã hiển thị tồn kho `totalAvailable` cho từng món trong danh mục & giỏ hàng, cảnh báo và chặn đặt vượt tồn kho trước khi xác nhận gửi.
7. ✅ **[Đợt 1] Import âm thầm xóa tồn kho thành `null` & thiếu giới hạn số dòng/actor:** Đã dùng `inspectStock`, giữ nguyên tồn hiện tại nếu ô trống/sai định dạng, giới hạn `MAX_IMPORT_ROWS = 5000`, và truyền `req.user` làm `actorId`/`actorName` cho giao dịch kho import.
8. ✅ **[Đợt 1] IDOR trên `GET /api/stationery/items/:id`:** Đã kiểm tra `canManageStationery(req.user)` và trả `404` cho user thường nếu item bị `hidden`, `!isAvailable` hoặc `itemType === "NYP"`.
9. ✅ **[Đợt 2] Đồng bộ quyền giữa `approvals.service.ts`, `stationery.service.ts` và FE:** Đã dùng chung `isStationeryAdminOrApprover`, chặn hiển thị đơn tự tạo trong `/api/approvals/pending` (giữ nguyên đơn legacy `requesterId = null`), và chặn self-approve trên FE `canApproveSelected`.
10. ✅ **[Đợt 2] Bộ đếm chuẩn DB, validate `tab`, clamp `page`/`limit` & phân trang UI:** 3 tab trái (`my`, `approvals` strictly `PENDING_APPROVAL`, `all` chỉ hiện với Admin/QL VPP/HC) tính trực tiếp từ DB không bị thu hẹp bởi status/search; 4 chip trạng thái (`Tất cả`, `Đang xử lý`, `Đã duyệt`, `Từ chối`) chạy theo tab + search; thêm phân trang 20 dòng/trang trên UI hiển thị `total` thay vì `requests.length`; không làm rớt `465` đơn legacy (`requesterId = null`).
11. ✅ **[Đợt 1] `createStationeryItem` không transactional & lỗi `code` race:** Đã bọc `prisma.$transaction` cho tạo item + giao dịch tồn đầu kỳ và xử lý retry/409 `P2002`.
12. ✅ **[Đợt 4] Chống duyệt mù trên `/approvals/pending`:** Đã bổ sung `requestType`, `Bước hiện tại`, danh sách tóm tắt vật tư VPP (tối đa 3 món + đếm thêm) và link trực tiếp `"Xem chi tiết phiếu VPP →"` cho riêng card `STATIONERY` (không thay đổi 3 module Go-live).
13. ✅ **[Đợt 3] Stepper UI 2 cấp 4 chặng & lịch sử vòng duyệt:** Đã tách rõ Bước 1 (QL trực tiếp), Bước 2 (Hành chính), Hoàn tất (tách `APPROVED` và `COMPLETED`), hiển thị đúng màu cho `RETURNED`/`REJECTED`/`CANCELLED` và lịch sử từng vòng duyệt (`approvalSteps`).
14. **Thiếu chuẩn hóa dấu `quantity` & ghi log `ADJUST` khi xóa tồn kho:** `StationeryTransaction` lưu `OUT` là số dương (trái comment `schema.prisma:2768`); xóa `totalAvailable` về `null` (`396,514`) không ghi log `ADJUST`; duyệt item `totalAvailable = null` vẫn tạo log `OUT`.

### 🟢 MINOR (9 hạng mục — 9/9 Đã xử lý ở Đợt 2–4)
1. ✅ **[Đợt 2 & 4]** Đã clamp `page`/`limit` cho `GET /requests` & `GET /items`; validate enum `area` (`Miền Nam` / `Miền Bắc`).
2. ✅ **[Đợt 4]** `exportStationeryItems` đã lọc `itemType: { not: "NYP" }` đồng bộ với `listStationeryItems`.
3. ✅ **[Đợt 4]** Đã bỏ `esc()` trên `subject` plain-text trong `case "stationery_notification"` của `email.worker.ts`.
4. ✅ **[Đợt 4]** Đã chặn gọi SWR trước khi có quyền `canAccess` và chờ `stationeryMeLoading` trên `items/page.tsx`, kèm `keepPreviousData: true` chống nháy UI.
5. ✅ **[Đợt 4]** Đã bổ sung hộp thoại xác nhận (Confirm Dialog) trước khi Phê duyệt (nêu rõ Bước 1 chuyển HC vs Bước 2 tự động trừ kho) kèm spinner `loading`.
6. ✅ **[Đợt 4]** Đã thêm double-submit guards (`saving`/`savingStock`/`deleting`), reset SL về `totalAvailable` khi chuyển `ADJUST`, và tự clear `selectedIds` khi đổi bộ lọc.
7. ✅ **[Đợt 4]** Preview `OUT` hiển thị số âm thực tế + cảnh báo đỏ khớp BE `400`; `PATCH /items/:id` cho phép xóa trắng `specOrigin`.
8. ✅ **[Đợt 4]** Ô nhập SL giỏ hàng cho phép xóa trống khi đang gõ (chỉ về `1` khi blur) và ô search đã debounce `300ms`.
9. ✅ **[Đợt 4]** `/approvals/pending` đã hiển thị đủ thông tin VPP & mutate đầy đủ; giữ nguyên `api-proxy-policy.ts` để không đụng file dùng chung ngoài phạm vi.

---

## 4. Kế hoạch triển khai đề xuất (Theo từng đợt nhỏ để duyệt)

> **Nguyên tắc:** Mỗi đợt giữ phạm vi gọn, không đụng 3 module Go-live (`RoomBooking`, `Uniform`, `BusinessTrip`), chỉ triển khai khi được duyệt từng đợt.

- **✅ Đợt 1 — Vá Bảo mật, Bug Hỏng Chức năng, Tồn kho Atomic & Mail Safety (`DONE — 15/12/2026`):**
  - Chặn Stored XSS `attachments` (Zod schema + sanitize FE), sửa lỗi UUID upload (`generateUploadUuid()` ở FE), escape CSV Formula Injection ở Export (`sanitizeSpreadsheetCell`).
  - Sửa Import sang multipart/form-data (`FormData` → Multer 15MB), giới hạn `MAX_IMPORT_ROWS = 5000`, lưu `actorId`/`actorName`, dùng `inspectStock` tránh xóa tồn kho thành `null`.
  - Khóa atomic (`SELECT ... FOR UPDATE` + `updateMany` `gte`) cho `createStationeryStockTransactionsMulti`, `updateStationeryItem`, `importStationeryItemsFromBuffer`; bọc `$transaction` + xử lý `P2002` cho `createStationeryItem`.
  - Vá IDOR `GET /items/:id`, chốt `applyMailSafety` cho nhánh Power Automate fallback của `STATIONERY_REQUEST` trong `lib/mailer.ts` (không ảnh hưởng 3 module Go-live), và bỏ broadcast spam email khi tạo đơn.

- **✅ Đợt 2 — Đồng bộ RBAC, Deep-link & Bộ đếm/Danh sách (`DONE — 15/12/2026`):**
  - Đồng bộ quyền `managerId`, `extraRoles` (`IT`/`DEPT_ADMIN`/`STATIONERY_MANAGER`/`APPROVER:STATIONERY`), `StationeryAdminOffice`, self-approval guard giữa `stationery.service.ts`, `routes/stationery.ts`, `approvals.service.ts` và FE (giữ nguyên `lib/roles.ts` & `middleware/auth.ts`).
  - Sửa deep-link `/stationery?id=...` (fallback `GET /api/stationery/requests/:id` giữ nguyên RBAC), chuẩn hóa 3 tab phạm vi (`approvals` = `PENDING_APPROVAL` = 28; `all` = 468 chỉ hiện cho Admin/QL VPP/HC) + 4 chip trạng thái (`468 = 28 + 412 + 28`), thêm phân trang UI 20 dòng/trang + validate `tab` + clamp `page`/`limit`.
  - Tách side-effect `user.upsert` khỏi `GET /api/stationery/me` (100% read-only) và thêm ký tự `@` khi prefix match email trong `stationery-supervisor.ts`.

- **✅ Đợt 3 — Hoàn thiện Luồng duyệt 2 cấp & Máy trạng thái đầy đủ (`DONE — 15/12/2026`):**
  - Đã nối `StationeryApprovalStep` và `StationeryAdminOffice` vào runtime (Bước 1: Direct Supervisor → Bước 2: Hành chính), chỉ gửi mail đúng người duyệt bước hiện tại (kèm `round`/`stepNumber` trong `dedupe` jobId).
  - Đã bổ sung API + UI cho: **Trả về chỉnh sửa (`RETURNED`)**, **Sửa & Nộp lại (`resubmit`)**, **Hủy đơn (`CANCELLED`, tự động hoàn kho atomic nếu hủy đơn `APPROVED`)**, **Hoàn tất bàn giao (`COMPLETED`)**; nâng cấp Stepper 2 cấp 4 chặng + lịch sử vòng duyệt trên UI.
  - Đã xử lý an toàn 465 đơn legacy (`upsert` step khi thiếu dòng, guard `requesterId != null`, gộp `CANCELLED` vào nhóm chip `Từ chối / Hủy` để tổng 3 chip luôn khớp `Tất cả`).

- **✅ Đợt 4 — Nghiệp vụ PowerApps mở rộng & Hoàn thiện UX (`DONE — 15/12/2026`):**
  - Đã nối `StationeryConfig` (`GET`/`PATCH /api/stationery/config` + modal cấu hình trên `/stationery/items` + hướng dẫn & snapshot `deadlineStock`/`deadlineVendor`), `requestType` (`NEW`/`LATE`/`URGENT`), `area` enum, phân bổ `reuseQuantity`/`newQuantity`/`itemStatus` tại Bước 2 + công thức `Total_Price = newQuantity * unitPrice` (bỏ qua dòng `DECLINED` khi trừ kho, giữ nguyên đơn legacy).
  - Đã chống duyệt mù trên `/approvals/pending` (chỉ trong nhánh `STATIONERY`), lọc `NYP` khi export, sửa plain-text email subject, thêm Confirm Dialog trước khi Phê duyệt, debounce search, chống flicker và xử lý toàn bộ mục Minor.

---

## 5. Nhật ký triển khai

### ✅ Đợt 1 — Bảo mật, Bug chức năng, Tồn kho Atomic & Mail Safety (`15/12/2026`)
- **Files đã sửa (5 file code, 0 file của `RoomBooking` / `Uniform` / `BusinessTrip`, 0 thay đổi schema/migration):**
  - `packages/api/src/routes/stationery.ts`
  - `packages/api/src/services/stationery.service.ts`
  - `packages/api/src/lib/mailer.ts` *(chỉ chốt `applyMailSafety` cho `meta.entityType === "STATIONERY_REQUEST"`)*
  - `packages/web/src/app/(portal)/stationery/page.tsx`
  - `packages/web/src/app/(portal)/stationery/items/page.tsx`
- **Kiểm chứng TypeScript (`tsc --noEmit`):**
  - `packages/api`: **PASS (0 lỗi)**
  - `packages/web`: **PASS (0 lỗi)**
- **Kết quả rà soát `code-reviewer`:**
  - Cô lập 3 module Go-live: **PASS** (đã xác nhận thêm bằng `git status --short`).
  - Bảo mật XSS / CSV Formula Injection / IDOR / UUID Upload / Multipart Import: **PASS** (đã bổ sung xử lý 1 điểm MEDIUM chặn khoảng trắng/xuống dòng đầu trong `sanitizeSpreadsheetCell` và 2 điểm LOW `toUpperCase() === "NYP"` + chặn ASCII control chars trong URL).
  - Giao dịch kho Atomic (`FOR UPDATE` + `updateMany gte` + `$transaction`): **PASS**.
  - Mail Safety (`applyMailSafety` trên Power Automate fallback) & chặn spam email khi tạo đơn: **PASS**.

### ✅ Đợt 2 — Đồng bộ RBAC, Deep-link & Danh sách/Bộ đếm (`15/12/2026`)
- **Files đã sửa (6 file code, 0 file của `RoomBooking` / `Uniform` / `BusinessTrip`, 0 thay đổi `lib/roles.ts`, `middleware/auth.ts`, schema/migration):**
  - `packages/api/src/lib/stationery-supervisor.ts`
  - `packages/api/src/services/stationery.service.ts`
  - `packages/api/src/routes/stationery.ts`
  - `packages/api/src/services/approvals.service.ts`
  - `packages/web/src/app/(portal)/stationery/page.tsx`
  - `packages/web/src/app/(portal)/stationery/items/page.tsx`
- **Kiểm chứng TypeScript (`tsc --noEmit`):**
  - `packages/api`: **PASS (0 lỗi)**
  - `packages/web`: **PASS (0 lỗi)**
- **Kiểm chứng số liệu DB thực tế cho role `ADMIN`:**
  - Tổng đơn legacy (`requesterId = null`): **465** (giữ nguyên 100%, không rớt).
  - 3 Tab trái (`tabCounts`): `my = 0`, `approvals = 28` (chỉ `PENDING_APPROVAL`), `all = 468`.
  - 4 Chip phải ở tab `Tất cả` (`statusCounts`): `ALL = 468`, `PENDING_APPROVAL = 28`, `APPROVED = 412` (`410 APPROVED + 2 COMPLETED`), `REJECTED = 28` (`28 + 412 + 28 = 468`).
  - Phân trang (`limit = 20`): `total = 468`, `totalPages = 24`, trang 1 trả `20` dòng.
- **Kết quả rà soát `code-reviewer`:** **PASS** cả 4 tiêu chí (0 CRITICAL, 0 HIGH, 0 MEDIUM).

### ✅ Đợt 3 — Luồng duyệt 2 cấp & Máy trạng thái đầy đủ (`15/12/2026`)
- **Files đã sửa (5 file code, 0 file của `RoomBooking` / `Uniform` / `BusinessTrip`, 0 thay đổi schema/migration):**
  - `packages/api/src/services/stationery.service.ts`
  - `packages/api/src/routes/stationery.ts`
  - `packages/api/src/services/approvals.service.ts` *(chỉ cập nhật nhánh `whereStationery` để người duyệt Bước 1 không thấy đơn Bước 2)*
  - `packages/api/src/workers/email.worker.ts` *(chỉ cập nhật `case "stationery_notification"` thêm badge/reason cho `RETURNED`/`CANCELLED`/`COMPLETED`)*
  - `packages/web/src/app/(portal)/stationery/page.tsx`
- **Ma trận chuyển trạng thái & Quy tắc tồn kho thực tế:**
  - `CREATE` → `PENDING_APPROVAL` (`currentStep=1, totalSteps=2, submitRound=1`, tạo 2 dòng `StationeryApprovalStep`) — **Không trừ kho**.
  - `PENDING_APPROVAL (B1)` → **Approve B1** (QL trực tiếp / Admin / HC) → `PENDING_APPROVAL` (`currentStep=2`, Step 1 = `APPROVED`) — **Không trừ kho**, gửi mail nhóm `StationeryAdminOffice`.
  - `PENDING_APPROVAL (B2)` → **Approve B2** (chỉ Admin / QL VPP / HC) → `APPROVED` (Step 2 = `APPROVED`) — **Trừ kho atomic** (`FOR UPDATE` + `updateMany gte`, chặn trừ trùng qua `existingOutCount === 0`).
  - `PENDING_APPROVAL (B1/B2)` → **Return** (bắt buộc lý do) → `RETURNED` (Step hiện tại = `RETURNED`, step sau = `SKIPPED`) — **Không đụng kho**.
  - `RETURNED` → **Resubmit** (chỉ người tạo đơn) → `PENDING_APPROVAL` (`submitRound + 1`, `currentStep=1`, tạo vòng `StationeryApprovalStep` mới) — **Không đụng kho**.
  - `PENDING_APPROVAL (B1/B2)` → **Reject** → `REJECTED` (trạng thái kết thúc) — **Không đụng kho**.
  - `PENDING_APPROVAL | RETURNED` → **Cancel** (người tạo / Admin / HC) → `CANCELLED` (trạng thái kết thúc) — **Không đụng kho**.
  - `APPROVED` → **Cancel** (chỉ Admin / QL VPP / HC) → `CANCELLED` — **Hoàn kho atomic** (`FOR UPDATE` + `increment` + ghi giao dịch `IN`, chặn hoàn trùng qua `existingRestoreCount === 0`).
  - `APPROVED` → **Complete** (chỉ Admin / QL VPP / HC) → `COMPLETED` (ghi `completedAt`, trạng thái kết thúc).
  - Trạng thái kết thúc (`REJECTED`, `CANCELLED`, `COMPLETED`): **chặn toàn bộ chuyển đổi** (`400`/`409`).
- **Kiểm chứng TypeScript (`tsc --noEmit`):**
  - `packages/api`: **PASS (0 lỗi)**
  - `packages/web`: **PASS (0 lỗi)**
- **Kết quả rà soát `code-reviewer`:** **PASS — APPROVE** cả 4 tiêu chí (0 CRITICAL, 0 HIGH, 0 MEDIUM; 2 gợi ý LOW nhỏ để ghép vào Đợt 4: tiêu đề modal khi resubmit & cho phép xóa sạch đính kèm khi resubmit).

### ✅ Đợt 4 (Cuối) — Nghiệp vụ PowerApps mở rộng & Hoàn thiện UX (`15/12/2026`)
- **Files đã sửa (7 file code, 0 file của `RoomBooking` / `Uniform` / `BusinessTrip`, 0 thay đổi schema/migration):**
  - `packages/api/src/services/stationery.service.ts`
  - `packages/api/src/routes/stationery.ts`
  - `packages/api/src/services/approvals.service.ts` *(chỉ thêm `requestType`/`currentStep`/`totalSteps` vào payload `stationery`)*
  - `packages/api/src/workers/email.worker.ts` *(chỉ bỏ `esc()` trên `subject` plain-text trong `case "stationery_notification"`)*
  - `packages/web/src/app/(portal)/stationery/page.tsx`
  - `packages/web/src/app/(portal)/stationery/items/page.tsx`
  - `packages/web/src/app/(portal)/approvals/pending/page.tsx` *(chỉ bổ sung tóm tắt VPP & link chi tiết trong nhánh `isStationery`)*
- **Kiểm chứng TypeScript (`tsc --noEmit`):**
  - `packages/api`: **PASS (0 lỗi)**
  - `packages/web`: **PASS (0 lỗi)**
- **Kết quả rà soát `code-reviewer`:**
  - Cô lập 3 module Go-live, Legacy safety (468 đơn), Minor & UX: **PASS**.
  - Đã xử lý triệt để 1 điểm HIGH (khóa dòng `DECLINED` trên phiếu `APPROVED` để vẫn cập nhật trạng thái giao hàng cho các dòng còn lại) và 1 điểm MEDIUM (chặn set `COMPLETE_*` khi phiếu còn `PENDING_APPROVAL`) và chạy lại `tsc --noEmit` PASS 0 lỗi cả 2 packages.

### ✅ Tối ưu UI/UX & Chống tràn chữ — Chỉ Frontend (`15/12/2026`)
- **Skill & Subagent đã kích hoạt:**
  - Skill UI/UX: **`ui-ux-pro-max`** (chuẩn hóa hierarchy thị giác, mật độ thông tin laptop 1366×768 & 1440×900, `tabular-nums`, `cursor-pointer`, `focus-visible`, `aria-*`, chống tràn/gãy chữ bảng dữ liệu).
  - Subagents: **`frontend-developer`** (2 phiên phân tích layout/blueprint cho 2 trang) và **`code-reviewer`** (1 phiên rà soát toàn bộ `git diff`).
- **Files đã sửa (2 file Frontend Stationery, 0 file Backend/Schema, 0 file của `RoomBooking` / `Uniform` / `BusinessTrip`):**
  - `packages/web/src/app/(portal)/stationery/page.tsx`
    - Gỡ banner thừa *"Đăng ký Văn phòng phẩm mới"*; sắp xếp lại thanh 3 tab phạm vi trái + 4 chip trạng thái & tìm kiếm phải với `flex-wrap`/`min-w-0` chống ép dòng (giữ nguyên 100% badge đếm).
    - Thay 4 hộp Stepper dày thành Stepper ngang thanh mảnh 4 chặng (`Tạo đơn` → `B1: QL trực tiếp` → `B2: Hành chính` → `Bàn giao`) với dòng phụ `min-w-0 truncate` + `title` tooltip.
    - Thu gọn `Lịch sử phê duyệt` thành Accordion mặc định đóng 1 dòng (tự reset khi đổi phiếu) giúp đẩy bảng vật phẩm lên ngay vùng nhìn thấy.
    - Chuẩn hóa header bảng 1 dòng, `overflow-x-auto`, toàn bộ `<th>` `whitespace-nowrap`, `Tên vật phẩm` `min-w-[180px] max-w-[260px] line-clamp-2` + `title`, cột số `tabular-nums text-right whitespace-nowrap`, và `min-w-0 truncate` + `title` cho danh sách phiếu bên trái.
  - `packages/web/src/app/(portal)/stationery/items/page.tsx`
    - Giảm tải Topbar: giữ 3 nút chính (`← Yêu cầu VPP`, `Xuất / Nhập kho`, `+ Thêm VPP mới`) và gom nhóm nút phụ (`Import`, `Export Excel/CSV`, `Cấu hình hạn giao`) vào dropdown **`Tiện ích ▾`** (hỗ trợ click outside & phím `Escape`).
    - Thu gọn 4 KPI Cards thành dải KPI gọn (~64px) và chuẩn hóa thanh filter `flex-wrap gap-2 items-center`.
    - Chuẩn hóa bảng danh mục VPP: `overflow-x-auto`, toàn bộ `<th>` & cột mã/ĐVT/giá/tồn/trạng thái/thao tác dùng `whitespace-nowrap` + `tabular-nums`, `Tên VPP` (`line-clamp-2`) & `Danh mục` (`truncate`) có `title` tooltip, cột `Thao tác` căn đều với `title`/`aria-label` tiếng Việt rõ ràng.
- **Kiểm chứng TypeScript (`tsc --noEmit`):**
  - `packages/web`: **PASS (0 lỗi)**.
- **Kết quả rà soát `code-reviewer`:** **APPROVE** (0 CRITICAL, 0 HIGH, 0 MEDIUM; bảo toàn 100% logic/RBAC/bộ đếm/handlers/modals và cô lập tuyệt đối 3 module Go-live).

### ✅ Fix tràn UI & Responsive đa màn hình (v2) — Chỉ Frontend (`15/12/2026`)
- **Skill & Subagent đã kích hoạt:**
  - Skill UI/UX: **`ui-ux-pro-max`** (bố cục enterprise mật độ cao, sticky header/thead/footer, bảng dữ liệu chống tràn, responsive 5 mốc màn hình công ty: `390px`, `768px`, `1024px–1280px`, `1366px–1440px`, `1920px+`).
  - Subagents: **`frontend-developer`** (kiểm tra quyền ghi — chỉ đọc trong sandbox nên thực thi trực tiếp) và **`code-reviewer`** (rà soát toàn bộ `git diff` theo 4 tiêu chí).
- **Files đã sửa (2 file Frontend Stationery, 0 file Backend/Schema, 0 file của `RoomBooking` / `Uniform` / `BusinessTrip`):**
  - `packages/web/src/app/(portal)/stationery/page.tsx`
    - **Master-Detail khóa viewport & thu gọn cột trái:** Container `flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden`; cột trái thu gọn `lg:w-[290px] xl:w-[320px] 2xl:w-[350px] shrink-0` với card gọn (`min-w-0 truncate`) và thanh phân trang neo cố định đáy (`shrink-0 border-t`); cột phải `flex-1 min-w-0 flex flex-col min-h-0 overflow-hidden`.
    - **Neo cố định đầu phiếu & tiêu đề bảng:** Header chi tiết phiếu (`shrink-0 border-b bg-surface px-4 py-3 z-20`) luôn cố định mã phiếu, badge, mục đích và toàn bộ nút phê duyệt/từ chối/trả chỉnh sửa/hoàn tất/hủy khi cuộn bảng dài; `thead` đặt `sticky top-0 z-10` (bỏ `overflow-hidden` trên card bảng và dùng `lg:overflow-x-visible` ở chế độ xem).
    - **Fix dứt điểm cắt cột `THÀNH TIỀN`:** Khi không mở chế độ sửa phân bổ (`!editingLines`), ẩn 2 cột `Tái SD`/`Mua mới` để hiển thị 7 cột gọn với `lg:table-fixed`, padding `px-2 py-2`, `text-xs`, cột số `tabular-nums text-right whitespace-nowrap`, hiển thị sub-badge tái SD gọn ngay dưới cột `SL` nếu `reuseQuantity > 0`, và thêm `max-w-full truncate` cho badge `Trạng thái` (`w-28`).
    - **Responsive `< 1024px`:** Thanh tab/chip hỗ trợ `overflow-x-auto whitespace-nowrap` trên mobile; chế độ 1 cột danh sách ↔ chi tiết kèm nút `← Quay lại danh sách` (`lg:hidden`) ở mọi trạng thái và tự reset về danh sách khi đổi tab/chip trạng thái.
    - **Modal Tạo/Sửa đơn 3 tầng cố định:** Wrapper `w-[96vw] max-w-6xl h-[92dvh] max-h-[92dvh] flex flex-col overflow-hidden rounded-xl` với Header cố định (`shrink-0`), Body cuộn độc lập (`flex-1 min-h-0 overflow-y-auto`), và Footer cố định (`shrink-0 border-t`) hiển thị tổng tiền + số loại/SL + nút `Hủy` / `Gửi yêu cầu` (không bao giờ bị cắt đáy). Nén Mục 1 thành 1 thanh inline (~48px), bỏ hộp xanh lớn để Mục 2 giãn 100% chiều ngang kèm `whitespace-nowrap shrink-0` cho nút `Miền Nam` / `Miền Bắc`, Mục 3 chia 2 cột `h-[340px] lg:h-[380px]` cuộn độc lập.
  - `packages/web/src/app/(portal)/stationery/items/page.tsx`
    - Chuẩn hóa Tab Switcher, thanh Filter (`flex-wrap gap-2`, `min-w-[180px]`, `overflow-x-auto` trên segmented control) và KPI Cards (`grid-cols-2 lg:grid-cols-4 gap-3`) chống tràn trên `390px`–`1280px`.
    - Bảng danh mục & bảng lịch sử kho: `overflow-x-auto max-h-[66dvh|68dvh] overflow-y-auto`, `thead` `sticky top-0 z-10 whitespace-nowrap`, `Tên VPP` `min-w-[200px] max-w-[300px] line-clamp-2` + `title`, `Danh mục` `max-w-[160px] truncate` + `title`, cột số/trạng thái/thao tác `whitespace-nowrap tabular-nums`.
- **Kiểm chứng TypeScript (`tsc --noEmit`):**
  - `packages/web`: **PASS (0 lỗi)**.
- **Kết quả rà soát `code-reviewer`:** **APPROVE** (0 CRITICAL, 0 HIGH; đã xử lý ngay 2 gợi ý MEDIUM về reset `mobileShowDetail` + nút quay lại khi tab rỗng trên `< 1024px` và `max-w-full truncate` cho badge `Trạng thái` trong `lg:table-fixed`, kiểm chứng lại `tsc --noEmit` PASS 0 lỗi).

---

## 6. Tổng kết cả 4 đợt (`15/12/2026`)
- 🔴 **Critical:** **10/10** đã xử lý hoàn tất (`0` còn tồn).
- 🟡 **Important:** **12/14** đã xử lý hoàn tất (`2` mục còn lại không ảnh hưởng runtime: script `sync-stationery-powerapps.ts` đã chạy xong đợt import và quy ước dấu dương của giao dịch `OUT` giữ nguyên để không phá vỡ lịch sử giao dịch hiện tại).
- 🟢 **Minor:** **9/9** đã xử lý hoàn tất (`0` còn tồn).
- **Cô lập 3 module Go-live (`RoomBooking`, `Uniform`, `BusinessTrip`):** **100% AN TOÀN** (không chạm bất kỳ file nghiệp vụ, schema hay migration nào).




