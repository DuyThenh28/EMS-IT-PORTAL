import { Router } from "express";
import { requireAuth, requireRole, AuthRequest } from "../middleware/auth";
import { handleError } from "../lib/handle-error";
import * as service from "../services/departments.service";
import { createDepartmentSchema, updateDepartmentSchema } from "../schemas";
import { AppError } from "../lib/app-error";
import { z } from "zod";

const router = Router();
router.use(requireAuth);

const requireOpsRole = requireRole("AGENT", "IT", "DEPT_ADMIN", "ADMIN");
const userIdSchema = z.object({ userId: z.string().cuid() }).strict();

// GET /api/departments
router.get("/", requireOpsRole, async (req: AuthRequest, res) => {
  try {
    const page   = Math.max(1, Number(req.query.page)   || 1);
    const limit  = Math.min(200, Math.max(1, Number(req.query.limit)  || 50));
    const search = typeof req.query.search === "string" ? req.query.search.trim() : undefined;
    res.json(await service.listDepartments(
      { role: req.user!.role, departmentId: req.user!.departmentId },
      page, limit, search,
    ));
  } catch (err) {
    handleError(err, res);
  }
});

// GET /api/departments/list — all departments for request creation (any authenticated user)
router.get("/list", async (_req: AuthRequest, res) => {
  try {
    const departments = await service.listDepartmentsForPicker();
    res.json({ data: departments });
  } catch (err) {
    handleError(err, res);
  }
});

// GET /api/departments/all — flat list of ALL departments, no showInPicker filter (admin user management)
router.get("/all", requireRole("ADMIN"), async (_req: AuthRequest, res) => {
  try {
    const departments = await service.listAllDepartments();
    res.json({ data: departments });
  } catch (err) {
    handleError(err, res);
  }
});

// GET /api/departments/me — minimum department context for request creation UI
router.get("/me", async (req: AuthRequest, res) => {
  try {
    res.json(await service.getCurrentUserDepartment(req.user!.id));
  } catch (err) {
    handleError(err, res);
  }
});

// GET /api/departments/stats — all departments with aggregated stats (for Workspaces page)
router.get("/stats", requireOpsRole, async (req: AuthRequest, res) => {
  try {
    res.json(await service.listDepartmentsWithStats({ role: req.user!.role, departmentId: req.user!.departmentId }));
  } catch (err) {
    handleError(err, res);
  }
});

// GET /api/departments/orgtree?parentId=<id> — AssetOrg children for Workspaces org-tree view
router.get("/orgtree", requireOpsRole, async (req, res) => {
  try {
    res.json(await service.listOrgTree(req.query.parentId as string | undefined));
  } catch (err) {
    handleError(err, res);
  }
});

// GET /api/departments/:id/tree — org tree anchored at dept's assetOrg (ancestors + children)
router.get("/:id/tree", requireOpsRole, async (req: AuthRequest, res) => {
  try {
    const tree = await service.getDepartmentTree(req.params.id);
    if (!tree) return res.status(404).json({ error: "Department or org not found" });
    res.json(tree);
  } catch (err) {
    handleError(err, res);
  }
});

// GET /api/departments/:id/stats — single dept stats
router.get("/:id/stats", requireOpsRole, async (req: AuthRequest, res) => {
  try {
    res.json(await service.getDepartmentStats(req.params.id, { role: req.user!.role, departmentId: req.user!.departmentId }));
  } catch (err) {
    handleError(err, res);
  }
});

// POST /api/departments — ADMIN only
router.post("/", requireRole("ADMIN"), async (req: AuthRequest, res) => {
  try {
    const parsed = createDepartmentSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(parsed.error.issues[0]?.message ?? "Invalid", 400);
    const dept = await service.createDepartment({
      slug:        parsed.data.slug,
      displayName: parsed.data.displayName,
      icon:        parsed.data.icon,
      sla:         parsed.data.sla as any,
      agentIds:    parsed.data.agentIds,
    });
    res.status(201).json(dept);
  } catch (err) {
    handleError(err, res);
  }
});

// PATCH /api/departments/bulk-picker — ADMIN only, set showInPicker for all depth-2 departments
router.patch("/bulk-picker", requireRole("ADMIN"), async (req: AuthRequest, res) => {
  try {
    const { showInPicker } = req.body;
    if (typeof showInPicker !== "boolean") return res.status(400).json({ error: "showInPicker must be boolean" });
    const { prisma } = await import("../lib/prisma");
    const allOrgs = await prisma.assetOrg.findMany({ select: { id: true, parentId: true, dept: true } });
    const parentMap = new Map(allOrgs.map((o: { id: string; parentId: string | null; dept: boolean }) => [o.id, o.parentId]));
    const depthCache = new Map<string, number>();
    function getDepth(id: string): number {
      if (depthCache.has(id)) return depthCache.get(id)!;
      const p = parentMap.get(id);
      const d = p ? getDepth(p) + 1 : 0;
      depthCache.set(id, d);
      return d;
    }
    // depth-2 orgs: Khối-con (name starts with "Khối") expose their depth-3 children in picker
    // so bulk-picker must update depth-3 children of Khối-con as well
    const khoiConRegex = /^Khối\b/i;
    const orgNameMap = new Map(allOrgs.map((o: { id: string; name?: string }) => [o.id, (o as any).name as string ?? ""]));
    // re-fetch with name for regex check
    const allOrgsWithName = await prisma.assetOrg.findMany({ select: { id: true, parentId: true, dept: true, name: true } });
    const pickerOrgIds: string[] = [];
    for (const o of allOrgsWithName) {
      const d = getDepth(o.id);
      if (!o.dept) continue;
      if (d === 2 && !khoiConRegex.test((o.name ?? "").trim())) {
        // Phòng at depth-2 → include directly
        pickerOrgIds.push(o.id);
      } else if (d === 3) {
        // depth-3: include if parent is a Khối-con
        const parentOrg = allOrgsWithName.find((p) => p.id === o.parentId);
        if (parentOrg && getDepth(parentOrg.id) === 2 && khoiConRegex.test((parentOrg.name ?? "").trim())) {
          pickerOrgIds.push(o.id);
        }
      }
    }
    const result = await prisma.department.updateMany({
      where: { assetOrgId: { in: pickerOrgIds } },
      data: { showInPicker },
    });
    res.json({ updated: result.count });
  } catch (err) {
    handleError(err, res);
  }
});

// PATCH /api/departments/:id — ADMIN only
router.patch("/:id", requireRole("ADMIN"), async (req: AuthRequest, res) => {
  try {
    const parsed = updateDepartmentSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(parsed.error.issues[0]?.message ?? "Invalid", 400);
    res.json(await service.updateDepartment(req.params.id, parsed.data as any));
  } catch (err) {
    handleError(err, res);
  }
});

// POST /api/departments/:id/agents — assign agent
router.post("/:id/agents", requireRole("ADMIN", "DEPT_ADMIN"), async (req: AuthRequest, res) => {
  try {
    const parsed = userIdSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(parsed.error.issues[0]?.message ?? "userId required", 400);
    res.json(await service.assignAgentToDept(req.params.id, parsed.data.userId, { id: req.user!.id, role: req.user!.role, departmentId: req.user!.departmentId }));
  } catch (err) {
    handleError(err, res);
  }
});

// DELETE /api/departments/:id/agents/:userId
router.delete("/:id/agents/:userId", requireRole("ADMIN", "DEPT_ADMIN"), async (req: AuthRequest, res) => {
  try {
    const parsed = userIdSchema.safeParse({ userId: req.params.userId });
    if (!parsed.success) throw new AppError(parsed.error.issues[0]?.message ?? "Invalid userId", 400);
    res.json(await service.removeAgentFromDept(req.params.id, parsed.data.userId, { id: req.user!.id, role: req.user!.role, departmentId: req.user!.departmentId }));
  } catch (err) {
    handleError(err, res);
  }
});

export { router as departmentsRouter };
