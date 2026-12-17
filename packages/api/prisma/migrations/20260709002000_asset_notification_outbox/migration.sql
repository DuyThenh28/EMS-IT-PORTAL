CREATE TABLE IF NOT EXISTS "AssetNotificationOutbox" (
  "id" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "payload" JSONB NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "lastError" TEXT,
  "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "AssetNotificationOutbox_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "AssetNotificationOutbox_status_nextAttemptAt_idx"
  ON "AssetNotificationOutbox"("status", "nextAttemptAt");

CREATE OR REPLACE FUNCTION "ctd_asset_notification_outbox_set_updated_at"()
RETURNS TRIGGER AS $$
BEGIN
  NEW."updatedAt" = CURRENT_TIMESTAMP;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS "AssetNotificationOutbox_set_updatedAt" ON "AssetNotificationOutbox";
CREATE TRIGGER "AssetNotificationOutbox_set_updatedAt"
BEFORE UPDATE ON "AssetNotificationOutbox"
FOR EACH ROW
EXECUTE FUNCTION "ctd_asset_notification_outbox_set_updated_at"();
