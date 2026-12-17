-- Miền của nhân viên: tỉnh/thành nơi làm việc từ Workday (Business_Site) — HC 12/10/2026
ALTER TABLE "asset_employees" ADD COLUMN "workProvince" TEXT;
ALTER TABLE "asset_employees" ADD COLUMN "workProvinceCode" TEXT;

-- Phiếu nhận hàng do hệ thống tự xác nhận khi thư ký quá hạn — HC 12/10/2026
ALTER TABLE "uniform_receipts" ADD COLUMN "isAuto" BOOLEAN NOT NULL DEFAULT false;
