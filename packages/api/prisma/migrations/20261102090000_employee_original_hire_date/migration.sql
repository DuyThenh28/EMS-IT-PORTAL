-- Người chuyển công ty CTD ↔ UNC (HC 02/11/2026): Workday đặt lại Hire_Date thành ngày chuyển, giữ Original_Hire_Date
-- và Continuous_Service_Date ⇒ lưu hai ngày này để nhận ra họ (cấp định mức mới, tính chính thức).
ALTER TABLE "asset_employees" ADD COLUMN "originalHireDate" TIMESTAMP(3);
ALTER TABLE "asset_employees" ADD COLUMN "continuousServiceDate" TIMESTAMP(3);
