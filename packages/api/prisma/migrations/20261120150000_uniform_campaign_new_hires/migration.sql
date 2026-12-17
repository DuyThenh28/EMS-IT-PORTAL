-- Ngày đặt hàng (dự kiến) + cho thư ký bổ sung người mới khi rà soát (Thy 20/11/2026).
-- Kế hoạch cũ giữ cách làm cũ (cho bổ sung); kế hoạch mới mặc định KHÔNG cho (form gửi false).
ALTER TABLE "uniform_campaigns" ADD COLUMN "orderDate" TIMESTAMP(3);
ALTER TABLE "uniform_campaigns" ADD COLUMN "allowNewHires" BOOLEAN NOT NULL DEFAULT true;
