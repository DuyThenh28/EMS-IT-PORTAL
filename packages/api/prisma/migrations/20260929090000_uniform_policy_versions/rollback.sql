-- ROLLBACK cho 20260929090000_uniform_policy_versions
--
-- ⚠️ Prisma KHONG tu chay file nay. Chay tay, va CHI dung khi can go DUNG
--    migration nay:
--      psql "$DIRECT_DATABASE_URL" -f rollback.sql
--    Go nhieu migration thi chay rollback theo thu tu NGUOC thoi gian (moi nhat
--    truoc, cu nhat sau) — khong nhay coc.
--    Chay xong thi xoa dong tuong ung trong bang _prisma_migrations:
--      DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20260929090000_uniform_policy_versions';
--    Va phai go luon thay doi tuong ung trong schema.prisma + code, neu khong
--    lan `prisma migrate` sau se tao lai hoac bao drift.
--
-- Go: khoa ngoai, index, bang uniform_policy_attachments; cot createdById /
-- basedOnId cua uniform_policies.
--
-- ⚠️ MAT DU LIEU, khong khoi phuc duoc:
--    - Metadata van ban can cu dinh kem dinh muc (uniform_policy_attachments).
--      File vat ly tren o dia (theo storedName) KHONG bi xoa — thanh file mo coi,
--      don tay neu can.
--    - uniform_policies: phien ban nguon (basedOnId) va nguoi tao (createdById).
--      Ban than cac ban ghi dinh muc van con.

BEGIN;

-- DropForeignKey
ALTER TABLE IF EXISTS "uniform_policy_attachments" DROP CONSTRAINT IF EXISTS "uniform_policy_attachments_policyId_fkey";

-- DropIndex
DROP INDEX IF EXISTS "uniform_policy_attachments_policyId_idx";
DROP INDEX IF EXISTS "uniform_policy_attachments_storedName_key";

-- DropTable
DROP TABLE IF EXISTS "uniform_policy_attachments";

-- DropColumn
ALTER TABLE "uniform_policies" DROP COLUMN IF EXISTS "createdById";
ALTER TABLE "uniform_policies" DROP COLUMN IF EXISTS "basedOnId";

COMMIT;
