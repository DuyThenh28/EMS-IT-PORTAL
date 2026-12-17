# QUYẾT ĐỊNH ĐÃ CHỐT — đối chiếu văn bản gốc & họp Hành chính

> **Nguồn:** ảnh chụp BẢNG-A, BẢNG-B, Thông báo 2430/2024, Công văn 2472/2024,
> Quy định HR-RE.1400 rev 01, và ghi chép buổi làm việc trực tiếp với HC.
> **Ngày đối chiếu:** 22/09/2026 · **Người cung cấp:** Thy
> Bản này thay thế các mục tương ứng trong `05-policy-data.md` §7 và
> `00-uniform-business-spec.md` Mục 11.

---

## 1. BẢNG ĐỊNH MỨC — ĐÃ ĐỐI CHIẾU, KHỚP 100%

Toàn bộ 24 dòng của hai bảng đã được so từng ô với bản gốc. **Không có sai lệch nào.**
Số liệu trong `prisma/seed-uniform.ts` đúng như HC cung cấp, và được khoá lại bằng
bộ kiểm thử `uniform-entitlement.selfcheck.ts` (mục "ĐỐI CHIẾU BẢNG GỐC CỦA HC") —
ai sửa nhầm một con số thì test đỏ ngay.

### 1.1 Hai ô trước đây đánh dấu nghi vấn → ĐÃ XÁC NHẬN

Bản trước đọc VB-3 từ ảnh mờ nên để cờ ⚠️. Ảnh rõ nét đã gỡ:

| Ô | Giá trị đã seed | Bản gốc HR-RE.1400 rev 01 | Kết luận |
|---|---|---|---|
| Văn phòng · Nam · Chính thức | 1 thun + 1 sơ mi | *"1 áo thun / 1 áo sơ mi"* | ✅ đúng |
| Công trường · Nam · Chính thức | 2 thun + 3 sơ mi | *"2 áo thun / 3 áo sơ mi"* | ✅ đúng |

Hai cờ ⚠️ đã được gỡ khỏi seed.

### 1.2 Đối chiếu chéo với văn bản gốc

| Dòng | BẢNG | Văn bản gốc | Khớp |
|---|---|---|---|
| VP Nam chính thức (cũ) = 5 | A | VB-1: *"05 áo (tối đa 03 áo sơ mi)"* | ✅ |
| CT Nam chính thức (cũ) = 6 | A | VB-1: *"06 áo (tối đa 04 áo sơ mi)"* | ✅ |
| VP Nữ = 1 thun · CT Nữ = 2 thun | A, B | VB-1 và VB-3 | ✅ |
| Mắt Bão Nam chính thức (cũ) = 4 | A | VB-2: *"Tổng định mức: 04 áo (02 sơ mi & 02 thun)"* | ✅ |
| Mắt Bão Nữ chính thức (cũ) = 2 | A | VB-2: *"02 áo (thun)"* | ✅ |
| CT Nam thử việc (mới) = 3 | B | VB-3: *"tối đa 3 áo (2 thun & 1 sơ mi) khi thử việc"* | ✅ |

---

## 2. CÂU HỎI MỞ ĐÃ ĐƯỢC GỠ

| Mã | Câu hỏi | Kết luận | Đã cài đặt ở |
|---|---|---|---|
| **OQ-31** ✅ | Người onboard trước 01/07/2025 áp chính sách cũ vĩnh viễn hay chuyển sang mới? | **Trước 01/07/2025 → chính sách cũ trong FY2026 (năm chuyển tiếp); từ FY2027 thường niên → chính sách mới.** Sửa 01/10/2026: `BY_FISCAL_YEAR` sai ở FY2026 — file HC `UNC - DONG PHUC - MASTER` cấp cho người vào trước mốc theo bảng cũ (nam công trường 3 thun + 3 sơ mi). Chiến lược mặc định mới `HIRE_DATE_TRANSITION` | `lib/uniform-constants.ts` · `uniform-policy.service.ts` · `uniform-policy.selfcheck.ts` |
| **OQ-37 / OQ-27** 🔴 | Unicons dùng chung định mức hay có bảng riêng? | **Dùng chung.** VB-3 mục II: *"Áp dụng cho toàn bộ CBNV ở Coteccons và Unicons"*. Các nhóm để `legalEntity = "*"` nên đã bao cả hai pháp nhân | `prisma/seed-uniform.ts` |
| **OQ-11** | Phạm vi vật phẩm: chỉ áo hay gồm sổ tay / VPP? | **Có sổ tay.** HC: *"áo + sổ"*, *"phát sổ thêm thì tạo request"* | Danh mục có `SOTAY` |
| **OQ-25** | Bảo hộ lao động có trong phạm vi không? | **Có, theo VB-3**: giày / nón / áo phản quang, mỗi thứ 1/năm. Khối Văn phòng *"chỉ đăng ký theo nhu cầu"* — trong hệ thống này không có gì tự cấp, mọi thứ đều qua yêu cầu của thư ký, nên "có định mức nhưng phải đăng ký" khớp đúng ngữ nghĩa đó | Danh mục + chính sách mới |
| **OQ-09** | Người vào làm giữa năm có được gói thường niên đầy đủ không? | **Có, tính đủ 12 tháng, không chia theo tỷ lệ.** HC: *"người onboard thì cứ tính theo 12 tháng"* | Đúng hành vi mặc định của engine |
| **BR-36** (phần chưa rõ) | *"Không tính những ngày đang vận chuyển"* đo bằng gì? | **Trừ 24h giao hàng.** HC: *"nhắc lại mail 3 ngày/lần, trừ 24h giao hàng"*. Đồng hồ nhắc khởi động lại từ *lần cấp hàng gần nhất + 24h* | `lib/uniform-reminder.ts` + selfcheck |
| **BR-35** (xác nhận) | Xác nhận nhận hàng có đóng yêu cầu luôn không? | **Có.** HC: *"thư ký xác nhận hàng thì đồng thời đóng yêu cầu luôn"* | Đã có sẵn từ đầu |

---

## 3. YÊU CẦU MỚI TỪ BUỔI HỌP — ĐÃ CÀI ĐẶT

### 3.1 🔴 Hiện trạng cấp phát: **đủ / cần bổ sung / cấp dư**

HC nêu đích danh ba nhóm này. Đây là câu hỏi vận hành hằng ngày của họ: *ai còn thiếu áo?*

Hệ thống thêm nhóm thứ tư **"chưa cấp"** để tách người chưa nhận gì khỏi người đã
nhận một phần — hai nhóm này cần hành động khác nhau.

| Trạng thái | Điều kiện | Ý nghĩa vận hành |
|---|---|---|
| `CHUA_CAP` | chưa nhận món nào | cần làm ngay |
| `CAN_BO_SUNG` | đã nhận một phần | cần cấp nốt |
| `DU` | nhận đủ định mức | không cần làm gì |
| `CAP_DU` | nhận vượt định mức | bất thường, HC kiểm tra trước tiên |

**Hai quyết định thiết kế đáng lưu ý:**

1. **Dòng đang chờ cấp KHÔNG tính là đã xong.** Một dòng đã được HC chốt nhưng
   chưa giao thì người đó vẫn chưa có áo. Nếu tính là xong, HC sẽ tưởng đã lo
   xong trong khi hàng chưa tới tay. *(có test khoá lại)*
2. **Luôn nêu TÊN MÓN, không chỉ con số.** "Còn thiếu 2" vô dụng nếu không biết
   2 cái đó là thun hay sơ mi — và dẫn tới cấp sai loại (BR-23).

### 3.2 🔴 Chi tiết lịch sử — gom theo **năm tài chính**

Đây là phần HC yêu cầu thiết kế tối ưu. Kết luận: **không dùng danh sách phẳng.**

*Lý do:* định mức reset mỗi năm tài chính (BR-13) và chính sách đổi theo thời gian
(BR-11). Một danh sách phẳng khiến người xem cộng nhầm số của hai năm khác chính
sách vào nhau — thấy "đã nhận 11 áo" mà không biết đó là 6 áo FY2026 theo chính
sách cũ cộng 5 áo FY2027 theo chính sách mới.

Mỗi khối năm tài chính vì vậy **tự mang theo đủ ngữ cảnh của nó**:

```
┌ Hồ sơ nhân viên ──────────────────────────────────────────────┐
│ Tên · mã · email        [Đủ] [Công trường] [Nam] [Chính thức] │
│ Ngày vào làm · ngày chính thức · tổng đã nhận mọi năm          │
└───────────────────────────────────────────────────────────────┘
┌ Hiện trạng năm nay — FY2027 ──────────────────────────────────┐
│ [Cần bổ sung]  còn thiếu 2 (Áo sơ mi)                         │
└───────────────────────────────────────────────────────────────┘

▼ FY2027 (01/07/2026 – 30/06/2027)     Chính sách mới    đã nhận 3  [Cần bổ sung]
    Vật phẩm   Định mức  Đã nhận  Đang chờ  Còn nhận  Hiện trạng
    Áo thun        2        2        —         0       [Đủ]
    Áo sơ mi       3        1        —         2       [Cần bổ sung]
    Tra theo Công trường · Nam · Chính thức — còn lại = MAX(...) tính theo TỪNG MÓN

    Lịch sử cấp phát
    ├ Áo thun · size L · đề xuất 2        DP-260815-A1B2 · tạo 15/08 bởi Nguyễn B
    │   └ Đợt 1 · 2 cái · 20/08/2026 14:30 · Trần C cấp
    └ Áo sơ mi · size M · đề xuất 1       DP-260920-C3D4 · tạo 20/09 bởi Nguyễn B
        └ Đợt 1 · 1 cái · 22/09/2026 09:15 · Trần C cấp

▶ FY2026 (01/07/2025 – 30/06/2026)     Chính sách mới    đã nhận 5  [Đủ]
```

Năm mới nhất mở sẵn, các năm cũ gập lại — mở khi cần truy ngược.

### 3.3 Combo onboard gồm cả sổ tay

HC: *"bấm gửi request (vị trí ở văn phòng hay site, áo + sổ)"* ⇒ combo onboard
gồm áo + sổ tay. Thêm combo **Bảo hộ lao động** (giày + nón + áo phản quang) cho
khối công trường.

Combo chỉ là phím tắt nhập liệu — engine vẫn chặn nếu vượt định mức (BR-23), không
phải đường vòng.

### 3.4 Size theo từng món

Giày bảo hộ dùng số **38–44**, áo dùng **S–3XL**, sổ tay và nón **không có size**.
Trước đây mọi món dùng chung một bộ size, sẽ đẻ ra "giày size XL".

---

## 4. CÁC QUYẾT ĐỊNH TÔI TỰ CHỐT (Thy uỷ quyền 22/09/2026)

Những mục trước đây để "chờ HC". Đã chốt theo căn cứ văn bản gốc và đưa vào code.
**Mọi quyết định đều đổi được bằng dữ liệu hoặc cấu hình, không phải sửa code** —
HC muốn khác thì báo, sửa nhanh.

### 4.1 Bảng số đo tham chiếu (BR-41) — ĐÃ CÓ

Nạp thang chuẩn ngành may mặc Việt Nam vào seed.

| Size | Ghi chú hiển thị cạnh ô chọn |
|---|---|
| S | Cao 1m55–1m62 · nặng 48–55kg (ngực 86–90cm) |
| M | Cao 1m62–1m68 · nặng 55–62kg (ngực 90–94cm) |
| L | Cao 1m68–1m73 · nặng 62–70kg (ngực 94–99cm) |
| XL | Cao 1m73–1m78 · nặng 70–78kg (ngực 99–104cm) |
| 2XL | Cao 1m78–1m83 · nặng 78–88kg (ngực 104–110cm) |
| 3XL | Cao trên 1m83 · nặng 88–98kg (ngực 110–116cm) |
| Giày 38–44 | Dài bàn chân 24,0 → 27,0cm |

🔑 **Vì sao dẫn đầu bằng chiều cao & cân nặng, không phải vòng ngực.** BR-41 tồn
tại vì *"thư ký chọn hộ người khác nên dễ sai"*. Một thư ký **không** biết vòng ngực
của đồng nghiệp, nhưng biết người đó cao gầy hay thấp đậm. Vòng ngực để trong
ngoặc cho nhà may đối chiếu.

⚠️ Đây là thang chuẩn ngành, **chưa phải bảng của nhà may Coteccons**. Khi HC có
bảng chính thức thì sửa thẳng trên màn hình danh mục, không cần chạy lại seed.

Size cũng được tách theo từng món: giày đánh số 38–44, áo dùng S–3XL, sổ tay và
nón không có size. Trước đây dùng chung một bộ sẽ đẻ ra "giày size XL".

### 4.2 OQ-23 — Bậc thâm niên ≥ 2 năm: ĐƯA VÀO HỆ THỐNG

Thông báo 2430/2024 chia CBNV Nam làm hai bậc; BẢNG-A chỉ có bậc dưới.

| Bậc | Định mức theo VB-1 |
|---|---|
| Thâm niên < 2 năm | VP 05 áo (tối đa 03 sơ mi) · CT 06 áo (tối đa 04 sơ mi) |
| Thâm niên ≥ 2 năm | Đăng ký theo nhu cầu, **không quá 03 áo** (tối đa 02 sơ mi) |

**Quyết định: khai đủ cả hai bậc.** Bỏ bậc trên thì người thâm niên bị tính 5–6 áo
thay vì 3 — sai gần gấp đôi ở toàn bộ dữ liệu lịch sử FY2025.

Cài đặt: thêm chiều `seniorityTier` vào bảng nhóm chính sách, hoạt động y hệt chiều
pháp nhân đã có (`"*"` = không phân biệt, dòng khai đích danh thắng dòng dùng chung).
Chính sách mới để `"*"` vì HR-RE.1400 đã bỏ bậc này. Thâm niên tính từ ngày vào làm;
không biết ngày vào làm mà chính sách lại phân bậc ⇒ **chặn kèm thông báo**, không đoán.

### 4.3 OQ-26 — Trần tổng hay cố định theo món: **CẢ HAI, tuỳ chính sách**

Đây là câu quan trọng nhất của §7 bản cũ. Câu trả lời khác nhau theo từng chính sách,
và cả hai đều đọc thẳng từ cách văn bản diễn đạt:

| Chính sách | Văn bản viết thế nào | Chế độ |
|---|---|---|
| **Cũ** (TB 2430/2024) | *"05 áo (tối đa 03 áo sơ mi)"* · *"06 áo (tối đa 04 áo sơ mi)"* · *"không quá 03 áo (tối đa 02 áo sơ mi)"* | **TRẦN TỔNG** cho CBNV Nam chính thức |
| **Mới** (HR-RE.1400) | *"1 áo thun / 1 áo sơ mi"* · *"2 áo thun / 3 áo sơ mi"* — số rời, không còn chữ "tối đa" | **CỐ ĐỊNH THEO MÓN** |
| **Mắt Bão** (CV 2472) | *"04 áo (02 sơ mi & 02 thun)"* — nêu rõ cơ cấu | **CỐ ĐỊNH THEO MÓN** |

Tổng của chế độ trần tổng **khớp đúng tổng của BẢNG-A**; khác biệt duy nhất là cho
phép tự chọn cơ cấu trong trần — đúng chữ *"đăng ký theo nhu cầu"* của văn bản.

Nhóm nữ và nhóm thử việc giữ cố định theo món vì văn bản nêu rõ số từng loại.

### 4.4 OQ-32 — Mắt Bão: THEO BẢNG-B

BẢNG-B cho Mắt Bão bằng **đúng** khối công trường trên cả 4 dòng (thử việc 2+1,
chính thức 2+3). Sự trùng khớp nhất quán này đọc như một quyết định có chủ đích —
từ 01/07/2025 NSDA làm ở công trường hưởng như CBNV công trường — chứ không giống
lỗi đánh máy. Công văn 2472 (4 áo) coi như đã bị thay thế từ mốc đó.

Vẫn ghi `sourceNote` trên từng dòng để HC thấy mà quyết lại nếu sai.

**Bổ sung:** thêm mốc **đủ 01 tháng** cho khối này. Công văn 2472 ghi định mức bắt
đầu *"đủ 01 tháng"*; trước đó **chưa phát sinh định mức**. Hệ thống chặn kèm thông
báo rõ thay vì hiện bảng toàn số 0 (dễ khiến thư ký tưởng đã hết suất).

### 4.5 Bảo hộ lao động — ĐƯA VÀO CHÍNH SÁCH MỚI

VB-3 quy định định mức hàng năm: giày 1 + nón 1 + áo phản quang 1, cho cả Văn phòng
và Công trường. Ghi chú *"CBNV Khối Văn phòng chỉ đăng ký trang bị bảo hộ theo nhu
cầu"* khớp đúng cách hệ thống vận hành: **không món nào tự cấp**, mọi thứ đều qua
yêu cầu của thư ký. Nên "có định mức nhưng phải đăng ký" là đúng nguyên trạng.

Thêm combo **Bảo hộ lao động** để bấm một lần ra cả ba món.

### 4.6 Sổ tay — VÀO DANH MỤC, VÀO COMBO ONBOARD

HC: *"áo + sổ"*. Các combo onboard giờ gồm áo + sổ tay.

---

## 5. 🔴 CẤP PHÁT SINH — thiết kế cho "phát sổ thêm, đính kèm hình ảnh, msg"

> **⚠️ ĐÃ THAY (Thy 26/10/2026):** thư ký **không còn** xin cấp phát sinh trong yêu cầu. Cấp vượt
> định mức chỉ còn một đường: **HC nhập ở trang Cấp phát sinh** (`/uniform/extra`), không tính vào
> định mức. Luồng bên dưới chỉ còn để đọc lại các yêu cầu cũ (HC vẫn chốt được dòng phát sinh cũ đang chờ).
> Xem mục "Chốt ngày 26/10/2026" cuối file.

Đây là phần Thy giao tôi tự quyết. Bài toán thật: **định mức hết không có nghĩa là
không được cấp nữa.** Áo rách do công việc, mất sổ, đổi vị trí công tác đều là ca
có thật. Chặn cứng sẽ đẩy HC quay lại làm tay ngoài hệ thống, và hệ thống mất luôn
dấu vết — đúng cái bệnh mà dự án này sinh ra để chữa.

### Luồng đã cài đặt

```
Thư ký bật ô "Cấp phát sinh"
   ├─ bắt buộc: LÝ DO (ví dụ "áo rách do va quẹt giàn giáo ngày 12/09")
   └─ bắt buộc: ≥ 1 ẢNH bằng chứng
            ↓
   Các dòng thêm sau đó KHÔNG bị chặn bởi định mức
            ↓
HC mở yêu cầu → thấy khối cảnh báo vàng + xem được ảnh phóng to
            ↓
HC chốt số lượng > 0
            ↓
🔑 Hệ thống TỰ GHI một bản ghi điều chỉnh định mức đứng tên HC
```

### Ba lý do cho thiết kế này

1. **Chính hành động HC chốt LÀ sự phê duyệt** mà BR-20 §5.4 đòi hỏi
   (*"Bắt buộc có người duyệt — không ai tự thêm được"*). Không bắt HC làm hai bước
   rời rạc (tạo điều chỉnh rồi mới duyệt dòng).
2. **Sổ định mức vẫn cân.** Phần vượt đi vào `uniform_entitlement_adjustments` nên
   công thức BR-23 vẫn đúng, và người đó **không bị gắn cờ "cấp dư" oan** — cấp dư
   phải dành cho ca thật sự bất thường.
3. **Truy ngược được:** ai duyệt, lý do gì, ảnh nào, thuộc yêu cầu nào.

Việc ghi điều chỉnh nằm **trong cùng transaction** với việc chốt dòng. Tách ra sẽ
có lúc dòng đã chốt mà điều chỉnh chưa tồn tại, và người đó lập tức thành "cấp dư".

### Đính kèm ảnh — tái dùng hạ tầng sẵn có

Không dựng gì mới. Dùng đúng luồng upload của EMS (`POST /api/upload` →
`uploadToken` → commit khi tạo yêu cầu), lưu vào `RequestAttachment` trên Request vỏ
— đây chính là khoản lợi của quyết định D1. Tối đa 5 ảnh, mỗi ảnh ≤ 20MB, chỉ nhận
ảnh/video, tên file bị chặn ký tự thoát thư mục. Ghi DB hỏng thì file đã giữ chỗ
được trả về trạng thái chưa dùng để job dọn rác xoá, không để lại file mồ côi.

---

## 6. CÒN LẠI CHƯA LÀM

| Việc | Vì sao chưa | Cần gì để làm |
|---|---|---|
| **BR-80** — nhập dữ liệu lịch sử từ T6/2025 | ✅ `db:import-uniform-legacy -- "<file.xlsx>"` (01/10/2026, file `UNC - DONG PHUC - MASTER 1.xlsx`): mỗi dòng Excel = một đợt cấp đã xong; người thiếu mã vẫn nhập, hiện "Chưa cập nhật" (mã giữ chỗ `CCN-…`); mã trong file lưu làm **MSNV cũ** (`uniform_employee_aliases`). Đối chiếu mã mới (01/10/2026): `db:fetch-workday-workers` tải Get_Workers UAT (4.414 người, chỉ mã mới EE…, tài khoản ISU không đọc được email) → `db:reconcile-uniform-legacy` ghép mã → tên + ngày vào làm → tên + ngày lệch ≤ 7 ngày; chỉ trùng tên thì chỉ gợi ý. Lần đầu ghép 279/458 người | HC xác nhận CSV (nghi ghi trùng đợt, "Cấp trước đó" lệch); 179 người còn lại trong CSV đối chiếu; quyền đọc email của ISU |
| **Ghép mã cũ ↔ mã mới** | Bảng `uniform_employee_aliases` đã sẵn; HC gợi ý dùng CCCD làm khoá phụ. Quy tắc ghép cụ thể phụ thuộc dữ liệu thật | Kết quả kiểm kê §4.1 của kế hoạch (A10 đo quy mô trùng) |
| **Bảng số đo của nhà may thật** | Đã có thang chuẩn ngành làm nền, sửa được trên UI | Bảng từ nhà cung cấp |

---

*Cập nhật lại khi HC trả lời các mục ở Mục 4.*

---

## Chốt ngày 30/09/2026 (Thy)

| Mã | Câu hỏi | Trả lời | Đã làm |
|---|---|---|---|
| **OQ-33** | NV không có ngày chính thức có coi là chính thức? | **Không.** *"NV phải có ngày chính thức mới được tính cấp thêm áo"* | Mặc định `UNIFORM_NO_OFFICIAL_DATE_GROUP=THU_VIEC` |
| **OQ-29** | Ngoài thử việc / chính thức còn nhóm HĐ nào? | **Chỉ 2 nhóm** thử việc và chính thức | Không cần đổi — engine chỉ có 2 nhóm |
| **OQ-40** | 31% NV mới thiếu giới tính | Do đang dùng tenant IMPL. Chờ Workday production, dự kiến có đủ giới tính | Chờ API (mail xin API gửi 29/09) |
| **OQ-44** | Mắt Bão phân biệt thế nào, bao nhiêu người? | Phải có API mới biết (Worker Type?) | Chờ API — khi có thì bỏ tab nhập tay Mắt Bão |
| **OQ-06 / BR-43** | Có cho đổi size sau khi đã nhận? | **Thử trước khi xác nhận.** Thư ký nhận hàng ở công trường, cho NV mặc thử; không vừa thì **trả lại HC đổi size** ngay trên yêu cầu. Bấm "Đã nhận" phải có cảnh báo — xác nhận rồi là chốt size | Đang thiết kế luồng đổi size |

## Chốt ngày 03/10/2026 (Thy)

| Câu hỏi | Trả lời | Đã làm |
|---|---|---|
| Nhân viên đổi thư ký giữa thử việc và chính thức (thư ký A → B): thư ký B có thấy đợt thư ký A đã đăng ký? | **Có.** Lịch sử nhận theo **nhân viên**, không theo người tạo. Danh sách yêu cầu vẫn chỉ hiện yêu cầu của chính thư ký | Khung "Lịch sử đã nhận" ở trang tạo yêu cầu ghi "tạo … bởi <thư ký>" cho từng đợt |
| Lịch sử nhập từ Excel ghi tên ai? | Thư ký ghi trong file Excel; người cấp ghi chung **"Hành chính"**, không ghi tên tài khoản chạy script nhập | `getEmployeeDossier` — bỏ dòng ghi chú kỹ thuật "[Nhập từ Excel HC] file · sheet · dòng" khỏi giao diện (`displayNote`) |
| Go-live: tên "Hà — Hành chính" có đổi? | Đó là **tài khoản thử** `uniform.hc@coteccons.vn`. Go-live: cấp vai trò HC cho tài khoản thật (vd chị Dung) ở trang Phân quyền, khoá tài khoản thử — yêu cầu mới tự ghi tên thật | Việc cần làm lúc go-live |
| Báo cáo tồn kho | Cùng ngưỡng trang Kho: dưới 200 vàng cam, dưới 100 đỏ. Excel bỏ cột Trả NCC / Kiểm kê / Huỷ phiếu; dữ liệu cũ gộp vào cột "Điều chỉnh khác (±)", chỉ hiện khi khác 0 | `lib/uniform-stock-level.ts` dùng chung |
| Thư ký tìm người không có trong file Excel HC thì không ra | Trước đây file Workday chỉ dùng để ghép mã, **chưa nạp vào danh sách nhân viên**. Thêm `db:sync-workday-employees`: nạp 3.839 người đang làm + 616 đơn vị (Supervisory Org). Khối theo địa điểm làm việc: Corporate_Office / Regional_Branch ⇒ VP, Project_Site / Warehouse ⇒ công trường (**Warehouse chờ HC xác nhận**). Người đã có từ file HC chỉ cập nhật email / giới tính / ngày, giữ đơn vị cũ (`--update-org` để chuyển theo Workday) | Lệnh: `db:fetch-workday-workers` → `db:sync-workday-employees -- --dry-run` → bỏ `--dry-run`. Thư ký vẫn chỉ tìm được người trong đơn vị mình phụ trách (BR-01) — tìm không ra thì trang báo rõ lý do |
| Thư ký tìm người ngoài đơn vị mình | **Thấy, nhưng không thao tác được.** Kết quả ngoài phạm vi chỉ có tên · mã · đơn vị · thư ký đang phụ trách (theo phạm vi ORG / DEPT_NAME, bỏ qua phạm vi ALL), nhãn "Ngoài phạm vi của bạn", không chọn được. Định mức / lịch sử vẫn trả 403 (`assertEmployeeInScope`) | `GET /employees/search` + `responsibleSecretariesOf` · trang tạo yêu cầu |
| Lịch sử cấp phát của CTD | Mới nhập file `UNC - DONG PHUC - MASTER 1.xlsx` (233 đợt, toàn UNC). **Chưa có file cấp phát của CTD** — người CTD hiện "chưa nhận món nào" dù đã nhận | Xin HC file theo dõi cấp phát CTD (VP + công trường) trước go-live |
| Đơn vị của nhân viên lấy từ đâu | **Workday là nguồn đúng.** `db:sync-workday-employees` mặc định chuyển cả người đã có sang đơn vị Workday (`--keep-org` để giữ) — 241 người đổi đơn vị. Có `WORKDAY_URL` thì job 05:00 tự đồng bộ thẳng từ Workday (`services/workday-sync.service.ts`), người chuyển công trường tự sang phạm vi thư ký mới. Người không có trên Workday (mã cũ, chưa có mã) giữ đơn vị theo file HC | **Lưu ý:** một dự án trên Workday tách nhiều đơn vị (Champarama: 7 — hiện trường, MEP 1, MEP 2, HSE, văn phòng…) ⇒ gán phạm vi thư ký theo từng đơn vị rất dễ sót; nên có phạm vi "cả dự án" |
| Câu hướng dẫn khi tìm ra người ngoài phạm vi | *"Nếu người này đã chuyển về đơn vị bạn mà hệ thống chưa cập nhật, nhờ Hành chính tạo yêu cầu giùm bạn."* — HC tạo yêu cầu, tick "Tạo giùm thư ký khác". App không có chỗ sửa đơn vị nhân viên; sửa đơn vị là việc của HR trên Workday | — |
| Phạm vi thư ký "cả dự án" | **Có.** Loại phạm vi mới `PROJECT`, mặc định ở trang Phân quyền (tab "Cả dự án" / "Từng đơn vị", tìm không dấu). Khoá dự án tách từ tên đơn vị Workday: `<CTD\|UNC>\|<tên dự án>`, bỏ hậu tố sau `_` (`lib/uniform-project.ts`) — 147 dự án. Mở thành các đơn vị của dự án **mỗi lần nạp quyền**, nên đơn vị dự án mở sau tự vào phạm vi. Phòng ban trụ sở và đơn vị nhập từ file HC không thuộc dự án nào → vẫn gán "Từng đơn vị" | `middleware/uniform-auth.ts expandProjectScopes` · `check:uniform` có ca kiểm khoá dự án |
| HC biết ai là thư ký để gán? | **Hệ thống đề xuất, HC duyệt.** Khung "Thư ký theo Workday" ở trang Phân quyền: (1) **Đề xuất thư ký** — mọi Project Administrator đang làm trên Workday + người đứng tên thư ký trong file Excel HC, phạm vi đề xuất = cả dự án của đơn vị họ; tick nhiều người → Duyệt (tạo trước tài khoản theo email nếu chưa đăng nhập EMS — SSO lần đầu tự nối); (2) **Dự án chưa có thư ký** — kèm số nhân viên, có/không người đề xuất; (3) **Thư ký đã nghỉ** trên Workday → Gỡ quyền. Người kiêm nhiệm / không có trên Workday vẫn gán tay | `services/uniform-secretary-suggest.service.ts` · `GET/POST /uniform-permissions/secretary-suggestions[/approve]` · `components/uniform/SecretarySuggestions.tsx`. Số 03/10/2026: 123 đề xuất (106 WD · 38 Excel · 21 cả hai), 8 bị chặn, 144/145 dự án chưa có thư ký |
| Gán tay thư ký cho dự án không có Project Administrator | Tab "Dự án chưa có thư ký" → nút **Gán thư ký** từng dòng: hộp chọn người liệt kê nhân viên của dự án (văn phòng công trường + chức danh hành chính / QS lên trước), gõ tên thì tìm toàn công ty (một người lo nhiều công trường nhỏ). Gán = vai trò Thư ký + phạm vi cả dự án; người chưa đăng nhập EMS vẫn gán được (tạo trước tài khoản). Người đang là thư ký nơi khác thì thêm dự án vào phạm vi của họ | `GET /uniform-permissions/project-people` · `POST /uniform-permissions/assign-secretary` |
| Lịch sử cấp phát CTD | Đã nhập file `CTD 2027 - CAP PHAT ONBOARD - Copy.xlsx`, 4 sheet: SITE-FY 2026, SITE - 2027 NEW, VP - 2026, VP - 2027 (các sheet Goc / TK CF / DP B1 / L9 / phát dư là bản gốc hoặc danh sách con, trùng người ⇒ bỏ; "Cap Them" chưa nhập). 3.139 đợt → 1.092 yêu cầu: 1.678 dòng ghép Workday theo họ tên + ngày vào làm (cả ngày vào làm gốc), 776 người Mắt Bão mới, 413 người tạm `CTD-<mã cũ>` (không có trên Workday / trùng tên nhiều người — chờ HC). Tổng khớp file: thun nam 4.005/4.009, sơ mi 4.332/4.333, thun nữ 353/351 | Lệnh: `db:import-uniform-legacy -- "<file>" --sheets "…" --company CTD [--stub-missing] --apply`. Chạy lại chỉ xoá yêu cầu của CÙNG file. Sync Workday nay nạp cả người đã nghỉ (để gắn lịch sử) |

## Chốt ngày 05/10/2026 (Thy)

| Câu hỏi | Trả lời | Đã làm |
|---|---|---|
| Dự án lớn nhiều cụm (Global City: CT4, CT5, CT7, CT8-9, LV1…) — mỗi cụm một thư ký | Phạm vi PROJECT là một **NHÁNH** của đường dẫn tên đơn vị Workday ("CTD\|GLOBAL CITY\|CT5"), gồm mọi đơn vị con; 2 tầng = cả dự án. Thư ký được đề xuất / tự gán đúng nhánh chứa đơn vị của họ (bỏ hậu tố "_VĂN PHÒNG"…) | `lib/uniform-project.ts` (`nodeKeyOf`, `inNode`) · selfcheck |
| Sao không gán tự động thư ký công trường? | **Tự gán** mọi Project Administrator đang làm (sau đồng bộ 05:00 + nút "Gán tự động ngay"): chuyển cụm ⇒ phạm vi đổi theo, nghỉ / đổi chức danh ⇒ gỡ. Chỉ đụng bản ghi tự gán (id `wdauto-…`); HC gỡ người tự gán ⇒ dấu `AUTO_OFF`, không gán lại. Người trong file Excel (kỹ sư kiêm nhiệm…) vẫn chờ duyệt | `autoAssignProjectAdmins` · local: 106 người, đơn vị chưa có thư ký 461 → 146 (84 dự án) |
| Đơn vị không có thư ký | Tab **"Đơn vị chưa có thư ký"** theo từng đơn vị, gom theo dự án ("11/22"), bung ra tên đơn vị. "Gán thư ký" chọn phạm vi: cụm / đơn vị / cả dự án; Project Administrator lên đầu danh sách chọn | Gán tay sau, khi có thư ký |
| Đơn vị không có Project Administrator (vd Ecopark Vinh HH2, PK3, PK6+4B) | Mỗi đơn vị còn trống hiện **"Theo file HC: <thư ký> (N người)"** = người đăng ký đồng phục cho nhiều nhân viên của đơn vị đó nhất trong file Excel HC, nút **"Gán người này"** gán đúng đơn vị đó. Ecopark Vinh: HH2 / HH2_MEP / HH2_VĂN PHÒNG → Nguyễn Thị Thanh Thủy (PA Cao tầng); PK6+4B, gốc → Lang Thị Ngọc Ánh (PA Phân khu 7A); PK3, HH2_HIỆN TRƯỜNG: file không ghi | Bảng người dùng trang Phân quyền có phân trang (15 / trang) |
| Ai xem Nhật ký thay đổi | **Chỉ Admin** (ADMIN/IT hệ thống hoặc vai trò ADMIN của module). Hành chính không thấy tab "Nhật ký thay đổi" (gồm cả "Đồng bộ Workday"), mở thẳng `/uniform/audit` thì bị chặn, API `/api/uniform/audit` trả 403 | `routes/uniform-audit.ts` → `requireUniformAdmin` · `SettingsTabs` need ADMIN |
| Mắt Bão theo chính sách mới | Định mức **giống CTD / UNC** (có sổ tay, mốc thử việc / chính thức theo HỢP ĐỒNG). "CTD Partner" trên Workday chủ yếu là nhân sự thuê ngoài Mắt Bão. **Đã gộp 654 / 904** người Mắt Bão nhập tay vào đúng người trên Workday (581 trùng tên + ngày vào làm ±7 ngày, 73 trùng tên duy nhất; 15 người có 2 hồ sơ ở file UNC và CTD) — lịch sử, size, điều chỉnh, MSNV cũ (mã S… / MB…) chuyển sang hồ sơ Workday; hồ sơ nhập tay đánh dấu ngừng dùng, không xoá. Còn 250 người (không có trên Workday / trùng tên / lệch ngày) giữ nguyên, danh sách cho HC: `matbao-merge-review.csv` | `db:merge-matbao-to-workday [-- --apply]`. **Còn làm:** nhóm định mức MAT_BAO của chính sách mới (cho 250 người còn lại) chưa có sổ tay — HC sửa ở trang Định mức |
| Kỳ định mức | **12 tháng tính từ NGÀY VÀO LÀM** của từng người (không theo năm tài chính): kỳ 1 = vào làm → +12 tháng (đồ thử việc + bù chính thức), tháng 13 = kỳ 2 nhận định mức chính thức đầy đủ của chính sách hiện hành. Đồ đã nhận xếp vào kỳ theo NGÀY CẤP (giờ VN); cấp trước ngày vào làm tính kỳ 1; thiếu ngày vào làm ⇒ tạm theo năm tài chính. Năm tài chính vẫn dùng cho báo cáo, bộ lọc, chọn phiên bản chính sách. Người cũ: kỳ chạy theo ngày kỷ niệm vào làm (vd vào 02/03/2013 ⇒ kỳ mới từ 02/03/2026) | `lib/uniform-period.ts` + selfcheck · hồ sơ nhân viên chia theo kỳ |
| Kỳ 2+ (tháng 13) có tự cấp lại? | **Không.** HC: cấp áo thâm niên mỗi năm theo ý sếp, khác nhau ⇒ thẻ **"Cấp lại theo thâm niên (từ tháng 13)"** cuối trang Thiết lập › Định mức, **mặc định TẮT**: kỳ 2+ định mức = 0, bảng đăng ký báo rõ, cần gấp thì "Cấp phát sinh". HC bật khi có quyết định một đợt (**bắt buộc ghi căn cứ**), xong đợt tắt lại; bật thì kỳ 2+ nhận định mức chính thức của chính sách đang áp dụng. Người **chưa nhận lần nào** vẫn được nhận như kỳ đầu. Khoá chỉ áp cho kỳ đang chạy (kỳ đã qua giữ nguyên định mức) | Bảng `uniform_settings` (migration 20261005090000) · `lib/uniform-settings.ts` · `POST /uniform/policies/renewal-setting` (ghi nhật ký) |
| 250 người Mắt Bão còn lại có cần sổ tay trong định mức? | 130/250 người có nhận sổ tay trong file Excel, nhưng file Excel chỉ để lưu lịch sử và đa số 250 người này không còn trên Workday ⇒ **không sửa định mức**. Hồ sơ của họ có thể hiện sổ tay là "cấp dư" — chỉ là hiển thị | — |

## Chốt ngày 06/10/2026 (Thy)

| Câu hỏi | Chốt | Ghi chú |
|---|---|---|
| Mail "Yêu cầu mới" gửi cho ai? | **Giữ theo cấu hình** `UNIFORM_MAIL_HC` (To) + `UNIFORM_MAIL_HC_HEAD` (CC) + CHT công trường (CC) — **chưa** đổi sang "mọi người được gán HC" ở trang Phân quyền. Lý do: trước go-live trang Phân quyền còn tài khoản thử (`uniform.hc@…`) và gán/gỡ liên tục ⇒ đổi bây giờ mail đi lung tung | **Việc lúc go-live**, theo thứ tự: (1) dọn Phân quyền, chỉ giữ HC thật · (2) đổi người nhận sang vai trò HC, giữ `UNIFORM_MAIL_HC` làm dự phòng khi không còn HC nào · (3) gỡ khai CHT giả lập `admin@` của 8 đơn vị Champarama (`uniform_site_commanders`, note "CHT giả lập") + tắt chế độ mail test trên server |
| Test mail trên máy local | HC = `thynm@`, trưởng phòng HC = `minhnn@`, CHT Champarama = `admin@` — biến mới `MAIL_DEV_ALLOWLIST` cho đúng 3 địa chỉ này nhận thật (đúng ô To/CC), người khác vẫn bị chặn; To bị chặn ⇒ về `MAIL_DEV_REDIRECT_TO` | `lib/mail-safety.ts` (+ selfcheck) · `.env.docker.local` (gitignore) |
| Hồ sơ tạm `CCN-…` trùng người trên Workday | 143 hồ sơ tạm (dòng file Excel HC không mã, không khớp Workday lúc nhập). Dò tên bỏ dấu: **gộp 21** — nhóm A (13) trùng tên + đúng ngày vào làm, nhóm B (8) trùng tên + cùng công trường. Bỏ qua người chỉ trùng tên phổ biến ở nơi khác. Còn **122** hồ sơ tạm | `prisma/merge-uniform-ccn-duplicates.ts` (`db:merge-uniform-ccn-duplicates`, danh sách cặp ghi cứng trong script) — vd Đõ Minh Tân → Đỗ Minh Tân `EE26003567`: thun 2/2, sơ mi 3/3, sổ tay 1/1 (trước gộp hồ sơ tạm báo thiếu ⇒ cho xin trùng) |
| Mail ở bước nào? | **Vẫn 2 mốc như chốt 23/09** — HC chốt KHÔNG gửi mail riêng (Thy: chốt và gửi hàng là một lần mail từ HC). (1) thư ký gửi yêu cầu → To HC, CC trưởng phòng HC + CHT + **thư ký** (bản sao, mới) · (2) HC cấp hàng → To thư ký, CC trưởng phòng HC + CHT, bảng **Đề xuất · HC chốt · Đã gửi** (gộp phần HC chốt vào đây; size thực cấp khác đăng ký ghi kèm) + khối "chưa cấp đủ / gửi tiếp đợt sau" như cũ | `issuedTable` trong lib/uniform-notify.ts — dùng cho mail cấp từng yêu cầu và cấp theo đợt (OM). Đã thử thêm mail "HC đã chốt" rồi bỏ cùng ngày |
| Ngày gửi hàng được sớm nhất là ngày nào? | **Cấp lần đầu:** không trước ngày HC chốt dòng đó (chốt 06/10 ⇒ gửi 06/10, 07/10…); cấp theo đợt mà dòng chưa chốt ⇒ chốt ngay lúc cấp ⇒ không trước hôm nay. **Đổi size:** không trước ngày gửi lần đầu của dòng đó và không trước ngày thư ký báo đổi (lấy ngày muộn hơn). Lịch khoá ngày trước mốc, gõ tay sai thì báo đỏ + khoá nút; server chặn lần nữa (400) | `approvalDays` / `exchangeFloor` / `assertNotBefore` trong uniform-request.service.ts · `deliveryFloors` trả về ở GET /requests/:id |
| Đổi size rồi gửi lại ngày khác — hiện ở đâu? | Ngày gửi áo đổi hiện ở **3 chỗ**: cột "Giao hàng" danh sách ("Đổi size · gửi …", màu cam), dòng đầu trang chi tiết, cột "Trạng thái" của dòng ("Đổi size L → XL: 1 cái · gửi … · OM"; không đổi được thì ghi lý do). **Đồng hồ nhắc "đã nhận hàng chưa"** + tab Quá hạn tính từ lần gửi GẦN NHẤT (gồm áo đổi), không từ lần gửi đầu | `latestShipment` (lib/uniform-reminder.ts, có selfcheck) — worker nhắc + `loadOverdueMap`; idempotencyKey nhắc kèm ngày gửi áo đổi khi mốc là lần đó |
| Quá 30 ngày mới muốn đổi size? | Hạn đổi size = **30 ngày kể từ khi thư ký xác nhận đã nhận** dòng đó (`UNIFORM_EXCHANGE_DAYS`, mặc định 30; mỗi lần đổi xong tính lại từ lần nhận áo mới). Trong hạn: dòng ghi "Còn N ngày để đổi size" (≤ 5 ngày màu cam). Quá hạn: thư ký **không tự đổi** — dòng ghi "Hết hạn đổi size (nhận …)" + khung hướng dẫn: áo hỏng / rách / mất / cần thêm ⇒ **Cấp phát sinh**; áo còn mới sai size ⇒ liên hệ HC. **HC đổi ngoài hạn** (nút "Đổi size ngoài hạn"), bắt buộc lý do ≥ 5 ký tự — lý do ghi vào yêu cầu đổi, nhật ký, mail; sau đó xử lý như đổi size thường (nhận áo cũ, gửi áo mới, kho cộng/trừ) | `overrideReason` ở `POST /requests/:id/exchange` (chỉ HC) · `SizeExchangeModal` chế độ `override` |
| Ai tạo giùm thư ký được? (HC: thư ký hay nhờ QS) | **Nhân viên công trường** (QS…, không cần ai gán): người không có vai trò đồng phục, email đăng nhập khớp nhân viên đang làm trên Workday thuộc một dự án ⇒ chỉ **soạn nháp** cho nhân viên DỰ ÁN đó, **bắt buộc chọn thư ký đang phụ trách** (danh sách lọc theo phạm vi, không gõ tay), thư ký nhận mail "Nháp chờ bạn gửi", kiểm tra rồi **tự bấm Gửi cho HC**. QS không gửi HC, không xác nhận nhận hàng, không đổi size, không thấy "Nhân viên cần cấp", tìm kiếm không ra người ngoài dự án; xem / huỷ được nháp của mình (huỷ khi còn là nháp). Không xem định mức cá nhân (Thy: thừa). **Thư ký / HC tạo giùm**: chọn thư ký trong danh sách ⇒ yêu cầu GẮN vào tài khoản đó (trước đây chỉ ghi tên/email ⇒ thư ký không thấy, không xác nhận được); thư ký phụ trách được bấm Gửi cho HC. Chỉ HC ghi tay người chưa có tài khoản (chỉ nhận mail). **Server kiểm phạm vi khi tạo** (trước chỉ ô tìm kiếm chặn) | `siteHelper` (uniform-auth.ts / uniform-authz.ts) · `resolveOnBehalf` + `secretariesCovering` (uniform-request.service.ts) · `GET /requests/secretaries` · `notifyDraftPrepared` · GET điều chỉnh định mức theo nhân viên nay cũng kiểm phạm vi |
| QS có thấy "Nhân viên cần cấp" không? | **Có** — cùng khung như thư ký, chỉ người trong DỰ ÁN của QS, nút ghi **"Soạn nháp"**. Người đã nằm trong một nháp (của QS hay thư ký) tính là "đang chờ cấp" nên **tự rời** danh sách của cả hai bên; server cũng chặn soạn trùng phần định mức đã nằm trong nháp khác (422) | `GET /employees/topup` mở cho nhân viên công trường (phạm vi = dự án) · `TopupPanel draftOnly` |

## Chốt ngày 12/10/2026 (họp demo HC)

| # | HC yêu cầu | Đã làm |
|---|---|---|
| 1 | Bỏ chức năng **tạo giùm**: không cho thư ký tạo giùm thư ký khác, không cho mọi nhân viên công trường soạn nháp giùm | Người tạo luôn là thư ký phụ trách (`resolveOnBehalf` bỏ qua trường thư ký gửi lên). Bỏ ô "Tạo giùm thư ký khác" ở trang tạo yêu cầu. Middleware không còn tự cấp quyền "nhân viên công trường" (`siteHelper`) |
| 2 | Khối VP: **team tuyển dụng** tạo yêu cầu cấp áo cho người mới (đợt thử việc); pass thử việc thì **admin phòng ban** tạo yêu cầu đợt chính thức. HC gán quyền ở trang Phân quyền | Vai trò mới `RECRUITER` (Tuyển dụng): phạm vi **tự động = mọi đơn vị khối VP** (`asset_orgs.dept`), không gán đơn vị; chỉ tạo được cho người **đang thử việc** (server chặn người đã chính thức); nhận mail tuần phần "nhân viên mới" của khối VP; người mới khối VP không còn đẩy sang danh sách "chưa có thư ký" của HC khi đã có Tuyển dụng. Admin phòng ban = vai trò Thư ký, phạm vi phòng ban như cũ. Trang Phân quyền tìm được cả người **chưa đăng nhập EMS** (theo Workday) — gán vai trò thì tạo tài khoản theo email, SSO khớp khi đăng nhập. 4 người HC nêu (Workday, phòng TALENT ACQUISITION): Trần Minh Khoa `khoatm@coteccons.vn`, Nguyễn Hồng Trang `trangnh@coteccons.vn`, Nguyễn Bá Khang `khang.nb@unicons.vn`, Lê Thị Thu Thủy `thuyltt01@coteccons.vn` |
| 3 | ~~Thông tin nhân viên có trường **Miền**~~ → **12/10 chiều: HC bỏ trường Miền** | Đã gỡ khỏi hồ sơ và thẻ nhân viên. Dữ liệu tỉnh nơi làm việc vẫn nạp từ Workday (`asset_employees.workProvince / workProvinceCode`, `regionFromProvinceCode`) nhưng không hiển thị — cần lại thì chỉ việc bật trên giao diện |
| 4 | Khung thông báo của thư ký: tiêu đề ngắn "Thông tin CBNV cần cấp phát" | `TopupPanel` — số người / số món chuyển xuống dòng phụ |
| 5 | Lịch sử cấp phát ghi rõ **Đợt thử việc** / **Đợt chính thức** | Nhãn ở dòng đầu mỗi yêu cầu, theo nhóm HĐ của dòng lúc tạo; dòng phát sinh ghi "Đợt phát sinh" |
| 6 | Bảng lịch sử thêm cột **Thư ký đã nhận** | Người bấm "Đã nhận"; tự xác nhận thì ghi kèm "tự động xác nhận (quá hạn)"; lịch sử nhập từ file ghi thư ký trong file |
| 7 | Chờ xác nhận nhận hàng: **7 ngày** từ ngày gửi hàng ⇒ quá hạn lần 1; **3 ngày** sau ⇒ lần 2; **2 ngày** sau ⇒ **tự xác nhận và đóng**, mail thư ký, HC, TP HC, CHT. Thư ký xác nhận thì báo HC + TP HC | Thay chu kỳ "nhắc mỗi 3 ngày, trừ 72h vận chuyển". Đếm ngày lịch giờ VN từ ngày gửi hàng HC nhập (áo đổi size gửi sau ⇒ tính lại từ lần đó). Lần 1 và lần 2 **chỉ mail thư ký** (Thy 12/10: không CC HC); tự xác nhận chỉ chạy khi thư ký đã nhận mail lần 2 đủ 2 ngày (job lỡ / dữ liệu cũ không bị đóng ngay). Phiếu nhận tự động có `isAuto = true`. Thêm mail "thư ký đã nhận hàng" gửi HC, CC TP HC (trước đây không có). Cấu hình: `UNIFORM_RECEIPT_DUE_DAYS=7`, `UNIFORM_OVERDUE_SECOND_DAYS=3`, `UNIFORM_AUTO_CONFIRM_DAYS=2` |
| 8 | (Thy 12/10 chiều) Khối VP **cấp áo, sổ tay, VPP ngay ngày onboard** ⇒ Tuyển dụng phải biết **trước**; mail **hằng ngày**, chỉ khi có người mới. Nhân viên mới chưa có email công ty thì sao? | **Người sắp vào làm:** job 05:00 đọc thêm Workday "tính tới" hôm nay + 14 ngày (`UNIFORM_UPCOMING_HIRE_DAYS`) — Workday trả cả hồ sơ HR tạo trước (đã thử: Vũ Văn Thái onboard 15/10 hiện ra ngày 12/10); chỉ nạp người có ngày vào làm SAU hôm nay (`fetchUpcomingHires`). Khung "Thông tin CBNV cần cấp phát" hiện họ kèm "Sắp onboard · còn N ngày" ⇒ tạo yêu cầu và chuẩn bị đồ trước ngày onboard. **Mail 07:00 hằng ngày** cho Tuyển dụng (`uniform_newhire_daily`): người mới khối VP app thấy lần đầu từ lần mail trước, mỗi người báo một lần, không có ai thì không gửi; mail thứ Hai vẫn nhắc người còn tồn. **Chưa có email:** không ảnh hưởng — mail gửi Tuyển dụng, trên app tìm theo họ tên / MSNV. **Rủi ro:** HR chưa nhập Workday trước ngày onboard ⇒ app không biết; thiếu giới tính ⇒ không tính được định mức áo (OQ-40) |

## Chốt ngày 26/10/2026 (Thy)

| Câu hỏi | Chốt | Ghi chú |
|---|---|---|
| Đã có trang Cấp phát sinh của HC thì thư ký còn cần xin phát sinh trong yêu cầu không? | **Không — bỏ.** Hai đường tính khác nhau: thư ký xin ⇒ HC chốt thì **cộng định mức** (bản ghi điều chỉnh tự sinh); HC nhập ⇒ **không tính vào định mức**. Giữ cả hai thì số liệu định mức / cấp dư lệch nhau và phát sinh nằm hai nơi. Giờ thư ký gửi lý do + ảnh cho HC (mail/Teams), HC nhập ở trang Cấp phát sinh, ghi thư ký vào ô "Người yêu cầu" | Gỡ ô "Cấp phát sinh" ở `/uniform/new` (xoá `ExtraRequestPanel`), bảng đăng ký không còn cho vượt định mức. API chặn `isExtraRequest: true` khi tạo yêu cầu mới. Yêu cầu cũ có dòng phát sinh vẫn hiển thị và HC vẫn chốt được. Các câu hướng dẫn (quá hạn đổi size, kỳ thâm niên khoá) đổi thành "gửi HC lý do kèm ảnh để HC nhập Cấp phát sinh" |
| Còn cần công tắc "Cấp lại theo thâm niên (từ tháng 13)" không? | **Không — bỏ.** Từ tháng 13 (kỳ 2+) người đã nhận ở kỳ trước không còn định mức; cần cấp thêm thì HC nhập **Cấp phát sinh** — một đường duy nhất cho mọi phần ngoài định mức. Người chưa nhận lần nào vẫn được nhận như kỳ đầu. Kỳ đã qua giữ nguyên định mức (lần cấp thâm niên cũ không bị tính "cấp dư") | Gỡ thẻ ở Thiết lập › Định mức (`RenewalSettingCard`), API `GET/POST /policies/renewal-setting`, mục nhật ký. Logic khoá kỳ thâm niên luôn bật (`uniform-request.service.ts`, `uniform-topup.service.ts`). Bảng `uniform_settings` giữ nguyên, không còn ai đọc |

## Chốt ngày 27/10/2026 (Thy)

| Câu hỏi | Chốt | Ghi chú |
|---|---|---|
| HC muốn thêm Trưởng phòng HC vào app. Gán vai trò Hành chính thì TP HC có toàn quyền sửa và nhận cả mail việc của HC (mail tuần "nhân viên chưa có thư ký") | **Thêm vai trò riêng "Trưởng phòng HC" (`HC_HEAD`)**: xem mọi thứ HC xem (Tiếp nhận yêu cầu + chi tiết, tra cứu nhân viên, Kho & báo cáo dạng báo cáo, Cấp phát sinh), **không có nút thao tác nào**. Mail: chỉ CC ở các mốc của yêu cầu (gửi HC, cấp phát, thư ký đã nhận, tự xác nhận) — không nhận mail việc của HC | HC gán ở Thiết lập › Phân quyền. Danh sách CC "TP HC" = `UNIFORM_MAIL_HC_HEAD` **cộng** người giữ vai trò `HC_HEAD` (`resolveHcHeadEmails`, gộp trùng) ⇒ HC tự thêm/gỡ, không phải nhờ IT. API: `canViewAsHc` / `requireHcView` chỉ cho đường XEM, mọi thao tác ghi vẫn `isUniformHc`. Web: `me.isHcHead` — trang Tiếp nhận ẩn khung việc của HC, ô tick cấp theo đợt, nút tạo yêu cầu |
| Tuyển dụng gửi yêu cầu xong có còn theo dõi không? | **Có.** Yêu cầu gắn với người tạo: vẫn nằm ở "Yêu cầu đã tạo", vẫn nhận mail cấp phát / quá hạn và tự bấm "Đã nhận" — kể cả khi nhân viên đã lên chính thức | Không đổi code. Giới hạn "chỉ đợt thử việc" chỉ áp lúc **tạo** yêu cầu |
| Có cần mail báo Tuyển dụng khi người mới khối VP vào thử việc / khi lên chính thức? | **Đã có, giữ nguyên.** Người mới: mail 07:00 hằng ngày (`uniform_newhire_daily`) + nhắc tồn sáng thứ Hai. Lên chính thức: **không** mail Tuyển dụng — mail thứ Hai gửi thư ký / admin phòng ban của người đó | Xem mục 12/10/2026 dòng 8 |

## Chốt ngày 28/10/2026 (Thy)

| Câu hỏi | Chốt | Ghi chú |
|---|---|---|
| Thêm hướng dẫn sử dụng ngay trong app, riêng cho Thư ký, Tuyển dụng, HC? | **Có — trang `/uniform/guide`.** Người xem mở ra là đúng phần của mình; HC, TP HC, quản trị chọn được cả ba phần | Menu HC đã nhiều mục ⇒ ai thấy Thiết lập thì xem ở **tab cuối của Thiết lập đồng phục**; thư ký / tuyển dụng có mục **Hướng dẫn sử dụng** riêng ở menu trái. Nội dung rút gọn từ file Word v1.4, sửa chữ ở `components/uniform/guide-content.ts` |
