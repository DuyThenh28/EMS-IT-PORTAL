-- CreateEnum
CREATE TYPE "BtStatus" AS ENUM ('DRAFT', 'WAITING_FOR_APPROVAL', 'REQUEST_UPDATE', 'WAITING_FOR_ADMINISTRATIVE', 'CONFIRMED', 'REJECTED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "BtRegion" AS ENUM ('NORTH', 'CENTRAL', 'SOUTHERN', 'ABROAD');

-- CreateEnum
CREATE TYPE "BtTransport" AS ENUM ('FLIGHTS');

-- CreateEnum
CREATE TYPE "BtTicketClass" AS ENUM ('ECONOMY', 'BUSINESS');

-- CreateEnum
CREATE TYPE "BtStayType" AS ENUM ('OFFICIAL_HOUSE', 'PUBLIC_HOUSE', 'HOTEL');

-- CreateEnum
CREATE TYPE "BtChangeType" AS ENUM ('UPDATE_SCHEDULE', 'CANCEL_TRIP');

-- CreateTable
CREATE TABLE "business_trip_requests" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "requestKey" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "purpose" TEXT,
    "departmentId" TEXT,
    "costCenterCode" TEXT,
    "departureRegion" "BtRegion" NOT NULL DEFAULT 'SOUTHERN',
    "administrativeRegion" "BtRegion" NOT NULL DEFAULT 'SOUTHERN',
    "status" "BtStatus" NOT NULL DEFAULT 'DRAFT',
    "currentStep" INTEGER NOT NULL DEFAULT 1,
    "totalSteps" INTEGER NOT NULL DEFAULT 2,
    "provisionalTicketSentAt" TIMESTAMP(3),
    "requesterId" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "estimatePlaneCost" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "estimateHotelCost" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "estimateOtherCost" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "totalEstimateCost" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "actualCost" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "hasCarBooking" BOOLEAN NOT NULL DEFAULT false,
    "carBookingNote" TEXT,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "business_trip_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "business_trip_participants" (
    "id" TEXT NOT NULL,
    "tripId" TEXT NOT NULL,
    "userId" TEXT,
    "employeeCode" TEXT,
    "fullName" TEXT NOT NULL,
    "dateOfBirth" TIMESTAMP(3),
    "businessEmail" TEXT NOT NULL,
    "phoneNumber" TEXT,
    "jobTitle" TEXT,
    "departmentName" TEXT,
    "employeeRank" TEXT,
    "costCenterCode" TEXT,
    "haveVisa" BOOLEAN NOT NULL DEFAULT false,
    "passportNumber" TEXT,
    "idCardNumber" TEXT,
    "lineManagerEmail" TEXT,
    "deptHeadEmail" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "business_trip_participants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "business_trip_itineraries" (
    "id" TEXT NOT NULL,
    "tripId" TEXT NOT NULL,
    "transport" "BtTransport" NOT NULL DEFAULT 'FLIGHTS',
    "ticketClass" "BtTicketClass" NOT NULL DEFAULT 'ECONOMY',
    "fromLocation" TEXT NOT NULL,
    "toLocation" TEXT NOT NULL,
    "departureTime" TIMESTAMP(3) NOT NULL,
    "isReturnTrip" BOOLEAN NOT NULL DEFAULT false,
    "passengerEmails" JSONB NOT NULL DEFAULT '[]',
    "provisionalFlightNumber" TEXT,
    "provisionalDepartureTime" TIMESTAMP(3),
    "provisionalNote" TEXT,
    "bookingCode" TEXT,
    "flightNumber" TEXT,
    "actualCost" DECIMAL(14,2),
    "adminNotes" TEXT,
    "ticketAttachmentUrl" TEXT,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "business_trip_itineraries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "business_trip_stays" (
    "id" TEXT NOT NULL,
    "tripId" TEXT NOT NULL,
    "stayType" "BtStayType" NOT NULL DEFAULT 'OFFICIAL_HOUSE',
    "location" TEXT NOT NULL,
    "checkInDate" TIMESTAMP(3) NOT NULL,
    "checkOutDate" TIMESTAMP(3) NOT NULL,
    "totalNights" INTEGER NOT NULL DEFAULT 1,
    "passengerEmails" JSONB NOT NULL DEFAULT '[]',
    "officialHouseBedId" TEXT,
    "hotelName" TEXT,
    "roomStandard" TEXT,
    "budgetPerNight" DECIMAL(14,2),
    "actualCost" DECIMAL(14,2),
    "adminNotes" TEXT,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "business_trip_stays_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "business_trip_car_requests" (
    "id" TEXT NOT NULL,
    "tripId" TEXT NOT NULL,
    "pickupPoint" TEXT NOT NULL,
    "dropoffPoint" TEXT NOT NULL,
    "startTime" TIMESTAMP(3) NOT NULL,
    "endTime" TIMESTAMP(3) NOT NULL,
    "numberOfPassengers" INTEGER NOT NULL DEFAULT 1,
    "isRoundTrip" BOOLEAN NOT NULL DEFAULT false,
    "isOvernight" BOOLEAN NOT NULL DEFAULT false,
    "carMethod" TEXT,
    "assignedCarNumber" TEXT,
    "driverName" TEXT,
    "driverPhone" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "adminNotes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "business_trip_car_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "business_trip_approval_logs" (
    "id" TEXT NOT NULL,
    "tripId" TEXT NOT NULL,
    "step" INTEGER NOT NULL,
    "stepName" TEXT NOT NULL,
    "actorId" TEXT,
    "actorEmail" TEXT NOT NULL,
    "actorName" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "comment" TEXT,
    "recordTime" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "business_trip_approval_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "business_trip_change_requests" (
    "id" TEXT NOT NULL,
    "tripId" TEXT NOT NULL,
    "classify" "BtChangeType" NOT NULL DEFAULT 'UPDATE_SCHEDULE',
    "reason" TEXT NOT NULL,
    "requestedById" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'WAITING_ADMIN',
    "adminNotes" TEXT,
    "additionalCost" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "jsonFlow" JSONB NOT NULL DEFAULT '[]',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "business_trip_change_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "official_houses" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "region" "BtRegion" NOT NULL DEFAULT 'CENTRAL',
    "address" TEXT NOT NULL,
    "location" TEXT NOT NULL,
    "totalArea" TEXT,
    "facilities" TEXT,
    "description" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "official_houses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "official_house_rooms" (
    "id" TEXT NOT NULL,
    "houseId" TEXT NOT NULL,
    "roomName" TEXT NOT NULL,
    "capacity" INTEGER NOT NULL DEFAULT 2,
    "isBookable" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "official_house_rooms_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "official_house_beds" (
    "id" TEXT NOT NULL,
    "roomId" TEXT NOT NULL,
    "bedName" TEXT NOT NULL,
    "isBookable" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "official_house_beds_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bt_budget_policies" (
    "id" TEXT NOT NULL,
    "employeeRank" TEXT NOT NULL,
    "maxBudgetPerNight" DECIMAL(14,2),
    "typeCost" TEXT NOT NULL DEFAULT 'Hotel',
    "currency" TEXT NOT NULL DEFAULT 'VND',
    "note" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "bt_budget_policies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bt_approval_exceptions" (
    "id" TEXT NOT NULL,
    "userEmail" TEXT NOT NULL,
    "userName" TEXT NOT NULL,
    "approverEmail" TEXT NOT NULL,
    "approverName" TEXT NOT NULL,
    "levelApproval" INTEGER NOT NULL DEFAULT 1,
    "note" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "bt_approval_exceptions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "business_trip_requests_code_key" ON "business_trip_requests"("code");

-- CreateIndex
CREATE UNIQUE INDEX "business_trip_requests_requestKey_key" ON "business_trip_requests"("requestKey");

-- CreateIndex
CREATE INDEX "business_trip_requests_status_idx" ON "business_trip_requests"("status");

-- CreateIndex
CREATE INDEX "business_trip_requests_requesterId_idx" ON "business_trip_requests"("requesterId");

-- CreateIndex
CREATE INDEX "business_trip_requests_createdById_idx" ON "business_trip_requests"("createdById");

-- CreateIndex
CREATE INDEX "business_trip_requests_departmentId_idx" ON "business_trip_requests"("departmentId");

-- CreateIndex
CREATE INDEX "business_trip_requests_departureRegion_idx" ON "business_trip_requests"("departureRegion");

-- CreateIndex
CREATE INDEX "business_trip_requests_createdAt_idx" ON "business_trip_requests"("createdAt");

-- CreateIndex
CREATE INDEX "business_trip_participants_tripId_idx" ON "business_trip_participants"("tripId");

-- CreateIndex
CREATE INDEX "business_trip_participants_businessEmail_idx" ON "business_trip_participants"("businessEmail");

-- CreateIndex
CREATE INDEX "business_trip_itineraries_tripId_idx" ON "business_trip_itineraries"("tripId");

-- CreateIndex
CREATE INDEX "business_trip_stays_tripId_idx" ON "business_trip_stays"("tripId");

-- CreateIndex
CREATE INDEX "business_trip_stays_officialHouseBedId_idx" ON "business_trip_stays"("officialHouseBedId");

-- CreateIndex
CREATE INDEX "business_trip_car_requests_tripId_idx" ON "business_trip_car_requests"("tripId");

-- CreateIndex
CREATE INDEX "business_trip_approval_logs_tripId_idx" ON "business_trip_approval_logs"("tripId");

-- CreateIndex
CREATE INDEX "business_trip_approval_logs_actorEmail_idx" ON "business_trip_approval_logs"("actorEmail");

-- CreateIndex
CREATE INDEX "business_trip_change_requests_tripId_idx" ON "business_trip_change_requests"("tripId");

-- CreateIndex
CREATE INDEX "official_house_rooms_houseId_idx" ON "official_house_rooms"("houseId");

-- CreateIndex
CREATE INDEX "official_house_beds_roomId_idx" ON "official_house_beds"("roomId");

-- CreateIndex
CREATE UNIQUE INDEX "bt_budget_policies_employeeRank_key" ON "bt_budget_policies"("employeeRank");

-- CreateIndex
CREATE UNIQUE INDEX "bt_approval_exceptions_userEmail_key" ON "bt_approval_exceptions"("userEmail");

-- AddForeignKey
ALTER TABLE "business_trip_requests" ADD CONSTRAINT "business_trip_requests_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "departments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "business_trip_requests" ADD CONSTRAINT "business_trip_requests_requesterId_fkey" FOREIGN KEY ("requesterId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "business_trip_requests" ADD CONSTRAINT "business_trip_requests_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "business_trip_participants" ADD CONSTRAINT "business_trip_participants_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "business_trip_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "business_trip_participants" ADD CONSTRAINT "business_trip_participants_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "business_trip_itineraries" ADD CONSTRAINT "business_trip_itineraries_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "business_trip_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "business_trip_stays" ADD CONSTRAINT "business_trip_stays_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "business_trip_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "business_trip_stays" ADD CONSTRAINT "business_trip_stays_officialHouseBedId_fkey" FOREIGN KEY ("officialHouseBedId") REFERENCES "official_house_beds"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "business_trip_car_requests" ADD CONSTRAINT "business_trip_car_requests_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "business_trip_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "business_trip_approval_logs" ADD CONSTRAINT "business_trip_approval_logs_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "business_trip_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "business_trip_approval_logs" ADD CONSTRAINT "business_trip_approval_logs_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "business_trip_change_requests" ADD CONSTRAINT "business_trip_change_requests_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "business_trip_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "business_trip_change_requests" ADD CONSTRAINT "business_trip_change_requests_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "official_house_rooms" ADD CONSTRAINT "official_house_rooms_houseId_fkey" FOREIGN KEY ("houseId") REFERENCES "official_houses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "official_house_beds" ADD CONSTRAINT "official_house_beds_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "official_house_rooms"("id") ON DELETE CASCADE ON UPDATE CASCADE;

