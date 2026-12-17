/**
 * Router phân quyền cho module Đồng phục (Uniform).
 * Quản lý vai trò (uniform_role_assignments) và phạm vi thư ký (uniform_secretary_scopes).
 * Bảo vệ bởi middleware requireManageUniformRoles.
 */
import { COMPANIES, companyOf, parseCompany, type Company } from "../lib/uniform-company";
import { Router, Request, Response } from "express";
import { z } from "zod";
import { requireAuth } from "../middleware/auth";
import { attachUniformActor, requireManageUniformRoles } from "../middleware/uniform-auth";
import { prisma } from "../lib/prisma";
import { AppError } from "../lib/app-error";
import { handleError } from "../lib/handle-error";
import { UNIFORM_ROLE } from "../lib/uniform-constants";
import { nodeKeyOf, projectKeyOf } from "../lib/uniform-project";
import { auditUniformWrites, PERMISSION_SNAPSHOTS } from "../lib/uniform-audit";
import { addMailGroup, GROUP_INHERITED_ROLES, listMailGroups, removeMailGroup, syncMailGroup } from "../services/uniform-mail-group.service";
import {
  AUTO_OFF_SCOPE,
  AUTO_PREFIX,
  approveSecretarySuggestions,
  assignDeptSecretary,
  assignSecretaryManually,
  autoAssignProjectAdmins,
  assignExcelSecretaries,
  getSecretarySuggestions,
  listOrgPeople,
  listProjectPeople,
} from "../services/uniform-secretary-suggest.service";

/** id giả cho người chưa đăng nhập EMS, chọn từ danh sách nhân viên Workday (12/10/2026). */
const WORKDAY_USER_PREFIX = "wd:";

/** Hồ sơ Workday hiện bên cạnh từng người (Thy 17/10/2026: gán quyền phải thấy đủ MSNV, chức danh, đơn vị). */
export interface WorkdayBrief {
  employeeId: string;
  jobTitle: string | null;
  department: string | null;
  /** Đã có ngày nghỉ việc (đã qua) trên Workday. */
  quit: boolean;
}

/** Tra hồ sơ Workday theo email — trùng email thì ưu tiên hồ sơ đang làm. */
async function workdayByEmail(emails: string[]): Promise<Map<string, WorkdayBrief>> {
  const out = new Map<string, WorkdayBrief>();
  if (emails.length === 0) return out;
  const now = new Date();
  const rows = await prisma.assetEmployee.findMany({
    where: { businessEmail: { in: emails, mode: "insensitive" } },
    select: { id: true, code: true, businessEmail: true, jobTitle: true, department: true, dateQuit: true },
  });
  for (const r of rows) {
    const key = r.businessEmail!.toLowerCase();
    const brief = { employeeId: r.code ?? r.id, jobTitle: r.jobTitle, department: r.department, quit: !!r.dateQuit && r.dateQuit <= now };
    const cur = out.get(key);
    if (!cur || (cur.quit && !brief.quit)) out.set(key, brief);
  }
  return out;
}

export const uniformPermissionsRouter = Router();

// Toàn bộ router đều yêu cầu auth và quyền quản lý vai trò đồng phục
uniformPermissionsRouter.use(requireAuth, attachUniformActor, requireManageUniformRoles);
// BR-02: mọi thao tác ghi thành công ⇒ uniform_audit_logs (lib/uniform-audit.ts).
uniformPermissionsRouter.use(auditUniformWrites("PERMISSION", PERMISSION_SNAPSHOTS));

/**
 * 1. GET /api/uniform/permissions
 * Lấy danh sách những người đã được gán quyền trong module Đồng phục.
 * Bao gồm user info, scopes (uniform_secretary_scopes) và người gán quyền (grantedBy).
 */
uniformPermissionsRouter.get("/", async (req: Request, res: Response) => {
  try {
    const assignments = await prisma.uniformRoleAssignment.findMany({
      include: {
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            role: true,
            uniformScopes: {
              select: {
                id: true,
                scopeType: true,
                scopeValue: true,
                createdAt: true,
                updatedAt: true,
                grantedById: true,
                grantedBy: {
                  select: { id: true, name: true, email: true },
                },
              },
              orderBy: { createdAt: "asc" },
            },
          },
        },
        grantedBy: {
          select: { id: true, name: true, email: true },
        },
      },
      orderBy: { createdAt: "desc" },
    });

    // Công ty của từng người (Thy 13/10/2026 — bộ lọc CTD | UNC): theo phạm vi phụ trách (dự án / đơn vị
    // "CTD|…", "UNC|…"); không suy được từ phạm vi thì theo hồ sơ Workday của chính người đó.
    // Một thư ký lo cả hai bên ⇒ hiện ở cả hai. HC / Admin / Quản lý làm chung ⇒ luôn hiện.
    const orgIds = [...new Set(assignments.flatMap((a) => a.user.uniformScopes.filter((x) => x.scopeType === "ORG").map((x) => x.scopeValue)))];
    const orgName = new Map((await prisma.assetOrg.findMany({ where: { id: { in: orgIds } }, select: { id: true, name: true } })).map((o) => [o.id, o.name]));
    const emails = [...new Set(assignments.map((a) => a.user.email.toLowerCase()))];
    const emps = await prisma.assetEmployee.findMany({
      where: { businessEmail: { in: emails, mode: "insensitive" } },
      select: { businessEmail: true, businessUnit: true, department: true },
    });
    const empCompany = new Map(emps.map((e) => [e.businessEmail!.toLowerCase(), companyOf(e)]));
    const prefix = (name: string | null | undefined): Company | null => {
      const p = (name ?? "").split("|")[0].trim().toUpperCase();
      return p === "CTD" || p === "UNC" ? p : null;
    };
    const SHARED = new Set<string>([UNIFORM_ROLE.HC, UNIFORM_ROLE.HC_HEAD, UNIFORM_ROLE.ADMIN, UNIFORM_ROLE.MANAGER]);
    const companiesOf = (a: (typeof assignments)[number]): Company[] => {
      if (SHARED.has(a.role)) return [...COMPANIES];
      const set = new Set<Company>();
      for (const x of a.user.uniformScopes) {
        const c = x.scopeType === "PROJECT" ? prefix(x.scopeValue) : x.scopeType === "ORG" ? prefix(orgName.get(x.scopeValue)) : null;
        if (c) set.add(c);
      }
      if (set.size === 0) {
        const own = empCompany.get(a.user.email.toLowerCase())
          ?? (/@unicons\.vn$/i.test(a.user.email) ? "UNC" : /@coteccons\.vn$/i.test(a.user.email) ? "CTD" : null);
        if (own) set.add(own);
      }
      return [...set];
    };
    const company = parseCompany(req);
    const wd = await workdayByEmail(emails);
    const data = assignments
      .map((a) => ({ ...a, companies: companiesOf(a), workday: wd.get(a.user.email.toLowerCase()) ?? null }))
      .filter((a) => !company || a.companies.length === 0 || a.companies.includes(company));

    res.json({ data });
  } catch (err) {
    console.error("[Uniform Permission Error] GET /:", err);
    handleError(err, res, req);
  }
});

/**
 * 2. GET /api/uniform/permissions/search-users?q=...
 * Tìm kiếm user trong bảng User chung bằng tên hoặc email (tối đa 10 kết quả).
 */
uniformPermissionsRouter.get("/search-users", async (req: Request, res: Response) => {
  try {
    const q = String(req.query.q ?? "").trim();
    if (!q) {
      res.json({ data: [] });
      return;
    }

    const users = await prisma.user.findMany({
      where: {
        OR: [
          { name: { contains: q, mode: "insensitive" } },
          { email: { contains: q, mode: "insensitive" } },
        ],
      },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        department: {
          select: { id: true, displayName: true },
        },
        uniformRoles: {
          select: { id: true, role: true },
        },
        uniformScopes: {
          select: { id: true, scopeType: true, scopeValue: true },
        },
      },
      take: 10,
      orderBy: { name: "asc" },
    });

    // Người CHƯA từng đăng nhập EMS (12/10/2026 — HC gán Tuyển dụng cho 4 người chưa có tài khoản): tìm
    // thêm trong nhân viên đang làm trên Workday. id = "wd:<email>" ⇒ POST /roles tạo tài khoản theo email,
    // lần đầu đăng nhập Microsoft (SSO) hệ thống khớp email nên nhận đúng vai trò.
    const known = new Set(users.map((u) => u.email.toLowerCase()));
    const now = new Date();
    const employees = users.length >= 10 ? [] : await prisma.assetEmployee.findMany({
      where: {
        businessEmail: { not: null },
        OR: [{ dateQuit: null }, { dateQuit: { gt: now } }],
        AND: [{ OR: [{ name: { contains: q, mode: "insensitive" } }, { businessEmail: { contains: q, mode: "insensitive" } }] }],
      },
      select: { id: true, code: true, name: true, businessEmail: true, department: true, jobTitle: true },
      take: 10,
      orderBy: { name: "asc" },
    });
    const fromWorkday = employees
      .filter((e) => !known.has(e.businessEmail!.toLowerCase()))
      .slice(0, 10 - users.length)
      .map((e) => ({
        id: `${WORKDAY_USER_PREFIX}${e.businessEmail!.toLowerCase()}`,
        name: e.name,
        email: e.businessEmail!.toLowerCase(),
        role: "USER",
        department: e.department ? { id: e.department, displayName: [e.department, e.jobTitle].filter(Boolean).join(" · ") } : null,
        uniformRoles: [],
        uniformScopes: [],
        notLoggedIn: true,
        workday: { employeeId: e.code ?? e.id, jobTitle: e.jobTitle, department: e.department, quit: false } satisfies WorkdayBrief,
      }));

    const wd = await workdayByEmail(users.map((u) => u.email.toLowerCase()));
    const withWorkday = users.map((u) => ({ ...u, workday: wd.get(u.email.toLowerCase()) ?? null }));
    res.json({ data: [...withWorkday, ...fromWorkday] });
  } catch (err) {
    console.error("[Uniform Permission Error] GET /search-users:", err);
    handleError(err, res, req);
  }
});

const updateRoleSchema = z.object({
  userId: z.string().min(1, "userId là bắt buộc"),
  role: z.string().nullable().optional(),
});

/**
 * 3. POST /api/uniform/permissions/roles
 * Nhận userId và role (SECRETARY | HC | ADMIN | MANAGER).
 * - Dùng upsert để gán/cập nhật role mới kèm grantedById từ user đang request.
 * - Nếu role là null/rỗng: xóa role và mọi scopes của user.
 * - Nếu role không phải SECRETARY: xóa sạch các scopes cũ của user.
 */
uniformPermissionsRouter.post("/roles", async (req: Request, res: Response) => {
  try {
    const parsed = updateRoleSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError(parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ", 400);
    }

    let { userId } = parsed.data;
    const { role } = parsed.data;
    const currentUserId = req.user!.id;

    // Người chưa đăng nhập EMS (chọn từ Workday): tạo tài khoản theo email — SSO khớp email lúc đăng nhập.
    if (userId.startsWith(WORKDAY_USER_PREFIX)) {
      if (!role) throw new AppError("Chọn vai trò", 400);
      const email = userId.slice(WORKDAY_USER_PREFIX.length).trim().toLowerCase();
      const emp = await prisma.assetEmployee.findFirst({
        where: { businessEmail: { equals: email, mode: "insensitive" }, OR: [{ dateQuit: null }, { dateQuit: { gt: new Date() } }] },
        select: { name: true },
      });
      if (!emp) throw new AppError("Không tìm thấy nhân viên đang làm với email này trên Workday", 404);
      const created = await prisma.user.upsert({ where: { email }, update: {}, create: { email, name: emp.name } });
      userId = created.id;
    }

    // Kiểm tra user có tồn tại trong hệ thống không
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true },
    });
    if (!user) {
      throw new AppError("Người dùng không tồn tại", 404);
    }

    // Nếu role là null hoặc rỗng -> xóa toàn bộ role và scopes của user
    if (!role || role.trim() === "") {
      // Không ghi dấu "đừng gán lại" (Thy 13/10/2026): Project Administrator vẫn được job 05:00 tự gán lại.
      await prisma.$transaction([
        prisma.uniformRoleAssignment.deleteMany({ where: { userId } }),
        prisma.uniformSecretaryScope.deleteMany({ where: { userId } }),
      ]);
      res.json({ data: { message: "Đã xóa toàn bộ quyền và phạm vi của người dùng", userId } });
      return;
    }

    const normalizedRole = role.trim().toUpperCase();
    const validRoles = [UNIFORM_ROLE.SECRETARY, UNIFORM_ROLE.RECRUITER, UNIFORM_ROLE.HC, UNIFORM_ROLE.HC_HEAD, UNIFORM_ROLE.ADMIN, UNIFORM_ROLE.MANAGER];
    if (!validRoles.includes(normalizedRole as any)) {
      throw new AppError(`Vai trò không hợp lệ. Cho phép: ${validRoles.join(", ")}`, 400);
    }

    // Xóa các role khác của user trong module (1 user 1 vai trò) — TRỪ cặp Tuyển dụng + Thư ký (30/10/2026): mail
    // Tuyển dụng lo người mới khối VP và kiêm thư ký các site chưa có thư ký. Gán thêm vai trò kia thì giữ nguyên.
    const companion = normalizedRole === UNIFORM_ROLE.SECRETARY ? UNIFORM_ROLE.RECRUITER
      : normalizedRole === UNIFORM_ROLE.RECRUITER ? UNIFORM_ROLE.SECRETARY : null;
    await prisma.uniformRoleAssignment.deleteMany({
      where: { userId, role: { notIn: [normalizedRole, ...(companion ? [companion] : [])] } },
    });
    const keepsSecretary = companion === UNIFORM_ROLE.SECRETARY
      && !!(await prisma.uniformRoleAssignment.findUnique({ where: { userId_role: { userId, role: UNIFORM_ROLE.SECRETARY } }, select: { id: true } }));

    // Kiểm tra current user có trong DB không để tránh lỗi FK trên grantedById
    const grantor = currentUserId
      ? await prisma.user.findUnique({ where: { id: currentUserId }, select: { id: true } })
      : null;
    const effectiveGrantedById = grantor?.id ?? null;

    const assignment = await prisma.uniformRoleAssignment.upsert({
      where: { userId_role: { userId, role: normalizedRole } },
      update: {
        grantedById: effectiveGrantedById,
        updatedAt: new Date(),
      },
      create: {
        userId,
        role: normalizedRole,
        grantedById: effectiveGrantedById,
      },
      include: {
        user: { select: { id: true, name: true, email: true } },
        grantedBy: { select: { id: true, name: true, email: true } },
      },
    });

    // Chỉ Thư ký và Quản lý có phạm vi (Quản lý: giới hạn báo cáo) -> vai trò khác thì dọn scopes cũ
    if (normalizedRole !== UNIFORM_ROLE.SECRETARY && normalizedRole !== UNIFORM_ROLE.MANAGER && !keepsSecretary) {
      await prisma.uniformSecretaryScope.deleteMany({ where: { userId } });
    }

    res.json({ data: assignment });
  } catch (err) {
    console.error("[Uniform Permission Error] POST /roles:", err);
    handleError(err, res, req);
  }
});

const updateScopeSchema = z.object({
  userId: z.string().min(1, "userId là bắt buộc"),
  scopeType: z.enum(["ALL", "ORG", "DEPT_NAME", "PROJECT"] as const, {
    message: "scopeType phải là ALL, ORG, DEPT_NAME hoặc PROJECT",
  }),
  scopeValue: z.string().min(1, "scopeValue là bắt buộc"),
  action: z.enum(["ADD", "REMOVE"] as const, {
    message: "action phải là ADD hoặc REMOVE",
  }),
});

/**
 * 4. POST /api/uniform/permissions/scopes
 * Nhận userId, scopeType, scopeValue, action (ADD hoặc REMOVE).
 * - Yêu cầu user phải đang giữ role SECRETARY.
 * - action === 'ADD': Tạo mới scope kèm grantedById.
 * - action === 'REMOVE': Xóa scope tương ứng.
 */
uniformPermissionsRouter.post("/scopes", async (req: Request, res: Response) => {
  try {
    const parsed = updateScopeSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError(parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ", 400);
    }

    const { userId, scopeType, scopeValue, action } = parsed.data;
    const currentUserId = req.user!.id;

    // Thư ký: phạm vi nhân viên được thấy. Quản lý: phạm vi báo cáo (chưa gán = toàn công ty).
    const scopedRole = await prisma.uniformRoleAssignment.findFirst({
      where: { userId, role: { in: [UNIFORM_ROLE.SECRETARY, UNIFORM_ROLE.MANAGER] } },
    });
    if (!scopedRole) {
      throw new AppError("Chỉ Thư ký hoặc Quản lý mới cấu hình được phạm vi (scope)", 400);
    }

    if (action === "ADD") {
      // Kiểm tra current user có trong DB không để tránh lỗi FK trên grantedById
      const grantor = currentUserId
        ? await prisma.user.findUnique({ where: { id: currentUserId }, select: { id: true } })
        : null;
      const effectiveGrantedById = grantor?.id ?? null;

      const scope = await prisma.uniformSecretaryScope.upsert({
        where: {
          userId_scopeType_scopeValue: {
            userId,
            scopeType,
            scopeValue,
          },
        },
        update: {
          grantedById: effectiveGrantedById,
          updatedAt: new Date(),
        },
        create: {
          userId,
          scopeType,
          scopeValue,
          grantedById: effectiveGrantedById,
        },
        include: {
          grantedBy: { select: { id: true, name: true, email: true } },
        },
      });

      res.status(201).json({ data: scope });
      return;
    }

    // action === "REMOVE"
    await prisma.uniformSecretaryScope.deleteMany({
      where: {
        userId,
        scopeType,
        scopeValue,
      },
    });

    res.json({ data: { message: "Đã xóa phạm vi thành công", userId, scopeType, scopeValue } });
  } catch (err) {
    console.error("[Uniform Permission Error] POST /scopes:", err);
    handleError(err, res, req);
  }
});

/**
 * 5. GET /api/uniform-permissions/orgs (và /api/uniform/permissions/orgs)
 * Lấy danh sách đơn vị/phòng ban từ asset_orgs để chọn phạm vi cho Thư ký.
 * Trả về id, name, code (từ costCenterCode hoặc id), dept, businessUnit.
 */
uniformPermissionsRouter.get("/orgs", async (req: Request, res: Response) => {
  try {
    const now = new Date();
    const [orgs, headcount] = await Promise.all([
      prisma.assetOrg.findMany({
        select: {
          id: true,
          name: true,
          costCenterCode: true,
          dept: true,
          businessUnit: true,
        },
        orderBy: { name: "asc" },
      }),
      // Số nhân viên đang làm từng đơn vị — hộp "xem các đơn vị" của một phạm vi (09/10/2026).
      prisma.assetEmployee.groupBy({
        by: ["orgStructureId"],
        where: { orgStructureId: { not: null }, OR: [{ dateQuit: null }, { dateQuit: { gt: now } }] },
        _count: { _all: true },
      }),
    ]);
    const employeesOf = new Map(headcount.map((g) => [g.orgStructureId!, g._count._all]));

    const mapped = orgs.map((o) => ({
      id: o.id,
      name: o.name,
      code: o.costCenterCode || o.id,
      dept: o.dept,
      businessUnit: o.businessUnit,
      // Dự án Workday của đơn vị — trang Phân quyền gom theo khoá này để gán "cả dự án".
      projectKey: projectKeyOf(o.name),
      // Nhánh đầy đủ (cụm) — để đếm số đơn vị trong một phạm vi "cụm" (vd CTD|GLOBAL CITY|CT5).
      nodeKey: nodeKeyOf(o.name),
      employees: employeesOf.get(o.id) ?? 0,
    }));

    res.json({ data: mapped });
  } catch (err) {
    console.error("[Uniform Permission Error] GET /orgs:", err);
    handleError(err, res, req);
  }
});



/**
 * GET /api/uniform/permissions/secretary-suggestions
 * Đề xuất thư ký (Project Administrator trên Workday + người đứng tên thư ký trong file Excel HC),
 * dự án chưa có thư ký, thư ký đã nghỉ — services/uniform-secretary-suggest.service.ts.
 */
uniformPermissionsRouter.get("/secretary-suggestions", async (req: Request, res: Response) => {
  try {
    res.json({ data: await getSecretarySuggestions() });
  } catch (err) {
    handleError(err, res, req);
  }
});

const approveSuggestionsSchema = z.object({
  emails: z.array(z.string().email("Email không hợp lệ")).min(1, "Chưa chọn người nào").max(300),
});

/**
 * POST /api/uniform/permissions/secretary-suggestions/approve  { emails: [...] }
 * Gán vai trò Thư ký + phạm vi đề xuất; tạo trước tài khoản nếu người đó chưa đăng nhập EMS.
 */
uniformPermissionsRouter.post("/secretary-suggestions/approve", async (req: Request, res: Response) => {
  try {
    const parsed = approveSuggestionsSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ", 400);
    const grantor = await prisma.user.findUnique({ where: { id: req.user!.id }, select: { id: true } });
    res.json({ data: await approveSecretarySuggestions(parsed.data.emails, grantor?.id ?? null) });
  } catch (err) {
    handleError(err, res, req);
  }
});

/**
 * GET /api/uniform/permissions/project-people?project=CTD|HYATT SAPA&q=...
 * Người để gán tay thư ký cho dự án chưa có Project Administrator: không q = nhân viên của dự án,
 * có q = tìm toàn công ty.
 */
uniformPermissionsRouter.get("/project-people", async (req: Request, res: Response) => {
  try {
    const project = String(req.query.project ?? "").trim();
    if (!project) throw new AppError("Thiếu dự án", 400);
    res.json({ data: await listProjectPeople(project, String(req.query.q ?? "")) });
  } catch (err) {
    handleError(err, res, req);
  }
});

/**
 * GET /api/uniform/permissions/org-people?org=<AssetOrg.id>
 * Người của một phòng ban (cả tổ con) — hộp "Thêm người dùng › Chọn theo phòng ban / dự án › Khối văn phòng" (HC 31/10/2026).
 */
uniformPermissionsRouter.get("/org-people", async (req: Request, res: Response) => {
  try {
    const org = String(req.query.org ?? "").trim();
    if (!org) throw new AppError("Thiếu phòng ban", 400);
    res.json({ data: await listOrgPeople(org) });
  } catch (err) {
    handleError(err, res, req);
  }
});

/**
 * GET /api/uniform/permissions/explain-suggest?q=...
 * Gợi ý cho ô "Người này có quyền gì?" — gõ tên hoặc một phần email. Gộp người đã có tài khoản
 * EMS và nhân viên đang làm trên Workday (người chưa từng đăng nhập vẫn tra được), khử trùng theo email.
 */
uniformPermissionsRouter.get("/explain-suggest", async (req: Request, res: Response) => {
  try {
    const q = String(req.query.q ?? "").normalize("NFKC").trim();
    if (q.length < 2) {
      res.json({ data: [] });
      return;
    }
    const now = new Date();
    // Thy 19/10/2026: gõ đại một người không ra — trước chỉ tìm tên CÓ DẤU / email và bỏ người không có
    // email (655/4.516). Nay: tên không dấu (unaccent), MSNV, email; người không có email vẫn hiện.
    const like = `%${q.toLowerCase()}%`;
    const empIds = (await prisma.$queryRaw<{ id: string }[]>`
      SELECT id FROM asset_employees
      WHERE ("dateQuit" IS NULL OR "dateQuit" > ${now})
        AND (unaccent(lower(name)) LIKE unaccent(${like}) OR lower(coalesce(code, id)) LIKE ${like} OR lower(coalesce("businessEmail", '')) LIKE ${like})
      ORDER BY name LIMIT 10`).map((r) => r.id);
    const [users, emps] = await Promise.all([
      prisma.user.findMany({
        where: { OR: [{ name: { contains: q, mode: "insensitive" } }, { email: { contains: q, mode: "insensitive" } }] },
        select: { name: true, email: true },
        take: 8,
        orderBy: { name: "asc" },
      }),
      prisma.assetEmployee.findMany({
        where: { id: { in: empIds } },
        select: { id: true, code: true, name: true, businessEmail: true, jobTitle: true, department: true },
        orderBy: { name: "asc" },
      }),
    ]);
    type Suggestion = { key: string; email: string | null; name: string; code: string | null; jobTitle: string | null; department: string | null };
    const out = new Map<string, Suggestion>();
    for (const e of emps) {
      const email = e.businessEmail?.trim().toLowerCase() || null;
      // Không có email ⇒ tra theo mã nhân viên ("id:<mã>").
      const key = email ?? `id:${e.id}`;
      out.set(key, { key, email, name: e.name, code: e.code ?? e.id, jobTitle: e.jobTitle, department: e.department });
    }
    for (const u of users) {
      const email = u.email.trim().toLowerCase();
      if (!out.has(email)) out.set(email, { key: email, email, name: u.name ?? email, code: null, jobTitle: null, department: null });
    }
    res.json({ data: [...out.values()].slice(0, 10) });
  } catch (err) {
    handleError(err, res, req);
  }
});

/**
 * GET /api/uniform/permissions/explain?email=...
 * "Người này có quyền gì trong module, và VÌ SAO" (Thy 08/10/2026 — trang Phân quyền rối vì quyền
 * đến từ 3 nguồn: gán tay, tự gán Project Administrator, nhân viên công trường suy từ Workday).
 * Chỉ đọc. Người chưa từng đăng nhập EMS vẫn tra được — trả về điều sẽ xảy ra khi họ đăng nhập SSO.
 */
uniformPermissionsRouter.get("/explain", async (req: Request, res: Response) => {
  try {
    const now = new Date();
    // ?employeeId= cho người KHÔNG có email trên Workday (19/10/2026) — vẫn tra được, kết luận không có quyền.
    const employeeId = String(req.query.employeeId ?? "").trim();
    const byId = employeeId
      ? await prisma.assetEmployee.findUnique({ where: { id: employeeId }, select: { id: true, code: true, name: true, jobTitle: true, department: true, businessEmail: true } })
      : null;
    if (employeeId && !byId) throw new AppError("Không tìm thấy nhân viên này trên Workday", 404);
    const email = (byId ? byId.businessEmail ?? "" : String(req.query.email ?? "")).normalize("NFKC").trim().toLowerCase();
    if (!byId && (!email || !email.includes("@"))) throw new AppError("Nhập email đầy đủ", 400);
    const [user, empByEmail] = await Promise.all([
      !email ? null : prisma.user.findFirst({
        where: { email: { equals: email, mode: "insensitive" } },
        select: {
          id: true, name: true, email: true, role: true, azureId: true,
          uniformRoles: { select: { id: true, role: true, createdAt: true, grantedBy: { select: { name: true, email: true } } } },
          uniformScopes: { select: { id: true, scopeType: true, scopeValue: true } },
        },
      }),
      byId ? null : prisma.assetEmployee.findFirst({
        where: { businessEmail: { equals: email, mode: "insensitive" }, OR: [{ dateQuit: null }, { dateQuit: { gt: now } }] },
        select: { id: true, code: true, name: true, jobTitle: true, department: true },
      }),
    ]);
    const emp = byId ?? empByEmail;
    const isProjectAdmin = (emp?.jobTitle ?? "").trim().toLowerCase() === "project administrator";
    const project = projectKeyOf(emp?.department);
    const core = String(user?.role ?? "").trim().toUpperCase();
    const roles = (user?.uniformRoles ?? []).map((r) => ({
      role: r.role,
      auto: r.id.startsWith(AUTO_PREFIX),
      grantedBy: r.grantedBy?.name ?? r.grantedBy?.email ?? null,
      createdAt: r.createdAt,
    }));
    const scopes = (user?.uniformScopes ?? [])
      .filter((s) => s.scopeType !== AUTO_OFF_SCOPE)
      .map((s) => ({ scopeType: s.scopeType, scopeValue: s.scopeValue, auto: s.id.startsWith(AUTO_PREFIX) }));
    // Mail nhóm (30/10/2026): vai trò + phạm vi nhận qua nhóm — cùng quy tắc với loadUniformActor.
    const groupIds = email ? (await prisma.uniformMailGroupMember.findMany({ where: { email }, select: { groupUserId: true } })).map((m) => m.groupUserId) : [];
    if (groupIds.length) {
      const groups = await prisma.user.findMany({
        where: { id: { in: groupIds } },
        select: {
          email: true,
          uniformRoles: { where: { role: { in: [...GROUP_INHERITED_ROLES] } }, select: { role: true, createdAt: true } },
          uniformScopes: { select: { scopeType: true, scopeValue: true } },
        },
      });
      for (const g of groups) {
        if (g.uniformRoles.length === 0) continue;
        roles.push(...g.uniformRoles.map((r) => ({ role: r.role, auto: false, grantedBy: `mail nhóm ${g.email}`, createdAt: r.createdAt })));
        scopes.push(...g.uniformScopes.filter((s) => s.scopeType !== AUTO_OFF_SCOPE).map((s) => ({ ...s, auto: false })));
      }
    }

    // Kết luận — cùng thứ tự ưu tiên với loadUniformActor (middleware/uniform-auth.ts).
    let access: "ADMIN" | "ROLE" | "SITE_HELPER" | "NONE";
    let source: "CORE_ADMIN" | "AUTO" | "MANUAL" | "WORKDAY_PROJECT" | null = null;
    const notes: string[] = [];
    if (core === "ADMIN" || core === "IT") {
      access = "ADMIN";
      source = "CORE_ADMIN";
    } else if (roles.length > 0) {
      access = "ROLE";
      source = roles.some((r) => !r.auto) ? "MANUAL" : "AUTO";
    } else {
      // HC 12/10/2026 đã bỏ "nhân viên công trường soạn nháp giùm thư ký" (middleware/uniform-auth.ts) —
      // tra cứu không được kết luận SITE_HELPER nữa (17/10/2026: tra nhân viên dự án bị hiểu là thư ký).
      access = "NONE";
    }

    if (!email) notes.push("Không có email công việc trên Workday ⇒ không đăng nhập EMS được, cũng không gán quyền được. Đồng phục của người này do thư ký phụ trách đơn vị tạo yêu cầu.");
    else if (!user) notes.push("Chưa từng đăng nhập EMS. Lần đầu đăng nhập Microsoft (SSO), hệ thống khớp theo email và áp dụng đúng kết luận dưới đây.");
    if (!emp) notes.push("Không tìm thấy email này trong danh sách nhân viên đang làm trên Workday.");
    if (isProjectAdmin && roles.length === 0 && access !== "ADMIN")
      notes.push("Là Project Administrator trên Workday nhưng chưa được tự gán — sẽ được gán Thư ký ở lần đồng bộ 05:00 tới (hoặc bấm \"Gán ngay\" ở khung đề xuất thư ký).");
    if (access === "ROLE" && roles.some((r) => r.role === UNIFORM_ROLE.SECRETARY) && scopes.length === 0)
      notes.push("Là Thư ký nhưng chưa có phạm vi ⇒ không thấy nhân viên nào.");
    if (access === "NONE" && emp && email) notes.push(project
      ? `Đang làm ở dự án ${project} trên Workday nhưng chưa có vai trò ⇒ không có quyền. Cần thì gán tay vai trò.`
      : "Đơn vị trên Workday không thuộc dự án nào (thường là khối văn phòng) ⇒ không có quyền. Cần thì gán tay vai trò.");

    res.json({
      data: {
        email,
        user: user ? { id: user.id, name: user.name, coreRole: core, linkedSso: !!user.azureId } : null,
        workday: emp ? { employeeId: emp.code ?? emp.id, name: emp.name, jobTitle: emp.jobTitle, department: emp.department, project, isProjectAdmin } : null,
        roles,
        scopes,
        access,
        source,
        notes,
      },
    });
  } catch (err) {
    handleError(err, res, req);
  }
});

const assignSecretarySchema = z.object({
  email: z.string().email("Email không hợp lệ"),
  scopeType: z.enum(["PROJECT", "ORG"] as const),
  scopeValue: z.string().min(1, "Thiếu phạm vi"),
});

/** POST /api/uniform/permissions/assign-secretary { email, scopeType, scopeValue } — gán tay. */
uniformPermissionsRouter.post("/assign-secretary", async (req: Request, res: Response) => {
  try {
    const parsed = assignSecretarySchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ", 400);
    const grantor = await prisma.user.findUnique({ where: { id: req.user!.id }, select: { id: true } });
    await assignSecretaryManually(parsed.data.email, parsed.data.scopeType, parsed.data.scopeValue, grantor?.id ?? null);
    res.json({ data: { ok: true } });
  } catch (err) {
    handleError(err, res, req);
  }
});

const assignDeptSchema = z.object({
  email: z.string().email("Email không hợp lệ"),
  orgId: z.string().min(1, "Thiếu phòng ban"),
});

/** POST /api/uniform/permissions/assign-dept-secretary { email, orgId } — admin phòng ban: Thư ký + phòng ban và tổ con. */
uniformPermissionsRouter.post("/assign-dept-secretary", async (req: Request, res: Response) => {
  try {
    const parsed = assignDeptSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ", 400);
    const grantor = await prisma.user.findUnique({ where: { id: req.user!.id }, select: { id: true } });
    const units = await assignDeptSecretary(parsed.data.email, parsed.data.orgId, grantor?.id ?? null);
    res.json({ data: { ok: true, units } });
  } catch (err) {
    handleError(err, res, req);
  }
});

const assignExcelSchema = z.object({
  items: z.array(z.object({ email: z.string().email("Email không hợp lệ"), unitId: z.string().min(1) })).min(1, "Không có đơn vị nào").max(1000),
});

/**
 * POST /api/uniform/permissions/secretary-suggestions/assign-excel  { items: [{ email, unitId }] }
 * Gán hàng loạt theo gợi ý file Excel HC: mỗi đơn vị còn trống ⇒ người từng đăng ký đồng phục cho đơn vị đó.
 */
uniformPermissionsRouter.post("/secretary-suggestions/assign-excel", async (req: Request, res: Response) => {
  try {
    const parsed = assignExcelSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ", 400);
    const grantor = await prisma.user.findUnique({ where: { id: req.user!.id }, select: { id: true } });
    res.json({ data: await assignExcelSecretaries(parsed.data.items, grantor?.id ?? null) });
  } catch (err) {
    handleError(err, res, req);
  }
});

/**
 * POST /api/uniform/permissions/secretary-suggestions/auto-assign
 * Gán ngay mọi Project Administrator đang làm (job 05:00 cũng chạy việc này sau đồng bộ).
 */
uniformPermissionsRouter.post("/secretary-suggestions/auto-assign", async (req: Request, res: Response) => {
  try {
    res.json({ data: await autoAssignProjectAdmins() });
  } catch (err) {
    handleError(err, res, req);
  }
});

// ─── Mail nhóm (Thy 30/10/2026) — services/uniform-mail-group.service.ts ─────

/** GET /mail-groups — mail nhóm HC đã thêm, kèm thành viên đọc từ Microsoft Graph. */
uniformPermissionsRouter.get("/mail-groups", async (req: Request, res: Response) => {
  try {
    res.json({ data: await listMailGroups() });
  } catch (err) {
    handleError(err, res, req);
  }
});

/** POST /mail-groups { email, name? } — thêm mail nhóm rồi đọc thành viên ngay. */
uniformPermissionsRouter.post("/mail-groups", async (req: Request, res: Response) => {
  try {
    const email = String(req.body?.email ?? "").trim();
    const name = typeof req.body?.name === "string" ? req.body.name : null;
    if (!email) throw new AppError("Nhập địa chỉ mail nhóm", 400);
    res.json({ data: await addMailGroup(email, name, req.user!.id) });
  } catch (err) {
    handleError(err, res, req);
  }
});

/** POST /mail-groups/:userId/sync — đọc lại thành viên. */
uniformPermissionsRouter.post("/mail-groups/:userId/sync", async (req: Request, res: Response) => {
  try {
    res.json({ data: await syncMailGroup(req.params.userId) });
  } catch (err) {
    handleError(err, res, req);
  }
});

/** POST /mail-groups/:userId/remove — gỡ mail nhóm cùng vai trò, phạm vi của nó. */
uniformPermissionsRouter.post("/mail-groups/:userId/remove", async (req: Request, res: Response) => {
  try {
    await removeMailGroup(req.params.userId);
    res.json({ data: { ok: true } });
  } catch (err) {
    handleError(err, res, req);
  }
});
