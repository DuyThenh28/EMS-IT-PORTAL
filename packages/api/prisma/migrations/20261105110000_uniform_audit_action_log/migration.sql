-- Nhật ký thao tác đồng phục: ghi cả thao tác lỗi + email, đường dẫn, IP, thời gian xử lý (Thy 05/11/2026)

ALTER TABLE "uniform_audit_logs" ADD COLUMN "actorEmail" TEXT,
ADD COLUMN "path" TEXT,
ADD COLUMN "ip" TEXT,
ADD COLUMN "durationMs" INTEGER,
ADD COLUMN "error" TEXT;

CREATE INDEX "uniform_audit_logs_statusCode_createdAt_idx" ON "uniform_audit_logs"("statusCode", "createdAt");
