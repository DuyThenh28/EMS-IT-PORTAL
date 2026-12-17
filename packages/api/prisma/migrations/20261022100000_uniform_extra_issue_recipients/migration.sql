-- Cấp sự kiện: nhiều đơn vị tổ chức + người nhận không bắt buộc, một hay nhiều người (Thy 22/10/2026)
ALTER TABLE "uniform_extra_issues" ADD COLUMN "places" TEXT[] DEFAULT ARRAY[]::TEXT[];

CREATE TABLE "uniform_extra_issue_recipients" (
    "id" TEXT NOT NULL,
    "extraIssueId" TEXT NOT NULL,
    "employeeKey" TEXT NOT NULL,
    "employeeName" TEXT NOT NULL,
    "employeeCode" TEXT,
    "employeeDepartment" TEXT,
    "items" JSONB NOT NULL DEFAULT '[]',
    CONSTRAINT "uniform_extra_issue_recipients_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "uniform_extra_issue_recipients_extraIssueId_employeeKey_key" ON "uniform_extra_issue_recipients"("extraIssueId", "employeeKey");
CREATE INDEX "uniform_extra_issue_recipients_employeeKey_idx" ON "uniform_extra_issue_recipients"("employeeKey");

ALTER TABLE "uniform_extra_issue_recipients" ADD CONSTRAINT "uniform_extra_issue_recipients_extraIssueId_fkey" FOREIGN KEY ("extraIssueId") REFERENCES "uniform_extra_issues"("id") ON DELETE CASCADE ON UPDATE CASCADE;
