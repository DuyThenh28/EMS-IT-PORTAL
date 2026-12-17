-- CreateTable: Chỉ THÊM MỚI bảng user_permissions (Business Trip — Đợt 2).
-- KHÔNG sửa / xóa / đổi kiểu bất kỳ cột nào của bảng "User" (role, extraRoles dùng bởi Room Booking / Uniform).
CREATE TABLE IF NOT EXISTS "user_permissions" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "permission" TEXT NOT NULL,
    "grantedBy" TEXT,
    "grantedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "revokedBy" TEXT,

    CONSTRAINT "user_permissions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "user_permissions_userId_revokedAt_idx" ON "user_permissions"("userId", "revokedAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "user_permissions_permission_revokedAt_idx" ON "user_permissions"("permission", "revokedAt");

-- AddForeignKey (idempotent)
DO $$
BEGIN
    ALTER TABLE "user_permissions"
        ADD CONSTRAINT "user_permissions_userId_fkey"
        FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;
