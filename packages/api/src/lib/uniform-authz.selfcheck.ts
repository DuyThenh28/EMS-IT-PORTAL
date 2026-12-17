/**
 * Kiểm thử phân quyền module đồng phục (BR-01, BR-32, BR-35).
 * Chạy: pnpm --filter @ctd/api check:uniform
 */
import assert from "node:assert/strict";
import {
  canApproveUniformLines,
  canConfirmReceipt,
  canCreateUniformRequest,
  canViewAsHc,
  canEditUniformRequest,
  canViewUniformRequest,
  canViewUniformReports,
  hasAnyUniformAccess,
  isEmployeeInScope,
  isUniformAdmin,
  isUniformHc,
  isUniformSecretary,
  resolveEmployeeScope,
  type UniformActor,
} from "./uniform-authz";

function actor(over: Partial<UniformActor> = {}): UniformActor {
  return { userId: "u-1", coreRole: "USER", uniformRoles: [], scopes: [], ...over };
}

const plainUser = actor();
const secretary = actor({ userId: "u-sec", uniformRoles: ["SECRETARY"] });
const hc = actor({ userId: "u-hc", uniformRoles: ["HC"] });
const manager = actor({ userId: "u-mgr", uniformRoles: ["MANAGER"] });
const hcHead = actor({ userId: "u-tphc", uniformRoles: ["HC_HEAD"] });
const emsAdmin = actor({ userId: "u-adm", coreRole: "ADMIN" });
const emsIt = actor({ userId: "u-it", coreRole: "IT" });

// ─── Thang vai trò ───────────────────────────────────────────────────────────

assert.equal(isUniformAdmin(emsAdmin), true, "ADMIN của EMS là quản trị module");
assert.equal(isUniformAdmin(emsIt), true, "IT của EMS là quản trị module");
assert.equal(isUniformAdmin(hc), false, "HC không phải quản trị");
assert.equal(isUniformAdmin(plainUser), false);

assert.equal(isUniformHc(hc), true);
assert.equal(isUniformHc(emsAdmin), true, "admin bao hàm HC");
assert.equal(isUniformHc(secretary), false);
assert.equal(isUniformHc(plainUser), false);

assert.equal(isUniformSecretary(secretary), true);
assert.equal(isUniformSecretary(hc), true, "HC cũng tạo được yêu cầu");
assert.equal(isUniformSecretary(plainUser), false);

assert.equal(canViewUniformReports(manager), true);
assert.equal(canViewUniformReports(hc), true);
assert.equal(canViewUniformReports(secretary), false, "thư ký không xem báo cáo tổng");
assert.equal(canViewUniformReports(plainUser), false);

assert.equal(hasAnyUniformAccess(plainUser), false, "người ngoài module không vào được");
assert.equal(hasAnyUniformAccess(manager), true);
assert.equal(hasAnyUniformAccess(emsAdmin), true);

// ─── Trưởng phòng HC (27/10/2026): xem như HC, không thao tác gì ────────────

assert.equal(canViewAsHc(hcHead), true);
assert.equal(canViewAsHc(hc), true);
assert.equal(canViewAsHc(secretary), false);
assert.equal(isUniformHc(hcHead), false, "TP HC không chốt / cấp / sửa kho");
assert.equal(isUniformSecretary(hcHead), false, "TP HC không tạo yêu cầu");
assert.equal(canCreateUniformRequest(hcHead), false);
assert.equal(canApproveUniformLines(hcHead), false);
assert.equal(canViewUniformReports(hcHead), true);
assert.equal(resolveEmployeeScope(hcHead).all, true, "TP HC tra cứu được mọi nhân viên");
assert.equal(canViewUniformRequest(hcHead, { createdById: "u-sec", secretaryUserId: "u-sec" }), true);
assert.equal(canEditUniformRequest(hcHead, { createdById: "u-sec", status: "DRAFT" }), false);
assert.equal(canConfirmReceipt(hcHead, { createdById: "u-sec", secretaryUserId: "u-sec" }), false);

// ─── BR-32: chỉ HC chốt số lượng, thư ký chỉ đề xuất ────────────────────────

assert.equal(canApproveUniformLines(hc), true);
assert.equal(canApproveUniformLines(emsAdmin), true);
assert.equal(canApproveUniformLines(secretary), false, "BR-32: thư ký KHÔNG được chốt số lượng");
assert.equal(canApproveUniformLines(plainUser), false);

// ─── Xem / sửa yêu cầu ───────────────────────────────────────────────────────

const ownRequest = { createdById: "u-sec", status: "DRAFT" };
const otherRequest = { createdById: "u-other", status: "DRAFT" };

assert.equal(canViewUniformRequest(secretary, ownRequest), true);
assert.equal(canViewUniformRequest(secretary, otherRequest), false, "thư ký không xem yêu cầu người khác");
assert.equal(canViewUniformRequest(hc, otherRequest), true, "HC xem mọi yêu cầu");
assert.equal(canViewUniformRequest(plainUser, ownRequest), false);
assert.equal(canViewUniformRequest(secretary, { createdById: null }), false, "dữ liệu hỏng ⇒ từ chối");
assert.equal(canViewUniformRequest(secretary, { createdById: "   " }), false);

// Admin/HC tạo giùm: thư ký được GÁN phụ trách phải xem và xác nhận nhận hàng được.
const onBehalfRequest = { createdById: "u-admin", secretaryUserId: "u-sec", status: "COMPLETED" };
assert.equal(canViewUniformRequest(secretary, onBehalfRequest), true, "thư ký được gán xem yêu cầu tạo giùm");
assert.equal(canConfirmReceipt(secretary, onBehalfRequest), true, "thư ký được gán xác nhận đã nhận");
assert.equal(canViewUniformRequest(secretary, { ...onBehalfRequest, secretaryUserId: "u-other" }), false);
assert.equal(canEditUniformRequest(secretary, { ...onBehalfRequest, status: "DRAFT" }), false, "sửa vẫn chỉ người tạo");

assert.equal(canEditUniformRequest(secretary, ownRequest), true);
assert.equal(canEditUniformRequest(secretary, otherRequest), false);
assert.equal(
  canEditUniformRequest(secretary, { createdById: "u-sec", status: "SUBMITTED" }),
  false,
  "đã gửi rồi thì không sửa được nữa",
);
assert.equal(canEditUniformRequest(hc, ownRequest), false, "HC không sửa yêu cầu của thư ký khác");

// ─── BR-35: xác nhận đã nhận ─────────────────────────────────────────────────

assert.equal(canConfirmReceipt(secretary, ownRequest), true);
assert.equal(canConfirmReceipt(secretary, otherRequest), false);
assert.equal(canConfirmReceipt(hc, otherRequest), false, "HC là bên giao — không xác nhận thay thư ký");
// 12/10/2026: HC tự tạo cho mình / người chưa có tài khoản ⇒ HC là thư ký phụ trách ⇒ xác nhận được.
assert.equal(canConfirmReceipt(hc, { createdById: "u-hc", secretaryUserId: "u-hc" }), true, "HC là thư ký phụ trách");
assert.equal(canConfirmReceipt(hc, { createdById: "u-hc", secretaryUserId: null }), true, "không ghi thư ký ⇒ người tạo nhận");
assert.equal(canConfirmReceipt(hc, { createdById: "u-hc", secretaryUserId: "u-sec" }), false, "HC tạo giùm thư ký khác ⇒ không bấm thay");

// ─── Tuyển dụng (HC 12/10/2026) ──────────────────────────────────────────────
{
  const authz = require("./uniform-authz") as typeof import("./uniform-authz");
  const recruiter = actor({ userId: "u-td", uniformRoles: ["RECRUITER"] as any });
  assert.ok(authz.isUniformSecretary(recruiter), "Tuyển dụng tạo yêu cầu như thư ký");
  assert.ok(authz.isRecruiterOnly(recruiter));
  assert.ok(!authz.isRecruiterOnly(actor({ userId: "x", uniformRoles: ["RECRUITER", "SECRETARY"] as any })), "kiêm thư ký ⇒ không giới hạn thử việc");
  assert.ok(!authz.isRecruiterOnly(hc));
  assert.equal(canConfirmReceipt(recruiter, { createdById: "u-td", secretaryUserId: "u-td" }), true, "Tuyển dụng xác nhận yêu cầu mình tạo");
  assert.equal(canConfirmReceipt(recruiter, { createdById: "u-other" }), false);
}

// ─── BR-01: phạm vi nhìn nhân viên ───────────────────────────────────────────

// HC / admin thấy tất cả.
assert.deepEqual(resolveEmployeeScope(hc), { all: true, orgIds: [], deptNames: [] });
assert.deepEqual(resolveEmployeeScope(emsAdmin), { all: true, orgIds: [], deptNames: [] });

// 🔴 Thư ký chưa được gán phạm vi ⇒ KHÔNG thấy ai. Mặc định đóng.
const noScope = resolveEmployeeScope(secretary);
assert.deepEqual(noScope, { all: false, orgIds: [], deptNames: [] });
assert.equal(isEmployeeInScope(noScope, { orgStructureId: "org-1" }), false, "chưa gán phạm vi ⇒ không thấy ai");

// Gán theo org.
const orgScope = resolveEmployeeScope(actor({
  uniformRoles: ["SECRETARY"],
  scopes: [{ scopeType: "ORG", scopeValue: "org-1" }, { scopeType: "ORG", scopeValue: "org-2" }],
}));
assert.deepEqual(orgScope.orgIds, ["org-1", "org-2"]);
assert.equal(isEmployeeInScope(orgScope, { orgStructureId: "org-1" }), true);
assert.equal(isEmployeeInScope(orgScope, { orgStructureId: "org-9" }), false);
assert.equal(isEmployeeInScope(orgScope, { orgStructureId: null }), false);

// Gán theo tên phòng ban (text tự do của AssetEmployee.department).
const deptScope = resolveEmployeeScope(actor({
  uniformRoles: ["SECRETARY"],
  scopes: [{ scopeType: "DEPT_NAME", scopeValue: "Phòng Hành chính" }],
}));
assert.equal(isEmployeeInScope(deptScope, { department: "Phòng Hành chính" }), true);
assert.equal(isEmployeeInScope(deptScope, { department: "Phòng Nhân sự" }), false);
// Khoảng trắng thừa không được làm lệch kết quả.
assert.equal(
  isEmployeeInScope(
    resolveEmployeeScope(actor({ uniformRoles: ["SECRETARY"], scopes: [{ scopeType: "DEPT_NAME", scopeValue: "  Phòng Hành chính  " }] })),
    { department: "Phòng Hành chính" },
  ),
  true,
);

// Phạm vi ALL gán cho thư ký.
const allScope = resolveEmployeeScope(actor({
  uniformRoles: ["SECRETARY"],
  scopes: [{ scopeType: "ALL", scopeValue: "*" }],
}));
assert.equal(allScope.all, true);
assert.equal(isEmployeeInScope(allScope, { orgStructureId: "bất kỳ" }), true);

// Giá trị rỗng hoặc loại lạ bị bỏ qua, không được biến thành "thấy tất cả".
const junkScope = resolveEmployeeScope(actor({
  uniformRoles: ["SECRETARY"],
  scopes: [{ scopeType: "ORG", scopeValue: "" }, { scopeType: "LA_GI_DO", scopeValue: "x" }],
}));
assert.deepEqual(junkScope, { all: false, orgIds: [], deptNames: [] });
assert.equal(isEmployeeInScope(junkScope, { orgStructureId: "x" }), false);

// Trùng lặp bị gộp.
const dupScope = resolveEmployeeScope(actor({
  uniformRoles: ["SECRETARY"],
  scopes: [{ scopeType: "ORG", scopeValue: "org-1" }, { scopeType: "ORG", scopeValue: "org-1" }],
}));
assert.deepEqual(dupScope.orgIds, ["org-1"]);

console.log("✅ uniform-authz.selfcheck: tất cả kiểm tra đều đạt");

// ─── Khoá dự án (phạm vi "cả dự án", Thy 03/10/2026) ───────────────────────────
{
  const { projectKeyOf } = require("./uniform-project") as typeof import("./uniform-project");
  const champ = "UNC|CHAMPARAMA RESORT & SPA";
  for (const n of [
    "UNC|CHAMPARAMA RESORT & SPA",
    "UNC|CHAMPARAMA RESORT & SPA_HIỆN  TRƯỜNG",
    "UNC|CHAMPARAMA RESORT & SPA|MEP_HIỆN TRƯỜNG 1",
    "UNC|Champarama Resort & Spa_VĂN PHÒNG",
  ]) assert.equal(projectKeyOf(n), champ, n);
  assert.equal(projectKeyOf("CTD|BÃI ĐẤT ĐỎ|S5-S6-S7-S12_VĂN PHÒNG 1"), "CTD|BÃI ĐẤT ĐỎ");
  assert.equal(projectKeyOf("INFRASTRUCTURE & OPERATIONS (I&O)"), null); // phòng ban trụ sở
  assert.equal(projectKeyOf("BU2|D.CEO"), null);
  assert.equal(projectKeyOf("Champarama Resort & spa"), null); // đơn vị nhập từ file HC
  assert.equal(projectKeyOf(null), null);
}

// ─── Nhánh / cụm (phạm vi thư ký theo cụm, Thy 05/10/2026) ─────────────────────
{
  const { nodeKeyOf, inNode, normalizeNodeKey } = require("./uniform-project") as typeof import("./uniform-project");
  assert.equal(nodeKeyOf("CTD|GLOBAL CITY|CT 8, CT9_VĂN PHÒNG"), "CTD|GLOBAL CITY|CT 8, CT9");
  assert.equal(nodeKeyOf("CTD|GLOBAL CITY|CT7|PHẦN THÂN|MEP_OFFICE"), "CTD|GLOBAL CITY|CT7|PHẦN THÂN|MEP");
  assert.equal(nodeKeyOf("UNC|CHAMPARAMA RESORT & SPA_VĂN PHÒNG"), "UNC|CHAMPARAMA RESORT & SPA");
  // Cụm CT7 phần thân gồm cả MEP bên dưới; không gồm CT5; cả dự án gồm mọi cụm.
  assert.ok(inNode("CTD|GLOBAL CITY|CT7|PHẦN THÂN|MEP_OFFICE", "CTD|GLOBAL CITY|CT7|PHẦN THÂN"));
  assert.ok(!inNode("CTD|GLOBAL CITY|CT5_VĂN PHÒNG", "CTD|GLOBAL CITY|CT7"));
  assert.ok(inNode("CTD|GLOBAL CITY|CT5_HIỆN TRƯỜNG", "CTD|GLOBAL CITY"));
  // "CT5" không được khớp nhầm "CT50".
  assert.ok(!inNode("CTD|GLOBAL CITY|CT50", "CTD|GLOBAL CITY|CT5"));
  assert.equal(normalizeNodeKey("ctd|global city|ct5"), "CTD|GLOBAL CITY|CT5");
  assert.equal(normalizeNodeKey("BU2|D.CEO"), null);
}

// ─── Nhân viên công trường soạn nháp giùm thư ký (07/10/2026) ────────────────
{
  const authz = require("./uniform-authz") as typeof import("./uniform-authz");
  const helper = { userId: "u-qs", coreRole: "USER", uniformRoles: [], scopes: [{ scopeType: "ORG", scopeValue: "ORG-CT" }], siteHelper: { project: "UNC|CHAMPARAMA RESORT & SPA" } } as import("./uniform-authz").UniformActor;
  assert.ok(authz.isSiteHelper(helper));
  assert.ok(authz.hasAnyUniformAccess(helper), "QS vào được module");
  assert.ok(authz.canCreateUniformRequest(helper), "QS soạn được nháp");
  assert.ok(!authz.isUniformSecretary(helper), "QS KHÔNG phải thư ký ⇒ không gửi HC");
  assert.ok(!authz.isUniformHc(helper));
  assert.ok(!authz.canViewUniformReports(helper), "QS không xem báo cáo");
  // Chỉ thấy yêu cầu do chính mình soạn; không xác nhận nhận hàng thay thư ký.
  assert.ok(authz.canViewUniformRequest(helper, { createdById: "u-qs", secretaryUserId: "u-tk" }));
  assert.ok(!authz.canViewUniformRequest(helper, { createdById: "u-tk", secretaryUserId: "u-tk" }));
  assert.ok(!authz.canConfirmReceipt(helper, { createdById: "u-qs", secretaryUserId: "u-tk" }));
  assert.deepEqual(authz.resolveEmployeeScope(helper), { all: false, orgIds: ["ORG-CT"], deptNames: [] });
  // Có vai trò đồng phục ⇒ không còn là QS (vai trò thật được ưu tiên).
  assert.ok(!authz.isSiteHelper({ ...helper, uniformRoles: ["SECRETARY"] } as typeof helper));
  // Không thuộc dự án nào ⇒ vẫn bị chặn khỏi module.
  assert.ok(!authz.hasAnyUniformAccess({ ...helper, siteHelper: null }));
  console.log("✅ uniform-authz.selfcheck (nhân viên công trường): đạt");
}
