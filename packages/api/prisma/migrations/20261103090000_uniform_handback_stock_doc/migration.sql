-- Trả kho: phiếu Nhận lại tự tạo khi HC xác nhận (03/11/2026).
ALTER TABLE "uniform_handbacks" ADD COLUMN "stockDocumentId" TEXT;
CREATE INDEX "uniform_handbacks_stockDocumentId_idx" ON "uniform_handbacks"("stockDocumentId");
