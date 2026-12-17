-- Đổi size trước khi xác nhận nhận hàng (chốt 30/09/2026).
CREATE TABLE "uniform_size_exchanges" (
    "id" TEXT NOT NULL,
    "requestLineId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "fromSizeId" TEXT,
    "toSizeId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'REQUESTED',
    "requestedById" TEXT NOT NULL,
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedById" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "rejectReason" TEXT,
    "omCode" TEXT,
    "deliveryDate" TIMESTAMP(3),

    CONSTRAINT "uniform_size_exchanges_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "uniform_size_exchanges_status_requestedAt_idx" ON "uniform_size_exchanges"("status", "requestedAt");
CREATE INDEX "uniform_size_exchanges_requestLineId_idx" ON "uniform_size_exchanges"("requestLineId");

ALTER TABLE "uniform_size_exchanges" ADD CONSTRAINT "uniform_size_exchanges_requestLineId_fkey"
  FOREIGN KEY ("requestLineId") REFERENCES "uniform_request_lines"("id") ON DELETE CASCADE ON UPDATE CASCADE;
