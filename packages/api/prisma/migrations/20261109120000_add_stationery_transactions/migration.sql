-- CreateTable "stationery_transactions"
CREATE TABLE IF NOT EXISTS "stationery_transactions" (
    "id" TEXT NOT NULL,
    "item_id" TEXT,
    "item_code" TEXT,
    "item_name" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "balance_after" INTEGER,
    "request_id" TEXT,
    "request_code" TEXT,
    "reason" TEXT,
    "actor_id" TEXT,
    "actor_name" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stationery_transactions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "stationery_transactions_item_id_idx" ON "stationery_transactions"("item_id");
CREATE INDEX IF NOT EXISTS "stationery_transactions_type_idx" ON "stationery_transactions"("type");
CREATE INDEX IF NOT EXISTS "stationery_transactions_created_at_idx" ON "stationery_transactions"("created_at");
CREATE INDEX IF NOT EXISTS "stationery_transactions_request_code_idx" ON "stationery_transactions"("request_code");

-- AddForeignKey
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'stationery_transactions_item_id_fkey') THEN
    ALTER TABLE "stationery_transactions" ADD CONSTRAINT "stationery_transactions_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "stationery_items"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;
