# Hướng dẫn sử dụng IT Service Portal

> **Phiên bản:** 1.0 · **Cập nhật:** 2026-06-30  
> Portal hỗ trợ 3 nhóm người dùng: **`USER`** (Nhân viên), **`AGENT`** (IT Staff), **`ADMIN`** (Quản trị viên)

**Ký hiệu vai trò dùng xuyên suốt tài liệu:**

| Ký hiệu | Vai trò | Mô tả |
|---|---|---|
| 🟢 `USER` | Nhân viên | Tạo yêu cầu, theo dõi trạng thái, duyệt nếu là quản lý |
| 🔵 `AGENT` | IT Staff | Xử lý yêu cầu, quản lý change/problem/asset |
| 🔴 `ADMIN` | Quản trị viên | Toàn quyền hệ thống + cấu hình |

---

## Mục lục

1. [Vai trò và quyền hạn](#1-vai-trò-và-quyền-hạn)
2. [Tạo yêu cầu IT (Request)](#2-tạo-yêu-cầu-it-request)
3. [Luồng phê duyệt yêu cầu](#3-luồng-phê-duyệt-yêu-cầu)
4. [Xử lý yêu cầu (IT Staff)](#4-xử-lý-yêu-cầu-it-staff)
5. [Quản lý thay đổi (Change Management)](#5-quản-lý-thay-đổi-change-management)
6. [Quản lý sự cố (Problem Management)](#6-quản-lý-sự-cố-problem-management)
7. [Quản lý tài sản (Asset / CMDB)](#7-quản-lý-tài-sản-asset--cmdb)
8. [Quản lý tài liệu (Document)](#8-quản-lý-tài-liệu-document)
9. [Cơ sở tri thức (Knowledge Base)](#9-cơ-sở-tri-thức-knowledge-base)
10. [Quy trình nhân sự (Journeys)](#10-quy-trình-nhân-sự-journeys)
11. [Tự động hóa (Automation Rules)](#11-tự-động-hóa-automation-rules)
12. [Thông báo (Notifications)](#12-thông-báo-notifications)
13. [SLA và giờ làm việc](#13-sla-và-giờ-làm-việc)
14. [Báo cáo và thống kê](#14-báo-cáo-và-thống-kê)
15. [Cài đặt tài khoản](#15-cài-đặt-tài-khoản)
16. [Quản trị hệ thống (Admin)](#16-quản-trị-hệ-thống-admin)

---

## 1. Vai trò và quyền hạn

| Tính năng | 🟢 USER | 🔵 AGENT | 🔴 ADMIN |
|---|:---:|:---:|:---:|
| Tạo yêu cầu IT | ✅ | ✅ | ✅ |
| Xem yêu cầu của mình | ✅ | ✅ | ✅ |
| Xem toàn bộ hàng đợi IT | ❌ | ✅ *(theo phòng ban)* | ✅ |
| Nhận / Xử lý yêu cầu | ❌ | ✅ | ✅ |
| Gán yêu cầu cho người khác | ❌ | ❌ *(chỉ gán cho mình)* | ✅ |
| Tạm dừng / Tiếp tục yêu cầu | ❌ | ✅ | ✅ |
| Đóng yêu cầu | ❌ | ✅ | ✅ |
| Duyệt yêu cầu *(nếu là quản lý trực tiếp)* | ✅ | ✅ | ✅ |
| Xem comment nội bộ | ❌ | ✅ | ✅ |
| Viết comment nội bộ | ❌ | ✅ | ✅ |
| Theo dõi (Watch) yêu cầu | ❌ | ✅ | ✅ |
| Bulk assign / bulk close | ❌ | ✅ | ✅ |
| Tạo / Quản lý Change Request | ❌ | ✅ | ✅ |
| Tham gia CAB Review | ❌ | ✅ *(nếu được chỉ định)* | ✅ |
| Tạo / Xem / Cập nhật Problem | ❌ | ✅ | ✅ |
| Quản lý tài sản (CMDB) | ❌ | ✅ | ✅ |
| Yêu cầu tài liệu | ✅ | ✅ | ✅ |
| Duyệt tài liệu *(nếu là quản lý)* | ✅ | ✅ | ✅ |
| Đọc Knowledge Base | ✅ *(public)* | ✅ | ✅ |
| Viết / Đăng bài KB | ❌ | ✅ *(draft → publish)* | ✅ |
| Xem / Hoàn thành bước Journey | ❌ | ✅ | ✅ |
| Tạo Journey | ❌ | ❌ | ✅ |
| Cấu hình Automation Rules | ❌ | ❌ | ✅ |
| Quản lý Service Catalog | ❌ | ❌ | ✅ |
| Quản lý người dùng, phòng ban | ❌ | ❌ | ✅ |
| Xem báo cáo hiệu suất | ❌ | ❌ | ✅ |
| Cấu hình lịch báo cáo | ❌ | ❌ | ✅ |
| Quản lý ngày lễ / SLA policy | ❌ | ❌ | ✅ |

> **Lưu ý:** AGENT chỉ thấy yêu cầu thuộc **phòng ban của mình**; ADMIN thấy tất cả phòng ban.  
> **Quản lý trực tiếp** (user có `managerId`) có thể phê duyệt yêu cầu/tài liệu dù role là USER.

---

## 2. Tạo yêu cầu IT (Request)

> 👤 **Ai thực hiện:** 🟢 USER · 🔵 AGENT · 🔴 ADMIN · *(hoặc không cần đăng nhập)*

### Cách tạo (đã đăng nhập)

1. Nhấn nút **"+ Tạo yêu cầu"** ở bất kỳ đâu trong portal.
2. Chọn **loại dịch vụ** từ Service Catalog. Không có mục phù hợp → chọn **"Khác"**.
3. Điền form:
   - **Tiêu đề** *(bắt buộc)*
   - **Mô tả** chi tiết *(bắt buộc)*
   - **Độ ưu tiên**: LOW / MEDIUM / HIGH / CRITICAL
   - Các trường động theo loại dịch vụ *(nếu có)*
   - File đính kèm: ảnh, PDF, Office — tối đa 20 MB/file
4. Nhấn **Gửi**.

### Tạo không cần đăng nhập (trang công khai)

> 👤 **Ai thực hiện:** Bất kỳ ai — không cần tài khoản

1. Vào trang chủ portal (`/`).
2. Tab **"Tạo yêu cầu"**: nhập Email + Tiêu đề + Mô tả + Độ ưu tiên → Gửi.
3. Tab **"Yêu cầu của tôi"**: nhập email để tra cứu lịch sử.

### Trạng thái yêu cầu và ai chuyển trạng thái

```
PENDING_APPROVAL ──► OPEN ──► IN_PROGRESS ──► ON_HOLD
        │                                         │
        │                                         ▼
        └──► REJECTED           IN_PROGRESS ◄────┘
                                    │
                                    ▼
                               RESOLVED ──► CLOSED
```

| Trạng thái | Ý nghĩa | Ai chuyển sang trạng thái này |
|---|---|---|
| `PENDING_APPROVAL` | Chờ quản lý phê duyệt | Hệ thống tự động (khi dịch vụ yêu cầu duyệt) |
| `OPEN` | Chờ IT Staff nhận | 🟢 Quản lý khi duyệt / Hệ thống khi không cần duyệt |
| `IN_PROGRESS` | Đang xử lý | 🔵 AGENT · 🔴 ADMIN (Claim) |
| `ON_HOLD` | Tạm dừng chờ thêm thông tin; SLA dừng | 🔵 AGENT · 🔴 ADMIN |
| `RESOLVED` | Đã xử lý xong | 🔵 AGENT · 🔴 ADMIN |
| `CLOSED` | Đóng hồ sơ | 🔵 AGENT · 🔴 ADMIN |
| `REJECTED` | Bị từ chối | 🟢 Quản lý (từ chối duyệt) · 🔵 AGENT · 🔴 ADMIN |

---

## 3. Luồng phê duyệt yêu cầu

> 👤 **Ai phê duyệt:** 🟢 Quản lý trực tiếp của người tạo yêu cầu (bất kể role)

Một số dịch vụ trong Service Catalog có `requiresApproval = true` — yêu cầu phải qua tay quản lý trước khi IT xử lý.

### Luồng chi tiết

```
🟢 Nhân viên tạo yêu cầu
        │
        ▼
Hệ thống kiểm tra: dịch vụ có yêu cầu phê duyệt?
        │
    Có ─┤─ Không ──► Yêu cầu → OPEN ngay
        ▼
Hệ thống kiểm tra: nhân viên có quản lý trực tiếp?
        │
    Có ─┤─ Không ──► Yêu cầu → OPEN ngay (fallback)
        ▼
Tạo ApprovalRequest · Yêu cầu → PENDING_APPROVAL
Gửi thông báo cho 🟢 Quản lý (email/Teams)
        │
        ▼
🟢 Quản lý vào /approvals/pending
        ├── Nhấn "Phê duyệt" ──► OPEN · 🔵 AGENT nhận thông báo
        └── Nhấn "Từ chối" + lý do ──► REJECTED · 🟢 Nhân viên nhận thông báo
```

### Hướng dẫn quản lý phê duyệt

> 👤 **Ai thực hiện:** 🟢 Quản lý trực tiếp (USER có `managerId` trỏ đến mình) · 🔴 ADMIN

1. Nhận email/Teams thông báo có yêu cầu chờ duyệt.
2. Đăng nhập → menu **"Phê duyệt"** → tab **"Chờ duyệt"**.
3. Xem chi tiết → nhập nhận xét *(tuỳ chọn)* → **"Phê duyệt"** hoặc **"Từ chối"**.
4. Người tạo yêu cầu nhận thông báo kết quả ngay.

---

## 4. Xử lý yêu cầu (IT Staff)

> 👤 **Ai thực hiện:** 🔵 AGENT · 🔴 ADMIN

### Nhận yêu cầu (Claim)

1. Vào **IT Queue** (`/it/queue`).
2. Lọc theo tab:
   - **Tất cả** — toàn bộ yêu cầu trong phòng ban *(🔵 AGENT: chỉ phòng ban mình · 🔴 ADMIN: tất cả)*
   - **Của tôi** — yêu cầu đã gán cho bản thân
   - **Chưa gắn** — chưa có ai nhận
   - **Vượt SLA** — quá hạn xử lý *(màu đỏ)*
3. Click vào yêu cầu → **"Nhận"** → trạng thái chuyển `IN_PROGRESS`, gắn tên mình làm người xử lý.

> **Lưu ý phân quyền gán:**
> - 🔵 AGENT chỉ có thể **tự gán cho mình** (Claim).  
> - 🔴 ADMIN có thể **gán cho bất kỳ agent nào** (kể cả bulk assign nhiều ticket cùng lúc).

### Tạm dừng yêu cầu (ON_HOLD)

> 👤 **Ai thực hiện:** 🔵 AGENT *(đang xử lý)* · 🔴 ADMIN

1. Chi tiết yêu cầu → **"Tạm dừng"**.
2. SLA tự động dừng đếm giờ.
3. Khi có đủ thông tin → **"Tiếp tục"** → SLA tiếp tục, deadline gia hạn thêm thời gian đã tạm dừng.

### Hoàn thành yêu cầu

> 👤 **Ai thực hiện:** 🔵 AGENT *(được gán)* · 🔴 ADMIN

1. Xử lý xong → **"Hoàn thành"**.
2. Nhập ghi chú xử lý *(khuyến nghị)*.
3. Trạng thái → `RESOLVED`; 🟢 Nhân viên tạo yêu cầu nhận email/Teams xác nhận.
4. Sau RESOLVED → có thể đóng (`CLOSED`).

### Comment

> 👤 **Comment công khai:** 🟢 USER · 🔵 AGENT · 🔴 ADMIN  
> 👤 **Comment nội bộ:** 🔵 AGENT · 🔴 ADMIN *(USER không thấy)*

- **Công khai** — nền trắng, 🟢 người tạo yêu cầu đọc được.
- **Nội bộ** — nền vàng nhạt + nhãn "Nội bộ", chỉ AGENT/ADMIN thấy; dùng để trao đổi kỹ thuật nội bộ.

### Theo dõi yêu cầu (Watch)

> 👤 **Ai thực hiện:** 🔵 AGENT · 🔴 ADMIN

- Chi tiết yêu cầu → **"Theo dõi"** → nhận thông báo mọi cập nhật dù không phải người xử lý.
- Nhấn lại để **Ngừng theo dõi**.

---

## 5. Quản lý thay đổi (Change Management)

> 👤 **Tạo và quản lý:** 🔵 AGENT · 🔴 ADMIN  
> 👤 **CAB Review:** 🔵 AGENT / 🔴 ADMIN *(chỉ khi được chỉ định làm reviewer)*

### Trạng thái Change Request và ai chuyển

```
DRAFT ──► RFC ──► PENDING_CAB ──► APPROVED ──► IN_PROGRESS ──► DONE
  │         │           │               │
  └─REJECTED└─REJECTED  └─REJECTED      └─REJECTED
```

| Trạng thái | Ý nghĩa | Ai chuyển sang |
|---|---|---|
| `DRAFT` | Bản nháp | 🔵 AGENT · 🔴 ADMIN (tạo mới) |
| `RFC` | Gửi xem xét | 🔵 AGENT *(người tạo)* · 🔴 ADMIN |
| `PENDING_CAB` | Chờ CAB Review | 🔵 AGENT *(người tạo)* · 🔴 ADMIN |
| `APPROVED` | CAB đã duyệt | Hệ thống tự động khi tất cả reviewer APPROVED |
| `IN_PROGRESS` | Đang triển khai | 🔵 AGENT *(người tạo/assignee)* · 🔴 ADMIN |
| `DONE` | Hoàn thành | 🔵 AGENT *(người tạo/assignee)* · 🔴 ADMIN |
| `REJECTED` | Bị từ chối | Hệ thống (khi có reviewer từ chối) · 🔴 ADMIN |

### Tạo Change Request

> 👤 **Ai thực hiện:** 🔵 AGENT · 🔴 ADMIN

1. **Change Management** → **"+ Tạo Change Request"**.
2. Điền:
   - Tiêu đề và Mô tả chi tiết
   - **Mức rủi ro**: LOW / MEDIUM / HIGH / CRITICAL
   - **Tác động** và **Kế hoạch rollback**
   - **Thời gian thay đổi**: từ → đến
   - *(Tùy chọn)* **Thành viên CAB** — chọn reviewer sẽ duyệt change này *(🔵 AGENT hoặc 🔴 ADMIN)*
3. Nhấn **"Tạo"** → Change ở trạng thái `DRAFT`.

### Chuyển trạng thái

> 👤 **Ai thực hiện:** 🔵 AGENT *(người tạo hoặc assignee)* · 🔴 ADMIN

- `DRAFT` → `RFC`: change đã đủ thông tin, sẵn sàng xem xét.
- `RFC` → `PENDING_CAB`: gửi cho CAB Review.
  - Nếu **không có CAB reviewer** nào: hệ thống tự bỏ qua bước CAB → chuyển thẳng `APPROVED`.

### Quy trình CAB Review

> 👤 **Ai phê duyệt:** 🔵 AGENT / 🔴 ADMIN được chỉ định làm CAB reviewer

```
Change → PENDING_CAB
        │
        ▼
Hệ thống gửi thông báo cho từng 🔵/🔴 CAB reviewer
        │
        ▼
Reviewer vào Change Management → click vào change
        ├── Xem chi tiết (mô tả, rủi ro, rollback plan)
        ├── Nhập nhận xét (tuỳ chọn)
        └── Nhấn "Phê duyệt" hoặc "Từ chối"
                │
    Có reviewer từ chối ──► Change → REJECTED ngay lập tức
                │
    Tất cả đều duyệt ──► Change → APPROVED tự động
```

**Luật CAB:**
- Mỗi reviewer **chỉ quyết định một lần** — không thể thay đổi sau khi submit.
- **Một phiếu REJECTED = toàn bộ change bị từ chối** ngay, không chờ reviewer còn lại.
- Chỉ khi **tất cả reviewer đều APPROVED** → change mới tiến sang `APPROVED`.

### Liên kết yêu cầu với Change

> 👤 **Ai thực hiện:** 🔵 AGENT *(người tạo/assignee)* · 🔴 ADMIN

Chi tiết Change → **"Liên kết yêu cầu"** → nhập Request ID → dùng để theo dõi tác động của change lên các ticket liên quan.

---

## 6. Quản lý sự cố (Problem Management)

> 👤 **Ai thực hiện:** 🔵 AGENT · 🔴 ADMIN

Dùng để điều tra **nguyên nhân gốc rễ** của nhiều sự cố lặp lại (khác với Request đơn lẻ).

### Trạng thái Problem và ai chuyển

| Trạng thái | Ý nghĩa | Ai chuyển sang |
|---|---|---|
| `OPEN` | Đã phát hiện, chưa điều tra | 🔵 AGENT · 🔴 ADMIN (tạo mới) |
| `UNDER_REVIEW` | Đang điều tra nguyên nhân | 🔵 AGENT *(owner)* · 🔴 ADMIN |
| `KNOWN_ERROR` | Biết lỗi, có workaround tạm thời | 🔵 AGENT *(owner)* · 🔴 ADMIN |
| `RESOLVED` | Đã xử lý hoàn toàn | 🔵 AGENT *(owner)* · 🔴 ADMIN |

### Tạo và quản lý Problem

1. **Problem Management** → **"+ Tạo Problem"**.
2. Điền: Tiêu đề, Mô tả, chỉ định **Owner** *(🔵 AGENT chịu trách nhiệm điều tra)*.
3. Trong quá trình điều tra *(🔵 Owner / 🔴 ADMIN)*:
   - Cập nhật **Nguyên nhân gốc rễ** (Root Cause).
   - Cập nhật **Giải pháp tạm thời** (Workaround).
   - Đánh dấu **Known Error** để team IT thông báo workaround cho người dùng.
4. **Liên kết sự cố**: gắn các Request liên quan vào Problem *(🔵 AGENT · 🔴 ADMIN)*.
5. Khi xử lý xong → chuyển → `RESOLVED`.

---

## 7. Quản lý tài sản (Asset / CMDB)

> 👤 **Ai thực hiện:** 🔵 AGENT · 🔴 ADMIN

### Trạng thái tài sản và ai chuyển

| Trạng thái | Ý nghĩa | Ai chuyển sang |
|---|---|---|
| `IN_STOCK` | Trong kho, chưa cấp phát | 🔵 AGENT · 🔴 ADMIN (thêm mới hoặc thu hồi) |
| `IN_USE` | Đang sử dụng | 🔵 AGENT · 🔴 ADMIN (cấp phát cho nhân viên) |
| `MAINTENANCE` | Đang bảo trì | 🔵 AGENT · 🔴 ADMIN |
| `RETIRED` | Đã ngưng sử dụng | 🔴 ADMIN |
| `DISPOSED` | Đã thanh lý | 🔴 ADMIN |

### Thêm tài sản mới

> 👤 **Ai thực hiện:** 🔵 AGENT · 🔴 ADMIN

1. **Assets** → **"+ Thêm tài sản"** → điền Asset Tag, Loại, Serial Number, Nhà cung cấp, Ngày mua, Chi phí → **Lưu**.

### Cấp phát / Thu hồi

> 👤 **Ai thực hiện:** 🔵 AGENT · 🔴 ADMIN

- **Cấp phát**: sửa tài sản → trường "Gán cho" → chọn nhân viên → trạng thái tự chuyển `IN_USE`.
- **Thu hồi**: xóa "Gán cho" → trạng thái về `IN_STOCK`.
- **Bảo trì**: cập nhật trạng thái → `MAINTENANCE`.

### Liên kết tài sản với yêu cầu

> 👤 **Ai thực hiện:** 🔵 AGENT *(đang xử lý ticket)* · 🔴 ADMIN

Gắn tài sản vào Request để theo dõi lịch sử sửa chữa/sử dụng theo thời gian.

---

## 8. Quản lý tài liệu (Document)

### Trạng thái Document Request và ai chuyển

```
PENDING ──► APPROVED ──► ISSUED ──► EXPIRED (hệ thống tự động)
    │
    └──► REJECTED
```

| Trạng thái | Ai chuyển sang |
|---|---|
| `PENDING` | 🟢 USER · 🔵 AGENT · 🔴 ADMIN (tạo yêu cầu) |
| `APPROVED` | 🟢 Quản lý · 🔵 AGENT *(nếu được gán duyệt)* · 🔴 ADMIN |
| `REJECTED` | 🟢 Quản lý · 🔵 AGENT *(nếu được gán duyệt)* · 🔴 ADMIN |
| `ISSUED` | 🔵 AGENT · 🔴 ADMIN (phát hành tài liệu) |
| `EXPIRED` | Hệ thống tự động khi quá `expiryDate` |

### Yêu cầu tài liệu

> 👤 **Ai thực hiện:** 🟢 USER · 🔵 AGENT · 🔴 ADMIN

1. **Documents** → **"+ Yêu cầu tài liệu"** → chọn mẫu → điền form → Gửi.
2. Trạng thái → `PENDING`; người duyệt nhận thông báo.

### Phê duyệt tài liệu

> 👤 **Ai thực hiện:** 🟢 Quản lý trực tiếp · 🔵 AGENT *(nếu được gán duyệt)* · 🔴 ADMIN

Nhận thông báo → vào portal → xem chi tiết → **Phê duyệt** hoặc **Từ chối** + lý do.

### Quản lý Template tài liệu

> 👤 **Ai thực hiện:** 🔴 ADMIN

**Documents** → tab **"Mẫu tài liệu"** → **"+ Tạo template"** → điền tên, loại, mô tả → thêm các trường form (text, textarea, select, date, checkbox) → Lưu.

---

## 9. Cơ sở tri thức (Knowledge Base)

### Đọc bài viết

> 👤 **Ai thực hiện:** Tất cả — kể cả không đăng nhập (🟢 USER · 🔵 AGENT · 🔴 ADMIN · Khách)

1. Vào **Knowledge Base** (`/knowledge`) → tìm kiếm hoặc duyệt theo phòng ban/chủ đề.
2. Bài **Published** — ai cũng thấy. Bài **Draft** — chỉ 🔵 AGENT · 🔴 ADMIN thấy.

### Viết và đăng bài

> 👤 **Ai thực hiện:** 🔵 AGENT *(draft → publish)* · 🔴 ADMIN *(full control)*

1. Knowledge Base → **"+ Viết bài mới"** → điền Tiêu đề + Nội dung (rich text HTML) + Phòng ban + Tags.
2. **Lưu bản nháp** (Draft — chỉ AGENT/ADMIN thấy) → hoặc **Đăng ngay** (Published — công khai).
3. 🔵 AGENT có thể lưu draft; cần 🔴 ADMIN để publish nếu có workflow review nội bộ.

### Import từ Word/PDF

> 👤 **Ai thực hiện:** 🔵 AGENT · 🔴 ADMIN

**"Import tài liệu"** → upload `.docx` / `.pdf` → hệ thống chuyển sang HTML → tạo bài viết nháp để chỉnh sửa trước khi đăng.

---

## 10. Quy trình nhân sự (Journeys)

### Luồng Journey và ai làm gì

```
🔴 ADMIN tạo Journey (ONBOARDING / OFFBOARDING / TRANSFER)
        │
        ▼
Bước 1 → IN_PROGRESS: 🔵 AGENT phòng ban 1 nhận thông báo
🔵 AGENT hoàn thành bước 1 → nhấn "Hoàn thành bước"
        │
        ▼
Bước 2 tự kích hoạt → 🔵 AGENT phòng ban 2 nhận thông báo
        │
        ▼
... tiếp tục cho đến hết các bước
        │
        ▼
Journey → DONE
```

### Tạo Journey

> 👤 **Ai thực hiện:** 🔴 ADMIN

1. **Journeys** → **"+ Tạo Journey"** → chọn loại: ONBOARDING / OFFBOARDING / TRANSFER.
2. Điền: Tên nhân viên, Email, Phòng ban, Ngày bắt đầu.
3. Thêm các bước theo thứ tự: Tiêu đề bước + **Phòng ban phụ trách** *(mỗi bước thuộc về 1 phòng ban)*.
4. Nhấn **Tạo** → bước đầu tiên tự động khởi động + thông báo gửi đến phòng ban bước 1.

### Hoàn thành bước

> 👤 **Ai thực hiện:** 🔵 AGENT *(thuộc phòng ban của bước đó)* · 🔴 ADMIN

1. Nhận thông báo email/Teams về bước được giao.
2. **Journeys** → tìm journey → xem chi tiết bước → **"Hoàn thành bước"**.
3. Bước tiếp theo tự kích hoạt + thông báo gửi cho phòng ban tiếp theo.

---

## 11. Tự động hóa (Automation Rules)

> 👤 **Ai cấu hình:** 🔴 ADMIN

Cấu hình quy tắc để hệ thống tự động thực hiện hành động khi có sự kiện xảy ra.

### Các loại sự kiện (Trigger)

| Sự kiện | Mô tả |
|---|---|
| `REQUEST_CREATED` | Khi có yêu cầu mới được tạo |
| `STATUS_CHANGED` | Khi trạng thái yêu cầu thay đổi |
| `COMMENT_ADDED` | Khi có comment mới |
| `SLA_BREACHED` | Khi yêu cầu vượt SLA |
| `ASSIGNED` | Khi yêu cầu được gán cho người xử lý |

### Các hành động (Action)

| Hành động | Ý nghĩa |
|---|---|
| `ASSIGN_AGENT` | Tự động gán cho agent cụ thể |
| `SET_PRIORITY` | Thay đổi độ ưu tiên |
| `SET_DEPARTMENT` | Chuyển sang phòng ban khác |
| `ADD_WATCHER` | Thêm người theo dõi |
| `NOTIFY_EMAIL` | Gửi email thông báo |
| `NOTIFY_TEAMS` | Gửi tin nhắn Teams |
| `ADD_TAG` | Gắn tag metadata |

### Tạo Automation Rule

> 👤 **Ai thực hiện:** 🔴 ADMIN

1. **Admin → Automation Rules** → **"+ Tạo quy tắc"**.
2. Đặt tên + chọn **Sự kiện** kích hoạt.
3. Thêm **Điều kiện** (ví dụ: `priority = CRITICAL` AND `departmentId = IT`).
4. Thêm **Hành động**.
5. Đặt **Thứ tự ưu tiên** (số nhỏ chạy trước).
6. Lưu và bật/tắt theo nhu cầu.

**Ví dụ:** Khi yêu cầu CRITICAL được tạo → tự gán cho trưởng nhóm IT + gửi Teams thông báo khẩn.

---

## 12. Thông báo (Notifications)

Hệ thống tự gửi qua **Email** và/hoặc **Microsoft Teams** tùy cài đặt của từng người dùng.

### Ai nhận thông báo gì

| Sự kiện | Người nhận |
|---|---|
| Yêu cầu cần phê duyệt | 🟢 Quản lý trực tiếp |
| Phê duyệt / Từ chối yêu cầu | 🟢 Người tạo yêu cầu |
| Yêu cầu được gán cho tôi | 🔵 AGENT được gán |
| Yêu cầu được xử lý xong | 🟢 Người tạo yêu cầu |
| Trạng thái thay đổi | 🔵 Tất cả người theo dõi (Watchers) |
| Comment mới | 🔵 AGENT đang xử lý + Watchers |
| SLA vượt hạn | 🔵 AGENT xử lý + 🔴 Trưởng phòng (leo thang) |
| Bước Journey được giao | 🔵 AGENT phụ trách phòng ban đó |
| Change cần CAB Review | 🔵/🔴 CAB Reviewer được chỉ định |
| Tài liệu cần phê duyệt | 🟢 Quản lý / người duyệt được gán |

### Theo dõi yêu cầu (Watch)

> 👤 **Ai thực hiện:** 🔵 AGENT · 🔴 ADMIN

Chi tiết yêu cầu → **"Theo dõi"** → nhận mọi thông báo cập nhật dù không phải người xử lý.

---

## 13. SLA và giờ làm việc

### SLA mặc định theo độ ưu tiên

| Độ ưu tiên | Phản hồi | Giải quyết |
|---|---|---|
| CRITICAL | 4 giờ | 8 giờ |
| HIGH | 8 giờ | 24 giờ |
| MEDIUM | 24 giờ | 72 giờ |
| LOW | 72 giờ | 168 giờ (7 ngày) |

> Tính theo **giờ làm việc**: 8:00–17:30, Thứ Hai–Thứ Sáu, không tính ngày lễ.

### Quy tắc SLA

- 🔵 AGENT **tạm dừng SLA** bằng cách chuyển sang `ON_HOLD`.
- Khi resume, deadline tự gia hạn thêm đúng khoảng thời gian đã tạm dừng.
- **SLA breached**: yêu cầu gắn cờ đỏ, gửi thông báo leo thang đến 🔵 AGENT và 🔴 Trưởng phòng.

### Phân cấp SLA (ưu tiên từ cao xuống thấp)

1. **SLA override** cấu hình riêng cho từng loại dịch vụ trong Service Catalog *(🔴 ADMIN)*
2. **SLA policy** cấu hình riêng cho phòng ban *(🔴 ADMIN)*
3. Giá trị **mặc định** theo bảng trên

### Quản lý ngày lễ

> 👤 **Ai thực hiện:** 🔴 ADMIN

**Admin → Holidays** → **"+ Thêm ngày lễ"** → nhập tên, ngày, phòng ban áp dụng (hoặc toàn công ty) → bật **"Lặp lại hàng năm"** cho ngày lễ cố định.

---

## 14. Báo cáo và thống kê

### Dashboard

> 👤 **Ai xem:** 🟢 USER *(yêu cầu của mình)* · 🔵 AGENT *(phòng ban mình)* · 🔴 ADMIN *(tất cả)*

Vào **Dashboard** để xem: số yêu cầu mở / đang xử lý / quá hạn, tỷ lệ SLA đạt, thời gian xử lý trung bình, biểu đồ theo phòng ban, hoạt động gần đây.

### Báo cáo hiệu suất

> 👤 **Ai xem:** 🔴 ADMIN

**Admin → Performance**: KPI từng IT Staff, tỷ lệ SLA breach 30 ngày, điểm CSAT trung bình — lọc theo khoảng ngày + phòng ban.

### Báo cáo tự động theo lịch

> 👤 **Ai cấu hình:** 🔴 ADMIN · **Ai nhận:** bất kỳ email được cấu hình

1. **Admin → Report Schedules** → **"+ Tạo lịch báo cáo"**.
2. Chọn loại báo cáo + tần suất (Hàng ngày / Tuần / Tháng).
3. Nhập email nhận báo cáo (nhiều địa chỉ).
4. Hệ thống tự gửi đúng lịch.

---

## 15. Cài đặt tài khoản

> 👤 **Ai thực hiện:** 🟢 USER · 🔵 AGENT · 🔴 ADMIN *(mỗi người tự cài cho mình)*

### Đổi kênh nhận thông báo

**Settings → Thông báo** → chọn:
- **Email only** — chỉ nhận qua email
- **Microsoft Teams only** — chỉ nhận qua Teams
- **Cả hai** — nhận qua cả email và Teams

→ Nhấn **Lưu**.

---

## 16. Quản trị hệ thống (Admin)

> 👤 **Toàn bộ phần này:** 🔴 ADMIN

### Quản lý người dùng

1. **Admin → Users** → **"+ Thêm người dùng"** → nhập Email (`@coteccons.vn`), Tên, Vai trò (AGENT/ADMIN), Phòng ban.
2. Nhân viên đăng nhập lần đầu qua Azure AD → hệ thống tự liên kết tài khoản.

> ⚠️ Người dùng **phải được tạo sẵn** trong portal trước khi đăng nhập lần đầu.

**Cập nhật role:**  
Sửa người dùng → thay đổi Role/Phòng ban → Lưu → người dùng bị đăng xuất tự động, phải đăng nhập lại với quyền mới.

### Quản lý phòng ban

1. **Admin → Departments** → **"+ Tạo phòng ban"** → điền Mã (`IT`, `HR`, `FINANCE`…), Tên hiển thị, Icon.
2. Cấu hình **SLA Policy** riêng cho phòng ban *(ghi đè SLA mặc định)*.
3. **Gán IT Staff** vào phòng ban → họ sẽ thấy yêu cầu của phòng ban đó.

### Quản lý Service Catalog

1. **Admin → Service Catalog** → **"+ Thêm dịch vụ"** → điền Tên, Phòng ban, Icon, Mô tả, Độ ưu tiên mặc định.
2. Thêm **trường form** (text, select, date, checkbox…).
3. Bật **"Yêu cầu phê duyệt"** nếu dịch vụ này cần quản lý duyệt trước khi IT xử lý.
4. *(Tùy chọn)* Cấu hình **SLA override** riêng cho dịch vụ này.

---

## Tóm tắt luồng phổ biến nhất

### Luồng 1: Nhân viên yêu cầu IT hỗ trợ thông thường
```
🟢 Nhân viên tạo yêu cầu
→ Yêu cầu → OPEN (hoặc PENDING_APPROVAL nếu cần duyệt)
→ 🔵 AGENT nhận (Claim) → IN_PROGRESS
→ Xử lý xong → RESOLVED
→ 🟢 Nhân viên nhận email xác nhận
→ (Sau 1 giờ) 🟢 Nhân viên nhận email đánh giá CSAT 1–5 sao
```

### Luồng 2: Yêu cầu cần phê duyệt
```
🟢 Nhân viên tạo yêu cầu (dịch vụ có requiresApproval)
→ PENDING_APPROVAL · 🟢 Quản lý nhận thông báo
→ 🟢 Quản lý duyệt → OPEN → 🔵 AGENT xử lý
   hoặc
→ 🟢 Quản lý từ chối → REJECTED · 🟢 Nhân viên nhận thông báo
```

### Luồng 3: Change Request qua CAB
```
🔵 AGENT/🔴 ADMIN tạo Change (DRAFT)
→ Cập nhật → RFC
→ Cập nhật → PENDING_CAB · 🔵/🔴 CAB reviewers nhận thông báo
→ Mỗi 🔵/🔴 reviewer Duyệt/Từ chối
→ Tất cả Duyệt → APPROVED (tự động)
→ 🔵 AGENT/🔴 ADMIN triển khai → IN_PROGRESS → DONE
```

### Luồng 4: Onboarding nhân viên mới
```
🔴 ADMIN tạo Journey loại ONBOARDING
→ Bước 1 (IT): Cấp laptop, tài khoản · 🔵 AGENT IT nhận thông báo
→ 🔵 AGENT IT hoàn thành → Bước 2 (HR): Ký hợp đồng · 🔵 AGENT HR nhận thông báo
→ 🔵 AGENT HR hoàn thành → Bước 3 (Security): Cấp thẻ · …
→ Tất cả bước xong → Journey DONE
```

---

*Tài liệu này được tạo từ source code. Mọi thắc mắc liên hệ đội IT Support.*
