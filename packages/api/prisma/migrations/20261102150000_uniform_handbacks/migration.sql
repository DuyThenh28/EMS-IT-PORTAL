-- Trả kho / chuyển người khác món đã nhận khi nhân viên nghỉ việc chưa dùng (HC 02/11/2026).
CREATE TABLE "uniform_handbacks" (
    "id" TEXT NOT NULL,
    "requestLineId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "unwornConfirmed" BOOLEAN NOT NULL DEFAULT false,
    "status" TEXT NOT NULL DEFAULT 'REQUESTED',
    "toEmployeeKey" TEXT,
    "toEmployeeName" TEXT,
    "toEmployeeCode" TEXT,
    "toRequestId" TEXT,
    "requestedById" TEXT NOT NULL,
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedById" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "rejectReason" TEXT,
    CONSTRAINT "uniform_handbacks_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "uniform_handbacks_status_requestedAt_idx" ON "uniform_handbacks"("status", "requestedAt");
CREATE INDEX "uniform_handbacks_requestLineId_idx" ON "uniform_handbacks"("requestLineId");
CREATE INDEX "uniform_handbacks_toEmployeeKey_idx" ON "uniform_handbacks"("toEmployeeKey");
ALTER TABLE "uniform_handbacks" ADD CONSTRAINT "uniform_handbacks_requestLineId_fkey" FOREIGN KEY ("requestLineId") REFERENCES "uniform_request_lines"("id") ON DELETE CASCADE ON UPDATE CASCADE;
