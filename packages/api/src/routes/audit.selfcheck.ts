import assert from "node:assert/strict";
import { safeAuditValue } from "./audit";

assert.equal(safeAuditValue("OPEN"), "OPEN");
assert.equal(safeAuditValue("APPROVED"), "APPROVED");
assert.equal(safeAuditValue("user-id-like-value"), null);
assert.equal(safeAuditValue(null), null);
