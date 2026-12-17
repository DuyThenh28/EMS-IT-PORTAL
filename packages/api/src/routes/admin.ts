import { Router } from "express";
import { requireAuth, requireRole, hasAnyRole } from "../middleware/auth";
import { handleError } from "../lib/handle-error";
import { getPerformanceStats } from "../services/performance.service";
import { listEmailDeliveryLogs } from "../services/email-delivery.service";
import {
  deleteSlaPolicy,
  listSlaPolicies,
  listDeptAdminSlaPolicies,
  normalizeSlaPolicyScope,
  upsertSlaPolicy,
  validateSlaPolicyValues,
  assertDeptAdminCanAccessSlaTarget,
} from "../services/sla-policy.service";
import { AppError } from "../lib/app-error";

const router = Router();
router.use(requireAuth);

// GET /api/admin/performance?from=&to=
router.get("/performance", requireRole("ADMIN"), async (req, res) => {
  try {
    const result = await getPerformanceStats(
      req.query.from as string,
      req.query.to as string
    );
    res.json(result);
  } catch (err) {
    handleError(err, res, req);
  }
});

// GET /api/admin/email-delivery-logs?status=&type=&q=&page=&limit=
router.get("/email-delivery-logs", requireRole("ADMIN"), async (req, res) => {
  try {
    const result = await listEmailDeliveryLogs({
      status: req.query.status as string | undefined,
      type: req.query.type as string | undefined,
      entityType: req.query.entityType as string | undefined,
      entityId: req.query.entityId as string | undefined,
      q: req.query.q as string | undefined,
      page: req.query.page as string | undefined,
      limit: req.query.limit as string | undefined,
    });
    res.json(result);
  } catch (err) {
    handleError(err, res, req);
  }
});

// GET /api/admin/sla-policies?scope=company|department|catalog&q=&page=&limit=
// ADMIN/IT: full list. DEPT_ADMIN: only their dept + catalog items in their dept.
router.get("/sla-policies", async (req, res) => {
  try {
    const user = req.user!;
    const isDeptAdmin = user.role === "DEPT_ADMIN" && !hasAnyRole(user, "ADMIN", "IT");
    const scope = normalizeSlaPolicyScope(req.query.scope);
    const q = typeof req.query.q === "string" && req.query.q.trim() ? req.query.q.trim() : undefined;
    const page = req.query.page ? Math.max(1, parseInt(req.query.page as string, 10) || 1) : 1;
    const limit = req.query.limit ? Math.min(200, Math.max(1, parseInt(req.query.limit as string, 10) || 50)) : 50;

    if (isDeptAdmin) {
      if (scope === "company") throw new AppError("Không có quyền xem SLA toàn công ty", 403);
      if (!user.departmentId) throw new AppError("Tài khoản chưa được gán phòng ban", 403);
      res.json(await listDeptAdminSlaPolicies(scope, user.departmentId));
    } else {
      if (!hasAnyRole(user, "ADMIN", "IT")) throw new AppError("Forbidden", 403);
      res.json(await listSlaPolicies(scope, { q, page, limit }));
    }
  } catch (err) {
    handleError(err, res, req);
  }
});

// PATCH /api/admin/sla-policies
router.patch("/sla-policies", async (req, res) => {
  try {
    const user = req.user!;
    const isDeptAdmin = user.role === "DEPT_ADMIN" && !hasAnyRole(user, "ADMIN", "IT");
    const scope = normalizeSlaPolicyScope(req.body?.scope);
    const targetId = scope === "company" ? "company" : typeof req.body?.targetId === "string" ? req.body.targetId : "";
    if (!targetId) return res.status(400).json({ error: "targetId required" });

    if (isDeptAdmin) {
      if (scope === "company") throw new AppError("Không có quyền sửa SLA toàn công ty", 403);
      if (!user.departmentId) throw new AppError("Tài khoản chưa được gán phòng ban", 403);
      await assertDeptAdminCanAccessSlaTarget(scope, targetId, user.departmentId);
    } else if (!hasAnyRole(user, "ADMIN", "IT")) {
      throw new AppError("Forbidden", 403);
    }

    const policy = validateSlaPolicyValues(req.body?.policy);
    res.json(await upsertSlaPolicy(scope, targetId, policy));
  } catch (err) {
    handleError(err, res, req);
  }
});

// DELETE /api/admin/sla-policies?scope=company|department|catalog&targetId=
router.delete("/sla-policies", async (req, res) => {
  try {
    const user = req.user!;
    const isDeptAdmin = user.role === "DEPT_ADMIN" && !hasAnyRole(user, "ADMIN", "IT");
    const scope = normalizeSlaPolicyScope(req.query.scope);
    const targetId = scope === "company" ? "company" : typeof req.query.targetId === "string" ? req.query.targetId : "";
    if (!targetId) return res.status(400).json({ error: "targetId required" });

    if (isDeptAdmin) {
      if (scope === "company") throw new AppError("Không có quyền reset SLA toàn công ty", 403);
      if (!user.departmentId) throw new AppError("Tài khoản chưa được gán phòng ban", 403);
      await assertDeptAdminCanAccessSlaTarget(scope, targetId, user.departmentId);
    } else if (!hasAnyRole(user, "ADMIN", "IT")) {
      throw new AppError("Forbidden", 403);
    }

    await deleteSlaPolicy(scope, targetId);
    res.json({ ok: true });
  } catch (err) {
    handleError(err, res, req);
  }
});

export { router as adminRouter };
