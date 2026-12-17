import assert from "node:assert/strict";
import { canManageChange, canViewChange, changeCalendarWhere, changeVisibilityWhere } from "./changes";
import { canManageProblem, problemVisibilityWhere } from "./problems";

const admin = { id: "admin", role: "ADMIN", email: "admin@example.test", name: "Admin", extraRoles: [] as string[] };
const agent = { id: "agent-1", role: "AGENT", departmentId: "dept-a", email: "agent@example.test", name: "Agent", extraRoles: [] as string[] };
const other = { id: "agent-2", role: "AGENT", departmentId: "dept-a", email: "other@example.test", name: "Other", extraRoles: [] as string[] };

assert.deepEqual(changeVisibilityWhere(admin), {});
assert.deepEqual(changeVisibilityWhere(agent), {
  OR: [
    { requestedById: "agent-1" },
    { assigneeId: "agent-1" },
    { cabReviews: { some: { reviewerId: "agent-1" } } },
  ],
});
assert.equal(canManageChange(agent, { requestedById: "agent-1", assigneeId: null }), true);
assert.equal(canManageChange(agent, { requestedById: "other", assigneeId: "agent-1" }), true);
assert.equal(canManageChange(agent, { requestedById: "other", assigneeId: null }), false);
assert.equal(canViewChange(agent, { requestedById: "other", assigneeId: null, cabReviews: [{ reviewerId: "agent-1" }] }), true);
assert.equal(canViewChange(other, { requestedById: "agent-2", assigneeId: null, cabReviews: [{ reviewerId: "agent-1" }] }), true);
assert.equal(canViewChange(agent, { requestedById: "other", assigneeId: null, cabReviews: [{ reviewerId: "other" }] }), false);

const calendarStart = new Date("2026-07-01T00:00:00.000Z");
const calendarEnd = new Date("2026-08-01T00:00:00.000Z");
assert.deepEqual(changeCalendarWhere(agent, calendarStart, calendarEnd, "APPROVED"), {
  AND: [
    changeVisibilityWhere(agent),
    { status: "APPROVED" },
    { changeWindowStart: { not: null } },
    { changeWindowEnd: { not: null } },
    { changeWindowStart: { lt: calendarEnd } },
    { changeWindowEnd: { gt: calendarStart } },
  ],
});

assert.deepEqual(problemVisibilityWhere(admin), {});
assert.deepEqual(problemVisibilityWhere(agent), {});
assert.equal(canManageProblem(agent, { ownerId: "agent-1" }), true);
assert.equal(canManageProblem(agent, { ownerId: "other" }), false);
assert.equal(canManageProblem(admin, { ownerId: "other" }), true);

process.exit(0);
