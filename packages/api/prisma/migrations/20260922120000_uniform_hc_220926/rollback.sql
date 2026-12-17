-- ROLLBACK cho 20260922120000_uniform_hc_220926
--
-- ⚠️ Prisma KHONG tu chay file nay. Chay tay, va CHI dung khi can go DUNG
--    migration nay:
--      psql "$DIRECT_DATABASE_URL" -f rollback.sql
--    Go nhieu migration thi chay rollback theo thu tu NGUOC thoi gian (moi nhat
--    truoc, cu nhat sau) — khong nhay coc.
--    Chay xong thi xoa dong tuong ung trong bang _prisma_migrations:
--      DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20260922120000_uniform_hc_220926';
--    Va phai go luon thay doi tuong ung trong schema.prisma + code, neu khong
--    lan `prisma migrate` sau se tao lai hoac bao drift.
--
-- Go: cot gender/autoIncludeKhoi (uniform_items), cot thu ky + ngay gui hang +
-- ma OM (uniform_requests), index secretaryUserId, bang uniform_bu_regions.
--
-- ⚠️ MAT DU LIEU, khong khoi phuc duoc:
--    - uniform_items: gioi tinh va danh sach khoi tick san cua tung mon.
--    - uniform_requests: thu ky chiu trach nhiem (userId/ten/email), deliveryDate,
--      omCode HC da nhap khi duyet.
--    - Toan bo bang map BU -> mien (uniform_bu_regions) HC da khai.
--    Sao luu truoc khi chay.

BEGIN;

-- DropIndex
DROP INDEX IF EXISTS "uniform_bu_regions_bu_key";

-- DropTable
DROP TABLE IF EXISTS "uniform_bu_regions";

-- DropIndex
DROP INDEX IF EXISTS "uniform_requests_secretaryUserId_idx";

-- DropColumn
ALTER TABLE "uniform_requests" DROP COLUMN IF EXISTS "omCode";
ALTER TABLE "uniform_requests" DROP COLUMN IF EXISTS "deliveryDate";
ALTER TABLE "uniform_requests" DROP COLUMN IF EXISTS "secretaryEmail";
ALTER TABLE "uniform_requests" DROP COLUMN IF EXISTS "secretaryName";
ALTER TABLE "uniform_requests" DROP COLUMN IF EXISTS "secretaryUserId";

-- DropColumn
ALTER TABLE "uniform_items" DROP COLUMN IF EXISTS "autoIncludeKhoi";
ALTER TABLE "uniform_items" DROP COLUMN IF EXISTS "gender";

COMMIT;
