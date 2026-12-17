-- Chiến dịch đồng phục: địa chỉ giao nhận (thư ký nhập khi Gửi HC) + ảnh chứng từ ký nhận theo đơn vị (Thy 09/11/2026)

ALTER TABLE "uniform_campaign_units" ADD COLUMN "deliveryAddress" TEXT;

ALTER TABLE "uniform_campaign_files" ADD COLUMN "unitId" TEXT;

CREATE INDEX "uniform_campaign_files_unitId_idx" ON "uniform_campaign_files"("unitId");
