# Kế hoạch Triển khai: Quản lý Văn phòng phẩm (Stationery Management)

## 1. Mục tiêu & Tổng quan Tính năng

Xây dựng phân hệ **Quản lý Văn phòng phẩm (Stationery Management)** trên hệ thống EMS giúp nhân viên đăng ký văn phòng phẩm nhanh chóng, tự động tính toán chi phí, gửi phê duyệt đến quản lý trực tiếp (Direct Supervisor), đồng thời cung cấp công cụ quản trị danh mục VPP toàn diện (bật/tắt trạng thái khả dụng, thêm/sửa, nhập/xuất Excel & CSV).

---

## 2. Cấu trúc Dữ liệu & Nguồn Data (`0. Data Vật liệu Văn phòng`)

### 2.1. Nguồn dữ liệu ban đầu
- File dữ liệu gốc: [`docs/SM_Warehouse_New.csv`](../docs/SM_Warehouse_New.csv) (gồm các cột: `Title`, `Name`, `Unit`, `Unit_Price`, `SpecificationAndOrigin`, `TotalAvailable`, `Status`, `ID`, `Hidden`, `Item_Type`, `Created By`).
- Script seed: `packages/api/prisma/seed-stationery.ts` đọc dữ liệu từ `docs/SM_Warehouse_New.csv`, chuẩn hóa đơn giá VNĐ (ví dụ `"30.000"` $\rightarrow$ `30000`) và nạp vào bảng `stationery_items`.

### 2.2. Mô hình Cơ sở dữ liệu (Prisma Schema)
1. **`StationeryItem` (`stationery_items`)**:
   - `id`, `code` (Mã VPP từ cột `ID`), `name` (Tên VPP), `category` (Danh mục từ cột `Title`), `unit` (Đơn vị tính), `unitPrice` (Đơn giá), `specOrigin` (Quy cách & Xuất xứ), `totalAvailable` (Tồn kho), `isAvailable` (Boolean - hiển thị dạng thanh bật/tắt), `status` (`Available` / `Unavailable`), `itemType` (`VPP` / `NYP`), `hidden`.
2. **`StationeryRequest` (`stationery_requests`)**:
   - `id`, `requestCode` (Mã phiếu tự động: `VPP-YYYYMMDD-XXXX`), `requesterId`.
   - Snapshot thông tin người yêu cầu: `userName`, `userEmail`, `department` (Org), `jobTitle` (Title), `mobilePhone`, `directSupervisorId`, `directSupervisorName`, `directSupervisorEmail`.
   - Thông tin vị trí: `area` (`Miền Nam` | `Miền Bắc`), `address` (optional), `floor` (optional).
   - Nội dung & Chi phí: `purpose`, `attachments` (JSON array `{ name, url, size }`), `totalAmount` (tổng tiền tự động tính).
   - Trạng thái & Phê duyệt: `status` (`PENDING_APPROVAL` = Đang xử lý, `APPROVED` = Đã duyệt, `REJECTED` = Từ chối, `CANCELLED` = Đã hủy), `approverId`, `approverName`, `approvedAt`, `rejectedAt`, `rejectReason`.
3. **`StationeryRequestItem` (`stationery_request_items`)**:
   - `id`, `requestId`, `itemId`, `itemName`, `itemCode`, `category`, `unit`, `unitPrice`, `quantity`, `totalPrice`.

---

## 3. Thiết kế Giao diện & Luồng Nghiệp vụ

### 3.1. Trang chính Quản lý Văn phòng phẩm (`/stationery`)
```
┌────────────────────────────────────────────────────────────────────────────────────────────────────────┐
│  Quản lý Văn phòng phẩm                           [Cần duyệt (n)] [Quản lý kho VPP] [+ Tạo yêu cầu mới]│
├──────────────────────────────────────────┬─────────────────────────────────────────────────────────────┤
│  DANH SÁCH YÊU CỦA BẢN THÂN              │  CHI TIẾT YÊU CẦU (REQUEST DETAIL)                          │
│  [Của tôi] [Cần tôi duyệt] [Tất cả]      │  Mã: VPP-20261109-0001          [Trạng thái: Đang xử lý]    │
│  [🔍 Tìm kiếm...] [Lọc trạng thái ▾]     │  ─────────────────────────────────────────────────────────  │
│  ──────────────────────────────────────  │  📦 DANH SÁCH VẬT PHẨM YÊU CẦU (FOCUS ITEM LIST)            │
│  ● VPP-20261109-0001      [Đang xử lý]   │  # | Tên vật phẩm      | ĐVT  | SL | Đơn giá  | Thành tiền │
│    Mục đích: Cấp VPP tháng 11            │  1 | Bấm kim 10 DoubleA| Cái  |  2 | 30.000đ  |   60.000đ  │
│    Miền Nam · 3 vật phẩm · 125.000 đ     │  2 | Giấy Note 3x3     | Xấp  |  5 |  7.000đ  |   35.000đ  │
│  ──────────────────────────────────────  │  ─────────────────────────────────────────────────────────  │
│  ○ VPP-20261105-0002        [Đã duyệt]   │  TỔNG CỘNG:                                      95.000 đ   │
│    Mục đích: Bổ sung hồ sơ dự án         │  ─────────────────────────────────────────────────────────  │
│    Miền Bắc · 5 vật phẩm · 340.000 đ     │  👤 Thông tin người yêu cầu & Vị trí nhận & Phê duyệt       │
│                                          │  [✓ Phê duyệt]  [✕ Từ chối] (Hiển thị cho Approver)         │
└──────────────────────────────────────────┴─────────────────────────────────────────────────────────────┘
```
- **Trên cùng (Header/TopBar)**: Có nút **"+ Tạo yêu cầu mới"** nổi bật, kèm ô tạo nhanh ở đầu trang và nút chuyển sang **Quản lý danh mục VPP (`/stationery/items`)**.
- **Bố cục Split-View**:
  - Bên trái: Danh sách các yêu cầu của bản thân (hoặc tab "Cần tôi duyệt" đối với cấp quản lý).
  - Bên phải (Kế bên): Khi nhấn vào bất kỳ yêu cầu nào ở danh sách bên trái, khung **Request Detail** hiển thị ngay kế bên, **đặt trọng tâm (focus) vào bảng Danh sách vật phẩm (Item List)** ở vị trí đầu tiên và nổi bật nhất, tiếp theo là quy trình trạng thái, thông tin người yêu cầu, vị trí nhận, đính kèm và thao tác phê duyệt.

### 3.2. Biểu mẫu Tạo Yêu cầu VPP (`Request Form` & `Confirmation Modal`)
1. **Phần 1 — Thông tin người yêu cầu (Tự động fetch từ `/api/stationery/me`)**:
   - **User Name**: Họ và tên người đăng nhập.
   - **Org (Phòng ban / Đơn vị)**: Tự động lấy từ hồ sơ nhân sự Workday (`AssetEmployee.department`) hoặc `User.department`.
   - **Title (Chức danh)**: Tự động lấy từ `AssetEmployee.jobTitle`.
   - **Direct Supervisor (Quản lý trực tiếp)**: Tự động tra cứu cấp quản lý trực tiếp từ chuỗi `resolveRequesterEmployeeChain` / `resolveManagerOrSupervisorChain`.
   - **Mobile Phone (Số điện thoại)**: Tự động điền từ `AssetEmployee.mobilePhone` (cho phép nhập bổ sung nếu hồ sơ chưa có).
2. **Phần 2 — Thông tin vị trí & Nội dung yêu cầu**:
   - **Area (Khu vực)**: Chọn **Miền Nam** hoặc **Miền Bắc** (bắt buộc).
   - **Địa chỉ (Address)**: Không bắt buộc (optional).
   - **Tầng (Floor)**: Không bắt buộc (optional).
   - **Mục đích (Purpose)**: Nhập lý do / mục đích sử dụng VPP (bắt buộc).
   - **Đính kèm (Attachment)**: Tải tệp đính kèm không bắt buộc (optional, qua `/api/upload`).
3. **Phần 3 — Lựa chọn Vật phẩm VPP & Tự động tính Tổng tiền**:
   - Bên trái: Danh sách vật phẩm VPP khả dụng (`isAvailable = true`), hỗ trợ tìm kiếm theo tên/mã và lọc theo danh mục (`Title`).
   - Khi nhấn vào một vật phẩm VPP trong danh sách: Vật phẩm lập tức được **thêm vào danh sách đã chọn của mình** (nếu đã có thì tăng số lượng thêm 1), và **tiền tự động cộng dồn vào Tổng tiền (`Total Amount`)**.
   - Bên phải: Danh sách VPP đã chọn của người dùng, cho phép tăng/giảm số lượng, nhập trực tiếp số lượng hoặc xóa vật phẩm; hiển thị thành tiền từng món và **Tổng tiền** nổi bật.
4. **Phần 4 — Khung Xác nhận (Confirmation Modal) khi nhấn Submit**:
   - Khi nhấn nút **"Tiếp tục / Gửi yêu cầu"**, hiển thị khung xác nhận gồm các thông tin quan trọng ngắn gọn:
     - Người yêu cầu, Phòng ban, Chức danh, Số điện thoại.
     - Người phê duyệt (Direct Supervisor).
     - Khu vực (`Miền Nam` / `Miền Bắc`), Địa chỉ, Tầng.
     - Mục đích sử dụng & Tệp đính kèm (nếu có).
     - Danh sách tóm tắt các VPP đã chọn (Tên, SL, Đơn giá, Thành tiền) và **Tổng tiền thanh toán**.
   - Nhấn **"Xác nhận gửi"** để hoàn tất.

### 3.3. Luồng Trạng thái & Phê duyệt (`3. Approval Flow`)
- Sau khi Submit thành công:
  - Yêu cầu mang trạng thái **Đang xử lý (`PENDING_APPROVAL`)**.
  - Hệ thống gán `approverId` cho **Direct Supervisor** của người yêu cầu và gửi thông báo (`Notification`) đến người duyệt.
- Khi người phê duyệt (Approver / Direct Supervisor hoặc Admin) nhấn **Phê duyệt (`Approve`)**:
  - Yêu cầu chuyển sang trạng thái **Đã duyệt (`APPROVED`)**, ghi nhận thời điểm `approvedAt` và gửi thông báo cho người tạo.
- Nếu người phê duyệt nhấn **Từ chối (`Reject`)**:
  - Yêu cầu chuyển sang trạng thái **Từ chối (`REJECTED`)**, lưu lý do từ chối và thông báo cho người tạo.

### 3.4. Trang Quản lý Danh mục VPP (`/stationery/items`)
- Hiển thị bảng danh sách toàn bộ vật phẩm VPP với bộ lọc: Tìm kiếm theo tên/mã/quy cách, lọc theo Danh mục (`Category`), lọc theo trạng thái (`Tất cả`, `Available`, `Unavailable`).
- **Thanh bật/tắt Available (`Toggle Switch`)**:
  - Riêng cột **Available** hiển thị dạng **thanh gạt bật/tắt (Switch)** trực tiếp trên bảng. Khi nhấn gạt sẽ gọi API cập nhật ngay trạng thái `isAvailable` (`true` $\leftrightarrow$ `false`) mà không cần mở form sửa.
- **Thêm mới (Add New) & Chỉnh sửa (Edit)**:
  - Mở Modal cho phép thêm vật phẩm VPP mới hoặc chỉnh sửa thông tin vật phẩm hiện có (Mã VPP, Tên VPP, Danh mục, Đơn vị tính, Đơn giá VNĐ, Quy cách/Xuất xứ, Số lượng tồn, Trạng thái Available).
- **Import & Export Dữ liệu (Excel `.xlsx` và CSV `.csv`)**:
  - **Export**: Cho phép tải xuống toàn bộ danh mục VPP dưới định dạng **Excel (`.xlsx`)** hoặc **CSV (`.csv`)**.
  - **Import**: Cho phép tải lên file **Excel (`.xlsx`)** hoặc **CSV (`.csv`)** để thêm mới / cập nhật hàng loạt vật phẩm VPP.

---

## 4. Các Hạng mục Kỹ thuật Triển khai

1. **Backend & Database (`packages/api`)**:
   - Kiểm tra và đồng bộ Prisma Schema (`StationeryItem`, `StationeryRequest`, `StationeryRequestItem`) và nạp dữ liệu từ `docs/SM_Warehouse_New.csv`.
   - Hoàn thiện `packages/api/src/services/stationery.service.ts` và `packages/api/src/routes/stationery.ts`:
     - Sửa truy vấn phòng ban `department.displayName` và kết nối `resolveManagerOrSupervisorChain` để luôn lấy đúng Direct Supervisor có tài khoản duyệt.
     - Hỗ trợ đầy đủ các API: `/api/stationery/me`, `/api/stationery/items` (CRUD, toggle-available, import, export csv/xlsx), `/api/stationery/requests` (list, detail, create, approve, reject).
2. **API Proxy & Middleware (`packages/web`)**:
   - Cập nhật `packages/web/src/lib/api-proxy-policy.ts`: Cho phép route `stationery` trong `getAllowedProxyMethods` và cho phép header `content-disposition` trong `RESPONSE_HEADER_ALLOWLIST` để tải file Export Excel/CSV.
   - Tạo route handler chuyên biệt cho import file multipart `/api/stationery/items/import` (hoặc hỗ trợ qua proxy) để đảm bảo upload file `.xlsx`/`.csv` không bị lỗi boundary.
   - Cập nhật `packages/web/src/middleware.ts`, `packages/web/src/components/layout/Sidebar.tsx`, và `packages/web/src/lib/i18n/translations.ts` để thêm menu **Văn phòng phẩm (`/stationery`)**.
3. **Frontend Pages (`packages/web/src/app/(portal)/stationery`)**:
   - Trang chính `/stationery/page.tsx`: Giao diện Split-View (danh sách request bên trái + chi tiết request bên phải focus vào Item List + ô tạo request mới trên cùng + Modal Request Form + Modal Xác nhận Submit).
   - Trang Quản lý VPP `/stationery/items/page.tsx`: Bảng quản lý VPP với thanh bật/tắt Available, Modal Add/Edit VPP, và bộ công cụ Import/Export Excel & CSV.
