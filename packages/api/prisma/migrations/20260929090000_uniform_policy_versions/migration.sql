-- Phiên bản định mức do HC tự quản: nguồn bản nháp + văn bản căn cứ đính kèm.
ALTER TABLE "uniform_policies" ADD COLUMN IF NOT EXISTS "basedOnId" TEXT;
ALTER TABLE "uniform_policies" ADD COLUMN IF NOT EXISTS "createdById" TEXT;

CREATE TABLE IF NOT EXISTS "uniform_policy_attachments" (
    "id" TEXT NOT NULL,
    "policyId" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "storedName" TEXT NOT NULL,
    "uploadedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "uniform_policy_attachments_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "uniform_policy_attachments_storedName_key" ON "uniform_policy_attachments"("storedName");
CREATE INDEX IF NOT EXISTS "uniform_policy_attachments_policyId_idx" ON "uniform_policy_attachments"("policyId");
DO $$ BEGIN
  ALTER TABLE "uniform_policy_attachments" ADD CONSTRAINT "uniform_policy_attachments_policyId_fkey"
    FOREIGN KEY ("policyId") REFERENCES "uniform_policies"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
