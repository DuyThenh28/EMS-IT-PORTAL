-- Phase 12: Add CANCEL_REQUESTED & RESCHEDULE_REQUESTED to BtStatus enum and approval fields to business_trip_requests
ALTER TYPE "BtStatus" ADD VALUE IF NOT EXISTS 'CANCEL_REQUESTED';
ALTER TYPE "BtStatus" ADD VALUE IF NOT EXISTS 'RESCHEDULE_REQUESTED';

ALTER TABLE "business_trip_requests"
  ADD COLUMN IF NOT EXISTS "cancelReason" TEXT,
  ADD COLUMN IF NOT EXISTS "rescheduleReason" TEXT,
  ADD COLUMN IF NOT EXISTS "cancelRequestedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "rescheduleRequestedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "actionApprovedBy" TEXT,
  ADD COLUMN IF NOT EXISTS "actionApprovedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "previousStatus" TEXT;

