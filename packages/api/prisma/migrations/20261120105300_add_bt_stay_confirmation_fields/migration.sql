-- AlterTable: Chỉ cập nhật bảng business_trip_stays (không ảnh hưởng Room Booking / Uniform)
ALTER TABLE "business_trip_stays"
  ADD COLUMN IF NOT EXISTS "confirmedHotelName" TEXT,
  ADD COLUMN IF NOT EXISTS "bookingCode" TEXT,
  ALTER COLUMN "actualCost" SET DEFAULT 0;
