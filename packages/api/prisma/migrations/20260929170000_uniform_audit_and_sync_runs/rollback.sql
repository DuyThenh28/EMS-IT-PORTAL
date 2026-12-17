-- Hoàn tác 20260929170000_uniform_audit_and_sync_runs.
-- Chạy tay, CHỈ khi cần gỡ đúng migration này (gỡ theo thứ tự mới nhất trước).
-- ⚠️ Mất toàn bộ nhật ký thay đổi và lịch sử đồng bộ đã ghi — không khôi phục được.
BEGIN;
DROP TABLE IF EXISTS "uniform_sync_runs";
DROP TABLE IF EXISTS "uniform_audit_logs";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20260929170000_uniform_audit_and_sync_runs';
COMMIT;
