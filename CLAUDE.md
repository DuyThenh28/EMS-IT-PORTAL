# Quy tắc dự án EMS-IT-Portal (Module Business Trip)

## Quy tắc bắt buộc — Đồng bộ Email & BullMQ (`businesstrip`)
- **Mọi thay đổi schema, logic, label hoặc UI trong `businesstrip` BẮT BUỘC phải đối chiếu và cập nhật đồng bộ toàn bộ Email templates (`packages/api/src/workers/business-trip-email.helper.ts`) & BullMQ payload (`packages/api/src/services/business-trip.service.ts`, `packages/api/src/workers/email.worker.ts`) trong cùng task để tránh thiếu hoặc dư thông tin.**
- Kiểm tra bắt buộc trước khi kết thúc task trong `businesstrip`:
  1. Không để lọt thông tin đã loại bỏ vào Email / PDF / Excel: `Cost Center`, `Mã QR tra cứu`, `Xe đưa đón`, tên cá nhân cũ (`Chị Hương`, `Chị Thi`), tên vùng miền cũ (`Miền Bắc`, `Miền Trung`, `Miền Nam`).
  2. Luôn chuẩn hóa tên cấp duyệt (`Giám Đốc QTNNL`, `Hành Chính`), khu vực (`Trong nước` / `Nước ngoài` — lưu ý `enum BtRegion` trong DB gồm `NORTH`, `CENTRAL`, `SOUTHERN`, `ABROAD`, khi lọc `DOMESTIC` bắt buộc gom `in: ["NORTH", "CENTRAL", "SOUTHERN"]`), nhãn kinh phí (`Tổng Kinh Phí`), và ẩn hoàn toàn khối dịch vụ không đăng ký (`itineraries` / `stays` rỗng).
  3. Mọi thao tác đọc `itineraries` phải null-safe khi đơn chỉ đăng ký Lưu trú.
