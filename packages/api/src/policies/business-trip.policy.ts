import { AppError } from "../lib/app-error";
import {
  BUSINESS_TRIP_PERMISSIONS,
  BUSINESS_TRIP_PERMISSION_CATALOG,
  type BusinessTripPermission,
} from "../constants/business-trip-permissions";
import {
  getAdminThyEmail,
  getLevel3ApproverEmail,
  getPublicHousePicEmails,
} from "../workers/business-trip-email.helper";
import { businessTripSelfApprovalAllowed } from "../lib/business-trip-prod-config";

/**
 * BUSINESS TRIP POLICY — nguồn sự thật DUY NHẤT cho phân quyền module Business Trip.
 * Service/route KHÔNG được tự so sánh role/email; mọi kiểm tra phải đi qua can()/assertCan().
 *
 * Đợt 1 (Phương án 1): giữ tương thích 100% nghiệp vụ hiện tại. Các nhánh gắn
 * // [LEGACY_COMPAT] là quyền cũ được giữ nguyên — có thể siết lại sau khi chốt nghiệp vụ,
 * chỉ cần sửa tại file này.
 */

export interface BusinessTripPolicyUser {
  id: string;
  role: string;
  extraRoles?: string[];
  btPermissions?: string[];
  email?: string | null;
  name?: string | null;
  departmentId?: string | null;
  isActive?: boolean;
}

export interface BusinessTripPolicyTrip {
  requesterId?: string | null;
  createdById?: string | null;
  currentStep?: number | null;
  totalSteps?: number | null;
  status?: string | null;
  participants?: Array<{
    businessEmail?: string | null;
    lineManagerEmail?: string | null;
    deptHeadEmail?: string | null;
  }>;
  itineraries?: unknown[] | null;
  stays?: unknown[] | null;
}

export type BusinessTripAction =
  | "view" // xem chi tiết đơn (IDOR guard)
  | "download_attachment" // tải file đính kèm (= view)
  | "view_all" // thấy toàn bộ danh sách đơn / hàng đợi Hành chính
  | "create"
  | "edit" // sửa & gửi lại đơn
  | "delete"
  | "request_change" // hủy/rút đơn, gửi yêu cầu Hủy / Đổi lịch
  | "create_change_request" // tạo Change Request (đổi vé / hủy)
  | "update_foreign_form" // cập nhật Phiếu Đăng Ký Công Tác
  | "approve_l1"
  | "approve_l2"
  | "approve_l3"
  | "approve_legacy_step" // đơn lệch bước (currentStep ngoài 1–3): chỉ ADMIN/BOD như logic cũ
  | "fulfill" // thao tác Hành chính: vé, phòng, xe, đính kèm, hoàn tất
  | "review_change" // duyệt / từ chối yêu cầu Hủy / Đổi lịch
  | "view_expense"
  | "submit_expense"
  | "review_expense"
  | "admin_override" // Quản trị viên hệ thống (bỏ qua chặn tự thao tác ở một số luồng)
  | "view_all_reports" // Analytics / Export Excel phạm vi toàn hệ thống
  | "view_analytics"
  | "export_excel";

// ── Nhóm role cũ (giữ nguyên danh sách như code trước Đợt 1) ─────────────────
// [LEGACY_COMPAT] Có thể siết lại sau khi chốt nghiệp vụ
const PRIVILEGED_ROLES = ["ADMIN", "IT", "AGENT", "BOD", "DEPT_ADMIN", "HC", "HR", "ADMINISTRATIVE"];
// [LEGACY_COMPAT] Có thể siết lại sau khi chốt nghiệp vụ
const OPERATOR_ROLES = ["ADMIN", "AGENT", "IT", "BOD", "DEPT_ADMIN"];
// [LEGACY_COMPAT] Có thể siết lại sau khi chốt nghiệp vụ
const EXPENSE_REVIEW_ROLES = ["BOD", "AGENT", "IT", "DEPT_ADMIN"];
// [LEGACY_COMPAT] Có thể siết lại sau khi chốt nghiệp vụ
const REPORT_ALL_SCOPE_ROLES = ["ADMIN", "IT", "AGENT", "BOD"];

const normalize = (value: unknown) => String(value ?? "").trim().toUpperCase();
const normalizedEmail = (value: unknown) => String(value ?? "").trim().toLowerCase();

interface PolicyContext {
  roles: Set<string>;
  email: string;
  isAdminThy: boolean;
  isLevel3Email: boolean;
  isPublicHousePic: boolean;
}

function safeEmail(getter: () => string): string {
  try {
    return normalizedEmail(getter());
  } catch {
    return "";
  }
}

function buildContext(user: BusinessTripPolicyUser): PolicyContext {
  const roles = new Set([user.role, ...(user.extraRoles ?? [])].map(normalize).filter(Boolean));
  const email = normalizedEmail(user.email);
  const adminThy = safeEmail(() => getAdminThyEmail());
  const level3 = normalizedEmail(process.env.BT_LEVEL3_APPROVER_EMAIL) || safeEmail(() => getLevel3ApproverEmail());
  let picEmails: string[] = [];
  try {
    picEmails = getPublicHousePicEmails().map(normalizedEmail).filter(Boolean);
  } catch {
    picEmails = [];
  }
  return {
    roles,
    email,
    isAdminThy: Boolean(email) && email === adminThy,
    isLevel3Email: Boolean(email) && email === level3,
    // [LEGACY_COMPAT] PIC Nhà công vụ xem đơn & xử lý xác nhận lưu trú — Có thể siết lại sau khi chốt nghiệp vụ
    isPublicHousePic: Boolean(email) && picEmails.includes(email),
  };
}

const hasAny = (ctx: PolicyContext, list: string[]) => list.some((r) => ctx.roles.has(r));

/**
 * Bản đồ quyền tổng hợp (phục vụ audit / script audit-bt-roles). Phản ánh đúng logic của can().
 */
export function resolveUserBtPermissions(user: BusinessTripPolicyUser): Set<BusinessTripPermission> {
  const ctx = buildContext(user);
  const permissions = new Set<BusinessTripPermission>(
    (user.btPermissions ?? []).filter((permission): permission is BusinessTripPermission =>
      typeof permission === "string" && BUSINESS_TRIP_PERMISSION_CATALOG.has(permission as BusinessTripPermission)
    )
  );
  const useDbPermissions = Array.isArray(user.btPermissions);
  const legacyFallbackAllowed = process.env.NODE_ENV !== "production" && process.env.ENABLE_TEST_AUTH === "true";
  // DB permissions are authoritative outside the isolated Dev/Test fallback.
  if (useDbPermissions || !legacyFallbackAllowed) {
    if (ctx.isLevel3Email || ctx.roles.has("LEVEL3_APPROVER")) permissions.add(BUSINESS_TRIP_PERMISSIONS.APPROVER_L3);
    if (ctx.isAdminThy || ctx.isPublicHousePic) {
      permissions.add(BUSINESS_TRIP_PERMISSIONS.FULFILLMENT);
      permissions.add(BUSINESS_TRIP_PERMISSIONS.CHANGE_REVIEWER);
    }
    return permissions;
  }

  if (ctx.roles.has("ADMIN")) permissions.add(BUSINESS_TRIP_PERMISSIONS.SUPER_ADMIN);
  // [LEGACY_COMPAT] BOD duyệt mọi cấp; DEPT_ADMIN duyệt Cấp 2 — Có thể siết lại sau khi chốt nghiệp vụ
  if (ctx.roles.has("BOD") || ctx.roles.has("DEPT_ADMIN")) permissions.add(BUSINESS_TRIP_PERMISSIONS.APPROVER_L2);
  if (ctx.roles.has("BOD")) {
    permissions.add(BUSINESS_TRIP_PERMISSIONS.APPROVER_L1);
    permissions.add(BUSINESS_TRIP_PERMISSIONS.APPROVER_L3);
    permissions.add(BUSINESS_TRIP_PERMISSIONS.APPROVER_LEGACY_STEP);
  }
  if (ctx.roles.has("LEVEL3_APPROVER") || ctx.isLevel3Email) permissions.add(BUSINESS_TRIP_PERMISSIONS.APPROVER_L3);
  if (hasAny(ctx, PRIVILEGED_ROLES) || ctx.isAdminThy || ctx.isPublicHousePic) {
    permissions.add(BUSINESS_TRIP_PERMISSIONS.FULFILLMENT);
  }
  if (hasAny(ctx, OPERATOR_ROLES)) permissions.add(BUSINESS_TRIP_PERMISSIONS.OPERATOR);
  if (hasAny(ctx, EXPENSE_REVIEW_ROLES)) permissions.add(BUSINESS_TRIP_PERMISSIONS.EXPENSE_REVIEWER);
  if (hasAny(ctx, PRIVILEGED_ROLES) || ctx.isAdminThy) permissions.add(BUSINESS_TRIP_PERMISSIONS.CHANGE_REVIEWER);
  if (hasAny(ctx, REPORT_ALL_SCOPE_ROLES)) {
    permissions.add(BUSINESS_TRIP_PERMISSIONS.ANALYTICS_VIEWER);
    permissions.add(BUSINESS_TRIP_PERMISSIONS.EXPORTER);
  }
  return permissions;
}

function isActive(user: BusinessTripPolicyUser): boolean {
  return user.isActive !== false;
}

function isOwner(user: BusinessTripPolicyUser, trip?: BusinessTripPolicyTrip): boolean {
  return Boolean(trip && (trip.requesterId === user.id || trip.createdById === user.id));
}

function isParticipant(ctx: PolicyContext, trip?: BusinessTripPolicyTrip): boolean {
  return Boolean(ctx.email && trip?.participants?.some((p) => normalizedEmail(p.businessEmail) === ctx.email));
}

/** Quản lý trực tiếp / Trưởng bộ phận của bất kỳ thành viên nào trong đoàn (không phụ thuộc bước). */
function isAnyTripApprover(ctx: PolicyContext, trip?: BusinessTripPolicyTrip): boolean {
  return Boolean(
    ctx.email &&
      trip?.participants?.some(
        (p) => normalizedEmail(p.lineManagerEmail) === ctx.email || normalizedEmail(p.deptHeadEmail) === ctx.email
      )
  );
}

function matchesLineManager(ctx: PolicyContext, trip: BusinessTripPolicyTrip): boolean {
  return Boolean(ctx.email && trip.participants?.some((p) => normalizedEmail(p.lineManagerEmail) === ctx.email));
}

function matchesDeptHead(ctx: PolicyContext, trip: BusinessTripPolicyTrip): boolean {
  return Boolean(ctx.email && trip.participants?.some((p) => normalizedEmail(p.deptHeadEmail) === ctx.email));
}

/** Chặn người đề xuất tự duyệt (Production luôn chặn — businessTripSelfApprovalAllowed fail-closed). */
function selfApprovalBlocked(user: BusinessTripPolicyUser, trip: BusinessTripPolicyTrip): boolean {
  return !businessTripSelfApprovalAllowed() && trip.requesterId === user.id;
}

export function can(
  user: BusinessTripPolicyUser,
  action: BusinessTripAction,
  trip?: BusinessTripPolicyTrip,
): boolean {
  if (!user || !isActive(user)) return false;
  const ctx = buildContext(user);
  const permissions = resolveUserBtPermissions(user);
  const hasPermission = (permission: BusinessTripPermission) => permissions.has(permission);
  const roleFallback = !Array.isArray(user.btPermissions) && process.env.NODE_ENV !== "production" && process.env.ENABLE_TEST_AUTH === "true";
  const superAdmin = hasPermission(BUSINESS_TRIP_PERMISSIONS.SUPER_ADMIN);
  const isOperator = hasPermission(BUSINESS_TRIP_PERMISSIONS.OPERATOR) || superAdmin || (roleFallback && hasAny(ctx, OPERATOR_ROLES));
  const isFulfillment = hasPermission(BUSINESS_TRIP_PERMISSIONS.FULFILLMENT) || superAdmin || (roleFallback && hasAny(ctx, PRIVILEGED_ROLES));
  const isChangeReviewer = hasPermission(BUSINESS_TRIP_PERMISSIONS.CHANGE_REVIEWER) || superAdmin || (roleFallback && hasAny(ctx, PRIVILEGED_ROLES));
  // [LEGACY_COMPAT] BOD duyệt mọi cấp; quyền này được backfill vào UserPermission.
  const fullApprover = superAdmin || (hasPermission(BUSINESS_TRIP_PERMISSIONS.APPROVER_L1) && hasPermission(BUSINESS_TRIP_PERMISSIONS.APPROVER_L2) && hasPermission(BUSINESS_TRIP_PERMISSIONS.APPROVER_L3));
  const owner = isOwner(user, trip);
  const participant = isParticipant(ctx, trip);

  switch (action) {
    case "create":
      return true;

    case "view":
    case "download_attachment":
      // DB permission is authoritative in Production; legacy role checks are Dev/Test fallback only.
      return (
        (roleFallback && hasAny(ctx, PRIVILEGED_ROLES)) ||
        hasPermission(BUSINESS_TRIP_PERMISSIONS.SUPER_ADMIN) ||
        hasPermission(BUSINESS_TRIP_PERMISSIONS.FULFILLMENT) ||
        hasPermission(BUSINESS_TRIP_PERMISSIONS.ANALYTICS_VIEWER) ||
        hasPermission(BUSINESS_TRIP_PERMISSIONS.EXPORTER) ||
        ctx.isAdminThy ||
        ctx.isLevel3Email ||
        ctx.isPublicHousePic ||
        owner ||
        participant ||
        isAnyTripApprover(ctx, trip)
      );

    case "view_all":
      // [LEGACY_COMPAT] Quyền phạm vi toàn bộ đơn được backfill vào DB.
      return isFulfillment || hasPermission(BUSINESS_TRIP_PERMISSIONS.ANALYTICS_VIEWER) || hasAny(ctx, REPORT_ALL_SCOPE_ROLES) && roleFallback || ctx.isAdminThy || ctx.isPublicHousePic;

    case "fulfill":
      return isFulfillment || ctx.isAdminThy || ctx.isPublicHousePic;

    case "review_change":
      // [LEGACY_COMPAT] Quyền duyệt Hủy/Đổi lịch được backfill vào DB.
      return isChangeReviewer || ctx.isAdminThy;

    case "edit":
    case "delete":
    case "request_change":
      return superAdmin || owner;

    case "create_change_request":
      return owner || participant || isOperator;

    case "update_foreign_form":
      return owner || isOperator;

    case "approve_l1":
      if (!trip || trip.currentStep !== 1 || selfApprovalBlocked(user, trip)) return false;
      return fullApprover || matchesLineManager(ctx, trip);

    case "approve_l2":
      if (!trip || trip.currentStep !== 2 || selfApprovalBlocked(user, trip)) return false;
      // [LEGACY_COMPAT] DEPT_ADMIN duyệt Cấp 2 — Có thể siết lại sau khi chốt nghiệp vụ
      return fullApprover || hasPermission(BUSINESS_TRIP_PERMISSIONS.APPROVER_L2) || (roleFallback && ctx.roles.has("DEPT_ADMIN")) || matchesDeptHead(ctx, trip);

    case "approve_l3":
      if (!trip || trip.currentStep !== 3 || selfApprovalBlocked(user, trip)) return false;
      return fullApprover || ctx.isLevel3Email || (roleFallback && ctx.roles.has("LEVEL3_APPROVER")) || hasPermission(BUSINESS_TRIP_PERMISSIONS.APPROVER_L3);

    case "approve_legacy_step":
      // [LEGACY_COMPAT] ADMIN/BOD duyệt được đơn legacy lệch bước — Có thể siết lại sau khi chốt nghiệp vụ
      if (!trip || selfApprovalBlocked(user, trip)) return false;
      return fullApprover || hasPermission(BUSINESS_TRIP_PERMISSIONS.APPROVER_LEGACY_STEP);

    case "view_expense":
      return hasPermission(BUSINESS_TRIP_PERMISSIONS.OPERATOR) || (roleFallback && hasAny(ctx, OPERATOR_ROLES)) || owner || participant || isAnyTripApprover(ctx, trip);

    case "submit_expense":
      return superAdmin || owner || participant;

    case "review_expense":
      return hasPermission(BUSINESS_TRIP_PERMISSIONS.EXPENSE_REVIEWER) || superAdmin || (roleFallback && hasAny(ctx, EXPENSE_REVIEW_ROLES)) || isAnyTripApprover(ctx, trip);

    case "admin_override":
      return superAdmin;

    case "view_all_reports":
    case "view_analytics":
    case "export_excel":
      // [LEGACY_COMPAT] Có thể siết lại sau khi chốt nghiệp vụ
      return hasPermission(BUSINESS_TRIP_PERMISSIONS.ANALYTICS_VIEWER) || hasPermission(BUSINESS_TRIP_PERMISSIONS.EXPORTER) || (roleFallback && hasAny(ctx, REPORT_ALL_SCOPE_ROLES));

    default:
      return false;
  }
}

export function assertCan(user: BusinessTripPolicyUser, action: BusinessTripAction, trip?: BusinessTripPolicyTrip): void {
  if (!can(user, action, trip)) throw new AppError("Bạn không có quyền thực hiện thao tác Business Trip này", 403);
}

export function assertCatalogIntegrity(): void {
  for (const permission of Object.values(BUSINESS_TRIP_PERMISSIONS)) {
    if (!BUSINESS_TRIP_PERMISSION_CATALOG.has(permission)) throw new Error(`Invalid Business Trip permission: ${permission}`);
  }
}
