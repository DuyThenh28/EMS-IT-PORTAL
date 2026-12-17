-- Tao bang "licenses" — bang nay chua tung duoc tao qua migration nao du
-- model License da co san trong schema.prisma tu truoc (xem MR !9). Day la
-- nguyen nhan migration 20260825143000_add_license_expiry_milestones (ALTER
-- TABLE "licenses") bi fail voi loi "relation licenses does not exist" khi
-- deploy code MR !10, lam sap production (API container unhealthy).
--
-- CreateTable
CREATE TABLE "licenses" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "manufacturer" TEXT NOT NULL,
    "version" TEXT,
    "key" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "purchaseDate" TIMESTAMP(3) NOT NULL,
    "expiryDate" TIMESTAMP(3),
    "renewalDate" TIMESTAMP(3),
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "paymentStatus" TEXT NOT NULL DEFAULT 'PENDING',
    "approvalStatus" TEXT NOT NULL DEFAULT 'PENDING',
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "cost" DOUBLE PRECISION,
    "vendor" TEXT,
    "poNumber" TEXT,
    "notes" TEXT,
    "assigneeId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "licenses_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "licenses_status_idx" ON "licenses"("status");

-- CreateIndex
CREATE INDEX "licenses_assigneeId_idx" ON "licenses"("assigneeId");

-- AddForeignKey
ALTER TABLE "licenses" ADD CONSTRAINT "licenses_assigneeId_fkey" FOREIGN KEY ("assigneeId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
