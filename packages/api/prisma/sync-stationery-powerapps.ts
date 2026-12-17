/**
 * Đồng bộ dữ liệu PowerApps (SharePoint CSV) → module Stationery Management.
 *
 * Chạy:  npm run db:sync-stationery -- --dry-run
 *        npm run db:sync-stationery -- --phases=items,config,admins,requests --source="<thư mục CSV>"
 *
 * Nguyên tắc:
 *  - Idempotent: kho theo `code`, đơn theo `legacySpId`, bước duyệt theo (đơn, vòng, bước), config theo `key`, Hành chính theo `email`.
 *  - Không ghi đè tồn kho khi món đã có giao dịch ngoài phiếu "Tồn đầu kỳ"; tồn kho lỗi nguồn (thập phân/âm) → giữ nguyên + báo cáo.
 *  - Không tạo phiếu xuất kho cho đơn cũ (tồn kho PowerApps đã là số chốt).
 *  - Báo cáo ghi vào packages/api/storage (gitignore), chỉ chứa ID nguồn + lý do, không chứa email/tên.
 */
import "dotenv/config";
import { Prisma, PrismaClient } from "@prisma/client";
import fs from "fs";
import path from "path";
import {
  OPENING_STOCK_NOTE,
  cleanText,
  inspectStock,
  mapApproverType,
  mapArea,
  mapCsvRowToItem,
  mapItemStatus,
  mapRequestStatus,
  mapRequestType,
  mapStepStatus,
  normalizeCategory,
  normalizeUnit,
  parseStationeryCsv,
  parseVnDateTime,
  parseVnPrice,
} from "../src/lib/stationery-csv";

type Row = Record<string, string>;
export type SyncPhase = "items" | "config" | "admins" | "requests";
export const ALL_PHASES: SyncPhase[] = ["items", "config", "admins", "requests"];

export interface SyncOptions {
  dryRun?: boolean;
  phases?: SyncPhase[];
  sourceDir?: string;
  writeReport?: boolean;
  /** Ghi đè đơn giá/trạng thái/isAvailable/hidden/itemType của món đã có (mặc định: không). */
  overwriteAdminFields?: boolean;
}

const FILES = {
  warehouse: "SM_Warehouse_New.csv",
  requests: "SM_List_Request.csv",
  requestItems: "SM_Request_Item.csv",
  steps: "SM_Approval_Data.csv",
  config: "SM_Core_Data_Config.csv",
  admins: "SM_Administrative_Offices.csv",
} as const;

const PHASE_FILES: Record<SyncPhase, (keyof typeof FILES)[]> = {
  items: ["warehouse"],
  config: ["config"],
  admins: ["admins"],
  requests: ["requests", "requestItems", "steps"],
};

const TRUE_WORDS = new Set(["true", "1", "yes", "có", "x"]);

/* ───────────────────────── Helpers ───────────────────────── */

/**
 * Danh sách thư mục nguồn (ưu tiên theo thứ tự). Mỗi file CSV được tìm trong thư mục đầu tiên có nó,
 * nên SM_Warehouse_New.csv chỉ cần 1 bản ở docs/ (bản đang được git theo dõi).
 */
export function resolveSourceDir(phases: SyncPhase[], explicit?: string): string[] {
  const needed = [...new Set(phases.flatMap((p) => PHASE_FILES[p]))].map((k) => FILES[k]);
  const candidates = [
    ...(explicit ? [path.resolve(explicit)] : []),
    path.resolve(process.cwd(), "Stationery Management/Docs"),
    path.resolve(process.cwd(), "../../Stationery Management/Docs"),
    path.resolve(__dirname, "../../../Stationery Management/Docs"),
    path.resolve(process.cwd(), "docs"),
    path.resolve(process.cwd(), "../../docs"),
    path.resolve(__dirname, "../../../docs"),
  ];
  const dirs = [...new Set(candidates)].filter((d) => fs.existsSync(d));
  const missing = needed.filter((f) => !dirs.some((d) => fs.existsSync(path.join(d, f))));
  if (missing.length) throw new Error(`Không tìm thấy file CSV: ${missing.join(", ")}`);
  return dirs;
}

const load = (dirs: string[], file: string): Row[] => {
  const dir = dirs.find((d) => fs.existsSync(path.join(d, file)));
  if (!dir) throw new Error(`Không tìm thấy file CSV: ${file}`);
  return parseStationeryCsv(fs.readFileSync(path.join(dir, file), "utf-8"));
};

function toInt(raw: unknown): number | null {
  const s = cleanText(raw).replace(/\./g, "");
  return /^\d+$/.test(s) ? parseInt(s, 10) : null;
}

const lower = (raw: unknown) => cleanText(raw).toLowerCase();
const orNull = (raw: unknown) => cleanText(raw) || null;

class SyncReport {
  counts: Record<string, number> = {};
  skips: { phase: string; ref: string; reason: string }[] = [];
  warnings: { phase: string; ref: string; reason: string }[] = [];
  inc(key: string, n = 1) {
    this.counts[key] = (this.counts[key] || 0) + n;
  }
  skip(phase: string, ref: string, reason: string) {
    this.skips.push({ phase, ref, reason });
    this.inc(`${phase}.skip.${reason}`);
  }
  warn(phase: string, ref: string, reason: string) {
    this.warnings.push({ phase, ref, reason });
    this.inc(`${phase}.warn.${reason}`);
  }
}

type Tx = Prisma.TransactionClient;

/* ───────────────────────── Phase: kho ───────────────────────── */

async function syncOpeningTx(tx: Tx, itemId: string, code: string, name: string, value: number | null) {
  const qty = value ?? 0;
  const opening = await tx.stationeryTransaction.findFirst({
    where: { itemId, type: "IN", reason: OPENING_STOCK_NOTE },
    orderBy: { createdAt: "asc" },
  });
  if (opening) {
    await tx.stationeryTransaction.update({
      where: { id: opening.id },
      data: { quantity: qty, balanceAfter: qty, itemCode: code, itemName: name },
    });
  } else if (qty > 0) {
    await tx.stationeryTransaction.create({
      data: {
        itemId,
        itemCode: code,
        itemName: name,
        type: "IN",
        quantity: qty,
        balanceAfter: qty,
        reason: OPENING_STOCK_NOTE,
        actorId: null,
        actorName: "Hệ thống",
      },
    });
  }
}

async function syncItems(
  prisma: PrismaClient,
  dir: string[],
  dryRun: boolean,
  report: SyncReport,
  overwriteAdminFields = false
) {
  const rows = load(dir, FILES.warehouse);
  report.inc("items.rows", rows.length);

  const existing = await prisma.stationeryItem.findMany({ select: { id: true, code: true, totalAvailable: true } });
  const byCode = new Map(existing.filter((e) => e.code).map((e) => [e.code as string, e]));

  // Món đã có biến động ngoài phiếu "Tồn đầu kỳ" → không ghi đè tồn kho.
  const moved = await prisma.stationeryTransaction.groupBy({
    by: ["itemId"],
    where: {
      itemId: { not: null },
      OR: [{ type: { not: "IN" } }, { reason: { not: OPENING_STOCK_NOTE } }, { reason: null }],
    },
    _count: { _all: true },
  });
  const movedSet = new Set(moved.map((m) => m.itemId as string));
  const seen = new Set<string>();

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const ref = cleanText(row.ID) || `row ${i + 2}`;
    const mapped = mapCsvRowToItem(row);
    if (!mapped) {
      report.skip("items", ref, "no_name");
      continue;
    }
    if (!mapped.code) {
      report.skip("items", ref, "no_code");
      continue;
    }
    if (seen.has(mapped.code)) {
      report.skip("items", ref, "duplicate_code");
      continue;
    }
    seen.add(mapped.code);

    const stock = inspectStock(row.TotalAvailable);
    if (stock.error) report.warn("items", ref, `stock_${stock.error}_kept`);

    const { code, totalAvailable: _ignored, ...rest } = mapped;
    const ex = byCode.get(code);

    if (ex) {
      // Mặc định KHÔNG ghi đè trường admin quản lý trên EMS (giống chức năng import của service).
      // Chỉ ghi đè khi chạy với --overwrite-admin-fields.
      const { unitPrice: _p, status: _s, isAvailable: _a, hidden: _h, itemType: _t, ...descriptive } = rest;
      const data: Prisma.StationeryItemUncheckedUpdateInput = overwriteAdminFields ? { ...rest } : { ...descriptive };
      let setStock = false;
      if (!stock.error && stock.value !== ex.totalAvailable) {
        if (movedSet.has(ex.id)) report.warn("items", ref, "stock_diverged_kept");
        else {
          data.totalAvailable = stock.value;
          setStock = true;
        }
      }
      if (!dryRun) {
        await prisma.$transaction(async (tx) => {
          await tx.stationeryItem.update({ where: { id: ex.id }, data });
          if (setStock) await syncOpeningTx(tx, ex.id, code, rest.name, stock.value);
        });
      }
      report.inc(dryRun ? "items.would_update" : "items.updated");
      if (setStock) report.inc("items.stock_reset");
    } else {
      const value = stock.error ? null : stock.value;
      if (!dryRun) {
        await prisma.$transaction(async (tx) => {
          const item = await tx.stationeryItem.create({ data: { ...rest, code, totalAvailable: value } });
          await syncOpeningTx(tx, item.id, code, item.name, value);
        });
      }
      report.inc(dryRun ? "items.would_create" : "items.created");
    }
  }
}

/* ───────────────────────── Phase: config / Hành chính ───────────────────────── */

async function syncConfig(prisma: PrismaClient, dir: string[], dryRun: boolean, report: SyncReport) {
  const rows = load(dir, FILES.config);
  for (const r of rows) {
    const key = cleanText(r.Key);
    if (!key) {
      report.skip("config", cleanText(r.Title) || "?", "no_key");
      continue;
    }
    const data = { value: cleanText(r.Value), label: orNull(r.Title) };
    if (!dryRun) await prisma.stationeryConfig.upsert({ where: { key }, create: { key, ...data }, update: data });
    report.inc(dryRun ? "config.would_upsert" : "config.upserted");
  }
}

async function syncAdmins(
  prisma: PrismaClient,
  dir: string[],
  dryRun: boolean,
  report: SyncReport,
  uid: (email: unknown) => string | null
) {
  const rows = load(dir, FILES.admins);
  for (const r of rows) {
    const email = lower(r.BusinessEmail);
    const ref = cleanText(r.ID) || "?";
    if (!email) {
      report.skip("admins", ref, "no_email");
      continue;
    }
    const userId = uid(email);
    if (!userId) report.warn("admins", ref, "user_unmatched");
    const data = { title: cleanText(r.Title) || "Hành Chính", userId, employeeCode: orNull(r.Employee_ID) };
    if (!dryRun) await prisma.stationeryAdminOffice.upsert({ where: { email }, create: { email, ...data }, update: data });
    report.inc(dryRun ? "admins.would_upsert" : "admins.upserted");
  }
}

/* ───────────────────────── Phase: đơn + dòng hàng + bước duyệt ───────────────────────── */

async function syncRequests(
  prisma: PrismaClient,
  dir: string[],
  dryRun: boolean,
  report: SyncReport,
  uid: (email: unknown) => string | null
) {
  const reqs = load(dir, FILES.requests);
  const itemRows = load(dir, FILES.requestItems);
  const stepRows = load(dir, FILES.steps);
  report.inc("requests.rows", reqs.length);
  report.inc("requestItems.rows", itemRows.length);
  report.inc("steps.rows", stepRows.length);

  const reqIds = new Set(reqs.map((r) => cleanText(r.ID)).filter(Boolean));

  // Kho hiện tại (sau phase items) → itemId + danh mục chuẩn.
  const dbItems = await prisma.stationeryItem.findMany({ select: { id: true, code: true, category: true } });
  const itemByCode = new Map(dbItems.filter((i) => i.code).map((i) => [i.code as string, i]));

  const itemsByReq = new Map<string, Row[]>();
  itemRows.forEach((r, i) => {
    const rid = cleanText(r.Request_ID);
    if (!reqIds.has(rid)) {
      report.skip("requestItems", `row ${i + 2}`, "orphan_request");
      return;
    }
    if (!itemsByReq.has(rid)) itemsByReq.set(rid, []);
    itemsByReq.get(rid)!.push(r);
  });

  // Bước duyệt: trùng (đơn, bước) → giữ dòng cuối.
  const stepsByReq = new Map<string, Map<number, Row>>();
  stepRows.forEach((r, i) => {
    const rid = cleanText(r.Request_ID);
    const stepNo = toInt(r.Step_ID);
    if (!reqIds.has(rid)) {
      report.skip("steps", `row ${i + 2}`, "orphan_request");
      return;
    }
    if (stepNo == null || stepNo < 1) {
      report.skip("steps", `row ${i + 2}`, "invalid_step_id");
      return;
    }
    if (!stepsByReq.has(rid)) stepsByReq.set(rid, new Map());
    const m = stepsByReq.get(rid)!;
    if (m.has(stepNo)) report.warn("steps", `${rid}#${stepNo}`, "duplicate_last_wins");
    m.set(stepNo, r);
  });

  const existingReqs = await prisma.stationeryRequest.findMany({
    select: { id: true, requestCode: true, legacySpId: true },
  });
  const codeOwner = new Map<string, string | null>(existingReqs.map((r) => [r.requestCode, r.legacySpId]));
  const legacyInDb = new Set(existingReqs.filter((r) => r.legacySpId).map((r) => r.legacySpId as string));
  const seenLegacy = new Set<string>();

  for (let i = 0; i < reqs.length; i++) {
    const r = reqs[i];
    const legacy = cleanText(r.ID);
    if (!legacy) {
      report.skip("requests", `row ${i + 2}`, "no_id");
      continue;
    }
    if (seenLegacy.has(legacy)) {
      report.skip("requests", legacy, "duplicate_id");
      continue;
    }
    seenLegacy.add(legacy);

    const st = mapRequestStatus(r.Request_Status);
    if (!st.known || !st.value) {
      report.skip("requests", legacy, "unknown_status");
      continue;
    }
    const status = st.value;

    let requestCode = cleanText(r.Custom_ID) || `VPP-SP-${legacy}`;
    const owner = codeOwner.get(requestCode);
    if (owner !== undefined && owner !== legacy) {
      requestCode = `${requestCode}-SP${legacy}`;
      report.warn("requests", legacy, "request_code_conflict_suffixed");
    }
    codeOwner.set(requestCode, legacy);

    const created = parseVnDateTime(r.Created);
    if (!created) report.warn("requests", legacy, "created_invalid");
    const modified = parseVnDateTime(r.Modified) ?? created;
    const createdAt = created ?? modified ?? new Date();

    const totalSteps = toInt(r.Total_Step) || 2;
    let currentStep = toInt(r.Current_Step);
    if (currentStep == null || currentStep <= 0 || currentStep > totalSteps) currentStep = totalSteps;

    const requesterEmail = lower(r.Email);
    const requesterId = uid(requesterEmail);
    if (!requesterId) report.warn("requests", legacy, "requester_unmatched");

    const area = mapArea(r.Area);
    if (!area.known) report.warn("requests", legacy, "unknown_area");
    const reqType = mapRequestType(r.RequestType);
    if (!reqType.known && cleanText(r.RequestType)) report.warn("requests", legacy, "unknown_request_type");

    // Bước duyệt của đơn
    const stepData: Omit<Prisma.StationeryApprovalStepUncheckedCreateInput, "requestId">[] = [];
    let lastApproved: { userId: string | null; name: string | null } | null = null;
    const reqSteps = [...(stepsByReq.get(legacy)?.entries() ?? [])].sort((a, b) => a[0] - b[0]);
    for (const [stepNumber, s] of reqSteps) {
      const sst = mapStepStatus(s.Item_Status);
      const atype = mapApproverType(s.ApporveType);
      if (!sst.known || !sst.value) {
        report.skip("steps", `${legacy}#${stepNumber}`, "unknown_status");
        continue;
      }
      if (!atype.known || !atype.value) {
        report.skip("steps", `${legacy}#${stepNumber}`, "unknown_approver_type");
        continue;
      }
      const assignedUserId = uid(s.Approver_Email);
      const assignedName = orNull(s.Approver_Name);
      if (!assignedUserId && atype.value === "SUPERVISOR") report.warn("steps", `${legacy}#${stepNumber}`, "approver_unmatched");
      const acted = sst.value === "APPROVED" || sst.value === "REJECTED";
      stepData.push({
        round: 1,
        stepNumber,
        stepName: cleanText(s.Title) || `Bước ${stepNumber}`,
        approverType: atype.value,
        assignedUserId,
        assignedName,
        status: sst.value,
        actedById: acted ? assignedUserId : null,
        actedByName: acted ? assignedName : null,
        actedAt: acted ? modified : null,
      });
      if (sst.value === "APPROVED") lastApproved = { userId: assignedUserId, name: assignedName };
    }

    // Dòng hàng
    const lines: Omit<Prisma.StationeryRequestItemUncheckedCreateInput, "requestId">[] = (itemsByReq.get(legacy) ?? []).map(
      (it) => {
        const code = orNull(it.Item_Warehouse_ID);
        const dbItem = code ? itemByCode.get(code) : undefined;
        if (code && !dbItem) report.inc("requestItems.warehouse_unmatched");
        const quantity = toInt(it.Quantity) ?? 0;
        const unitPrice = parseVnPrice(it.Unit_Price);
        const itemStatus = mapItemStatus(it.Status);
        if (!itemStatus.known) report.warn("requestItems", legacy, "unknown_item_status");
        return {
          itemId: dbItem?.id ?? null,
          itemName: cleanText(it.Name) || cleanText(it.Title) || "(không tên)",
          itemCode: code,
          category: dbItem?.category ?? normalizeCategory(it.Title),
          unit: normalizeUnit(it.Unit),
          unitPrice,
          quantity,
          totalPrice: parseVnPrice(it.Total_Price) || quantity * unitPrice,
          specOrigin: orNull(it.SpecificationAndOrigin),
          note: orNull(it.Note),
          itemStatus: itemStatus.value,
          warehouseStatus: orNull(it.Status_In_Warehouse),
          isWarehouseNew: TRUE_WORDS.has(lower(it.IsWarehouseNew)),
          reuseQuantity: toInt(it.Reuse_Quantity),
          newQuantity: toInt(it.New_Quantity),
          createdAt: parseVnDateTime(it.Created) ?? createdAt,
        };
      }
    );

    const approved = status === "APPROVED" || status === "COMPLETED";
    const approverId = lastApproved?.userId ?? (approved ? uid(r.ApproverEmail) : null);
    const totalAmount = parseVnPrice(r.Total_Amount) || lines.reduce((s, l) => s + Number(l.totalPrice ?? 0), 0);

    const data: Prisma.StationeryRequestUncheckedCreateInput = {
      requestCode,
      legacySpId: legacy,
      requesterId,
      userName: cleanText(r.FullName) || "(không rõ)",
      userEmail: requesterEmail,
      department: orNull(r.OrgStructureName),
      jobTitle: orNull(r.JobTitleName),
      mobilePhone: orNull(r.MobilePhone),
      directSupervisorId: uid(r.DirectSupervisorsEmail),
      directSupervisorName: null,
      directSupervisorEmail: lower(r.DirectSupervisorsEmail) || null,
      area: area.value ?? (cleanText(r.Area) || "Miền Nam"),
      address: orNull(r.Address),
      floor: orNull(r.Floor),
      purpose: cleanText(r.Purpose),
      totalAmount,
      status,
      approverId: approved ? approverId : null,
      approverName: approved ? lastApproved?.name ?? null : null,
      approvedAt: approved ? modified : null,
      rejectedAt: status === "REJECTED" ? modified : null,
      rejectReason: status === "REJECTED" ? orNull(r.Comment) : null,
      currentStep,
      totalSteps,
      submitRound: 1,
      employeeCode: orNull(r.Employee_ID),
      requestType: reqType.value,
      currentStepName: orNull(r.CurrentStep_Name),
      deadlineStock: parseVnDateTime(r.Deadline_Stock),
      deadlineVendor: parseVnDateTime(r.Deadline_Vendor),
      completedAt: status === "COMPLETED" ? modified : null,
      comment: orNull(r.Comment),
      createdAt,
    };

    const prefix = dryRun ? "would_" : "";
    report.inc(`requests.${prefix}${legacyInDb.has(legacy) ? "update" : "create"}`);
    report.inc(`requestItems.${prefix}write`, lines.length);
    report.inc(`steps.${prefix}write`, stepData.length);
    if (dryRun) continue;

    const { requestCode: _rc, legacySpId: _l, ...updateData } = data;
    await prisma.$transaction(
      async (tx) => {
        const saved = await tx.stationeryRequest.upsert({
          where: { legacySpId: legacy },
          create: data,
          update: { ...updateData, requestCode },
          select: { id: true },
        });
        // Chỉ đơn legacy mới bị thay toàn bộ dòng hàng (upsert theo legacySpId bảo đảm điều này).
        await tx.stationeryRequestItem.deleteMany({ where: { requestId: saved.id } });
        if (lines.length) {
          await tx.stationeryRequestItem.createMany({ data: lines.map((l) => ({ ...l, requestId: saved.id })) });
        }
        for (const s of stepData) {
          await tx.stationeryApprovalStep.upsert({
            where: { requestId_round_stepNumber: { requestId: saved.id, round: 1, stepNumber: s.stepNumber } },
            create: { ...s, requestId: saved.id },
            update: s,
          });
        }
      },
      { timeout: 30000 }
    );
  }
}

/* ───────────────────────── Entry ───────────────────────── */

export async function syncStationeryFromPowerApps(prisma: PrismaClient, opts: SyncOptions = {}) {
  const dryRun = !!opts.dryRun;
  const phases = ALL_PHASES.filter((p) => (opts.phases ?? ALL_PHASES).includes(p));
  const dir = resolveSourceDir(phases, opts.sourceDir);
  const report = new SyncReport();
  console.log(`[stationery-sync] ${dryRun ? "DRY-RUN" : "APPLY"} | phases=${phases.join(",")} | source=${dir.join(" | ")}`);

  let uid: (email: unknown) => string | null = () => null;
  if (phases.includes("admins") || phases.includes("requests")) {
    const users = await prisma.user.findMany({ select: { id: true, email: true } });
    const byEmail = new Map(
      users.filter((u) => u.email).map((u) => [String(u.email).toLowerCase().trim(), u.id])
    );
    uid = (email) => {
      const k = lower(email);
      return k ? byEmail.get(k) ?? null : null;
    };
  }

  if (phases.includes("items")) await syncItems(prisma, dir, dryRun, report, !!opts.overwriteAdminFields);
  if (phases.includes("config")) await syncConfig(prisma, dir, dryRun, report);
  if (phases.includes("admins")) await syncAdmins(prisma, dir, dryRun, report, uid);
  if (phases.includes("requests")) await syncRequests(prisma, dir, dryRun, report, uid);

  if (opts.writeReport !== false) {
    const outDir = path.resolve(__dirname, "../storage");
    fs.mkdirSync(outDir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const file = path.join(outDir, `stationery-sync-report-${dryRun ? "dryrun-" : ""}${stamp}.json`);
    fs.writeFileSync(file, JSON.stringify({ dryRun, phases, source: dir, ...report }, null, 2), "utf-8");
    console.log(`[stationery-sync] Báo cáo: ${file}`);
  }
  console.log(JSON.stringify(report.counts, null, 1));
  return report;
}

function parseArgs(argv: string[]): SyncOptions {
  const opts: SyncOptions = {};
  for (const a of argv) {
    if (a === "--dry-run") opts.dryRun = true;
    else if (a === "--overwrite-admin-fields") opts.overwriteAdminFields = true;
    else if (a.startsWith("--phases=")) {
      const list = a.slice(9).split(",").map((s) => s.trim()) as SyncPhase[];
      const bad = list.filter((p) => !ALL_PHASES.includes(p));
      if (bad.length) throw new Error(`Phase không hợp lệ: ${bad.join(", ")} (hợp lệ: ${ALL_PHASES.join(", ")})`);
      opts.phases = list;
    } else if (a.startsWith("--source=")) opts.sourceDir = a.slice(9);
  }
  return opts;
}

if (require.main === module) {
  const prisma = new PrismaClient();
  syncStationeryFromPowerApps(prisma, parseArgs(process.argv.slice(2)))
    .catch((e) => {
      console.error(e);
      process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
}
