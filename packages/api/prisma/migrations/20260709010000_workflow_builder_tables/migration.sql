-- Workflow Builder: definitions, instances, step logs, approvals

CREATE TABLE IF NOT EXISTS "workflow_definitions" (
  "id"                TEXT NOT NULL,
  "name"              TEXT NOT NULL,
  "description"       TEXT,
  "departmentId"      TEXT NOT NULL,
  "trigger"           TEXT NOT NULL,
  "triggerFromStatus" TEXT,
  "triggerToStatus"   TEXT,
  "nodes"             JSONB NOT NULL,
  "edges"             JSONB NOT NULL,
  "isActive"          BOOLEAN NOT NULL DEFAULT true,
  "createdById"       TEXT NOT NULL,
  "createdAt"         TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"         TIMESTAMP(3) NOT NULL,
  CONSTRAINT "workflow_definitions_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "workflow_instances" (
  "id"            TEXT NOT NULL,
  "definitionId"  TEXT NOT NULL,
  "requestId"     TEXT NOT NULL,
  "status"        TEXT NOT NULL DEFAULT 'RUNNING',
  "currentNodeId" TEXT,
  "context"       JSONB NOT NULL DEFAULT '{}',
  "createdAt"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"     TIMESTAMP(3) NOT NULL,
  CONSTRAINT "workflow_instances_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "workflow_instances_definitionId_fkey" FOREIGN KEY ("definitionId") REFERENCES "workflow_definitions"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE TABLE IF NOT EXISTS "workflow_step_logs" (
  "id"         TEXT NOT NULL,
  "instanceId" TEXT NOT NULL,
  "nodeId"     TEXT NOT NULL,
  "nodeType"   TEXT NOT NULL,
  "status"     TEXT NOT NULL,
  "actorId"    TEXT,
  "output"     JSONB,
  "error"      TEXT,
  "executedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "workflow_step_logs_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "workflow_step_logs_instanceId_fkey" FOREIGN KEY ("instanceId") REFERENCES "workflow_instances"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE IF NOT EXISTS "workflow_approvals" (
  "id"         TEXT NOT NULL,
  "instanceId" TEXT NOT NULL,
  "nodeId"     TEXT NOT NULL,
  "approverId" TEXT NOT NULL,
  "status"     TEXT NOT NULL DEFAULT 'PENDING',
  "comment"    TEXT,
  "decidedAt"  TIMESTAMP(3),
  "createdAt"  TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "workflow_approvals_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "workflow_approvals_instanceId_fkey" FOREIGN KEY ("instanceId") REFERENCES "workflow_instances"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "workflow_definitions_departmentId_isActive_idx"
  ON "workflow_definitions" ("departmentId", "isActive");

CREATE INDEX IF NOT EXISTS "workflow_instances_requestId_idx"
  ON "workflow_instances" ("requestId");

CREATE INDEX IF NOT EXISTS "workflow_instances_status_idx"
  ON "workflow_instances" ("status");

CREATE INDEX IF NOT EXISTS "workflow_step_logs_instanceId_idx"
  ON "workflow_step_logs" ("instanceId");

CREATE INDEX IF NOT EXISTS "workflow_approvals_approverId_status_idx"
  ON "workflow_approvals" ("approverId", "status");

CREATE INDEX IF NOT EXISTS "workflow_approvals_instanceId_nodeId_idx"
  ON "workflow_approvals" ("instanceId", "nodeId");
