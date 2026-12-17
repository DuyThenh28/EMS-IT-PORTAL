# TIẾN ĐỘ NÂNG CẤP MODULE BUSINESS TRIP

> **Tài liệu theo dõi tiến độ công việc theo quy trình 3 bước**  
> **Dự án:** EMS-IT-Portal (Coteccons Construction Joint Stock Company)  
> **Module:** Business Trip (Quản lý Công tác)  
> **Cập nhật lần cuối:** 17/12/2026  

---

### ✅ Kiểm tra tổng thể & Fix lỗi cấu hình Docker Compose (17/12/2026)
- **Đã xử lý:**
  - `docker-compose.yml`:
    - Sửa entrypoint `postgres-backup` chờ `pg_isready` trước khi chạy `pg_dump` và retry sau 60s nếu thất bại (thay vì fail ngay khi khởi động rồi `sleep 86400` khiến backup lỗi liên tục từ 09/12).
    - Bỏ `deploy.restart_policy` xung đột với `restart: unless-stopped` trên 6 service (`postgres`, `pgbouncer`, `redis`, `api`, `web`, `nginx`), giữ nguyên `deploy.resources` trên `api`/`web`/`nginx`.
    - Bổ sung `-d ems_db` vào healthcheck `pg_isready` của `pgbouncer` để dừng cảnh báo `login attempt: db=ems_app (nodb)` mỗi 10 giây.
  - `docker-compose.dev-ssl.yml`: Cập nhật tên external network từ `it-request-portal_internal` sang `ems-it-portal_internal` khớp với mạng Docker thực tế.
  - Dọn 9 container cũ `GITEA-ACTIONS-TASK-*` đã thoát (`Exited`) và recreate `postgres-backup`, `pgbouncer`.
- **Kiểm chứng:** `docker compose config --quiet` (0 warning, exit 0), `docker compose -f docker-compose.dev-ssl.yml config --quiet` (exit 0), toàn bộ service (`postgres`, `pgbouncer`, `redis`, `api`, `web`, `nginx`, `clamav`) đều `healthy`.
- **Files Modified:**
  - `docker-compose.yml`
  - `docker-compose.dev-ssl.yml`
  - `Plan/GEMINI.md`

---

### ✅ Stationery Management (VPP) — Fix tràn UI & Responsive đa màn hình (v2, Chỉ Frontend) (15/12/2026)
- **Skill & Subagent:** Kích hoạt skill `ui-ux-pro-max`; rà soát `git diff` bằng subagent `code-reviewer`.
- **Đã xử lý:**
  - `/stationery`: Thu gọn cột trái (`lg:w-[290px] xl:w-[320px] 2xl:w-[350px]`) với phân trang neo cố định đáy; neo cố định Header chi tiết phiếu (`shrink-0`) kèm cụm nút duyệt và `thead` (`sticky top-0 z-10`) khi cuộn bảng dài; tối ưu bảng vật phẩm 7 cột mặc định (`lg:table-fixed`, sub-badge tái SD dưới `SL`, không cắt cột `THÀNH TIỀN` ở `1280px–1366px`); bổ sung chế độ 1 cột `< 1024px` kèm nút `← Quay lại danh sách`; thiết kế lại Modal Tạo/Sửa đơn theo cấu trúc 3 tầng cố định (`Header` + `Body cuộn` + `Footer cố định`), nén Mục 1 thành 1 thanh inline gọn, chống gãy dòng nút `Miền Nam` / `Miền Bắc` (`whitespace-nowrap shrink-0`), 2 cột chọn VPP & giỏ hàng cuộn độc lập.
  - `/stationery/items`: Chống tràn thanh Tab/Filter trên `390px`–`1280px`, `thead` sticky cho cả bảng danh mục và lịch sử kho, chuẩn hóa `min-w-[200px] max-w-[300px] line-clamp-2` cho `Tên VPP` và `max-w-[160px] truncate` cho `Danh mục`.
- **Kiểm chứng:** `tsc --noEmit` trong `packages/web` PASS (0 lỗi); `code-reviewer` **APPROVE** (0 CRITICAL/HIGH, đã fix 2 điểm MEDIUM về mobile empty state & truncate badge `Trạng thái`; không chạm Backend/Schema hay 3 module Go-live).
- **Files Modified:**
  - `packages/web/src/app/(portal)/stationery/page.tsx`
  - `packages/web/src/app/(portal)/stationery/items/page.tsx`
  - `gemini.md`
  - `Plan/GEMINI.md`

---

### ✅ Stationery Management (VPP) — Tối ưu UI/UX & Chống tràn chữ (Chỉ Frontend) (15/12/2026)
- **Skill & Subagent:** Kích hoạt skill `ui-ux-pro-max`; sử dụng subagent `frontend-developer` (phân tích layout 2 trang) và `code-reviewer` (rà soát `git diff`).
- **Đã xử lý:**
  - `/stationery`: Gỡ banner thừa *"Đăng ký Văn phòng phẩm mới"*; tối ưu thanh 3 tab trái + 4 chip trạng thái & tìm kiếm chống ép dòng trên 1366px (giữ nguyên 100% badge đếm); thay Stepper 2 cấp thành Stepper ngang thanh mảnh; thu gọn `Lịch sử phê duyệt` thành Accordion mặc định đóng 1 dòng; chuẩn hóa bảng vật phẩm (`overflow-x-auto`, `th` `whitespace-nowrap`, `Tên vật phẩm` `line-clamp-2` + `title`, cột số `tabular-nums text-right whitespace-nowrap`) và danh sách phiếu bên trái (`min-w-0 truncate` + `title`).
  - `/stationery/items`: Giảm tải Topbar còn 3 nút chính + gom `Import`, `Export Excel/CSV`, `Cấu hình hạn giao` vào dropdown `Tiện ích ▾` (đóng khi click ngoài / `Escape`); thu gọn dải 4 KPI Cards (~64px); chuẩn hóa thanh filter `flex-wrap` và bảng danh mục VPP chống tràn/gãy chữ, căn đều nút icon `Thao tác` kèm `title`/`aria-label`.
- **Kiểm chứng:** `tsc --noEmit` trong `packages/web` PASS (0 lỗi); `code-reviewer` **APPROVE** (0 CRITICAL/HIGH/MEDIUM, không chạm Backend/Schema hay 3 module Go-live).
- **Files Modified:**
  - `packages/web/src/app/(portal)/stationery/page.tsx`
  - `packages/web/src/app/(portal)/stationery/items/page.tsx`
  - `GEMINI.md`
  - `Plan/GEMINI.md`

---

### ✅ Stationery Management (VPP) — Đợt 4 (Cuối): Nghiệp vụ PowerApps mở rộng & Hoàn thiện UX (15/12/2026)
- **Đã xử lý:**
  - Áp dụng `StationeryConfig` (`GET`/`PATCH /api/stationery/config`, modal cấu hình hạn giao trên `/stationery/items`, hướng dẫn & snapshot `deadlineStock`/`deadlineVendor`), `requestType` (`NEW`/`LATE`/`URGENT`), `area` enum.
  - Bổ sung hiển thị & cảnh báo tồn kho trên giỏ hàng; API `PATCH /api/stationery/requests/:id/items` & UI phân bổ `reuseQuantity`/`newQuantity`/`itemStatus` tại Bước 2 với công thức `Total_Price = newQuantity * unitPrice` (bỏ qua dòng `DECLINED` khi trừ kho, khóa dòng `DECLINED` sau duyệt, giữ nguyên 468 đơn legacy).
  - Chống duyệt mù trên `/approvals/pending` (chỉ nhánh `STATIONERY`), lọc `NYP` khi export, sửa plain-text email subject, thêm Confirm Dialog trước khi Phê duyệt, debounce search, chống loading flicker và hoàn thiện toàn bộ mục Minor.
- **Kiểm chứng:** `tsc --noEmit` PASS (0 lỗi) cho cả `packages/api` và `packages/web`; đã xử lý toàn bộ góp ý HIGH/MEDIUM của `code-reviewer`.
- **Files Modified:**
  - `packages/api/src/services/stationery.service.ts`
  - `packages/api/src/routes/stationery.ts`
  - `packages/api/src/services/approvals.service.ts`
  - `packages/api/src/workers/email.worker.ts`
  - `packages/web/src/app/(portal)/stationery/page.tsx`
  - `packages/web/src/app/(portal)/stationery/items/page.tsx`
  - `packages/web/src/app/(portal)/approvals/pending/page.tsx`
  - `gemini.md`
  - `Plan/GEMINI.md`

---

### ✅ Stationery Management (VPP) — Đợt 3: Luồng duyệt 2 cấp & Máy trạng thái đầy đủ (15/12/2026)
- **Đã xử lý:**
  - Nối `StationeryApprovalStep` & `StationeryAdminOffice` vào runtime (tạo đơn khởi tạo 2 bước `round=1`, duyệt Bước 1 đẩy `currentStep=2` không trừ kho & gửi mail nhóm Hành chính, duyệt Bước 2 chuyển `APPROVED` + trừ kho atomic chống trừ trùng).
  - Bổ sung đầy đủ API + UI cho `RETURNED` (`/return` + `/resubmit` tăng `submitRound` & tạo vòng bước duyệt mới), `CANCELLED` (`/cancel` tự động hoàn kho atomic nếu hủy đơn `APPROVED`), và `COMPLETED` (`/complete` chỉ Admin/HC).
  - Bổ sung khóa dedupe email theo `round`/`stepNumber`, thêm badge/reason cho `RETURNED`/`CANCELLED`/`COMPLETED` trong `email.worker.ts`, gộp `CANCELLED` vào nhóm chip `Từ chối / Hủy` giữ tổng khớp `Tất cả`, và nâng cấp Stepper 2 cấp 4 chặng + lịch sử vòng duyệt trên UI.
- **Kiểm chứng:** `tsc --noEmit` PASS (0 lỗi) cho cả `packages/api` và `packages/web`; `code-reviewer` PASS — APPROVE (0 CRITICAL/HIGH/MEDIUM).
- **Files Modified:**
  - `packages/api/src/services/stationery.service.ts`
  - `packages/api/src/routes/stationery.ts`
  - `packages/api/src/services/approvals.service.ts`
  - `packages/api/src/workers/email.worker.ts`
  - `packages/web/src/app/(portal)/stationery/page.tsx`
  - `gemini.md`
  - `Plan/GEMINI.md`

---

### ✅ Stationery Management (VPP) — Đợt 2: Đồng bộ RBAC, Deep-link & Danh sách/Bộ đếm (15/12/2026)
- **Đã xử lý:**
  - Hợp nhất RBAC qua `isStationeryAdminOrApprover` (`ADMIN`, `IT`, `DEPT_ADMIN`, `SUPER_ADMIN`, `STATIONERY_MANAGER`, `APPROVER:STATIONERY`, `StationeryAdminOffice`) và đồng bộ `managerId` across `list`/`get`/`approve`/`reject`/`approvals.service.ts`/FE; giữ nguyên `lib/roles.ts` và `middleware/auth.ts`.
  - Sửa deep-link `/stationery?id=...` với fallback `GET /api/stationery/requests/:id` (giữ nguyên kiểm tra RBAC 403/404).
  - Chuẩn hóa bộ đếm DB trực tiếp (3 tab trái không bị thu hẹp bởi status/search; 4 chip trạng thái chạy theo tab + search; Admin: `all = 468 = 28 + 412 + 28`, `approvals = 28`, giữ đủ `465` đơn legacy `requesterId = null`), thêm phân trang UI 20 dòng/trang và refetch bộ đếm sau tạo/duyệt/từ chối.
  - Tách `user.upsert` khỏi `GET /api/stationery/me` (100% read-only) và thêm ký tự `@` khi prefix match email trong `stationery-supervisor.ts`.
- **Kiểm chứng:** `tsc --noEmit` PASS (0 lỗi) cho cả `packages/api` và `packages/web`; `code-reviewer` PASS (0 CRITICAL/HIGH/MEDIUM).
- **Files Modified:**
  - `packages/api/src/lib/stationery-supervisor.ts`
  - `packages/api/src/services/stationery.service.ts`
  - `packages/api/src/routes/stationery.ts`
  - `packages/api/src/services/approvals.service.ts`
  - `packages/web/src/app/(portal)/stationery/page.tsx`
  - `packages/web/src/app/(portal)/stationery/items/page.tsx`
  - `gemini.md`
  - `Plan/GEMINI.md`

---

### ✅ Stationery Management (VPP) — Đợt 1: Bảo mật, Bug chức năng, Tồn kho Atomic & Mail Safety (15/12/2026)
- **Đã xử lý:**
  - Vá Stored XSS `attachments` (Zod schema chặt ở BE + `getSafeAttachmentUrl` ở FE), sửa lỗi UUID v4 khi upload đính kèm, chặn CSV Formula Injection khi export (`sanitizeSpreadsheetCell`), vá IDOR trên `GET /api/stationery/items/:id`.
  - Chuyển Import kho VPP sang `multipart/form-data` (fix lỗi 413), giới hạn `MAX_IMPORT_ROWS = 5000`, dùng `inspectStock` tránh xóa tồn thành `null`, lưu `actorId`/`actorName`.
  - Khóa atomic (`SELECT ... FOR UPDATE` + `updateMany` `gte`) cho giao dịch kho thủ công, cập nhật item & import; bọc `$transaction` + xử lý `P2002` cho `createStationeryItem`.
  - Chốt `applyMailSafety` trên nhánh Power Automate fallback của `lib/mailer.ts` (chỉ áp dụng cho `STATIONERY_REQUEST`, không đổi hành vi 3 module Go-live) và bỏ broadcast spam email khi tạo đơn.
- **Kiểm chứng:** `tsc --noEmit` PASS (0 lỗi) cho cả `packages/api` và `packages/web`; `code-reviewer` PASS toàn bộ 4 tiêu chí.
- **Files Modified:**
  - `packages/api/src/routes/stationery.ts`
  - `packages/api/src/services/stationery.service.ts`
  - `packages/api/src/lib/mailer.ts`
  - `packages/web/src/app/(portal)/stationery/page.tsx`
  - `packages/web/src/app/(portal)/stationery/items/page.tsx`
  - `gemini.md`
  - `Plan/GEMINI.md`

---

### ✅ Fix resolver mã VJ và đồng bộ nhận diện hãng Portal ↔ PDF ↔ Email (03/12/2026)
- **Nguyên nhân:** key `VJ` bị thiếu trong cả hai bảng `AIRLINES_IATA`; vì vậy `VN807` resolve được còn `VJ152` trả `null`. Portal gọi resolver mới qua `airlineInfo` tại `packages/web/src/app/(portal)/business-trip/[id]/page.tsx:2391`, không còn lỗi do badge condition.
- **Đã xử lý:** bổ sung `PRIORITY_AIRLINES` ở cả `packages/web/src/lib/airlines-iata.ts` và `packages/api/src/lib/airlines-iata.ts`, trong đó `VJ` luôn là `VietJet Air`; đồng thời ưu tiên các mã Việt Nam và nhóm hãng quốc tế quan trọng để không bị dữ liệu cũ ghi đè.
- **Chuẩn hóa parser:** loại bỏ whitespace, zero-width characters và dấu `-` trước khi uppercase/parse; các dạng `VJ152`, `VJ 152`, ` VJ152 ` và `VJ-152` đều dùng cùng kết quả `VJ · VietJet Air`.
- **Đồng bộ ba đầu:** Web detail/boarding/modal dùng Web resolver; PDF dùng `formatTicketDataForDisplay`; Email dùng API `formatTicketDataForDisplay`, cả hai formatter API/Web đều lấy resolver ưu tiên mới.
- **Kiểm tra tĩnh:** key `VJ` đã có ở hai file resolver; badge gọi `resolveAirlineFromFlightCode(displayFlightCode)` tại dòng 2391. Không chạy E2E.
- **TypeScript/runtime:** chưa thể chạy `tsx`/`tsc --noEmit` trong phiên do môi trường chặn Bash/command execution; cần chạy lại hai lệnh tại `packages/api` và `packages/web` khi quyền thực thi được bật.
- **Files Modified:**
  - `packages/web/src/lib/airlines-iata.ts`
  - `packages/api/src/lib/airlines-iata.ts`
  - `Plan/GEMINI.md`

---


- **Identity Portal ↔ PDF ↔ Email:** gộp trường hợp CCCD và Passport giống nhau hoặc chỉ có một giá trị thành `CCCD / Passport`; trường hợp khác nhau hiển thị đồng thời hai nhãn. Hạn giấy tờ `(HSD: DD/MM/YYYY)` chỉ xuất hiện một lần; giá trị rỗng không tạo nhãn rỗng.
- **Bảo vệ dữ liệu hiển thị:** Portal và PDF che số giấy tờ theo dạng `••••` + 4 ký tự cuối, đồng bộ với Email.
- **Hãng bay:** bổ sung resolver IATA toàn cục tại `packages/web/src/lib/airlines-iata.ts` và `packages/api/src/lib/airlines-iata.ts`; parser chấp nhận mã như `VN651`, `vn 651`, `0V-8059`, `7C2204`, mã chuyến có hậu tố chữ cái, và từ chối chuỗi sai định dạng.
- **Đồng bộ hiển thị:** Portal/detail, boarding pass, modal Hành chính, PDF và Email đều sử dụng `airlineName` từ resolver; PDF/Email dùng dạng gọn `Mã chuyến (Tên hãng)` khi nhận diện được.
- **Modal Hành chính:** hiển thị preview hãng bay ngay dưới ô `Số hiệu chuyến` mà không thay đổi payload hoặc schema DB.
- **Dataset hiện tại:** 129 mã IATA trong mỗi bản Web/API (hai file được giữ đồng bộ); chưa tuyên bố là bộ 600+ toàn cầu vì chưa có dataset 600+ trong repository.
- **Giới hạn kiểm tra:** không chạy E2E; `tsc --noEmit` chưa thể chạy do môi trường chặn Bash/command execution trong phiên này.
- **Files Modified:**
  - `packages/web/src/app/(portal)/business-trip/[id]/page.tsx`
  - `packages/web/src/components/business-trip/BusinessTripBoardingPassLegs.tsx`
  - `packages/web/src/components/business-trip/BusinessTripFulfillModal.tsx`
  - `packages/web/src/components/business-trip/BusinessTripPdfModal.tsx`
  - `packages/web/src/lib/business-trip-flight-ui.ts`
  - `packages/web/src/lib/airlines-iata.ts`
  - `packages/api/src/lib/business-trip-flight.ts`
  - `packages/api/src/lib/airlines-iata.ts`
  - `packages/api/src/workers/business-trip-email.helper.ts`
  - `Plan/GEMINI.md`

---

### ✅ Fix phân quyền hiển thị nút `Yêu cầu đổi lịch` / `Yêu cầu hủy chuyến` (03/12/2026)
- **Nguyên nhân:** Menu thao tác trên trang chi tiết chỉ kiểm tra đơn đã được duyệt (`isApproved`), nhưng không kiểm tra user hiện tại có phải Chủ đơn hay không; vì vậy HC, cấp duyệt hoặc hành khách đi cùng có thể nhìn thấy hai nút yêu cầu thay đổi/hủy.
- **Đã xử lý:** Bổ sung điều kiện `isOwner` vào khối render tại `packages/web/src/app/(portal)/business-trip/[id]/page.tsx`. Hai nút hiện chỉ hiển thị khi user là Chủ đơn/Người tạo đơn và đơn đang ở `WAITING_FOR_ADMINISTRATIVE` hoặc `CONFIRMED`.
- **Backend giữ nguyên:** Các guard tại `packages/api/src/services/business-trip.service.ts` tiếp tục chặn độc lập mọi API gửi yêu cầu từ người không phải Chủ đơn/Người tạo đơn (ngoại lệ Admin), chống gửi trùng và kiểm tra trạng thái nguồn.
- **Kiểm tra:** Đã đối chiếu logic tĩnh; chưa chạy `tsc --noEmit` trong bước này.
- **Files Modified:**
  - `packages/web/src/app/(portal)/business-trip/[id]/page.tsx`
  - `Plan/GEMINI.md`

---

### ✅ Hoàn tất fix 3 bug luồng `CANCEL_REQUESTED` / `RESCHEDULE_REQUESTED` (03/12/2026)
- **Bug 1 — Quyền hiển thị nút gửi yêu cầu:** đã bổ sung `isOwner` vào điều kiện render; HC, cấp duyệt và hành khách đi cùng không còn thấy `Yêu cầu đổi lịch` / `Yêu cầu hủy chuyến`.
- **Bug 2 — Quyền xử lý yêu cầu:**
  - Frontend chỉ hiển thị `cancel-reschedule-action-box` cho nhóm Hành chính/quản trị không phải Chủ đơn; Manager/Cấp duyệt của đoàn không còn thấy nút duyệt/từ chối.
  - Backend loại bỏ fallback quyền theo `lineManagerEmail`/`deptHeadEmail` trong `assertCancelOrRescheduleApprover`; chỉ role/email Hành chính/quản trị được xử lý, vẫn chặn Chủ đơn tự duyệt trên Production và vẫn giữ cơ chế self-approval dành cho Dev/Test hiện có.
- **Bug 3 — Nhãn PDF:** bổ sung mapping tiếng Việt cho `CANCEL_REQUESTED` (`Chờ duyệt hủy chuyến`), `RESCHEDULE_REQUESTED` (`Chờ duyệt đổi lịch`), `CANCELLED` (`Đã hủy chuyến`) và chuẩn hóa các nhãn trạng thái liên quan, không còn xuất raw enum tiếng Anh trong các trạng thái đã hỗ trợ.
- **Đồng bộ Email & BullMQ:**
  - Giữ nguyên payload BullMQ `bt-cancel-requested` / `bt-reschedule-requested` với `tripId`, `changeId`, `reason`, actor và chu kỳ chống trùng; worker vẫn map đúng `CANCEL_REQUESTED` / `RESCHEDULE_REQUESTED`.
  - Email yêu cầu mới gửi người nhận chính là Hành chính theo vùng (`adminEmail`), không còn gửi trực tiếp cho Manager/Cấp duyệt sau khi quyền xử lý đã siết HC-only; Chủ đơn, người gửi và đoàn vẫn nhận CC.
  - Nội dung Email đã đổi từ “Cấp Quản lý & Bộ phận Hành chính” thành “Bộ phận Hành chính”, hiển thị đúng trạng thái tiếng Việt và lý do/đề xuất lịch mới.
  - Email kết quả duyệt/từ chối vẫn gửi cho Chủ đơn và đoàn, CC Hành chính/người xử lý; payload `bt-cancel-approved`, `bt-cancel-rejected`, `bt-reschedule-approved`, `bt-reschedule-rejected` giữ nguyên lý do, ghi chú, người xử lý và chi phí phát sinh.
- **Kiểm tra:** đã kiểm tra diff logic Email/PDF/FE/BE; chưa chạy build/`tsc --noEmit`.
- **Files Modified:**
  - `packages/web/src/app/(portal)/business-trip/[id]/page.tsx`
  - `packages/api/src/services/business-trip.service.ts`
  - `packages/web/src/components/business-trip/BusinessTripPdfModal.tsx`
  - `Plan/GEMINI.md`

---

### ✅ Phủ 100% tọa độ & múi giờ cho danh mục sân bay `businesstrip` (30/11/2026)
- **Phạm vi:** chỉ `packages/web/src/lib/business-trip-locations.ts` (không sửa `packages/api`, không đụng DB, không chạy E2E).
- **Gộp 1 nguồn sự thật:** `AIRPORT_GEO: Record<AirportIata, AirportGeo>` là nơi duy nhất khai báo `lat`, `lng`, `timeZone`; `BT_AIRPORTS` được sinh từ `AIRPORT_SEEDS` (mỗi seed bắt buộc `iata: AirportIata`) + `AIRPORT_GEO`.
- **Ràng buộc compile-time:** thêm sân bay mới mà quên khai báo `AirportIata`/`AIRPORT_GEO` → `tsc --noEmit` báo lỗi ngay (không còn `.map(... ?? {})` âm thầm bỏ qua tọa độ thiếu).
- **Interface:** `Airport` có `lat`, `lng`, `timeZone` **bắt buộc**; alias `AirportLocation` (geo optional) giữ tương thích cho dropdown 570 sân bay tải lazy từ `world-airports.json` (dataset này vốn không có tọa độ).
- **Bổ sung `KBP`** (`Sân bay Quốc tế Boryspil (KBP) - Kyiv, Ukraina`, `Europe/Kyiv`) vào danh mục để tuyến `SGN → KBP` có ước tính.
- **Trích mã IATA:** helper `extractIataCode` ưu tiên `(XXX)` trong ngoặc → mã đứng riêng → token in hoa; `findAirport` và `formatAirportDisplay` dùng chung helper này nên chuỗi kiểu `Sân bay Quốc tế Boryspil (KBP) - Kyiv, Ukraina` khớp chính xác.
- **Kết quả kiểm tra tĩnh:** 59 sân bay trong danh mục, 59 entry `AIRPORT_GEO`, **0 sân bay thiếu tọa độ/múi giờ**; tập mã IATA hai bên trùng khớp hoàn toàn.
- **Mở rộng cho ~570 sân bay quốc tế (dropdown lazy-load):**
  - `packages/web/scripts/fetch-world-airport-geo.mjs` — tải OpenFlights `airports.dat`, tra theo mã IATA, ghi `src/data/world-airport-geo.json` (map `iata → {lat,lng,timeZone}`) và cập nhật tại chỗ `world-airports.json`. Script **không bịa dữ liệu**: sân bay không tra được sẽ bị liệt kê; `--strict` / `STRICT_AIRPORT_GEO=1` sẽ fail nếu chưa phủ 100%.
  - `gen-world-airports.mjs` giữ lại tọa độ đã sinh khi chạy lại (không ghi đè mất geo) và hỗ trợ khai báo trực tiếp 3 cột `lat, lng, timeZone` trong `RAW`.
  - `getWorldAirports()` gắn geo vào từng sân bay; `findAirport` tra thêm chỉ mục geo nên `estimateFlightSchedule` hoạt động với mọi mã đã có tọa độ (kể cả `CNX`, `KBP`, `PEN`...).
  - **Trạng thái dữ liệu:** file `world-airport-geo.json` hiện là placeholder `{}` vì môi trường phiên này chặn tải mạng; chạy `node packages/web/scripts/fetch-world-airport-geo.mjs` trên máy có internet để phủ đủ 570 mã.
- **Tuyến mẫu (khởi hành 08:00 ngày 30/11, giờ VN):** `SGN → KBP` ≈ 8.080 km → `10 giờ 00 phút`, đến `18:00` (13:00 giờ Kyiv); `SGN → SIN` ≈ 1.090 km → `1 giờ 55 phút`, đến `09:55` (10:55 giờ Singapore); `SGN → MEL` ≈ 6.700 km → `8 giờ 25 phút`, đến `16:25` (20:25 giờ Melbourne).
- **Kiểm tra `tsc`:** chưa chạy được trong phiên này (môi trường chặn `npx`/`node -e`); đã đối chiếu bằng grep/sed. Cần chạy `npx --prefix packages/web tsc --noEmit` để chốt.
- **Files Modified:**
  - `packages/web/src/lib/business-trip-locations.ts`
  - `Plan/GEMINI.md`

---

### 🟢 IN-PROGRESS — Hiển thị khóa khối Hành chính trong giai đoạn duyệt (30/11/2026)
- **Phạm vi:** Chỉ Frontend tại `packages/web/src/app/(portal)/business-trip/[id]/page.tsx`; không sửa Backend/DB và không chạy E2E.
- **Hai điều kiện quyền riêng biệt:**
  - `canSeeHcInputs`: hiển thị các trường vé/lưu trú khi đang `WAITING_FOR_APPROVAL` hoặc `WAITING_FOR_ADMINISTRATIVE`, hoặc khi đã có dữ liệu HC; HC/Admin cũng nhìn thấy để theo dõi dữ liệu.
  - `canEditHcInputs`: chỉ `true` khi user thuộc nhóm Hành chính/Admin, đơn ở `WAITING_FOR_ADMINISTRATIVE` và chưa hoàn tất.
- **UI:** Giữ hiển thị `Giá vé`, ghi chú vé, `Đổi thông tin vé`, `Tải vé lên`, cùng 3 trường lưu trú và nút `Sửa`/`Lưu`; khóa bằng `disabled`, `disabled:opacity-60 disabled:cursor-not-allowed` và tooltip `🔒 Mở nhập khi tới bước Hành chính` khi chưa được nhập. Đồng thời thay `canAdminUpload` (chỉ theo trạng thái) bằng `canEditHcInputs` cho `Tải vé` từng chặng, `Tải vé / Chứng từ chung`, nút xóa đính kèm và nút `Hoàn tất xuất vé`.
- **Tương thích Dark/Light Mode:** dùng màu và trạng thái disabled riêng cho cả hai giao diện; Backend guard `WAITING_FOR_ADMINISTRATIVE` được giữ nguyên.
- **Kiểm tra:** Chưa thể chạy `npx --prefix packages/web tsc --noEmit` do môi trường hiện tại chặn thực thi Bash/command; cần chạy lại trước khi đánh dấu DONE.
- **Files Modified:**
  - `packages/web/src/app/(portal)/business-trip/[id]/page.tsx`
  - `Plan/GEMINI.md`

---

### 🟢 IN-PROGRESS — Chặn thời gian quá khứ & ước tính lịch bay (30/11/2026)
- Đã triển khai trong phạm vi `businesstrip`, không sửa schema DB/migrate và không thay đổi thao tác riêng của Hành chính.
- **Frontend:** thêm `min` và validate thời điểm khởi hành/ngày nhận phòng theo `Asia/Ho_Chi_Minh`; hiển thị ước tính thời lượng và giờ đến trên form tạo/sửa và trang chi tiết.
- **Helper sân bay:** bổ sung tọa độ/múi giờ cho các sân bay phổ biến và `estimateFlightSchedule` dùng Haversine, vận tốc theo cự ly và thời gian lăn bánh.
- **Backend:** bổ sung validation create/update/resubmit cho giờ bay tương lai (dung sai 2 phút), ngày nhận phòng từ hôm nay và checkout không trước check-in.
- **Ví dụ theo công thức Haversine:** `SGN → HAN` khoảng 1.160 km, khoảng `1 giờ 55 phút`; `SGN → SIN` khoảng 1.090 km, khoảng `1 giờ 55 phút`; `SGN → MEL` khoảng 6.720 km, khoảng `8 giờ 25 phút` (đã cộng thời gian lăn bánh và làm tròn 5 phút).
- **Files Modified:**
  - `packages/web/src/lib/business-trip-locations.ts`
  - `packages/web/src/app/(portal)/business-trip/new/page.tsx`
  - `packages/web/src/app/(portal)/business-trip/[id]/page.tsx`
  - `packages/api/src/validations/business-trip.validation.ts`
  - `Plan/GEMINI.md`

---

## 🟢 DONE (Đã hoàn thành)

### ✅ Stationery Giai đoạn 1: chuẩn hóa map CSV, seed tồn đầu kỳ, includeHidden cho trang quản lý (10/12/2026)
- **Hàm dùng chung `packages/api/src/lib/stationery-csv.ts`:** `parseCSV`, `parseStationeryCsv` (bỏ BOM, key theo header), `parseVnPrice`, `parseStock`, `normalizeUnit`, `mapCsvRowToItem`. Dùng cho cả `seed-stationery.ts`, `ensureStationerySeeded` và Import Excel (`importStationeryItemsFromBuffer`).
  - Fix bug `isAvailable` (`!csvHidden` luôn true): `hidden = Hidden=true || Item_Type=NYP`; `isAvailable = !hidden && Status ∈ {available, true, 1, có, bật, active, yes, khả dụng}`; Status trống → `!hidden`.
  - Chuẩn hóa `.normalize("NFC")` + gom khoảng trắng cho mọi trường text; chuẩn hóa ĐVT (cái→Cái, Quyễn→Quyển, reams/rim→Ream...).
  - Import Excel nay ghi cả `hidden` và `itemType` theo file (file không có cột `Item_Type` → `VPP`, không có `Hidden` → hiện).
- **Seed tồn đầu kỳ:** món mới có `totalAvailable > 0` được tạo kèm giao dịch `IN` lý do `"Tồn đầu kỳ"` trong cùng `$transaction` (seed, auto-seed và import).
- **includeHidden:** `GET /api/stationery/items?includeHidden=true` chỉ có hiệu lực khi `canManageStationery(req.user)`; trả thêm `hiddenCount`. Trang `/stationery/items` có nút "Hiện món ẩn", badge `Ẩn`/`NYP`, nút ẩn/hiện từng món (`PATCH /items/:id { hidden }`).
- **Quy ước tồn kho `NULL` (Dev):** `NULL` = không quản lý tồn → cho đăng ký, không trừ kho; chỉ kiểm tra/trừ kho với món có số tồn cụ thể (`>= 0`).
- **Files Modified:**
  - `packages/api/src/lib/stationery-csv.ts` (mới)
  - `packages/api/prisma/seed-stationery.ts`
  - `packages/api/src/services/stationery.service.ts`
  - `packages/api/src/routes/stationery.ts`
  - `packages/web/src/app/(portal)/stationery/items/page.tsx`
  - `Plan/GEMINI.md`

### ✅ Nạp dữ liệu danh mục VPP từ `docs/SM_Warehouse_New.csv` vào DB Dev & fix UTF-8 BOM (10/12/2026)
- **Fix UTF-8 BOM:** Loại bỏ ký tự `\uFEFF` đầu file trước khi parse CSV trong `packages/api/prisma/seed-stationery.ts` và `packages/api/src/services/stationery.service.ts` để cột `"Title"` map đúng sang `category` (không rơi về mặc định `"VĂN PHÒNG PHẨM"`).
- **Nạp DB Dev (`127.0.0.1:5435/ems_db`):** Đã kiểm tra `prisma migrate status` (107 migrations up to date) và chạy `pnpm --dir packages/api db:seed-stationery` → **577 created, 0 updated, 0 lỗi**.
- **Files Modified:**
  - `packages/api/prisma/seed-stationery.ts`
  - `packages/api/src/services/stationery.service.ts`
  - `Plan/GEMINI.md`

---

### ✅ Fix bảo mật, toàn vẹn dữ liệu/tồn kho, CSV seed và cảnh báo ảnh hưởng chéo cho module Stationery (10/12/2026)
- **Phạm vi:** Chỉ sửa lỗi bảo mật, toàn vẹn dữ liệu, seed CSV, validation và ảnh hưởng chéo (chưa thêm tính năng mới theo yêu cầu). Không đụng logic của `BusinessTrip`, `RoomBooking`, `Uniform`.
- **Bảo mật phê duyệt & cô lập supervisor (`packages/api/src/services/stationery.service.ts`):**
  - Chặn tự duyệt / tự từ chối (`request.requesterId === actorId` → 403).
  - Loại bỏ điều kiện hở `|| !request.approverId` trong `approveStationeryRequest` và `rejectStationeryRequest`.
  - Chuyển import từ `../lib/employee-supervisor` sang `../lib/stationery-supervisor` để cô lập khỏi helper dùng chung.
- **Toàn vẹn dữ liệu, `$transaction` & chống âm kho (`packages/api/src/services/stationery.service.ts`):**
  - `createStationeryRequest`: gộp dòng trùng `itemId`, kiểm tra `!hidden && isAvailable && itemType !== "NYP"`, kiểm tra tồn kho đủ (`totalAvailable >= qty`), sinh `requestCode` theo `maxSeq + 1` kèm retry khi đụng unique `P2002`.
  - `approveStationeryRequest` & `rejectStationeryRequest`: bọc `prisma.$transaction`, dùng `updateMany` điều kiện `status: "PENDING_APPROVAL"` chống double-approve/race condition; trừ kho nguyên tử bằng `where: { id, totalAvailable: { gte: qty } }` và rollback toàn bộ nếu thiếu tồn kho.
  - `createStationeryStockTransactionsMulti`: chặn xuất kho (`OUT`) vượt tồn kho thay vì cắt `Math.max(0, ...)`.
  - `updateStationeryItem`: bọc `$transaction` và tự động ghi `StationeryTransaction` loại `ADJUST` khi sửa trực tiếp `totalAvailable`.
- **Dữ liệu CSV Seed PowerApps (`packages/api/prisma/seed-stationery.ts`, `packages/api/src/services/stationery.service.ts`):**
  - Giữ đúng cột `Hidden` và ẩn toàn bộ mục `Item_Type === "NYP"` (`hidden: csvHidden || isNyp`, `isAvailable: !isHidden && ...`) thay vì hardcode `hidden: false`.
  - Lọc bổ sung `itemType: { not: "NYP" }` trong `listStationeryItems`.
- **Zod Validation (`packages/api/src/routes/stationery.ts`):**
  - Thêm Zod schemas kiểm tra đầu vào cho `POST /items`, `PATCH /items/:id`, `POST /transactions`, `POST /requests`, `POST /requests/:id/reject` và truyền `actor` vào `updateStationeryItem`.
- **Upload đính kèm (`packages/web/src/app/(portal)/stationery/page.tsx`):**
  - Bỏ fallback lưu URL giả `/uploads/<filename>` / `#` khi upload lỗi; hiển thị toast lỗi thật từ API.
- **Cảnh báo ảnh hưởng chéo P0 (`packages/web/src/components/layout/Sidebar.tsx`):**
  - Dùng chung `ALL_PORTAL_ROLES` (gồm `ROOM_APPROVER`, `APPROVER`) cho các mục cổng chung (`/dashboard`, `/it`, `/booking`, `/business-trip`, `/uniform/hub`, `/approvals/pending`, `/documents`, `/catalog`, `/settings`) để tài khoản có role `APPROVER`/`ROOM_APPROVER` không bị ẩn menu của `BusinessTrip`, `RoomBooking`, `Uniform`.
- **Kiểm tra:** `npx tsc --noEmit` trong `packages/api` PASS (`API_TSC=0`) và `packages/web` PASS (`WEB_TSC=0`).
- **Files Modified:**
  - `packages/api/src/services/stationery.service.ts`
  - `packages/api/src/routes/stationery.ts`
  - `packages/api/prisma/seed-stationery.ts`
  - `packages/web/src/app/(portal)/stationery/page.tsx`
  - `packages/web/src/components/layout/Sidebar.tsx`
  - `Plan/GEMINI.md`

---

### ✅ Xử lý merge conflict khi pull `origin/main` vào nhánh `thanhdnd` (10/12/2026)
- **Gộp `packages/api/prisma/schema.prisma`:** Giữ đầy đủ cả 2 model mới từ `main` (`UniformCancelRequest`, `UniformCampaignSpecial`) và model mới từ `thanhdnd` (`UserPermission`), xóa sạch conflict markers, chạy `pnpm --dir packages/api exec prisma validate` PASS.
- **Đồng bộ `pnpm-lock.yaml`:** Chạy `git checkout --theirs pnpm-lock.yaml` và `pnpm install` tại thư mục gốc thành công (+12 packages).
- **Đồng bộ Prisma Client:** Chạy `pnpm --dir packages/api exec prisma generate` PASS (Prisma Client v5.22.0).
- **Files Modified:**
  - `packages/api/prisma/schema.prisma`
  - `pnpm-lock.yaml`
  - `Plan/GEMINI.md`

---

### ✅ Đảo phân cấp hiển thị Chặng bay — Mã IATA làm điểm nhấn lớn, Giờ bay gọn hơn (Trang chi tiết & PDF A4) (07/12/2026)
- **Phạm vi:** Chỉ sửa UI/JSX/Tailwind phần **thân lộ trình 3 cột** (Nơi đi — Đường bay — Nơi đến) trong `packages/web/src/app/(portal)/business-trip/[id]/page.tsx` (dòng 2681–2786) và `packages/web/src/components/business-trip/BusinessTripPdfModal.tsx` (dòng 1233–1325); giữ nguyên Header chặng bay, cuống vé bên dưới, logic tính giờ/múi giờ/`+1 ngày`, không sửa BE/DB và không chạy E2E.
- **Thay đổi phân cấp:**
  - **Trang chi tiết (`[id]/page.tsx`):** Hàng 1 hiển thị mã IATA lớn trực tiếp (`text-2xl sm:text-[26px] font-extrabold tracking-tight leading-none font-mono text-[#003366] dark:text-slate-100`, bỏ pill nhỏ); Hàng 2 là giờ bay nhỏ gọn (`text-sm sm:text-[15px] font-bold tabular-nums text-slate-800 dark:text-slate-200`) kèm `· DD/MM/YYYY` (`text-xs text-slate-500 dark:text-slate-400`) và badge `+N ngày` (`amber`); Hàng 3 tên sân bay/thành phố (`text-xs text-slate-500 dark:text-slate-400`); Hàng 4 giờ địa phương (`text-[11px] font-medium text-teal-700 dark:text-teal-400`). Căn `items-start` thẳng trục `IATA ──── ✈ ──── IATA` cùng thời lượng (`text-teal-700 dark:text-teal-400`) và số hiệu chuyến bay (`text-slate-600 dark:text-slate-300`).
  - **Xuất PDF A4 (`BusinessTripPdfModal.tsx`):** Đồng bộ cùng phân cấp tỷ lệ khổ in A4 nền trắng — Hàng 1 mã IATA `text-lg font-extrabold font-mono text-[#003366]`, Hàng 2 giờ bay `text-xs font-bold text-slate-800` + `· ngày` (`text-[11px] text-slate-500`) + badge `+N ngày`, Hàng 3 tên sân bay (`text-[10px] text-slate-500`) & giờ địa phương (`text-[10px] font-medium text-teal-700`).
- **Kiểm tra:** `tsc --noEmit` trong `packages/web` PASS (exit code 0).
- **Files Modified:**
  - `packages/web/src/app/(portal)/business-trip/[id]/page.tsx`
  - `packages/web/src/components/business-trip/BusinessTripPdfModal.tsx`
  - `Plan/GEMINI.md`

---

### ✅ Đồng bộ UI Header toàn bộ 8 section card trong `[id]/page.tsx` theo chuẩn "Tiến trình duyệt 3 cấp & Hành chính" (07/12/2026)
- **Phạm vi:** Chỉ chỉnh sửa UI/JSX/Tailwind phần viền nhấn trên cùng & Header của 8 section card trong `packages/web/src/app/(portal)/business-trip/[id]/page.tsx`; giữ nguyên card Tổng quan phía trên, giữ nguyên khối tham chiếu `Tiến trình duyệt 3 cấp & Hành chính` (dòng 4233), không sửa logic nghiệp vụ/API/DB và không chạy E2E.
- **Quy chuẩn đồng bộ (Light Mode & Dark Mode, Tailwind v3.4):**
  - Card ngoài: `bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 border-t-[3px] border-t-[#003366] dark:border-t-sky-500/80 shadow-sm overflow-hidden`.
  - Thanh Header: `bg-gradient-to-r from-[#003366]/[0.06] via-slate-50/90 to-blue-50/40 border-b border-slate-200/90 dark:from-sky-500/[0.12] dark:via-slate-900 dark:to-slate-900 dark:border-slate-800`.
  - Ô Icon vuông `w-8 h-8 rounded-lg` (`bg-[#003366] text-white shadow-sm dark:bg-sky-500/[0.15] dark:text-sky-300 dark:border dark:border-sky-500/30`), tiêu đề Title Case (`text-sm font-bold tracking-tight text-[#003366] dark:text-slate-100`), badge đếm pill chuẩn (`bg-white text-[#003366] border border-[#003366]/25 shadow-sm dark:bg-sky-500/[0.15] dark:text-sky-300 dark:border-sky-500/35`).
- **8 section card đã đồng bộ (`packages/web/src/app/(portal)/business-trip/[id]/page.tsx`):**
  1. `Lịch trình di chuyển & Hành khách` (icon `Plane`, badge `N chặng`) — dòng 2539
  2. `Tệp đính kèm vé máy bay & Chứng từ (Hành chính)` (icon `Paperclip`, badge `N tệp`, mô tả ngắn) — dòng 3355
  3. `Bảng hành khách tổng hợp` (icon `Users`, badge `N hành khách`) — dòng 3519
  4. `Nhu cầu lưu trú` (icon `Building2`, badge `N điểm`) — dòng 3633
  5. `Điều xe công tác (Lịch sử)` (icon `Car`, badge `N yêu cầu`) — dòng 3956
  6. `Nhật ký phê duyệt & Xử lý đơn (Audit Trail)` (icon `Clock`, badge `N bản ghi`) — dòng 4011
  7. `Thông tin đã chỉnh sửa` (icon `RefreshCw`, sidebar) — dòng 4438
  8. `Xuất phiếu công tác PDF` (icon `FileText`, giữ link `Trang Track`, sidebar) — dòng 4458
- **Kiểm tra:** `tsc --noEmit` trong `packages/web` PASS (exit code 0).
- **Files Modified:**
  - `packages/web/src/app/(portal)/business-trip/[id]/page.tsx`
  - `Plan/GEMINI.md`

---

### ✅ Chuyển nút "Hoàn tất xuất vé (Hành chính)" cột phải sang kiểu Solid Teal đồng bộ (07/12/2026)
- **Phạm vi:** Chỉ chỉnh duy nhất class của nút `Hoàn tất xuất vé (Hành chính)` dưới bước 4 tại `packages/web/src/app/(portal)/business-trip/[id]/page.tsx:4344`; không sửa logic/API và không chạy E2E.
- **Thay đổi:** Đổi từ kiểu Soft/Outline sang Solid Primary (`bg-teal-700 hover:bg-teal-800 active:bg-teal-900 text-white shadow-sm border border-transparent dark:bg-teal-600 dark:hover:bg-teal-500 dark:active:bg-teal-700 dark:text-white disabled:opacity-50 disabled:cursor-not-allowed`), giữ nguyên `w-full h-9 rounded-lg text-xs font-semibold` và icon `CheckCircle2`.
- **Kiểm tra:** `tsc --noEmit` trong `packages/web` PASS (exit code 0).
- **Files Modified:**
  - `packages/web/src/app/(portal)/business-trip/[id]/page.tsx`
  - `Plan/GEMINI.md`

---

### ✅ Chuyển toàn bộ hệ màu xanh lá (`emerald-*`) module `business-trip` sang bộ token `teal` trầm chuẩn EMS (07/12/2026)
- **Phạm vi:** Rà soát và chuyển đổi đồng bộ 100% class màu `emerald-*` sang 3 cấp token `teal` trầm (Light Mode & Dark Mode, cú pháp Tailwind v3.4) trên toàn bộ 9 file UI của module `business-trip`; giữ nguyên `BusinessTripPdfModal.tsx`, không thay đổi logic nghiệp vụ, phân quyền, API, DB và không chạy E2E.
- **Bộ 3 cấp token `teal` trầm chuẩn EMS đã áp dụng:**
  1. **Solid Primary:** `bg-teal-700 hover:bg-teal-800 active:bg-teal-900 text-white shadow-sm dark:bg-teal-600 dark:hover:bg-teal-500 dark:active:bg-teal-700 dark:text-white disabled:opacity-50 disabled:cursor-not-allowed`.
  2. **Soft / Outline Secondary:** `bg-teal-50/80 hover:bg-teal-100/80 text-teal-800 border border-teal-700/25 dark:bg-teal-500/[0.12] dark:hover:bg-teal-500/20 dark:text-teal-300 dark:border-teal-400/30`.
  3. **Input đang sửa, Badge tiền, Khối `Tổng Kinh Phí`, Trạng thái `Đã duyệt` / `CONFIRMED` & Tiến trình duyệt:**
     - Input nhấn: `bg-teal-50/40 border border-teal-700/30 focus-within:border-teal-700 text-teal-900 dark:bg-teal-500/[0.08] dark:border-teal-400/30 dark:focus-within:border-teal-400 dark:text-teal-200`.
     - Badge tiền / thành công / khối `Tổng Kinh Phí` / banner chốt lưu trú: `bg-teal-50 text-teal-800 border border-teal-700/20 dark:bg-teal-500/[0.12] dark:text-teal-300 dark:border-teal-400/25` (số tiền nổi bật `text-teal-800 dark:text-teal-300`).
     - Node & đường nối dọc `Đã duyệt` cột Tiến trình duyệt: `bg-teal-700 text-white dark:bg-teal-500` và `bg-teal-600/35 dark:bg-teal-500/30`.
- **Tổng số dòng đã chuyển đổi (90 vị trí trên 9 file):** `[id]/page.tsx` (52), `track/[id]/page.tsx` (13), `BusinessTripAnalyticsDashboard.tsx` (7), `page.tsx` (4), `BusinessTripStatusBadge.tsx` (4), `BusinessTripChangesDiff.tsx` (4), `BusinessTripApprovalModal.tsx` (3), `new/page.tsx` (2), `AirportCityCombobox.tsx` (1).
- **Kiểm tra:** Quét toàn bộ 9 file xác nhận **0** vị trí còn sót `emerald-*`; `tsc --noEmit` trong `packages/web` PASS (exit code 0).
- **Files Modified:**
  - `packages/web/src/app/(portal)/business-trip/[id]/page.tsx`
  - `packages/web/src/app/(portal)/business-trip/page.tsx`
  - `packages/web/src/app/(portal)/business-trip/new/page.tsx`
  - `packages/web/src/app/(portal)/business-trip/track/[id]/page.tsx`
  - `packages/web/src/components/business-trip/BusinessTripApprovalModal.tsx`
  - `packages/web/src/components/business-trip/BusinessTripAnalyticsDashboard.tsx`
  - `packages/web/src/components/business-trip/BusinessTripStatusBadge.tsx`
  - `packages/web/src/components/business-trip/BusinessTripChangesDiff.tsx`
  - `packages/web/src/components/business-trip/AirportCityCombobox.tsx`
  - `Plan/GEMINI.md`

---

### ✅ Đồng bộ toàn bộ nút, badge & khung nhấn màu xanh lá module `business-trip` về 1 bộ token 3 cấp (07/12/2026)
- **Phạm vi:** Rà soát và đồng bộ 9 file UI thuộc `packages/web/src/app/(portal)/business-trip/` và `packages/web/src/components/business-trip/`; giữ nguyên nội dung tờ giấy A4 nền trắng trong `BusinessTripPdfModal.tsx`, không sửa logic nghiệp vụ, phân quyền, API hay DB, không chạy E2E.
- **Bộ 3 cấp token chuẩn (tương thích Tailwind v3.4 — dùng `/[0.12]`, `/[0.08]`, `shadow-sm`):**
  1. **Solid Primary:** `bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 text-white shadow-sm dark:bg-emerald-600 dark:hover:bg-emerald-500 dark:active:bg-emerald-700 dark:text-white disabled:opacity-50 disabled:cursor-not-allowed`, bo góc `rounded-lg`, chiều cao chuẩn `h-9` / `h-10`.
  2. **Soft / Outline Secondary:** `bg-emerald-50/80 hover:bg-emerald-100/80 text-emerald-700 border border-emerald-600/25 dark:bg-emerald-500/[0.12] dark:hover:bg-emerald-500/20 dark:text-emerald-300 dark:border-emerald-500/30`.
  3. **Input & Badge / Highlight:**
     - Input đang sửa: `bg-emerald-50/35 border border-emerald-600/30 focus-within:border-emerald-600 text-emerald-800 dark:bg-emerald-500/[0.08] dark:border-emerald-500/30 dark:focus-within:border-emerald-400 dark:text-emerald-200`.
     - Badge tiền / trạng thái thành công / khung nhấn: `bg-emerald-50 text-emerald-700 border border-emerald-600/20 dark:bg-emerald-500/[0.12] dark:text-emerald-300 dark:border-emerald-500/25`.
- **Các nhóm đã đồng bộ:**
  - `[id]/page.tsx`: Khối `Tổng Kinh Phí` & `Ghi chú Tổng Kinh Phí`, nút `Đã chép` PNR/mã bay, cụm `Giá vé` (input đang sửa, badge preview tiền, nút `Lưu`, badge đã lưu, nút `Sửa`), nút `Xem / Tải về`, nút `Hoàn tất xuất vé & Gửi Email`, cụm `Xác nhận lưu trú` (banner đã chốt, badge `Đã lưu`, ô `Chi phí phòng`, nút `Sửa`, nút `Lưu` thay `bg-[#0D9488]`), nút `Xác nhận đổi lịch`, badge `Đã duyệt` cột Tiến trình duyệt, nút `Hoàn tất xuất vé (Hành chính)` cột phải, và ô/badge `Giá vé` trong Modal Đổi thông tin vé.
  - Các trang & component khác: KPI icon `page.tsx`, sync badge `new/page.tsx`, khối vé điện tử & thanh `Duyệt & Xác nhận vé (HC)` ở `track/[id]/page.tsx`, nút `Phê duyệt` & `Xác nhận duyệt` ở `BusinessTripApprovalModal.tsx`, nút `Xuất file Excel đối soát` & KPI icon ở `BusinessTripAnalyticsDashboard.tsx`, trạng thái `CONFIRMED` ở `BusinessTripStatusBadge.tsx`, ô `Sau khi sửa (Mới)` ở `BusinessTripChangesDiff.tsx`, badge ở `AirportCityCombobox.tsx`.
- **Kiểm tra:** Đã quét toàn bộ module xác nhận không còn sót `green-*`, viền/nền xanh mint chói (`emerald-300/400` trên nền sáng) hay `bg-[#0D9488]` trên các nút xanh duyệt/lưu; `tsc --noEmit` tại `packages/web` PASS (exit code 0).
- **Files Modified:**
  - `packages/web/src/app/(portal)/business-trip/[id]/page.tsx`
  - `packages/web/src/app/(portal)/business-trip/page.tsx`
  - `packages/web/src/app/(portal)/business-trip/new/page.tsx`
  - `packages/web/src/app/(portal)/business-trip/track/[id]/page.tsx`
  - `packages/web/src/components/business-trip/BusinessTripApprovalModal.tsx`
  - `packages/web/src/components/business-trip/BusinessTripAnalyticsDashboard.tsx`
  - `packages/web/src/components/business-trip/BusinessTripStatusBadge.tsx`
  - `packages/web/src/components/business-trip/BusinessTripChangesDiff.tsx`
  - `packages/web/src/components/business-trip/AirportCityCombobox.tsx`
  - `Plan/GEMINI.md`

---

### ✅ Tạo điểm nhấn Header "Tiến trình duyệt 3 cấp & Hành chính" & badge Mã đơn `#BT-...` (07/12/2026)
- **Phạm vi:** Chỉ chỉnh duy nhất đoạn Header của card cột phải (`data-testid="three-level-approval-banner"`, dòng 4178–4194) trong `packages/web/src/app/(portal)/business-trip/[id]/page.tsx`; không sửa khung "Quy tắc phê duyệt Cấp 3", timeline/card từng cấp duyệt, nút bấm, logic hay BE/PDF/Email.
- **Thay đổi UI (Light & Dark Mode):**
  - Viền nhấn trên cùng của card (`border-t-[3px] border-t-[#003366] dark:border-t-sky-500/80`) cùng nền gradient thanh thoát (`bg-gradient-to-r from-[#003366]/[0.06] via-slate-50/90 to-blue-50/40 border-b border-slate-200/90` / `dark:from-sky-500/[0.12] dark:via-slate-900 dark:to-slate-900 dark:border-b-slate-800`).
  - Icon `ShieldCheck` trong ô vuông `w-8 h-8 rounded-lg` nhấn Navy EMS (`bg-[#003366] text-white shadow-sm`) ở Light Mode và Sky dịu (`dark:bg-sky-500/15 dark:text-sky-300 dark:border dark:border-sky-500/30`) ở Dark Mode.
  - Bỏ `truncate` trên tiêu đề `Tiến trình duyệt 3 cấp & Hành chính`, dùng `flex items-start justify-between gap-2.5` và `text-sm font-bold leading-snug tracking-tight text-[#003366] dark:text-slate-100` để hiển thị đầy đủ, không còn cắt chữ `Hà...`.
  - Nâng cấp badge mã đơn `#BT-...` sang pill xanh doanh nghiệp (`font-mono text-[11px] font-bold tracking-tight px-2.5 py-1 rounded-md shrink-0 whitespace-nowrap bg-white text-[#003366] border border-[#003366]/25 shadow-sm dark:bg-sky-500/15 dark:text-sky-300 dark:border-sky-500/35`).
- **Kiểm tra:** `tsc --noEmit` trong `packages/web` PASS (exit code 0). Không chạy E2E.
- **Files Modified:**
  - `packages/web/src/app/(portal)/business-trip/[id]/page.tsx`
  - `Plan/GEMINI.md`

---

### ✅ Bóc tách chi phí tự động (Vé máy bay · Khách sạn · Nhà công vụ) dưới "Tổng Kinh Phí" & đồng bộ Portal ↔ PDF ↔ Email (07/12/2026)
- **Phân loại enum lưu trú (`BtStayType`):** `HOTEL` (Khách sạn), `PUBLIC_HOUSE` (và alias tương thích `OFFICIAL_HOUSE`) (Nhà công vụ), fallback an toàn sang `Lưu trú khác (X điểm)` nếu phát sinh loại khác. Không sửa DB schema, giữ nguyên công thức tính `totalCost` và khối `Ghi chú Tổng Kinh Phí`.
- **Quy tắc hiển thị thống nhất 3 đầu:**
  - `Vé máy bay (N chặng)`: chỉ hiển thị khi `itineraries.length > 0`; tổng `> 0` hiển thị tiền tệ VNĐ (`tabular-nums`), bằng `0` hiển thị `Chưa nhập`.
  - `Khách sạn (M điểm)`: chỉ hiển thị khi `M > 0`; tổng `> 0` hiển thị VNĐ, bằng `0` hiển thị `Chưa nhập`.
  - `Nhà công vụ (K điểm)`: chỉ hiển thị khi `K > 0`; tổng `> 0` hiển thị VNĐ, bằng `0` hiển thị `0 ₫`.
  - `Lưu trú khác (X điểm)`: fallback khi có loại lưu trú khác.
- **Portal (`packages/web/src/app/(portal)/business-trip/[id]/page.tsx`):** Tinh chỉnh hộp `TỔNG KINH PHÍ` sang tông Emerald dịu mắt (`bg-emerald-50/45 border-emerald-200/90` / `dark:bg-emerald-500/8 dark:border-emerald-500/25`), hiển thị danh sách bóc tách 2 cột với icon Lucide (`Plane`, `Building2`, `Home`) ngay dưới tổng tiền, giữ nguyên khối `Ghi chú Tổng Kinh Phí` đồng bộ Light/Dark Mode.
- **Xuất PDF (`packages/web/src/components/business-trip/BusinessTripPdfModal.tsx`):** Bổ sung các dòng bóc tách gọn (`text-[10px] text-slate-600 tabular-nums`) ngay dưới tổng tiền trong ô `Tổng Kinh Phí (Vé & Lưu trú)` ở Mục 1, giữ nguyên `totalCostNote` bên dưới.
- **Template Email (`packages/api/src/workers/business-trip-email.helper.ts`):** Bổ sung dòng bóc tách bằng inline CSS tương thích Outlook/Gmail ngay dưới tổng tiền trong `renderTotalCostFooter`.
- **Kiểm tra:** `tsc --noEmit` PASS ở cả `packages/api` và `packages/web` (exit code 0). Không chạy E2E.
- **Files Modified:**
  - `packages/web/src/app/(portal)/business-trip/[id]/page.tsx`
  - `packages/web/src/components/business-trip/BusinessTripPdfModal.tsx`
  - `packages/api/src/workers/business-trip-email.helper.ts`
  - `Plan/GEMINI.md`

---

### ✅ Đồng bộ UI Dropdown `...`, Modal Đổi lịch / Hủy chuyến & Banner/Action Box HC xử lý sang chuẩn EMS (04/12/2026)
- **Phạm vi:** Chỉ chỉnh sửa UI/JSX/Tailwind trong `packages/web/src/app/(portal)/business-trip/[id]/page.tsx` và `packages/web/src/components/business-trip/BusinessTripChangeRequestModal.tsx`. Giữ nguyên 100% logic nghiệp vụ, phân quyền hiển thị, validation, payload API và đồng bộ PDF/Email; không sửa BE/DB, không chạy E2E.
- **Menu Dropdown `...` trên Header (`[id]/page.tsx`):** Thu gọn `w-56 rounded-xl p-1.5 shadow-lg` (`bg-white dark:bg-slate-900 border-slate-200/90 dark:border-slate-700/80`); đồng bộ các mục (`Đổi thông tin vé` sky, `Yêu cầu đổi lịch` amber, đường ngăn cách mảnh `border-slate-100 dark:border-slate-800`, `Yêu cầu hủy chuyến` & `Rút lại đơn` rose).
- **Modal "Yêu cầu đổi lịch" & "Yêu cầu hủy chuyến" (`BusinessTripChangeRequestModal.tsx`):**
  - Header thanh thoát (`bg-slate-50/95` / `dark:bg-slate-900`), bỏ nền navy đặc & chữ cyan cũ; icon `CalendarClock` (amber) / `Ban` (rose) trong ô vuông nhấn dịu + tiêu đề riêng theo từng loại + badge mã đơn `#code` xanh dương + dòng phụ tiêu đề đơn (`tripTitle`).
  - Thân modal gọn: tab chuyển loại yêu cầu tông `amber`/`rose` dịu, khung ghi chú quy trình (`amber`) hoặc cảnh báo hủy chuyến (`rose`), input/select/textarea đồng bộ `h-9 rounded-lg` chuẩn Light/Dark Mode.
  - Footer `h-9 rounded-lg`: nút `Đóng` outline + nút submit `Gửi yêu cầu đổi lịch` (`bg-amber-600`) / `Gửi yêu cầu hủy chuyến` (`bg-rose-600`).
- **Banner thông báo & Action Box HC duyệt Đổi lịch / Hủy chuyến (`[id]/page.tsx`):**
  - Banner `cancel-reschedule-alert-banner`: phân biệt tông `rose` (hủy chuyến) và `amber` (đổi lịch), bỏ `animate-pulse` và emoji `⚠️`/`🕒`, dùng Lucide `Ban`/`Clock` + `tabular-nums`.
  - Action Box `cancel-reschedule-action-box`: bỏ header nền `bg-red-600`/`bg-amber-600` đặc & `border-2`, chuyển sang header tinted dịu mắt, ô lý do `bg-slate-50/80 dark:bg-slate-800/50`, input `h-9 rounded-lg`, cụm nút `h-9 rounded-lg` (`Xác nhận hủy chuyến` rose, `Xác nhận đổi lịch` emerald, `Từ chối yêu cầu` outline slate) kèm icon Lucide `CheckCircle2`/`XCircle`.
- **Kiểm tra:** `tsc --noEmit` trong `packages/web` PASS (exit code 0).
- **Files Modified:**
  - `packages/web/src/app/(portal)/business-trip/[id]/page.tsx`
  - `packages/web/src/components/business-trip/BusinessTripChangeRequestModal.tsx`
  - `Plan/GEMINI.md`

---

### ✅ Đồng bộ 100% nút Xuất/Tải/In PDF về 1 nguồn `BusinessTripPdfModal` & fix lỗi raw ISO `2026-12-04T06:00:00.000Z` (04/12/2026)
- **Nguyên nhân:**
  1. Nút `Tải PDF A4` tại card "XUẤT PHIẾU CÔNG TÁC PDF" (`[id]/page.tsx`), nút tải PDF tại trang `track/[id]/page.tsx`, và nút `In` trong `BusinessTripPdfModal.tsx` đều gọi hàm `exportBusinessTripPdf(trip)` — mở popup `about:blank` dùng template HTML cũ tách biệt (thanh `#16315E`, nút `#10CFC9`, layout liệt kê cũ).
  2. `ticket.estimatedTime` được lưu dưới dạng chuỗi ISO (`2026-12-04T06:00:00.000Z`), nhưng `officialTime` dùng trực tiếp `ticket.estimatedTime || fmtDateTime(ticket.departureTime)` không format nên in ra chuỗi ISO thô; đồng thời `splitDateTimeForPdf` ưu tiên parse `departureTime` trước `estimatedTime` dạng ISO.
- **Đã xử lý (Single Source of Truth):**
  - **Xóa bỏ hoàn toàn** hàm HTML PDF trùng lặp `exportBusinessTripPdf` (~500 dòng) khỏi `BusinessTripPdfModal.tsx`.
  - **In trực tiếp từ DOM A4 đã render (`handlePrintSheet`):** Clone nguyên `sheetRef.current` cùng stylesheet ứng dụng vào hidden `<iframe>` (`color-scheme: light`, không gắn class `.dark`, có `@page { size: A4 portrait; margin: 10mm; }` và `.break-inside-avoid`) để bản xem trước, bản tải PDF và bản in giấy giống nhau 100%, không dính Dark Mode, không mở popup `about:blank`.
  - **Fix triệt để lỗi raw ISO:** Bổ sung `formatDisplayDateTimeForPdf` và sửa thứ tự ưu tiên trong `splitDateTimeForPdf` (parse `estimatedTime` cả dạng `HH:mm DD/MM/YYYY` lẫn ISO theo `Asia/Ho_Chi_Minh` → `HH:mm · DD/MM/YYYY`). Bổ sung thêm nhãn `CANCEL_REQUESTED`/`RESCHEDULE_REQUESTED` và footer xác thực chứng từ điện tử trên tờ A4.
  - **Đồng bộ các điểm gọi & tinh gọn UI card góc dưới phải (`[id]/page.tsx` & `track/[id]/page.tsx`):** Đổi `Tải PDF A4` và trang `track/[id]` sang mở `BusinessTripPdfModal`; tinh gọn card "XUẤT PHIẾU CÔNG TÁC PDF" đồng bộ Light/Dark Mode (link `Trang Track` màu `#003366` / `dark:text-sky-400`, nút `Tải PDF A4` `h-9 rounded-lg bg-[#003366]` / `dark:bg-sky-600/85`, bỏ icon màu cyan gắt).
- **Kiểm tra:** Không còn tham chiếu nào tới `exportBusinessTripPdf` trong `packages/web/src`; `tsc --noEmit` trong `packages/web` PASS (exit code 0).
- **Files Modified:**
  - `packages/web/src/components/business-trip/BusinessTripPdfModal.tsx`
  - `packages/web/src/app/(portal)/business-trip/[id]/page.tsx`
  - `packages/web/src/app/(portal)/business-trip/track/[id]/page.tsx`
  - `Plan/GEMINI.md`

---

### ✅ Tăng điểm nhấn thị giác khối "Giá vé" & phân cấp màu Modal "Cập nhật thông tin vé máy bay" (04/12/2026)
- **Phạm vi:** Chỉ sửa UI/JSX/Tailwind trong `packages/web/src/app/(portal)/business-trip/[id]/page.tsx`; giữ nguyên 100% logic nghiệp vụ, state, API, phân quyền `canEditHcInputs`. Không sửa BE/DB, không chạy E2E.
- **Khối `Giá vé` trên card từng chặng:**
  - Trạng thái đã khóa & đã có giá: khung nổi bật tông Emerald (`bg-emerald-50/75 border-emerald-200/90` / `dark:bg-emerald-500/10 dark:border-emerald-500/25`, `h-9 px-3 rounded-lg`), icon `Banknote` (`text-emerald-600 dark:text-emerald-400`), số tiền `text-sm font-bold tabular-nums text-emerald-700 dark:text-emerald-300`, nút `Sửa` đồng bộ viền emerald (`border-emerald-300/90 text-emerald-700` / `dark:border-emerald-500/30 dark:text-emerald-300`).
  - Trạng thái chưa có giá (`0 ₫`): viền & nền nhấn nhẹ tông Amber nhắc HC nhận diện nhanh chặng chưa nhập giá.
- **Modal "Cập nhật thông tin vé máy bay":**
  - Header: icon `Ticket` nhấn navy/sky (`bg-[#003366]/10` / `dark:bg-sky-500/15`), badge mã đơn `#code` viền xanh dương (`bg-blue-50 text-blue-700 border-blue-200/80` / `dark:bg-blue-500/10 dark:text-blue-300`).
  - Thanh tiêu đề từng chặng: hiển thị 2 badge IATA tông `teal` dịu (`SGN` → `CAN`) với icon `ArrowRight` ngay cạnh pill `CHẶNG N`.
  - Phân cấp 5 trường input với nhãn `text-xs font-semibold` + icon Lucide (`Plane`, `Hash`, `Clock`, `Banknote`, `FileText`): nhận diện hãng bay dạng pill `sky` nổi bật; `PNR` nhấn tông `teal` (`font-mono font-bold tracking-wider`); `Giá vé` nhấn tông `emerald` kèm pill preview VNĐ góc phải label; `Ghi chú vé` nền `amber` dịu đồng bộ với thanh Ghi chú ngoài card.
- **Kiểm tra:** `tsc --noEmit` trong `packages/web` PASS (exit code 0).
- **Files Modified:**
  - `packages/web/src/app/(portal)/business-trip/[id]/page.tsx`
  - `Plan/GEMINI.md`

---

### ✅ Khóa ô Giá vé sau khi lưu (thêm nút Sửa) + Bổ sung Giá vé & chuẩn hóa UI Modal "Đổi thông tin vé" EMS (04/12/2026)
- **Phạm vi:** Frontend `packages/web/src/app/(portal)/business-trip/[id]/page.tsx` và Backend `packages/api/src/validations/business-trip.validation.ts`, `packages/api/src/services/business-trip.service.ts`. Không sửa DB schema, giữ nguyên phân quyền `canEditHcInputs`, không chạy E2E.
- **Khóa ô `Giá vé` sau khi lưu trên card từng chặng (FE):**
  - Bổ sung state `editingCostIds`: khi đã có giá (`ticketPrice`/`actualCost > 0`) hoặc vừa lưu thành công sẽ tự động khóa sang hiển thị gọn có phân cách hàng nghìn (`formatVND`, `tabular-nums`) kèm nút `Sửa` (`Pencil` icon, `h-8 rounded-lg`, chỉ hiển thị khi `canEditHcInputs === true`; 3 Cấp duyệt / Người đề xuất chỉ xem).
  - Khi bấm `Sửa` (hoặc chặng chưa nhập giá ở bước HC): mở input số `min={0}` kèm preview VNĐ và 2 nút `Lưu` (emerald dịu, Enter) / `Hủy` (quay lại giá trị cũ và khóa lại, Escape).
- **Bổ sung `Giá vé` & nâng cấp UI Modal "Đổi thông tin vé" chuẩn EMS (FE):**
  - Thêm trường `Giá vé (VNĐ)` vào `ticketFormItems` (đồng bộ 2 chiều với card ngoài + `Ghi chú vé`), sắp xếp 4 trường theo lưới `grid-cols-1 sm:grid-cols-2 gap-3`: `Mã máy bay` (kèm nhận diện hãng bay trực tiếp từ `resolveAirlineFromFlightCode`), `Mã đặt chỗ (PNR)`, `Giờ bay dự kiến`, `Giá vé (VNĐ)` (kèm preview VNĐ) và ô `Ghi chú vé` bên dưới.
  - Chuẩn hóa giao diện Modal Light/Dark Mode: header thanh thoát (`bg-slate-50/95` / `dark:bg-slate-900`, icon `Ticket` + badge `#code`), bỏ banner xanh to thành mô tả 1 dòng mảnh, card từng chặng dùng Lucide `Plane` thay emoji, input đồng nhất `h-9 rounded-lg`, footer `Đóng` outline + `Lưu thông tin vé` (`bg-[#003366]` / `dark:bg-teal-600`).
  - Sau khi lưu từ modal: cập nhật state `legPrices`/`legNotes`, tự khóa `editingCostIds[key] = false` và gọi `mutate()` đồng bộ `Tổng kinh phí` ↔ `BusinessTripPdfModal` ↔ Email.
- **Backend (`business-trip.validation.ts` & `business-trip.service.ts`):**
  - `adminFulfillTicketSchema` bổ sung nhận thêm `cost` (`z.number().nonnegative().optional().nullable()`) song song `ticketPrice`/`actualCost`.
  - `updateItineraryFulfillment` cập nhật `ticketPrice`/`actualCost` và tính lại `trip.actualCost = sum(itineraries) + sum(stays) + sum(approvedChanges)` trong cùng `prisma.$transaction`.
- **Kiểm tra:** `tsc --noEmit` PASS cả `packages/api` và `packages/web` (exit code 0).
- **Files Modified:**
  - `packages/web/src/app/(portal)/business-trip/[id]/page.tsx`
  - `packages/api/src/validations/business-trip.validation.ts`
  - `packages/api/src/services/business-trip.service.ts`
  - `Plan/GEMINI.md`

---

### ✅ Chuẩn hóa UI nội dung tờ phiếu A4 (`BusinessTripPdfModal.tsx`) đồng bộ Portal & tối ưu in ấn PDF (04/12/2026)
- **Phạm vi:** Chỉ chỉnh sửa giao diện nội dung bên trong tờ phiếu A4 trong `packages/web/src/components/business-trip/BusinessTripPdfModal.tsx` (cả bản xem trước/xuất PDF qua `html2canvas-pro` + `jsPDF` và bản in HTML `exportBusinessTripPdf`). Giữ nguyên 100% logic lấy dữ liệu, không mất bất kỳ trường thông tin nào; không sửa BE/DB, không chạy E2E.
- **Document Header chuẩn doanh nghiệp:** Bỏ pill navy đặc chữ cyan, chuyển sang bố cục 2 cột trên đường viền `border-b-2 border-[#003366]` (trái: nhãn thương hiệu mảnh `COTECCONS EMS · BUSINESS TRIP REQUEST` + tiêu đề `PHIẾU ĐĂNG KÝ CÔNG TÁC`; phải: mã phiếu `font-mono`, ngày tạo `tabular-nums`, badge trạng thái dịu mắt).
- **Thanh tiêu đề các mục (`1.`, `2.`, `3.`, `4.`):** Bỏ thanh bar `#16315E` đặc, chuyển sang thanh tiêu đề nền nhẹ `bg-slate-50 border border-slate-200/90 border-l-[3px] border-l-[#003366] rounded-r-md`.
- **Mục 1 — Thông tin phiếu công tác:** Bảng 2 cột viền mảnh `border-slate-200`, Tổng Kinh Phí nổi bật `text-sm font-bold text-emerald-700 tabular-nums` kèm chi tiết vé + lưu trú, khu vực Nước ngoài dùng badge xanh dương dịu (`bg-blue-50 text-blue-700 border-blue-200`), xóa hoàn toàn nền tím ở dòng Phiếu công tác (Nước ngoài).
- **Mục 2 — Card chặng bay kiểu E-Ticket / Boarding Pass gọn cho A4:** Header mảnh (`CHẶNG 1`, hãng bay từ `resolveAirlineFromFlightCode`, hạng vé, giá vé), thân lộ trình 3 cột (giờ đi + IATA `teal-50/70`, thời lượng bay `~1g 55p` + đường nét đứt + icon `Plane` + mã chuyến bay, giờ đến `~HH:mm` + badge `+1 ngày` + IATA + giờ địa phương), cuống vé ngang (`PNR`, `Mã chuyến bay`, `Giờ bay dự kiến`, `Ghi chú vé` nền amber nhẹ, danh sách hành khách 1 dòng/người kèm `CCCD / Passport` che số).
- **Mục 3 (Lưu trú) & Mục 4 (Chữ ký số):** Bảng lưu trú viền mảnh hiển thị rõ số đêm và 3 thông tin HC chốt; lưới chữ ký số đều nhau, dấu xác nhận `emerald-700` dịu mắt kèm họ tên, email và thời gian `tabular-nums`.
- **An toàn in ấn & Dark Mode:** Tờ phiếu A4 cố định `bg-white text-slate-900` (không có class `dark:*` bên trong tờ phiếu), màu phẳng không `backdrop-blur`/shadow dày, gắn `break-inside-avoid` và `data-pdf-section="true"` cho từng khối/chặng bay/lưu trú/chữ ký.
- **Kiểm tra:** `tsc --noEmit` trong `packages/web` PASS (exit code 0).
- **Files Modified:**
  - `packages/web/src/components/business-trip/BusinessTripPdfModal.tsx`
  - `Plan/GEMINI.md`

---

### ✅ Chuẩn hóa UI 2 nút "Hoàn tất xuất vé" & cụm "Tệp đính kèm" đồng bộ hệ thống EMS (04/12/2026)
- **Phạm vi:** Chỉ chỉnh sửa UI/JSX/Tailwind trong `packages/web/src/app/(portal)/business-trip/[id]/page.tsx`; giữ nguyên 100% logic nghiệp vụ, handler `handleSubmitAdministrativeUpload`, trạng thái `disabled`/`loading`, phân quyền HC và luồng gửi email. Không sửa BE/DB, không chạy E2E.
- **Khối "Tệp đính kèm Vé máy bay & Chứng từ" (cột trái):**
  - Đồng bộ hàng nút tải vé (`rounded-lg h-9 text-xs font-medium`): nút `Tải vé Chặng` dùng outline Slate trung tính (`border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800/80`), nút `Tải vé / Chứng từ chung` dùng Navy EMS (`bg-[#003366] hover:bg-[#002244] dark:bg-sky-600/85 dark:hover:bg-sky-500`).
  - Đồng nhất chiều cao `h-10` & bo góc `rounded-lg` cho hàng input ghi chú (`bg-white dark:bg-slate-900/80 border-slate-300 dark:border-slate-700 focus:border-emerald-600`) và nút chính `Hoàn tất xuất vé & Gửi Email` (`bg-emerald-700 hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-500 text-white shadow-xs`).
- **Nút hành động nhanh dưới bước 4 trong cột "Tiến trình duyệt" (cột phải):**
  - Phân cấp xuống dạng Soft / Outline emerald thanh thoát (`h-9 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border-emerald-300/90 dark:bg-emerald-500/15 dark:hover:bg-emerald-500/25 dark:text-emerald-300 dark:border-emerald-500/30`), bỏ bóng đổ nặng, nhãn gọn `Hoàn tất xuất vé (Hành chính)`.
- **Kiểm tra:** `tsc --noEmit` trong `packages/web` PASS (exit code 0).
- **Files Modified:**
  - `packages/web/src/app/(portal)/business-trip/[id]/page.tsx`
  - `Plan/GEMINI.md`

---

### ✅ Thay thế tông màu tím/indigo khu vực "Nước ngoài" & nút "Phiếu công tác" sang bảng màu chuẩn EMS (04/12/2026)
- **Phạm vi:** Chỉ chỉnh sửa class màu Tailwind/UI trong `packages/web/src/app/(portal)/business-trip/[id]/page.tsx` (đã rà soát `packages/web/src/app/(portal)/business-trip/page.tsx` và `packages/web/src/app/(portal)/business-trip/new/page.tsx` — không có `purple-*`/`indigo-*`). Không sửa logic nghiệp vụ, không sửa BE/DB, không chạy E2E.
- **Badge & Pill `Nước ngoài`:** Bỏ hoàn toàn `purple-*`, đổi sang tông Blue doanh nghiệp (`bg-blue-50 text-blue-700 border border-blue-200/80 dark:bg-blue-500/10 dark:text-blue-300 dark:border-blue-500/25`), thay emoji quả địa cầu bằng Lucide icon `Globe` (`w-3.5 h-3.5`).
- **Nút `Xem phiếu công tác`:** Chuyển từ `bg-purple-600` sang tông Navy EMS (`bg-[#003366] hover:bg-[#002244] text-white shadow-xs dark:bg-sky-600/85 dark:hover:bg-sky-500 dark:text-white`), đồng bộ chiều cao `h-9` & bo góc `rounded-lg`.
- **Nút tải lên / thay thế / up phiếu công tác:** Chuyển sang nút phụ Slate trung tính (`border-slate-300 bg-white text-slate-600/700 ... dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-200/300 ...`), đồng bộ chiều cao `h-9` (nút icon `w-9 h-9`).
- **Khung ghi chú "Quy tắc phê duyệt Cấp 3" & bước Cấp 3 cột phải:** Đồng bộ từ `indigo-*` sang tông Blue dịu (`bg-blue-50/60 border-blue-200/70 text-blue-800 dark:bg-blue-500/10 dark:border-blue-500/20 dark:text-blue-300`) thống nhất ngôn ngữ màu giữa hai cột.
- **Kiểm tra:** `tsc --noEmit` trong `packages/web` PASS (exit code 0).
- **Files Modified:**
  - `packages/web/src/app/(portal)/business-trip/[id]/page.tsx`
  - `Plan/GEMINI.md`

---

### ✅ Chuẩn hóa UI khối "Tiến trình duyệt 3 cấp & Hành chính" đồng bộ Light/Dark Mode (03/12/2026)
- **Phạm vi:** Chỉ tinh chỉnh UI/JSX/Tailwind cột bên phải (`three-level-approval-banner`) trong `packages/web/src/app/(portal)/business-trip/[id]/page.tsx`; giữ nguyên 100% logic nghiệp vụ và dữ liệu các bước duyệt.
- **Header thanh thoát:** Bỏ nền `bg-navy` và chữ cyan gắt, chuyển sang `bg-slate-50/90 border-b border-slate-200/80 dark:bg-slate-800/50 dark:border-slate-800`, icon `ShieldCheck` trong khung vuông nhỏ + tiêu đề gọn `text-sm font-semibold` + pill mã đơn `font-mono`.
- **Callout Quy tắc Cấp 3:** Thu gọn padding (`px-3 py-2`), thay emoji bằng Lucide icon `Globe`, dùng tông `indigo` dịu mắt cho cả Light/Dark Mode.
- **Timeline & Card từng cấp duyệt:** Nút mốc `w-6 h-6` sắc nét không đổ bóng neon, đường nối dọc `w-0.5` đổi màu theo tiến độ (`emerald` khi đã qua, `slate` khi chưa tới); phân cấp màu dịu rõ ràng theo trạng thái (Đã duyệt `emerald`, Đang chờ `amber`, Đang xử lý HC `sky`, Từ chối `rose`, Chưa tới lượt `slate` mờ nhẹ); thời gian duyệt dùng `tabular-nums` kèm icon `Clock`.
- **Kiểm tra:** `tsc --noEmit` trong `packages/web` PASS (exit code 0).
- **Files Modified:**
  - `packages/web/src/app/(portal)/business-trip/[id]/page.tsx`
  - `Plan/GEMINI.md`

---

### ✅ Chuẩn hóa UI Modal xem PDF (Phiếu công tác & `BusinessTripPdfModal`) đồng bộ Light/Dark Mode & xử lý Double Scrollbar (03/12/2026)
- **Phạm vi:** Chỉ tinh chỉnh UI/JSX/Tailwind tại 2 modal xem PDF; giữ nguyên Backend, logic tải/mở file, dữ liệu xuất PDF và nền trắng – chữ đen (`bg-white text-slate-900`) của tờ phiếu A4 bên trong `BusinessTripPdfModal`.
- **Thanh Header Modal:** Bỏ nền xanh navy đặc (`bg-navy`), chuyển sang thanh header mảnh gọn `bg-slate-50/95 border-b border-slate-200/80 text-slate-900` (Dark: `dark:bg-slate-900 dark:border-slate-800 dark:text-slate-100`). Đặt icon `FileText` trong ô vuông dịu, tách mã đơn `#BT-...` thành badge pill `font-mono`, chuẩn hóa chiều cao cụm nút thao tác `h-8` (nút chính nền dịu `bg-slate-900` / `dark:bg-teal-600`, nút phụ outline, vạch ngăn cách mảnh trước nút đóng `X`).
- **Xử lý Double Scrollbar & Căn khít PDF:**
  - Khung modal chuẩn `flex flex-col w-full max-w-5xl h-[88vh] rounded-2xl overflow-hidden` trên backdrop `bg-slate-950/60 backdrop-blur-[2px]`.
  - Modal xem trước file đính kèm (`foreign-form-preview-modal`): vùng chứa `<iframe>` dùng `flex-1 min-h-0 w-full overflow-hidden`, bỏ padding/scroll ngoài, gắn `#navpanes=0&view=FitH` cho file PDF khi chưa có hash `#`.
  - `BusinessTripPdfModal`: bỏ `overflow-y-auto` thừa ở backdrop, dùng duy nhất 1 vùng cuộn đệm A4 với thin scrollbar (`bg-slate-100 dark:bg-slate-950/90 flex-1 min-h-0 overflow-y-auto p-4 sm:p-6`).
- **Kiểm tra:** `tsc --noEmit` trong `packages/web` PASS (exit code 0).
- **Files Modified:**
  - `packages/web/src/app/(portal)/business-trip/[id]/page.tsx`
  - `packages/web/src/components/business-trip/BusinessTripPdfModal.tsx`
  - `Plan/GEMINI.md`

---

### ✅ Sửa lỗi build Docker Compose (`api` & `web`) do trùng lặp JSX và lệch kiểu TypeScript (03/12/2026)
- **Nguyên nhân:** Khi chạy `docker compose up -d --build api web`, bước `next build` của `web` thất bại do:
  1. `packages/web/src/app/(portal)/business-trip/new/page.tsx` bị trộn lẫn/trùng lặp JSX giữa giao diện cũ và giao diện mới tại Khối 3 (chặng bay) và Khối 4 (lưu trú), gây lỗi cú pháp (Syntax Error / unclosed JSX tags).
  2. `packages/web/src/lib/business-trip-ticket.ts` import nhầm `estimateFlightSchedule` từ `@/lib/business-trip-flight-ui` (thực tế nằm ở `@/lib/business-trip-locations`) và kiểu tham số `it.ticket` trong `formatLegTicketForDisplay` không khớp các trường optional (`airlineName`, `flightDurationLabel`, ...) của `BusinessTripItinerary`.
- **Đã xử lý:**
  - Dọn sạch toàn bộ các khối JSX/biến cũ bị chèn lặp trong Khối 3 và Khối 4 tại `packages/web/src/app/(portal)/business-trip/new/page.tsx`, giữ nguyên giao diện mới (Traveloka/Skyscanner).
  - Sửa import `estimateFlightSchedule` từ `@/lib/business-trip-locations` và chuẩn hóa fallback các trường optional khi trả về `it.ticket` trong `formatLegTicketForDisplay` tại `packages/web/src/lib/business-trip-ticket.ts`.
- **Kiểm tra:** `pnpm --filter web exec tsc --noEmit` **PASS (0 lỗi)**; `docker compose up -d --build api web` build thành công và khởi động lại cả 2 container `ems-it-portal-api-1` và `ems-it-portal-web-1`.
- **Files Modified:**
  - `packages/web/src/app/(portal)/business-trip/new/page.tsx`
  - `packages/web/src/lib/business-trip-ticket.ts`
  - `Plan/GEMINI.md`

### ✅ Nâng cấp UI/UX đặt vé & hiển thị chặng bay chuẩn Traveloka / Skyscanner / E-Ticket (Light & Dark Mode) (02/12/2026)
- **Phạm vi:** Chỉ Frontend — tạo helper thuần `packages/web/src/lib/business-trip-flight-ui.ts`, nâng cấp `packages/web/src/app/(portal)/business-trip/new/page.tsx` và `packages/web/src/app/(portal)/business-trip/[id]/page.tsx`. Không sửa BE/DB, không đổi payload API, giữ nguyên 100% logic nghiệp vụ (chặn giờ quá khứ, `estimateFlightSchedule`, phân quyền `canSeeHcInputs`/`canEditHcInputs`, chọn hành khách, đổi vé, upload/xem vé, ghi chú, giá vé).
- **Tóm tắt thay đổi:**
  1. **Helper thuần FE (`packages/web/src/lib/business-trip-flight-ui.ts`):** Nhận diện hãng bay từ 2 ký tự đầu mã chuyến bay IATA (`VN`, `VJ`, `QH`, `VU`, `SQ`, `TG`, `KE`, `NH`, `JL`, `QR`, `EK`, `CX`, `QF`...), tách mã IATA/tên sân bay/thành phố, định dạng giờ & ngày theo `Asia/Ho_Chi_Minh`, tính độ lệch ngày đến (`+1 ngày`), chú thích giờ địa phương và tính số đêm lưu trú.
  2. **Form Tạo / Sửa đơn (`packages/web/src/app/(portal)/business-trip/new/page.tsx`):**
     - Thêm **Segmented Control** 3 chế độ (`Một chiều` | `Khứ hồi` | `Nhiều chặng`) ở đầu Khối 3, tự suy luận chế độ khi mở `?edit=ID`, tự tạo chặng 2 đảo chiều khi chuyển `Khứ hồi` và đồng bộ ngược sân bay chặng 2 khi đổi chặng 1 (nếu người dùng chưa sửa tay chặng 2).
     - Bố trí `Điểm đi` / `Điểm đến` trên 1 hàng (`md:grid-cols-[1fr_auto_1fr]`) kèm **nút tròn đảo chiều `⇄` (`ArrowLeftRight`)** có hiệu ứng xoay mượt 180° và badge mã IATA nổi bật (`SGN`, `HAN`, `SIN`...).
     - Thay `<select>` hạng vé bằng 2 nút **Pill Button** (`Phổ thông` / `Thương gia`).
     - Thêm **Thanh Preview đường bay mini** (`13:00 (SGN) ─── ✈ ~1g 55p ─── ~14:55 (SIN)`, kèm badge `+1 ngày` nếu sang ngày hôm sau & giờ địa phương).
     - Khối Lưu trú (Khối 4): tự động hiển thị badge số đêm (`3 đêm` / `Trong ngày`, icon `Moon`) trên thanh ngày nhận/trả phòng.
  3. **Card Chặng bay chuẩn E-Ticket / Boarding Pass (`packages/web/src/app/(portal)/business-trip/[id]/page.tsx`):**
     - Khung vé điện tử có **đường xé vé (`border-dashed`) kèm 2 khuyết bán nguyệt** hai mép trái/phải đồng màu nền `bg-surface` (hài hòa cả Light & Dark Mode).
     - **Phần trên:** Thanh meta gồm `Chặng N` · Badge hãng bay tự nhận diện (`VN · Vietnam Airlines`, `SQ · Singapore Airlines`...) · Badge hạng vé · Badge nhóm hành khách; lộ trình 3 cột cỡ chữ giờ lớn (`text-2xl font-bold tabular-nums`), mã IATA, ngày bay, tên sân bay, đường kẻ nét đứt có chấm tròn 2 đầu + icon `Plane`, mã chuyến bay hoặc chữ `Dự kiến`, và **badge `+1 ngày`** màu amber dịu khi ngày đến > ngày đi.
     - **Phần cuống vé:** Ô mã đặt chỗ (`PNR`) & mã chuyến bay dạng `font-mono tracking-wider` kèm **nút Copy 1 chạm** (chuyển sang tích xanh `Đã chép` trong 1.5s), danh sách hành khách, tệp đính kèm, ghi chú vé và thanh thao tác HC `h-9` đồng nhất.
- **Kiểm tra:** `npx tsc --noEmit` trong `packages/web` **PASS (0 lỗi)**.
- **Files Created / Modified:**
  - `packages/web/src/lib/business-trip-flight-ui.ts` (Created)
  - `packages/web/src/app/(portal)/business-trip/new/page.tsx` (Modified)
  - `packages/web/src/app/(portal)/business-trip/[id]/page.tsx` (Modified)
  - `Plan/GEMINI.md` (Modified)

### ✅ Thiết kế lại UI card từng chặng bay kiểu Boarding Pass 3 tầng (Light & Dark Mode) (02/12/2026)
- **Phạm vi:** Chỉ chỉnh sửa UI/JSX/Tailwind của phần card chặng bay (`itineraries.map(...)`) và 5 helper format hiển thị thuần tại `packages/web/src/app/(portal)/business-trip/[id]/page.tsx`; giữ nguyên 100% logic nghiệp vụ, phân quyền khóa/mở input (`canSeeHcInputs`, `canEditHcInputs`), modal đổi thông tin vé, upload/xem vé, ghi chú vé và tính giờ bay dự kiến (`estimateFlightSchedule`). Không sửa BE/DB, không chạy E2E.
- **Tóm tắt thay đổi giao diện (giảm từ 4 tầng xuống 3 tầng rõ ràng):**
  1. **Tầng 1 — Thanh tiêu đề chặng:** Thay nền xanh navy đặc (`bg-[#0B2545]`) bằng nền nhẹ `bg-slate-50/90 dark:bg-slate-800/50 border-b border-slate-200/80 dark:border-slate-800`; gom 1 hàng gồm pill `Chặng N`, badge hạng vé (`Thương gia`/`Phổ thông`), trạng thái vé gọn (`Mã chuyến bay · PNR · Dự kiến` hoặc badge mờ `Chưa có thông tin vé`) và badge nhóm hành khách dịu nhẹ dùng Lucide `Users`.
  2. **Tầng 2 — Lộ trình bay kiểu Boarding Pass:** Lưới 3 cột (`grid-cols-1 md:grid-cols-[1fr_auto_1fr]`) trên nền `bg-white dark:bg-slate-900/80`: cột trái trích xuất mã IATA `(SGN)` to rõ cạnh giờ khởi hành `tabular-nums` + tên sân bay/thành phố bên dưới; cột giữa hiển thị thời lượng bay rút gọn (`~1g 55p`) + đường nét đứt kèm icon `Plane` (Lucide); cột phải căn phải trên desktop với mã IATA đích, giờ đến dự kiến và chú thích giờ địa phương (nếu khác múi giờ VN).
  3. **Tầng 3 — Hành khách, Ghi chú vé & Thanh thao tác:** Bỏ viền hộp lồng nhau ở danh sách hành khách (dùng các dòng `bg-slate-50/70 dark:bg-slate-800/40 rounded-lg px-3 py-2` với tên + email bên trái, `CCCD · Hạn` `tabular-nums` căn phải); giữ thanh ghi chú vé và tệp đính kèm tương thích Dark Mode; thanh action bar dưới cùng đồng nhất chiều cao `h-9`, ô `Giá vé` dùng viền trung tính (`border-slate-300 dark:border-slate-700 focus-within:border-teal-500`) tích hợp nút lưu, phân cấp rõ nút phụ (`Thêm ghi chú`, `Đổi thông tin vé`) và nút chính (`Tải vé lên`), bảo toàn trạng thái `disabled`/tooltip khóa ở 3 cấp duyệt.
- **Kiểm tra:** `npx tsc --noEmit` trong `packages/web` **PASS (0 lỗi)**.
- **Files Modified:**
  - `packages/web/src/app/(portal)/business-trip/[id]/page.tsx`
  - `Plan/GEMINI.md`

### ✅ Rà soát & sửa sai mã IATA / tọa độ sân bay gây lệch thời gian bay dự kiến (VD: SGN → Melbourne Avalon ra ~20h) (30/11/2026)
- **Nguyên nhân:** Công thức Haversine trong `estimateFlightSchedule` (`packages/web/src/lib/business-trip-locations.ts`) và 59 sân bay chuẩn `AIRPORT_GEO` hoàn toàn chính xác. Tuy nhiên, trong dataset sân bay quốc tế (`gen-world-airports.mjs` → `world-airports.json` / `world-airport-geo.json`), **Sân bay Avalon - Melbourne, Úc** bị nhập nhầm mã IATA là `AVI` thay vì `AVV` nên khi tra OpenFlights đã khớp nhầm sang **Ciego de Ávila, Cuba** (`22.03, -78.79`, `America/Havana`) → khoảng cách `16.315 km`, ước tính `19 giờ 35 phút` (~20 tiếng).
- **Rà soát 100% dataset (576 sân bay quốc tế + 59 sân bay chuẩn):** Phát hiện và sửa triệt để **17 bản ghi sai mã IATA / sai múi giờ / trùng lặp**:
  - `AVI → AVV` (Avalon, Melbourne, Úc: `-38.0394, 144.4694`, `Australia/Melbourne` — `6.705 km`, `8g 25p`)
  - `MEL` chuẩn hóa `timeZone`: `Australia/Hobart → Australia/Melbourne` (`-37.6690, 144.8410` — `6.698 km`, `8g 20p`)
  - `USN → UBP` (Ubon Ratchathani, Thái Lan), `UTT → UTP` (U-Tapao, Thái Lan), `MDL → HGN` (Mae Hong Son, Thái Lan), `CGP → CJM` (Chumphon, Thái Lan)
  - `BKO → BIK` (Biak, Indonesia), `PPP → PPS` (Puerto Princesa, Philippines), `BRC → BCD` (Bacolod-Silay, Philippines — trước bị map sang Argentina ~20h), `WMR → TAC` (Tacloban, Philippines)
  - `OSL → ZYL` (Osmani - Sylhet, Bangladesh), `ADZ → SYZ` (Shiraz, Iran), `BAS → BSL` (EuroAirport Basel, Thụy Sĩ), xóa bản ghi trùng `BZE` (Bodrum đã có `BJV`), `TNR → LLW` (Lilongwe, Malawi), `BQS → BQN` (Aguadilla, Puerto Rico), `BWI → BGI` (Bridgetown, Barbados).
  - Đồng thời giải phóng 5 bản ghi bị che khuất trước đó (`MDL` Mandalay, `CGP` Chittagong, `BKO` Bamako, `OSL` Oslo, `BZE` Belize City) → tổng dataset chuẩn đạt **576/576** sân bay đủ tọa độ & múi giờ hợp lệ (`0` sai bán cầu, `0` lỗi `timeZone`).
- **Kiểm tra:** Sanity check từ `SGN` tới 100% sân bay + các tuyến mốc chuẩn (`HAN`, `SIN`, `BKK`, `ICN`, `NRT`, `ALA`, `MEL`, `AVV`, `SYD`, `KBP`, `CDG`, `LHR`, `SFO`, `LAX`) đều khớp sát thực tế; `tsc --noEmit` trong `packages/web` PASS.
- **Files Modified:**
  - `packages/web/scripts/gen-world-airports.mjs`
  - `packages/web/src/data/world-airports.json`
  - `packages/web/src/data/world-airport-geo.json`
  - `Plan/GEMINI.md`

### ✅ Fix lỗi Runtime Crash ("Đã xảy ra lỗi") tại `/business-trip/cmx2wwha1000res1lqv1aybae` & bọc an toàn tính giờ bay / xem tệp (30/11/2026)
- **Nguyên nhân gốc gây crash:** Tại `packages/web/src/app/(portal)/business-trip/[id]/page.tsx` (dòng 2632, 2641, 2646), nút `Thêm ghi chú` ở footer mỗi chặng bay tham chiếu biến `canEditLegNote`, nhưng biến này chỉ được khai báo cục bộ bên trong IIFE phía trên (dòng 2419). Với đơn `cmx2wwha1000res1lqv1aybae` (`status = WAITING_FOR_APPROVAL`, 2 chặng `SGN → SIN` và `SGN → KBP` chưa có ghi chú vé → `canSeeHcInputs = true`, `displayTicketNote = ""`), nhánh nút `Thêm ghi chú` được render và lập tức ném `ReferenceError: canEditLegNote is not defined` (trùng với 3 lỗi TS2304).
- **Đã xử lý:**
  - Nâng khai báo `canEditLegNote` và `canSeeLegNote` ra phạm vi thân vòng `itineraries.map(...)` trong `packages/web/src/app/(portal)/business-trip/[id]/page.tsx`, xóa khai báo trùng trong IIFE.
  - Bọc `try/catch` và fallback an toàn cho `estimateFlightSchedule` trong `packages/web/src/lib/business-trip-locations.ts` (kèm clamp `a ∈ [0, 1]`, kiểm tra tọa độ hữu hạn, fallback khi `timeZone` không hỗ trợ) và các hàm `toDatetimeLocalValue`, `formatDate`, `formatDateOnly` trong `page.tsx`.
  - Chuẩn hóa null-safe cho `toAuthorizedTripFileUrl` (`normalizeFileUrlInput` xử lý chuỗi rỗng, mảng, JSON string) và bọc `try/catch` đầy đủ trong `openForeignFormPreview` / `closeForeignFormPreview` để lỗi tải/xem tệp chỉ hiện toast, không crash trang; bổ sung optional chaining cho `trip.itineraries`, `trip.stays`, `trip.carRequests`.
- **Kiểm tra:**
  - `tsc --noEmit` trong `packages/web`: **PASS (0 lỗi)**.
  - Kiểm tra toàn bộ 572 `timeZone` trong `world-airport-geo.json` và 24 `timeZone` trong `AIRPORT_GEO`: **0 lỗi**; test 2 chặng của đơn `cmx2wwha1000res1lqv1aybae` (`SGN → SIN`, `SGN → KBP`) và case `Invalid/Zone`: không throw exception.
- **Files Modified:**
  - `packages/web/src/app/(portal)/business-trip/[id]/page.tsx`
  - `packages/web/src/lib/business-trip-locations.ts`
  - `Plan/GEMINI.md`

### ✅ Phủ 100% tọa độ & múi giờ cho dataset sân bay quốc tế `world-airports.json` & `world-airport-geo.json` (30/11/2026)
- **Phạm vi:** Chỉ chỉnh sửa dữ liệu sân bay quốc tế (`packages/web/src/data/world-airports.json`, `packages/web/src/data/world-airport-geo.json`, mảng `RAW` trong `packages/web/scripts/gen-world-airports.mjs`); không sửa logic/API/Prisma/DB, không chạy E2E.
- **Kết quả dữ liệu:**
  - Tổng số sân bay quốc tế sau khi sinh từ `gen-world-airports.mjs` (đã loại bỏ 2 bản ghi trùng `OSL` trong bản cũ và bổ sung 4 mã đã có sẵn trong `RAW` là `BZE`, `MUB`, `CJC`, `NSL`): **572/572** sân bay có đủ `lat`, `lng`, `timeZone` (**0 thiếu**).
  - 549/572 mã được lấy tự động từ OpenFlights `airports.dat`; 23 mã còn thiếu (do OpenFlights thiếu múi giờ `\N`, sân bay mở mới sau 2017, hoặc mã IATA cũ/khác chuẩn trong `RAW`) được bổ sung tọa độ + múi giờ IANA vào mảng `RAW` từ nguồn công khai **OurAirports** (`airports.csv`) và **OpenFlights** (`airports.dat`), sau đó đồng bộ sang `world-airport-geo.json`.
  - Xác thực toàn bộ 572 entry: `lat`/`lng` hữu hạn, `timeZone` IANA hợp lệ qua `Intl.DateTimeFormat`, khớp 100% giữa `world-airports.json` và `world-airport-geo.json`.
- **3 tuyến mẫu (khởi hành `08:00 15/06/2026` giờ `Asia/Ho_Chi_Minh`):**
  - `SGN → KBP`: 8.075 km → `10 giờ 00 phút` (đến `18:00` VN / `14:00` `Europe/Kiev`).
  - `SGN → SIN`: 1.093 km → `1 giờ 55 phút` (đến `09:55` VN / `10:55` `Asia/Singapore`).
  - `SGN → MEL`: 6.699 km → `8 giờ 20 phút` (đến `16:20` VN / `19:20` `Australia/Hobart`, lệch 5 phút so với mức tham chiếu 8 giờ 25 phút).
- **Kiểm tra `tsc --noEmit`:** Không có lỗi ở các file dữ liệu sân bay hay `business-trip-locations.ts`. Toàn gói `packages/web` fail với 3 lỗi TS2304 có sẵn từ nhánh đang làm dở tại `packages/web/src/app/(portal)/business-trip/[id]/page.tsx` (`Cannot find name 'canEditLegNote'` dòng 2632, 2641, 2646 — ngoài phạm vi được phép sửa).
- **Files Modified / Created:**
  - `packages/web/scripts/gen-world-airports.mjs` (Modified — bổ sung 7 cột tọa độ/múi giờ cho 23 mã trong `RAW`)
  - `packages/web/src/data/world-airports.json` (Modified — phủ 572/572 sân bay đủ `lat`, `lng`, `timeZone`)
  - `packages/web/src/data/world-airport-geo.json` (Created/Updated — 572 key khớp 100% `world-airports.json`)
  - `Plan/GEMINI.md` (Modified)

### ✅ Fix lỗi TypeScript TS2367 khi build Docker API — trùng guard `CANCELLED` trong `requestCancelTrip` (30/11/2026)
- **Nguyên nhân:** Trong `requestCancelTrip`, điều kiện `if (trip.status === "CANCELLED")` bị lặp 2 lần (trước và sau kiểm tra quyền `isOwner || isAdmin`), khiến TypeScript thu hẹp kiểu `trip.status` và báo lỗi `TS2367` tại lần kiểm tra thứ hai (dòng 2256), làm fail quá trình build Docker Compose cho service `api`.
- **Đã xử lý:** Xóa guard `CANCELLED` bị trùng phía trên kiểm tra quyền để kiểm tra quyền (`403`) trước rồi mới kiểm tra các trạng thái (`CANCELLED`, `CANCEL_REQUESTED`, `WAITING_FOR_ADMINISTRATIVE`/`CONFIRMED`). Đã xác nhận `tsc --noEmit` ở cả `packages/api` và `packages/web` đều pass.
- **Files Modified:**
  - `packages/api/src/services/business-trip.service.ts`
  - `Plan/GEMINI.md`

### ✅ Fix lỗi TypeScript khi build Docker API — narrowing trạng thái Hành chính (30/11/2026)
- **Nguyên nhân:** Sau guard `trip.status !== "WAITING_FOR_ADMINISTRATIVE"`, TypeScript đã narrow `trip.status` thành đúng literal `"WAITING_FOR_ADMINISTRATIVE"`; các điều kiện tiếp theo so sánh với `CANCELLED`/`REJECTED` bị báo TS2367 vì không còn giao nhau kiểu.
- **Đã xử lý:** Xóa các điều kiện trạng thái dư trong `updateItineraryFulfillment` và `updateStayFulfillment`; guard `WAITING_FOR_ADMINISTRATIVE` vẫn chặn toàn bộ trạng thái khác, nên không thay đổi hành vi bảo mật/nghiệp vụ.
- **Files Modified:**
  - `packages/api/src/services/business-trip.service.ts`
  - `Plan/GEMINI.md`


### ✅ Fix đồng bộ thao tác ghi chú/giá vé và khóa form sửa trực tiếp (30/11/2026)
- **Phạm vi:** Không thay đổi logic điều phối xe; giữ nguyên luồng vé dự kiến được phép gửi trước khi vào hàng đợi Hành chính theo chủ trương hiện tại.
- **Frontend (`packages/web/src/app/(portal)/business-trip/[id]/page.tsx`):**
  - Khóa input giá vé, nút lưu giá vé và thao tác thêm/sửa ghi chú khi đơn chưa ở `WAITING_FOR_ADMINISTRATIVE`, tránh FE hiển thị nút nhưng BE trả 400.
- **Frontend (`packages/web/src/app/(portal)/business-trip/new/page.tsx`):**
  - Khi truy cập trực tiếp `?edit=ID`, kiểm tra người dùng hiện tại phải là Owner/Creator hoặc `ADMIN`; người khác bị đưa về trang chi tiết.
  - Giữ nguyên guard trạng thái và guard Backend, không mở thêm quyền HC sửa toàn bộ đơn.
- **Files Modified:**
  - `packages/web/src/app/(portal)/business-trip/[id]/page.tsx`
  - `packages/web/src/app/(portal)/business-trip/new/page.tsx`
  - `Plan/GEMINI.md`

- **Trạng thái:** Hoàn thành — đã sửa theo audit phân quyền Người đặt vé / Cấp duyệt / Hành chính.
- **Backend (`packages/api/src/services/business-trip.service.ts`):**
  - Đồng bộ `assertAdminOrAgentPermission` với scope quyền dùng cho list/detail: `ADMIN`, `AGENT`, `IT`, `BOD`, `DEPT_ADMIN`, `HC`, `HR`, `ADMINISTRATIVE`, email Hành chính cấu hình và PIC Nhà công vụ.
  - Khóa cập nhật vé và lưu trú khi đơn chưa ở `WAITING_FOR_ADMINISTRATIVE`; vẫn chặn tuyệt đối `CONFIRMED`, `CANCELLED`, `REJECTED`.
  - Cho phép nhánh `request-cancel` hoạt động cả với `CONFIRMED`, để khớp luồng FE yêu cầu hủy sau khi đã hoàn tất dịch vụ; vẫn chống trùng yêu cầu và dùng transition atomic.
- **Frontend (`packages/web/src/app/(portal)/business-trip/[id]/page.tsx`):**
  - Chỉ hiển thị thao tác vé/upload Hành chính từ `WAITING_FOR_ADMINISTRATIVE`.
  - Chỉ Owner hoặc `ADMIN` được sửa/resubmit toàn bộ đơn; HC chỉ thao tác dữ liệu dịch vụ.
- **Kiểm tra bắt buộc:** Không sửa DB; cần chạy `tsc --noEmit` cho API và Web trước khi kết thúc task.
- **Files Modified:**
  - `packages/api/src/services/business-trip.service.ts`
  - `packages/web/src/app/(portal)/business-trip/[id]/page.tsx`
  - `Plan/GEMINI.md`

### ✅ Đồng bộ phân quyền duyệt Hủy / Đổi vé (`CANCEL_REQUESTED` / `RESCHEDULE_REQUESTED`) giữa BE & FE (30/11/2026)
- **Trạng thái:** Hoàn thành (`🟢 DONE`) — Đã pass `tsc --noEmit` tại cả `packages/api` và `packages/web`.
- **Tóm tắt thay đổi đã thực hiện:**
  1. **Backend (`packages/api/src/services/business-trip.service.ts`):**
     - Đồng bộ `assertCancelOrRescheduleApprover`: bổ sung các role `HC`, `HR`, `ADMINISTRATIVE` (không phân biệt hoa/thường trên `role` và `extraRoles`) và email Hành chính `getAdminThyEmail()` cho nhất quán với `isUserAdminOrAgent`.
  2. **Frontend (`packages/web/src/app/(portal)/business-trip/[id]/page.tsx`):**
     - Mở rộng `isAdminOrHC` bổ sung `HC`, `HR`, `ADMINISTRATIVE` và tạo biến `canReviewCancelOrReschedule = isAdminUser || (!isOwner && (isAdminOrHC || isTripManager))`.
     - Ẩn hộp nút hành động `Phê duyệt Yêu cầu Hủy chuyến / Đổi vé` (`cancel-reschedule-action-box`) đối với user không có quyền duyệt (VD: người tạo đơn không phải `ADMIN`) để tránh bấm vào rồi nhận lỗi 403.
- **Files Modified:**
  - `packages/api/src/services/business-trip.service.ts`
  - `packages/web/src/app/(portal)/business-trip/[id]/page.tsx`
  - `Plan/GEMINI.md`

### ✅ Chuẩn hóa toàn bộ logic đếm KPI, Badge Tabs & Bộ lọc danh sách module `businesstrip` (30/11/2026)
- **Trạng thái:** Hoàn thành (`🟢 DONE`) — Đã đối chiếu số liệu thực tế PostgreSQL (`4,343` bản ghi) và pass `tsc --noEmit` ở cả `packages/api` và `packages/web`.
- **Tóm tắt thay đổi đã thực hiện:**
  1. **Backend — Chuẩn hóa phân quyền, đếm Tab & KPI (`packages/api/src/services/business-trip.service.ts`):**
     - Đồng bộ `isUserAdminOrAgent` với `isPrivileged` (bổ sung các role `DEPT_ADMIN`, `HC`, `HR`, `ADMINISTRATIVE`, email `getAdminThyEmail()` và `getPublicHousePicEmails()`).
     - Bổ sung `confirmedCount` vào `GET /api/business-trips/count` (đếm `status: "CONFIRMED"` theo đúng scope phân quyền của tab `all` — trả về đủ `3,257` với Admin thay vì đếm theo trang 15 dòng).
     - Tab `pending_approvals`: bỏ giới hạn cứng `currentStep: { in: [1, 2, 3] }` với Admin/HC để khớp 100% DB (`438` đơn `WAITING_FOR_APPROVAL`, không sót 5 đơn legacy); với Manager thường lọc chính xác theo lượt duyệt (`currentStep = 1` & `lineManagerEmail`, `currentStep = 2` & `deptHeadEmail`, `currentStep = 3` & `getLevel3ApproverEmail()`) và so sánh email không phân biệt hoa/thường (`mode: "insensitive"`).
     - Tab `admin_queue`: mở rộng `status: { in: ["WAITING_FOR_ADMINISTRATIVE", "CANCEL_REQUESTED", "RESCHEDULE_REQUESTED"] }` (`441` đơn = `440` chờ HC + `1` chờ duyệt đổi lịch) để không bỏ sót đơn chờ Admin/HC duyệt hủy/đổi vé.
     - Tab `all`: so sánh email không phân biệt hoa/thường và bổ sung scope `totalSteps: 3` cho Người duyệt Cấp 3 (`getLevel3ApproverEmail()`).
     - Tìm kiếm (`search`): bổ sung tìm theo `requester.name` và `requester.email`.
  2. **Backend — Siết chặt validation query (`packages/api/src/validations/business-trip.validation.ts`):**
     - Chuẩn hóa `businessTripQuerySchema.status` từ `z.string().optional()` sang `btStatusSchema.optional().or(z.literal(""))`.
  3. **Frontend — Sửa KPI Cards, Dropdown Trạng thái & UX chuyển Tab (`packages/web/src/app/(portal)/business-trip/page.tsx`):**
     - KPI `ĐÃ HOÀN TẤT VÉ`: hiển thị `tabCounts.confirmedCount` từ API `/api/business-trips/count` thay vì `trips.filter(...).length` trên trang hiện tại; refresh lại `tabCounts` khi chuyển tab.
     - KPI `TỔNG KINH PHÍ TRANG NÀY`: loại trừ các đơn `CANCELLED` và `REJECTED` (tránh cộng nhầm `+53,840,000 ₫` từ 2 đơn đã hủy ngay trên trang 1) và cập nhật chú thích rõ ràng.
     - Dropdown `Trạng thái`: bổ sung 2 trạng thái còn thiếu (`CANCEL_REQUESTED` — *Chờ duyệt hủy chuyến*, `RESCHEDULE_REQUESTED` — *Chờ duyệt đổi lịch*); tự động reset `status = ""` khi chuyển sang tab `pending_approvals` hoặc `admin_queue`; khóa dropdown trên `pending_approvals` và chỉ hiện 3 trạng thái hợp lệ trên `admin_queue` để tránh chọn xung đột ra 0 kết quả.
- **Files Modified:**
  - `packages/api/src/services/business-trip.service.ts`
  - `packages/api/src/validations/business-trip.validation.ts`
  - `packages/web/src/app/(portal)/business-trip/page.tsx`
  - `Plan/GEMINI.md`

### ✅ Đồng bộ nút `PDF` ngoài trang danh sách `businesstrip` dùng chung 100% `BusinessTripPdfModal` với trang chi tiết & dọn lỗi lặp thẻ JSX tại `BusinessTripChangesDiff.tsx` (30/11/2026)
- **Trạng thái:** Hoàn thành (`🟢 DONE`) — Đã pass `tsc --noEmit` toàn bộ `packages/web`.
- **Tóm tắt thay đổi đã thực hiện:**
  1. **Gỡ bỏ luồng mở popup in trực tiếp thiếu dữ liệu trên trang danh sách (`packages/web/src/app/(portal)/business-trip/page.tsx`):**
     - Xóa hàm `handleQuickPdf` cũ (trước đó gọi thẳng `exportBusinessTripPdf(trip)` bằng dữ liệu rút gọn của bảng danh sách) và bỏ import `exportBusinessTripPdf`.
  2. **Đồng bộ 100% với `BusinessTripPdfModal` (`packages/web/src/app/(portal)/business-trip/page.tsx`):**
     - Dynamic import `BusinessTripPdfModal` giống hệt `[id]/page.tsx`.
     - Khi bấm nút `PDF` ở cột `THAO TÁC NHANH` (có `e.stopPropagation()`), hiển thị spinner nhẹ trên đúng dòng đang bấm (`loadingPdfTripId === trip.id`), gọi `GET /api/business-trips/:id` để lấy đầy đủ `participants`, `itineraries`, `stays`, `approvalLogs`, `actualCost`, báo `toast` nếu lỗi và mở `BusinessTripPdfModal` (có sẵn 2 nút `Tải xuống PDF` `Phieu-Cong-Tac-${trip.code}.pdf` và `In`, chuẩn Dark Mode).
     - Đồng bộ fallback trong `handleDownloadTicket` (khi đơn chưa có file vé đính kèm) sang mở `handleOpenPdfModal(trip)`.
  3. **Fix lỗi biên dịch JSX do merge conflict (`packages/web/src/components/business-trip/BusinessTripChangesDiff.tsx`):**
     - Xóa 22 dòng thẻ mở JSX / `className` bản Light cũ bị nhân đôi phía trên bản Dark Mode từ commit merge `25e9d3b`.
- **Files Modified:**
  - `packages/web/src/app/(portal)/business-trip/page.tsx`
  - `packages/web/src/components/business-trip/BusinessTripChangesDiff.tsx`
  - `Plan/GEMINI.md`

---

## 🟢 DONE (Đã hoàn thành — Ngày 27/11/2026)

### ✅ Quét sâu & chuẩn hóa Dark Mode toàn bộ module `businesstrip` (đồng bộ EMS, dịu mắt, giữ nguyên Light Mode) (27/11/2026)
- **Trạng thái:** Hoàn thành (`🟢 DONE`) — Đã pass `tsc --noEmit` tại `packages/web` và quét sạch class nền sáng lạc tông.
- **Tóm tắt thay đổi đã thực hiện:**
  1. **Khối Changes Diff (`packages/web/src/components/business-trip/BusinessTripChangesDiff.tsx`):**
     - Trước đây toàn bộ khối Diff ("Trước khi sửa → Sau khi sửa") hoàn toàn thiếu `dark:` (`via-white`, `bg-white`, `bg-rose-50`, `bg-emerald-50`, `bg-amber-50`, `text-slate-900`). Đã chuẩn hóa toàn bộ sang nền tối phân tầng (`dark:from-slate-900/95`, `dark:bg-slate-950/60`, `dark:bg-rose-500/10`, `dark:bg-emerald-500/10`, `dark:bg-amber-500/10`, chữ pastel `dark:text-*-200/300`).
  2. **Trang Danh sách & Tab Báo cáo / Đối soát KPI (`page.tsx`, `BusinessTripAnalyticsDashboard.tsx`):**
     - Thêm `dark:[color-scheme:dark]` cho 3 `<select>` bộ lọc và 2 `<input type="date">` lọc thời gian; bổ sung `dark:text-*-400` và nền icon trầm `dark:bg-*-500/15` cho 4 thẻ KPI.
  3. **Form Tạo/Sửa (`new/page.tsx`) & Trang Chi tiết (`[id]/page.tsx`) & các Modal (`BusinessTripFulfillModal.tsx`, `BusinessTripChangeRequestModal.tsx`, `BusinessTripProvisionalTicketModal.tsx`):**
     - Thêm `dark:[color-scheme:dark]` cho toàn bộ `<input type="date">`, `<input type="datetime-local">`, `<select>` trên toàn module.
     - Bổ sung `dark:bg-slate-950` cho khung xem trước ảnh/PDF trong Modal xem Phiếu công tác và `dark:focus:border-turquoise` cho input trong `BusinessTripFulfillModal`.
     - Giữ nguyên nền trắng `bg-white text-slate-900` cho tờ giấy A4 trong `BusinessTripPdfModal` và vùng mã QR trong `BusinessTripMobileBoardingPass`.
- **Files Modified:**
  - `packages/web/src/app/(portal)/business-trip/page.tsx`
  - `packages/web/src/app/(portal)/business-trip/new/page.tsx`
  - `packages/web/src/app/(portal)/business-trip/[id]/page.tsx`
  - `packages/web/src/components/business-trip/BusinessTripAnalyticsDashboard.tsx`
  - `packages/web/src/components/business-trip/BusinessTripChangesDiff.tsx`
  - `packages/web/src/components/business-trip/BusinessTripFulfillModal.tsx`
  - `packages/web/src/components/business-trip/BusinessTripChangeRequestModal.tsx`
  - `packages/web/src/components/business-trip/BusinessTripProvisionalTicketModal.tsx`
  - `Plan/GEMINI.md`

### ✅ Fix UI phần "Ghi chú vé" từng chặng bay & đồng nhất thanh công cụ (`h-9`) trên trang Chi tiết (27/11/2026)
- **Trạng thái:** Hoàn thành (`🟢 DONE`) — Đã pass `tsc --noEmit` tại `packages/web`.
- **Tóm tắt thay đổi đã thực hiện:**
  1. **Tách khung Ghi chú vé riêng phía trên thanh nút (`packages/web/src/app/(portal)/business-trip/[id]/page.tsx`):**
     - Bỏ tự mở ô textarea trong thanh action bar; hiển thị ghi chú ở chế độ xem bằng khung mảnh vàng nhạt (`border-amber-200 bg-amber-50/70`) với icon Lucide `StickyNote` (bỏ emoji `📝`), nội dung `break-words` và nút nhỏ `Sửa` ở bên phải.
     - Chế độ sửa hiển thị ngang full-width (`<input type="text">` cao `h-9` + 2 nút `Lưu` / `Hủy` ngang hàng cao `h-9`), hỗ trợ `Enter` để lưu nhanh và `Esc` để hủy & khôi phục giá trị cũ.
  2. **Thanh action bar thẳng hàng ngang (`h-9`):**
     - Đồng nhất chiều cao `h-9` cho `Giá vé`, `Thêm ghi chú` (chỉ hiện khi chưa có ghi chú), `Đổi thông tin vé`, `Tải vé lên`.
- **Files Modified:**
  - `packages/web/src/app/(portal)/business-trip/[id]/page.tsx`
  - `Plan/GEMINI.md`

### ✅ Bổ sung nút "Tải xuống PDF" (xuất file `.pdf` thật) song song nút "In" trong `BusinessTripPdfModal` (27/11/2026)
- **Trạng thái:** Hoàn thành (`🟢 DONE`) — Đã pass `tsc --noEmit` tại `packages/web`.
- **Tóm tắt thay đổi đã thực hiện:**
  1. **Cài thư viện tạo PDF phía client (`packages/web/package.json`):**
     - Thêm `html2canvas-pro` (tương thích màu CSS hiện đại, không lỗi `oklch`/`lab`) và `jspdf`, load bằng dynamic `import()` khi bấm nút để không làm nặng initial bundle.
  2. **Tách 2 nút `Tải xuống PDF` & `In` (`packages/web/src/components/business-trip/BusinessTripPdfModal.tsx`):**
     - **Nút `Tải xuống PDF`:** Chụp đúng tờ phiếu A4 (`sheetRef`, độ nét `scale: 2`, giữ nguyên font tiếng Việt), chia trang A4 theo ranh giới `[data-pdf-section]` không cắt đôi bảng/chữ ký, tải trực tiếp file `Phieu-Cong-Tac-${trip.code || trip.id}.pdf`, kèm trạng thái loading (`Đang tạo PDF...`), disable chống bấm lặp và toast báo lỗi/thành công.
     - **Nút `In`:** Giữ nguyên luồng in chuẩn A4, bổ sung `-webkit-print-color-adjust: exact; print-color-adjust: exact;` để không mất màu nền khi in và tách từng email người duyệt theo dòng.
     - Chuẩn hóa null-safe (`itineraries`, `stays`, `participants`) và đồng bộ `Tổng Kinh Phí` = `sum(vé) + sum(phòng)` trên bản xem trước.
- **Files Modified:**
  - `packages/web/package.json`
  - `pnpm-lock.yaml`
  - `packages/web/src/components/business-trip/BusinessTripPdfModal.tsx`
  - `Plan/GEMINI.md`

### ✅ Tự động nạp (pre-fill) dữ liệu Vé & Lưu trú đã lưu vào Modal "Hành chính hoàn tất cấp dịch vụ" (27/11/2026)
- **Trạng thái:** Hoàn thành (`🟢 DONE`) — Đã pass `tsc --noEmit` tại `packages/web`.
- **Nguyên nhân gốc & Tóm tắt thay đổi:**
  1. **Đồng bộ lại state khi mở Modal (`packages/web/src/components/business-trip/BusinessTripFulfillModal.tsx`):**
     - Trước đây modal được mount sẵn trên trang Chi tiết và chỉ khởi tạo `useState` 1 lần, thiếu `useEffect` theo `[isOpen, trip]` nên không phản ánh dữ liệu vé/giá vé/tệp vé/lưu trú HC vừa lưu bên ngoài.
     - Đã bổ sung các helper `buildInitialItineraries`, `buildInitialStays`, `buildInitialCars` và `useEffect([isOpen, trip])` tự động hydrate lại toàn bộ state mới nhất mỗi khi mở Modal.
  2. **Khớp đầy đủ tên field & đồng bộ 2 chiều (`BusinessTripFulfillModal.tsx`):**
     - Đọc đầy đủ `pnr || bookingCode`, `flightCode || flightNumber || provisionalFlightNumber` (lọc placeholder), `ticketPrice ?? actualCost`, `ticketNote || adminNotes || provisionalNote`, và `ticketFileUrl || ticketAttachmentUrl || adminAttachments[itineraryId]` (hiển thị sẵn tên file đã tải bên ngoài).
     - Khi bấm Hoàn tất, gửi đồng bộ cả `pnr`/`bookingCode`, `flightCode`/`flightNumber`, `ticketPrice`/`actualCost`, bảo toàn ghi chú vé (`ticketNote`/`adminNotes`) & tệp vé đã tải trước đó (chỉ gửi `null` khi user chủ động bấm xóa), đồng thời so sánh email hành khách không phân biệt hoa/thường.
- **Files Modified:**
  - `packages/web/src/components/business-trip/BusinessTripFulfillModal.tsx`
  - `Plan/GEMINI.md`

### ✅ Fix triệt để lỗi mất file Phiếu công tác sau 45 phút, đồng bộ `UPLOAD_DIR` & cải thiện nút `Xem phiếu công tác` (27/11/2026)
- **Trạng thái:** Hoàn thành (`🟢 DONE`) — Đã pass `tsc --noEmit` cả `packages/api` và `packages/web`.
- **Nguyên nhân gốc & Tóm tắt thay đổi:**
  1. **Chặn background reaper xóa nhầm file Business Trip (`packages/api/src/lib/upload-lifecycle.ts`):**
     - Trước đây `foreignTripFormUrl` dùng `/api/upload` (tạo state `"pending"` 45 phút), trong khi `countAttachedUploadFile` chỉ đếm trong `prisma.requestAttachment` nên reaper tự `unlink` file Phiếu công tác sau 45 phút.
     - Đã mở rộng `countAttachedUploadFile` kiểm tra thêm `prisma.businessTripRequest.foreignTripFormUrl` và `prisma.businessTripItinerary.ticketFileUrl/ticketAttachmentUrl`.
  2. **Đồng bộ `UPLOAD_DIR` & Docker Volume (`packages/api/src/lib/upload-dir.ts`, `docker-compose*.yml`):**
     - Tạo `UPLOAD_DIR` dùng chung cho `index.ts`, `upload.ts`, `upload-lifecycle.ts`, `business-trip.routes.ts`, `business-trip.service.ts`; khai báo `UPLOAD_DIR: "/app/uploads"` trong `docker-compose.yml` và `docker-compose.dev.yml` khớp với persistent volumes `uploads-data:/app/uploads` và `uploads-dev-data:/app/uploads`.
  3. **Endpoint upload Phiếu công tác giữ đuôi file gốc (`packages/api/src/routes/business-trip.routes.ts`, `business-trip.controller.ts`):**
     - Thêm `POST /api/business-trips/upload-foreign-form` (Multer lưu `bt-form-<timestamp>-<random>.<ext>` vào `UPLOAD_DIR`, không chạy qua Redis pending reaper) và cập nhật `new/page.tsx`, `[id]/page.tsx` gọi endpoint mới này.
  4. **Cải thiện nút & Modal `Xem phiếu công tác` (`packages/web/src/app/(portal)/business-trip/[id]/page.tsx`):**
     - Xóa emoji `📄` lặp icon trên nút; bắt HTTP `404` để hiển thị toast `"Không tìm thấy tệp trên máy chủ, vui lòng tải lên lại"` (không mở tab JSON trắng); bổ sung nút `Tải xuống` trên header Modal xem trước.
- **Files Created / Modified:**
  - `packages/api/src/lib/upload-dir.ts` *(Created)*
  - `docker-compose.yml`
  - `docker-compose.dev.yml`
  - `packages/api/src/index.ts`
  - `packages/api/src/routes/upload.ts`
  - `packages/api/src/lib/upload-lifecycle.ts`
  - `packages/api/src/routes/business-trip.routes.ts`
  - `packages/api/src/controllers/business-trip.controller.ts`
  - `packages/api/src/services/business-trip.service.ts`
  - `packages/web/src/app/(portal)/business-trip/new/page.tsx`
  - `packages/web/src/app/(portal)/business-trip/[id]/page.tsx`
  - `Plan/GEMINI.md`

### ✅ Fix triệt để lỗi lùi dồn -7 tiếng (UTC ↔ GMT+7) khi Tạo/Sửa đơn & chỉ hiện Diff mục thực sự thay đổi (27/11/2026)
- **Trạng thái:** Hoàn thành (`🟢 DONE`) — Đã pass `tsc --noEmit` cả `packages/api` và `packages/web`.
- **Tóm tắt thay đổi đã thực hiện:**
  1. **Đồng bộ vòng đời ngày/giờ theo `Asia/Ho_Chi_Minh` (+07:00):**
     - `packages/web/src/app/(portal)/business-trip/new/page.tsx`: Thêm helper `toVnDatetimeLocal`, `toVnDateInput`, `toVnIsoWithOffset` (dùng `Intl.DateTimeFormat(..., { timeZone: "Asia/Ho_Chi_Minh" })`); bỏ `.slice(0, 16)` và `.split("T")[0]` trực tiếp trên chuỗi UTC trong `loadEditData`, gửi `departureTime` kèm `+07:00` trong `handleSubmit`, hiển thị `timeDisp` theo `Asia/Ho_Chi_Minh`.
     - `packages/web/src/app/(portal)/business-trip/[id]/page.tsx` & `BusinessTripPdfModal.tsx`: Chuyển `toDatetimeLocalValue`, `formatDate`/`formatDateOnly`, `fmtDateTime`/`fmtDateOnly` và payload `estimatedTime` sang `Asia/Ho_Chi_Minh` + offset `+07:00`.
     - `packages/api/src/services/business-trip.service.ts`: `parseSafeDate` tự gắn `+07:00` cho chuỗi ISO thiếu timezone (tránh Docker container UTC hiểu nhầm), `buildBusinessTripSnapshot` & `formatShortDateTime` chuẩn hóa theo `Asia/Ho_Chi_Minh`.
     - `packages/api/src/workers/business-trip-email.helper.ts`: Cố định `timeZone: "Asia/Ho_Chi_Minh"` cho `formatDate`, `formatDateOnly`, `formatDepartureShort`.
  2. **Chuẩn hóa Diff `previousSnapshot` — ẩn hoàn toàn mục không thay đổi:**
     - `packages/api/src/services/business-trip.service.ts` (`summarizeSnapshotChanges`): Chuẩn hóa `.trim()` (coi `null`/`undefined`/`""` bằng nhau), so sánh `departureTime` theo phút ở `Asia/Ho_Chi_Minh`, `dateOfBirth`/`checkInDate`/`checkOutDate` theo `YYYY-MM-DD` VN và `stayType` (`OFFICIAL_HOUSE` ↔ `PUBLIC_HOUSE`).
     - `packages/web/src/components/business-trip/BusinessTripChangesDiff.tsx`: Cố định `timeZone: "Asia/Ho_Chi_Minh"`, chuẩn hóa text/`.trim()`, `departureRegion` (`NORTH`/`CENTRAL`/`SOUTHERN` → `"Trong nước"`), `stayType` (`PUBLIC_HOUSE`/`OFFICIAL_HOUSE` → `"Nhà công vụ"`) trước khi so sánh — không còn hiện dòng diff giả.
     - `packages/api/src/workers/business-trip-email.helper.ts`: Chuẩn hóa `changesSummary` nhận cả `string` lẫn `string[]` (lọc rỗng, join `" | "`).
- **Files Modified:**
  - `packages/web/src/app/(portal)/business-trip/new/page.tsx`
  - `packages/web/src/app/(portal)/business-trip/[id]/page.tsx`
  - `packages/web/src/components/business-trip/BusinessTripPdfModal.tsx`
  - `packages/web/src/components/business-trip/BusinessTripChangesDiff.tsx`
  - `packages/api/src/services/business-trip.service.ts`
  - `packages/api/src/workers/business-trip-email.helper.ts`
  - `Plan/GEMINI.md`

---

## 🟢 DONE (Đã hoàn thành — Ngày 26/11/2026)

### ✅ Bảo toàn dữ liệu Vé & Lưu trú của Hành chính khi sửa đơn, đồng bộ `actualCost`, fix SWR cache "Yêu cầu sửa" & thêm nút Sửa/Lưu Lưu trú (26/11/2026)
- **Trạng thái:** Hoàn thành (`🟢 DONE`) — Đã pass `tsc --noEmit` cả `packages/api` và `packages/web`.
- **Tóm tắt thay đổi đã thực hiện:**
  1. **Backend — Diff theo `id` thay `deleteMany` & đồng bộ `actualCost` (`packages/api/src/services/business-trip.service.ts`):**
     - Trong `updateBusinessTrip`, thay `deleteMany` + `createMany` toàn bộ cho `itineraries` và `stays` bằng đối chiếu theo `id`: chỉ xóa bản ghi bị gỡ khỏi form, tạo mới bản ghi chưa có `id`, và với bản ghi khớp `id` chỉ `update` các trường nhân viên được sửa — bảo toàn 100% dữ liệu Hành chính đã nhập (`flightCode`, `pnr`, `bookingCode`, `ticketPrice`, `actualCost`, `ticketNote`, `ticketFileUrl`, `confirmedHotelName`, `adminNotes`, `officialHouseBedId`...).
     - Ngay cuối transaction của `updateBusinessTrip`, tính lại `actualCost = sum(itineraries) + sum(stays) + sum(approved changeRequests)` và ghi vào `BusinessTripRequest.actualCost` để Tổng Kinh Phí luôn khớp 100% chi tiết.
  2. **Frontend — Đồng bộ SWR cache sau sửa / gửi lại từ `REQUEST_UPDATE` (`packages/web/src/app/(portal)/business-trip/new/page.tsx`):**
     - Dùng `useSWRConfig().mutate` để cập nhật & invalidate đồng thời cache `/api/business-trips/:id` và danh sách `/api/business-trips*` (kèm `router.refresh()`) trước khi điều hướng về trang Chi tiết.
  3. **Frontend — Khóa/mở input & nút `Sửa` / `Lưu` kế bên nhau cho Xác nhận Lưu trú (`packages/web/src/app/(portal)/business-trip/[id]/page.tsx`):**
     - Bổ sung state `editingStayIds` theo từng `stay.id` (đã lưu thì tự khóa 3 input để tránh sửa nhầm, kể cả sau F5; chưa lưu hoặc bấm `Sửa` thì mở khóa), đặt 2 nút `Sửa` và `Lưu` cạnh nhau ở góc dưới bên phải mỗi điểm lưu trú (chỉ hiển thị với `isAdminOrHC` khi đơn chưa `CONFIRMED`/`CANCELLED`/`REJECTED`), sau khi bấm `Lưu` thành công tự `mutate()` cập nhật `Tổng Kinh Phí` và khóa input lại.
- **Files Modified:**
  - `packages/api/src/services/business-trip.service.ts`
  - `packages/web/src/app/(portal)/business-trip/new/page.tsx`
  - `packages/web/src/app/(portal)/business-trip/[id]/page.tsx`
  - `Plan/GEMINI.md`

### ✅ Fix lỗi thêm Người đi cùng bị biến mất khi ở chế độ Chỉnh sửa đơn (`?edit=ID`) (26/11/2026)
- **Trạng thái:** Hoàn thành (`🟢 DONE`) — Đã pass `tsc --noEmit` cả `packages/web` và `packages/api`.
- **Nguyên nhân gốc & Tóm tắt thay đổi:**
  1. **Khóa hydrate 1 lần theo `editId` (`packages/web/src/app/(portal)/business-trip/new/page.tsx`):**
     - `useEffect` nạp dữ liệu đơn cũ trước đây phụ thuộc `[editId, toast, router]` và không có cờ khóa hydrate. Do `ToastProvider` tạo tham chiếu `toast` mới mỗi lần render (khi hiển thị/tự tắt toast `"Đã tự động điền thông tin của ..."`), `useEffect` tự chạy lại `loadEditData()`, gọi lại `GET /api/business-trips/:id` và ghi đè toàn bộ state `participants` về dữ liệu cũ từ DB làm mất người vừa thêm.
     - Đã thêm `hydratedTripIdRef` (chỉ hydrate đúng 1 lần cho mỗi `editId`), bọc `toastRef` / `routerRef` và rút dependency của `useEffect` về `[editId]`.
  2. **Chống stale closure & ổn định `key` hành khách (`packages/web/src/app/(portal)/business-trip/new/page.tsx`):**
     - Bổ sung `_clientKey` ổn định cho từng hành khách (`ParticipantFormItem`), dùng `participantsRef` trong `handleAutoFillByEmail` và `removeParticipant` để luôn đối chiếu đúng hành khách theo `_clientKey` và đọc danh sách email mới nhất khi đồng bộ sang Khối 3 (Chặng bay) & Khối 4 (Lưu trú); strip `_clientKey` trước khi gửi payload.
     - Đổi `key={idx}` sang `key={p._clientKey || p.id || idx}` (Khối 2) và dùng `pax.clientKey` tại Khối 3 & Khối 4.
  3. **Kiểm tra đồng bộ Backend (`packages/api/src/services/business-trip.service.ts`):**
     - `updateBusinessTrip` dùng `deleteMany` + `createMany` cho toàn bộ mảng `input.participants`, `input.itineraries`, `input.stays` và schema `participantInputSchema` cho phép `id` optional → lưu đầy đủ người mới thêm và liên kết email hành khách, không cần sửa BE.
- **Files Modified:**
  - `packages/web/src/app/(portal)/business-trip/new/page.tsx`
  - `Plan/GEMINI.md`

### ✅ Fix crash runtime `ReferenceError: isForeignTrip is not defined` (và biến `p0` thiếu khai báo) trên trang Chi tiết `businesstrip` (26/11/2026)
- **Trạng thái:** Hoàn thành (`🟢 DONE`) — Đã pass `tsc --noEmit` tại `packages/web`.
- **Tóm tắt thay đổi đã thực hiện:**
  1. **Trang Chi tiết (`packages/web/src/app/(portal)/business-trip/[id]/page.tsx`):**
     - Khôi phục khai báo `const p0 = trip.participants?.[0];` và `const isForeignTrip = trip.departureRegion === "ABROAD" || trip.administrativeRegion === "ABROAD" || Boolean(trip.foreignTripFormUrl) || Number(trip.totalSteps) >= 3;` ngay đầu hàm `resolveThreeLevelApprovalFlow` (trước mọi vị trí sử dụng tại các dòng 249, 260, 272, 328, 352, 376, 394).
- **Files Modified:**
  - `packages/web/src/app/(portal)/business-trip/[id]/page.tsx`
  - `Plan/GEMINI.md`

### ✅ Khóa quyền "Chỉnh sửa đơn" ngay sau khi đơn đã được duyệt Cấp 1 (FE + BE) (26/11/2026)
- **Trạng thái:** Hoàn thành (`🟢 DONE`) — Đã pass `tsc --noEmit` cả `packages/api` và `packages/web`.
- **Tóm tắt thay đổi đã thực hiện:**
  1. **Backend (`packages/api/src/services/business-trip.service.ts`):**
     - Siết chặt `updateBusinessTrip` (dùng chung cho `PATCH /api/business-trips/:id` và `POST /api/business-trips/:id/resubmit`): chỉ cho phép sửa khi `DRAFT`, `WAITING_FOR_APPROVAL && currentStep === 1`, `REQUEST_UPDATE`, hoặc `REJECTED`; chặn cứng trả `400 Bad Request` cho mọi trường hợp đã qua duyệt Cấp 1 (`currentStep !== 1`, kể cả Admin gọi thẳng API), không ảnh hưởng các API nghiệp vụ riêng của Hành chính.
  2. **Frontend — Trang Chi tiết (`packages/web/src/app/(portal)/business-trip/[id]/page.tsx`):**
     - Thêm biến `canEditTrip` (`(isOwner || isAdminOrHC) && (DRAFT | REQUEST_UPDATE | REJECTED | (WAITING_FOR_APPROVAL && currentStep === 1))`) và gắn cho nút `Chỉnh sửa đơn` trong menu `...`, ẩn hoàn toàn ngay khi Cấp 1 đã phê duyệt.
  3. **Frontend — Form Edit (`packages/web/src/app/(portal)/business-trip/new/page.tsx`):**
     - Khi mở trực tiếp `/business-trip/new?edit=ID` của đơn không thuộc 4 trạng thái cho phép sửa, hiển thị toast `"Đơn đã được phê duyệt Cấp 1, không thể chỉnh sửa"` và tự động điều hướng về `/business-trip/:id`.
- **Files Modified:**
  - `packages/api/src/services/business-trip.service.ts`
  - `packages/web/src/app/(portal)/business-trip/[id]/page.tsx`
  - `packages/web/src/app/(portal)/business-trip/new/page.tsx`
  - `Plan/GEMINI.md`

### ✅ Fix lỗi bị chặn đòi nhập Chặng 2 khi lưu thông tin vé riêng cho Chặng 1 (26/11/2026)
- **Trạng thái:** Hoàn thành (`🟢 DONE`) — Đã pass `tsc --noEmit` cả `packages/web` và `packages/api`.
- **Tóm tắt thay đổi đã thực hiện:**
  1. **Modal "Đổi thông tin vé" (`packages/web/src/app/(portal)/business-trip/[id]/page.tsx`):**
     - Chế độ sửa 1 chặng (`focusedItineraryId`): chỉ validate & gọi `PATCH /api/business-trips/:id/itineraries/:itineraryId` cho đúng chặng đang chọn, không duyệt các chặng khác.
     - Chế độ sửa nhiều chặng: lưu từng phần — bỏ qua chặng chưa nhập gì; chỉ yêu cầu `Flight Code` hoặc `PNR` cho chặng người dùng đã điền thông tin (so sánh `ticketNote`/`estimatedTime` với giá trị ban đầu `initialTicketNote`/`initialEstimatedTime`), hoặc báo lỗi nếu tất cả đều trống.
     - Gỡ thuộc tính HTML5 `required` khỏi 2 input `flightCode` và `pnr` để trình duyệt không chặn submit khi chặng khác để trống hoặc khi chỉ nhập 1 trong 2 mã.
  2. **Kiểm tra đồng bộ Backend (`business-trip.controller.ts`, `business-trip.service.ts`, `business-trip.validation.ts`):**
     - Endpoint `PATCH /api/business-trips/:id/itineraries/:itineraryId` chỉ cập nhật đúng `itineraryId` được gửi lên, không ghi đè các chặng khác và chấp nhận payload từng chặng.
- **Files Modified:**
  - `packages/web/src/app/(portal)/business-trip/[id]/page.tsx`
  - `Plan/GEMINI.md`

### ✅ Gỡ bỏ logic Validate hạn CCCD / Passport theo ngày chuyến đi & cảnh báo < 6 tháng (26/11/2026)
- **Trạng thái:** Hoàn thành (`🟢 DONE`) — Đã pass `tsc --noEmit` cả `packages/api` và `packages/web`.
- **Tóm tắt thay đổi đã thực hiện:**
  1. **Backend (`packages/api/src/validations/business-trip.validation.ts`):**
     - Xóa helper `extractDateOnly`, `computeTripEndDate` và logic chặn cứng `Hạn CCCD/Passport < Ngày kết thúc chuyến đi` (và `< hôm nay`) trong `.superRefine` của `createBusinessTripSchema` và `updateBusinessTripSchema`.
     - Giữ nguyên rule bắt buộc nhập `CCCD / Passport` và `Hạn CCCD` (không để trống) trong `participantInputSchema`.
  2. **Frontend (`packages/web/src/app/(portal)/business-trip/new/page.tsx`):**
     - Xóa `tripEndDate`, `todayDateStr`, `getCccdExpiryValidation`, logic chặn submit hết hạn trong `handleSubmit`, cảnh báo đỏ inline và cảnh báo vàng mềm Passport `< 6 tháng` khi đi `Nước ngoài`.
     - Giữ nguyên validation bắt buộc nhập `CCCD / Passport` và `Hạn CCCD`.
- **Files Modified:**
  - `packages/api/src/validations/business-trip.validation.ts`
  - `packages/web/src/app/(portal)/business-trip/new/page.tsx`
  - `Plan/GEMINI.md`

### ✅ Kiểm thử tự động toàn bộ luồng Email module `businesstrip` & Fix 3 lỗi nhỏ (26/11/2026)
- **Trạng thái:** Hoàn thành (`🟢 DONE`) — `17/17 PASS`, pass `tsc --noEmit` tại `packages/api`, đã dọn sạch 100% dữ liệu seed trong DB và xóa script test tạm.
- **Tóm tắt thay đổi đã thực hiện:**
  1. **Chống BullMQ nuốt mail từ chối lần 2 sau Resubmit (`packages/api/src/services/business-trip.service.ts`):**
     - Bổ sung `rejectCycle = countLogs(updatedTrip.approvalLogs, "REJECTED")` vào `jobId` của `bt-rejected` (`bt-${trip.id}-rejected-c${rejectCycle}`).
  2. **Đồng bộ số hành khách & badge trạng thái trên mail đa hành khách (`packages/api/src/workers/business-trip-email.helper.ts`):**
     - Đếm số hành khách theo `(trip.participants ?? []).length || uniqueEmails.length` trong `handleBusinessTripMultiPassengersNotify` (không cộng nhầm người tạo đơn khi đặt hộ).
     - Truyền đúng `status` (`PENDING_MANAGER`/`PENDING_BOD`/`PENDING_L3`/`CONFIRMED`) và `step: currentStep` vào `renderBody` & `sendBtMail` để badge hiển thị khớp cấp duyệt hiện tại khi Resubmit.
  3. **Dọn dẹp:** Xóa file script kiểm thử tạm `packages/api/src/scripts/test-bt-email-flow.ts` sau khi chạy verify xong; giữ 22 file preview HTML tại `C:\tmp\bt-mail-preview\`.
- **Files Modified / Deleted:**
  - `packages/api/src/services/business-trip.service.ts` *(Modified)*
  - `packages/api/src/workers/business-trip-email.helper.ts` *(Modified)*
  - `packages/api/src/scripts/test-bt-email-flow.ts` *(Deleted)*
  - `Plan/GEMINI.md` *(Modified)*

### ✅ Quét & Fix triệt để lỗi tràn khung, che chữ, cắt số tiền toàn module `businesstrip` (26/11/2026)
- **Trạng thái:** Hoàn thành (`🟢 DONE`) — Đã pass `tsc --noEmit` tại `packages/web`.
- **Tóm tắt thay đổi đã thực hiện:**
  1. **Trang Chi tiết (`[id]/page.tsx`):**
     - Khung `TỔNG KINH PHÍ`: chuyển Card 1 sang `flex-col lg:flex-row` với bề rộng khung kinh phí `lg:w-[270px] xl:w-[295px] lg:shrink-0 min-w-fit`, bỏ hoàn toàn `truncate` khỏi số tiền (`text-xl xl:text-2xl font-black tabular-nums whitespace-nowrap`) để hiển thị trọn vẹn số tiền đến hàng trăm triệu.
     - Cột phải `TIẾN TRÌNH DUYỆT 3 CẤP & HÀNH CHÍNH`: thêm `whitespace-nowrap shrink-0` cho `#BT-...` trên header; thay `break-all` ở danh sách email người duyệt bằng tách từng email mỗi dòng với `break-words` tránh gãy giữa từ.
     - Card Chặng bay, Lưu trú & Ghi chú: bổ sung `min-w-0 break-words` và `flex-wrap` chống vỡ khung khi tên sân bay/khách sạn/ghi chú dài; chuẩn hóa modal Đổi vé & Xem trước Phiếu công tác sang `max-w-[95vw] max-h-[85vh]`.
  2. **Trang Danh sách (`page.tsx`):**
     - Bỏ `truncate` ở 4 KPI cards (đặc biệt `Tổng Kinh Phí trang này`) và cột `TỔNG KINH PHÍ` (tăng cột từ `10%` lên `11%`, dùng `whitespace-nowrap tabular-nums`); chuyển thanh Tabs sang `flex-wrap` sạch sẽ.
  3. **Trang Track (`track/[id]/page.tsx`) & Form Tạo mới (`new/page.tsx`):**
     - Bổ sung `flex-wrap`, `min-w-0`, `break-words`, `max-w-full` + `truncate` cho chip hành khách, header chặng bay, thẻ lưu trú và danh sách hành khách trên mobile `375px` & desktop `1366px`.
  4. **Các Modal (`BusinessTripFulfillModal`, `BusinessTripPdfModal`, `BusinessTripApprovalModal`, `BusinessTripChangeRequestModal`, `BusinessTripProvisionalTicketModal`):**
     - Chuẩn hóa kích thước `w-full max-w-[95vw] max-h-[85vh]` + cuộn dọc body để không khuất nút Lưu/Đóng trên laptop `768px` height; gỡ `break-all` ở email người duyệt trong `BusinessTripPdfModal`.
- **Files Modified:**
  - `packages/web/src/app/(portal)/business-trip/[id]/page.tsx`
  - `packages/web/src/app/(portal)/business-trip/page.tsx`
  - `packages/web/src/app/(portal)/business-trip/track/[id]/page.tsx`
  - `packages/web/src/app/(portal)/business-trip/new/page.tsx`
  - `packages/web/src/components/business-trip/BusinessTripFulfillModal.tsx`
  - `packages/web/src/components/business-trip/BusinessTripPdfModal.tsx`
  - `packages/web/src/components/business-trip/BusinessTripApprovalModal.tsx`
  - `packages/web/src/components/business-trip/BusinessTripChangeRequestModal.tsx`
  - `packages/web/src/components/business-trip/BusinessTripProvisionalTicketModal.tsx`
  - `Plan/GEMINI.md`

### ✅ Tối ưu layout bảng Danh sách chuyến công tác vừa khít khung màn hình Desktop (26/11/2026)
- **Trạng thái:** Hoàn thành (`🟢 DONE`) — Đã pass `tsc --noEmit` tại `packages/web`.
- **Tóm tắt thay đổi đã thực hiện:**
  1. **Khóa bố cục bảng `table-fixed` vừa khít trên Desktop (`>= 1280px`):**
     - Chuyển bảng sang `w-full min-w-[1080px] xl:min-w-0 table-fixed` kết hợp `<colgroup>` cố định 8 cột (`Mã đơn 10%`, `Tiêu đề/Mục đích auto ~15-17%`, `Người đề xuất/Đơn vị 14%`, `Thành viên 11%`, `Lộ trình & Ngày đi 14%`, `Tổng Kinh Phí 10%`, `Trạng thái & Xuất vé 13%`, `Thao tác nhanh 138px`), giảm padding ô xuống `px-2.5 py-3` (`px-2` cho cột Thao tác nhanh).
     - Áp dụng `truncate` + `title` tooltip cho tiêu đề/mục đích, người đề xuất/đơn vị, lộ trình/lưu trú; cho phép badge dịch vụ (`Vé`/`Lưu trú`/`Xe`) và cột `Trạng thái & Xuất vé` wrap gọn thay vì đẩy ngang làm phình bảng; thu gọn padding nút `PDF` và `Chi tiết >` (`px-1.5 py-1`) đảm bảo không bao giờ bị cắt.
  2. **Đồng bộ thanh tìm kiếm & bộ lọc:**
     - Chuyển thanh lọc sang `flex-wrap` hợp lý để ô tìm kiếm, 3 dropdown và nút `Đặt lại` không bị tràn khung ở mọi độ phân giải.
- **Files Modified:**
  - `packages/web/src/app/(portal)/business-trip/page.tsx`
  - `Plan/GEMINI.md`

### ✅ Hoàn thiện Nhóm 1 sau kiểm toán toàn diện module `businesstrip` (Bảo mật file, Validation đa chặng, Chống bắn trùng mail, Resubmit đơn `REJECTED`, Đồng bộ hiển thị) (26/11/2026)
- **Trạng thái:** Hoàn thành (`🟢 DONE`) — Đã pass `tsc --noEmit` cả `packages/api` và `packages/web`.
- **Tóm tắt thay đổi đã thực hiện:**
  1. **Bảo vệ truy cập file chứng từ (`foreignTripFormUrl` & vé PDF):**
     - Thêm endpoint xác thực & phân quyền `GET /api/business-trips/:id/files?url=/uploads/...&download=0|1` (tái sử dụng IDOR guard của `getBusinessTripById`: Owner / Hành khách / Người duyệt / HC / Admin, chống path traversal, kiểm tra file thuộc đơn, sniff MIME type).
     - Chặn truy cập công khai trực tiếp vào `/uploads/bt-*` tại `packages/api/src/index.ts` (trả `403`); gỡ `foreignTripFormUrl` khỏi API public `getBusinessTripForTracking` (`/track/:id`).
     - Bổ sung header `X-Frame-Options: SAMEORIGIN` & `CSP frame-ancestors 'self'` cho `/api/business-trips/:id/files` trong `packages/web/next.config.mjs`.
     - Chuyển toàn bộ link xem/tải file ở Detail (`[id]/page.tsx`), List (`page.tsx`), PDF (`BusinessTripPdfModal.tsx`) và Email (`business-trip-email.helper.ts`) sang endpoint có auth.
  2. **Sửa validation giờ bay chiều về cho đơn tách nhiều chặng (>2 chặng):**
     - Nâng cấp kiểm tra giờ bay chiều về ở cả FE (`invalidReturnLegIndices` trong `new/page.tsx`) lẫn Zod BE (`findInvalidReturnFlight` trong `business-trip.validation.ts`) đối chiếu từng chặng `isReturnTrip` với chặng đi tương ứng theo nhóm hành khách (không còn hard-code chỉ kiểm tra `itineraries[1]` vs `itineraries[0]`).
     - Dọn thông báo Zod cũ bỏ `"Điều xe công tác"`; hủy toàn bộ debounce timer `>= idx` khi xóa hành khách ở giữa.
  3. **Chống bắn trùng Email Hoàn tất & khóa sửa sau `CONFIRMED`:**
     - Bổ sung `assertNotConfirmed` cho `adminUploadTickets` và `deleteAdminAttachment` trong `business-trip.service.ts`; gỡ trạng thái `CONFIRMED` khỏi `canAdminUpload` trên `[id]/page.tsx`.
  4. **Luồng `Resubmit` đơn bị từ chối (`REJECTED`):**
     - Cho phép chủ đơn / Admin chỉnh sửa & gửi lại đơn `REJECTED` qua `POST /api/business-trips/:id/resubmit`: reset sạch `status = WAITING_FOR_APPROVAL`, `currentStep = 1`, xóa `adminAttachments`/`provisionalTicketSentAt`/`previousSnapshot`/`revisionReason` cũ, ghi log `RESUBMITTED` và đẩy email duyệt Cấp 1 theo cycle mới.
     - Bổ sung nút `"Chỉnh sửa & Gửi lại"` cho đơn `REJECTED` trên `[id]/page.tsx` và banner lý do từ chối trên `new/page.tsx`.
  5. **Đồng bộ hiển thị người duyệt nhiều hành khách, tên 5 TP trên PDF & `/track/:id`:**
     - Gom danh sách unique `lineManagerEmail` / `deptHeadEmail` của toàn đoàn trên Timeline trang Detail (`[id]/page.tsx`) và PDF (`BusinessTripPdfModal.tsx`).
     - Bổ sung `STAY_PROVINCE_LABELS` vào `BusinessTripPdfModal.tsx` để không in mã ngắn `HN`/`HCM`, rút gọn nút In/Tải PDF trên mobile 375px.
     - Bổ sung `confirmedHotelName` & `bookingCode` của `stays` vào `getBusinessTripForTracking`.
- **Files Modified:**
  - `packages/api/src/index.ts`
  - `packages/api/src/routes/business-trip.routes.ts`
  - `packages/api/src/controllers/business-trip.controller.ts`
  - `packages/api/src/validations/business-trip.validation.ts`
  - `packages/api/src/services/business-trip.service.ts`
  - `packages/api/src/workers/business-trip-email.helper.ts`
  - `packages/web/next.config.mjs`
  - `packages/web/src/app/(portal)/business-trip/page.tsx`
  - `packages/web/src/app/(portal)/business-trip/new/page.tsx`
  - `packages/web/src/app/(portal)/business-trip/[id]/page.tsx`
  - `packages/web/src/components/business-trip/BusinessTripPdfModal.tsx`
  - `Plan/GEMINI.md`

---

## 🟢 DONE (Đã hoàn thành — Ngày 23/11/2026)

### ✅ Khắc phục toàn bộ lỗi FAIL & WARN từ đợt Kiểm toán logic module `businesstrip` (Đợt 20/11 + 23/11) (23/11/2026)
- **Trạng thái:** Hoàn thành (`🟢 DONE`) — Đã pass `tsc --noEmit` cả `packages/api` và `packages/web`.
- **Tóm tắt thay đổi đã thực hiện:**
  1. **Đồng bộ Tổng Kinh Phí trên List & KPI (`packages/web/src/app/(portal)/business-trip/page.tsx`, `[id]/page.tsx`, `business-trip.service.ts`):**
     - Thẻ KPI `"Tổng Kinh Phí trang này"` và cột `"Tổng Kinh Phí"` trên trang danh sách ưu tiên hiển thị `actualCost` (chỉ fallback `totalEstimateCost` khi `actualCost = 0`), khớp với Detail/PDF/Excel/Email.
     - Trang Detail cập nhật dòng chú thích dưới Tổng Kinh Phí hiển thị rõ cả phần Vé & Lưu trú; `adminUploadTickets` luôn gọi `recalculateActualCost(tripId)` khi `submitComplete = true`.
  2. **Fix lỗi sai tỉnh hiển thị khi chọn `Khách sạn` nội địa (`new/page.tsx`, `[id]/page.tsx`, `business-trip-email.helper.ts`):**
     - Khi chọn/đổi loại hình `Khách sạn` hoặc chọn tỉnh/TP qua `AirportCityCombobox`, tự xóa `st.province = ""` và gửi `province: null` lên BE (tránh giữ mặc định `"HN"` gây hiển thị nhầm `Tp.Hà Nội` cho khách sạn ở tỉnh khác).
     - Trang Detail (`[id]/page.tsx`) & Email (`business-trip-email.helper.ts`) ưu tiên `st.location` cho `HOTEL`, đồng thời chống lặp `[Tp.Hà Nội] Tp.Hà Nội` cho `PUBLIC_HOUSE`.
  3. **Validate CCCD nội địa & Fix upload vé trong `FulfillModal` (`new/page.tsx`, `BusinessTripFulfillModal.tsx`):**
     - FE `handleSubmit` kiểm tra bắt buộc `CCCD / Passport` cho cả đơn Trong nước & Nước ngoài (khớp BE).
     - `BusinessTripFulfillModal.tsx` dùng `crypto.randomUUID()` cho `fileIds` khi gọi `/api/upload` và loại bỏ fallback URL giả `/uploads/ticket-...`.
  4. **Dọn sạch hành khách khi xóa ở Khối 2 & edge case đa chặng (`new/page.tsx`, `business-trip.validation.ts`):**
     - `removeParticipant` dọn email không phân biệt hoa/thường và dịch lại token tạm `PAX_#` cho cả Khối 3 & Khối 4.
     - Kiểm tra giờ chiều về sớm hơn chiều đi chỉ áp dụng khi `itineraries[1].isReturnTrip === true` (tránh chặn nhầm 2 chặng đi tách riêng của đoàn).
  5. **Dọn gọn phụ (`business-trip.service.ts`, `BusinessTripPdfModal.tsx`):**
     - Xóa tham số thừa `BT_TX_OPTIONS` trong `trips.forEach` của `exportBusinessTripExcel`.
     - Format tiếng Việt cho `trip.status` trong Modal Preview của `BusinessTripPdfModal.tsx`.
- **Files Modified:**
  - `packages/web/src/app/(portal)/business-trip/page.tsx`
  - `packages/web/src/app/(portal)/business-trip/new/page.tsx`
  - `packages/web/src/app/(portal)/business-trip/[id]/page.tsx`
  - `packages/web/src/components/business-trip/BusinessTripFulfillModal.tsx`
  - `packages/web/src/components/business-trip/BusinessTripPdfModal.tsx`
  - `packages/api/src/validations/business-trip.validation.ts`
  - `packages/api/src/services/business-trip.service.ts`
  - `packages/api/src/workers/business-trip-email.helper.ts`
  - `Plan/GEMINI.md`

### ✅ Autocomplete Địa điểm lưu trú (Khách sạn) tái sử dụng dữ liệu Sân bay (Trong nước & Nước ngoài) (23/11/2026)
- **Trạng thái:** Hoàn thành (`🟢 DONE`) — Chỉ sửa FE, giữ nguyên DB/BE/Email và logic auto-fill từ chặng bay.
- **Tóm tắt thay đổi đã thực hiện:**
  1. **Tạo helper gợi ý dùng chung (`packages/web/src/lib/business-trip-stay-autofill.ts`):**
     - Bổ sung `buildStayLocationOptions(departureRegion, worldAirports)` trích xuất & khử trùng lặp (`unique`) trực tiếp từ danh sách sân bay (`BT_AIRPORTS` + `worldAirports`):
       - **Trong nước (`DOMESTIC`):** Ưu tiên 5 TP lớn (`Tp. Hồ Chí Minh`, `Tp. Hà Nội`, `Tp. Đà Nẵng`, `Tp. Hải Phòng`, `Tp. Vũng Tàu`), các tỉnh/TP từ sân bay nội địa (`Khánh Hòa (Nha Trang)`, `Lâm Đồng (Đà Lạt)`, `Kiên Giang (Phú Quốc)`, `Quảng Ninh`...) và bổ sung các tỉnh công tác chưa có sân bay (`Bình Dương`, `Đồng Nai`, `Long An`, `Bắc Ninh`...).
       - **Nước ngoài (`ABROAD`):** Toàn bộ `Thành phố, Quốc gia` từ danh sách sân bay quốc tế (`Singapore`, `Tokyo, Nhật Bản`, `New York, Mỹ`, `Bangkok, Thái Lan`, `Seoul, Hàn Quốc`...) khớp 100% format của `extractStayCityFromAirport`.
  2. **Nâng cấp Combobox tìm kiếm không dấu (`packages/web/src/components/business-trip/AirportCityCombobox.tsx`):**
     - Bổ sung `normalizeSearchText` hỗ trợ tìm kiếm tiếng Việt có dấu & không dấu (vd: `ha noi`, `nha trang`, `nhat ban`), thêm prop `dataTestId`, giữ nguyên free-text fallback & virtualization.
  3. **Cập nhật Form Tạo mới / Chỉnh sửa (`packages/web/src/app/(portal)/business-trip/new/page.tsx`):**
     - Thay `<input>` text thuần ở ô **"Tỉnh / Thành phố lưu trú"** (khi chọn `Khách sạn` / `Nước ngoài`, kể cả khi tắt Vé máy bay) bằng `AirportCityCombobox` dùng `stayLocationOptions` lọc tự động theo Khối 1 (`Trong nước` / `Nước ngoài`), tự đặt `locationDirty = true` khi chọn/gõ tay.
     - Giữ nguyên dropdown cố định 5 TP cho `Nhà công vụ` (và khóa `Nhà công vụ` khi đi Nước ngoài).
- **Files Modified:**
  - `packages/web/src/lib/business-trip-stay-autofill.ts`
  - `packages/web/src/components/business-trip/AirportCityCombobox.tsx`
  - `packages/web/src/app/(portal)/business-trip/new/page.tsx`
  - `Plan/GEMINI.md`

### ✅ Tự động ghi nhớ & điền lại thông tin Hành khách theo Email (Khối 2) (23/11/2026)
- **Trạng thái:** Hoàn thành (`🟢 DONE`) — Không cần migrate DB (`BusinessTripParticipant` đã có đủ cột & `@@index([businessEmail])`).
- **Tóm tắt thay đổi đã thực hiện:**
  1. **Backend (`packages/api/src/services/business-trip.service.ts`):**
     - Nâng cấp `getEmployeeByEmail` (endpoint đã đặt sau `requireAuth`): chuẩn hóa `email.trim().toLowerCase()`, kết hợp tra cứu Workday (`assetEmployee`/`user`) + lịch sử hành khách gần nhất (`businessTripParticipant`, `orderBy: { createdAt: "desc" }`).
     - Trả về cờ `source: "WORKDAY" | "HISTORY" | "MERGED"`: ưu tiên thông tin nhân sự Workday và bổ sung các trường còn thiếu (`dateOfBirth`, `idCardNumber`/`passportNumber`, `cccdExpiryDate`, `lineManagerEmail`, `deptHeadEmail`, ...) từ lịch sử gần nhất; trường hợp email ngoài / chưa đồng bộ Workday trả về toàn bộ từ lịch sử (`HISTORY`).
     - Chuẩn hóa lưu `businessEmail` chữ thường trong `createBusinessTrip` & `updateBusinessTrip` để đồng bộ cho cả bản nháp và đơn gửi duyệt.
  2. **Frontend (`packages/web/src/types/business-trip.ts`, `packages/web/src/app/(portal)/business-trip/new/page.tsx`):**
     - Bổ sung `source?: "WORKDAY" | "HISTORY" | "MERGED"` vào `BusinessTripEmployeeLookupResult`.
     - Thêm debounce lookup (550ms) kết hợp `onBlur`, `Enter`, và chọn dropdown gợi ý cho cả Hành khách chính (#1) và Người đi cùng (#2+).
     - Bảo vệ dữ liệu người dùng: chỉ điền các ô đang trống khi email chưa đổi (không ghi đè ô user tự sửa tay và không tự động điền đè khi load `?edit=ID`), điền mới toàn bộ khi đổi sang email khác.
     - Hiển thị badge trạng thái theo `source`: `Đã tự động điền thông tin nhân sự` (Workday/Merged) và `Đã điền từ thông tin đã lưu` (History); đồng bộ lại chỉ mục state map khi xóa hành khách.
- **Files Modified:**
  - `packages/api/src/services/business-trip.service.ts`
  - `packages/web/src/types/business-trip.ts`
  - `packages/web/src/app/(portal)/business-trip/new/page.tsx`
  - `Plan/GEMINI.md`

### ✅ Auto-fill Nơi lưu trú & Ngày Check-in/out theo Chặng bay của Hành khách (Trong nước & Nước ngoài) (23/11/2026)
- **Trạng thái:** Hoàn thành (`🟢 DONE`) — Chỉ cập nhật FE Form Tạo mới/Chỉnh sửa & helper thuần, không đụng DB/API/Email.
- **Tóm tắt thay đổi đã thực hiện:**
  1. **Tách helper thuần (`packages/web/src/lib/business-trip-stay-autofill.ts`):**
     - `extractStayCityFromAirport`: parse sạch tên Thành phố / Quốc gia từ chuỗi sân bay cho cả Nước ngoài (`New York, Mỹ`, `Singapore`...) và Nội địa (`Tp. Hà Nội`, `Tp. Đà Nẵng`, `Nha Trang`...).
     - `matchPublicHouseProvince`: khớp mã sân bay/tên TP sang 1 trong 5 TP Nhà công vụ Coteccons (`HAN` ➔ `HN`, `HPH` ➔ `HP`, `DAD` ➔ `ĐN`, `VCS` ➔ `VT`, `SGN` ➔ `HCM`).
     - `applyAutoFillToStays`: lọc chặng bay theo đúng hành khách đã tick ở từng thẻ lưu trú; tách riêng chặng đi (`!isReturnTrip`) lấy `Check-in = min`, chặng về (`isReturnTrip`) lấy `Check-out = max` (1 chiều để trống); tự điền địa điểm/tỉnh từ điểm đến chặng đi đầu của nhóm, tôn trọng `stayDirtyFlags` (`locationDirty`, `checkInDirty`, `checkOutDirty`); ép `stayType = "HOTEL"` khi đi Nước ngoài.
     - `buildGroupedStaysFromItineraries`: gom chặng đi theo điểm đến chuẩn hóa để tự sinh các thẻ lưu trú tương ứng khi bật công tắc Lưu trú (cùng 1 điểm ➔ gom 1 thẻ chọn tất cả; nhiều điểm khác nhau ➔ sinh nhiều thẻ gán đúng hành khách & ngày).
  2. **Cập nhật Form Tạo mới / Chỉnh sửa (`packages/web/src/app/(portal)/business-trip/new/page.tsx`):**
     - Khi đổi hành khách trên 1 thẻ lưu trú (`togglePassengerInStay` / `selectAllPassengersInStay`) ➔ reset `dirtyFlag` của thẻ đó để auto-fill lập tức cập nhật đúng địa điểm và ngày của nhóm mới.
     - Khóa nút `Nhà công vụ` khi `departureRegion === "ABROAD"` (mặc định `Khách sạn`, ô địa điểm vẫn mở free-text).
     - Khi bật công tắc `Lưu trú` (`handleToggleStayService`) và không phải `?edit=ID` ➔ tự động gọi `buildGroupedStaysFromItineraries` (không ghi đè nếu user đã sửa tay).
- **Files Created / Modified:**
  - `packages/web/src/lib/business-trip-stay-autofill.ts` *(Created)*
  - `packages/web/src/app/(portal)/business-trip/new/page.tsx` *(Modified)*
  - `Plan/GEMINI.md` *(Modified)*

### ✅ Gán Hành khách cho từng Địa điểm lưu trú & Fix Auto-fill theo nhóm hành khách chặng bay (23/11/2026)
- **Trạng thái:** Hoàn thành (`🟢 DONE`) — Không cần migrate DB (`BusinessTripStay.passengerEmails` đã có sẵn trong `schema.prisma`).
- **Tóm tắt thay đổi đã thực hiện:**
  1. **Backend Validation & Service:**
     - `business-trip.validation.ts`: Bổ sung `.refine()` trên `createBusinessTripSchema` & `updateBusinessTripSchema` (khi `!isDraft`) bắt buộc mỗi địa điểm lưu trú có `passengerEmails.length >= 1`.
     - `business-trip.service.ts`: Bổ sung `passengerEmails: true` vào `stays.select` của `getBusinessTripForTracking`.
  2. **FE Form Tạo mới (`new/page.tsx`):**
     - Thêm khối chọn **`Hành khách lưu trú tại đây`** (checkbox từng người + nút `Chọn tất cả`, đồng bộ UI với Khối 3) cho cả `Nhà công vụ` và `Khách sạn`, kèm cảnh báo & validate bắt buộc `>= 1` hành khách khi submit chính thức.
     - Nút `+ Thêm nơi ở` tự động tick sẵn các hành khách chưa được gán ở các thẻ trước (nếu tất cả đã được gán thì để trống cho user tự chọn).
     - Fix logic Auto-fill theo đúng nhóm hành khách của từng thẻ lưu trú `idx` (không lấy cứng `itineraries[0]`): lọc các chặng bay có chứa hành khách của thẻ đó để tự điền `Tỉnh / Thành phố lưu trú` (Khách sạn: trích TP từ điểm đến; Nhà công vụ nội địa: auto-select nếu khớp 1 trong 5 TP), `Check-in` (chặng đi đầu của nhóm) và `Check-out` (chặng về cuối của nhóm), tôn trọng `stayDirtyFlags` (`locationDirty`, `checkInDirty`, `checkOutDirty`).
  3. **Đồng bộ hiển thị (null-safe fallback toàn bộ đoàn cho đơn cũ):**
     - Trang Chi tiết (`[id]/page.tsx`): hiển thị danh sách hành khách lưu trú ngay trong từng thẻ *Nhu cầu lưu trú*.
     - Modal Hành Chính (`BusinessTripFulfillModal.tsx`): hiển thị tên hành khách lưu trú trên từng thẻ *Bố trí chỗ ở / Khách sạn*.
     - PDF (`BusinessTripPdfModal.tsx`): hiển thị tên hành khách lưu trú ở cả bản in A4 HTML và Modal Preview.
     - Email BullMQ (`business-trip-email.helper.ts`): hiển thị tên hành khách lưu trú ở `renderConfirmedDetailsSection` (mail hoàn tất) và `handleBusinessTripPublicHouseNotify` (mail Nhà công vụ).
- **Files Modified:**
  - `packages/api/src/validations/business-trip.validation.ts`
  - `packages/api/src/services/business-trip.service.ts`
  - `packages/api/src/workers/business-trip-email.helper.ts`
  - `packages/web/src/app/(portal)/business-trip/new/page.tsx`
  - `packages/web/src/app/(portal)/business-trip/[id]/page.tsx`
  - `packages/web/src/components/business-trip/BusinessTripFulfillModal.tsx`
  - `packages/web/src/components/business-trip/BusinessTripPdfModal.tsx`
  - `Plan/GEMINI.md`

---

## 🟢 DONE (Đã hoàn thành — Ngày 20/11/2026)

### ✅ Khắc phục toàn bộ lỗi phát hiện từ phiên Test tổng thể module `businesstrip` (20/11/2026)
- **Trạng thái:** Hoàn thành (`🟢 DONE`) — Đã sửa dứt điểm lỗi upload Phiếu công tác, đồng bộ PDF Nước ngoài/Lưu trú và dọn sạch 100% từ khóa cũ trên FE/BE.
- **Tóm tắt thay đổi đã thực hiện:**
  1. **Sửa lỗi Upload Phiếu công tác (FE → `/api/upload` → BE):**
     - Đổi `fd.append("fileIds", \`foreign-form-${Date.now()}\`)` thành `fd.append("fileIds", crypto.randomUUID())` tại `new/page.tsx` và `[id]/page.tsx` để vượt qua kiểm tra UUID v1–v5 của `POST /api/upload/files`.
     - Loại bỏ fallback tạo URL giả `/uploads/phieu-dk-cong-tac-...`; hiển thị toast lỗi thật nếu upload thất bại.
  2. **Chuẩn hóa PDF (`BusinessTripPdfModal.tsx`):**
     - Bổ sung bước phê duyệt Cấp 3 `Giám Đốc QTNNL` khi là đơn Nước ngoài trong `resolveFourStepFlow`, cập nhật `statusText` theo 2/3 cấp duyệt và chia độ rộng cột chữ ký linh hoạt.
     - Bổ sung dòng link xem Phiếu công tác (`foreignTripFormUrl`) vào bảng Thông tin chung (cả bản in A4 và modal preview).
     - Ẩn section Lưu trú trong bản in HTML khi `stays.length === 0` và thống nhất nhãn `PUBLIC_HOUSE` thành `"Nhà công vụ"`.
  3. **Dọn sạch từ khóa cũ còn sót (`Miền Nam/Bắc/Trung`, `Xe đưa đón`, `Chị Thi`, `roomStandard`, `Cost Center`):**
     - Đổi nhãn dropdown *Bộ phận Hành chính tiếp nhận* ở `new/page.tsx` thành `Văn phòng TP.HCM (VPHCM)` / `Văn phòng Hà Nội (VPHN)` / `Văn phòng Đà Nẵng (VPĐN)`.
     - Đổi các nhãn/comment `"Xe đưa đón"` ➔ `"Điều xe công tác"` ở `page.tsx`, `[id]/page.tsx`, `BusinessTripChangesDiff.tsx`, `BusinessTripFulfillModal.tsx`, `business-trip.validation.ts`.
     - Xóa comment `"Chị Thi"` ở `[id]/page.tsx`, comment `"Cost Center"` ở `business-trip.service.ts`, và loại bỏ field thừa `roomStandard` ở `business-trip.validation.ts`, `business-trip.service.ts`, `types/business-trip.ts`.
- **Files Modified:**
  - `packages/web/src/app/(portal)/business-trip/new/page.tsx`
  - `packages/web/src/app/(portal)/business-trip/[id]/page.tsx`
  - `packages/web/src/app/(portal)/business-trip/page.tsx`
  - `packages/web/src/components/business-trip/BusinessTripPdfModal.tsx`
  - `packages/web/src/components/business-trip/BusinessTripChangesDiff.tsx`
  - `packages/web/src/components/business-trip/BusinessTripFulfillModal.tsx`
  - `packages/web/src/types/business-trip.ts`
  - `packages/api/src/validations/business-trip.validation.ts`
  - `packages/api/src/services/business-trip.service.ts`
  - `Plan/GEMINI.md`

### ✅ Cải tiến UX Lưu trú: Auto-fill ngày, Dropdown 5 thành phố cho Nhà công vụ & Dọn dẹp đồng bộ (20/11/2026)
- **Trạng thái:** Hoàn thành (`🟢 DONE`) — Áp dụng đầy đủ trên FE (form tạo/sửa, trang chi tiết), PDF, Email và loại bỏ field `roomStandard` khỏi UI/payload.
- **Tóm tắt thay đổi đã thực hiện:**
  1. **Auto-fill ngày lưu trú từ chuyến bay (`packages/web/src/app/(portal)/business-trip/new/page.tsx`):**
     - Thêm `useEffect` theo dõi `itineraries`, `svcFlight`, `svcStay` và `stayDirtyFlags`: khi có chặng bay, tự động gán `checkInDate = ngày đi chặng đầu` (chặng `!isReturnTrip`), `checkOutDate = ngày về chặng cuối` (chặng `isReturnTrip`) và tính lại `totalNights`.
     - Chỉ ghi đè ngày khi user chưa chỉnh sửa thủ công (dựa vào `stayDirtyFlags[idx].checkInDirty / checkOutDirty`).
     - Khi load đơn `?edit=ID`, đánh dấu dirty tất cả stay để không đè dữ liệu đã lưu.
     - Xử lý edge case chuyến một chiều: nếu không có chặng `isReturnTrip`, `checkOutDate` để trống cho user tự nhập.
  2. **Dropdown 5 thành phố cho "Nhà công vụ" (`packages/web/src/app/(portal)/business-trip/new/page.tsx`):**
     - Sắp xếp lại `STAY_PROVINCE_OPTIONS` theo thứ tự: (1) Tp.Hà Nội, (2) Tp.Hải Phòng, (3) Tp.Đà Nẵng, (4) Tp.Vũng Tàu, (5) Tp.Hồ Chí Minh.
     - Ô **"Tỉnh / Thành phố lưu trú"** hiện `<select>` với 5 option cố định khi chọn `stayType = "PUBLIC_HOUSE"`, giữ `<input>` free-text khi chọn `stayType = "HOTEL"`, vẫn khóa cứng khi đi Nước ngoài.
     - Khi chuyển sang "Nhà công vụ", reset location về giá trị mặc định nếu giá trị hiện tại không nằm trong 5 thành phố.
  3. **Hiển thị label tỉnh/thành phố trên trang chi tiết (`packages/web/src/app/(portal)/business-trip/[id]/page.tsx`):**
     - Sửa render `st.province || st.location` ➔ `STAY_PROVINCE_LABELS[st.province] || st.location || st.province` để hiển thị `Tp.Hà Nội` thay vì mã `HN`.
  4. **Dọn dẹp đồng bộ — Xóa field `roomStandard` khỏi UI, PDF, Email:**
     - **Form tạo mới:** Bỏ `roomStandard: "Tiêu chuẩn"` khỏi default state & load-edit logic.
     - **PDF (`BusinessTripPdfModal.tsx`):** Đổi header cột `"Ghi chú / Tiêu chuẩn"` ➔ `"Ghi chú"` / `"Ghi chú người đi"`, xóa fallback `st.roomStandard` khỏi cell (chỉ giữ `st.adminNotes || st.hotelPreferenceNote || st.note`).
     - **Email (`business-trip-email.helper.ts`):** Xóa `(${st.roomStandard})` khỏi dòng `Khách sạn: ...` trong email Hành chính.
     - **FulfillModal (`BusinessTripFulfillModal.tsx`):** Xóa input "Loại phòng" khỏi form xác nhận lưu trú, bỏ `roomStandard` khỏi state init và payload `PATCH /stays/:id`.
  5. **Hậu kiểm 3 điểm sót (20/11/2026) — đã sửa:**
     - Grep toàn bộ `businesstrip`: không còn chuỗi `"Đề xuất ban đầu"` / `"KS mong muốn"` ở bất kỳ component/nhánh nào.
     - **Email helper in mã tỉnh thô:** thêm `STAY_PROVINCE_LABELS` (HN/HP/ĐN/VT/HCM ➔ `Tp.Hà Nội`...) ở đầu `business-trip-email.helper.ts`; sửa `provinceTag` (dòng ~971, email Hành chính) và cột tỉnh thành bảng "Nhà công vụ" (dòng ~2315) để in label đầy đủ thay vì `[HN]` / `HCM`.
     - **Rò rỉ mã tỉnh nội địa cho đơn Nước ngoài:** form tạo/sửa trước đây luôn gán `province` nội địa mặc định (HCM/HN) cho stay Nước ngoài ➔ Email sẽ in sai `[Tp.Hồ Chí Minh] <địa điểm nước ngoài>`. Đã sửa 4 điểm trong `new/page.tsx`: `addStay()`, handler đổi khu vực (bỏ trống province/location khi ABROAD), payload submit (`province = null` khi ABROAD), và load đơn `?edit=ID` (không `inferProvinceCodeFromLocation` cho đơn Nước ngoài).
     - **Case Nước ngoài + tắt Vé máy bay + bật Lưu trú:** `abroadAutoLocation` trả `""` khi `!svcFlight` ➔ `isAbroadLocked = false` ➔ ô "Tỉnh / Thành phố lưu trú" là free-text bình thường; nhánh `<select>` Nhà công vụ được loại trừ khi `departureRegion === "ABROAD"`, nút "Nhà công vụ" không reset location cho đơn Nước ngoài.
     - `BusinessTripPdfModal.tsx` không render `province` ➔ không có rủi ro in mã viết tắt trên PDF.
- **Files Modified:**
  - `packages/web/src/app/(portal)/business-trip/new/page.tsx`
  - `packages/web/src/app/(portal)/business-trip/[id]/page.tsx`
  - `packages/web/src/components/business-trip/BusinessTripPdfModal.tsx`
  - `packages/web/src/components/business-trip/BusinessTripFulfillModal.tsx`
  - `packages/api/src/workers/business-trip-email.helper.ts`
  - `Plan/GEMINI.md`

---

## 🟢 DONE (Đã hoàn thành — Trước 20/11/2026)

---

> **Danh sách file đã sửa đổi (Module Business Trip — Gemini):**
> - `packages/api/prisma/schema.prisma`
> - `packages/api/src/services/business-trip.service.ts`
> - `packages/api/src/controllers/business-trip.controller.ts`
> - `packages/api/src/routes/business-trip.routes.ts`
> - `packages/api/src/validations/business-trip.validation.ts`
> - `packages/api/src/workers/business-trip-email.helper.ts`
> - `packages/web/src/types/business-trip.ts`
> - `packages/web/src/hooks/useBusinessTrips.ts`
> - `packages/web/src/app/(portal)/business-trip/page.tsx`
> - `packages/web/src/app/(portal)/business-trip/[id]/page.tsx`
> - `packages/web/src/app/(portal)/business-trip/new/page.tsx`
> - `packages/web/src/app/(portal)/business-trip/track/[id]/page.tsx`
> - `packages/web/src/components/business-trip/BusinessTripStatusBadge.tsx`
> - `packages/web/src/components/business-trip/BusinessTripApprovalModal.tsx`
> - `packages/web/src/components/business-trip/BusinessTripFulfillModal.tsx`
> - `packages/web/src/components/business-trip/BusinessTripChangeRequestModal.tsx`
> - `packages/web/src/components/business-trip/BusinessTripProvisionalTicketModal.tsx`
> - `packages/web/src/components/business-trip/BusinessTripPdfModal.tsx`
> - `packages/web/src/components/business-trip/BusinessTripAnalyticsDashboard.tsx`
> - `packages/web/src/components/business-trip/BusinessTripTimeline.tsx`

### ✅ Dọn nốt chuỗi thừa (Cost Center / Xe đưa đón) & Đồng bộ bắt buộc CCCD trên BE (20/11/2026)
- **Trạng thái:** Hoàn thành (`🟢 DONE`) — Sau phiên kiểm toán & regression check toàn bộ module `businesstrip`.
- **Tóm tắt thay đổi:**
  1. Xóa ô `Mã chi phí (Cost Center)` trong bản in PDF A4 (`BusinessTripPdfModal.tsx`) và xóa diff `Cost Center` trong `BusinessTripChangesDiff.tsx`.
  2. Dọn cụm `"xe đưa đón"` ở mô tả trang Danh sách (`business-trip/page.tsx`) và thông báo không dịch vụ trong `BusinessTripFulfillModal.tsx`.
  3. Bổ sung `.refine` bắt buộc `idCardNumber` hoặc `passportNumber` trong `participantInputSchema` (`business-trip.validation.ts`) để đồng bộ chặt chẽ với `required` trên FE.
- **Files Modified:**
  - `packages/web/src/components/business-trip/BusinessTripPdfModal.tsx`
  - `packages/web/src/components/business-trip/BusinessTripChangesDiff.tsx`
  - `packages/web/src/app/(portal)/business-trip/page.tsx`
  - `packages/web/src/components/business-trip/BusinessTripFulfillModal.tsx`
  - `packages/api/src/validations/business-trip.validation.ts`
  - `Plan/GEMINI.md`

### ✅ Chuẩn hóa & Chặn cứng "Up / Xem Phiếu công tác" (Chuyến đi Nước ngoài) + Đồng bộ Email (20/11/2026)
- **Trạng thái:** Hoàn thành (`🟢 DONE`) — Áp dụng chặt chẽ trên FE, BE và Email cho đơn Nước ngoài (`foreignTripFormUrl`).
- **Tóm tắt thay đổi đã thực hiện:**
  1. **Backend chặn cứng (`packages/api/src/services/business-trip.service.ts`):** Bổ sung kiểm tra tại cả `confirmTripFulfillment` (`POST /fulfill-confirm`) và `adminUploadTickets` (`POST /admin-upload` khi `submitComplete: true`) — nếu đơn Nước ngoài chưa có `foreignTripFormUrl` thì trả `400 Bad Request` (`"Vui lòng đính kèm Phiếu công tác đã duyệt trước khi hoàn tất chuyến đi Nước ngoài."`).
  2. **Chuyển vị trí UI & Chuẩn hóa 2 trạng thái (`packages/web/src/app/(portal)/business-trip/[id]/page.tsx`):**
     - Bỏ nút Up/Xem phiếu công tác trên thanh Header; chuyển vào bên trong **Card Thông tin chung** (bên phải khối tiêu đề & mô tả, dưới dòng `Tạo ngày ...`, trên đường kẻ phân cách, bên trái Card Tổng Kinh Phí).
     - Chuẩn hóa hiển thị theo vai trò & trạng thái: Requester thấy `📎 Up phiếu công tác`; Hành Chính thấy badge `⚠️ Chưa có phiếu công tác` + nút `Up hộ`; đã có file hiện nút `📄 Xem phiếu công tác` cho mọi vai trò và mở **Modal Preview PDF/Ảnh inline ngay trên trang** (kèm nút mở tab mới, không ép download); ẩn nút Up/Xóa khi đơn đã `CONFIRMED`/`CANCELLED`/`REJECTED`.
     - Disable các nút Hoàn tất của Hành Chính (trang Chi tiết & `BusinessTripFulfillModal.tsx`) kèm cảnh báo/tooltip khi đơn Nước ngoài thiếu file.
     - Dọn 2 chỗ sót trên trang Chi tiết: xóa `Cost Center` và đổi nhãn `KS mong muốn:` / `Khách sạn mong muốn:` ➔ `Ghi chú:`.
  3. **Đồng bộ Email (`packages/api/src/workers/business-trip-email.helper.ts`):** Chuẩn hóa dòng `🌏 Phiếu công tác` trong mail gửi Hành Chính (`PENDING_HC`) cho đơn Nước ngoài: hiển thị link mở xem trực tiếp (`target="_blank" rel="noopener noreferrer"`) hoặc cảnh báo đỏ bắt buộc đính kèm trước khi hoàn tất.
- **Files Modified:**
  - `packages/api/src/services/business-trip.service.ts`
  - `packages/api/src/workers/business-trip-email.helper.ts`
  - `packages/web/src/app/(portal)/business-trip/[id]/page.tsx`
  - `packages/web/src/components/business-trip/BusinessTripFulfillModal.tsx`
  - `Plan/GEMINI.md`

### ✅ Đổi placeholder ô "Ghi Chú" trong Khối 4 (Nhu cầu lưu trú) (20/11/2026)
- **Trạng thái:** Hoàn thành (`🟢 DONE`) — Chỉ chỉnh placeholder trên FE, không thay đổi logic, API hay Email.
- **Tóm tắt thay đổi:** Đổi placeholder của input **Ghi Chú** (`data-testid="stay-hotel-preference-${idx}"`) trong Khối 4 từ `"Nhập tên khách sạn mong muốn hoặc ghi chú lưu trú gần công trường / văn phòng..."` thành `"Nhập ghi chú"`.
- **Files Modified:**
  - `packages/web/src/app/(portal)/business-trip/new/page.tsx`
  - `Plan/GEMINI.md`

### ✅ Tối ưu Responsive UI toàn bộ module `businesstrip` (Fit mọi màn hình 375px–1920px) (20/11/2026)
- **Trạng thái:** Hoàn thành (`🟢 DONE`) — Chỉ chỉnh CSS / Tailwind layout trên FE, giữ nguyên 100% business logic, API, validation và luồng gửi Email.
- **Tóm tắt thay đổi đã thực hiện:**
  1. **Trang Danh sách (`packages/web/src/app/(portal)/business-trip/page.tsx`):**
     - Header & nút hành động (`Xuất Excel đối soát`, `+ Tạo chuyến công tác mới`) xếp dọc/ngang linh hoạt (`flex-col sm:flex-row`), chống rớt chữ (`whitespace-nowrap`), popover chọn tháng xuất Excel co giãn an toàn `w-[calc(100vw-2rem)] sm:w-72 max-h-[90vh] overflow-y-auto`.
     - 4 KPI Cards chuyển sang `grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4`, số tiền lớn dùng `text-xl lg:text-2xl truncate` kèm tooltip `title`.
     - Thanh 5 Tabs hỗ trợ cuộn ngang mượt (`flex-nowrap overflow-x-auto whitespace-nowrap`, `shrink-0` trên từng tab).
     - Thanh Search & 3 Dropdown Bộ lọc chuyển sang `flex-col lg:flex-row gap-3`, cụm dropdown dùng `grid grid-cols-1 sm:grid-cols-3 lg:flex gap-2`.
     - **Bảng Danh sách (khắc phục cắt cột trên Laptop 1280px–1366px):** bọc `w-full overflow-x-auto` với `min-w-[960px]`, chuẩn hóa padding `px-3 py-3`, giữ `whitespace-nowrap` cho Mã đơn / Tổng kinh phí / Trạng thái / Thao tác nhanh, giới hạn `max-w-[180px] xl:max-w-[220px] truncate` (có `title` hover) cho Tiêu đề/Mục đích và thu gọn cột Người đề xuất / Lộ trình để fit trọn vẹn 8 cột không mất cột cuối.
  2. **Trang Chi tiết (`packages/web/src/app/(portal)/business-trip/[id]/page.tsx`) & Stepper (`BusinessTripTimeline.tsx`):**
     - Action Bar header dùng `flex flex-wrap items-center gap-2` (hiện đầy đủ badge Nước ngoài & nút Phiếu công tác tự xuống dòng gọn trên màn hẹp).
     - Khối nội dung chính & Card Thông tin chung + Tổng Kinh Phí dùng `grid-cols-1 lg:grid-cols-3 gap-6` (`lg:col-span-2` + `lg:col-span-1`), số tiền `truncate` có `title`.
     - Tiến trình duyệt 3 cấp & Hành chính (sidebar + `BusinessTripTimeline.tsx`) cho phép wrap badge mượt và tự chuyển sang stepper dọc trên Mobile (`flex-col md:flex-row`), không bóp méo chữ `Giám Đốc QTNNL`.
     - Bảng Hành khách tổng hợp bọc `w-full overflow-x-auto` (`min-w-[640px]`), form xác nhận Lưu trú & modal Đổi thông tin vé dùng `grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3`, `textarea` ghi chú luôn `w-full`.
  3. **Form Tạo mới (`packages/web/src/app/(portal)/business-trip/new/page.tsx`) & Modals / Dashboard:**
     - Container form giới hạn `max-w-5xl mx-auto px-4 sm:px-6`, toàn bộ field Hành khách (`grid-cols-1 md:grid-cols-2 lg:grid-cols-3`) và Lưu trú (`grid-cols-1 md:grid-cols-2`, không còn bị ép cột `col-span-2` cho ô date trên Tablet).
     - Toàn bộ Modals (`BusinessTripApprovalModal`, `BusinessTripFulfillModal`, `BusinessTripChangeRequestModal`, `BusinessTripProvisionalTicketModal`, `BusinessTripPdfModal`, modal Đổi thông tin vé) chuẩn hóa `w-[calc(100vw-2rem)] max-h-[90vh]` và cuộn nội bộ chống tràn mép màn hình nhỏ.
     - `BusinessTripAnalyticsDashboard.tsx`: KPI cards `grid-cols-1 sm:grid-cols-2 xl:grid-cols-4`, date filter `flex-wrap`, số tiền `truncate`.
- **Files Modified:**
  - `packages/web/src/app/(portal)/business-trip/page.tsx`
  - `packages/web/src/app/(portal)/business-trip/[id]/page.tsx`
  - `packages/web/src/app/(portal)/business-trip/new/page.tsx`
  - `packages/web/src/components/business-trip/BusinessTripApprovalModal.tsx`
  - `packages/web/src/components/business-trip/BusinessTripFulfillModal.tsx`
  - `packages/web/src/components/business-trip/BusinessTripChangeRequestModal.tsx`
  - `packages/web/src/components/business-trip/BusinessTripProvisionalTicketModal.tsx`
  - `packages/web/src/components/business-trip/BusinessTripPdfModal.tsx`
  - `packages/web/src/components/business-trip/BusinessTripAnalyticsDashboard.tsx`
  - `packages/web/src/components/business-trip/BusinessTripTimeline.tsx`
  - `Plan/GEMINI.md`

### ✅ Fix 8 lỗi Audit Luồng Gửi Mail (`business-trip-email.helper.ts`) (20/11/2026)
- **Trạng thái:** Hoàn thành (`🟢 DONE`) — Toàn bộ email môi trường dev giữ nguyên định tuyến an toàn về `thanhdnd@coteccons.vn` qua `isBtEmailTestMode()` / `resolveBtRecipients`.
- **Tóm tắt 8 mục đã khắc phục (`packages/api/src/workers/business-trip-email.helper.ts`):**
  1. Thêm `showItinerary: false` cho `handleBusinessTripAdminTicketUploaded` để không in trùng 2 lần bảng chặng bay.
  2. Đưa khối `trip.totalCostNote` ra ngoài `if (tickets.length)` trong `renderConfirmedDetailsSection` để đơn chỉ đặt Lưu trú vẫn hiển thị ghi chú tổng kinh phí.
  3. Rẽ nhánh headline `handleBusinessTripAdminTicketUploaded` theo `hasFlights` (phù hợp khi đơn chỉ có Lưu trú).
  4. Đổi fallback `data:` URL từ `/business-trip/track/${id}` sang `/business-trip/${id}` (trang chi tiết chính thức).
  5. Mở rộng `handleBusinessTripPublicHouseNotify` lọc cả `PUBLIC_HOUSE` và `OFFICIAL_HOUSE`.
  6. Đổi header cột bảng vé `Giá thực tế` → `Giá vé`.
  7. Cập nhật headline `handleBusinessTripAdminQueue` dùng `formatRegisteredServices(trip)` động theo dịch vụ đã chọn.
  8. Bỏ hardcode email cá nhân `huongnt@coteccons.vn` trong `resolveApprovers` Cấp 3 (chỉ dùng env `BT_LEVEL3_APPROVER_EMAIL`, mặc định dev trỏ `thanhdnd@coteccons.vn`).
- **Files Modified:**
  - `packages/api/src/workers/business-trip-email.helper.ts`
  - `Plan/GEMINI.md`

### ✅ Chuẩn hóa Bộ lọc & Hiển thị Khu vực (`Trong nước` / `Nước ngoài`) — Business Trip (20/11/2026)
- **Trạng thái:** Hoàn thành (`🟢 DONE`)
- **Phạm vi (Strict Scope Guard):** Chỉ sửa bộ lọc & label hiển thị khu vực trong module Business Trip (FE + BE + đồng bộ Email).
- **Tóm tắt công việc đã thực hiện:**
  1. **Frontend Dropdown lọc khu vực (`packages/web/src/app/(portal)/business-trip/page.tsx`):** Rút gọn dropdown lọc khu vực từ 5 option (`Miền Bắc/Trung/Nam/Nước ngoài`) còn đúng 3 option: `Tất cả khu vực` (`""`), `Trong nước` (`DOMESTIC`), `Nước ngoài` (`ABROAD`).
  2. **Backend Prisma Query (`packages/api/src/services/business-trip.service.ts`):** Trong `listBusinessTrips`, khi nhận `departureRegion === "DOMESTIC"` tự động gom lọc `{ departureRegion: { in: ["NORTH", "CENTRAL", "SOUTHERN"] } }` (khớp `enum BtRegion` trong `schema.prisma`) để không mất đơn cũ; khi `"ABROAD"` lọc đúng `ABROAD`.
  3. **Đồng bộ hiển thị UI & PDF (không còn `Miền Bắc / Miền Trung / Miền Nam`):**
     - `packages/web/src/app/(portal)/business-trip/[id]/page.tsx`: hiển thị `ABROAD ? "🌏 Nước ngoài" : "Trong nước"`.
     - `packages/web/src/components/business-trip/BusinessTripChangesDiff.tsx`: map `DOMESTIC / NORTH / CENTRAL / SOUTHERN` → `"Trong nước"`, `ABROAD` → `"Nước ngoài"`.
     - `packages/web/src/components/business-trip/BusinessTripPdfModal.tsx`: map `ABROAD ? "Nước ngoài (Abroad)" : "Trong nước (Domestic)"` ở bản in A4 và `"Nước ngoài" / "Trong nước"` ở Preview.
     - Email (`business-trip-email.helper.ts`): đã xác nhận 0 kết quả `Miền Bắc/Trung/Nam` và đã map chuẩn qua `formatBtRegionLabel`.
- **Files Modified:**
  - `packages/web/src/app/(portal)/business-trip/page.tsx`
  - `packages/web/src/app/(portal)/business-trip/[id]/page.tsx`
  - `packages/web/src/components/business-trip/BusinessTripChangesDiff.tsx`
  - `packages/web/src/components/business-trip/BusinessTripPdfModal.tsx`
  - `packages/api/src/services/business-trip.service.ts`
  - `CLAUDE.md`
  - `Plan/GEMINI.md`

### ✅ Kiểm toán & Đồng bộ 100% Luồng Gửi Mail (BullMQ & Templates) — Business Trip (20/11/2026)
- **Trạng thái:** Hoàn thành (`🟢 DONE`)
- **Phạm vi (Strict Scope Guard):** Chỉ sửa phần Email / BullMQ worker / diff gửi mail trong module Business Trip và bổ sung quy tắc vào `CLAUDE.md`. Không đụng Room Booking và Uniform.
- **Tóm tắt công việc đã thực hiện:**
  1. **Dọn sạch thông tin dư / cũ trong Email (`packages/api/src/workers/business-trip-email.helper.ts`):**
     - Xóa sạch **Mã QR tra cứu** (`renderTrackBlock`, `api.qrserver.com`) khỏi toàn bộ email `Confirmed`, `AdminTicketUploaded` và `MultiPassengersNotify`.
     - Xóa sạch **Xe đưa đón** (`carRequests` trong `loadTrip` & `renderConfirmedDetailsSection`, nội dung nhắc `"xe đưa đón"` trong `Confirmed` & `ChangeRequest`).
     - Gỡ nhãn cũ `Dự kiến` ở bảng dịch vụ & đổi nhãn footer thành duy nhất **`💰 Tổng Kinh Phí`** (cộng dồn `Vé + Lưu trú` từ `actualCost` DB).
     - Ẩn hoàn toàn dòng/khối dịch vụ không đăng ký trong `renderServicesCosts` (không còn in `✘ Không yêu cầu`).
  2. **Bổ sung đầy đủ thông tin mới & Null-safe (`business-trip-email.helper.ts`):**
     - Thêm `formatBtRegionLabel` map mọi giá trị vùng miền cũ/mới (`NORTH`/`CENTRAL`/`SOUTHERN` → `Trong nước`; `ABROAD` → `Nước ngoài`) và `formatRegisteredServices` (`Vé máy bay`, `Lưu trú`, hoặc `Vé máy bay, Lưu trú`) vào `renderGeneralInfo`.
     - **Xác nhận Lưu trú (HC):** ẩn `bookingCode` khi rỗng hoặc Nhà công vụ (`PUBLIC_HOUSE`/`OFFICIAL_HOUSE`), hiển thị đủ `confirmedHotelName` + `actualCost` (hỗ trợ `0đ`).
     - **Phiếu công tác nước ngoài (`foreignTripFormUrl`):** ở mail gửi Hành Chính (`PENDING_HC`) cho đơn Nước ngoài, hiển thị link mở xem nếu đã upload hoặc cảnh báo `Chưa tải lên` nếu chưa có file.
     - **Null-safe khi `itineraries` rỗng:** điều chỉnh subject/headline/lưu ý trong `handleBusinessTripConfirmed` phù hợp khi đơn chỉ đăng ký Lưu trú.
  3. **Dọn diff gửi mail & comment cũ (`packages/api/src/services/business-trip.service.ts`):**
     - Xóa diff `Cost Center` và `Đăng ký xe đưa đón` trong `diffTripSnapshot` (tránh lọt vào mail `bt-resubmitted`), chuẩn hóa diff khu vực sang `Trong nước` / `Nước ngoài`, dọn comment cũ `CHỊ HƯƠNG / CHỊ THI`.
  4. **Khóa quy tắc bắt buộc (`CLAUDE.md`):**
     - Tạo `CLAUDE.md` ở root ghi rõ quy tắc bắt buộc đối chiếu và đồng bộ Email templates & BullMQ payload mỗi khi thay đổi schema/logic/label/UI trong `businesstrip`.
- **Files Modified:**
  - `packages/api/src/workers/business-trip-email.helper.ts`
  - `packages/api/src/services/business-trip.service.ts`
  - `CLAUDE.md` (Tạo mới)
  - `Plan/GEMINI.md`

### ✅ Bộ lọc Dịch vụ (Danh sách), Cột Excel & Xác nhận Lưu trú (Hành Chính) + Đồng bộ Tổng Kinh Phí (20/11/2026)
- **Trạng thái:** Hoàn thành (`🟢 DONE`) — Đã tạo & áp dụng migration `20261120105300_add_bt_stay_confirmation_fields` thành công lên PostgreSQL (chỉ `ALTER TABLE "business_trip_stays"`, không đụng Room Booking / Uniform).
- **Phạm vi (Strict Scope Guard):** Chỉ sửa module Business Trip (FE + BE + Email Worker + Schema). Không đụng Room Booking và Uniform.
- **Tóm tắt công việc đã thực hiện:**
  1. **Database Schema (`packages/api/prisma/schema.prisma`):**
     - Bổ sung `confirmedHotelName String?` (tên Khách sạn / Nhà công vụ Hành chính chốt), `bookingCode String?` (mã đặt phòng) và thêm `@default(0)` cho `actualCost` (giữ nullable để migrate an toàn với dữ liệu cũ, hỗ trợ Nhà công vụ 0đ) trên model `BusinessTripStay`.
  2. **Bộ lọc Dịch vụ (FE + BE) & Cột Dịch vụ Excel:**
     - `packages/api/src/validations/business-trip.validation.ts`: thêm query param `service` (`FLIGHT` | `STAY`) cho `businessTripQuerySchema` & `businessTripExportQuerySchema`; thêm `confirmedHotelName`, `bookingCode` vào `adminFulfillStaySchema`.
     - `packages/api/src/services/business-trip.service.ts`: lọc Prisma bằng `itineraries: { some: {} }` / `stays: { some: {} }` trong `listBusinessTrips` và `exportBusinessTripExcel` (không sót đơn đăng ký cả 2 dịch vụ).
     - `exportBusinessTripExcel`: thêm cột **"Dịch vụ"** (`Vé máy bay`, `Lưu trú`, `Vé máy bay, Lưu trú`), hiển thị tên KS/NCV chốt + mã đặt phòng + chi phí phòng, và đồng bộ `sum(itineraries) + sum(stays)` vào cột **"Tổng kinh phí dịch vụ (VNĐ)"**.
     - `packages/web/src/hooks/useBusinessTrips.ts` & `packages/web/src/app/(portal)/business-trip/page.tsx`: thêm dropdown lọc **Dịch vụ** (`Tất cả dịch vụ`, `Vé máy bay`, `Lưu trú`) kèm nút Đặt lại; giữ nguyên badge dịch vụ trên từng dòng.
  3. **Xác nhận Lưu trú (Hành Chính) & Đồng bộ Tổng Kinh Phí:**
     - `packages/api/src/services/business-trip.service.ts`: cập nhật `updateStayFulfillment` lưu `confirmedHotelName`, `bookingCode`, `actualCost` (mặc định `0`) và tự động gọi `recalculateActualCost` (`sum(itineraries) + sum(stays) + sum(approvedChanges)`) lưu vào `BusinessTripRequest.actualCost`.
     - `packages/web/src/app/(portal)/business-trip/[id]/page.tsx`: thêm khối hiển thị kết quả Hành chính chốt lưu trú và form nhập **Xác nhận Lưu trú (Hành Chính)** (Tên KS/NCV chốt, Mã đặt phòng, Chi phí phòng → `PATCH /api/business-trips/:id/stays/:stayId`), tự động cộng dồn live lên mục Tổng Kinh Phí.
     - `packages/web/src/components/business-trip/BusinessTripFulfillModal.tsx`: bổ sung ô nhập `confirmedHotelName`, `bookingCode` và hỗ trợ `actualCost` mặc định `0` cho cả Nhà công vụ lẫn Khách sạn.
  4. **PDF & Email (BullMQ):**
     - `packages/web/src/components/business-trip/BusinessTripPdfModal.tsx`: hiển thị Tên KS/NCV chốt, Mã đặt phòng, Chi phí phòng và Tổng Kinh Phí cộng dồn trên cả Preview và bản in PDF A4; ẩn khối chuyến bay trên bản in A4 khi `itineraries` rỗng.
     - `packages/api/src/workers/business-trip-email.helper.ts`: đẩy `confirmedHotelName`, `bookingCode`, chi phí lưu trú & Tổng Kinh Phí cộng dồn (`actualCost`) vào email; điều chỉnh subject/payload null-safe khi `itineraries` rỗng.
- **Files Modified:**
  - `packages/api/prisma/schema.prisma`
  - `packages/api/prisma/migrations/20261120105300_add_bt_stay_confirmation_fields/migration.sql` (Tạo mới & đã deploy)
  - `packages/api/src/validations/business-trip.validation.ts`
  - `packages/api/src/services/business-trip.service.ts`
  - `packages/api/src/workers/business-trip-email.helper.ts`
  - `packages/web/src/types/business-trip.ts`
  - `packages/web/src/hooks/useBusinessTrips.ts`
  - `packages/web/src/app/(portal)/business-trip/page.tsx`
  - `packages/web/src/app/(portal)/business-trip/[id]/page.tsx`
  - `packages/web/src/components/business-trip/BusinessTripFulfillModal.tsx`
  - `packages/web/src/components/business-trip/BusinessTripPdfModal.tsx`
  - `Plan/GEMINI.md`

### ✅ Tách Dịch Vụ Độc Lập (Vé / Lưu trú / Xe) & Cập nhật Phiếu Đăng Ký Công Tác (Nước ngoài) tại Trang Chi Tiết (20/11/2026)
- **Trạng thái:** Hoàn thành (`🟢 DONE`)
- **Phạm vi (Strict Scope Guard):** Chỉ sửa module Business Trip (FE + BE). Không đụng Room Booking và Uniform.
- **Tóm tắt công việc đã thực hiện:**
  1. **Tách dịch vụ độc lập (Vé máy bay / Lưu trú / Xe đưa đón):**
     - **Backend Validation (`packages/api/src/validations/business-trip.validation.ts`):** Bổ sung `.refine()` cho `createBusinessTripSchema` và `updateBusinessTripSchema` — cho phép từng mảng dịch vụ (`itineraries`, `stays`, `carRequests`) rỗng nhưng khi submit chính thức (`!isDraft`) bắt buộc chọn ít nhất 1 dịch vụ.
     - **Backend Service (`packages/api/src/services/business-trip.service.ts`):** Chặn `sendProvisionalTicket` (lỗi `400`) khi đơn không đăng ký chặng bay nào; đảm bảo `confirmTripFulfillment` vẫn cho hoàn tất đơn không có dịch vụ mà không ép nhập PNR/upload vé.
     - **Form Tạo / Sửa đơn (`packages/web/src/app/(portal)/business-trip/new/page.tsx`):** Thêm Khối 1.5 chọn dịch vụ độc lập (`svcFlight`, `svcStay`), tự đồng bộ khi mở `?edit=`, ẩn/hiện & validate có điều kiện Khối 3 (Chuyến bay) và Khối 4 (Lưu trú), gửi `[]` cho khối tắt; xử lý edge case đi Nước ngoài nhưng tắt Vé máy bay thì cho nhập tự do ô Tỉnh/TP lưu trú.
     - **Trang Danh sách (`packages/web/src/app/(portal)/business-trip/page.tsx`):** Hiển thị badge dịch vụ đã đăng ký (`Vé`, `Lưu trú`, `Xe` kèm icon & tooltip số lượng).
     - **Modal Hoàn tất dịch vụ (`packages/web/src/components/business-trip/BusinessTripFulfillModal.tsx`):** Kiểm tra `hasFlightService` / `hasStayService` / `hasCarService`, hiển thị thông báo rõ ràng khi đơn không đăng ký dịch vụ nào và vẫn cho xác nhận hoàn tất.
     - **Modal PDF (`packages/web/src/components/business-trip/BusinessTripPdfModal.tsx`):** Ẩn hẳn mục *"2. Lịch trình Chuyến bay & Hành khách theo Chặng"* trong bản xem trước PDF khi `trip.itineraries.length === 0`.
  2. **Upload / Xem / Xóa "Phiếu Đăng Ký Công Tác" (Nước ngoài) ngay trên trang Chi tiết:**
     - **Backend API (`routes`, `controller`, `validation`, `service`):** Mở endpoint mới `PATCH /api/business-trips/:id/foreign-form` với schema `updateForeignTripFormSchema` (`action: "SET" | "CLEAR"`, kiểm tra `isSafeFileUrl`) và hàm `updateForeignTripFormUrl` (chỉ áp dụng cho đơn Nước ngoài, chặn khi đơn đã `CONFIRMED`/`CANCELLED`/`REJECTED`, phân quyền chủ đơn / Hành chính / Admin, ghi log `FOREIGN_FORM_UPDATED` / `FOREIGN_FORM_CLEARED` vào `approvalLogs`).
     - **Trang Chi tiết (`packages/web/src/app/(portal)/business-trip/[id]/page.tsx`):** Thêm cụm nút **"Up phiếu công tác"** (upload qua `/api/upload` + gọi `SET`), **"Xem phiếu công tác"** và nút xóa (`CLEAR`) ngay trên thanh Header cho các chuyến đi Nước ngoài.
- **Files Modified:**
  - `packages/api/src/routes/business-trip.routes.ts`
  - `packages/api/src/controllers/business-trip.controller.ts`
  - `packages/api/src/validations/business-trip.validation.ts`
  - `packages/api/src/services/business-trip.service.ts`
  - `packages/web/src/app/(portal)/business-trip/new/page.tsx`
  - `packages/web/src/app/(portal)/business-trip/[id]/page.tsx`
  - `packages/web/src/app/(portal)/business-trip/page.tsx`
  - `packages/web/src/components/business-trip/BusinessTripFulfillModal.tsx`
  - `packages/web/src/components/business-trip/BusinessTripPdfModal.tsx`
  - `Plan/GEMINI.md`

### ✅ Tối ưu thời gian Production Build Web (`next build`) (19/11/2026)
- **Trạng thái:** Hoàn thành (`🟢 DONE`)
- **Tóm tắt công việc đã thực hiện:**
  1. Kiểm tra `pnpm --filter web build` dưới local: toàn bộ 68/68 routes (bao gồm 4 routes của `business-trip`) build thành công (`exit code 0`), không có lỗi compile, TypeScript, SSR hay tham chiếu tới `BusinessTripQrModal` đã xóa.
  2. Cấu hình `eslint: { ignoreDuringBuilds: true }` và `typescript: { ignoreBuildErrors: true }` trong `packages/web/next.config.mjs` để tránh chạy lặp lại ESLint + `tsc` trong `next build` (vì CI job `test` đã chạy riêng `next lint` và `tsc --noEmit` trước job `build`).
- **Files Modified:**
  - `packages/web/next.config.mjs`

### ✅ Xuất Excel Đối soát theo Tháng tạo Ticket — Hành Chính (19/11/2026)
- **Trạng thái:** Hoàn thành (`🟢 DONE`)
- **Phạm vi (Strict Scope Guard):** Chỉ sửa module Business Trip (FE + BE). Không đụng Room Booking và Uniform.
- **Tóm tắt công việc đã thực hiện:**
  1. **Backend — Query param `month` (`packages/api/src/validations/business-trip.validation.ts`):**
     - Thêm `month` vào `businessTripExportQuerySchema`: regex `^\d{4}-(0[1-9]|1[0-2])$` (VD `2026-11`), cho phép chuỗi rỗng/không gửi = xuất tất cả.
  2. **Backend — Lọc theo `createdAt` biên tháng giờ VN (`packages/api/src/services/business-trip.service.ts`):**
     - Dựng `monthRange` trực tiếp từ chuỗi `YYYY-MM` + offset `+07:00`: `gte = YYYY-MM-01T00:00:00+07:00`, `lt = <mùng 1 tháng kế tiếp>T00:00:00+07:00` (tự nhảy năm khi tháng 12). Dùng `lt` (không `lte`) nên không lọt vé tạo đúng 00:00 ngày mùng 1 tháng sau, và không sót vé tạo đầu tháng giờ VN.
     - Thứ tự ưu tiên: `month` **thắng** `from`/`to` khi cùng gửi. Nhánh `from`/`to` cũ giữ nguyên hành vi (`lte`) để tab Báo cáo không đổi kết quả.
  3. **Backend — Đồng bộ dữ liệu Vé chính thức:**
     - `itineraries.select` bổ sung `passengerEmails` + `orderBy: departureTime asc`; `participants.select` bổ sung `businessEmail`.
     - Cột "Lịch trình bay & PNR" render dạng `HN→SGN [VN123] (PNR: ABC1) — Nguyễn A, Trần B` (map email → tên HK, hỗ trợ cả `Json` array lẫn string JSON).
     - Dòng meta "Khoảng thời gian lọc" hiển thị `Tháng 11/2026 (01/11 – 30/11)`.
  4. **Backend — Tên file & header (`business-trip.controller.ts`):**
     - Filename theo tháng: `Doi-Soat-Cong-Tac-2026-11.xlsx`; không chọn tháng: `Doi-Soat-Cong-Tac-Tat-Ca-YYYY-MM-DD.xlsx`.
     - Service trả thêm `total`; controller set header `X-Total-Rows` để FE phát hiện tháng rỗng (giữ status 200, không phá client cũ).
     - `packages/web/src/lib/api-proxy-policy.ts`: thêm `x-total-rows` vào `RESPONSE_HEADER_ALLOWLIST` (proxy Next.js trước đó chỉ chuyển tiếp allowlist, `Content-Disposition` đã có sẵn).
  5. **Frontend — Popover chọn tháng (`packages/web/src/app/(portal)/business-trip/page.tsx`):**
     - Nút "Xuất Excel đối soát" mở popover: `<input type="month">` (mặc định tháng hiện tại) + checkbox "Xuất tất cả (không lọc theo tháng)" + nút "Tải xuống Excel".
     - Truyền `month` vào `GET /api/business-trips/export`, đọc tên file từ `Content-Disposition`, đọc `X-Total-Rows`: nếu `0` → toast cảnh báo ("Tháng 11/2026 chưa có chuyến công tác nào" / "Chưa có chuyến công tác nào để đối soát") và **không** tải file.
     - Gỡ hardcode tên file phía FE (trước đây bỏ qua filename BE trả về).
- **Files Modified:**
  - `packages/api/src/validations/business-trip.validation.ts`
  - `packages/api/src/services/business-trip.service.ts` (`exportBusinessTripExcel`)
  - `packages/api/src/controllers/business-trip.controller.ts` (`exportTrips`)
  - `packages/web/src/app/(portal)/business-trip/page.tsx`
  - `packages/web/src/lib/api-proxy-policy.ts`
  - `Plan/GEMINI.md`
- **Kiểm thử:** `tsc --noEmit` chưa chạy được trong phiên (Bash bị chặn bởi chế độ quyền hiện tại) — cần chạy lại `npx tsc --noEmit` trên `packages/api` và `packages/web` để xác nhận.

### ✅ Audit 8 Quy chuẩn UI/UX & Fix các mục FAIL/MISSING (19/11/2026)
- **Trạng thái:** Hoàn thành (`🟢 DONE`)
- **Phạm vi (Strict Scope Guard):** Chỉ sửa module Business Trip (FE + BE). Không đụng Room Booking và Uniform.
- **Tóm tắt công việc đã thực hiện:**
  1. **Xóa sạch tính năng Mã QR Tra cứu khỏi Bản in PDF (`packages/web/src/components/business-trip/BusinessTripPdfModal.tsx`):**
     - Gỡ import `QRCode` và icon `QrCode`, xóa logic sinh `qrDataUrl` trong `exportBusinessTripPdf` và trong component preview.
     - Xóa khối HTML `<div class="qr-box">` + caption "Quét QR để tra cứu" khỏi template in A4; dọn CSS `.qr-box` / `.qr-caption` và tham chiếu trong `@media print`.
     - Xóa khối JSX QR ở header modal preview; cập nhật phụ đề modal từ "Kèm chữ ký số 4 bước & QR Code" → "Kèm chữ ký số 4 bước".
     - Xóa file component mồ côi `packages/web/src/components/business-trip/BusinessTripQrModal.tsx` (không còn nơi nào import).
  2. **Xóa hoàn toàn Cost Center khỏi form Tạo mới (`packages/web/src/app/(portal)/business-trip/new/page.tsx`):** gỡ state `costCenterCode`, logic auto-fill khi chọn dự án, field trong payload submit và nhãn "Dự án / Cost Center".
  3. **Xóa dòng mô tả "5 tỉnh/thành phố trọng điểm"** trong khối Nhu cầu lưu trú (`new/page.tsx`).
  4. **Chuẩn hóa tên cấp duyệt (FE + BE + Email + Seed/Test script):**
     - `"Chị Hương"` / `"Cấp 3 (Chị Hương)"` / `"Chị Hương (Phê duyệt Cấp 3)"` → **"Giám Đốc QTNNL"**.
     - `"Chị Thi"` / `"Hành chính (Chị Thi)"` → **"Hành Chính"**.
     - Áp dụng tại `packages/api/src/services/business-trip.service.ts`, `packages/api/src/workers/business-trip-email.helper.ts`, `packages/web/src/app/(portal)/business-trip/[id]/page.tsx`, `packages/web/src/app/(portal)/business-trip/track/[id]/page.tsx`, `packages/api/prisma/seed-business-trips-demo.ts`, `packages/api/src/scripts/test-business-trip-mail.ts`.
  5. **Dọn import không dùng:** gỡ `useEffect`/`useState`, `Download`, `CheckCircle2`, `Clock`, `XCircle`, `Plane`, `Hotel`, `Users` khỏi `BusinessTripPdfModal.tsx`; gỡ `Globe2`, `Sparkles`, `ShieldCheck`, `ArrowRight`, `CalendarClock`, `Hash` khỏi `business-trip/[id]/page.tsx`; gỡ hằng `TRANSPORT_LABEL` không dùng trong email helper.

### ✅ Fix lỗi biên dịch TypeScript `trackUrl` trong `BusinessTripPdfModal.tsx` (19/11/2026)
- **Trạng thái:** Hoàn thành (`🟢 DONE`)
- **File đã sửa:** `packages/web/src/components/business-trip/BusinessTripPdfModal.tsx`
- **Tóm tắt:** Khôi phục khai báo `const trackUrl = getTrackingUrl(trip.id);` trong hàm `exportBusinessTripPdf` để khắc phục lỗi `Cannot find name 'trackUrl'` ở phần footer PDF.

### ✅ Fix lỗi đếm số lượng (Badge Count) trên các Tab Danh sách và rà soát chuẩn hóa điều kiện lọc trạng thái vé cho từng Tab (18/11/2026)
- **Trạng thái:** Hoàn thành (`🟢 DONE`)
- **Tóm tắt công việc đã thực hiện:**
  1. **Kiểm toán & Chuẩn hóa điều kiện lọc `where` (`buildBusinessTripTabWhere` trong `packages/api/src/services/business-trip.service.ts`):**
     - `all` ("Tất cả chuyến đi"): Không lọc `status` (áp dụng Data Isolation cho user thường).
     - `my_requests` ("Đơn của tôi"): Lọc theo `createdById` hoặc `requesterId` trùng `currentUser.id`.
     - `pending_approvals` ("Line Manager cấp 1/2/3 duyệt"): Chỉ lấy `status: "WAITING_FOR_APPROVAL"` và `currentStep: { in: [1, 2, 3] }` (loại bỏ hoàn toàn `DRAFT`, `CONFIRMED`, `WAITING_FOR_ADMINISTRATIVE`, `CANCEL_REQUESTED`, `RESCHEDULE_REQUESTED`).
     - `admin_queue` ("Hành Chính Duyệt"): Chỉ lấy `status: "WAITING_FOR_ADMINISTRATIVE"` (tương đương `PENDING_HC`).
  2. **API Đếm số lượng gộp (`GET /api/business-trips/count`):** Dùng `Promise.all` với `prisma.businessTripRequest.count()` trả về `{ totalCount, myCount, managerCount, adminCount }`.
  3. **Frontend (`packages/web/src/app/(portal)/business-trip/page.tsx`):** Fetch `/api/business-trips/count` **1 lần duy nhất** lúc mount (`useEffect(..., [])`) và hiển thị số lượng cố định trên badge của cả 4 tab.

### ✅ UI Updates & PDF Export Refactor — Business Trip (18/11/2026)
- **Trạng thái:** Hoàn thành (`🟢 DONE`)
- **Tóm tắt 3 đầu việc đã thực hiện:**
  1. **Mở rộng ô Ghi chú (Khối Lịch trình & Hành khách):** Chuyển đổi ô `<input type="text">` thành `<textarea>` (`min-h-[60px]`/`min-h-[72px]`, hỗ trợ xuống dòng tự nhiên) trong `packages/web/src/app/(portal)/business-trip/[id]/page.tsx` để hiển thị toàn bộ nội dung ghi chú chặng bay / ghi chú vé mà không bị khuất chữ.
  2. **Đồng bộ & Sửa File Xuất PDF (`packages/web/src/components/business-trip/BusinessTripPdfModal.tsx`):**
     - Đổi nhãn `"Dự toán / Thực tế"` thành **"Tổng Kinh Phí"**.
     - Đồng bộ Single Source of Truth dữ liệu **Vé máy bay chính thức** (`formatTicketDataForDisplay` kết hợp fallback `adminAttachments`) cho mã PNR, số hiệu chuyến bay, giờ bay, ghi chú và danh sách hành khách từng chặng khớp 100% với HTML Email và Web UI.
  3. **Đánh dấu bắt buộc trường "Hạn CCCD" (`cccdExpiryDate`):**
     - Thêm dấu sao đỏ (`*`) và thuộc tính `required` ở UI + validation khi submit trong `packages/web/src/app/(portal)/business-trip/new/page.tsx`.
     - Bắt buộc `cccdExpiryDate` trong Zod schema `participantInputSchema` tại `packages/api/src/validations/business-trip.validation.ts`.

### ✅ UI Updates & Logic Auto-fill — Nhu cầu lưu trú, Tiến trình duyệt & Lịch trình (18/11/2026)
- **Trạng thái:** Hoàn thành (`🟢 DONE`)
- **Tóm tắt công việc đã thực hiện:**
  1. **Khối 4 — Nhu cầu lưu trú (`packages/web/src/app/(portal)/business-trip/new/page.tsx`):**
     - Xóa dòng mô tả phụ `"Lựa chọn Nhà công vụ hoặc Khách sạn tại 5 tỉnh/thành phố trọng điểm."`.
     - Chuyển dropdown 5 tỉnh thành `<input type="text" />` (`Tỉnh / Thành phố lưu trú`), liên kết state với Khối 1 (`departureRegion`) và điểm đến chặng bay đầu (`itineraries[0]?.toLocation`): tự động trích xuất & khóa cứng (`readOnly`/`disabled`) khi đi **Nước ngoài** (`ABROAD`), cho phép nhập tự do khi **Trong nước**.
     - Đổi label `"Ghi chú tên Khách sạn mong muốn"` thành **"Ghi Chú"**.
  2. **Tiến trình duyệt 3 cấp & Hành chính (`[id]/page.tsx`, `new/page.tsx`, `BusinessTripStatusBadge.tsx`, `track/[id]/page.tsx`):**
     - Cập nhật rule Cấp 3: `"🌏 Quy tắc phê duyệt Cấp 3: Chuyến công tác đi Nước ngoài bắt buộc phải qua bước phê duyệt của Giám Đốc QTNNL trước khi chuyển sang Hành Chính."`.
     - Đổi `"Cấp 3 (Chị Hương)"` / `"Chị Hương (Phê duyệt Cấp 3)"` thành **"Giám Đốc QTNNL"** và `"Hành chính (Chị Thi)"` thành **"Hành Chính"**.

### ✅ Cập nhật UI Danh sách, Xóa QR Code & Form Tạo mới Business Trip (18/11/2026)
- **Trạng thái:** Hoàn thành (`🟢 DONE`)
- **Tóm tắt công việc đã thực hiện:**
  1. **Trang Danh sách (`packages/web/src/app/(portal)/business-trip/page.tsx`):** Đổi tên tab `"Chờ tôi duyệt"` → **"Line Manager cấp 1/2/3 duyệt"** (badge vàng) và `"Hàng đợi Hành chính"` → **"Hành Chính Duyệt"** (badge đỏ).
  2. **Xóa bỏ tính năng QR Code:** Gỡ bỏ nút `"Mở QR Tra cứu"`, nút `QR` và `BusinessTripQrModal` khỏi trang Danh sách (`page.tsx`), Chi tiết (`[id]/page.tsx`) và Tạo mới (`new/page.tsx`).
  3. **Form Tạo mới (`packages/web/src/app/(portal)/business-trip/new/page.tsx`):**
     - Xóa UI trường nhập liệu `"Dự án / Mã Cost Center"`.
     - Thu gọn dropdown `"Khu vực đến công tác (Smart Location Filter)"` còn 2 lựa chọn: **Trong nước** (map về enum `SOUTHERN`, lọc toàn bộ sân bay nội địa VN) và **Nước ngoài (Abroad)** (`ABROAD`, giữ nguyên State Machine 3 cấp).

### ✅ Refactor UI Bảng Hành Khách Tổng Hợp (5 cột gọn gàng) — Business Trip Detail
- **Trạng thái:** Hoàn thành (`🟢 DONE`)
- **Phạm vi (Strict Scope Guard):** Chỉ sửa khối `Bảng Hành khách tổng hợp` trong `packages/web/src/app/(portal)/business-trip/[id]/page.tsx`.
- **Tóm tắt công việc đã thực hiện:**
  - Rút gọn từ 7 cột xuống **5 cột** thoáng đãng: **Hành khách** (Họ tên + Email), **CCCD / Passport** (Số giấy tờ + `HSD: dd/mm/yyyy`), **Chức danh / Phòng ban** (`min-w-[180px]`), **Ngày sinh** (căn giữa, `whitespace-nowrap`), **Chặng bay** (căn phải, `whitespace-nowrap`).
  - Sửa lỗi badge `✈ Chặng X` bị bóp méo thành hình oval bằng `inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium bg-sky-50 text-sky-700 border border-sky-200 whitespace-nowrap`.
  - Chuẩn hóa header `bg-slate-50 uppercase tracking-wider whitespace-nowrap`, padding `py-3 px-4 align-top` và bọc `overflow-x-auto`.

### ✅ Hoàn thiện Luồng Email & State Machine Phê Duyệt 4 Kịch bản (Kèm Lịch sử người vừa duyệt & Chốt chặn Hành chính)
- **Trạng thái:** Hoàn thành (`🟢 DONE`)
- **Phạm vi (Strict Scope Guard):** Chỉ xử lý trong `packages/api/src/services/business-trip.service.ts` và `packages/api/src/workers/business-trip-email.helper.ts`. Tuyệt đối không đụng vào Room Booking và Uniform.
- **Tóm tắt công việc đã thực hiện:**
  1. **Chuẩn hóa State Machine 4 Kịch bản trong `approveBusinessTrip` & `resolveTripTotalSteps` (`packages/api/src/services/business-trip.service.ts`):**
     - **Kịch bản 1 (Tạo đơn mới):** Trạng thái `PENDING_MANAGER` (`WAITING_FOR_APPROVAL`, `currentStep = 1`), gửi mail cho **Manager (Cấp 1)** với `statusText = "Chờ Cấp 1 Manager duyệt"`.
     - **Kịch bản 2 (Cấp 1 Manager vừa duyệt):** Chuyển sang `PENDING_BOD` (`WAITING_FOR_APPROVAL`, `currentStep = 2`), gửi mail cho **BOD (Cấp 2)** với `statusText = "Chờ Cấp 2 BOD duyệt"` và `previousActionText = "Cấp 1 Manager đã duyệt"`.
     - **Kịch bản 3 (Cấp 2 BOD vừa duyệt — Tách 2 ngã rẽ):**
       + **3A. Đơn đi "Nước ngoài" (`totalSteps = 3`):** Chuyển sang `PENDING_L3` (`WAITING_FOR_APPROVAL`, `currentStep = 3`), gửi mail cho **Chị Hương (Cấp 3)** với `statusText = "Chờ Cấp 3 Chị Hương duyệt"` và `previousActionText = "Cấp 2 BOD đã duyệt"`.
       + **3B. Đơn đi "Trong nước" (`totalSteps = 2`):** Chuyển thẳng sang `PENDING_HC` (`WAITING_FOR_ADMINISTRATIVE`), gửi mail cho **Hành chính (Chị Thi)** với `statusText = "Chờ Hành chính xử lý / xuất vé"` và `previousActionText = "Cấp 2 BOD đã duyệt"`.
     - **Kịch bản 4 (Cấp 3 Chị Hương vừa duyệt — Đơn Nước ngoài):** Chuyển sang `PENDING_HC` (`WAITING_FOR_ADMINISTRATIVE`), gửi mail cho **Hành chính (Chị Thi)** với `statusText = "Chờ Hành chính xử lý / xuất vé"` và `previousActionText = "Cấp 3 Chị Hương đã duyệt"`.
  2. **Cập nhật Helper & HTML Email Template (`packages/api/src/workers/business-trip-email.helper.ts`):**
     - Cập nhật `getBusinessTripStatusText` và `getBusinessTripStatusStyle` hỗ trợ đầy đủ `"Chờ Cấp 1 Manager duyệt"`, `"Chờ Cấp 2 BOD duyệt"`, `"Chờ Cấp 3 Chị Hương duyệt"` và `"Chờ Hành chính xử lý / xuất vé"` (`PENDING_HC`).
     - Bổ sung dòng **"✅ Lịch sử vừa duyệt"** (`✔ Cấp 1 Manager đã duyệt` / `✔ Cấp 2 BOD đã duyệt` / `✔ Cấp 3 Chị Hương đã duyệt`) vào bảng `renderGeneralInfo` và đoạn mở đầu (`headline`) của `handleBusinessTripApprovalRequest` & `handleBusinessTripAdminQueue`.
     - Đảm bảo mọi email test vẫn định tuyến về `thanhdnd@coteccons.vn` (qua `resolveBtRecipients`) trong khi nhãn tên người duyệt/xử lý hiển thị chuẩn xác theo từng cấp.

### ✅ Đồng bộ tên Trạng thái Phê duyệt (Duyệt 3 cấp: Manager -> BOD -> Chị Hương) giữa Email và Web UI
- **Trạng thái:** Hoàn thành (`🟢 DONE`)
- **Phạm vi (Strict Scope Guard):** Chỉ xử lý trong module **Business Trip** (`packages/api/src/services/business-trip.service.ts`, `packages/api/src/workers/business-trip-email.helper.ts`, `packages/web/src/components/business-trip/BusinessTripStatusBadge.tsx`, và các trang danh sách/chi tiết/tra cứu Business Trip). Tuyệt đối không đụng vào Room Booking và Uniform.
- **Tóm tắt công việc đã thực hiện:**
  1. **Xây dựng Helper Mapping Trạng thái (`getBusinessTripStatusText` & `getBusinessTripStatusStyle`):**
     - Ánh xạ chính xác `BtStatus` trong `schema.prisma` kết hợp với `currentStep` (luồng duyệt 3 cấp) và các mã trạng thái mở rộng sang Tiếng Việt khớp 100% với Web UI:
       + `WAITING_FOR_APPROVAL` (Step 1) / `PENDING_MANAGER` / `PENDING_L1` $\rightarrow$ **"Chờ Manager duyệt"**
       + `WAITING_FOR_APPROVAL` (Step 2) / `PENDING_BOD` / `PENDING_L2` $\rightarrow$ **"Chờ BOD duyệt"**
       + `WAITING_FOR_APPROVAL` (Step 3) / `PENDING_L3` $\rightarrow$ **"Chờ Chị Hương duyệt"**
       + `WAITING_FOR_ADMINISTRATIVE` / `APPROVED` $\rightarrow$ **"Đã duyệt — Chờ xuất vé / phòng"**
       + `CONFIRMED` $\rightarrow$ **"Đã hoàn tất vé & dịch vụ"**
       + `REQUEST_UPDATE` $\rightarrow$ **"Cần bổ sung thông tin"**
       + `RESUBMITTED` $\rightarrow$ **"Đã bổ sung & gửi lại"**
       + `REJECTED` $\rightarrow$ **"Bị từ chối"**
       + `CANCEL_REQUESTED` $\rightarrow$ **"Chờ duyệt hủy chuyến"**
       + `RESCHEDULE_REQUESTED` $\rightarrow$ **"Chờ duyệt đổi lịch"**
       + `CANCELLED` / `CANCEL_APPROVED` $\rightarrow$ **"Đã hủy chuyến"**
       + `DRAFT` $\rightarrow$ **"Bản nháp"**
  2. **Cập nhật Payload của Email Queue & Xuất Excel (`business-trip.service.ts`):**
     - Tự động đính kèm `statusText` và `statusVi` được tính từ `getBusinessTripStatusText` vào toàn bộ các lệnh `queueBtEmail` (`emailQueue.add`).
     - Cập nhật `exportBusinessTripExcel` dùng `getBusinessTripStatusText(t.status, t.currentStep)` thay cho mã Enum thô.
  3. **Cập nhật HTML Email Template (`business-trip-email.helper.ts`) & Web UI Badge (`BusinessTripStatusBadge.tsx`):**
     - Đồng bộ `BT_BADGES`, `sendBtMail` và bổ sung dòng **"📊 Trạng thái phê duyệt"** trong bảng `renderGeneralInfo` với màu sắc CSS chuẩn UI:
       + Chờ duyệt: Cam/Vàng (`#f59e0b` / `background-color:#FEF3C7;color:#D97706;border:1px solid #f59e0b;`)
       + Đã duyệt / Hoàn tất: Xanh lá (`#10b981` / `background-color:#D1FAE5;color:#059669;border:1px solid #10b981;`)
       + Từ chối: Đỏ (`#ef4444` / `background-color:#FEE2E2;color:#DC2626;border:1px solid #ef4444;`)
     - Cập nhật `BusinessTripStatusBadge.tsx` nhận thêm prop `currentStep` để hiển thị rõ cấp đang chờ duyệt (`Chờ Manager duyệt`, `Chờ BOD duyệt`, `Chờ Chị Hương duyệt`).

### ✅ Fix lỗi "Không tìm thấy chuyến công tác hoặc bạn không có quyền xem" ở trang Chi tiết (`/business-trip/[id]`)
- **Trạng thái:** Hoàn thành (`🟢 DONE`)
- **Tóm tắt công việc đã thực hiện:**
  1. **Sửa lỗi Prisma Validation Error tại `getBusinessTripById` (`packages/api/src/services/business-trip.service.ts`):**
     - Gộp `department` và `manager` vào bên trong `requester.select` thay vì dùng cả `select` và `include` cùng cấp.
     - Chuẩn hóa tham số `id`: hỗ trợ tìm kiếm linh hoạt theo CUID `id`, mã `code` hoặc mã có tiền tố `#` (`#BT-2026-TEST-MAIL`).
  2. **Mở rộng phân quyền cho Admin & Hành chính:**
     - Cho phép các role `ADMIN`, `IT`, `AGENT`, `BOD`, `DEPT_ADMIN`, `HC`, `HR`, `ADMINISTRATIVE` và email cấu hình Hành chính (`adminThyEmail`, `level3ApproverEmail`, `picEmails`) bypass kiểm tra IDOR để xem toàn bộ chuyến công tác.
     - Bổ sung `console.error` chi tiết trước khi trả về `404` và `403`.
  3. **Cải thiện hiển thị mã lỗi trên Frontend (`packages/web/src/app/(portal)/business-trip/[id]/page.tsx`):**
     - Ghi log `console.error` kèm mã HTTP Status lên trình duyệt và hiển thị badge `HTTP {status}` trên giao diện lỗi.

### ✅ Vá toàn bộ lỗ hổng Bảo mật, Phân quyền API & Data Isolation sau QA Audit (Phase 12 Patch)
- **Trạng thái:** Hoàn thành (`🟢 DONE`)
- **Tóm tắt công việc đã thực hiện:**
  1. **Khắc phục lỗ hổng Data Isolation ở `getBusinessTripById` & `listBusinessTrips` (`packages/api/src/services/business-trip.service.ts`):**
     - Tại `getBusinessTripById`: Luôn kiểm tra quyền truy cập (`isOwner || isParticipant || isApprover || isAdminOrAgent`), ngăn chặn người dùng trái phép xem đơn của phòng ban khác.
     - Tại `listBusinessTrips` (nhánh `query.tab === "admin_queue"`): Bổ sung chốt chặn `if (!isAdminOrAgent)` chỉ trả về các đơn liên quan trực tiếp đến `currentUser`, triệt tiêu hoàn toàn nguy cơ nhân viên thường truyền `?tab=admin_queue` để xem trộm đơn toàn công ty.
  2. **Bổ sung Phân quyền Duyệt / Từ chối Hủy & Đổi vé Phase 12 (`assertCancelOrRescheduleApprover`):**
     - Tạo hàm bảo vệ `assertCancelOrRescheduleApprover` áp dụng cho cả 4 hàm: `approveCancelTrip`, `rejectCancelTrip`, `approveRescheduleTrip`, `rejectRescheduleTrip`.
     - Trên Production: Chặn người tạo tự duyệt yêu cầu hủy/đổi của chính mình; bắt buộc người xử lý phải thuộc cấp Quản lý của đoàn (`lineManagerEmail` / `deptHeadEmail`) hoặc có role `ADMIN`, `BOD`, `AGENT`, `IT`, `DEPT_ADMIN`.
     - Trên Dev/Test (`allowSelfApproval = true`): Duy trì mở khóa mượt mà để hỗ trợ kịch bản test E2E 1 tài khoản.
  3. **Bổ sung Phân quyền Dữ liệu cho Báo cáo Thống kê & Xuất Excel (`getBusinessTripAnalytics` & `exportBusinessTripExcel`):**
     - Áp dụng bộ lọc Data Isolation theo `currentUser`: Chỉ `ADMIN`, `IT`, `AGENT`, `BOD` mới trích xuất được dữ liệu toàn công ty; nhân viên thông thường chỉ thống kê và xuất Excel các chuyến công tác của chính mình hoặc mình quản lý.
  4. **Bảo vệ IDOR & Quyền phê duyệt Bảng kê Quyết toán (`getExpenseClaim` & `reviewExpenseClaim`):**
     - Tại `getExpenseClaim`: Kiểm tra nghiêm ngặt quyền xem (chỉ người tạo, thành viên đoàn, người duyệt hoặc Admin/Hành chính).
     - Tại `reviewExpenseClaim`: Chặn tự duyệt quyết toán trên Production và yêu cầu người duyệt phải là Quản lý đoàn hoặc Admin/Hành chính/BOD.
  5. **Bổ sung Role-check Hành chính (`assertAdminOrAgentPermission`):**
     - Áp dụng cho 3 hàm: `sendProvisionalTicket`, `adminUploadTickets`, `deleteAdminAttachment` nhằm đảm bảo trên Production chỉ Bộ phận Hành chính (`AGENT`) hoặc Quản trị viên mới được thao tác vé.
  6. **Chuẩn hóa chuỗi Fallback `FRONTEND_URL` trong Email Worker (`business-trip-email.helper.ts`):**
     - Mở rộng chuỗi nhận diện `process.env.FRONTEND_URL || process.env.NEXT_PUBLIC_FRONTEND_URL || process.env.NEXTAUTH_URL` và ghi log cảnh báo rõ ràng nếu chạy Production mà thiếu cấu hình domain.

### ✅ Senior QA Audit: Rà soát Toàn diện Mã nguồn, Đánh giá Lỗ hổng & Kịch bản Kiểm thử E2E (Phase 1-12)
- **Trạng thái:** Hoàn thành (`🟢 DONE`)
- **Tóm tắt công việc đã thực hiện:**
  1. **Health Check Cú pháp, Môi trường & TypeScript:**
     - Rà soát toàn bộ các điểm khai báo URL: phát hiện fallback `http://localhost:3033` tại email helper và PDF modal.
     - Kiểm tra cờ `ALLOW_SELF_APPROVAL`: cảnh báo việc cờ này mở toang quyền truy cập xem đơn `getBusinessTripById` khi ở môi trường Dev/Test.
     - Rà soát các điểm ép kiểu `any`: đảm bảo các luồng chính không bị crash runtime.
  2. **Thẩm định Logic Luồng chính (Core E2E Flows):**
     - **Form Create:** Xác nhận đã chặn cả 2 phía Frontend & Backend cho các điều kiện: Ngày Check-out < Check-in và Giờ chặng về <= Giờ chặng đi.
     - **Approval State Machine:** Làm rõ vòng đời trạng thái thực tế trong database (`WAITING_FOR_APPROVAL` [Step 1] $\rightarrow$ `WAITING_FOR_APPROVAL` [Step 2] $\rightarrow$ `WAITING_FOR_ADMINISTRATIVE` $\rightarrow$ `CONFIRMED`) và khẳng định hệ thống không sử dụng chuỗi enum `L1_APPROVED` / `L2_APPROVED`.
     - **Hành chính Xuất vé:** Nút Gửi thông tin vé tham khảo và Upload vé hiển thị đúng logic, hỗ trợ xem/tải vé đính kèm.
     - **Luồng Đổi/Hủy vé (Phase 12):** Nút Yêu cầu đổi lịch / Hủy chuyến được khóa chuẩn khi đơn chưa qua L2; trạng thái duyệt Hủy lưu chuẩn Prisma Enum là `CANCELLED` (2 chữ L).
     - **Quyết toán (Phase 8):** Công thức đối trừ tạm ứng $\text{netSettlement} = \text{totalActual} - \text{advance}$ hoạt động chuẩn xác với 3 trạng thái màu hiển thị (Công ty chi thêm / Nhân viên hoàn ứng / Khớp 100%).
  3. **Đánh giá An toàn Dữ liệu (Data Privacy & PDF/QR):**
     - Xác nhận API Public Tracking `/api/business-trips/track/:id` an toàn 100%, tuân thủ Nghị định 13/2023/NĐ-CP (loại bỏ hoàn toàn CCCD, Passport, SĐT cá nhân).
     - Kiểm tra template HTML PDF: font Segoe UI / Roboto hỗ trợ tiếng Việt sắc nét, layout fixed table ngắt trang chuẩn.
     - Phát hiện 4 lỗ hổng bảo mật và phân quyền (Bypass admin queue, Lộ Analytics/Export, IDOR Quyết toán, Thiếu role check upload vé).
  4. **Thiết lập Checklist Kiểm thử Toàn diện (18 Test Cases):**
     - Lập bảng ma trận kiểm thử E2E chi tiết từ `TC_CR_01` đến `TC_PDF_01` phân loại theo mức độ ưu tiên (Critical, High, Medium) phục vụ nghiệm thu thực tế trên trình duyệt.

### ✅ Vá lỗi UX (Ràng buộc Check-out, Cảnh báo Giờ bay khứ hồi) & Bảo mật dữ liệu cá nhân Public QR (Nghị định 13/2023/NĐ-CP)
- **Trạng thái:** Hoàn thành (`🟢 DONE`)
- **Tóm tắt công việc đã thực hiện:**
  1. **Ràng buộc Ngày Check-out liên kết động với Ngày Check-in (`packages/web/.../new/page.tsx`):**
     - Đặt thuộc tính `min={st.checkInDate || undefined}` trên input Ngày Check-out để ngăn người dùng chọn ngày trả phòng trước ngày nhận phòng ngay trên giao diện.
     - Khi người dùng thay đổi Ngày Check-in mà ngày Check-out hiện tại nhỏ hơn Check-in mới, hệ thống tự động điều chỉnh Check-out bằng Check-in và tự động tính lại `totalNights`.
     - Thêm validation chặn submit form nếu có phòng nào có `checkOutDate < checkInDate`.
  2. **Cảnh báo & Ràng buộc Giờ bay khứ hồi (`packages/web/.../new/page.tsx`):**
     - Tính toán `isReturnFlightEarlier`: khi có từ 2 chặng bay và giờ khởi hành chặng về (`itineraries[1].departureTime`) nhỏ hơn hoặc bằng giờ khởi hành chặng đi (`itineraries[0].departureTime`).
     - Hiển thị Alert Banner nổi bật màu vàng/cam trong khu vực Lịch trình bay cảnh báo người dùng kiểm tra lại ngày/giờ cất cánh.
     - Chặn thao tác submit gửi duyệt (trừ khi lưu nháp `isDraft: true`).
  3. **Bảo mật Dữ liệu Cá nhân trên Endpoint Tra cứu QR Public (Nghị định 13/2023/NĐ-CP):**
     - Xây dựng service riêng `getBusinessTripForTracking(id)` tại `packages/api/src/services/business-trip.service.ts` với `select` projection bảo mật: **loại bỏ hoàn toàn** các trường nhạy cảm `idCardNumber` (CCCD), `passportNumber` (Hộ chiếu), `phoneNumber` (Số điện thoại), `dateOfBirth` (Ngày sinh) khỏi danh sách người đi (`participants`).
     - Tạo hàm controller `getTripForTracking` trong `packages/api/src/controllers/business-trip.controller.ts`.
     - Cập nhật định tuyến `GET /api/business-trips/track/:id` trong `packages/api/src/routes/business-trip.routes.ts` để gọi endpoint sanitized này.
     - Đảm bảo trang `/track/[id]` hiển thị mượt mà thẻ lên máy bay, tiến độ và vé đính kèm mà không để lộ thông tin định danh cá nhân nhạy cảm ra ngoài internet.
  4. **Kiểm tra Type-safe & Tuân thủ Strict Scope Guard:**
     - Typecheck backend (`@ctd/api`) và frontend (`@ctd/web`) đạt 0 lỗi.
     - Tuyệt đối không can thiệp vào bất kỳ file nào của Uniform hay Room Booking.

### ✅ Cấu hình mở khóa Self-Approval trên môi trường Dev/Test & bảo vệ Production (Module Business Trip)
- **Trạng thái:** Hoàn thành (`🟢 DONE`)
- **Tóm tắt công việc đã thực hiện:**
  1. **Điều kiện mở khóa Environment-aware (Self-Approval Guard):**
     - Đặt cờ `allowSelfApproval = process.env.NODE_ENV !== "production" || process.env.ALLOW_SELF_APPROVAL === "true";`
     - **Tại `assertApproverPermission` (Phê duyệt Cấp 1, Cấp 2, Từ chối, Yêu cầu sửa):** 
       + Khi ở Dev/Test hoặc khi bật `ALLOW_SELF_APPROVAL=true`: Cho phép người tạo đơn tự phê duyệt trên chính đơn của mình và tự duyệt qua mọi cấp để test trọn vẹn luồng.
       + Khi ở Production: Giữ nguyên chốt chặn nghiêm ngặt `if (!allowSelfApproval && trip.requesterId === currentUser.id) throw new AppError("Bạn không thể tự phê duyệt...")`.
     - **Tại `reviewExpenseClaim` (Phê duyệt Quyết toán chi phí Phase 8):**
       + Tương tự, mở khóa khi ở Dev/Test hoặc `ALLOW_SELF_APPROVAL=true`, duy trì bảo vệ khi lên Production.
  2. **Cập nhật Biến môi trường (`packages/api/.env.example` & `packages/api/.env`):**
     - Bổ sung `ALLOW_SELF_APPROVAL=true` kèm ghi chú hướng dẫn: `# Cho phép dùng 1 tài khoản tự tạo và tự duyệt đơn khi test (Đặt thành false trên Production)`.
  3. **Kiểm tra Type-safe & Regression Check:**
     - Typecheck backend (`@ctd/api`) và frontend (`@ctd/web`) đạt 0 lỗi.
     - Tuân thủ 100% Strict Scope Guard: Tuyệt đối không chạm vào Uniform và Room Booking.


### ✅ Tinh chỉnh UI/UX Action Bar (Trang Chi tiết `business-trip/[id]/page.tsx`)
- [x] Container Header: `flex flex-col md:flex-row justify-between items-start md:items-center gap-4 w-full mb-6`.
- [x] Nút Back: thêm `whitespace-nowrap shrink-0`, `text-sm text-slate-500 hover:text-slate-800` → chữ "Quay lại danh sách chuyến công tác" luôn nằm trên 1 dòng.
- [x] Cụm nút bên phải: `flex flex-wrap items-center justify-end gap-x-2 gap-y-2` (khoảng cách dòng đều nhau khi wrap).
- [x] Đồng bộ kích thước toàn bộ nút: `h-10 px-4 text-sm whitespace-nowrap` → cao bằng nhau, không rớt chữ.
- [x] Nút ưu tiên hiển thị ngoài: **Mã QR Tra cứu**, **Xuất PDF**, **Phê duyệt / Xử lý đơn**, **Hành chính đặt dịch vụ**, **Yêu cầu đổi lịch / hủy chuyến** (khi đã APPROVED).
- [x] Gom nút phụ vào dropdown **"⋯ Thao tác khác"**: Gửi thông tin vé tham khảo, Chỉnh sửa đơn, Rút lại đơn (đóng khi click ra ngoài / nhấn Esc).
- [x] Type-check `@ctd/web` 0 lỗi; không đụng Uniform / Room Booking.

### ✅ Hoàn thiện Tính năng QR Code Tra cứu nhanh & Dynamic Base URL (Quick Tracking Mobile Boarding Pass)
- **Trạng thái:** Hoàn thành (`🟢 DONE`)
- **Tóm tắt công việc đã thực hiện:**
  1. **Tự động nhận diện Dynamic Base URL (Hỗ trợ Localhost:3033 & Production):**
     - Xóa bỏ mọi chuỗi fix cứng localhost/domain.
     - **Frontend Client-side:** Sử dụng `typeof window !== 'undefined' && window.location?.origin ? window.location.origin : (process.env.NEXT_PUBLIC_FRONTEND_URL || 'http://localhost:3033').replace(/\/$/, '')`.
     - **Backend API Server-side:** Sử dụng `(process.env.FRONTEND_URL || 'http://localhost:3033').replace(/\/$/, '')`.
     - Cập nhật `.env.example` của `packages/web`, `packages/api` và root project để DevOps dễ dàng bàn giao và cấu hình môi trường.
  2. **Đảm bảo QR Code trỏ chuẩn xác 100% về Route Tra cứu nhanh (`/business-trip/track/[id]`):**
     - Rà soát toàn bộ các điểm sinh QR: Popup Modal UI (`BusinessTripQrModal.tsx`), Bản in PDF A4 (`BusinessTripPdfModal.tsx`), và Email Thông báo vé chính thức (`business-trip-email.helper.ts`).
     - Tất cả QR code đều mã hóa đường dẫn `.../business-trip/track/${id}`, tuyệt đối không trỏ về trang chi tiết quản trị (`/business-trip/${id}`).
  3. **Tra cứu nhanh không cần đăng nhập phức tạp (Guest / Public Track Mode):**
     - Mở endpoint công khai `GET /api/business-trips/track/:id` trên backend API (đặt trước middleware `requireAuth`).
     - Bổ sung cấu hình proxy `isPublicApiPath` cho `business-trips/track` trên Next.js Proxy.
     - Hook `useBusinessTripTrack` cho phép nhân viên quét mã QR tại sân bay bằng bất kỳ ứng dụng nào (Zalo, Camera iPhone, Chrome/Safari Mobile) xem ngay Boarding Pass mà không bị chặn bởi phiên đăng nhập.
  4. **Tối ưu UI Mobile Boarding Pass (`/business-trip/track/[id]`):**
     - Giao diện thẻ lên máy bay (Boarding Pass) điện tử sắc nét, chuẩn phong cách hàng không Coteccons.
     - Hiển thị trực quan Tiến độ 4 bước với chỉ báo rõ ràng: `✓ ĐÃ XUẤT VÉ` (màu xanh lá) khi Bước 4 hoàn thành, hoặc `⏳ CHỜ XUẤT VÉ` khi đang xử lý.
     - Thông tin chặng bay đầy đủ: Tên sân bay chuẩn hóa (`formatAirportDisplay`), ngày giờ cất cánh, hạng vé (`Economy` / `Business`), mã PNR và số hiệu chuyến bay.
     - 2 Nút CTA to rõ, tối ưu cho ngón tay trên điện thoại:
       + **"📥 Tải vé"** trực tiếp cho từng chặng bay (chỉ xuất hiện khi Hành chính đã upload vé ở Bước 4).
       + **"📄 Xuất PDF Phiếu công tác"** khổ A4 chuẩn Coteccons.

### ✅ Phase 12: Phân luồng Trạng thái & Phê duyệt Đổi/Hủy chuyến (State Machine Partitioning & Change/Cancel Approval Workflow)
- **Trạng thái:** Hoàn thành (`🟢 DONE`)
- **Tóm tắt công việc đã thực hiện:**
  1. **Logic Phân luồng Trạng thái (State Machine Guard):**
     - **Khi đơn đang `PENDING_L1` hoặc `PENDING_L2` (`WAITING_FOR_APPROVAL`) hoặc `DRAFT`/`REQUEST_UPDATE`:**
       + Chưa tốn tiền mua vé $\rightarrow$ Người dùng được phép **Chỉnh sửa đơn** (link trực tiếp sang `/business-trip/new?edit=${id}`, tái nạp dữ liệu và submit `PATCH /api/business-trips/:id`, tự động reset về Step 1 nếu cần duyệt lại).
       + Người dùng được phép **Rút lại đơn (Thu hồi / Xóa đơn)** trực tiếp không cần ai duyệt (`DELETE /api/business-trips/:id/cancel` chuyển trạng thái sang `CANCELLED` ngay lập tức).
     - **Khi đơn đã `APPROVED` (`WAITING_FOR_ADMINISTRATIVE` hoặc `CONFIRMED`):**
       + Đã tốn chi phí $\rightarrow$ Khóa hoàn toàn chức năng tự ý Edit/Delete.
       + Action Buttons tại trang chi tiết tự động đổi thành **"🔄 Yêu cầu đổi lịch"** và **"🚫 Yêu cầu hủy chuyến"**.
       + Khi người dùng gửi yêu cầu, hệ thống yêu cầu bắt buộc nhập lý do và chuyển trạng thái sang `RESCHEDULE_REQUESTED` hoặc `CANCEL_REQUESTED`.
  2. **Prisma Schema & Database Migration (`packages/api/prisma`):**
     - Mở rộng enum `BtStatus`: bổ sung 2 trạng thái `CANCEL_REQUESTED` và `RESCHEDULE_REQUESTED`.
     - Bổ sung các trường quản lý vào `BusinessTripRequest`: `cancelReason`, `rescheduleReason`, `cancelRequestedAt`, `rescheduleRequestedAt`, `actionApprovedBy`, `actionApprovedAt`, `previousStatus`.
     - Tạo và áp dụng migration chính thức `20261102093000_add_business_trip_cancel_reschedule_flow`.
  3. **Backend 6 Endpoints kiểm soát luồng (`packages/api`):**
     - `POST /business-trip/:id/request-cancel`: Yêu cầu hủy chuyến (chỉ cho phép khi status là `APPROVED`).
     - `POST /business-trip/:id/request-reschedule`: Yêu cầu đổi vé / đổi lịch (chỉ cho phép khi status là `APPROVED`).
     - `POST /business-trip/:id/approve-cancel`: Quản lý / Hành chính duyệt hủy $\rightarrow$ Hủy sự kiện lịch Outlook Graph API và cập nhật `status = CANCELLED`.
     - `POST /business-trip/:id/reject-cancel`: Từ chối hủy $\rightarrow$ Khôi phục lại trạng thái `APPROVED` trước đó (`WAITING_FOR_ADMINISTRATIVE` hoặc `CONFIRMED`).
     - `POST /business-trip/:id/approve-reschedule`: Quản lý / Hành chính duyệt đổi lịch $\rightarrow$ Cập nhật thông tin chặng bay/chi phí mới và chuyển trạng thái về `WAITING_FOR_APPROVAL` (`currentStep = 1` - `PENDING_L1`) để đi lại luồng duyệt từ đầu! Đồng thời gửi email yêu cầu duyệt Bước 1.
     - `POST /business-trip/:id/reject-reschedule`: Từ chối đổi lịch $\rightarrow$ Khôi phục lại trạng thái `APPROVED` trước đó.
     - Gắn route cho cả prefix `/api/business-trips` và `/api/business-trip`.
  4. **Email Worker & Chống Spam BullMQ (Deterministic `jobId` & Dev Safe Recipient):**
     - Hỗ trợ các template email thông báo chuyên nghiệp:
       + `bt-${tripId}-cancel-requested`: Thông báo cho Quản lý / Hành chính có yêu cầu hủy chuyến kèm CTA "👉 Nhấn vào đây để Xem & Phê duyệt yêu cầu trên EMS Portal".
       + `bt-${tripId}-reschedule-requested`: Thông báo yêu cầu đổi vé / lịch trình kèm CTA duyệt.
       + `bt-${tripId}-cancel-approved` & `bt-${tripId}-cancel-rejected`.
       + `bt-${tripId}-reschedule-approved` & `bt-${tripId}-reschedule-rejected`.
     - An toàn môi trường phát triển: tự động chuyển hướng người nhận test về `thanhdnd@coteccons.vn`.
  5. **Giao diện Frontend (`packages/web`):**
     - **Trang Chi tiết (`business-trip/[id]/page.tsx`):**
       + Tách biệt chính xác nút bấm theo trạng thái: Nếu chưa duyệt hiện `Chỉnh sửa đơn` và `Rút lại đơn`; Nếu đã duyệt hiện `🔄 Yêu cầu đổi lịch` và `🚫 Yêu cầu hủy chuyến`.
       + Khi ở trạng thái `CANCEL_REQUESTED` hoặc `RESCHEDULE_REQUESTED`: Hiển thị Banner cảnh báo màu vàng nổi bật ở đầu trang, đồng thời tại cột `APPROVAL FLOW` hiển thị Action Box chuyên dụng với 2 nút `✅ Xác nhận [Hủy/Đổi]` và `❌ Từ chối yêu cầu` (kèm ô nhập chi phí phát sinh nếu có).
     - **Form Tạo / Sửa chuyến công tác (`business-trip/new/page.tsx`):**
       + Hỗ trợ query param `?edit=${id}`, tải thông tin chuyến đi đang chờ duyệt lên form và thực hiện cập nhật qua `PATCH`.
     - **Modal Yêu cầu Đổi / Hủy (`BusinessTripChangeRequestModal.tsx`):**
       + Tích hợp prop `defaultClassify` để tự động chọn đúng tab "Đổi lịch" hoặc "Hủy chuyến" khi mở từ các nút tương ứng.
  6. **Kiểm tra Type-safe & Regression Check:**
     - 100% Type-safe trên cả backend (`packages/api`) và frontend (`packages/web`).
     - Tuân thủ 100% Strict Scope Guard: Không sửa bất kỳ dòng code hay migration nào của Room Booking và Uniform.
- **File đã thêm/sửa:**
  - `packages/api/prisma/schema.prisma`
  - `packages/api/prisma/migrations/20261102093000_add_business_trip_cancel_reschedule_flow/migration.sql` (Tạo mới)
  - `packages/api/src/index.ts`
  - `packages/api/src/routes/business-trip.routes.ts`
  - `packages/api/src/validations/business-trip.validation.ts`
  - `packages/api/src/services/business-trip.service.ts`
  - `packages/api/src/controllers/business-trip.controller.ts`
  - `packages/api/src/workers/business-trip-email.helper.ts`
  - `packages/api/src/workers/email.worker.ts`
  - `packages/web/src/components/business-trip/BusinessTripChangeRequestModal.tsx`
  - `packages/web/src/app/(portal)/business-trip/new/page.tsx`
  - `packages/web/src/app/(portal)/business-trip/[id]/page.tsx`
  - `Plan/GEMINI.md`

#### 🔍 QA & Code Review Audit: Đánh giá Toàn diện Luồng Logic & Email (Phase 12)
- **Ngày thực hiện Audit & Vá lỗi:** 03/11/2026
- **Người thực hiện:** Senior QA & Code Reviewer
- **Tình trạng tổng quan:** Tất cả các luồng cốt lõi (Anti-spam BullMQ, Retry Graph API, Quản lý State Machine L1/L2, Đóng băng & Khôi phục trạng thái Hủy/Đổi) và 100% các chốt chặn phân quyền API/Data Isolation đều đã đạt **PASS**.
- **Danh sách Checklist đã khắc phục (Action Items — 100% Completed):**
  - [x] **[Bảo mật - PASS]** Đã bổ sung phân quyền `assertCancelOrRescheduleApprover` cho 4 API duyệt/từ chối Hủy & Đổi vé: `approveCancelTrip`, `rejectCancelTrip`, `approveRescheduleTrip`, `rejectRescheduleTrip` (`packages/api/src/services/business-trip.service.ts`).
  - [x] **[Bảo mật - PASS]** Đã chặn rò rỉ đơn công tác toàn công ty tại `listBusinessTrips`: Bổ sung kiểm tra `if (!isAdminOrAgent)` cho nhánh `query.tab === "admin_queue"` (`packages/api/src/services/business-trip.service.ts`).
  - [x] **[Bảo mật - PASS]** Đã bổ sung bộ lọc Data Isolation theo `currentUser` cho 2 API trích xuất dữ liệu: `getBusinessTripAnalytics` và `exportBusinessTripExcel`.
  - [x] **[Bảo mật - PASS]** Đã bổ sung kiểm tra IDOR và phân quyền người duyệt cho `getExpenseClaim` & `reviewExpenseClaim` (`packages/api/src/services/business-trip.service.ts`).
  - [x] **[Phân quyền - PASS]** Đã bổ sung `assertAdminOrAgentPermission` (`AGENT`/`ADMIN`) cho các endpoint: `sendProvisionalTicket`, `adminUploadTickets`, và `deleteAdminAttachment` (`packages/api/src/services/business-trip.service.ts`).
  - [x] **[Môi trường - PASS]** Đã chuẩn hóa chuỗi nhận diện `FRONTEND_URL` (`FRONTEND_URL || NEXT_PUBLIC_FRONTEND_URL || NEXTAUTH_URL`) kèm cảnh báo log Production trong `packages/api/src/workers/business-trip-email.helper.ts`.
  - [x] **Đã Audit toàn bộ luồng logic & Email thành công**

### ✅ Phase 11: Chuẩn hóa Danh mục Sân bay Quốc tế/Nội địa & Lọc động theo Khu vực công tác (Smart Region-Based Airport & City Filtering)
- **Trạng thái:** Hoàn thành (`🟢 DONE`)
- **Tóm tắt công việc đã thực hiện:**
  1. **Xây dựng bộ dữ liệu danh mục Sân bay & Thành phố chuẩn (`packages/web/src/lib/business-trip-locations.ts`):**
     - Thiết kế cấu trúc chuẩn `AirportLocation` và `CityLocation` phân theo 4 khu vực địa lý: `SOUTHERN` (Miền Nam), `NORTH` (Miền Bắc), `CENTRAL` (Miền Trung & Tây Nguyên), `ABROAD` (Nước ngoài).
     - Format chuẩn bắt buộc: `{Tên sân bay} ({Mã IATA}) - {Thành phố}, {Quốc gia}`:
       + Miền Nam: Tân Sơn Nhất (SGN), Phú Quốc (PQC), Cần Thơ (VCA), Côn Đảo (VCS), Rạch Giá (VKG), Cà Mau (CAH).
       + Miền Bắc: Nội Bài (HAN), Cát Bi (HPH), Vân Đồn (VDO), Điện Biên Phủ (DIN), Thọ Xuân (THD).
       + Miền Trung & Tây Nguyên: Đà Nẵng (DAD), Cam Ranh (CXR), Phú Bài (HUI), Phù Cát (UIH), Vinh (VII), Chu Lai (VCL), Tuy Hòa (TBB), Đồng Hới (VDH), Liên Khương (DLI), Buôn Ma Thuột (BMV), Pleiku (PXU).
       + Nước ngoài (`ABROAD`): Singapore (SIN), Bangkok (BKK/DMK), Phuket (HKT), Kuala Lumpur (KUL), Jakarta (CGK), Bali (DPS), Manila (MNL), Phnom Penh (PNH), Siem Reap (SAI), Vientiane (VTE), Seoul (ICN/GMP), Busan (PUS), Tokyo (NRT/HND), Osaka (KIX), Thượng Hải (PVG), Bắc Kinh (PEK), Quảng Châu (CAN), Thâm Quyến (SZX), Đài Bắc (TPE), Cao Hùng (KHH), Hồng Kông (HKG), Dubai (DXB), Abu Dhabi (AUH), Almaty (ALA), Astana (NQZ), Sydney (SYD), Melbourne (MEL), Paris (CDG), Frankfurt (FRA), London (LHR), Los Angeles (LAX), San Francisco (SFO), New York (JFK).
     - Bộ dữ liệu `BT_CITIES_BY_REGION` liên kết đầy đủ các tỉnh/thành phố và công trường theo từng miền.
     - Hàm helper `formatAirportDisplay(val)` tự động chuẩn hóa dữ liệu cũ (như `SGN`, `HAN`, `Hồ Chí Minh (SGN)`) sang định dạng tên đầy đủ chuẩn hóa.
     - Hàm lọc `getAirportsByRegion(region)` và `getCitiesByRegion(region)`.
  2. **Liên kết lọc động trên Form Tạo mới / Chỉnh sửa Chuyến đi (`packages/web/src/app/(portal)/business-trip/new/page.tsx`):**
     - Khi người dùng chọn **"KHU VỰC ĐẾN CÔNG TÁC"**:
       + Chặng bay 1 (Chiều đi): Tự động lọc ô `Nơi đến *` danh mục sân bay thuộc đúng khu vực, đồng thời gán mặc định ga đi đối ứng (SGN nếu đi Bắc/Trung/Nước ngoài, HAN nếu đi Nam).
       + Chặng bay 2 (Chiều về): Tự động đảo chiều (`Nơi xuất phát` Chặng 2 = `Nơi đến` Chặng 1, `Nơi đến` Chặng 2 = `Nơi xuất phát` Chặng 1).
       + Mục "4. Nhu cầu lưu trú": Tự động lọc gợi ý danh sách Tỉnh/Thành phố thuộc khu vực công tác tương ứng (`stay-cities-${idx}`).
       + Mục "5. Đăng ký xe đưa đón": Tự động gợi ý điểm đón / điểm đến khớp với sân bay của khu vực đã chọn.
       + Người dùng vẫn có thể tìm kiếm autocomplete theo mã IATA, tên sân bay, thành phố hoặc nhập tùy chỉnh điểm đến mới.
  3. **Hiển thị chuẩn hóa trên toàn bộ Giao diện, PDF & Email:**
     - **Trang Chi tiết (`business-trip/[id]/page.tsx`):** Thẻ chặng bay hiển thị `formatAirportDisplay(...)`.
     - **Trang Tra cứu nhanh / Boarding Pass Mobile (`business-trip/track/[id]/page.tsx`):** Hiển thị lộ trình với tên sân bay, mã IATA, thành phố và quốc gia rõ ràng.
     - **Xuất PDF Phiếu công tác (`BusinessTripPdfModal.tsx`):** Cả bản in PDF A4 và Modal Preview đều hiển thị tên sân bay chuẩn hóa theo quy chuẩn chung.
     - **Bảng danh sách Chuyến công tác (`business-trip/page.tsx`):** Cột lộ trình hiển thị tên sân bay đầy đủ và tooltip chi tiết.
     - **Template Email Thông báo (`business-trip-email.helper.ts`):** Tích hợp hàm `formatAirportName` tự động ánh xạ mã IATA sang đầy đủ Sân bay - Thành phố, Quốc gia trong email phê duyệt, xác nhận dịch vụ và vé dự kiến.
  4. **Tinh chỉnh UI Căn chỉnh thẳng hàng tuyệt đối (Zero Misalignment) & Component Custom Combobox (`AirportCityCombobox`):**
     - Xóa bỏ hoàn toàn thẻ `<datalist>` mặc định của trình duyệt tại các ô Sân bay, Tỉnh/Thành phố và Xe đưa đón.
     - Tạo mới component `AirportCityCombobox` (`packages/web/src/components/business-trip/AirportCityCombobox.tsx`) với popup popover Tailwind mượt mà, phân loại rõ Tên sân bay (IATA), Thành phố, Quốc gia kèm badge `Đúng khu vực` ưu tiên nổi bật, hỗ trợ tìm kiếm linh hoạt và tự nhập free-text.
     - Căn chỉnh thẳng hàng 100% Label & Input trên cùng một hàng: loại bỏ chú thích dài trên Label để đảm bảo single-line (`whitespace-nowrap truncate`), bọc `flex flex-col justify-end`, đồng bộ chiều cao `h-10 text-sm` trên toàn bộ Input, Select, DatePicker.
     - Tái cấu trúc Grid 12 cột thông minh:
       + Mục 3 (Chặng bay): Tách 2 hàng rõ ràng: Hàng 1 gồm `Nơi xuất phát *` (6/12) & `Nơi đến *` (6/12) hiển thị trọn vẹn tên sân bay; Hàng 2 gồm `Thời gian khởi hành *` (6/12) & `Hạng vé *` (6/12) hiển thị trọn vẹn hạng vé.
       + Mục 4 (Lưu trú): Grid 12 cột chuẩn tỉ lệ `Loại hình lưu trú` (4/12), `Tỉnh / Thành phố *` (4/12), `Check-in *` (2/12), `Check-out *` (2/12).
       + Tắt kiểm tra chính tả (`spellCheck={false}`) chống gạch chân đỏ răng cưa trên các ô địa chỉ/tên riêng.
  5. **Kiểm thử Hồi quy Toàn diện (Full Regression Test Phase 1 -> 11):**
     - Rà soát toàn bộ luồng core Phase 1 -> 9: Duyệt 2 cấp, Provisional Ticket, Graph API calendar sync, Expense Claim review & email anti-spam (Deterministic jobId, safe test recipient).
     - Rà soát Phase 10: Administrative Upload bước 4, Mã QR tracking mobile, Bản in PDF (cố định `table-layout: fixed; word-break: break-word` chống tràn chữ A4).
     - Kiểm tra tự động 100% PASS: `prisma validate` (Valid 🚀), `tsc --noEmit` trên cả API và Web (0 errors), `next lint` (0 errors).
     - Tuân thủ 100% Strict Scope Guard: Tuyệt đối không chạm vào Uniform và Room Booking.
- **File đã thêm/sửa:**
  - `packages/web/src/components/business-trip/AirportCityCombobox.tsx` (Tạo mới)
  - `packages/web/src/lib/business-trip-locations.ts` (Tạo mới)
  - `packages/web/src/app/(portal)/business-trip/new/page.tsx`
  - `packages/web/src/app/(portal)/business-trip/[id]/page.tsx`
  - `packages/web/src/app/(portal)/business-trip/track/[id]/page.tsx`
  - `packages/web/src/app/(portal)/business-trip/page.tsx`
  - `packages/web/src/components/business-trip/BusinessTripPdfModal.tsx`
  - `packages/api/src/workers/business-trip-email.helper.ts`
  - `Plan/GEMINI.md`

### ✅ Phase 10: Tích hợp Bước 4 Administrative Upload Vé + Xuất PDF Phiếu công tác + QR Code Tra cứu nhanh
- **Trạng thái:** Hoàn thành (`🟢 DONE`)
- **Tóm tắt công việc đã thực hiện:**
  1. **Prisma Schema & Migration (`packages/api/prisma`):**
     - Bổ sung 2 trường `adminAttachments Json? @default("[]")` và `adminUploadedAt DateTime?` vào model `BusinessTripRequest` trong `packages/api/prisma/schema.prisma`.
     - Tạo và áp dụng migration chính thức `20261030103500_add_business_trip_admin_attachments` (`migration.sql`), chạy `prisma generate` và kiểm tra `prisma migrate status` đồng bộ 100%.
  2. **Backend Validation, API & Email Worker cho Bước 4 Administrative Upload (`packages/api/src`):**
     - Bổ sung `btFlightLegSchema`, `adminUploadAttachmentItemSchema`, `adminUploadTicketSchema` trong `business-trip.validation.ts`.
     - Xây dựng `adminUploadTickets` & `deleteAdminAttachment` trong `business-trip.service.ts` cùng endpoints `POST /api/business-trips/:id/admin-upload` (hỗ trợ cả upload file thực qua `multipart/form-data` vào `/uploads` và JSON URL) và `DELETE /api/business-trips/:id/admin-upload/:attachmentId`.
     - Khi Hành chính bấm `Submit` (`submitComplete: true`), hệ thống ghi nhận hoàn tất Bước 4 (`Administrative Upload` -> `Completed`), chuyển trạng thái đơn sang `CONFIRMED` và đẩy duy nhất 1 job email `bt-admin-ticket-uploaded` (`jobId: bt-${tripId}-admin-ticket-uploaded`) về `thanhdnd@coteccons.vn` ở môi trường local/dev.
  3. **Giao diện Trang Chi tiết Chuyến công tác theo mẫu PowerApps (`packages/web/src/app/(portal)/business-trip/[id]/page.tsx`):**
     - Bố cục 2 cột rõ ràng: Cột phải hiển thị thẻ **`APPROVAL FLOW`** 4 bước chuẩn chỉnh (`1. Create Request` - `Submitted`, `2. Approval (Line Manager)`, `3. Approval (BOD / Level 2)`, `4. Administrative Upload` - `Pending` -> `Completed`).
     - Khu vực **`DESTINATION INFORMATION`** & **`Attachments`**: Nút `↑ Upload` nhỏ gọn ở góc phải trên của từng thẻ chặng bay (`DEPARTURE` / `RETURN`) và khu vực `Attachments` chung, hiển thị link xem/tải vé trực tiếp cho người đi, kèm nút `Submit` xanh đậm hoàn tất xuất vé cho Hành chính.
  4. **Xuất Phiếu công tác ra PDF chuẩn A4 có gắn QR Code (`packages/web/src/components/business-trip/BusinessTripPdfModal.tsx`):**
     - Nút **`📄 Xuất PDF Phiếu công tác`** xuất file/in A4 (`Phieu-Cong-Tac-BT-{Mã_Đơn}.pdf`) gồm đủ 6 phần: (1) Header + Logo Coteccons EMS + Mã QR Code góc phải trên, (2) Request Information, (3) Bảng `NumberOfPassengers`, (4) Bảng chuyến bay `Destination Information`, (5) Bảng `Stay Information`, (6) Bảng chữ ký điện tử 4 bước `Approval Flow`.
  5. **Mã QR Code Tra cứu nhanh & Trang Boarding Pass Mobile (`/business-trip/track/[id]`):**
     - Tạo component `BusinessTripQrModal.tsx` và trang tra cứu nhanh trên điện thoại `packages/web/src/app/(portal)/business-trip/track/[id]/page.tsx`.
     - Hiển thị QR Code ở cả 3 nơi: (1) Ngay sau khi tạo đơn mới tại `business-trip/new/page.tsx`, (2) Nút `📱 QR` trên từng dòng bảng danh sách `business-trip/page.tsx` để xem nhanh tiến độ 4 bước & tải vé không cần vào View Detail, và (3) Trên trang chi tiết & bản in PDF.
- **File đã thêm/sửa:**
  - `packages/api/prisma/schema.prisma`
  - `packages/api/prisma/migrations/20261030103500_add_business_trip_admin_attachments/migration.sql`
  - `packages/api/src/validations/business-trip.validation.ts`
  - `packages/api/src/services/business-trip.service.ts`
  - `packages/api/src/controllers/business-trip.controller.ts`
  - `packages/api/src/routes/business-trip.routes.ts`
  - `packages/api/src/workers/business-trip-email.helper.ts`
  - `packages/api/src/workers/email.worker.ts`
  - `packages/web/src/types/business-trip.ts`
  - `packages/web/src/components/business-trip/BusinessTripPdfModal.tsx`
  - `packages/web/src/components/business-trip/BusinessTripQrModal.tsx`
  - `packages/web/src/app/(portal)/business-trip/track/[id]/page.tsx`
  - `packages/web/src/app/(portal)/business-trip/[id]/page.tsx`
  - `packages/web/src/app/(portal)/business-trip/page.tsx`
  - `packages/web/src/app/(portal)/business-trip/new/page.tsx`
  - `Plan/GEMINI.md`

### ✅ Phase 9: Dashboard Quản trị & Xuất Excel Đối soát cho Business Trip
- **Trạng thái:** Hoàn thành (`🟢 DONE`)
- **Tóm tắt công việc đã thực hiện:**
  1. **Backend Validation & API Service (`packages/api`):**
     - Bổ sung schema `businessTripAnalyticsQuerySchema` và `businessTripExportQuerySchema`.
     - Xây dựng API `getBusinessTripAnalytics` (`GET /api/business-trips/analytics`): Tính toán tổng hợp KPI chuyến đi, vé máy bay (Economy vs Business), lưu trú (Hotel vs Nhà công vụ), so sánh kinh phí dự kiến vs quyết toán thực tế theo phòng ban và theo tháng.
     - Xây dựng API `exportBusinessTripExcel` (`GET /api/business-trips/export`): Xuất spreadsheet Excel OpenXML (`.xlsx`) chuẩn hóa phục vụ đối soát chi phí/vé.
  2. **Giao diện Frontend Dashboard & Export (`packages/web`):**
     - Xây dựng component [BusinessTripAnalyticsDashboard.tsx](file:///c:/Users/79ngu/Desktop/EMS-IT-Portal/packages/web/src/components/business-trip/BusinessTripAnalyticsDashboard.tsx) tích hợp tab thứ 5 "📊 Báo cáo & Đối soát" trên trang danh sách.
     - 4 KPI cards cao cấp, bộ lọc thời gian/phòng ban/trạng thái và nút xuất Excel tải trực tiếp.
  3. **Kiểm thử Type-safe & Build verification:** Đạt 0 lỗi TypeScript trên cả API và Web.

### ✅ Phase 8: Quản lý Tạm ứng & Quyết toán công tác phí (Business Trip Expense Claims)
- **Trạng thái:** Hoàn thành (`🟢 DONE`)
- **Tóm tắt công việc đã thực hiện:**
  1. **Prisma Schema & Database Migration (`packages/api/prisma`):**
     - Bổ sung 2 enum mới: `BusinessTripExpenseStatus` (`DRAFT`, `PENDING_APPROVAL`, `APPROVED`, `REJECTED`, `PAID`) và `BusinessTripExpenseCategory` (`FLIGHT`, `HOTEL`, `PUBLIC_HOUSE`, `TAXI`, `MEAL_ALLOWANCE`, `OTHER`).
     - Tạo model `BusinessTripExpenseClaim`: Lưu trữ số tiền tạm ứng (`advanceAmount`), tổng chi thực tế (`totalActualAmount`), chênh lệch hoàn ứng/chi thêm (`netSettlementAmount`), trạng thái, người nộp, người duyệt, lý do từ chối.
     - Tạo model `BusinessTripExpenseItem`: Lưu chi tiết từng hóa đơn, hạng mục chi phí, số tiền, số hóa đơn VAT, ngày hóa đơn, đường dẫn file hóa đơn PDF/ảnh, ghi chú.
     - Tạo và áp dụng migration `20261029112500_add_business_trip_expense_claims` an toàn, regenerate Prisma Client.
  2. **Backend API & Service (`packages/api/src`):**
     - Xây dựng các hàm service: `getExpenseClaim`, `upsertExpenseClaim` (tự động tính tổng chi và chênh lệch tạm ứng), `reviewExpenseClaim` (duyệt/từ chối/xác nhận chi trả).
     - Định tuyến endpoints trong `business-trip.routes.ts` & `business-trip.controller.ts`:
       + `GET /api/business-trips/:id/expense-claim`: Lấy bảng kê quyết toán.
       + `POST /api/business-trips/:id/expense-claim`: Lưu nháp hoặc gửi duyệt quyết toán.
       + `PATCH /api/business-trips/:id/expense-claim/status`: Phê duyệt hoặc từ chối quyết toán.
  3. **Tích hợp Email Worker & Chế độ An toàn Dev (`packages/api/src/workers`):**
     - Bổ sung các case `bt-expense-claim-submitted` và `bt-expense-claim-reviewed` vào `email.worker.ts`.
     - Tạo hàm helper `handleBusinessTripExpenseClaimSubmitted` và `handleBusinessTripExpenseClaimReviewed` với template chuẩn badge màu, bảng tóm tắt đối trừ tiền tạm ứng, chống spam qua BullMQ `jobId`, và tuân thủ ép gửi về `thanhdnd@coteccons.vn` ở môi trường dev.
  4. **Giao diện Frontend (`packages/web`):**
     - Xây dựng component [BusinessTripExpenseClaimTab.tsx](file:///c:/Users/79ngu/Desktop/EMS-IT-Portal/packages/web/src/components/business-trip/BusinessTripExpenseClaimTab.tsx) tích hợp trực tiếp vào trang chi tiết chuyến công tác [\[id\]/page.tsx](file:///c:/Users/79ngu/Desktop/EMS-IT-Portal/packages/web/src/app/(portal)/business-trip/[id]/page.tsx).
     - Hiển thị 3 card thống kê: Tiền tạm ứng, Tổng chi thực tế, Chênh lệch thanh toán (Công ty chi thêm / Nhân viên hoàn ứng).
     - Bảng kê từng dòng hóa đơn động: chọn hạng mục, nhập số tiền, số hóa đơn VAT, đính kèm link hóa đơn, ghi chú.
     - Nút "Lưu nháp", "Gửi duyệt quyết toán", "Phê duyệt quyết toán", "Từ chối" và "Xác nhận đã thanh toán/hoàn ứng".
  5. **Kiểm thử Type-safe & E2E:**
     - Đã chạy kiểm thử tự động `test-phase8-expense.ts` đạt 100% các bước (Tạo draft -> Nộp duyệt -> Duyệt -> Xác nhận chi trả).
     - Cả `api` và `web` đều đạt **0 lỗi TypeScript**.
- **File đã thêm/sửa:**
  - `packages/api/prisma/schema.prisma`
  - `packages/api/prisma/migrations/20261029112500_add_business_trip_expense_claims/migration.sql`
  - `packages/api/src/validations/business-trip.validation.ts`
  - `packages/api/src/services/business-trip.service.ts`
  - `packages/api/src/controllers/business-trip.controller.ts`
  - `packages/api/src/routes/business-trip.routes.ts`
  - `packages/api/src/workers/business-trip-email.helper.ts`
  - `packages/api/src/workers/email.worker.ts`
  - `packages/web/src/types/business-trip.ts`
  - `packages/web/src/components/business-trip/BusinessTripExpenseClaimTab.tsx`
  - `packages/web/src/app/(portal)/business-trip/[id]/page.tsx`
  - `Plan/GEMINI.md`

### ✅ Phase 7: Đồng bộ Lịch công tác lên Microsoft Outlook Calendar (Azure Graph API) cho riêng Business Trip
- **Trạng thái:** Hoàn thành (`🟢 DONE`)
- **Tóm tắt công việc đã thực hiện:**
  1. **Prisma Schema & Migration (`packages/api/prisma`):**
     - Chỉ bổ sung duy nhất trường `calendarEventId String?` vào model `BusinessTripRequest` trong `packages/api/prisma/schema.prisma`.
     - Tạo và áp dụng migration `20261029100700_add_business_trip_calendar_event_id` (`ALTER TABLE "business_trip_requests" ADD COLUMN "calendarEventId" TEXT;`) và chạy `npx prisma generate`.
  2. **Service xử lý Lịch riêng biệt (`packages/api/src/services/business-trip-calendar.service.ts`):**
     - Xây dựng mới hoàn toàn service độc lập dành riêng cho Business Trip để gọi Microsoft Graph API tạo (`POST`), cập nhật (`PATCH`) và xóa (`DELETE`) sự kiện lịch Outlook.
     - Cấu hình chuẩn `showAs: "oof"` (Out of Office), tiêu đề `[Công tác] {Mục đích} - {Điểm đến}`.
     - **An toàn môi trường Dev:** Ở môi trường local/dev, tự động khóa hộp thư đích và danh sách người tham dự về duy nhất `thanhdnd@coteccons.vn`. Toàn bộ lệnh gọi Graph API đều bọc trong `try/catch` an toàn: nếu thiếu cấu hình hoặc thiếu quyền `Calendars.ReadWrite` trên Azure thì chỉ `console.warn` và bỏ qua, tuyệt đối không làm crash luồng duyệt đơn.
  3. **Tích hợp vào `packages/api/src/services/business-trip.service.ts`:**
     - Khi đơn công tác được duyệt cấp cuối (`approveBusinessTrip` ở bước cuối `APPROVED` $\rightarrow$ `WAITING_FOR_ADMINISTRATIVE`): Tự động gọi `syncBusinessTripCalendarOnApproved` tạo lịch Outlook và lưu `calendarEventId`.
     - Khi đơn công tác bị Hủy (`cancelBusinessTrip`, `createChangeRequest` với `CANCEL_TRIP`, hoặc `processChangeRequest` duyệt `CANCEL_TRIP`): Tự động gọi `syncBusinessTripCalendarOnCancelled` để xóa sự kiện lịch và xóa `calendarEventId`.
     - Khi đơn công tác Đổi ngày giờ bay (`processChangeRequest` duyệt `UPDATE_SCHEDULE`): Cập nhật giờ khởi hành mới trên chặng bay và gọi `syncBusinessTripCalendarOnReschedule` để cập nhật lại sự kiện lịch tương ứng.
- **File đã thêm/sửa:**
  - `packages/api/prisma/schema.prisma`
  - `packages/api/prisma/migrations/20261029100700_add_business_trip_calendar_event_id/migration.sql`
  - `packages/api/src/services/business-trip-calendar.service.ts`
  - `packages/api/src/services/business-trip.service.ts`

### ✅ Phase 1: Rà soát & Củng cố Cơ sở dữ liệu (Prisma Schema, Types & DB Sync)
- **Trạng thái:** Hoàn thành (`🟢 DONE`)
- **Tóm tắt công việc đã thực hiện:**
  - Cập nhật Enum `BtTransport` cố định `FLIGHTS`.
  - Bổ sung Enum `BtTicketClass` (`ECONOMY`, `BUSINESS`) và trường `ticketClass` trên `BusinessTripItinerary`.
  - Bổ sung giá trị `PUBLIC_HOUSE` (Nhà khách) vào Enum `BtStayType`.
  - Bổ sung `dateOfBirth` (Ngày sinh), `idCardNumber` (CCCD), `passportNumber` (Hộ chiếu) vào bảng `BusinessTripParticipant`.
  - Bổ sung `provisionalTicketSentAt` vào `BusinessTripRequest` (cùng mặc định `totalSteps = 2`), và các trường `provisionalFlightNumber`, `provisionalDepartureTime`, `provisionalNote` vào `BusinessTripItinerary`.
  - Đồng bộ schema xuống PostgreSQL và chạy `npx prisma generate`.
- **File đã sửa:**
  - `packages/api/prisma/schema.prisma`

### ✅ Phase 2: Cập nhật Validation & Logic Backend API (`packages/api`)
- **Trạng thái:** Hoàn thành (`🟢 DONE`)
- **Tóm tắt công việc đã thực hiện:**
  - Cập nhật Zod schema: Chỉ nhận `FLIGHTS`, validate `ticketClass` (`ECONOMY` / `BUSINESS`), hỗ trợ `PUBLIC_HOUSE`, validate `dateOfBirth` của hành khách, và thêm `sendProvisionalTicketSchema`.
  - Chuẩn hóa luồng duyệt 2 cấp (`totalSteps = 2`: Cấp 1 Quản lý trực tiếp -> Cấp 2 Trưởng bộ phận / BOD).
  - Triển khai service `sendProvisionalTicket`: Cho phép Hành chính nhập mã chuyến bay dự kiến và giờ bay ngay cả khi đơn đang ở trạng thái `WAITING_FOR_APPROVAL` (PENDING), ghi log `PROVISIONAL_TICKET_SENT` và đẩy job `business_trip_provisional_ticket` vào `emailQueue`.
  - Bổ sung controller và route `POST /api/business-trips/:id/provisional-ticket`.
- **File đã sửa:**
  - `packages/api/src/validations/business-trip.validation.ts`
  - `packages/api/src/services/business-trip.service.ts`
  - `packages/api/src/controllers/business-trip.controller.ts`
  - `packages/api/src/routes/business-trip.routes.ts`

### ✅ Phase 3: Cấu hình Email Worker cho Vé dự kiến (`packages/api/src/workers`)
- **Trạng thái:** Hoàn thành (`🟢 DONE`)
- **Tóm tắt công việc đã thực hiện:**
  - Thêm case `business_trip_provisional_ticket` trong `email.worker.ts`.
  - Triển khai hàm `handleBusinessTripProvisionalTicket` trong `business-trip-email.helper.ts`:
    - Subject chuẩn: `[EMS - Công tác] ✈️ Thông tin vé dự kiến: {Tên chuyến đi}`.
    - Nội dung thông báo chuẩn: *"Hành chính gửi thông tin vé máy bay dự kiến để anh/chị sắp xếp công việc. Vé sẽ được xuất chính thức sau khi yêu cầu công tác được phê duyệt cuối cùng."*
    - Bảng HTML hiển thị chi tiết chặng bay dự kiến, mã chuyến bay, giờ khởi hành, hạng vé và danh sách hành khách đoàn.
- **File đã sửa:**
  - `packages/api/src/workers/email.worker.ts`
  - `packages/api/src/workers/business-trip-email.helper.ts`

### ✅ Phase 4: Nâng cấp Giao diện Form Tạo mới (`packages/web`)
- **Trạng thái:** Hoàn thành (`🟢 DONE`)
- **Tóm tắt công việc đã thực hiện:**
  - Cập nhật TypeScript interfaces trong `packages/web/src/types/business-trip.ts`.
  - Trên trang tạo đơn mới (`new/page.tsx`):
    - Lược bỏ Tàu hỏa/Ô tô, cố định phương tiện là **Máy bay (Flight)** kèm chọn Hạng vé (`ECONOMY` / `BUSINESS`).
    - Nút **"Thêm người đi cùng"** cho phép nhập danh sách đoàn với đầy đủ Họ tên, Ngày sinh (`dateOfBirth`), CCCD/Passport, Email, Cấp duyệt 1 & 2.
    - Bổ sung tùy chọn **Nhà khách (`PUBLIC_HOUSE`)** trong mục Lưu trú.
- **File đã sửa:**
  - `packages/web/src/types/business-trip.ts`
  - `packages/web/src/app/(portal)/business-trip/new/page.tsx`

### ✅ Phase 5: Nâng cấp Giao diện Chi tiết & Modal Gửi vé dự kiến cho Hành chính (`packages/web`)
- **Trạng thái:** Hoàn thành (`🟢 DONE`)
- **Tóm tắt công việc đã thực hiện:**
  - Tạo mới component `BusinessTripProvisionalTicketModal.tsx` cho phép Hành chính nhập mã chuyến bay dự kiến, giờ khởi hành dự kiến và ghi chú.
  - Cập nhật trang chi tiết `[id]/page.tsx`:
    - Hiển thị nút **"Gửi thông tin vé tham khảo"** cho Hành chính ngay cả khi đơn đang `WAITING_FOR_APPROVAL` (PENDING).
    - Hiển thị khung thông tin Vé dự kiến trên từng chặng bay, cột Ngày sinh hành khách và nhãn Nhà khách (`PUBLIC_HOUSE`).
    - Modal đổi vé / hủy chuyến có loading state, thông báo toast và làm mới giao diện ngay lập tức.
  - Cập nhật `BusinessTripTimeline.tsx` hiển thị tiến trình 2 cấp duyệt và sự kiện gửi vé dự kiến.
- **File đã sửa:**
  - `packages/web/src/components/business-trip/BusinessTripProvisionalTicketModal.tsx`
  - `packages/web/src/app/(portal)/business-trip/[id]/page.tsx`
  - `packages/web/src/components/business-trip/BusinessTripTimeline.tsx`

### ✅ Phase 6: Kiểm thử Tích hợp (E2E Integration Test) & Build Xác thực
- **Trạng thái:** Hoàn thành (`🟢 DONE`)
- **Tóm tắt công việc đã thực hiện:**
  - Kiểm tra biên dịch TypeScript (`tsc --noEmit`) trên cả `packages/api` và `packages/web`: **0 lỗi (OK)**.
  - Chạy kiểm thử tích hợp E2E toàn trình:
    1. Tạo đơn công tác mới với phương tiện `FLIGHTS`, hạng vé `BUSINESS` & `ECONOMY`, danh sách nhiều hành khách kèm `dateOfBirth` + CCCD/Passport, và lưu trú `PUBLIC_HOUSE`: **PASS** (`status = WAITING_FOR_APPROVAL`, `step = 1/2`).
    2. Hành chính gọi `sendProvisionalTicket` gửi mã chuyến bay dự kiến (`VN210`, `VN219`) ngay khi đơn đang chờ duyệt (`WAITING_FOR_APPROVAL`), kiểm tra cập nhật DB, log `PROVISIONAL_TICKET_SENT` và đẩy job `business_trip_provisional_ticket` vào `emailQueue`: **PASS**.
    3. Phê duyệt Cấp 1 (Quản lý trực tiếp): **PASS** (`status = WAITING_FOR_APPROVAL`, `currentStep = 2/2`).
    4. Phê duyệt Cấp 2 (BOD / Trưởng bộ phận): **PASS** (`status = WAITING_FOR_ADMINISTRATIVE`).
    5. Hành chính hoàn tất xuất vé chính thức (`confirmTripFulfillment`): **PASS** (`status = CONFIRMED`).
  - Tự động dọn dẹp dữ liệu kiểm thử sau khi chạy xong.

---

### ✅ Phase 13: Hoàn thiện luồng "Yêu cầu sửa & Gửi lại phê duyệt" (Request Revision & Resubmit Flow)
- **Trạng thái:** Hoàn thành (`🟢 DONE`)
- **Tóm tắt công việc đã thực hiện:**
  1. **Database Schema (`packages/api/prisma/schema.prisma` - Model `BusinessTripRequest`):**
     - Bổ sung 4 trường phục vụ luồng Yêu cầu sửa & Đối chiếu thay đổi (Diff):
       - `revisionReason` (`String? @db.Text`): Lưu nội dung ý kiến / lý do yêu cầu chỉnh sửa từ Admin / Người phê duyệt.
       - `previousSnapshot` (`Json?`): Lưu bản chụp dữ liệu (thông tin chung, chi phí dự kiến, danh sách nhân sự, lịch trình bay, khách sạn/lưu trú, xe đưa đón) ngay tại thời điểm Admin/Approver bấm Yêu cầu sửa (`REQUEST_UPDATE`).
       - `isResubmitted` (`Boolean @default(false)`): Cờ đánh dấu đơn vừa được người tạo chỉnh sửa và gửi lại phê duyệt.
       - `resubmittedAt` (`DateTime?`): Thời điểm người tạo gửi lại đơn phê duyệt.
     - Tạo và áp dụng migration `20261103140500_add_business_trip_revision_resubmit_flow`.
  2. **Backend Service, Controller, Routes & BullMQ Email Worker (`packages/api`):**
     - **Hàm `requestUpdateBusinessTrip`:**
       - Chụp dữ liệu hiện tại qua `buildBusinessTripSnapshot(trip, reason, currentUser)` và lưu vào `previousSnapshot`, đồng thời lưu `revisionReason`, `previousStatus`, đặt `isResubmitted = false` và chuyển trạng thái sang `REQUEST_UPDATE`.
       - Ghi `BusinessTripApprovalLog` với `action: "REQUEST_UPDATE"`.
       - Đẩy job email `"bt-request-update"` với `jobId` theo chu kỳ `bt-${trip.id}-request-update-c${cycle}`.
     - **Hàm `updateBusinessTrip` & `resubmitBusinessTrip` (`POST /api/business-trips/:id/resubmit` & `PATCH /api/business-trips/:id`):**
       - **Chống IDOR nghiêm ngặt:** Chỉ người tạo đơn (`existing.requesterId === currentUser.id`) mới được phép chỉnh sửa và gửi lại.
       - Khi gửi lại từ trạng thái `REQUEST_UPDATE`, tự động khôi phục trạng thái chờ duyệt (`WAITING_FOR_APPROVAL` hoặc `WAITING_FOR_ADMINISTRATIVE` tùy bước trước đó), đặt `isResubmitted = true` và `resubmittedAt = new Date()`.
       - So sánh tự động với `previousSnapshot` (`summarizeSnapshotChanges`) và ghi Audit Log `action: "RESUBMITTED"` kèm chi tiết các trường đã thay đổi.
       - Đẩy job `"bt-resubmitted"` vào BullMQ (`email.worker.ts` -> `handleBusinessTripResubmitted`) với `jobId` chống trùng lặp theo chu kỳ `bt-${updatedTrip.id}-resubmitted-c${resubmitCycle}` để thông báo cho Admin / Approver biết đơn đã được sửa xong kèm tóm tắt thay đổi.
     - **Sắp xếp danh sách (`listBusinessTrips`):**
       - Trên tab `pending_approvals` và `admin_queue`, ưu tiên đẩy các đơn `isResubmitted: "desc"` và `updatedAt: "desc"` nổi lên đầu danh sách để Admin/Approver xử lý nhanh.
  3. **Giao diện Frontend (`packages/web`):**
     - **Giao diện Người đặt (`[id]/page.tsx` & `new/page.tsx`):**
       - Hiển thị Banner cảnh báo màu cam nổi bật ghi rõ nội dung `revisionReason` từ Admin/Approver.
       - Mở khóa form chỉnh sửa kèm nút **"Chỉnh sửa & Gửi lại phê duyệt"** / **"Gửi lại phê duyệt"**.
     - **Giao diện Admin / Approver (`page.tsx`, `[id]/page.tsx`, `BusinessTripApprovalModal.tsx`, `BusinessTripChangesDiff.tsx`):**
       - Hiển thị Badge `"🔄 Đã bổ sung"` cạnh mã đơn (`#BT-YYYY-XXXX`) trên bảng danh sách và trang chi tiết khi `isResubmitted === true`.
       - Tạo component `BusinessTripChangesDiff.tsx` (áp dụng `@react-best-practices` với `React.memo` và `useMemo`) hiển thị bảng đối chiếu **"Thông tin đã chỉnh sửa / bổ sung (Changes Diff)"** làm nổi bật từng trường thay đổi (`Trước khi sửa` gạch ngang màu đỏ $\rightarrow$ `Sau khi sửa (Mới)` tô đậm màu xanh lá) ngay trên trang chi tiết và bên trong Modal phê duyệt.
- **File đã thêm/sửa:**
  - `packages/api/prisma/schema.prisma`
  - `packages/api/prisma/migrations/20261103140500_add_business_trip_revision_resubmit_flow/migration.sql`
  - `packages/api/src/services/business-trip.service.ts`
  - `packages/api/src/controllers/business-trip.controller.ts`
  - `packages/api/src/routes/business-trip.routes.ts`
  - `packages/api/src/workers/business-trip-email.helper.ts`
  - `packages/api/src/workers/email.worker.ts`
  - `packages/web/src/types/business-trip.ts`
  - `packages/web/src/components/business-trip/BusinessTripChangesDiff.tsx`
  - `packages/web/src/components/business-trip/BusinessTripApprovalModal.tsx`
  - `packages/web/src/components/business-trip/BusinessTripTimeline.tsx`
  - `packages/web/src/app/(portal)/business-trip/page.tsx`
  - `packages/web/src/app/(portal)/business-trip/[id]/page.tsx`
  - `packages/web/src/app/(portal)/business-trip/new/page.tsx`

---

### ✅ Phase 14: Khóa toàn bộ logic Đặt/Duyệt/Sửa (State Hardening & UI Lock) khi đơn đạt mốc "Hoàn tất chuyến đi"
- **Trạng thái:** Hoàn thành (`🟢 DONE`)
- **Tóm tắt công việc đã thực hiện:**
  1. **Backend State Machine Guard (`packages/api/src/services/business-trip.service.ts`):**
     - Xây dựng hàm guard trung tâm `assertNotConfirmed(trip, actionName)`: Khi đơn công tác đã ở trạng thái `CONFIRMED` ("Hoàn tất chuyến đi"), lập tức quăng lỗi `AppError("Chuyến công tác đã hoàn tất, không thể {actionName}.", 400)`.
     - Áp dụng `assertNotConfirmed` chặn cứng toàn bộ các mutation endpoints giai đoạn Đặt & Duyệt:
       - `updateBusinessTrip` (Chỉnh sửa đơn) & `resubmitBusinessTrip` (Gửi lại phê duyệt).
       - `cancelBusinessTrip` & `requestCancelTrip` (Hủy đơn / Yêu cầu duyệt hủy).
       - `requestRescheduleTrip` (Yêu cầu đổi lịch trình / vé).
       - `approveBusinessTrip` & `rejectBusinessTrip` (Phê duyệt / Từ chối).
       - `requestUpdateBusinessTrip` (Yêu cầu bổ sung thông tin).
       - `sendProvisionalTicket` (Hành chính gửi vé dự kiến).
       - `updateItineraryFulfillment`, `updateStayFulfillment`, `updateCarFulfillment` (Hành chính cập nhật chặng bay, lưu trú, xe).
       - `createChangeRequest` (Tạo yêu cầu thay đổi).
     - **Cơ chế dọn dẹp dữ liệu tạm (Cleanup on Completion):**
       - Tại hàm `confirmTripFulfillment` và `adminUploadTickets` (khi `submitComplete: true`), tự động dọn dẹp các trường tạm của luồng duyệt/sửa:
         - `previousSnapshot: Prisma.DbNull`.
         - `isResubmitted: false`.
         - `revisionReason: null`.
     - Bảo đảm nguyên vẹn các API Hậu kiểm & Quyết toán: `getBusinessTripById`, `getExpenseClaim`, `upsertExpenseClaim`, `reviewExpenseClaim`, xuất PDF/Excel.
  2. **Tối giản & Khóa Giao diện Read-Only (`packages/web`):**
     - **Trang chi tiết (`business-trip/[id]/page.tsx`):**
       - Khi `isCompleted` (`status === "CONFIRMED"`):
         - Ẩn toàn bộ nút thao tác đặt/duyệt: *Chỉnh sửa đơn, Gửi lại phê duyệt, Phê duyệt, Yêu cầu sửa, Từ chối, Hủy chuyến, Đổi lịch, Gửi vé tham khảo, Rút lại đơn*.
         - Ẩn hoàn toàn khung Banner cam cảnh báo `revisionReason`, Badge `"🔄 Đã bổ sung"` và component `BusinessTripChangesDiff`.
         - Khóa khu vực Hành chính đính kèm vé sang chế độ **Read-Only**: ẩn các nút upload (`↑ Upload File Chung`, `↑ Vé Chặng đi/về`), ẩn nút xóa tệp (`Trash2`), ẩn form submit Bước 4, chỉ giữ lại nút xem và tải file (`Xem / Tải về`).
         - Làm nổi bật thanh tiến trình 5 bước (đầy đủ tích xanh), bảng thông tin chuyến đi chỉ đọc và khu vực **Quyết toán chi phí (Expense Claim)**.
     - **Trang danh sách (`business-trip/page.tsx`):**
       - Ẩn Badge `"🔄 Đã bổ sung"` khi đơn đã đạt trạng thái `CONFIRMED`.
- **File đã thêm/sửa:**
  - `packages/api/src/services/business-trip.service.ts`
  - `packages/web/src/app/(portal)/business-trip/[id]/page.tsx`
  - `packages/web/src/app/(portal)/business-trip/page.tsx`


## [2026-11-03] Trạng thái: Tích hợp Microsoft Teams cho Room Booking
- **Scope:** Phân hệ Room Booking (Bỏ qua Uniform & Business Trip).
- **Task:** Thêm luồng gửi thông báo Microsoft Teams 1:1 qua Graph API.
- **Architecture:** Tách biệt hoàn toàn `teamsQueue` và `teams.worker.ts` trên BullMQ để chạy song song với `emailQueue`.

## [2026-11-04] Trạng thái: Khôi phục "Phòng lớn - Tầng 9" & Đồng bộ UI/Logic Calendar Event trên Microsoft Teams và Outlook
- **Scope:** Phân hệ Room Booking (Database/Seed, Backend API, Frontend UI Lịch phòng họp, Microsoft Graph API & HTML Email/Calendar Template).
- **Phần 1 — Kiểm tra và khôi phục "Phòng lớn - Tầng 9" trên Lịch phòng họp:**
  - **Database & Seed (`packages/api/prisma/seed.ts`, `packages/api/prisma/seed-rooms.ts`):**
    - Khôi phục bản ghi `room-11` trong DB về đúng cấu hình chuẩn (`name: "Phòng lớn"`, `floor: "9"`, `capacity: 250`, `roomType: "VIP"`, `requiresApproval: true`, `isActive: true`, `status: "Available"`) và tích hợp upsert 12 phòng họp chuẩn vào `prisma/seed.ts`.
  - **Backend API (`packages/api/src/services/rooms.service.ts`):**
    - Đảm bảo `listRooms` trả về toàn bộ phòng `isActive: true` không giới hạn `take`/`limit`, đồng thời chuẩn hóa điều kiện lọc `roomType = "VIP"` khớp cả `{ roomType: "VIP" }` hoặc `{ requiresApproval: true }`.
  - **Frontend UI (`BookingCalendarView.tsx`, `RoomTimelineCalendar.tsx`, `CalendarRequestForm.tsx`):**
    - Sửa điều kiện hiển thị nhãn `Cần duyệt` trên `RoomTimelineCalendar.tsx` và bộ lọc `Loại phòng` trên `BookingCalendarView.tsx` dựa trên `room.requiresApproval || room.roomType === "VIP"`.
    - Bọc `<RoomTimelineCalendar />` trong container `flex-1 min-h-0` và thêm `flex-shrink-0` cho từng dòng phòng họp để thanh cuộn dọc hiển thị đầy đủ các dòng cuối mà không che khuất "Phòng lớn - Tầng 9".
- **Phần 2 — Đồng bộ UI và Logic của Calendar Event trên Microsoft Teams & Outlook:**
  - **Xóa chuỗi text thô bị lặp (`packages/api/src/services/bookings.service.ts`, `packages/api/src/lib/mailer.ts`):**
    - Loại bỏ hoàn toàn đoạn nối chuỗi `[Thông tin đặt phòng] Phòng: ... Link Teams: Không có` vào `detail`/`description` trong `createBooking`, `updateBooking`, `createSyncedBooking`, `updateSyncedBooking` và strip chuỗi cũ trong `setBookingStatus` / `renderMeetingDetails`.
  - **Sửa lỗi CSS / Layout của HTML Template trên Teams (`packages/api/src/lib/mailer.ts`):**
    - Xóa `padding: 32px 0` / `margin-top` dư thừa ở wrapper ngoài cùng và bọc toàn bộ card trong `<table style="border: 1px solid #E2E8F0; border-radius: 12px; overflow: hidden; border-collapse: separate; width: 100%; max-width: 600px; background-color: #FFFFFF; margin: 0 auto;">`.
  - **Chuẩn hóa câu chào (`Greeting`) trong Calendar Event Body (`mailer.ts`, `graph.service.ts`, `bookings.service.ts`):**
    - Bổ sung cờ `isCalendarEvent?: boolean` trong `BookingEmailTemplateData` để hiển thị câu thông báo chung (*"Thông tin chi tiết lịch họp đã được phê duyệt trên hệ thống Coteccons EMS:"*) trên Calendar Event của Microsoft Teams/Outlook, giữ nguyên lời chào cá nhân (`Xin chào ...,`) cho các email gửi riêng qua SMTP/Queue.
  - **Tạo Link họp Online (`isOnlineMeeting`) & nút Tham gia cuộc họp Teams (`graph.service.ts`, `bookings.service.ts`, `mailer.ts`, `CalendarRequestForm.tsx`):**
    - Truyền đúng `isOnlineMeeting: true` và `onlineMeetingProvider: "teamsForBusiness"` trong `createGraphEvent` / `updateGraphMeeting`, cập nhật `joinUrl` trả về từ Graph vào bảng HTML (`🎥 Họp trực tuyến` — nút `"Tham gia cuộc họp Teams"`).

---

## [2026-11-04] Trạng thái: Chẩn đoán & Khắc phục Toàn diện Lỗi E2E Test Fail trên CI/CD (Module Business Trip)
- **Scope:** Phân hệ Business Trip (`business-trip.service.ts`, test scripts `test-business-trip-core.ts`, `test-all-business-trip.ts`, `test-phase7-calendar.ts`, `test-phase8-expense.ts`, `test-phase9-analytics.ts`). Tuyệt đối không đụng chạm Room Booking và Uniform Management.
- **Nguyên nhân gốc rễ (Root Causes):**
  1. **Lỗi State Machine Guard chặn `createChangeRequest` trên đơn `CONFIRMED`:**
     - Trong Phase 14 (State Hardening), hàm `assertNotConfirmed(trip, ...)` đã bị đặt nhầm vào đầu hàm `createChangeRequest`, trong khi nghiệp vụ cốt lõi của `createChangeRequest` là cho phép người dùng xin đổi vé / hủy chuyến sau khi đơn đã được Hành chính xuất vé (`CONFIRMED`). Việc này làm gãy hoàn toàn Luồng 7 trong kiểm thử cốt lõi.
  2. **Lỗi BullMQ Deduplication Mismatch trong Test Anti-Spam (`test-all-business-trip.ts`):**
     - Tại Bước 4 của kịch bản test anti-spam, `duplicateJobId` bị gán chuỗi cũ `bt-${trip1.id}-approve-s2-c0-WAITING_FOR_ADMINISTRATIVE` không khớp với key chuẩn hóa mà `queueBtEmail` sinh ra khi duyệt Cấp 2 (`bt-${trip.id}-approved-l2`). Do lệch key, BullMQ không deduplicate mà cho xử lý job thứ 2, dẫn đến đếm tăng số log email (`Trước=4, Sau=5`) và fail test.
  3. **Lỗi Trạng thái Chuỗi Kiểm thử Tuần tự (`test-all-business-trip.ts` Bước 6):**
     - Phiếu `#1` sau khi được tạo yêu cầu đổi vé (Bước 5) đã chuyển sang trạng thái `RESCHEDULE_REQUESTED`. Khi Bước 6 gọi `cancelBusinessTrip`, hàm này chuyển tiếp sang `requestCancelTrip` và bị chặn bởi điều kiện chỉ cho gửi yêu cầu hủy khi đơn ở `WAITING_FOR_ADMINISTRATIVE` hoặc `CONFIRMED`. Đồng thời kịch bản kỳ vọng nhận về `status = CANCELLED` (luồng Hủy trực tiếp khi chưa duyệt) thay vì `CANCEL_REQUESTED`.
  4. **Lỗi Cờ Self-Approval Guard trên môi trường Dev/Test (`business-trip.service.ts`):**
     - Biểu thức `allowSelfApproval = process.env.NODE_ENV !== "production" || process.env.ALLOW_SELF_APPROVAL === "true"` luôn ép `true` trên môi trường dev/local dù có đặt `ALLOW_SELF_APPROVAL="false"`. Điều này vô hiệu hóa các chốt chặn RBAC trong `test-business-trip-core.ts` (khiến test assertion chặn người tạo tự duyệt bị fail).
  5. **Lỗi Trả về của `processChangeRequest`:**
     - Khi `processChangeRequest` ủy quyền cho `approveRescheduleTrip` / `approveCancelTrip`, hàm trả về bản ghi `BusinessTripRequest` (đã reset về `WAITING_FOR_APPROVAL`), trong khi API client và test script kỳ vọng nhận về bản ghi `BusinessTripChangeRequest` đã được cập nhật `status: "APPROVED"`.
  6. **Lỗi Type Mismatches trong các Test Scripts (`test-business-trip-core.ts`, `test-phase7-calendar.ts`, `test-phase8-expense.ts`, `test-phase9-analytics.ts`):**
     - Thiếu `haveVisa: false` trong participants, thiếu `transport: "FLIGHTS"` trong itineraries, thiếu `passengerEmails` trong stays.
     - Import sai đường dẫn `../src/types/auth` (đổi sang `../src/services/business-trip.service`).
     - Lỗi object thừa thuộc tính `roles` (đổi thành `role: "ADMIN"`), thiếu `format: "xlsx"` trong `exportBusinessTripExcel`.

- **Các giải pháp đã khắc phục (Fixes Applied):**
  1. **Khôi phục `createChangeRequest` cho đơn `CONFIRMED` (`business-trip.service.ts`):**
     - Gỡ bỏ `assertNotConfirmed` khỏi `createChangeRequest`, duy trì kiểm tra hợp lệ: chỉ cho phép tạo change request khi đơn ở `WAITING_FOR_APPROVAL`, `WAITING_FOR_ADMINISTRATIVE` hoặc `CONFIRMED`.
  2. **Chuẩn hóa `processChangeRequest` (`business-trip.service.ts`):**
     - Sau khi `approveRescheduleTrip` / `approveCancelTrip` hoàn tất transition nghiệp vụ và gửi email/calendar, truy vấn và trả về bản ghi `BusinessTripChangeRequest` (với `status: "APPROVED"` hoặc `"REJECTED"`) chuẩn xác 100% cho client/test.
  3. **Tối ưu cờ `allowSelfApproval` (`business-trip.service.ts`):**
     - Cập nhật điều kiện: `process.env.ALLOW_SELF_APPROVAL === "false" ? false : ...` tại cả 4 hàm guard (`assertApproverPermission`, `assertCancelOrRescheduleApprover`, `assertAdminOrAgentPermission`, `reviewExpenseClaim`). Cho phép các kịch bản test RBAC đa tài khoản chủ động khóa self-approval để kiểm tra chốt chặn 403.
  4. **Khắc phục chuỗi kịch bản `test-all-business-trip.ts`:**
     - Bước 4: Sửa `duplicateJobId` thành `bt-${trip1.id}-approved-l2` trùng khớp hoàn toàn với BullMQ idempotency key của Bước 3.2.
     - Bước 6: Khởi tạo phiếu phụ riêng ở trạng thái `WAITING_FOR_APPROVAL` để test chuẩn xác luồng Hủy trực tiếp (`cancelBusinessTrip` -> `CANCELLED`) và đối chiếu template email `[EMS - Công tác] 🚫 Đã hủy chuyến công tác`.
  5. **Sửa toàn bộ lỗi Type & Payload trong các file scripts:**
     - Bổ sung `haveVisa`, `transport: "FLIGHTS"`, `passengerEmails`, `adminNotes`, `additionalCost`, `format: "xlsx"`.

- **Kết quả Kiểm thử Thực tế (Verification Results):**
  - ✅ `scripts/test-business-trip-core.ts`: **100% PASS** (5/5 hành động: Chặn tự duyệt 403, Chặn nhảy cóc 403, Provisional ticket, Duyệt 2 cấp, Fulfill CONFIRMED, Change Request, Reschedule).
  - ✅ `scripts/test-all-business-trip.ts`: **100% PASS** (7/7 bước: Create, Provisional ticket, Approve L1/L2, Anti-spam BullMQ deduplication, Change request, Cancel direct, Reject).
  - ✅ `scripts/test-phase7-calendar.ts`: **100% PASS** (Tạo sự kiện OOF trên Outlook, PATCH cập nhật giờ bay mới khi Reschedule, DELETE khi Hủy).
  - ✅ `scripts/test-phase8-expense.ts`: **100% PASS** (Lưu nháp, Nộp duyệt, Duyệt quyết toán, Xác nhận chi trả PAID).
  - ✅ `scripts/test-phase9-analytics.ts`: **100% PASS** (Dashboard KPI tổng hợp, Xuất spreadsheet Excel OpenXML `.xlsx` 331KB).
  - ✅ `tsc --noEmit` trên `packages/api` và `packages/web`: **0 LỖI (Exit code 0)**.
  - ✅ Unit tests Frontend (`pnpm --filter @ctd/web test` - Vitest): **100% PASS (9 test files, 69 passed)**.

---

## [2026-11-05] Trạng thái: [Post-Demo Part 1 - Completed] Cập nhật Prisma Schema & Backend Logic cho Module Business Trip
- **Scope:** Chỉ làm việc trên `packages/api/prisma/schema.prisma`, `packages/api/src/validations/business-trip.validation.ts`, `packages/api/src/services/business-trip.service.ts`, `packages/api/src/controllers/business-trip.controller.ts`, `packages/api/src/routes/business-trip.routes.ts`, `packages/api/src/workers/business-trip-email.helper.ts`, và `packages/api/src/workers/email.worker.ts`. Tuyệt đối không đụng chạm Room Booking, Uniform và chưa sửa UI Frontend.
- **Chi tiết các hạng mục đã hoàn thành:**
  1. **Cập nhật Prisma Schema (`packages/api/prisma/schema.prisma`) & Đồng bộ Database:**
     - **Hành khách (`BusinessTripParticipant`):** Bổ sung trường `cccdExpiryDate DateTime?` (Ngày hết hạn CCCD).
     - **Lưu trú (`BusinessTripStay` & `BtStayType`):**
       - Chuẩn hóa enum `BtStayType` chỉ nhận 2 giá trị hợp lệ: `PUBLIC_HOUSE` (Nhà công vụ) và `HOTEL` (Khách sạn), đặt `@default(PUBLIC_HOUSE)`.
       - Bổ sung danh mục tỉnh thành `province String?` (`HP`, `HN`, `ĐN`, `VT`, `HCM` — kiểm tra chặt qua `BT_STAY_PROVINCES` trong Zod schema).
       - Bổ sung `hotelPreferenceNote String? @db.Text` (Ghi chú tên khách sạn mong muốn).
     - **Công tác Nước ngoài (`BusinessTripRequest`):** Bổ sung trường `foreignTripFormUrl String?` (đường dẫn file Phiếu ĐK Công Tác).
     - **Chi tiết chặng bay & Vé (`BusinessTripItinerary` & `BusinessTripRequest`):**
       - Mở rộng các trường lưu thông tin vé do Hành chính cập nhật trên `BusinessTripItinerary`: `flightCode String?` (Mã máy bay), `bookingCode String?` & `pnr String?` (Mã đặt chỗ — đồng bộ hai chiều), `estimatedTime String?` (Giờ dự kiến), `ticketNote String? @db.Text` (Ghi chú chặng), `ticketPrice Decimal? @db.Decimal(14, 2)` (Giá tiền chặng — đồng bộ với `actualCost`), `ticketFileUrl String?` (File vé đính kèm — đồng bộ với `ticketAttachmentUrl`).
       - Bổ sung trường `totalCostNote String? @db.Text` (Ghi chú tổng kinh phí của Hành chính) trên `BusinessTripRequest`.
  2. **API Auto-fill thông tin nhân sự theo Email (`getEmployeeByEmail`):**
     - Xây dựng hàm `getEmployeeByEmail(rawEmail)` trong `business-trip.service.ts` và mở các endpoint:
       - `GET /api/business-trips/employees/by-email?email=...`
       - `GET /api/business-trips/employees/:email`
       - `GET /api/business-trips/employee-lookup?email=...`
       - `GET /api/business-trips/master/employee-by-email?email=...`
       - `GET /api/business-trips/master/stay-provinces` (trả về danh mục `["HP", "HN", "ĐN", "VT", "HCM"]`)
     - Kết hợp truy vấn từ `AssetEmployee` (Workday/HR), `User`, và lịch sử `BusinessTripParticipant` gần nhất cùng chuỗi quản lý (`directSupervisorId`, `seniorManagerId`, `orgManagerId`), trả về đầy đủ: *Họ tên (`fullName`), Ngày sinh (`dateOfBirth`), CCCD (`cccd` / `idCardNumber`), Ngày hết hạn CCCD (`cccdExpiryDate`), Chức danh (`jobTitle`), Phòng ban (`departmentName`, `departmentId`), Cấp bậc (`employeeRank`), Mã nhân viên (`employeeCode`), và Chuỗi cấp duyệt (`lineManagerEmail`, `deptHeadEmail`, `level3ApproverEmail`, `adminEmail`, `approvalLevels`)*.
  3. **Luồng gửi mail Nhà Công Vụ (Local Test qua `thanhdnd@coteccons.vn`):**
     - Khi đơn công tác được gửi duyệt và có bất kỳ chặng lưu trú nào chọn `stayType === "PUBLIC_HOUSE"` (Nhà công vụ), hệ thống tự động đẩy job BullMQ `bt-public-house-notify` (`handleBusinessTripPublicHouseNotify`) gửi thông báo tới 2 người phụ trách Nhà công vụ (`getPublicHousePicEmails()`, ở môi trường local test cả 2 địa chỉ đều được cấu hình và override nhận về `thanhdnd@coteccons.vn`).
  4. **Luồng gửi mail Đa hành khách (Local Test qua `thanhdnd@coteccons.vn`):**
     - Khi gửi đơn (`SUBMITTED`) hoặc khi Hành chính hoàn tất xuất vé / upload vé (`TICKET_ISSUED`) cho đoàn có nhiều hành khách, hệ thống trích xuất toàn bộ email từ `participants`, `itineraries.passengerEmails`, `stays.passengerEmails`, loại bỏ trùng lặp bằng `Set` (`extractUniquePassengerEmails`), và đẩy job `bt-multi-passengers-notify` (`handleBusinessTripMultiPassengersNotify`). Ở môi trường local test, toàn bộ người nhận được tự động gom và trỏ về `thanhdnd@coteccons.vn`.
  5. **State Machine Phê duyệt 3 cấp (`Cấp 1 (Manager)` -> `Cấp 2 (BOD)` -> `Cấp 3 (Chị Hương)` -> `Hành chính (Chị Thi)`):**
     - Hàm `resolveTripTotalSteps` tự động thiết lập `totalSteps = 3` cho toàn bộ đơn đi Nước ngoài (`departureRegion === "ABROAD"` hoặc `administrativeRegion === "ABROAD"` hoặc có `foreignTripFormUrl`), bắt buộc phải qua bước duyệt của Chị Hương ở Cấp 3 trước khi chuyển sang `WAITING_FOR_ADMINISTRATIVE` (Hành chính - Chị Thi).
     - Cập nhật `assertApproverPermission`, `approveBusinessTrip`, và `resolveApprovers` hỗ trợ đầy đủ 3 cấp phê duyệt và điều phối thông báo tới đúng từng cấp (tất cả đều override về `thanhdnd@coteccons.vn` khi chạy test local).
- **Files Modified:**
  - `packages/api/prisma/schema.prisma`
  - `packages/api/src/validations/business-trip.validation.ts`
  - `packages/api/src/services/business-trip.service.ts`
  - `packages/api/src/controllers/business-trip.controller.ts`
  - `packages/api/src/routes/business-trip.routes.ts`
  - `packages/api/src/workers/business-trip-email.helper.ts`
  - `packages/api/src/workers/email.worker.ts`
  - `Plan/GEMINI.md`

---

## [2026-11-05] Trạng thái: [Post-Demo Part 2 - Completed] Cập nhật Giao diện "Tạo Chuyến Công Tác Mới" và Nút Xuất Vé ngoài Danh Sách
- **Scope:** Chỉ làm việc trên các file Frontend (`packages/web`) liên quan đến **Form Tạo Chuyến Công Tác Mới** (`packages/web/src/app/(portal)/business-trip/new/page.tsx`), **Bảng Danh Sách Chuyến Công Tác** (`packages/web/src/app/(portal)/business-trip/page.tsx`), và types/helpers hỗ trợ (`packages/web/src/types/business-trip.ts`, `packages/web/src/components/business-trip/BusinessTripPdfModal.tsx`). Chưa sửa màn hình Chi tiết (`[id]/page.tsx`) và tuyệt đối không đụng chạm Room Booking hay Uniform.
- **Chi tiết các hạng mục đã hoàn thành:**
  1. **Dọn dẹp Form Tạo Mới (`packages/web/src/app/(portal)/business-trip/new/page.tsx`):**
     - **Bỏ hoàn toàn** tab và khối *"Quyết toán công tác phí"*.
     - **Bỏ hoàn toàn** khối UI *"Đăng ký xe đưa đón công tác (Đưa đón sân bay / Công trường)"*.
     - **Bỏ hoàn toàn** khối UI *"Dự toán kinh phí chuyến đi:"*.
  2. **Khối "Hành khách & Người đi cùng" (Auto-fill từ Email Workday):**
     - Đưa ô nhập **Email nhân sự** lên **vị trí đầu tiên (#1)** (thay thế vị trí cũ của Họ và Tên).
     - Thêm ô **Ngày hết hạn CCCD** (`cccdExpiryDate`, input date) nằm ngay cạnh ô **Số CCCD / Passport**.
     - Lập trình sự kiện Auto-fill: Khi người dùng gõ tìm kiếm (gợi ý trực tiếp từ dữ liệu nhân sự Workday đồng bộ qua `/api/uniform/employees/search`) hoặc nhập/chọn xong `Email` (onBlur / Enter / chọn từ dropdown), hệ thống gọi API `/api/business-trips/employees/by-email?email=...` (kết nối dữ liệu Workday `AssetEmployee` từ Uniform & `.env.dev` sang BusinessTrip) và **tự động sổ toàn bộ thông tin cá nhân** ra các ô còn lại: *Họ và tên, Ngày sinh, Số CCCD/Passport, Ngày hết hạn CCCD, Phòng ban/Đơn vị, Chức danh/Vị trí, Email Quản lý trực tiếp (Cấp 1), Email Trưởng bộ phận/BOD (Cấp 2), và Mã Cost Center*.
  3. **Khối "Khu vực đến công tác" & "Nhu cầu lưu trú":**
     - **Smart Location Filter:** Chỉ khi chọn khu vực **"Nước Ngoài"** (`departureRegion === "ABROAD"`), giao diện hiển thị khối và nút đính kèm file với tiêu đề **"Phiếu Đăng Kí Công Tác"** (`foreignTripFormUrl`); khi chọn khu vực Trong nước (`NORTH`, `CENTRAL`, `SOUTHERN`) thì tự động ẩn đi.
     - **Nhu cầu lưu trú:** Chỉ giữ đúng 2 lựa chọn: *"Nhà công vụ"* (`PUBLIC_HOUSE`) và *"Khách sạn"* (`HOTEL`).
     - Thêm danh sách 5 tỉnh/thành phố lựa chọn (`province`): **Tp.Hải Phòng (`HP`), Tp.Hà Nội (`HN`), Tp.Đà Nẵng (`ĐN`), Tp.Vũng Tàu (`VT`), Tp.Hồ Chí Minh (`HCM`)**.
     - Thêm ô nhập **"Ghi chú tên Khách sạn mong muốn"** (`hotelPreferenceNote`) nằm ngay bên dưới.
  4. **Gom nhóm hành khách theo chặng bay (Flights):**
     - Trong khối *"3. Lịch trình đặt vé Máy bay & Gom nhóm hành khách theo chặng (Flights)"*, hỗ trợ chọn/lọc những hành khách đi chung lịch trình vào cùng 1 chặng bay (`passengerEmails`).
     - Cung cấp nút **"Tách riêng"** trên từng hành khách và nút **"Tách chặng cho HK khác lịch trình"** trên thanh tiêu đề chặng để tách nhanh những người đi khác lịch trình sang một khối chặng bay riêng biệt.
  5. **Nút "Xuất vé" nhanh ngoài Bảng Danh sách chính (`packages/web/src/app/(portal)/business-trip/page.tsx`):**
     - Tại bảng danh sách chuyến công tác (`/business-trip`), dòng nào có trạng thái **Đã hoàn tất** (`trip.status === "CONFIRMED"`), hiển thị ngay nút **"Xuất vé"** nằm kế bên badge trạng thái (`<BusinessTripStatusBadge status={trip.status} />`) để Hành chính bấm tải vé trực tiếp (tự động tải các file vé đính kèm từ `adminAttachments` / `ticketFileUrl` / `ticketAttachmentUrl` hoặc xuất bản in PDF phiếu & vé công tác).
- **Files Modified:**
  - `packages/web/src/types/business-trip.ts`
  - `packages/web/src/components/business-trip/BusinessTripPdfModal.tsx`
  - `packages/web/src/app/(portal)/business-trip/new/page.tsx`
  - `packages/web/src/app/(portal)/business-trip/page.tsx`
  - `Plan/GEMINI.md`

---

## [2026-11-06] Trạng thái: [Post-Demo Part 3 - Completed] Cập nhật Màn hình Chi tiết Chuyến Công Tác (Duyệt 3 Cấp, Tổng Kinh Phí & Đổi Vé)
- **Scope:** Chỉ làm việc trên màn hình Chi tiết Chuyến Công Tác (`packages/web/src/app/(portal)/business-trip/[id]/page.tsx`) và tài liệu `Plan/GEMINI.md`. Tuyệt đối không đụng chạm đến Room Booking và Uniform.
- **Chi tiết các hạng mục đã hoàn thành:**
  1. **Tiến trình phê duyệt 3 cấp (Approval Flow UI):**
     - Thiết kế thanh tiến trình phê duyệt 4 bước trực quan ngay trên đầu trang chi tiết và tại khối *"Tiến trình phê duyệt 3 cấp"* ở cột phải: **Cấp 1 (Manager) → Cấp 2 (BOD) → Cấp 3 (Chị Hương) → Hành chính (Chị Thi)**.
     - Làm nổi bật quy tắc đi **Nước ngoài** (`departureRegion === "ABROAD"` / `administrativeRegion === "ABROAD"` / có `foreignTripFormUrl`): bắt buộc phải qua bước phê duyệt của **Chị Hương ở Cấp 3** trước khi chuyển sang Hành chính (Chị Thi), đồng thời hiển thị nút tải **Phiếu Đăng Kí Công Tác** (`foreignTripFormUrl`) nếu có.
  2. **Gom nhóm Hành khách theo chặng bay tại trang Chi tiết:**
     - Hiển thị danh sách hành khách được gom nhóm chính xác theo từng chặng bay thực tế (`getPassengersForItinerary` đối chiếu `itinerary.passengerEmails` với `trip.participants`).
     - Trong bảng *Hành khách & Người đi cùng*, bổ sung cột **Hạn CCCD** (`cccdExpiryDate`) và cột **Chặng bay đăng ký** hiển thị trực quan các badge chặng bay mà từng hành khách tham gia.
     - Trong mỗi thẻ chặng bay (*Chi tiết Chặng bay & Gom nhóm Hành khách*), hiển thị danh sách hành khách thuộc chặng đó kèm đầy đủ Họ tên, Email, CCCD/Passport, Hạn CCCD, Phòng ban/Chức danh.
  3. **Nâng cấp Quản lý Chi phí ("Tổng Kinh Phí"):**
     - Đổi toàn bộ nhãn *"Dự toán kinh phí"* thành **"Tổng Kinh Phí"**.
     - Bổ sung khối **"Ghi chú Tổng Kinh Phí"** (`totalCostNote`) cho phép Hành chính nhập ghi chú tổng hợp kinh phí và lưu trực tiếp.
     - Tại mỗi chặng bay: Thêm thanh công cụ gồm nút **"Ghi chú"** (mở/đóng ô nhập `ticketNote` cho từng chặng), nút **"Tải vé lên"** (upload file vé đính kèm cho chặng hoặc chuyến đi) và ô nhập **"Giá tiền (VNĐ)"** (`ticketPrice`) kế bên kèm nút lưu nhanh.
     - Khi Hành chính nhập giá tiền tại các chặng bay, hệ thống **tự động cộng dồn theo thời gian thực (real-time)** lên mục **"Tổng Kinh Phí"** phía trên (`accumulatedFlightCost` + `computedTotalCost`).
  4. **Đổi "Gửi thông tin vé tham khảo" thành "Đổi thông tin vé":**
     - Thay thế hoàn toàn nút và modal *"Gửi thông tin vé tham khảo"* cũ bằng nút và modal **"Đổi thông tin vé"** (`data-testid="change-ticket-info-modal"`).
     - Cho phép Hành chính chọn chặng bay và nhập/lưu chi tiết: **Mã máy bay (`flightCode` / `flightNumber`)**, **Mã đặt chỗ (`pnr` / `bookingCode`)**, **Giờ dự kiến (`estimatedTime`)**, **Giá tiền vé chặng (`ticketPrice`)**, và **Ghi chú vé (`ticketNote`)** qua endpoint `PATCH /api/business-trips/:id/itineraries/:itineraryId`.
- **Files Modified:**
  - `packages/web/src/app/(portal)/business-trip/[id]/page.tsx`
  - `Plan/GEMINI.md`




---

## [2026-11-06] Trạng thái: [Post-Demo Part 4 - Completed] Nâng cấp Mã QR Tra Cứu (Check-in Sân bay) & Nút Duyệt cho Chị Thi (HC)
- **Scope:** Chỉ Modal QR Tra Cứu và trang Thẻ Track (`/business-trip/track/[id]`). Không đụng Room Booking / Uniform; không sửa backend (endpoint `GET /api/business-trips/track/:id` đã trả đủ PNR, flightCode, estimatedTime, ticketNote, ticketFileUrl, passengerEmails; vẫn KHÔNG trả CCCD/Passport).
- **Hạng mục:**
  1. **Boarding Pass điện tử theo chặng:** component mới `BusinessTripBoardingPassLegs` — PNR nổi bật + nút Copy, Số hiệu chuyến bay, Khởi hành, Giờ dự kiến, Ghi chú vé, Danh sách hành khách trên chặng (theo `passengerEmails`), nút tải vé chặng. Dùng ở trang Track (đầy đủ) và Modal QR (`compact`). Tự lọc giá trị placeholder `CHUA_CAP_PNR` / `CHUA_CO_MA_BAY`.
  2. **Nút xử lý cho Chị Thi (HC):** trên trang Track, khi đơn ở `WAITING_FOR_ADMINISTRATIVE` và user là HC (ADMIN/AGENT, email chứa "thy", hoặc tài khoản test ở môi trường non-production) hiển thị khối "Xác nhận hoàn tất xuất vé" (ghi chú + nút) gọi `POST /api/business-trips/:id/admin-upload` với `submitComplete: true`. Quyền thực tế do backend (`assertAdminOrAgentPermission`) kiểm soát.
  3. **Kiểm tra:** `tsc --noEmit` `packages/web` và `packages/api`: 0 lỗi.
- **Files Modified:**
  - `packages/web/src/components/business-trip/BusinessTripBoardingPassLegs.tsx` (mới)
  - `packages/web/src/components/business-trip/BusinessTripQrModal.tsx`
  - `packages/web/src/app/(portal)/business-trip/track/[id]/page.tsx`
  - `Plan/GEMINI.md`

---

## [2026-11-06] Trạng thái: [Post-Demo UI/UX Polish - Completed] Tái Cấu Trúc & Tinh Chỉnh Toàn Diện Giao Diện (UI/UX Refactoring) Module Business Trip

- **Scope:** Tinh chỉnh toàn bộ Frontend (`packages/web`) của Module Business Trip. Đảm bảo chuẩn màu sắc Coteccons EMS (Navy `#0B2545` & Turquoise `#0D9488`), hệ thống lưới thoáng đãng, phân cấp chữ rõ ràng, và giữ nguyên 100% logic nghiệp vụ/state đã hoàn thiện từ Phần 1 đến Phần 4.
- **Không đụng chạm:** Room Booking và Uniform tuyệt đối không bị ảnh hưởng.
- **Chi tiết các hạng mục đã hoàn thành:**
  1. **Form "Tạo Chuyến Công Tác Mới" (`/business-trip/new`):**
     - Chia bố cục thành **4 Khối Card (`space-y-6`)** rành mạch:
       - **Khối 1 (Thông tin chung & Khu vực công tác):** Lưới 2 cột cân đối; bên trái là Tiêu đề, Mục đích, Mã Cost Center; bên phải là Khu vực công tác và Bộ phận Hành chính xử lý. Khi chọn "🌏 Nước ngoài", tự động hiển thị khung upload nét đứt `border-dashed bg-teal-50/40` với nút tải lên Phiếu ĐK Công Tác.
       - **Khối 2 (Danh sách Hành khách & Người đi cùng):** Ô nhập Email đưa lên đầu tiên với icon kính lúp `Search` nổi bật để tra cứu trực tiếp từ dữ liệu nhân sự Workday. Khi chọn/nhập xong email, dữ liệu cá nhân (Họ tên, Ngày sinh, CCCD, Ngày hết hạn CCCD, Chức danh, Phòng ban) được sổ ra thành hàng tóm tắt trực quan `bg-slate-50`.
       - **Khối 3 (Lịch trình Chuyến bay & Gom nhóm Hành khách):** Thẻ chặng bay có header xám nhạt `bg-slate-50 px-4 py-2.5` ghi rõ `Chặng N: Điểm đi -> Điểm đến | Ngày giờ`. Danh sách hành khách hiển thị dạng multi-select pills/checkboxes để chọn nhanh hành khách đi chặng đó.
       - **Khối 4 (Nhu cầu Lưu trú):** Chuyển đổi linh hoạt giữa 2 nút `🏢 Nhà công vụ` | `🏨 Khách sạn` dạng Segmented Control nằm cạnh Dropdown 5 Tỉnh/Thành (`HP`, `HN`, `ĐN`, `VT`, `HCM`), lịch Check-in/Check-out và ô nhập `Ghi chú tên Khách sạn mong muốn`.
  2. **Màn hình "Chi Tiết Chuyến Công Tác" (`/business-trip/[id]`):**
     - **Top Action Bar cố định (Sticky Header):** Bên trái hiển thị nút Quay lại, Mã đơn `#BT-...` và Badge trạng thái; bên phải gom nhóm các nút thao tác nhanh `📱 Mở QR Tra cứu` (Outline), `📄 Xuất PDF` (Outline), nút Phê duyệt chính CTA (Primary Button) và menu More dropdown cho các thao tác phụ.
     - **Bố cục 2 Cột cân đối (8/12 bên trái - 4/12 bên phải):**
       - **Cột Trái (8/12):**
         - *Card 1 (Tóm tắt Chuyến đi & Khung Tổng Kinh Phí):* Lưới 5 cột cân bằng; bên trái (3 cột) tóm tắt người đề xuất, phòng ban, khu vực, cost center, thông tin lưu trú; bên phải (2 cột) là Highlight Box `bg-teal-50/60 border-teal-200 rounded-xl p-4` hiển thị số tiền Tổng Kinh Phí lớn, ghi chú kinh phí và icon cây bút `Pencil` để sửa/lưu ghi chú trực tiếp.
         - *Card 2 (Lịch trình Di chuyển, Giá vé & Gom nhóm Hành khách):* Thiết kế thẻ Flight Ticket Card chuẩn 3 phần: Header xanh Navy với mã sân bay và biểu tượng máy bay; Badges bar chứa Flight Code, PNR nổi bật, Giờ dự kiến và tỷ lệ hành khách; Body gom nhóm hành khách thuộc chặng; Footer chứa ô nhập Giá vé kèm nút Lưu, nút Ghi chú chặng, nút Đổi thông tin vé, và nút Tải vé lên.
         - *Card 3 (Tài liệu & Phiếu ĐK Công Tác Nước Ngoài):* Khung quản lý tệp đính kèm và khu vực xác nhận hoàn tất xuất vé cho Hành chính (Chị Thi).
         - *Bảng Hành khách tổng hợp:* Đặt gọn gàng trong thẻ `<details>` có thể bấm mở/thu gọn.
         - *Nhật ký phê duyệt &amp; Xử lý đơn (Audit Trail).*
       - **Cột Phải (4/12 - Sticky Sidebar):**
         - *Khối Tiến trình Phê duyệt 3 Cấp + Hành chính:* Vertical Timeline tinh gọn với mã màu chuẩn EMS, bước hoàn thành có tick `✓` màu xanh Turquoise (`#0D9488`), bước đang chờ có màu cam nổi bật, bước chưa tới lượt có màu xám nhạt; giữ nguyên `data-testid="three-level-approval-banner"`.
         - *Khối Thông tin đã chỉnh sửa (Changes Diff):* Đặt bên dưới timeline dạng `<details open>` thu gọn để người duyệt xem nhanh các thay đổi khi đơn được nộp lại.
         - *Khối Action box:* Tự động kích hoạt khi có yêu cầu Hủy hoặc Đổi vé.
         - *Khối tiện ích QR & PDF.*
  3. **Màn hình "Danh Sách Chuyến Công Tác" (`/business-trip`):**
     - **Header & Stat Cards tinh gọn:** Giảm padding tổng thể, thu gọn dòng mô tả phụ; 4 thẻ thống kê (Tổng chuyến đi, Chờ phê duyệt, Đã hoàn tất vé, Tổng Kinh Phí) nhỏ gọn với icon cân đối và `tabular-nums`.
     - **Tabs hiện đại (Segmented Pill Layout):** Thay đổi thanh tab sang dạng segmented pill container bo tròn mềm mại (`bg-surface p-1 rounded-xl border border-border`), tab active nổi bật màu Navy (Turquoise trong dark mode), có icon minh họa.
     - **Gom nhóm Thanh tìm kiếm & Bộ lọc:** Đặt Search bar và các dropdown trạng thái, khu vực trên cùng 1 hàng ngang cân đối; bổ sung nút "Đặt lại" nhanh khi có bộ lọc hoạt động.
     - **Bảng Dữ liệu Compact Layout:** Giảm padding ô còn `py-2.5 px-3.5` (tiết kiệm ~40% chiều cao dòng); Cột Tiêu đề/Mục đích có `truncate` và native tooltip hover; Cột Người đề xuất/Đơn vị gộp chung 2 dòng; Cột Lộ trình hiển thị tên chặng trên, ngày tháng dưới; Cột Dự toán đổi thành **"Tổng Kinh Phí"**; Cột Trạng thái tích hợp nút hành động nhỏ `⬇ Xuất vé` (`data-testid="export-ticket-btn-${trip.id}"`) ngay cạnh badge `Đã hoàn tất` cho Hành chính.
  4. **Modal QR Tra Cứu & Trang Thẻ Track (`/business-trip/track/[id]`):**
     - Chuẩn hóa layout Apple Wallet / Boarding Pass: Khung PNR chữ to đậm nổi bật có nút Copy 1 chạm; thẻ từng chặng bay hiển thị đầy đủ số hiệu, giờ bay, chặng bay và danh sách hành khách; chân thẻ tích hợp nút Duyệt & Xác nhận vé (Hành chính - Chị Thi).
- **Kiểm thử & Typecheck:** Chạy `npx tsc --noEmit` trên `packages/web` đạt 0 lỗi (Exit Code 0).
- **Files Modified:**
  - `packages/web/src/app/(portal)/business-trip/page.tsx`
  - `packages/web/src/app/(portal)/business-trip/new/page.tsx`
  - `packages/web/src/app/(portal)/business-trip/[id]/page.tsx`
  - `packages/web/src/app/(portal)/business-trip/track/[id]/page.tsx`
  - `packages/web/src/components/business-trip/BusinessTripQrModal.tsx`
  - `packages/web/src/components/business-trip/BusinessTripBoardingPassLegs.tsx`
  - `Plan/GEMINI.md`

---

## [2026-11-06] Trạng thái: [Expense Claim UI Removal - Completed] Gỡ bỏ hoàn toàn UI "Quyết toán công tác phí" khỏi Màn hình Chi tiết Business Trip

- **Scope:** Chỉ chỉnh sửa các file giao diện (`packages/web`) thuộc trang Chi tiết `/business-trip/[id]`. Tuyệt đối không đụng chạm đến Room Booking và Uniform.
- **Chi tiết các hạng mục đã hoàn thành:**
  1. **Gỡ bỏ Tab Navigation (Thanh điều hướng):**
     - Đã xóa bỏ hoàn toàn thanh Navigation Tabs Bar chứa tab *"Quyết toán công tác phí"* và tab *"Thông tin Chuyến đi..."*.
     - Mặc định trang chi tiết hiển thị trực tiếp một luồng nội dung duy nhất (Cột trái 8/12 và Cột phải 4/12) mà không cần render cơ chế chuyển tab.
  2. **Gỡ bỏ Component/Section Quyết Toán (`BusinessTripExpenseClaimTab`):**
     - Đã xóa hoàn toàn component và khối giao diện *"Bảng kê Tạm ứng & Quyết toán công tác phí"*, bao gồm: các ô tổng hợp kinh phí tạm ứng/thực tế, nút thêm khoản chi, bảng danh mục hóa đơn/chứng từ chi phí, và khung ghi chú quyết toán.
     - Xóa bỏ file `packages/web/src/components/business-trip/BusinessTripExpenseClaimTab.tsx`.
  3. **Dọn dẹp Code (Clean Up) & Typecheck:**
     - Xóa state `activeTab` / `setActiveTab` và các import liên quan trong `packages/web/src/app/(portal)/business-trip/[id]/page.tsx`.
     - Kiểm tra biên dịch TypeScript `npx tsc --noEmit` trên `packages/web` đạt 0 lỗi (Exit Code 0).
- **Files Modified / Deleted:**
  - `packages/web/src/app/(portal)/business-trip/[id]/page.tsx`
  - `packages/web/src/components/business-trip/BusinessTripExpenseClaimTab.tsx` (Deleted)
  - `Plan/GEMINI.md`

---

## [2026-11-06] Trạng thái: [Post-Demo QA Audit - Completed] Kiểm Toán & Rà Soát Toàn Diện Module Business Trip (Phần 1 -> Phần 4 + UI/UX Refactoring)

- **Trạng thái:** Hoàn thành (`🟢 PASSED`)
- **Phạm vi kiểm toán:** Toàn bộ mã nguồn `packages/api` và `packages/web` thuộc Module Business Trip. Tuyệt đối không đụng chạm Room Booking và Uniform.
- **Chi tiết kết quả rà soát 5 trọng tâm:**
  1. **Build & Type Safety Check:**
     - `packages/api`: `npx tsc --noEmit` đạt **0 lỗi** (Exit Code 0).
     - `packages/web`: `npx tsc --noEmit` đạt **0 lỗi** (Exit Code 0).
     - Prisma Schema: Toàn bộ 8 trường mới (`cccdExpiryDate`, `hotelPreferenceNote`, `foreignTripFormUrl`, `flightCode`, `pnr`/`bookingCode`, `ticketPrice`, `totalCostNote`, `province`) đã ánh xạ chuẩn xác với model và Zod validation ở cả 2 phía API & Web.
  2. **Backend Logic & Email Worker:**
     - Endpoint tra cứu nhân sự Workday (`GET /api/business-trips/employees/by-email`) trả về đầy đủ họ tên, CCCD, hạn CCCD, chức danh, phòng ban, quản lý Cấp 1, Cấp 2.
     - Email thông báo Nhà công vụ giới hạn đúng 2 đầu mối phụ trách (`[string, string]`).
     - Email hành khách đa người dùng đã lọc sạch trùng lặp bằng `new Set(...)`.
     - Cấu hình môi trường test cục bộ override toàn bộ email hệ thống về `thanhdnd@coteccons.vn`.
     - State Machine 3 cấp duyệt: Backend chốt chặn nghiêm ngặt tại `approveBusinessTrip` qua `resolveTripTotalSteps` — chuyến công tác Nước ngoài bắt buộc qua Cấp 3 (Chị Hương) trước khi chuyển sang Hành chính (Chị Thi).
  3. **UI/UX Form Tạo Chuyến Đi (`/business-trip/new`):**
     - Ô Email nằm ở vị trí đầu tiên của bảng hành khách kèm icon tra cứu Workday.
     - Smart filter: Chọn Nước ngoài (`departureRegion === "ABROAD"`) mới xuất hiện khung nét đứt tải Phiếu ĐK Công Tác.
     - Đã dọn dẹp sạch 100% các khối giao diện thừa: Quyết toán công tác phí, Đăng ký xe đưa đón, Dự toán kinh phí.
  4. **UI/UX Trang Chi Tiết (`/business-trip/[id]`):**
     - Gom nhóm hành khách đi chung theo từng chặng bay (`getPassengersForItinerary` liên kết `passengerEmails`).
     - Khung Tổng Kinh Phí tự động cộng dồn realtime từ giá vé từng chặng; Hành chính có ô nhập và lưu ghi chú `totalCostNote`.
     - Modal Đổi thông tin vé gửi đầy đủ payload (`flightCode`, `pnr`, `estimatedTime`, `ticketPrice`, `ticketNote`) xuống API `PATCH /itineraries/:itineraryId`.
     - Bố cục 2 cột (8/12 và 4/12) chuẩn Coteccons EMS, hoàn thành việc gỡ bỏ thanh tab Quyết toán.
  5. **Mã QR Thẻ Track & Thao Tác Hành Chính:**
     - Trang `/business-trip/track/[id]` hiển thị chuẩn Boarding Pass Apple Wallet với PNR to rõ, nút copy 1 chạm.
     - Nút "Xuất vé" ngoài danh sách chính (`data-testid="export-ticket-btn-${trip.id}"`) và nút "Duyệt & Xác nhận vé" trên thẻ Track dành riêng cho Hành chính (Chị Thi) đã mount đúng logic và phân quyền.
- **Kết luận:** **GO** ✅ Sẵn sàng cho kịch bản E2E Testing và Production Deployment.

---

## [2026-11-06] Trạng thái: [Flight Legs Card UI Polish - Completed] Tinh chỉnh UI Khối "Lịch trình Di chuyển & Hành khách"

- **Scope:** Chỉ chỉnh sửa giao diện component Thẻ Chặng bay & Hành khách (Card 2) trong `packages/web/src/app/(portal)/business-trip/[id]/page.tsx`. Tuyệt đối không chạm Room Booking và Uniform.
- **Chi tiết các hạng mục đã hoàn thành:**
  1. **Khắc phục lỗi mất chữ ở Tiêu đề Chặng bay (Header):**
     - Loại bỏ `truncate` gây cắt chữ tên sân bay dài; áp dụng layout Flexbox wrap linh hoạt 2 dòng trên nền xanh Navy (`bg-[#0B2545]`).
     - Tên điểm đi và điểm đến hiển thị trọn vẹn kèm icon máy bay `✈️`.
     - Thông tin Giờ khởi hành và Hạng ghế (`👑 Thương gia` / `💺 Phổ thông`) được chuyển thành dòng phụ tinh tế màu xám nhạt (`text-slate-300`).
  2. **Làm gọn thông tin Vé & PNR:**
     - Thay thế dòng chữ dài trước đây bằng hệ thống các **Badge Pill** nhỏ gọn sát nhau: `Mã chuyến bay: VN123`, `PNR: ABCDEF`, `Dự kiến: 10:00` (hoặc hiển thị duy nhất badge `Chưa có thông tin vé` nếu chưa cập nhật).
     - Đặt cụm Badge này ngang hàng với Badge số lượng hành khách (`👥 N/N cả đoàn / nhóm riêng`) trên cùng 1 hàng dọc.
  3. **Tối ưu khu vực Thao tác (Footer Action Bar duy nhất):**
     - Gom toàn bộ chức năng vào 1 thanh Action Bar duy nhất dưới chân thẻ, chia làm 2 cụm:
       - *Cụm Trái (Chi phí & Ghi chú):* Ô nhập Giá vé nhỏ gọn (`w-24 sm:w-28 tabular-nums`) kèm nút Lưu nhanh; Toggle Ghi chú nội tuyến (Inline Edit): khi đóng chỉ hiển thị nút Ghi chú (kèm preview text ghi chú nếu có), khi mở hiển thị ô input kèm nút Lưu và nút Đóng (X) ngay trên thanh footer, loại bỏ hoàn toàn các hàng input dài thòng chiếm chỗ.
       - *Cụm Phải (Hành động Vé):* Nút `Đổi thông tin vé` (mở Modal) và nút `Tải vé lên`.
  4. **Bảng Hành khách Chặng:**
     - Thu gọn padding dọc mỗi dòng hành khách (`py-1.5 px-3`).
     - Họ tên in đậm rõ ràng, Email hiển thị màu xanh nước biển nổi bật ngay bên dưới, Số CCCD và hạn CCCD đẩy sang cột phải cân đối.
- **Kiểm thử Typecheck:** `npx tsc --noEmit` trên `packages/web` đạt **0 lỗi (Exit Code 0)**.
- **Files Modified:**
  - `packages/web/src/app/(portal)/business-trip/[id]/page.tsx`
  - `Plan/GEMINI.md`


---

## [2026-11-06] Trạng thái: [Create Trip 500 Error Fix - Completed] Khắc phục Triệt để Lỗi 500 Khi Submit Tạo Chuyến Công Tác Mới

- **Scope:** Chỉ chỉnh sửa trong module Business Trip (`packages/api/src/lib/handle-error.ts`, `packages/api/src/validations/business-trip.validation.ts`, `packages/api/src/services/business-trip.service.ts`). Tuyệt đối không chạm vào Room Booking và Uniform.
- **Nguyên nhân gốc rễ (Root Causes):**
  1. *Lỗi lệch mã Tỉnh/Thành (`BT_STAY_PROVINCES`):* Form tạo mới gửi mã tỉnh viết tắt (`"HN"`, `"HP"`, `"ĐN"`, `"VT"`, `"HCM"`), trong khi Zod schema backend chỉ chấp nhận nhãn đầy đủ (`"Tp.Hà Nội"`, ...), dẫn đến Zod validate fail.
  2. *Thiếu ZodError & PrismaClientValidationError Handler trong `handle-error.ts`:* Mọi lỗi `ZodError` hoặc `PrismaClientValidationError` chưa được bắt riêng nên bị ném vào khối Unhandled Exception, tự động trả về `500 Internal server error` thay vì `400 Bad Request`.
  3. *Lỗi `Invalid Date` trong Prisma Transaction:* Khi các trường ngày tháng như `cccdExpiryDate`, `dateOfBirth` gửi lên chuỗi rỗng `""` hoặc không hợp lệ, `new Date("")` biến thành `Invalid Date`, khiến Prisma ném lỗi và hủy Transaction tạo record.
  4. *Lỗi chưa bọc try/catch khi enqueue BullMQ Email:* Trong môi trường local nếu Redis/BullMQ gặp sự cố kết nối, việc enqueue email ngoài transaction nếu không có `try/catch` có thể làm sập request sau khi tạo dữ liệu.
- **Chi tiết các giải pháp đã triển khai:**
  1. **Nâng cấp `packages/api/src/lib/handle-error.ts`:**
     - Bắt `err instanceof ZodError`: Trích xuất danh sách `err.issues`, trả về mã lỗi `400 Bad Request` kèm thông báo chi tiết rõ ràng từng trường dữ liệu không hợp lệ.
     - Bắt `err instanceof Prisma.PrismaClientValidationError`: Ghi warning log và trả về `400 Bad Request` với thông báo thân thiện về format dữ liệu thay vì 500.
  2. **Nâng cấp `packages/api/src/validations/business-trip.validation.ts`:**
     - Xây dựng helper `emptyStringToNull = (val: unknown) => ...` tự động chuyển các chuỗi rỗng hoặc khoảng trắng `""` thành `null`.
     - Mở rộng `BT_STAY_PROVINCES` chấp nhận cả mã tỉnh viết tắt (`"HP"`, `"HN"`, `"ĐN"`, `"VT"`, `"HCM"`) lẫn nhãn đầy đủ.
     - Áp dụng `emptyStringToNull` cho `dateOfBirth`, `cccdExpiryDate`, `passportNumber`, `idCardNumber`, `hotelPreferenceNote`, `hotelName`, `foreignTripFormUrl`, `totalCostNote`.
     - Cho phép `location` trong `stayInputSchema` fallback an toàn về `"Địa điểm công tác"` nếu không được truyền.
  3. **Tối ưu Hóa Service & Bọc Guard An Toàn (`packages/api/src/services/business-trip.service.ts`):**
     - Xây dựng helper `parseSafeDate(val: unknown): Date | null` nhằm kiểm tra tính hợp lệ của ngày tháng trước khi đưa vào Prisma, ngăn chặn hoàn toàn lỗi `Invalid Date`.
     - Áp dụng `parseSafeDate` trong cả `createBusinessTrip` và `updateBusinessTrip` cho: `dateOfBirth`, `cccdExpiryDate`, `departureTime`, `checkInDate`, `checkOutDate`, `startTime`, `endTime`.
     - Bọc toàn bộ khối gọi hàng đợi BullMQ email (`queueBtEmail`, `enqueuePublicHouseNotifyIfNeeded`, `enqueueMultiPassengersNotifyIfNeeded`) trong khối `try { ... } catch (queueErr) { logger.warn(...) }` tại cả `createBusinessTrip` và `updateBusinessTrip`.
- **Kiểm thử Typecheck:**
  - `pnpm --filter @ctd/api exec tsc --noEmit`: **0 lỗi (Exit Code 0)**.
  - `pnpm --filter @ctd/web exec tsc --noEmit`: **0 lỗi (Exit Code 0)**.
- **Files Modified:**
  - `packages/api/src/lib/handle-error.ts`
  - `packages/api/src/validations/business-trip.validation.ts`
  - `packages/api/src/services/business-trip.service.ts`
  - `Plan/GEMINI.md`



---

## [2026-11-06] Trạng thái: [Requirement Reconciliation 05/11–06/11 - Completed] Đối chiếu 15 yêu cầu gốc với Code & Đồng bộ lệch logic

- **Scope:** Chỉ Business Trip. Không đụng Room Booking / Uniform.
- **Bảng đối chiếu:**

| # | Yêu cầu | Kết quả |
|---|---------|---------|
| 1 | Bỏ Quyết toán công tác phí (form tạo mới + chi tiết) | ✅ |
| 2 | Bỏ UI Dự toán kinh phí ở form tạo; backend kinh phí optional (default 0) | ✅ (đã sửa: form không còn gửi `estimate*Cost: 0`) |
| 3 | Email đầu tiên, Ngày hết hạn CCCD, auto-fill theo Email | ✅ |
| 4 | Nút "Xuất vé" cạnh trạng thái `Đã hoàn tất` ở danh sách | ✅ |
| 5 | Lưu trú chỉ Nhà công vụ / Khách sạn + 5 tỉnh (HP, HN, ĐN, VT, HCM) | ✅ |
| 6 | Ghi chú tên Khách sạn (`hotelPreferenceNote`) lưu DB không lỗi 500 | ✅ |
| 7 | Bỏ UI đăng ký xe đưa đón | ✅ |
| 8 | Chỉ "Nước Ngoài" mới hiện đính kèm "Phiếu ĐK Công Tác" | ✅ |
| 9 | Duyệt 3 cấp (Manager → BOD → Chị Hương), Nước ngoài bắt buộc Cấp 3 | ✅ |
| 10 | QR Track hiển thị vé, PNR, mã bay, giờ bay | ✅ |
| 11 | Nút xác nhận cho Chị Thi (HC) trên trang Track | ✅ |
| 12 | "Đổi thông tin vé" (mã bay, ghi chú, giờ dự kiến, PNR) | ✅ |
| 13 | "Tổng Kinh Phí" + ghi chú `totalCostNote` | ✅ |
| 14 | Mỗi chặng: Ghi chú, Tải vé lên, Giá tiền, tự cộng vào Tổng Kinh Phí | ✅ |
| 15 | Gom nhóm hành khách theo chặng (`passengerEmails`) | ✅ |

- **Điểm lệch đã sửa:** `new/page.tsx` trước đây vẫn gửi cứng `estimatePlaneCost/estimateHotelCost/estimateOtherCost: 0` trong payload. Đã gỡ; backend (`createBusinessTripSchema`) dùng `.default(0)`, `updateBusinessTripSchema` để `optional` nên khi sửa đơn không còn ghi đè về 0 các số liệu kinh phí do Hành chính nhập.
- **Lỗi 500 khi gửi phê duyệt:** các nguyên nhân gốc (mã tỉnh, ZodError/Prisma handler, Invalid Date, enqueue BullMQ) đã xử lý ở mục "Create Trip 500 Error Fix" phía trên; chưa chạy lại E2E với trình duyệt/DB thật trong lần đối chiếu này.
- **Files Modified:** `packages/web/src/app/(portal)/business-trip/new/page.tsx`, `Plan/GEMINI.md`


---

## [2026-11-06] Trạng thái: [Email Flow Audit - Completed] Rà soát Luồng Gửi Email (BullMQ & Mailer) Business Trip

- **Scope:** `packages/api/src/services/business-trip.service.ts`, `packages/api/src/workers/business-trip-email.helper.ts` (job được dispatch trong `email.worker.ts`). Không đụng mail của Room Booking / Uniform.
- **Cơ chế chung (đã đạt):** mọi `emailQueue.add` đều đi qua `queueBtEmail` (bọc `try/catch`, chỉ `logger.warn`) → Redis/Worker lỗi không gây 500. Test mode (`isBtEmailTestMode`, mặc định bật trừ khi `BT_EMAIL_TEST_MODE=false`): To ép về `thanhdnd@coteccons.vn`, CC rỗng; footer mail in rõ "Người nhận gốc: To/CC".
- **Ma trận kiểm toán:**

| Sự kiện | Hàm Service | Job worker | Người nhận gốc → Local | TT |
|---|---|---|---|---|
| Tạo đơn (gửi duyệt) | `createBusinessTrip` | `bt-approval-request` | To: Cấp 1 (`lineManagerEmail`), CC: requester → thanhdnd | ✅ |
| Có Nhà công vụ | `enqueuePublicHouseNotifyIfNeeded` | `bt-public-house-notify` | 2 PIC NCV (kèm tỉnh, check-in/out, người ở) → thanhdnd | ✅ |
| Nhiều hành khách (gửi đơn) | `enqueueMultiPassengersNotifyIfNeeded` | `bt-multi-passengers-notify` | Set email đoàn → thanhdnd | ✅ |
| Phiếu ĐK Công Tác (Nước ngoài) | – | mọi mail dùng `renderGeneralInfo` | link `foreignTripFormUrl` | ⚠️→✅ (đã thêm dòng link) |
| Cấp 1 duyệt → Cấp 2 BOD | `approveBusinessTrip` | `bt-approval-request` (step 2) | `deptHeadEmail` → thanhdnd | ✅ |
| Cấp 2 duyệt → Cấp 3 Chị Hương (Nước ngoài) | `approveBusinessTrip` | `bt-approval-request` (step 3) | `getLevel3ApproverEmail()` → thanhdnd | ✅ |
| Duyệt xong cấp cuối → HC Chị Thi | `approveBusinessTrip` | `bt-admin-queue` | trước: To = requester (HC chỉ CC theo vùng); nay: To = `getAdminThyEmail`, CC requester/đoàn/người duyệt | ⚠️→✅ |
| Từ chối | `rejectBusinessTrip` | `bt-rejected` | requester (kèm lý do) | ✅ |
| Yêu cầu sửa (mọi cấp + HC) | `requestUpdateBusinessTrip` | `bt-request-update` | requester, kèm `revisionReason` | ✅ |
| Gửi lại phê duyệt | `updateBusinessTrip` | `bt-resubmitted` | approver cấp hiện tại + người yêu cầu sửa (HC nếu ở bước HC) | ✅ |
| Đổi thông tin vé / Giá chặng / Tải vé từng chặng | `updateItineraryFulfillment`, `adminUploadTickets` (chưa hoàn tất) | không bắn mail | – (chống spam khi HC nhập giá/Tổng Kinh Phí) | ✅ |
| HC hoàn tất xuất vé | `confirmTripFulfillment` / `adminUploadTickets` | `bt-confirmed` / `bt-admin-ticket-uploaded` | toàn bộ hành khách (Set) → thanhdnd | ⚠️→✅ |
| Hủy / Đổi lịch + kết quả | `cancel/reschedule*` | `bt-cancel-*`, `bt-reschedule-*` | requester + đoàn + HC | ✅ |

- **Lỗi đã vá:**
  1. **jobId bị BullMQ chặn nhầm sau chu kỳ "Yêu cầu sửa → Gửi lại":** `approveBusinessTrip` dùng `bt-{id}-approved-l{step}` (không có chu kỳ); `removeOnComplete:false` khiến lần duyệt thứ 2 cùng cấp không gửi mail cho cấp kế/HC. Đã thêm hậu tố `-c{số lần RESUBMITTED}`; tương tự `bt-{id}-confirmed-c{n}` và `bt-{id}-admin-ticket-uploaded-c{n}` (n = số log `CONFIRMED`).
  2. **HC (Chị Thi) không phải người nhận chính của mail "đã duyệt xong"** → đã đổi (`getAdminThyEmail` + `adminOfficerEmail`).
  3. **Mail vé chỉ gửi requester + participants:** nay `bt-confirmed` và `bt-admin-ticket-uploaded` gửi tới tập email đã lọc trùng (`extractUniquePassengerEmails`: participants + passengerEmails các chặng + requester).
  4. **Gửi trùng 2 mail cho hành khách khi xuất vé:** bỏ enqueue thêm `bt-multi-passengers-notify` (TICKET_ISSUED) ở `confirmTripFulfillment` và `adminUploadTickets`, vì mail vé chính đã gồm toàn đoàn (handler multi-passenger vẫn giữ nguyên).
  5. **Template còn tham chiếu khái niệm đã bỏ:** gỡ dòng "Xe đưa đón", "Tạm ứng/chi phí khác", "Tổng dự toán"; thay bằng **Tổng Kinh Phí** (`totalEstimateCost` hoặc tổng giá vé các chặng; trống → "Hành chính sẽ cập nhật").
  6. **Nội dung mail vé:** bảng chặng nay có hành khách theo chặng, PNR, mã máy bay, giờ dự kiến, ghi chú vé, link tải vé; thêm khối QR + link Tra cứu nhanh (Boarding Pass) cho mail xác nhận và mail đoàn.
- **Typecheck:** `pnpm --filter @ctd/api exec tsc --noEmit` (xem kết quả cuối báo cáo).
- **Files Modified:** `packages/api/src/services/business-trip.service.ts`, `packages/api/src/workers/business-trip-email.helper.ts`, `Plan/GEMINI.md`


---

## [2026-11-06] Trạng thái: [Test Script Created - Completed] Xây dựng Script Kiểm thử Toàn bộ Luồng Email Mới (`test-business-trip-mail.ts`)

- **Scope:** Tạo mới `packages/api/src/scripts/test-business-trip-mail.ts`, forwarder `packages/api/scripts/test-mail-flows.ts`, và script `"test:bt-mail"` trong `packages/api/package.json`. Tuyệt đối không đụng chạm logic chính của Room Booking hay Uniform.
- **Môi trường Test Local (Bảo vệ 100%):**
  - Ép cứng `process.env.BT_EMAIL_TEST_MODE = "true"` và `process.env.BT_EMAIL_TEST_RECIPIENT = "thanhdnd@coteccons.vn"`.
  - Mọi email phát sinh từ bài test (To, CC, BCC) đều được gửi về hòm thư `thanhdnd@coteccons.vn`.
- **Dữ liệu Mock Thực tế (Full Fields):**
  - Khởi tạo chuyến công tác Nước ngoài `#BT-2026-TEST-MAIL` (Singapore - SGN <-> SIN) với `foreignTripFormUrl`.
  - 3 hành khách kèm đầy đủ Họ tên, CCCD, `cccdExpiryDate`, phòng ban, chức danh, cấp duyệt.
  - Lưu trú Nhà công vụ TP.HCM (`stayType: "PUBLIC_HOUSE"`, `province: "HCM"`, `hotelPreferenceNote`).
  - Lịch trình bay khứ hồi có đầy đủ: `pnr: "VJ8899"`, `flightCode: "VN234" / "VN235"`, `estimatedTime: "10:30 08/11/2026"`, `ticketNote`, `ticketPrice: 15.000.000 VNĐ`.
  - File vé đính kèm của Hành chính (`adminAttachments`).
- **Chi tiết 5 Kịch bản (6 Jobs BullMQ `emailQueue` cách nhau 2.5s):**
  1. *Job 1:* Báo Cấp 1 (Manager) phê duyệt (`bt-approval-request`, step 1).
  2. *Job 2:* Báo 2 Admin Nhà công vụ (`bt-public-house-notify`) kèm ngày ở và danh sách 2 người.
  3. *Job 3:* Báo Chị Hương (Cấp 3) phê duyệt đơn đi Nước ngoài (`bt-approval-request`, step 3).
  4. *Job 4:* Báo Hành chính (Chị Thi - HC) xuất vé & đặt dịch vụ (`bt-admin-queue`).
  5. *Job 5:* Báo Người đặt yêu cầu sửa đơn (`bt-request-update`, kèm lý do bổ sung CCCD/Phiếu ĐK).
  6. *Job 6:* Hoàn tất xuất vé cho Đa hành khách (`bt-admin-ticket-uploaded` + vòng lặp 3 jobs `bt-multi-passengers-notify` cho từng thành viên đoàn).
- **Kiểm thử Typecheck:** `npx tsc --noEmit` trên `packages/api` đạt **0 lỗi (Exit Code 0)**.
- **Files Modified / Created:**
  - `packages/api/src/scripts/test-business-trip-mail.ts` (Mới)
  - `packages/api/scripts/test-mail-flows.ts` (Forwarder mới)
  - `packages/api/package.json`
  - `Plan/GEMINI.md`

---

## [2026-11-09] Trạng thái: [Data Integrity Audit & Fix - Completed] Kiểm toán Đồng bộ Dữ liệu, Vé & Xuất PDF

- **Scope:** Chỉ rà soát và sửa code trong module Business Trip. Tuyệt đối không đụng chạm Room Booking và Uniform.
- **Kết quả kiểm toán 5 hạng mục (Audit → Fix):**

  ✅ **PASS:**
  1. **Đồng bộ File Vé & PNR theo chặng bay:** Frontend `BusinessTripFulfillModal.tsx` gọi đúng `PATCH /api/business-trips/:id/itineraries/:itineraryId` cho TỪNG chặng; Backend `updateItineraryFulfillment` (`business-trip.service.ts`) validate `itineraryId` thuộc `tripId` trước khi update (`findFirst where { id, tripId }`) → không đè dữ liệu chặng đi/chặng về.
  2. **Đồng bộ Tài chính (Giá vé → Tổng Kinh Phí):** Backend set `ticketPrice = actualCost = effectivePrice` (resolve ưu tiên `ticketPrice` → `actualCost` → giá hiện tại trong DB) rồi gọi `recalculateActualCost(tripId)` sau MỖI lần PATCH (itinerary/stay/car). Là SET (không cộng dồn) nên sửa giá nhiều lần không bị cộng sai.

  🔴 **DATA LEAK / MISMATCH — Đã vá:**
  3. **Gom nhóm hành khách (passengerEmails) bị đứt ở bước Hành chính:** Hệ sinh thái `passengerEmails` đã có sẵn ở tạo đơn (`new/page.tsx` gán người cho từng chặng), chi tiết đơn, Boarding Pass, mail vé, và Prisma schema (`BusinessTripItinerary.passengerEmails Json @default("[]")`). NHƯNG:
     - `BusinessTripFulfillModal.tsx` (bước Hành chính nhập PNR) KHÔNG có UI gom nhóm → mỗi lần xuất vé không chọn được ai đi chặng nào.
     - `adminFulfillTicketSchema` (validation) thiếu field → Zod silently drop payload `passengerEmails`.
     - `updateItineraryFulfillment` (service) không persist field vào DB.
     → **Fix:** (a) Thêm UI checkbox "Hành khách đi chặng này" (mặc định chọn tất cả participants) vào từng chặng trong Fulfill Modal; (b) Thêm `passengerEmails: z.array(z.string()).optional().nullable()` vào `adminFulfillTicketSchema`; (c) Persist `passengerEmails` trong `updateItineraryFulfillment` (conditional spread — chỉ ghi khi client gửi lên). Khi 1 chặng gom nhiều người, nhập 1 PNR/1 file vé có hiệu lực cho cả nhóm khi quét QR (tracking endpoint `getBusinessTripForTracking` đã select `passengerEmails` từ trước).
  4. **PDF xuất thiếu dữ liệu (hiển thị "---"):**
     - **Backend:** `getBusinessTripById` chỉ select `{id, name, email, role, departmentId}` cho `requester` — thiếu `department` (Phòng ban người đề xuất) và `manager` (Quản lý trực tiếp) → PDF không có nguồn dữ liệu. **Fix:** thêm `include: { department: {...}, manager: {...} }` vào `requester`.
     - **Frontend:** `BusinessTripPdfModal.tsx` mapping phòng ban/line manager chỉ fallback qua `trip.department` và `p0?.lineManagerEmail`. **Fix:** bổ sung fallback `trip.requester?.department?.displayName` (Phòng ban) và hiển thị `trip.requester?.manager` dạng `"Tên (email)"` với fallback `p0?.lineManagerEmail` (Line Manager) ở cả 4 vị trí (HTML export A4 + preview JSX).
     - **Các mục còn lại đã map đúng nguồn:** SĐT/CCCD/Passport (`p.phoneNumber || p.idCardNumber || p.passportNumber`), Phòng ban hành khách (`p.departmentName`), PNR (`it.bookingCode`), Ghi chú chặng (`it.note || it.adminNotes`) — nếu vẫn `---` là do dữ liệu thật trong DB thiếu (user phải nhập lúc tạo đơn).
  5. **Types đồng bộ:** `packages/web/src/types/business-trip.ts` mở rộng `requester` thêm `role`, `departmentId`, `department`, `manager` để khớp response API mới.
- **Files Modified:**
  - `packages/api/src/services/business-trip.service.ts` (include requester.department/manager + persist passengerEmails)
  - `packages/api/src/validations/business-trip.validation.ts` (thêm passengerEmails vào adminFulfillTicketSchema)
  - `packages/web/src/components/business-trip/BusinessTripFulfillModal.tsx` (UI gom nhóm + gửi passengerEmails)
  - `packages/web/src/components/business-trip/BusinessTripPdfModal.tsx` (mapping Phòng ban & Line Manager từ requester)
  - `packages/web/src/types/business-trip.ts` (mở rộng type requester)
  - `Plan/GEMINI.md`

---

## [2026-12-09] Trạng thái: [Prod Security Audit — Đợt 1 - Completed] Gom phân quyền Business Trip về policy tập trung (Phương án 1)

- **Scope:** Chỉ module Business Trip. 0 dòng thay đổi ở `roombooking`, `uniform`, `auth.ts`, `routes/internal.ts`, `nginx/*` (đã quét `git diff` + file untracked).
- **Policy tập trung:** `packages/api/src/policies/business-trip.policy.ts` — `can()` / `assertCan()` là nguồn sự thật duy nhất. Service không còn so sánh role/email inline (chỉ còn `currentUser.role` trong log 403).
  - Actions: `view`, `download_attachment`, `view_all`, `edit`, `delete`, `request_change`, `create_change_request`, `update_foreign_form`, `approve_l1/l2/l3`, `approve_legacy_step`, `fulfill`, `review_change`, `view_expense`, `submit_expense`, `review_expense`, `admin_override`, `view_all_reports`.
  - Giữ tương thích 100% (gắn `// [LEGACY_COMPAT]`, chỉ cần siết lại tại 1 file): BOD duyệt mọi cấp + xem toàn bộ danh sách + duyệt Hủy/Đổi lịch; DEPT_ADMIN duyệt Cấp 2; PIC Nhà công vụ (`getPublicHousePicEmails`) xem đơn + thao tác Hành Chính; email Hành Chính / Giám Đốc QTNNL; ADMIN/BOD duyệt đơn legacy lệch bước.
- **Chốt bảo mật giữ nguyên:** sửa typo `NEXTAUTH_dSECRET` → `NEXTAUTH_SECRET` (thiếu secret ⇒ 503); Production luôn chặn tự duyệt (`businessTripSelfApprovalAllowed` fail-closed); `queueBtEmail` chặn gửi mail + log `[CRITICAL]` khi config Prod sai hoặc `BT_EMAIL_TEST_MODE !== "false"`.
- **IDOR:** chi tiết đơn & tải file đính kèm (`resolveAuthorizedTripFile` tái dùng `getBusinessTripById`) đi qua `can("view")` — user thường không truy cập được đơn không liên quan.
- **Đối chiếu với HEAD:** khớp logic cũ. Lệch nhỏ đã chấp nhận: so sánh role nay normalize uppercase; so khớp email participant có trim và không còn khớp nhầm khi user thiếu email.
- **Mục 4 (chỉ đọc):** `internal.ts` gán role theo `email.includes(...)` chỉ chạy khi `ENABLE_TEST_AUTH=true` (`/users/by-email`) hoặc `NODE_ENV !== "production"` (`/auth/credentials`) ⇒ không ảnh hưởng Prod/roombooking/uniform. Khuyến nghị: cấm `ENABLE_TEST_AUTH` trên Prod; rà allow-list IP cho `location /api/internal/` trong `nginx.conf` (hiện chỉ có `requireInternalSecret`). Luồng `Nginx -> web:3000 (app/api/[...path]) -> api:3001` không đổi.
- **Script audit chỉ đọc:** `packages/api/scripts/audit-bt-roles.ts` (`npx ts-node --transpile-only -r dotenv/config scripts/audit-bt-roles.ts`).
- **Typecheck:** `npx --prefix packages/api tsc --noEmit` PASS; `npx --prefix packages/web tsc --noEmit` PASS.
- **Email/BullMQ:** Không đổi template/payload (đợt này chỉ phân quyền).
- **Files:** `business-trip.service.ts`, `approval-token.service.ts` (sửa); `policies/business-trip.policy.ts`, `constants/business-trip-permissions.ts`, `lib/business-trip-prod-config.ts`, `scripts/audit-bt-roles.ts` (mới); `Plan/GEMINI.md`.

---

## [2026-12-09] Trạng thái: [Prod Security Audit — Đợt 2 - Completed] UserPermission additive-only + DB permissions Business Trip

- **Scope đỏ:** Chỉ Business Trip và bảng mới `user_permissions`. Không sửa `User.role`/`User.extraRoles`; không sửa Room Booking, Uniform, `auth.ts`, `internal.ts`, Nginx. Không chạy migrate DB Production, không chạy E2E.
- **Migration additive-only:** `packages/api/prisma/migrations/20261209043000_add_bt_user_permissions/migration.sql` chỉ `CREATE TABLE IF NOT EXISTS user_permissions`, index `(userId, revokedAt)`, `(permission, revokedAt)` và FK tới `User`; không thay đổi bảng User.
- **Schema:** thêm model `UserPermission` tại `packages/api/prisma/schema.prisma`, gồm `id`, `userId`, `permission`, `grantedBy`, `grantedAt`, `expiresAt`, `revokedAt`, `revokedBy`; back-relation Prisma `User.btPermissions` không sinh cột SQL mới trên User.
- **Catalog:** `packages/api/src/constants/business-trip-permissions.ts` bổ sung `BT_OPERATOR`, `BT_EXPENSE_REVIEWER`, `BT_APPROVER_LEGACY_STEP`; giữ `BT_FULFILLMENT`, PIC Nhà công vụ và `[LEGACY_COMPAT]`.
- **DB middleware/cache:** `packages/api/src/middleware/bt-permissions.middleware.ts` chỉ mount sau `requireAuth` trong `business-trip.routes.ts`; đọc quyền active (`revokedAt IS NULL`, `expiresAt NULL hoặc > now`), cache Redis `bt:perms:<userId>` TTL 45 giây, export `invalidateBtPermissionsCache()`.
- **Policy:** `resolveUserBtPermissions()` ưu tiên `req.user.btPermissions`; Production không fallback role cũ. Fallback role chỉ còn `NODE_ENV !== production && ENABLE_TEST_AUTH=true`. Compatibility email L3/Hành chính/PIC Nhà công vụ vẫn giữ. `approve_legacy_step` được backfill thành `BT_APPROVER_LEGACY_STEP`.
- **Service cấp/thu hồi:** `packages/api/src/services/business-trip-permissions.service.ts` validate catalog, grant/revoke idempotent, không xóa lịch sử, invalidate cache, ghi structured audit log qua logger (`business_trip.permission.granted/revoked`).
- **Backfill thủ công:** `packages/api/scripts/migrate-bt-permissions.ts` map role/extraRoles cũ → UserPermission idempotent, không sửa User; chưa chạy.
- **Endpoint FE:** `GET /api/business-trips/me/permissions` (alias `/api/business-trip/me/permissions`) trả `{ permissions, isSuperAdmin }` sau middleware.
- **FE:** tạo `packages/web/src/hooks/useBusinessTripPermissions.ts`; Business Trip detail/new/list/track và Mobile Boarding Pass đọc permission từ endpoint riêng, không còn tự check `HC/BOD/HR` hoặc email cá nhân trong các màn hình này. Owner/status/currentStep vẫn do FE giữ để hiển thị; BE là lớp quyết định cuối.
- **Compatibility matrix:**
  - Admin: `BT_SUPER_ADMIN` + toàn quyền.
  - BOD: `BT_APPROVER_L1/L2/L3/LEGACY_STEP`, fulfillment/change review/operator/expense/report.
  - DEPT_ADMIN: `BT_APPROVER_L2`, fulfillment/change review/operator/expense.
  - AGENT/IT: fulfillment/change review/operator/expense/report theo mapping backfill.
  - HC/HR/ADMINISTRATIVE legacy: fulfillment/change review; PIC Nhà công vụ vẫn được cấp qua policy compatibility.
  - User: quyền xem/tạo đơn liên quan; không có quyền toàn module nếu chưa được cấp UserPermission.
- **Kiểm tra:** `npx --prefix packages/api tsc --noEmit` PASS; `npx --prefix packages/web tsc --noEmit` PASS; `npx prisma validate --schema packages/api/prisma/schema.prisma` PASS khi cung cấp `DATABASE_URL`/`DIRECT_DATABASE_URL` tạm cho CLI; không kết nối DB/migrate.
- **Protected scope scan:** 0 file thay đổi thuộc `roombooking`, `uniform`, `auth.ts`, `internal.ts`, `nginx`.

---

## [2026-12-09] Trạng thái: [Đợt 2 Dev DB Migration & Boundary Checks - Completed]

- **DB safety:** trước khi chạy đã kiểm tra không in secret; `packages/api/.env` trỏ `127.0.0.1:5435/ems_db`, `.env.dev` trỏ `host.docker.internal/ems_db`; không dùng `.env.production`.
- **Boundary 1 — Redis:** `bt-permissions.middleware.ts` đã có fallback PostgreSQL khi `redis.get()` lỗi, log warning; lỗi `redis.set()` cũng không làm fail request.
- **Boundary 2 — FE cache:** `useBusinessTripPermissions.ts` dùng SWR shared cache, `dedupingInterval: 30_000`, `revalidateOnFocus: true`.
- **Migration:** `20261209043000_add_bt_user_permissions` đã apply thành công trên Dev local `127.0.0.1:5435/ems_db`; không chạy Production DB.
- **Prisma:** `prisma generate` PASS.
- **Backfill lần 1:** quét 161 user, map 13 user; tạo 98 quyền UserPermission, không sửa User.role/extraRoles.
- **Audit:** 161 user; 13 user có quyền BT đặc quyền; 144 user thường không nhận quyền module dư thừa.
- **Backfill lần 2 (idempotency):** `created=0`, `skipped=98`.
- **Kiểm tra cuối:** API `tsc --noEmit` PASS; Web `tsc --noEmit` PASS; Prisma validate PASS với schema hiện tại.
- **Protected scope:** không file nào thuộc roombooking, uniform, auth.ts, internal.ts, nginx bị sửa.

---

## [2026-12-09] Trạng thái: [Fix TS `tsconfig.seed.json` & Rebuild Docker `api` + `web` - Completed]

- **Nguyên nhân lỗi build Docker:** `packages/api/src/middleware/bt-permissions.middleware.ts` phụ thuộc global `Express.Request["user"]`, gây lỗi `TS2339` khi Dockerfile chạy `tsc --project packages/api/tsconfig.seed.json`.
- **Đã xử lý:** Khai báo type cục bộ `BtPermissionUser` và `BtAuthRequest` (`Request & { user?: BtPermissionUser }`) trong `packages/api/src/middleware/bt-permissions.middleware.ts` và ép kiểu `(req as BtAuthRequest).user`, giữ nguyên 100% logic runtime, Redis fallback và chữ ký export.
- **Kiểm tra typecheck:** `tsc --project tsconfig.json --noEmit` PASS (`0`); `tsc --project tsconfig.seed.json --noEmit` PASS (`0`).
- **Docker Compose (`--no-deps`):** `docker compose up -d --build --no-deps api web` thành công (`exit code 0`). Cả `ems-it-portal-api-1` (`GET /api/health` 200, Redis + SMTP + tất cả workers OK) và `ems-it-portal-web-1` (Next.js 15.5.21 Ready in 992ms) đều lên `Up (healthy)`; các service khác (`postgres`, `pgbouncer`, `redis`, `nginx`, `clamav`, `postgres-backup`, `ems-runner`) không bị gián đoạn.
- **Files Modified:**
  - `packages/api/src/middleware/bt-permissions.middleware.ts`
  - `Plan/GEMINI.md`

---

## [2026-12-09] Trạng thái: [Cho phép gửi mail test Business Trip trên Docker Dev qua `APP_ENV=dev` - Completed]

- **Tách điều kiện Strict Production (fail-closed mặc định):**
  - `packages/api/src/lib/business-trip-prod-config.ts`: thêm helper `isStrictBusinessTripProd()` (`NODE_ENV === "production" && APP_ENV !== "dev"`).
  - Production thật (`NODE_ENV=production`, không có `APP_ENV=dev`) vẫn khóa cứng `BT_EMAIL_TEST_MODE="false"` và `ALLOW_SELF_APPROVAL !== "true"`.
  - Docker Dev (`NODE_ENV=production` + `APP_ENV=dev`) cho phép `BT_EMAIL_TEST_MODE="true"` chuyển hướng mail về `thanhdnd@coteccons.vn` và log `[INFO][BusinessTrip] Running in Docker Dev mode (APP_ENV=dev) - test email redirect enabled`.
  - `packages/api/src/services/business-trip.service.ts`: cập nhật chốt `queueBtEmail()` dùng `isStrictBusinessTripProd()` thay vì kiểm tra thẳng `NODE_ENV === "production"`.
- **Cấu hình môi trường Docker Dev (không sửa `.env.production`):**
  - `docker-compose.yml`: truyền `APP_ENV: "${APP_ENV:-production}"` (mặc định fail-closed `production`).
  - `docker-compose.override.yml`: set `APP_ENV: dev`, `BT_EMAIL_TEST_MODE: "true"`, `BT_EMAIL_TEST_RECIPIENT: "thanhdnd@coteccons.vn"` cho service `api`.
  - `packages/api/.env`: bổ sung `APP_ENV=dev`, `BT_EMAIL_TEST_MODE="true"`, `BT_EMAIL_TEST_RECIPIENT="thanhdnd@coteccons.vn"`.
- **Kiểm tra:** `tsc --project tsconfig.json --noEmit` PASS; `tsc --project tsconfig.seed.json --noEmit` PASS; `docker compose up -d --build --no-deps api` PASS (`api` lên sạch với log Docker Dev mode, không còn `[CRITICAL]`; `web` và các service khác không bị gián đoạn).
- **Files Modified:**
  - `packages/api/src/lib/business-trip-prod-config.ts`
  - `packages/api/src/services/business-trip.service.ts`
  - `docker-compose.yml`
  - `docker-compose.override.yml`
  - `packages/api/.env`
  - `Plan/GEMINI.md`
