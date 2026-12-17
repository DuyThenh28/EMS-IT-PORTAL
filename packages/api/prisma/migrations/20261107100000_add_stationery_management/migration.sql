-- CreateTable "stationery_items"
CREATE TABLE IF NOT EXISTS "stationery_items" (
    "id" TEXT NOT NULL,
    "code" TEXT,
    "name" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "unit" TEXT NOT NULL,
    "unit_price" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "spec_origin" TEXT,
    "total_available" INTEGER,
    "status" TEXT NOT NULL DEFAULT 'Available',
    "is_available" BOOLEAN NOT NULL DEFAULT true,
    "item_type" TEXT NOT NULL DEFAULT 'VPP',
    "hidden" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stationery_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable "stationery_requests"
CREATE TABLE IF NOT EXISTS "stationery_requests" (
    "id" TEXT NOT NULL,
    "request_code" TEXT NOT NULL,
    "requester_id" TEXT NOT NULL,
    "user_name" TEXT NOT NULL,
    "user_email" TEXT NOT NULL,
    "department" TEXT,
    "job_title" TEXT,
    "mobile_phone" TEXT,
    "direct_supervisor_id" TEXT,
    "direct_supervisor_name" TEXT,
    "direct_supervisor_email" TEXT,
    "area" TEXT NOT NULL,
    "address" TEXT,
    "floor" TEXT,
    "purpose" TEXT NOT NULL,
    "attachments" JSONB,
    "total_amount" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'PENDING_APPROVAL',
    "approver_id" TEXT,
    "approver_name" TEXT,
    "approved_at" TIMESTAMP(3),
    "rejected_at" TIMESTAMP(3),
    "reject_reason" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stationery_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable "stationery_request_items"
CREATE TABLE IF NOT EXISTS "stationery_request_items" (
    "id" TEXT NOT NULL,
    "request_id" TEXT NOT NULL,
    "item_id" TEXT,
    "item_name" TEXT NOT NULL,
    "item_code" TEXT,
    "category" TEXT,
    "unit" TEXT NOT NULL,
    "unit_price" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "total_price" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stationery_request_items_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "stationery_items_category_idx" ON "stationery_items"("category");
CREATE INDEX IF NOT EXISTS "stationery_items_is_available_idx" ON "stationery_items"("is_available");
CREATE INDEX IF NOT EXISTS "stationery_items_name_idx" ON "stationery_items"("name");

CREATE UNIQUE INDEX IF NOT EXISTS "stationery_requests_request_code_key" ON "stationery_requests"("request_code");
CREATE INDEX IF NOT EXISTS "stationery_requests_requester_id_idx" ON "stationery_requests"("requester_id");
CREATE INDEX IF NOT EXISTS "stationery_requests_status_idx" ON "stationery_requests"("status");
CREATE INDEX IF NOT EXISTS "stationery_requests_created_at_idx" ON "stationery_requests"("created_at");

CREATE INDEX IF NOT EXISTS "stationery_request_items_request_id_idx" ON "stationery_request_items"("request_id");
CREATE INDEX IF NOT EXISTS "stationery_request_items_item_id_idx" ON "stationery_request_items"("item_id");

-- AddForeignKey
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'stationery_requests_requester_id_fkey') THEN
    ALTER TABLE "stationery_requests" ADD CONSTRAINT "stationery_requests_requester_id_fkey" FOREIGN KEY ("requester_id") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'stationery_requests_approver_id_fkey') THEN
    ALTER TABLE "stationery_requests" ADD CONSTRAINT "stationery_requests_approver_id_fkey" FOREIGN KEY ("approver_id") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'stationery_request_items_request_id_fkey') THEN
    ALTER TABLE "stationery_request_items" ADD CONSTRAINT "stationery_request_items_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "stationery_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'stationery_request_items_item_id_fkey') THEN
    ALTER TABLE "stationery_request_items" ADD CONSTRAINT "stationery_request_items_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "stationery_items"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;
