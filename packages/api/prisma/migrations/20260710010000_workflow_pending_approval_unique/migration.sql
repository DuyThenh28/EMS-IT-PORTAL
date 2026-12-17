CREATE UNIQUE INDEX IF NOT EXISTS "wf_approval_one_pending_per_node_idx"
  ON "workflow_approvals" ("instanceId", "nodeId")
  WHERE "status" = 'PENDING';
