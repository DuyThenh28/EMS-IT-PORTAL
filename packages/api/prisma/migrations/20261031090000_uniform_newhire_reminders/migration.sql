-- Nhắc người mới chưa tạo yêu cầu đồng phục (31/10/2026): D3 nhắc người tạo, D7 báo HC.
CREATE TABLE IF NOT EXISTS "uniform_newhire_reminders" (
    "id" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "stage" TEXT NOT NULL,
    "recipients" TEXT,
    "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "uniform_newhire_reminders_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "uniform_newhire_reminders_employeeId_stage_key" ON "uniform_newhire_reminders"("employeeId", "stage");
