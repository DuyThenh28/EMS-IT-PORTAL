-- ROLLBACK cho 20260922130000_uniform_unaccent_search
--
-- ⚠️ Prisma KHONG tu chay file nay. Chay tay, va CHI dung khi can go DUNG
--    migration nay:
--      psql "$DIRECT_DATABASE_URL" -f rollback.sql
--    Go nhieu migration thi chay rollback theo thu tu NGUOC thoi gian (moi nhat
--    truoc, cu nhat sau) — khong nhay coc.
--    Chay xong thi xoa dong tuong ung trong bang _prisma_migrations:
--      DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20260922130000_uniform_unaccent_search';
--    Va phai go luon thay doi tuong ung trong code, neu khong tinh nang tim
--    kiem se loi.
--
-- Migration nay chi chay `CREATE EXTENSION IF NOT EXISTS unaccent;`.
--
-- ⚠️ KHONG tu dong DROP EXTENSION:
--    - Vi dung IF NOT EXISTS, khong biet extension da co san truoc migration nay
--      hay chua (DBA cai san, hoac module khac dung) — drop co the pha thu khong
--      phai cua migration nay tao ra.
--    - Code hien tai (src/services/uniform-employee.service.ts, searchEmployees)
--      goi unaccent() — drop extension ma chua go code thi tim nhan vien loi 500.
--    - Neu co view/index/function nao phu thuoc unaccent, DROP se that bai
--      (hoac xoa lan day chuyen neu dung CASCADE).
--    Chi bo comment lenh DROP ben duoi khi DA CHAC: extension do chinh migration
--    nay tao, va khong con cho nao dung unaccent(). KHONG dung CASCADE.

BEGIN;

-- DropExtension
-- DROP EXTENSION IF EXISTS unaccent;

COMMIT;
