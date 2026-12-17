INSERT INTO "User" ("id", "email", "name", "role", "notifPref", "forceLogout", "createdAt", "updatedAt")
VALUES ('public-intake', 'public-intake@system.local', 'Public Intake', 'USER', 'BOTH', false, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON CONFLICT ("email") DO UPDATE
SET "name" = EXCLUDED."name",
    "role" = EXCLUDED."role",
    "updatedAt" = CURRENT_TIMESTAMP;

ALTER TABLE "Request"
  ADD COLUMN "source" TEXT,
  ADD COLUMN "publicRequesterEmail" TEXT,
  ADD COLUMN "publicRequesterName" TEXT;
