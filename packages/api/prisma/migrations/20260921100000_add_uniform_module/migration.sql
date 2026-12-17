-- Module quan ly dong phuc (uniform) — 21/09/2026
-- Nghiep vu : docs/uniform/00-uniform-business-spec.md
-- Quyet dinh: docs/uniform/08-hc-decisions.md
--
-- Chi THEM bang moi. Hai thay doi duy nhat cham vao bang co san la quan he
-- nguoc cua Prisma (User.uniformRoles/uniformScopes va Request.uniformRequest),
-- ca hai deu la quan he ao — khong sinh cot, khong sinh index tren bang cu.
--
-- Chay nguoc: xem rollback.sql cung thu muc (Prisma khong ho tro down migration,
-- file do chay tay bang psql khi can).

-- CreateTable
CREATE TABLE "uniform_items" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "hasSize" BOOLEAN NOT NULL DEFAULT true,
    "unit" TEXT NOT NULL DEFAULT 'cai',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "uniform_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "uniform_sizes" (
    "id" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "measurementNote" TEXT,

    CONSTRAINT "uniform_sizes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "uniform_policies" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "effectiveFrom" TIMESTAMP(3) NOT NULL,
    "effectiveTo" TIMESTAMP(3),
    "sourceDoc" TEXT,
    "confirmedById" TEXT,
    "confirmedAt" TIMESTAMP(3),
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "uniform_policies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "uniform_policy_groups" (
    "id" TEXT NOT NULL,
    "policyId" TEXT NOT NULL,
    "khoi" TEXT NOT NULL,
    "gender" TEXT NOT NULL,
    "employmentGroup" TEXT NOT NULL,
    "legalEntity" TEXT NOT NULL DEFAULT '*',
    "seniorityTier" TEXT NOT NULL DEFAULT '*',
    "mode" TEXT NOT NULL DEFAULT 'FIXED_PER_ITEM',
    "maxTotal" INTEGER,
    "sourceNote" TEXT,

    CONSTRAINT "uniform_policy_groups_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "uniform_policy_lines" (
    "id" TEXT NOT NULL,
    "groupId" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "maxPerItem" INTEGER,

    CONSTRAINT "uniform_policy_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "uniform_combos" (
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
CREATE TABLE "uniform_combo_lines" (
    "id" TEXT NOT NULL,
    "comboId" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,

    CONSTRAINT "uniform_combo_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "uniform_entitlement_adjustments" (
    "id" TEXT NOT NULL,
    "employeeKey" TEXT NOT NULL,
    "fiscalYear" INTEGER NOT NULL,
    "itemId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "approvedById" TEXT NOT NULL,
    "approvedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "uniform_entitlement_adjustments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "uniform_external_employees" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "fullName" TEXT NOT NULL,
    "email" TEXT,
    "gender" TEXT,
    "khoi" TEXT NOT NULL DEFAULT 'MAT_BAO',
    "orgName" TEXT,
    "hireDate" TIMESTAMP(3),
    "endDate" TIMESTAMP(3),
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "note" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "uniform_external_employees_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "uniform_employee_aliases" (
    "id" TEXT NOT NULL,
    "employeeKey" TEXT NOT NULL,
    "aliasCode" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "matchMethod" TEXT,
    "verifiedById" TEXT,
    "verifiedAt" TIMESTAMP(3),
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "uniform_employee_aliases_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employee_uniform_sizes" (
    "id" TEXT NOT NULL,
    "employeeKey" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "sizeId" TEXT NOT NULL,
    "updatedById" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "employee_uniform_sizes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "uniform_role_assignments" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "grantedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "uniform_role_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "uniform_secretary_scopes" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "scopeType" TEXT NOT NULL,
    "scopeValue" TEXT NOT NULL,
    "grantedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "uniform_secretary_scopes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "uniform_requests" (
    "id" TEXT NOT NULL,
    "requestId" TEXT,
    "code" TEXT NOT NULL,
    "fiscalYear" INTEGER NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'PORTAL',
    "createdById" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "submittedAt" TIMESTAMP(3),
    "closedAt" TIMESTAMP(3),
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "uniform_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "uniform_request_lines" (
    "id" TEXT NOT NULL,
    "uniformRequestId" TEXT NOT NULL,
    "employeeKey" TEXT NOT NULL,
    "employeeName" TEXT NOT NULL,
    "employeeCode" TEXT,
    "employeeEmail" TEXT,
    "khoi" TEXT NOT NULL,
    "gender" TEXT,
    "employmentGroup" TEXT,
    "itemId" TEXT NOT NULL,
    "sizeId" TEXT,
    "qtyRequested" INTEGER NOT NULL,
    "qtyApproved" INTEGER NOT NULL DEFAULT 0,
    "qtyIssued" INTEGER NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "rejectReason" TEXT,
    "isExtraRequest" BOOLEAN NOT NULL DEFAULT false,
    "extraReason" TEXT,
    "adjustmentId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "uniform_request_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "uniform_issues" (
    "id" TEXT NOT NULL,
    "requestLineId" TEXT NOT NULL,
    "batchNo" INTEGER NOT NULL,
    "quantity" INTEGER NOT NULL,
    "issuedById" TEXT NOT NULL,
    "issuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "stockTransactionId" TEXT,
    "note" TEXT,

    CONSTRAINT "uniform_issues_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "uniform_receipts" (
    "id" TEXT NOT NULL,
    "uniformRequestId" TEXT NOT NULL,
    "confirmedById" TEXT NOT NULL,
    "confirmedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "note" TEXT,

    CONSTRAINT "uniform_receipts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "uniform_status_history" (
    "id" TEXT NOT NULL,
    "uniformRequestId" TEXT NOT NULL,
    "lineId" TEXT,
    "fromStatus" TEXT,
    "toStatus" TEXT NOT NULL,
    "actorId" TEXT,
    "reason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "uniform_status_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "uniform_stock_transactions" (
    "id" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "sizeId" TEXT,
    "trxType" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "refType" TEXT,
    "refId" TEXT,
    "trxDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdById" TEXT NOT NULL,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "uniform_stock_transactions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "uniform_items_code_key" ON "uniform_items"("code");

-- CreateIndex
CREATE INDEX "uniform_items_isActive_sortOrder_idx" ON "uniform_items"("isActive", "sortOrder");

-- CreateIndex
CREATE INDEX "uniform_sizes_itemId_sortOrder_idx" ON "uniform_sizes"("itemId", "sortOrder");

-- CreateIndex
CREATE UNIQUE INDEX "uniform_sizes_itemId_code_key" ON "uniform_sizes"("itemId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "uniform_policies_code_key" ON "uniform_policies"("code");

-- CreateIndex
CREATE INDEX "uniform_policies_status_effectiveFrom_effectiveTo_idx" ON "uniform_policies"("status", "effectiveFrom", "effectiveTo");

-- CreateIndex
CREATE INDEX "uniform_policy_groups_policyId_khoi_gender_idx" ON "uniform_policy_groups"("policyId", "khoi", "gender");

-- CreateIndex
CREATE UNIQUE INDEX "uniform_policy_groups_policyId_khoi_gender_employmentGroup__key" ON "uniform_policy_groups"("policyId", "khoi", "gender", "employmentGroup", "legalEntity", "seniorityTier");

-- CreateIndex
CREATE UNIQUE INDEX "uniform_policy_lines_groupId_itemId_key" ON "uniform_policy_lines"("groupId", "itemId");

-- CreateIndex
CREATE UNIQUE INDEX "uniform_combos_code_key" ON "uniform_combos"("code");

-- CreateIndex
CREATE INDEX "uniform_combos_isActive_khoi_idx" ON "uniform_combos"("isActive", "khoi");

-- CreateIndex
CREATE UNIQUE INDEX "uniform_combo_lines_comboId_itemId_key" ON "uniform_combo_lines"("comboId", "itemId");

-- CreateIndex
CREATE INDEX "uniform_entitlement_adjustments_employeeKey_fiscalYear_idx" ON "uniform_entitlement_adjustments"("employeeKey", "fiscalYear");

-- CreateIndex
CREATE UNIQUE INDEX "uniform_external_employees_code_key" ON "uniform_external_employees"("code");

-- CreateIndex
CREATE INDEX "uniform_external_employees_isActive_fullName_idx" ON "uniform_external_employees"("isActive", "fullName");

-- CreateIndex
CREATE UNIQUE INDEX "uniform_employee_aliases_aliasCode_key" ON "uniform_employee_aliases"("aliasCode");

-- CreateIndex
CREATE INDEX "uniform_employee_aliases_employeeKey_idx" ON "uniform_employee_aliases"("employeeKey");

-- CreateIndex
CREATE UNIQUE INDEX "employee_uniform_sizes_employeeKey_itemId_key" ON "employee_uniform_sizes"("employeeKey", "itemId");

-- CreateIndex
CREATE INDEX "uniform_role_assignments_role_idx" ON "uniform_role_assignments"("role");

-- CreateIndex
CREATE UNIQUE INDEX "uniform_role_assignments_userId_role_key" ON "uniform_role_assignments"("userId", "role");

-- CreateIndex
CREATE INDEX "uniform_secretary_scopes_userId_idx" ON "uniform_secretary_scopes"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "uniform_secretary_scopes_userId_scopeType_scopeValue_key" ON "uniform_secretary_scopes"("userId", "scopeType", "scopeValue");

-- CreateIndex
CREATE UNIQUE INDEX "uniform_requests_requestId_key" ON "uniform_requests"("requestId");

-- CreateIndex
CREATE UNIQUE INDEX "uniform_requests_code_key" ON "uniform_requests"("code");

-- CreateIndex
CREATE INDEX "uniform_requests_status_fiscalYear_createdAt_idx" ON "uniform_requests"("status", "fiscalYear", "createdAt");

-- CreateIndex
CREATE INDEX "uniform_requests_createdById_status_idx" ON "uniform_requests"("createdById", "status");

-- CreateIndex
CREATE UNIQUE INDEX "uniform_request_lines_adjustmentId_key" ON "uniform_request_lines"("adjustmentId");

-- CreateIndex
CREATE INDEX "uniform_request_lines_uniformRequestId_status_idx" ON "uniform_request_lines"("uniformRequestId", "status");

-- CreateIndex
CREATE INDEX "uniform_request_lines_employeeKey_itemId_idx" ON "uniform_request_lines"("employeeKey", "itemId");

-- CreateIndex
CREATE INDEX "uniform_request_lines_employeeKey_status_idx" ON "uniform_request_lines"("employeeKey", "status");

-- CreateIndex
CREATE UNIQUE INDEX "uniform_issues_stockTransactionId_key" ON "uniform_issues"("stockTransactionId");

-- CreateIndex
CREATE INDEX "uniform_issues_issuedAt_idx" ON "uniform_issues"("issuedAt");

-- CreateIndex
CREATE UNIQUE INDEX "uniform_issues_requestLineId_batchNo_key" ON "uniform_issues"("requestLineId", "batchNo");

-- CreateIndex
CREATE INDEX "uniform_receipts_uniformRequestId_idx" ON "uniform_receipts"("uniformRequestId");

-- CreateIndex
CREATE INDEX "uniform_status_history_uniformRequestId_createdAt_idx" ON "uniform_status_history"("uniformRequestId", "createdAt");

-- CreateIndex
CREATE INDEX "uniform_stock_transactions_itemId_sizeId_trxDate_idx" ON "uniform_stock_transactions"("itemId", "sizeId", "trxDate");

-- CreateIndex
CREATE INDEX "uniform_stock_transactions_trxType_trxDate_idx" ON "uniform_stock_transactions"("trxType", "trxDate");

-- AddForeignKey
ALTER TABLE "uniform_sizes" ADD CONSTRAINT "uniform_sizes_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "uniform_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "uniform_policy_groups" ADD CONSTRAINT "uniform_policy_groups_policyId_fkey" FOREIGN KEY ("policyId") REFERENCES "uniform_policies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "uniform_policy_lines" ADD CONSTRAINT "uniform_policy_lines_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "uniform_policy_groups"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "uniform_policy_lines" ADD CONSTRAINT "uniform_policy_lines_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "uniform_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "uniform_combo_lines" ADD CONSTRAINT "uniform_combo_lines_comboId_fkey" FOREIGN KEY ("comboId") REFERENCES "uniform_combos"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "uniform_combo_lines" ADD CONSTRAINT "uniform_combo_lines_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "uniform_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "uniform_entitlement_adjustments" ADD CONSTRAINT "uniform_entitlement_adjustments_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "uniform_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_uniform_sizes" ADD CONSTRAINT "employee_uniform_sizes_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "uniform_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_uniform_sizes" ADD CONSTRAINT "employee_uniform_sizes_sizeId_fkey" FOREIGN KEY ("sizeId") REFERENCES "uniform_sizes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "uniform_role_assignments" ADD CONSTRAINT "uniform_role_assignments_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "uniform_secretary_scopes" ADD CONSTRAINT "uniform_secretary_scopes_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "uniform_requests" ADD CONSTRAINT "uniform_requests_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "Request"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "uniform_request_lines" ADD CONSTRAINT "uniform_request_lines_uniformRequestId_fkey" FOREIGN KEY ("uniformRequestId") REFERENCES "uniform_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "uniform_request_lines" ADD CONSTRAINT "uniform_request_lines_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "uniform_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "uniform_request_lines" ADD CONSTRAINT "uniform_request_lines_sizeId_fkey" FOREIGN KEY ("sizeId") REFERENCES "uniform_sizes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "uniform_request_lines" ADD CONSTRAINT "uniform_request_lines_adjustmentId_fkey" FOREIGN KEY ("adjustmentId") REFERENCES "uniform_entitlement_adjustments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "uniform_issues" ADD CONSTRAINT "uniform_issues_requestLineId_fkey" FOREIGN KEY ("requestLineId") REFERENCES "uniform_request_lines"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "uniform_issues" ADD CONSTRAINT "uniform_issues_stockTransactionId_fkey" FOREIGN KEY ("stockTransactionId") REFERENCES "uniform_stock_transactions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "uniform_receipts" ADD CONSTRAINT "uniform_receipts_uniformRequestId_fkey" FOREIGN KEY ("uniformRequestId") REFERENCES "uniform_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "uniform_status_history" ADD CONSTRAINT "uniform_status_history_uniformRequestId_fkey" FOREIGN KEY ("uniformRequestId") REFERENCES "uniform_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "uniform_stock_transactions" ADD CONSTRAINT "uniform_stock_transactions_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "uniform_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "uniform_stock_transactions" ADD CONSTRAINT "uniform_stock_transactions_sizeId_fkey" FOREIGN KEY ("sizeId") REFERENCES "uniform_sizes"("id") ON DELETE SET NULL ON UPDATE CASCADE;
