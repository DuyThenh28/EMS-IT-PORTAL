import { prisma } from "./prisma";

type AssetOrgDepartmentClient = {
  assetOrg: {
    findUnique: typeof prisma.assetOrg.findUnique;
    findMany:   typeof prisma.assetOrg.findMany;
  };
  department: {
    upsert:    typeof prisma.department.upsert;
    findFirst: typeof prisma.department.findFirst;
  };
  user: {
    findUnique: typeof prisma.user.findUnique;
  };
};

type AssetOrgNode = { id: string; parentId: string | null; dept: boolean };

export async function getNearestDeptOrgId(
  orgStructureId: string | null | undefined,
  client: AssetOrgDepartmentClient = prisma,
) {
  if (!orgStructureId) return null;
  const visited = new Set<string>();
  let currentId: string | null = orgStructureId;

  while (currentId && !visited.has(currentId)) {
    visited.add(currentId);
    const org: AssetOrgNode | null = await client.assetOrg.findUnique({
      where: { id: currentId },
      select: { id: true, parentId: true, dept: true },
    });
    if (!org) break;
    if (org.dept) return org.id;
    currentId = org.parentId;
  }

  return null;
}

// Walk from a user's assetOrg up to depth-2 (Phòng) and return the Department.id.
// depth 0 = Công ty, 1 = Khối, 2 = Phòng, 3+ = Bộ phận.
// Returns null if the user has no department or no depth-2 ancestor.
export async function resolvePhongDeptId(
  userId: string | null | undefined,
  client: AssetOrgDepartmentClient = prisma,
): Promise<string | null> {
  if (!userId) return null;

  const user = await client.user.findUnique({
    where:  { id: userId },
    select: { department: { select: { id: true, assetOrgId: true } } },
  });
  const assetOrgId = user?.department?.assetOrgId;
  if (!assetOrgId) return user?.department?.id ?? null;

  // Load full org tree to compute depths in one round-trip
  const allOrgs = await client.assetOrg.findMany({ select: { id: true, parentId: true } });
  const parentMap = new Map(allOrgs.map((o) => [o.id, o.parentId]));

  const depthCache = new Map<string, number>();
  function getDepth(id: string): number {
    if (depthCache.has(id)) return depthCache.get(id)!;
    const p = parentMap.get(id);
    const d = p ? getDepth(p) + 1 : 0;
    depthCache.set(id, d);
    return d;
  }

  // Walk from user's org upward until we hit depth 2
  const visited = new Set<string>();
  let cur: string | null = assetOrgId;
  while (cur && !visited.has(cur)) {
    visited.add(cur);
    if (getDepth(cur) === 2) {
      // Found the Phòng node — look up or create the Department row
      const dept = await client.department.findFirst({
        where:  { assetOrgId: cur },
        select: { id: true },
      });
      return dept?.id ?? null;
    }
    cur = parentMap.get(cur) ?? null;
  }

  return null;
}

export async function orgIdToDeptId(
  orgStructureId: string | null | undefined,
  client: AssetOrgDepartmentClient = prisma,
) {
  const deptOrgId = await getNearestDeptOrgId(orgStructureId, client);
  if (!deptOrgId) return null;

  const org = await client.assetOrg.findUnique({
    where: { id: deptOrgId },
    select: { id: true, name: true },
  });
  if (!org) return null;

  const dept = await client.department.upsert({
    where:  { assetOrgId: org.id },
    update: { displayName: org.name, slug: org.id },
    create: { slug: org.id, displayName: org.name, assetOrgId: org.id },
    select: { id: true },
  });

  return dept.id;
}
