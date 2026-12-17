-- AlterTable: lý do từ chối đặt phòng (nullable, không ảnh hưởng dữ liệu hiện có)
ALTER TABLE "bookings"
  ADD COLUMN IF NOT EXISTS "reject_reason" TEXT;

ALTER TABLE "booking_requests"
  ADD COLUMN IF NOT EXISTS "reject_reason" TEXT;
