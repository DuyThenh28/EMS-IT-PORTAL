-- Hoàn tác 20261215110000_stationery_powerapps_sync. Chạy tay, gỡ theo thứ tự mới nhất trước.
-- ⚠️ Mất cấu hình VPP, danh sách Hành chính và các cột legacy PowerApps.
--    Đơn đã import từ PowerApps (legacy_sp_id IS NOT NULL) nên xóa/đối soát tay trước nếu muốn gỡ sạch.
--    requester_id chỉ bật lại NOT NULL được khi không còn dòng NULL (bỏ comment dòng cuối khi đã xử lý).
BEGIN;
DROP TABLE IF EXISTS "stationery_admin_offices";
DROP TABLE IF EXISTS "stationery_configs";
DROP INDEX IF EXISTS "stationery_approval_steps_request_id_round_step_number_key";
ALTER TABLE "stationery_request_items"
  DROP COLUMN IF EXISTS "spec_origin",
  DROP COLUMN IF EXISTS "note",
  DROP COLUMN IF EXISTS "item_status",
  DROP COLUMN IF EXISTS "warehouse_status",
  DROP COLUMN IF EXISTS "is_warehouse_new",
  DROP COLUMN IF EXISTS "reuse_quantity",
  DROP COLUMN IF EXISTS "new_quantity";
DROP INDEX IF EXISTS "stationery_requests_legacy_sp_id_key";
ALTER TABLE "stationery_requests"
  DROP COLUMN IF EXISTS "legacy_sp_id",
  DROP COLUMN IF EXISTS "employee_code",
  DROP COLUMN IF EXISTS "request_type",
  DROP COLUMN IF EXISTS "current_step_name",
  DROP COLUMN IF EXISTS "deadline_stock",
  DROP COLUMN IF EXISTS "deadline_vendor",
  DROP COLUMN IF EXISTS "completed_at",
  DROP COLUMN IF EXISTS "comment";
DROP INDEX IF EXISTS "stationery_items_code_key";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261215110000_stationery_powerapps_sync';
-- ALTER TABLE "stationery_requests" ALTER COLUMN "requester_id" SET NOT NULL;
COMMIT;
