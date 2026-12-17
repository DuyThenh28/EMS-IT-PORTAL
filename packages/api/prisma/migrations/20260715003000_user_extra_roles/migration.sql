-- AddColumn: extraRoles on User
ALTER TABLE "User" ADD COLUMN "extraRoles" TEXT NOT NULL DEFAULT '';
