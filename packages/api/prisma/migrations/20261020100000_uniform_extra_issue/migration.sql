-- Cấp phát sinh HC nhập thẳng: Sự kiện / Cấp thêm — trừ kho ngay, không tính định mức (Thy 20/10/2026)
CREATE TABLE "uniform_extra_issues" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "eventName" TEXT,
    "fiscalYear" INTEGER NOT NULL,
    "requestDate" TIMESTAMP(3) NOT NULL,
    "requesterName" TEXT NOT NULL,
    "place" TEXT NOT NULL,
    "employeeKey" TEXT,
    "employeeName" TEXT,
    "employeeCode" TEXT,
    "issuedAt" TIMESTAMP(3) NOT NULL,
    "reason" TEXT NOT NULL,
    "requestId" TEXT,
    "createdById" TEXT NOT NULL,
    "cancelledAt" TIMESTAMP(3),
    "cancelledById" TEXT,
    "cancelReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "uniform_extra_issues_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "uniform_extra_issue_lines" (
    "id" TEXT NOT NULL,
    "extraIssueId" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "sizeId" TEXT,
    "quantity" INTEGER NOT NULL,
    "stockTransactionId" TEXT,
    CONSTRAINT "uniform_extra_issue_lines_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "uniform_extra_issues_code_key" ON "uniform_extra_issues"("code");
CREATE UNIQUE INDEX "uniform_extra_issues_requestId_key" ON "uniform_extra_issues"("requestId");
CREATE INDEX "uniform_extra_issues_fiscalYear_issuedAt_idx" ON "uniform_extra_issues"("fiscalYear", "issuedAt");
CREATE INDEX "uniform_extra_issues_employeeKey_idx" ON "uniform_extra_issues"("employeeKey");
CREATE UNIQUE INDEX "uniform_extra_issue_lines_stockTransactionId_key" ON "uniform_extra_issue_lines"("stockTransactionId");
CREATE INDEX "uniform_extra_issue_lines_extraIssueId_idx" ON "uniform_extra_issue_lines"("extraIssueId");

ALTER TABLE "uniform_extra_issues" ADD CONSTRAINT "uniform_extra_issues_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "Request"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "uniform_extra_issue_lines" ADD CONSTRAINT "uniform_extra_issue_lines_extraIssueId_fkey" FOREIGN KEY ("extraIssueId") REFERENCES "uniform_extra_issues"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "uniform_extra_issue_lines" ADD CONSTRAINT "uniform_extra_issue_lines_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "uniform_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "uniform_extra_issue_lines" ADD CONSTRAINT "uniform_extra_issue_lines_sizeId_fkey" FOREIGN KEY ("sizeId") REFERENCES "uniform_sizes"("id") ON DELETE SET NULL ON UPDATE CASCADE;
