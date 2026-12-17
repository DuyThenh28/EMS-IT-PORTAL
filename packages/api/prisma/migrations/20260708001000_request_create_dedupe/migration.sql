ALTER TABLE "Request" ADD COLUMN "dedupeKey" TEXT;

CREATE UNIQUE INDEX "Request_dedupeKey_key"
ON "Request"("dedupeKey")
WHERE "dedupeKey" IS NOT NULL;
