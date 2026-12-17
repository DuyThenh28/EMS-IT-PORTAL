import assert from "node:assert/strict";
import { canBulkAssignRow, canBulkAssignToDepartment, canBulkCloseRow, nonAdminBulkActionScope, normalizeBulkIds } from "./bulk";

assert.deepEqual(nonAdminBulkActionScope("actor-1", "dept-1"), {
  OR: [
    { assigneeId: "actor-1" },
    { assigneeId: null, departmentId: "dept-1" },
  ],
});

assert.deepEqual(nonAdminBulkActionScope("actor-1", null), {
  OR: [
    { assigneeId: "actor-1" },
  ],
});

assert.equal(canBulkAssignToDepartment(true, null, "dept-2"), true);
assert.equal(canBulkAssignToDepartment(false, "dept-1", "dept-1"), true);
assert.equal(canBulkAssignToDepartment(false, "dept-1", "dept-2"), false);
assert.equal(canBulkAssignToDepartment(false, null, "dept-2"), false);

assert.deepEqual(normalizeBulkIds(["req-b", "req-a", "req-b"]), ["req-a", "req-b"]);

assert.equal(canBulkAssignRow({ status: "OPEN", assigneeId: null, departmentId: "dept-1" }, false, "actor-1", "dept-1"), true);
assert.equal(canBulkAssignRow({ status: "OPEN", assigneeId: null, departmentId: "dept-2" }, false, "actor-1", "dept-1"), false);
assert.equal(canBulkAssignRow({ status: "IN_PROGRESS", assigneeId: "actor-1", departmentId: "dept-2" }, false, "actor-1", "dept-1"), true);
assert.equal(canBulkAssignRow({ status: "IN_PROGRESS", assigneeId: "other", departmentId: "dept-1" }, false, "actor-1", "dept-1"), false);
assert.equal(canBulkAssignRow({ status: "CLOSED", assigneeId: "actor-1", departmentId: "dept-1" }, true, "admin-1", null), false);

assert.equal(canBulkCloseRow({ status: "RESOLVED", assigneeId: "actor-1" }, false, "actor-1"), true);
assert.equal(canBulkCloseRow({ status: "RESOLVED", assigneeId: "other" }, false, "actor-1"), false);
assert.equal(canBulkCloseRow({ status: "CLOSED", assigneeId: "actor-1" }, true, "admin-1"), false);
