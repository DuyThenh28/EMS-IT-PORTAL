import { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { AppError } from "../lib/app-error";
import { isTerminal, STATUS_VALUES } from "../lib/state-machine";
import { getThirtyDaysAgo } from "../lib/date-utils";
import {
  employeeDepartmentSummary,
  preferEmployeeDepartment,
  type EmployeeDepartmentRow,
} from "../lib/employee-department";

const TERMINAL_REQUEST_STATUSES = STATUS_VALUES.filter(isTerminal);
const DEPARTMENT_WRITE_RETRIES = 5;

type DepartmentAggregateRow = {
  departmentId: string;
  open: bigint | number;
  inProgress: bigint | number;
  resolved: bigint | number;
  slaBreached?: bigint | number;
  resolvedLast30d?: bigint | number;
  avgResolutionH: bigint | number | null;
};

function scopedDepartmentId(actor?: { role: string; departmentId?: string | null }): string | undefined {
  if (actor?.role !== "DEPT_ADMIN") return undefined;
  if (!actor.departmentId) throw new AppError("DEPT_ADMIN chưa được gán phòng ban", 403);
  return actor.departmentId;
}

function assertDepartmentScope(deptId: string, actor?: { role: string; departmentId?: string | null }) {
  if (actor?.role !== "DEPT_ADMIN") return;
  if (!actor.departmentId || actor.departmentId !== deptId) {
    throw new AppError("Bạn chỉ được thao tác trong phòng ban của mình", 403);
  }
}

async function assertDepartmentWriteScope(
  tx: Prisma.TransactionClient,
  deptId: string,
  actor?: { id?: string; role: string; departmentId?: string | null },
) {
  assertDepartmentScope(deptId, actor);
  if (actor?.role !== "DEPT_ADMIN") return;
  if (!actor.id) throw new AppError("Unauthorized", 401);
  const current = await tx.user.findUnique({ where: { id: actor.id }, select: { role: true, departmentId: true } });
  if (!current || current.role !== "DEPT_ADMIN" || current.departmentId !== deptId) {
    throw new AppError("Quyền quản trị phòng ban đã thay đổi, vui lòng tải lại", 403);
  }
}

async function departmentWrite<T>(fn: (tx: Prisma.TransactionClient) => Promise<T>) {
  for (let attempt = 0; attempt < DEPARTMENT_WRITE_RETRIES; attempt += 1) {
    try {
      return await prisma.$transaction(fn, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2034") {
        if (attempt < DEPARTMENT_WRITE_RETRIES - 1) {
          await new Promise((resolve) => setTimeout(resolve, 10 * 2 ** attempt + Math.floor(Math.random() * 10)));
          continue;
        }
        throw new AppError("Phân công phòng ban bị thay đổi, vui lòng thử lại", 409);
      }
      throw e;
    }
  }
  throw new AppError("Phân công phòng ban bị thay đổi, vui lòng thử lại", 409);
}

async function getEmployeeDepartmentByEmail(email?: string | null) {
  const normalizedEmail = email?.trim();
  if (!normalizedEmail) return null;
  const rows = await prisma.assetEmployee.findMany({
    where: { businessEmail: { equals: normalizedEmail, mode: "insensitive" } },
    select: {
      id: true,
      department: true,
      orgStructureId: true,
      dateEmployment: true,
      dateQuit: true,
    },
  });
  const employee = rows.reduce<EmployeeDepartmentRow | null>((best, row) => preferEmployeeDepartment(best, row), null);
  return employeeDepartmentSummary(employee);
}

export async function listDepartments(
  actor?: { role: string; departmentId?: string | null },
  page = 1,
  limit = 50,
  search?: string,
) {
  const deptId = scopedDepartmentId(actor);
  const safePage  = Math.max(1, page);
  const safeLimit = Math.min(200, Math.max(1, limit));
  const skip = (safePage - 1) * safeLimit;

  const where: Prisma.DepartmentWhereInput = deptId ? { id: deptId } : {};
  if (search) where.displayName = { contains: search, mode: "insensitive" };

  const [total, depts] = await prisma.$transaction([
    prisma.department.count({ where }),
    prisma.department.findMany({
      where,
      include: {
        slaPolicy: true,
        _count: { select: { users: true, requests: true } },
      },
      orderBy: { displayName: "asc" },
      skip,
      take: safeLimit,
    }),
  ]);

  // Tính depth và hasChildDepts từ root cho mỗi phòng ban (admin UI dùng để hiện badge Khối/Phòng/Bộ phận)
  const orgIds = depts.map((d) => d.assetOrgId).filter(Boolean) as string[];
  let withDepth: (typeof depts[number] & { orgDepth: number | null; hasChildDepts: boolean })[];
  if (!orgIds.length) {
    withDepth = depts.map((d) => ({ ...d, orgDepth: null, hasChildDepts: false }));
  } else {
    const allOrgs = await prisma.assetOrg.findMany({ select: { id: true, parentId: true, dept: true } });
    const parentMap = new Map(allOrgs.map((o) => [o.id, o.parentId]));
    // set of org IDs that have at least one direct child with dept=true
    const hasChildDeptsSet = new Set<string>();
    for (const o of allOrgs) {
      if (o.dept && o.parentId) hasChildDeptsSet.add(o.parentId);
    }
    const depthCache = new Map<string, number>();
    function getDepth(id: string): number {
      if (depthCache.has(id)) return depthCache.get(id)!;
      const parentId = parentMap.get(id);
      const depth = parentId ? getDepth(parentId) + 1 : 0;
      depthCache.set(id, depth);
      return depth;
    }
    withDepth = depts.map((d) => ({
      ...d,
      orgDepth: (d as any).depthOverride ?? (d.assetOrgId ? getDepth(d.assetOrgId) : null),
      hasChildDepts: d.assetOrgId ? hasChildDeptsSet.has(d.assetOrgId) : false,
    }));
  }

  return {
    data: withDepth,
    total,
    page: safePage,
    limit: safeLimit,
    totalPages: Math.ceil(total / safeLimit),
  };
}

// Trả về assetOrgId của các phòng ở đúng độ sâu depth từ root (0=root)
// Dùng để filter picker chỉ hiện Phòng (L2), bỏ Khối (L1) và Bộ phận (L3+)
async function getOrgIdsAtDepth(targetDepth: number): Promise<Set<string>> {
  // Load ALL orgs (not just dept=true) so parent chain is intact for depth calculation
  const allOrgs = await prisma.assetOrg.findMany({
    select: { id: true, parentId: true, dept: true },
  });
  const parentMap = new Map(allOrgs.map((o) => [o.id, o.parentId]));
  const depthCache = new Map<string, number>();

  function getDepth(id: string): number {
    if (depthCache.has(id)) return depthCache.get(id)!;
    const parentId = parentMap.get(id);
    const depth = parentId ? getDepth(parentId) + 1 : 0;
    depthCache.set(id, depth);
    return depth;
  }

  const result = new Set<string>();
  for (const org of allOrgs) {
    if (org.dept && getDepth(org.id) === targetDepth) result.add(org.id);
  }
  return result;
}

export async function listDepartmentsForPicker() {
  // Load ALL orgs to compute depth + child relationships
  const allOrgs = await prisma.assetOrg.findMany({
    select: { id: true, parentId: true, dept: true, name: true },
  });
  const parentMap = new Map(allOrgs.map((o) => [o.id, o.parentId]));
  const depthCache = new Map<string, number>();

  function getDepth(id: string): number {
    if (depthCache.has(id)) return depthCache.get(id)!;
    const parentId = parentMap.get(id);
    const depth = parentId ? getDepth(parentId) + 1 : 0;
    depthCache.set(id, depth);
    return depth;
  }
  allOrgs.forEach((o) => getDepth(o.id));

  // Collect depth-2 and depth-3 dept org ids
  const depth2OrgIds = new Set<string>();
  const depth3OrgIds = new Set<string>();
  for (const org of allOrgs) {
    if (!org.dept) continue;
    const d = getDepth(org.id);
    if (d === 2) depth2OrgIds.add(org.id);
    else if (d === 3) depth3OrgIds.add(org.id);
  }

  // For each depth-2 org, check if it has any dept children at depth-3
  const childByParent = new Map<string, string[]>();
  for (const org of allOrgs) {
    if (org.parentId && depth3OrgIds.has(org.id)) {
      const arr = childByParent.get(org.parentId) ?? [];
      arr.push(org.id);
      childByParent.set(org.parentId, arr);
    }
  }
  const orgIdMap = new Map(allOrgs.map((o) => [o.id, o]));

  // Load all departments at depth-2 and depth-3, plus any with depthOverride=2
  const allPickerDepts = await prisma.department.findMany({
    where: {
      showInPicker: true,
      OR: [
        { assetOrgId: { in: [...depth2OrgIds, ...depth3OrgIds] } },
        { depthOverride: 2 },
      ],
    },
    select: { id: true, displayName: true, slug: true, assetOrgId: true, depthOverride: true },
    orderBy: { displayName: "asc" },
    take: 1000,
  });

  const deptByOrgId = new Map(allPickerDepts.map((d) => [d.assetOrgId!, d]));

  type PickerItem = { id: string; displayName: string; slug: string; groupId: string | null; groupName: string | null };
  const result: PickerItem[] = [];

  // depth-2 orgs:
  //   - Khối-con (name starts with "Khối") → show depth-3 children as grouped items
  //   - Phòng (name does NOT start with "Khối") → show itself as standalone picker item
  const khoiConRegex = /^Khối\b/i;
  for (const orgId of depth2OrgIds) {
    const childOrgIds = childByParent.get(orgId);
    const depth2Dept = deptByOrgId.get(orgId);
    const orgName = orgIdMap.get(orgId)?.name ?? "";
    const isKhoiCon = khoiConRegex.test(orgName.trim());

    if (isKhoiCon && childOrgIds && childOrgIds.length > 0) {
      // Khối-con → expose children grouped under khối name
      const groupName = orgName || (depth2Dept?.displayName ?? null);
      for (const childOrgId of childOrgIds) {
        const childDept = deptByOrgId.get(childOrgId);
        if (childDept) {
          result.push({ id: childDept.id, displayName: childDept.displayName, slug: childDept.slug, groupId: orgId, groupName });
        }
      }
    } else {
      // Phòng (or depth-2 without children) → expose as standalone
      if (depth2Dept) {
        result.push({ id: depth2Dept.id, displayName: depth2Dept.displayName, slug: depth2Dept.slug, groupId: null, groupName: null });
      }
    }
  }

  // Departments with depthOverride=2 not already in result (e.g. depth-3 promoted to Phòng)
  const resultIds = new Set(result.map((r) => r.id));
  for (const d of allPickerDepts) {
    if ((d as any).depthOverride === 2 && !resultIds.has(d.id)) {
      result.push({ id: d.id, displayName: d.displayName, slug: d.slug, groupId: null, groupName: null });
    }
  }

  // Sort: grouped items by groupName then displayName, standalone items by displayName
  result.sort((a, b) => {
    const aKey = a.groupName ? `0|${a.groupName}|${a.displayName}` : `1||${a.displayName}`;
    const bKey = b.groupName ? `0|${b.groupName}|${b.displayName}` : `1||${b.displayName}`;
    return aKey.localeCompare(bKey, "vi");
  });

  return result;
}


export async function listAllDepartments() {
  return prisma.department.findMany({
    select: { id: true, displayName: true, slug: true },
    orderBy: { displayName: "asc" },
  });
}

export type DeptTreeNode = {
  orgId: string;
  name: string;
  depth: number;
  dept: boolean;
  department: { id: string; displayName: string; slug: string; showInPicker: boolean } | null;
  children: DeptTreeNode[];
};

// Trả về cây org từ node cha gần nhất của department lên root, và toàn bộ con của department đó
export async function getDepartmentTree(deptId: string): Promise<DeptTreeNode | null> {
  const dept = await prisma.department.findUnique({
    where: { id: deptId },
    select: { id: true, displayName: true, slug: true, showInPicker: true, assetOrgId: true },
  });
  if (!dept || !dept.assetOrgId) return null;

  const allOrgs = await prisma.assetOrg.findMany({
    select: { id: true, name: true, parentId: true, dept: true },
  });
  const orgMap = new Map(allOrgs.map((o) => [o.id, o]));
  const parentMap = new Map(allOrgs.map((o) => [o.id, o.parentId]));

  // Compute depths
  const depthCache = new Map<string, number>();
  function getDepth(id: string): number {
    if (depthCache.has(id)) return depthCache.get(id)!;
    const parentId = parentMap.get(id);
    const depth = parentId ? getDepth(parentId) + 1 : 0;
    depthCache.set(id, depth);
    return depth;
  }
  allOrgs.forEach((o) => getDepth(o.id));

  // Collect all descendants of dept.assetOrgId (BFS)
  const descendantIds = new Set<string>();
  const queue = [dept.assetOrgId];
  while (queue.length) {
    const cur = queue.shift()!;
    for (const o of allOrgs) {
      if (o.parentId === cur) {
        descendantIds.add(o.id);
        queue.push(o.id);
      }
    }
  }

  // Collect ancestor chain from dept.assetOrgId up to root
  const ancestorIds: string[] = [];
  let cur: string | null | undefined = parentMap.get(dept.assetOrgId);
  while (cur) {
    ancestorIds.push(cur);
    cur = parentMap.get(cur);
  }

  // All relevant orgIds: ancestors + focused node + descendants
  const relevantIds = new Set([...ancestorIds, dept.assetOrgId, ...descendantIds]);

  // Load departments for relevant orgs
  const deptsByOrgId = new Map<string, { id: string; displayName: string; slug: string; showInPicker: boolean }>();
  const depts = await prisma.department.findMany({
    where: { assetOrgId: { in: [...relevantIds] } },
    select: { id: true, displayName: true, slug: true, showInPicker: true, assetOrgId: true },
  });
  for (const d of depts) {
    if (d.assetOrgId) deptsByOrgId.set(d.assetOrgId, d);
  }

  function buildNode(orgId: string): DeptTreeNode {
    const org = orgMap.get(orgId)!;
    const children = allOrgs
      .filter((o) => o.parentId === orgId && relevantIds.has(o.id))
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((o) => buildNode(o.id));
    return {
      orgId,
      name: org.name,
      depth: getDepth(orgId),
      dept: org.dept,
      department: deptsByOrgId.get(orgId) ?? null,
      children,
    };
  }

  // Find root of tree (topmost ancestor)
  const rootId = ancestorIds.length ? ancestorIds[ancestorIds.length - 1] : dept.assetOrgId;
  return buildNode(rootId);
}

export async function getCurrentUserDepartment(userId: string) {
  const user = await prisma.user.findUnique({
    where:  { id: userId },
    select: {
      email:      true,
      department: { select: { id: true, slug: true, displayName: true } },
      manager:    { select: { department: { select: { id: true, slug: true, displayName: true } } } },
    },
  });
  if (!user) throw new AppError("User not found", 404);
  const department = user.department ?? user.manager?.department ?? null;
  if (!department) return null;
  return {
    ...department,
    employeeDepartment: await getEmployeeDepartmentByEmail(user.email),
  };
}

export async function listDepartmentsWithStats(actor?: { role: string; departmentId?: string | null }) {
  const deptId = scopedDepartmentId(actor);
  const departments = await prisma.department.findMany({
    where: deptId ? { id: deptId } : undefined,
    orderBy: { slug: "asc" },
    take: 500,
  });
  if (departments.length === 0) return [];

  const thirtyDaysAgo = getThirtyDaysAgo();
  const ids = departments.map((dept) => dept.id);
  const aggregates = await prisma.$queryRaw<DepartmentAggregateRow[]>(Prisma.sql`
    SELECT
      "departmentId" AS "departmentId",
      COUNT(*) FILTER (WHERE "status" = 'OPEN') AS "open",
      COUNT(*) FILTER (WHERE "status" = 'IN_PROGRESS') AS "inProgress",
      COUNT(*) FILTER (WHERE "status" IN ('RESOLVED', 'CLOSED')) AS "resolved",
      COALESCE(ROUND(
        SUM(
          CASE
            WHEN "status" = 'RESOLVED' AND "completedAt" IS NOT NULL AND "completedAt" >= ${thirtyDaysAgo}
            THEN GREATEST(0, EXTRACT(EPOCH FROM ("completedAt" - "createdAt")) * 1000 - "slaAccumulatedHoldMs")
            ELSE 0
          END
        ) / NULLIF(COUNT(*) FILTER (WHERE "status" = 'RESOLVED' AND "completedAt" IS NOT NULL AND "completedAt" >= ${thirtyDaysAgo}), 0) / 3600000
      ), 0) AS "avgResolutionH"
    FROM "Request"
    WHERE "departmentId" IN (${Prisma.join(ids)})
    GROUP BY "departmentId"
  `);
  const byDept = new Map(aggregates.map((row) => [row.departmentId, row]));

  return departments.map((dept) => {
    const stats = byDept.get(dept.id);
    return {
      id:          dept.id,
      slug:        dept.slug,
      displayName: dept.displayName,
      icon:        dept.icon,
      open:        Number(stats?.open ?? 0),
      inProgress:  Number(stats?.inProgress ?? 0),
      resolved:    Number(stats?.resolved ?? 0),
      avgResolutionH: Number(stats?.avgResolutionH ?? 0),
    };
  });
}

export async function getDepartmentStats(deptId: string, actor?: { role: string; departmentId?: string | null }) {
  assertDepartmentScope(deptId, actor);
  const thirtyDaysAgo = getThirtyDaysAgo();

  const rows = await prisma.$queryRaw<DepartmentAggregateRow[]>(Prisma.sql`
    SELECT
      ${deptId} AS "departmentId",
      COUNT(*) FILTER (WHERE "status" = 'OPEN') AS "open",
      COUNT(*) FILTER (WHERE "status" = 'IN_PROGRESS') AS "inProgress",
      COUNT(*) FILTER (WHERE "status" = 'RESOLVED') AS "resolved",
      COUNT(*) FILTER (WHERE ("slaBreached" = true OR ("status" IN ('PENDING_APPROVAL','OPEN','IN_PROGRESS') AND "slaDeadline" <= NOW())) AND "status" != 'CANCELLED') AS "slaBreached",
      COUNT(*) FILTER (WHERE "status" = 'RESOLVED' AND "completedAt" IS NOT NULL AND "completedAt" >= ${thirtyDaysAgo}) AS "resolvedLast30d",
      COALESCE(ROUND(
        SUM(
          CASE
            WHEN "status" = 'RESOLVED' AND "completedAt" IS NOT NULL AND "completedAt" >= ${thirtyDaysAgo}
            THEN GREATEST(0, EXTRACT(EPOCH FROM ("completedAt" - "createdAt")) * 1000 - "slaAccumulatedHoldMs")
            ELSE 0
          END
        ) / NULLIF(COUNT(*) FILTER (WHERE "status" = 'RESOLVED' AND "completedAt" IS NOT NULL AND "completedAt" >= ${thirtyDaysAgo}), 0) / 3600000
      ), 0) AS "avgResolutionH"
    FROM "Request"
    WHERE "departmentId" = ${deptId}
  `);
  const stats = rows[0];

  return {
    open:            Number(stats?.open ?? 0),
    inProgress:      Number(stats?.inProgress ?? 0),
    resolved:        Number(stats?.resolved ?? 0),
    slaBreached:     Number(stats?.slaBreached ?? 0),
    avgResolutionH:  Number(stats?.avgResolutionH ?? 0),
    resolvedLast30d: Number(stats?.resolvedLast30d ?? 0),
  };
}

export async function createDepartment(data: {
  slug: string;
  displayName: string;
  icon?: string;
  sla?: Record<string, number>;
  agentIds?: string[];
}) {
  try {
    return await prisma.$transaction(async (tx) => {
      const dept = await tx.department.create({
        data: {
          slug:        data.slug,
          displayName: data.displayName,
          icon:        data.icon ?? "building",
        },
      });

      if (data.sla) {
        await tx.slaPolicy.create({
          data: { departmentId: dept.id, ...data.sla },
        });
      }

      if (data.agentIds?.length) {
        const agents = await tx.user.findMany({
          where: { id: { in: data.agentIds } },
          select: { id: true, role: true },
        });
        const validAgentIds = agents.filter((u) => u.role === "AGENT" || u.role === "IT").map((u) => u.id);
        if (validAgentIds.length !== data.agentIds.length) {
          throw new AppError("Chỉ có thể gán AGENT/IT vào phòng ban", 400);
        }
        await tx.user.updateMany({
          where: { id: { in: validAgentIds } },
          data:  { departmentId: dept.id },
        });
      }

      return tx.department.findUnique({
        where:   { id: dept.id },
        include: { slaPolicy: true, _count: { select: { users: true, requests: true } } },
      });
    });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      const target = e.meta?.target;
      const fields = Array.isArray(target) ? target : typeof target === "string" ? [target] : [];
      if (fields.includes("slug")) throw new AppError("Department slug already exists", 409);
      throw new AppError("Department unique constraint conflict", 409);
    }
    throw e;
  }
}

export async function updateDepartment(id: string, data: {
  displayName?: string;
  icon?: string;
  showInPicker?: boolean;
  depthOverride?: number | null;
  sla?: Record<string, number>;
}) {
  const dept = await prisma.department.findUnique({ where: { id } });
  if (!dept) throw new AppError("Department not found", 404);

  return prisma.$transaction(async (tx) => {
    await tx.department.update({
      where: { id },
      data:  {
        ...(data.displayName    !== undefined && { displayName: data.displayName }),
        ...(data.icon           !== undefined && { icon: data.icon }),
        ...(data.showInPicker   !== undefined && { showInPicker: data.showInPicker }),
        ...(data.depthOverride  !== undefined && { depthOverride: data.depthOverride }),
      },
    });

    if (data.sla) {
      await tx.slaPolicy.upsert({
        where:  { departmentId: id },
        create: { departmentId: id, ...data.sla },
        update: data.sla,
      });
    }

    return tx.department.findUnique({
      where:   { id },
      include: { slaPolicy: true, _count: { select: { users: true, requests: true } } },
    });
  });
}

export async function assignAgentToDept(deptId: string, userId: string, actor?: { id?: string; role: string; departmentId?: string | null }) {
  return departmentWrite(async (tx) => {
    await assertDepartmentWriteScope(tx, deptId, actor);
    const [dept, user] = await Promise.all([
      tx.department.findUnique({ where: { id: deptId } }),
      tx.user.findUnique({ where: { id: userId }, select: { id: true, role: true, departmentId: true } }),
    ]);
    if (!dept) throw new AppError("Department not found", 404);
    if (!user) throw new AppError("User not found", 404);
    if (user.role !== "AGENT" && user.role !== "IT") {
      throw new AppError("Chỉ có thể gán AGENT/IT vào phòng ban", 400);
    }
    if (actor?.role === "DEPT_ADMIN" && user.departmentId && user.departmentId !== deptId) {
      throw new AppError("Bạn không thể kéo nhân sự từ phòng ban khác", 403);
    }
    const updated = await tx.user.updateMany({
      where: { id: userId, role: { in: ["AGENT", "IT"] }, departmentId: user.departmentId },
      data:  { departmentId: deptId },
    });
    if (updated.count !== 1) throw new AppError("Phân công phòng ban bị thay đổi, vui lòng thử lại", 409);
    return tx.user.findUnique({ where: { id: userId } });
  });
}

export async function removeAgentFromDept(deptId: string, userId: string, actor?: { id?: string; role: string; departmentId?: string | null }) {
  return departmentWrite(async (tx) => {
    await assertDepartmentWriteScope(tx, deptId, actor);
    const user = await tx.user.findUnique({ where: { id: userId }, select: { id: true, role: true, departmentId: true } });
    if (!user) throw new AppError("User not found", 404);
    if (user.role !== "AGENT" && user.role !== "IT") throw new AppError("Chỉ có thể gỡ AGENT/IT khỏi phòng ban", 400);
    if (user.departmentId !== deptId) throw new AppError("User không thuộc phòng ban này", 400);

    const activeRequests = await tx.request.count({
      where: { assigneeId: userId, status: { notIn: TERMINAL_REQUEST_STATUSES } },
    });
    if (activeRequests > 0) {
      throw new AppError("Không thể gỡ agent đang xử lý yêu cầu active; hãy reassign hoặc hoàn tất trước", 409);
    }

    const updated = await tx.user.updateMany({
      where: { id: userId, departmentId: deptId, role: { in: ["AGENT", "IT"] } },
      data:  { departmentId: null },
    });
    if (updated.count !== 1) throw new AppError("Phân công phòng ban bị thay đổi, vui lòng thử lại", 409);
    return tx.user.findUnique({ where: { id: userId } });
  });
}

// GET /api/departments/orgtree — AssetOrg children for Workspaces org-tree view
// parentId=undefined → returns root node's direct children (top-level phòng ban)
export async function listOrgTree(parentId?: string) {
  const TAKE_LIMIT = 200;
  // Find root if no parentId given
  let resolvedParentId = parentId;
  if (!resolvedParentId) {
    const root = await prisma.assetOrg.findFirst({ where: { parentId: null }, select: { id: true } });
    resolvedParentId = root?.id;
  }
  if (!resolvedParentId) return [];

  const children = await prisma.assetOrg.findMany({
    where: { parentId: resolvedParentId },
    select: { id: true, name: true, dept: true, parentId: true },
    orderBy: { name: "asc" },
    take: TAKE_LIMIT,
  });
  if (children.length === 0) return [];

  const childIds = children.map((org) => org.id);
  const [childCounts, employeeCounts] = await Promise.all([
    prisma.assetOrg.groupBy({
      by: ["parentId"],
      where: { parentId: { in: childIds } },
      _count: { _all: true },
    }),
    prisma.assetEmployee.groupBy({
      by: ["orgStructureId"],
      where: { orgStructureId: { in: childIds }, dateQuit: null },
      _count: { _all: true },
    }),
  ]);
  const childCountByParent = new Map(childCounts.map((row) => [row.parentId, row._count._all]));
  const employeeCountByOrg = new Map(employeeCounts.map((row) => [row.orgStructureId, row._count._all]));

  return children.map((org) => ({
    ...org,
    childCount:    childCountByParent.get(org.id) ?? 0,
    employeeCount: employeeCountByOrg.get(org.id) ?? 0,
  }));
}
