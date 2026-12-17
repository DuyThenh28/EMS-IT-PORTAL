import { Router } from "express";
import { requireAuth, AuthRequest } from "../middleware/auth";
import { handleError } from "../lib/handle-error";
import { prisma } from "../lib/prisma";
import { canViewRequest } from "../lib/request-authz";
import { STATUS_VALUES } from "../schemas";

const router = Router({ mergeParams: true });
router.use(requireAuth);

const SAFE_AUDIT_VALUES = new Set<string>([
  ...STATUS_VALUES,
  "PENDING",
  "APPROVED",
  "REJECTED",
]);

export function safeAuditValue(value: string | null) {
  return value && SAFE_AUDIT_VALUES.has(value) ? value : null;
}

// GET /api/requests/:requestId/audit
router.get("/", async (req: AuthRequest, res) => {
  try {
    const request = await prisma.request.findUnique({
      where:  { id: req.params.requestId },
      select: { requesterId: true, assigneeId: true, departmentId: true },
    });
    if (!request) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    if (!canViewRequest(req.user!.role, req.user!.id, req.user!.departmentId, request)) {
      res.status(403).json({ error: "Forbidden" });
      return;
    }

    const logs = await prisma.auditLog.findMany({
      where:   { requestId: req.params.requestId },
      select:  {
        id:        true,
        action:    true,
        fromValue: true,
        toValue:   true,
        meta:      true,
        createdAt: true,
        actor:     { select: { name: true } },
      },
      orderBy: { createdAt: "desc" },
      take:    50,
    });

    // Collect all user IDs referenced in ASSIGNED entries to resolve names in bulk
    const userIdSet = new Set<string>();
    for (const log of logs) {
      if (log.action === "ASSIGNED") {
        if (log.fromValue) userIdSet.add(log.fromValue);
        if (log.toValue)   userIdSet.add(log.toValue);
        const meta = log.meta as Record<string, unknown> | null;
        if (meta && Array.isArray(meta.assigneeIds)) {
          for (const id of meta.assigneeIds) {
            if (typeof id === "string" && id.trim()) userIdSet.add(id.trim());
          }
        }
      }
    }
    const userMap = new Map<string, string>();
    if (userIdSet.size > 0) {
      const users = await prisma.user.findMany({
        where:  { id: { in: Array.from(userIdSet) } },
        select: { id: true, name: true },
      });
      for (const u of users) userMap.set(u.id, u.name);
    }

    res.json(logs.reverse().map((log) => {
      const isAssigned = log.action === "ASSIGNED";
      const meta = log.meta as Record<string, unknown> | null;
      let assignedToNames: string | null = null;
      if (isAssigned) {
        if (meta && Array.isArray(meta.assigneeIds) && meta.assigneeIds.length > 0) {
          const names = meta.assigneeIds
            .map((id: unknown) => typeof id === "string" ? userMap.get(id) : null)
            .filter(Boolean) as string[];
          if (names.length > 0) {
            assignedToNames = Array.from(new Set(names)).join(", ");
          }
        }
        if (!assignedToNames && log.toValue) {
          assignedToNames = userMap.get(log.toValue) ?? null;
        }
      }

      return {
        id:        log.id,
        action:    log.action,
        fromValue: isAssigned ? null : safeAuditValue(log.fromValue),
        toValue:   isAssigned ? null : safeAuditValue(log.toValue),
        // For ASSIGNED: resolved user names
        assignedFromName: isAssigned && log.fromValue ? (userMap.get(log.fromValue) ?? null) : null,
        assignedToName:   assignedToNames,
        meta:      log.meta ?? null,
        createdAt: log.createdAt,
        actor:     log.actor ? { name: log.actor.name } : null,
      };
    }));
  } catch (err) {
    handleError(err, res);
  }
});

export { router as auditRouter };
