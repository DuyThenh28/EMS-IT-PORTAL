import assert from "node:assert/strict";
import {
  DEFAULT_SLA_POLICY,
  getSlaRespondHours,
  getSlaResolveHours,
  validateSlaPolicyValues,
} from "./sla-policy.service";
import { remainingBusinessMinutes } from "../lib/business-hours";

// 1. Test Priority SLA Hours Mapping
assert.equal(getSlaRespondHours(DEFAULT_SLA_POLICY, "CRITICAL"), 4);
assert.equal(getSlaResolveHours(DEFAULT_SLA_POLICY, "CRITICAL"), 8);

assert.equal(getSlaRespondHours(DEFAULT_SLA_POLICY, "HIGH"), 8);
assert.equal(getSlaResolveHours(DEFAULT_SLA_POLICY, "HIGH"), 24);

assert.equal(getSlaRespondHours(DEFAULT_SLA_POLICY, "MEDIUM"), 24);
assert.equal(getSlaResolveHours(DEFAULT_SLA_POLICY, "MEDIUM"), 72);

assert.equal(getSlaRespondHours(DEFAULT_SLA_POLICY, "LOW"), 72);
assert.equal(getSlaResolveHours(DEFAULT_SLA_POLICY, "LOW"), 120);

// Case insensitive priority check
assert.equal(getSlaRespondHours(DEFAULT_SLA_POLICY, "critical"), 4);
assert.equal(getSlaResolveHours(DEFAULT_SLA_POLICY, "high"), 24);

// 2. Test SLA Deadline Formula: createdAt + respondH * 3600000 + accumulatedHoldMs
const baseTime = new Date("2026-09-08T08:00:00.000Z");

// CRITICAL request without hold
const critRespondDeadlineNoHold = new Date(baseTime.getTime() + 4 * 3600000);
const critResolveDeadlineNoHold = new Date(baseTime.getTime() + 8 * 3600000);
assert.equal(critRespondDeadlineNoHold.toISOString(), "2026-09-08T12:00:00.000Z");
assert.equal(critResolveDeadlineNoHold.toISOString(), "2026-09-08T16:00:00.000Z");

// CRITICAL request with 2 hours hold (7,200,000 ms)
const holdMs = 2 * 3600000;
const critRespondDeadlineWithHold = new Date(baseTime.getTime() + 4 * 3600000 + holdMs);
const critResolveDeadlineWithHold = new Date(baseTime.getTime() + 8 * 3600000 + holdMs);
assert.equal(critRespondDeadlineWithHold.toISOString(), "2026-09-08T14:00:00.000Z");
assert.equal(critResolveDeadlineWithHold.toISOString(), "2026-09-08T18:00:00.000Z");

// 3. Test Hold Duration Calculation
const holdStart = new Date("2026-09-08T10:00:00.000Z");
const holdResume = new Date("2026-09-08T12:00:00.000Z");
const elapsedHoldMinutes = remainingBusinessMinutes(holdStart, holdResume);
assert.equal(elapsedHoldMinutes, 120);
assert.equal(elapsedHoldMinutes * 60 * 1000, 7200000);

// 4. Test Policy Validation Constraints
assert.doesNotThrow(() => validateSlaPolicyValues(DEFAULT_SLA_POLICY));

// Test invalid ordering: respond > resolve should fail
assert.throws(
  () => validateSlaPolicyValues({ ...DEFAULT_SLA_POLICY, criticalRespondH: 10, criticalResolveH: 5 }),
  /SLA phản hồi của critical không được lớn hơn SLA xử lý/
);

// Test non-ascending priority escalation: Critical > High should fail
assert.throws(
  () => validateSlaPolicyValues({ ...DEFAULT_SLA_POLICY, criticalRespondH: 10, criticalResolveH: 12, highRespondH: 5, highResolveH: 15 }),
  /SLA phải tăng dần từ Critical đến Low/
);

console.log("✓ SLA Calculation selfcheck passed successfully.");
