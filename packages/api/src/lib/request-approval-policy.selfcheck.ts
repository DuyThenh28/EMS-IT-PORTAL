import assert from "node:assert/strict";
import { decideInitialApproval } from "./request-approval-policy";

assert.deepEqual(decideInitialApproval(false, "manager-1"), { status: "OPEN", approverId: null, fallbackReason: null });
assert.deepEqual(decideInitialApproval(true, " manager-1 "), { status: "PENDING_APPROVAL", approverId: "manager-1", fallbackReason: null });
assert.deepEqual(decideInitialApproval(true, ""), { status: "OPEN", approverId: null, fallbackReason: "missing_direct_manager" });
assert.deepEqual(decideInitialApproval(true, undefined), { status: "OPEN", approverId: null, fallbackReason: "missing_direct_manager" });
assert.deepEqual(decideInitialApproval(true, "\u200B\u2060"), { status: "OPEN", approverId: null, fallbackReason: "missing_direct_manager" });
assert.deepEqual(decideInitialApproval(true, " manager\u200B-1 "), { status: "PENDING_APPROVAL", approverId: "manager-1", fallbackReason: null });
assert.throws(() => decideInitialApproval(true, 123), /invalid_approver_format/);
assert.throws(() => decideInitialApproval(true, "\uD800"), /invalid_approver_format/);
assert.doesNotThrow(() => decideInitialApproval(false, 123));
assert.doesNotThrow(() => decideInitialApproval(false, "\uD800"));
