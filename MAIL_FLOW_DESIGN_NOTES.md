# Mail Flow Design Notes

Scope: future Power Automate-only design. Not part of the current request-form hardening goal.

## Principles

- Power Automate owns all email delivery.
- No EMS feature is an exception: request notifications, approval notifications, public tracking links, CSAT, asset approvals, report schedules, and future mail-like flows must all use Power Automate.
- This includes every mail-related notification and approval email. EMS must not send mail through SMTP, Nodemailer, or any direct app-side mail transport.
- API should emit one clear event per business transition and avoid direct SMTP/Nodemailer sends.
- Every flow needs idempotency, audit trail, retry visibility, and a no-double-send rule.
- EMS-side queues/outbox rows may be used only as durable delivery requests to Power Automate, with a stable `idempotencyKey`; Power Automate remains the email renderer/sender owner.
- Approval notifications follow the same rule: EMS may create the approval state and enqueue/delegate a delivery request, but Power Automate owns rendering, recipient delivery, retries, and mail dedupe.

## Current Monitor Slice

- EMS now stores Power Automate handoff metadata in `email_delivery_logs`.
- The monitor is read-only at `/admin/email-delivery-logs` and is ADMIN-only.
- Logs intentionally store masked/hash recipient data and delivery metadata only; rendered body/HTML and Power Automate secrets stay out of EMS logs.
- EMS claims one active send per `idempotencyKey`; stale `SENDING` leases can be reclaimed with the same key for Power Automate dedupe, while `FAILED`/`TIMEOUT` rows are visible for operations but are not auto-retried by EMS.
- Retry/resend buttons are intentionally not implemented yet; they require a Power Automate dedupe and replay policy first.

## Current Power Automate Inventory

- `[IT Portal] Send Email via O365`
  - Management flow id: `fbbd4a14-1bbb-b41d-ae70-48b0bfaaecde`.
  - Dataverse workflow id: `c80c659f-aa63-f111-ab0d-00224855cb5d`.
  - State: `Started`.
  - Trigger contract now accepts optional EMS metadata: `idempotencyKey`, `type`, `entityType`, `entityId`.
  - EMS payload fields: `to`, `subject`, `body`, `isHtml`, optional `cc`, optional metadata above.
- `[IT Portal] Daily Summary`
  - Management flow id: `4cc0ef83-8ca6-bb50-77af-beed56ec71e7`.
  - State: `Stopped`.
  - Do not start yet: the flow still needs a public API base URL reachable from Power Automate plus the real internal secret.
- `[IT Portal] Escalate Overdue Requests`
  - Management flow id: `509d9bd4-af63-f111-ab0d-00224855cb5d`.
  - State: `Stopped`.
  - Do not start yet: the flow still needs a public API base URL reachable from Power Automate plus the real internal secret.

## Scheduled Flow Configuration Blockers

- Power Automate cloud cannot call private `192.168.x.x` portal/API URLs.
- Scheduled flows should call the backend API directly, for example `https://<public-api-domain>/api/internal/daily-summary` and `https://<public-api-domain>/api/internal/overdue-requests`.
- Use the `x-internal-secret` header from deployment secret storage; do not paste or document the secret value in this repo.
- Start the scheduled flows only after both endpoints return valid JSON from a Power Automate-reachable public URL.

## Flows To Design Later

- Request created: notify responsible Khối queue or assigned agents.
- Approval requested: notify direct manager or configured approver.
- Approval approved/rejected: notify requester and update request context.
- Request claimed/assigned/reassigned: notify new assignee and optionally requester.
- Request put on hold/resumed: notify requester and keep SLA/escalation messaging aligned with the state transition.
- Request resolved: notify requester with resolution notes, a link to the authenticated acceptance action, and any CSAT link if that flow is enabled later.
- Request accepted/closed by requester: optional closure confirmation to requester and assignee; avoid duplicating resolved notification noise.
- Request closed by IT/admin: notify requester/assignee only if business wants an explicit closure email; avoid duplicating resolved notification noise.
- Status changed: notify requester for important states such as `IN_PROGRESS`, `ON_HOLD`, `RESOLVED`, `CLOSED`, `REJECTED`.
- Comment added: notify watchers, requester, assignee, or mentioned users without echoing to the author.
- Watcher added/removed: optional notification if business wants explicit visibility.
- SLA warning/breach/escalation: notify assignee, Khối lead, or escalation group.
- Public tracking link: send signed tracking link to public requester.
- CSAT invitation: send after request resolution/closure.
- Asset/change/problem approval flows: align approval emails with the same Power Automate contract.
- Asset transfer approval: use durable outbox events for manager approval and IT approval emails; approve links must not auto-submit on page load, and Power Automate should dedupe by `idempotencyKey`.
- Scheduled report delivery: EMS stores one `ReportScheduleRun` plus recipient markers, queues lightweight recipient jobs, and passes `idempotencyKey = scheduled-report-{scheduleId}-{scheduledFor}-{recipientIndex}` to Power Automate; PA owns rendering/sending/deduplication policy.

## Contract Questions

- Which API event shape should Power Automate consume for each transition?
- Which flows must be exactly-once vs at-least-once with idempotency key?
- Which recipients come from EMS data vs Power Automate directory lookup?
- Which statuses/comments should suppress email noise?
- Where should failed email-flow attempts be visible to admins?
- Should requester acceptance trigger a distinct Power Automate flow or only reuse the generic `CLOSED` status-change flow?
- Should Power Automate consume current EMS audit events, a new webhook/outbox table, or both?
