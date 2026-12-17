-- Chiến dịch đồng phục: tiêu chí lọc người nhận — cấp quản lý, loại nhân viên, ngày vào làm (Thy 09/11/2026)

ALTER TABLE "uniform_campaigns" ADD COLUMN "levelMin" INTEGER,
ADD COLUMN "levelMax" INTEGER,
ADD COLUMN "workerTypes" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN "hiredFrom" TIMESTAMP(3),
ADD COLUMN "hiredTo" TIMESTAMP(3);
