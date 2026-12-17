-- Atomic daily allocator for asset transfer request numbers.
CREATE TABLE IF NOT EXISTS "daily_request_counters" (
    "date" DATE NOT NULL,
    "counter" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "daily_request_counters_pkey" PRIMARY KEY ("date")
);

-- Expire public approval tokens server-side.
ALTER TABLE "asset_transfers"
  ADD COLUMN IF NOT EXISTS "approvalTokenExpiresAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "itApprovalTokenExpiresAt" TIMESTAMP(3);

CREATE INDEX IF NOT EXISTS "asset_transfers_approvalTokenExpiresAt_idx"
  ON "asset_transfers"("approvalTokenExpiresAt");

CREATE INDEX IF NOT EXISTS "asset_transfers_itApprovalTokenExpiresAt_idx"
  ON "asset_transfers"("itApprovalTokenExpiresAt");
