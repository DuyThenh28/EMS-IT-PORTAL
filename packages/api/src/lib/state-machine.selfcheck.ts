import assert from "node:assert/strict";
import { validateTransition } from "./state-machine";

assert.doesNotThrow(() => validateTransition("OPEN", "PENDING_APPROVAL"));
assert.doesNotThrow(() => validateTransition("PENDING_APPROVAL", "OPEN"));
assert.throws(() => validateTransition("IN_PROGRESS", "PENDING_APPROVAL"), /Không thể chuyển trạng thái/);
