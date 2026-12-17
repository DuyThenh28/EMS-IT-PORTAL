CREATE UNIQUE INDEX IF NOT EXISTS "wf_instance_one_running_per_request_definition_idx"
  ON "workflow_instances" ("definitionId", "requestId")
  WHERE "status" = 'RUNNING';
