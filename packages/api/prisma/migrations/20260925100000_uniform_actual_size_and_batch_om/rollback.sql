-- ROLLBACK cho 20260925100000_uniform_actual_size_and_batch_om
--
-- ⚠️ Prisma KHONG tu chay file nay. Chay tay, va CHI dung khi can go DUNG
--    migration nay:
--      psql "$DIRECT_DATABASE_URL" -f rollback.sql
--    Go nhieu migration thi chay rollback theo thu tu NGUOC thoi gian (moi nhat
--    truoc, cu nhat sau) — khong nhay coc.
--    Chay xong thi xoa dong tuong ung trong bang _prisma_migrations:
--      DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20260925100000_uniform_actual_size_and_batch_om';
--    Va phai go luon thay doi tuong ung trong schema.prisma + code, neu khong
--    lan `prisma migrate` sau se tao lai hoac bao drift.
--
-- Go: cot deliveryDate/omCode cua uniform_issues; khoa ngoai + cot actualSizeId
-- cua uniform_request_lines.
--
-- ⚠️ MAT DU LIEU, khong khoi phuc duoc:
--    - uniform_issues: ma OM + ngay gui hang cua tung dot cap.
--    - uniform_request_lines: size thuc cap (actualSizeId). Giao dich kho da tru
--      theo size thuc van giu nguyen trong uniform_stock_transactions, nhung mat
--      thong tin "dong yeu cau nay da cap size nao".

BEGIN;

-- DropColumn
ALTER TABLE "uniform_issues" DROP COLUMN IF EXISTS "deliveryDate";
ALTER TABLE "uniform_issues" DROP COLUMN IF EXISTS "omCode";

-- DropForeignKey
ALTER TABLE "uniform_request_lines" DROP CONSTRAINT IF EXISTS "uniform_request_lines_actualSizeId_fkey";

-- DropColumn
ALTER TABLE "uniform_request_lines" DROP COLUMN IF EXISTS "actualSizeId";

COMMIT;
