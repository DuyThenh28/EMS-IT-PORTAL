-- Cài đặt dùng chung của module đồng phục (05/10/2026). Đầu tiên: "cấp lại theo thâm niên"
-- (kỳ định mức thứ 2 trở đi, tháng 13+) — mặc định TẮT, HC bật khi sếp quyết định một đợt.
CREATE TABLE "uniform_settings" (
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "uniform_settings_pkey" PRIMARY KEY ("key")
);
