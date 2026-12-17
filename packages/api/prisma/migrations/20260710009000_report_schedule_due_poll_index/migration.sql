CREATE INDEX IF NOT EXISTS "report_schedules_active_next_id_idx"
  ON "report_schedules" ("isActive", "nextRunAt", "id");
