CREATE INDEX IF NOT EXISTS "auto_rule_trigger_active_priority_idx"
  ON "automation_rules" ("trigger", "isActive", "priority");

CREATE INDEX IF NOT EXISTS "auto_rule_trigger_active_scope_dept_prio_idx"
  ON "automation_rules" ("trigger", "isActive", "scope", "departmentId", "priority");

CREATE INDEX IF NOT EXISTS "auto_rule_dept_trigger_active_idx"
  ON "automation_rules" ("departmentId", "trigger", "isActive");

CREATE INDEX IF NOT EXISTS "wf_def_dept_trigger_active_idx"
  ON "workflow_definitions" ("departmentId", "trigger", "isActive");

CREATE INDEX IF NOT EXISTS "wf_def_updated_at_idx"
  ON "workflow_definitions" ("updatedAt");

CREATE INDEX IF NOT EXISTS "wf_def_dept_updated_at_idx"
  ON "workflow_definitions" ("departmentId", "updatedAt");

CREATE INDEX IF NOT EXISTS "wf_def_dept_trigger_active_status_idx"
  ON "workflow_definitions" ("departmentId", "trigger", "isActive", "triggerFromStatus", "triggerToStatus");

CREATE INDEX IF NOT EXISTS "wf_instance_current_node_idx"
  ON "workflow_instances" ("currentNodeId");

CREATE INDEX IF NOT EXISTS "wf_approval_instance_node_status_actor_idx"
  ON "workflow_approvals" ("instanceId", "nodeId", "status", "approverId");
