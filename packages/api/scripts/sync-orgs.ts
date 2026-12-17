// One-shot: sync orgs from PA then populate Department.parentId
// Run: npx ts-node -r dotenv/config scripts/sync-orgs.ts

import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

function parseDateSafe(v: unknown): Date | null {
  if (!v || typeof v !== "string") return null;
  const d = new Date(v);
  return isNaN(d.getTime()) ? null : d;
}

async function fetchJson(url: string): Promise<unknown> {
  const apiKey = process.env.SYNC_API_KEY?.trim();
  if (!apiKey) throw new Error("SYNC_API_KEY not set");
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json", "x-api-key": apiKey } });
  if (!res.ok) throw new Error(`HTTP ${res.status} from ${url}`);
  return res.json();
}

async function main() {
  const oldUrl = process.env.SYNC_ORGS_OLD_URL;
  const newUrl = process.env.SYNC_ORGS_NEW_URL;
  if (!oldUrl || !newUrl) throw new Error("SYNC_ORGS_OLD_URL or SYNC_ORGS_NEW_URL not set");

  console.log("Fetching from PA...");
  const [oldData, newData] = await Promise.all([fetchJson(oldUrl), fetchJson(newUrl)]);

  const toArray = (d: unknown): unknown[] => {
    if (Array.isArray(d)) return d;
    const obj = d as Record<string, unknown>;
    if (Array.isArray(obj?.data)) return obj.data as unknown[];
    if (Array.isArray(obj?.orgs)) return obj.orgs as unknown[];
    return [];
  };

  const costMap: Record<string, string> = {};
  const addressMap: Record<string, string> = {};
  const buMap: Record<string, string> = {};
  for (const o of toArray(oldData) as Record<string, unknown>[]) {
    if (o.ID != null) {
      const id = String(o.ID);
      costMap[id] = (o.CostCenterCodes ?? o.CostCenters ?? "") as string;
      if (o.Address) addressMap[id] = o.Address as string;
      if (o.BusinessUnit) buMap[id] = o.BusinessUnit as string;
    }
  }

  const rawOrgs = toArray(newData) as Record<string, unknown>[];
  const orgMap = new Map<string, Record<string, unknown>>();
  for (const o of rawOrgs) {
    if (o.ID != null) orgMap.set(String(o.ID), o);
  }
  const orgs = [...orgMap.values()];
  console.log(`Got ${orgs.length} orgs`);

  let synced = 0, errors = 0;
  for (const o of orgs) {
    const id = String(o.ID);
    const name = (o.OrgStructureName ?? "") as string;
    const type = o.OrgStructureType as string | null;
    const isDept = type === "OrgStructureType1" ? true : type === "OrgStructureType2" ? false : !/công trường|công trình/i.test(name);
    const orgFields = {
      name,
      parentId:       o.ParentID != null ? String(o.ParentID) : null,
      businessUnit:   (o.BusinessUnit ?? buMap[id] ?? null) as string | null,
      address:        (o.Address ?? addressMap[id] ?? null) as string | null,
      dept:           isDept,
      costCenterCode: costMap[id] ?? null,
      dateStart:      parseDateSafe(o.DateStart as string),
      dateEnd:        parseDateSafe(o.DateEnd as string),
    };
    try {
      await prisma.assetOrg.upsert({ where: { id }, create: { id, ...orgFields }, update: orgFields });
      synced++;
    } catch (e: unknown) {
      console.error(`org ${id}: ${(e as Error).message}`);
      errors++;
    }
  }
  console.log(`AssetOrg: synced=${synced} errors=${errors}`);

  // Pass 1: upsert all dept=true orgs into Department
  const allDeptOrgs = await prisma.assetOrg.findMany({ where: { dept: true }, select: { id: true, name: true, parentId: true } });
  let deptsUpserted = 0;
  for (const org of allDeptOrgs) {
    await prisma.department.upsert({
      where:  { assetOrgId: org.id },
      update: { displayName: org.name, slug: org.id },
      create: { slug: org.id, displayName: org.name, assetOrgId: org.id },
    });
    deptsUpserted++;
  }
  console.log(`Departments upserted: ${deptsUpserted}`);

  // Pass 2: wire Department.parentId
  const allDepts = await prisma.department.findMany({ where: { assetOrgId: { not: null } }, select: { id: true, assetOrgId: true } });
  const orgToDeptId = new Map(allDepts.map(d => [d.assetOrgId!, d.id]));
  const orgParentMap = new Map(allDeptOrgs.map(o => [o.id, o.parentId]));

  let parentWired = 0;
  for (const org of allDeptOrgs) {
    let cur: string | null | undefined = org.parentId;
    let parentDeptId: string | null = null;
    while (cur) {
      const candidate = orgToDeptId.get(cur);
      if (candidate) { parentDeptId = candidate; break; }
      cur = orgParentMap.get(cur);
    }
    const deptId = orgToDeptId.get(org.id);
    if (deptId) {
      await prisma.department.update({ where: { id: deptId }, data: { parentId: parentDeptId } });
      parentWired++;
    }
  }
  console.log(`parentId wired: ${parentWired}`);

  // Verify
  const withParent = await prisma.department.count({ where: { parentId: { not: null } } });
  const total = await prisma.department.count();
  console.log(`\nResult: ${total} departments, ${withParent} with parentId`);
}

main()
  .catch(e => { console.error(e); process.exit(1); })
  .finally(() => prisma.$disconnect());
