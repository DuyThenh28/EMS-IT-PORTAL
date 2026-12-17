CREATE INDEX IF NOT EXISTS "Request_departmentId_status_completedAt_idx"
  ON "Request" ("departmentId", "status", "completedAt");

CREATE INDEX IF NOT EXISTS "Request_departmentId_slaBreached_idx"
  ON "Request" ("departmentId", "slaBreached");
