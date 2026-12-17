DO $$
BEGIN
  CREATE TYPE "UploadFinalizationStatus" AS ENUM ('PENDING', 'PROCESSING', 'COMMITTED');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS "UploadFinalization" (
  "id" TEXT NOT NULL,
  "token" TEXT NOT NULL,
  "owner" TEXT NOT NULL,
  "requestId" TEXT NOT NULL,
  "manifest" JSONB,
  "status" "UploadFinalizationStatus" NOT NULL DEFAULT 'PENDING',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "lastError" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "UploadFinalization_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "UploadFinalization_token_key" UNIQUE ("token"),
  -- One finalization row per request; this UNIQUE constraint also provides the requestId lookup index.
  CONSTRAINT "UploadFinalization_requestId_key" UNIQUE ("requestId"),
  CONSTRAINT "UploadFinalization_requestId_fkey"
    FOREIGN KEY ("requestId") REFERENCES "Request"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "UploadFinalization_token_key" ON "UploadFinalization"("token");
CREATE UNIQUE INDEX IF NOT EXISTS "UploadFinalization_requestId_key" ON "UploadFinalization"("requestId");
CREATE INDEX IF NOT EXISTS "UploadFinalization_status_updatedAt_idx" ON "UploadFinalization"("status", "updatedAt");

CREATE OR REPLACE FUNCTION "ctd_upload_finalization_set_updated_at"()
RETURNS TRIGGER AS $$
BEGIN
  NEW."updatedAt" = CURRENT_TIMESTAMP;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS "UploadFinalization_set_updatedAt" ON "UploadFinalization";
CREATE TRIGGER "UploadFinalization_set_updatedAt"
BEFORE UPDATE ON "UploadFinalization"
FOR EACH ROW
EXECUTE FUNCTION "ctd_upload_finalization_set_updated_at"();
