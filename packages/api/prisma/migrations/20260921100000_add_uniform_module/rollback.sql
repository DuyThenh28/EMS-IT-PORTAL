-- ROLLBACK cho 20260921100000_add_uniform_module
--
-- ⚠️ Prisma KHONG tu chay file nay. Chay tay khi can go module:
--      psql "$DIRECT_DATABASE_URL" -f rollback.sql
--    roi xoa dong tuong ung trong bang _prisma_migrations.
--
-- 🔴 XOA TOAN BO DU LIEU dong phuc: chinh sach, dinh muc, yeu cau, lich su cap
--    phat va so kho. Sao luu truoc khi chay.
--
-- Cac ban ghi Request "vo" (category = 'UNIFORM') KHONG bi xoa boi file nay —
-- uniform_requests.requestId dung ON DELETE SET NULL nen ticket vo con lai.
-- Muon don sach thi xoa rieng:
--      DELETE FROM "Request" WHERE category = 'UNIFORM';

-- DropForeignKey
ALTER TABLE "uniform_sizes" DROP CONSTRAINT "uniform_sizes_itemId_fkey";

-- DropForeignKey
ALTER TABLE "uniform_policy_groups" DROP CONSTRAINT "uniform_policy_groups_policyId_fkey";

-- DropForeignKey
ALTER TABLE "uniform_policy_lines" DROP CONSTRAINT "uniform_policy_lines_groupId_fkey";

-- DropForeignKey
ALTER TABLE "uniform_policy_lines" DROP CONSTRAINT "uniform_policy_lines_itemId_fkey";

-- DropForeignKey
ALTER TABLE "uniform_combo_lines" DROP CONSTRAINT "uniform_combo_lines_comboId_fkey";

-- DropForeignKey
ALTER TABLE "uniform_combo_lines" DROP CONSTRAINT "uniform_combo_lines_itemId_fkey";

-- DropForeignKey
ALTER TABLE "uniform_entitlement_adjustments" DROP CONSTRAINT "uniform_entitlement_adjustments_itemId_fkey";

-- DropForeignKey
ALTER TABLE "employee_uniform_sizes" DROP CONSTRAINT "employee_uniform_sizes_itemId_fkey";

-- DropForeignKey
ALTER TABLE "employee_uniform_sizes" DROP CONSTRAINT "employee_uniform_sizes_sizeId_fkey";

-- DropForeignKey
ALTER TABLE "uniform_role_assignments" DROP CONSTRAINT "uniform_role_assignments_userId_fkey";

-- DropForeignKey
ALTER TABLE "uniform_secretary_scopes" DROP CONSTRAINT "uniform_secretary_scopes_userId_fkey";

-- DropForeignKey
ALTER TABLE "uniform_requests" DROP CONSTRAINT "uniform_requests_requestId_fkey";

-- DropForeignKey
ALTER TABLE "uniform_request_lines" DROP CONSTRAINT "uniform_request_lines_uniformRequestId_fkey";

-- DropForeignKey
ALTER TABLE "uniform_request_lines" DROP CONSTRAINT "uniform_request_lines_itemId_fkey";

-- DropForeignKey
ALTER TABLE "uniform_request_lines" DROP CONSTRAINT "uniform_request_lines_sizeId_fkey";

-- DropForeignKey
ALTER TABLE "uniform_request_lines" DROP CONSTRAINT "uniform_request_lines_adjustmentId_fkey";

-- DropForeignKey
ALTER TABLE "uniform_issues" DROP CONSTRAINT "uniform_issues_requestLineId_fkey";

-- DropForeignKey
ALTER TABLE "uniform_issues" DROP CONSTRAINT "uniform_issues_stockTransactionId_fkey";

-- DropForeignKey
ALTER TABLE "uniform_receipts" DROP CONSTRAINT "uniform_receipts_uniformRequestId_fkey";

-- DropForeignKey
ALTER TABLE "uniform_status_history" DROP CONSTRAINT "uniform_status_history_uniformRequestId_fkey";

-- DropForeignKey
ALTER TABLE "uniform_stock_transactions" DROP CONSTRAINT "uniform_stock_transactions_itemId_fkey";

-- DropForeignKey
ALTER TABLE "uniform_stock_transactions" DROP CONSTRAINT "uniform_stock_transactions_sizeId_fkey";

-- DropTable
DROP TABLE "uniform_items";

-- DropTable
DROP TABLE "uniform_sizes";

-- DropTable
DROP TABLE "uniform_policies";

-- DropTable
DROP TABLE "uniform_policy_groups";

-- DropTable
DROP TABLE "uniform_policy_lines";

-- DropTable
DROP TABLE "uniform_combos";

-- DropTable
DROP TABLE "uniform_combo_lines";

-- DropTable
DROP TABLE "uniform_entitlement_adjustments";

-- DropTable
DROP TABLE "uniform_external_employees";

-- DropTable
DROP TABLE "uniform_employee_aliases";

-- DropTable
DROP TABLE "employee_uniform_sizes";

-- DropTable
DROP TABLE "uniform_role_assignments";

-- DropTable
DROP TABLE "uniform_secretary_scopes";

-- DropTable
DROP TABLE "uniform_requests";

-- DropTable
DROP TABLE "uniform_request_lines";

-- DropTable
DROP TABLE "uniform_issues";

-- DropTable
DROP TABLE "uniform_receipts";

-- DropTable
DROP TABLE "uniform_status_history";

-- DropTable
DROP TABLE "uniform_stock_transactions";

