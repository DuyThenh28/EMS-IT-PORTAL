-- AlterTable: add rfidTag and locationId to assets
ALTER TABLE "assets" ADD COLUMN IF NOT EXISTS "rfidTag" TEXT;
ALTER TABLE "assets" ADD COLUMN IF NOT EXISTS "locationId" TEXT;

-- CreateIndex: unique rfidTag
CREATE UNIQUE INDEX IF NOT EXISTS "assets_rfidTag_key" ON "assets"("rfidTag");
-- CreateIndex: locationId
CREATE INDEX IF NOT EXISTS "assets_locationId_idx" ON "assets"("locationId");

-- CreateTable: asset_locations
CREATE TABLE IF NOT EXISTS "asset_locations" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "address" TEXT,
    "orgId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "asset_locations_pkey" PRIMARY KEY ("id")
);

-- CreateTable: asset_transfers
CREATE TABLE IF NOT EXISTS "asset_transfers" (
    "id" TEXT NOT NULL,
    "requestNumber" TEXT NOT NULL,
    "originId" TEXT NOT NULL,
    "destinationId" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "exportGuardId" TEXT,
    "importGuardId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PENDING_EXPORT',
    "notes" TEXT,
    "contactPerson" TEXT,
    "approvalToken" TEXT,
    "managerEmail" TEXT,
    "managerName" TEXT,
    "approvedAt" TIMESTAMP(3),
    "approvedBy" TEXT,
    "rejectedAt" TIMESTAMP(3),
    "rejectionNote" TEXT,
    "itApprovalToken" TEXT,
    "itApprovedAt" TIMESTAMP(3),
    "itApprovedBy" TEXT,
    "itRejectedAt" TIMESTAMP(3),
    "itRejectedBy" TEXT,
    "itRejectionNote" TEXT,
    "exportConfirmedAt" TIMESTAMP(3),
    "importConfirmedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "asset_transfers_pkey" PRIMARY KEY ("id")
);

-- CreateTable: asset_transfer_items
CREATE TABLE IF NOT EXISTS "asset_transfer_items" (
    "id" TEXT NOT NULL,
    "transferId" TEXT NOT NULL,
    "assetId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "scannedAtExport" TIMESTAMP(3),
    "scannedAtImport" TIMESTAMP(3),
    CONSTRAINT "asset_transfer_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable: asset_orgs
CREATE TABLE IF NOT EXISTS "asset_orgs" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "parentId" TEXT,
    "businessUnit" TEXT,
    "address" TEXT,
    "dept" BOOLEAN NOT NULL DEFAULT false,
    "costCenterCode" TEXT,
    "dateStart" TIMESTAMP(3),
    "dateEnd" TIMESTAMP(3),
    "manualOverride" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "asset_orgs_pkey" PRIMARY KEY ("id")
);

-- CreateTable: asset_employees
CREATE TABLE IF NOT EXISTS "asset_employees" (
    "id" TEXT NOT NULL,
    "code" TEXT,
    "name" TEXT NOT NULL,
    "department" TEXT,
    "orgStructureId" TEXT,
    "jobTitle" TEXT,
    "employeeLevel" TEXT,
    "gender" TEXT,
    "dob" TIMESTAMP(3),
    "businessEmail" TEXT,
    "mobilePhone" TEXT,
    "idNumber" TEXT,
    "directSupervisorId" TEXT,
    "seniorManagerId" TEXT,
    "orgManagerId" TEXT,
    "dateEmployment" TIMESTAMP(3),
    "officialDate" TIMESTAMP(3),
    "dateQuit" TIMESTAMP(3),
    "businessUnit" TEXT,
    "manualOverride" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "asset_employees_pkey" PRIMARY KEY ("id")
);

-- CreateIndex: asset_transfers unique requestNumber
CREATE UNIQUE INDEX IF NOT EXISTS "asset_transfers_requestNumber_key" ON "asset_transfers"("requestNumber");
CREATE UNIQUE INDEX IF NOT EXISTS "asset_transfers_approvalToken_key" ON "asset_transfers"("approvalToken");
CREATE UNIQUE INDEX IF NOT EXISTS "asset_transfers_itApprovalToken_key" ON "asset_transfers"("itApprovalToken");
CREATE INDEX IF NOT EXISTS "asset_transfers_status_idx" ON "asset_transfers"("status");
CREATE INDEX IF NOT EXISTS "asset_transfers_originId_idx" ON "asset_transfers"("originId");
CREATE INDEX IF NOT EXISTS "asset_transfers_destinationId_idx" ON "asset_transfers"("destinationId");
CREATE INDEX IF NOT EXISTS "asset_transfers_createdById_idx" ON "asset_transfers"("createdById");

-- CreateIndex: asset_transfer_items unique (transferId, assetId)
CREATE UNIQUE INDEX IF NOT EXISTS "asset_transfer_items_transferId_assetId_key" ON "asset_transfer_items"("transferId", "assetId");

-- CreateIndex: asset_employees
CREATE INDEX IF NOT EXISTS "asset_employees_orgStructureId_idx" ON "asset_employees"("orgStructureId");
CREATE INDEX IF NOT EXISTS "asset_employees_businessEmail_idx" ON "asset_employees"("businessEmail");
CREATE INDEX IF NOT EXISTS "asset_employees_code_idx" ON "asset_employees"("code");

-- AddForeignKey: assets.locationId -> asset_locations
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'assets_locationId_fkey') THEN
    ALTER TABLE "assets" ADD CONSTRAINT "assets_locationId_fkey"
      FOREIGN KEY ("locationId") REFERENCES "asset_locations"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

-- AddForeignKey: asset_transfers -> asset_locations
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'asset_transfers_originId_fkey') THEN
    ALTER TABLE "asset_transfers" ADD CONSTRAINT "asset_transfers_originId_fkey"
      FOREIGN KEY ("originId") REFERENCES "asset_locations"("id")
      ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'asset_transfers_destinationId_fkey') THEN
    ALTER TABLE "asset_transfers" ADD CONSTRAINT "asset_transfers_destinationId_fkey"
      FOREIGN KEY ("destinationId") REFERENCES "asset_locations"("id")
      ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

-- AddForeignKey: asset_transfers -> User
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'asset_transfers_createdById_fkey') THEN
    ALTER TABLE "asset_transfers" ADD CONSTRAINT "asset_transfers_createdById_fkey"
      FOREIGN KEY ("createdById") REFERENCES "User"("id")
      ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'asset_transfers_exportGuardId_fkey') THEN
    ALTER TABLE "asset_transfers" ADD CONSTRAINT "asset_transfers_exportGuardId_fkey"
      FOREIGN KEY ("exportGuardId") REFERENCES "User"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'asset_transfers_importGuardId_fkey') THEN
    ALTER TABLE "asset_transfers" ADD CONSTRAINT "asset_transfers_importGuardId_fkey"
      FOREIGN KEY ("importGuardId") REFERENCES "User"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

-- AddForeignKey: asset_transfer_items -> asset_transfers
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'asset_transfer_items_transferId_fkey') THEN
    ALTER TABLE "asset_transfer_items" ADD CONSTRAINT "asset_transfer_items_transferId_fkey"
      FOREIGN KEY ("transferId") REFERENCES "asset_transfers"("id")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

-- AddForeignKey: asset_transfer_items -> assets
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'asset_transfer_items_assetId_fkey') THEN
    ALTER TABLE "asset_transfer_items" ADD CONSTRAINT "asset_transfer_items_assetId_fkey"
      FOREIGN KEY ("assetId") REFERENCES "assets"("id")
      ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;
