-- AlterTable
ALTER TABLE "licenses" ADD COLUMN IF NOT EXISTS "renewalNotified7d" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "licenses" ALTER COLUMN "key" DROP NOT NULL;
ALTER TABLE "licenses" ALTER COLUMN "purchaseDate" DROP NOT NULL;
ALTER TABLE "licenses" ADD COLUMN IF NOT EXISTS "requesterId" TEXT;
ALTER TABLE "licenses" ADD COLUMN IF NOT EXISTS "approveAdminId" TEXT;

-- CreateIndex
CREATE INDEX IF NOT EXISTS "licenses_requesterId_idx" ON "licenses"("requesterId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "licenses_approveAdminId_idx" ON "licenses"("approveAdminId");

-- AddForeignKey
ALTER TABLE "licenses" ADD CONSTRAINT "licenses_requesterId_fkey" FOREIGN KEY ("requesterId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "licenses" ADD CONSTRAINT "licenses_approveAdminId_fkey" FOREIGN KEY ("approveAdminId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
