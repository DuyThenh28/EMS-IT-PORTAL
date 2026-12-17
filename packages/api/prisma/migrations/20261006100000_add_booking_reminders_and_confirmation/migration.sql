-- AlterTable
ALTER TABLE "bookings" ADD COLUMN IF NOT EXISTS "confirmation_status" TEXT DEFAULT 'NONE',
ADD COLUMN IF NOT EXISTS "confirmation_token" TEXT,
ADD COLUMN IF NOT EXISTS "reminder_sent_at" TIMESTAMP(3);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "bookings_confirmation_token_key" ON "bookings"("confirmation_token");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "bookings_status_is_reminder_sent_startTime_idx" ON "bookings"("status", "is_reminder_sent", "startTime");
