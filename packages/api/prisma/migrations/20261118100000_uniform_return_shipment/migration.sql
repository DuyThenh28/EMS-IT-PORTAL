-- Thư ký gửi hàng về P.HC (trả kho / đổi size): mã OM + ngày gửi — 18/11/2026
ALTER TABLE "uniform_handbacks" ADD COLUMN "returnOmCode" TEXT, ADD COLUMN "returnShipDate" TIMESTAMP(3);
ALTER TABLE "uniform_size_exchanges" ADD COLUMN "returnOmCode" TEXT, ADD COLUMN "returnShipDate" TIMESTAMP(3);
