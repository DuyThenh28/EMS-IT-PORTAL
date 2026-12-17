-- Phân quyền module Đồng phục (nhánh thanhdnd, 29/09/2026):
-- grantedById cho phép NULL + khoá ngoại tới User (người gán bị xoá thì để NULL),
-- thêm updatedAt để biết lần sửa gần nhất.

ALTER TABLE "uniform_role_assignments" ADD COLUMN "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ALTER COLUMN "grantedById" DROP NOT NULL;

ALTER TABLE "uniform_secretary_scopes" ADD COLUMN "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ALTER COLUMN "grantedById" DROP NOT NULL;

-- Bản ghi cũ (script seed) có thể trỏ tới người không còn tồn tại — gỡ trước
-- khi thêm khoá ngoại, không thì lệnh ADD CONSTRAINT hỏng.
UPDATE "uniform_role_assignments" SET "grantedById" = NULL
WHERE "grantedById" IS NOT NULL AND "grantedById" NOT IN (SELECT "id" FROM "User");
UPDATE "uniform_secretary_scopes" SET "grantedById" = NULL
WHERE "grantedById" IS NOT NULL AND "grantedById" NOT IN (SELECT "id" FROM "User");

ALTER TABLE "uniform_role_assignments" ADD CONSTRAINT "uniform_role_assignments_grantedById_fkey"
  FOREIGN KEY ("grantedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "uniform_secretary_scopes" ADD CONSTRAINT "uniform_secretary_scopes_grantedById_fkey"
  FOREIGN KEY ("grantedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
