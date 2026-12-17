CREATE INDEX IF NOT EXISTS "Request_departmentId_createdAt_idx"
  ON "Request" ("departmentId", "createdAt");

CREATE INDEX IF NOT EXISTS "Request_assigneeId_status_completedAt_idx"
  ON "Request" ("assigneeId", "status", "completedAt");

CREATE INDEX IF NOT EXISTS "csat_responses_submittedAt_idx"
  ON "csat_responses" ("submittedAt");

CREATE INDEX IF NOT EXISTS "assets_assignedDeptId_createdAt_idx"
  ON "assets" ("assignedDeptId", "createdAt");

CREATE INDEX IF NOT EXISTS "Request_completedAt_assigneeId_status_idx"
  ON "Request" ("completedAt", "assigneeId", "status");

CREATE INDEX IF NOT EXISTS "Request_assigneeId_category_status_idx"
  ON "Request" ("assigneeId", "category", "status");

CREATE INDEX IF NOT EXISTS "Request_createdAt_status_idx"
  ON "Request" ("createdAt", "status");

CREATE INDEX IF NOT EXISTS "Request_slaBreached_createdAt_idx"
  ON "Request" ("slaBreached", "createdAt");

CREATE INDEX IF NOT EXISTS "Request_departmentId_createdAt_slaBreached_idx"
  ON "Request" ("departmentId", "createdAt", "slaBreached");

CREATE INDEX IF NOT EXISTS "Request_assigneeId_status_completedAt_category_idx"
  ON "Request" ("assigneeId", "status", "completedAt", "category");

CREATE INDEX IF NOT EXISTS "Request_assigneeId_status_completedAt_priority_idx"
  ON "Request" ("assigneeId", "status", "completedAt", "priority");

CREATE INDEX IF NOT EXISTS "csat_responses_submittedAt_requestId_idx"
  ON "csat_responses" ("submittedAt", "requestId");
