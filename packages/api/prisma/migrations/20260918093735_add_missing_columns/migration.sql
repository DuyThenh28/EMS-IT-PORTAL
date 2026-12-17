-- DropIndex
DROP INDEX IF EXISTS "asset_transfers_approvalTokenExpiresAt_idx";

-- DropIndex
DROP INDEX IF EXISTS "asset_transfers_itApprovalTokenExpiresAt_idx";

-- AlterTable
ALTER TABLE "Request" ADD COLUMN     "approvedAt" TIMESTAMP(3),
ADD COLUMN     "code" TEXT,
ADD COLUMN     "systemApproved" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "UploadFinalization" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- AlterTable
ALTER TABLE "bookings" ADD COLUMN     "graphEventId" TEXT,
ADD COLUMN     "is_reminder_sent" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "teamsMeetingUrl" TEXT;

-- AlterTable
ALTER TABLE "company_sla_policies" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- AlterTable
ALTER TABLE "report_schedule_run_recipients" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- AlterTable
ALTER TABLE "report_schedule_runs" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- AlterTable
ALTER TABLE "rooms" ADD COLUMN     "email" TEXT;

-- DropTable
DROP TABLE IF EXISTS "AssetNotificationOutbox";

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "Request_dedupeKey_key" ON "Request"("dedupeKey");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "Request_code_key" ON "Request"("code");

-- CreateIndex
CREATE UNIQUE INDEX "bookings_graphEventId_key" ON "bookings"("graphEventId");

-- CreateIndex
CREATE INDEX "bookings_is_reminder_sent_startTime_idx" ON "bookings"("is_reminder_sent", "startTime");

-- CreateIndex
CREATE UNIQUE INDEX "rooms_email_key" ON "rooms"("email");

-- AddForeignKey
ALTER TABLE "workflow_approvals" ADD CONSTRAINT "workflow_approvals_approverId_fkey" FOREIGN KEY ("approverId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
