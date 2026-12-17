# ĐẶC TẢ NGHIỆP VỤ — MODULE QUẢN LÝ ĐỒNG PHỤC (UNIFORM)

> **Dự án:** EMS-IT-Portal · **Chủ sở hữu nghiệp vụ:** Phòng Hành chính (HC)
> **Người phụ trách dự án:** Thy (thynm@coteccons.vn)
> **Phiên bản:** 0.1 — Draft · Cập nhật: 21/09/2026
> **Trạng thái:** ĐANG LÀM RÕ — xem Mục 11 trước khi code bất cứ thứ gì.

---

## 0. CÁCH DÙNG TÀI LIỆU NÀY

Tài liệu này là **nguồn sự thật duy nhất** về nghiệp vụ module đồng phục.

Đối với AI coding agent đọc file này:

1. **Không được tự quyết định** bất cứ điều gì nằm trong **Mục 11 (Điểm chưa chốt)**.
   Khi chạm vào một điểm chưa chốt: dừng lại, hỏi người phụ trách, hoặc để thành
   biến cấu hình có giá trị mặc định + comment `// TODO(BUSINESS): <mã điểm chưa chốt>`.
   Tuyệt đối không âm thầm chọn một cách rồi đi tiếp.
2. **Không hardcode con số định mức** vào code. Mọi định mức nằm trong bảng dữ liệu.
3. **Ưu tiên tái sử dụng** khung `requests` / `workflow` / `assets` đã có trong repo.
   Chỉ tạo mới khi đã chứng minh được cái có sẵn không dùng được.
4. Mọi quy tắc nghiệp vụ đều có mã `BR-xx`. Khi viết code hoặc test, trích dẫn mã đó.

---

## 1. BỐI CẢNH & PHẠM VI

### 1.1 Vấn đề đang giải quyết

Hiện nay việc cấp phát đồng phục được quản lý bằng **email + Excel**. Hệ quả:
không tra cứu được ai đã nhận gì, không biết còn được cấp bao nhiêu, không nắm
được tồn kho, và yêu cầu hay bị bỏ quên.

### 1.2 Trong phạm vi (In scope)

- Đồng bộ danh sách nhân viên từ **Workday**
- Khai báo chính sách & định mức đồng phục theo năm tài chính
- Thư ký tạo yêu cầu cấp phát cho nhiều nhân viên trong một lần
- Hành chính chốt số lượng, cấp phát nhiều đợt, theo dõi phần còn thiếu
- Quản lý kho: nhập – xuất – tồn theo từng mặt hàng và từng size
- Báo cáo theo năm tài chính
- Nhắc việc qua email

### 1.3 Ngoài phạm vi (Out of scope — giai đoạn 1)

- Bảo hộ lao động công trường (PPE), hạn kiểm định, hồ sơ an toàn
- Mua hàng / đơn đặt hàng nhà cung cấp
- Giá vốn, hạch toán kế toán, trừ lương
- Thu hồi đồng phục khi nghỉ việc *(xem Mục 11 — chưa chốt)*

---

## 2. THUẬT NGỮ

| Thuật ngữ | Ý nghĩa |
|---|---|
| **FY** (Fiscal Year) | Năm tài chính. Bắt đầu **01/07**, kết thúc **30/06** năm sau. FY2027 = 01/07/2026 → 30/06/2027 |
| **Item** | Một loại vật phẩm: áo thun, áo sơ mi, sổ tay… |
| **SKU** | Item + Size. Ví dụ `AOTHUN-L`. Kho đếm theo SKU |
| **Combo** | Gói cấp phát đặt sẵn, gồm nhiều Item với số lượng cố định |
| **Định mức** (Entitlement) | Số lượng một người được quyền nhận |
| **Grant** | Một lần phát sinh định mức, gắn với một sự kiện |
| **Request** | Yêu cầu cấp phát do thư ký tạo, gồm nhiều dòng, nhiều người |
| **RequestLine** | Một dòng: 1 nhân viên × 1 item × 1 size |
| **Issue** | Một đợt cấp thực tế cho một RequestLine |
| **Thư ký** | Người tạo yêu cầu, thuộc phòng ban hoặc công trường |
| **HC** | Phòng Hành chính — người chốt số lượng và cấp phát |

---

## 3. VAI TRÒ & PHÂN QUYỀN

| Vai trò | Quyền |
|---|---|
| `SECRETARY` (Thư ký) | Tạo/sửa/gửi yêu cầu; xem nhân viên **trong phạm vi của mình**; xác nhận đã nhận hàng; nhập size |
| `ADMIN_HC` (Hành chính) | Xem mọi yêu cầu; chốt số lượng cấp; tạo đợt cấp; quản lý kho; xem mọi báo cáo |
| `MANAGER` | Chỉ xem báo cáo trong phạm vi của mình |
| `SYS_ADMIN` | Quản lý chính sách, combo, danh mục, phân quyền, đồng bộ Workday |

**BR-01.** Thư ký chỉ nhìn thấy nhân viên thuộc phạm vi được gán (phòng ban và/hoặc
công trường). Phạm vi này lưu trong bảng riêng, không suy ra từ Workday.

**BR-02.** Mọi thao tác thay đổi dữ liệu phải ghi `audit_log`:
ai, lúc nào, bảng nào, giá trị trước → sau.

---

## 4. QUY TẮC NGHIỆP VỤ ĐÃ CHỐT

### 4.1 Năm tài chính & chính sách

**BR-10.** Năm tài chính bắt đầu **01/07**, kết thúc **30/06**.
Quy ước đặt tên: FY của một ngày = năm dương lịch của ngày 30/06 gần nhất phía sau.
Ví dụ 21/09/2026 thuộc **FY2027**.

**BR-11.** Hệ thống hỗ trợ **nhiều chính sách theo thời gian**. Mỗi bản ghi chính sách
có `effective_from` và `effective_to`. Hiện có 2 bản:
- Chính sách cũ: đến hết **30/06/2025**
- Chính sách mới: từ **01/07/2025**

**BR-12.** ❌ **Cấm hardcode** bất kỳ con số định mức nào trong mã nguồn.
Toàn bộ định mức nằm trong bảng `uniform_policy_line`. Thêm chính sách mới phải
làm được bằng cách nhập dữ liệu, **không sửa code, không deploy lại**.

**BR-13.** Định mức **reset mỗi đầu năm tài chính**, **không cộng dồn**.
Phần chưa dùng của FY trước bị bỏ, không chuyển sang FY sau.

### 4.2 Engine định mức — mô hình BÙ CHO ĐỦ (top-up)

> ✅ **Đã được HC xác nhận ngày 21/09/2026** (phương án A). Bản trước của tài liệu này
> mô tả sai theo hướng cộng dồn — đã sửa.

**BR-20.** Định mức của một người trong một năm tài chính là **một con số tra bảng**,
không phải tổng của nhiều lần phát sinh:

```
dinh_muc[item] = tra_bang( chinh_sach, khoi, gioi_tinh, giai_doan, item )
```

**BR-21.** `giai_doan` xác định **khác nhau theo Khối**:

| Khối | Giai đoạn 1 | Giai đoạn 2 (định mức đầy đủ) |
|---|---|---|
| `VP`, `CTD` — CBNV Coteccons | Thử việc | **Chính thức** — khi ký HĐLĐ chính thức |
| `MAT_BAO` — NSDA thuê ngoài | **Đủ 01 tháng** làm việc | **Đủ 03 tháng** làm việc |

**BR-22.** Khi chuyển sang giai đoạn 2, định mức mới **thay thế** định mức giai đoạn 1.
Phần đã nhận ở giai đoạn 1 **được trừ vào** định mức mới → chỉ cấp bù phần còn thiếu.

> **Ví dụ chuẩn — HC xác nhận:**
> Anh A, khối CTD, Nam, chính sách mới.
> - Thử việc: định mức 2 thun + 1 sơ mi → đã nhận đủ.
> - Pass thử việc: định mức cả năm = 2 thun + 3 sơ mi.
> - **Còn được nhận: thun 2−2 = 0 · sơ mi 3−1 = 2 → nhận thêm 2 áo sơ mi.**
> - Tổng cả năm = **5 áo**.
>
> ❌ KHÔNG phải nhận thêm 2 thun + 3 sơ mi (tổng 8 áo).

**BR-23.** 🔴 Tính **theo từng món**, tuyệt đối không tính trên tổng số áo:

```
con_lai[item] = MAX( dinh_muc[item] + dieu_chinh[item]
                     − da_cap[item] − dang_cho[item], 0 )
```

Sai lầm hay gặp: lấy tổng định mức 5 trừ tổng đã cấp 3 rồi báo "còn 2 áo" —
người dùng không biết 2 áo đó là thun hay sơ mi, và có thể cấp sai loại.

**BR-24.** Nếu `da_cap[item] > dinh_muc[item]` → `con_lai = 0`, đánh cờ `is_over_issued`.
Không ra số âm, không tự động thu hồi.

**BR-25.** Màn hình tra cứu phải **giải thích được con số**: hiển thị đang áp chính sách
nào, khối / giới tính / giai đoạn nào, định mức bao nhiêu, đã cấp bao nhiêu, còn lại
bao nhiêu — **theo từng món**.

**BR-26.** Khi giai đoạn hoặc khối của một người thay đổi giữa năm, định mức
**tính lại ngay** theo giá trị mới. Phần đã cấp giữ nguyên, không thu hồi.

**BR-27.** Cách xác định giai đoạn cho CBNV Coteccons (khối VP / CTD), dựa trên
dữ liệu Workday — đã kiểm chứng bằng cách gọi API thật ngày 21/09/2026:

**Bước 1 — xác định ngày kết thúc thử việc có hiệu lực:**

```
ngay_ket_thuc = Extended_End_Date   nếu có          ← ƯU TIÊN
              = End_Date            nếu không có
```

🔴 **Bắt buộc ưu tiên `Extended_End_Date`.** Khảo sát 100 nhân viên cho thấy **33/65
trường hợp thử việc BỊ GIA HẠN** (có `Extended_End_Date`). Nếu chỉ dùng `End_Date`,
khoảng một nửa số người đang thử việc sẽ bị tính nhầm thành chính thức.

Nếu một người có **nhiều đợt thử việc** (tái tuyển), lấy bản ghi có `Effective_Date`
mới nhất.

**Bước 2 — suy ra giai đoạn:**

| Điều kiện | Giai đoạn |
|---|---|
| Có `ngay_ket_thuc` **và** hôm nay **>** ngày đó | `CHINH_THUC` |
| Có `ngay_ket_thuc` **và** hôm nay **≤** ngày đó | `THU_VIEC` |
| **Không có** dữ liệu thử việc | `CHINH_THUC` — *(xem OQ-33, chờ HC xác nhận)* |

**Đường dẫn dữ liệu trong Workday** (đã xác minh bằng API thật 21/09/2026):

```
Worker_Data/Employment_Data/Worker_Job_Data/Position_Data/
  Employee_Probation_Period_Summary_Data/Employee_Probation_Period_Detail_Data/
    Start_Date | End_Date | Extended_End_Date | Effective_Date
```
*(Bản tóm tắt `Worker_Status_Data/Probation_End_Date` KHÔNG phản ánh gia hạn — không dùng.)*

Số liệu khảo sát mẫu 100 nhân viên: 65 có bản ghi thử việc (33 trong đó bị gia hạn),
35 không có — đều là nhân viên vào làm 2003–2008, trước khi công ty dùng Workday.

**BR-28.** Khối `MAT_BAO` không dùng BR-27 — xác định giai đoạn theo **thời gian làm
việc** tính từ ngày vào làm: đủ 01 tháng → giai đoạn 1; đủ 03 tháng → giai đoạn 2.

**BR-29.** Xác định **Khối (VP / SITE)** tự động từ Workday, không nhập tay:

```
location_type = Business_Site_Summary_Data/Location_Type_Reference/ID[@type="Location_Type_ID"]
```

| Giá trị `Location_Type_ID` | Khối | Tỷ lệ (mẫu 500) |
|---|---|---|
| `Project_Site_(Active)` | **SITE** | 250 |
| `Project_Site_(Warranty)` | **SITE** *(chờ HC xác nhận — xem OQ-39)* | 36 |
| `Corporate_Office` | **VP** | 213 |
| `Regional_Branch` | **VP** | 1 |

Quy tắc: `Location_Type_ID` bắt đầu bằng `Project_Site` → SITE, còn lại → VP.
Giá trị lạ chưa có trong bảng → **báo lỗi rõ ràng và chặn**, không đoán.

Tên địa điểm hiển thị lấy từ `Business_Site_Summary_Data/Name`
(ví dụ: `Global City - Ho Chi Minh City`, `Long Thanh Airport - Dong Nai Province`).
Mẫu khảo sát có 95 địa điểm khác nhau trong 500 nhân viên.

**BR-30.** Xác định **Pháp nhân** từ Organization có `Organization_Type_ID = Company`:
`Coteccons Construction Joint Stock Company` hoặc
`Unicons Construction Investment Company Limited` (mẫu 500: 484 / 16).

**BR-31.** Workday **có** nhóm nhân sự đối tác: `Worker_Type = "CTD Partner"` — **111 người**.
Tuy nhiên **chưa xác nhận được đây có phải khối `MAT_BAO` hay không**: 70/111 người
làm ở văn phòng (không khớp hình dung về nhân sự công trường), mã của họ chủ yếu là
`S…` chứ không phải `MB…`. Nhóm mã `MB` (100 người) lại gần như toàn bộ là `Regular`
và chia đôi giữa Coteccons/Unicons. **Phải hỏi HR — xem OQ-44.**

**BR-33.** 🔴 **Chất lượng dữ liệu — nhân viên tuyển mới thiếu trường quan trọng.**
Số liệu toàn bộ 4.260 bản ghi (21/09/2026), theo tiền tố mã nhân viên:

| Nhóm | Số người | Có email | Có giới tính | Có dữ liệu thử việc |
|---|---|---|---|---|
| Mã số cũ | 3.410 | 99% | 99% | 59% |
| `S…` | 472 | 100% | 99% | 21% |
| **`EE…` (tuyển mới)** | **197** | **75%** 🔴 | **69%** 🔴 | 80% |
| `MB…` | 100 | 100% | 99% | 52% |
| `IC…` | 43 | 100% | 100% | 0% |

Hai hệ quả bắt buộc:

**(a)** Định mức phụ thuộc giới tính (BR-20). **31% nhân viên tuyển mới không có giới tính**
⇒ không tính được định mức cho chính nhóm cần cấp đồng phục nhiều nhất. Xem OQ-40.

**(b)** **25% nhân viên tuyển mới không có email** ⇒ màn hình U-01 **không được chỉ
cho tra bằng email**. Bắt buộc hỗ trợ tra bằng **mã nhân viên** và **họ tên**.
Xem OQ-45.

**BR-34.** ⭐ **Nguồn thứ hai xác định giai đoạn: loại hợp đồng hiện hành.**
Đã xác minh trên toàn bộ dữ liệu:

| Mã loại hợp đồng | Số bản ghi | Là loại gì | Bằng chứng (số hợp đồng) |
|---|---|---|---|
| `EMPLOYEE_CONTRACT_TYPE-6-10` | 1.112 | **HỢP ĐỒNG THỬ VIỆC** | 94% mang dạng `…/TV-HĐTV` |
| `EMPLOYEE_CONTRACT_TYPE-6-7` | 2.875 | HĐ lao động | 96% mang dạng `…/CT-HĐLĐ` |
| `EMPLOYEE_CONTRACT_TYPE-6-8` | 1.181 | HĐ lao động (loại 2) | 98% mang dạng `…/CT-HĐLĐ` |

Quy tắc bổ sung cho BR-27:
```
Lấy hợp đồng có Contract_Status = "Open" và Effective_Date MỚI NHẤT.
Nếu loại = TYPE-6-10  → THU_VIEC
Ngược lại              → CHINH_THUC
```

⚠️ Tổng bản ghi hợp đồng (5.309) **nhiều hơn** số nhân viên (4.260) vì một người có
nhiều hợp đồng theo thời gian. **Không được lấy bản ghi đầu tiên** — phải lọc như trên.

**BR-35.** Hai nguồn (BR-27 ngày thử việc và BR-34 loại hợp đồng) phải **đối chiếu chéo**.
Khi lệch nhau: lấy kết quả **an toàn hơn** (coi là `THU_VIEC`, cấp ít hơn) và ghi
cảnh báo vào báo cáo đồng bộ để HC kiểm tra. Không im lặng chọn một bên.

**BR-32.** Tenant Workday hiện dùng là **tenant triển khai (IMPL)**, có lẫn **dữ liệu
test**: `Dummy Company 1` (18 người), `Dummy Company for SIT`, `Dummy Cost Center 1`
(55), `Dummy SIT Top Sup Org` (50), mã `DEMO` / `Test` / `CONT`, tổ chức có chữ `TEST`.

Job đồng bộ **bắt buộc lọc bỏ** các bản ghi này. Danh sách quy tắc lọc phải nằm trong
cấu hình, không hardcode. Và con số 4.260 **không phải quy mô thật** —
phải lấy tenant PRODUCTION mới biết.

### 4.3 Luồng yêu cầu cấp phát

**BR-30.** Thư ký tạo yêu cầu bằng cách **nhập email nhân viên**. Hệ thống hiển thị ngay:
họ tên, mã NV, nhóm hợp đồng, khu vực (VP/Site), size đã lưu, và bảng
*định mức / đã cấp / còn lại* theo từng item của FY hiện tại.

**BR-31.** Thư ký chọn **combo** (một cú bấm ra nhiều dòng) hoặc chọn **từng item lẻ**.
Sau khi chọn xong cho một người, bấm "Thêm vào danh sách" rồi làm tiếp người khác.
Một yêu cầu có thể gồm **nhiều nhân viên và nhiều dòng**.

**BR-32.** Thư ký **chỉ đề xuất số lượng**. Người **chốt số lượng thực cấp là HC**.
Mỗi `RequestLine` giữ các con số:

| Cột | Ai ghi |
|---|---|
| `qty_requested` | Thư ký |
| `qty_approved` | HC |
| `qty_issued` | Hệ thống tự cộng từ các Issue |
| `qty_outstanding` | Tự tính = `qty_approved − qty_issued` |

**BR-33.** ❌ **Không** giữ hàng / không đặt chỗ tồn kho khi thư ký gửi yêu cầu.
Kho **chỉ bị trừ khi HC tạo Issue**.

**BR-34.** Cấp phát **nhiều đợt**. Khi kho không đủ, HC cấp được bao nhiêu thì tạo
Issue bấy nhiêu. Dòng nào còn `qty_outstanding > 0` thì nút **"Bổ sung"** vẫn hoạt động.
Đợt bổ sung tạo **Issue mới gắn vào RequestLine cũ**, ❌ **không tạo Request mới**.

**BR-35.** Khi hàng tới nơi, **thư ký bấm "Đã nhận"**. Lúc đó RequestLine chuyển
trạng thái `RECEIVED`. Khi mọi dòng của một Request đều `RECEIVED` hoặc `CANCELLED`
thì Request tự chuyển `CLOSED`.

**BR-36.** Nếu một yêu cầu ở trạng thái chờ thư ký xử lý quá **3 ngày**,
hệ thống gửi email nhắc, lặp lại mỗi 3 ngày. Không tính những ngày đang vận chuyển.

### 4.4 Size

**BR-40.** Size được **thư ký nhập lần đầu** và **lưu vào hồ sơ nhân viên**.
Các lần sau hệ thống tự điền, thư ký chỉ sửa khi cần.

**BR-41.** Màn hình chọn size phải hiển thị **bảng số đo tham chiếu** (ví dụ
M = ngực 96–100cm) ngay cạnh ô chọn, vì thư ký chọn hộ người khác nên dễ sai.

**BR-42.** Sửa size trên một dòng yêu cầu **chưa được HC chốt** → chỉ là sửa dữ liệu,
không ảnh hưởng định mức, không ảnh hưởng kho.

**BR-43.** Đổi size sau khi đã nhận hàng → *(xem Mục 11 — OQ-06)*.

### 4.5 Kho

**BR-50.** Tồn kho quản lý theo **Item × Size**, không gộp chung theo Item.

**BR-51.** Mọi biến động kho phải đi qua **một bảng giao dịch duy nhất**
(`uniform_stock_transaction`) với các loại: `RECEIPT` (nhập), `ISSUE` (xuất cấp),
`RETURN` (nhập trả), `ADJUST` (điều chỉnh kiểm kê).
Số tồn hiện tại **luôn phải bằng tổng các giao dịch** — không được có nơi nào
sửa trực tiếp số tồn.

**BR-52.** Không cho tồn kho xuống âm. Khi HC chốt vượt tồn → báo lỗi rõ ràng,
kèm số tồn thực tế.

---

## 5. MÔ HÌNH DỮ LIỆU ĐỀ XUẤT

> Tên bảng là gợi ý. **Phải điều chỉnh theo convention đang dùng trong repo**
> (xem kết quả khảo sát codebase trước khi tạo migration).

### 5.1 Danh mục

```
uniform_item              (id, code, name, has_size, unit, is_active)
uniform_size              (id, item_id, code, sort_order, measurement_note)
uniform_combo             (id, code, name, effective_from, effective_to, is_active)
uniform_combo_line        (id, combo_id, item_id, quantity)
```

### 5.2 Chính sách

```
uniform_policy            (id, code, name, effective_from, effective_to)
uniform_policy_line       (id, policy_id, employment_group, work_area,
                           grant_event, item_id, quantity)
```
- `employment_group`: THU_VIEC | CHINH_THUC | …  *(danh sách thực tế xem OQ-02)*
- `work_area`: VP | SITE
- `grant_event`: ONBOARD | PASS_PROBATION | FY_START

### 5.3 Nhân sự (đồng bộ từ Workday)

```
employee                  (id, workday_wid UNIQUE, employee_id, full_name, email,
                           gender, job_profile, management_level, employment_type,
                           employment_group, location_code, work_area,
                           hire_date, probation_end_date, contract_end_date,
                           is_active, synced_at)
employee_legacy_code      (id, employee_id, legacy_code, source, verified_by, verified_at)
employee_size_profile     (id, employee_id, item_id, size_id, updated_by, updated_at)
secretary_scope           (id, user_id, scope_type, scope_value)
```

> `workday_wid` là **khóa nối duy nhất** với Workday. `employee_id` chỉ để hiển thị.

### 5.4 Định mức

**Không có bảng lưu định mức của từng người.** Định mức luôn được **tra ra** từ
`uniform_policy_line` tại thời điểm tính (BR-20). Chỉ lưu các trường hợp ngoại lệ:

```
uniform_entitlement_adjustment
    (id, employee_id, fiscal_year, item_id, quantity, reason,
     approved_by_id, approved_at, note, created_at)
```
- `quantity` **dương** = cấp thêm ngoài định mức (áo hỏng do công việc, trường hợp đặc biệt)
- `quantity` **âm** = giảm trừ (hiếm, cần lý do)
- Bắt buộc có người duyệt — không ai tự thêm được
- Mọi bản ghi phải ghi `audit_log` (BR-02)

> Nếu cần tốc độ, làm materialized view có thể build lại từ đầu.
> ❌ Tuyệt đối không làm bảng số dư cho phép sửa tay.

### 5.5 Yêu cầu & cấp phát

```
uniform_request      (id, code, created_by, scope, status, submitted_at,
                      closed_at, note)
uniform_request_line (id, request_id, employee_id, item_id, size_id,
                      qty_requested, qty_approved, qty_issued, status)
uniform_issue        (id, request_line_id, batch_no, quantity, issued_by,
                      issued_at, stock_transaction_id, note)
uniform_receipt      (id, request_id, confirmed_by, confirmed_at, note)
```

### 5.6 Kho

```
uniform_stock_transaction (id, item_id, size_id, trx_type, quantity,
                           ref_type, ref_id, trx_date, created_by, note)
uniform_stock_balance     -- view, không phải bảng ghi trực tiếp
```

---

## 6. TRẠNG THÁI

### Request
```
DRAFT → SUBMITTED → IN_PROGRESS → PARTIALLY_ISSUED ⇄ IN_PROGRESS → COMPLETED → CLOSED
                                                                  ↘ CANCELLED
```

### RequestLine
```
PENDING → APPROVED → PARTIALLY_ISSUED → FULLY_ISSUED → RECEIVED
                   ↘ REJECTED                        ↘ CANCELLED
```

**BR-60.** Mỗi lần đổi trạng thái phải ghi vào bảng lịch sử trạng thái
(ai, lúc nào, từ đâu sang đâu, lý do).

---

## 7. MÀN HÌNH

| # | Màn hình | Vai trò | Ghi chú |
|---|---|---|---|
| U-01 | Tạo yêu cầu | Thư ký | Nhập email → hiện định mức → chọn combo/item → thêm vào list → gửi |
| U-02 | Yêu cầu của tôi | Thư ký | Danh sách + tiến độ cấp từng dòng |
| U-03 | Tra cứu nhân viên | Thư ký, HC | Hồ sơ, size, **lịch sử grant**, lịch sử cấp, ai tạo request, ai nhận |
| U-04 | Hộp yêu cầu đến | HC | Lọc theo trạng thái, độ trễ |
| U-05 | Chi tiết & cấp phát | HC | Từng dòng + tồn kho theo size + chốt SL + nút Bổ sung |
| U-06 | Xác nhận đã nhận | Thư ký | Bấm "Đã nhận" → đóng yêu cầu |
| U-07 | Kho | HC | Nhập kho, tồn theo Item×Size, lịch sử giao dịch |
| U-08 | Báo cáo | HC, Manager | Hiện trạng cấp phát theo FY; Xuất–Nhập–Tồn theo FY; xuất Excel |
| U-09 | Chính sách & Combo | Sys Admin | Khai báo, có ngày hiệu lực |
| U-10 | Đồng bộ Workday & Đối soát mã cũ | Sys Admin | Xem log đồng bộ, xử lý dòng không ghép được |

---

## 8. TÍCH HỢP WORKDAY

### 8.1 Thông tin kết nối

- Giao thức: **SOAP**, service `Human_Resources`, version **v46.1**
- Thao tác: `Get_Workers`
- Tenant hiện dùng là **tenant IMPL (sandbox)** — khi go-live phải đổi sang PROD
  và xin tài khoản tích hợp (ISU) riêng.

⚠️ **Bảo mật — bắt buộc:**
- ❌ Không hardcode username/password trong mã nguồn hoặc file cấu hình commit lên git.
- ✅ Đọc từ biến môi trường / secret manager.
- ✅ Thêm vào `.gitignore` mọi file chứa credential.
- ✅ Khi log request/response, **phải che** thẻ `<wsse:Password>`.

### 8.2 Response_Group cần bật

Chỉ bật đúng những cờ sau — **cấm bật** `Include_Compensation`, `Include_Benefit_*`,
`Include_Photo`, `Include_Worker_Documents` (dữ liệu nhạy cảm, không thuộc phạm vi):

```
Include_Reference
Include_Personal_Information
Include_Employment_Information
Include_Organizations
Include_Probation_Period_Data
Include_User_Account
```

### 8.3 Trường cần lấy

> ✅ **Đã xác minh bằng cách gọi API thật** ngày 21/09/2026 (script `workday_discover.py`),
> không phải phỏng đoán.
>
> ⚠️ Response của tenant này **không có thuộc tính `wd:Descriptor`** trên các thẻ
> `*_Reference` → bắt buộc lấy qua `<ID wd:type="...">` với đúng loại ID ghi dưới đây.
> Thêm `Include_Employee_Contract_Data` vào Response_Group ở Mục 8.2.

| Trường đích | Đường dẫn / cách lấy |
|---|---|
| `workday_wid` | `Worker_Reference/ID[@type="WID"]` |
| `employee_id` | `Worker_Reference/ID[@type="Employee_ID"]` — ⚠️ **hai định dạng cùng tồn tại**: `000023` (NV cũ) và `EE26003528` (NV mới). Xem OQ-34 |
| `full_name` | `Personal_Data/Name_Data/Legal_Name_Data/Name_Detail_Data/` → `Last_Name` + `Middle_Name` + `First_Name`. Có thêm `Local_Name_Detail_Data` (tên tiếng Việt có dấu) |
| `gender` | `Gender_Reference/ID[@type="Gender_Code"]` → `Male` / `Female` |
| `email` | `Personal_Data/Contact_Data/Email_Address_Data/Email_Address` |
| `hire_date` | `Worker_Status_Data/Hire_Date` (có thêm `Original_Hire_Date`, `First_Day_of_Work`) |
| `seniority_date` | `Worker_Status_Data/Seniority_Date` — dùng cho bậc thâm niên (OQ-23) |
| `is_active` | `Worker_Status_Data/Active` (1/0) · `Terminated` · `Termination_Date` |
| `probation_end_date` | `Position_Data/Employee_Probation_Period_Summary_Data/Employee_Probation_Period_Detail_Data/` → **`Extended_End_Date` nếu có**, ngược lại `End_Date` (BR-27) |
| `worker_type` | `Position_Data/Worker_Type_Reference/ID[@type="Employee_Type_ID"]` → `Regular` |
| `job_profile` | `Job_Profile_Summary_Data/Job_Profile_Name` + `Job_Profile_Reference/ID[@type="Job_Profile_ID"]` |
| `management_level` | `Job_Profile_Summary_Data/Management_Level_Reference/ID[@type="Management_Level_ID"]` → `8_L8` |
| `business_title` | `Position_Data/Business_Title` (tiếng Anh) · `Position_Title` (tiếng Việt) |
| `location_code` | `Business_Site_Summary_Data/Location_Reference/ID[@type="Location_ID"]` → `SO` |
| `location_name` | `Business_Site_Summary_Data/Name` → `Southern Region - Ho Chi Minh City` |
| **`location_type`** ⭐ | `Business_Site_Summary_Data/Location_Type_Reference/ID[@type="Location_Type_ID"]` → `Corporate_Office`. **Có thể dùng phân biệt VP / SITE tự động** |
| `company` | Trong `Worker_Organization_Data`, tìm Organization có `Organization_Type_ID` = Company → `Organization_Name` + `Company_Reference_ID` (vd `CTDGROUP_0001`). Dùng tách Coteccons / Unicons (OQ-27) |
| `cost_center` | Organization có `Organization_Type_ID = Cost_Center` → `Organization_Name`, `Organization_Code` |
| `contract_end_date` | `Employee_Contracts_Data/Employee_Contract_Data/Contract_End_Date` — chỉ 2/100 người có, phần lớn HĐ không thời hạn |
| `contract_type` | `Employee_Contract_Data/Contract_Type_Reference/ID[@type="Employee_Contract_Type_ID"]` → mã dạng `EMPLOYEE_CONTRACT_TYPE-6-8`, không đọc được, cần bảng tra riêng |

**Trường CÓ trong response nhưng CẤM ghi vào database** (nhạy cảm, ngoài phạm vi):
`Birth_Date`, `National_ID`, `Passport_ID`, `Address_Data`, `Phone_Data`,
`Marital_Status`, `Religion_Reference`, `Ethnicity_Reference`, `Pay_Rate_Type`,
`Tobacco_Use`, `Leave_Status_Data`.

### 8.4 Quy tắc kỹ thuật

**BR-70.** Phải **phân trang đầy đủ**: đọc `Total_Pages` rồi lặp cho đến hết.
`Count` để 100–200. ❌ Không được chỉ gọi page 1.

**BR-71.** Đồng bộ **toàn bộ mỗi đêm**, cộng một nút "Đồng bộ ngay" cho admin bấm.
Không làm realtime ở giai đoạn 1.

**BR-72.** Mỗi lần đồng bộ ghi một bản ghi log: thời gian, số bản ghi đọc được,
số tạo mới, số cập nhật, số lỗi, danh sách lỗi.

**BR-73.** Đồng bộ **không bao giờ xóa** bản ghi nhân viên. Người rời công ty chỉ
đặt `is_active = false`, giữ nguyên lịch sử cấp phát.

**BR-74.** Nếu một cờ được bật mà dữ liệu vẫn rỗng → nhiều khả năng là do phân quyền
của tài khoản ISU trên Workday, không phải lỗi code. Ghi log rõ để phân biệt.

---

## 9. CHUYỂN ĐỔI DỮ LIỆU CŨ

**BR-80.** Dữ liệu lịch sử cấp phát từ **01/07/2025** (đầu FY2026) nằm trong file
Excel của HC, dùng **mã nhân viên cũ**. Mã cũ **không có trong Workday**.

**BR-81.** Quy trình ghép, theo thứ tự ưu tiên:
```
1. email
2. họ tên + phòng ban
3. họ tên
```
**BR-82.** Dòng nào không ghép được → đưa vào hàng chờ, hiển thị trên màn hình U-10
để HC xác nhận thủ công. ❌ Cấm bỏ qua im lặng.

**BR-83.** Kết quả ghép lưu vào bảng `employee_legacy_code`, có ghi ai xác nhận và
lúc nào. ❌ Không để bảng ánh xạ ở dạng file Excel rời.

**BR-84.** Dữ liệu cũ nhập vào dưới dạng **grant + issue đã hoàn tất** của FY tương ứng,
để công thức BR-23 vẫn đúng. Người đã cấp vượt định mức → `is_over_issued = true`,
`con_lai = 0` (BR-24).

---

## 10. BỘ KỊCH BẢN KIỂM THỬ BẮT BUỘC

Engine định mức **phải có unit test** phủ hết các kịch bản sau. Viết test **trước** khi viết code.

| Mã | Kịch bản | Kết quả mong đợi |
|---|---|---|
| TC-01 | CTD Nam, chính sách mới, đang thử việc. Định mức 2 thun + 1 sơ mi | `con_lai`: thun **2**, sơ mi **1** |
| TC-02 | Cấp đủ 2 thun + 1 sơ mi | `con_lai`: thun **0**, sơ mi **0** |
| TC-03 | 🔴 Pass thử việc → định mức cả năm 2 thun + 3 sơ mi | `con_lai`: thun **0**, sơ mi **2**. ❌ Sai nếu ra thun 2 / sơ mi 3 |
| TC-03b | Mắt Bão Nam, chính sách cũ. Đủ 1 tháng nhận 1 thun + 1 sơ mi; đủ 3 tháng định mức 2 thun + 2 sơ mi | `con_lai`: thun **1**, sơ mi **1**. Tổng cả năm 4 áo — khớp Công văn 2472/2024 |
| TC-03c | Nữ bất kỳ khối nào | `dinh_muc[so_mi] = 0` — không được cấp sơ mi |
| TC-04 | Kho chỉ còn 4, HC chốt cấp 4 | `qty_outstanding=2`, nút Bổ sung hoạt động |
| TC-05 | Đợt bổ sung cấp nốt 2 | `qty_outstanding=0`, dòng → `FULLY_ISSUED` |
| TC-06 | Mọi dòng `RECEIVED` | Request → `CLOSED` |
| TC-07 | Sang 01/07/2027 (FY2028) | Grant mới theo gói Thường niên; `da_cap` của FY mới = 0 |
| TC-08 | FY2027 chỉ nhận 3/6 áo, sang FY2028 | FY2028 `tong_quyen=6` (**không phải 9** — BR-13) |
| TC-09 | Dữ liệu cũ: đã cấp 8, định mức 6 | `con_lai=0`, `is_over_issued=true`, không âm |
| TC-10 | Request gồm 3 người × 2 item | Mỗi dòng cấp/đóng độc lập, không ảnh hưởng nhau |
| TC-11 | HC chốt số lượng vượt tồn kho | Báo lỗi, không tạo Issue, tồn kho không đổi |
| TC-12 | Hai yêu cầu cùng xin size L, tồn = 1 | Không giữ hàng (BR-33); HC chốt cái nào trước thì trừ cái đó |

---

## 11. ⛔ ĐIỂM CHƯA CHỐT — CẤM TỰ QUYẾT

> Đây là các câu hỏi đang chờ Phòng Hành chính và Nhân sự trả lời.
> AI agent **không được tự chọn phương án**. Khi chạm vào, để thành cấu hình có
> giá trị mặc định và ghi `// TODO(BUSINESS): OQ-xx`, rồi báo lại trong phần tóm tắt.

| Mã | Câu hỏi | Ảnh hưởng | Hỏi ai |
|---|---|---|---|
| ~~OQ-01~~ ✅ | ~~Trạng thái thử việc ghi ở đâu trong Workday?~~ → **ĐÃ GỠ 21/09/2026** bằng cách gọi thử API. Workday CÓ `Probation_Start_Date` và `Probation_End_Date` (lưu từ 2003). Xem BR-27 | — | — |
| **OQ-33** | 35% nhân viên **không có** bản ghi thử việc — toàn người vào làm 2003–2008, đang làm việc. Xác nhận quy tắc: không có dữ liệu thử việc ⇒ coi là **CHÍNH THỨC**? | Nếu sai, 35% nhân viên bị tính nhầm sang thử việc và cấp thiếu áo | HC + HR |
| **OQ-34** | Mã nhân viên trong Workday có **2 định dạng**: `000023` (NV cũ) và `EE26003528` (NV mới). Vậy **NV cũ giữ nguyên mã cũ** làm Employee_ID phải không? Nếu đúng thì file Excel của HC ghép thẳng được, không cần bảng ánh xạ tay | Có thể **xoá bỏ toàn bộ công việc đối soát mã cũ** (BR-80 → BR-84) | HR + HC |
| **OQ-35** | Mỗi nhân viên đều có một `Custom_ID` (loại `CUSTOM_ID_TYPE-6-3`, 100/100 người). Đó là mã gì — có phải mã nhân viên cũ không? | Nguồn ánh xạ mã cũ | HR / Workday admin |
| **OQ-36** | Thử việc **bị gia hạn** ở 48/372 trường hợp (13%). Gia hạn là bình thường hay bất thường? Có trường hợp **không đạt** thử việc không, và Workday ghi ở đâu? | Quy tắc BR-27 | HR |
| **OQ-37** 🔴 | **Unicons** có trong cùng tenant Workday (≈3%, ~136 người) và quy định HR-RE.1400 ghi áp dụng cho cả Coteccons lẫn Unicons — nhưng bảng định mức của HC **không có dòng nào cho Unicons**. Unicons dùng chung định mức với CTD, hay có bảng riêng? | Thiếu định mức cho cả một pháp nhân | HC |
| **OQ-38** 🔴 | Workday có nhóm tổ chức tên **"Blue Worker Without Email"** — công nhân không có email. Nhóm này bao nhiêu người? Họ có được cấp đồng phục không? Nếu có thì thư ký tra bằng gì thay cho email? | Luồng chính U-01 "gõ email → hiện định mức" không chạy được cho nhóm này | HC + HR |
| **OQ-39** | `Project_Site_(Warranty)` (công trình đang bảo hành) và `Warehouse` (3 người) tính là **SITE** hay **VP**? | BR-29 | HC |
| **OQ-40** 🔴🔴 | **31% nhân viên tuyển mới (mã `EE…`) không có giới tính trong Workday.** Định mức phụ thuộc giới tính ⇒ không tính được cho chính nhóm cần cấp nhiều nhất. Giải pháp: (a) HR bổ sung vào Workday, hay (b) app cho phép HC nhập bù? | Chặn cấp phát cho nhân viên mới | HR + HC |
| **OQ-44** 🔴 | Khối `MAT_BAO` nằm ở đâu trong Workday? Loại `CTD Partner` (111 người, 70 ở VP, mã `S…`) có phải Mắt Bão không? Vậy nhóm mã `MB…` (100 người, `Regular`, chia đôi Coteccons/Unicons) là gì? | Nhận diện khối để áp đúng định mức | HR |
| **OQ-45** 🔴 | **25% nhân viên tuyển mới không có email.** Ngoài email, thư ký tra nhân viên bằng gì — mã nhân viên, họ tên, hay cả hai? | Đổi thiết kế màn hình U-01 | HC |
| **OQ-46** | `EMPLOYEE_CONTRACT_TYPE-6-7` và `-6-8` **đều là HĐ lao động** — khác nhau thế nào (xác định thời hạn / không xác định thời hạn)? | Làm rõ BR-34 | HR |
| **OQ-47** | Nhóm `IC…` (43 người) **không ai có dữ liệu thử việc** (0%) nhưng có đủ email và giới tính. Nhóm này là gì? | Phân loại | HR |
| **OQ-41** 🔴 | Tenant IMPL có dữ liệu test lẫn vào. Khi nào có **endpoint + tài khoản ISU cho tenant PRODUCTION**? Quy tắc lọc dữ liệu test ở IMPL là gì? | Không có PROD thì không go-live được; số liệu quy mô hiện tại không đáng tin | IT / Workday admin |
| **OQ-42** | Có **5 nhóm tiền tố mã nhân viên lạ**: `S000`–`S020` (~370 người), `IC00` (43), `SITE` (22), `SC00` (1), `VSOL` (5). Đây là nhóm nhân sự gì? Có được cấp đồng phục không? Thuộc khối nào? | Phân loại khối & định mức | HR |
| **OQ-43** | Có **3 loại hợp đồng** (`EMPLOYEE_CONTRACT_TYPE-6-7 / -6-8 / -6-10`). Số hợp đồng cho thấy có cả `…/CT-HĐLĐ` và `…/TV-HĐTV` (hợp đồng thử việc). Ba mã đó tương ứng loại hợp đồng nào? | Nguồn thứ 2 xác định thử việc/chính thức, đối chiếu chéo với BR-27 | HR |
| **OQ-02** | Danh sách nhóm hợp đồng chính xác có những giá trị nào? | Bảng chính sách | HC + HR |
| **OQ-03** | Từng công trường có được khai thành Location riêng trong Workday không? Nếu không thì xác định VP/Site bằng cách nào? | Áp định mức sai/đúng | HR |
| **OQ-04** | Danh sách combo và định mức cụ thể của chính sách cũ & mới? | Dữ liệu khởi tạo | HC |
| **OQ-05** | Luân chuyển VP ↔ Site giữa năm thì định mức xử lý ra sao? | `EV_TRANSFER` | HC |
| **OQ-06** | Có cho đổi size sau khi nhận không? Điều kiện, thời hạn? Áo đổi về có tái sử dụng được không? | Màn hình + kho | HC |
| **OQ-07** | Pass thử việc sát ngày 30/06 thì có được nhận tiếp gói thường niên của FY mới ngay 01/07 không? | Rủi ro cấp trùng | HC |
| **OQ-08** | Định mức phát sinh ở FY cũ nhưng giao ở FY mới thì tính vào FY nào? Nợ có bị xóa khi reset không? | Báo cáo + reset | HC + Kế toán |
| **OQ-09** | Người vào làm giữa năm có được gói Thường niên của FY đó không, hay chỉ gói Onboard? | Engine định mức | HC |
| **OQ-10** | Có cần ký nhận tới từng nhân viên không, hay chỉ cần thư ký xác nhận theo lô? | Chứng từ | HC |
| **OQ-11** | Phạm vi vật phẩm: chỉ áo, hay gồm cả sổ tay / văn phòng phẩm? | Danh mục | HC |
| **OQ-12** | `Management Level` (L1, L2, L3…) có ảnh hưởng đến định mức không? | Thêm một chiều cho bảng chính sách | HC |
| **OQ-13** | Có thu hồi đồng phục khi nghỉ việc không? | Phạm vi giai đoạn 1 | HC |
| **OQ-14** | Nhân sự thời vụ và nhà thầu phụ có được cấp không? Họ có trong Workday không? | Nguồn dữ liệu | HC + HR |

---

## 12. NGUYÊN TẮC KỸ THUẬT BẮT BUỘC

1. **Tái sử dụng trước, tạo mới sau.** Repo đã có `requests`, `workflow`, `assets`,
   `auth`, `ui`. Phải khảo sát và tái sử dụng khung có sẵn. Nếu quyết định làm mới,
   phải nêu lý do bằng văn bản.
2. **Tuân thủ convention của repo**: cách đặt tên, cấu trúc thư mục, cách viết
   migration, cách khai báo route/service, cách xử lý lỗi, cách viết test.
   Không mang phong cách khác vào.
3. **Không hardcode**: định mức, ngày bắt đầu năm tài chính, số ngày nhắc mail,
   mã trạng thái — tất cả đều là cấu hình hoặc dữ liệu.
4. **Migration phải chạy ngược được** (có `down`).
5. **Test trước cho engine định mức** — dùng bộ TC ở Mục 10.
6. **Không dữ liệu nhạy cảm**: không lấy, không lưu, không log lương, phúc lợi, ảnh.
   CCCD chỉ lấy khi được duyệt riêng.
7. **Che credential trong log.**
8. Mọi thay đổi đi theo **branch riêng + pull request**, không commit thẳng vào nhánh chính.

---

*Hết. Mọi thắc mắc nghiệp vụ gửi về người phụ trách dự án trước khi tự quyết định.*
