# BIÊN BẢN HỌP HC 22/09/2026 — LUỒNG REQUEST & ĐỊNH MỨC THEO GIAI ĐOẠN

> **Nguồn:** 6 ảnh sổ tay họp với HC + file `THONG SO DONG PHUC - CTD - UNC.xlsx`
> **Người ghi:** Thy (thynm@coteccons.vn) · **Ngày:** 22/09/2026
> **Trạng thái:** Đã đối chiếu với dữ liệu đang chạy trong DB. Phần ❓ cần HC chốt trước khi code.

---

## 1. TIN TỐT — BẢNG ĐỊNH MỨC ĐÃ SEED KHỚP GẦN NHƯ TUYỆT ĐỐI

Đối chiếu từng ô giữa ảnh sổ tay và `uniform_policy_lines` đang có trong DB:

### 1.1 Chính sách MỚI — từ 01/07/2025 (`UNIFORM_2025`)

HC ghi "Site: CTD = UNC = Mắt Bão" — cả ba dùng chung bảng.

| Khối · Giới tính | Tổng (HC) | Lúc thử việc (HC) | Pass TV (HC) | Trong DB | Khớp |
|---|---|---|---|---|---|
| VP · Nữ | 01 thun | 01 thun | 0 | CT: thun 1 · TV: thun 1 | ✅ |
| VP · Nam | 01 thun + 01 sơ mi = **02 áo** | 01 thun | 01 sơ mi | CT: thun 1, sơ mi 1 · TV: thun 1 | ✅ |
| Site · Nữ | 02 thun | 01 thun | 01 thun | CT: thun 2 · TV: thun 1 | ✅ |
| Site · Nam | 02 thun + 03 sơ mi = **05 áo** | 02 thun + 01 sơ mi | 02 sơ mi | CT: thun 2, sơ mi 3 · TV: thun 2, sơ mi 1 | ✅ |
| Mắt Bão (cả hai giới) | = Site | = Site | = Site | trùng khít số của Site | ✅ |

### 1.2 Chính sách CŨ — 30/06/2025 trở về trước (`UNIFORM_LEGACY`)

| Khối · Giới tính | Tổng (HC) | Lúc TV (HC) | Pass TV (HC) | Trong DB | Khớp |
|---|---|---|---|---|---|
| VP · Nữ | 01 thun | 01 thun | 0 | CT: thun 1 · TV: thun 1 | ✅ |
| VP · Nam | 02 thun + 03 sơ mi = **05 áo** | 01 thun + 01 sơ mi | 01 thun + 02 sơ mi | `LT_2Y`: thun 2, sơ mi 3, trần 5 · TV: thun 1, sơ mi 1 | ⚠️ *(xem §2.1)* |
| Site CTD=UNC · Nữ | 02 thun | 01 thun | 01 thun | CT: thun 2 · TV: thun 1 | ✅ |
| Site CTD=UNC · Nam | 03 thun + 03 sơ mi = **06 áo** | 01 thun + 02 sơ mi | 02 thun + 01 sơ mi | `LT_2Y`: thun 3, sơ mi 3, trần 6 · TV: thun 1, sơ mi 2 | ⚠️ *(xem §2.1)* |
| Mắt Bão · Nữ | 02 thun | 01 thun | 01 thun | CT: thun 2 · TV: thun 1 | ✅ |
| Mắt Bão · Nam | 02 thun + 02 sơ mi = **04 áo** | 01 thun + 01 sơ mi | 01 thun + 01 sơ mi | CT: thun 2, sơ mi 2 · TV: thun 1, sơ mi 1 | ✅ |

### 1.3 Cơ chế "pass thử việc được cấp tiếp" ĐÃ ĐÚNG SẴN

Engine không lưu riêng hai con số "TV" và "pass TV". Nó lưu **tổng định mức của nhóm chính thức**,
rồi tính:

```
còn được cấp = tổng định mức (nhóm HĐ hiện tại) − đã cấp − đang chờ
```

Ví dụ Site · Nam, chính sách mới:

| Thời điểm | Nhóm HĐ | Định mức tra ra | Đã cấp | Còn được cấp |
|---|---|---|---|---|
| Mới vào, thử việc | THU_VIEC | thun 2 · sơ mi 1 | 0 | thun 2 · sơ mi 1 |
| Nhận đủ lúc TV | THU_VIEC | thun 2 · sơ mi 1 | thun 2 · sơ mi 1 | 0 |
| **Vừa pass TV** | CHINH_THUC | thun 2 · **sơ mi 3** | thun 2 · sơ mi 1 | **sơ mi 2** |

Đúng bằng con số HC ghi ở cột "pass TV". **Không phải viết lại engine** — chỉ thiếu phần
*chủ động phát hiện và nhắc* (§4.3).

---

## 2. NHỮNG CHỖ LỆCH — CẦN HC CHỐT

### 2.1 ✅ Bậc thâm niên — ĐÃ BỎ

Thông báo 2430/2024 (VB-1) chia CBNV Nam làm **hai bậc**:

| Bậc | VB-1 ghi | Đang seed |
|---|---|---|
| Thâm niên < 2 năm | VP 05 áo (tối đa 03 sơ mi) · Site 06 áo (tối đa 04 sơ mi) | `LT_2Y`, trần tổng 5 / 6 |
| Thâm niên ≥ 2 năm | "đăng ký theo nhu cầu và **không quá 03 áo** (tối đa 02 sơ mi)" | `GTE_2Y`, trần tổng 3 |

**Sổ tay họp 22/09 không nhắc bậc ≥2 năm.** Con số HC đọc (05 áo VP / 06 áo Site) đúng bằng
bậc <2 năm.

**Thy chốt 22/09:** *"bỏ bậc thâm niên luôn vì thâm niên không rõ ràng, tuỳ từng năm
tài chính do trưởng phòng quyết định, cái này họ tự làm ở ngoài"*.

⇒ Chính sách cũ giờ chỉ còn MỘT nhóm cho CBNV Nam chính thức, số liệu bằng bậc <2 năm —
đúng con số HC đọc trong buổi họp (VP 05 áo · Công trường 06 áo). Bốn nhóm `LT_2Y` /
`GTE_2Y` đã bị xoá khỏi DB.

> 🐛 **Lỗi phát hiện khi làm việc này:** seed có dọn *dòng* thừa trong nhóm nhưng
> **không dọn *nhóm* thừa**. Bỏ hai nhóm bậc thâm niên khỏi seed mà chúng vẫn nằm
> trong DB, và `pickGroup()` chấm điểm nhóm cụ thể CAO HƠN nhóm `"*"` — nên chúng
> vẫn thắng khi tra, thay đổi không có tác dụng mà không ai biết. Đã thêm bước xoá
> nhóm không còn trong định nghĩa.

> ✏️ **Đính chính (22/09, sau khi đọc engine):** bản đầu của tài liệu này nói nhóm
> `GTE_2Y` để `quantity = 0` là lỗi dữ liệu. **Không phải lỗi.** Ở chế độ
> `TOTAL_CAP`, engine bỏ qua `quantity` và dùng `maxPerItem ?? maxTotal`
> (`uniform-entitlement.service.ts:390`), nên nhóm này vẫn cho 3 áo tổng, tối đa
> 2 sơ mi — đúng văn bản. Chỉ còn câu hỏi (a)/(b) ở trên cần HC trả lời.

### 2.2 ✅ Giày / nón / áo phản quang — ĐÃ GỠ KHỎI MODULE

Danh mục đang có 6 món: áo thun · áo sơ mi · sổ tay · **giày bảo hộ · nón bảo hộ · áo phản quang**.
Ba món bảo hộ đến từ Quy định HR-RE.1400 (VB-3). **Sổ tay họp 22/09 không nhắc món nào trong ba.**

Bảng HC vẽ chỉ có: loại áo · sổ tay · VPP.

**Thy chốt 22/09: "không cần thuộc module này nên bỏ qua giúp tôi".**

Ba món đã bị tắt (`isActive = false`) chứ không xoá — các yêu cầu đã tạo còn trỏ vào,
xoá là mất lịch sử. Combo "Bảo hộ lao động" cũng đã gỡ. Danh mục giờ còn đúng 5 món:
áo thun nam · áo thun nữ · áo sơ mi nam · sổ tay · văn phòng phẩm.

### 2.3 ✅ Sơ mi nữ — KHÔNG LÀM

Cả hai bảng định mức đều **không có sơ mi cho nữ** — nữ chỉ nhận áo thun. File thông số
có sheet "THÔNG SỐ SƠ MI NỮ" 13 size nhưng **Thy chốt 22/09: "bỏ qua định mức sơ mi nữ"**.

Danh mục không tạo món sơ mi nữ. Hàm `itemCodeFor()` trong seed **ném lỗi ngay** nếu có
bảng định mức nào cấp sơ mi cho nhóm NỮ — sai sẽ lộ lúc seed chứ không âm thầm cấp nhầm
sơ mi nam cho nữ.

### 2.4 ✅ "Miền (Bắc / Trung / Nam)" — ĐÃ CHỐT: suy từ BU

HC muốn hiện Miền trên thông tin nhân viên. **Không có trường nào trong `asset_employees`
mang thông tin này** (`04-employee-data-source.md` §3 liệt kê đủ 21 field, không có miền).

Ba cách:
1. Suy từ `AssetOrg.address` — cần bảng ánh xạ tỉnh/thành → miền, và địa chỉ phải sạch.
2. Thêm cột `region` vào `asset_orgs`, HC nhập tay một lần cho mỗi công trường (~vài chục dòng).
3. Workday có trả về `Location` → lấy từ đó *(phụ thuộc §5)*.

**Thy chốt 22/09: "miền dựa vào BU".** Đã triển khai theo hai lớp
(`lib/uniform-region.ts`):

1. Bảng `uniform_bu_regions` — HC tự khai BU nào thuộc miền nào, sửa không cần deploy.
2. Tự đọc từ chính chuỗi BU khi chuỗi nói rõ ("Miền Bắc", "Khu vực miền Trung", "BU Nam").

Lớp 2 cố ý khắt khe: chỉ nhận khi có từ chỉ vùng đứng kèm, hoặc cả chuỗi là đúng một
từ vùng. Chữ "nam"/"bắc" xuất hiện khắp nơi trong tiếng Việt ("Việt Nam", "Nam Long",
"Bắc Ninh", "Tây Bắc"), đoán bừa sẽ gán sai miền cho hàng loạt công trường mà không ai
biết. Không tra ra ⇒ null, hiển thị "—", không chặn thao tác nào.

### 2.5 ⚠️ Danh sách người nhận email — cơ chế XONG, còn thiếu danh tính

Sổ tay ghi tên: gửi **chị Dung**, CC **anh Dũng (TP.HC)** và **CHT công trường**.

**Thy chốt 22/09: "mail từ Business email"** ⇒ nguồn là `asset_employees.businessEmail`,
không phải bảng `User` (nhiều người nhận không có tài khoản portal).

Đã triển khai (`lib/uniform-notify.ts`), cấu hình bằng hai biến môi trường, mỗi biến
nhận **cả mã nhân viên lẫn email viết thẳng**:

```
UNIFORM_MAIL_HC        người HC nhận yêu cầu (chị Dung)  — TO ở mốc Submit
UNIFORM_MAIL_HC_HEAD   trưởng phòng HC (anh Dũng)        — CC ở cả hai mốc
```

Dạng mã nhân viên bền hơn: người đổi email thì đồng bộ tự cập nhật, không phải sửa
cấu hình. CHT suy từ `AssetEmployee.orgManagerId` của chính nhân viên trong yêu cầu →
tra ngược lấy `businessEmail`; yêu cầu khối VP không có CHT thì danh sách CC ngắn đi,
email vẫn gửi.

**Đã có (Thy cung cấp 22/09) — CHỈ khai trên production:**

```
UNIFORM_MAIL_HC=dungmt@coteccons.vn        chị Dung
UNIFORM_MAIL_HC_HEAD=dungpq@coteccons.vn   anh Dũng
```

> ⚠️ Máy local/dev để `admin@coteccons.vn` cho cả hai. Ngoài production mọi mail
> còn bị chuyển về `MAIL_DEV_REDIRECT_TO` (mặc định `admin@coteccons.vn`), bỏ CC/BCC,
> tiêu đề gắn `[TEST]` — xem `packages/api/src/lib/mail-safety.ts` (28/09/2026: chạy
> thử trên local đã gửi nhầm tới người thật).

### 2.5b ❌ Chỉ huy trưởng — DỮ LIỆU HIỆN CÓ KHÔNG CÓ VAI TRÒ NÀY

Em từng đề xuất lấy CHT từ `AssetEmployee.orgManagerId`. **Đã kiểm lại, đề xuất đó sai.**

Bằng chứng — code đang chạy production ghi rõ ý nghĩa của trường này:

```
packages/api/src/services/requests.service.ts:993
// Cascade: directSupervisor → seniorManager → orgManager (Head of Div) → DEPT_ADMIN → ADMIN fallback
```

⇒ `orgManagerId` là **Head of Division (trưởng khối)**, dùng làm cấp duyệt thứ ba trong
hệ ticket. Ba trường quản lý mà Power Automate đổ về (`assets.ts:1659-1661`) là
`DirectSupervisorID` · `SeniorManagerID` · `OrgManagerID` — **không trường nào là chỉ
huy trưởng công trường**. Grep toàn repo: chữ "chỉ huy trưởng" chỉ xuất hiện trong chính
file `uniform-notify.ts` do em viết, không có ở bất kỳ nguồn dữ liệu nào.

`AssetOrg` cũng không có trường người phụ trách — chỉ có `name`, `parentId`,
`businessUnit`, `address`, `dept`, `costCenterCode`, ngày bắt đầu/kết thúc
(`04-employee-data-source.md` §1).

**Hiện tại:** vẫn CC người ở `orgManagerId` (trưởng khối). Có một cấp quản lý biết việc
vẫn hơn không ai, và trưởng khối đứng trên CHT trong sơ đồ tổ chức nên không sai đối
tượng hoàn toàn — nhưng **không phải thứ HC yêu cầu**.

**Hai cách lấy CHT thật:**

| Cách | Việc phải làm | Đánh giá |
|---|---|---|
| **HC tự khai** bảng `công trường → chỉ huy trưởng` | thêm một bảng giống `uniform_bu_regions`, HC nhập vài chục dòng | làm được ngay, không phụ thuộc ai |
| Xin HR/Power Automate bổ sung trường | sửa PA flow + thêm cột vào `asset_employees` | đúng nguồn hơn nhưng phụ thuộc bên khác |

Khảo sát Workday có `Organization_Support_Role` (2806 bản ghi, ví dụ
`ASSIGNABLE_ROLE-6-185`) — rất có thể vai trò CHT nằm trong đó, nhưng chưa giải mã được
mã vai trò nên chưa khẳng định.

---

## 3. BẢNG SIZE THẬT — THAY BẢNG "THANG CHUẨN NGÀNH" ĐANG SEED

File Excel có 6 sheet. Bốn sheet liên quan đồng phục (vest nam/nữ nằm ngoài phạm vi module):

| Loại áo | Bộ size thật | Số size | Đang seed |
|---|---|---|---|
| **Áo thun POLO NAM** | XS · S · M · L · XL · XXL · 3XL · 4XL · 5XL · 6XL | 10 | S→3XL (6) ❌ |
| **Áo thun POLO NỮ** | XS · S · M · L · XL · 2XL · 3XL · 4XL · 5XL | 9 | dùng chung với nam ❌ |
| **Sơ mi NAM** | 2XS · XS · S · M · L · XL · 2XL · 3XL · 4XL *(kèm số cổ 36–44)* | 9 | S→3XL (6) ❌ |
| **Sơ mi NỮ** | XS · S · S1 · M · M1 · L · L1 · XL · XL1 · 2XL · 3XL · 4XL · 5XL | 13 | — |

**Hệ quả kiến trúc:** bộ size **khác nhau theo loại áo VÀ theo giới tính**. Mô hình hiện tại
gắn size vào `UniformItem`, mà item hiện là "Áo thun" chung cho cả hai giới ⇒ không biểu diễn được.

HC cũng gọi tên đúng như vậy trong bảng: *"loại áo — tự động theo rule (**thun nữ, thun nam, sơ mi nam**)"*.

**Đề xuất tách danh mục theo giới tính:**

| Mã mới | Tên | Giới tính áp dụng | Size |
|---|---|---|---|
| `THUN_NAM` | Áo thun polo nam | NAM | 10 size |
| `THUN_NU` | Áo thun polo nữ | NU | 9 size |
| `SOMI_NAM` | Áo sơ mi nam | NAM | 9 size |
| `SOTAY` | Sổ tay | cả hai | không size |
| `VPP` | Văn phòng phẩm | cả hai, **chỉ khối VP** | không size |

Thêm cột `gender` vào `uniform_items` để engine tự lọc đúng món theo giới tính — khớp yêu cầu
"loại áo tự động theo rule".

**Bảng hướng dẫn chọn size theo cân nặng + chiều cao** cũng có trong file — đưa vào tooltip cạnh ô
chọn size để thư ký khỏi mở Excel:

- Thun nam: `<50kg` → XS · `51–54` → S · `55–59` → M · `60–64` → L · `65–69` → XL · `70–74` → XXL · `75–79` → 3XL · `80–84` → 4XL · `85–89` → 5XL
- Thun nữ: `<42kg` → XS · `43–47` → S · `48–52` → M · `53–57` → L · `58–62` → XL · `63–67` → 2XL · `68–72` → 3XL · `73–77` → 4XL · `78–82` → 5XL
- Sơ mi nam: theo vòng ngực cơ thể `<84` → 2XS · `84–87` → XS · `87–90` → S · `90–93` → M · `93–96` → L · `96–99` → XL · `99–102` → 2XL · `102–105` → 3XL · `105–108` → 4XL

---

## 4. MÀN HÌNH & LUỒNG THEO ĐÚNG SỔ TAY

### 4.1 Thư ký tạo request

**Bước 1 — tra nhân viên.** Ô search nhận **email · MSNV mới (Workday) · MSNV cũ · họ tên**.

> ⚠️ Hiện `searchEmployees` chỉ tra `businessEmail`, `code`, `id`, `name`
> (`uniform-employee.service.ts:342-356`). Bảng `uniform_employee_aliases` (mã cũ ↔ mã mới)
> **đã tạo nhưng chưa được dùng trong tìm kiếm** ⇒ gõ mã cũ sẽ không ra. Phải nối vào.

**Bước 2 — hiện hồ sơ** (đúng thứ tự HC ghi):

| Trường | Nguồn |
|---|---|
| Công ty (CTD / UNC) | `AssetEmployee.businessUnit` ✅ |
| MSNV mới | `AssetEmployee.code` ✅ |
| MSNV cũ | `uniform_employee_aliases` ⚠️ chưa nối |
| Email | `businessEmail` ✅ |
| Họ tên | `name` ✅ |
| Ngày onboard | `dateEmployment` ✅ |
| Nhóm HĐ (TV / chính thức) | suy từ `officialDate` ✅ |
| Giới tính | `gender` ✅ |
| Phòng ban / Site | `department` ✅ |
| Khối (BO / Site) | `AssetOrg.dept` ✅ |
| **Miền (Bắc/Trung/Nam)** | ❌ **chưa có** — §2.4 |

**Bước 3 — bảng đăng ký.** Cột và cách điền:

| Cột | Ai điền | Quy tắc |
|---|---|---|
| Loại áo | **tự động** | lọc theo giới tính: nữ → thun nữ · nam → thun nam + sơ mi nam |
| Định mức theo nhóm HĐ | **tự động** | tra bảng Khối × Giới tính × Nhóm HĐ |
| SL được cấp theo chính sách | **tự động** | = định mức − đã cấp − đang chờ |
| Size | **thư ký chọn** | theo bộ size của đúng loại áo đó (§3) |
| Sổ tay | **tự động tick**, sửa được | cả VP và Site |
| Văn phòng phẩm | **tự động tick**, sửa được | **chỉ VP** · Site thư ký tự mua |

**Bước 4 — người tạo.** Mặc định lấy họ tên + email người đang đăng nhập, **cho phép đổi sang
thư ký khác** (trường hợp nhờ người tạo giùm). Thêm ô **Ghi chú** tự do.

> ⚠️ Model hiện chỉ có người tạo (`createdById`). Cần thêm trường "thư ký chịu trách nhiệm"
> tách khỏi "người bấm nút", vì email trả về phải gửi đúng thư ký chứ không phải người tạo giùm.

**Bước 5 — Submit.** Gửi mail: **TO chị Dung** · **CC anh Dũng (TP.HC)** + **CHT công trường**.

### 4.2 Nút bấm sau khi thử việc / sau khi pass

HC yêu cầu: *"nếu nhân viên đang thử việc thì chưa có nút xem chi tiết các cột nhận áo lúc thử
việc; nếu đã chính thức thì hiện nút chi tiết để xem lại lúc thử việc"*.

⇒ Nút **"Lịch sử cấp lúc thử việc"** chỉ hiện khi `employmentGroup = CHINH_THUC`. Bảng lịch sử
gồm: Loại áo · Định mức · SL đã cấp · SL đề cấp tiếp (= ĐM − đã cấp) · Size · SL còn được cấp ·
Hiện trạng. Dữ liệu này `getEmployeeDossier()` đã trả về sẵn, chỉ cần dựng UI.

### 4.3 Phát hiện "vừa pass thử việc, còn áo chưa nhận" — **đề xuất của em**

HC hỏi *"làm sao nhận biết cần cấp tiếp áo cho họ"*. Engine tính đúng rồi (§1.3), thiếu phần chủ động. Đề xuất **ba lớp, không lớp nào cần nhập tay**:

1. **Job chạy hằng ngày** (đã có sẵn `uniform.worker.ts` + BullMQ scheduler): quét nhân viên có
   `officialDate` rơi vào **hôm qua hoặc hôm nay**, tính lại định mức; ai còn `remaining > 0` thì
   đưa vào danh sách "chờ cấp tiếp".
2. **Email gom theo tuần** gửi thư ký phụ trách phạm vi đó: *"Tuần này có 4 nhân viên vừa lên
   chính thức, còn 7 áo chưa nhận"* — kèm link tạo request sẵn. Gom theo tuần thay vì bắn từng
   người để hộp thư không bị ngập.
3. **Badge trên màn hình chính** của thư ký: *"5 nhân viên cần cấp tiếp"*, bấm vào ra danh sách
   lọc sẵn, tick chọn nhiều người → tạo một request chung.

Lý do làm cả ba: email dễ trôi, badge chỉ thấy khi mở máy, job là nguồn sự thật cho cả hai.

### 4.4 Trạng thái sau khi Submit — **đề xuất của em**

HC ghi "Đang chờ Admin xử lý". Máy trạng thái hiện tại đã có 7 trạng thái. Em đề xuất **giữ nguyên
máy trạng thái, chỉ đổi nhãn tiếng Việt** cho khớp cách HC nói:

| Trạng thái hệ thống | Nhãn cho thư ký | Nhãn cho HC |
|---|---|---|
| `DRAFT` | Nháp — chưa gửi | *(không thấy)* |
| `SUBMITTED` | **Đã gửi — đang chờ HC xử lý** | **Chờ xử lý** |
| `IN_PROGRESS` | HC đã chốt số lượng — chờ giao hàng | Đã chốt — chờ xuất kho |
| `PARTIALLY_ISSUED` | Đã giao một phần | Cấp từng phần |
| `COMPLETED` | **Đã giao đủ — chờ bạn xác nhận** | Đã giao đủ |
| `CLOSED` | Hoàn tất | Hoàn tất |
| `CANCELLED` | Đã huỷ | Đã huỷ |

Kèm **dòng trạng thái ngay trên màn hình sau khi bấm Submit**: *"Đã gửi email cho HC lúc 14:32.
Đang chờ xử lý."* — và nếu gửi mail lỗi thì hiện *"Yêu cầu đã lưu nhưng email chưa gửi được — HC
vẫn thấy trên hệ thống"*, chứ không báo thành công giả.

### 4.5 HC mở request

Vẫn bảng như trên, **thêm các cột**:

| Cột thêm | Ai điền | Ở bước nào |
|---|---|---|
| SL thực cấp | HC chỉnh, mặc định = SL thư ký đề xuất | Chốt |
| Size | HC sửa được (đổi size khi hết hàng) | Chốt |
| Ghi chú | HC | Chốt |
| **Ngày gửi hàng** | HC tự nhập | **Cấp** |
| **Mã OM** | HC tự nhập | **Cấp** |

> ✏️ **Đổi 23/09/2026:** hai ô Ngày gửi hàng / Mã OM ban đầu nằm ở bước **Chốt**.
> Thy chốt lại: chúng thuộc bước **Cấp**. Chốt chỉ là HC đồng ý cấp bao nhiêu —
> có thể chốt hôm nay, tuần sau hàng mới rời kho. Ghi ngày gửi từ lúc chốt là ghi
> một ngày chưa xảy ra, mà đồng hồ nhắc việc lại đếm từ chính ngày đó.

**Hiện trạng cấp phát** — đúng công thức HC vẽ:

| Định mức − SL cấp | Kết quả | Nhãn |
|---|---|---|
| 1 − 1 = 0 | Đủ | Đủ |
| 1 − 0 = 1 | Còn thiếu | Cần bổ sung |
| 1 − 2 = −1 | Vượt | Cấp dư |

Bốn trạng thái này **đã có sẵn** (`FULFILLMENT_STATUS`), kèm cả `CHUA_CAP`.

**Cấp** → trừ kho + email về **thư ký phụ trách**, CC **TP.HC**, kèm ngày gửi hàng và mã OM.
Thư ký nhận hàng → bấm **"Xác nhận đã nhận hàng"** → **tự đóng request**.

### 4.5b Đồng hồ nhắc việc — đếm từ ngày gửi hàng

Thy chốt 23/09/2026: *"trừ 3 ngày lúc vận chuyển, cộng 3 ngày nữa mà thư ký quên bấm
xác nhận thì nhắc mail — vậy là 6 ngày từ lúc HC nhập ngày gửi"*. **Đúng.**

| Mốc | Tính từ ngày HC ghi là gửi hàng |
|---|---|
| Hàng đang trên đường | ngày 0 → ngày 3 *(`UNIFORM_DELIVERY_GRACE_HOURS=72`)* |
| Đồng hồ nhắc bắt đầu chạy | ngày 3 |
| **Nhắc lần 1** | **ngày 6** *(`UNIFORM_REMINDER_DAYS=3`)* |
| Nhắc lần 2 | ngày 9 · rồi mỗi 3 ngày cho tới khi thư ký bấm "Đã nhận" |

Hai con số đều là cấu hình, HC đổi được mà không cần deploy. Không có ngày gửi hàng
(HC bỏ trống) thì lùi về thời điểm hệ thống ghi nhận đợt cấp.

Email nhắc gửi cho **thư ký phụ trách** — người phải bấm nút — chứ không phải người
bấm nút tạo giùm.

### 4.6 Danh sách request

Cột: **Số request · Người tạo · Thư ký phụ trách · Công trường / Phòng ban · Ngày tạo · Số nhân
viên · Số áo · Trạng thái · Ngày gửi hàng · Mã OM**. Lọc theo trạng thái, khối, công trường,
năm tài chính; tìm theo số request hoặc tên nhân viên.

---

## 5. TỒN KHO THEO NĂM TÀI CHÍNH

HC vẽ rõ: **tồn = tổng nhập trong FY − tổng xuất trong FY**, hai cấp:

**Cấp 1 — theo loại áo:**

| Loại áo | Tổng nhập (FY) | Tổng xuất (FY) | Tồn |
|---|---|---|---|
| Thun nữ | ① | ② | ③ = ① − ② |
| Thun nam | | | |
| Sơ mi nam | | | |

**Cấp 2 — chi tiết theo size:**

| Thun nữ | Tổng nhập | Tổng xuất | Tồn |
|---|---|---|---|
| S | | | |
| M | | | |
| L | | | |
| **Tổng** | | | |

Mốc FY (khớp `uniform-fiscal-year.ts`): FY25 = 01/07/2024–30/06/2025 · FY26 = 01/07/2025–30/06/2026 · **FY27 = 01/07/2026–30/06/2027 (hiện tại)**.

> ⚠️ `getStockBalance()` hiện cộng dồn **toàn bộ lịch sử**, không cắt theo FY
> (`uniform-stock.service.ts`). Phải thêm hàm tính theo khoảng FY. Dữ liệu đủ sẵn — mọi giao dịch
> đều có `trxDate` — chỉ là chưa có truy vấn.

Kèm **log tra ngược**: từ một ô tồn kho bấm ra được danh sách request đã xuất món/size đó, và từ
một nhân viên xem được toàn bộ lịch sử nhận.

---

## 6. TỔNG HỢP VIỆC PHẢI LÀM

| # | Việc | Trạng thái |
|---|---|---|
| 1 | Bảng size thật, tách item theo giới tính (`THUN_NAM`/`THUN_NU`/`SOMI_NAM`) | ✅ xong — `seed-uniform.ts`, migration `20260922120000` |
| 2 | Item `VPP` + auto-tick sổ tay/VPP theo khối (`UniformItem.autoIncludeKhoi`) | ✅ xong |
| 3 | Nối `uniform_employee_aliases` vào tìm kiếm (MSNV cũ) | ✅ xong |
| 3b | Tìm theo **họ tên không dấu** (`unaccent`) — phát sinh khi nghiệm thu | ✅ xong — migration `20260922130000` |
| 4 | Miền suy từ BU (`lib/uniform-region.ts` + bảng `uniform_bu_regions`) | ✅ xong |
| 5 | Tách "người tạo" ≠ "thư ký phụ trách" | ✅ xong |
| 6 | `deliveryDate` + `omCode` ở bước HC duyệt | ✅ xong |
| 7 | Email submit (TO HC, CC TP.HC + CHT) và approve (TO thư ký, CC TP.HC) | ⚠️ cơ chế xong, chờ mã/email của chị Dung + anh Dũng — §2.5 |
| 8 | Tồn kho theo FY, hai cấp loại áo → size (`GET /api/uniform/stock/fy`) | ✅ xong |
| 9 | Phát hiện + nhắc "vừa pass TV, còn áo chưa nhận" | ✅ xong — `uniform-topup.service.ts` · `GET /api/uniform/employees/topup` · job tuần |
| 10 | Dựng UI theo đúng bảng HC vẽ | ✅ xong — hồ sơ nhân viên · tự tick sổ tay/VPP · thư ký phụ trách · ngày gửi hàng + mã OM · danh sách có người tạo/đơn vị · tồn kho theo FY hai cấp |
| 11 | Bỏ bậc thâm niên | ✅ xong — §2.1 |
| 12 | Gỡ ba món bảo hộ khỏi danh mục | ✅ xong — §2.2 |
| 13 | Gộp "bảng định mức" + "chọn vật phẩm" thành MỘT bảng đăng ký | ✅ xong 23/09 — thư ký chỉ chọn size |
| 14 | Xoá hẳn combo (bảng, route, schema, hook, type) | ✅ xong 23/09 — migration `20260923090000` |
| 15 | Chuyển ngày gửi hàng + mã OM + email sang bước **Cấp** | ✅ xong 23/09 |
| 16 | Đồng hồ nhắc đếm từ ngày gửi hàng, đệm 72h | ✅ xong 23/09 — §4.5b |

**Nghiệm thu:** `pnpm --filter @ctd/api run uniform:smoke` (chạm DB thật, 7 mục) ·
`check:uniform` 7/7 selfcheck · web 69/69 test · `tsc --noEmit` sạch cả hai package.
