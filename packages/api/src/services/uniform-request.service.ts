/**
 * LUỒNG YÊU CẦU CẤP PHÁT ĐỒNG PHỤC.
 *
 * Thư ký tạo yêu cầu (nhiều người × nhiều món) → gửi → HC chốt số lượng từng dòng
 * → cấp phát nhiều đợt → thư ký xác nhận đã nhận → tự đóng.
 *
 * Quy tắc: BR-30 → BR-36 (business spec §4.3), trạng thái ở §6.
 *
 * ── D1: vỏ Request ───────────────────────────────────────────────────────────
 * Mỗi UniformRequest gắn 1:1 với một bản ghi Request có sẵn để tái dùng audit /
 * bình luận / đính kèm / người theo dõi (lib/audit.ts bắt buộc requestId trỏ về
 * Request). Ba chốt chặn khi tạo vỏ:
 *   1. ❌ KHÔNG set slaDeadline / slaRespondDeadline — sla.worker.ts lọc theo
 *      `slaDeadline: { lte: now }` nên bản ghi null không bao giờ bị quét
 *   2. ✅ category = "UNIFORM" cố định, để lọc ra/vào hàng đợi ticket chung
 *   3. ❌ KHÔNG dùng WorkflowDefinition/WorkflowInstance — engine đó chỉ có
 *      approve/reject một cấp, không có khái niệm số lượng, trong khi HC chốt
 *      từng dòng với số lượng khác nhau
 */
import { loadShipments } from "./uniform-shipment.service";
import { companyEmployeeKeys } from "../lib/uniform-company";
import { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { AppError } from "../lib/app-error";
import { logAudit } from "../lib/audit";
import {
  claimPendingUpload,
  commitUploadFinalization,
  createUploadFinalization,
  rollbackPendingUpload,
} from "../lib/upload-lifecycle";
import {
  LINE_PENDING_STATUSES,
  LINE_STATUS,
  REQUEST_SOURCE,
  REQUEST_STATUS,
  reminderIntervalDays,
  exchangeWindowDays,
  SCOPE_TYPE,
  STOCK_TRX_TYPE,
  UNIFORM_ROLE,
  UNIFORM_REQUEST_CATEGORY,
  UNIFORM_REQUEST_SOURCE,
  isSubstituteItem,
} from "../lib/uniform-constants";
import { latestShipment, overdueOf, type OverdueInfo } from "../lib/uniform-reminder";
import { currentFiscalYear, fiscalYearRange, formatFiscalYear } from "../lib/uniform-fiscal-year";
import {
  deriveRequestStatus,
  formatUniformCode,
  isLineClosed,
  outstandingOf,
  resolveLineStatus,
} from "../lib/uniform-status";
import { employeePeriodAt, inPeriod, type EntitlementPeriod } from "../lib/uniform-period";
import { RENEWAL_LOCKED_MESSAGE, zeroQuotaPolicy } from "../lib/uniform-settings";
import {
  checkAgainstEntitlement,
  computeEntitlement,
  type EntitlementResult,
} from "./uniform-entitlement.service";
import { getProfileByKey, getProfilesByKeys, loadAliasMap } from "./uniform-employee.service";
import { resolvePolicy } from "./uniform-policy.service";
import { recordTransaction } from "./uniform-stock.service";
import { resolveSiteCommanders } from "../lib/uniform-notify";
import { inNode, projectKeyOf } from "../lib/uniform-project";
import { employeesOutOfScope, isEmployeeInScope, isRecruiterOnly, isUniformHc, resolveOfficialScope, type UniformActor } from "../lib/uniform-authz";
import { listExtraIssuesForEmployee, type EmployeeExtraIssue } from "./uniform-extra-issue.service";

export { deriveRequestStatus, formatUniformCode, resolveLineStatus } from "../lib/uniform-status";

// ─── Định mức của một nhân viên ──────────────────────────────────────────────

/**
 * Đã cấp thực tế trong KỲ định mức, theo từng món (BR-23 `da_cap`).
 * Đọc từ UniformIssue — nguồn sự thật duy nhất về việc đã cấp; xếp vào kỳ theo NGÀY CẤP
 * (05/10/2026: kỳ 12 tháng từ ngày vào làm, lib/uniform-period.ts).
 */
async function loadIssuedByItem(employeeKey: string, period: EntitlementPeriod): Promise<Record<string, number>> {
  const issues = await prisma.uniformIssue.findMany({
    where: { requestLine: { employeeKey }, issuedAt: { lt: period.end } },
    select: { quantity: true, issuedAt: true, requestLine: { select: { itemId: true } } },
  });

  const result: Record<string, number> = {};
  for (const issue of issues) {
    if (!inPeriod(period, issue.issuedAt)) continue;
    const itemId = issue.requestLine.itemId;
    result[itemId] = (result[itemId] ?? 0) + issue.quantity;
  }
  return result;
}

/**
 * Đang chờ cấp (BR-23 `dang_cho`) — chỉ tính cho kỳ ĐANG CHẠY: dòng nào còn treo sẽ được cấp
 * trong kỳ này. Kỳ đã qua không còn gì "đang chờ".
 *
 * Phần còn treo của một dòng = số HC đã chốt (nếu đã chốt) hoặc số thư ký đề xuất
 * (nếu chưa chốt), trừ đi phần đã cấp. Không trừ phần này thì thư ký sẽ xin trùng
 * cho cùng một người.
 */
async function loadPendingByItem(employeeKey: string, isCurrent: boolean): Promise<Record<string, number>> {
  if (!isCurrent) return {};
  const lines = await prisma.uniformRequestLine.findMany({
    where: {
      employeeKey,
      status: { in: [...LINE_PENDING_STATUSES] },
      uniformRequest: { status: { not: REQUEST_STATUS.CANCELLED } },
    },
    select: { itemId: true, qtyRequested: true, qtyApproved: true, qtyIssued: true, status: true },
  });

  const result: Record<string, number> = {};
  for (const line of lines) {
    const expected = line.status === LINE_STATUS.PENDING ? line.qtyRequested : line.qtyApproved;
    const outstanding = expected - line.qtyIssued;
    if (outstanding > 0) result[line.itemId] = (result[line.itemId] ?? 0) + outstanding;
  }
  return result;
}

/** Điều chỉnh định mức được duyệt trong kỳ. */
async function loadAdjustmentsByItem(employeeKey: string, period: EntitlementPeriod): Promise<Record<string, number>> {
  const rows = await prisma.uniformEntitlementAdjustment.findMany({
    where: { employeeKey, approvedAt: { lt: period.end } },
    select: { itemId: true, quantity: true, approvedAt: true },
  });
  const result: Record<string, number> = {};
  for (const row of rows) {
    if (!inPeriod(period, row.approvedAt)) continue;
    result[row.itemId] = (result[row.itemId] ?? 0) + row.quantity;
  }
  return result;
}

export interface EntitlementView extends EntitlementResult {
  /** Kỳ định mức đang xét — "Kỳ 1 · 01/04/2026 – 31/03/2027" (hoặc FY khi thiếu ngày vào làm). */
  period: EntitlementPeriod;
  /** Kỳ thâm niên (kỳ 2+) — người đã nhận ở kỳ trước không còn định mức (= 0). */
  renewal: { locked: boolean; message: string | null };
  /**
   * Đủ những trường HC liệt kê ở buổi họp 22/09/2026 cho màn hình tạo yêu cầu:
   * công ty · MSNV mới · MSNV cũ · email · họ tên · ngày onboard · nhóm HĐ ·
   * giới tính · phòng ban/site · khối · miền.
   */
  employee: {
    employeeKey: string;
    code: string | null;
    fullName: string;
    email: string | null;
    khoi: string | null;
    gender: string | null;
    employmentGroup: string | null;
    legalEntity: string | null;
    isActive: boolean;
    department: string | null;
    /** Chức danh trên Workday (30/10/2026). */
    jobTitle: string | null;
    region: string | null;
    /** Tỉnh/thành nơi làm việc trên Workday (12/10/2026). */
    workProvince: string | null;
    aliasCodes: string[];
    hireDate: Date | null;
    officialDate: Date | null;
    seniorityYears: number | null;
    source: string;
    /** Loại nhân viên Workday — Intern không được cấp (08/10/2026). */
    workerType: string | null;
    /** Nhóm HĐ lấy từ Workday / file HC / mặc định OQ-33 (09/10/2026). */
    employmentGroupSource: "WORKDAY" | "HC_FILE" | "DEFAULT" | "TRANSFER" | null;
    /** Ngày chuyển công ty CTD ↔ UNC (02/11/2026). */
    transferredAt: Date | null;
    transferredFrom: "CTD" | "UNC" | null;
    firstHireDate: Date | null;
    missingFields: string[];
  };
}

/**
 * Bảng "định mức / đã cấp / còn lại" của một nhân viên (màn hình U-01, U-03).
 * BR-25: kết quả trả kèm `explain` để màn hình giải thích được con số.
 */
/**
 * `at` = thời điểm xác định KỲ định mức (mặc định hôm nay ⇒ kỳ đang chạy). Kỳ 12 tháng tính từ
 * ngày vào làm (lib/uniform-period.ts); chính sách chọn theo năm tài chính của kỳ.
 */
export async function getEntitlement(
  employeeKey: string,
  at: Date = new Date(),
  opts: { allowDraftPolicy?: boolean } = {},
): Promise<EntitlementView> {
  const profile = await getProfileByKey(employeeKey);
  if (!profile) throw new AppError("Không tìm thấy nhân viên", 404);

  const now = new Date();
  const period = employeePeriodAt(profile, at);
  const isCurrent = inPeriod(period, now) || period.start > now;
  const fiscalYear = period.fiscalYear;
  const resolved = await resolvePolicy(profile, fiscalYear, { includeDraft: opts.allowDraftPolicy });
  // Kỳ 2+ (tháng 13 trở đi) = kỳ thâm niên: không còn định mức (Thy 26/10/2026 bỏ đợt cấp thâm niên);
  // người chưa nhận lần nào trước kỳ này thì vẫn được nhận như kỳ đầu (lib/uniform-settings.ts).
  // Chỉ khoá KỲ ĐANG CHẠY — kỳ đã qua giữ nguyên định mức để lần cấp thâm niên trước đây (lúc còn
  // công tắc) không bị hiện thành "cấp dư".
  const renewalLocked =
    isCurrent &&
    period.index >= 1 &&
    (await prisma.uniformIssue.count({ where: { requestLine: { employeeKey }, issuedAt: { lt: period.start } } })) > 0;
  const policy = resolved && renewalLocked ? zeroQuotaPolicy(resolved) : resolved;
  const [issued, pending, adjustments] = await Promise.all([
    loadIssuedByItem(employeeKey, period),
    loadPendingByItem(employeeKey, isCurrent),
    loadAdjustmentsByItem(employeeKey, period),
  ]);

  const result = computeEntitlement({
    profile,
    fiscalYear,
    policy,
    issued,
    pending,
    adjustments,
    allowDraftPolicy: opts.allowDraftPolicy,
  });

  return {
    ...result,
    period,
    renewal: { locked: renewalLocked, message: renewalLocked ? RENEWAL_LOCKED_MESSAGE : null },
    // Trả nguyên hồ sơ: màn hình tạo yêu cầu phải hiện đủ những trường HC liệt kê
    // trong buổi họp 22/09/2026 (công ty · MSNV mới · MSNV cũ · email · họ tên ·
    // ngày onboard · nhóm HĐ · giới tính · phòng ban/site · khối · miền).
    employee: {
      employeeKey: profile.employeeKey,
      code: profile.code,
      fullName: profile.fullName,
      email: profile.email,
      khoi: profile.khoi,
      gender: profile.gender,
      employmentGroup: profile.employmentGroup,
      legalEntity: profile.legalEntity,
      isActive: profile.isActive,
      department: profile.department,
      jobTitle: profile.jobTitle ?? null,
      region: profile.region,
      workProvince: profile.workProvince ?? null,
      aliasCodes: profile.aliasCodes,
      hireDate: profile.hireDate,
      officialDate: profile.officialDate,
      seniorityYears: profile.seniorityYears,
      source: profile.source,
      workerType: profile.workerType ?? null,
      employmentGroupSource: profile.employmentGroupSource ?? null,
      transferredAt: profile.transferredAt ?? null,
      transferredFrom: profile.transferredFrom ?? null,
      firstHireDate: profile.firstHireDate ?? null,
      missingFields: profile.missingFields,
    },
  };
}

// ─── Tạo yêu cầu ─────────────────────────────────────────────────────────────

export interface DraftLineInput {
  employeeKey: string;
  itemId: string;
  sizeId?: string | null;
  qtyRequested: number;
  /** Xin VƯỢT định mức — bắt buộc kèm lý do và ảnh bằng chứng. */
  isExtraRequest?: boolean;
  extraReason?: string | null;
}

export interface AttachmentInput {
  url: string;
  type: string;
  filename: string;
  mimeType?: string;
  sizeBytes?: number;
}

export interface CreateRequestInput {
  createdById: string;
  createdByName: string;
  /**
   * Thư ký CHỊU TRÁCH NHIỆM, có thể khác người bấm nút.
   * HC 22/09/2026: "có trường hợp người tạo request không phải thư ký, nhờ người
   * tạo dùm". Email sau khi HC duyệt gửi về địa chỉ này, không phải người tạo dùm.
   * Bỏ trống ⇒ mặc định chính người bấm nút.
   */
  secretaryUserId?: string | null;
  secretaryName?: string | null;
  secretaryEmail?: string | null;
  departmentId?: string | null;
  fiscalYear?: number;
  note?: string | null;
  lines: DraftLineInput[];
  /** Ảnh bằng chứng cho cấp phát sinh — lưu vào Request vỏ (quyết định D1). */
  attachments?: AttachmentInput[];
  uploadToken?: string;
}

const REQUEST_INCLUDE = {
  lines: {
    include: {
      item: { select: { id: true, code: true, name: true, unit: true } },
      size: { select: { id: true, code: true } },
      actualSize: { select: { id: true, code: true, itemId: true, item: { select: { name: true } } } },
      adjustment: { select: { id: true, quantity: true, reason: true, approvedAt: true } },
      issues: { orderBy: { batchNo: "asc" as const } },
      exchanges: { orderBy: { requestedAt: "desc" as const } },
      handbacks: { orderBy: { requestedAt: "desc" as const } },
    },
    orderBy: [{ employeeName: "asc" as const }, { createdAt: "asc" as const }],
  },
  receipts: true,
  history: { orderBy: { createdAt: "desc" as const }, take: 50 },
  // Đề nghị huỷ (17/11/2026): đang chờ + đã xử lý gần đây để thư ký thấy kết quả.
  cancelRequests: { orderBy: { requestedAt: "desc" as const }, take: 20 },
  // Ảnh bằng chứng của cấp phát sinh nằm trên Request vỏ (quyết định D1).
  request: { select: { attachments: { select: { url: true, type: true, filename: true, mimeType: true } } } },
} satisfies Prisma.UniformRequestInclude;

/** Kéo ảnh từ Request vỏ lên cấp trên cho UI khỏi phải đi sâu hai tầng. */
function flattenAttachments<T extends { request: { attachments: unknown[] } | null }>(row: T) {
  return { ...row, attachments: row.request?.attachments ?? [] };
}

/**
 * Tạo yêu cầu ở trạng thái DRAFT.
 *
 * Kiểm định mức ngay lúc tạo để thư ký biết sớm, nhưng KHÔNG giữ hàng — kho chỉ
 * bị trừ khi HC tạo Issue (BR-33).
 */
// ─── Tạo giùm: thư ký phụ trách (Thy 07/10/2026) ─────────────────────────────

export interface SecretaryOption {
  id: string;
  name: string;
  email: string;
}

/**
 * Thư ký (vai trò SECRETARY) có phạm vi chứa TẤT CẢ nhân viên trong danh sách — để người tạo giùm
 * (nhân viên công trường / thư ký khác / HC) chọn đúng người phụ trách, không gõ tay nhầm người.
 * Phạm vi "cả dự án" mở thành đơn vị bằng một lượt đọc asset_orgs, tính trong bộ nhớ.
 */
export async function secretariesCovering(employeeKeys: string[]): Promise<SecretaryOption[]> {
  const keys = [...new Set(employeeKeys)];
  const paIds = keys.filter((k) => k.startsWith("PA:")).map((k) => k.slice(3));
  if (paIds.length !== keys.length || paIds.length === 0) return []; // Mắt Bão nhập tay: chỉ HC xử lý
  const [employees, users, orgs] = await Promise.all([
    prisma.assetEmployee.findMany({ where: { id: { in: paIds } }, select: { orgStructureId: true, department: true } }),
    prisma.user.findMany({
      where: { uniformRoles: { some: { role: UNIFORM_ROLE.SECRETARY } } },
      select: { id: true, name: true, email: true, uniformScopes: { select: { scopeType: true, scopeValue: true } } },
      orderBy: { name: "asc" },
    }),
    prisma.assetOrg.findMany({ select: { id: true, name: true } }),
  ]);
  if (employees.length !== paIds.length) return [];
  const out: SecretaryOption[] = [];
  for (const u of users) {
    const scope = { all: false, orgIds: [] as string[], deptNames: [] as string[] };
    for (const s of u.uniformScopes) {
      const type = s.scopeType.trim().toUpperCase();
      const value = s.scopeValue.normalize("NFKC").trim();
      if (type === SCOPE_TYPE.ALL) scope.all = true;
      else if (type === SCOPE_TYPE.ORG) scope.orgIds.push(value);
      else if (type === SCOPE_TYPE.DEPT_NAME) scope.deptNames.push(value);
      else if (type === SCOPE_TYPE.PROJECT) scope.orgIds.push(...orgs.filter((o) => inNode(o.name, value)).map((o) => o.id));
    }
    if (employees.every((e) => isEmployeeInScope(scope, e))) out.push({ id: u.id, name: u.name, email: u.email });
  }
  return out;
}

/**
 * Kiểm phạm vi khi tạo yêu cầu + thư ký phụ trách.
 *   · Mọi người trừ HC: chỉ nhân viên trong phạm vi của mình (server tự kiểm).
 *   · HC 12/10/2026: BỎ chức năng tạo giùm (thư ký tạo giùm thư ký khác, nhân viên công trường soạn nháp
 *     giùm, HC ghi tay người nhận) ⇒ người tạo LUÔN là thư ký phụ trách; trường thư ký gửi lên bị bỏ qua.
 *   · Tuyển dụng (RECRUITER) chỉ tạo cho người ĐANG THỬ VIỆC — lên chính thức thì thư ký / admin phòng ban
 *     của người đó tạo đợt chính thức.
 */
export async function resolveOnBehalf(
  actor: UniformActor,
  employeeKeys: string[],
  _input: { secretaryUserId?: string | null; secretaryName?: string | null; secretaryEmail?: string | null } = {},
): Promise<{ secretaryUserId: string | null; secretaryName: string | null; secretaryEmail: string | null }> {
  if (!isUniformHc(actor)) {
    const out = await employeesOutOfScope(actor, employeeKeys);
    if (out.length) throw new AppError(`Có ${out.length} nhân viên nằm ngoài phạm vi của bạn — không tạo được yêu cầu cho họ`, 403);
  }
  // Tuyển dụng kiêm thư ký (30/10/2026): người đã lên chính thức phải nằm trong phạm vi THƯ KÝ — khối VP của
  // Tuyển dụng chỉ cho đợt thử việc.
  if (!isUniformHc(actor) && !isRecruiterOnly(actor) && actor.secretaryScopes) {
    const profiles = await getProfilesByKeys(employeeKeys);
    const officialScope = resolveOfficialScope(actor);
    const paRows = await prisma.assetEmployee.findMany({
      where: { id: { in: employeeKeys.filter((k) => k.startsWith("PA:")).map((k) => k.slice(3)) } },
      select: { id: true, orgStructureId: true, department: true },
    });
    const outside = paRows
      .filter((r) => profiles.get(`PA:${r.id}`)?.employmentGroup !== "THU_VIEC" && !isEmployeeInScope(officialScope, r))
      .map((r) => profiles.get(`PA:${r.id}`)?.fullName ?? r.id);
    if (outside.length) {
      throw new AppError(`${outside.join(", ")} không còn thử việc — đợt chính thức do thư ký / admin phòng ban của người đó tạo`, 403);
    }
  }
  if (isRecruiterOnly(actor)) {
    const profiles = await getProfilesByKeys(employeeKeys);
    const official = employeeKeys.map((k) => profiles.get(k)).filter((p) => p && p.employmentGroup !== "THU_VIEC");
    if (official.length) {
      throw new AppError(
        `${official.map((p) => p!.fullName).join(", ")} không còn thử việc — Tuyển dụng chỉ tạo đợt thử việc; đợt chính thức do thư ký / admin phòng ban tạo`,
        403,
      );
    }
  }
  return { secretaryUserId: null, secretaryName: null, secretaryEmail: null };
}

export async function createRequest(input: CreateRequestInput) {
  if (input.lines.length === 0) throw new AppError("Yêu cầu phải có ít nhất một dòng", 400);

  const fiscalYear = input.fiscalYear ?? currentFiscalYear();
  const employeeKeys = [...new Set(input.lines.map((l) => l.employeeKey))];
  const profiles = await getProfilesByKeys(employeeKeys);

  // Mọi nhân viên phải tra được và tính được định mức trước khi cho tạo dòng.
  for (const key of employeeKeys) {
    const profile = profiles.get(key);
    if (!profile) throw new AppError(`Không tìm thấy nhân viên ${key}`, 404);
    const view = await getEntitlement(key);
    if (view.blocked) {
      throw new AppError(`${profile.fullName}: ${view.blocked.message}`, 422);
    }
    if (view.renewal.locked && input.lines.some((l) => l.employeeKey === key && !l.isExtraRequest)) {
      throw new AppError(`${profile.fullName}: ${RENEWAL_LOCKED_MESSAGE}`, 422);
    }
    // Chặn vượt định mức tính theo TỪNG MÓN (BR-23).
    // Dòng đánh dấu CẤP PHÁT SINH được phép vượt — đó chính là mục đích của nó.
    // Bù lại phải có lý do + ảnh bằng chứng (đã kiểm ở tầng schema), và HC chốt
    // dòng đó là lúc hệ thống tạo bản ghi điều chỉnh định mức có người duyệt.
    const requestedByItem: Record<string, number> = {};
    for (const line of input.lines.filter((l) => l.employeeKey === key && !l.isExtraRequest)) {
      requestedByItem[line.itemId] = (requestedByItem[line.itemId] ?? 0) + line.qtyRequested;
    }
    const violations = checkAgainstEntitlement(view, requestedByItem);
    if (violations.length > 0) {
      throw new AppError(`${profile.fullName} — ${violations.map((v) => v.message).join(" ")}`, 422);
    }
  }

  // Giữ chỗ các file đã upload trước khi ghi DB. Không claim được (token sai,
  // hết hạn, hoặc danh sách file không khớp) thì dừng ngay — tránh tạo yêu cầu
  // cấp phát sinh mà ảnh bằng chứng lại không đính kèm được.
  const uploadClaim = await claimPendingUpload(input.uploadToken, input.attachments ?? []);
  if (input.uploadToken && !uploadClaim) {
    throw new AppError("Phiên tải ảnh không hợp lệ hoặc đã hết hạn — tải lại ảnh rồi gửi lại", 400);
  }

  // Lấy email thư ký TRƯỚC giao dịch (Thy 18/11/2026 — gửi HC lỗi 500): gọi prisma ngoài `tx` bên trong giao dịch
  // phải chờ kết nối thứ hai; DB chỉ cho 1 kết nối (connection_limit=1) ⇒ kẹt tới hết 5 giây rồi giao dịch bị huỷ.
  const secretaryEmail = input.secretaryEmail ?? (await secretaryEmailFor(input.secretaryUserId, input.createdById));

  try {
    return await prisma.$transaction(async (tx) => {
    // Vỏ Request (D1). Chú ý: KHÔNG set slaDeadline.
    const shell = await tx.request.create({
      data: {
        title: `Cấp phát đồng phục — ${employeeKeys.length} nhân viên`,
        description: input.note?.trim() || "Yêu cầu cấp phát đồng phục",
        category: UNIFORM_REQUEST_CATEGORY,
        priority: "MEDIUM",
        status: "OPEN",
        source: UNIFORM_REQUEST_SOURCE,
        requesterId: input.createdById,
        departmentId: input.departmentId ?? null,
        attachments: input.attachments?.length
          ? {
              create: input.attachments.map((a) => ({
                url: a.url,
                type: a.type,
                filename: a.filename,
                mimeType: a.mimeType,
                sizeBytes: a.sizeBytes,
              })),
            }
          : undefined,
      },
    });
    await createUploadFinalization(tx, uploadClaim, shell.id);

    const created = await tx.uniformRequest.create({
      data: {
        requestId: shell.id,
        code: formatUniformCode(new Date(), shell.id),
        fiscalYear,
        source: REQUEST_SOURCE.PORTAL,
        createdById: input.createdById,
        secretaryUserId: input.secretaryUserId ?? input.createdById,
        secretaryName: input.secretaryName ?? input.createdByName,
        secretaryEmail,
        status: REQUEST_STATUS.DRAFT,
        note: input.note ?? null,
      },
    });

    for (const line of input.lines) {
      const profile = profiles.get(line.employeeKey)!;
      await tx.uniformRequestLine.create({
        data: {
          uniformRequestId: created.id,
          employeeKey: profile.employeeKey,
          employeeName: profile.fullName,
          employeeCode: profile.code,
          employeeEmail: profile.email,
          khoi: profile.khoi ?? "",
          gender: profile.gender,
          employmentGroup: profile.employmentGroup,
          itemId: line.itemId,
          sizeId: line.sizeId ?? null,
          qtyRequested: line.qtyRequested,
          status: LINE_STATUS.PENDING,
          isExtraRequest: line.isExtraRequest ?? false,
          extraReason: line.isExtraRequest ? line.extraReason?.trim() ?? null : null,
        },
      });

      // BR-40: size nhập lần đầu được lưu vào hồ sơ, lần sau tự điền.
      if (line.sizeId) {
        await tx.employeeUniformSize.upsert({
          where: { employeeKey_itemId: { employeeKey: profile.employeeKey, itemId: line.itemId } },
          update: { sizeId: line.sizeId, updatedById: input.createdById },
          create: {
            employeeKey: profile.employeeKey,
            itemId: line.itemId,
            sizeId: line.sizeId,
            updatedById: input.createdById,
          },
        });
      }
    }

    await logAudit(tx, {
      requestId: shell.id,
      actorId: input.createdById,
      action: "UNIFORM_REQUEST_CREATED",
      toValue: created.code,
      meta: {
        fiscalYear,
        lineCount: input.lines.length,
        employeeCount: employeeKeys.length,
        extraLineCount: input.lines.filter((l) => l.isExtraRequest).length,
        attachmentCount: input.attachments?.length ?? 0,
      },
    });

      const result = await tx.uniformRequest.findUniqueOrThrow({
        where: { id: created.id },
        include: REQUEST_INCLUDE,
      });
      return { result, shellId: shell.id };
    }).then(async ({ result, shellId }) => {
      await commitUploadFinalization(uploadClaim, shellId);
      return result;
    });
  } catch (err) {
    // Ghi DB hỏng thì trả các file đã giữ chỗ về trạng thái chưa dùng, để job dọn
    // rác xoá được — nếu không, file mồ côi nằm lại trên đĩa mãi mãi.
    await rollbackPendingUpload(uploadClaim).catch(() => undefined);
    throw err;
  }
}

/**
 * Email thư ký phụ trách lấy từ tài khoản (Thy 18/11/2026): trước đây chỉ chép TÊN, email để trống ⇒ hộp xác nhận
 * cấp phát không hiện được mail sẽ gửi tới ai. Có email ghi tay rồi thì giữ nguyên.
 */
async function secretaryEmailFor(secretaryUserId: string | null | undefined, fallbackUserId: string): Promise<string | null> {
  const user = await prisma.user.findUnique({ where: { id: secretaryUserId ?? fallbackUserId }, select: { email: true } });
  return user?.email ?? null;
}

/** Thư ký gửi yêu cầu cho HC. */
export async function submitRequest(id: string, actorId: string) {
  const request = await prisma.uniformRequest.findUnique({ where: { id }, include: { lines: true } });
  if (!request) throw new AppError("Không tìm thấy yêu cầu", 404);
  if (request.status !== REQUEST_STATUS.DRAFT) {
    throw new AppError("Chỉ gửi được yêu cầu đang ở trạng thái nháp", 409);
  }
  if (request.lines.length === 0) throw new AppError("Yêu cầu chưa có dòng nào", 400);

  // Ngoài giao dịch — như createRequest (connection_limit=1).
  const fillEmail = request.secretaryEmail ? null : await secretaryEmailFor(request.secretaryUserId, request.createdById);
  return prisma.$transaction(async (tx) => {
    const updated = await tx.uniformRequest.update({
      where: { id },
      data: {
        status: REQUEST_STATUS.SUBMITTED,
        submittedAt: new Date(),
        ...(fillEmail ? { secretaryEmail: fillEmail } : {}),
      },
    });
    await recordStatusChange(tx, id, null, REQUEST_STATUS.DRAFT, REQUEST_STATUS.SUBMITTED, actorId, null);
    if (request.requestId) {
      await logAudit(tx, {
        requestId: request.requestId,
        actorId,
        action: "UNIFORM_REQUEST_SUBMITTED",
        fromValue: REQUEST_STATUS.DRAFT,
        toValue: REQUEST_STATUS.SUBMITTED,
      });
    }
    return updated;
  });
}

export async function recordStatusChange(
  tx: Prisma.TransactionClient,
  uniformRequestId: string,
  lineId: string | null,
  fromStatus: string | null,
  toStatus: string,
  actorId: string | null,
  reason: string | null,
) {
  await tx.uniformStatusHistory.create({
    data: { uniformRequestId, lineId, fromStatus, toStatus, actorId, reason },
  });
}

// ─── HC chốt số lượng (BR-32) ────────────────────────────────────────────────

export interface ApproveLineInput {
  lineId: string;
  qtyApproved: number;
  rejectReason?: string | null;
  /** Size THỰC CẤP (khác size đăng ký). null/undefined = phát đúng size đăng ký. Được là size của món
   *  cùng loại khác giới (cấp thay — vd nữ nhận thun nam). */
  actualSizeId?: string | null;
  /** Ghi chú khi cấp thay món khác giới (tuỳ chọn). */
  actualNote?: string | null;
}

/**
 * HC chốt số lượng thực cấp cho từng dòng.
 *
 * BR-32: thư ký CHỈ ĐỀ XUẤT (`qtyRequested`), người chốt là HC (`qtyApproved`).
 * Chốt 0 ⇒ dòng bị từ chối, bắt buộc có lý do.
 *
 * ❌ Không trừ kho ở bước này — kho chỉ bị trừ khi tạo Issue (BR-33).
 */
export async function approveLines(requestId: string, decisions: ApproveLineInput[], actorId: string) {
  const request = await prisma.uniformRequest.findUnique({
    where: { id: requestId },
    include: { lines: { include: { item: { select: { code: true } } } } },
  });
  if (!request) throw new AppError("Không tìm thấy yêu cầu", 404);
  if (request.status === REQUEST_STATUS.DRAFT) {
    throw new AppError("Yêu cầu chưa được gửi", 409);
  }
  if (request.status === REQUEST_STATUS.CANCELLED || request.status === REQUEST_STATUS.CLOSED) {
    throw new AppError("Yêu cầu đã kết thúc, không chốt được nữa", 409);
  }

  const lineMap = new Map(request.lines.map((l) => [l.id, l]));
  const actualSizeIds = decisions.map((d) => d.actualSizeId).filter((id): id is string => !!id);
  const actualSizes = actualSizeIds.length
    ? await prisma.uniformSize.findMany({ where: { id: { in: actualSizeIds } }, select: { id: true, itemId: true, item: { select: { code: true } } } })
    : [];
  const sizeItem = new Map(actualSizes.map((sz) => [sz.id, sz]));
  for (const decision of decisions) {
    const line = lineMap.get(decision.lineId);
    if (!line) throw new AppError(`Dòng ${decision.lineId} không thuộc yêu cầu này`, 400);
    const sz = decision.actualSizeId ? sizeItem.get(decision.actualSizeId) : null;
    if (decision.actualSizeId && (!sz || (sz.itemId !== line.itemId && !isSubstituteItem(line.item.code, sz.item.code)))) {
      throw new AppError(`Size thực cấp không thuộc món của dòng "${line.employeeName}"`, 400);
    }
    if (!Number.isInteger(decision.qtyApproved) || decision.qtyApproved < 0) {
      throw new AppError("Số lượng chốt phải là số nguyên không âm", 400);
    }
    // BR-32: thư ký đề xuất, HC CHỐT — được giảm hoặc giữ, KHÔNG được tăng. Số đề
    // xuất đã được kiểm theo định mức lúc tạo; chốt cao hơn là cấp vượt định mức
    // mà không qua cấp phát sinh (không lý do, không ảnh, không bản ghi điều chỉnh).
    if (decision.qtyApproved > line.qtyRequested) {
      throw new AppError(
        `Không chốt được ${decision.qtyApproved}: thư ký chỉ đề xuất ${line.qtyRequested}. `
          + "Cần cấp thêm ngoài định mức thì nhập ở trang Cấp phát sinh.",
        409,
      );
    }
    if (decision.qtyApproved < line.qtyIssued) {
      throw new AppError(
        `Không chốt được ${decision.qtyApproved} vì dòng này đã cấp ${line.qtyIssued}.`,
        409,
      );
    }
    if (decision.qtyApproved === 0 && !decision.rejectReason?.trim()) {
      throw new AppError("Từ chối một dòng thì bắt buộc ghi lý do", 400);
    }
  }

  return prisma.$transaction(async (tx) => {
    for (const decision of decisions) {
      const line = lineMap.get(decision.lineId)!;
      const nextStatus = resolveLineStatus(decision.qtyApproved, line.qtyIssued);

      /**
       * 🔑 Khép vòng CẤP PHÁT SINH.
       *
       * Dòng xin vượt định mức được HC chốt (> 0) thì chính hành động chốt này LÀ
       * sự phê duyệt mà BR-20 §5.4 đòi hỏi. Hệ thống tự ghi một bản ghi điều chỉnh
       * định mức tương ứng, nhờ vậy:
       *   • sổ định mức vẫn đúng công thức BR-23 (định mức tra bảng + điều chỉnh)
       *   • người này KHÔNG bị gắn cờ "cấp dư" oan, vì phần vượt đã có căn cứ
       *   • truy ngược được: ai duyệt, lý do gì, thuộc yêu cầu nào
       *
       * Ghi trong CÙNG transaction với việc chốt — tách ra sẽ có lúc dòng được
       * chốt mà điều chỉnh không tồn tại, và người đó lập tức thành "cấp dư".
       */
      let adjustmentId = line.adjustmentId;
      if (line.isExtraRequest && decision.qtyApproved > 0 && !adjustmentId) {
        const adjustment = await tx.uniformEntitlementAdjustment.create({
          data: {
            employeeKey: line.employeeKey,
            fiscalYear: request.fiscalYear,
            itemId: line.itemId,
            quantity: decision.qtyApproved,
            reason: line.extraReason?.trim() || "Cấp phát sinh — Hành chính duyệt",
            approvedById: actorId,
            note: `Tự tạo khi chốt dòng cấp phát sinh của yêu cầu ${request.code}`,
          },
        });
        adjustmentId = adjustment.id;
      }

      await tx.uniformRequestLine.update({
        where: { id: line.id },
        data: {
          qtyApproved: decision.qtyApproved,
          status: nextStatus,
          rejectReason: decision.qtyApproved === 0 ? decision.rejectReason?.trim() ?? null : null,
          // Trùng size đăng ký thì không lưu — null nghĩa là "phát đúng size đăng ký".
          actualSizeId: decision.actualSizeId && decision.actualSizeId !== line.sizeId ? decision.actualSizeId : null,
          actualNote: decision.actualSizeId && decision.actualSizeId !== line.sizeId ? decision.actualNote?.trim() || null : null,
          adjustmentId,
        },
      });
      await recordStatusChange(tx, requestId, line.id, line.status, nextStatus, actorId, decision.rejectReason ?? null);

      // BR-40: hồ sơ size của nhân viên theo size THỰC đã phát — lần sau tự điền đúng. Cấp thay món khác
      // giới thì KHÔNG lưu (size nam không phải size quen của nhân viên nữ).
      if (decision.actualSizeId && decision.actualSizeId !== line.sizeId && decision.qtyApproved > 0
        && sizeItem.get(decision.actualSizeId)?.itemId === line.itemId) {
        await tx.employeeUniformSize.upsert({
          where: { employeeKey_itemId: { employeeKey: line.employeeKey, itemId: line.itemId } },
          update: { sizeId: decision.actualSizeId, updatedById: actorId },
          create: { employeeKey: line.employeeKey, itemId: line.itemId, sizeId: decision.actualSizeId, updatedById: actorId },
        });
      }
    }

    await refreshRequestStatus(tx, requestId, actorId);

    if (request.requestId) {
      await logAudit(tx, {
        requestId: request.requestId,
        actorId,
        action: "UNIFORM_LINES_APPROVED",
        meta: { decisions: decisions.map((d) => ({ lineId: d.lineId, qtyApproved: d.qtyApproved })) },
      });
    }

    return tx.uniformRequest.findUniqueOrThrow({ where: { id: requestId }, include: REQUEST_INCLUDE });
  });
}

// ─── Cấp phát nhiều đợt (BR-34) ──────────────────────────────────────────────

export interface IssueLineInput {
  lineId: string;
  quantity: number;
  note?: string | null;
}

/**
 * HC tạo một đợt cấp.
 *
 * BR-34: cấp được bao nhiêu thì tạo Issue bấy nhiêu. Dòng nào còn thiếu thì nút
 * "Bổ sung" vẫn hoạt động, và đợt bổ sung tạo Issue MỚI gắn vào RequestLine CŨ —
 * ❌ không tạo Request mới.
 *
 * 🔴 Ghi kho và ghi Issue nằm trong CÙNG một transaction. Tách ra sẽ có lúc trừ
 *    kho mà không có issue, hoặc ngược lại.
 */
/**
 * HC nhập ở bước CẤP (Thy chốt 23/09/2026).
 *
 * Trước đó hai trường này nằm ở bước chốt số lượng. Chuyển sang bước cấp vì đúng
 * lúc đó hàng mới thật sự rời kho — HC chốt hôm nay nhưng có thể tuần sau mới
 * gửi, ghi ngày gửi từ lúc chốt là ghi một ngày chưa xảy ra, và đồng hồ nhắc
 * việc lại đếm từ chính ngày đó.
 *
 * Bỏ trống ⇒ giữ nguyên giá trị cũ (`undefined`), khác hẳn `null` = cố ý xoá.
 */
// ─── Mốc ngày gửi hàng (Thy 06/10/2026) ──────────────────────────────────────
//   · Cấp lần đầu: ngày gửi KHÔNG trước ngày HC chốt dòng đó (chốt 06/10 ⇒ gửi 06/10, 07/10…).
//   · Đổi size: ngày gửi áo đổi KHÔNG trước ngày gửi lần đầu của dòng đó, và KHÔNG trước ngày
//     thư ký báo đổi (chưa nhận, chưa mặc thử thì chưa thể đổi).
// So theo NGÀY giờ Việt Nam; ô ngày gửi lên dạng YYYY-MM-DD (đã thành 00:00 UTC).

/** Ngày giờ VN của một thời điểm, dạng YYYY-MM-DD. */
const vnDay = (d: Date) => d.toLocaleDateString("sv-SE", { timeZone: "Asia/Ho_Chi_Minh" });
/** Ngày người dùng chọn (ô date ⇒ 00:00 UTC), dạng YYYY-MM-DD. */
const pickedDay = (d: Date) => d.toISOString().slice(0, 10);
const viDay = (day: string) => day.split("-").reverse().join("/");
const maxDay = (days: (string | null | undefined)[]) => days.filter((x): x is string => !!x).sort().at(-1) ?? null;

/** Ngày HC chốt từng dòng (lần cuối dòng rời PENDING); dòng nhập Excel không có ⇒ ngày gửi yêu cầu. */
async function approvalDays(requestId: string, fallback: Date): Promise<Map<string, string>> {
  const rows = await prisma.uniformStatusHistory.findMany({
    where: { uniformRequestId: requestId, fromStatus: LINE_STATUS.PENDING, lineId: { not: null } },
    select: { lineId: true, createdAt: true },
  });
  const map = new Map<string, string>();
  for (const h of rows) map.set(h.lineId!, maxDay([map.get(h.lineId!), vnDay(h.createdAt)])!);
  map.set("*", vnDay(fallback));
  return map;
}

/** Mốc nhỏ nhất của ngày gửi áo đổi size. */
function exchangeFloor(
  issues: { issuedAt: Date; deliveryDate: Date | null }[],
  requestedAt: Date,
): string {
  return maxDay([...issues.map((i) => (i.deliveryDate ? pickedDay(i.deliveryDate) : vnDay(i.issuedAt))), vnDay(requestedAt)])!;
}

function assertNotBefore(picked: Date | null | undefined, floor: string | null, what: string) {
  if (!picked || !floor) return;
  const day = pickedDay(picked);
  if (day < floor) {
    throw new AppError(`Ngày gửi ${viDay(day)} sớm hơn ${what} (${viDay(floor)}) — chọn từ ${viDay(floor)} trở đi`, 400);
  }
}

/**
 * Phần đang chờ P.HC duyệt huỷ (17/11/2026) không cấp thêm được — tránh xuất kho trong lúc thư ký xin huỷ.
 * Đề nghị huỷ cả yêu cầu chặn mọi dòng; huỷ một người chỉ chặn dòng của người đó.
 */
async function assertNotPendingCancel(requestId: string, code: string, employeeKeys: string[]) {
  const pending = await prisma.uniformCancelRequest.findMany({ where: { uniformRequestId: requestId, status: "REQUESTED" } });
  const hit = pending.find((p) => p.employeeKey === null || employeeKeys.includes(p.employeeKey));
  if (hit) {
    throw new AppError(
      `${code}: ${hit.employeeKey ? `${hit.employeeName ?? "nhân viên"} đang` : "yêu cầu đang"} chờ P.HC duyệt huỷ — duyệt hoặc từ chối đề nghị huỷ trước khi cấp`,
      409,
    );
  }
}

export interface IssueMeta {
  deliveryDate?: Date | null;
  omCode?: string | null;
}

export async function issueLines(
  requestId: string,
  issues: IssueLineInput[],
  actorId: string,
  meta: IssueMeta = {},
) {
  const request = await prisma.uniformRequest.findUnique({
    where: { id: requestId },
    include: { lines: { include: { issues: true, actualSize: { select: { itemId: true } } } } },
  });
  if (!request) throw new AppError("Không tìm thấy yêu cầu", 404);
  if (request.status === REQUEST_STATUS.CANCELLED) throw new AppError("Yêu cầu đã huỷ", 409);

  const lineMap = new Map(request.lines.map((l) => [l.id, l]));
  for (const issue of issues) {
    const line = lineMap.get(issue.lineId);
    if (!line) throw new AppError(`Dòng ${issue.lineId} không thuộc yêu cầu này`, 400);
    if (!Number.isInteger(issue.quantity) || issue.quantity <= 0) {
      throw new AppError("Số lượng cấp phải là số nguyên dương", 400);
    }
    if (line.status === LINE_STATUS.PENDING) {
      throw new AppError(`Dòng "${line.employeeName}" chưa được chốt số lượng`, 409);
    }
    const outstanding = line.qtyApproved - line.qtyIssued;
    if (issue.quantity > outstanding) {
      throw new AppError(
        `Dòng "${line.employeeName}": chỉ còn thiếu ${outstanding}, không cấp được ${issue.quantity}.`,
        409,
      );
    }
  }
  await assertNotPendingCancel(requestId, request.code, issues.map((i) => lineMap.get(i.lineId)!.employeeKey));
  if (meta.deliveryDate) {
    const approved = await approvalDays(requestId, request.submittedAt ?? request.createdAt);
    const floor = maxDay(issues.map((i) => approved.get(i.lineId) ?? approved.get("*")));
    assertNotBefore(meta.deliveryDate, floor, "ngày P.HC chốt");
  }

  return prisma.$transaction(async (tx) => {
    for (const input of issues) {
      const line = lineMap.get(input.lineId)!;
      const batchNo = line.issues.length + 1;

      // Trừ kho trước — recordTransaction tự chặn tồn âm kèm số tồn thực tế (BR-52).
      // Trừ kho theo size THỰC CẤP nếu HC đã đổi size lúc chốt.
      // Cấp thay món khác giới ⇒ trừ kho MÓN thực cấp (size thuộc món đó).
      const stockTrx = await recordTransaction(tx, {
        itemId: line.actualSize?.itemId ?? line.itemId,
        sizeId: line.actualSizeId ?? line.sizeId,
        trxType: STOCK_TRX_TYPE.ISSUE,
        quantity: input.quantity,
        refType: "UNIFORM_ISSUE",
        refId: line.id,
        createdById: actorId,
        note: `Cấp cho ${line.employeeName} (đợt ${batchNo})`,
      });

      await tx.uniformIssue.create({
        data: {
          requestLineId: line.id,
          batchNo,
          quantity: input.quantity,
          issuedById: actorId,
          stockTransactionId: stockTrx.id,
          note: input.note ?? null,
          // Phiếu OM + ngày gửi của CHÍNH đợt này.
          omCode: meta.omCode?.trim() || null,
          deliveryDate: meta.deliveryDate ?? null,
        },
      });

      const nextIssued = line.qtyIssued + input.quantity;
      const nextStatus = resolveLineStatus(line.qtyApproved, nextIssued);
      await tx.uniformRequestLine.update({
        where: { id: line.id },
        data: { qtyIssued: nextIssued, status: nextStatus },
      });
      await recordStatusChange(tx, requestId, line.id, line.status, nextStatus, actorId, `Cấp đợt ${batchNo}`);
    }

    // Ngày gửi hàng + mã OM: HC nhập đúng lúc bấm Cấp.
    if (meta.deliveryDate !== undefined || meta.omCode !== undefined) {
      await tx.uniformRequest.update({
        where: { id: requestId },
        data: {
          ...(meta.deliveryDate !== undefined ? { deliveryDate: meta.deliveryDate } : {}),
          ...(meta.omCode !== undefined ? { omCode: meta.omCode?.trim() || null } : {}),
        },
      });
    }

    await refreshRequestStatus(tx, requestId, actorId);

    if (request.requestId) {
      await logAudit(tx, {
        requestId: request.requestId,
        actorId,
        action: "UNIFORM_ISSUED",
        meta: {
          issues: issues.map((i) => ({ lineId: i.lineId, quantity: i.quantity })),
          ...(meta.deliveryDate !== undefined ? { deliveryDate: meta.deliveryDate } : {}),
          ...(meta.omCode !== undefined ? { omCode: meta.omCode } : {}),
        },
      });
    }

    return tx.uniformRequest.findUniqueOrThrow({ where: { id: requestId }, include: REQUEST_INCLUDE });
  });
}

// ─── Xác nhận đã nhận (BR-35) ────────────────────────────────────────────────

/**
 * Thư ký bấm "Đã nhận". Các dòng đã cấp đủ chuyển sang RECEIVED.
 * Khi mọi dòng đều RECEIVED / REJECTED / CANCELLED thì yêu cầu tự đóng.
 */
export interface ExchangeInput {
  lineId: string;
  toSizeId: string;
  reason: string;
}

/**
 * Thư ký bấm "Đã nhận" (BR-35) — kèm ĐỔI SIZE (chốt 30/09/2026).
 *
 * Thư ký cho NV mặc thử trước khi bấm. Dòng vừa ⇒ RECEIVED. Dòng không vừa ⇒ đổi
 * CẢ DÒNG sang size khác: dòng thành EXCHANGE_PENDING, tạo yêu cầu đổi cho HC.
 * Bấm "Đã nhận" là chốt size — sau đó không đổi được nữa.
 */
export async function confirmReceipt(
  requestId: string,
  actorId: string,
  note?: string | null,
  opts: { tried?: boolean; exchanges?: ExchangeInput[]; auto?: boolean } = {},
) {
  const request = await prisma.uniformRequest.findUnique({
    where: { id: requestId },
    include: { lines: { include: { item: { select: { name: true, code: true, hasSize: true } } } } },
  });
  if (!request) throw new AppError("Không tìm thấy yêu cầu", 404);
  if (opts.tried === false) {
    throw new AppError("Hãy cho nhân viên mặc thử trước khi xác nhận — xác nhận xong là chốt size", 400);
  }

  // Phần đang chờ P.HC duyệt huỷ (cả yêu cầu hoặc riêng một người) không xác nhận nhận hàng được (18/11/2026).
  const pendingCancel = await prisma.uniformCancelRequest.findMany({ where: { uniformRequestId: requestId, status: "REQUESTED" }, select: { employeeKey: true } });
  const cancelBlocked = (key: string) => pendingCancel.some((p) => p.employeeKey === null || p.employeeKey === key);
  const receivable = request.lines.filter((l) => l.status === LINE_STATUS.FULLY_ISSUED && !cancelBlocked(l.employeeKey));
  if (receivable.length === 0) {
    throw new AppError(
      request.lines.some((l) => l.status === LINE_STATUS.FULLY_ISSUED)
        ? "Các món đã cấp đang chờ P.HC duyệt huỷ — rút đề nghị huỷ nếu muốn xác nhận đã nhận"
        : "Chưa có dòng nào được cấp đủ để xác nhận",
      409,
    );
  }

  // HC 03/10/2026: xác nhận nhận hàng trước, đổi size SAU (requestSizeExchange) —
  // không còn đổi size ngay trong bước xác nhận.
  if ((opts.exchanges ?? []).length > 0) {
    throw new AppError("Xác nhận đã nhận hàng trước, sau đó bấm “Yêu cầu đổi size” cho người cần đổi", 400);
  }
  const exchanges: ExchangeInput[] = [];
  const byLine = new Map(receivable.map((l) => [l.id, l]));
  const sizeIds = [...new Set(exchanges.map((e) => e.toSizeId))];
  const sizes = sizeIds.length
    ? await prisma.uniformSize.findMany({ where: { id: { in: sizeIds } }, select: { id: true, itemId: true, code: true, item: { select: { code: true } } } })
    : [];
  const sizeById = new Map(sizes.map((z) => [z.id, z]));
  for (const ex of exchanges) {
    const line = byLine.get(ex.lineId);
    if (!line) throw new AppError("Chỉ đổi size được dòng đã cấp đủ và chưa xác nhận", 409);
    if (!line.item.hasSize) throw new AppError(`${line.item.name} không theo size — không đổi được`, 400);
    const size = sizeById.get(ex.toSizeId);
    if (!size || (size.itemId !== line.itemId && !isSubstituteItem(line.item.code, size.item.code))) throw new AppError(`Size mới không thuộc ${line.item.name}`, 400);
    if (ex.toSizeId === (line.actualSizeId ?? line.sizeId)) {
      throw new AppError(`${line.employeeName}: size mới trùng size đang nhận`, 400);
    }
  }
  const exchangeByLine = new Map(exchanges.map((e) => [e.lineId, e]));
  const toReceive = receivable.filter((l) => !exchangeByLine.has(l.id));

  // NGHỈ VIỆC TRƯỚC KHI HÀNG TỚI (Thy 18/11/2026): người đã có ngày nghỉ trên Workday (hoặc hồ sơ tuyển huỷ) lúc
  // xác nhận nhận hàng ⇒ phần hàng của họ TỰ vào "Đồ đang giữ" để thư ký chuyển / trả kho. Người nghỉ SAU khi đã
  // nhận thì không tự chuyển — thư ký dùng nút Chuyển giao / trả kho.
  const paIds = [...new Set(toReceive.map((l) => l.employeeKey).filter((k) => k.startsWith("PA:")).map((k) => k.slice(3)))];
  const leftRows = paIds.length
    ? await prisma.assetEmployee.findMany({
        where: { id: { in: paIds }, OR: [{ dateQuit: { not: null } }, { hireRescindedAt: { not: null } }] },
        select: { id: true, dateQuit: true, hireRescindedAt: true },
      })
    : [];
  const leftReason = new Map(leftRows.map((r) => [
    `PA:${r.id}`,
    r.hireRescindedAt
      ? "Hồ sơ tuyển bị huỷ trên Workday (không nhận việc) trước khi hàng tới — tự giữ lại"
      : `Đã báo nghỉ trên Workday (ngày nghỉ ${r.dateQuit!.toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}) trước khi hàng tới — tự giữ lại`,
  ]));
  let autoHeld = 0;

  const result = await prisma.$transaction(async (tx) => {
    for (const line of toReceive) {
      await tx.uniformRequestLine.update({ where: { id: line.id }, data: { status: LINE_STATUS.RECEIVED } });
      await recordStatusChange(tx, requestId, line.id, line.status, LINE_STATUS.RECEIVED, actorId, null);
      const why = leftReason.get(line.employeeKey);
      if (why && line.qtyIssued > 0) {
        await tx.uniformHandback.create({
          data: { requestLineId: line.id, kind: "HOLD", quantity: line.qtyIssued, reason: why, unwornConfirmed: true, status: "HELD", requestedById: actorId },
        });
        await tx.uniformStatusHistory.create({
          data: {
            uniformRequestId: requestId, lineId: line.id, fromStatus: LINE_STATUS.RECEIVED, toStatus: LINE_STATUS.RECEIVED, actorId,
            reason: `${line.employeeName}: ${line.qtyIssued} ${line.item.name} vào Đồ đang giữ — ${why}`,
          },
        });
        autoHeld += line.qtyIssued;
      }
    }
    for (const line of receivable.filter((l) => exchangeByLine.has(l.id))) {
      const ex = exchangeByLine.get(line.id)!;
      await tx.uniformSizeExchange.create({
        data: {
          requestLineId: line.id,
          // Đổi CẢ DÒNG (chốt 30/09/2026) — toàn bộ số đã cấp.
          quantity: line.qtyIssued,
          fromSizeId: line.actualSizeId ?? line.sizeId,
          toSizeId: ex.toSizeId,
          reason: ex.reason,
          requestedById: actorId,
        },
      });
      await tx.uniformRequestLine.update({ where: { id: line.id }, data: { status: LINE_STATUS.EXCHANGE_PENDING } });
      await recordStatusChange(
        tx, requestId, line.id, line.status, LINE_STATUS.EXCHANGE_PENDING, actorId,
        `Đổi sang size ${sizeById.get(ex.toSizeId)?.code ?? ""}: ${ex.reason}`,
      );
    }

    // auto = hệ thống tự xác nhận khi thư ký quá hạn (HC 12/10/2026); actorId là thư ký phụ trách.
    const receipt = toReceive.length > 0
      ? await tx.uniformReceipt.create({
          data: { uniformRequestId: requestId, confirmedById: actorId, note: note ?? null, isAuto: !!opts.auto },
        })
      : null;

    await refreshRequestStatus(tx, requestId, actorId);

    if (request.requestId) {
      await logAudit(tx, {
        requestId: request.requestId,
        actorId,
        action: opts.auto ? "UNIFORM_RECEIPT_AUTO_CONFIRMED" : "UNIFORM_RECEIPT_CONFIRMED",
        meta: { lineCount: toReceive.length, exchangeCount: exchanges.length },
      });
    }

    const updated = await tx.uniformRequest.findUniqueOrThrow({ where: { id: requestId }, include: REQUEST_INCLUDE });
    return { updated, receiptId: receipt?.id ?? null };
  });
  return { request: result.updated, exchangeCount: exchanges.length, receiptId: result.receiptId, autoHeld };
}

/**
 * HC xử lý yêu cầu đổi size (chốt 30/09/2026: nhận lại áo cũ RỒI mới gửi size mới).
 *
 *   DONE   — một thao tác: kho +SL size cũ (nhận lại), −SL size mới (xuất, chặn tồn
 *            âm); dòng mang size mới; về FULLY_ISSUED để thư ký thử lại và xác nhận.
 *            Số đã cấp không đổi (đổi 1 lấy 1) ⇒ định mức không bị trừ thêm.
 *   REJECT — không đổi được (hết size…): dòng giữ size cũ, về FULLY_ISSUED.
 */
export async function resolveExchange(
  exchangeId: string,
  actorId: string,
  input: { action: "DONE"; omCode?: string | null; deliveryDate?: Date | null } | { action: "REJECT"; reason: string },
) {
  const ex = await prisma.uniformSizeExchange.findUnique({
    where: { id: exchangeId },
    include: { requestLine: { include: { issues: { select: { issuedAt: true, deliveryDate: true } } } } },
  });
  if (!ex) throw new AppError("Không tìm thấy yêu cầu đổi size", 404);
  if (ex.status !== "REQUESTED") throw new AppError("Yêu cầu đổi size này đã được xử lý", 409);
  const line = ex.requestLine;
  if (line.status !== LINE_STATUS.EXCHANGE_PENDING) throw new AppError("Dòng này không còn chờ đổi size", 409);
  // Ngày gửi áo đổi: bỏ trống ⇒ hôm nay (hoặc mốc nhỏ nhất nếu muộn hơn) — mail báo thư ký luôn có ngày (07/10/2026).
  let exchangeDelivery: Date | null = null;
  if (input.action === "DONE") {
    const floor = exchangeFloor(line.issues, ex.requestedAt);
    assertNotBefore(input.deliveryDate, floor, "ngày gửi lần đầu / ngày thư ký báo đổi");
    exchangeDelivery = input.deliveryDate ?? new Date(`${maxDay([vnDay(new Date()), floor])}T00:00:00Z`);
  }

  const [fromSize, toSize] = await Promise.all([
    ex.fromSizeId ? prisma.uniformSize.findUnique({ where: { id: ex.fromSizeId }, select: { code: true, itemId: true, item: { select: { name: true } } } }) : null,
    prisma.uniformSize.findUnique({ where: { id: ex.toSizeId }, select: { code: true, itemId: true, item: { select: { name: true } } } }),
  ]);
  // Áo cấp thay khác giới ⇒ ghi kèm tên món để đọc phiếu kho không nhầm (vd "Thun nam L → Thun nữ M").
  const sizeText = (z: { code: string; itemId: string; item: { name: string } } | null) =>
    !z ? "—" : z.itemId === line.itemId ? z.code : `${z.item.name} ${z.code}`;
  const label = `${sizeText(fromSize)} → ${sizeText(toSize)}`;

  await prisma.$transaction(async (tx) => {
    if (input.action === "DONE") {
      await recordTransaction(tx, {
        itemId: fromSize?.itemId ?? line.itemId,
        sizeId: ex.fromSizeId,
        trxType: STOCK_TRX_TYPE.RETURN,
        quantity: ex.quantity,
        refType: "UNIFORM_ISSUE",
        refId: line.id,
        createdById: actorId,
        note: `Nhận lại để đổi size ${label} — ${line.employeeName}`,
      });
      await recordTransaction(tx, {
        itemId: toSize?.itemId ?? line.itemId,
        sizeId: ex.toSizeId,
        trxType: STOCK_TRX_TYPE.ISSUE,
        quantity: ex.quantity,
        refType: "UNIFORM_ISSUE",
        refId: line.id,
        createdById: actorId,
        note: `Cấp đổi size ${label} — ${line.employeeName}${input.omCode ? ` · OM ${input.omCode}` : ""}`,
      });
      await tx.uniformRequestLine.update({
        where: { id: line.id },
        data: {
          status: LINE_STATUS.FULLY_ISSUED,
          actualSizeId: ex.toSizeId === line.sizeId ? null : ex.toSizeId,
          // Đổi về đúng món đăng ký ⇒ không còn là cấp thay, bỏ ghi chú.
          ...(toSize?.itemId === line.itemId ? { actualNote: null } : {}),
        },
      });
      // BR-40: hồ sơ size theo size NV thực mặc vừa (chỉ khi là size của chính món đăng ký).
      if (toSize?.itemId === line.itemId) {
        await tx.employeeUniformSize.upsert({
          where: { employeeKey_itemId: { employeeKey: line.employeeKey, itemId: line.itemId } },
          update: { sizeId: ex.toSizeId, updatedById: actorId },
          create: { employeeKey: line.employeeKey, itemId: line.itemId, sizeId: ex.toSizeId, updatedById: actorId },
        });
      }
      await tx.uniformSizeExchange.update({
        where: { id: ex.id },
        data: {
          status: "DONE",
          resolvedById: actorId,
          resolvedAt: new Date(),
          omCode: input.omCode ?? null,
          deliveryDate: exchangeDelivery,
        },
      });
      await recordStatusChange(tx, line.uniformRequestId, line.id, line.status, LINE_STATUS.FULLY_ISSUED, actorId, `Đã đổi size ${label}`);
    } else {
      // Đổi size chỉ xin được SAU khi đã nhận ⇒ không đổi được thì dòng về lại "Đã nhận"
      // với size cũ (không bắt thư ký xác nhận lại món đang cầm trên tay).
      await tx.uniformRequestLine.update({ where: { id: line.id }, data: { status: LINE_STATUS.RECEIVED } });
      await tx.uniformSizeExchange.update({
        where: { id: ex.id },
        data: { status: "REJECTED", resolvedById: actorId, resolvedAt: new Date(), rejectReason: input.reason },
      });
      await recordStatusChange(tx, line.uniformRequestId, line.id, line.status, LINE_STATUS.RECEIVED, actorId, `Không đổi được size ${label}: ${input.reason}`);
    }
    await refreshRequestStatus(tx, line.uniformRequestId, actorId);
  });

  return { requestId: line.uniformRequestId, status: input.action === "DONE" ? "DONE" : "REJECTED", label };
}

/**
 * Thư ký YÊU CẦU ĐỔI SIZE cho món ĐÃ NHẬN (HC 03/10/2026).
 *
 * Quy trình: HC cấp → thư ký xác nhận đã nhận (đóng yêu cầu) → nhân viên mặc không vừa
 * ⇒ thư ký bấm "Yêu cầu đổi size" trong exchangeWindowDays() ngày kể từ khi nhận →
 * dòng sang "Chờ đổi size", yêu cầu mở lại (chờ HC) → HC nhận áo cũ + gửi size mới
 * (resolveExchange DONE ⇒ dòng "Đã cấp đủ", thư ký xác nhận nhận size mới) hoặc không
 * đổi được (REJECT ⇒ dòng về "Đã nhận" size cũ).
 */
export async function requestSizeExchange(
  requestId: string,
  actorId: string,
  exchanges: ExchangeInput[],
  opts: { overrideReason?: string; returnOmCode?: string | null; returnShipDate?: string | null } = {},
) {
  // Thư ký gửi áo cũ về P.HC: bắt buộc mã OM + ngày gửi (Thy 18/11/2026). P.HC đổi ngoài hạn thì không bắt.
  const returnOmCode = opts.returnOmCode?.trim() || null;
  const returnShipDate = opts.returnShipDate ? new Date(`${opts.returnShipDate}T00:00:00Z`) : null;
  if (!opts.overrideReason && (!returnOmCode || !returnShipDate)) {
    throw new AppError("Nhập mã OM và ngày gửi áo cũ về P.HC", 400);
  }
  // Đổi ngoài hạn ⇒ ghi kèm lý do HC cho đổi — hiện ở khung chờ đổi, mail, nhật ký (07/10/2026).
  const withOverride = (reason: string) => (opts.overrideReason ? `${reason} · Đổi ngoài hạn (P.HC): ${opts.overrideReason}` : reason);
  const request = await prisma.uniformRequest.findUnique({
    where: { id: requestId },
    include: {
      lines: {
        include: {
          item: { select: { name: true, code: true, hasSize: true } },
          exchanges: { where: { status: "REQUESTED" }, select: { id: true } },
        },
      },
    },
  });
  if (!request) throw new AppError("Không tìm thấy yêu cầu", 404);
  if (request.source === REQUEST_SOURCE.LEGACY_IMPORT) {
    throw new AppError("Yêu cầu nhập từ file Excel P.HC là dữ liệu lưu trữ — không đổi size trên yêu cầu này", 409);
  }

  // Ngày nhận của từng dòng = lần cuối dòng chuyển sang RECEIVED.
  const receivedAt = new Map<string, Date>();
  for (const h of await prisma.uniformStatusHistory.findMany({
    where: { uniformRequestId: requestId, toStatus: LINE_STATUS.RECEIVED, lineId: { not: null } },
    select: { lineId: true, createdAt: true },
  })) {
    const cur = receivedAt.get(h.lineId!);
    if (!cur || h.createdAt > cur) receivedAt.set(h.lineId!, h.createdAt);
  }
  const windowDays = exchangeWindowDays();
  const now = Date.now();

  const byLine = new Map(request.lines.map((l) => [l.id, l]));
  const sizes = await prisma.uniformSize.findMany({
    where: { id: { in: [...new Set(exchanges.map((e) => e.toSizeId))] } },
    select: { id: true, itemId: true, code: true, item: { select: { code: true } } },
  });
  const sizeById = new Map(sizes.map((z) => [z.id, z]));
  if (new Set(exchanges.map((e) => e.lineId)).size !== exchanges.length) throw new AppError("Mỗi dòng chỉ đổi một lần", 400);
  for (const ex of exchanges) {
    const line = byLine.get(ex.lineId);
    if (!line) throw new AppError("Dòng không thuộc yêu cầu này", 400);
    const who = `${line.employeeName} — ${line.item.name}`;
    if (line.status !== LINE_STATUS.RECEIVED) throw new AppError(`${who}: chỉ đổi size món ĐÃ NHẬN (xác nhận nhận hàng trước)`, 409);
    if (line.exchanges.length > 0) throw new AppError(`${who}: đang có yêu cầu đổi size chờ P.HC`, 409);
    if (!line.item.hasSize) throw new AppError(`${line.item.name} không theo size — không đổi được`, 400);
    const got = receivedAt.get(line.id);
    // Quá hạn ⇒ thư ký không tự đổi; HC đổi ngoài hạn (overrideReason) thì cho qua.
    if (!opts.overrideReason && got && now - got.getTime() > windowDays * 86_400_000) {
      throw new AppError(`${who}: đã nhận quá ${windowDays} ngày, không tự đổi size được nữa — áo hỏng/cần thêm thì gửi Hành chính lý do kèm ảnh để P.HC nhập Cấp phát sinh, sai size chưa mặc thì liên hệ Hành chính`, 409);
    }
    const size = sizeById.get(ex.toSizeId);
    if (!size || (size.itemId !== line.itemId && !isSubstituteItem(line.item.code, size.item.code))) throw new AppError(`Size mới không thuộc ${line.item.name}`, 400);
    if (ex.toSizeId === (line.actualSizeId ?? line.sizeId)) throw new AppError(`${line.employeeName}: size mới trùng size đang nhận`, 400);
  }

  const result = await prisma.$transaction(async (tx) => {
    for (const ex of exchanges) {
      const line = byLine.get(ex.lineId)!;
      await tx.uniformSizeExchange.create({
        data: {
          requestLineId: line.id,
          quantity: line.qtyIssued, // đổi CẢ DÒNG (chốt 30/09/2026)
          fromSizeId: line.actualSizeId ?? line.sizeId,
          toSizeId: ex.toSizeId,
          reason: withOverride(ex.reason),
          requestedById: actorId,
          returnOmCode,
          returnShipDate,
        },
      });
      await tx.uniformRequestLine.update({ where: { id: line.id }, data: { status: LINE_STATUS.EXCHANGE_PENDING } });
      await recordStatusChange(
        tx, requestId, line.id, line.status, LINE_STATUS.EXCHANGE_PENDING, actorId,
        `Đổi sang size ${sizeById.get(ex.toSizeId)?.code ?? ""}: ${withOverride(ex.reason)}`,
      );
    }
    // Yêu cầu đã đóng ⇒ mở lại (chờ HC đổi size); vỏ Request mở lại theo.
    await refreshRequestStatus(tx, requestId, actorId);
    if (request.requestId) {
      await tx.request.update({ where: { id: request.requestId }, data: { status: "IN_PROGRESS", completedAt: null } }).catch(() => null);
      await logAudit(tx, { requestId: request.requestId, actorId, action: "UNIFORM_SIZE_EXCHANGE_REQUESTED", meta: { exchangeCount: exchanges.length } });
    }
    return tx.uniformRequest.findUniqueOrThrow({ where: { id: requestId }, include: REQUEST_INCLUDE });
  });
  return { request: result, exchangeCount: exchanges.length };
}

/** Yêu cầu đổi size đang chờ HC — cho khung nhắc ở trang Tiếp nhận yêu cầu. */
export async function listPendingExchanges() {
  const rows = await prisma.uniformSizeExchange.findMany({
    where: { status: "REQUESTED" },
    include: {
      requestLine: {
        select: {
          employeeName: true,
          employeeKey: true,
          uniformRequestId: true,
          item: { select: { name: true } },
          uniformRequest: { select: { code: true, secretaryName: true } },
        },
      },
    },
    orderBy: { requestedAt: "asc" },
  });
  const sizeIds = [...new Set(rows.flatMap((r) => [r.fromSizeId, r.toSizeId]).filter((x): x is string => !!x))];
  const sizes = sizeIds.length ? await prisma.uniformSize.findMany({ where: { id: { in: sizeIds } }, select: { id: true, code: true } }) : [];
  const code = new Map(sizes.map((z) => [z.id, z.code]));
  return rows.map((r) => ({
    id: r.id,
    requestId: r.requestLine.uniformRequestId,
    requestCode: r.requestLine.uniformRequest.code,
    secretaryName: r.requestLine.uniformRequest.secretaryName,
    employeeKey: r.requestLine.employeeKey,
    employeeName: r.requestLine.employeeName,
    itemName: r.requestLine.item.name,
    quantity: r.quantity,
    fromSize: r.fromSizeId ? code.get(r.fromSizeId) ?? null : null,
    toSize: code.get(r.toSizeId) ?? null,
    reason: r.reason,
    requestedAt: r.requestedAt,
    returnOmCode: r.returnOmCode,
    returnShipDate: r.returnShipDate,
  }));
}

// ─── Máy trạng thái ở cấp yêu cầu ────────────────────────────────────────────

export async function refreshRequestStatus(tx: Prisma.TransactionClient, requestId: string, actorId: string) {
  const request = await tx.uniformRequest.findUniqueOrThrow({
    where: { id: requestId },
    include: { lines: { select: { status: true } } },
  });

  const next = deriveRequestStatus(request.lines.map((l) => l.status), request.status);
  if (next === request.status) return;

  await tx.uniformRequest.update({
    where: { id: requestId },
    data: {
      status: next,
      closedAt: next === REQUEST_STATUS.CLOSED ? new Date() : null,
    },
  });
  await recordStatusChange(tx, requestId, null, request.status, next, actorId, "Tự động theo trạng thái các dòng");

  // Đóng luôn vỏ Request để nó không treo trong hàng đợi ticket.
  if (next === REQUEST_STATUS.CLOSED && request.requestId) {
    await tx.request.update({
      where: { id: request.requestId },
      data: { status: "COMPLETED", completedAt: new Date() },
    });
  }
}

/** Huỷ yêu cầu. Không thu hồi phần đã cấp — chỉ dừng phần chưa cấp. */
export async function cancelRequest(requestId: string, actorId: string, reason: string) {
  if (!reason.trim()) throw new AppError("Huỷ yêu cầu bắt buộc ghi lý do", 400);
  const request = await prisma.uniformRequest.findUnique({ where: { id: requestId }, include: { lines: true } });
  if (!request) throw new AppError("Không tìm thấy yêu cầu", 404);
  if (request.status === REQUEST_STATUS.CLOSED) throw new AppError("Yêu cầu đã đóng", 409);

  return prisma.$transaction(async (tx) => {
    for (const line of request.lines) {
      if (line.status === LINE_STATUS.RECEIVED || line.status === LINE_STATUS.CANCELLED) continue;
      await tx.uniformRequestLine.update({ where: { id: line.id }, data: { status: LINE_STATUS.CANCELLED } });
      await recordStatusChange(tx, requestId, line.id, line.status, LINE_STATUS.CANCELLED, actorId, reason);
    }
    const updated = await tx.uniformRequest.update({
      where: { id: requestId },
      data: { status: REQUEST_STATUS.CANCELLED, closedAt: new Date() },
    });
    await recordStatusChange(tx, requestId, null, request.status, REQUEST_STATUS.CANCELLED, actorId, reason);
    if (request.requestId) {
      await tx.request.update({ where: { id: request.requestId }, data: { status: "CANCELLED" } });
      await logAudit(tx, {
        requestId: request.requestId,
        actorId,
        action: "UNIFORM_REQUEST_CANCELLED",
        toValue: REQUEST_STATUS.CANCELLED,
        meta: { reason },
      });
    }
    return updated;
  });
}

/**
 * HC XOÁ một người có hồ sơ tuyển bị HUỶ trên Workday khỏi yêu cầu (Thy 16/11/2026). Chỉ khi CHƯA cấp món
 * nào cho người đó — món đã cấp phải qua Trả kho để kho khớp. Xoá hẳn các dòng (không để dòng "Đã huỷ" làm
 * rối bảng), ghi nhật ký ở cấp yêu cầu. Hết người ⇒ yêu cầu tự huỷ.
 */
export async function removeRescindedEmployee(requestId: string, employeeKey: string, actorId: string) {
  const request = await prisma.uniformRequest.findUnique({ where: { id: requestId }, include: { lines: { include: { issues: { select: { id: true } } } } } });
  if (!request) throw new AppError("Không tìm thấy yêu cầu", 404);
  if (request.status === REQUEST_STATUS.CLOSED || request.status === REQUEST_STATUS.CANCELLED) {
    throw new AppError("Yêu cầu đã đóng / huỷ — không xoá được", 409);
  }
  const lines = request.lines.filter((l) => l.employeeKey === employeeKey);
  if (lines.length === 0) throw new AppError("Người này không có trong yêu cầu", 404);
  const emp = employeeKey.startsWith("PA:")
    ? await prisma.assetEmployee.findUnique({ where: { id: employeeKey.slice(3) }, select: { hireRescindedAt: true } })
    : null;
  if (!emp?.hireRescindedAt) throw new AppError("Chỉ xoá được người có hồ sơ tuyển đã huỷ trên Workday", 409);
  if (lines.some((l) => l.qtyIssued > 0 || l.issues.length > 0)) {
    throw new AppError("Đã cấp hàng cho người này — dùng Trả kho để thu lại, không xoá được", 409);
  }
  const who = `${lines[0].employeeName}${lines[0].employeeCode ? ` (${lines[0].employeeCode})` : ""}`;
  const note = `Xoá ${who} khỏi yêu cầu — hồ sơ tuyển đã huỷ trên Workday`;
  const left = request.lines.length - lines.length;

  return prisma.$transaction(async (tx) => {
    await tx.uniformRequestLine.deleteMany({ where: { id: { in: lines.map((l) => l.id) } } });
    // Dòng cấp phát sinh đã chốt có kèm điều chỉnh định mức — bỏ luôn để định mức người này không bị cộng.
    const adj = lines.map((l) => l.adjustmentId).filter((x): x is string => !!x);
    if (adj.length) await tx.uniformEntitlementAdjustment.deleteMany({ where: { id: { in: adj } } });
    if (left === 0) {
      const updated = await tx.uniformRequest.update({ where: { id: requestId }, data: { status: REQUEST_STATUS.CANCELLED, closedAt: new Date() } });
      await recordStatusChange(tx, requestId, null, request.status, REQUEST_STATUS.CANCELLED, actorId, note);
      if (request.requestId) await tx.request.update({ where: { id: request.requestId }, data: { status: "CANCELLED" } });
      return updated;
    }
    await recordStatusChange(tx, requestId, null, request.status, request.status, actorId, note);
    await refreshRequestStatus(tx, requestId, actorId);
    if (request.requestId) {
      await logAudit(tx, { requestId: request.requestId, actorId, action: "UNIFORM_REQUEST_EMPLOYEE_REMOVED", meta: { employeeKey, reason: "HIRE_RESCINDED" } });
    }
    return tx.uniformRequest.findUniqueOrThrow({ where: { id: requestId } });
  });
}

/** Trạng thái HC đóng tay được (đã gửi HC, chưa xong). Nháp là việc của thư ký. */
export const HC_CLOSABLE_STATUSES: readonly string[] = [
  REQUEST_STATUS.SUBMITTED,
  REQUEST_STATUS.IN_PROGRESS,
  REQUEST_STATUS.PARTIALLY_ISSUED,
  REQUEST_STATUS.COMPLETED,
];

/**
 * HC ĐÓNG yêu cầu (Thy 23/10/2026): đối chiếu file HC thấy yêu cầu không cần theo dõi tiếp
 * (đã phát ngoài hệ thống, thư ký không bấm Đã nhận…). Khác Huỷ: phần ĐÃ CẤP coi như đã nhận
 * (HC xác nhận thay thư ký), chỉ phần CHƯA CẤP mới dừng ⇒ trả lại định mức cho nhân viên.
 * Không đụng kho — hàng đã cấp đã trừ kho lúc cấp. Dòng chờ đổi size phải xử lý xong trước.
 */
export async function closeRequestByHc(requestId: string, actorId: string, reason: string) {
  if (!reason.trim()) throw new AppError("Đóng yêu cầu bắt buộc ghi lý do", 400);
  const request = await prisma.uniformRequest.findUnique({ where: { id: requestId }, include: { lines: true } });
  if (!request) throw new AppError("Không tìm thấy yêu cầu", 404);
  if (!HC_CLOSABLE_STATUSES.includes(request.status)) throw new AppError("Chỉ đóng được yêu cầu đã gửi P.HC và chưa đóng / huỷ", 409);
  if (request.lines.some((l) => l.status === LINE_STATUS.EXCHANGE_PENDING)) {
    throw new AppError("Yêu cầu còn món chờ đổi size — xử lý đổi size trước rồi mới đóng", 409);
  }
  const note = `P.HC đóng yêu cầu: ${reason.trim()}`;

  return prisma.$transaction(async (tx) => {
    let received = 0;
    for (const line of request.lines) {
      if (isLineClosed(line.status)) continue;
      // Đã cấp (đủ hoặc một phần) ⇒ đã nhận phần đã cấp; chưa cấp gì ⇒ huỷ dòng.
      const next = line.qtyIssued > 0 ? LINE_STATUS.RECEIVED : LINE_STATUS.CANCELLED;
      if (next === LINE_STATUS.RECEIVED) received++;
      await tx.uniformRequestLine.update({ where: { id: line.id }, data: { status: next } });
      await recordStatusChange(tx, requestId, line.id, line.status, next, actorId, note);
    }
    if (received > 0) {
      await tx.uniformReceipt.create({ data: { uniformRequestId: requestId, confirmedById: actorId, note } });
    }
    const updated = await tx.uniformRequest.update({
      where: { id: requestId },
      data: { status: REQUEST_STATUS.CLOSED, closedAt: new Date() },
    });
    await recordStatusChange(tx, requestId, null, request.status, REQUEST_STATUS.CLOSED, actorId, note);
    if (request.requestId) {
      await tx.request.update({ where: { id: request.requestId }, data: { status: "COMPLETED", completedAt: new Date() } });
      await logAudit(tx, {
        requestId: request.requestId,
        actorId,
        action: "UNIFORM_REQUEST_CLOSED_BY_HC",
        toValue: REQUEST_STATUS.CLOSED,
        meta: { reason, receivedLines: received },
      });
    }
    return updated;
  });
}

// ─── Cấp theo đợt: một chuyến hàng cho một đơn vị ────────────────────────────

/**
 * Hàng chờ cấp của HC: mọi yêu cầu đã gửi mà còn món chưa cấp, kèm đơn vị của
 * người nhận để gom nhóm. Size trả về là size SẼ TRỪ KHO (thực cấp nếu HC đã đổi).
 */
/**
 * Mã OM đã dùng gần đây — gợi ý cho ô "Mã OM" khi cấp. Nhiều nhân viên chung
 * một phiếu OM ⇒ HC chọn lại mã cũ thay vì gõ tay (gõ lệch một ký tự là tách phiếu).
 */
export async function listRecentOmCodes(limit = 30) {
  const [issueRows, requestRows] = await Promise.all([
    prisma.uniformIssue.groupBy({
      by: ["omCode"],
      where: { omCode: { not: null } },
      _count: { _all: true },
      _max: { issuedAt: true, deliveryDate: true },
    }),
    // Đợt cấp trước khi có cột omCode trên từng đợt chỉ lưu mã ở yêu cầu.
    prisma.uniformRequest.groupBy({
      by: ["omCode"],
      where: { omCode: { not: null } },
      _count: { _all: true },
      _max: { updatedAt: true, deliveryDate: true },
    }),
  ]);
  const byCode = new Map<string, { omCode: string; issueCount: number; lastIssuedAt: Date | null; deliveryDate: Date | null }>();
  for (const r of issueRows) {
    byCode.set(r.omCode!, { omCode: r.omCode!, issueCount: r._count._all, lastIssuedAt: r._max.issuedAt, deliveryDate: r._max.deliveryDate });
  }
  for (const r of requestRows) {
    if (byCode.has(r.omCode!)) continue;
    byCode.set(r.omCode!, { omCode: r.omCode!, issueCount: r._count._all, lastIssuedAt: r._max.updatedAt, deliveryDate: r._max.deliveryDate });
  }
  return [...byCode.values()]
    .sort((a, b) => (b.lastIssuedAt?.getTime() ?? 0) - (a.lastIssuedAt?.getTime() ?? 0))
    .slice(0, limit);
}

export async function listIssueQueue() {
  const rows = await prisma.uniformRequest.findMany({
    where: { status: { in: [REQUEST_STATUS.SUBMITTED, REQUEST_STATUS.IN_PROGRESS, REQUEST_STATUS.PARTIALLY_ISSUED] },
      // Đang chờ P.HC duyệt huỷ cả yêu cầu ⇒ không đưa vào hàng chờ cấp (17/11/2026).
      cancelRequests: { none: { status: "REQUESTED", employeeKey: null } },
    },
    include: {
      lines: {
        include: {
          item: { select: { id: true, name: true, sortOrder: true } },
          size: { select: { id: true, code: true } },
          actualSize: { select: { id: true, code: true, itemId: true, item: { select: { name: true } } } },
        },
        orderBy: [{ employeeName: "asc" }, { createdAt: "asc" }],
      },
    },
    orderBy: { submittedAt: "asc" },
  });

  const paIds = [...new Set(rows.flatMap((r) => r.lines.map((l) => l.employeeKey)).filter((k) => k.startsWith("PA:")).map((k) => k.slice(3)))];
  const emps = paIds.length
    ? await prisma.assetEmployee.findMany({ where: { id: { in: paIds } }, select: { id: true, department: true, orgStructureId: true } })
    : [];
  const deptOf = new Map(emps.map((e) => [e.id, e.department]));
  const orgOf = new Map(emps.map((e) => [e.id, e.orgStructureId]));
  // Chỉ huy trưởng từng đơn vị — HC thấy trước ai sẽ được CC khi cấp đợt.
  const commanders = await resolveSiteCommanders(emps.map((e) => e.orgStructureId ?? ""));

  return rows
    .map((r) => {
      const lines = r.lines
        .filter((l) => l.status !== LINE_STATUS.REJECTED && l.status !== LINE_STATUS.CANCELLED)
        .map((l) => {
          const target = l.status === LINE_STATUS.PENDING ? l.qtyRequested : l.qtyApproved;
          const size = l.actualSize ?? l.size;
          return {
            id: l.id,
            employeeKey: l.employeeKey,
            employeeName: l.employeeName,
            employeeCode: l.employeeCode,
            // Cấp thay khác giới ⇒ kiểm tồn theo MÓN thực xuất kho.
            itemId: l.actualSize?.itemId ?? l.itemId,
            itemName: l.actualSize && l.actualSize.itemId !== l.itemId ? `${l.item.name} → ${l.actualSize.item.name}` : l.item.name,
            itemOrder: l.item.sortOrder,
            sizeId: size?.id ?? null,
            sizeCode: size?.code ?? null,
            sizeChanged: !!l.actualSize,
            status: l.status,
            isExtraRequest: l.isExtraRequest,
            toIssue: Math.max(target - l.qtyIssued, 0),
          };
        })
        .filter((l) => l.toIssue > 0);
      const places = [...new Set(r.lines.map((l) => (l.employeeKey.startsWith("PA:") ? deptOf.get(l.employeeKey.slice(3)) : null)).filter((d): d is string => !!d))];
      const placeOrgId = r.lines
        .map((l) => (l.employeeKey.startsWith("PA:") ? orgOf.get(l.employeeKey.slice(3)) : null))
        .find((o): o is string => !!o) ?? null;
      return {
        id: r.id,
        code: r.code,
        status: r.status,
        secretaryName: r.secretaryName,
        submittedAt: r.submittedAt,
        place: places[0] ?? "Chưa rõ đơn vị",
        placeOrgId,
        commander: placeOrgId ? commanders.get(placeOrgId) ?? null : null,
        needsApproval: lines.some((l) => l.status === LINE_STATUS.PENDING),
        // Cấp phát sinh cần HC xem lý do + ảnh — không cho chốt hàng loạt.
        hasPendingExtra: lines.some((l) => l.status === LINE_STATUS.PENDING && l.isExtraRequest),
        lines,
      };
    })
    .filter((r) => r.lines.length > 0);
}

/**
 * Tab "Cấp bổ sung" của HC (02/11/2026): yêu cầu HC đã chốt bớt (kho hết size…) mà người đó VẪN còn được
 * nhận và chưa nằm trong yêu cầu nào khác — trước chỉ thấy nhãn "Còn N cấp sau" lẫn trong bảng, bị đẩy
 * xuống trang sau là quên. Cùng quy tắc với nhãn đó (computeFollowUps): cấp nốt / tạo yêu cầu mới ⇒ tự biến mất.
 * Bỏ dữ liệu nhập Excel (không có "chốt bớt") và dòng cấp phát sinh (phần bớt ngoài định mức, không ai nợ).
 */
export async function listPendingFollowUps() {
  const rows = await prisma.uniformRequest.findMany({
    where: {
      source: { not: REQUEST_SOURCE.LEGACY_IMPORT },
      status: { notIn: [REQUEST_STATUS.DRAFT, REQUEST_STATUS.CANCELLED] },
      lines: {
        some: {
          isExtraRequest: false,
          status: { notIn: [LINE_STATUS.PENDING, LINE_STATUS.CANCELLED] },
          qtyApproved: { lt: prisma.uniformRequestLine.fields.qtyRequested },
        },
      },
    },
    select: {
      id: true, code: true, status: true, source: true, fiscalYear: true, secretaryName: true, deliveryDate: true, submittedAt: true,
      lines: {
        select: {
          employeeKey: true, employeeName: true, itemId: true, status: true, qtyRequested: true, qtyApproved: true, isExtraRequest: true,
          item: { select: { name: true, sortOrder: true } },
        },
      },
    },
    orderBy: { createdAt: "asc" },
  });
  if (rows.length === 0) return [];
  const followUps = await computeFollowUps(rows.map((r) => ({ ...r, lines: r.lines.filter((l) => !l.isExtraRequest) })));

  const paIds = [...new Set(rows.flatMap((r) => r.lines.map((l) => l.employeeKey)).filter((k) => k.startsWith("PA:")).map((k) => k.slice(3)))];
  const deptOf = new Map(
    (await prisma.assetEmployee.findMany({ where: { id: { in: paIds } }, select: { id: true, department: true } })).map((e) => [e.id, e.department]),
  );

  return rows.flatMap((r) => {
    const f = followUps.get(r.id);
    if (!f) return [];
    const keys = new Set(f.employeeKeys);
    // Món HC chốt bớt của những người còn được nhận — gợi ý HC biết cấp nốt món gì.
    const cut = r.lines
      .filter((l) => keys.has(l.employeeKey) && !l.isExtraRequest && l.status !== LINE_STATUS.PENDING && l.status !== LINE_STATUS.CANCELLED && l.qtyRequested > l.qtyApproved)
      .sort((a, b) => a.item.sortOrder - b.item.sortOrder);
    const items = new Map<string, number>();
    for (const l of cut) items.set(l.item.name, (items.get(l.item.name) ?? 0) + l.qtyRequested - l.qtyApproved);
    const place = r.lines.map((l) => (l.employeeKey.startsWith("PA:") ? deptOf.get(l.employeeKey.slice(3)) : null)).find((d): d is string => !!d);
    return [{
      id: r.id,
      code: r.code,
      fiscalYear: r.fiscalYear,
      secretaryName: r.secretaryName,
      place: place ?? "Chưa rõ đơn vị",
      /** Đã giao phần chốt từ ngày này (chưa giao ⇒ ngày gửi HC) — tính "chờ N ngày". */
      since: r.deliveryDate ?? r.submittedAt,
      quantity: f.quantity,
      employees: [...keys].map((k) => ({ key: k, name: r.lines.find((l) => l.employeeKey === k)?.employeeName ?? k })),
      items: [...items].map(([name, qty]) => ({ name, qty })),
    }];
  });
}

/** HC khai / sửa email chỉ huy trưởng của một đơn vị. email null ⇒ xoá bản khai tay. */
export async function setSiteCommander(orgId: string, email: string | null, actorId: string) {
  if (email === null) {
    await prisma.uniformSiteCommander.deleteMany({ where: { orgId } });
  } else {
    await prisma.uniformSiteCommander.upsert({
      where: { orgId },
      create: { orgId, email, updatedById: actorId },
      update: { email, updatedById: actorId },
    });
  }
  return (await resolveSiteCommanders([orgId])).get(orgId) ?? null;
}

/**
 * CẤP MỘT ĐỢT cho nhiều yêu cầu: một mã OM, một ngày gửi — trong MỘT transaction.
 *
 *  - Dòng chưa chốt ⇒ chốt theo đúng số thư ký đề xuất (HC chọn cấp nghĩa là đồng ý).
 *    Dòng cấp phát sinh chưa chốt ⇒ từ chối cả đợt: phải mở yêu cầu xem lý do + ảnh.
 *  - Cấp HẾT phần còn thiếu của từng dòng, trừ kho theo size THỰC CẤP.
 *  - Thiếu hàng ở bất kỳ dòng nào ⇒ recordTransaction ném lỗi ⇒ huỷ cả đợt: không
 *    có chuyến hàng giao nửa vời mà hệ thống ghi như đã giao đủ.
 */
export async function issueBatch(
  requestIds: string[],
  actorId: string,
  meta: { omCode: string; deliveryDate: Date },
) {
  const requests = await prisma.uniformRequest.findMany({
    where: { id: { in: requestIds } },
    include: { lines: { include: { issues: true, actualSize: { select: { itemId: true } } } } },
  });
  if (requests.length !== new Set(requestIds).size) throw new AppError("Có yêu cầu không tồn tại", 404);

  for (const r of requests) {
    if (r.status === REQUEST_STATUS.DRAFT) throw new AppError(`${r.code} chưa được gửi`, 409);
    if (r.status === REQUEST_STATUS.CANCELLED || r.status === REQUEST_STATUS.CLOSED) {
      throw new AppError(`${r.code} đã kết thúc, không cấp được nữa`, 409);
    }
    if (r.lines.some((l) => l.status === LINE_STATUS.PENDING && l.isExtraRequest)) {
      throw new AppError(`${r.code} có dòng cấp phát sinh chưa duyệt — mở yêu cầu để xem lý do và ảnh rồi chốt riêng`, 409);
    }
    await assertNotPendingCancel(r.id, r.code, r.lines.map((l) => l.employeeKey));
  }

  {
    const today = vnDay(new Date());
    const floors: (string | null)[] = [];
    for (const r of requests) {
      const approved = await approvalDays(r.id, r.submittedAt ?? r.createdAt);
      for (const l of r.lines) {
        if (l.status === LINE_STATUS.REJECTED || l.status === LINE_STATUS.CANCELLED) continue;
        floors.push(l.status === LINE_STATUS.PENDING ? today : approved.get(l.id) ?? approved.get("*")!);
      }
    }
    assertNotBefore(meta.deliveryDate, maxDay(floors), "ngày P.HC chốt");
  }

  const omCode = meta.omCode.trim();
  let issuedLines = 0;

  await prisma.$transaction(async (tx) => {
    for (const r of requests) {
      for (const line of r.lines) {
        if (line.status === LINE_STATUS.REJECTED || line.status === LINE_STATUS.CANCELLED) continue;

        // 1. Chưa chốt ⇒ chốt theo số đề xuất.
        let qtyApproved = line.qtyApproved;
        let status = line.status;
        if (line.status === LINE_STATUS.PENDING) {
          qtyApproved = line.qtyRequested;
          status = resolveLineStatus(qtyApproved, line.qtyIssued);
          await tx.uniformRequestLine.update({ where: { id: line.id }, data: { qtyApproved, status } });
          await recordStatusChange(tx, r.id, line.id, LINE_STATUS.PENDING, status, actorId, "Chốt theo đề xuất (cấp theo đợt)");
        }

        // 2. Cấp hết phần còn thiếu.
        const quantity = qtyApproved - line.qtyIssued;
        if (quantity <= 0) continue;
        const batchNo = line.issues.length + 1;
        const stockTrx = await recordTransaction(tx, {
          itemId: line.actualSize?.itemId ?? line.itemId,
          sizeId: line.actualSizeId ?? line.sizeId,
          trxType: STOCK_TRX_TYPE.ISSUE,
          quantity,
          refType: "UNIFORM_ISSUE",
          refId: line.id,
          createdById: actorId,
          note: `Cấp cho ${line.employeeName} (đợt ${batchNo}, ${omCode})`,
        });
        await tx.uniformIssue.create({
          data: {
            requestLineId: line.id,
            batchNo,
            quantity,
            issuedById: actorId,
            stockTransactionId: stockTrx.id,
            omCode,
            deliveryDate: meta.deliveryDate,
          },
        });
        const nextStatus = resolveLineStatus(qtyApproved, line.qtyIssued + quantity);
        await tx.uniformRequestLine.update({
          where: { id: line.id },
          data: { qtyIssued: line.qtyIssued + quantity, status: nextStatus },
        });
        await recordStatusChange(tx, r.id, line.id, status, nextStatus, actorId, `Cấp đợt ${batchNo}`);
        issuedLines += 1;
      }

      await tx.uniformRequest.update({ where: { id: r.id }, data: { omCode, deliveryDate: meta.deliveryDate } });
      await refreshRequestStatus(tx, r.id, actorId);
      if (r.requestId) {
        await logAudit(tx, {
          requestId: r.requestId,
          actorId,
          action: "UNIFORM_ISSUED",
          meta: { batch: true, omCode, deliveryDate: meta.deliveryDate, requestCount: requests.length },
        });
      }
    }
  }, { timeout: 60_000 });

  if (issuedLines === 0) throw new AppError("Các yêu cầu đã chọn không còn món nào để cấp", 409);
  return { requestCount: requests.length, lineCount: issuedLines, omCode };
}

// ─── Truy vấn ────────────────────────────────────────────────────────────────

export interface ListRequestsFilter {
  /** Trạng thái (nhiều trạng thái cách dấu phẩy), hoặc "OVERDUE" = đang quá hạn (chờ HC hoặc chờ thư ký). */
  status?: string;
  /** Một hoặc nhiều năm tài chính. */
  fiscalYear?: number | number[];
  /**
   * Thư ký xem: yêu cầu người này TẠO hoặc được GÁN phụ trách (HC/admin tạo giùm). Nhiều id = cả mail nhóm và
   * bạn cùng nhóm (30/10/2026).
   */
  ownerId?: string | string[];
  /** Xem thêm (chỉ xem) yêu cầu ĐÃ GỬI có người nhận thuộc các khoá này — Tuyển dụng xem yêu cầu khối VP (30/10/2026). */
  alsoViewKeys?: string[] | null;
  search?: string;
  /** Đơn vị (công trường / phòng ban) của người nhận. */
  place?: string;
  /** Khối của người nhận (VP / SITE / MAT_BAO) — yêu cầu có ít nhất một dòng thuộc khối này. */
  khoi?: string;
  /** Ẩn nháp — HC chỉ thấy yêu cầu ĐÃ GỬI tới mình, nháp là việc riêng của thư ký. */
  excludeDrafts?: boolean;
  /** Chỉ yêu cầu có người nhận thuộc các khoá này — bộ lọc công ty CTD / UNC (13/10/2026). */
  employeeKeys?: string[] | null;
  limit?: number;
  offset?: number;
  /** false ⇒ bỏ tính "Còn N cấp sau" (chậm) — giao diện lấy sau qua computeFollowUps. */
  withFollowUp?: boolean;
}

/** Giá trị tab đặc biệt — không phải trạng thái lưu trong DB. */
export const OVERDUE_FILTER = "OVERDUE";

/**
 * Tính quá hạn cho mọi yêu cầu CHƯA ĐÓNG trong phạm vi lọc. Cùng một hàm với
 * email nhắc (overdueOf) ⇒ cái HC thấy ở tab "Quá hạn" khớp đúng cái hệ thống nhắc.
 * Chỉ quét yêu cầu còn mở nên số lượng nhỏ, tính trong bộ nhớ được.
 */
async function loadOverdueMap(base: Prisma.UniformRequestWhereInput): Promise<Map<string, OverdueInfo>> {
  const open = await prisma.uniformRequest.findMany({
    where: { AND: [base, { status: { in: ["SUBMITTED", "IN_PROGRESS", "PARTIALLY_ISSUED", "COMPLETED"] } }] },
    select: {
      id: true,
      status: true,
      submittedAt: true,
      deliveryDate: true,
      lines: {
        select: {
          status: true,
          issues: { select: { issuedAt: true }, orderBy: { issuedAt: "desc" }, take: 1 },
          exchanges: { where: { status: "DONE" }, select: { deliveryDate: true, resolvedAt: true } },
        },
      },
    },
  });
  const now = new Date();
  const interval = reminderIntervalDays();
  const map = new Map<string, OverdueInfo>();
  for (const r of open) {
    const info = overdueOf(
      {
        status: r.status,
        submittedAt: r.submittedAt,
        deliveryDate: latestShipment(r.deliveryDate, r.lines.flatMap((l) => l.exchanges)).at,
        lines: r.lines.map((l) => ({ status: l.status, lastIssuedAt: l.issues[0]?.issuedAt ?? null })),
      },
      now,
      interval,
    );
    if (info) map.set(r.id, info);
  }
  return map;
}

export type FollowUp = { quantity: number; employeeKeys: string[] };
type FollowUpRow = {
  id: string;
  status: string;
  source: string;
  fiscalYear: number;
  lines: { employeeKey: string; itemId: string; status: string; qtyRequested: number; qtyApproved: number }[];
};

/**
 * Nhãn "Còn N cấp sau" của từng yêu cầu. TÁCH khỏi listRequests (Thy 06/10/2026): phải tính
 * định mức từng người (~12ms/người) — một đợt nhập Excel 299 dòng = 176 người ≈ 2 giây ⇒ ô tìm
 * chậm. Danh sách trả ngay (followUp: false), giao diện gọi GET /requests/follow-up sau.
 */
export async function computeFollowUps(data: FollowUpRow[]): Promise<Map<string, FollowUp | null>> {
  // "Còn N cấp sau": phần HC chốt bớt mà người đó VẪN còn được nhận và CHƯA nằm
  // trong yêu cầu nào đang chờ. Tính từ định mức thật (remaining đã trừ đã nhận +
  // đang chờ) ⇒ thư ký tạo yêu cầu bổ sung hoặc đã cấp đủ thì nhãn tự biến mất.
  const entCache = new Map<string, Promise<Map<string, number> | null>>();
  const remainingOf = (employeeKey: string, fy: number) => {
    const key = `${employeeKey}|${fy}`;
    if (!entCache.has(key)) {
      entCache.set(
        key,
        getEntitlement(employeeKey)
          .then((v) => (v.blocked ? null : new Map(v.perItem.map((r) => [r.itemId, r.remaining]))))
          .catch(() => null),
      );
    }
    return entCache.get(key)!;
  };
  // Dữ liệu nhập từ Excel HC (Thy 02/10/2026): file HC chỉ để LƯU lịch sử, không đối chứng
  // hết được — người nào còn thiếu định mức thì vẫn phải hiện "Còn N cấp sau" để cấp tiếp.
  // Dòng nhập không có "HC chốt bớt" (đề xuất = đã cấp) nên lấy thẳng phần còn được nhận.
  // Một người có nhiều yêu cầu nhập ⇒ chỉ hiện ở yêu cầu GẦN NHẤT của người đó trong FY.
  const legacyRows = data.filter((r) => r.source === REQUEST_SOURCE.LEGACY_IMPORT);
  const latestLegacy = new Map<string, string>(); // `${employeeKey}|${fy}` → requestId
  if (legacyRows.length) {
    const keys = [...new Set(legacyRows.flatMap((r) => r.lines.map((l) => l.employeeKey)))];
    const all = await prisma.uniformRequestLine.findMany({
      where: { employeeKey: { in: keys }, uniformRequest: { source: REQUEST_SOURCE.LEGACY_IMPORT, status: { not: REQUEST_STATUS.CANCELLED } } },
      select: { employeeKey: true, uniformRequest: { select: { id: true, fiscalYear: true, deliveryDate: true, createdAt: true } } },
    });
    const at = new Map<string, number>();
    for (const l of all) {
      const k = `${l.employeeKey}|${l.uniformRequest.fiscalYear}`;
      const t = (l.uniformRequest.deliveryDate ?? l.uniformRequest.createdAt).getTime();
      if (!at.has(k) || t > at.get(k)!) { at.set(k, t); latestLegacy.set(k, l.uniformRequest.id); }
    }
  }
  // Tính định mức TRƯỚC cho mọi người cần, song song có giới hạn (Thy 06/10/2026: ô tìm chậm
  // 2–3 giây — trước đây mỗi yêu cầu nhập Excel tính lần lượt từng người, đợt lớn hàng chục người).
  const needed = new Set<string>();
  for (const row of data) {
    if (row.status === REQUEST_STATUS.DRAFT || row.status === REQUEST_STATUS.CANCELLED) continue;
    for (const l of row.lines) {
      const legacyLatest = row.source === REQUEST_SOURCE.LEGACY_IMPORT && latestLegacy.get(`${l.employeeKey}|${row.fiscalYear}`) === row.id;
      const cut = row.source !== REQUEST_SOURCE.LEGACY_IMPORT && l.status !== LINE_STATUS.PENDING && l.status !== LINE_STATUS.CANCELLED && l.qtyRequested > l.qtyApproved;
      if (legacyLatest || cut) needed.add(`${l.employeeKey}|${row.fiscalYear}`);
    }
  }
  const queue = [...needed];
  await Promise.all(
    Array.from({ length: Math.min(8, queue.length) }, async () => {
      for (let k = queue.shift(); k; k = queue.shift()) {
        const [employeeKey, fy] = [k.slice(0, k.lastIndexOf("|")), Number(k.slice(k.lastIndexOf("|") + 1))];
        await remainingOf(employeeKey, fy);
      }
    }),
  );

  const withFollowUp = await Promise.all(
    data.map(async (row): Promise<{ id: string; followUp: FollowUp | null }> => {
      if (row.status === REQUEST_STATUS.DRAFT || row.status === REQUEST_STATUS.CANCELLED) return { id: row.id, followUp: null };
      if (row.source === REQUEST_SOURCE.LEGACY_IMPORT) {
        let quantity = 0;
        const employeeKeys = new Set<string>();
        for (const key of new Set(row.lines.map((l) => l.employeeKey))) {
          if (latestLegacy.get(`${key}|${row.fiscalYear}`) !== row.id) continue;
          const rem = await remainingOf(key, row.fiscalYear);
          const q = rem ? [...rem.values()].reduce((s, v) => s + Math.max(v, 0), 0) : 0;
          if (q > 0) { quantity += q; employeeKeys.add(key); }
        }
        return { id: row.id, followUp: quantity > 0 ? { quantity, employeeKeys: [...employeeKeys] } : null };
      }
      const cutByItem = new Map<string, { employeeKey: string; itemId: string; cut: number }>();
      for (const l of row.lines) {
        if (l.status === LINE_STATUS.PENDING || l.status === LINE_STATUS.CANCELLED) continue;
        const cut = l.qtyRequested - l.qtyApproved;
        if (cut <= 0) continue;
        const k = `${l.employeeKey}|${l.itemId}`;
        const cur = cutByItem.get(k) ?? { employeeKey: l.employeeKey, itemId: l.itemId, cut: 0 };
        cur.cut += cut;
        cutByItem.set(k, cur);
      }
      if (cutByItem.size === 0) return { id: row.id, followUp: null };
      let quantity = 0;
      const employeeKeys = new Set<string>();
      for (const c of cutByItem.values()) {
        const remaining = (await remainingOf(c.employeeKey, row.fiscalYear))?.get(c.itemId) ?? 0;
        const q = Math.min(c.cut, Math.max(remaining, 0));
        if (q > 0) {
          quantity += q;
          employeeKeys.add(c.employeeKey);
        }
      }
      return { id: row.id, followUp: quantity > 0 ? { quantity, employeeKeys: [...employeeKeys] } : null };
    }),
  );

  return new Map(withFollowUp.map((x) => [x.id, x.followUp]));
}

/** "Còn N cấp sau" cho các yêu cầu theo id — ownerId (thư ký) ⇒ chỉ yêu cầu của người đó, như danh sách. */
/** Điều kiện "yêu cầu của tôi" — người tạo / thư ký phụ trách thuộc tập id, cộng phần được xem thêm. */
function ownerWhere(ownerId: string | string[], alsoViewKeys?: string[] | null): Prisma.UniformRequestWhereInput {
  const ids = Array.isArray(ownerId) ? ownerId : [ownerId];
  return {
    OR: [
      { createdById: { in: ids } },
      { secretaryUserId: { in: ids } },
      ...(alsoViewKeys?.length ? [{ status: { not: REQUEST_STATUS.DRAFT }, lines: { some: { employeeKey: { in: alsoViewKeys } } } }] : []),
    ],
  };
}

export async function followUpsFor(ids: string[], ownerId?: string | string[], alsoViewKeys?: string[] | null) {
  const rows = await prisma.uniformRequest.findMany({
    where: { id: { in: ids }, ...(ownerId ? ownerWhere(ownerId, alsoViewKeys) : {}) },
    select: {
      id: true, status: true, source: true, fiscalYear: true,
      lines: { select: { employeeKey: true, itemId: true, status: true, qtyRequested: true, qtyApproved: true } },
    },
  });
  return computeFollowUps(rows);
}

export async function listRequests(filter: ListRequestsFilter = {}) {
  // Điều kiện CHUNG cho mọi tab (phạm vi người xem + năm + ô tìm) — số đếm của
  // từng tab tính trên đúng điều kiện này, để con số khớp với danh sách khi bấm vào.
  const base: Prisma.UniformRequestWhereInput = {};
  if (filter.fiscalYear) {
    const fys = Array.isArray(filter.fiscalYear) ? filter.fiscalYear : [filter.fiscalYear];
    if (fys.length) base.fiscalYear = fys.length === 1 ? fys[0] : { in: fys };
  }
  const and: Prisma.UniformRequestWhereInput[] = [];
  if (filter.ownerId) and.push(ownerWhere(filter.ownerId, filter.alsoViewKeys));
  if (filter.employeeKeys) and.push({ lines: { some: { employeeKey: { in: filter.employeeKeys } } } });
  if (and.length) base.AND = [...and];
  if (filter.excludeDrafts) base.status = { not: REQUEST_STATUS.DRAFT };

  // Năm tài chính cho ô lọc — trên phạm vi người xem, KHÔNG lọc năm (không thì chỉ còn đúng năm đang chọn).
  const fyRows = await prisma.uniformRequest.findMany({
    where: { AND: [...and], ...(filter.excludeDrafts ? { status: { not: REQUEST_STATUS.DRAFT } } : {}) },
    select: { fiscalYear: true },
    distinct: ["fiscalYear"],
  });
  const fiscalYearOptions = fyRows.map((r) => r.fiscalYear).sort((a, b) => b - a);

  if (filter.khoi) {
    and.push({ lines: { some: { khoi: filter.khoi } } });
    base.AND = [...and];
  }

  // Danh sách đơn vị cho ô lọc — tính trên phạm vi người xem, TRƯỚC khi lọc đơn vị/ô tìm.
  const scopeKeys = await prisma.uniformRequestLine.findMany({
    where: { uniformRequest: { ...base } },
    select: { employeeKey: true },
    distinct: ["employeeKey"],
  });
  const scopeIds = scopeKeys.map((k) => k.employeeKey).filter((k) => k.startsWith("PA:")).map((k) => k.slice(3));
  const placeRows = scopeIds.length
    ? await prisma.assetEmployee.findMany({ where: { id: { in: scopeIds }, department: { not: null } }, select: { department: true }, distinct: ["department"] })
    : [];
  const placeOptions = placeRows.map((r) => r.department!).sort((a, b) => a.localeCompare(b, "vi"));

  if (filter.place) {
    const inPlace = await prisma.assetEmployee.findMany({ where: { department: filter.place }, select: { id: true } });
    base.AND = [...and, { lines: { some: { employeeKey: { in: inPlace.map((e) => `PA:${e.id}`) } } } }];
  }
  if (filter.search) {
    base.OR = [
      { code: { contains: filter.search, mode: "insensitive" } },
      { lines: { some: { employeeName: { contains: filter.search, mode: "insensitive" } } } },
      { lines: { some: { employeeCode: { contains: filter.search, mode: "insensitive" } } } },
    ];
  }

  const overdueMap = await loadOverdueMap(base);

  const where: Prisma.UniformRequestWhereInput = { ...base };
  if (filter.status === OVERDUE_FILTER) where.id = { in: [...overdueMap.keys()] };
  // Nhiều trạng thái cách dấu phẩy — tab gộp của thư ký "Chờ xử lý" / "Đang vận chuyển" (19/10/2026).
  else if (filter.status?.includes(",")) where.status = { in: filter.status.split(",").map((x) => x.trim()).filter(Boolean) };
  else if (filter.status) where.status = filter.status;

  const take = Math.min(Math.max(filter.limit ?? 20, 1), 100);
  const skip = Math.max(filter.offset ?? 0, 0);

  const [rows, total, grouped] = await Promise.all([
    prisma.uniformRequest.findMany({
      where,
      include: {
        lines: {
          select: {
            id: true, employeeKey: true, employeeName: true, khoi: true, itemId: true,
            qtyRequested: true, qtyApproved: true, qtyIssued: true, status: true,
            // Cho cột "Loại cấp" (thử việc / chính thức / phát sinh) và "Món".
            employmentGroup: true, isExtraRequest: true, sizeId: true,
            item: { select: { name: true, sortOrder: true } },
            // Hộp "Chốt tất cả" hiện bảng CBNV / Loại áo / Size / SL (29/10/2026).
            employeeCode: true,
            size: { select: { code: true } },
          },
        },
      },
      orderBy: { createdAt: "desc" },
      take,
      skip,
    }),
    prisma.uniformRequest.count({ where }),
    prisma.uniformRequest.groupBy({ by: ["status"], where: base, _count: { _all: true } }),
  ]);

  const counts: Record<string, number> = { ALL: 0, [OVERDUE_FILTER]: overdueMap.size };
  for (const g of grouped) {
    counts[g.status] = g._count._all;
    counts.ALL += g._count._all;
  }

  // HC 22/09/2026: danh sách phải cho biết "request từ ai, công trường nào" mà
  // không phải mở từng cái ra. Tên người tạo nằm ở bảng User, còn đơn vị suy từ
  // chính các dòng — gom một lượt thay vì truy vấn trong vòng lặp.
  const creatorIds = [...new Set(rows.map((r) => r.createdById))];
  const creators = creatorIds.length
    ? await prisma.user.findMany({ where: { id: { in: creatorIds } }, select: { id: true, name: true } })
    : [];
  const creatorName = new Map(creators.map((u) => [u.id, u.name]));

  const paIds = [
    ...new Set(
      rows.flatMap((r) => r.lines.map((l) => l.employeeKey))
        .filter((k) => k.startsWith("PA:"))
        .map((k) => k.slice(3)),
    ),
  ];
  const departments = paIds.length
    ? await prisma.assetEmployee.findMany({
        where: { id: { in: paIds } },
        select: { id: true, department: true },
      })
    : [];
  const departmentOf = new Map(departments.map((e) => [e.id, e.department]));
  // Cột "Giao hàng": lần gửi áo ĐỔI SIZE gần nhất (07/10/2026) — không thì chỉ thấy lần gửi đầu.
  const doneExchanges = rows.length
    ? await prisma.uniformSizeExchange.findMany({
        where: { status: "DONE", requestLine: { uniformRequestId: { in: rows.map((r) => r.id) } } },
        select: { deliveryDate: true, resolvedAt: true, omCode: true, requestLine: { select: { uniformRequestId: true } } },
      })
    : [];
  // Hạn đổi size (07/10/2026): dòng ĐÃ NHẬN có size ⇒ đổi được tới (ngày nhận + N ngày). Danh sách
  // hiện "Đổi size: còn N ngày" — thư ký khỏi mở từng yêu cầu. Lấy hạn MUỘN NHẤT của yêu cầu.
  const windowDays = exchangeWindowDays();
  const receivedLineIds = rows.flatMap((r) => (r.source === REQUEST_SOURCE.LEGACY_IMPORT ? [] : r.lines))
    .filter((l) => l.status === LINE_STATUS.RECEIVED && l.sizeId)
    .map((l) => l.id);
  const receivedAtByLine = new Map<string, Date>();
  if (receivedLineIds.length) {
    for (const h of await prisma.uniformStatusHistory.findMany({
      where: { lineId: { in: receivedLineIds }, toStatus: LINE_STATUS.RECEIVED },
      select: { lineId: true, createdAt: true },
    })) {
      const cur = receivedAtByLine.get(h.lineId!);
      if (!cur || h.createdAt > cur) receivedAtByLine.set(h.lineId!, h.createdAt);
    }
  }
  const exchangeUntilOf = (lines: { id: string }[]) => {
    let until: number | null = null;
    for (const l of lines) {
      const at = receivedAtByLine.get(l.id);
      if (at) until = Math.max(until ?? 0, at.getTime() + windowDays * 86_400_000);
    }
    return until && until > Date.now() ? new Date(until) : null;
  };
  // Trả hàng về kho (18/11/2026): "Trả hàng" khi còn món chờ P.HC nhận, "Hoàn tất trả hàng" khi P.HC đã nhận hết.
  const returns = rows.length
    ? await prisma.uniformHandback.findMany({
        where: { kind: "RETURN", status: { in: ["REQUESTED", "DONE"] }, requestLine: { uniformRequestId: { in: rows.map((r) => r.id) } } },
        select: { status: true, returnOmCode: true, returnShipDate: true, requestedAt: true, requestLine: { select: { uniformRequestId: true } } },
        orderBy: { requestedAt: "asc" },
      })
    : [];
  const returnInfo = new Map<string, { state: "RETURNING" | "RETURNED"; omCode: string | null; shipDate: Date | null }>();
  for (const r of returns) {
    const id = r.requestLine.uniformRequestId;
    const cur = returnInfo.get(id);
    returnInfo.set(id, {
      state: cur?.state === "RETURNING" || r.status === "REQUESTED" ? "RETURNING" : "RETURNED",
      omCode: r.returnOmCode ?? cur?.omCode ?? null,
      shipDate: r.returnShipDate ?? cur?.shipDate ?? null,
    });
  }
  const exchangeShipment = new Map<string, { deliveryDate: Date | null; omCode: string | null; count: number }>();
  for (const e of doneExchanges) {
    const id = e.requestLine.uniformRequestId;
    const at = e.deliveryDate ?? e.resolvedAt;
    const cur = exchangeShipment.get(id);
    const curAt = cur?.deliveryDate ?? null;
    exchangeShipment.set(id, {
      deliveryDate: !curAt || (at && at > curAt) ? at : curAt,
      omCode: !curAt || (at && at > curAt) ? e.omCode : cur!.omCode,
      count: (cur?.count ?? 0) + 1,
    });
  }
  // Tên đơn vị kiểu file HC ("Champarama Resort & spa") ⇒ khớp về dự án Workday cùng tên
  // ("UNC|CHAMPARAMA RESORT & SPA") để một công trường không bị tách làm hai nhóm.
  const projectByName = new Map<string, string>();
  for (const o of await prisma.assetOrg.findMany({ select: { name: true } })) {
    const key = projectKeyOf(o.name);
    if (key) projectByName.set(key.split("|")[1], key);
  }
  const siteOf = (dept: string | null | undefined) =>
    projectKeyOf(dept) ?? (dept ? projectByName.get(dept.normalize("NFC").replace(/\s+/g, " ").trim().toUpperCase()) ?? dept.trim() : "Chưa rõ đơn vị");

  // Công ty của yêu cầu (nhãn CTD / UNC trên danh sách HC — 13/10/2026): theo người nhận.
  const [ctdKeys, uncKeys] = await Promise.all([companyEmployeeKeys("CTD"), companyEmployeeKeys("UNC")]);
  // Cột "Giao hàng" (Thy 19/11/2026): lần gửi MỚI NHẤT của P.HC hoặc thư ký + số lần.
  const shipments = await loadShipments(rows.map((r) => r.id));
  const data = rows.map((row) => {
    const employeeKeys = [...new Set(row.lines.map((l) => l.employeeKey))];
    const company = employeeKeys.some((k) => uncKeys.has(k)) ? "UNC" : employeeKeys.some((k) => ctdKeys.has(k)) ? "CTD" : null;
    const places = [
      ...new Set(
        employeeKeys
          .filter((k) => k.startsWith("PA:"))
          .map((k) => departmentOf.get(k.slice(3)))
          .filter((d): d is string => !!d),
      ),
    ];
    // Công trường CHÍNH (panel "Chờ HC chốt" gom theo đây — Thy 05/10/2026): dự án 2 tầng
    // ("UNC|CHAMPARAMA RESORT & SPA") có đông người nhất trong yêu cầu; đơn vị không theo mẫu
    // dự án (phòng ban trụ sở, tên từ file HC) giữ nguyên tên.
    const perSite = new Map<string, number>();
    for (const k of employeeKeys) {
      const dept = k.startsWith("PA:") ? departmentOf.get(k.slice(3)) : null;
      const site = siteOf(dept);
      perSite.set(site, (perSite.get(site) ?? 0) + 1);
    }
    const [mainSite] = [...perSite.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    return {
      ...row,
      company,
      site: { name: mainSite?.[0] ?? "Chưa rõ đơn vị", others: Math.max(perSite.size - 1, 0) },
      exchangeShipment: exchangeShipment.get(row.id) ?? null,
      returnInfo: returnInfo.get(row.id) ?? null,
      lastShipment: shipments.get(row.id)?.at(-1) ?? null,
      shipmentCount: shipments.get(row.id)?.length ?? 0,
      /** Còn món chờ đổi size (19/11/2026) ⇒ nhãn "Chờ đổi size". */
      exchanging: row.lines.some((l) => l.status === LINE_STATUS.EXCHANGE_PENDING),
      exchangeUntil: exchangeUntilOf(row.lines),
      createdByName: creatorName.get(row.createdById) ?? null,
      employeeCount: employeeKeys.length,
      totalQty: row.lines.reduce((sum, l) => sum + (l.qtyApproved || l.qtyRequested), 0),
      places,
      overdue: overdueMap.get(row.id) ?? null,
    };
  });

  if (filter.withFollowUp === false) {
    return { data, total, limit: take, offset: skip, counts, placeOptions, fiscalYearOptions };
  }
  const followUps = await computeFollowUps(data);
  const withFollowUp = data.map((row) => ({ ...row, followUp: followUps.get(row.id) ?? null }));
  return { data: withFollowUp, total, limit: take, offset: skip, counts, placeOptions, fiscalYearOptions };
}

export async function getRequest(id: string) {
  const row = await prisma.uniformRequest.findUnique({ where: { id }, include: REQUEST_INCLUDE });
  if (!row) return null;
  // Nhật ký hiện "ai làm" bằng TÊN, không phải id — gom một lượt.
  const names = await loadUserNames([row.createdById, ...row.history.map((h) => h.actorId ?? "")]);
  const flat = flattenAttachments(row);
  // Chỉ huy trưởng các đơn vị trong yêu cầu — HC thấy trước ai được CC khi cấp.
  const paIds = [...new Set(row.lines.map((l) => l.employeeKey).filter((k) => k.startsWith("PA:")).map((k) => k.slice(3)))];
  const orgRows = paIds.length
    ? await prisma.assetEmployee.findMany({ where: { id: { in: paIds } }, select: { id: true, orgStructureId: true, department: true, jobTitle: true, hireRescindedAt: true, dateQuit: true } })
    : [];
  const placeOf = new Map(orgRows.filter((o) => o.orgStructureId).map((o) => [o.orgStructureId!, o.department ?? "—"]));
  const commanderMap = await resolveSiteCommanders([...placeOf.keys()]);
  // MSNV cũ (file Excel HC, BR-83) theo từng người — bảng chi tiết hiện cột "Mã NV cũ".
  const aliasMap = await loadAliasMap(row.lines.map((l) => l.employeeKey));
  // Hiện trạng cấp phát theo định mức năm của TỪNG người × loại áo (HC 02/10/2026: cột
  // "Trạng thái" của yêu cầu đã đóng lúc nào cũng "Đã nhận" — HC cần biết còn thiếu gì).
  const fulfillment: Record<string, { status: string; remaining: number; entitled: number; issued: number }> = {};
  for (const key of new Set(row.lines.map((l) => l.employeeKey))) {
    // Kỳ chứa ngày tạo yêu cầu — yêu cầu cũ thì xem đúng kỳ của nó.
    const ent = await getEntitlement(key, row.createdAt).catch(() => null);
    if (!ent || ent.blocked) continue;
    for (const r of ent.perItem) {
      fulfillment[`${key}|${r.itemId}`] = { status: r.fulfillment, remaining: r.remaining, entitled: r.entitled + r.adjustment, issued: r.issued };
    }
  }
  // Mốc nhỏ nhất của ô ngày gửi (giao diện khoá lịch; server vẫn tự chặn khi lưu).
  const approved = await approvalDays(row.id, row.submittedAt ?? row.createdAt);
  const toIssue = row.lines.filter((l) => l.status !== LINE_STATUS.PENDING && l.qtyIssued < l.qtyApproved);
  const deliveryFloors = {
    issue: maxDay(toIssue.map((l) => approved.get(l.id) ?? approved.get("*"))),
    exchange: Object.fromEntries(
      row.lines.flatMap((l) => l.exchanges.filter((e) => e.status === "REQUESTED").map((e) => [e.id, exchangeFloor(l.issues, e.requestedAt)])),
    ) as Record<string, string>,
  };
  return {
    ...flat,
    fulfillment,
    deliveryFloors,
    /** Số ngày được yêu cầu đổi size sau khi xác nhận nhận hàng. */
    exchangeWindowDays: exchangeWindowDays(),
    // Mã trong file HC có khi đã là mã mới ⇒ không lặp lại MSNV hiện tại ở cột "MSNV cũ".
    oldCodes: Object.fromEntries(
      [...aliasMap].map(([key, codes]) => {
        const current = new Set(row.lines.filter((l) => l.employeeKey === key).map((l) => l.employeeCode));
        return [key, codes.filter((c) => !current.has(c))];
      }),
    ),
    /** Chức danh Workday theo employeeKey (30/10/2026) — hiện dưới tên trong bảng chi tiết. */
    jobTitles: Object.fromEntries(orgRows.filter((o) => o.jobTitle).map((o) => [`PA:${o.id}`, o.jobTitle!])),
    /** Người có hồ sơ tuyển bị HUỶ trên Workday (16/11/2026) ⇒ cảnh báo thư ký + HC; HC xoá khỏi yêu cầu được. */
    rescinded: Object.fromEntries(orgRows.filter((o) => o.hireRescindedAt).map((o) => [`PA:${o.id}`, o.hireRescindedAt!.toISOString()])),
    /** Người đã báo nghỉ trên Workday (ngày nghỉ việc) — chỉ đồ của họ (và người hồ sơ huỷ) mới chuyển giao / trả kho được (18/11/2026). */
    quit: Object.fromEntries(orgRows.filter((o) => o.dateQuit).map((o) => [`PA:${o.id}`, o.dateQuit!.toISOString()])),
    /** Lịch sử giao hàng — mọi lần P.HC / thư ký gửi hàng có ngày gửi + mã OM (19/11/2026). */
    shipments: (await loadShipments([row.id])).get(row.id) ?? [],
    commanders: [...commanderMap.values()].map((c) => ({ ...c, place: placeOf.get(c.orgId) ?? "—" })),
    createdByName: names.get(row.createdById) ?? null,
    history: row.history.map((h) => ({ ...h, actorName: h.actorId ? names.get(h.actorId) ?? null : null })),
  };
}


// ─── Hồ sơ chi tiết & lịch sử của một nhân viên (màn hình U-03) ──────────────

/**
 * Thiết kế theo đúng thứ tự HC hỏi khi họp 21/09/2026:
 *   "List danh sách nhân viên, nhóm HĐ (thử việc/chính thức), hiện trạng cấp phát
 *    (đủ, cần bs, cấp dư), chi tiết (LS cấp phát)"
 *   "Thư ký vào xem, gõ tên người muốn cấp tiếp đồng phục và lịch sử, chi tiết"
 *
 * Nguyên tắc trình bày: GOM THEO NĂM TÀI CHÍNH, không phải một danh sách phẳng.
 * Định mức reset mỗi FY (BR-13) và chính sách đổi theo thời gian (BR-11), nên một
 * danh sách phẳng sẽ khiến người xem cộng nhầm số của hai năm khác chính sách
 * vào nhau. Mỗi khối FY tự mang theo: đang áp chính sách nào, định mức bao nhiêu,
 * đã cấp gì, còn thiếu gì, và từng đợt cấp cụ thể.
 */

export interface DossierIssue {
  issueId: string;
  batchNo: number;
  quantity: number;
  issuedAt: Date;
  issuedById: string;
  issuedByName: string | null;
  note: string | null;
  omCode: string | null;
  deliveryDate: Date | null;
}

export interface DossierLine {
  lineId: string;
  requestId: string;
  requestCode: string;
  requestStatus: string;
  requestSource: string;
  createdById: string;
  createdByName: string | null;
  itemId: string;
  itemName: string;
  sizeCode: string | null;
  /** Nhóm HĐ lúc tạo dòng — để tách riêng phần đã cấp lúc THỬ VIỆC (HC 22/09 §4.2). */
  employmentGroup: string | null;
  qtyRequested: number;
  qtyApproved: number;
  qtyIssued: number;
  outstanding: number;
  status: string;
  rejectReason: string | null;
  createdAt: Date;
  receivedAt: Date | null;
  /** Ai bấm "Đã nhận" (HC 12/10/2026). Tự xác nhận khi quá hạn ⇒ receivedAuto = true. */
  receivedByName: string | null;
  receivedAuto: boolean;
  /** Dòng cấp phát sinh (ngoài định mức). */
  isExtraRequest: boolean;
  issues: DossierIssue[];
}

/** Điều chỉnh định mức (cộng/trừ ngoài bảng) của một FY — ai duyệt, vì sao. */
export interface DossierAdjustment {
  id: string;
  itemId: string;
  itemName: string;
  quantity: number;
  reason: string;
  note: string | null;
  approvedByName: string | null;
  approvedAt: Date;
  /** Tự sinh khi HC chốt dòng cấp phát sinh (không phải nhập tay). */
  fromExtraRequest: boolean;
}

/** Một KỲ định mức 12 tháng (tên cũ "Year" giữ cho tương thích giao diện). */
export interface DossierYear {
  /** Năm tài chính dùng chọn chính sách của kỳ. */
  fiscalYear: number;
  /** "Kỳ 1 · 01/04/2026 – 31/03/2027" */
  label: string;
  period: EntitlementPeriod;
  /** Định mức / đã cấp / còn lại của riêng FY này, kèm hiện trạng và phần giải thích. */
  entitlement: EntitlementResult;
  lines: DossierLine[];
  adjustments: DossierAdjustment[];
  /** Tổng số lượng đã thực nhận trong FY — đọc từ UniformIssue, không ước lượng. */
  totalIssued: number;
}

export interface EmployeeDossier {
  employee: EntitlementView["employee"];
  hireDate: Date | null;
  officialDate: Date | null;
  /** FY mới nhất trước, để người xem thấy ngay tình hình năm hiện tại. */
  years: DossierYear[];
  /** Hiện trạng của KỲ đang chạy — con số HC nhìn đầu tiên. */
  current: { fiscalYear: number; period: EntitlementPeriod; entitlement: EntitlementResult } | null;
  /** Người chuyển công ty CTD ↔ UNC: đồ nhận ở công ty cũ, trước ngày chuyển — chỉ để xem, không trừ định mức (02/11/2026). */
  beforeTransfer: { transferredAt: Date; lines: DossierLine[]; totalIssued: number } | null;
  /** Phiếu cấp phát sinh HC nhập (ngoài định mức, không cộng vào "đã cấp") — Thy 26/10/2026. */
  extraIssues: EmployeeExtraIssue[];
}

/** Tên người dùng cho một loạt id, gộp một truy vấn. */
async function loadUserNames(ids: string[]): Promise<Map<string, string>> {
  const unique = [...new Set(ids.filter(Boolean))];
  if (unique.length === 0) return new Map();
  const users = await prisma.user.findMany({
    where: { id: { in: unique } },
    select: { id: true, name: true },
  });
  return new Map(users.map((u) => [u.id, u.name]));
}

/**
 * Hồ sơ đầy đủ của một nhân viên: hiện trạng FY hiện tại + toàn bộ lịch sử theo năm.
 *
 * Chỉ tính lại định mức cho những FY người này THỰC SỰ có phát sinh, cộng FY hiện
 * tại. Không dựng sẵn mọi năm — vừa tốn truy vấn vừa hiện ra hàng loạt năm trống.
 */
export async function getEmployeeDossier(
  employeeKey: string,
  opts: { allowDraftPolicy?: boolean } = {},
): Promise<EmployeeDossier> {
  const profile = await getProfileByKey(employeeKey);
  if (!profile) throw new AppError("Không tìm thấy nhân viên", 404);

  const lines = await prisma.uniformRequestLine.findMany({
    where: { employeeKey },
    include: {
      item: { select: { id: true, name: true } },
      size: { select: { code: true } },
      actualSize: { select: { code: true, itemId: true, item: { select: { name: true } } } },
      issues: { orderBy: { batchNo: "asc" } },
      uniformRequest: {
        select: { id: true, code: true, status: true, source: true, fiscalYear: true, createdById: true, secretaryName: true, secretaryEmail: true },
      },
    },
    orderBy: { createdAt: "desc" },
  });

  const adjustments = await prisma.uniformEntitlementAdjustment.findMany({
    where: { employeeKey },
    include: { item: { select: { name: true } }, requestLine: { select: { id: true } } },
    orderBy: { approvedAt: "desc" },
  });

  const actorIds = [
    ...lines.map((l) => l.uniformRequest.createdById),
    ...lines.flatMap((l) => l.issues.map((i) => i.issuedById)),
    ...adjustments.map((a) => a.approvedById),
  ];
  const names = await loadUserNames(actorIds);

  // Thư ký xác nhận "Đã nhận" theo cả yêu cầu, không theo từng dòng — nên mốc
  // nhận của một dòng là lần xác nhận gần nhất của yêu cầu chứa nó.
  const requestIds = [...new Set(lines.map((l) => l.uniformRequest.id))];
  const receipts = requestIds.length
    ? await prisma.uniformReceipt.findMany({
        where: { uniformRequestId: { in: requestIds } },
        select: { uniformRequestId: true, confirmedAt: true, confirmedById: true, isAuto: true },
        orderBy: { confirmedAt: "desc" },
      })
    : [];
  const receiptAt = new Map<string, Date>();
  const receiptBy = new Map<string, { id: string; isAuto: boolean }>();
  for (const r of receipts) {
    if (!receiptAt.has(r.uniformRequestId)) {
      receiptAt.set(r.uniformRequestId, r.confirmedAt);
      receiptBy.set(r.uniformRequestId, { id: r.confirmedById, isAuto: r.isAuto });
    }
  }
  const receiverNames = await loadUserNames([...receiptBy.values()].map((r) => r.id));

  // 05/10/2026: chia theo KỲ 12 tháng từ ngày vào làm (lib/uniform-period.ts), không theo năm
  // tài chính. Dòng cấp phát vào kỳ theo NGÀY CẤP đầu tiên (chưa cấp ⇒ ngày tạo dòng).
  const now = new Date();
  const lineDate = (l: (typeof lines)[number]) => l.issues[0]?.issuedAt ?? l.createdAt;
  const periodKey = (d: Date) => employeePeriodAt(profile, d).start.toISOString();
  // Chuyển công ty CTD ↔ UNC (02/11/2026): đồ nhận TRƯỚC ngày chuyển là lịch sử ở công ty cũ — không thuộc kỳ
  // định mức nào của công ty mới (lib/uniform-transfer.ts), tách riêng thành beforeTransfer.
  const transferAt = profile.transferredAt ?? null;
  const beforeTransfer = (l: (typeof lines)[number]) => !!transferAt && lineDate(l) < transferAt;
  const periods = new Map<string, Date>(); // khoá kỳ → một mốc nằm trong kỳ
  periods.set(periodKey(now), now);
  for (const l of lines) if (!beforeTransfer(l)) periods.set(periodKey(lineDate(l)), periods.get(periodKey(lineDate(l))) ?? lineDate(l));
  for (const a of adjustments) periods.set(periodKey(a.approvedAt), periods.get(periodKey(a.approvedAt)) ?? a.approvedAt);
  const allPeriods = [...periods.values()].map((d) => employeePeriodAt(profile, d)).sort((a, b) => b.start.getTime() - a.start.getTime());
  const currentKey = periodKey(now);

  const toDossierLine = (l: (typeof lines)[number]) => {
    // Lịch sử nhập từ Excel: script đứng tên tài khoản HC đầu tiên — hiện thư ký ghi
    // trong file và "Hành chính" chung, không hiện tên tài khoản chạy script.
    const legacy = l.uniformRequest.source === REQUEST_SOURCE.LEGACY_IMPORT;
    return {
    lineId: l.id,
    requestId: l.uniformRequest.id,
    requestCode: l.uniformRequest.code,
    requestStatus: l.uniformRequest.status,
    requestSource: l.uniformRequest.source,
    createdById: l.uniformRequest.createdById,
    // File không ghi thư ký (sheet VP của CTD) ⇒ "Hành chính", không lấy tên tài khoản chạy script.
    createdByName: legacy ? l.uniformRequest.secretaryName ?? l.uniformRequest.secretaryEmail ?? "Hành chính" : names.get(l.uniformRequest.createdById) ?? null,
    itemId: l.itemId,
    itemName: l.item.name,
    // Size THỰC đã nhận (HC đổi lúc chốt) — không phải size đăng ký. Cấp thay khác giới ⇒ kèm tên món.
    sizeCode: l.actualSize?.code ?? l.size?.code ?? null,
    substituteItemName: l.actualSize && l.actualSize.itemId !== l.itemId ? l.actualSize.item.name : null,
    actualNote: l.actualNote,
    employmentGroup: l.employmentGroup,
    qtyRequested: l.qtyRequested,
    qtyApproved: l.qtyApproved,
    qtyIssued: l.qtyIssued,
    outstanding: outstandingOf(l),
    status: l.status,
    rejectReason: l.rejectReason,
    createdAt: l.createdAt,
    receivedAt: l.status === LINE_STATUS.RECEIVED ? receiptAt.get(l.uniformRequest.id) ?? null : null,
    // Lịch sử nhập từ file: phiếu nhận đứng tên tài khoản chạy script ⇒ hiện thư ký ghi trong file.
    // Không có phiếu (dữ liệu cũ) ⇒ thư ký phụ trách ghi trên yêu cầu.
    receivedByName: l.status !== LINE_STATUS.RECEIVED
      ? null
      : legacy
        ? l.uniformRequest.secretaryName ?? null
        : (receiptBy.has(l.uniformRequest.id) ? receiverNames.get(receiptBy.get(l.uniformRequest.id)!.id) : null)
          ?? l.uniformRequest.secretaryName ?? names.get(l.uniformRequest.createdById) ?? null,
    receivedAuto: l.status === LINE_STATUS.RECEIVED && !!receiptBy.get(l.uniformRequest.id)?.isAuto,
    isExtraRequest: l.isExtraRequest,
    issues: l.issues.map((i) => ({
      issueId: i.id,
      batchNo: i.batchNo,
      quantity: i.quantity,
      issuedAt: i.issuedAt,
      issuedById: i.issuedById,
      issuedByName: legacy ? "Hành chính" : names.get(i.issuedById) ?? null,
      note: i.note,
      omCode: i.omCode,
      deliveryDate: i.deliveryDate,
    })),
    };
  };

  const years: DossierYear[] = [];
  for (const period of allPeriods) {
    const fy = period.fiscalYear;
    // Kỳ đã qua: tính tại NGÀY ĐẦU kỳ. Không dùng end − 1ms — 23:59:59.999 UTC sang giờ VN đã là ngày đầu kỳ sau
    // (02/11/2026: kỳ 1 hiện số 0 của kỳ 2).
    const entitlement = await getEntitlement(employeeKey, period.start > now || inPeriod(period, now) ? now : period.start, opts);
    const yearLines = lines
      .filter((l) => !beforeTransfer(l) && periodKey(lineDate(l)) === period.start.toISOString())
      .map(toDossierLine);

    years.push({
      fiscalYear: fy,
      label: period.label,
      period,
      entitlement,
      lines: yearLines,
      adjustments: adjustments
        .filter((a) => periodKey(a.approvedAt) === period.start.toISOString())
        .map((a) => ({
          id: a.id,
          itemId: a.itemId,
          itemName: a.item.name,
          quantity: a.quantity,
          reason: a.reason,
          note: a.note,
          approvedByName: names.get(a.approvedById) ?? null,
          approvedAt: a.approvedAt,
          fromExtraRequest: !!a.requestLine,
        })),
      totalIssued: yearLines.reduce((sum, l) => sum + l.issues.reduce((s, i) => s + i.quantity, 0), 0),
    });
  }

  const currentYear = years.find((y) => y.period.start.toISOString() === currentKey);
  const transferLines = lines.filter(beforeTransfer).map(toDossierLine);

  return {
    employee: (await getEntitlement(employeeKey, now, opts)).employee,
    hireDate: profile.hireDate,
    officialDate: profile.officialDate,
    years,
    current: currentYear ? { fiscalYear: currentYear.fiscalYear, period: currentYear.period, entitlement: currentYear.entitlement } : null,
    beforeTransfer: transferAt
      ? { transferredAt: transferAt, lines: transferLines, totalIssued: transferLines.reduce((s, l) => s + l.issues.reduce((n, i) => n + i.quantity, 0), 0) }
      : null,
    extraIssues: await listExtraIssuesForEmployee(employeeKey),
  };
}

// ─── Báo cáo theo năm tài chính (màn hình U-08) ──────────────────────────────

/** employeeKeys: phạm vi của quản lý (null = toàn bộ). Phần tồn kho luôn là số chung của kho. */
export async function getIssuanceReport(fiscalYear: number, employeeKeys: string[] | null = null) {
  const { from, to } = fiscalYearRange(fiscalYear);

  const [byItem, stockMovement] = await Promise.all([
    prisma.uniformRequestLine.groupBy({
      by: ["itemId", "khoi"],
      where: {
        uniformRequest: { fiscalYear, status: { not: REQUEST_STATUS.CANCELLED } },
        ...(employeeKeys ? { employeeKey: { in: employeeKeys } } : {}),
      },
      _sum: { qtyRequested: true, qtyApproved: true, qtyIssued: true },
      _count: { _all: true },
    }),
    prisma.uniformStockTransaction.groupBy({
      by: ["itemId", "sizeId", "trxType"],
      where: { trxDate: { gte: from, lte: to } },
      _sum: { quantity: true },
    }),
  ]);

  const itemIds = [...new Set([...byItem.map((r) => r.itemId), ...stockMovement.map((r) => r.itemId)])];
  const items = await prisma.uniformItem.findMany({
    where: { id: { in: itemIds } },
    select: { id: true, code: true, name: true },
  });
  const itemMap = new Map(items.map((i) => [i.id, i]));

  return {
    fiscalYear,
    from,
    to,
    issuance: byItem.map((r) => ({
      itemId: r.itemId,
      itemCode: itemMap.get(r.itemId)?.code ?? r.itemId,
      itemName: itemMap.get(r.itemId)?.name ?? r.itemId,
      khoi: r.khoi,
      lineCount: r._count._all,
      qtyRequested: r._sum.qtyRequested ?? 0,
      qtyApproved: r._sum.qtyApproved ?? 0,
      qtyIssued: r._sum.qtyIssued ?? 0,
    })),
    stockMovement: stockMovement.map((r) => ({
      itemId: r.itemId,
      itemCode: itemMap.get(r.itemId)?.code ?? r.itemId,
      itemName: itemMap.get(r.itemId)?.name ?? r.itemId,
      sizeId: r.sizeId,
      trxType: r.trxType,
      quantity: r._sum.quantity ?? 0,
    })),
  };
}
