-- Add departmentId to request_steps for KPI tracking (resolved to Phòng / depth-2 org)
ALTER TABLE "request_steps" ADD COLUMN "departmentId" TEXT;

ALTER TABLE "request_steps"
  ADD CONSTRAINT "request_steps_departmentId_fkey"
  FOREIGN KEY ("departmentId") REFERENCES "departments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "request_steps_departmentId_idx" ON "request_steps"("departmentId");
CREATE INDEX "request_steps_departmentId_status_idx" ON "request_steps"("departmentId", "status");
