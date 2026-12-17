import { prisma } from "../lib/prisma";
import { AppError } from "../lib/app-error";
import { Prisma } from "@prisma/client";
import { getThirtyDaysAgo } from "../lib/date-utils";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function parseQueryDate(param: string | null | undefined, fallback: Date, isStart: boolean): Date {
  if (!param) return fallback;
  if (!DATE_RE.test(param)) throw new AppError("Invalid date format — use YYYY-MM-DD", 400);
  const [year, month, day] = param.split("-").map(Number);
  const d = new Date(param + (isStart ? "T00:00:00.000Z" : "T23:59:59.999Z"));
  if (isNaN(d.getTime())) throw new AppError("Invalid date value", 400);
  if (d.getUTCFullYear() !== year || d.getUTCMonth() + 1 !== month || d.getUTCDate() !== day) {
    throw new AppError("Invalid date value", 400);
  }
  return d;
}

export async function getPerformanceStats(fromParam?: string | null, toParam?: string | null) {
  const now = new Date();
  const from = parseQueryDate(fromParam, getThirtyDaysAgo(now), true);
  const to   = parseQueryDate(toParam, now, false);

  if (from > to) throw new AppError("'from' phải trước hoặc bằng 'to'", 400);

  const MS_2_YEARS = 2 * 365 * 24 * 60 * 60 * 1000;
  if (to.getTime() - from.getTime() > MS_2_YEARS) {
    throw new AppError("Khoảng thời gian tối đa là 2 năm", 400);
  }

  const itUsers = await prisma.user.findMany({
    where: { role: { in: ["IT", "AGENT", "ADMIN"] } },
    select: { id: true, name: true, email: true },
  });
  const userIds = itUsers.map((u) => u.id);
  if (userIds.length === 0) return { stats: [], totalResolved: 0, avgHours: 0, from, to };

  const resolvedWhere = { assigneeId: { in: userIds }, status: "RESOLVED", completedAt: { gte: from, lte: to } };
  const inProgressWhere = { assigneeId: { in: userIds }, status: "IN_PROGRESS" };
  const [resolvedCounts, inProgressCounts, resolvedCategoryCounts, inProgressCategoryCounts, resolvedPriorityCounts, inProgressPriorityCounts, avgDurations] = await Promise.all([
    prisma.request.groupBy({
      by: ["assigneeId"],
      where: resolvedWhere,
      _count: { _all: true },
    }),
    prisma.request.groupBy({
      by: ["assigneeId"],
      where: inProgressWhere,
      _count: { _all: true },
    }),
    prisma.request.groupBy({
      by: ["assigneeId", "category"],
      where: resolvedWhere,
      _count: { _all: true },
    }),
    prisma.request.groupBy({
      by: ["assigneeId", "category"],
      where: inProgressWhere,
      _count: { _all: true },
    }),
    prisma.request.groupBy({
      by: ["assigneeId", "priority"],
      where: resolvedWhere,
      _count: { _all: true },
    }),
    prisma.request.groupBy({
      by: ["assigneeId", "priority"],
      where: inProgressWhere,
      _count: { _all: true },
    }),
    prisma.$queryRaw<Array<{ assigneeId: string; avgMs: number | null }>>(Prisma.sql`
      SELECT "assigneeId",
             AVG(GREATEST(0, EXTRACT(EPOCH FROM ("completedAt" - "createdAt")) * 1000 - COALESCE("slaAccumulatedHoldMs", 0))) AS "avgMs"
      FROM "Request"
      WHERE "assigneeId" IN (${Prisma.join(userIds)})
        AND "status" = 'RESOLVED'
        AND "completedAt" >= ${from}
        AND "completedAt" <= ${to}
      GROUP BY "assigneeId"
    `),
  ]);
  const resolvedByUser = new Map(resolvedCounts.map((r) => [r.assigneeId!, r._count._all]));
  const inProgressByUser = new Map(inProgressCounts.map((r) => [r.assigneeId!, r._count._all]));
  const avgHoursByUser = new Map(avgDurations.map((r) => [r.assigneeId, Math.round(Number(r.avgMs ?? 0) / 3600000)]));
  const categoryByUser = new Map<string, Record<string, number>>();
  for (const row of [...resolvedCategoryCounts, ...inProgressCategoryCounts]) {
    if (!row.assigneeId) continue;
    const byCategory = categoryByUser.get(row.assigneeId) ?? {};
    byCategory[row.category] = (byCategory[row.category] ?? 0) + row._count._all;
    categoryByUser.set(row.assigneeId, byCategory);
  }
  const priorityByUser = new Map<string, Record<string, number>>();
  for (const row of [...resolvedPriorityCounts, ...inProgressPriorityCounts]) {
    if (!row.assigneeId) continue;
    const byPriority = priorityByUser.get(row.assigneeId) ?? {};
    byPriority[row.priority] = (byPriority[row.priority] ?? 0) + row._count._all;
    priorityByUser.set(row.assigneeId, byPriority);
  }

  const stats = itUsers.map((user) => {
    const totalResolved = resolvedByUser.get(user.id) ?? 0;
    const totalInProgress = inProgressByUser.get(user.id) ?? 0;
    const totalClaimed = totalResolved + totalInProgress;

    return {
      id: user.id,
      name: user.name,
      email: user.email,
      totalResolved,
      totalInProgress,
      totalClaimed,
      completionRate: totalClaimed > 0 ? Math.round((totalResolved / totalClaimed) * 100) : 0,
      byCategory: categoryByUser.get(user.id) ?? {},
      byPriority: priorityByUser.get(user.id) ?? {},
      avgResolutionHours: avgHoursByUser.get(user.id) ?? 0,
    };
  });

  const totalResolved = stats.reduce((a, s) => a + s.totalResolved, 0);
  const avgHours =
    totalResolved > 0
      ? Math.round(
          stats.reduce((a, s) => a + s.avgResolutionHours * s.totalResolved, 0) / totalResolved
        )
      : 0;

  return { stats, totalResolved, avgHours, from, to };
}
