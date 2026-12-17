-- Phiếu kho: nhà cung cấp + phiếu (nhập / trả NCC / nhận lại) + dòng phiếu.
CREATE TABLE IF NOT EXISTS "uniform_suppliers" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "taxCode" TEXT,
    "phone" TEXT,
    "note" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "uniform_suppliers_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "uniform_suppliers_name_key" ON "uniform_suppliers"("name");

CREATE TABLE IF NOT EXISTS "uniform_stock_documents" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "docType" TEXT NOT NULL,
    "docDate" TIMESTAMP(3) NOT NULL,
    "supplierId" TEXT,
    "returnFrom" TEXT,
    "invoiceNo" TEXT,
    "note" TEXT,
    "status" TEXT NOT NULL DEFAULT 'POSTED',
    "voidReason" TEXT,
    "voidedAt" TIMESTAMP(3),
    "voidedById" TEXT,
    "replacedById" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "uniform_stock_documents_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "uniform_stock_documents_code_key" ON "uniform_stock_documents"("code");
CREATE INDEX IF NOT EXISTS "uniform_stock_documents_docType_docDate_idx" ON "uniform_stock_documents"("docType", "docDate");

CREATE TABLE IF NOT EXISTS "uniform_stock_document_lines" (
    "id" TEXT NOT NULL,
    "documentId" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "sizeId" TEXT,
    "quantity" INTEGER NOT NULL,
    CONSTRAINT "uniform_stock_document_lines_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "uniform_stock_document_lines_documentId_idx" ON "uniform_stock_document_lines"("documentId");

DO $$ BEGIN
  ALTER TABLE "uniform_stock_documents" ADD CONSTRAINT "uniform_stock_documents_supplierId_fkey"
    FOREIGN KEY ("supplierId") REFERENCES "uniform_suppliers"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "uniform_stock_document_lines" ADD CONSTRAINT "uniform_stock_document_lines_documentId_fkey"
    FOREIGN KEY ("documentId") REFERENCES "uniform_stock_documents"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "uniform_stock_document_lines" ADD CONSTRAINT "uniform_stock_document_lines_itemId_fkey"
    FOREIGN KEY ("itemId") REFERENCES "uniform_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "uniform_stock_document_lines" ADD CONSTRAINT "uniform_stock_document_lines_sizeId_fkey"
    FOREIGN KEY ("sizeId") REFERENCES "uniform_sizes"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
