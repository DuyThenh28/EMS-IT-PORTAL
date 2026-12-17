-- Phase 13: Add Request Revision & Resubmit fields to business_trip_requests
ALTER TABLE "business_trip_requests"
  ADD COLUMN IF NOT EXISTS "revisionReason" TEXT,
  ADD COLUMN IF NOT EXISTS "previousSnapshot" JSONB,
  ADD COLUMN IF NOT EXISTS "isResubmitted" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "resubmittedAt" TIMESTAMP(3);
