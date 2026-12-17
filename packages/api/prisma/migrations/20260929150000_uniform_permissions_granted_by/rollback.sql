-- ROLLBACK cho 20260929150000_uniform_permissions_granted_by
--
-- ⚠️ Prisma KHONG tu chay file nay. Chay tay, va CHI dung khi can go DUNG
--    migration nay:
--      psql "$DIRECT_DATABASE_URL" -f rollback.sql
--    Go nhieu migration thi chay rollback theo thu tu NGUOC thoi gian (moi nhat
--    truoc, cu nhat sau) — khong nhay coc.
--    Chay xong thi xoa dong tuong ung trong bang _prisma_migrations:
--      DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20260929150000_uniform_permissions_granted_by';
--    Va phai go luon thay doi tuong ung trong schema.prisma + code, neu khong
--    lan `prisma migrate` sau se tao lai hoac bao drift.
--
-- Go: khoa ngoai grantedById -> User; tra grantedById ve NOT NULL; go cot
-- updatedAt cua uniform_role_assignments va uniform_secretary_scopes.
--
-- ⚠️ MAT DU LIEU, khong khoi phuc duoc:
--    - Lenh UPDATE trong migration da set grantedById = NULL cho cac ban ghi tro
--      toi User khong ton tai. Gia tri goc KHONG con — file nay khong dung lai.
--    - Cot updatedAt (lan sua gan nhat) bi xoa.
--
-- ⚠️ SET NOT NULL se THAT BAI neu con dong grantedById IS NULL (do UPDATE tren,
--    do nguoi gan bi xoa sau migration, hoac quyen gan khong ghi nguoi gan).
--    File nay KIEM TRA va dung han (RAISE -> ROLLBACK ca transaction) thay vi tu
--    dien du lieu. Xu ly tay truoc, chon MOT cach roi chay lai:
--      (a) gan cho mot admin that:
--          UPDATE "uniform_role_assignments" SET "grantedById" = '<userId admin>' WHERE "grantedById" IS NULL;
--          UPDATE "uniform_secretary_scopes"  SET "grantedById" = '<userId admin>' WHERE "grantedById" IS NULL;
--      (b) hoac xoa cac quyen do (nguoi duoc gan mat quyen):
--          DELETE FROM "uniform_role_assignments" WHERE "grantedById" IS NULL;
--          DELETE FROM "uniform_secretary_scopes"  WHERE "grantedById" IS NULL;

BEGIN;

-- DropForeignKey
ALTER TABLE "uniform_secretary_scopes" DROP CONSTRAINT IF EXISTS "uniform_secretary_scopes_grantedById_fkey";
ALTER TABLE "uniform_role_assignments" DROP CONSTRAINT IF EXISTS "uniform_role_assignments_grantedById_fkey";

-- (UPDATE ... SET "grantedById" = NULL cua migration: KHONG dao nguoc duoc, xem tren)

-- Guard: con dong grantedById NULL thi dung, khong tu dien du lieu.
DO $$
DECLARE
  n_role  INTEGER;
  n_scope INTEGER;
BEGIN
  SELECT count(*) INTO n_role  FROM "uniform_role_assignments" WHERE "grantedById" IS NULL;
  SELECT count(*) INTO n_scope FROM "uniform_secretary_scopes"  WHERE "grantedById" IS NULL;
  IF n_role > 0 OR n_scope > 0 THEN
    RAISE EXCEPTION 'Rollback dung: % dong uniform_role_assignments va % dong uniform_secretary_scopes co grantedById NULL. Xu ly tay theo huong dan o dau file roi chay lai.', n_role, n_scope;
  END IF;
END $$;

-- AlterTable
ALTER TABLE "uniform_secretary_scopes" ALTER COLUMN "grantedById" SET NOT NULL;
ALTER TABLE "uniform_secretary_scopes" DROP COLUMN IF EXISTS "updatedAt";

-- AlterTable
ALTER TABLE "uniform_role_assignments" ALTER COLUMN "grantedById" SET NOT NULL;
ALTER TABLE "uniform_role_assignments" DROP COLUMN IF EXISTS "updatedAt";

COMMIT;
