-- Kế hoạch đồng phục khác: tiêu chí thâm niên tối thiểu tính từ ngày vào làm (Thy 18/11/2026).
-- tenureUnit: WEEK | MONTH | YEAR. null = không giới hạn.
ALTER TABLE "uniform_campaigns" ADD COLUMN "tenureValue" INTEGER, ADD COLUMN "tenureUnit" TEXT;
