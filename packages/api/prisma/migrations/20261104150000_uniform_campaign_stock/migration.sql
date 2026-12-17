-- Chiến dịch đồng phục: gửi hàng + tồn chiến dịch — Thy 04/11/2026

ALTER TABLE "uniform_campaign_units" ADD COLUMN     "omCode" TEXT,
ADD COLUMN     "receivedAt" TIMESTAMP(3),
ADD COLUMN     "shipIssues" JSONB,
ADD COLUMN     "shipStatus" TEXT,
ADD COLUMN     "shippedAt" TIMESTAMP(3);

ALTER TABLE "uniform_campaigns" ADD COLUMN     "receivedAt" TIMESTAMP(3);

CREATE TABLE "uniform_campaign_docs" (
    "id" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "reason" TEXT,
    "status" TEXT NOT NULL DEFAULT 'DONE',
    "unitId" TEXT,
    "unitName" TEXT,
    "recipient" TEXT,
    "omCode" TEXT,
    "externalNo" TEXT,
    "note" TEXT,
    "createdById" TEXT,
    "createdByName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "doneAt" TIMESTAMP(3),
    "doneById" TEXT,
    "doneByName" TEXT,

    CONSTRAINT "uniform_campaign_docs_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "uniform_campaign_doc_lines" (
    "id" TEXT NOT NULL,
    "docId" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "form" TEXT NOT NULL,
    "size" TEXT NOT NULL,
    "qty" INTEGER NOT NULL,
    "pending" BOOLEAN NOT NULL DEFAULT false,
    "good" BOOLEAN NOT NULL DEFAULT true,
    "employeeKey" TEXT,
    "employeeName" TEXT,
    "reason" TEXT,

    CONSTRAINT "uniform_campaign_doc_lines_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "uniform_campaign_docs_code_key" ON "uniform_campaign_docs"("code");

CREATE INDEX "uniform_campaign_docs_campaignId_createdAt_idx" ON "uniform_campaign_docs"("campaignId", "createdAt");

CREATE INDEX "uniform_campaign_docs_unitId_idx" ON "uniform_campaign_docs"("unitId");

CREATE INDEX "uniform_campaign_doc_lines_docId_idx" ON "uniform_campaign_doc_lines"("docId");

ALTER TABLE "uniform_campaign_docs" ADD CONSTRAINT "uniform_campaign_docs_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "uniform_campaigns"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "uniform_campaign_doc_lines" ADD CONSTRAINT "uniform_campaign_doc_lines_docId_fkey" FOREIGN KEY ("docId") REFERENCES "uniform_campaign_docs"("id") ON DELETE CASCADE ON UPDATE CASCADE;
