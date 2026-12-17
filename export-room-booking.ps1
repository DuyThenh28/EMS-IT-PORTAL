<#
.SYNOPSIS
    Script xuất và gom toàn bộ mã nguồn liên quan đến tính năng Room Booking từ EMS-IT-Portal sang thư mục 'room-booking-code' (hoặc đồng bộ sang GitLab EMS).

.DESCRIPTION
    Script này sẽ:
    1. Tạo thư mục 'room-booking-code' (mặc định tại thư mục hiện tại hoặc đường dẫn được chỉ định).
    2. Sao chép toàn bộ các file đặc thù và dùng chung của Room Booking (giữ nguyên cấu trúc thư mục).
    3. Tự động đồng bộ gói 'room-booking-code' sang thư mục GitLab EMS (nếu tồn tại).
    4. Tùy chọn -DirectToGitLab để ghi đè trực tiếp các file đặc thù vào cây mã nguồn D:\SourceCode\gitlab\ems.
    5. Tự động sinh file README_HUONG_DAN_INTEGRATE.md hướng dẫn chi tiết các bước merge và migrate.

.EXAMPLE
    .\export-room-booking.ps1
    .\export-room-booking.ps1 -TargetDir "D:\SourceCode\gitlab\ems\room-booking-code"
    .\export-room-booking.ps1 -DirectToGitLab
#>

param (
    [string]$TargetDir = (Join-Path $PSScriptRoot "room-booking-code"),
    [switch]$CopyToGitLab = $false,
    [string]$GitLabPath = "D:\SourceCode\gitlab\ems",
    [switch]$DirectToGitLab = $false
)

$SourceRoot = $PSScriptRoot

Write-Host "==================================================" -ForegroundColor Cyan
Write-Host "   ROOM BOOKING CODE EXPORT & SYNC TOOL" -ForegroundColor Cyan
Write-Host "==================================================" -ForegroundColor Cyan
Write-Host "Nguon   : $SourceRoot" -ForegroundColor Yellow
Write-Host "Dich    : $TargetDir" -ForegroundColor Yellow
if (Test-Path $GitLabPath) {
    Write-Host "GitLab  : $GitLabPath (Phat hien)" -ForegroundColor Green
}
else {
    Write-Host "GitLab  : $GitLabPath (Khong tim thay)" -ForegroundColor DarkGray
}

# Danh sách các file đặc thù và dùng chung của Room Booking
$FilesToCopy = @(
    # --- WEB FRONTEND (Trang & Component đặc thù) ---
    "packages/web/src/app/(portal)/booking/page.tsx",
    "packages/web/src/app/(portal)/booking/requests/page.tsx",
    "packages/web/src/app/bookings/confirm/page.tsx",
    "packages/web/src/components/booking/BookingCalendarView.tsx",
    "packages/web/src/components/booking/MonthView.tsx",
    "packages/web/src/components/booking/RoomQrModal.tsx",
    "packages/web/src/components/booking/RoomStatusBadge.tsx",
    "packages/web/src/components/booking/RoomTimelineCalendar.tsx",
    "packages/web/src/components/booking/WeekView.tsx",
    "packages/web/src/components/requests/CalendarRequestForm.tsx",
    "packages/web/src/components/requests/CalendarRequestModal.tsx",
    "packages/web/src/hooks/useRoomBookings.ts",
    "packages/web/src/lib/calendar-utils.ts",

    # --- WEB FRONTEND (Shared & UI Components - Cần merge hoặc tham khảo) ---
    "packages/web/src/components/ui/ConfirmDialog.tsx",
    "packages/web/src/components/layout/Sidebar.tsx",
    "packages/web/src/lib/api-proxy-policy.ts",
    "packages/web/src/lib/utils.ts",
    "packages/web/src/types/index.ts",

    # --- API BACKEND (Routes, Services & Workers đặc thù) ---
    "packages/api/src/routes/bookings.ts",
    "packages/api/src/routes/rooms.ts",
    "packages/api/src/services/bookings.service.ts",
    "packages/api/src/services/rooms.service.ts",
    "packages/api/src/services/graph.service.ts",
    "packages/api/src/workers/booking-reminder.worker.ts",
    "packages/api/src/workers/booking-complete.worker.ts",
    "packages/api/src/lib/request-code.ts",

    # --- API BACKEND (Shared Routes, Services, Libs & Schemas - Cần merge) ---
    "packages/api/src/index.ts",
    "packages/api/src/schemas.ts",
    "packages/api/src/routes/public.ts",
    "packages/api/src/services/requests.service.ts",
    "packages/api/src/workers/email.worker.ts",
    "packages/api/src/lib/queue.ts",
    "packages/api/src/lib/mailer.ts",
    "packages/api/src/lib/utils.ts",

    # --- SCRIPTS & UTILS ---
    "packages/api/scripts/update-rooms.ts",
    "packages/api/scripts/update-teabreak-rooms.ts",
    "packages/api/scripts/test-send-invite.ts",
    "packages/api/scripts/check-users.ts",
    "packages/api/scratch/add-overlap-constraint.sql",
    "scripts/add-booking-confirmation-columns.sql",
    "update_rooms.sql",

    # --- PRISMA SCHEMA, MIGRATIONS & SEEDS ---
    "packages/api/prisma/schema.prisma",
    "packages/api/prisma/seed-bookings.ts",
    "packages/api/prisma/seed-rooms.ts",
    "packages/api/prisma/migrations/20260907040000_add_room_booking/migration.sql",
    "packages/api/prisma/migrations/20260923150200_add_room_teabreak_and_booking_teabreak/migration.sql",
    "packages/api/prisma/migrations/20260924040000_add_room_requires_approval/migration.sql",
    "packages/api/prisma/migrations/20260929160000_room_booking_requests_and_overlap_constraint/migration.sql",
    "packages/api/prisma/migrations/20261006100000_add_booking_reminders_and_confirmation/migration.sql",
    "packages/api/prisma/migrations/20261006110000_add_booking_checkin/migration.sql",
    "packages/api/prisma/migrations/20261006130000_add_booking_reject_reason/migration.sql"
)

# Danh sách các file riêng biệt (Dedicated) an toàn để sao chép trực tiếp vào GitLab không lo đè code module khác
$DedicatedFiles = @(
    "packages/web/src/app/(portal)/booking/page.tsx",
    "packages/web/src/app/(portal)/booking/requests/page.tsx",
    "packages/web/src/app/bookings/confirm/page.tsx",
    "packages/web/src/components/booking/BookingCalendarView.tsx",
    "packages/web/src/components/booking/MonthView.tsx",
    "packages/web/src/components/booking/RoomQrModal.tsx",
    "packages/web/src/components/booking/RoomStatusBadge.tsx",
    "packages/web/src/components/booking/RoomTimelineCalendar.tsx",
    "packages/web/src/components/booking/WeekView.tsx",
    "packages/web/src/components/requests/CalendarRequestForm.tsx",
    "packages/web/src/components/requests/CalendarRequestModal.tsx",
    "packages/web/src/components/ui/ConfirmDialog.tsx",
    "packages/web/src/hooks/useRoomBookings.ts",
    "packages/web/src/lib/calendar-utils.ts",
    "packages/api/src/routes/bookings.ts",
    "packages/api/src/routes/rooms.ts",
    "packages/api/src/services/bookings.service.ts",
    "packages/api/src/services/rooms.service.ts",
    "packages/api/src/services/graph.service.ts",
    "packages/api/src/workers/booking-reminder.worker.ts",
    "packages/api/src/workers/booking-complete.worker.ts",
    "packages/api/src/lib/request-code.ts",
    "packages/api/src/lib/utils.ts",
    "packages/api/scripts/update-rooms.ts",
    "packages/api/scripts/update-teabreak-rooms.ts",
    "packages/api/scripts/test-send-invite.ts",
    "packages/api/scripts/check-users.ts",
    "packages/api/scratch/add-overlap-constraint.sql",
    "scripts/add-booking-confirmation-columns.sql",
    "update_rooms.sql",
    "packages/api/prisma/seed-bookings.ts",
    "packages/api/prisma/seed-rooms.ts",
    "packages/api/prisma/migrations/20260907040000_add_room_booking/migration.sql",
    "packages/api/prisma/migrations/20260923150200_add_room_teabreak_and_booking_teabreak/migration.sql",
    "packages/api/prisma/migrations/20260924040000_add_room_requires_approval/migration.sql",
    "packages/api/prisma/migrations/20260929160000_room_booking_requests_and_overlap_constraint/migration.sql",
    "packages/api/prisma/migrations/20261006100000_add_booking_reminders_and_confirmation/migration.sql",
    "packages/api/prisma/migrations/20261006110000_add_booking_checkin/migration.sql",
    "packages/api/prisma/migrations/20261006130000_add_booking_reject_reason/migration.sql"
)

# Tạo thư mục đích
if (Test-Path $TargetDir) {
    Write-Host "`nThu muc dich da ton tai, tien hanh cap nhat..." -ForegroundColor DarkYellow
}
else {
    New-Item -ItemType Directory -Path $TargetDir -Force | Out-Null
    Write-Host "`nDa tao thu muc dich: $TargetDir" -ForegroundColor Green
}

$copiedCount = 0
$missingCount = 0

foreach ($relPath in $FilesToCopy) {
    $normalizedRelPath = $relPath -replace '/', '\'
    $srcFullPath = Join-Path $SourceRoot $normalizedRelPath
    $dstFullPath = Join-Path $TargetDir $normalizedRelPath

    if (Test-Path $srcFullPath) {
        $dstParentDir = Split-Path $dstFullPath -Parent
        if (-not (Test-Path $dstParentDir)) {
            New-Item -ItemType Directory -Path $dstParentDir -Force | Out-Null
        }
        Copy-Item -Path $srcFullPath -Destination $dstFullPath -Force
        Write-Host " [OK] $relPath" -ForegroundColor Green
        $copiedCount++
    }
    else {
        Write-Host " [SKIP - Not Found] $relPath" -ForegroundColor DarkGray
        $missingCount++
    }
}

# Tạo README hướng dẫn tích hợp chi tiết
$readmePath = Join-Path $TargetDir "README_HUONG_DAN_INTEGRATE.md"
$readmeContent = @'
# HƯỚNG DẪN TÍCH HỢP TOÀN DIỆN CODE ROOM BOOKING VÀO EMS (GITLAB)

Gói thư mục này chứa đầy đủ toàn bộ mã nguồn, migrations, schemas, workers và services liên quan đến phân hệ **Room Booking** từ repo **EMS-IT-Portal** (cập nhật mới nhất tháng 10/2026).

---

## 1. Cấu Trúc Các File Đã Xuất

### A. Web Frontend (`packages/web`)
- **Pages**:
  - `packages/web/src/app/(portal)/booking/page.tsx`: Trang calendar chính (xem theo Ngày / Tuần / Tháng / Timeline, đặt phòng nhanh).
  - `packages/web/src/app/(portal)/booking/requests/page.tsx`: Trang quản lý danh sách yêu cầu đặt phòng (Duyệt, Từ chối, Hủy có lý do, Lọc trạng thái, Tra cứu QR).
  - `packages/web/src/app/bookings/confirm/page.tsx`: Trang xác nhận / check-in / hủy qua email token dành cho người chủ trì và người tham gia.
- **Components đặc thù**:
  - `packages/web/src/components/booking/BookingCalendarView.tsx`: Giao diện calendar tương tác, popup form đặt phòng, chuyển đổi chế độ xem.
  - `packages/web/src/components/booking/RoomTimelineCalendar.tsx`: Timeline phòng họp theo mốc thời gian trong ngày.
  - `packages/web/src/components/booking/WeekView.tsx` & `MonthView.tsx`: Lưới lịch theo tuần và tháng.
  - `packages/web/src/components/booking/RoomStatusBadge.tsx`: Badge hiển thị trạng thái phòng họp (Trống, Đang họp, Chờ duyệt...).
  - `packages/web/src/components/booking/RoomQrModal.tsx`: Modal mã QR check-in phòng họp tĩnh và động.
  - `packages/web/src/components/requests/CalendarRequestForm.tsx`: Form đăng ký đặt phòng họp, tích hợp chọn phòng, thiết bị, tea-break, CC người tham gia.
  - `packages/web/src/components/requests/CalendarRequestModal.tsx`: Popup bao bọc CalendarRequestForm.
- **Shared / UI & Utils**:
  - `packages/web/src/components/ui/ConfirmDialog.tsx`: Dialog xác nhận lý do hủy / từ chối lịch họp.
  - `packages/web/src/hooks/useRoomBookings.ts`: Hook React Query / API calls xử lý booking, conflict check, tea break.
  - `packages/web/src/lib/calendar-utils.ts`: Các hàm tiện ích tính toán lịch, ngày tháng, slot giờ họp.
  - `packages/web/src/lib/utils.ts`: Chứa hàm `formatRoomDisplayName(room)` và các tiện ích hiển thị tên phòng + tầng.
  - `packages/web/src/types/index.ts`: Khai báo types (`Booking`, `Room`, `BookingStatus`, `BookingRequest`, `RoomSlotStatus`...).

### B. API Backend (`packages/api`)
- **Routes**:
  - `packages/api/src/routes/bookings.ts`: API đặt phòng, danh sách booking, hủy booking, check-in, duyệt, lý do từ chối.
  - `packages/api/src/routes/rooms.ts`: API danh sách phòng họp, kiểm tra tiện ích và yêu cầu phê duyệt.
  - `packages/api/src/routes/public.ts`: Endpoint công khai `/api/public/bookings/confirm-info` và `/api/public/bookings/confirm`.
- **Services**:
  - `packages/api/src/services/bookings.service.ts`: Toàn bộ logic nghiệp vụ đặt phòng, overlap check, gửi mail, sinh token xác nhận, check-in QR.
  - `packages/api/src/services/rooms.service.ts`: Logic truy vấn danh sách phòng, trạng thái khả dụng.
  - `packages/api/src/services/graph.service.ts`: Tích hợp Microsoft Graph API (tạo event Outlook, đính kèm Teams meeting link, đồng bộ calendar).
- **Workers & Queues**:
  - `packages/api/src/workers/booking-reminder.worker.ts`: Worker gửi mail nhắc nhở trước giờ họp.
  - `packages/api/src/workers/booking-complete.worker.ts`: Worker tự động cập nhật trạng thái họp sang COMPLETED sau khi kết thúc.
  - `packages/api/src/workers/email.worker.ts`: Gửi email thông báo, thư mời họp kèm đính kèm file `.ics`.
  - `packages/api/src/lib/queue.ts`: Khởi tạo Redis queues (`bookingReminderQueue`, `bookingCompleteQueue`).
- **Validation & Libraries**:
  - `packages/api/src/schemas.ts`: Zod schemas xác thực dữ liệu Room Booking request.
  - `packages/api/src/lib/mailer.ts`: Cấu hình gửi mail và sinh file `.ics` (iCalendar meeting invite).
  - `packages/api/src/lib/request-code.ts`: Tạo mã code yêu cầu chuẩn EMS (`RB-...`).
  - `packages/api/src/lib/utils.ts`: Tiện ích `formatRoomDisplayName`.

### C. Database & Migrations (`packages/api/prisma`)
- `packages/api/prisma/schema.prisma`: Cấu hình models `Room`, `Booking`, `BookingGuest`, `RoomTeaBreak`, v.v.
- **7 Bản Migrations (Cần áp dụng đủ theo thứ tự)**:
  1. `20260907040000_add_room_booking`
  2. `20260923150200_add_room_teabreak_and_booking_teabreak`
  3. `20260924040000_add_room_requires_approval`
  4. `20260929160000_room_booking_requests_and_overlap_constraint`
  5. `20261006100000_add_booking_reminders_and_confirmation`
  6. `20261006110000_add_booking_checkin`
  7. `20261006130000_add_booking_reject_reason`
- **Seeds & Scripts**:
  - `seed-bookings.ts`, `seed-rooms.ts`, `update-rooms.ts`, `update-teabreak-rooms.ts`, `test-send-invite.ts`, `check-users.ts`.

---

## 2. Các Bước Cần Thực Hiện Khi Đưa Vào `D:\SourceCode\gitlab\ems`

### Bước 1: Sao chép các file đặc thù (Dedicated files)
Bạn có thể chạy script với cờ `-DirectToGitLab` để tự động copy toàn bộ các file đặc thù vào repo `gitlab\ems`:
```powershell
.\export-room-booking.ps1 -DirectToGitLab
```

### Bước 2: Merge các file dùng chung (Shared files)
1. **`packages/api/prisma/schema.prisma`**:
   - Thêm các models: `Room`, `Booking`, `BookingGuest`, `RoomTeaBreak`.
   - Bổ sung quan hệ trong `User` và `Department` nếu cần.
2. **`packages/api/src/index.ts`**:
   - Đăng ký routes:
     ```typescript
     import bookingRoutes from "./routes/bookings";
     import roomRoutes from "./routes/rooms";
     app.use("/api/bookings", bookingRoutes);
     app.use("/api/rooms", roomRoutes);
     ```
   - Khởi động workers:
     ```typescript
     startBookingReminderWorker();
     startBookingCompleteWorker();
     ```
3. **`packages/api/src/lib/queue.ts`**:
   - Đảm bảo có khai báo `bookingReminderQueue` và `bookingCompleteQueue`.
4. **`packages/api/src/routes/public.ts`**:
   - Thêm endpoints `/bookings/confirm-info` và `/bookings/confirm`.
5. **`packages/api/src/schemas.ts`**:
   - Merge các Zod schemas cho room booking.
6. **`packages/api/src/workers/email.worker.ts`**:
   - Thêm handler xử lý gửi mail booking mời họp, nhắc nhở và đính kèm ICS.
7. **`packages/web/src/types/index.ts`**:
   - Merge các types: `Booking`, `Room`, `BookingStatus`, `RoomSlotStatus`.
8. **`packages/web/src/components/layout/Sidebar.tsx`**:
   - Bổ sung menu item dẫn tới `/booking` và `/booking/requests`.
9. **`packages/web/src/lib/utils.ts`**:
   - Đảm bảo export hàm `formatRoomDisplayName`.

### Bước 3: Cài đặt Dependencies (nếu chưa có)
Trong `packages/web`:
```bash
pnpm add qrcode
pnpm add -D @types/qrcode
```

### Bước 4: Chạy Migration Database
```bash
cd packages/api
npx prisma migrate dev
npx prisma generate
```
*(Tùy chọn) Chạy seed dữ liệu phòng mẫu: `pnpm update-rooms` hoặc `npx ts-node prisma/seed-rooms.ts`.*

### Bước 5: Kiểm tra và Khởi động
- Khởi động server API và Web:
```bash
pnpm dev
```
- Truy cập `/booking` để kiểm tra hiển thị calendar và đặt thử phòng.
'@

[System.IO.File]::WriteAllText($readmePath, $readmeContent, [System.Text.UTF8Encoding]::new($false))
Write-Host "`nDa tao file huong dan chi tiet: $readmePath" -ForegroundColor Cyan

# 1. Đồng bộ sang thư mục GitLab\ems\room-booking-code (nếu TargetDir không trùng với thư mục này)
$GitLabTargetDir = Join-Path $GitLabPath "room-booking-code"
$resolvedTarget = (Resolve-Path -Path $TargetDir -ErrorAction SilentlyContinue).Path
if (-not $resolvedTarget) {
    $resolvedTarget = [System.IO.Path]::GetFullPath($TargetDir)
}
$resolvedGitLabTarget = [System.IO.Path]::GetFullPath($GitLabTargetDir)

$isSameTarget = [string]::Equals($resolvedTarget.TrimEnd('\', '/'), $resolvedGitLabTarget.TrimEnd('\', '/'), [System.StringComparison]::OrdinalIgnoreCase)

if (-not $isSameTarget -and ($CopyToGitLab -or (Test-Path $GitLabPath))) {
    Write-Host "`nDang dong bo thu muc sang GitLab tai: $GitLabTargetDir ..." -ForegroundColor Magenta
    if (-not (Test-Path $GitLabTargetDir)) {
        New-Item -ItemType Directory -Path $GitLabTargetDir -Force | Out-Null
    }
    Get-ChildItem -Path $TargetDir | ForEach-Object {
        Copy-Item -Path $_.FullName -Destination $GitLabTargetDir -Recurse -Force
    }
    Write-Host " [OK] Da dong bo toan bo goi vao: $GitLabTargetDir" -ForegroundColor Green
}
elseif ($isSameTarget) {
    Write-Host "`n[INFO] Thu muc dich da trung voi thu muc GitLab room-booking-code ($GitLabTargetDir), khong can sao chep lap." -ForegroundColor Cyan
}

# 2. Tùy chọn sao chép trực tiếp vào cây mã nguồn GitLab (-DirectToGitLab)
if ($DirectToGitLab) {
    if (-not (Test-Path $GitLabPath)) {
        Write-Warning "Khong tim thay thu muc GitLab tai: $GitLabPath! Huy thao tac DirectToGitLab."
    }
    else {
        Write-Host "`n[DirectToGitLab] Tien hanh sao chep truc tiep cac file dac thu vao GitLab: $GitLabPath ..." -ForegroundColor Cyan
        $directCopied = 0
        foreach ($relPath in $DedicatedFiles) {
            $normalizedRelPath = $relPath -replace '/', '\'
            $srcFullPath = Join-Path $SourceRoot $normalizedRelPath
            $gitlabDst = Join-Path $GitLabPath $normalizedRelPath

            if (Test-Path $srcFullPath) {
                $dstParent = Split-Path $gitlabDst -Parent
                if (-not (Test-Path $dstParent)) {
                    New-Item -ItemType Directory -Path $dstParent -Force | Out-Null
                }
                Copy-Item -Path $srcFullPath -Destination $gitlabDst -Force
                Write-Host " [DIRECT OK] $relPath" -ForegroundColor Green
                $directCopied++
            }
        }
        Write-Host " [OK] Da sao chep truc tiep $directCopied files vao GitLab repo!" -ForegroundColor Green
    }
}

Write-Host "`n==================================================" -ForegroundColor Green
Write-Host " HOAN TAT! Da sao chep $copiedCount/$($FilesToCopy.Count) files vao '$TargetDir'." -ForegroundColor Green
Write-Host "==================================================" -ForegroundColor Green
