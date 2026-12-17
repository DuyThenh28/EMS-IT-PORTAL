-- Make singleton SLA audit events idempotent under concurrent workers.
CREATE UNIQUE INDEX IF NOT EXISTS "audit_logs_sla_singleton_idx"
ON "audit_logs"("requestId", "action")
WHERE "action" IN ('SLA_BREACHED', 'SLA_ESCALATED');
