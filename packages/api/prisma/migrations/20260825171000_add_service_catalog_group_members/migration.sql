-- CreateTable
CREATE TABLE "service_catalog_group_members" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "groupName" TEXT NOT NULL,
    "roundBin" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "service_catalog_group_members_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "service_catalog_group_members_email_groupName_key" ON "service_catalog_group_members"("email", "groupName");
