-- Luồng duyệt VPP 2 cấp + Yêu cầu cập nhật + Hủy phiếu (idempotent)

-- AlterTable "stationery_requests"
ALTER TABLE "stationery_requests" ADD COLUMN IF NOT EXISTS "current_step" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "stationery_requests" ADD COLUMN IF NOT EXISTS "total_steps" INTEGER NOT NULL DEFAULT 2;
ALTER TABLE "stationery_requests" ADD COLUMN IF NOT EXISTS "submit_round" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "stationery_requests" ADD COLUMN IF NOT EXISTS "returned_at" TIMESTAMP(3);
ALTER TABLE "stationery_requests" ADD COLUMN IF NOT EXISTS "return_reason" TEXT;
ALTER TABLE "stationery_requests" ADD COLUMN IF NOT EXISTS "cancelled_at" TIMESTAMP(3);
ALTER TABLE "stationery_requests" ADD COLUMN IF NOT EXISTS "cancelled_by_id" TEXT;
ALTER TABLE "stationery_requests" ADD COLUMN IF NOT EXISTS "cancelled_by_name" TEXT;
ALTER TABLE "stationery_requests" ADD COLUMN IF NOT EXISTS "cancel_reason" TEXT;

-- CreateTable "stationery_approval_steps"
CREATE TABLE IF NOT EXISTS "stationery_approval_steps" (
    "id" TEXT NOT NULL,
    "request_id" TEXT NOT NULL,
    "round" INTEGER NOT NULL DEFAULT 1,
    "step_number" INTEGER NOT NULL,
    "step_name" TEXT NOT NULL,
    "approver_type" TEXT NOT NULL,
    "assigned_user_id" TEXT,
    "assigned_name" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "acted_by_id" TEXT,
    "acted_by_name" TEXT,
    "comment" TEXT,
    "acted_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "stationery_approval_steps_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "stationery_approval_steps_request_id_status_idx" ON "stationery_approval_steps"("request_id", "status");
CREATE INDEX IF NOT EXISTS "stationery_approval_steps_assigned_user_id_idx" ON "stationery_approval_steps"("assigned_user_id");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'stationery_approval_steps_request_id_fkey') THEN
    ALTER TABLE "stationery_approval_steps" ADD CONSTRAINT "stationery_approval_steps_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "stationery_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

-- Backfill: phiếu đang chờ duyệt (tạo trước luồng 2 cấp) nhận bước 1 PENDING nếu chưa có
INSERT INTO "stationery_approval_steps" ("id", "request_id", "round", "step_number", "step_name", "approver_type", "assigned_user_id", "assigned_name", "status", "updated_at")
SELECT 'sas_' || md5(r."id" || random()::text), r."id", 1, 1, 'Quản lý trực tiếp', 'SUPERVISOR', r."approver_id", r."approver_name", 'PENDING', CURRENT_TIMESTAMP
FROM "stationery_requests" r
WHERE r."status" = 'PENDING_APPROVAL'
  AND NOT EXISTS (SELECT 1 FROM "stationery_approval_steps" s WHERE s."request_id" = r."id");

-- Backfill: phiếu đã duyệt/từ chối trước đây coi như đã qua hết luồng
UPDATE "stationery_requests" SET "current_step" = 2 WHERE "status" IN ('APPROVED', 'REJECTED') AND "current_step" = 1;
