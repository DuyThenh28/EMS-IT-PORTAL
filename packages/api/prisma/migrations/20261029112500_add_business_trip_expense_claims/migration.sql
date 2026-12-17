-- CreateEnum
CREATE TYPE "BusinessTripExpenseStatus" AS ENUM ('DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'PAID');

-- CreateEnum
CREATE TYPE "BusinessTripExpenseCategory" AS ENUM ('FLIGHT', 'HOTEL', 'PUBLIC_HOUSE', 'TAXI', 'MEAL_ALLOWANCE', 'OTHER');

-- CreateTable
CREATE TABLE "business_trip_expense_claims" (
    "id" TEXT NOT NULL,
    "tripId" TEXT NOT NULL,
    "status" "BusinessTripExpenseStatus" NOT NULL DEFAULT 'DRAFT',
    "advanceAmount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "totalActualAmount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "netSettlementAmount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "currency" TEXT NOT NULL DEFAULT 'VND',
    "notes" TEXT,
    "rejectionReason" TEXT,
    "submittedById" TEXT,
    "submittedAt" TIMESTAMP(3),
    "reviewedById" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "paidAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "business_trip_expense_claims_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "business_trip_expense_items" (
    "id" TEXT NOT NULL,
    "claimId" TEXT NOT NULL,
    "category" "BusinessTripExpenseCategory" NOT NULL DEFAULT 'OTHER',
    "amount" DECIMAL(14,2) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'VND',
    "invoiceNumber" TEXT,
    "invoiceDate" TIMESTAMP(3),
    "attachmentUrl" TEXT,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "business_trip_expense_items_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "business_trip_expense_claims_tripId_idx" ON "business_trip_expense_claims"("tripId");

-- CreateIndex
CREATE INDEX "business_trip_expense_claims_status_idx" ON "business_trip_expense_claims"("status");

-- CreateIndex
CREATE INDEX "business_trip_expense_claims_submittedById_idx" ON "business_trip_expense_claims"("submittedById");

-- CreateIndex
CREATE INDEX "business_trip_expense_claims_reviewedById_idx" ON "business_trip_expense_claims"("reviewedById");

-- CreateIndex
CREATE INDEX "business_trip_expense_items_claimId_idx" ON "business_trip_expense_items"("claimId");

-- CreateIndex
CREATE INDEX "business_trip_expense_items_category_idx" ON "business_trip_expense_items"("category");

-- AddForeignKey
ALTER TABLE "business_trip_expense_claims" ADD CONSTRAINT "business_trip_expense_claims_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "business_trip_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "business_trip_expense_claims" ADD CONSTRAINT "business_trip_expense_claims_submittedById_fkey" FOREIGN KEY ("submittedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "business_trip_expense_claims" ADD CONSTRAINT "business_trip_expense_claims_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "business_trip_expense_items" ADD CONSTRAINT "business_trip_expense_items_claimId_fkey" FOREIGN KEY ("claimId") REFERENCES "business_trip_expense_claims"("id") ON DELETE CASCADE ON UPDATE CASCADE;

