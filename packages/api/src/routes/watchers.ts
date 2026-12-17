import { Router } from "express";
import { requireAuth, requireRole, AuthRequest } from "../middleware/auth";
import { handleError } from "../lib/handle-error";
import { prisma } from "../lib/prisma";
import { AppError } from "../lib/app-error";
import { canViewRequest } from "../lib/request-authz";
import { isAdminRole } from "../lib/roles";
import { getDescendantDepartmentIds } from "../services/users.service";

const router = Router({ mergeParams: true });
router.use(requireAuth);

// GET /api/requests/:requestId/watchers — AGENT/ADMIN only, scoped by department
router.get("/", requireRole("AGENT", "IT", "ADMIN"), async (req: AuthRequest, res) => {
  try {
    const requestId = req.params.requestId;
    const role      = req.user!.role;
    const deptId    = req.user!.departmentId;

    const request = await prisma.request.findUnique({
      where:  { id: requestId },
      select: { requesterId: true, assigneeId: true, departmentId: true },
    });
    if (!request) { res.status(404).json({ error: "Request not found" }); return; }
    if (!canViewRequest(role, req.user!.id, deptId, request)) throw new AppError("Forbidden", 403);

    const watchers = await prisma.requestWatcher.findMany({
      where:   { requestId },
      include: { user: { select: { id: true, name: true, email: true } } },
    });
    res.json(watchers.map((w) => w.user));
  } catch (err) {
    handleError(err, res);
  }
});

// POST /api/requests/:requestId/watchers
//
// Authorization rules for the `userId` body field:
//   • Omitted / equals self  → always allowed (self-watch), gated only by canViewRequest on the request.
//   • Other user             → ADMIN/IT: full company scope.
//                              DEPT_ADMIN: target user must be in actor's dept subtree.
//                              AGENT (any other role): 403 — self-watch only.
router.post("/", requireRole("AGENT", "IT", "ADMIN", "DEPT_ADMIN"), async (req: AuthRequest, res) => {
  try {
    const requestId   = req.params.requestId;
    const actorId     = req.user!.id;
    const actorRole   = req.user!.role;
    const actorDeptId = req.user!.departmentId;

    // Resolve target user — default to self when body.userId is absent/empty.
    const rawUserId    = typeof req.body?.userId === "string" ? req.body.userId.trim() : "";
    const targetUserId = rawUserId || actorId;
    const isSelf       = targetUserId === actorId;

    // Load the request and check the actor is allowed to view it.
    const request = await prisma.request.findUnique({
      where:  { id: requestId },
      select: { requesterId: true, assigneeId: true, departmentId: true },
    });
    if (!request) throw new AppError("Request not found", 404);
    if (!canViewRequest(actorRole, actorId, actorDeptId, request)) throw new AppError("Forbidden", 403);

    // ── Authorization when adding someone *other than self* ───────────────────
    if (!isSelf) {
      if (isAdminRole(actorRole)) {
        // ADMIN / IT: may add any user — validate existence only.
        const targetExists = await prisma.user.findUnique({ where: { id: targetUserId }, select: { id: true } });
        if (!targetExists) throw new AppError("Target user not found", 404);

      } else if (actorRole === "DEPT_ADMIN") {
        // DEPT_ADMIN: target user must belong to actor's department subtree.
        if (!actorDeptId) throw new AppError("Forbidden: no department assigned to your account", 403);

        const targetUser = await prisma.user.findUnique({
          where:  { id: targetUserId },
          select: { id: true, departmentId: true },
        });
        if (!targetUser) throw new AppError("Target user not found", 404);

        if (targetUser.departmentId) {
          const allowedDeptIds = await getDescendantDepartmentIds(actorDeptId);
          if (!allowedDeptIds.includes(targetUser.departmentId)) {
            throw new AppError("Forbidden: target user is outside your department scope", 403);
          }
        } else {
          // Target has no department — allow only if they are the requester/assignee of this request.
          const isRelated = request.requesterId === targetUserId || request.assigneeId === targetUserId;
          if (!isRelated) throw new AppError("Forbidden: target user is outside your department scope", 403);
        }

      } else {
        // AGENT (and any unlisted role): self-watch only.
        throw new AppError("Forbidden: you can only add yourself as a watcher", 403);
      }
    }
    // ─────────────────────────────────────────────────────────────────────────

    await prisma.requestWatcher.upsert({
      where:  { requestId_userId: { requestId, userId: targetUserId } },
      create: { requestId, userId: targetUserId },
      update: {},
    });
    res.json({ watching: true });
  } catch (err) {
    handleError(err, res);
  }
});

// DELETE /api/requests/:requestId/watchers — unwatch self only
router.delete("/", requireRole("AGENT", "IT", "ADMIN"), async (req: AuthRequest, res) => {
  try {
    const requestId = req.params.requestId;
    const role      = req.user!.role;
    const deptId    = req.user!.departmentId;

    const request = await prisma.request.findUnique({
      where:  { id: requestId },
      select: { requesterId: true, assigneeId: true, departmentId: true },
    });
    if (!request) { res.status(404).json({ error: "Request not found" }); return; }
    if (!canViewRequest(role, req.user!.id, deptId, request)) throw new AppError("Forbidden", 403);

    await prisma.requestWatcher.deleteMany({
      where: { requestId, userId: req.user!.id },
    });
    res.json({ watching: false });
  } catch (err) {
    handleError(err, res);
  }
});

export { router as watchersRouter };
