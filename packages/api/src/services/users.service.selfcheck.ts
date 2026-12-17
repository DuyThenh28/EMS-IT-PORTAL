import assert from "node:assert/strict";
import { preferEmployeeDepartment } from "../lib/employee-department";
import { assertRoleDepartment } from "./users.service";

assert.doesNotThrow(() => assertRoleDepartment("USER", null));
assert.doesNotThrow(() => assertRoleDepartment("ADMIN", null));
assert.doesNotThrow(() => assertRoleDepartment("SECURITY", null));
assert.doesNotThrow(() => assertRoleDepartment("AGENT", "dept-1"));
assert.doesNotThrow(() => assertRoleDepartment("IT", "dept-1"));
assert.doesNotThrow(() => assertRoleDepartment("DEPT_ADMIN", "dept-1"));

assert.throws(() => assertRoleDepartment("AGENT", null), /phòng ban/);
assert.throws(() => assertRoleDepartment("IT", undefined), /phòng ban/);
assert.throws(() => assertRoleDepartment("DEPT_ADMIN", null), /phòng ban/);

const today = new Date("2026-07-15T00:00:00.000Z");
const oldInactive = {
  id: "1",
  businessEmail: "a@example.test",
  department: "Phòng ban cũ",
  orgStructureId: "old",
  dateEmployment: new Date("2023-01-01T00:00:00.000Z"),
  dateQuit: new Date("2024-01-01T00:00:00.000Z"),
};
const active = {
  id: "2",
  businessEmail: "a@example.test",
  department: "Phòng ban hiện tại",
  orgStructureId: "active",
  dateEmployment: new Date("2024-01-01T00:00:00.000Z"),
  dateQuit: null,
};
const newerActive = {
  ...active,
  id: "3",
  department: "Phòng ban mới nhất",
  orgStructureId: "new-active",
  dateEmployment: new Date("2025-01-01T00:00:00.000Z"),
};

assert.equal(preferEmployeeDepartment(oldInactive, active, today).department, "Phòng ban hiện tại");
assert.equal(preferEmployeeDepartment(active, newerActive, today).department, "Phòng ban mới nhất");
