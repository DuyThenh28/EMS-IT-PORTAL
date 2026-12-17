-- Loại nhân viên Workday (Regular / Intern / CTD Partner / Consultant…) — Intern không được cấp đồng phục
ALTER TABLE "asset_employees" ADD COLUMN "workerType" TEXT;
