# DỮ LIỆU CHÍNH SÁCH ĐỊNH MỨC ĐỒNG PHỤC

> Trích xuất từ văn bản gốc do Phòng Hành chính cung cấp (21/09/2026).
> **Phiên bản 0.1 — CHỜ HC XÁC NHẬN.** Không seed vào hệ thống trước khi có xác nhận.
> Mọi ô đánh dấu ⚠️ là chỗ đọc chưa chắc hoặc có mâu thuẫn giữa các văn bản.

---

## 1. NGUỒN VĂN BẢN

| Mã | Văn bản | Ngày | Phạm vi |
|---|---|---|---|
| **VB-1** | Thông báo số 2430/2024/TB-GĐNV — Triển khai cấp phát đồng phục CBNV 2024-2025 | 27/06/2024 | CBNV Coteccons |
| **VB-2** | Công văn số 2472/2024/TB-CTC — gửi CTCP BPO Mắt Bão | 11/06/2024 | Nhân sự dự án (NSDA) của Mắt Bão |
| **VB-3** | Quy định HR-RE.1400, bản sửa đổi 01 (07/2025) — thay thế Phụ lục 09 (ban hành 18/12/2020) | 07/2025 | **Toàn bộ CBNV Coteccons VÀ Unicons** |
| **BẢNG-A** | Bảng định mức HC — "Onboard trước 01/07/2025" | — | Bảng tra vận hành |
| **BẢNG-B** | Bảng định mức HC — "Onboard sau 01/07/2025" | — | Bảng tra vận hành |

**Mốc chuyển chính sách: 01/07/2025** — trùng đầu năm tài chính FY2026, cắt gọn, không có giai đoạn giao thoa.

---

## 2. 🔴 MÔ HÌNH ĐỊNH MỨC — SỬA LẠI BR-22

### 2.1 Kết luận

Cột **"Chính thức"** trong BẢNG-A / BẢNG-B là **TỔNG định mức cả năm**, không phải
phần cấp thêm. Cột **"Thử việc"** là **phần được ứng trước** khi mới vào làm.

Khi pass thử việc → **bù cho đủ tổng định mức**, KHÔNG cấp thêm một suất mới.

```
con_lai = tong_dinh_muc(theo nhom HD hien tai) − da_cap(ca nam, moi nhom HD)
```

Nếu `da_cap > tong_dinh_muc` → `con_lai = 0`, đánh cờ `is_over_issued`.

### 2.2 Bằng chứng đối chiếu (chính sách cũ)

| Đối tượng | BẢNG-A cột "Chính thức" | Văn bản gốc | Khớp |
|---|---|---|---|
| VP Nam | 2 thun + 3 sơ mi = **5** | VB-1: "Văn phòng, Nam: 05 áo thun (tối đa 03 áo sơ mi)" | ✅ |
| VP Nữ | 1 thun = **1** | VB-1: "Văn phòng, Nữ: 01 áo thun" | ✅ |
| CTD Nam | 3 thun + 3 sơ mi = **6** | VB-1: "Công trường, Nam: 06 áo thun (tối đa 04 áo sơ mi)" | ✅ |
| CTD Nữ | 2 thun = **2** | VB-1: "Công trường, Nữ: 02 áo thun" | ✅ |
| Mắt Bão Nam | 2 thun + 2 sơ mi = **4** | VB-2: "Tổng định mức: 04 áo (02 sơ mi & 02 thun)" | ✅ |
| Mắt Bão Nữ | 2 thun = **2** | VB-2: "Tổng định mức: 02 áo (thun)" | ✅ |

**6/6 khớp.** Và cả VB-1 lẫn VB-3 đều dùng câu:
> *"Sau khi ký Hợp đồng lao động chính thức thì được cấp phát **đủ số lượng theo định mức**."*

### 2.3 ✅ ĐÃ ĐƯỢC XÁC NHẬN

**21/09/2026 — Thy xác nhận: phương án A (bù cho đủ).**

Tình huống chuẩn đã được chốt:
> CBNV **Nam, khối CTD**, onboard sau 01/07/2025.
> Thử việc đã nhận 2 áo thun + 1 áo sơ mi.
> Sau khi pass → nhận thêm **2 áo sơ mi** (không nhận thêm áo thun).
> **Tổng cả năm = 5 áo.**

### 2.4 🔴 Tính theo TỪNG MÓN, không tính trên tổng

| Món | Đã nhận (thử việc) | Định mức cả năm | Còn được nhận |
|---|---|---|---|
| Áo thun | 2 | 2 | **0** |
| Áo sơ mi | 1 | 3 | **2** |

Lấy `5 − 3 = 2` rồi báo "còn 2 áo" là **sai cách trình bày** — người dùng không biết
2 áo đó là loại gì. Phải luôn hiển thị theo món.

---

## 3. CHIỀU PHÂN LOẠI ĐỊNH MỨC

BẢNG-A/B dùng cột **"Mã dò"** = khóa tra cứu, ghép từ 3 chiều:

```
Mã dò = <Khối> + <Giới tính> + <Nhóm HĐ>
Ví dụ: "CTDNamChính thức", "BONữThử việc", "Mắt BãoNamChính thức"
```

| Chiều | Giá trị | Ghi chú |
|---|---|---|
| **Khối** | `VP` (nhóm BO) · `CTD` (nhóm SITE) · `MAT_BAO` (nhóm SITE) | VP = văn phòng; CTD = công trường Coteccons; Mắt Bão = nhân sự BPO tại công trường |
| **Giới tính** | `NAM` · `NU` | ⚠️ Định mức khác nhau rõ rệt theo giới tính — phải lấy được trường này từ Workday |
| **Nhóm HĐ** | `THU_VIEC` · `CHINH_THUC` | |

👉 **Cập nhật schema:** `UniformPolicyLine` phải dùng khóa
`(policyId, khoi, gender, employmentGroup, itemId)` — thay cho
`(employmentGroup, workArea, grantEvent, itemId)` trong bản 03-technical-design v0.1.

---

## 4. CHÍNH SÁCH CŨ — áp dụng cho người onboard TRƯỚC 01/07/2025

Nguồn: BẢNG-A + VB-1 + VB-2. Đơn vị: cái/năm tài chính.

| Nhóm | Khối | Giới tính | Nhóm HĐ | Mã dò | Thun | Sơ mi | **Tổng** |
|---|---|---|---|---|---|---|---|
| BO | VP | Nam | Thử việc | `BONamThử việc` | 1 | 1 | **2** |
| BO | VP | Nữ | Thử việc | `BONữThử việc` | 1 | – | **1** |
| BO | VP | Nam | Chính thức | `BONamChính thức` | 2 | 3 | **5** |
| BO | VP | Nữ | Chính thức | `BONữChính thức` | 1 | – | **1** |
| SITE | CTD | Nam | Thử việc | `CTDNamThử việc` | 1 | 2 | **3** |
| SITE | CTD | Nữ | Thử việc | `CTDNữThử việc` | 1 | – | **1** |
| SITE | Mắt Bão | Nam | Thử việc | `Mắt BãoNamThử việc` | 1 | 1 | **2** |
| SITE | Mắt Bão | Nữ | Thử việc | `Mắt BãoNữThử việc` | 1 | – | **1** |
| SITE | CTD | Nam | Chính thức | `CTDNamChính thức` | 3 | 3 | **6** |
| SITE | CTD | Nữ | Chính thức | `CTDNữChính thức` | 2 | – | **2** |
| SITE | Mắt Bão | Nam | Chính thức | `Mắt BãoNamChính thức` | 2 | 2 | **4** |
| SITE | Mắt Bão | Nữ | Chính thức | `Mắt BãoNữChính thức` | 2 | – | **2** |

### ⚠️ 4.1 Thiếu bậc thâm niên

VB-1 chia CBNV **Nam** làm hai bậc, nhưng **BẢNG-A chỉ có một bậc**:

| Bậc thâm niên | Định mức theo VB-1 | Có trong BẢNG-A? |
|---|---|---|
| HĐLĐ & thâm niên **< 2 năm** | VP: 05 áo (≤03 sơ mi) · CT: 06 áo (≤04 sơ mi) | ✅ — chính là cột "Chính thức" |
| HĐLĐ & thâm niên **≥ 2 năm** | "Đăng ký theo nhu cầu và **không quá 03 áo** (tối đa 02 áo sơ mi)" | ❌ **KHÔNG CÓ** |

⇒ **Câu hỏi OQ-23:** người nam thâm niên ≥ 2 năm theo chính sách cũ có định mức
riêng (≤3 áo). Chiều "thâm niên" này có cần đưa vào hệ thống để tính lại dữ liệu
lịch sử FY2025 không, hay bỏ qua vì chính sách mới đã xoá bậc này?

### ⚠️ 4.2 Mắt Bão dùng mốc thời gian làm việc, không dùng thử việc/chính thức

VB-2 quy định theo **thời gian làm việc**, không theo hợp đồng thử việc:

| Thời gian làm việc | NSDA Nữ | NSDA Nam |
|---|---|---|
| Đủ **01 tháng** | 01 áo thun | 02 áo (thun/sơ mi) |
| Đủ **03 tháng** | 01 áo thun | 02 áo (thun/sơ mi) |
| **Tổng định mức** | **02 áo thun** | **04 áo (02 sơ mi + 02 thun)** |

BẢNG-A ánh xạ: "Thử việc" ↔ mốc đủ 1 tháng · "Chính thức" ↔ tổng sau đủ 3 tháng.

⇒ **OQ-24:** Sự kiện kích hoạt định mức cho Mắt Bão là **đủ 1 tháng / đủ 3 tháng
làm việc**, khác với CBNV Coteccons (pass thử việc). Hệ thống phải xử lý hai loại
sự kiện khác nhau theo Khối. Xác nhận?

---

## 5. CHÍNH SÁCH MỚI — áp dụng từ 01/07/2025

Nguồn: BẢNG-B + VB-3 (HR-RE.1400 rev 07/2025). Đơn vị: cái/năm tài chính.

| Nhóm | Khối | Giới tính | Nhóm HĐ | Mã dò | Thun | Sơ mi | **Tổng** |
|---|---|---|---|---|---|---|---|
| BO | VP | Nam | Thử việc | `BONamThử việc` | 1 | – | **1** |
| BO | VP | Nữ | Thử việc | `BONữThử việc` | 1 | – | **1** |
| BO | VP | Nam | Chính thức | `BONamChính thức` | 1 | 1 | **2** |
| BO | VP | Nữ | Chính thức | `BONữChính thức` | 1 | – | **1** |
| SITE | CTD | Nam | Thử việc | `CTDNamThử việc` | 2 | 1 | **3** |
| SITE | CTD | Nữ | Thử việc | `CTDNữThử việc` | 1 | – | **1** |
| SITE | Mắt Bão | Nam | Thử việc | `Mắt BãoNamThử việc` | 2 | 1 | **3** |
| SITE | Mắt Bão | Nữ | Thử việc | `Mắt BãoNữThử việc` | 1 | – | **1** |
| SITE | CTD | Nam | Chính thức | `CTDNamChính thức` | 2 | 3 | **5** |
| SITE | CTD | Nữ | Chính thức | `CTDNữChính thức` | 2 | – | **2** |
| SITE | Mắt Bão | Nam | Chính thức | `Mắt BãoNamChính thức` | 2 | 3 | **5** |
| SITE | Mắt Bão | Nữ | Chính thức | `Mắt BãoNữChính thức` | 2 | – | **2** |

**Khớp với VB-3:**
- "CBNV Nam công trường được cấp **tối đa 3 áo (2 thun & 1 sơ mi) khi thử việc**"
  ↔ `CTDNamThử việc` = 2 thun + 1 sơ mi = 3 ✅
- "Văn phòng, Nữ: 1 áo thun" ↔ `BONữChính thức` = 1 ✅
- "Công trường, Nữ: 2 áo thun" ↔ `CTDNữChính thức` = 2 ✅

⚠️ Ô "Công trường / CBNV Nam" và "Văn phòng / CBNV Nam" trong ảnh VB-3 đọc chưa rõ
(độ phân giải thấp). **Cần HC xác nhận lại con số chính thức từ bản gốc.**

---

## 6. 🆕 BẢO HỘ LAO ĐỘNG — chính sách mới có, phạm vi dự án CHƯA có

VB-3 (HR-RE.1400 rev 07/2025) quy định thêm ba loại bảo hộ, **định mức hàng năm**:

| Nơi làm việc | Giày bảo hộ | Nón bảo hộ | Áo phản quang |
|---|---|---|---|
| Văn phòng | 1 | 1 | 1 |
| Công trường | 1 | 1 | 1 |

Ghi chú VB-3: *"CBNV Khối Văn phòng chỉ đăng ký và trang bị bảo hộ theo nhu cầu và
phù hợp với vị trí công tác"* → khối VP **không cấp mặc định**, chỉ cấp khi đăng ký.

🔴 **Vấn đề phạm vi:** Business spec hiện ghi bảo hộ lao động là **ngoài phạm vi**
(Mục 1.3), và BẢNG-A/BẢNG-B của HC **chỉ có cột Thun và Sơ mi**, không có bảo hộ.
Nhưng chính sách chính thức 07/2025 **có** ba món này.

⇒ **OQ-25:** Bảo hộ (giày, nón, áo phản quang) có nằm trong phạm vi giai đoạn 1 không?
Nếu có thì HC đang theo dõi bằng gì, vì bảng định mức vận hành không có?

---

## 7. ⚠️ CÁC MÂU THUẪN & CÂU HỎI MỚI

| Mã | Vấn đề | Ảnh hưởng | Hỏi ai |
|---|---|---|---|
| **OQ-23** | Bậc thâm niên (<2 năm / ≥2 năm) có trong VB-1 nhưng không có trong BẢNG-A | Tính sai định mức dữ liệu lịch sử FY2025 | HC |
| **OQ-24** | Mắt Bão kích hoạt theo mốc 1 tháng / 3 tháng, không theo pass thử việc | Engine cần 2 loại sự kiện theo Khối | HC |
| **OQ-25** | Bảo hộ lao động có trong chính sách mới nhưng ngoài phạm vi dự án | Phạm vi giai đoạn 1 | HC + Ban dự án |
| **OQ-26** | **"05 áo thun (tối đa 03 áo sơ mi)"** — là tổng 5 cái tự chọn cơ cấu, hay cố định 2 thun + 3 sơ mi? | Nếu là tự chọn, engine phải kiểm **trần tổng + trần phụ theo món**, khác hẳn cách làm hiện tại | HC |
| **OQ-27** | VB-3 áp dụng cho **cả Unicons**, nhưng BẢNG-A/B không có Unicons | Thiếu cả một pháp nhân | HC |
| **OQ-28** | Mắt Bão là **nhân sự BPO thuê ngoài** — gần như chắc chắn không có trong Workday | Nguồn dữ liệu nhân sự | HC + HR |
| **OQ-29** | Bảng chỉ có 2 nhóm HĐ. Có nhóm nào khác không (thời vụ, cộng tác viên, thực tập)? | Danh mục nhóm HĐ | HC |
| **OQ-30** | Người đã đủ định mức năm nhưng áo rách/hỏng do công việc thì xử lý thế nào? | Luồng cấp phát sinh | HC |
| **OQ-31** 🔴 | Người onboard **trước** 01/07/2025 thì áp chính sách cũ **vĩnh viễn**, hay chỉ áp cho FY2026 rồi từ FY2027 chuyển hết sang chính sách mới? | Hiện đã là **FY2027** — nếu hiểu sai thì toàn bộ nhân viên cũ bị tính sai định mức ngay năm nay | HC |
| **OQ-32** 🔴 | Chính sách mới cho **Mắt Bão** dựa trên văn bản nào? HR-RE.1400 chỉ áp cho CBNV Coteccons & Unicons, không áp cho NSDA thuê ngoài — nhưng BẢNG-B vẫn có dòng Mắt Bão với số khác công văn 2472 (4 → 5 áo) | Thiếu căn cứ pháp lý cho một khối | HC |

### 🔴 OQ-26 là câu quan trọng nhất trong nhóm này

VB-1 viết *"05 áo thun (tối đa 03 áo sơ mi)"* và *"Đăng ký theo nhu cầu"* — đọc như
**một hạn mức tổng, nhân viên tự chọn cơ cấu**, có trần phụ cho sơ mi. Trong khi
BẢNG-A/B lại ghi cố định 2 thun + 3 sơ mi.

Hai cách hiểu cho ra hai engine khác nhau:

| | Cố định theo món | Tổng + trần phụ |
|---|---|---|
| VP Nam muốn 5 thun, 0 sơ mi | ❌ Bị chặn (chỉ được 2 thun) | ✅ Cho phép |
| Cách kiểm tra | `đã cấp[thun] ≤ 2` và `đã cấp[sơ mi] ≤ 3` | `tổng đã cấp ≤ 5` và `đã cấp[sơ mi] ≤ 3` |

Nếu HC xác nhận là **tổng + trần phụ**, schema phải thêm:
`UniformPolicyLine.maxTotal` (trần tổng) và `maxPerItem` (trần từng món),
thay vì chỉ có `quantity`.

---

## 8. VIỆC CẦN LÀM

1. ☐ In tài liệu này, **HC ký xác nhận** phần Mục 2 (bù cho đủ, không cộng dồn)
2. ☐ HC trả lời OQ-23 → OQ-30
3. ☐ Xin **bản gốc VB-3 (HR-RE.1400 rev 07/2025)** dạng file, không phải ảnh chụp —
   để xác nhận lại con số ở Mục 5
4. ☐ Xin bản chính sách áp dụng cho **Unicons** (nếu khác)
5. ☐ Sau khi HC duyệt → cập nhật `00-business-spec.md` (sửa BR-22) và
   `03-technical-design.md` (sửa khóa `UniformPolicyLine`), rồi mới seed dữ liệu

---

*Bản 0.1 — chưa được HC xác nhận. Không dùng làm căn cứ lập trình.*
