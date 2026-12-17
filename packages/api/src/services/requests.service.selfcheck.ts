import assert from "node:assert/strict";
import { canAcceptResolvedRequest, canCloseRequest, isAdminRole } from "../lib/request-close-policy";
import { activeCatalogItemWhere } from "../lib/catalog-item";
import { resolveFirstDepartmentId, resolveRequesterDepartmentId } from "../lib/request-department";
import { validateCatalogFormData } from "../lib/request-form-data";

assert.equal(canCloseRequest({ assigneeId: "agent-1" }, "admin-1", "ADMIN"), true);
assert.equal(canCloseRequest({ assigneeId: "agent-1" }, "admin-1", " admin "), true);
assert.equal(canCloseRequest({ assigneeId: "agent-1" }, "agent-1", "AGENT"), true);
assert.equal(canCloseRequest({ assigneeId: "agent-1" }, " agent-1 ", "AGENT"), true);
assert.equal(canCloseRequest({ assigneeId: " agent-1 " }, "agent-1", "AGENT"), true);
assert.equal(canCloseRequest({ assigneeId: "agent-1" }, "agent-1", "IT"), true);
assert.equal(canCloseRequest({ assigneeId: "agent-1" }, "agent-1", "USER"), false);
assert.equal(canCloseRequest({ assigneeId: "agent-2" }, "agent-1", "AGENT"), false);
assert.equal(canCloseRequest({ assigneeId: "agent-1" }, undefined, "AGENT"), false);
assert.equal(canCloseRequest({ assigneeId: 123 }, "agent-1", "AGENT"), false);
assert.equal(isAdminRole("SUPER_ADMIN"), false);

assert.equal(canAcceptResolvedRequest({ requesterId: "requester-1" }, "requester-1"), true);
assert.equal(canAcceptResolvedRequest({ requesterId: " requester-1 " }, "requester-1"), true);
assert.equal(canAcceptResolvedRequest({ requesterId: "REQUESTER-1" }, "requester-1"), false);
assert.equal(canAcceptResolvedRequest({ requesterId: "requester-2" }, "requester-1"), false);
assert.equal(canAcceptResolvedRequest({ requesterId: undefined }, "requester-1"), false);
assert.equal(canAcceptResolvedRequest({ requesterId: "requester-1" }, " "), false);

assert.equal(resolveRequesterDepartmentId("dept-user", "dept-manager"), "dept-user");
assert.equal(resolveRequesterDepartmentId(null, "dept-manager"), "dept-manager");
assert.equal(resolveRequesterDepartmentId(" \u200B ", " dept-manager "), "dept-manager");
assert.equal(resolveRequesterDepartmentId(null, null), null);
assert.equal(resolveFirstDepartmentId(null, " ", "pa-dept", "user-dept"), "pa-dept");
assert.equal(resolveFirstDepartmentId("pa-requester", "pa-manager", "user-dept"), "pa-requester");
assert.deepEqual(activeCatalogItemWhere("catalog-1"), { id: "catalog-1", isActive: true });

const catalogSchema = [
  { key: "assetTag", label: "Mã tài sản", type: "text", required: true },
  { key: "impact", label: "Mức ảnh hưởng", type: "select", options: ["LOW", "HIGH"], required: true },
  { key: "needVpn", label: "Cần VPN", type: "checkbox" },
  { key: "startDate", label: "Ngày bắt đầu", type: "date" },
] as const;

assert.deepEqual(
  validateCatalogFormData({ assetTag: "  LAP-01 ", impact: "HIGH", needVpn: true, startDate: "2026-07-09" }, catalogSchema),
  { assetTag: "LAP-01", impact: "HIGH", needVpn: true, startDate: "2026-07-09" },
);
assert.deepEqual(validateCatalogFormData({ needVpn: false }, [{ key: "needVpn", label: "Cần VPN", type: "checkbox" }]), { needVpn: false });
assert.deepEqual(validateCatalogFormData({}, [{ key: "note", label: "Ghi chú", type: "text" }]), {});
assert.deepEqual(validateCatalogFormData({ impact: "HIGH" }, [{ key: "impact", label: "Mức ảnh hưởng", type: "select", options: [" HIGH ", "LOW"] }]), { impact: "HIGH" });

assert.throws(() => validateCatalogFormData({ impact: "HIGH" }, catalogSchema), /Mã tài sản là bắt buộc/);
assert.throws(() => validateCatalogFormData({ assetTag: "A", impact: "MEDIUM" }, catalogSchema), /Mức ảnh hưởng không nằm trong danh sách/);
assert.throws(() => validateCatalogFormData({ assetTag: "A", impact: "HIGH", extra: "no" }, catalogSchema), /Trường không được phép/);
assert.throws(() => validateCatalogFormData({ assetTag: "A", impact: "HIGH", needVpn: "true" }, catalogSchema), /Cần VPN phải là true\/false/);
assert.throws(() => validateCatalogFormData({ assetTag: "A", impact: "HIGH", startDate: "2026-02-31" }, catalogSchema), /Ngày bắt đầu không hợp lệ/);
