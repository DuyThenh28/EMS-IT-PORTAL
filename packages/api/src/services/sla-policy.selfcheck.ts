import assert from "node:assert/strict";
import {
  DEFAULT_SLA_POLICY,
  normalizeSlaPolicyScope,
  slaPolicyStatus,
  validateSlaPolicyValues,
} from "./sla-policy.service";
import { AppError } from "../lib/app-error";

assert.equal(normalizeSlaPolicyScope("company"), "company");
assert.equal(normalizeSlaPolicyScope("department"), "department");
assert.equal(normalizeSlaPolicyScope("catalog"), "catalog");
assert.throws(() => normalizeSlaPolicyScope("request"), AppError);

assert.deepEqual(validateSlaPolicyValues(DEFAULT_SLA_POLICY), DEFAULT_SLA_POLICY);
assert.throws(() => validateSlaPolicyValues({ ...DEFAULT_SLA_POLICY, criticalRespondH: 9 }), AppError);
assert.throws(() => validateSlaPolicyValues({ ...DEFAULT_SLA_POLICY, highResolveH: 7 }), AppError);
assert.throws(() => validateSlaPolicyValues({ ...DEFAULT_SLA_POLICY, lowResolveH: 0 }), AppError);

assert.equal(slaPolicyStatus(true), "OVERRIDE");
assert.equal(slaPolicyStatus(false, "Toàn bộ công ty"), "INHERITED");
assert.equal(slaPolicyStatus(false), "DEFAULT");
