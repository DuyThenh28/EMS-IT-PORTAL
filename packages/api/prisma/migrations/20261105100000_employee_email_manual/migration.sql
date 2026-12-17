-- Email nhân viên sửa tay: job Workday không ghi đè (Thy 05/11/2026)

ALTER TABLE "asset_employees" ADD COLUMN "emailManual" BOOLEAN NOT NULL DEFAULT false;
