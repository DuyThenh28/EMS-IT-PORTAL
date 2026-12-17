-- ROLLBACK cho 20260928160000_uniform_stocktake_lines
--
-- ⚠️ Prisma KHONG tu chay file nay. Chay tay, va CHI dung khi can go DUNG
--    migration nay:
--      psql "$DIRECT_DATABASE_URL" -f rollback.sql
--    Go nhieu migration thi chay rollback theo thu tu NGUOC thoi gian (moi nhat
--    truoc, cu nhat sau) — khong nhay coc.
--    Chay xong thi xoa dong tuong ung trong bang _prisma_migrations:
--      DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20260928160000_uniform_stocktake_lines';
--    Va phai go luon thay doi tuong ung trong schema.prisma + code, neu khong
--    lan `prisma migrate` sau se tao lai hoac bao drift.
--
-- Go cot countedQty/systemQty cua uniform_stock_document_lines.
--
-- ⚠️ MAT DU LIEU, khong khoi phuc duoc: so tren so va so dem thuc te cua cac
--    dong phieu kiem ke. Dong phieu + chenh lech (quantity) van con.

BEGIN;

-- DropColumn
ALTER TABLE IF EXISTS "uniform_stock_document_lines" DROP COLUMN IF EXISTS "countedQty";
ALTER TABLE IF EXISTS "uniform_stock_document_lines" DROP COLUMN IF EXISTS "systemQty";

COMMIT;
