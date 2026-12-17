-- AlterTable
ALTER TABLE "rooms" ADD COLUMN IF NOT EXISTS "allowTeabreak" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "bookings" ADD COLUMN IF NOT EXISTS "isTeabreakRequested" BOOLEAN NOT NULL DEFAULT false;
