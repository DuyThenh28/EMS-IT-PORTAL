-- Chỉ huy trưởng công trường do HC khai tay (ghi đè người quản lý đơn vị tự động).
CREATE TABLE IF NOT EXISTS "uniform_site_commanders" (
    "orgId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "note" TEXT,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "uniform_site_commanders_pkey" PRIMARY KEY ("orgId")
);
