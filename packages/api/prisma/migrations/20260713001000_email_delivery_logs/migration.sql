CREATE TABLE "email_delivery_logs" (
  "id" TEXT NOT NULL,
  "idempotencyKey" TEXT NOT NULL,
  "type" TEXT NOT NULL,
  "to" TEXT,
  "toHash" TEXT,
  "subject" TEXT NOT NULL,
  "entityType" TEXT,
  "entityId" TEXT,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "attempt" INTEGER NOT NULL DEFAULT 1,
  "statusCode" INTEGER,
  "error" TEXT,
  "requestBodySize" INTEGER,
  "sentAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "email_delivery_logs_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "email_delivery_logs_idempotencyKey_key" ON "email_delivery_logs"("idempotencyKey");
CREATE INDEX "email_delivery_logs_status_createdAt_idx" ON "email_delivery_logs"("status", "createdAt");
CREATE INDEX "email_delivery_logs_type_status_idx" ON "email_delivery_logs"("type", "status");
CREATE INDEX "email_delivery_logs_entityType_entityId_idx" ON "email_delivery_logs"("entityType", "entityId");
