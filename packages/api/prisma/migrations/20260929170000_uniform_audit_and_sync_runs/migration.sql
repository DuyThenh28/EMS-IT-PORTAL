-- Nhật ký thay đổi của module Đồng phục (BR-02) + lịch sử đồng bộ Workday.

CREATE TABLE "uniform_audit_logs" (
    "id" TEXT NOT NULL,
    "area" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "entityId" TEXT,
    "actorId" TEXT,
    "actorName" TEXT,
    "before" JSONB,
    "after" JSONB,
    "payload" JSONB,
    "statusCode" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "uniform_audit_logs_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "uniform_sync_runs" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "trigger" TEXT NOT NULL,
    "actorId" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),
    "ok" BOOLEAN NOT NULL DEFAULT false,
    "totalReceived" INTEGER NOT NULL DEFAULT 0,
    "synced" INTEGER NOT NULL DEFAULT 0,
    "skipped" INTEGER NOT NULL DEFAULT 0,
    "failed" INTEGER NOT NULL DEFAULT 0,
    "error" TEXT,
    "errors" JSONB,

    CONSTRAINT "uniform_sync_runs_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "uniform_audit_logs_area_createdAt_idx" ON "uniform_audit_logs"("area", "createdAt");
CREATE INDEX "uniform_audit_logs_entityId_idx" ON "uniform_audit_logs"("entityId");
CREATE INDEX "uniform_audit_logs_createdAt_idx" ON "uniform_audit_logs"("createdAt");
CREATE INDEX "uniform_sync_runs_startedAt_idx" ON "uniform_sync_runs"("startedAt");
