-- AlterTable: add QR check-in fields to bookings
ALTER TABLE "bookings"
  ADD COLUMN IF NOT EXISTS "checked_in_at"   TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "checked_in_by_id" TEXT;

-- CreateIndex
CREATE INDEX IF NOT EXISTS "bookings_checked_in_at_idx" ON "bookings"("checked_in_at");
