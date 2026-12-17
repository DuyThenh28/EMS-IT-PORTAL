-- Size thực cấp: HC phát size khác size thư ký đăng ký ⇒ kho trừ theo size thực.
ALTER TABLE "uniform_request_lines" ADD COLUMN IF NOT EXISTS "actualSizeId" TEXT;
DO $$ BEGIN
  ALTER TABLE "uniform_request_lines"
    ADD CONSTRAINT "uniform_request_lines_actualSizeId_fkey"
    FOREIGN KEY ("actualSizeId") REFERENCES "uniform_sizes"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Mã OM + ngày gửi hàng theo TỪNG ĐỢT cấp (cấp nhiều đợt thì mỗi đợt một phiếu).
ALTER TABLE "uniform_issues" ADD COLUMN IF NOT EXISTS "omCode" TEXT;
ALTER TABLE "uniform_issues" ADD COLUMN IF NOT EXISTS "deliveryDate" TIMESTAMP(3);
