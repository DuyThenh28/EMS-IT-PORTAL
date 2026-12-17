-- Hoàn tác 20261215100000_stationery_two_step_approval. Chạy tay, gỡ theo thứ tự mới nhất trước:
--   BẮT BUỘC chạy rollback của 20261215110000_stationery_powerapps_sync TRƯỚC file này.
-- ⚠️ Mất toàn bộ lịch sử bước duyệt (stationery_approval_steps) và thông tin trả về/hủy phiếu.
--    Phiếu đang ở trạng thái 'RETURNED' / 'COMPLETED' phải xử lý tay trước (code cũ không hiểu các trạng thái này).
BEGIN;
DROP TABLE IF EXISTS "stationery_approval_steps";
ALTER TABLE "stationery_requests"
  DROP COLUMN IF EXISTS "current_step",
  DROP COLUMN IF EXISTS "total_steps",
  DROP COLUMN IF EXISTS "submit_round",
  DROP COLUMN IF EXISTS "returned_at",
  DROP COLUMN IF EXISTS "return_reason",
  DROP COLUMN IF EXISTS "cancelled_at",
  DROP COLUMN IF EXISTS "cancelled_by_id",
  DROP COLUMN IF EXISTS "cancelled_by_name",
  DROP COLUMN IF EXISTS "cancel_reason";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261215100000_stationery_two_step_approval';
COMMIT;
