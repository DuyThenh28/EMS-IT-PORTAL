/**
 * Đồng bộ Workday → portal qua Power Automate (PA): cơ cấu tổ chức + nhân viên.
 *
 * Tách khỏi routes/assets.ts (29/09/2026) để DÙNG CHUNG cho hai nơi gọi:
 *   · nút "Nhân viên" / "Cơ cấu tổ chức" ở trang /assets/sync (ADMIN bấm tay)
 *   · job tự chạy hằng ngày (workers/pa-sync.worker.ts) — để NV mới onboard và NV
 *     vừa có ngày chính thức trên WD hiện ra mà không chờ ai bấm nút.
 * Logic giữ NGUYÊN như bản trong route: upsert theo id, idempotent, bỏ qua bản
 * ghi manualOverride.
 */
import { prisma } from "../lib/prisma";
import { AppError } from "../lib/app-error";

// ─── Helpers ─────────────────────────────────────────────────────────

function buildPaHeaders(): Record<string, string> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  const apiKey = process.env.SYNC_API_KEY?.trim();
  if (!apiKey) throw new Error("SYNC_API_KEY is not configured");
  if (/[\r\n]/.test(apiKey)) throw new Error("SYNC_API_KEY contains invalid characters");
  headers["x-api-key"] = apiKey;
  return headers;
}

async function fetchPaJson(url: string, headers: Record<string, string>): Promise<any> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 30_000);
  try {
    const res = await fetch(url, { method: "POST", headers, signal: controller.signal });
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      throw new Error(`PA returned ${res.status}: ${body.slice(0, 200)}`);
    }
    const text = await res.text();
    try { return JSON.parse(text); } catch {
      throw new Error(`PA returned non-JSON (${res.status}): ${text.slice(0, 200)}`);
    }
  } catch (err: any) {
    if (err?.name === "AbortError") throw new Error("PA request timeout after 30000ms");
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

async function findLockedIds(
  model: { findMany: (args: any) => Promise<{ id: string }[]> },
  ids: string[],
): Promise<Set<string>> {
  const CHUNK = 2000;
  const locked = new Set<string>();
  for (let i = 0; i < ids.length; i += CHUNK) {
    const rows = await model.findMany({
      where: { id: { in: ids.slice(i, i + CHUNK) }, manualOverride: true },
      select: { id: true },
    });
    rows.forEach(r => locked.add(r.id));
  }
  return locked;
}

function normalizeGender(raw: string | null | undefined): string | null {
  switch ((raw ?? "").toLowerCase().trim()) {
    case "m": case "male": case "nam": return "nam";
    case "f": case "female": case "nu": case "nữ": return "nu";
    default: return null;
  }
}

function parseDateSafe(val: string | null | undefined): Date | null {
  if (!val || !val.trim()) return null;
  const d = new Date(val);
  return isNaN(d.getTime()) ? null : d;
}

// ─── Sync ────────────────────────────────────────────────────────────────────

/** Lõi đồng bộ đơn vị — gọi qua syncOrgsFromPa để có dòng lịch sử. */
async function syncOrgsCore() {
  const oldUrl = process.env.SYNC_ORGS_OLD_URL;
  const newUrl = process.env.SYNC_ORGS_NEW_URL;
  if (!oldUrl || !newUrl) throw new AppError("SYNC_ORGS_OLD_URL or SYNC_ORGS_NEW_URL not configured", 503);

  const paHeaders = buildPaHeaders();
  const [oldData, newData] = await Promise.all([
    fetchPaJson(oldUrl, paHeaders),
    fetchPaJson(newUrl, paHeaders),
  ]);

  // Both endpoints return { success, count, data: [...] }
  const toArray = (d: any): any[] => Array.isArray(d) ? d : Array.isArray(d?.data) ? d.data : Array.isArray(d?.orgs) ? d.orgs : [];
  const costMap: Record<string, string> = {};
  const addressMap: Record<string, string> = {};
  const buMap: Record<string, string> = {};
  for (const o of toArray(oldData)) {
    if (o.ID != null) {
      costMap[String(o.ID)] = o.CostCenterCodes ?? o.CostCenters ?? "";
      if (o.Address) addressMap[String(o.ID)] = o.Address;
      if (o.BusinessUnit) buMap[String(o.ID)] = o.BusinessUnit;
    }
  }

  // Dedupe by ID — keep last occurrence (PA may send duplicates)
  const rawOrgs = toArray(newData);
  const orgMap = new Map<string, any>();
  let ignoredOrgs = 0;
  for (const o of rawOrgs) {
    if (o.ID != null) orgMap.set(String(o.ID), o);
    else ignoredOrgs++;
  }
  const orgs = [...orgMap.values()];

  const orgIds = orgs.map(o => String(o.ID));
  const lockedOrgIds = await findLockedIds(prisma.assetOrg, orgIds);

  let synced = 0;
  let skipped = 0;
  const errors: string[] = [];

  for (const o of orgs) {
    const id = String(o.ID);
    if (lockedOrgIds.has(id)) { skipped++; continue; }

    const type = o.OrgStructureType as string | null;
    const name = (o.OrgStructureName ?? "") as string;
    const isDept = type === "OrgStructureType1"
      ? true
      : type === "OrgStructureType2"
      ? false
      : !/công trường|công trình/i.test(name);

    const orgFields = {
      name,
      parentId:       o.ParentID != null ? String(o.ParentID) : null,
      businessUnit:   o.BusinessUnit ?? buMap[id] ?? null,
      address:        o.Address ?? addressMap[id] ?? null,
      dept:           isDept,
      costCenterCode: costMap[id] ?? null,
      dateStart:      parseDateSafe(o.DateStart),
      dateEnd:        parseDateSafe(o.DateEnd),
    };

    try {
      await prisma.assetOrg.upsert({
        where:  { id },
        create: { id, ...orgFields },
        update: orgFields,
      });
      synced++;
    } catch (e: any) {
      errors.push(`org ${id}: ${e?.message ?? e}`);
    }
  }

  // ── Populate Department table from ALL dept=true AssetOrgs ──────────────────
  // Pass 1: upsert all dept orgs (no parentId yet — avoids FK ordering issues)
  const allSyncedOrgs = await prisma.assetOrg.findMany({ where: { dept: true }, select: { id: true, name: true, parentId: true } });
  const deptOrgIdSet = new Set(allSyncedOrgs.map(o => o.id));

  let deptsUpserted = 0;
  for (const org of allSyncedOrgs) {
    await prisma.department.upsert({
      where:  { assetOrgId: org.id },
      update: { displayName: org.name, slug: org.id },
      create: { slug: org.id, displayName: org.name, assetOrgId: org.id },
    });
    deptsUpserted++;
  }

  // Pass 2: wire parentId — look up Department.id for each org's parent
  const allDepts = await prisma.department.findMany({ where: { assetOrgId: { not: null } }, select: { id: true, assetOrgId: true } });
  const orgToDeptId = new Map(allDepts.map(d => [d.assetOrgId!, d.id]));

  for (const org of allSyncedOrgs) {
    if (!org.parentId) continue;
    // Walk up until we find a parent that also has a Department row
    let cur: string | null = org.parentId;
    let parentDeptId: string | null = null;
    while (cur) {
      const candidate = orgToDeptId.get(cur);
      if (candidate) { parentDeptId = candidate; break; }
      const parentOrg = allSyncedOrgs.find(o => o.id === cur);
      cur = parentOrg?.parentId ?? null;
    }
    const deptId = orgToDeptId.get(org.id);
    if (deptId) {
      await prisma.department.update({ where: { id: deptId }, data: { parentId: parentDeptId } });
    }
  }

  const duplicateOrgs = rawOrgs.length - ignoredOrgs - orgs.length;
  return { synced, skipped, failed: errors.length, ignored: ignoredOrgs, duplicates: duplicateOrgs, totalReceived: rawOrgs.length, errors, deptsUpserted };
}

/** Lõi đồng bộ nhân viên — gọi qua syncEmployeesFromPa để có dòng lịch sử. */
async function syncEmployeesCore() {
  const url = process.env.SYNC_EMPLOYEES_URL;
  if (!url) throw new AppError("SYNC_EMPLOYEES_URL not configured", 503);

  const data = await fetchPaJson(url, buildPaHeaders());
  // PA returns { success, count, data: [...] }
  // Dedupe by ID — keep last occurrence (PA may send duplicates)
  const rawEmployees: any[] = Array.isArray(data) ? data : Array.isArray(data?.data) ? data.data : Array.isArray(data?.employees) ? data.employees : [];
  const empMap = new Map<string, any>();
  let ignoredEmps = 0;
  for (const e of rawEmployees) {
    if (e.ID != null) empMap.set(String(e.ID), e);
    else ignoredEmps++;
  }
  const employees = [...empMap.values()];

  const incomingIds = employees.map(e => String(e.ID));
  const lockedIds = await findLockedIds(prisma.assetEmployee, incomingIds);

  let synced = 0;
  let skipped = 0;
  const errors: string[] = [];

  for (const e of employees) {
    const id = String(e.ID);
    if (lockedIds.has(id)) { skipped++; continue; }

    const fields = {
      code:               e.Code != null           ? String(e.Code)              : null,
      name:               e.EmployeeName           ?? e.FullName                 ?? "",
      department:         e.OrgStructureName                                     ?? null,
      orgStructureId:     e.OrgStructureID != null ? String(e.OrgStructureID)    : null,
      // PA has a persistent typo "JobTileName"; also accept canonical spellings as fallback
      jobTitle:           e.JobTileName            ?? e.JobTitleName ?? e.JobTitle ?? null,
      employeeLevel:      e.EmployeeLevelName                                    ?? null,
      gender:             normalizeGender(e.Gender),
      dob:                parseDateSafe(e.DOB),
      businessEmail:      e.BusinessEmail                                        ?? null,
      mobilePhone:        e.MobilePhone                                          ?? null,
      idNumber:           e.IDNumber                                             ?? null,
      directSupervisorId: e.DirectSupervisorID != null ? String(e.DirectSupervisorID) : null,
      seniorManagerId:    e.SeniorManagerID    != null ? String(e.SeniorManagerID)    : null,
      orgManagerId:       e.OrgManagerID       != null ? String(e.OrgManagerID)       : null,
      dateEmployment:     parseDateSafe(e.DateEmployment),
      officialDate:       parseDateSafe(e.OfficialDate),
      dateQuit:           parseDateSafe(e.DateQuit),
      businessUnit:       /^\d+$/.test(String(e.ID)) ? "UNC" : "CTD",
    };

    try {
      await prisma.assetEmployee.upsert({
        where:  { id },
        create: { id, ...fields },
        update: fields,
      });
      synced++;
    } catch (err: any) {
      errors.push(`emp ${id}: ${err?.message ?? err}`);
    }
  }

  const duplicateEmps = rawEmployees.length - ignoredEmps - employees.length;
  return { synced, skipped, failed: errors.length, ignored: ignoredEmps, duplicates: duplicateEmps, totalReceived: rawEmployees.length, errors };
}

// ─── Lịch sử đồng bộ (uniform_sync_runs) ─────────────────────────────────────

export interface SyncTrigger {
  trigger: "SCHEDULE" | "MANUAL";
  actorId?: string | null;
}

interface SyncResult {
  synced: number;
  skipped: number;
  failed: number;
  totalReceived: number;
  errors: string[];
}

/**
 * Ghi một dòng lịch sử cho mỗi lần đồng bộ — bấm tay hay job 05:00 — để HC/IT xem
 * được trên màn hình "Nhật ký" lần gần nhất chạy lúc nào, được bao nhiêu, lỗi gì.
 * Trước đây kết quả chỉ nằm trong log máy chủ.
 */
async function withSyncRun<T extends SyncResult>(kind: "ORGS" | "EMPLOYEES", by: SyncTrigger, run: () => Promise<T>): Promise<T> {
  const record = await prisma.uniformSyncRun
    .create({ data: { kind, trigger: by.trigger, actorId: by.actorId ?? null } })
    .catch(() => null);
  try {
    const result = await run();
    if (record) {
      await prisma.uniformSyncRun
        .update({
          where: { id: record.id },
          data: {
            finishedAt: new Date(),
            ok: true,
            totalReceived: result.totalReceived,
            synced: result.synced,
            skipped: result.skipped,
            failed: result.failed,
            errors: result.errors.length ? result.errors.slice(0, 20) : undefined,
          },
        })
        .catch(() => undefined);
    }
    return result;
  } catch (err) {
    if (record) {
      await prisma.uniformSyncRun
        .update({
          where: { id: record.id },
          data: { finishedAt: new Date(), ok: false, error: (err instanceof Error ? err.message : String(err)).slice(0, 1000) },
        })
        .catch(() => undefined);
    }
    throw err;
  }
}

/** Kéo cơ cấu tổ chức từ PA → asset_orgs, rồi dựng lại bảng Department. */
export function syncOrgsFromPa(by: SyncTrigger = { trigger: "MANUAL" }) {
  return withSyncRun("ORGS", by, syncOrgsCore);
}

/** Kéo nhân viên từ PA → asset_employees. */
export function syncEmployeesFromPa(by: SyncTrigger = { trigger: "MANUAL" }) {
  return withSyncRun("EMPLOYEES", by, syncEmployeesCore);
}
