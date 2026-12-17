# KẾ HOẠCH PHÁT TRIỂN MODULE BUSINESS TRIP (QUẢN LÝ CÔNG TÁC)
## Hệ thống EMS-IT-Portal — Coteccons Construction Joint Stock Company

> **Phiên bản tài liệu:** 1.0.0  
> **Ngày lập:** 22/10/2026  
> **Tác giả:** Đội ngũ Kiến trúc sư Hệ thống & Kỹ sư Phần mềm EMS-IT-Portal  
> **Mục tiêu:** Chuyển đổi và nâng cấp toàn diện ứng dụng **ADM - Business Trip** từ nền tảng Power Apps (SharePoint Data Source) sang hệ sinh thái Web hiện đại Monorepo của Coteccons (**Next.js 14 App Router** + **Express / TypeScript** + **Prisma / PostgreSQL 16** + **BullMQ / Redis**).

---

## MỤC LỤC
1. [Phân tích Nghiệp vụ & Luồng trạng thái (Business Logic & State Machine)](#1-phân-tích-nghiệp-vụ--luồng-trạng-thái-business-logic--state-machine)
2. [Thiết kế Cơ sở dữ liệu (Prisma Schema Mapping)](#2-thiết-kế-cơ-sở-dữ-liệu-prisma-schema-mapping)
3. [Thiết kế API & Tích hợp Backend (`packages/api`)](#3-thiết-kế-api--tích-hợp-backend-packagesapi)
4. [Kiến trúc Giao diện Frontend (`packages/web`)](#4-kiến-trúc-giao-diện-frontend-packagesweb)
5. [Lộ trình triển khai từng bước (Implementation Phases)](#5-lộ-trình-triển-khai-từng-bước-implementation-phases)
6. [Các điểm mờ cần xác nhận (Open Questions & Edge Cases)](#6-các-điểm-mờ-cần-xác-nhận-open-questions--edge-cases)

---

## 1. PHÂN TÍCH NGHIỆP VỤ & LUỒNG TRẠNG THÁI (BUSINESS LOGIC & STATE MACHINE)

### 1.1. Giải mã Công thức Power Fx & Quy tắc Nghiệp vụ Trọng tâm

Từ việc bóc tách mã nguồn Power Fx trong `Docs_BusinessTrip/Code/` (`MH_Loading.yaml`, `MH_Main2.yaml`, `MH_Form.yaml`) và dữ liệu lịch sử trong `DBDocs`:

1. **Khởi tạo và Nhận diện Định danh (`MH_Loading.yaml: L20-L40`):**
   - Lấy email từ tài khoản SSO Office 365 (`MyProfile.Mail` / `User().Email`).
   - Khớp thông tin nhân sự trong danh bạ `EmployeeList` để lấy `DirectSuperVisorID` (Quản lý trực tiếp), `SeniorManagerID` (Quản lý cấp cao), `OrgStructureID` (Phòng ban/Dự án) và chức vụ.
   - Kiểm tra vai trò trong bảng `ListPermission`:
     - `Administrative Office`: Quyền quản lý vé, khách sạn, nhà công vụ theo khu vực (North / Central / Southern).
     - `Super Administrators`: Cấu hình danh mục và hệ thống.
     - Người dùng thông thường (`Var_UserRole.Role <> "Vendor"`): Tạo và theo dõi công tác của bản thân.

2. **Cơ chế Xác định Chuỗi Phê duyệt Tự động (`MH_Form.yaml: L67-L159`):**
   - Công thức tính số cấp duyệt `Temp_Level`:
     $$\text{Temp\_Level} = 2 + \text{ExtraApprovalLevels}$$
     Trong đó:
     - Kiểm tra ngoại lệ trong bảng `ExceptionList`: Nếu người tạo thuộc diện ngoại lệ (ví dụ: Tổng Giám đốc Bolat Duisenov, các Giám đốc Khối), cấp duyệt được gán cố định theo `LevelApproval` (0 hoặc 1 cấp).
     - Nếu không thuộc ngoại lệ:
       - Nếu đơn vị là `InternalAffairs = true` (Khối Nội chính) hoặc `SeniorManagerID` trùng `DirectSuperVisorID` (hoặc trống/null): Chỉ cần **1 cấp quản lý duyệt** $\rightarrow \text{Temp\_Level} = 3$ (1: Tạo đơn, 2: Duyệt, 3: Hành chính).
       - Ngược lại: Cần **2 cấp quản lý duyệt** $\rightarrow \text{Temp\_Level} = 4$ (1: Tạo đơn, 2: Direct Supervisor duyệt, 3: Senior Manager duyệt, 4: Hành chính xuất vé/phòng).
     - Bước cuối cùng ($\text{Temp\_Level}$) luôn là **"Administrative Upload"** do Hành chính văn phòng khu vực (`AdministrativeOffice`) xử lý.

3. **Luồng Lưu dữ liệu Phức hợp (`MH_Form.yaml: L1295-L1403`):**
   - Khi Submit: Tạo mã định danh duy nhất `RequestKey` (GUID v4).
   - `PassengerList`: Danh sách nhân viên tham gia (Hỗ trợ 1 người đi hoặc đoàn nhiều người, lưu kèm thông tin Visa, chức vụ, bộ phận, cấp bậc).
   - `DestinationList`: Lịch trình các chặng bay/di chuyển (Thời gian, điểm đi, điểm đến, hạng vé, phân bổ hành khách cho từng chặng).
   - `StayList`: Nhu cầu lưu trú (Địa điểm, loại lưu trú: Nhà công vụ Coteccons hay Khách sạn, ngày Check-in/Check-out).
   - `RequestList_1`: Tích hợp đặt xe đưa đón công tác (nếu có chọn `Var_PanelCar = true`).
   - `HistoryFlow`: Lưu vết từng bước duyệt, người hành động (`ActionBy`), kết quả (`Submited`, `Approved`, `Rejected`, `Request Update`), ghi chú (`Comment`) và thời gian thực hiện (`RecordTime`).

---

### 1.2. Các Đối tượng Tham gia (Actors & Roles)

```
+-----------------------------------------------------------------------------------+
|                            CÁC VAI TRÒ TRONG HỆ THỐNG                            |
+---------------------+-------------------------------------------------------------+
| Vai trò             | Trách nhiệm và Quyền hạn                                    |
+---------------------+-------------------------------------------------------------+
| Requester           | - Tạo yêu cầu công tác cho cá nhân hoặc đoàn nhân sự.       |
| (Người tạo đơn)     | - Nhập lịch trình di chuyển, nhu cầu chỗ ở, nhu cầu xe.    |
|                     | - Chỉnh sửa / bổ sung khi có yêu cầu (Request Update).      |
|                     | - Tạo yêu cầu Đổi lịch / Hủy chuyến (Change Request).       |
+---------------------+-------------------------------------------------------------+
| Approver L1         | - Quản lý trực tiếp (Direct Supervisor / Site Manager).     |
| (Quản lý trực tiếp) | - Kiểm tra tính hợp lý của mục đích, thời gian công tác.    |
|                     | - Quyền: Duyệt (Approve), Từ chối (Reject), Yêu cầu sửa.    |
+---------------------+-------------------------------------------------------------+
| Approver L2         | - Trưởng bộ phận / Giám đốc Khối / Project Director.        |
| (Quản lý cấp cao)   | - Đánh giá ngân sách và kế hoạch nguồn lực cấp đơn vị.      |
|                     | - Quyền: Duyệt (Approve), Từ chối (Reject), Yêu cầu sửa.    |
+---------------------+-------------------------------------------------------------+
| Administrative      | - Cán bộ Hành chính phụ trách theo vùng (Bắc / Trung / Nam).|
| Office (Hành chính) | - Đặt vé máy bay, phân hạng vé, nhập chi phí & upload E-ticket.|
|                     | - Bố trí phòng: Phân bổ Nhà công vụ (miễn phí) hoặc đặt     |
|                     |   Khách sạn ngoài theo đúng định mức cấp bậc (BudgetList).  |
|                     | - Bố trí xe đưa đón: Điều xe công vụ nội bộ hoặc thuê xe.   |
|                     | - Xác nhận hoàn tất cấp dịch vụ -> Chuyển sang Confirmed.   |
+---------------------+-------------------------------------------------------------+
| Super Admin         | - Quản trị hệ thống, danh mục nhà công vụ, căn hộ, phòng.   |
| (Quản trị hệ thống) | - Cấu hình định mức chi phí khách sạn theo Rank nhân viên.  |
|                     | - Cấu hình bảng phê duyệt ngoại lệ (ExceptionList).         |
+---------------------+-------------------------------------------------------------+
```

---

### 1.3. Sơ đồ Luồng trạng thái Toàn diện (Status Lifecycle & State Machine)

```mermaid
stateDiagram-v2
    [*] --> Draft : Tạo mới đơn công tác
    
    Draft --> Draft : Lưu nháp / Chỉnh sửa
    Draft --> Waiting_for_Approval : Gửi phê duyệt (Submit)
    Draft --> Canceled : Hủy đơn nháp

    state Waiting_for_Approval {
        [*] --> Step2_LineManager : Chờ QL trực tiếp
        Step2_LineManager --> Step3_SeniorManager : L1 Duyệt (nếu có 2 cấp)
        Step2_LineManager --> Rejected : L1 Từ chối
        Step2_LineManager --> Request_Update : L1 Yêu cầu sửa
        
        Step3_SeniorManager --> Rejected : L2 Từ chối
        Step3_SeniorManager --> Request_Update : L2 Yêu cầu sửa
        Step3_SeniorManager --> Approved_Chain : L2 Duyệt
        Step2_LineManager --> Approved_Chain : L1 Duyệt (nếu chỉ có 1 cấp)
    }

    Request_Update --> Waiting_for_Approval : Requester cập nhật & Gửi lại
    Request_Update --> Canceled : Requester chủ động hủy

    Approved_Chain --> Waiting_for_Administrative : Bàn giao sang Hành chính

    state Waiting_for_Administrative {
        [*] --> Processing_Services : Hành chính tiếp nhận
        Processing_Services --> Booking_Flights : Đặt vé máy bay & Upload vé
        Processing_Services --> Booking_Accommodation : Bố trí Nhà công vụ / Khách sạn
        Processing_Services --> Booking_Car : Phân xe công tác (nếu có yêu cầu)
        
        Booking_Flights --> All_Services_Ready
        Booking_Accommodation --> All_Services_Ready
        Booking_Car --> All_Services_Ready
        
        Processing_Services --> Request_Update : Hành chính yêu cầu đổi thông tin
    }

    All_Services_Ready --> Confirmed : Hành chính xác nhận hoàn tất (Bắn vé cho đoàn)

    state In_Trip {
        Confirmed --> Trip_Completed : Hết ngày công tác
        Confirmed --> Change_Requested : Phát sinh Đổi lịch / Hủy vé
    }

    state Change_Requested {
        [*] --> Admin_Check_Change : Hành chính kiểm tra phí phát sinh
        Admin_Check_Change --> Manager_Approve_Change : Quản lý duyệt chi phí đổi/hủy
        Manager_Approve_Change --> Change_Confirmed : Xác nhận vé mới / Hoàn tất hủy
        Manager_Approve_Change --> Change_Rejected : Từ chối đổi (giữ nguyên vé cũ)
    }

    Change_Confirmed --> Confirmed : Cập nhật lại lịch trình mới
    Change_Confirmed --> Canceled : Hủy toàn bộ chuyến đi

    Trip_Completed --> [*]
    Rejected --> [*]
    Canceled --> [*]
```

---

### 1.4. Ma trận Điều kiện Rẽ nhánh Nghiệp vụ (Branching Rules Matrix)

| Tiêu chí phân loại | Điều kiện logic | Xử lý nghiệp vụ & Ràng buộc hệ thống |
| :--- | :--- | :--- |
| **Phạm vi địa lý** | `Departure Area = "Abroad"` (Nước ngoài) | - Yêu cầu bắt buộc kiểm tra trường `HaveVisa = true` cho từng hành khách.<br>- Cần nhập số Hộ chiếu (Passport No.) và ngày hết hạn.<br>- Quy trình bắt buộc duyệt qua Giám đốc Khối/Khối Ngoại giao & Nhân sự. |
| **Phạm vi địa lý** | `Departure Area in ["North", "Central", "Southern"]` (Trong nước) | - Chỉ cần số CCCD/CMND khớp với dữ liệu từ `AssetEmployee.idNumber`.<br>- Phân bổ về hộp thư Hành chính tương ứng theo miền để xử lý. |
| **Thời gian lưu trú** | `TotalDays <= 1` & `Overnight = false` (Đi trong ngày) | - Ẩn toàn bộ mục Đặt chỗ ở (`StayList`).<br>- Không phát sinh định mức phòng khách sạn. Chỉ xử lý vé máy bay hoặc xe đưa đón. |
| **Thời gian lưu trú** | `Overnight = true` (Qua đêm) | - Bắt buộc nhập ít nhất 1 bản ghi `StayList` với `CheckIn < CheckOut`.<br>- Kiểm tra số đêm lưu trú phải tương ứng với lịch trình di chuyển. |
| **Loại hình lưu trú** | `StayType = "Official houses"` (Nhà công vụ Coteccons) | - Tra cứu danh sách căn hộ tại Hà Nội / Đà Nẵng từ `OfficialHouse`.<br>- Kiểm tra tình trạng trống (Availability Check) của Phòng/Giường theo khoảng thời gian `[CheckIn, CheckOut]`.<br>- Miễn phí chi phí lưu trú cho công ty. |
| **Loại hình lưu trú** | `StayType = "Hotels"` (Khách sạn ngoài) | - Kiểm tra định mức cấp bậc (`BudgetList`):<br>  + Cấp Quản lý (Level 6 / Manager): Tối đa **1.200.000 VNĐ / đêm**.<br>  + Chuyên viên: Tối đa **700.000 VNĐ / đêm**.<br>  + Nhân viên: Tối đa **500.000 VNĐ / đêm**.<br>- Nếu khách sạn vượt trần: Hiển thị cảnh báo và yêu cầu giải trình lý do vượt định mức. |
| **Phương tiện di chuyển** | `Transport = "Flights"` (Máy bay) | - Quản lý hạng vé: Nhân viên/Chuyên viên/Quản lý đi hạng `Economy`. Hạng `Business` chỉ áp dụng cho Ban Tổng Giám đốc hoặc ngoại lệ có phê duyệt.<br>- Hành chính phụ trách nhập mã code PNR, số hiệu chuyến bay, giờ bay thực tế và đính kèm file E-ticket. |
| **Phương tiện di chuyển** | `Transport = "Car"` hoặc `Var_PanelCar = true` (Xe đưa đón) | - Kích hoạt yêu cầu điều xe: Điểm đón (`PickupPoint`), Điểm trả (`DropoffPoint`), khứ hồi hay 1 chiều.<br>- Bộ phận điều xe phân công: Xe công ty (Lexus, Carnival, Innova) kèm thông tin tài xế + SĐT, hoặc thuê xe dịch vụ ngoài. |

---

## 2. THIẾT KẾ CƠ SỞ DỮ LIỆU (PRISMA SCHEMA MAPPING)

### 2.1. Phân tích Chuẩn hóa từ CSV Power Apps sang PostgreSQL

Các bảng SharePoint cũ có nhiều trường dữ liệu rác (metadata của SharePoint như `ComplianceAssetId`, `OData_...`, `AuthorId`, `EditorId`, `FileSystemObjectType`...) và quan hệ lỏng lẻo thông qua chuỗi Text email hoặc số ID tự tăng. Chuẩn hóa sang chuẩn quan hệ của PostgreSQL 16 trong Prisma Client:

1. **`RequestList.csv` $\rightarrow$ Model `BusinessTripRequest`**:
   - `RequestKey` (GUID) chuyển thành UUID hoặc CUID duy nhất.
   - Thêm quan hệ Foreign Key với `User` (Requester, Creator), `Department` (Phòng ban công tác).
   - Tách các trường ước tính chi phí và chi phí thực tế thành các trường `Decimal`.

2. **`PassengerList.csv` $\rightarrow$ Model `BusinessTripParticipant`**:
   - Liên kết trực tiếp với `userId` (nếu là nhân viên có tài khoản EMS) và `AssetEmployee` (dữ liệu HR Workday).
   - Lưu trữ thông tin CCCD/Passport, Visa, chức danh, cấp bậc tại thời điểm đi công tác.

3. **`DestinationList.csv` $\rightarrow$ Model `BusinessTripItinerary`**:
   - Quản lý các chặng di chuyển (Chặng đi, chặng về, nối chuyến).
   - Liên kết với E-ticket attachments (lưu trong hệ thống lưu trữ object storage của Portal).

4. **`StayList.csv` $\rightarrow$ Model `BusinessTripStay`**:
   - Quản lý thông tin đặt phòng (Nhà công vụ hoặc Khách sạn).
   - Liên kết trực tiếp với hệ thống Nhà công vụ nội bộ (`OfficialHouseBed`, `OfficialHouseBooking`).

5. **`HistoryFlow.csv` $\rightarrow$ Model `BusinessTripApprovalLog`**:
   - Lưu lịch sử duyệt tường minh: Bước, vai trò, người duyệt, hành động, lý do, thời gian.

6. **`ChangeRequestList.csv` $\rightarrow$ Model `BusinessTripChangeRequest`**:
   - Xử lý các yêu cầu thay đổi lịch trình hoặc hủy chuyến sau khi đơn đã duyệt.

7. **`BudgetList.csv`, `ExceptionList.csv`, `DataCarList.csv` $\rightarrow$ Các bảng Master Data cấu hình**:
   - `BusinessTripBudgetPolicy`: Định mức khách sạn theo cấp bậc.
   - `BusinessTripApprovalException`: Ngoại lệ duyệt của các lãnh đạo cấp cao.
   - `FleetCar`: Quản lý xe công vụ phục vụ công tác.

---

### 2.2. Prisma Schema Code Snippet (Bổ sung vào `packages/api/prisma/schema.prisma`)

```prisma
// ─── BUSINESS TRIP MANAGEMENT MODULE ──────────────────────────────────────────

enum BusinessTripStatus {
  DRAFT                             // Bản nháp
  WAITING_FOR_APPROVAL              // Chờ quản lý phê duyệt
  REQUEST_UPDATE                    // Yêu cầu chỉnh sửa / bổ sung
  WAITING_FOR_ADMINISTRATIVE        // Đã duyệt, chờ Hành chính đặt dịch vụ
  CONFIRMED                         // Hoàn tất (Đã có vé/phòng/xe)
  REJECTED                          // Bị từ chối
  CANCELLED                         // Đã hủy
}

enum BusinessTripRegion {
  NORTH     // Miền Bắc (VPHN)
  CENTRAL   // Miền Trung (Đà Nẵng)
  SOUTHERN  // Miền Nam (Trụ sở chính Coteccons)
  ABROAD    // Nước ngoài
}

enum TransportType {
  FLIGHTS   // Máy bay
  TRAIN     // Tàu hỏa
  CAR       // Xe ô tô đưa đón
  OTHER     // Khác
}

enum TicketClass {
  ECONOMY   // Hạng phổ thông
  BUSINESS  // Hạng thương gia
}

enum StayType {
  OFFICIAL_HOUSE  // Nhà công vụ Coteccons
  HOTEL           // Khách sạn ngoài
}

enum ChangeRequestType {
  UPDATE_SCHEDULE // Đổi giờ / ngày bay / phòng
  CANCEL_TRIP     // Hủy chuyến công tác
}

// 1. Đơn đăng ký công tác chính
model BusinessTripRequest {
  id                  String             @id @default(cuid())
  code                String             @unique // Mã hiển thị, ví dụ: "BT-2026-0001"
  requestKey          String             @unique @default(uuid()) // GUID đồng bộ hệ thống cũ
  title               String             // Tiêu đề chuyến công tác
  purpose             String?            @db.Text // Mục đích chi tiết
  
  // Thông tin phòng ban & chi phí
  departmentId        String?
  department          Department?        @relation(fields: [departmentId], references: [id])
  costCenterCode      String?            // Mã Cost Center (ví dụ: CC00146, CC25-02.01)
  departureRegion     BusinessTripRegion @default(SOUTHERN) // Khu vực xuất phát
  administrativeRegion BusinessTripRegion @default(SOUTHERN) // Khu vực Hành chính phụ trách
  
  // Trạng thái & Chu kỳ duyệt
  status              BusinessTripStatus @default(DRAFT)
  currentStep         Int                @default(1)
  totalSteps          Int                @default(3)
  
  // Người yêu cầu & Người tạo
  requesterId         String
  requester           User               @relation("BusinessTripRequester", fields: [requesterId], references: [id])
  createdById         String
  creator             User               @relation("BusinessTripCreator", fields: [createdById], references: [id])
  
  // Dự toán chi phí (VND)
  estimatePlaneCost   Decimal            @default(0) @db.Decimal(12, 2)
  estimateHotelCost   Decimal            @default(0) @db.Decimal(12, 2)
  estimateOtherCost   Decimal            @default(0) @db.Decimal(12, 2)
  totalEstimateCost   Decimal            @default(0) @db.Decimal(12, 2)
  
  // Chi phí thực tế do Hành chính tổng hợp (VND)
  actualCost          Decimal            @default(0) @db.Decimal(12, 2)
  
  // Tùy chọn đi kèm
  hasCarBooking       Boolean            @default(false) // Có đăng ký xe đưa đón không
  carBookingNote      String?            @db.Text
  note                String?            @db.Text
  
  createdAt           DateTime           @default(now())
  updatedAt           DateTime           @updatedAt

  // Quan hệ
  participants        BusinessTripParticipant[]
  itineraries         BusinessTripItinerary[]
  stays               BusinessTripStay[]
  carRequests         BusinessTripCarRequest[]
  approvalLogs        BusinessTripApprovalLog[]
  changeRequests      BusinessTripChangeRequest[]

  @@index([status])
  @@index([requesterId])
  @@index([departmentId])
  @@index([departureRegion])
  @@index([createdAt])
  @@map("business_trip_requests")
}

// 2. Danh sách nhân sự tham gia chuyến đi
model BusinessTripParticipant {
  id                  String              @id @default(cuid())
  tripId              String
  trip                BusinessTripRequest @relation(fields: [tripId], references: [id], onDelete: Cascade)
  
  userId              String?             // Null nếu nhân sự là đối tác ngoài
  user                User?               @relation(fields: [userId], references: [id])
  employeeCode        String?             // Khớp với AssetEmployee.code
  fullName            String
  businessEmail       String
  phoneNumber         String?
  jobTitle            String?
  departmentName      String?
  employeeRank        String?             // Cấp bậc (Manager, Specialist, Staff) để tính định mức
  costCenterCode      String?
  
  haveVisa            Boolean             @default(false)
  passportNumber      String?
  idCardNumber        String?             // Số CCCD
  
  lineManagerEmail    String?
  deptHeadEmail       String?
  
  createdAt           DateTime            @default(now())

  @@index([tripId])
  @@index([businessEmail])
  @@map("business_trip_participants")
}

// 3. Lịch trình di chuyển (Chặng máy bay / tàu xe)
model BusinessTripItinerary {
  id                  String              @id @default(cuid())
  tripId              String
  trip                BusinessTripRequest @relation(fields: [tripId], references: [id], onDelete: Cascade)
  
  transport           TransportType       @default(FLIGHTS)
  ticketClass         TicketClass         @default(ECONOMY)
  fromLocation        String              // Nơi đi (Ví dụ: Sân bay Tân Sơn Nhất)
  toLocation          String              // Nơi đến (Ví dụ: Sân bay Nội Bài)
  departureTime       DateTime            // Ngày & giờ xuất phát
  isReturnTrip        Boolean             @default(false) // Chặng về
  
  // Hành khách trên chặng này (lưu danh sách email dạng mảng JSON)
  passengerEmails     Json                @default("[]")
  
  // Thông tin do Hành chính hoàn thiện
  bookingCode         String?             // Mã đặt chỗ (PNR)
  flightNumber        String?             // Số hiệu chuyến bay (VN210, VJ123...)
  actualCost          Decimal?            @db.Decimal(12, 2)
  adminNotes          String?             @db.Text
  ticketAttachmentUrl String?             // File vé điện tử đính kèm
  
  note                String?
  createdAt           DateTime            @default(now())
  updatedAt           DateTime            @updatedAt

  @@index([tripId])
  @@map("business_trip_itineraries")
}

// 4. Nhu cầu lưu trú (Nhà công vụ hoặc Khách sạn)
model BusinessTripStay {
  id                  String              @id @default(cuid())
  tripId              String
  trip                BusinessTripRequest @relation(fields: [tripId], references: [id], onDelete: Cascade)
  
  stayType            StayType            @default(OFFICIAL_HOUSE)
  location            String              // Tỉnh/Thành phố hoặc Tên căn hộ / Khách sạn
  checkInDate         DateTime
  checkOutDate        DateTime
  totalNights         Int                 @default(1)
  
  passengerEmails     Json                @default("[]")
  
  // Nếu là Nhà công vụ nội bộ
  officialHouseBedId  String?
  officialHouseBed    OfficialHouseBed?   @relation(fields: [officialHouseBedId], references: [id])
  
  // Nếu là Khách sạn ngoài
  hotelName           String?
  roomStandard        String?             // Loại phòng
  budgetPerNight      Decimal?            @db.Decimal(12, 2) // Định mức theo chính sách
  actualCost          Decimal?            @db.Decimal(12, 2) // Chi phí thực tế
  adminNotes          String?             @db.Text
  
  note                String?
  createdAt           DateTime            @default(now())
  updatedAt           DateTime            @updatedAt

  @@index([tripId])
  @@index([officialHouseBedId])
  @@map("business_trip_stays")
}

// 5. Yêu cầu xe đưa đón công tác (Liên kết phân hệ điều xe)
model BusinessTripCarRequest {
  id                  String              @id @default(cuid())
  tripId              String
  trip                BusinessTripRequest @relation(fields: [tripId], references: [id], onDelete: Cascade)
  
  pickupPoint         String              // Điểm đón
  dropoffPoint        String              // Điểm đến
  startTime           DateTime
  endTime             DateTime
  numberOfPassengers  Int                 @default(1)
  isRoundTrip         Boolean             @default(false)
  isOvernight         Boolean             @default(false)
  
  // Thông tin điều phối của Hành chính
  carMethod           String?             // "COMPANY_CAR" (Xe công ty) hoặc "RENTAL_CAR" (Xe thuê)
  assignedCarNumber   String?             // Biển số xe điều động
  driverName          String?             // Tên tài xế
  driverPhone         String?             // SĐT tài xế
  status              String              @default("PENDING") // PENDING | ASSIGNED | COMPLETED | CANCELLED
  adminNotes          String?             @db.Text

  createdAt           DateTime            @default(now())
  updatedAt           DateTime            @updatedAt

  @@index([tripId])
  @@map("business_trip_car_requests")
}

// 6. Lịch sử duyệt & Hành động (Approval Timeline Log)
model BusinessTripApprovalLog {
  id                  String              @id @default(cuid())
  tripId              String
  trip                BusinessTripRequest @relation(fields: [tripId], references: [id], onDelete: Cascade)
  
  step                Int                 // Thứ tự bước: 1, 2, 3...
  stepName            String              // "Create Request", "Line Manager Approval", "Administrative Processing"...
  actorId             String?
  actor               User?               @relation(fields: [actorId], references: [id])
  actorEmail          String
  actorName           String
  action              String              // "SUBMITTED", "APPROVED", "REJECTED", "REQUEST_UPDATE", "CONFIRMED"
  comment             String?             @db.Text
  recordTime          DateTime            @default(now())

  @@index([tripId])
  @@index([actorEmail])
  @@map("business_trip_approval_logs")
}

// 7. Yêu cầu thay đổi / Hủy chuyến công tác (Change Request)
model BusinessTripChangeRequest {
  id                  String              @id @default(cuid())
  tripId              String
  trip                BusinessTripRequest @relation(fields: [tripId], references: [id], onDelete: Cascade)
  
  classify            ChangeRequestType   @default(UPDATE_SCHEDULE)
  reason              String              @db.Text
  requestedById       String
  requestedBy         User                @relation(fields: [requestedById], references: [id])
  
  status              String              @default("WAITING_ADMIN") // WAITING_ADMIN | WAITING_APPROVAL | APPROVED | REJECTED
  adminNotes          String?             @db.Text
  additionalCost      Decimal             @default(0) @db.Decimal(12, 2) // Phí đổi vé/hủy vé phát sinh
  
  jsonFlow            Json                @default("[]") // Lịch sử duyệt của change request
  
  createdAt           DateTime            @default(now())
  updatedAt           DateTime            @updatedAt

  @@index([tripId])
  @@map("business_trip_change_requests")
}

// 8. Quản lý Nhà công vụ (Official Houses)
model OfficialHouse {
  id                  String              @id @default(cuid())
  name                String              // Ví dụ: "Căn hộ B201 - HYATT REGENCY DANANG"
  region              BusinessTripRegion  @default(CENTRAL)
  address             String
  location            String
  totalArea           String?
  facilities          String?             @db.Text
  description         String?             @db.Text
  isActive            Boolean             @default(true)
  
  rooms               OfficialHouseRoom[]
  createdAt           DateTime            @default(now())
  updatedAt           DateTime            @updatedAt

  @@map("official_houses")
}

model OfficialHouseRoom {
  id                  String              @id @default(cuid())
  houseId             String
  house               OfficialHouse       @relation(fields: [houseId], references: [id], onDelete: Cascade)
  roomName            String              // Ví dụ: "PHÒNG NGỦ 1"
  capacity            Int                 @default(2)
  isBookable          Boolean             @default(true)
  
  beds                OfficialHouseBed[]
  createdAt           DateTime            @default(now())

  @@index([houseId])
  @@map("official_house_rooms")
}

model OfficialHouseBed {
  id                  String              @id @default(cuid())
  roomId              String
  room                OfficialHouseRoom   @relation(fields: [roomId], references: [id], onDelete: Cascade)
  bedName             String              // Ví dụ: "GIƯỜNG 1", "GIƯỜNG 2"
  isBookable          Boolean             @default(true)
  
  stays               BusinessTripStay[]
  createdAt           DateTime            @default(now())

  @@index([roomId])
  @@map("official_house_beds")
}

// 9. Chính sách Định mức Khách sạn theo Cấp bậc (Budget Policy)
model BusinessTripBudgetPolicy {
  id                  String              @id @default(cuid())
  employeeRank        String              @unique // "Tổng Giám đốc", "Quản lý cấp cao", "Chuyên viên - 01", "Nhân viên - 01"...
  maxBudgetPerNight   Decimal?            @db.Decimal(12, 2) // VND / đêm (null = Không giới hạn/Linh hoạt)
  typeCost            String              @default("Hotel")
  currency            String              @default("VND")
  note                String?
  updatedAt           DateTime            @updatedAt

  @@map("business_trip_budget_policies")
}

// 10. Danh sách Ngoại lệ Duyệt (Approval Exception)
model BusinessTripApprovalException {
  id                  String              @id @default(cuid())
  userEmail           String              @unique // Email nhân sự ngoại lệ
  userName            String
  approverEmail       String              // Email người duyệt chỉ định (ví dụ Mr. Bolat)
  approverName        String
  levelApproval       Int                 @default(1) // 0: Không cần duyệt, 1: 1 cấp duyệt, 2: 2 cấp duyệt
  note                String?
  updatedAt           DateTime            @updatedAt

  @@map("business_trip_approval_exceptions")
}
```

---

## 3. THIẾT KẾ API & TÍCH HỢP BACKEND (`packages/api`)

### 3.1. Danh mục RESTful API Endpoints

Tất cả các endpoint đều yêu cầu xác thực SSO qua Middleware `requireAuth`, kế thừa quyền từ Session JWT Azure AD (`req.user`).

```
===================================================================================================
1. NHÓM API QUẢN LÝ CHUYẾN CÔNG TÁC (CRUD & TRACKING)
===================================================================================================
GET    /api/business-trips                     Danh sách chuyến công tác (hỗ trợ phân trang, lọc theo
                                               status, ngày đi, phòng ban, từ khóa tìm kiếm).
POST   /api/business-trips                     Tạo mới yêu cầu công tác (Lưu Draft hoặc Gửi duyệt).
GET    /api/business-trips/:id                 Chi tiết chuyến công tác (gồm chặng, người đi, ở, xe, log).
PATCH  /api/business-trips/:id                 Chỉnh sửa yêu cầu (chỉ khi trạng thái là DRAFT hoặc REQUEST_UPDATE).
DELETE /api/business-trips/:id/cancel          Requester hủy chuyến đi (trước khi được đặt dịch vụ).

===================================================================================================
2. NHÓM API PHÊ DUYỆT (APPROVALS)
===================================================================================================
GET    /api/business-trips/approvals/pending   Danh sách đơn công tác đang chờ user hiện tại phê duyệt.
POST   /api/business-trips/:id/approve         Phê duyệt đơn (Chuyển sang cấp tiếp theo hoặc sang Hành chính).
POST   /api/business-trips/:id/reject          Từ chối đơn (kèm lý do bắt buộc, thông báo cho Requester).
POST   /api/business-trips/:id/request-update  Yêu cầu Requester chỉnh sửa / giải trình thêm thông tin.

===================================================================================================
3. NHÓM API DÀNH RIÊNG CHO BỘ PHẬN HÀNH CHÍNH (ADMINISTRATIVE FULFILLMENT)
===================================================================================================
GET    /api/business-trips/admin/queue         Danh sách đơn đã duyệt xong các cấp, chờ Hành chính xử lý.
PATCH  /api/business-trips/:id/itineraries/:itineraryId
                                               Cập nhật vé máy bay (Mã PNR, số hiệu chuyến, giá thực tế, E-ticket).
PATCH  /api/business-trips/:id/stays/:stayId   Cập nhật chỗ ở (Phân giường nhà công vụ hoặc tên khách sạn, giá phòng).
PATCH  /api/business-trips/:id/cars/:carId     Điều phối xe (Gán xe công vụ/xe thuê, tên tài xế, SĐT).
POST   /api/business-trips/:id/fulfill-confirm Hoàn tất cấp dịch vụ -> Chuyển trạng thái sang CONFIRMED và gửi vé.

===================================================================================================
4. NHÓM API ĐỔI LỊCH & HỦY VÉ (CHANGE REQUESTS)
===================================================================================================
POST   /api/business-trips/:id/change-requests Tạo yêu cầu đổi ngày/giờ bay hoặc hủy vé sau khi đã confirmed.
GET    /api/business-trips/:id/change-requests Lịch sử các yêu cầu đổi/hủy của chuyến đi.
POST   /api/business-trips/change-requests/:changeId/process
                                               Hành chính & Quản lý duyệt chi phí đổi/hủy.

===================================================================================================
5. NHÓM API MASTER DATA & TIỆN ÍCH
===================================================================================================
GET    /api/business-trips/master/official-houses
                                               Danh sách nhà công vụ, sơ đồ phòng/giường và tình trạng trống.
GET    /api/business-trips/master/budget-policies
                                               Bảng tra cứu định mức tiền phòng theo cấp bậc nhân viên.
GET    /api/business-trips/master/fleet-cars   Danh sách xe công vụ của Coteccons theo khu vực.
GET    /api/business-trips/export/excel        Xuất báo cáo tổng hợp chi phí công tác phục vụ kế toán/kiểm toán.
```

---

### 3.2. Thiết kế Zod Validation Schemas (`packages/api/src/schemas-business-trip.ts`)

```typescript
import { z } from "zod";

export const businessTripRegionSchema = z.enum(["NORTH", "CENTRAL", "SOUTHERN", "ABROAD"]);
export const transportTypeSchema = z.enum(["FLIGHTS", "TRAIN", "CAR", "OTHER"]);
export const ticketClassSchema = z.enum(["ECONOMY", "BUSINESS"]);
export const stayTypeSchema = z.enum(["OFFICIAL_HOUSE", "HOTEL"]);

// Schema cho 1 hành khách
export const participantInputSchema = z.object({
  userId: z.string().optional(),
  fullName: z.string().min(1, "Họ tên không được để trống"),
  businessEmail: z.string().email("Email không hợp lệ"),
  phoneNumber: z.string().optional(),
  jobTitle: z.string().optional(),
  departmentName: z.string().optional(),
  employeeRank: z.string().optional(),
  costCenterCode: z.string().optional(),
  haveVisa: z.boolean().default(false),
  passportNumber: z.string().optional(),
  idCardNumber: z.string().optional(),
});

// Schema cho 1 chặng di chuyển
export const itineraryInputSchema = z.object({
  transport: transportTypeSchema.default("FLIGHTS"),
  ticketClass: ticketClassSchema.default("ECONOMY"),
  fromLocation: z.string().min(1, "Vui lòng nhập nơi xuất phát"),
  toLocation: z.string().min(1, "Vui lòng nhập nơi đến"),
  departureTime: z.string().refine((val) => !isNaN(Date.parse(val)), "Thời gian khởi hành không hợp lệ"),
  isReturnTrip: z.boolean().default(false),
  passengerEmails: z.array(z.string().email()).min(1, "Cần ít nhất 1 hành khách cho chặng đi"),
  note: z.string().optional(),
});

// Schema cho 1 chặng lưu trú
export const stayInputSchema = z.object({
  stayType: stayTypeSchema.default("OFFICIAL_HOUSE"),
  location: z.string().min(1, "Vui lòng nhập địa điểm lưu trú"),
  checkInDate: z.string().refine((val) => !isNaN(Date.parse(val)), "Ngày check-in không hợp lệ"),
  checkOutDate: z.string().refine((val) => !isNaN(Date.parse(val)), "Ngày check-out không hợp lệ"),
  passengerEmails: z.array(z.string().email()).min(1, "Cần chọn nhân sự lưu trú"),
  officialHouseBedId: z.string().optional(),
  hotelName: z.string().optional(),
  budgetPerNight: z.number().optional(),
  note: z.string().optional(),
}).refine((data) => new Date(data.checkInDate) < new Date(data.checkOutDate), {
  message: "Ngày Check-in phải trước ngày Check-out",
  path: ["checkOutDate"],
});

// Schema tạo chuyến công tác
export const createBusinessTripSchema = z.object({
  title: z.string().min(5, "Tiêu đề công tác phải từ 5 ký tự trở lên"),
  purpose: z.string().optional(),
  departmentId: z.string().min(1, "Vui lòng chọn phòng ban"),
  costCenterCode: z.string().optional(),
  departureRegion: businessTripRegionSchema.default("SOUTHERN"),
  administrativeRegion: businessTripRegionSchema.default("SOUTHERN"),
  isDraft: z.boolean().default(false),
  
  estimatePlaneCost: z.number().nonnegative().default(0),
  estimateHotelCost: z.number().nonnegative().default(0),
  estimateOtherCost: z.number().nonnegative().default(0),
  
  hasCarBooking: z.boolean().default(false),
  carBookingNote: z.string().optional(),
  note: z.string().optional(),
  
  participants: z.array(participantInputSchema).min(1, "Cần ít nhất 1 người tham gia chuyến đi"),
  itineraries: z.array(itineraryInputSchema).min(1, "Cần khai báo ít nhất 1 chặng di chuyển"),
  stays: z.array(stayInputSchema).default([]),
});

// Schema duyệt / từ chối
export const reviewTripSchema = z.object({
  action: z.enum(["APPROVE", "REJECT", "REQUEST_UPDATE"]),
  comment: z.string().min(1, "Vui lòng nhập ý kiến / lý do").optional(),
}).refine((data) => data.action === "APPROVE" || (data.comment && data.comment.trim().length > 0), {
  message: "Bắt buộc nhập lý do khi Từ chối hoặc Yêu cầu sửa đổi",
  path: ["comment"],
});

// Schema Hành chính cập nhật dịch vụ vé
export const adminFulfillTicketSchema = z.object({
  bookingCode: z.string().min(1, "Mã PNR không được trống"),
  flightNumber: z.string().min(1, "Số hiệu chuyến bay không được trống"),
  actualCost: z.number().positive("Chi phí vé phải lớn hơn 0"),
  adminNotes: z.string().optional(),
  ticketAttachmentUrl: z.string().url("Link vé điện tử không hợp lệ").optional(),
});
```

---

### 3.3. Thiết kế BullMQ Job Worker & Hệ thống Email Thông báo (`email.worker.ts`)

EMS-IT-Portal sử dụng kiến trúc **BullMQ + Redis** kết nối qua Power Automate / Graph API để gửi email template HTML chuẩn nhận diện Coteccons (Navy `#16315E`, Turquoise `#10CFC9`).

```
+---------------------------------------------------------------------------------------------------------+
|                                    CÁC THỜI ĐIỂM BẮN EMAIL THÔNG BÁO                                    |
+--------------------------+-----------------------+---------------------+--------------------------------+
| Sự kiện (Event Trigger)  | Tên Job BullMQ        | Người nhận (TO)     | Đồng kính gửi (CC)             |
+--------------------------+-----------------------+---------------------+--------------------------------+
| 1. Gửi yêu cầu duyệt     | `bt-approval-request` | Approver cấp hiện   | Requester                      |
|    (Submit đơn)          |                       | tại (Line Manager)  |                                |
+--------------------------+-----------------------+---------------------+--------------------------------+
| 2. Chuyển cấp duyệt tiếp | `bt-approval-request` | Approver cấp kế     | Requester, Approver trước      |
|    theo (L1 -> L2)       |                       | tiếp (Senior Mgr)   |                                |
+--------------------------+-----------------------+---------------------+--------------------------------+
| 3. Hoàn tất duyệt các    | `bt-admin-queue`      | Hộp thư Hành chính  | Requester, Đoàn nhân sự        |
|    cấp quản lý           |                       | khu vực (North/Cent)|                                |
+--------------------------+-----------------------+---------------------+--------------------------------+
| 4. Bị từ chối (Reject)   | `bt-rejected`         | Requester           | Toàn bộ người duyệt trước đó   |
+--------------------------+-----------------------+---------------------+--------------------------------+
| 5. Yêu cầu sửa thông tin | `bt-request-update`   | Requester           | Approver yêu cầu               |
+--------------------------+-----------------------+---------------------+--------------------------------+
| 6. Hành chính xác nhận   | `bt-confirmed`        | Toàn bộ thành viên  | Requester, Quản lý trực tiếp,  |
|    hoàn tất (CONFIRMED)  |                       | đoàn (`Passengers`) | Hành chính xử lý               |
+--------------------------+-----------------------+---------------------+--------------------------------+
| 7. Nhắc nhở trước 24h    | `bt-departure-reminder| Toàn bộ thành viên  | Requester                      |
|    khởi hành             |                       | đoàn công tác       |                                |
+--------------------------+-----------------------+---------------------+--------------------------------+
```

**Cấu trúc Nội dung Email Xác nhận Dịch vụ (`bt-confirmed`):**
- **Header:** Logo Coteccons + Tiêu đề dạng Card nổi bật: `[EMS-IT-PORTAL] XÁC NHẬN CHUYẾN CÔNG TÁC #{Mã đơn} - {Tên chuyến đi}`.
- **Bảng tóm tắt thông tin vé máy bay:** Hãng bay, Chuyến bay, Giờ cất cánh/hạ cánh, Mã đặt chỗ (PNR), Hành khách, Nút bấm tải vé E-ticket trực tiếp.
- **Bảng tóm tắt chỗ ở:** Tên nhà công vụ hoặc khách sạn, địa chỉ, số phòng/giường, thời gian Check-in/Check-out.
- **Bảng tóm tắt xe đưa đón (nếu có):** Tên tài xế, Biển số xe, Số điện thoại liên hệ, Thời gian và điểm đón.
- **Lưu ý nghiệp vụ:** Quy định hành lý, hướng dẫn thanh toán hóa đơn VAT cho chi phí phát sinh nếu ở khách sạn ngoài.

---

## 4. KIẾN TRÚC GIAO DIỆN FRONTEND (`packages/web`)

### 4.1. Đối chiếu Màn hình Power Apps sang Next.js 14 App Router

| Màn hình Power Apps cũ | Đường dẫn Next.js 14 App Router | Mục đích & Chức năng tương ứng |
| :--- | :--- | :--- |
| `Screen_Loading` | `src/app/(portal)/business-trip/loading.tsx` | Global Skeleton loading, kiểm tra quyền truy cập và chuyển hướng theo Role. |
| `Screen_Main_1` (List request) | `src/app/(portal)/business-trip/page.tsx` | Dashboard chính: Danh sách chuyến đi cá nhân, bộ lọc theo trạng thái, tìm kiếm, nút tạo mới. |
| `Screen_Form` (Create mode) | `src/app/(portal)/business-trip/create/page.tsx` | Wizard Form 4 bước tạo mới chuyến công tác hiện đại. |
| `Screen_Form` (View mode) | `src/app/(portal)/business-trip/[id]/page.tsx` | Trang chi tiết chuyến đi, hiển thị Timeline phê duyệt, vé điện tử, thông tin phòng/xe. |
| `Screen_Form` (Edit mode) | `src/app/(portal)/business-trip/[id]/edit/page.tsx` | Chỉnh sửa đơn khi ở trạng thái Draft hoặc khi bị yêu cầu sửa đổi (Request Update). |
| `Screen_Main_3` (Approval) | `src/app/(portal)/business-trip/approvals/page.tsx` | Trung tâm phê duyệt dành cho Cán bộ Quản lý (Badge số lượng chờ duyệt, duyệt nhanh 1-click). |
| `Screen_Main_2` (Administrative) | `src/app/(portal)/business-trip/admin/page.tsx` | Bàn làm việc của Hành chính (Admin Workbench): Hàng đợi xử lý vé, nhập PNR, xếp nhà công vụ. |
| `Screen_Configuration` | `src/app/(portal)/business-trip/settings/page.tsx` | Trang cấu hình danh mục dành cho Super Admin (Căn hộ công vụ, định mức tiền phòng, ngoại lệ). |

---

### 4.2. Khắc phục Điểm yếu UX Cũ & Chuẩn hóa Design System EMS-IT-Portal

```
+-----------------------------------------------------------------------------------------------------+
|                                 SO SÁNH TRẢI NGHIỆM NGƯỜI DÙNG (UX)                                 |
+-------------------------------------+---------------------------------------------------------------+
| Nhược điểm trên Power Apps cũ       | Cải tiến vượt bậc trên Next.js 14 + Tailwind CSS              |
+-------------------------------------+---------------------------------------------------------------+
| 1. Form dài cuộn vô tận, nhiều mục  | Thiết kế **Multi-step Wizard (4 bước rõ ràng)**:              |
|    bị chồng chéo dữ liệu phức tạp.  | Bước 1: Thông tin chung & Danh sách nhân sự.                  |
|                                     | Bước 2: Lịch trình di chuyển (Chặng bay, hạng vé).            |
|                                     | Bước 3: Nhu cầu chỗ ở (Nhà công vụ / Khách sạn).              |
|                                     | Bước 4: Xe đưa đón & Tổng hợp dự toán -> Xác nhận gửi.        |
+-------------------------------------+---------------------------------------------------------------+
| 2. Nhập tay thông tin nhân sự, dễ   | **Employee Picker thông minh:** Tích hợp tra cứu tức thì từ   |
|    sai sót mã số, cấp bậc, email.   | danh mục `AssetEmployee` (HR Workday), tự động điền CCCD,     |
|                                     | cấp bậc, quản lý trực tiếp, tính toán định mức tiền phòng.    |
+-------------------------------------+---------------------------------------------------------------+
| 3. Tải và xem vé máy bay khó khăn,  | **Trực quan hóa vé & Đính kèm:** Xem trước PDF vé máy bay     |
|    chỉ lưu dạng link attachment thô.| ngay trên màn hình (In-app Preview), hiển thị thẻ Boarding    |
|                                     | Pass đẹp mắt với mã PNR, giờ bay, cửa ra máy bay.             |
+-------------------------------------+---------------------------------------------------------------+
| 4. Kiểm tra nhà công vụ thủ công,   | **Sơ đồ giường trực quan (Visual Bed Layout):** Xem sơ đồ     |
|    không rõ phòng nào còn trống.    | căn hộ tại Đà Nẵng / Hà Nội, hiển thị trực quan giường còn    |
|                                     | trống theo thời gian check-in/out, click để chọn vị trí.      |
+-------------------------------------+---------------------------------------------------------------+
| 5. Không tối ưu trên thiết bị di    | **Responsive 100%:** Giao diện tối ưu hoàn hảo trên điện thoại|
|    động (Kỹ sư ngoài công trường).  | di động, máy tính bảng để chỉ huy trưởng site duyệt nhanh.    |
+-------------------------------------+---------------------------------------------------------------+
```

---

## 5. LỘ TRÌNH TRIỂN KHAI TỪNG BƯỚC (IMPLEMENTATION PHASES)

```
2026 Q4 ROADMAP
[=== Phase 1: DB & Seed ===] 
    [====== Phase 2: Core API ======]
        [====== Phase 3: Approval & Email ======]
            [========= Phase 4: Frontend Web App =========]
                [=== Phase 5: Testing & Migration ===]
```

### Phase 1: Cơ sở dữ liệu & Master Data Seeding (Dự kiến: 3-4 ngày)
- [ ] Cập nhật file `packages/api/prisma/schema.prisma` với các model đã thiết kế.
- [ ] Chạy lệnh `pnpm prisma migrate dev --name init_business_trip_module`.
- [ ] Viết script Seeding dữ liệu Master Data từ các file CSV cũ:
  - Nạp danh mục Căn hộ, Phòng, Giường công vụ từ `ApartmentList.csv`, `RoomList.csv`, `BedList.csv`.
  - Nạp bảng định mức chi phí khách sạn từ `BudgetList.csv`.
  - Nạp danh sách ngoại lệ phê duyệt từ `ExceptionList.csv`.
  - Nạp danh mục xe công vụ từ `DataCarList.csv`.

### Phase 2: Xây dựng Backend Core Services & API (Dự kiến: 5-6 ngày)
- [ ] Định nghĩa Zod Schemas trong `packages/api/src/schemas-business-trip.ts`.
- [ ] Xây dựng tầng Service:
  - `business-trip.service.ts`: Xử lý CRUD chuyến công tác, tính tổng chi phí dự toán.
  - `official-house.service.ts`: Xử lý logic kiểm tra trùng lịch (conflict check) phòng/giường nhà công vụ.
  - `business-trip-admin.service.ts`: Xử lý các nghiệp vụ hoàn thiện vé và dịch vụ của Hành chính.
- [ ] Xây dựng tầng Controller & Express Routes trong `packages/api/src/routes/business-trip.ts`.
- [ ] Viết bài test kiểm thử nhanh (`business-trip.selfcheck.ts`) đảm bảo API hoạt động chính xác.

### Phase 3: Tích hợp Engine Phê duyệt & Email Worker (Dự kiến: 4-5 ngày)
- [ ] Xây dựng logic tự động xác định chuỗi duyệt dựa vào `AssetEmployee` và `BusinessTripApprovalException`.
- [ ] Xây dựng các API Duyệt (`approve`), Từ chối (`reject`), Yêu cầu sửa (`request-update`).
- [ ] Tích hợp BullMQ Worker trong `packages/api/src/workers/email.worker.ts`:
  - Soạn thảo HTML Email Template chuẩn Coteccons cho 6 sự kiện (Yêu cầu duyệt, duyệt xong, báo từ chối, yêu cầu sửa, xác nhận vé hoàn tất, nhắc nhở).
  - Tích hợp gửi email nền bất đồng bộ qua Redis Queue.

### Phase 4: Phát triển Giao diện Frontend Next.js 14 (Dự kiến: 7-8 ngày)
- [ ] Tạo cấu trúc thư mục trang tại `packages/web/src/app/(portal)/business-trip/`.
- [ ] Xây dựng các UI Components dùng chung:
  - `BusinessTripStatusBadge.tsx`: Badge màu trạng thái chuẩn nhận diện.
  - `EmployeeSearchSelect.tsx`: Ô tìm kiếm nhân sự có avatar, email, mã số.
  - `ItineraryCard.tsx` & `FlightBoardingCard.tsx`: Thẻ hiển thị chặng bay chuyên nghiệp.
  - `OfficialHouseBedPicker.tsx`: Component chọn phòng/giường nhà công vụ.
  - `ApprovalTimeline.tsx`: Dòng thời gian lịch sử phê duyệt.
- [ ] Hoàn thiện 4 màn hình chính:
  - Dashboard danh sách chuyến công tác (`page.tsx`).
  - Form Wizard tạo chuyến công tác (`create/page.tsx`).
  - Trang chi tiết và phê duyệt (`[id]/page.tsx`).
  - Bàn làm việc Hành chính xử lý vé & dịch vụ (`admin/page.tsx`).

### Phase 5: Kiểm thử, Chuyển đổi Dữ liệu Lịch sử & Go-Live (Dự kiến: 4 ngày)
- [ ] Viết kịch bản kiểm thử tích hợp E2E (End-to-End) toàn bộ luồng: Requester tạo đơn $\rightarrow$ Line Manager duyệt $\rightarrow$ Senior Manager duyệt $\rightarrow$ Hành chính nhập vé $\rightarrow$ Gửi email xác nhận.
- [ ] Viết script chuyển đổi (ETL script) đưa dữ liệu lịch sử từ `RequestList.csv`, `DestinationList.csv`, `StayList.csv`, `HistoryFlow.csv` vào PostgreSQL.
- [ ] Kiểm thử hiệu năng (Stress test) với hàng nghìn bản ghi.
- [ ] Hướng dẫn sử dụng và triển khai chính thức lên môi trường Production.

---

## 6. CÁC ĐIỂM MỜ CẦN XÁC NHẬN (OPEN QUESTIONS & EDGE CASES)

Trong quá trình bóc tách mã nguồn Power Fx từ file `Docs_BusinessTrip/Code/MH_Form.yaml` và các bảng dữ liệu, có một số biến ngầm và logic đặc thù cần làm rõ với Đội ngũ Nghiệp vụ Hành chính & Nhân sự Coteccons:

1. **Quy tắc Phân định Cấp Quản lý Duyệt (Approver Resolution):**
   - *Hiện trạng Power Apps:* Trong `MH_Form.yaml: L69-L73`, hệ thống dựa vào `InfoEmployee.DirectSuperVisorID` và `InfoEmployee.SeniorManagerID`.
   - *Cần xác nhận:* Trường hợp nhân viên tại công trường (Site) thì Chỉ huy trưởng (Site Manager) hay Giám đốc dự án (Project Director) duyệt cấp 1? Dữ liệu `directSupervisorId` trong bảng `AssetEmployee` đã luôn là cấp duyệt thẩm quyền chưa, hay cần tra cứu theo cây sơ đồ tổ chức `AssetOrg`?

2. **Cơ chế Đặt Xe Công tác (`RequestList_1` / `CarDispatcherList`):**
   - *Hiện trạng Power Apps:* `RequestList_1` là dữ liệu của ứng dụng độc lập "ADM - Car Booking". Khi tạo công tác có chọn xe, hệ thống tạo bản ghi liên kết qua `BusinessTripKey`.
   - *Cần xác nhận:* Trong phân hệ mới trên EMS-IT-Portal, chúng ta sẽ gộp form đăng ký xe trực tiếp vào form công tác (Unified Form), hay vẫn giữ bảng phân bổ riêng để đội ngũ Điều xe tiếp nhận xử lý độc lập?

3. **Cơ chế Giữ chỗ & Khóa Giường Nhà Công vụ (Concurrency & Lock):**
   - *Hiện trạng Power Apps:* Không có cơ chế Transaction lock khi chọn giường, nếu 2 người gửi cùng lúc cho 1 khoảng ngày có thể xảy ra trùng giường.
   - *Đề xuất giải pháp:* Trên PostgreSQL/Prisma, áp dụng điều kiện kiểm tra xung đột thời gian (Overlapping Date Range Check):
     $$\text{CheckIn} < \text{ExistingCheckOut} \quad \text{AND} \quad \text{CheckOut} > \text{ExistingCheckIn}$$
     và khóa tạm thời (Temporary Hold trong 15 phút) khi người dùng đang thao tác đặt chỗ.

4. **Xử lý Chi phí Vượt Hạn mức Khách sạn:**
   - *Hiện trạng Power Apps:* Bảng `BudgetList` hiển thị định mức theo rank (ví dụ: Chuyên viên 700.000 VNĐ), nhưng trong code không thấy chặn cứng nếu chi phí vượt trần.
   - *Cần xác nhận:* Khi giá phòng khách sạn thực tế do Hành chính đặt cao hơn định mức (do mùa cao điểm hoặc địa bàn đắt đỏ), hệ thống nên:
     - *Phương án A:* Cho phép Hành chính đặt và nhập lý do giải trình.
     - *Phương án B:* Kích hoạt luồng duyệt bổ sung (Re-approval) gửi lại cho Trưởng bộ phận để duyệt phần chi phí chênh lệch.

5. **Lưu trữ Tệp đính kèm Vé Máy bay (Attachments):**
   - *Hiện trạng Power Apps:* Lưu trữ trực tiếp trong danh sách SharePoint Attachment.
   - *Cần xác nhận:* Trong EMS-IT-Portal, các file PDF/Ảnh vé máy bay sẽ được lưu trữ qua dịch vụ MinIO S3 cục bộ nội bộ hay dịch vụ Azure Blob Storage hiện có của công ty?

6. **Chính sách Hủy vé & Đổi lịch (Change Requests):**
   - *Hiện trạng Power Apps:* Bảng `ChangeRequestList` có lưu `JsonFlow` chứa các bước duyệt đổi vé.
   - *Cần xác nhận:* Phí phạt đổi vé do hãng hàng không thu sẽ được hạch toán vào Cost Center của dự án công tác hay vào chi phí vận hành chung của phòng Hành chính?
