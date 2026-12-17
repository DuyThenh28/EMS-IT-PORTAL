-- Mail nhóm đồng phục: thành viên nhóm (đọc từ Microsoft Graph) nhận vai trò + phạm vi của nhóm.
CREATE TABLE IF NOT EXISTS "uniform_mail_groups" (
    "userId" TEXT NOT NULL,
    "graphId" TEXT,
    "displayName" TEXT,
    "lastSyncAt" TIMESTAMP(3),
    "lastError" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "uniform_mail_groups_pkey" PRIMARY KEY ("userId")
);
CREATE TABLE IF NOT EXISTS "uniform_mail_group_members" (
    "id" TEXT NOT NULL,
    "groupUserId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "name" TEXT,
    CONSTRAINT "uniform_mail_group_members_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "uniform_mail_group_members_groupUserId_email_key" ON "uniform_mail_group_members"("groupUserId", "email");
CREATE INDEX IF NOT EXISTS "uniform_mail_group_members_email_idx" ON "uniform_mail_group_members"("email");
DO $$ BEGIN
  ALTER TABLE "uniform_mail_group_members" ADD CONSTRAINT "uniform_mail_group_members_groupUserId_fkey"
    FOREIGN KEY ("groupUserId") REFERENCES "uniform_mail_groups"("userId") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
