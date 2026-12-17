/**
 * Tra cứu nhân viên & định mức (màn hình U-01, U-03) + khối Mắt Bão nhập tay.
 *
 * 🔴 BR-33b / OQ-45: tra được bằng EMAIL, MÃ NHÂN VIÊN, và HỌ TÊN — cả ba.
 *    Khảo sát cho thấy 25% nhân viên tuyển mới không có email, và còn hẳn một
 *    nhóm tổ chức "Blue Worker Without Email" (OQ-38). Màn hình chỉ cho tra bằng
 *    email sẽ không dùng được cho chính nhóm cần cấp đồng phục nhiều nhất.
 */
import { companyEmployeeKeys, parseCompany } from "../lib/uniform-company";
import { Router } from "express";
import { prisma } from "../lib/prisma";
import { requireAuth } from "../middleware/auth";
import { attachUniformActor, requireHc, requireUniformAccess } from "../middleware/uniform-auth";
import { handleError } from "../lib/handle-error";
import { AppError } from "../lib/app-error";
import { employeesOutOfScope, isRecruiterOnly, isSiteHelper, isUniformHc, resolveEmployeeScope, resolveOfficialScope, type UniformActor } from "../lib/uniform-authz";
import { currentFiscalYear, fiscalYearRange } from "../lib/uniform-fiscal-year";
import {
  createExternalEmployeeSchema,
  employeeSearchSchema,
  fiscalYearSchema,
  updateExternalEmployeeSchema,
} from "../schemas-uniform";
import * as employeeService from "../services/uniform-employee.service";
import { listTopupCandidates, listUncoveredNewHires } from "../services/uniform-topup.service";
import { getEmployeeDossier, getEntitlement } from "../services/uniform-request.service";
import { auditUniformWrites, EMPLOYEE_SNAPSHOTS } from "../lib/uniform-audit";
import { handleNewHireDaily, pullRecentHires } from "../workers/uniform.worker";

const router = Router();
router.use(requireAuth, attachUniformActor, requireUniformAccess);
// BR-02: mọi thao tác ghi thành công ⇒ uniform_audit_logs (lib/uniform-audit.ts).
router.use(auditUniformWrites("EMPLOYEE", EMPLOYEE_SNAPSHOTS));

/**
 * BR-01: thư ký chỉ xem được nhân viên trong phạm vi được gán.
 * HC và quản trị có phạm vi ALL nên đi thẳng qua.
 */
async function assertEmployeeInScope(actor: UniformActor, employeeKey: string): Promise<void> {
  if ((await employeesOutOfScope(actor, [employeeKey])).length) throw new AppError("Nhân viên này nằm ngoài phạm vi của bạn", 403);
}

// GET /api/uniform/employees/search?q=...
/**
 * GET /api/uniform/employees/secretary-lookup?q=… — gợi ý thư ký khi "Tạo giùm thư ký khác"
 * (Thy 06/10/2026). Người nhờ tạo giùm thường KHÔNG nằm trong phạm vi nhân viên của người tạo
 * ⇒ tra toàn bộ người đang làm có email công ty, nhưng chỉ trả họ tên + email + đơn vị (danh bạ
 * nội bộ, không lộ hồ sơ). Người đang có vai trò Thư ký đồng phục lên trước.
 */
router.get("/secretary-lookup", async (req, res) => {
  try {
    const q = String(req.query.q ?? "").normalize("NFC").trim();
    if (q.length < 2 || q.length > 100) {
      res.json({ data: [] });
      return;
    }
    const now = new Date();
    const [employees, secretaries] = await Promise.all([
      prisma.assetEmployee.findMany({
        where: {
          businessEmail: { not: null },
          OR: [{ businessEmail: { contains: q, mode: "insensitive" } }, { name: { contains: q, mode: "insensitive" } }],
          AND: [{ OR: [{ dateQuit: null }, { dateQuit: { gt: now } }] }],
        },
        select: { name: true, businessEmail: true, department: true },
        orderBy: { name: "asc" },
        take: 30,
      }),
      prisma.user.findMany({
        where: { uniformRoles: { some: { role: "SECRETARY" } } },
        select: { email: true },
      }),
    ]);
    const isSecretary = new Set(secretaries.map((u) => u.email.toLowerCase()));
    const data = employees
      .map((e) => ({ name: e.name, email: e.businessEmail!.toLowerCase(), department: e.department, isSecretary: isSecretary.has(e.businessEmail!.toLowerCase()) }))
      .sort((a, b) => Number(b.isSecretary) - Number(a.isSecretary))
      .slice(0, 8);
    res.json({ data });
  } catch (err) {
    handleError(err, res, req);
  }
});

router.get("/search", async (req, res) => {
  try {
    const parsed = employeeSearchSchema.safeParse(req.query);
    if (!parsed.success) throw new AppError(parsed.error.issues[0]?.message ?? "Tham số không hợp lệ", 400);

    const userId = req.user?.id;
    const coreRole = req.user?.role;
    if (!userId) throw new AppError("Unauthorized", 401);

    // 1. Lấy thông tin user đang request. Check bảng uniform_role_assignments.
    const userRoleAssignments = await prisma.uniformRoleAssignment.findMany({
      where: { userId },
      select: { role: true },
    });
    const uniformRoles = userRoleAssignments.map((r) => r.role);
    const isCoreAdmin = coreRole === "ADMIN" || coreRole === "IT";
    const isModuleAdmin = uniformRoles.includes("ADMIN");
    // Trưởng phòng HC (27/10/2026) tra cứu được mọi nhân viên như HC — chỉ xem.
    const isModuleHc = uniformRoles.includes("HC") || uniformRoles.includes("HC_HEAD");
    // Tuyển dụng (12/10/2026) tra như thư ký — phạm vi = khối văn phòng, nạp sẵn ở req.uniformActor.
    const isSecretary = uniformRoles.includes("SECRETARY") || uniformRoles.includes("RECRUITER");

    let scope: employeeService.EmployeeScopeFilter;

    // 2. Nếu là 'ADMIN' hoặc 'HC' -> Cho phép thấy toàn bộ nhân viên.
    if (isCoreAdmin || isModuleAdmin || isModuleHc) {
      scope = { all: true, orgIds: [], deptNames: [] };
    } else if (isSecretary) {
      // 3. Nếu là 'SECRETARY': phạm vi đã nạp sẵn ở req.uniformActor (attachUniformActor),
      // trong đó phạm vi "cả dự án" đã mở thành các đơn vị của dự án.
      scope = resolveEmployeeScope(req.uniformActor!);
      // Chưa gán phạm vi nào ⇒ không thấy ai.
      if (!scope.all && scope.orgIds.length === 0 && scope.deptNames.length === 0) {
        res.json({ data: [] });
        return;
      }
    } else if (isSiteHelper(req.uniformActor!)) {
      // Nhân viên công trường soạn nháp giùm thư ký: chỉ nhân viên DỰ ÁN của mình (07/10/2026).
      scope = resolveEmployeeScope(req.uniformActor!);
    } else {
      // User không có vai trò hợp lệ trong module Đồng phục
      res.json({ data: [] });
      return;
    }

    const profiles = await employeeService.searchEmployees({
      query: parsed.data.q,
      departments: parsed.data.department,
      scope,
      includeInactive: parsed.data.includeInactive,
      limit: parsed.data.limit,
    });

    // Thy 03/10/2026: thư ký tìm được cả người NGOÀI phạm vi — chỉ biết tên · mã · đơn vị ·
    // thư ký đang phụ trách, không xem định mức / lịch sử, không tạo yêu cầu (entitlement và
    // dossier vẫn chặn bằng assertEmployeeInScope). Để thư ký biết người đó thuộc ai, thay vì
    // tưởng hệ thống thiếu dữ liệu — hay gặp nhất là nhân viên vừa chuyển công trường.
    let outside: Array<employeeService.UniformEmployeeProfile & { outOfScope: true; responsibleSecretaries: string[] }> = [];
    // Nhân viên công trường chỉ soạn nháp cho dự án mình — không cần (và không được) thấy người ngoài.
    if (!scope.all && !isSiteHelper(req.uniformActor!)) {
      const seen = new Set(profiles.map((p) => p.employeeKey));
      const others = (await employeeService.searchEmployees({
        query: parsed.data.q,
        departments: parsed.data.department,
        scope: { all: true, orgIds: [], deptNames: [] },
        limit: parsed.data.limit,
      })).filter((p) => p.source === "PA" && !seen.has(p.employeeKey));
      const owners = await employeeService.responsibleSecretariesOf(
        others.map((p) => employeeService.parseEmployeeKey(p.employeeKey)!.id),
      );
      outside = others.map((p) => ({
        employeeKey: p.employeeKey,
        code: p.code,
        fullName: p.fullName,
        department: p.department,
        khoi: p.khoi,
        aliasCodes: p.aliasCodes,
        source: p.source,
        isActive: p.isActive,
        email: null, gender: null, employmentGroup: null, legalEntity: null,
        hireDate: null, officialDate: null, seniorityYears: null, region: null, missingFields: [],
        outOfScope: true,
        responsibleSecretaries: owners.get(employeeService.parseEmployeeKey(p.employeeKey)!.id) ?? [],
      }));
    }

    res.json({ data: [...profiles, ...outside] });
  } catch (err) {
    handleError(err, res, req);
  }
});

/**
 * GET /api/uniform/employees/topup?withinDays=30
 *
 * "VỪA PASS THỬ VIỆC — CÒN ÁO CHƯA NHẬN" (HC 22/09/2026).
 *
 * Nguồn cho con số trên badge màn hình thư ký và cho danh sách bấm vào xem.
 * Chỉ trả người trong PHẠM VI của người gọi (BR-01) — thư ký công trường A không
 * thấy người của công trường B.
 */
router.get("/topup", async (req, res) => {
  try {
    // Nhân viên công trường cũng thấy "Nhân viên cần cấp" của DỰ ÁN mình (phạm vi đã giới hạn) để soạn
    // nháp — người đã nằm trong nháp tính là "đang chờ cấp" nên tự rời danh sách, không soạn trùng.
    const stageParam = String(req.query.stage ?? "").toUpperCase() === "PROBATION" ? "PROBATION" : "OFFICIAL";
    // Tuyển dụng kiêm thư ký: đợt chính thức chỉ trong phạm vi thư ký, không gồm khối VP của Tuyển dụng (30/10/2026).
    const scope = stageParam === "OFFICIAL" ? resolveOfficialScope(req.uniformActor!) : resolveEmployeeScope(req.uniformActor!);
    const withinDays = req.query.withinDays ? Number(req.query.withinDays) : undefined;
    if (withinDays !== undefined && (!Number.isFinite(withinDays) || withinDays < 1 || withinDays > 366)) {
      throw new AppError("withinDays phải từ 1 đến 366", 400);
    }
    const fiscalYear = req.query.fiscalYear ? fiscalYearSchema.parse(req.query.fiscalYear) : undefined;
    // stage=PROBATION ⇒ danh sách "nhân viên mới vào làm" (mốc = ngày onboard).
    const stage = stageParam;
    // Tuyển dụng chỉ lo đợt thử việc — danh sách "vừa lên chính thức" là việc của thư ký / admin phòng ban.
    if (stage === "OFFICIAL" && isRecruiterOnly(req.uniformActor!)) {
      res.json({ data: [], meta: { count: 0, totalRemaining: 0 } });
      return;
    }
    // ?uncovered=1 (chỉ HC): người mới vào làm CHƯA thư ký nào phụ trách — khối văn phòng và công trường
    // chưa có thư ký (08/10/2026). HC tạo yêu cầu và cấp luôn.
    const uncovered = String(req.query.uncovered ?? "") === "1";
    if (uncovered && !isUniformHc(req.uniformActor!)) throw new AppError("Chỉ Hành chính xem được danh sách này", 403);
    const company = parseCompany(req);
    const companyKeys = company ? await companyEmployeeKeys(company) : null;
    const all = uncovered
      ? await listUncoveredNewHires({ fiscalYear, withinDays })
      : await listTopupCandidates({ scope, fiscalYear, withinDays, stage });
    const candidates = companyKeys ? all.filter((c) => companyKeys.has(c.employeeKey)) : all;
    res.json({
      data: candidates,
      meta: {
        count: candidates.length,
        totalRemaining: candidates.reduce((sum, c) => sum + c.totalRemaining, 0),
      },
    });
  } catch (err) {
    handleError(err, res, req);
  }
});

/**
 * GET /api/uniform/employees/:employeeKey/entitlement?fiscalYear=2027
 *
 * Bảng "định mức / đã cấp / còn lại" theo TỪNG MÓN (BR-23) kèm phần giải thích
 * con số (BR-25). Đây là dữ liệu chính của màn hình U-01 và U-03.
 */
router.get("/:employeeKey/entitlement", async (req, res) => {
  try {
    // 05/10/2026: định mức theo KỲ 12 tháng từ ngày vào làm. Không truyền gì ⇒ kỳ đang chạy;
    // ?fiscalYear=2026 (năm đã qua) ⇒ kỳ chứa ngày cuối năm tài chính đó.
    const fiscalYear = req.query.fiscalYear ? fiscalYearSchema.parse(req.query.fiscalYear) : currentFiscalYear();
    const at = fiscalYear >= currentFiscalYear() ? new Date() : fiscalYearRange(fiscalYear).to;
    await assertEmployeeInScope(req.uniformActor!, req.params.employeeKey);
    const view = await getEntitlement(req.params.employeeKey, at);
    res.json({ data: view });
  } catch (err) {
    handleError(err, res, req);
  }
});

/**
 * GET /api/uniform/employees/:employeeKey/dossier
 *
 * Hồ sơ đầy đủ: hiện trạng cấp phát FY hiện tại + toàn bộ lịch sử GOM THEO NĂM
 * TÀI CHÍNH, mỗi năm kèm chính sách đang áp và từng đợt cấp cụ thể.
 * Đây là nguồn dữ liệu chính của màn hình U-03 (HC yêu cầu 21/09/2026).
 */
router.get("/:employeeKey/dossier", async (req, res) => {
  try {
    await assertEmployeeInScope(req.uniformActor!, req.params.employeeKey);
    const dossier = await getEmployeeDossier(req.params.employeeKey);
    res.json({ data: dossier });
  } catch (err) {
    handleError(err, res, req);
  }
});

/**
 * GET /api/uniform/employees/:employeeKey/history
 * Lịch sử cấp phát dạng phẳng — giữ lại cho nơi nào chỉ cần danh sách đơn giản.
 * Màn hình U-03 dùng /dossier ở trên.
 */
router.get("/:employeeKey/history", async (req, res) => {
  try {
    const lines = await prisma.uniformRequestLine.findMany({
      where: { employeeKey: req.params.employeeKey },
      include: {
        item: { select: { code: true, name: true } },
        size: { select: { code: true } },
        issues: { orderBy: { batchNo: "asc" } },
        uniformRequest: { select: { id: true, code: true, fiscalYear: true, status: true, createdById: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 200,
    });
    res.json({ data: lines });
  } catch (err) {
    handleError(err, res, req);
  }
});

/** GET /api/uniform/employees/:employeeKey/sizes — size đã lưu (BR-40). */
router.get("/:employeeKey/sizes", async (req, res) => {
  try {
    const sizes = await prisma.employeeUniformSize.findMany({
      where: { employeeKey: req.params.employeeKey },
      include: {
        item: { select: { id: true, code: true, name: true } },
        size: { select: { id: true, code: true, measurementNote: true } },
      },
    });
    res.json({ data: sizes });
  } catch (err) {
    handleError(err, res, req);
  }
});

// ─── Khối Mắt Bão nhập tay (OQ-28) — HC quản lý ở trang Danh mục ─────────────

// GET /api/uniform/employees/external
router.get("/external/list", requireHc, async (req, res) => {
  try {
    const rows = await prisma.uniformExternalEmployee.findMany({ orderBy: { fullName: "asc" }, take: 500 });
    res.json({ data: rows });
  } catch (err) {
    handleError(err, res, req);
  }
});

/**
 * POST /api/uniform/employees/workday-pull — "Lấy người mới từ Workday ngay" (Thy 31/10/2026): HC / Tuyển dụng
 * không chờ lượt mỗi giờ. Chỉ hỏi người vừa Hire, rồi gửi mail báo người mới như job. Chặn bấm dồn 5 phút.
 */
let lastPullAt = 0;
let pulling = false;
router.post("/workday-pull", async (req, res) => {
  try {
    const actor = req.uniformActor!;
    if (!isUniformHc(actor) && !actor.uniformRoles.includes("RECRUITER")) throw new AppError("Chỉ Hành chính hoặc Tuyển dụng được lấy người mới từ Workday", 403);
    if (!process.env.WORKDAY_URL || !process.env.WORKDAY_USER || !process.env.WORKDAY_PASS) {
      throw new AppError("Môi trường này chưa cấu hình kết nối Workday (WORKDAY_URL / WORKDAY_USER / WORKDAY_PASS)", 503);
    }
    const wait = Math.ceil((lastPullAt + 5 * 60_000 - Date.now()) / 60_000);
    if (pulling || wait > 0) throw new AppError(pulling ? "Đang lấy dữ liệu, đợi chút rồi thử lại" : `Vừa lấy xong — thử lại sau ${wait} phút`, 429);
    pulling = true;
    try {
      const pulled = await pullRecentHires();
      const { sent } = await handleNewHireDaily();
      lastPullAt = Date.now();
      res.json({ data: { ...pulled, sent } });
    } finally {
      pulling = false;
    }
  } catch (err) {
    handleError(err, res, req);
  }
});

// POST /api/uniform/employees/external
router.post("/external", requireHc, async (req, res) => {
  try {
    const parsed = createExternalEmployeeSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ", 400);
    const existing = await prisma.uniformExternalEmployee.findUnique({ where: { code: parsed.data.code } });
    if (existing) throw new AppError(`Mã "${parsed.data.code}" đã tồn tại`, 409);
    const created = await prisma.uniformExternalEmployee.create({
      data: { ...parsed.data, createdById: req.user!.id },
    });
    res.status(201).json({ data: created });
  } catch (err) {
    handleError(err, res, req);
  }
});

// PATCH /api/uniform/employees/external/:id
router.patch("/external/:id", requireHc, async (req, res) => {
  try {
    const parsed = updateExternalEmployeeSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ", 400);
    const updated = await prisma.uniformExternalEmployee.update({
      where: { id: req.params.id },
      data: parsed.data,
    });
    res.json({ data: updated });
  } catch (err) {
    handleError(err, res, req);
  }
});

export { router as uniformEmployeesRouter };
