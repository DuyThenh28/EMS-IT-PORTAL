CREATE TABLE IF NOT EXISTS "report_schedule_runs" (
  "id" TEXT NOT NULL,
  "scheduleId" TEXT NOT NULL,
  "scheduledFor" TIMESTAMP(3) NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'QUEUED',
  "csv" TEXT,
  "error" TEXT,
  "completedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "report_schedule_runs_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "report_schedule_runs_scheduleId_fkey"
    FOREIGN KEY ("scheduleId") REFERENCES "report_schedules"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "report_schedule_runs_scheduleId_scheduledFor_key"
  ON "report_schedule_runs" ("scheduleId", "scheduledFor");

CREATE INDEX IF NOT EXISTS "report_schedule_runs_id_idx"
  ON "report_schedule_runs" ("id");

CREATE INDEX IF NOT EXISTS "report_schedule_runs_scheduleId_idx"
  ON "report_schedule_runs" ("scheduleId");

CREATE INDEX IF NOT EXISTS "report_schedule_runs_scheduledFor_idx"
  ON "report_schedule_runs" ("scheduledFor");

CREATE INDEX IF NOT EXISTS "report_schedule_runs_status_updatedAt_idx"
  ON "report_schedule_runs" ("status", "updatedAt");

CREATE TABLE IF NOT EXISTS "report_schedule_run_recipients" (
  "id" TEXT NOT NULL,
  "runId" TEXT NOT NULL,
  "recipient" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "jobId" TEXT NOT NULL,
  "idempotencyKey" TEXT NOT NULL,
  "error" TEXT,
  "sentAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "report_schedule_run_recipients_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "report_schedule_run_recipients_runId_fkey"
    FOREIGN KEY ("runId") REFERENCES "report_schedule_runs"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "report_schedule_run_recipients_runId_recipient_key"
  ON "report_schedule_run_recipients" ("runId", "recipient");

CREATE UNIQUE INDEX IF NOT EXISTS "report_schedule_run_recipients_jobId_key"
  ON "report_schedule_run_recipients" ("jobId");

CREATE UNIQUE INDEX IF NOT EXISTS "report_schedule_run_recipients_idempotencyKey_key"
  ON "report_schedule_run_recipients" ("idempotencyKey");

CREATE INDEX IF NOT EXISTS "report_schedule_run_recipients_runId_idx"
  ON "report_schedule_run_recipients" ("runId");

CREATE INDEX IF NOT EXISTS "report_schedule_run_recipients_status_updatedAt_idx"
  ON "report_schedule_run_recipients" ("status", "updatedAt");
