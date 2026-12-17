-- Số tháng làm việc cho số lẻ (5.8) + Ngày giới hạn (Thy 19/11/2026).
ALTER TABLE "uniform_campaigns" ALTER COLUMN "tenureValue" TYPE DOUBLE PRECISION;
ALTER TABLE "uniform_campaigns" ADD COLUMN "tenureCutoff" TIMESTAMP(3);
