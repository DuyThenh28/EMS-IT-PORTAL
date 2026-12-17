# Tài khoản & dữ liệu test — Module Đồng phục

> Môi trường **local dev** (`pnpm dev`). Đã đối chiếu với DB ngày 23/09/2026 — mật khẩu khớp.
> Nguồn: `packages/api/prisma/seed-uniform-testdata.ts`, `seed-admins.ts`.
> Nạp lại dữ liệu test: `pnpm --filter @ctd/api db:seed-uniform-testdata`
> Nạp **ảnh chụp dữ liệu hiện tại** (đúng trạng thái đang có trên máy Thy — định mức, kho, yêu cầu, phân quyền, đổi size…):
> `pnpm --filter @ctd/api db:seed-uniform-snapshot` — XOÁ dữ liệu đồng phục rồi nạp lại, chỉ chạy trên localhost.
> Chụp lại sau khi đổi dữ liệu: `pnpm --filter @ctd/api db:export-uniform-snapshot` (ghi `prisma/seed-uniform-snapshot.data.ts`).

## 1. Truy cập

| | |
|---|---|
| Web | https://localhost:3003 (chứng chỉ tự ký → bấm "tiếp tục" khi trình duyệt cảnh báo) |
| API | http://localhost:3001 |
| Đăng nhập | Email + mật khẩu (form đăng nhập thường, không qua SSO) |

## 2. Tài khoản đăng nhập

| Email | Mật khẩu | Vai trò đồng phục | Phạm vi | Dùng để test |
|---|---|---|---|---|
| `admin@coteccons.vn` | `admin123456` | — (ADMIN hệ thống) | Toàn bộ | Quản trị chung, phân quyền |
| `uniform.hc@coteccons.vn` | `test123456` | **HC** | Toàn bộ nhân viên | Chốt số lượng, cấp phát, quản lý kho |
| `uniform.tk.vp@coteccons.vn` | `test123456` | **SECRETARY** | ORG: `ORG-VP-HC`, `ORG-VP-IT` | Thư ký VP — chỉ thấy 2 phòng VP, không thấy công trường |
| `uniform.tk.ct@coteccons.vn` | `test123456` | **SECRETARY** | DEPT_NAME: `Champarama Resort & spa` (người chưa có trên Workday) + **PROJECT** `UNC|CHAMPARAMA RESORT & SPA` (cả dự án = 7 đơn vị Workday) | **03/10/2026:** giả lập thư ký thật Nguyễn Thị Hồng (`hong.nguyenthi@unicons.vn`) trong file HC — sau khi dọn dữ liệu test, tài khoản này xem dữ liệu thật của Champarama (13 người vừa lên chính thức còn thiếu áo). Trước đó: ORG `ORG-CT-A` (đã xoá) |
| `uniform.tk.hotram@coteccons.vn` | `test123456` | **SECRETARY** | ORG `CTD_ORG-2026-00162` (`CTD\|CHARM RESORT HỒ TRÀM\|CT289`) | **20/11/2026:** ca test luân chuyển công trường A → B. Đơn vị `test-unit-hotram` "Dự án Charm Resort Hồ Tràm (giả lập)" trong kế hoạch CD-2611-001. Dương Công Nghĩa + Bùi Hà Viễn Đông chuyển từ Champarama sang: thấy size cũ + thư ký phụ trách cũ (Hồng) |
| `uniform.tk.dept@coteccons.vn` | `test123456` | **SECRETARY** | DEPT_NAME: "Công trường Vinhomes B" | Nhánh phạm vi theo tên phòng |
| `uniform.tk.noscope@coteccons.vn` | `test123456` | **SECRETARY** | *(không có)* | Không thấy ai — mặc định đóng, không phải lỗi |
| `uniform.manager@coteccons.vn` | `test123456` | **MANAGER** | — | Chỉ xem báo cáo; không tạo/chốt/cấp |
| `uniform.user@coteccons.vn` | `test123456` | *(không có)* | — | Bị chặn khỏi toàn bộ module (403) |
| `khoatm@coteccons.vn` | `test123456` | **RECRUITER** (Tuyển dụng) | Tự động: mọi đơn vị khối VP | **12/10/2026:** Trần Minh Khoa — team Tuyển dụng thật (Workday: TALENT ACQUISITION). Chỉ tạo đợt thử việc cho người mới khối VP; khung "Thông tin CBNV cần cấp phát" hiện cả người sắp onboard; nhận mail 07:00 người mới. Mật khẩu chỉ có trên local |
| `hung.cao@unicons.vn` | `test123456` | *(không có — ~~nhân viên công trường~~ **đã bỏ 12/10/2026**, nay bị chặn)* | Tự suy từ Workday: dự án `UNC|CHAMPARAMA RESORT & SPA` | **07/10/2026:** giả lập QS soạn nháp giùm thư ký — chỉ tìm nhân viên Champarama, bắt buộc chọn thư ký phụ trách, chỉ lưu nháp (không gửi HC). Tài khoản đăng nhập local tạo cho Cao Mạnh Hùng (EE26003821), id `test-qs-hung` |

### Chỉ huy trưởng công trường (không đăng nhập — chỉ nhận mail CC)

| Email | Tên | Công trường | Dùng để test |
|---|---|---|---|
| `uniform.cht.landmark@coteccons.vn` | Võ Minh Trung (EE19000701) | Landmark A (`ORG-CT-A`) | Hệ thống **tự tìm** qua người quản lý đơn vị ⇒ được CC khi cấp hàng |
| *(không có)* | — | Vinhomes B (`ORG-CT-B`) | Không tìm ra ⇒ thanh "Cấp theo đợt" hiện **ô nhập email** cho HC |

## 3. Nhân viên mẫu (tra cứu bằng mã)

Ngày FY hiện tại: **FY2027** (01/07/2026 → 30/06/2027).

| Mã | Tên | Đơn vị | Giới tính | Vào làm | Chính thức | Ca kiểm |
|---|---|---|---|---|---|---|
| EE24001404 | Nguyễn Văn Bình | VP-HC | Nam | 01/03/2022 | 01/06/2022 | VP · Chính thức · thâm niên ≥ 2 năm |
| EE25001501 | Trần Minh Cường | VP-IT | Nam | 01/10/2025 | 01/01/2026 | VP · Chính thức · thâm niên < 2 năm |
| EE26000101 | Lê Hoàng Duy | VP-IT | Nam | 01/09/2026 | 01/12/2026 | VP · Thử việc |
| EE24001405 | Phạm Thị Hồng | VP-HC | Nữ | 01/08/2021 | 01/11/2021 | VP · Chính thức |
| EE26000102 | Vũ Thị Lan | VP-HC | Nữ | 15/08/2026 | 15/11/2026 | VP · Thử việc |
| EE25002002 | Bùi Thanh Long | CT-A | Nam | 01/12/2025 | 01/03/2026 | Site · Chính thức · < 2 năm |
| EE26002004 | Ngô Văn Phúc | CT-B | Nam | 05/09/2026 | 05/12/2026 | Site · Thử việc |
| EE24002003 | Hoàng Thị Mai | CT-A | Nữ | 01/02/2023 | 01/05/2023 | Site · Chính thức |
| EE26002005 | Đặng Thị Ngọc | CT-B | Nữ | 10/09/2026 | 10/12/2026 | Site · Thử việc |
| EE26003001 | Phan Văn Tân | CT-A | Nam | 65 ngày trước | 5 ngày trước | Vừa lên chính thức. Thử việc **đã nhận 2 thun + 1 sơ mi + sổ tay** → chỉ còn 2 sơ mi (cả năm 5 áo) |
| EE26003002 | Đinh Thị Thu | VP-HC | Nữ | 80 ngày trước | 20 ngày trước | Vừa lên chính thức. Thử việc **đã nhận 1 thun + sổ tay + VPP** → đã đủ, không vào danh sách cấp tiếp |
| 1000123 | Lý Thị Kim Chi | VP-IT | Nữ | 10/01/2022 | 10/04/2022 | Pháp nhân Unicons — dùng chung định mức |
| EE03000001 | Trịnh Văn Sơn | VP-HC | Nam | 01/04/2005 | *(trống)* | Không có ngày chính thức → mặc định Chính thức |
| EE24009999 | Cao Bảo Khánh | VP-IT | *(trống)* | 01/06/2023 | 01/09/2023 | Thiếu giới tính → engine phải CHẶN |
| EE24008888 | Mai Tuấn Kiệt | *(org không tồn tại)* | Nam | 01/07/2023 | 01/10/2023 | Không suy ra Khối → engine CHẶN |
| EE22007777 | Trương Văn Nghỉ | CT-A | Nam | 01/02/2022 | 01/05/2022 | Đã nghỉ việc → ẩn, trừ khi bật `includeInactive` |

> Lịch sử nhận áo thử việc (Tân, Thu, đợt tuyển) là các yêu cầu đã đóng, ghi chú "Áo thử việc (dữ liệu test)", mã dạng `DP-YYMMDD-XXXX` (DP = Đồng Phục) với XXXX = 4 số cuối mã NV (vd `DP-260726-3001` của Tân).
> Chạy lại seed sẽ tạo lại các yêu cầu này với ngày mới (ngày tính tương đối theo hôm nay).

**Mới onboard — test quy trình người mới** (Công trường A, thư ký `uniform.tk.ct`):

| Mã | Tên | Vào làm | Định mức thử việc |
|---|---|---|---|
| EE26005001 | Trần Văn Khải (Nam) | hôm qua | 2 thun + 1 sơ mi + sổ tay |
| EE26005002 | Nguyễn Thị Hoa (Nữ) | 2 ngày trước | 1 thun + sổ tay |
| EE26005003 | Lê Quang Vinh (Nam) | 3 ngày trước | 2 thun + 1 sơ mi + sổ tay |
| EE26005004 | Phạm Minh Tuấn (Nam) | 2 ngày trước | **chưa gán đơn vị** ⇒ không thư ký nào thấy, không có thông báo |
| EE26005010 | Nguyễn Thị Mai Anh (Nữ) | 12/10/2026 | 1 thun nữ + sổ tay — tạo 13/10/2026 để test HC **cấp thay Thun nam** khi hết size nữ |

Trang Yêu cầu đồng phục (tab Tất cả, chỉ thư ký) có **hai thông báo**:
- **"Nhân viên mới vào làm"** (xanh lá) — mốc **ngày onboard**, đang thử việc, còn đồ thử việc chưa nhận → "Tạo yêu cầu cấp đồ thử việc".
- **"Vừa lên chính thức"** (xanh dương) — mốc **ngày chính thức** trên Workday → cấp bù phần còn thiếu.

Chỉ hiện người **đã được gán đơn vị** (công trường / phòng ban) thuộc **phạm vi của thư ký**. Email tuần (thứ Hai) gửi cả hai phần. Khi người mới lên chính thức (onboard + 60 ngày), họ tự chuyển sang thông báo cấp tiếp.

**Đợt tuyển — test cấp tiếp khi đông người** (Công trường A, thư ký `uniform.tk.ct`):

| Mã | Ca kiểm |
|---|---|
| EE26004001 → EE26004012 | 12 người vừa lên chính thức 1–9 ngày trước, **tất cả đã nhận đồ thử việc** (size khác nhau) ⇒ chỉ còn cấp bù phần thiếu, size gợi ý sẵn theo lần nhận thử việc |

Cách test: đăng nhập `uniform.tk.ct` → Yêu cầu đồng phục → panel "13 nhân viên vừa lên chính thức" → **Tạo yêu cầu cho tất cả** → bảng "Cấp tiếp hàng loạt" → **Thêm N người vào danh sách** → **Gửi cho HC**.
Trường hợp "lên chính thức mà chưa nhận gì" (bị sót đợt thử việc): hệ thống cấp một lần đủ định mức cả năm (BR-22, đã gồm phần thử việc) và thẻ ghi rõ "Chưa nhận đợt thử việc". Dữ liệu test hiện không có ca này.
Người đã có yêu cầu đang chờ sẽ biến khỏi panel; muốn test lại thì huỷ yêu cầu đó hoặc chạy lại seed rồi huỷ yêu cầu cũ.

**Nhân sự thuê ngoài (Mắt Bão)** — tính theo thời gian làm việc (Công văn 2472/2024):

| Mã | Tên | Làm được | Ca kiểm |
|---|---|---|---|
| MB-001 | Nguyễn Văn Bão (Nam) | 2 tháng | Qua mốc 1 tháng, chưa tới mốc 3 tháng |
| MB-002 | Trần Thị Bão (Nữ) | 5 tháng | Đạt tổng định mức |
| MB-003 | Lê Văn Mới (Nam) | 10 ngày | Chưa phát sinh định mức (khác "định mức = 0") |

## 4. Chính sách áp dụng — lưu ý khi test

| Mã | Tên | Hiệu lực |
|---|---|---|
| `UNIFORM_LEGACY` | Chính sách cũ | 18/12/2020 → 30/06/2025 |
| `UNIFORM_2025` | Chính sách mới | từ 01/07/2025 |

- Chiến lược đang chạy: `UNIFORM_POLICY_STRATEGY=BY_FISCAL_YEAR` (`packages/api/.env`).
- Nghĩa là chính sách được chọn **theo năm tài chính**, không theo ngày onboard:
  - FY2025 (đến 30/06/2025) → chính sách **cũ**
  - FY2026 trở đi → chính sách **mới**, kể cả người onboard trước 01/07/2025
- Quyết định này theo HC họp 21/09/2026 (OQ-31, xem `08-hc-decisions.md`) và được xác nhận lại ngày 23/09/2026.
- Nếu sau này HC muốn "onboard trước 01/07/2025 thì áp chính sách cũ **vĩnh viễn**": chỉ cần đổi biến môi trường thành `BY_HIRE_DATE` rồi khởi động lại API, không phải sửa code. Nhớ là với chế độ này, người không có ngày vào làm sẽ bị chặn.

> **05/10/2026:** đã GỠ vai trò + phạm vi của các tài khoản thử `uniform.manager`, `uniform.tk.ct`, `uniform.tk.dept`, `uniform.tk.noscope`, `uniform.tk.vp` (tài khoản đăng nhập vẫn còn, chỉ không còn quyền đồng phục). Thư ký nay là người thật — Project Administrator trên Workday được tự gán (trang Phân quyền › "Thư ký theo Workday"). **Còn giữ `uniform.hc`** vì đang là tài khoản HC duy nhất — gỡ sau khi gán vai trò HC cho tài khoản thật. Đã xoá 10 nhân viên thử của tenant Workday (`Test001`…`Test010`, "Lê Thành Một"…); `db:sync-workday-employees` bỏ qua mã `Test…`.
