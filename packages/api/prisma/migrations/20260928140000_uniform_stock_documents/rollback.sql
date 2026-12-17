-- ROLLBACK cho 20260928140000_uniform_stock_documents
--
-- ⚠️ Prisma KHONG tu chay file nay. Chay tay, va CHI dung khi can go DUNG
--    migration nay:
--      psql "$DIRECT_DATABASE_URL" -f rollback.sql
--    Go nhieu migration thi chay rollback theo thu tu NGUOC thoi gian (moi nhat
--    truoc, cu nhat sau) — khong nhay coc. Rieng migration nay: phai chay
--    rollback cua 20260928160000_uniform_stocktake_lines TRUOC.
--    Chay xong thi xoa dong tuong ung trong bang _prisma_migrations:
--      DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20260928140000_uniform_stock_documents';
--    Va phai go luon thay doi tuong ung trong schema.prisma + code, neu khong
--    lan `prisma migrate` sau se tao lai hoac bao drift.
--
-- Go: khoa ngoai, index va 3 bang uniform_stock_document_lines,
-- uniform_stock_documents, uniform_suppliers.
--
-- 🔴 MAT DU LIEU, khong khoi phuc duoc: toan bo nha cung cap, phieu kho (nhap /
--    tra NCC / nhan lai / kiem ke) va dong phieu. Sao luu truoc khi chay.
--
-- Cac giao dich kho da ghi so tu phieu (uniform_stock_transactions voi
-- refType = 'STOCK_DOC') KHONG bi xoa boi file nay — ton kho van tinh ca chung,
-- chi mat phieu goc (refId tro vao phieu khong con). Muon go ca phan ton kho do
-- thi xu ly rieng sau khi doi chieu:
--      DELETE FROM "uniform_stock_transactions" WHERE "refType" = 'STOCK_DOC';

BEGIN;

-- DropForeignKey
ALTER TABLE IF EXISTS "uniform_stock_document_lines" DROP CONSTRAINT IF EXISTS "uniform_stock_document_lines_sizeId_fkey";
ALTER TABLE IF EXISTS "uniform_stock_document_lines" DROP CONSTRAINT IF EXISTS "uniform_stock_document_lines_itemId_fkey";
ALTER TABLE IF EXISTS "uniform_stock_document_lines" DROP CONSTRAINT IF EXISTS "uniform_stock_document_lines_documentId_fkey";
ALTER TABLE IF EXISTS "uniform_stock_documents" DROP CONSTRAINT IF EXISTS "uniform_stock_documents_supplierId_fkey";

-- DropIndex
DROP INDEX IF EXISTS "uniform_stock_document_lines_documentId_idx";

-- DropTable
DROP TABLE IF EXISTS "uniform_stock_document_lines";

-- DropIndex
DROP INDEX IF EXISTS "uniform_stock_documents_docType_docDate_idx";
DROP INDEX IF EXISTS "uniform_stock_documents_code_key";

-- DropTable
DROP TABLE IF EXISTS "uniform_stock_documents";

-- DropIndex
DROP INDEX IF EXISTS "uniform_suppliers_name_key";

-- DropTable
DROP TABLE IF EXISTS "uniform_suppliers";

COMMIT;
