-- Add depthOverride and assetOrgId to Department — these were already
-- declared in schema.prisma but no migration was ever generated for them,
-- so `prisma migrate status` reported "up to date" while the live database
-- was missing both columns (any query touching Department failed at
-- runtime with "column departments.depthOverride does not exist").

ALTER TABLE "departments" ADD COLUMN IF NOT EXISTS "depthOverride" INTEGER;
ALTER TABLE "departments" ADD COLUMN IF NOT EXISTS "assetOrgId" TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS "departments_assetOrgId_key" ON "departments"("assetOrgId");
