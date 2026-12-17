-- CreateExtension
CREATE EXTENSION IF NOT EXISTS btree_gist;

-- CreateTable booking_requests if not exists
CREATE TABLE IF NOT EXISTS "booking_requests" (
    "id" TEXT NOT NULL,
    "roomId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "detail" TEXT,
    "attendeesNumber" INTEGER,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "startDate" TIMESTAMPTZ(3) NOT NULL,
    "endDate" TIMESTAMPTZ(3) NOT NULL,
    "msTeamsMeeting" TEXT,
    "cc" JSONB,
    "attendees" JSONB,
    "external" TEXT,
    "teabreakBudget" TEXT,
    "requesterId" TEXT NOT NULL,
    "departmentId" TEXT,
    "bookingId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "booking_requests_pkey" PRIMARY KEY ("id")
);

-- Unique and Indexes for booking_requests
CREATE UNIQUE INDEX IF NOT EXISTS "booking_requests_bookingId_key" ON "booking_requests"("bookingId");
CREATE INDEX IF NOT EXISTS "booking_requests_requesterId_idx" ON "booking_requests"("requesterId");
CREATE INDEX IF NOT EXISTS "booking_requests_roomId_startDate_idx" ON "booking_requests"("roomId", "startDate");

-- Foreign keys for booking_requests
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'booking_requests_roomId_fkey'
    ) THEN
        ALTER TABLE "booking_requests" ADD CONSTRAINT "booking_requests_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "rooms"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'booking_requests_requesterId_fkey'
    ) THEN
        ALTER TABLE "booking_requests" ADD CONSTRAINT "booking_requests_requesterId_fkey" FOREIGN KEY ("requesterId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'booking_requests_departmentId_fkey'
    ) THEN
        ALTER TABLE "booking_requests" ADD CONSTRAINT "booking_requests_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "departments"("id") ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'booking_requests_bookingId_fkey'
    ) THEN
        ALTER TABLE "booking_requests" ADD CONSTRAINT "booking_requests_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "bookings"("id") ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
END $$;

-- Add exclusion constraint on bookings to prevent double-booking
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'bookings_no_overlap'
    ) THEN
        ALTER TABLE "bookings"
        ADD CONSTRAINT "bookings_no_overlap"
        EXCLUDE USING gist (
            "roomId" WITH =,
            tstzrange("startTime", "endTime") WITH &&
        )
        WHERE (status IN ('PENDING', 'APPROVED'));
    END IF;
END $$;
