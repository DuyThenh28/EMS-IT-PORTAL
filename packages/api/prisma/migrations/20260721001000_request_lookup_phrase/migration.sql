-- Add lookup phrase for public request tracking (replaces email-based lookup)
ALTER TABLE "Request" ADD COLUMN "lookupPhrase" TEXT;
CREATE UNIQUE INDEX "Request_lookupPhrase_key" ON "Request"("lookupPhrase");
