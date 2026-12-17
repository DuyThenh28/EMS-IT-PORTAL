-- Thư ký đề nghị huỷ yêu cầu / một nhân viên sau khi P.HC đã cấp — chờ P.HC duyệt (17/11/2026)
CREATE TABLE "uniform_cancel_requests" (
    "id" TEXT NOT NULL,
    "uniformRequestId" TEXT NOT NULL,
    "employeeKey" TEXT,
    "employeeName" TEXT,
    "reason" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'REQUESTED',
    "requestedById" TEXT NOT NULL,
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedById" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "rejectReason" TEXT,
    "stockDocumentId" TEXT,
    CONSTRAINT "uniform_cancel_requests_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "uniform_cancel_requests_status_requestedAt_idx" ON "uniform_cancel_requests"("status", "requestedAt");
CREATE INDEX "uniform_cancel_requests_uniformRequestId_idx" ON "uniform_cancel_requests"("uniformRequestId");
ALTER TABLE "uniform_cancel_requests" ADD CONSTRAINT "uniform_cancel_requests_uniformRequestId_fkey" FOREIGN KEY ("uniformRequestId") REFERENCES "uniform_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;
