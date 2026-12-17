/**
 * QUY ĐỔI HỒ SƠ NHÂN VIÊN → 3 chiều tra bảng định mức.
 *
 * ⚠️ File này KHÔNG đồng bộ dữ liệu. Việc đồng bộ đã có sẵn và đang chạy
 *    production: routes/assets.ts khối "PA Sync" đổ Power Automate vào
 *    asset_employees / asset_orgs, idempotent, có van manualOverride.
 *    Ở đây chỉ ĐỌC và ÁNH XẠ.
 *
 * Đây là lớp cô lập nguồn dữ liệu (quyết định D1 —
 * docs/uniform/06-implementation-plan.md). Toàn bộ phần còn lại của module chỉ
 * biết `UniformEmployeeProfile`, không biết dữ liệu đến từ đâu. Khi có tenant
 * Workday PRODUCTION (OQ-41) thì viết thêm một nguồn nữa ở đúng file này —
 * engine định mức, các route và UI không phải sửa dòng nào.
 *
 * ── Ba chiều lấy từ đâu (đã kiểm chứng trên code thật 21/09/2026) ────────────
 *   Nhóm HĐ : AssetEmployee.officialDate ≤ hôm nay ⇒ CHINH_THUC, ngược lại THU_VIEC
 *             Quy tắc này đang chạy production: routes/assets.ts:738-741
 *             (bộ lọc status=probation) và web .../assets/employees/page.tsx:60-67
 *   Khối    : AssetEmployee.orgStructureId → AssetOrg.dept
 *             (schema.prisma:1011 — true = phòng ban, false = công trường)
 *   Giới tính: AssetEmployee.gender, đã chuẩn hoá "nam"/"nu" tại tầng đồng bộ
 *
 * 🔴 Rủi ro R1 (06-implementation-plan.md §9): cả module đứng trên giả định
 *    `officialDate` đúng là ngày chính thức sau thử việc. Code EMS đang dùng nó
 *    với nghĩa đó, nhưng cần HR xác nhận trên mẫu 30 người trước khi go-live.
 */
import { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { AppError } from "../lib/app-error";
import {
  employmentGroupWhenNoOfficialDate,
  isPlaceholderCode,
  MAT_BAO_FIRST_MONTHS,
  MAT_BAO_FULL_MONTHS,
  SENIORITY_THRESHOLD_YEARS,
  type EmploymentGroup,
  type Gender,
  type Khoi,
} from "../lib/uniform-constants";
import { loadBuRegionMap, regionFromProvinceCode, resolveRegionWith } from "../lib/uniform-region";
import { inNode, projectKeyOf } from "../lib/uniform-project";
import type { Region } from "../lib/uniform-constants";
import { transferDateOf } from "../lib/uniform-transfer";
import type { UniformEmployeeProfile } from "./uniform-entitlement.service";

export type { UniformEmployeeProfile };

/** Khoá nhân viên trong module: "<nguồn>:<id>" để không đụng nhau giữa hai nguồn. */
export function paKey(assetEmployeeId: string): string {
  return `PA:${assetEmployeeId}`;
}
export function manualKey(externalEmployeeId: string): string {
  return `MB:${externalEmployeeId}`;
}

export function parseEmployeeKey(key: string): { source: "PA" | "MANUAL"; id: string } | null {
  const [prefix, ...rest] = key.split(":");
  const id = rest.join(":");
  if (!id) return null;
  if (prefix === "PA") return { source: "PA", id };
  if (prefix === "MB") return { source: "MANUAL", id };
  return null;
}

// ─── Ánh xạ từng chiều ───────────────────────────────────────────────────────

function mapGender(raw: string | null): Gender | null {
  if (!raw) return null;
  const v = raw.normalize("NFKC").trim().toLowerCase();
  if (v === "nam" || v === "male" || v === "m") return "NAM";
  if (v === "nu" || v === "nữ" || v === "female" || v === "f") return "NU";
  return null; // giá trị lạ ⇒ coi như thiếu, KHÔNG đoán (định mức nam/nữ khác hẳn nhau)
}

/**
 * Nhóm hợp đồng theo ngày chính thức.
 * `officialDate` null là ca của OQ-33 — nhân viên vào làm 2003–2008 không có dữ
 * liệu này. Mặc định coi là THỬ VIỆC — chốt OQ-33 30/09/2026 (cấu hình UNIFORM_NO_OFFICIAL_DATE_GROUP).
 * (OQ-33 đã chốt — xem uniform-constants.ts)
 */
export function employmentGroupFrom(officialDate: Date | null, now: Date): EmploymentGroup | null {
  if (!officialDate) return employmentGroupWhenNoOfficialDate();
  return officialDate.getTime() <= now.getTime() ? "CHINH_THUC" : "THU_VIEC";
}

/** Còn đang làm việc: chưa có ngày nghỉ, hoặc ngày nghỉ còn ở tương lai. */
export function isStillWorking(dateQuit: Date | null, now: Date): boolean {
  return !dateQuit || dateQuit.getTime() > now.getTime();
}

/**
 * Khối VP / SITE từ AssetOrg.dept.
 * dept = true → phòng ban → VP · dept = false → công trường → SITE.
 * Không tra được org ⇒ trả null để engine CHẶN có thông báo rõ, không đoán bừa.
 */
function mapKhoi(orgDept: boolean | null | undefined): Khoi | null {
  if (orgDept === true) return "VP";
  if (orgDept === false) return "SITE";
  return null;
}

/** CTD / UNC suy từ businessUnit, theo đúng cách routes/assets.ts đang làm. */
function mapLegalEntity(businessUnit: string | null): "CTD" | "UNC" | null {
  if (!businessUnit) return null;
  const v = businessUnit.trim().toLowerCase();
  if (v.includes("unc") || v.includes("uni")) return "UNC";
  if (v.includes("ctd") || v.includes("cot")) return "CTD";
  return null;
}

/** Số tháng tròn giữa hai mốc. Chưa qua ngày trong tháng thì chưa tính đủ tháng đó. */
function monthsBetween(from: Date, to: Date): number {
  return (to.getUTCFullYear() - from.getUTCFullYear()) * 12
    + (to.getUTCMonth() - from.getUTCMonth())
    - (to.getUTCDate() < from.getUTCDate() ? 1 : 0);
}

/**
 * Thâm niên tính bằng năm tròn kể từ ngày vào làm.
 * Dùng cho bậc thâm niên của chính sách cũ (Thông báo 2430/2024).
 */
export function seniorityYearsOf(hireDate: Date | null, now: Date): number | null {
  if (!hireDate) return null;
  const months = monthsBetween(hireDate, now);
  return months < 0 ? 0 : Math.floor(months / 12);
}

export { SENIORITY_THRESHOLD_YEARS };

// ─── Dựng profile ────────────────────────────────────────────────────────────

type AssetEmployeeRow = {
  id: string;
  code: string | null;
  name: string;
  gender: string | null;
  businessEmail: string | null;
  orgStructureId: string | null;
  department: string | null;
  businessUnit: string | null;
  dateEmployment: Date | null;
  officialDate: Date | null;
  originalHireDate?: Date | null;
  continuousServiceDate?: Date | null;
  dateQuit: Date | null;
  hireRescindedAt?: Date | null;
  workerType?: string | null;
  jobTitle?: string | null;
  workProvince?: string | null;
  workProvinceCode?: string | null;
};

function buildFromPa(
  row: AssetEmployeeRow,
  orgDept: boolean | null,
  now: Date,
  region: Region | null = null,
  aliasCodes: string[] = [],
  fileOfficial: Date | null = null,
): UniformEmployeeProfile {
  const gender = mapGender(row.gender);
  const khoi = mapKhoi(orgDept);
  const isActive = isStillWorking(row.dateQuit, now);
  // Thực tập sinh: không có nhóm hợp đồng (trước bị mặc định "Thử việc" vì không có ngày hết thử việc).
  const intern = (row.workerType ?? "").trim().toLowerCase() === "intern";
  // Workday trống ngày hết thử việc mà file HC đã cấp cho người này theo diện CHÍNH THỨC ⇒ theo file
  // (Thy 09/10/2026, vd Nguyễn Công Tâm: Workday trống, file ghi "Chính thức"). Workday có ngày thì
  // luôn dùng Workday — file chỉ là ảnh chụp lúc cấp, người đã lên chính thức sau đó không bị kéo lùi.
  // Chuyển công ty CTD ↔ UNC (HC 02/11/2026): luôn CHÍNH THỨC, tính từ ngày chuyển — không thử việc lại dù
  // Workday có đặt đợt thử việc mới (lib/uniform-transfer.ts).
  const transferredAt = transferDateOf(row);
  const officialDate = transferredAt ?? row.officialDate ?? fileOfficial;
  const employmentGroup = intern ? null : transferredAt ? "CHINH_THUC" : employmentGroupFrom(officialDate, now);
  const employmentGroupSource = transferredAt ? "TRANSFER" : row.officialDate ? "WORKDAY" : fileOfficial ? "HC_FILE" : "DEFAULT";

  const missingFields: string[] = [];
  if (!gender) missingFields.push("gender");
  if (!khoi) missingFields.push("khoi");
  if (!employmentGroup && !intern) missingFields.push("employmentGroup");
  if (!row.businessEmail) missingFields.push("email");

  return {
    employeeKey: paKey(row.id),
    workerType: row.workerType ?? null,
    jobTitle: row.jobTitle ?? null,
    employmentGroupSource,
    code: isPlaceholderCode(row.id) ? null : row.code ?? row.id,
    fullName: row.name,
    email: row.businessEmail,
    khoi,
    gender,
    employmentGroup,
    legalEntity: mapLegalEntity(row.businessUnit),
    hireDate: row.dateEmployment,
    officialDate,
    transferredAt,
    // Chỉ có hai công ty (CTD / UNC) ⇒ công ty cũ là công ty còn lại — để hồ sơ ghi "Unicons → Coteccons".
    transferredFrom: transferredAt ? (mapLegalEntity(row.businessUnit) === "CTD" ? "UNC" : mapLegalEntity(row.businessUnit) === "UNC" ? "CTD" : null) : null,
    firstHireDate: transferredAt ? row.originalHireDate ?? null : null,
    // Chuyển công ty không ngắt thâm niên ⇒ tính từ ngày vào làm đầu tiên.
    seniorityYears: seniorityYearsOf(transferredAt ? row.continuousServiceDate ?? row.originalHireDate ?? row.dateEmployment : row.dateEmployment, now),
    isActive,
    hireRescinded: !!row.hireRescindedAt,
    department: row.department,
    region,
    workProvince: row.workProvince ?? null,
    // Mã trong file HC có khi đã là mã mới ⇒ "MSNV cũ" không lặp lại MSNV hiện tại.
    aliasCodes: aliasCodes.filter((c) => c !== (row.code ?? row.id)),
    source: "PA",
    missingFields,
  };
}

type ExternalEmployeeRow = {
  id: string;
  code: string;
  fullName: string;
  email: string | null;
  gender: string | null;
  khoi: string;
  orgName: string | null;
  hireDate: Date | null;
  endDate: Date | null;
  isActive: boolean;
};

/**
 * Khối MAT_BAO nhập tay: NSDA thuê ngoài của BPO Mắt Bão, không có trong Power
 * Automate lẫn Workday (OQ-28).
 *
 * ⚠️ Nhóm HĐ của khối này KHÔNG xác định theo hợp đồng thử việc mà theo THỜI GIAN
 *    LÀM VIỆC: đủ 01 tháng → giai đoạn 1, đủ 03 tháng → giai đoạn 2
 *    (BR-28, và OQ-24 trong 05-policy-data.md §4.2). Bảng định mức của HC ánh xạ
 *    "Thử việc" ↔ mốc đủ 1 tháng, "Chính thức" ↔ tổng sau đủ 3 tháng.
 *    ✅ OQ-24: đã đối chiếu Công văn 2472/2024 bản gốc — đúng hai mốc 01 và 03 tháng.
 */


function buildFromExternal(row: ExternalEmployeeRow, now: Date, aliasCodes: string[] = []): UniformEmployeeProfile {
  const gender = mapGender(row.gender);
  const khoi = (row.khoi as Khoi) || "MAT_BAO";

  // Công văn 2472: đủ 01 tháng nhận đợt 1, đủ 03 tháng đạt tổng định mức.
  // CHƯA đủ 01 tháng ⇒ chưa phát sinh định mức. Đây KHÁC "định mức bằng 0":
  // người này rồi sẽ có quyền, chỉ là chưa tới lúc — nên để null cho engine chặn
  // kèm thông báo rõ, thay vì hiện bảng toàn số 0 khiến thư ký tưởng đã hết suất.
  let employmentGroup: EmploymentGroup | null = null;
  let notYetEligible = false;
  if (row.hireDate) {
    const months = monthsBetween(row.hireDate, now);
    if (months >= MAT_BAO_FULL_MONTHS) employmentGroup = "CHINH_THUC";
    else if (months >= MAT_BAO_FIRST_MONTHS) employmentGroup = "THU_VIEC";
    else notYetEligible = true;
  }

  const missingFields: string[] = [];
  if (!gender) missingFields.push("gender");
  if (notYetEligible) missingFields.push("matBaoNotYetEligible");
  else if (!employmentGroup) missingFields.push("hireDate");

  return {
    employeeKey: manualKey(row.id),
    code: isPlaceholderCode(row.code) ? null : row.code,
    fullName: row.fullName,
    email: row.email,
    khoi,
    gender,
    employmentGroup,
    legalEntity: null,
    hireDate: row.hireDate,
    officialDate: null,
    seniorityYears: seniorityYearsOf(row.hireDate, now),
    isActive: row.isActive && isStillWorking(row.endDate, now),
    department: row.orgName,
    // Khối Mắt Bão nhập tay, không gắn với AssetOrg nào nên không có BU để suy miền.
    region: null,
    aliasCodes: aliasCodes.filter((c) => c !== row.code),
    source: "MANUAL",
    missingFields,
  };
}

// ─── Truy vấn ────────────────────────────────────────────────────────────────

const PA_SELECT = {
  id: true, code: true, name: true, gender: true, businessEmail: true,
  orgStructureId: true, department: true, businessUnit: true,
  dateEmployment: true, officialDate: true, originalHireDate: true, continuousServiceDate: true, dateQuit: true, hireRescindedAt: true, workerType: true, jobTitle: true, workProvince: true, workProvinceCode: true,
} satisfies Prisma.AssetEmployeeSelect;

interface OrgInfo {
  dept: boolean;
  /** BU của đơn vị — nguồn duy nhất để suy ra Miền (HC 22/09/2026). */
  businessUnit: string | null;
}

/** Tra AssetOrg cho một loạt orgStructureId, trả map id → { dept, businessUnit }. */
async function loadOrgMap(orgIds: (string | null)[]): Promise<Map<string, OrgInfo>> {
  const ids = [...new Set(orgIds.filter((x): x is string => !!x))];
  if (ids.length === 0) return new Map();
  const orgs = await prisma.assetOrg.findMany({
    where: { id: { in: ids } },
    select: { id: true, dept: true, businessUnit: true },
  });
  return new Map(orgs.map((o) => [o.id, { dept: o.dept, businessUnit: o.businessUnit }]));
}

/**
 * Tra MSNV cũ (BR-80) cho một loạt khoá nhân viên.
 * Một người có thể có nhiều mã cũ — đổi định dạng mã nhiều lần thì có nhiều dòng.
 */
export async function loadAliasMap(employeeKeys: string[]): Promise<Map<string, string[]>> {
  const keys = [...new Set(employeeKeys)];
  if (keys.length === 0) return new Map();
  const rows = await prisma.uniformEmployeeAlias.findMany({
    where: { employeeKey: { in: keys } },
    select: { employeeKey: true, aliasCode: true },
    orderBy: { aliasCode: "asc" },
  });
  const map = new Map<string, string[]>();
  for (const row of rows) {
    const list = map.get(row.employeeKey) ?? [];
    list.push(row.aliasCode);
    map.set(row.employeeKey, list);
  }
  return map;
}

/**
 * Dựng hồ sơ cho một loạt bản ghi Power Automate.
 *
 * Gom ba truy vấn phụ (đơn vị · bảng BU→Miền · MSNV cũ) vào một chỗ để tra 50
 * nhân viên vẫn chỉ tốn 3 truy vấn, không phải 150.
 */
async function hydratePaRows(rows: AssetEmployeeRow[], now: Date): Promise<UniformEmployeeProfile[]> {
  if (rows.length === 0) return [];
  const [orgMap, regionMap, aliasMap, fileOfficial] = await Promise.all([
    loadOrgMap(rows.map((r) => r.orgStructureId)),
    loadBuRegionMap(),
    loadAliasMap(rows.map((r) => paKey(r.id))),
    loadFileOfficialMap(rows.filter((r) => !r.officialDate).map((r) => paKey(r.id))),
  ]);
  return rows.map((row) => {
    const org = row.orgStructureId ? orgMap.get(row.orgStructureId) ?? null : null;
    return buildFromPa(
      row,
      org?.dept ?? null,
      now,
      // Bảng BU→Miền của HC trước; BU chỉ là CTD/UNC thì theo tỉnh nơi làm việc trên Workday (12/10/2026).
      resolveRegionWith(regionMap, org?.businessUnit ?? null) ?? regionFromProvinceCode(row.workProvinceCode),
      aliasMap.get(paKey(row.id)) ?? [],
      fileOfficial.get(paKey(row.id)) ?? null,
    );
  });
}

/**
 * Người Workday TRỐNG ngày hết thử việc mà file Excel HC đã cấp theo diện CHÍNH THỨC ⇒ ngày coi như chính
 * thức = lần cấp chính thức sớm nhất trong file (Thy 09/10/2026). Chỉ đọc dòng nhập từ file (LEGACY_IMPORT).
 */
export async function loadFileOfficialMap(employeeKeys: string[]): Promise<Map<string, Date>> {
  const out = new Map<string, Date>();
  if (employeeKeys.length === 0) return out;
  const rows = await prisma.uniformRequestLine.findMany({
    where: { employeeKey: { in: employeeKeys }, employmentGroup: "CHINH_THUC", uniformRequest: { source: "LEGACY_IMPORT" } },
    select: { employeeKey: true, uniformRequest: { select: { createdAt: true } } },
  });
  for (const r of rows) {
    const at = r.uniformRequest.createdAt;
    const cur = out.get(r.employeeKey);
    if (!cur || at < cur) out.set(r.employeeKey, at);
  }
  return out;
}

export async function getProfileByKey(employeeKey: string, now = new Date()): Promise<UniformEmployeeProfile | null> {
  const parsed = parseEmployeeKey(employeeKey);
  if (!parsed) return null;

  if (parsed.source === "MANUAL") {
    const row = await prisma.uniformExternalEmployee.findUnique({ where: { id: parsed.id } });
    if (!row) return null;
    const aliasMap = await loadAliasMap([employeeKey]);
    return buildFromExternal(row, now, aliasMap.get(employeeKey) ?? []);
  }

  const row = await prisma.assetEmployee.findUnique({ where: { id: parsed.id }, select: PA_SELECT });
  if (!row) return null;
  const [profile] = await hydratePaRows([row], now);
  return profile ?? null;
}

export async function getProfilesByKeys(keys: string[], now = new Date()): Promise<Map<string, UniformEmployeeProfile>> {
  const result = new Map<string, UniformEmployeeProfile>();
  const paIds: string[] = [];
  const manualIds: string[] = [];

  for (const key of keys) {
    const parsed = parseEmployeeKey(key);
    if (!parsed) continue;
    (parsed.source === "PA" ? paIds : manualIds).push(parsed.id);
  }

  if (paIds.length > 0) {
    const rows = await prisma.assetEmployee.findMany({ where: { id: { in: paIds } }, select: PA_SELECT });
    for (const profile of await hydratePaRows(rows, now)) {
      result.set(profile.employeeKey, profile);
    }
  }

  if (manualIds.length > 0) {
    const rows = await prisma.uniformExternalEmployee.findMany({ where: { id: { in: manualIds } } });
    const aliasMap = await loadAliasMap(rows.map((r) => manualKey(r.id)));
    for (const row of rows) {
      const profile = buildFromExternal(row, now, aliasMap.get(manualKey(row.id)) ?? []);
      result.set(profile.employeeKey, profile);
    }
  }

  return result;
}

export interface EmployeeSearchOptions {
  /** Chuỗi tìm kiếm: email, mã nhân viên, hoặc họ tên. */
  query: string;
  /** Chỉ người thuộc các đơn vị này hoặc đơn vị con (CTD|GLOBAL CITY ⇒ cả CTD|GLOBAL CITY|CT5_THÁP A). Có thì query được để trống. */
  departments?: string[];
  /**
   * Giới hạn phạm vi của thư ký (BR-01). null / bỏ trống = không giới hạn
   * (HC / admin). Thư ký chỉ thấy nhân viên trong phạm vi được gán.
   */
  scope?: EmployeeScopeFilter | null;
  includeInactive?: boolean;
  limit?: number;
}

/** Điều kiện lọc phạm vi đã giải ra từ uniform_secretary_scopes. */
export interface EmployeeScopeFilter {
  all: boolean;
  orgIds: string[];
  deptNames: string[];
}

/**
 * Tra cứu nhân viên bằng email HOẶC mã nhân viên HOẶC họ tên.
 *
 * 🔴 BR-33b / OQ-45: KHÔNG được chỉ cho tra bằng email. Khảo sát Workday cho thấy
 *    25% nhân viên tuyển mới không có email, và Workday còn có hẳn nhóm tổ chức
 *    "Blue Worker Without Email" (OQ-38). Màn hình U-01 vì vậy phải hỗ trợ cả ba.
 */
export async function searchEmployees(opts: EmployeeSearchOptions, now = new Date()): Promise<UniformEmployeeProfile[]> {
  const query = opts.query.normalize("NFKC").trim();
  const departments = (opts.departments ?? []).map((d) => d.trim()).filter(Boolean);
  if (query.length < 2 && departments.length === 0) throw new AppError("Nhập ít nhất 2 ký tự để tìm kiếm", 400);
  const limit = Math.min(Math.max(opts.limit ?? 20, 1), 100);

  const scopeWhere: Prisma.AssetEmployeeWhereInput[] = [];
  if (opts.scope && !opts.scope.all) {
    // Nếu mảng scopes rỗng -> Trả về mảng rỗng [] ngay lập tức (không thấy ai)
    if (opts.scope.orgIds.length === 0 && opts.scope.deptNames.length === 0) {
      return [];
    }
    const or: Prisma.AssetEmployeeWhereInput[] = [];
    if (opts.scope.orgIds.length > 0) or.push({ orgStructureId: { in: opts.scope.orgIds } });
    if (opts.scope.deptNames.length > 0) or.push({ department: { in: opts.scope.deptNames } });
    if (or.length === 0) return [];
    scopeWhere.push({ OR: or });
  }

  // BR-80: thư ký thường cầm MSNV CŨ trong tay (80% nhân viên vẫn dùng mã số
  // thuần, chỉ 4.6% có mã mới dạng EE — khảo sát Workday, workday_segments.txt).
  // Gõ mã cũ phải ra người, nên tra bảng ánh xạ trước rồi gộp id tìm được vào
  // cùng mệnh đề OR bên dưới.
  const aliasRows = !query ? [] : await prisma.uniformEmployeeAlias.findMany({
    where: { aliasCode: { equals: query, mode: "insensitive" } },
    select: { employeeKey: true },
    take: limit,
  });
  const aliasParsed = aliasRows.map((row) => parseEmployeeKey(row.employeeKey));
  const aliasPaIds = aliasParsed.filter((p) => p?.source === "PA").map((p) => p!.id);
  const aliasManualIds = aliasParsed.filter((p) => p?.source === "MANUAL").map((p) => p!.id);

  // Tìm theo HỌ TÊN KHÔNG DẤU. `contains` của Prisma so sánh từng ký tự nên
  // "nguyen" KHÔNG khớp "Nguyễn" — mà gõ đủ dấu khi tra hộ người khác là việc
  // không ai làm. `unaccent` (cài ở migration 20260922130000) bỏ dấu cả hai vế,
  // xử lý đúng cả chữ Đ: unaccent('Đỗ Quang Huy') = 'Do Quang Huy'.
  // Tra ra id trước rồi gộp vào cùng mệnh đề OR, để bộ lọc phạm vi thư ký
  // (BR-01) và bộ lọc người đã nghỉ vẫn áp nguyên như cũ.
  const nameRows = !query ? [] : await prisma.$queryRaw<Array<{ id: string }>>`
    SELECT id FROM asset_employees
    WHERE unaccent(lower(name)) LIKE '%' || unaccent(lower(${query})) || '%'
    LIMIT ${limit}
  `;
  const nameIds = nameRows.map((row) => row.id);

  // Workday thiếu email của ~650 người đang làm (vd minhnn@coteccons.vn — 22/10/2026), nhưng tài khoản
  // đăng nhập portal thì có. Gõ email ⇒ tra tài khoản portal, lấy họ tên rồi khớp đúng họ tên (không dấu)
  // bên nhân viên. Trùng tên thì ra đủ các người trùng — chọn theo MSNV / đơn vị.
  const userNames = query.length >= 3
    ? (await prisma.user.findMany({ where: { email: { contains: query, mode: "insensitive" } }, select: { name: true }, take: 10 }))
        .map((u) => u.name.trim()).filter(Boolean)
    : [];
  const emailNameIds = userNames.length === 0 ? [] : (await prisma.$queryRaw<Array<{ id: string }>>`
    SELECT id FROM asset_employees
    WHERE unaccent(lower(name)) IN (SELECT unaccent(lower(n)) FROM unnest(${userNames}::text[]) AS n)
    LIMIT ${limit}
  `).map((row) => row.id);

  const where: Prisma.AssetEmployeeWhereInput = {
    AND: [
      ...scopeWhere,
      ...(departments.length
        ? [{ OR: departments.flatMap((d) => [{ department: d }, { department: { startsWith: `${d}|` } }, { department: { startsWith: `${d}_` } }]) }]
        : []),
      ...(!query ? [] : [{
        OR: [
          { businessEmail: { equals: query, mode: "insensitive" } },
          { businessEmail: { contains: query, mode: "insensitive" } },
          { code: { equals: query, mode: "insensitive" } },
          { id: query },
          { name: { contains: query, mode: "insensitive" } },
          ...(nameIds.length > 0 ? [{ id: { in: nameIds } }] : []),
          ...(aliasPaIds.length > 0 ? [{ id: { in: aliasPaIds } }] : []),
          ...(emailNameIds.length > 0 ? [{ id: { in: emailNameIds } }] : []),
        ] satisfies Prisma.AssetEmployeeWhereInput[],
      }]),
      ...(opts.includeInactive ? [] : [{ OR: [{ dateQuit: null }, { dateQuit: { gt: now } }] }]),
    ],
  };

  const rows = await prisma.assetEmployee.findMany({ where, select: PA_SELECT, take: limit, orderBy: { name: "asc" } });
  const paProfiles = await hydratePaRows(rows, now);

  // Khối Mắt Bão nhập tay — chỉ hiện cho người có phạm vi ALL, vì nhóm này không
  // gắn với org/phòng ban nào để đối chiếu phạm vi thư ký.
  let manualProfiles: UniformEmployeeProfile[] = [];
  // Lọc theo đơn vị thì bỏ qua — nhóm này không gắn đơn vị Workday.
  if ((!opts.scope || opts.scope.all) && departments.length === 0) {
    const externals = await prisma.uniformExternalEmployee.findMany({
      where: {
        AND: [
          opts.includeInactive ? {} : { isActive: true },
          // Hồ sơ Mắt Bão nhập tay ĐÃ GỘP vào Workday là bản trùng, không phải người nghỉ — tra kể cả người đã nghỉ
          // vẫn không hiện (02/11/2026: "Lê Văn Trọng · Đã nghỉ" cạnh chính người đó trên Workday).
          { NOT: { note: { startsWith: "[Gộp vào Workday]" } } },
          {
            OR: [
              { code: { equals: query, mode: "insensitive" } },
              { fullName: { contains: query, mode: "insensitive" } },
              { email: { contains: query, mode: "insensitive" } },
              ...(aliasManualIds.length > 0 ? [{ id: { in: aliasManualIds } }] : []),
            ],
          },
        ],
      },
      take: limit,
      orderBy: { fullName: "asc" },
    });
    const aliasMap = await loadAliasMap(externals.map((r) => manualKey(r.id)));
    manualProfiles = externals.map((row) => buildFromExternal(row, now, aliasMap.get(manualKey(row.id)) ?? []));
  }

  return [...paProfiles, ...manualProfiles].slice(0, limit);
}

/**
 * Thư ký đang phụ trách đơn vị của từng nhân viên (theo uniform_secretary_scopes ORG / DEPT_NAME).
 * Bỏ qua phạm vi ALL — người thấy tất cả không phải "người phụ trách" của riêng đơn vị nào.
 * Dùng cho kết quả tìm NGOÀI phạm vi: thư ký biết người đó thuộc ai để liên hệ.
 */
export async function responsibleSecretariesOf(employeeIds: string[]): Promise<Map<string, string[]>> {
  const result = new Map<string, string[]>();
  if (employeeIds.length === 0) return result;
  const rows = await prisma.assetEmployee.findMany({
    where: { id: { in: employeeIds } },
    select: { id: true, orgStructureId: true, department: true },
  });
  const orgIds = [...new Set(rows.map((r) => r.orgStructureId).filter((x): x is string => !!x))];
  const depts = [...new Set(rows.map((r) => r.department).filter((x): x is string => !!x))];
  // Dự án theo TÊN đơn vị (asset_orgs) — phạm vi "cả dự án" (lib/uniform-project.ts).
  const orgNames = new Map(
    (await prisma.assetOrg.findMany({ where: { id: { in: orgIds } }, select: { id: true, name: true } })).map((o) => [o.id, o.name]),
  );
  const orgNameOf = (r: { orgStructureId: string | null; department: string | null }) =>
    (r.orgStructureId ? orgNames.get(r.orgStructureId) : null) ?? r.department;
  // Phạm vi PROJECT là một NHÁNH (dự án hoặc cụm) — lấy mọi phạm vi PROJECT cùng dự án rồi so nhánh.
  const projects = [...new Set(rows.map((r) => projectKeyOf(orgNameOf(r))).filter((x): x is string => !!x))];
  const scopes = await prisma.uniformSecretaryScope.findMany({
    where: {
      OR: [
        { scopeType: "ORG", scopeValue: { in: orgIds } },
        { scopeType: "DEPT_NAME", scopeValue: { in: depts } },
        ...projects.map((p) => ({ scopeType: "PROJECT", scopeValue: { startsWith: p } })),
      ],
      user: { uniformRoles: { some: { role: "SECRETARY" } } },
    },
    select: { scopeType: true, scopeValue: true, user: { select: { name: true, email: true } } },
  });
  for (const r of rows) {
    const names = scopes
      .filter((s) =>
        s.scopeType === "ORG" ? s.scopeValue === r.orgStructureId
        : s.scopeType === "PROJECT" ? inNode(orgNameOf(r), s.scopeValue)
        : s.scopeValue === r.department)
      .map((s) => s.user.name || s.user.email);
    result.set(r.id, [...new Set(names)]);
  }
  return result;
}
