-- AlterTable
ALTER TABLE "business_trip_requests" ADD COLUMN "adminAttachments" JSONB DEFAULT '[]',
ADD COLUMN "adminUploadedAt" TIMESTAMP(3);
