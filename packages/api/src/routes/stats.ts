import { Router } from "express";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { requireAuth, AuthRequest } from "../middleware/auth";
import { handleError } from "../lib/handle-error";
import { prisma } from "../lib/prisma";
import { isAdminRole } from "../lib/roles";
import { isTerminal, STATUS_VALUES } from "../lib/state-machine";
import { getDescendantDepartmentIds } from "../services/users.service";
import { getDaysAgo, getThirtyDaysAgo } from "../lib/date-utils";

const router = Router();
router.use(requireAuth);

const drilldownSchema = z.object({
  bucket: z.enum(["active", "open", "inProgress", "onHold", "resolved", "slaBreached", "unassigned", "breachingSoon", "stalled", "pendingApproval"]),
  limit: z.coerce.number().int().min(3).max(20).default(8),
});

async function scopedRequestWhere(req: AuthRequest): Promise<Prisma.RequestWhereInput> {
  const role = req.user!.role;
  const userId = req.user!.id;
  const deptId = req.user!.departmentId ?? undefined;
  const isAgent = role === "AGENT";
  const isAdmin = isAdminRole(role);
  const isDeptAdmin = role === "DEPT_ADMIN";

  if (isAdmin) return {};
  if (isDeptAdmin && deptId) {
    const deptIds = await getDescendantDepartmentIds(deptId);
    return { departmentId: deptIds.length === 1 ? deptIds[0] : { in: deptIds } };
  }
  if (isAgent && deptId) return { departmentId: deptId };
  return { requesterId: userId };
}

interface QueryTimestamps {
  thirtyDaysAgo: Date;
  twoHoursLater: Date;
  fortyEightHAgo: Date;
}

export function drilldownQuery(
  bucket: z.infer<typeof drilldownSchema>["bucket"],
  scopeWhere: Prisma.RequestWhereInput,
  ts: QueryTimestamps,
): { where: Prisma.RequestWhereInput; orderBy: Prisma.RequestOrderByWithRelationInput[] } {
  switch (bucket) {
    case "open":
      return { where: { ...scopeWhere, status: "OPEN" }, orderBy: [{ createdAt: "desc" }] };
    case "active":
      return { where: { ...scopeWhere, status: { in: ["OPEN", "IN_PROGRESS"] } }, orderBy: [{ updatedAt: "desc" }] };
    case "inProgress":
      return { where: { ...scopeWhere, status: "IN_PROGRESS" }, orderBy: [{ updatedAt: "asc" }] };
    case "onHold":
      return { where: { ...scopeWhere, status: "ON_HOLD" }, orderBy: [{ updatedAt: "asc" }] };
    case "resolved":
      return { where: { ...scopeWhere, status: { in: ["RESOLVED", "CLOSED"] } }, orderBy: [{ completedAt: "desc" }, { updatedAt: "desc" }] };
    case "slaBreached":
      return {
        where: {
          ...scopeWhere,
          createdAt: { gte: ts.thirtyDaysAgo },
          status: { not: "CANCELLED" },
          OR: [
            { slaBreached: true },
            {
              status: { in: ["OPEN", "IN_PROGRESS", "PENDING_APPROVAL"] },
              slaDeadline: { lte: new Date() },
            },
          ],
        },
        orderBy: [{ slaDeadline: "asc" }, { updatedAt: "desc" }],
      };
    case "unassigned":
      return { where: { ...scopeWhere, assigneeId: null, status: { in: ["OPEN", "IN_PROGRESS"] } }, orderBy: [{ createdAt: "asc" }] };
    case "breachingSoon":
      return {
        where: { ...scopeWhere, slaDeadline: { gt: new Date(), lte: ts.twoHoursLater }, slaBreached: false, status: { in: ["OPEN", "IN_PROGRESS"] } },
        orderBy: [{ slaDeadline: "asc" }],
      };
    case "stalled":
      return { where: { ...scopeWhere, status: "IN_PROGRESS", updatedAt: { lte: ts.fortyEightHAgo } }, orderBy: [{ updatedAt: "asc" }] };
    case "pendingApproval":
      return { where: { ...scopeWhere, status: "PENDING_APPROVAL" }, orderBy: [{ updatedAt: "asc" }] };
  }
}

// GET /api/stats/drilldown — scoped request list for dashboard drilldowns
router.get("/drilldown", async (req: AuthRequest, res) => {
  try {
    const parsed = drilldownSchema.safeParse(req.query);
    if (!parsed.success) return res.status(400).json({ error: "Invalid drilldown query", details: parsed.error.flatten() });

    const now = new Date();
    const ts: QueryTimestamps = {
      thirtyDaysAgo: getThirtyDaysAgo(now),
      twoHoursLater: new Date(now.getTime() + 2 * 60 * 60 * 1000),
      fortyEightHAgo: new Date(now.getTime() - 48 * 60 * 60 * 1000),
    };
    const { where, orderBy } = drilldownQuery(parsed.data.bucket, await scopedRequestWhere(req), ts);
    const [total, items] = await prisma.$transaction([
      prisma.request.count({ where }),
      prisma.request.findMany({
        where,
        orderBy,
        take: parsed.data.limit,
        select: {
          id: true, title: true, status: true, priority: true, category: true,
          createdAt: true, updatedAt: true, slaDeadline: true, slaBreached: true,
          requester: { select: { name: true } },
          assignee: { select: { name: true } },
          department: { select: { displayName: true } },
          linkedAssets: {
            take: 3,
            select: { asset: { select: { id: true, assetTag: true, name: true, status: true } } },
          },
          _count: { select: { linkedAssets: true, linkedChanges: true, linkedProblems: true } },
        },
      }),
    ]);

    res.json({
      data: items.map((request) => ({
        id: request.id,
        title: request.title,
        status: request.status,
        priority: request.priority,
        category: request.category,
        createdAt: request.createdAt,
        updatedAt: request.updatedAt,
        slaDeadline: request.slaDeadline,
        slaBreached: request.slaBreached,
        requesterName: request.requester?.name ?? "Unknown",
        assigneeName: request.assignee?.name ?? null,
        departmentName: request.department?.displayName ?? null,
        relationshipCounts: {
          assets: request._count.linkedAssets,
          changes: request._count.linkedChanges,
          problems: request._count.linkedProblems,
        },
        relatedAssets: request.linkedAssets.map((link) => ({
          id: link.asset.id,
          assetTag: link.asset.assetTag,
          name: link.asset.name,
          status: link.asset.status,
        })),
      })),
      meta: {
        bucket: parsed.data.bucket,
        limit: parsed.data.limit,
        total,
        totalKind: "snapshot_hint",
      },
    });
  } catch (err) {
    handleError(err, res);
  }
});

// GET /api/stats — dashboard summary for current user's scope
router.get("/", async (req: AuthRequest, res) => {
  try {
    const role = req.user!.role;
    const deptId = req.user!.departmentId ?? undefined;
    const isAgent = role === "AGENT";
    const isAdmin = isAdminRole(role);
    const isDeptAdmin = role === "DEPT_ADMIN";

    // Compute time windows fresh for each request
    const now = new Date();
    const thirtyDaysAgo = getThirtyDaysAgo(now);
    const sevenDaysAgo = getDaysAgo(7, now);
    const twoHoursLater = new Date(now.getTime() + 2 * 60 * 60 * 1000);
    const fortyEightHAgo = new Date(now.getTime() - 48 * 60 * 60 * 1000);

    // Scope filter
    const scopeWhere = await scopedRequestWhere(req);
    // Descendant dept IDs for DEPT_ADMIN (used in deptBreakdown + agentKpi)
    const deptAdminDeptIds = isDeptAdmin && deptId
      ? await getDescendantDepartmentIds(deptId)
      : null;

    const [
      openCount,
      inProgressCount,
      onHoldCount,
      resolvedCount,
      slaBreachedCount,
      totalWithSla,
      recentResolved,
      // Urgent items
      unassignedCount,
      breachingSoonCount,
      stalledCount,
      pendingApprovalCount,
      // Trend data
      trendCreated,
      trendResolved,
    ] = await prisma.$transaction([
      prisma.request.count({ where: { ...scopeWhere, status: "OPEN" } }),
      prisma.request.count({ where: { ...scopeWhere, status: "IN_PROGRESS" } }),
      prisma.request.count({ where: { ...scopeWhere, status: "ON_HOLD" } }),
      prisma.request.count({ where: { ...scopeWhere, status: { in: ["RESOLVED", "CLOSED"] } } }),
      prisma.request.count({
        where: {
          ...scopeWhere,
          createdAt: { gte: thirtyDaysAgo },
          status: { not: "CANCELLED" },
          OR: [
            { slaBreached: true },
            {
              status: { in: ["OPEN", "IN_PROGRESS", "PENDING_APPROVAL"] },
              slaDeadline: { lte: now },
            },
          ],
        },
      }),
      prisma.request.count({ where: { ...scopeWhere, slaDeadline: { not: null }, createdAt: { gte: thirtyDaysAgo } } }),
      prisma.request.findMany({
        where: { ...scopeWhere, status: "RESOLVED", completedAt: { gte: thirtyDaysAgo } },
        select: { createdAt: true, completedAt: true, slaAccumulatedHoldMs: true },
      }),
      // Unassigned (open or in-progress, no assignee)
      prisma.request.count({
        where: { ...scopeWhere, assigneeId: null, status: { in: ["OPEN", "IN_PROGRESS"] } },
      }),
      // Breaching SLA within 2 hours (not yet breached, deadline still in the future)
      prisma.request.count({
        where: {
          ...scopeWhere,
          slaDeadline: { gt: now, lte: twoHoursLater },
          slaBreached: false,
          status: { in: ["OPEN", "IN_PROGRESS"] },
        },
      }),
      // Stalled: IN_PROGRESS but not updated in 48h
      prisma.request.count({
        where: { ...scopeWhere, status: "IN_PROGRESS", updatedAt: { lte: fortyEightHAgo } },
      }),
      // Pending approval
      prisma.request.count({
        where: { ...scopeWhere, status: "PENDING_APPROVAL" },
      }),
      // Trend: created last 7 days
      prisma.request.findMany({
        where: { ...scopeWhere, createdAt: { gte: sevenDaysAgo } },
        select: { createdAt: true },
      }),
      // Trend: resolved last 7 days
      prisma.request.findMany({
        where: { ...scopeWhere, completedAt: { gte: sevenDaysAgo }, status: { in: ["RESOLVED", "CLOSED"] } },
        select: { completedAt: true },
      }),
    ]);

    // Average resolution time in hours — excluding hold time
    const avgResolutionH = recentResolved.length
      ? Math.round(
        recentResolved.reduce((sum, r) => {
          const elapsed = (r.completedAt?.getTime() ?? 0) - r.createdAt.getTime();
          const holdMs = r.slaAccumulatedHoldMs ?? 0;
          return sum + Math.max(0, elapsed - holdMs) / (1000 * 60 * 60);
        }, 0) / recentResolved.length * 10
      ) / 10
      : 0;

    // SLA compliance rate (%)
    const slaCompliancePct = totalWithSla
      ? Math.round(((totalWithSla - slaBreachedCount) / totalWithSla) * 100)
      : null; // null = not enough data yet
    // 7-day trend: group by date (YYYY-MM-DD)
    const toDay = (d: Date) => d.toISOString().slice(0, 10);
    const createdByDay: Record<string, number> = {};
    const resolvedByDay: Record<string, number> = {};
    trendCreated.forEach(r => { const k = toDay(r.createdAt); createdByDay[k] = (createdByDay[k] ?? 0) + 1; });
    trendResolved.forEach(r => { const k = toDay(r.completedAt!); resolvedByDay[k] = (resolvedByDay[k] ?? 0) + 1; });
    const trend = Array.from({ length: 7 }, (_, i) => {
      const d = new Date(now.getTime() - (6 - i) * 24 * 60 * 60 * 1000);
      const day = toDay(d);
      return { day, created: createdByDay[day] ?? 0, resolved: resolvedByDay[day] ?? 0 };
    });

    // Department breakdown — top 5 depts with most recently created ACTIVE requests
    const ACTIVE_STATUSES = STATUS_VALUES.filter((s) => !isTerminal(s));
    const deptBreakdown = (isAdmin || isAgent || isDeptAdmin)
      ? await (async () => {
        const deptBreakdownWhere = isAdmin ? undefined
          : isDeptAdmin && deptAdminDeptIds ? { id: { in: deptAdminDeptIds } }
            : isAgent && deptId ? { id: deptId }
              : undefined;
        const depts = await prisma.department.findMany({
          where: deptBreakdownWhere,
          select: {
            id: true, slug: true, displayName: true, icon: true,
            _count: {
              select: {
                requests: { where: { status: { in: [...ACTIVE_STATUSES] } } },
              },
            },
            requests: {
              orderBy: { createdAt: "desc" },
              take: 1,
              select: { createdAt: true },
            },
          },
        });
        const top5 = depts
          .filter((d) => d.requests.length > 0)
          .sort((a, b) => {
            const ta = a.requests[0]?.createdAt.getTime() ?? 0;
            const tb = b.requests[0]?.createdAt.getTime() ?? 0;
            return tb - ta;
          })
          .slice(0, 5);

        // Fetch resolved counts for the 5 depts
        const resolvedGroups = top5.length
          ? await prisma.request.groupBy({
            by: ["departmentId"],
            where: {
              departmentId: { in: top5.map((d) => d.id) },
              status: { in: ["RESOLVED", "CLOSED"] },
            },
            _count: { _all: true },
          })
          : [];
        const resolvedByDept = new Map(resolvedGroups.map((r) => [r.departmentId, r._count._all]));

        return top5.map((d) => ({ ...d, resolvedCount: resolvedByDept.get(d.id) ?? 0 }));
      })()
      : [];

    // Agent KPI (30 days) — ADMIN sees all agents, AGENT sees own dept only
    // AGENT without a departmentId gets an empty KPI list (no cross-dept leakage)
    const agentKpi = (isAdmin || (isAgent && deptId) || (isDeptAdmin && deptAdminDeptIds))
      ? await (async () => {
        const agentWhere: Record<string, unknown> = {
          role: { in: ["AGENT", "IT", "ADMIN"] },
        };
        if (isAgent && !isAdmin && deptId) agentWhere.departmentId = deptId;
        if (isDeptAdmin && deptAdminDeptIds) agentWhere.departmentId = { in: deptAdminDeptIds };

        const agents = await prisma.user.findMany({
          where: agentWhere,
          select: {
            id: true, name: true,
            department: { select: { displayName: true } },
            assignedRequests: {
              where: {
                OR: [
                  { status: { in: ["RESOLVED", "CLOSED"] }, completedAt: { gte: thirtyDaysAgo } },
                  { status: { in: ["OPEN", "IN_PROGRESS", "PENDING_APPROVAL", "ON_HOLD"] }, createdAt: { gte: thirtyDaysAgo } },
                ],
              },
              select: { id: true, status: true, createdAt: true, completedAt: true, slaBreached: true, slaDeadline: true, slaAccumulatedHoldMs: true },
            },
            assignedSteps: {
              where: {
                request: {
                  OR: [
                    { status: { in: ["RESOLVED", "CLOSED"] }, completedAt: { gte: thirtyDaysAgo } },
                    { status: { in: ["OPEN", "IN_PROGRESS", "PENDING_APPROVAL", "ON_HOLD"] }, createdAt: { gte: thirtyDaysAgo } },
                  ],
                },
              },
              select: {
                request: {
                  select: { id: true, status: true, createdAt: true, completedAt: true, slaBreached: true, slaDeadline: true, slaAccumulatedHoldMs: true },
                },
              },
            },
          },
          orderBy: { name: "asc" },
        });

        return agents.map((a) => {
          const reqMap = new Map<string, { status: string; createdAt: Date; completedAt: Date | null; slaBreached: boolean; slaDeadline: Date | null; slaAccumulatedHoldMs: number }>();
          for (const r of a.assignedRequests) {
            reqMap.set(r.id, r);
          }
          for (const step of a.assignedSteps) {
            if (step.request) {
              reqMap.set(step.request.id, step.request);
            }
          }
          const uniqueRequests = Array.from(reqMap.values());

          const resolved = uniqueRequests.filter((r) => ["RESOLVED", "CLOSED"].includes(r.status));
          const inProgress = uniqueRequests.filter((r) => ["OPEN", "IN_PROGRESS", "PENDING_APPROVAL", "ON_HOLD"].includes(r.status));
          const totalMs = resolved.reduce((s, r) => {
            const elapsed = (r.completedAt?.getTime() ?? 0) - r.createdAt.getTime();
            const holdMs = r.slaAccumulatedHoldMs ?? 0;
            return s + Math.max(0, elapsed - holdMs);
          }, 0);
          // Count SLA breaches accurately (db flag or deadline exceeded)
          const breached = uniqueRequests.filter((r) => {
            if (r.slaBreached) return true;
            if (r.slaDeadline) {
              const deadlineTime = new Date(r.slaDeadline).getTime();
              if (["RESOLVED", "CLOSED"].includes(r.status)) {
                const endTime = r.completedAt ? new Date(r.completedAt).getTime() : Date.now();
                return endTime > deadlineTime;
              } else if (["OPEN", "IN_PROGRESS", "PENDING_APPROVAL", "ON_HOLD"].includes(r.status)) {
                return deadlineTime < now.getTime();
              }
            }
            return false;
          }).length;
          const total = resolved.length + inProgress.length;
          return {
            id: a.id,
            name: a.name,
            department: a.department?.displayName ?? "—",
            totalResolved: resolved.length,
            inProgress: inProgress.length,
            avgResolutionH: resolved.length ? Math.round(totalMs / resolved.length / 3_600_000 * 10) / 10 : 0,
            slaBreachedCount: breached,
            completionRate: total > 0 ? Math.round((resolved.length / total) * 100) : 0,
          };
        });
      })()
      : [];

    const deptKpi = (isAdmin || isDeptAdmin || isAgent)
      ? await (async () => {
        const reqs = await prisma.request.findMany({
          where: {
            ...scopeWhere,
            OR: [
              { status: { in: ["RESOLVED", "CLOSED"] }, completedAt: { gte: thirtyDaysAgo } },
              { status: { in: ["OPEN", "IN_PROGRESS", "PENDING_APPROVAL", "ON_HOLD"] }, createdAt: { gte: thirtyDaysAgo } },
            ],
          },
          select: {
            department: { select: { displayName: true } },
            status: true, createdAt: true, completedAt: true, slaBreached: true, slaDeadline: true, slaAccumulatedHoldMs: true
          },
        });
        
        const byDept = new Map<string, typeof reqs>();
        for (const r of reqs) {
          const name = r.department?.displayName || "—";
          if (!byDept.has(name)) byDept.set(name, []);
          byDept.get(name)!.push(r);
        }
        
        return Array.from(byDept.entries()).map(([name, rList]) => {
          const resolved = rList.filter(r => ["RESOLVED", "CLOSED"].includes(r.status));
          const inProgress = rList.filter(r => ["OPEN", "IN_PROGRESS", "PENDING_APPROVAL", "ON_HOLD"].includes(r.status));
          const totalMs = resolved.reduce((s, r) => {
            const elapsed = (r.completedAt?.getTime() ?? 0) - r.createdAt.getTime();
            return s + Math.max(0, elapsed - (r.slaAccumulatedHoldMs ?? 0));
          }, 0);
          const breached = rList.filter(r => {
            if (r.slaBreached) return true;
            if (r.slaDeadline) {
              const deadlineTime = new Date(r.slaDeadline).getTime();
              if (["RESOLVED", "CLOSED"].includes(r.status)) {
                return (r.completedAt ? r.completedAt.getTime() : Date.now()) > deadlineTime;
              }
              return deadlineTime < now.getTime();
            }
            return false;
          }).length;
          const total = resolved.length + inProgress.length;
          return {
            department: name,
            agentCount: 0,
            totalResolved: resolved.length,
            inProgress: inProgress.length,
            avgResolutionH: resolved.length ? Math.round(totalMs / resolved.length / 3_600_000 * 10) / 10 : 0,
            slaBreachedCount: breached,
            completionRate: total > 0 ? Math.round((resolved.length / total) * 100) : 0,
          };
        }).sort((a, b) => b.totalResolved - a.totalResolved);
      })() : [];

    // Recent activity (last 10 audit log entries in scope)
    const recentActivity = await prisma.auditLog.findMany({
      where: {
        request: scopeWhere as Record<string, unknown>,
        action: { in: ["STATUS_CHANGED", "CREATED", "ASSIGNED", "SLA_BREACHED"] },
      },
      include: {
        request: { select: { id: true, title: true } },
        actor: { select: { name: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 10,
    });

    res.json({
      open: openCount,
      inProgress: inProgressCount,
      onHold: onHoldCount,
      resolved: resolvedCount,
      totalActive: openCount + inProgressCount + onHoldCount,
      avgResolutionH,
      slaCompliancePct,
      slaBreachedCount,
      urgentItems: {
        unassigned: unassignedCount,
        breachingSoon: breachingSoonCount,
        stalled: stalledCount,
        pendingApproval: pendingApprovalCount,
      },
      trend,
      deptBreakdown: deptBreakdown.map((d) => ({
        id: d.id,
        slug: d.slug,
        displayName: d.displayName,
        icon: d.icon,
        activeCount: d._count.requests,
        resolvedCount: (d as any).resolvedCount ?? 0,
      })),
      deptKpi,
      agentKpi,
      recentActivity: recentActivity.map((a) => ({
        id: a.id,
        action: a.action,
        requestId: a.requestId,
        requestTitle: a.request?.title ?? "(Request deleted)",
        actorName: a.actor?.name ?? "System",
        fromValue: a.fromValue,
        toValue: a.toValue,
        createdAt: a.createdAt,
      })),
    });
  } catch (err) {
    handleError(err, res);
  }
});

export { router as statsRouter };
