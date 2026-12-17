-- ROLLBACK cho 20260923090000_uniform_drop_combos
--
-- ⚠️ Prisma KHONG tu chay file nay. Chay tay, va CHI dung khi can go DUNG
--    migration nay:
--      psql "$DIRECT_DATABASE_URL" -f rollback.sql
--    Go nhieu migration thi chay rollback theo thu tu NGUOC thoi gian (moi nhat
--    truoc, cu nhat sau) — khong nhay coc.
--    Chay xong thi xoa dong tuong ung trong bang _prisma_migrations:
--      DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20260923090000_uniform_drop_combos';
--    Va phai khoi phuc lai model UniformCombo/UniformComboLine trong
--    schema.prisma, neu khong lan `prisma migrate` sau se drop lai hai bang.
--
-- Tao lai 2 bang combo dung dinh nghia goc trong
-- 20260921100000_add_uniform_module/migration.sql (bang, index, khoa ngoai).
--
-- ⚠️ Chi khoi phuc CAU TRUC, bang tao lai RONG. Du lieu combo / dong combo da bi
--    migration nay xoa KHONG the khoi phuc tu file nay — lay tu ban sao luu neu co.

BEGIN;

-- CreateTable
CREATE TABLE IF NOT EXISTS "uniform_combos" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "khoi" TEXT,
    "effectiveFrom" TIMESTAMP(3) NOT NULL,
    "effectiveTo" TIMESTAMP(3),
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "uniform_combos_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "uniform_combo_lines" (
    "id" TEXT NOT NULL,
    "comboId" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,

    CONSTRAINT "uniform_combo_lines_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "uniform_combos_code_key" ON "uniform_combos"("code");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "uniform_combos_isActive_khoi_idx" ON "uniform_combos"("isActive", "khoi");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "uniform_combo_lines_comboId_itemId_key" ON "uniform_combo_lines"("comboId", "itemId");

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "uniform_combo_lines" ADD CONSTRAINT "uniform_combo_lines_comboId_fkey"
    FOREIGN KEY ("comboId") REFERENCES "uniform_combos"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "uniform_combo_lines" ADD CONSTRAINT "uniform_combo_lines_itemId_fkey"
    FOREIGN KEY ("itemId") REFERENCES "uniform_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

COMMIT;
