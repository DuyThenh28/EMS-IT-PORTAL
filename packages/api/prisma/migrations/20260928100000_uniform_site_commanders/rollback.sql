-- ROLLBACK cho 20260928100000_uniform_site_commanders
--
-- ⚠️ Prisma KHONG tu chay file nay. Chay tay, va CHI dung khi can go DUNG
--    migration nay:
--      psql "$DIRECT_DATABASE_URL" -f rollback.sql
--    Go nhieu migration thi chay rollback theo thu tu NGUOC thoi gian (moi nhat
--    truoc, cu nhat sau) — khong nhay coc.
--    Chay xong thi xoa dong tuong ung trong bang _prisma_migrations:
--      DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20260928100000_uniform_site_commanders';
--    Va phai go luon thay doi tuong ung trong schema.prisma + code, neu khong
--    lan `prisma migrate` sau se tao lai hoac bao drift.
--
-- Go bang uniform_site_commanders.
--
-- ⚠️ MAT DU LIEU, khong khoi phuc duoc: toan bo danh sach chi huy truong cong
--    truong HC da khai tay. Sau rollback quay ve dung nguoi quan ly don vi tu dong.

BEGIN;

-- DropTable
DROP TABLE IF EXISTS "uniform_site_commanders";

COMMIT;
