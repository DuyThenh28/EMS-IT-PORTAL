import assert from "node:assert/strict";
import { canAssignRequestToUser } from "./request-assignment-policy";

assert.equal(canAssignRequestToUser("dept-1", { role: "ADMIN", departmentId: null }), true);
assert.equal(canAssignRequestToUser("dept-1", { role: "IT", departmentId: null }), true);
assert.equal(canAssignRequestToUser("dept-1", { role: "AGENT", departmentId: "dept-1" }), true);
assert.equal(canAssignRequestToUser(" dept-1 ", { role: " agent ", departmentId: "dept-1" }), true);

assert.equal(canAssignRequestToUser("dept-1", { role: "AGENT", departmentId: "dept-2" }), false);
assert.equal(canAssignRequestToUser("dept-1", { role: "AGENT", departmentId: null }), false);
assert.equal(canAssignRequestToUser(null, { role: "AGENT", departmentId: "dept-1" }), false);
assert.equal(canAssignRequestToUser("dept-1", { role: "USER", departmentId: "dept-1" }), false);
assert.equal(canAssignRequestToUser("dept-1", { role: "SECURITY", departmentId: "dept-1" }), false);
assert.equal(canAssignRequestToUser("dept-1", null), false);
