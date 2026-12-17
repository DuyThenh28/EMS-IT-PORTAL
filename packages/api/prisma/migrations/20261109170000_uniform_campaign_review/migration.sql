-- Chiến dịch đồng phục: rà soát danh sách trước khi gửi hàng — nghỉ việc / chuyển đơn vị theo Workday (Thy 09/11/2026)

ALTER TABLE "uniform_campaign_units" ADD COLUMN "reviewStatus" TEXT,
ADD COLUMN "reviewedAt" TIMESTAMP(3),
ADD COLUMN "reviewedByName" TEXT;

ALTER TABLE "uniform_campaign_entries" ADD COLUMN "reviewFlag" TEXT,
ADD COLUMN "reviewNote" TEXT;

CREATE TABLE "uniform_campaign_reviews" (
    "id" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "round" INTEGER NOT NULL,
    "deadline" TIMESTAMP(3),
    "note" TEXT,
    "openedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "openedById" TEXT,
    "openedByName" TEXT,
    "openStats" JSONB,
    "closedAt" TIMESTAMP(3),
    "closedById" TEXT,
    "closedByName" TEXT,
    "closeStats" JSONB,
    CONSTRAINT "uniform_campaign_reviews_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "uniform_campaign_reviews_campaignId_round_key" ON "uniform_campaign_reviews"("campaignId", "round");

ALTER TABLE "uniform_campaign_reviews" ADD CONSTRAINT "uniform_campaign_reviews_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "uniform_campaigns"("id") ON DELETE CASCADE ON UPDATE CASCADE;
