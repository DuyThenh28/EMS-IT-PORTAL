-- Bien ban hop HC 22/09/2026 (docs/uniform/09-hc-meeting-220926-request-flow.md)

-- 1. Danh muc tach theo gioi tinh + tu dong tick theo khoi.
--    gender NULL = mon dung cho ca hai gioi (so tay, VPP, bao ho).
--    autoIncludeKhoi = danh sach khoi duoc tick san khi tao request, ngan cach bang dau phay.
--    HC 22/09: so tay ca VP lan Site; van phong pham CHI khoi VP (Site thu ky tu mua).
ALTER TABLE "uniform_items" ADD COLUMN "gender" TEXT;
ALTER TABLE "uniform_items" ADD COLUMN "autoIncludeKhoi" TEXT NOT NULL DEFAULT '';

-- 2. Nguoi bam nut tao request KHAC thu ky chiu trach nhiem (nho tao gium).
--    Email tra ve phai den dung thu ky, khong phai nguoi tao gium.
ALTER TABLE "uniform_requests" ADD COLUMN "secretaryUserId" TEXT;
ALTER TABLE "uniform_requests" ADD COLUMN "secretaryName" TEXT;
ALTER TABLE "uniform_requests" ADD COLUMN "secretaryEmail" TEXT;

-- 3. HC tu nhap khi duyet: ngay gui hang toi cong truong + ma OM.
ALTER TABLE "uniform_requests" ADD COLUMN "deliveryDate" TIMESTAMP(3);
ALTER TABLE "uniform_requests" ADD COLUMN "omCode" TEXT;

CREATE INDEX "uniform_requests_secretaryUserId_idx" ON "uniform_requests"("secretaryUserId");

-- 4. Mien (Bac/Trung/Nam) suy tu BU cua don vi.
--    asset_employees khong co truong mien nao; HC 22/09 chot "mien dua vao BU".
--    Bang nay de HC tu khai, khong hardcode trong code (BR-12).
CREATE TABLE "uniform_bu_regions" (
    "id" TEXT NOT NULL,
    "bu" TEXT NOT NULL,
    "region" TEXT NOT NULL,
    "note" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "uniform_bu_regions_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "uniform_bu_regions_bu_key" ON "uniform_bu_regions"("bu");
