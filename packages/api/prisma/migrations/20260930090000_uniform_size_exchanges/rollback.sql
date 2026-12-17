-- Hoàn tác 20260930090000_uniform_size_exchanges. Chạy tay, gỡ theo thứ tự mới nhất trước.
-- ⚠️ Mất lịch sử đổi size. Dòng đang "EXCHANGE_PENDING" phải xử lý tay trước
--    (đưa về FULLY_ISSUED), nếu không code cũ không hiểu trạng thái này.
BEGIN;
UPDATE "uniform_request_lines" SET "status" = 'FULLY_ISSUED' WHERE "status" = 'EXCHANGE_PENDING';
DROP TABLE IF EXISTS "uniform_size_exchanges";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20260930090000_uniform_size_exchanges';
COMMIT;
