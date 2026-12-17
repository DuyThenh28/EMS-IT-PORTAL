import assert from "node:assert/strict";
import { canViewDocument, documentVisibilityWhere, validateTemplateFields } from "./documents";

const admin = { id: "admin", role: "ADMIN", email: "admin@example.test", name: "Admin", extraRoles: [] as string[] };
const user = { id: "user-1", role: "USER", email: "user@example.test", name: "User", extraRoles: [] as string[] };
const approver = { id: "agent-1", role: "AGENT", email: "agent@example.test", name: "Agent", extraRoles: [] as string[] };

assert.deepEqual(documentVisibilityWhere(admin), {});
assert.deepEqual(documentVisibilityWhere(user), { OR: [{ requesterId: "user-1" }, { approverId: "user-1" }] });
assert.equal(canViewDocument(user, { requesterId: "user-1", approverId: null }), true);
assert.equal(canViewDocument(approver, { requesterId: "user-1", approverId: "agent-1" }), true);
assert.equal(canViewDocument(user, { requesterId: "other", approverId: "agent-1" }), false);

const fields = [
  { key: "employee", label: "Employee", type: "text", required: true },
  { key: "date", label: "Date", type: "date" },
  { key: "kind", label: "Kind", type: "select", options: ["A", "B"] },
];
assert.equal(validateTemplateFields(fields, { employee: "A", date: "2026-07-09", kind: "A" }), null);
assert.match(validateTemplateFields(fields, { date: "2026-07-09" }) ?? "", /required/);
assert.match(validateTemplateFields(fields, { employee: "A", extra: "x" }) ?? "", /Unknown field/);
assert.match(validateTemplateFields(fields, { employee: "A", kind: "C" }) ?? "", /invalid option/);
assert.match(validateTemplateFields(fields, { employee: "A", date: "2026-02-31" }) ?? "", /valid date/);
assert.match(validateTemplateFields([{ key: "bad", label: "Bad", type: "date", required: "yes" }], { bad: "2026-07-09" }) ?? "", /configuration invalid/);

process.exit(0);
