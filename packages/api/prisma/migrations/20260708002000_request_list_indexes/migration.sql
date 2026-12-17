CREATE INDEX "Request_departmentId_status_createdAt_idx"
ON "Request"("departmentId", "status", "createdAt");

CREATE INDEX "Request_assigneeId_status_createdAt_idx"
ON "Request"("assigneeId", "status", "createdAt");

CREATE INDEX "Request_requesterId_createdAt_idx"
ON "Request"("requesterId", "createdAt");

CREATE INDEX "Request_slaBreached_true_createdAt_idx"
ON "Request"("createdAt")
WHERE "slaBreached" = true;
