/**
 * ĐỀ XUẤT THƯ KÝ cho trang Phân quyền — HC duyệt, không gán thẳng (Thy 03/10/2026).
 *
 * Trước đây trang chỉ có nút "Thêm người dùng" tìm trong người ĐÃ đăng nhập EMS — HC không
 * biết ai là thư ký để thêm. Hai nguồn đề xuất:
 *   · Workday: mọi người đang làm có chức danh "Project Administrator" (106 người, 71/145 dự án)
 *   · File Excel HC: người từng đứng tên thư ký trên các đợt cấp đã nhập (LEGACY_IMPORT)
 * Phạm vi đề xuất = CẢ DỰ ÁN của đơn vị người đó (lib/uniform-project.ts); đơn vị không thuộc
 * dự án nào thì đề xuất đúng đơn vị đó.
 *
 * Chức danh chỉ đúng khoảng 2/3 (đối chiếu file HC: ~10 người là kỹ sư / QS kiêm việc, ~12 người
 * không còn trên Workday) ⇒ HC tick duyệt; ngoại lệ vẫn gán tay như cũ.
 *
 * Kèm hai danh sách để HC biết còn thiếu gì:
 *   · Dự án có nhân viên nhưng CHƯA thư ký nào phụ trách
 *   · Thư ký đang được gán nhưng ĐÃ NGHỈ trên Workday
 */
import { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { AppError } from "../lib/app-error";
import { REQUEST_SOURCE, SCOPE_TYPE, UNIFORM_ROLE } from "../lib/uniform-constants";
import { createHash } from "crypto";
import { inNode, nodeKeyOf, normalizeNodeKey, projectKeyOf } from "../lib/uniform-project";

const PROJECT_ADMIN_TITLE = "Project Administrator";

export interface SecretarySuggestion {
  email: string;
  name: string;
  title: string | null;
  orgId: string | null;
  orgName: string | null;
  /** Có chức danh Project Administrator trên Workday. */
  fromWorkday: boolean;
  /** Số đợt cấp đứng tên thư ký trong file Excel HC (0 = không có trong file). */
  excelRequests: number;
  scopeType: "PROJECT" | "ORG" | null;
  scopeValue: string | null;
  /** Vai trò khác đang có trong module (HC / ADMIN / MANAGER) — duyệt sẽ bị từ chối. */
  otherRole: string | null;
  /** Không duyệt được — lý do (chưa có trên Workday, không có đơn vị…). */
  blocked: string | null;
  /**
   * Thư ký ĐANG phụ trách phạm vi đề xuất (tên) — rỗng = công trường chưa có thư ký (Thy 08/10/2026:
   * đề xuất Đỗ Hồng Ngọc cho cụm 58 Tây Hồ MEP trong khi cụm đã có Lê Thị Phương Anh).
   */
  coveredBy: string[];
  /**
   * Đang làm ở một dự án trên Workday ⇒ ĐÃ tạo nháp giùm thư ký được mà không cần duyệt
   * (UniformActor.siteHelper — mọi chức danh, không riêng QS). Duyệt chỉ cần khi họ là thư ký thật.
   */
  canDraft: boolean;
}

export interface UncoveredProject {
  key: string;
  /** Tổng số đơn vị của dự án (có nhân viên). */
  units: number;
  /** Đơn vị CHƯA thư ký nào phụ trách — Global City có thể 3/21. */
  uncoveredUnits: {
    id: string;
    name: string;
    employees: number;
    /**
     * Người đã đăng ký đồng phục cho NHIỀU nhân viên của đơn vị này nhất trong file Excel HC —
     * vd Ecopark Vinh HH2 không có Project Administrator nhưng file ghi thuyntt (thư ký Cao tầng).
     */
    excelSecretary: { email: string; name: string | null; people: number; active: boolean } | null;
  }[];
  /** Nhân viên đang làm trong các đơn vị chưa có thư ký. */
  employees: number;
  /** Người được đề xuất phủ được ít nhất một đơn vị còn trống. */
  suggested: number;
}

/**
 * Phòng ban KHỐI VĂN PHÒNG chưa có admin (Thy 23/11/2026) — cùng cách xác định "khối văn phòng" với hộp "Thêm người
 * dùng › Chọn theo phòng ban" (AssetOrg.dept, bỏ LEGACY-). Gom theo PHÒNG GỐC: tổ "A|B" thuộc phòng "A" khi Workday có
 * đơn vị tên "A". Phạm vi admin phòng ban gán TỪNG đơn vị (gán phòng gốc thì app gán luôn mọi tổ con), nên tổ con
 * mới mọc trên Workday sau khi gán vẫn hiện ở đây là "còn trống".
 */
export interface UncoveredOffice {
  /** AssetOrg.id của phòng gốc. */
  key: string;
  name: string;
  /** Pháp nhân (CTD / UNC…) — lọc theo công ty đang chọn. */
  company: string | null;
  units: number;
  uncoveredUnits: UncoveredProject["uncoveredUnits"];
  employees: number;
}

export interface DepartedSecretary {
  userId: string;
  email: string;
  name: string;
  quitDate: Date;
}

export interface SecretarySuggestionReport {
  suggestions: SecretarySuggestion[];
  /**
   * Người đứng tên thư ký trong file Excel HC nhưng KHÔNG đề xuất vì đã nghỉ / không có trên Workday
   * (05/10/2026: trước đây hiện mờ trong danh sách đề xuất, dễ nhầm với tab "Thư ký đã nghỉ" — tab đó
   * chỉ là người ĐANG được gán quyền mà đã nghỉ).
   */
  notSuggested: { quit: number; notOnWorkday: number };
  uncoveredProjects: UncoveredProject[];
  uncoveredOffices: UncoveredOffice[];
  departed: DepartedSecretary[];
}

const activeWhere = (now: Date) => ({ OR: [{ dateQuit: null }, { dateQuit: { gt: now } }] });

export async function getSecretarySuggestions(now = new Date()): Promise<SecretarySuggestionReport> {
  const [assignments, projectAdmins, legacy, orgs, scopes] = await Promise.all([
    prisma.uniformRoleAssignment.findMany({ select: { role: true, user: { select: { id: true, email: true, name: true } } } }),
    prisma.assetEmployee.findMany({
      where: { jobTitle: { equals: PROJECT_ADMIN_TITLE, mode: "insensitive" }, businessEmail: { not: null }, ...activeWhere(now) },
      select: { name: true, businessEmail: true, jobTitle: true, orgStructureId: true, department: true },
    }),
    prisma.uniformRequest.groupBy({
      by: ["secretaryEmail", "secretaryName"],
      where: { source: REQUEST_SOURCE.LEGACY_IMPORT, secretaryEmail: { not: null } },
      _count: { _all: true },
    }),
    prisma.assetOrg.findMany({ select: { id: true, name: true } }),
    prisma.uniformSecretaryScope.findMany({
      where: { user: { uniformRoles: { some: { role: UNIFORM_ROLE.SECRETARY } } } },
      select: { scopeType: true, scopeValue: true, user: { select: { name: true, email: true } } },
    }),
  ]);
  const orgName = new Map(orgs.map((o) => [o.id, o.name]));
  const roleByEmail = new Map<string, string[]>();
  for (const a of assignments) {
    const e = a.user.email.toLowerCase();
    roleByEmail.set(e, [...(roleByEmail.get(e) ?? []), a.role]);
  }

  // Người trong file Excel: tra hồ sơ Workday theo email (kể cả đã nghỉ, để nói rõ lý do).
  const excelCount = new Map<string, { name: string | null; n: number }>();
  for (const g of legacy) {
    const e = g.secretaryEmail!.trim().toLowerCase();
    const cur = excelCount.get(e) ?? { name: g.secretaryName, n: 0 };
    excelCount.set(e, { name: cur.name ?? g.secretaryName, n: cur.n + g._count._all });
  }
  const excelProfiles = await prisma.assetEmployee.findMany({
    where: { businessEmail: { in: [...excelCount.keys()], mode: "insensitive" } },
    select: { name: true, businessEmail: true, jobTitle: true, orgStructureId: true, department: true, dateQuit: true },
  });
  const profileByEmail = new Map(excelProfiles.map((p) => [p.businessEmail!.toLowerCase(), p]));

  // Ai đang phụ trách một phạm vi: cùng nhánh hoặc nhánh cha (ORG: đúng đơn vị hoặc nhánh chứa nó).
  const nodeOwners = scopes
    .filter((x) => x.scopeType === SCOPE_TYPE.PROJECT)
    .map((x) => ({ node: normalizeNodeKey(x.scopeValue), who: x.user.name || x.user.email }))
    .filter((x): x is { node: string; who: string } => !!x.node);
  const coveredByOf = (scopeType: string | null, scopeValue: string | null, orgLabel: string | null): string[] => {
    if (!scopeValue) return [];
    const who = new Set<string>();
    if (scopeType === "PROJECT") {
      const v = normalizeNodeKey(scopeValue) ?? scopeValue;
      for (const o of nodeOwners) if (v === o.node || v.startsWith(`${o.node}|`)) who.add(o.who);
    } else {
      for (const x of scopes) if (x.scopeType === SCOPE_TYPE.ORG && x.scopeValue === scopeValue) who.add(x.user.name || x.user.email);
      for (const o of nodeOwners) if (inNode(orgLabel, o.node)) who.add(o.who);
    }
    return [...who];
  };

  const byEmail = new Map<string, SecretarySuggestion>();
  const put = (
    email: string,
    p: { name: string; jobTitle: string | null; orgStructureId: string | null; department: string | null } | null,
    fallbackName: string | null,
    blocked: string | null,
  ) => {
    const roles = roleByEmail.get(email) ?? [];
    if (roles.includes(UNIFORM_ROLE.SECRETARY)) return; // đã là thư ký
    const org = p?.orgStructureId ?? null;
    const name = p ? orgName.get(p.orgStructureId ?? "") ?? p.department : null;
    // Phạm vi = NHÁNH chứa đơn vị của người đó: thư ký cụm CT5 của Global City chỉ lo cụm CT5;
    // ngồi ở văn phòng gốc dự án ("…_VĂN PHÒNG" ngay dưới dự án) thì nhánh = cả dự án.
    const project = nodeKeyOf(name);
    const scopeType = project ? "PROJECT" as const : org ? "ORG" as const : null;
    byEmail.set(email, {
      email,
      name: p?.name ?? fallbackName ?? email,
      title: p?.jobTitle ?? null,
      orgId: org,
      orgName: name ?? null,
      fromWorkday: (p?.jobTitle ?? "").toLowerCase() === PROJECT_ADMIN_TITLE.toLowerCase(),
      excelRequests: excelCount.get(email)?.n ?? 0,
      scopeType,
      scopeValue: project ?? org,
      otherRole: roles.find((r) => r !== UNIFORM_ROLE.SECRETARY) ?? null,
      blocked: blocked ?? (!project && !org ? "Chưa có đơn vị trên Workday" : null),
      coveredBy: coveredByOf(scopeType, project ?? org, name),
      // Cùng cách suy với loadUniformActor (middleware/uniform-auth.ts): projectKeyOf(department).
      canDraft: !blocked && !!projectKeyOf(p?.department),
    });
  };
  for (const p of projectAdmins) put(p.businessEmail!.toLowerCase(), p, null, null);
  for (const [email, info] of excelCount) {
    if (byEmail.has(email)) continue;
    const p = profileByEmail.get(email) ?? null;
    const quit = p?.dateQuit && p.dateQuit <= now;
    put(email, p, info.name, !p ? "Không có trên Workday" : quit ? "Đã nghỉ trên Workday" : null);
  }
  // Thứ tự: duyệt được trước · cả dự án trước từng đơn vị · theo tên dự án / đơn vị · theo tên người.
  const label = (x: SecretarySuggestion) => (x.scopeType === "PROJECT" ? x.scopeValue : x.orgName) ?? "";
  const notSuggested = { quit: 0, notOnWorkday: 0 };
  for (const x of byEmail.values()) {
    if (x.blocked === "Đã nghỉ trên Workday") notSuggested.quit++;
    else if (x.blocked === "Không có trên Workday") notSuggested.notOnWorkday++;
  }
  const suggestions = [...byEmail.values()].filter((x) => x.blocked !== "Đã nghỉ trên Workday" && x.blocked !== "Không có trên Workday").sort(
    (a, b) =>
      Number(!!a.blocked) - Number(!!b.blocked)
      || Number(a.coveredBy.length > 0) - Number(b.coveredBy.length > 0)
      || Number(a.scopeType !== "PROJECT") - Number(b.scopeType !== "PROJECT")
      || label(a).localeCompare(label(b), "vi")
      || a.name.localeCompare(b.name, "vi"),
  );

  // ── Đơn vị chưa có thư ký (gom theo dự án) ───────────────────────────────
  // Một đơn vị được phủ khi có thư ký gán đúng đơn vị đó (ORG) hoặc gán nhánh chứa nó (PROJECT).
  const empByOrg = await prisma.assetEmployee.groupBy({
    by: ["orgStructureId"],
    where: { orgStructureId: { not: null }, ...activeWhere(now) },
    _count: { _all: true },
  });
  const empCount = new Map(empByOrg.map((g) => [g.orgStructureId!, g._count._all]));
  const orgScopes = new Set(scopes.filter((x) => x.scopeType === SCOPE_TYPE.ORG).map((x) => x.scopeValue));
  const nodeScopes = scopes.filter((x) => x.scopeType === SCOPE_TYPE.PROJECT).map((x) => x.scopeValue);
  const isCovered = (o: { id: string; name: string }) => orgScopes.has(o.id) || nodeScopes.some((n) => inNode(o.name, n));
  const projects = new Map<string, UncoveredProject>();
  for (const o of orgs) {
    const key = projectKeyOf(o.name);
    const n = empCount.get(o.id) ?? 0;
    if (!key || n === 0) continue;
    const cur = projects.get(key) ?? { key, units: 0, uncoveredUnits: [], employees: 0, suggested: 0 };
    cur.units++;
    if (!isCovered(o)) {
      cur.uncoveredUnits.push({ id: o.id, name: o.name, employees: n, excelSecretary: null });
      cur.employees += n;
    }
    projects.set(key, cur);
  }
  // ── Phòng ban khối văn phòng chưa có admin (gom theo phòng gốc) ────────────
  const deptOrgs = await prisma.assetOrg.findMany({ where: { dept: true, NOT: { id: { startsWith: "LEGACY-" } } }, select: { id: true, name: true, businessUnit: true } });
  const deptByName = new Map(deptOrgs.map((o) => [o.name.trim().toUpperCase(), o]));
  const deptNameScopes = new Set(scopes.filter((x) => x.scopeType === SCOPE_TYPE.DEPT_NAME).map((x) => x.scopeValue.trim().toUpperCase()));
  const offices = new Map<string, UncoveredOffice>();
  for (const o of deptOrgs) {
    const n = empCount.get(o.id) ?? 0;
    if (n === 0) continue;
    const parts = o.name.split("|");
    let root = o;
    for (let k = 1; k < parts.length; k++) {
      const hit = deptByName.get(parts.slice(0, k).join("|").trim().toUpperCase());
      if (hit) { root = hit; break; }
    }
    const cur = offices.get(root.id) ?? { key: root.id, name: root.name, company: root.businessUnit ?? null, units: 0, uncoveredUnits: [], employees: 0 };
    cur.units++;
    if (!orgScopes.has(o.id) && !deptNameScopes.has(o.name.trim().toUpperCase())) {
      cur.uncoveredUnits.push({ id: o.id, name: o.name, employees: n, excelSecretary: null });
      cur.employees += n;
    }
    offices.set(root.id, cur);
  }

  // Gợi ý theo file HC cho từng đơn vị còn trống (công trường + văn phòng).
  const uncoveredIds = [...projects.values(), ...offices.values()].flatMap((p) => p.uncoveredUnits.map((u) => u.id));
  if (uncoveredIds.length) {
    const hits = await prisma.$queryRaw<Array<{ org: string; email: string; name: string | null; people: bigint }>>`
      SELECT e."orgStructureId" AS org, lower(r."secretaryEmail") AS email, max(r."secretaryName") AS name,
             count(DISTINCT l."employeeKey") AS people
      FROM uniform_request_lines l
      JOIN uniform_requests r ON r.id = l."uniformRequestId"
      JOIN asset_employees e ON 'PA:' || e.id = l."employeeKey"
      WHERE r.source = ${REQUEST_SOURCE.LEGACY_IMPORT} AND r."secretaryEmail" IS NOT NULL
        AND e."orgStructureId" = ANY(${uncoveredIds})
      GROUP BY 1, 2
    `;
    const activeName = new Map(
      (await prisma.assetEmployee.findMany({
        where: { businessEmail: { in: [...new Set(hits.map((h) => h.email))], mode: "insensitive" }, ...activeWhere(now) },
        select: { businessEmail: true, name: true },
      })).map((e) => [e.businessEmail!.toLowerCase(), e.name]),
    );
    const best = new Map<string, { email: string; name: string | null; people: number; active: boolean }>();
    for (const h of hits) {
      const people = Number(h.people);
      const cur = best.get(h.org);
      if (!cur || people > cur.people) best.set(h.org, { email: h.email, name: activeName.get(h.email) ?? h.name, people, active: activeName.has(h.email) });
    }
    for (const p of [...projects.values(), ...offices.values()]) for (const u of p.uncoveredUnits) u.excelSecretary = best.get(u.id) ?? null;
  }
  const uncoveredProjects = [...projects.values()]
    .filter((p) => p.uncoveredUnits.length > 0)
    .map((p) => ({
      ...p,
      uncoveredUnits: p.uncoveredUnits.sort((x, y) => y.employees - x.employees),
      suggested: suggestions.filter(
        (x) => !x.blocked && x.scopeType === "PROJECT" && p.uncoveredUnits.some((u) => inNode(u.name, x.scopeValue!)),
      ).length,
    }))
    .sort((x, y) => y.employees - x.employees);

  // ── Thư ký đã nghỉ ──────────────────────────────────────────────────────
  const secretaries = assignments.filter((a) => a.role === UNIFORM_ROLE.SECRETARY).map((a) => a.user);
  const quitRows = await prisma.assetEmployee.findMany({
    where: { businessEmail: { in: secretaries.map((u) => u.email), mode: "insensitive" }, dateQuit: { lte: now } },
    select: { businessEmail: true, dateQuit: true },
  });
  const departed = quitRows.flatMap((q) => {
    const u = secretaries.find((s) => s.email.toLowerCase() === q.businessEmail!.toLowerCase());
    return u ? [{ userId: u.id, email: u.email, name: u.name, quitDate: q.dateQuit! }] : [];
  });

  const uncoveredOffices = [...offices.values()]
    .filter((o) => o.uncoveredUnits.length > 0)
    .map((o) => ({ ...o, uncoveredUnits: o.uncoveredUnits.sort((x, y) => y.employees - x.employees) }))
    .sort((x, y) => y.employees - x.employees);

  return { suggestions, notSuggested, uncoveredProjects, uncoveredOffices, departed };
}

/**
 * Duyệt đề xuất: tạo trước tài khoản EMS theo email nếu người đó chưa từng đăng nhập (đăng
 * nhập SSO lần đầu tự nối vào — routes/internal.ts "pre-provisioned"), gán vai trò Thư ký và
 * phạm vi đề xuất. Người đang giữ vai trò khác (HC / Admin / Quản lý) thì bỏ qua, báo lại.
 */
export async function approveSecretarySuggestions(
  emails: string[],
  grantorId: string | null,
  now = new Date(),
): Promise<{ approved: string[]; skipped: { email: string; reason: string }[] }> {
  if (emails.length === 0) throw new AppError("Chưa chọn người nào", 400);
  const wanted = new Set(emails.map((e) => e.trim().toLowerCase()));
  const { suggestions } = await getSecretarySuggestions(now);
  const approved: string[] = [];
  const skipped: { email: string; reason: string }[] = [];
  for (const email of wanted) {
    const s = suggestions.find((x) => x.email === email);
    if (!s) { skipped.push({ email, reason: "Không còn trong danh sách đề xuất (đã là thư ký?)" }); continue; }
    if (s.blocked || !s.scopeType || !s.scopeValue) { skipped.push({ email, reason: s.blocked ?? "Không có phạm vi đề xuất" }); continue; }
    if (s.otherRole) { skipped.push({ email, reason: `Đang có vai trò ${s.otherRole}` }); continue; }
    await grantSecretary(email, s.name, s.scopeType, s.scopeValue, grantorId);
    approved.push(email);
  }
  return { approved, skipped };
}

/**
 * Gán vai trò Thư ký + một phạm vi. Tạo trước tài khoản EMS theo email nếu người đó chưa từng
 * đăng nhập (SSO lần đầu tự nối vào — routes/internal.ts "pre-provisioned").
 */
async function grantSecretary(
  email: string,
  name: string,
  scopeType: string,
  scopeValue: string,
  grantorId: string | null,
): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const user = await tx.user.upsert({ where: { email }, update: {}, create: { email, name } });
    await tx.uniformRoleAssignment.upsert({
      where: { userId_role: { userId: user.id, role: UNIFORM_ROLE.SECRETARY } },
      update: { grantedById: grantorId },
      create: { userId: user.id, role: UNIFORM_ROLE.SECRETARY, grantedById: grantorId },
    });
    await tx.uniformSecretaryScope.upsert({
      where: { userId_scopeType_scopeValue: { userId: user.id, scopeType, scopeValue } },
      update: { grantedById: grantorId },
      create: { userId: user.id, scopeType, scopeValue, grantedById: grantorId },
    });
  });
}

export interface ProjectPerson {
  email: string;
  name: string;
  code: string | null;
  title: string | null;
  orgName: string | null;
  /** Đơn vị văn phòng công trường (tên có "VĂN PHÒNG") — thường là người lo giấy tờ. */
  siteOffice: boolean;
  /** Vai trò đang có trong module (SECRETARY / HC / …) — null = chưa có. */
  currentRole: string | null;
}

/** Chức danh hay kiêm việc hành chính ở công trường — xếp lên đầu danh sách chọn. */
const ADMIN_LIKE = /admin|document|secretar|clerk|assistant|coordinator|hành chính|thư ký|qs/i;

/**
 * Người để HC GÁN TAY thư ký cho một dự án chưa có Project Administrator.
 *  · Không gõ tìm: nhân viên đang làm của chính dự án đó, văn phòng công trường + chức danh
 *    hành chính / QS lên trước.
 *  · Có gõ tìm: toàn công ty (một người có thể lo nhiều công trường nhỏ).
 * Chỉ người có email (cần để đăng nhập SSO).
 */
export async function listProjectPeople(projectKey: string, query: string, now = new Date()): Promise<ProjectPerson[]> {
  const q = query.normalize("NFKC").trim();
  let where: Prisma.AssetEmployeeWhereInput;
  if (q.length >= 2) {
    const ids = (await prisma.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM asset_employees
      WHERE unaccent(lower(name)) LIKE '%' || unaccent(lower(${q})) || '%'
      LIMIT 40
    `).map((r) => r.id);
    where = {
      businessEmail: { not: null },
      ...activeWhere(now),
      AND: [{ OR: [{ id: { in: ids } }, { businessEmail: { contains: q, mode: "insensitive" } }, { code: { equals: q, mode: "insensitive" } }] }],
    };
  } else {
    const key = projectKeyOf(projectKey);
    if (!key) throw new AppError("Dự án không hợp lệ", 400);
    const orgs = (await prisma.assetOrg.findMany({
      where: { name: { startsWith: `${key.split("|")[0]}|`, mode: "insensitive" } },
      select: { id: true, name: true },
    })).filter((o) => projectKeyOf(o.name) === key);
    where = { businessEmail: { not: null }, ...activeWhere(now), orgStructureId: { in: orgs.map((o) => o.id) } };
  }
  const rows = await prisma.assetEmployee.findMany({
    where,
    select: { name: true, code: true, businessEmail: true, jobTitle: true, orgStructureId: true, department: true },
    take: 300,
  });
  const orgNames = new Map(
    (await prisma.assetOrg.findMany({
      where: { id: { in: [...new Set(rows.map((r) => r.orgStructureId).filter((x): x is string => !!x))] } },
      select: { id: true, name: true },
    })).map((o) => [o.id, o.name]),
  );
  const roles = await prisma.uniformRoleAssignment.findMany({
    where: { user: { email: { in: rows.map((r) => r.businessEmail!.toLowerCase()) } } },
    select: { role: true, user: { select: { email: true } } },
  });
  // Có cả Thư ký ⇒ hiện "đang là thư ký"; Tuyển dụng vẫn chọn được (kiêm thư ký — 30/10/2026).
  const roleOf = new Map<string, string>();
  for (const r of roles) if (roleOf.get(r.user.email.toLowerCase()) !== UNIFORM_ROLE.SECRETARY) roleOf.set(r.user.email.toLowerCase(), r.role);
  const people = rows.map((r) => {
    const orgName = (r.orgStructureId ? orgNames.get(r.orgStructureId) : null) ?? r.department;
    return {
      email: r.businessEmail!.toLowerCase(),
      name: r.name,
      code: r.code,
      title: r.jobTitle,
      orgName,
      siteOffice: /VĂN PHÒNG|VAN PHONG/i.test(orgName ?? ""),
      currentRole: roleOf.get(r.businessEmail!.toLowerCase()) ?? null,
    };
  });
  // Project Administrator lên đầu, rồi chức danh hành chính / QS, rồi người ở văn phòng công trường.
  const rank = (p: ProjectPerson) =>
    ((p.title ?? "").toLowerCase() === PROJECT_ADMIN_TITLE.toLowerCase() ? -2 : 0) + (ADMIN_LIKE.test(p.title ?? "") ? 0 : 2) + (p.siteOffice ? 0 : 1);
  people.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name, "vi"));
  return [...(await mailGroupPeople(q)), ...people];
}

/**
 * Đơn vị + các tổ con của nó (tên bắt đầu "<tên>|", vd "GEO|ENGINEERING & DESIGN" dưới "GEO") — phòng ban
 * văn phòng trên Workday không theo mẫu CTD|/UNC| nên không gán "cả dự án" được, gán từng đơn vị trong nhánh.
 */
export async function orgBranch(orgId: string): Promise<{ id: string; name: string }[]> {
  const org = await prisma.assetOrg.findUnique({ where: { id: orgId }, select: { id: true, name: true } });
  if (!org) throw new AppError("Không tìm thấy phòng ban / đơn vị", 404);
  const children = await prisma.assetOrg.findMany({
    where: { name: { startsWith: `${org.name}|`, mode: "insensitive" } },
    select: { id: true, name: true },
  });
  return [org, ...children];
}

/**
 * Người của MỘT phòng ban (cả tổ con) — HC chọn admin phòng ban ở hộp "Thêm người dùng › Chọn theo phòng ban / dự án"
 * (HC 31/10/2026): chọn phòng là thấy ngay người trong phòng, khỏi phải nhớ tên. Bỏ thực tập sinh (không
 * được cấp đồng phục) và người không có email (cần để đăng nhập SSO). Chức danh hành chính lên đầu.
 */
export async function listOrgPeople(orgId: string, now = new Date()): Promise<ProjectPerson[]> {
  const branch = await orgBranch(orgId);
  const orgName = new Map(branch.map((o) => [o.id, o.name]));
  const rows = await prisma.assetEmployee.findMany({
    where: { orgStructureId: { in: branch.map((o) => o.id) }, businessEmail: { not: null }, ...activeWhere(now) },
    select: { name: true, code: true, businessEmail: true, jobTitle: true, orgStructureId: true, workerType: true },
    take: 500,
  });
  const staff = rows.filter((r) => (r.workerType ?? "").trim().toLowerCase() !== "intern");
  const roles = await prisma.uniformRoleAssignment.findMany({
    where: { user: { email: { in: staff.map((r) => r.businessEmail!.toLowerCase()) } } },
    select: { role: true, user: { select: { email: true } } },
  });
  const roleOf = new Map<string, string>();
  for (const r of roles) if (roleOf.get(r.user.email.toLowerCase()) !== UNIFORM_ROLE.SECRETARY) roleOf.set(r.user.email.toLowerCase(), r.role);
  const people: ProjectPerson[] = staff.map((r) => ({
    email: r.businessEmail!.toLowerCase(),
    name: r.name,
    code: r.code,
    title: r.jobTitle,
    orgName: orgName.get(r.orgStructureId!) ?? null,
    siteOffice: false,
    currentRole: roleOf.get(r.businessEmail!.toLowerCase()) ?? null,
  }));
  people.sort((a, b) => (ADMIN_LIKE.test(a.title ?? "") ? 0 : 1) - (ADMIN_LIKE.test(b.title ?? "") ? 0 : 1) || a.name.localeCompare(b.name, "vi"));
  return people;
}

/**
 * Gán admin phòng ban (HC 31/10/2026): vai trò Thư ký + phạm vi "Từng đơn vị" cho phòng ban VÀ mọi tổ con —
 * một lần bấm, không phải mở hộp phạm vi. Trả số đơn vị đã gán.
 */
export async function assignDeptSecretary(email: string, orgId: string, grantorId: string | null): Promise<number> {
  const branch = await orgBranch(orgId);
  for (const o of branch) await assignSecretaryManually(email, "ORG", o.id, grantorId);
  return branch.length;
}

/** Mail nhóm (30/10/2026) lên đầu danh sách chọn thư ký — vd mail Tuyển dụng tạm lo site chưa có thư ký. */
async function mailGroupPeople(q: string): Promise<ProjectPerson[]> {
  const groups = await prisma.uniformMailGroup.findMany({ select: { userId: true, _count: { select: { members: true } } } });
  if (groups.length === 0) return [];
  const users = await prisma.user.findMany({
    where: { id: { in: groups.map((g) => g.userId) } },
    select: { id: true, email: true, name: true, uniformRoles: { select: { role: true } } },
  });
  const needle = q.toLowerCase();
  return users
    .filter((u) => !needle || u.email.toLowerCase().includes(needle) || (u.name ?? "").toLowerCase().includes(needle))
    .map((u) => {
      const roles = u.uniformRoles.map((r) => r.role);
      return {
        email: u.email.toLowerCase(),
        name: u.name || u.email,
        code: null,
        title: `Mail nhóm · ${groups.find((g) => g.userId === u.id)?._count.members ?? 0} thành viên`,
        orgName: null,
        siteOffice: false,
        currentRole: roles.includes(UNIFORM_ROLE.SECRETARY) ? UNIFORM_ROLE.SECRETARY : roles[0] ?? null,
      };
    });
}

/** HC gán tay một người làm thư ký cho cả dự án (hoặc đơn vị). */
export async function assignSecretaryManually(
  email: string,
  scopeType: "PROJECT" | "ORG",
  scopeValue: string,
  grantorId: string | null,
  now = new Date(),
): Promise<void> {
  const e = email.trim().toLowerCase();
  const emp = await prisma.assetEmployee.findFirst({
    where: { businessEmail: { equals: e, mode: "insensitive" }, ...activeWhere(now) },
    select: { name: true },
  });
  const existing = await prisma.user.findUnique({ where: { email: e }, select: { name: true, uniformRoles: { select: { role: true } } } });
  if (!emp && !existing) throw new AppError("Không tìm thấy nhân viên đang làm có email này", 404);
  // Tuyển dụng được kiêm thư ký (30/10/2026 — mail Tuyển dụng lo các site chưa có thư ký).
  const other = existing?.uniformRoles.find((r) => r.role !== UNIFORM_ROLE.SECRETARY && r.role !== UNIFORM_ROLE.RECRUITER);
  if (other) throw new AppError(`Người này đang có vai trò ${other.role} — gỡ vai trò đó trước`, 400);
  const value = scopeType === "PROJECT" ? normalizeNodeKey(scopeValue) : scopeValue;
  if (!value) throw new AppError("Dự án / cụm không hợp lệ", 400);
  await grantSecretary(e, emp?.name ?? existing!.name, scopeType, value, grantorId);
}

/**
 * Gán hàng loạt theo file Excel HC (Thy 13/10/2026): mỗi cặp (người, đơn vị còn trống) ⇒ thư ký phụ
 * trách đúng đơn vị đó — cùng việc nút "Gán người này" làm từng dòng.
 */
export async function assignExcelSecretaries(
  items: { email: string; unitId: string }[],
  grantorId: string | null,
): Promise<{ assigned: number; skipped: { email: string; reason: string }[] }> {
  let assigned = 0;
  const skipped: { email: string; reason: string }[] = [];
  for (const it of items) {
    try {
      await assignSecretaryManually(it.email, "ORG", it.unitId, grantorId);
      assigned++;
    } catch (err) {
      skipped.push({ email: it.email, reason: err instanceof Error ? err.message : String(err) });
    }
  }
  return { assigned, skipped };
}

// ─── Tự động gán Project Administrator (Thy 05/10/2026) ────────────────────────

/** Đánh dấu bản ghi do hệ thống tự gán — chỉ những bản ghi này được tự sửa / tự gỡ. */
export const AUTO_PREFIX = "wdauto-";
/**
 * Dấu cũ "HC đã gỡ, đừng tự gán lại" — BỎ từ 13/10/2026 (Thy: gỡ rồi vẫn phải gán lại được).
 * Chỉ còn để dọn bản ghi cũ.
 */
export const AUTO_OFF_SCOPE = "AUTO_OFF";

const autoScopeId = (userId: string, node: string) =>
  `${AUTO_PREFIX}${userId}-${createHash("sha1").update(node).digest("hex").slice(0, 12)}`;

export interface AutoAssignResult {
  added: number;
  moved: number;
  removed: number;
  skipped: { email: string; reason: string }[];
}

/**
 * Mọi người đang làm có chức danh "Project Administrator" ⇒ vai trò Thư ký, phạm vi = NHÁNH chứa
 * đơn vị của họ (cụm / dự án). Chạy sau mỗi lần đồng bộ nhân viên (job 05:00) và khi HC bấm nút.
 *   · Người chuyển cụm ⇒ phạm vi tự gán đổi theo.
 *   · Người nghỉ / không còn là Project Administrator ⇒ gỡ phần TỰ GÁN (giữ phần HC gán tay).
 *   · Chỉ đụng bản ghi tự gán (id "wdauto-…"); người đang là HC / Admin / Quản lý thì bỏ qua.
 *   · HC gỡ một Project Administrator thì lần chạy sau GÁN LẠI (Thy 13/10/2026 — không khoá vĩnh viễn),
 *     TRỪ KHI HC đã gán tay người khác cho cụm / dự án đó — khi ấy người HC chọn thay hẳn.
 */
export async function autoAssignProjectAdmins(now = new Date()): Promise<AutoAssignResult> {
  const result: AutoAssignResult = { added: 0, moved: 0, removed: 0, skipped: [] };
  await prisma.uniformSecretaryScope.deleteMany({ where: { scopeType: AUTO_OFF_SCOPE } });
  const [admins, orgs] = await Promise.all([
    prisma.assetEmployee.findMany({
      where: { jobTitle: { equals: PROJECT_ADMIN_TITLE, mode: "insensitive" }, businessEmail: { not: null }, ...activeWhere(now) },
      select: { name: true, businessEmail: true, orgStructureId: true, department: true },
    }),
    prisma.assetOrg.findMany({ select: { id: true, name: true } }),
  ]);
  const orgName = new Map(orgs.map((o) => [o.id, o.name]));
  const wanted = new Map<string, { name: string; scopeType: "PROJECT" | "ORG"; scopeValue: string }>();
  for (const a of admins) {
    const email = a.businessEmail!.trim().toLowerCase();
    const name = (a.orgStructureId ? orgName.get(a.orgStructureId) : null) ?? a.department;
    const node = nodeKeyOf(name);
    if (node) wanted.set(email, { name: a.name, scopeType: "PROJECT", scopeValue: node });
    else if (a.orgStructureId) wanted.set(email, { name: a.name, scopeType: "ORG", scopeValue: a.orgStructureId });
    else result.skipped.push({ email, reason: "Chưa có đơn vị trên Workday" });
  }

  // HC đã GÁN TAY người khác cho đúng cụm / dự án đó (hoặc nhánh lớn hơn chứa nó) ⇒ HC đã chọn người
  // thay, không tự gán Project Administrator nữa (Thy 13/10/2026). HC gỡ người gán tay ⇒ lần sau tự gán lại.
  const manualScopes = (await prisma.uniformSecretaryScope.findMany({
    where: {
      NOT: { id: { startsWith: AUTO_PREFIX } },
      scopeType: { in: [SCOPE_TYPE.PROJECT, SCOPE_TYPE.ORG] },
      user: { uniformRoles: { some: { role: UNIFORM_ROLE.SECRETARY } } },
    },
    select: { scopeType: true, scopeValue: true, user: { select: { email: true, name: true } } },
  })).map((x) => ({ ...x, node: x.scopeType === SCOPE_TYPE.PROJECT ? normalizeNodeKey(x.scopeValue) : null }));
  for (const [email, want] of wanted) {
    const wantNode = want.scopeType === "PROJECT" ? normalizeNodeKey(want.scopeValue) : null;
    const replacedBy = manualScopes.find((m) => {
      if (m.user.email.toLowerCase() === email) return false;
      if (m.scopeType === SCOPE_TYPE.ORG) return want.scopeType === "ORG" && m.scopeValue === want.scopeValue;
      if (!m.node) return false;
      return wantNode
        ? wantNode === m.node || wantNode.startsWith(`${m.node}|`)
        : inNode(orgName.get(want.scopeValue) ?? null, m.node);
    });
    if (replacedBy) {
      wanted.delete(email); // ⇒ vòng dọn cuối hàm gỡ phần tự gán cũ của người này (nếu có)
      result.skipped.push({ email, reason: `P.HC đã gán tay ${replacedBy.user.name || replacedBy.user.email} cho phạm vi này` });
    }
  }

  const users = await prisma.user.findMany({
    where: { email: { in: [...wanted.keys()] } },
    select: { id: true, email: true, uniformRoles: { select: { id: true, role: true } }, uniformScopes: { select: { id: true, scopeType: true, scopeValue: true } } },
  });
  const userByEmail = new Map(users.map((u) => [u.email.toLowerCase(), u]));

  for (const [email, want] of wanted) {
    const u = userByEmail.get(email);
    const other = u?.uniformRoles.find((x) => x.role !== UNIFORM_ROLE.SECRETARY);
    if (other) { result.skipped.push({ email, reason: `Đang có vai trò ${other.role}` }); continue; }
    const autoScopes = u?.uniformScopes.filter((x) => x.id.startsWith(AUTO_PREFIX)) ?? [];
    const hasWanted = u?.uniformScopes.some((x) => x.scopeType === want.scopeType && x.scopeValue === want.scopeValue);
    if (hasWanted && u?.uniformRoles.some((x) => x.role === UNIFORM_ROLE.SECRETARY)) {
      // Đã đúng — dọn phạm vi tự gán cũ còn sót (vd vừa chuyển cụm, HC đã gán tay cụm mới).
      const stale = autoScopes.filter((x) => !(x.scopeType === want.scopeType && x.scopeValue === want.scopeValue));
      if (stale.length) await prisma.uniformSecretaryScope.deleteMany({ where: { id: { in: stale.map((x) => x.id) } } });
      continue;
    }
    await prisma.$transaction(async (tx) => {
      const user = await tx.user.upsert({ where: { email }, update: {}, create: { email, name: want.name } });
      const role = await tx.uniformRoleAssignment.findUnique({ where: { userId_role: { userId: user.id, role: UNIFORM_ROLE.SECRETARY } } });
      if (!role) await tx.uniformRoleAssignment.create({ data: { id: `${AUTO_PREFIX}${user.id}`, userId: user.id, role: UNIFORM_ROLE.SECRETARY } });
      if (autoScopes.length) await tx.uniformSecretaryScope.deleteMany({ where: { id: { in: autoScopes.map((x) => x.id) } } });
      await tx.uniformSecretaryScope.create({
        data: { id: autoScopeId(user.id, want.scopeValue), userId: user.id, scopeType: want.scopeType, scopeValue: want.scopeValue },
      });
    });
    if (autoScopes.length) result.moved++;
    else result.added++;
  }

  // Người tự gán mà không còn là Project Administrator đang làm ⇒ gỡ phần tự gán.
  const autoRoles = await prisma.uniformRoleAssignment.findMany({
    where: { id: { startsWith: AUTO_PREFIX } },
    select: { id: true, userId: true, user: { select: { email: true, uniformScopes: { select: { id: true } } } } },
  });
  for (const role of autoRoles) {
    if (wanted.has(role.user.email.toLowerCase())) continue;
    const autoScopeIds = role.user.uniformScopes.filter((x) => x.id.startsWith(AUTO_PREFIX)).map((x) => x.id);
    const manualLeft = role.user.uniformScopes.length - autoScopeIds.length;
    await prisma.$transaction([
      prisma.uniformSecretaryScope.deleteMany({ where: { id: { in: autoScopeIds } } }),
      // Còn phạm vi HC gán tay ⇒ giữ vai trò.
      ...(manualLeft > 0 ? [] : [prisma.uniformRoleAssignment.delete({ where: { id: role.id } })]),
    ]);
    result.removed++;
  }
  return result;
}
