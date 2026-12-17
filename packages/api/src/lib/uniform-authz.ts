/**
 * Phân quyền module đồng phục — viết theo đúng pattern lib/request-authz.ts.
 *
 * ⚠️ VÌ SAO KHÔNG DÙNG User.extraRoles
 * middleware/auth.ts:24 khai VALID_ROLES = 6 giá trị cứng và lọc extraRoles qua đó:
 *     extraRoles = raw.split(",").map(normalizeRole).filter(r => VALID_ROLES.has(r))
 * api-proxy-policy.ts:3 lọc lần nữa qua VALID_PROXY_ROLES. Giá trị như
 * "UNIFORM_SECRETARY" sẽ bị loại bỏ IM LẶNG — không báo lỗi, chỉ đơn giản biến mất,
 * và mọi kiểm tra quyền sẽ trả false mà không ai hiểu vì sao.
 *
 * Vai trò của module vì vậy nằm ở bảng uniform_role_assignments. Đổi lại phải tự
 * nạp — dùng loadUniformActor() một lần ở đầu mỗi route.
 *
 * Quy tắc phạm vi: BR-01 — thư ký chỉ nhìn thấy nhân viên thuộc phạm vi được gán
 * (phòng ban và/hoặc công trường). Phạm vi lưu ở bảng riêng, KHÔNG suy ra từ dữ
 * liệu nhân sự.
 */
import { isAdminRole, normalizeRole } from "./roles";
import { SCOPE_TYPE, UNIFORM_ROLE, type UniformRole } from "./uniform-constants";
import { prisma } from "./prisma";

export interface UniformScopeRow {
  scopeType: string;
  scopeValue: string;
}

/** Ảnh chụp quyền của người đang thao tác, nạp một lần cho mỗi request HTTP. */
export interface UniformActor {
  userId: string;
  /** Vai trò lõi của EMS (ADMIN / IT / AGENT / USER / ...). */
  coreRole: string;
  /** Vai trò trong module, đọc từ uniform_role_assignments. */
  uniformRoles: UniformRole[];
  scopes: UniformScopeRow[];
  /**
   * NHÂN VIÊN CÔNG TRƯỜNG soạn nháp giùm thư ký (Thy 07/10/2026 — HC: thư ký hay nhờ QS tạo giùm).
   * Không cần ai gán: người KHÔNG có vai trò đồng phục nào, email đăng nhập khớp một nhân viên đang
   * làm trên Workday thuộc một dự án ⇒ phạm vi = đúng dự án đó (`scopes` đã mở thành các đơn vị).
   * Chỉ được: tìm nhân viên dự án mình, xem định mức để soạn, TẠO NHÁP (bắt buộc chọn thư ký phụ
   * trách), xem / huỷ nháp của chính mình. KHÔNG gửi HC, không xác nhận nhận hàng, không đổi size.
   */
  siteHelper?: { project: string } | null;
  /**
   * MAIL NHÓM (30/10/2026): tài khoản mail nhóm + các thành viên khác của nhóm người này thuộc về. Yêu cầu do
   * họ tạo / phụ trách coi như của chính người này — team thay nhau xem, xác nhận nhận hàng khi ai vắng.
   */
  peerUserIds?: string[];
  /**
   * Phạm vi THƯ KÝ (trước khi cộng khối văn phòng của vai trò Tuyển dụng). Tuyển dụng kiêm thư ký (vd mail nhóm
   * Tuyển dụng gán thêm các site chưa có thư ký — 30/10/2026): khối VP chỉ lo đợt thử việc, đợt chính thức chỉ
   * trong phạm vi thư ký. undefined = không có vai trò Tuyển dụng ⇒ dùng `scopes`.
   */
  secretaryScopes?: UniformScopeRow[];
}

/** Phạm vi cho đợt CHÍNH THỨC — bỏ phần khối VP mà vai trò Tuyển dụng tự có (chỉ dành cho thử việc). */
export function resolveOfficialScope(actor: UniformActor): EmployeeScopeFilter {
  return resolveEmployeeScope(actor.secretaryScopes ? { ...actor, scopes: actor.secretaryScopes } : actor);
}

/** Người này + mail nhóm + bạn cùng nhóm — "yêu cầu của tôi" tính theo cả tập này. */
export function ownerIdsOf(actor: UniformActor): string[] {
  return [actor.userId, ...(actor.peerUserIds ?? [])];
}

/** ADMIN / IT của EMS được coi là quản trị module — không cần gán thêm. */
export function isUniformAdmin(actor: UniformActor): boolean {
  return isAdminRole(actor.coreRole) || actor.uniformRoles.includes(UNIFORM_ROLE.ADMIN);
}

/**
 * Quyền quản lý phân quyền (roles & scopes) của module Đồng phục:
 * Cho phép nếu user có role chung của EMS là 'ADMIN' hoặc 'IT',
 * HOẶC nếu user có role trong module Đồng phục là 'ADMIN' hoặc 'HC'.
 */
export function canManageUniformRoles(actor: UniformActor): boolean {
  const core = normalizeRole(actor.coreRole);
  if (core === "ADMIN" || core === "IT") return true;
  return (
    actor.uniformRoles.includes(UNIFORM_ROLE.ADMIN) ||
    actor.uniformRoles.includes(UNIFORM_ROLE.HC)
  );
}

/** Hành chính: chốt số lượng, cấp phát, quản lý kho. Admin bao hàm HC. */
export function isUniformHc(actor: UniformActor): boolean {
  return isUniformAdmin(actor) || actor.uniformRoles.includes(UNIFORM_ROLE.HC);
}

/**
 * Xem được mọi thứ Hành chính xem (yêu cầu, hàng chờ, kho, báo cáo) — HC/admin và Trưởng phòng HC.
 * CHỈ dùng cho đường XEM; mọi thao tác ghi vẫn gác bằng isUniformHc.
 */
export function canViewAsHc(actor: UniformActor): boolean {
  return isUniformHc(actor) || actor.uniformRoles.includes(UNIFORM_ROLE.HC_HEAD);
}

/** Thư ký: tạo yêu cầu, xác nhận đã nhận. HC và Tuyển dụng cũng tạo được yêu cầu. */
export function isUniformSecretary(actor: UniformActor): boolean {
  return isUniformHc(actor) || isRequesterRole(actor);
}

/** Người tạo yêu cầu "thật" (không tính HC): Thư ký hoặc Tuyển dụng. */
export function isRequesterRole(actor: UniformActor): boolean {
  return actor.uniformRoles.includes(UNIFORM_ROLE.SECRETARY) || actor.uniformRoles.includes(UNIFORM_ROLE.RECRUITER);
}

/** Chỉ là Tuyển dụng (không kiêm Thư ký / HC) ⇒ chỉ tạo được đợt THỬ VIỆC. */
export function isRecruiterOnly(actor: UniformActor): boolean {
  return actor.uniformRoles.includes(UNIFORM_ROLE.RECRUITER)
    && !actor.uniformRoles.includes(UNIFORM_ROLE.SECRETARY)
    && !isUniformHc(actor);
}

/** Quản lý: chỉ xem báo cáo. */
export function canViewUniformReports(actor: UniformActor): boolean {
  return canViewAsHc(actor) || actor.uniformRoles.includes(UNIFORM_ROLE.MANAGER);
}

/** Nhân viên công trường soạn nháp giùm thư ký — xem UniformActor.siteHelper. */
export function isSiteHelper(actor: UniformActor): boolean {
  return !!actor.siteHelper && !isUniformAdmin(actor) && actor.uniformRoles.length === 0;
}

/** Được tạo yêu cầu: thư ký / HC (gửi được) hoặc nhân viên công trường (chỉ nháp). */
export function canCreateUniformRequest(actor: UniformActor): boolean {
  return isUniformSecretary(actor) || isSiteHelper(actor);
}

/** Có bất kỳ vai trò nào trong module không — dùng để gác cả nhóm route. */
export function hasAnyUniformAccess(actor: UniformActor): boolean {
  return isUniformAdmin(actor) || actor.uniformRoles.length > 0 || isSiteHelper(actor);
}

export interface EmployeeScopeFilter {
  all: boolean;
  orgIds: string[];
  deptNames: string[];
}

/**
 * Giải phạm vi nhìn nhân viên của một người.
 *
 * HC và admin thấy tất cả. Thư ký chỉ thấy trong phạm vi được gán; thư ký chưa
 * được gán phạm vi nào thì KHÔNG thấy ai — mặc định đóng, không phải mặc định mở.
 */
export function resolveEmployeeScope(actor: UniformActor): EmployeeScopeFilter {
  if (canViewAsHc(actor)) return { all: true, orgIds: [], deptNames: [] };

  const orgIds: string[] = [];
  const deptNames: string[] = [];
  let all = false;

  for (const scope of actor.scopes) {
    const type = (scope.scopeType ?? "").trim().toUpperCase();
    const value = (scope.scopeValue ?? "").normalize("NFKC").trim();
    if (type === SCOPE_TYPE.ALL) { all = true; continue; }
    if (!value) continue;
    if (type === SCOPE_TYPE.ORG) orgIds.push(value);
    else if (type === SCOPE_TYPE.DEPT_NAME) deptNames.push(value);
  }

  return { all, orgIds: [...new Set(orgIds)], deptNames: [...new Set(deptNames)] };
}

/**
 * Phạm vi xem BÁO CÁO (spec §3: "MANAGER — chỉ xem báo cáo trong phạm vi của mình").
 * HC / admin: toàn bộ. Quản lý được gán phạm vi (trang Phân quyền): chỉ các đơn vị
 * đó. Quản lý CHƯA gán phạm vi: toàn công ty — đúng như trang Phân quyền ghi
 * "Toàn quyền theo vai trò", để ban lãnh đạo không phải gán từng đơn vị.
 * (Khác thư ký: thư ký chưa gán phạm vi thì KHÔNG thấy ai.)
 */
export function resolveReportScope(actor: UniformActor): EmployeeScopeFilter {
  if (canViewAsHc(actor)) return { all: true, orgIds: [], deptNames: [] };
  const scope = resolveEmployeeScope(actor);
  if (!scope.all && scope.orgIds.length === 0 && scope.deptNames.length === 0) {
    return { all: true, orgIds: [], deptNames: [] };
  }
  return scope;
}

/** Khoá nhân viên (PA:<id>) thuộc phạm vi — null = không giới hạn. */
export async function employeeKeysInScope(scope: EmployeeScopeFilter): Promise<string[] | null> {
  if (scope.all) return null;
  const or = [
    ...(scope.orgIds.length ? [{ orgStructureId: { in: scope.orgIds } }] : []),
    ...(scope.deptNames.length ? [{ department: { in: scope.deptNames } }] : []),
  ];
  if (or.length === 0) return [];
  const rows = await prisma.assetEmployee.findMany({ where: { OR: or }, select: { id: true } });
  return rows.map((r) => `PA:${r.id}`);
}

/**
 * BR-01: chỉ thao tác nhân viên trong phạm vi (HC / admin: tất cả). Kiểm MỘT LẦN cho nhiều khoá —
 * dùng cho xem hồ sơ, xem điều chỉnh định mức, và TẠO YÊU CẦU (server tự kiểm, không tin ô tìm
 * kiếm ở giao diện — 07/10/2026). Khối Mắt Bão (MB:) không gắn đơn vị ⇒ ngoài phạm vi, trừ HC.
 * Trả danh sách khoá NGOÀI phạm vi (rỗng = hợp lệ).
 */
export async function employeesOutOfScope(actor: UniformActor, employeeKeys: string[]): Promise<string[]> {
  const scope = resolveEmployeeScope(actor);
  if (scope.all) return [];
  const keys = [...new Set(employeeKeys)];
  const paIds = keys.filter((k) => k.startsWith("PA:")).map((k) => k.slice(3));
  const rows = paIds.length
    ? await prisma.assetEmployee.findMany({ where: { id: { in: paIds } }, select: { id: true, orgStructureId: true, department: true } })
    : [];
  const ok = new Set(rows.filter((r) => isEmployeeInScope(scope, r)).map((r) => `PA:${r.id}`));
  return keys.filter((k) => !ok.has(k));
}

/** Nhân viên này có nằm trong phạm vi của người đang thao tác không. */
export function isEmployeeInScope(
  scope: EmployeeScopeFilter,
  employee: { orgStructureId?: string | null; department?: string | null },
): boolean {
  if (scope.all) return true;
  const orgId = (employee.orgStructureId ?? "").trim();
  if (orgId && scope.orgIds.includes(orgId)) return true;
  const dept = (employee.department ?? "").normalize("NFKC").trim();
  if (dept && scope.deptNames.includes(dept)) return true;
  return false;
}

export interface UniformRequestAccessShape {
  createdById: unknown;
  /** Thư ký phụ trách — khác người tạo khi HC/admin tạo giùm. */
  secretaryUserId?: unknown;
  status?: unknown;
}

/** Thư ký là người tạo HOẶC thư ký được gán phụ trách (yêu cầu tạo giùm). */
function isOwningSecretary(actor: UniformActor, request: UniformRequestAccessShape): boolean {
  if (!isUniformSecretary(actor)) return false;
  const ids = [request.createdById, request.secretaryUserId]
    .map((v) => (typeof v === "string" ? v.trim() : ""))
    .filter(Boolean);
  const mine = ownerIdsOf(actor);
  return ids.some((id) => mine.includes(id));
}

/**
 * Ai được xem một yêu cầu đồng phục.
 * HC/admin xem tất cả (BR — "ADMIN_HC: xem mọi yêu cầu").
 * Thư ký xem yêu cầu do chính mình tạo, hoặc được gán phụ trách khi người khác tạo giùm.
 */
export function canViewUniformRequest(actor: UniformActor, request: UniformRequestAccessShape): boolean {
  if (canViewAsHc(actor)) return true;
  // Nhân viên công trường: chỉ yêu cầu do chính mình soạn.
  if (isSiteHelper(actor)) return typeof request.createdById === "string" && request.createdById === actor.userId;
  return isOwningSecretary(actor, request);
}

/** Ai được sửa/gửi một yêu cầu: chỉ người tạo, và chỉ khi còn ở DRAFT. */
export function canEditUniformRequest(actor: UniformActor, request: UniformRequestAccessShape): boolean {
  const creator = typeof request.createdById === "string" ? request.createdById.trim() : "";
  if (!creator || creator !== actor.userId) return false;
  if (!isUniformSecretary(actor)) return false;
  return normalizeRole(String(request.status ?? "")) === "DRAFT";
}

/** Chỉ HC được chốt số lượng và tạo đợt cấp (BR-32: thư ký chỉ đề xuất). */
export function canApproveUniformLines(actor: UniformActor): boolean {
  return isUniformHc(actor);
}

/** Thư ký tạo yêu cầu mới xác nhận "đã nhận" được (BR-35). HC xác nhận hộ được. */
export function canConfirmReceipt(actor: UniformActor, request: UniformRequestAccessShape): boolean {
  // Chỉ thư ký phụ trách — người thực sự cầm hàng mới biết đã nhận hay chưa.
  // HC là bên GIAO, không tự xác nhận thay bên nhận (HC 28/09/2026).
  // Ngoại lệ (12/10/2026): HC tự tạo cho mình / cho người chưa có tài khoản thì chính HC là
  // thư ký phụ trách ghi trên yêu cầu — không cho bấm thì yêu cầu kẹt ở "Đã giao đủ".
  // HC tạo GIÙM thư ký khác thì người nhận là thư ký đó, HC không bấm thay.
  const receiver = typeof request.secretaryUserId === "string" && request.secretaryUserId.trim()
    ? request.secretaryUserId.trim()
    : typeof request.createdById === "string" ? request.createdById.trim() : "";
  if (isUniformSecretary(actor) && ownerIdsOf(actor).includes(receiver)) return true;
  return isRequesterRole(actor) && isOwningSecretary(actor, request);
}
