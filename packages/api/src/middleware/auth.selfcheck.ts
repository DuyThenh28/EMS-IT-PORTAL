import assert from "node:assert/strict";
import { hasDuplicateSensitiveAuthHeaders, normalizeRole } from "./auth";
import { isAgentRole, isITRole } from "../lib/roles";

assert.equal(normalizeRole(" admin "), "ADMIN");
assert.equal(normalizeRole("it"), "IT");
assert.equal(normalizeRole("ＡＤＭＩＮ"), "ADMIN");
assert.equal(isAgentRole("it"), true);
assert.equal(isITRole("it"), true);
assert.equal(isITRole("agent"), false);
assert.equal(hasDuplicateSensitiveAuthHeaders({ headers: { "x-user-id": ["a", "b"] } }), true);
assert.equal(hasDuplicateSensitiveAuthHeaders({ headers: { "X-User-Id": ["a", "b"] } }), true);
assert.equal(hasDuplicateSensitiveAuthHeaders({ headers: { "x-internal-secret": ["a", "b"] } }), true);
assert.equal(hasDuplicateSensitiveAuthHeaders({ headers: { "x-user-id": "a", "x-user-role": "USER" } }), false);
