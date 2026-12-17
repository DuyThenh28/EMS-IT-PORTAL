-- Phiếu kiểm kê: lưu số trên sổ và số đếm thực tế của từng dòng.
ALTER TABLE "uniform_stock_document_lines" ADD COLUMN IF NOT EXISTS "systemQty" INTEGER;
ALTER TABLE "uniform_stock_document_lines" ADD COLUMN IF NOT EXISTS "countedQty" INTEGER;
