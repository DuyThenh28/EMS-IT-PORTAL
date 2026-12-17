-- Cấp đặc biệt từ tồn kế hoạch đồng phục (Thy 23/11/2026)
ALTER TABLE "uniform_campaign_files" ADD COLUMN "specialId" TEXT;
CREATE INDEX "uniform_campaign_files_specialId_idx" ON "uniform_campaign_files"("specialId");

CREATE TABLE "uniform_campaign_specials" (
    "id" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "delivery" TEXT NOT NULL DEFAULT 'SITE',
    "employeeKey" TEXT,
    "employeeCode" TEXT,
    "employeeName" TEXT NOT NULL,
    "employeeDept" TEXT,
    "itemId" TEXT NOT NULL,
    "form" TEXT NOT NULL DEFAULT '',
    "size" TEXT NOT NULL DEFAULT '',
    "qty" INTEGER NOT NULL DEFAULT 1,
    "reason" TEXT NOT NULL,
    "unitId" TEXT,
    "unitName" TEXT,
    "secretaryUserId" TEXT,
    "secretaryName" TEXT,
    "secretaryEmail" TEXT,
    "requestedById" TEXT NOT NULL,
    "requestedByName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedAt" TIMESTAMP(3),
    "decidedById" TEXT,
    "decidedByName" TEXT,
    "decisionNote" TEXT,
    "requestedSize" TEXT,
    "docId" TEXT,
    "docCode" TEXT,
    "receivedAt" TIMESTAMP(3),
    "receivedById" TEXT,
    "receivedByName" TEXT,
    CONSTRAINT "uniform_campaign_specials_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "uniform_campaign_specials_code_key" ON "uniform_campaign_specials"("code");
CREATE INDEX "uniform_campaign_specials_campaignId_status_idx" ON "uniform_campaign_specials"("campaignId", "status");
CREATE INDEX "uniform_campaign_specials_secretaryUserId_status_idx" ON "uniform_campaign_specials"("secretaryUserId", "status");
ALTER TABLE "uniform_campaign_specials" ADD CONSTRAINT "uniform_campaign_specials_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "uniform_campaigns"("id") ON DELETE CASCADE ON UPDATE CASCADE;
