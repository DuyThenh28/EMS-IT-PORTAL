-- AlterTable
ALTER TABLE "rooms" ADD COLUMN IF NOT EXISTS "requiresApproval" BOOLEAN NOT NULL DEFAULT false;
