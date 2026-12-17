-- Chiến dịch đồng phục (áo cấp 1 lần) — Thy 04/11/2026

CREATE TABLE "uniform_campaigns" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "note" TEXT,
    "deadline" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "includeSite" BOOLEAN NOT NULL DEFAULT true,
    "includeOffice" BOOLEAN NOT NULL DEFAULT true,
    "allowExternal" BOOLEAN NOT NULL DEFAULT false,
    "chartMode" TEXT NOT NULL DEFAULT 'ONE',
    "supplierName" TEXT,
    "poNumber" TEXT,
    "etaDate" TIMESTAMP(3),
    "orderedAt" TIMESTAMP(3),
    "openedAt" TIMESTAMP(3),
    "closedAt" TIMESTAMP(3),
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "uniform_campaigns_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "uniform_campaign_items" (
    "id" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "sizeKind" TEXT NOT NULL DEFAULT 'SPLIT',
    "sizesNam" TEXT[],
    "sizesNu" TEXT[],
    "sizesUni" TEXT[],
    "allowExtra" BOOLEAN NOT NULL DEFAULT false,
    "maxExtra" INTEGER NOT NULL DEFAULT 2,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "uniform_campaign_items_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "uniform_campaign_files" (
    "id" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "storedName" TEXT NOT NULL,
    "uploadedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "uniform_campaign_files_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "uniform_campaign_units" (
    "id" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "orgIds" TEXT[],
    "deptNames" TEXT[],
    "secretaryUserId" TEXT,
    "secretaryName" TEXT,
    "secretaryEmail" TEXT,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "deadline" TIMESTAMP(3),
    "sentAt" TIMESTAMP(3),
    "approvedAt" TIMESTAMP(3),
    "approvedById" TEXT,
    "returnedAt" TIMESTAMP(3),
    "returnReason" TEXT,
    "proxyById" TEXT,
    "lastRemindedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "uniform_campaign_units_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "uniform_campaign_entries" (
    "id" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "unitId" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "employeeKey" TEXT NOT NULL,
    "employeeCode" TEXT,
    "employeeName" TEXT NOT NULL,
    "gender" TEXT,
    "form" TEXT,
    "size" TEXT,
    "declined" TEXT,
    "extraQty" INTEGER,
    "extraReason" TEXT,
    "extraDecision" TEXT,
    "external" JSONB,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "uniform_campaign_entries_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "uniform_campaign_reserves" (
    "id" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "form" TEXT NOT NULL,
    "size" TEXT NOT NULL,
    "qty" INTEGER NOT NULL,

    CONSTRAINT "uniform_campaign_reserves_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "uniform_campaign_events" (
    "id" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "unitId" TEXT,
    "type" TEXT NOT NULL,
    "actorId" TEXT,
    "actorName" TEXT,
    "note" TEXT,
    "data" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "uniform_campaign_events_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "uniform_campaigns_code_key" ON "uniform_campaigns"("code");

CREATE INDEX "uniform_campaigns_status_createdAt_idx" ON "uniform_campaigns"("status", "createdAt");

CREATE INDEX "uniform_campaign_items_campaignId_sortOrder_idx" ON "uniform_campaign_items"("campaignId", "sortOrder");

CREATE UNIQUE INDEX "uniform_campaign_files_storedName_key" ON "uniform_campaign_files"("storedName");

CREATE INDEX "uniform_campaign_files_campaignId_kind_idx" ON "uniform_campaign_files"("campaignId", "kind");

CREATE INDEX "uniform_campaign_units_secretaryUserId_idx" ON "uniform_campaign_units"("secretaryUserId");

CREATE UNIQUE INDEX "uniform_campaign_units_campaignId_key_key" ON "uniform_campaign_units"("campaignId", "key");

CREATE INDEX "uniform_campaign_entries_unitId_idx" ON "uniform_campaign_entries"("unitId");

CREATE UNIQUE INDEX "uniform_campaign_entries_campaignId_employeeKey_itemId_key" ON "uniform_campaign_entries"("campaignId", "employeeKey", "itemId");

CREATE UNIQUE INDEX "uniform_campaign_reserves_campaignId_itemId_form_size_key" ON "uniform_campaign_reserves"("campaignId", "itemId", "form", "size");

CREATE INDEX "uniform_campaign_events_campaignId_createdAt_idx" ON "uniform_campaign_events"("campaignId", "createdAt");

ALTER TABLE "uniform_campaign_items" ADD CONSTRAINT "uniform_campaign_items_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "uniform_campaigns"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "uniform_campaign_files" ADD CONSTRAINT "uniform_campaign_files_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "uniform_campaigns"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "uniform_campaign_units" ADD CONSTRAINT "uniform_campaign_units_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "uniform_campaigns"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "uniform_campaign_entries" ADD CONSTRAINT "uniform_campaign_entries_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "uniform_campaigns"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "uniform_campaign_entries" ADD CONSTRAINT "uniform_campaign_entries_unitId_fkey" FOREIGN KEY ("unitId") REFERENCES "uniform_campaign_units"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "uniform_campaign_entries" ADD CONSTRAINT "uniform_campaign_entries_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "uniform_campaign_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "uniform_campaign_reserves" ADD CONSTRAINT "uniform_campaign_reserves_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "uniform_campaigns"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "uniform_campaign_events" ADD CONSTRAINT "uniform_campaign_events_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "uniform_campaigns"("id") ON DELETE CASCADE ON UPDATE CASCADE;
