-- Đồng bộ dữ liệu PowerApps cho Stationery (additive-only, idempotent).
-- Yêu cầu: 20261215100000_stationery_two_step_approval đã apply trước.

-- A2: mã kho duy nhất (Postgres cho phép nhiều NULL)
CREATE UNIQUE INDEX IF NOT EXISTS "stationery_items_code_key" ON "stationery_items"("code");

-- A3: requester_id cho phép NULL (chỉ nới ràng buộc, không mất dữ liệu; FK giữ nguyên RESTRICT)
ALTER TABLE "stationery_requests" ALTER COLUMN "requester_id" DROP NOT NULL;

-- A4: cột legacy của đơn
ALTER TABLE "stationery_requests" ADD COLUMN IF NOT EXISTS "legacy_sp_id" TEXT;
ALTER TABLE "stationery_requests" ADD COLUMN IF NOT EXISTS "employee_code" TEXT;
ALTER TABLE "stationery_requests" ADD COLUMN IF NOT EXISTS "request_type" TEXT;
ALTER TABLE "stationery_requests" ADD COLUMN IF NOT EXISTS "current_step_name" TEXT;
ALTER TABLE "stationery_requests" ADD COLUMN IF NOT EXISTS "deadline_stock" TIMESTAMP(3);
ALTER TABLE "stationery_requests" ADD COLUMN IF NOT EXISTS "deadline_vendor" TIMESTAMP(3);
ALTER TABLE "stationery_requests" ADD COLUMN IF NOT EXISTS "completed_at" TIMESTAMP(3);
ALTER TABLE "stationery_requests" ADD COLUMN IF NOT EXISTS "comment" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "stationery_requests_legacy_sp_id_key" ON "stationery_requests"("legacy_sp_id");

-- A5: cột legacy của dòng hàng
ALTER TABLE "stationery_request_items" ADD COLUMN IF NOT EXISTS "spec_origin" TEXT;
ALTER TABLE "stationery_request_items" ADD COLUMN IF NOT EXISTS "note" TEXT;
ALTER TABLE "stationery_request_items" ADD COLUMN IF NOT EXISTS "item_status" TEXT;
ALTER TABLE "stationery_request_items" ADD COLUMN IF NOT EXISTS "warehouse_status" TEXT;
ALTER TABLE "stationery_request_items" ADD COLUMN IF NOT EXISTS "is_warehouse_new" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "stationery_request_items" ADD COLUMN IF NOT EXISTS "reuse_quantity" INTEGER;
ALTER TABLE "stationery_request_items" ADD COLUMN IF NOT EXISTS "new_quantity" INTEGER;

-- Bước duyệt: duy nhất theo (đơn, vòng, bước) để upsert idempotent
CREATE UNIQUE INDEX IF NOT EXISTS "stationery_approval_steps_request_id_round_step_number_key" ON "stationery_approval_steps"("request_id", "round", "step_number");

-- A6: cấu hình VPP
CREATE TABLE IF NOT EXISTS "stationery_configs" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "label" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "stationery_configs_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "stationery_configs_key_key" ON "stationery_configs"("key");

-- A6: nhóm Hành chính
CREATE TABLE IF NOT EXISTS "stationery_admin_offices" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "user_id" TEXT,
    "employee_code" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "stationery_admin_offices_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "stationery_admin_offices_email_key" ON "stationery_admin_offices"("email");
CREATE INDEX IF NOT EXISTS "stationery_admin_offices_user_id_idx" ON "stationery_admin_offices"("user_id");
