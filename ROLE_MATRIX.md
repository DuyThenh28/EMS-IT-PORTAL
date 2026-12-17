# Role Matrix

## Role intent

| Role | Meaning | Default source |
| --- | --- | --- |
| `USER` | Người yêu cầu: tạo, theo dõi, phản hồi request của mình. | Tự tạo khi SSO lần đầu nếu chưa được pre-provision. |
| `AGENT` | Agent xử lý: nhận và xử lý ticket trong phạm vi phòng ban hoặc ticket được gán. | Admin/IT pre-provision hoặc chỉnh trong quản trị user. |
| `IT` | IT Admin: quyền admin vận hành hệ thống, giữ nhãn IT để rõ nghiệp vụ. | Admin/IT pre-provision hoặc chỉnh trong quản trị user. |
| `ADMIN` | System admin gốc. | Seed/pre-provision. |
| `DEPT_ADMIN` | Quản trị phòng ban: cấu hình workflow/phạm vi phòng ban được gán. | Admin/IT pre-provision hoặc chỉnh trong quản trị user. |
| `SECURITY` | Bảo vệ/kho vận: thao tác các bước bàn giao tài sản được thiết kế cho security. | Admin/IT pre-provision hoặc chỉnh trong quản trị user. |

## Access matrix

| Area | USER | AGENT | IT | ADMIN | DEPT_ADMIN | SECURITY |
| --- | --- | --- | --- | --- | --- | --- |
| Public request form | Yes | Yes | Yes | Yes | Yes | Yes |
| Own requests/comments | Yes | Yes | Yes | Yes | Yes | Yes |
| Agent queue / ticket processing | No | Department/assigned | All/admin-like | All | Department workflow scope | No |
| Bulk ticket assignment/close | No | Department/assigned | All/admin-like | All | No | No |
| Internal request notes | No | Yes | Yes | Yes | No | No |
| Asset inventory / CMDB | No | No | Yes | Yes | No | Transfer-only surfaces |
| Asset relationship graph | No | No | Yes | Yes | No | No |
| Asset transfer RFID export/import | No | No | Yes | Yes | No | Yes |
| Admin pages | No | No | Yes | Yes | No | No |
| User role management | No | No | Yes | Yes | No | No |
| Workflow definition admin | No | No | All/admin-like | All | Own department | No |
| Journey creation/admin view | No | Assigned/department | All/admin-like | All | No | No |
| Knowledge publish/delete | No | Draft/review flow | Publish/delete/admin-like | Publish/delete | No | No |

## SSO behavior

- First SSO login with no existing account creates a `USER`.
- If an account was pre-provisioned by email, first SSO login links `azureId` to that account and keeps the assigned role.
- SSO must not auto-promote a new person to `AGENT`, `IT`, `ADMIN`, `DEPT_ADMIN`, or `SECURITY`.

## Approval and department rules

- Request approval step 1 uses `directSupervisorId`.
- Request approval step 2 uses `seniorManagerId`.
- Request department display/routing uses PA `OrgStructureName` as the employee's phòng ban.
- If the requester has no resolvable phòng ban, the system falls back through direct supervisor, senior manager, then local user/manager department where available.

## Mail and notification boundary

- All mail delivery and approval notification orchestration belongs to Power Automate.
- The app may keep metadata, idempotency keys, queues, and delivery logs for handoff/audit.
- The app must not introduce direct SMTP or app-owned rendered mail delivery without a separate design decision.
