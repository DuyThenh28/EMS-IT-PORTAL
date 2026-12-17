import assert from "node:assert/strict";
import {
  canLinkAssetToRequest,
  canUseAssetCapability,
  canViewAssetGraphScope,
  isExpectedManagerEmail,
  isExpectedSeniorManagerEmail,
  normalizeAssetNotificationLimit,
  normalizeApprovalIp,
  STALE_ASSET_NOTIFICATION_ERROR,
  stripApprovalSecrets,
} from "./assets";

const request = { requesterId: "requester", assigneeId: null, departmentId: "dept-a" };

assert.equal(canLinkAssetToRequest({
  id: "admin",
  role: "ADMIN",
  email: "admin@example.test",
  name: "Admin",
  extraRoles: [],
}, request), true);

assert.equal(canLinkAssetToRequest({
  id: "agent",
  role: "AGENT",
  departmentId: "dept-a",
  email: "agent@example.test",
  name: "Agent",
  extraRoles: [],
}, request), false);

assert.equal(canLinkAssetToRequest({
  id: "it",
  role: "IT",
  departmentId: "dept-a",
  email: "it@example.test",
  name: "IT",
  extraRoles: [],
}, request), true);

assert.equal(canLinkAssetToRequest({
  id: "it",
  role: "IT",
  departmentId: "dept-b",
  email: "it@example.test",
  name: "IT",
  extraRoles: [],
}, request), false);

for (const capability of ["inventory", "directory", "transfer-read", "transfer-write", "it-approval"] as const) {
  assert.equal(canUseAssetCapability("AGENT", capability), false);
  assert.equal(canUseAssetCapability("IT", capability), true);
  assert.equal(canUseAssetCapability("ADMIN", capability), true);
}
assert.equal(canUseAssetCapability("DEPT_ADMIN", "inventory"), true);
assert.equal(canUseAssetCapability("DEPT_ADMIN", "transfer-read"), true);
assert.equal(canUseAssetCapability("DEPT_ADMIN", "transfer-write"), true);
assert.equal(canUseAssetCapability("SECURITY", "transfer-read"), true);
assert.equal(canUseAssetCapability("SECURITY", "inventory"), false);
assert.equal(canUseAssetCapability("SECURITY", "it-approval"), false);

assert.equal(canViewAssetGraphScope("ADMIN", null, []), true);
assert.equal(canViewAssetGraphScope("IT", "org-a", ["org-a", "loc-a"]), true);
assert.equal(canViewAssetGraphScope("IT", "org-a", ["org-b", "loc-b"]), false);
assert.equal(canViewAssetGraphScope("IT", null, ["org-a"]), false);
assert.equal(canViewAssetGraphScope("AGENT", "org-a", ["org-a"]), false);
assert.match(STALE_ASSET_NOTIFICATION_ERROR, /manual review/i);
assert.equal(normalizeApprovalIp("::ffff:192.0.2.10"), "192.0.2.10");
assert.equal(normalizeApprovalIp("[::1]"), "127.0.0.1");
assert.equal(normalizeApprovalIp("  203.0.113.5, 10.0.0.1  "), "203.0.113.5");
assert.equal(normalizeApprovalIp(undefined), "unknown");
assert.equal(normalizeAssetNotificationLimit(10), 10);
assert.equal(normalizeAssetNotificationLimit(-1), 10);
assert.equal(normalizeAssetNotificationLimit(Number.NaN), 10);
assert.equal(normalizeAssetNotificationLimit(500), 50);

assert.equal(isExpectedManagerEmail({ managerEmail: "Manager@Example.com" }, "manager@example.com"), true);
assert.equal(isExpectedManagerEmail({ managerEmail: "Manager@Example.com" }, "other@example.com"), false);
assert.equal(isExpectedSeniorManagerEmail({ email: "Senior.Manager@Example.com", name: "Senior Manager" }, "senior.manager@example.com"), true);
assert.equal(isExpectedSeniorManagerEmail({ email: "Senior.Manager@Example.com", name: "Senior Manager" }, "manager@example.com"), false);
assert.equal(isExpectedSeniorManagerEmail(null, "senior.manager@example.com"), false);
assert.deepEqual(stripApprovalSecrets({
  id: "transfer-1",
  approvalToken: "manager-token",
  approvalTokenExpiresAt: new Date("2026-01-01T00:00:00.000Z"),
  itApprovalToken: "it-token",
  itApprovalTokenExpiresAt: new Date("2026-01-01T00:00:00.000Z"),
  managerEmail: "manager@example.com",
  status: "PENDING_APPROVAL",
}), {
  id: "transfer-1",
  status: "PENDING_APPROVAL",
});
