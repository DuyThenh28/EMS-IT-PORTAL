# Nguồn dữ liệu nhân viên hiện có — trả lời ADR-04

> Khảo sát read-only, không sửa file nào trong lượt này. Dựa trên `packages/api/src/routes/assets.ts`,
> `packages/api/prisma/schema.prisma`, và các file dùng `AssetEmployee`/`AssetOrg` trong `packages/api/src/`.
> Đối chiếu thêm với `docs/uniform/workday_catalog.txt` và `workday_segments.txt` (khảo sát Workday thật, 4260 bản ghi, do bạn cung cấp).

## 1. Ba luồng `SYNC_*` trong `assets.ts` hoạt động thế nào

Cả 3 luồng nằm trong file **`packages/api/src/routes/assets.ts`**, khối "PA Sync" (dòng ~1434–1683).

### Ai gọi

- **Không phải job tự chạy.** Cả 3 route (`POST /api/assets/sync/orgs`, `POST /api/assets/sync/employees`, `POST /api/assets/sync/locations`) đều gắn `requireRole("ADMIN")` — chỉ role `ADMIN` gọi được, không có `IT`.
- **Không có BullMQ worker hay scheduler nào gọi các route này** — đã grep toàn bộ `packages/api/src/workers/` và không thấy tham chiếu `sync/orgs`/`sync/employees`. Nơi gọi duy nhất tìm thấy là UI admin: **`packages/web/src/app/(portal)/assets/sync/page.tsx`** — 3 nút bấm thủ công ("Nhân viên", "Cơ cấu tổ chức", "Đơn vị") do `ADMIN` tự bấm khi cần. Đây là đồng bộ **kéo (pull), thủ công, theo yêu cầu** — không có lịch tự động.

### Gửi gì, nhận gì

- Hàm dùng chung `fetchPaJson(url, headers)` (dòng 1445): gọi `POST` tới URL Power Automate với header `Content-Type: application/json` + `x-api-key: SYNC_API_KEY` (dòng 1436–1443), **không có body** gửi đi (không truyền tham số lọc/phân trang), timeout 30s. Nhận về, code kỳ vọng cấu trúc:
  ```
  { success, count, data: [...] }   // hoặc fallback field "orgs"/"employees" nếu "data" không có
  ```
  (comment trực tiếp trong code, dòng 1511 và 1624: `// Both endpoints return { success, count, data: [...] }` / `// PA returns { success, count, data: [...] }`).
- **`sync/orgs`** gọi **2 URL song song**: `SYNC_ORGS_OLD_URL` và `SYNC_ORGS_NEW_URL` (`Promise.all`, dòng 1506–1509). Payload từng bản ghi org (suy ra từ field code đọc, dòng 1516–1521, 1545–1562):
  ```
  { ID, ParentID, OrgStructureType, OrgStructureName, BusinessUnit, Address,
    CostCenterCodes | CostCenters, DateStart, DateEnd }
  ```
- **`sync/employees`** gọi 1 URL `SYNC_EMPLOYEES_URL`. Payload từng bản ghi nhân viên (suy ra từ field code đọc, dòng 1647–1665):
  ```
  { ID, Code, EmployeeName | FullName, OrgStructureName, OrgStructureID,
    JobTileName (có lỗi chính tả cố định từ phía PA) | JobTitleName | JobTitle,
    EmployeeLevelName, Gender, DOB, BusinessEmail, MobilePhone, IDNumber,
    DirectSupervisorID, SeniorManagerID, OrgManagerID,
    DateEmployment, OfficialDate, DateQuit }
  ```
  Comment trong code (dòng 1651): *"PA has a persistent typo 'JobTileName'; also accept canonical spellings as fallback"* — xác nhận đây là dữ liệu thật đã tích hợp lâu, không phải placeholder.

### Ghi vào bảng nào

| Route | Model Prisma | Bảng vật lý | Field được ghi (từ code) |
|---|---|---|---|
| `sync/orgs` | `AssetOrg` (`schema.prisma` dòng ~1005) | `asset_orgs` | `id` (=PA `ID`), `name`, `parentId`, `businessUnit`, `address`, `dept` (Boolean, suy luận từ `OrgStructureType`/tên có "công trường"), `costCenterCode`, `dateStart`, `dateEnd` |
| `sync/orgs` (tiếp) | `Department` (đã có sẵn cho module request) | `departments` | Ghi thêm/đồng bộ `displayName`, `slug`, `assetOrgId`, `parentId` từ mọi `AssetOrg` có `dept=true` |
| `sync/employees` | `AssetEmployee` (`schema.prisma` dòng ~1025) | `asset_employees` | `id` (=PA `ID`), `code`, `name`, `department`, `orgStructureId`, `jobTitle`, `employeeLevel`, `gender` (chuẩn hoá `nam`/`nu`), `dob`, `businessEmail`, `mobilePhone`, `idNumber`, `directSupervisorId`, `seniorManagerId`, `orgManagerId`, `dateEmployment`, `officialDate`, `dateQuit`, `businessUnit` (suy ra `"UNC"` nếu `ID` toàn số, ngược lại `"CTD"` — dòng 1665) |
| `sync/locations` | `AssetLocation` | `asset_locations` (không xác nhận tên bảng chính xác, không đọc `@@map` — chỉ suy từ tên model) | Map lại từ `AssetOrg` đã đồng bộ, không gọi PA trực tiếp |

Cả `sync/orgs` và `sync/employees` đều dùng `upsert` theo `id` (dòng 1565–1569 và 1669–1673) — **idempotent**, chạy lại nhiều lần an toàn. Có cơ chế **khoá thủ công**: field `manualOverride: Boolean` trên cả `AssetOrg` và `AssetEmployee` — bản ghi nào bị đánh dấu `manualOverride=true` thì bị `findLockedIds()` (dòng 1466) loại ra, **không bị đồng bộ đè lên** dù PA trả về dữ liệu mới. Đây là van an toàn cho trường hợp admin đã sửa tay.

**Không xác nhận được nguồn gốc thật của 2 URL này có phải là Workday hay không** — code chỉ gọi tới URL Power Automate (`https://prod-*.logic.azure.com/...` dạng điển hình, giá trị thật nằm ở biến môi trường, không có trong repo), PA có thể đang lấy lại từ Workday, từ hệ thống cũ, hoặc từ nguồn khác — **repo không cho biết PA flow phía sau lấy dữ liệu từ đâu**. Cần hỏi trực tiếp người quản lý PA flow.

## 2. Vì sao có cả `ORGS_OLD` và `ORGS_NEW`?

Khác biệt duy nhất thấy được trong code (dòng 1506–1532):

- **`SYNC_ORGS_OLD_URL`** — chỉ dùng để lấy 3 field bổ sung theo `ID`: `CostCenterCodes`/`CostCenters`, `Address`, `BusinessUnit` — dựng thành `costMap`/`addressMap`/`buMap`, **không tạo hay cập nhật bản ghi `AssetOrg` trực tiếp từ nguồn này**.
- **`SYNC_ORGS_NEW_URL`** — nguồn **chính**, quyết định toàn bộ danh sách `AssetOrg` được `upsert` (`orgs = [...orgMap.values()]`, dòng 1525–1532). Nếu `Address`/`BusinessUnit`/cost-center bị thiếu ở nguồn `NEW`, code mới fallback sang giá trị đọc được từ `OLD` (dòng 1556–1559: `o.Address ?? addressMap[id]`, `o.BusinessUnit ?? buMap[id]`).

**Không liên quan tới việc chuyển đổi mã nhân viên cũ/mới** — đây là **org** (cơ cấu tổ chức/phòng ban/công trường), không phải **employee**. Cặp OLD/NEW ở đây đọc giống một cặp **nguồn dữ liệu tổ chức cũ (đầy đủ cost-center/address hơn) và nguồn mới (đang là nguồn chính nhưng thiếu vài field)** được PA gộp lại cho đủ — không phải cơ chế mapping mã cũ↔mã mới của nhân viên. **Endpoint `sync/employees` chỉ có MỘT URL (`SYNC_EMPLOYEES_URL`), không có cặp OLD/NEW** — nghĩa là nếu có vấn đề mã nhân viên cũ/mới (BR-80), nó **không được xử lý ở tầng đồng bộ này**; toàn bộ nhân viên (dù `ID` là số thuần hay có tiền tố `EE`/`S`/...) đi qua cùng một luồng, cùng một bảng `AssetEmployee`, không có bảng mapping cũ↔mới nào đi kèm.

Đối chiếu với khảo sát Workday thật của bạn (`workday_segments.txt`): 3410/4260 nhân viên (80%) có `ID` dạng số thuần ("mã cũ" theo cách gọi trong file khảo sát), chỉ 197 (4.6%) có tiền tố `EE` (mã mới). Việc `businessUnit` được suy luận trong code bằng cách kiểm `/^\d+$/.test(String(e.ID))` (dòng 1665, ID toàn số ⇒ `"UNC"`) cho thấy **tác giả code đã biết và dựa vào việc `ID` có định dạng số hay không** — nhưng chỉ dùng để suy ra pháp nhân (Unicons vs Coteccons), **không lưu lại cả hai dạng mã cùng lúc** cho cùng một nhân viên.

## 3. Nhân viên lưu ở đâu — có model riêng không?

**Có model riêng: `AssetEmployee`** (`packages/api/prisma/schema.prisma`, bảng `asset_employees`), **tách biệt hoàn toàn khỏi `User`** (tài khoản đăng nhập). Hai model **không có quan hệ khoá ngoại (FK) với nhau** — liên kết duy nhất là khớp **theo email** tại thời điểm truy vấn: `packages/api/src/lib/employee-supervisor.ts:65` — `assetEmployee.findFirst({ where: { businessEmail: { equals: user.email, mode: "insensitive" } } })`. Cùng pattern lặp lại ở `packages/api/src/routes/internal.ts`, `services/departments.service.ts`, `services/requests.service.ts`, `services/users.service.ts` — đều query `AssetEmployee` độc lập, join bằng tay qua email/`orgStructureId`, không có `@relation` trong Prisma.

**Toàn bộ field của `AssetEmployee`** (đọc trực tiếp từ `schema.prisma`):

| Field | Kiểu | Ghi chú trong code |
|---|---|---|
| `id` | `String @id` | "ID from Power Automate (= Code / EmployeeID)" |
| `code` | `String?` | mã nhân viên (field `Code` của PA) |
| `name` | `String` | |
| `department` | `String?` | `OrgStructureName`, tên phòng ban dạng text tự do, không phải FK |
| `orgStructureId` | `String?` | `OrgStructureID` |
| `jobTitle` | `String?` | từ `JobTileName` (lỗi chính tả gốc từ PA) |
| `employeeLevel` | `String?` | `EmployeeLevelName` |
| `gender` | `String?` | chuẩn hoá còn `"nam"` \| `"nu"` |
| `dob` | `DateTime?` | |
| `businessEmail` | `String?` | dùng để join với `User.email` |
| `mobilePhone` | `String?` | |
| `idNumber` | `String?` | CCCD/CMND |
| `directSupervisorId` | `String?` | trỏ tới `AssetEmployee.id` khác (không phải FK Prisma, chỉ là string) |
| `seniorManagerId` | `String?` | tương tự |
| `orgManagerId` | `String?` | tương tự |
| `dateEmployment` | `DateTime?` | |
| `officialDate` | `DateTime?` | |
| `dateQuit` | `DateTime?` | |
| `businessUnit` | `String?` | suy luận `"CTD"`/`"UNC"` từ định dạng `id`, không phải field PA gốc |
| `manualOverride` | `Boolean @default(false)` | khoá không cho đồng bộ đè |
| `createdAt` / `updatedAt` | `DateTime` | |

**Đối chiếu với danh sách field bạn hỏi:**

| Field cần | Có trong `AssetEmployee`? | Ghi chú |
|---|---|---|
| Ngày vào làm | **Có** — `dateEmployment` | |
| Ngày nghỉ việc | **Có** — `dateQuit` | |
| Loại/nhóm hợp đồng | **Không có** | Không có field nào tương ứng `EMPLOYEE_CONTRACT_TYPE` hay tương tự |
| Trạng thái thử việc | **Không có** | Không có field boolean/string nào cho probation |
| Ngày kết thúc thử việc | **Không chắc** | `officialDate` *có thể* là ngày chính thức (thường trùng/gần ngày hết thử việc), nhưng tên field và comment không nói rõ đây là "ngày hết thử việc" hay "ngày ký chính thức" — không đủ căn cứ để khẳng định. Không có field `probationEndDate` riêng. |
| Location/công trường | **Gián tiếp, không phải field trực tiếp** | Suy ra qua `orgStructureId` → tra `AssetOrg.dept` (`false` = công trường) hoặc qua `department` (text tên phòng ban) — không có field location trực tiếp trên `AssetEmployee` |
| Cấp bậc quản lý | **Không chắc — có `employeeLevel` nhưng không rõ có phải cùng khái niệm** | `employeeLevel` lưu `EmployeeLevelName` từ PA — không xác nhận được giá trị thực tế có giống thang `1_L1`...`8_L8` thấy trong khảo sát Workday hay không (2 nguồn dữ liệu khác nhau, không có bằng chứng PA map đúng thang đó) |
| Giới tính | **Có** — `gender` | |
| Mã nhân viên | **Có** — `code` (và `id` cũng ghi là "= Code/EmployeeID" theo comment, nghĩa là 2 field có thể trùng giá trị) | |
| Mã nhân viên cũ | **Không có** | Không có field nào lưu riêng "mã cũ" bên cạnh mã hiện tại — xem mục 4 |

## 4. Có bảng nào lưu mã nhân viên cũ / mã tổ chức cũ không?

**Không.** Đã grep toàn bộ `schema.prisma` và `packages/api/src` với các từ khoá `oldCode`, `legacyCode`, `previousCode`, `oldId`, `legacyId`, `previousId`, `oldEmployee`, `legacyEmployee` (không phân biệt hoa thường) — **không có kết quả nào**. Không có bảng mapping mã cũ↔mã mới cho cả nhân viên lẫn tổ chức. `AssetEmployee.id` và `AssetEmployee.code` chỉ lưu **một** giá trị mã tại thời điểm đồng bộ gần nhất (bị `upsert` ghi đè, trừ khi `manualOverride=true`) — nếu PA gửi `ID` mới cho cùng một người (đổi định dạng mã), `upsert` theo `id` sẽ **tạo bản ghi mới** thay vì cập nhật bản ghi cũ, vì `id` chính là khoá chính. Nói cách khác: **nếu một nhân viên đổi từ mã số cũ sang mã `EE` mới, hệ thống hiện tại sẽ thấy đó là hai `AssetEmployee` khác nhau**, không có cơ chế nào liên kết lại — đây là rủi ro thật cần lưu ý cho BR-80, không phải suy đoán: nó suy trực tiếp từ việc `id` (khoá chính) = PA `ID` và `upsert` chỉ match theo khoá đó.

## 5. Mở rộng luồng Power Automate hay viết Workday SOAP client mới?

Dựa hoàn toàn trên các phát hiện code ở trên (không phỏng đoán chung chung):

### Ủng hộ mở rộng luồng PA sẵn có
- Đã có transport hoạt động thật, đã idempotent (`upsert`), đã có van an toàn `manualOverride`, đã có bảng đích (`AssetEmployee`, `AssetOrg`) và đã có code downstream phụ thuộc vào chúng (`employee-supervisor.ts`, `departments.service.ts`, `requests.service.ts`, `users.service.ts` — 4+ nơi dùng `AssetEmployee` cho việc định tuyến duyệt/hiển thị phòng ban). Thêm field mới (VD: `contractType`, `probationEndDate`, `managementLevel` thật) chỉ cần: (a) xin PA flow trả thêm field trong payload JSON hiện có, (b) thêm dòng vào object `fields` ở `sync/employees` (dòng 1646–1666), (c) 1 migration Prisma thêm cột — không cần viết transport mới, không cần xử lý XML/SOAP/WSDL, không cần thư viện mới (`docs/uniform/03-technical-design.md` ADR-04 đã ghi: repo **hiện không có bất kỳ SOAP/XML client nào**, module đồng phục sẽ là cái đầu tiên nếu chọn SOAP).
- Rủi ro kỹ thuật thấp hơn nhiều: không phải học WSDL/XML namespace của Workday, không phải tự quản lý certificate/OAuth của Workday Web Services, tận dụng đúng pattern bảo mật đã có (`SYNC_API_KEY` header, không phải thêm credential loại mới).

### Ủng hộ Workday SOAP/RaaS mới (hoặc ít nhất phải cân nhắc)
- **Luồng PA hiện tại thiếu nhiều field mà khảo sát Workday thật của bạn cho thấy đang tồn tại và có ý nghĩa nghiệp vụ**: loại hợp đồng (`EMPLOYEE_CONTRACT_TYPE-6-7/8/10`), trạng thái hợp đồng (`Open/Closed/Suspend`), dữ liệu thử việc chi tiết (ngày kết thúc, gia hạn, nhiều đợt — 216–222 trong `workday_catalog.txt`), pháp nhân/công ty rõ ràng (`Coteccons`/`Unicons`/`Dummy...`), cấp bậc quản lý theo thang `1_L1`..`8_L8`, cost center, loại thời gian làm (full/part-time). **Không có bằng chứng nào trong code cho thấy PA flow phía sau lấy các field này từ Workday hay có thể lấy được** — vì PA flow là hộp đen với repo này (xem mục 1), **không chắc mở rộng payload có khả thi phía PA hay không, hay PA flow đó thậm chí có đang đọc từ Workday hay không** — đây là câu hỏi phải hỏi trực tiếp người quản lý flow PA, không suy được từ code.
- **Vấn đề mã cũ/mã mới (mục 4) chưa được giải quyết ở bất kỳ đâu** — nếu module đồng phục phải phân biệt đúng nhân viên xuyên suốt lịch sử đổi mã (BR-80), luồng PA hiện tại (khoá theo `id` = mã PA) sẽ **tạo bản ghi trùng** khi mã đổi, bất kể đi qua PA mở rộng hay Workday SOAP mới — đây là vấn đề thiết kế bảng (cần thêm bảng mapping mã cũ↔mã mới, hoặc dùng CCCD/`idNumber` làm khoá match phụ), **không tự động được giải quyết chỉ bằng cách đổi nguồn dữ liệu**.

### Khuyến nghị (dựa trên bằng chứng đã có, không phải quyết định thay bạn)
1. **Bước 1 bắt buộc trước khi chọn:** hỏi người quản lý Power Automate flow đứng sau `SYNC_EMPLOYEES_URL` xem (a) nó có đang đọc từ Workday không, (b) có thể mở rộng payload để trả thêm `contractType`/`contractStatus`/probation-detail/`companyName`/`employeeLevel` (thang chuẩn) hay không. Đây là thông tin **không nằm trong repo**, chỉ người vận hành PA mới trả lời được.
2. Nếu PA **đã** lấy từ Workday và **có thể** mở rộng payload → mở rộng luồng sẵn có gần như chắc chắn rẻ hơn viết SOAP client (tận dụng toàn bộ hạ tầng `upsert`/`manualOverride`/downstream code đã có).
3. Nếu PA **không** lấy từ Workday, hoặc **không thể** mở rộng (VD: PA flow do bên khác quản lý, không sửa được) → khi đó viết client mới là bắt buộc, nhưng nên ưu tiên **Workday RaaS (Report-as-a-Service, trả JSON/CSV)** thay vì SOAP thuần, đúng như ADR-04 đã gợi ý — vì repo chưa có hạ tầng XML/SOAP nào, còn RaaS JSON có thể tái dùng gần như nguyên xi pattern `fetchPaJson`/`upsert`/`manualOverride` đang có trong `assets.ts`, giảm rủi ro và thời gian phát triển so với SOAP.
4. **Bất kể chọn đường nào**, vấn đề mã cũ/mã mới (mục 4) phải được thiết kế riêng ở tầng bảng dữ liệu module đồng phục (ví dụ: khoá theo `idNumber`/CCCD thay vì mã nhân viên khi có thể, hoặc thêm bảng `EmployeeCodeAlias`) — không được giải quyết tự động chỉ bằng việc đổi nguồn.
