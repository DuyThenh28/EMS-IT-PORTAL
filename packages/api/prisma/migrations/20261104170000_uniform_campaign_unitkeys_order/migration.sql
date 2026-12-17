-- Chiến dịch đồng phục: chọn đơn vị được nhận + mã đơn đặt NCC tự sinh — Thy 04/11/2026

ALTER TABLE "uniform_campaigns" ADD COLUMN     "unitKeys" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "orderCode" TEXT;

CREATE UNIQUE INDEX "uniform_campaigns_orderCode_key" ON "uniform_campaigns"("orderCode");
