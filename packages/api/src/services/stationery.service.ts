import { prisma } from "../lib/prisma";
import { AppError } from "../lib/app-error";
import { resolveRequesterEmployeeChain, resolveManagerOrSupervisorChain } from "../lib/stationery-supervisor";
import { canManageStationery, normalizeRole, parseExtraRolesList } from "../lib/roles";
import { emailQueue } from "../lib/queue";
import { logger } from "../lib/logger";

/**
 * Thông báo VPP: chưa có bảng Notification trong app nên gửi email qua BullMQ emailQueue có sẵn
 * (worker xử lý job "stationery_notification" trong workers/email.worker.ts).
 * Lỗi enqueue chỉ ghi log, không làm hỏng luồng nghiệp vụ đã commit.
 */
type StationeryNotificationType =
  | "STATIONERY_PENDING_APPROVAL"
  | "STATIONERY_APPROVED"
  | "STATIONERY_REJECTED"
  | "STATIONERY_RETURNED"
  | "STATIONERY_CANCELLED"
  | "STATIONERY_COMPLETED";

async function createNotification(input: {
  userId: string;
  category?: string;
  type: StationeryNotificationType;
  targetId: string;
  ticketCode: string;
  ticketTitle: string;
  actorName?: string;
  message: string;
  linkUrl: string;
  reason?: string | null;
  round?: number;
  stepNumber?: number;
}): Promise<void> {
  const roundPart = input.round != null ? `-r${input.round}` : "";
  const stepPart = input.stepNumber != null ? `-s${input.stepNumber}` : "";
  const dedupe = `stationery-${input.type}-${input.targetId}${roundPart}${stepPart}-${input.userId}`;
  try {
    await emailQueue.add(
      "stationery_notification",
      { ...input, idempotencyKey: `email:${dedupe}` },
      { jobId: dedupe }
    );
  } catch (err: any) {
    logger.error(
      { err: err?.message, type: input.type, targetId: input.targetId, userId: input.userId },
      "[Stationery] Không thể đưa email thông báo vào hàng đợi"
    );
  }
}
import * as XLSX from "xlsx";
import fs from "fs";
import path from "path";

import {
  parseStationeryCsv,
  mapCsvRowToItem,
  parseVnPrice,
  inspectStock,
  OPENING_STOCK_NOTE,
} from "../lib/stationery-csv";
import type { MappedStationeryItem } from "../lib/stationery-csv";

// Re-export để giữ tương thích với nơi đang import parseVnPrice từ service.
export { parseVnPrice };

/**
 * Tạo món VPP + phiếu IN tồn đầu kỳ (nếu totalAvailable > 0) trong cùng 1 transaction.
 */
async function createItemWithOpeningStock(
  data: MappedStationeryItem,
  reason: string,
  actor?: { id?: string; name?: string }
) {
  return prisma.$transaction(async (tx) => {
    const item = await tx.stationeryItem.create({ data });
    if (item.totalAvailable != null && item.totalAvailable > 0) {
      await tx.stationeryTransaction.create({
        data: {
          itemId: item.id,
          itemCode: item.code,
          itemName: item.name,
          type: "IN",
          quantity: item.totalAvailable,
          balanceAfter: item.totalAvailable,
          reason,
          actorId: actor?.id || null,
          actorName: actor?.name || "Hệ thống",
        },
      });
    }
    return item;
  });
}

let isAutoSeeding = false;

export async function ensureStationerySeeded() {
  if (isAutoSeeding) return;
  const count = await prisma.stationeryItem.count();
  if (count > 0) return;

  isAutoSeeding = true;
  try {
    const candidatePaths = [
      path.resolve(process.cwd(), "docs/SM_Warehouse_New.csv"),
      path.resolve(process.cwd(), "../../docs/SM_Warehouse_New.csv"),
      path.resolve(__dirname, "../../../../docs/SM_Warehouse_New.csv"),
      path.resolve(__dirname, "../../../docs/SM_Warehouse_New.csv"),
    ];
    const csvPath = candidatePaths.find((p) => fs.existsSync(p));
    if (!csvPath) return;

    const records = parseStationeryCsv(fs.readFileSync(csvPath, "utf-8"));
    if (records.length === 0) return;

    for (const record of records) {
      const data = mapCsvRowToItem(record);
      if (!data) continue;
      await createItemWithOpeningStock(data, OPENING_STOCK_NOTE);
    }
  } catch (err) {
    console.warn("[stationery.service] Auto-seed warning:", err);
  } finally {
    isAutoSeeding = false;
  }
}

export interface StationeryUserProfile {
  id: string;
  name: string;
  email: string;
  department: string | null;
  jobTitle: string | null;
  mobilePhone: string | null;
  directSupervisor: {
    id: string | null;
    name: string | null;
    email: string | null;
    jobTitle: string | null;
    mobilePhone: string | null;
  } | null;
}

/**
 * Kiểm tra user có thuộc nhóm Hành chính VPP (StationeryAdminOffice) hay không.
 */
export async function isStationeryAdminOfficeUser(
  userId?: string | null,
  email?: string | null
): Promise<boolean> {
  const conditions: Array<Record<string, unknown>> = [];
  if (userId) conditions.push({ userId });
  if (email?.trim()) {
    conditions.push({ email: { equals: email.trim(), mode: "insensitive" } });
  }
  if (conditions.length === 0) return false;
  const found = await prisma.stationeryAdminOffice.findFirst({
    where: { OR: conditions },
    select: { id: true },
  });
  return Boolean(found);
}

/**
 * Nguồn chân lý duy nhất kiểm tra quyền quản trị / phê duyệt toàn cục VPP:
 * - ADMIN, IT, DEPT_ADMIN, SUPER_ADMIN, STATIONERY_MANAGER (cả role chính lẫn extraRoles)
 * - APPROVER:STATIONERY / APPROVER không giới hạn scope (qua canManageStationery)
 * - Thành viên bảng StationeryAdminOffice (Hành chính VPP)
 */
export async function isStationeryAdminOrApprover(actor: {
  id?: string | null;
  role?: string | null;
  extraRoles?: string[] | string | null;
  email?: string | null;
}): Promise<boolean> {
  const role = normalizeRole(actor.role);
  const extra = parseExtraRolesList(actor.extraRoles);
  if (
    canManageStationery({ role, extraRoles: extra }) ||
    role === "STATIONERY_MANAGER" ||
    extra.includes("STATIONERY_MANAGER")
  ) {
    return true;
  }
  return isStationeryAdminOfficeUser(actor.id, actor.email);
}

/**
 * 0 & 2: Fetch current user profile with auto-fetched employee details and direct supervisor
 * READ-ONLY: Không gọi user.upsert trong GET /api/stationery/me.
 */
export async function getStationeryUserProfile(userId: string): Promise<StationeryUserProfile & {
  isAdminOffice: boolean;
  canManageStationery: boolean;
}> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      extraRoles: true,
      department: { select: { id: true, displayName: true } },
    },
  });

  if (!user) {
    throw new AppError("Không tìm thấy thông tin người dùng", 404);
  }

  const [chain, fallbackSup, isAdminOffice] = await Promise.all([
    resolveRequesterEmployeeChain(userId, prisma, { allowUserUpsert: false }),
    resolveManagerOrSupervisorChain({ userId, email: user.email }, false),
    isStationeryAdminOfficeUser(user.id, user.email),
  ]);

  const canManage =
    isAdminOffice ||
    canManageStationery({ role: user.role, extraRoles: user.extraRoles }) ||
    normalizeRole(user.role) === "STATIONERY_MANAGER" ||
    parseExtraRolesList(user.extraRoles).includes("STATIONERY_MANAGER");

  const emp = chain.requesterEmployee;
  const sup = chain.directSupervisor;

  let directSupervisor: StationeryUserProfile["directSupervisor"] = null;
  // Ưu tiên fallbackSup vì đã qua Smart Authority Resolver (bắt đúng Chỉ huy trưởng / Trưởng phòng)
  if (fallbackSup) {
    directSupervisor = {
      id: fallbackSup.userId || null,
      name: fallbackSup.name,
      email: fallbackSup.email,
      jobTitle: fallbackSup.jobTitle || null,
      mobilePhone: fallbackSup.mobilePhone || null,
    };
  } else if (sup) {
    directSupervisor = {
      id: sup.user?.id || null,
      name: sup.name,
      email: sup.businessEmail || sup.user?.email || null,
      jobTitle: sup.jobTitle,
      mobilePhone: sup.mobilePhone,
    };
  }

  return {
    id: user.id,
    name: emp?.name || user.name,
    email: user.email,
    department: emp?.department || user.department?.displayName || null,
    jobTitle: emp?.jobTitle || null,
    mobilePhone: emp?.mobilePhone || null,
    directSupervisor,
    isAdminOffice,
    canManageStationery: canManage,
  };
}

/**
 * 4: List stationery items with search, category filter, availability toggle filter
 */
export async function listStationeryItems(opts: {
  search?: string;
  category?: string;
  isAvailable?: boolean;
  page?: number;
  limit?: number;
  /** Chỉ route truyền true khi canManageStationery(req.user). */
  includeHidden?: boolean;
}) {
  await ensureStationerySeeded();

  const { search, category, isAvailable, includeHidden = false } = opts;
  const page = Math.max(1, Math.floor(Number(opts.page) || 1));
  const limit = Math.min(1000, Math.max(1, Math.floor(Number(opts.limit) || 1000)));
  const baseVisibilityWhere: Record<string, unknown> = includeHidden
    ? {}
    : { hidden: false, itemType: { not: "NYP" } };
  const where: Record<string, unknown> = { ...baseVisibilityWhere };

  if (typeof isAvailable === "boolean") {
    where.isAvailable = isAvailable;
  }

  if (category && category !== "ALL") {
    where.category = category;
  }

  if (search && search.trim()) {
    const q = search.trim();
    where.OR = [
      { name: { contains: q, mode: "insensitive" } },
      { code: { contains: q, mode: "insensitive" } },
      { category: { contains: q, mode: "insensitive" } },
      { specOrigin: { contains: q, mode: "insensitive" } },
    ];
  }

  const [items, total, categoriesRaw, availableCount, unavailableCount, hiddenCount] = await Promise.all([
    prisma.stationeryItem.findMany({
      where,
      orderBy: [{ category: "asc" }, { name: "asc" }],
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.stationeryItem.count({ where }),
    prisma.stationeryItem.findMany({
      where: baseVisibilityWhere,
      select: { category: true },
      distinct: ["category"],
      orderBy: { category: "asc" },
    }),
    prisma.stationeryItem.count({ where: { ...baseVisibilityWhere, isAvailable: true } }),
    prisma.stationeryItem.count({ where: { ...baseVisibilityWhere, isAvailable: false } }),
    includeHidden
      ? prisma.stationeryItem.count({ where: { OR: [{ hidden: true }, { itemType: "NYP" }] } })
      : Promise.resolve(0),
  ]);

  const categories = categoriesRaw.map((c) => c.category).filter(Boolean);

  return {
    items,
    total,
    availableCount,
    unavailableCount,
    hiddenCount,
    page,
    limit,
    categories,
  };
}

export async function getStationeryItem(id: string, opts?: { canManage?: boolean }) {
  const item = await prisma.stationeryItem.findUnique({
    where: { id },
  });
  if (!item) throw new AppError("Không tìm thấy văn phòng phẩm", 404);
  if (!opts?.canManage && (item.hidden || !item.isAvailable || item.itemType?.toUpperCase() === "NYP")) {
    throw new AppError("Không tìm thấy văn phòng phẩm", 404);
  }
  return item;
}

export async function generateNextStationeryCode(): Promise<string> {
  const items = await prisma.stationeryItem.findMany({
    select: { code: true },
  });
  let max = 0;
  for (const item of items) {
    if (item.code) {
      const num = parseInt(item.code, 10);
      if (!isNaN(num) && num > max) {
        max = num;
      }
    }
  }
  return String(max + 1);
}

export async function createStationeryItem(
  data: {
    code?: string;
    name: string;
    category: string;
    unit: string;
    unitPrice: number;
    specOrigin?: string;
    totalAvailable?: number | null;
    isAvailable?: boolean;
  },
  actor?: { id?: string; name?: string }
) {
  if (!data.name?.trim()) throw new AppError("Tên văn phòng phẩm là bắt buộc", 400);
  if (!data.category?.trim()) throw new AppError("Danh mục là bắt buộc", 400);
  if (!data.unit?.trim()) throw new AppError("Đơn vị tính là bắt buộc", 400);

  const isAvail = data.isAvailable ?? true;
  const userCode = data.code?.trim();
  const parsedTotalAvailable =
    data.totalAvailable != null && String(data.totalAvailable) !== ""
      ? Number(data.totalAvailable)
      : null;

  for (let attempt = 0; attempt < 5; attempt++) {
    const code = userCode || (await generateNextStationeryCode());
    try {
      return await prisma.$transaction(async (tx) => {
        const item = await tx.stationeryItem.create({
          data: {
            code,
            name: data.name.trim(),
            category: data.category.trim(),
            unit: data.unit.trim(),
            unitPrice: Number(data.unitPrice) || 0,
            specOrigin: data.specOrigin?.trim() || null,
            totalAvailable: parsedTotalAvailable,
            isAvailable: isAvail,
            status: isAvail ? "Available" : "Unavailable",
          },
        });

        if (item.totalAvailable != null && item.totalAvailable > 0) {
          await tx.stationeryTransaction.create({
            data: {
              itemId: item.id,
              itemCode: item.code,
              itemName: item.name,
              type: "IN",
              quantity: item.totalAvailable,
              balanceAfter: item.totalAvailable,
              reason: "Nhập kho ban đầu khi tạo văn phòng phẩm",
              actorId: actor?.id || null,
              actorName: actor?.name || "Hệ thống",
            },
          });
        }

        return item;
      });
    } catch (err: any) {
      if (err?.code === "P2002") {
        if (userCode) {
          throw new AppError(`Mã văn phòng phẩm "${userCode}" đã tồn tại`, 409);
        }
        if (attempt < 4) continue;
      }
      throw err;
    }
  }

  throw new AppError("Không thể sinh mã văn phòng phẩm duy nhất, vui lòng thử lại", 409);
}

export async function updateStationeryItem(
  id: string,
  data: Partial<{
    code: string;
    name: string;
    category: string;
    unit: string;
    unitPrice: number;
    specOrigin: string;
    totalAvailable: number | null;
    isAvailable: boolean;
    hidden: boolean;
  }>,
  actor?: { id?: string; name?: string }
) {
  try {
    return await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM stationery_items WHERE id = ${id} FOR UPDATE`;
      const existing = await tx.stationeryItem.findUnique({ where: { id } });
      if (!existing) throw new AppError("Không tìm thấy văn phòng phẩm", 404);

      const updateData: Record<string, unknown> = {};
      if (data.code !== undefined) updateData.code = data.code?.trim() || null;
      if (data.name !== undefined) updateData.name = data.name.trim();
      if (data.category !== undefined) updateData.category = data.category.trim();
      if (data.unit !== undefined) updateData.unit = data.unit.trim();
      if (data.unitPrice !== undefined) updateData.unitPrice = Number(data.unitPrice) || 0;
      if (data.specOrigin !== undefined) updateData.specOrigin = data.specOrigin?.trim() || null;

      let nextTotalAvailable: number | null | undefined = undefined;
      if (data.totalAvailable !== undefined) {
        if (data.totalAvailable != null && String(data.totalAvailable) !== "") {
          const parsed = Math.floor(Number(data.totalAvailable));
          if (isNaN(parsed) || parsed < 0) {
            throw new AppError("Số lượng tồn kho phải lớn hơn hoặc bằng 0", 400);
          }
          nextTotalAvailable = parsed;
        } else {
          nextTotalAvailable = null;
        }
        updateData.totalAvailable = nextTotalAvailable;
      }
      if (data.isAvailable !== undefined) {
        updateData.isAvailable = Boolean(data.isAvailable);
        updateData.status = data.isAvailable ? "Available" : "Unavailable";
      }
      if (data.hidden !== undefined) updateData.hidden = Boolean(data.hidden);

      const updated = await tx.stationeryItem.update({
        where: { id },
        data: updateData,
      });

      if (nextTotalAvailable !== undefined && nextTotalAvailable !== existing.totalAvailable && nextTotalAvailable !== null) {
        await tx.stationeryTransaction.create({
          data: {
            itemId: updated.id,
            itemCode: updated.code,
            itemName: updated.name,
            type: "ADJUST",
            // Lưu số chênh lệch (mới - cũ); balanceAfter giữ tồn mới.
            quantity: nextTotalAvailable - (existing.totalAvailable ?? 0),
            balanceAfter: nextTotalAvailable,
            reason: `Cập nhật trực tiếp tồn kho (${existing.totalAvailable ?? "chưa đặt"} → ${nextTotalAvailable})`,
            actorId: actor?.id || null,
            actorName: actor?.name || "Hệ thống",
          },
        });
      }

      return updated;
    });
  } catch (err: any) {
    if (err?.code === "P2002") {
      throw new AppError("Mã văn phòng phẩm đã tồn tại", 409);
    }
    throw err;
  }
}

/**
 * 4: Toggle Available switch
 */
export async function toggleStationeryItemAvailability(id: string) {
  const existing = await prisma.stationeryItem.findUnique({ where: { id } });
  if (!existing) throw new AppError("Không tìm thấy văn phòng phẩm", 404);

  const nextVal = !existing.isAvailable;
  return await prisma.stationeryItem.update({
    where: { id },
    data: {
      isAvailable: nextVal,
      status: nextVal ? "Available" : "Unavailable",
    },
  });
}

export async function deleteStationeryItem(id: string) {
  const existing = await prisma.stationeryItem.findUnique({ where: { id } });
  if (!existing) throw new AppError("Không tìm thấy văn phòng phẩm", 404);

  return await prisma.stationeryItem.update({
    where: { id },
    data: { hidden: true, isAvailable: false, status: "Unavailable" },
  });
}

const IMPORT_STOCK_KEYS = ["TotalAvailable", "Số lượng tồn", "Tồn kho"];
const IMPORT_STATUS_KEYS = ["Status", "Trạng thái", "Available"];
const IMPORT_HIDDEN_KEYS = ["Hidden", "Ẩn"];
const IMPORT_TYPE_KEYS = ["Item_Type", "Loại"];

function hasImportColumn(row: Record<string, unknown>, keys: string[]): boolean {
  return keys.some((k) => Object.prototype.hasOwnProperty.call(row, k));
}

function hasImportValue(row: Record<string, unknown>, keys: string[]): boolean {
  return keys.some((k) => row[k] !== undefined && row[k] !== null && String(row[k]).trim() !== "");
}

const MAX_IMPORT_ROWS = 5000;

function pickImportRawValue(row: Record<string, unknown>, keys: string[]): unknown {
  for (const k of keys) {
    if (Object.prototype.hasOwnProperty.call(row, k) && row[k] !== undefined && row[k] !== null && String(row[k]).trim() !== "") {
      return row[k];
    }
  }
  return undefined;
}

/** Chống CSV Formula Injection khi xuất ra CSV/XLSX (prefix ' trước =, +, -, @ kể cả có khoảng trắng/xuống dòng đầu). */
function sanitizeSpreadsheetCell(value: string): string {
  if (!value) return value;
  return /^[\t\r\n]|^\s*[=+\-@]/.test(value) ? `'${value}` : value;
}

/**
 * 4: Import Stationery Items from Buffer (Excel or CSV)
 */
export async function importStationeryItemsFromBuffer(
  buffer: Buffer,
  actor?: { id?: string; name?: string }
) {
  const workbook = XLSX.read(buffer, { type: "buffer" });
  const sheetName = workbook.SheetNames[0];
  if (!sheetName) throw new AppError("File không có trang tính hợp lệ", 400);

  const sheet = workbook.Sheets[sheetName];
  const rows: Record<string, unknown>[] = XLSX.utils.sheet_to_json(sheet, { defval: "" });

  if (!rows || rows.length === 0) {
    throw new AppError("File không có dữ liệu", 400);
  }
  if (rows.length > MAX_IMPORT_ROWS) {
    throw new AppError(`File vượt quá giới hạn tối đa ${MAX_IMPORT_ROWS} dòng cho mỗi lần nhập`, 400);
  }

  let created = 0;
  let updated = 0;
  let skipped = 0;
  let stockIgnored = 0;
  const importActorId = actor?.id || null;
  const importActorName = actor?.name || "Hệ thống (Import)";

  for (const row of rows) {
    const data = mapCsvRowToItem(row);
    if (!data) {
      skipped++;
      continue;
    }

    const existing = data.code
      ? await prisma.stationeryItem.findFirst({ where: { code: data.code } })
      : await prisma.stationeryItem.findFirst({ where: { name: data.name, category: data.category } });

    if (existing) {
      const { code: _code, totalAvailable: _parsedStock, status, isAvailable, hidden, itemType, ...rest } = data;
      const updateData: Record<string, unknown> = { ...rest };

      // Chỉ ghi đè trạng thái khi file thực sự có giá trị cho cột tương ứng,
      // tránh tự bật/tắt nhầm Status/Hidden khi file thiếu cột hoặc để trống.
      const typeGiven = hasImportValue(row, IMPORT_TYPE_KEYS);
      const hiddenGiven = hasImportValue(row, IMPORT_HIDDEN_KEYS);
      const statusGiven = hasImportValue(row, IMPORT_STATUS_KEYS);

      if (typeGiven) updateData.itemType = itemType;
      if (hiddenGiven || (typeGiven && itemType === "NYP")) updateData.hidden = hidden;
      const effectiveHidden = (updateData.hidden as boolean | undefined) ?? existing.hidden;
      if (statusGiven || effectiveHidden) {
        const nextAvail = isAvailable && !effectiveHidden;
        updateData.isAvailable = nextAvail;
        updateData.status = nextAvail ? "Available" : status === "Available" ? "Unavailable" : status;
      }

      // Tồn kho: dùng inspectStock để KHÔNG bao giờ âm thầm xóa/ghi đè tồn hợp lệ thành null khi ô trống hoặc sai định dạng.
      const stockColumnPresent = hasImportColumn(row, IMPORT_STOCK_KEYS);
      const rawStockVal = stockColumnPresent ? pickImportRawValue(row, IMPORT_STOCK_KEYS) : undefined;
      let validImportStock: number | null = null;
      if (rawStockVal !== undefined) {
        const inspection = inspectStock(rawStockVal);
        if (inspection.error !== null || inspection.value === null) {
          stockIgnored++;
        } else {
          validImportStock = inspection.value;
        }
      }

      await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM stationery_items WHERE id = ${existing.id} FOR UPDATE`;
        const locked = await tx.stationeryItem.findUnique({ where: { id: existing.id } });
        if (!locked) return;

        const stockChanged = validImportStock !== null && validImportStock !== locked.totalAvailable;
        if (stockChanged) updateData.totalAvailable = validImportStock;

        const saved = await tx.stationeryItem.update({ where: { id: locked.id }, data: updateData });
        if (stockChanged && validImportStock !== null) {
          await tx.stationeryTransaction.create({
            data: {
              itemId: saved.id,
              itemCode: saved.code,
              itemName: saved.name,
              type: "ADJUST",
              quantity: validImportStock - (locked.totalAvailable ?? 0),
              balanceAfter: validImportStock,
              reason: `Import danh mục: cập nhật tồn kho (${locked.totalAvailable ?? "chưa đặt"} → ${validImportStock})`,
              actorId: importActorId,
              actorName: importActorName,
            },
          });
        }
      });
      updated++;
    } else {
      await createItemWithOpeningStock(data, OPENING_STOCK_NOTE, {
        id: importActorId || undefined,
        name: importActorName,
      });
      created++;
    }
  }

  return { created, updated, skipped, stockIgnored, totalProcessed: rows.length };
}

const DEFAULT_DEADLINE_STOCK_DAYS = 3;
const DEFAULT_DEADLINE_VENDOR_DAYS = 7;

function parseConfigDays(raw: string | null | undefined, fallback: number): number {
  if (raw == null) return fallback;
  const n = Number(String(raw).trim());
  if (!Number.isFinite(n) || n < 0 || n > 365) return fallback;
  return Math.floor(n);
}

function addDays(base: Date, days: number): Date {
  return new Date(base.getTime() + days * 24 * 60 * 60 * 1000);
}

export async function getStationeryConfigs() {
  const rows = await prisma.stationeryConfig.findMany({
    where: { key: { in: ["deadline_stock", "deadline_vendor"] } },
  });
  const byKey = new Map(rows.map((r) => [r.key, r]));
  const deadlineStockDays = parseConfigDays(byKey.get("deadline_stock")?.value, DEFAULT_DEADLINE_STOCK_DAYS);
  const deadlineVendorDays = parseConfigDays(byKey.get("deadline_vendor")?.value, DEFAULT_DEADLINE_VENDOR_DAYS);
  return {
    deadlineStockDays,
    deadlineVendorDays,
    items: [
      {
        key: "deadline_stock",
        value: String(deadlineStockDays),
        label: byKey.get("deadline_stock")?.label || "Số ngày giao hàng có sẵn trong kho",
      },
      {
        key: "deadline_vendor",
        value: String(deadlineVendorDays),
        label: byKey.get("deadline_vendor")?.label || "Số ngày giao hàng đặt mua nhà cung cấp",
      },
    ],
  };
}

export async function updateStationeryConfigs(input: {
  deadlineStockDays: number;
  deadlineVendorDays: number;
}) {
  const stockDays = Math.floor(Number(input.deadlineStockDays));
  const vendorDays = Math.floor(Number(input.deadlineVendorDays));
  if (!Number.isFinite(stockDays) || stockDays < 0 || stockDays > 60) {
    throw new AppError("Hạn giao hàng kho phải từ 0 đến 60 ngày", 400);
  }
  if (!Number.isFinite(vendorDays) || vendorDays < 0 || vendorDays > 60) {
    throw new AppError("Hạn giao hàng nhà cung cấp phải từ 0 đến 60 ngày", 400);
  }

  await prisma.$transaction([
    prisma.stationeryConfig.upsert({
      where: { key: "deadline_stock" },
      update: { value: String(stockDays) },
      create: {
        key: "deadline_stock",
        value: String(stockDays),
        label: "Số ngày giao hàng có sẵn trong kho",
      },
    }),
    prisma.stationeryConfig.upsert({
      where: { key: "deadline_vendor" },
      update: { value: String(vendorDays) },
      create: {
        key: "deadline_vendor",
        value: String(vendorDays),
        label: "Số ngày giao hàng đặt mua nhà cung cấp",
      },
    }),
  ]);

  return getStationeryConfigs();
}

/**
 * 4: Export Stationery Items (CSV or XLSX)
 */
export async function exportStationeryItems(format: "csv" | "xlsx") {
  await ensureStationerySeeded();

  const items = await prisma.stationeryItem.findMany({
    where: { hidden: false, itemType: { not: "NYP" } },
    orderBy: [{ category: "asc" }, { name: "asc" }],
  });

  const data = items.map((item) => ({
    ID: sanitizeSpreadsheetCell(item.code || ""),
    Title: sanitizeSpreadsheetCell(item.category),
    Name: sanitizeSpreadsheetCell(item.name),
    Unit: sanitizeSpreadsheetCell(item.unit),
    Unit_Price: item.unitPrice,
    SpecificationAndOrigin: sanitizeSpreadsheetCell(item.specOrigin || ""),
    TotalAvailable: item.totalAvailable != null ? item.totalAvailable : "",
    Status: item.isAvailable ? "Available" : "Unavailable",
    Hidden: item.hidden ? "True" : "False",
    Item_Type: sanitizeSpreadsheetCell(item.itemType || "VPP"),
  }));

  const worksheet = XLSX.utils.json_to_sheet(data);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, "StationeryItems");

  if (format === "csv") {
    return XLSX.utils.sheet_to_csv(worksheet);
  } else {
    return XLSX.write(workbook, { type: "buffer", bookType: "xlsx" }) as Buffer;
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Stationery Requests
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Generate readable request code: VPP-YYYYMMDD-XXXX
 */
async function generateRequestCode(offset = 0): Promise<string> {
  const now = new Date();
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, "0");
  const dd = String(now.getDate()).padStart(2, "0");
  const prefix = `VPP-${yyyy}${mm}${dd}-`;

  const latest = await prisma.stationeryRequest.findFirst({
    where: {
      requestCode: { startsWith: prefix },
    },
    orderBy: { requestCode: "desc" },
    select: { requestCode: true },
  });

  let maxSeq = 0;
  if (latest?.requestCode) {
    const tail = latest.requestCode.slice(prefix.length);
    const parsed = parseInt(tail, 10);
    if (!isNaN(parsed) && parsed > 0) {
      maxSeq = parsed;
    }
  }

  const seq = String(maxSeq + 1 + offset).padStart(4, "0");
  return `${prefix}${seq}`;
}

export interface CreateStationeryRequestInput {
  area: string; // "Miền Nam" | "Miền Bắc"
  requestType?: "NEW" | "LATE" | "URGENT";
  address?: string;
  floor?: string;
  purpose: string;
  mobilePhone?: string;
  attachments?: unknown;
  items: Array<{
    itemId: string;
    quantity: number;
  }>;
}

const REQUEST_DETAIL_INCLUDE = {
  items: {
    orderBy: { itemName: "asc" as const },
  },
  requester: {
    select: { id: true, name: true, email: true, managerId: true },
  },
  approver: {
    select: { id: true, name: true, email: true },
  },
  approvalSteps: {
    orderBy: [{ round: "asc" as const }, { stepNumber: "asc" as const }],
  },
};

const STEP_1_NAME = "Quản lý trực tiếp phê duyệt";
const STEP_2_NAME = "Hành chính phê duyệt";

function buildTwoStepApprovalRows(
  round: number,
  supervisorUserId: string | null,
  supervisorName: string | null
) {
  return [
    {
      round,
      stepNumber: 1,
      stepName: STEP_1_NAME,
      approverType: "SUPERVISOR",
      assignedUserId: supervisorUserId,
      assignedName: supervisorName || "Quản lý trực tiếp",
      status: "PENDING",
    },
    {
      round,
      stepNumber: 2,
      stepName: STEP_2_NAME,
      approverType: "ADMIN",
      assignedUserId: null,
      assignedName: "Hành chính (StationeryAdminOffice)",
      status: "PENDING",
    },
  ];
}

async function getAdminOfficeNotifyUserIds(excludeIds: Array<string | null | undefined>): Promise<string[]> {
  const excluded = new Set(excludeIds.filter((id): id is string => Boolean(id)));
  const offices = await prisma.stationeryAdminOffice.findMany({
    where: { userId: { not: null } },
    select: { userId: true },
  });
  const ids = new Set<string>();
  for (const o of offices) {
    if (o.userId && !excluded.has(o.userId)) {
      ids.add(o.userId);
    }
  }
  return Array.from(ids);
}

async function prepareStationeryRequestItems(items: Array<{ itemId: string; quantity: number }>) {
  if (!items || !Array.isArray(items) || items.length === 0) {
    throw new AppError("Vui lòng chọn ít nhất 1 vật phẩm văn phòng phẩm", 400);
  }
  const aggregatedQty = new Map<string, number>();
  for (const itemInput of items) {
    const qty = Math.floor(Number(itemInput.quantity));
    if (!itemInput.itemId || isNaN(qty) || qty < 1) {
      throw new AppError("Số lượng vật phẩm phải là số nguyên lớn hơn 0", 400);
    }
    aggregatedQty.set(itemInput.itemId, (aggregatedQty.get(itemInput.itemId) || 0) + qty);
  }

  const itemIds = Array.from(aggregatedQty.keys());
  const dbItems = await prisma.stationeryItem.findMany({
    where: { id: { in: itemIds } },
  });
  const itemMap = new Map(dbItems.map((item) => [item.id, item]));

  let totalAmount = 0;
  const requestItemsData: Array<{
    itemId: string;
    itemName: string;
    itemCode: string | null;
    category: string | null;
    unit: string;
    unitPrice: number;
    quantity: number;
    reuseQuantity: number;
    newQuantity: number;
    itemStatus: string;
    warehouseStatus: string;
    specOrigin: string | null;
    totalPrice: number;
  }> = [];

  for (const [itemId, qty] of aggregatedQty.entries()) {
    const dbItem = itemMap.get(itemId);
    if (!dbItem) {
      throw new AppError(`Không tìm thấy vật phẩm có ID ${itemId}`, 400);
    }
    if (dbItem.hidden || !dbItem.isAvailable || dbItem.itemType?.toUpperCase() === "NYP") {
      throw new AppError(`Vật phẩm "${dbItem.name}" hiện không khả dụng để đăng ký`, 400);
    }
    if (dbItem.totalAvailable != null && dbItem.totalAvailable < qty) {
      throw new AppError(
        `Vật phẩm "${dbItem.name}" không đủ tồn kho (hiện còn ${dbItem.totalAvailable}, yêu cầu ${qty})`,
        400
      );
    }
    // Mặc định khi tạo đơn mới: newQuantity = quantity, reuseQuantity = 0, Total_Price = newQuantity * unitPrice
    const newQty = qty;
    const reuseQty = 0;
    const lineTotal = dbItem.unitPrice * newQty;
    totalAmount += lineTotal;

    requestItemsData.push({
      itemId: dbItem.id,
      itemName: dbItem.name,
      itemCode: dbItem.code,
      category: dbItem.category,
      unit: dbItem.unit,
      unitPrice: dbItem.unitPrice,
      quantity: qty,
      reuseQuantity: reuseQty,
      newQuantity: newQty,
      itemStatus: "PENDING",
      warehouseStatus: dbItem.isAvailable ? "Available" : "Unavailable",
      specOrigin: dbItem.specOrigin || null,
      totalPrice: lineTotal,
    });
  }

  return { totalAmount, requestItemsData };
}

/**
 * 2 & 3: Submit new Stationery Request (khởi tạo luồng duyệt 2 cấp)
 */
export async function createStationeryRequest(userId: string, input: CreateStationeryRequestInput) {
  if (!input.area?.trim()) {
    throw new AppError("Vui lòng chọn khu vực (Miền Nam hoặc Miền Bắc)", 400);
  }
  if (!input.purpose?.trim()) {
    throw new AppError("Vui lòng nhập mục đích yêu cầu", 400);
  }

  // 1. Fetch user & supervisor chain snapshot + deadline config
  const [userProfile, cfg] = await Promise.all([
    getStationeryUserProfile(userId),
    getStationeryConfigs(),
  ]);
  const now = new Date();
  const deadlineStock = addDays(now, cfg.deadlineStockDays);
  const deadlineVendor = addDays(now, cfg.deadlineVendorDays);
  const requestType =
    input.requestType === "LATE" || input.requestType === "URGENT" ? input.requestType : "NEW";

  // 2. Validate availability & stock, calculate totalAmount
  const { totalAmount, requestItemsData } = await prepareStationeryRequestItems(input.items);

  // Find supervisor user ID if exists in User table
  let approverUserId: string | null = null;
  if (userProfile.directSupervisor?.email) {
    const supUser = await prisma.user.findFirst({
      where: { email: { equals: userProfile.directSupervisor.email.trim(), mode: "insensitive" } },
      select: { id: true },
    });
    approverUserId = supUser?.id || null;
  }

  let newRequest = null;
  for (let attempt = 0; attempt < 5; attempt++) {
    const requestCode = await generateRequestCode(attempt);
    try {
      newRequest = await prisma.stationeryRequest.create({
        data: {
          requestCode,
          requesterId: userId,
          userName: userProfile.name,
          userEmail: userProfile.email,
          department: userProfile.department,
          jobTitle: userProfile.jobTitle,
          mobilePhone: input.mobilePhone?.trim() || userProfile.mobilePhone,
          directSupervisorId: userProfile.directSupervisor?.id || null,
          directSupervisorName: userProfile.directSupervisor?.name || null,
          directSupervisorEmail: userProfile.directSupervisor?.email || null,
          area: input.area.trim(),
          requestType,
          deadlineStock,
          deadlineVendor,
          address: input.address?.trim() || null,
          floor: input.floor?.trim() || null,
          purpose: input.purpose.trim(),
          attachments: (input.attachments as any) || null,
          totalAmount,
          status: "PENDING_APPROVAL",
          currentStep: 1,
          totalSteps: 2,
          submitRound: 1,
          currentStepName: STEP_1_NAME,
          approverId: approverUserId,
          approverName: userProfile.directSupervisor?.name || null,
          items: {
            create: requestItemsData,
          },
          approvalSteps: {
            create: buildTwoStepApprovalRows(1, approverUserId, userProfile.directSupervisor?.name || null),
          },
        },
        include: REQUEST_DETAIL_INCLUDE,
      });
      break;
    } catch (err: any) {
      if (err?.code === "P2002" && attempt < 4) {
        continue;
      }
      throw err;
    }
  }
  if (!newRequest) {
    throw new AppError("Không thể sinh mã phiếu yêu cầu, vui lòng thử lại", 500);
  }

  // Chỉ gửi thông báo Bước 1 cho Quản lý trực tiếp (approverUserId), gắn round=1 & stepNumber=1 vào dedupe key.
  if (approverUserId && approverUserId !== userId) {
    await createNotification({
      userId: approverUserId,
      category: "REQUEST",
      type: "STATIONERY_PENDING_APPROVAL",
      targetId: newRequest.id,
      ticketCode: newRequest.requestCode,
      ticketTitle: `Yêu cầu VPP mới từ ${userProfile.name}`,
      actorName: userProfile.name,
      message: `${userProfile.name} vừa gửi yêu cầu văn phòng phẩm ${newRequest.requestCode} cần bạn phê duyệt (Bước 1/2)`,
      linkUrl: `/stationery?id=${newRequest.id}`,
      round: 1,
      stepNumber: 1,
    });
  }

  return newRequest;
}

/**
 * Nhóm trạng thái dùng cho filter/đếm trên UI:
 * - "Đang xử lý" gồm đơn chờ duyệt và đơn bị trả về chỉnh sửa (RETURNED)
 * - "Đã duyệt" gồm đơn đã duyệt và đơn đã hoàn tất cấp phát (COMPLETED)
 * - "Từ chối / Hủy" gồm đơn bị từ chối (REJECTED) và đã hủy (CANCELLED) — đảm bảo tổng 3 chip luôn khớp TẤT CẢ
 */
const STATUS_GROUPS: Record<string, string[]> = {
  PENDING_APPROVAL: ["PENDING_APPROVAL", "RETURNED"],
  PROCESSING: ["PENDING_APPROVAL", "RETURNED"],
  APPROVED: ["APPROVED", "COMPLETED"],
  REJECTED: ["REJECTED", "CANCELLED"],
};

type StationeryRequestWhere = NonNullable<
  Parameters<typeof prisma.stationeryRequest.findMany>[0]
>["where"];

/**
 * 1: List user's own requests (or approver / admin requests)
 */
export async function listStationeryRequests(opts: {
  userId: string;
  role: string;
  extraRoles?: string[];
  email?: string | null;
  status?: string;
  search?: string;
  tab?: "my" | "approvals" | "all";
  page?: number;
  limit?: number;
}) {
  const { userId, role, extraRoles = [], email, status, search } = opts;
  const tab: "my" | "approvals" | "all" =
    opts.tab === "approvals" || opts.tab === "all" ? opts.tab : "my";
  const page = Math.max(1, Math.floor(Number(opts.page) || 1));
  const limit = Math.min(100, Math.max(1, Math.floor(Number(opts.limit) || 20)));

  const isAdminOrStationeryApprover = await isStationeryAdminOrApprover({
    id: userId,
    role,
    extraRoles,
    email,
  });

  type Clause = Record<string, unknown> | null;

  // Phạm vi truy cập theo tab (không dùng inner filter qua requester cho Admin/HC để không làm rớt 465 đơn legacy requesterId = null)
  const scopeFor = (t: "my" | "approvals" | "all"): Clause => {
    if (t === "my") return { requesterId: userId };
    if (isAdminOrStationeryApprover) return null;
    if (t === "approvals") {
      // Người duyệt Bước 1 không phải Admin/HC chỉ nhận hàng chờ ở Bước 1
      return {
        currentStep: 1,
        OR: [
          { approverId: userId },
          { requester: { managerId: userId } },
          { approvalSteps: { some: { stepNumber: 1, status: "PENDING", assignedUserId: userId } } },
        ],
      };
    }
    return {
      OR: [
        { requesterId: userId },
        { approverId: userId },
        { requester: { managerId: userId } },
        { approvalSteps: { some: { OR: [{ assignedUserId: userId }, { actedById: userId }] } } },
      ],
    };
  };

  const statusClause = (s?: string): Clause => {
    if (!s || s === "ALL") return null;
    const group = STATUS_GROUPS[s];
    return group ? { status: { in: group } } : { status: s };
  };

  const q = search?.trim();
  const searchClause: Clause = q
    ? {
        OR: [
          { requestCode: { contains: q, mode: "insensitive" } },
          { userName: { contains: q, mode: "insensitive" } },
          { purpose: { contains: q, mode: "insensitive" } },
          { area: { contains: q, mode: "insensitive" } },
          { items: { some: { itemName: { contains: q, mode: "insensitive" } } } },
        ],
      }
    : null;

  const combine = (...clauses: Clause[]): StationeryRequestWhere => {
    const list = clauses.filter((c): c is Record<string, unknown> => c !== null);
    return (list.length > 0 ? { AND: list } : {}) as StationeryRequestWhere;
  };

  // Tab "Phê duyệt" chỉ hiển thị/đếm đơn đang chờ duyệt (PENDING_APPROVAL),
  // và badge Phê duyệt luôn đếm strictly PENDING_APPROVAL thuộc phạm vi duyệt của user.
  const pendingApprovalWhere = combine(scopeFor("approvals"), { status: "PENDING_APPROVAL" });
  const activeTabClauses: Clause[] =
    tab === "approvals"
      ? [scopeFor("approvals"), { status: "PENDING_APPROVAL" }]
      : [scopeFor(tab)];
  const where = combine(...activeTabClauses, statusClause(status), searchClause);
  // Số đếm trên 4 status chip: chạy theo tab trái đang active + search (nếu có), bỏ qua status đang chọn
  const statusBaseWhere = combine(...activeTabClauses, searchClause);

  const [requests, total, pendingApprovalCount, myCount, allCount, grouped] = await Promise.all([
    prisma.stationeryRequest.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * limit,
      take: limit,
      include: REQUEST_DETAIL_INCLUDE,
    }),
    prisma.stationeryRequest.count({ where }),
    prisma.stationeryRequest.count({ where: pendingApprovalWhere }),
    prisma.stationeryRequest.count({ where: combine(scopeFor("my")) }),
    prisma.stationeryRequest.count({ where: combine(scopeFor("all")) }),
    prisma.stationeryRequest.groupBy({
      by: ["status"],
      where: statusBaseWhere,
      _count: { _all: true },
    }),
  ]);

  const raw: Record<string, number> = {};
  for (const g of grouped) {
    raw[g.status] = (g._count as { _all?: number })._all ?? 0;
  }
  const sum = (keys: string[]) => keys.reduce((n, k) => n + (raw[k] ?? 0), 0);
  const statusCounts: Record<string, number> = {
    ALL: Object.values(raw).reduce((n, v) => n + v, 0),
    PENDING_APPROVAL: sum(STATUS_GROUPS.PENDING_APPROVAL),
    APPROVED: sum(STATUS_GROUPS.APPROVED),
    REJECTED: sum(STATUS_GROUPS.REJECTED),
    CANCELLED: raw.CANCELLED ?? 0,
  };
  // 3 tab phạm vi bên trái (không bị thu hẹp bởi status/search):
  // - my: tổng đơn của user
  // - approvals: chỉ đếm đơn đang chờ duyệt (PENDING_APPROVAL) thuộc phạm vi duyệt của user
  // - all: tổng đơn toàn hệ thống (với Admin/Quản lý VPP/HC)
  const tabCounts = { my: myCount, approvals: pendingApprovalCount, all: allCount };
  const totalPages = Math.max(1, Math.ceil(total / limit));

  return { requests, total, pendingApprovalCount, tabCounts, statusCounts, page, limit, totalPages };
}

/**
 * 1: Get single request details
 */
export async function getStationeryRequest(
  requestId: string,
  userId: string,
  role: string,
  extraRoles: string[] = [],
  email?: string | null
) {
  const request = await prisma.stationeryRequest.findUnique({
    where: { id: requestId },
    include: REQUEST_DETAIL_INCLUDE,
  });

  if (!request) throw new AppError("Không tìm thấy yêu cầu văn phòng phẩm", 404);

  const isAdminOrStationeryApprover = await isStationeryAdminOrApprover({
    id: userId,
    role,
    extraRoles,
    email,
  });
  const isOwner = request.requesterId === userId;
  const isApprover =
    request.approverId === userId ||
    Boolean(request.requester?.managerId && request.requester.managerId === userId) ||
    request.approvalSteps.some((s) => s.assignedUserId === userId || s.actedById === userId);

  if (!isAdminOrStationeryApprover && !isOwner && !isApprover) {
    throw new AppError("Bạn không có quyền xem yêu cầu này", 403);
  }

  return request;
}

/**
 * Helper kiểm tra quyền xử lý bước duyệt hiện tại (Step 1 vs Step 2)
 */
async function assertCanActOnApprovalStep(
  request: {
    requesterId: string | null;
    approverId: string | null;
    currentStep: number;
    totalSteps: number;
    submitRound: number;
    requester: { id: string; managerId: string | null } | null;
    approvalSteps: Array<{ round: number; stepNumber: number; assignedUserId: string | null }>;
  },
  actorId: string,
  role: string,
  extraRoles: string[],
  email: string | null | undefined,
  actionLabel: string
) {
  if (request.requesterId && request.requesterId === actorId) {
    throw new AppError(`Bạn không thể tự ${actionLabel} yêu cầu của chính mình`, 403);
  }

  const isAdminOrStationeryApprover = await isStationeryAdminOrApprover({
    id: actorId,
    role,
    extraRoles,
    email,
  });

  const currentStep = request.currentStep || 1;
  const totalSteps = request.totalSteps || 2;
  const round = request.submitRound || 1;

  if (currentStep >= 2) {
    // Bước 2: chỉ Admin / Quản lý VPP / Hành chính (StationeryAdminOffice)
    if (!isAdminOrStationeryApprover) {
      throw new AppError(`Chỉ Hành chính / Quản lý VPP mới có quyền ${actionLabel} ở Bước 2`, 403);
    }
    return { isAdminOrStationeryApprover, currentStep, totalSteps, round };
  }

  // Bước 1: Quản lý trực tiếp (approverId / managerId / step 1 assignedUserId) hoặc Admin/Quản lý VPP/HC
  const step1 = request.approvalSteps.find((s) => s.round === round && s.stepNumber === 1);
  const isStep1Approver =
    Boolean(request.approverId && request.approverId === actorId) ||
    Boolean(request.requester?.managerId && request.requester.managerId === actorId) ||
    Boolean(step1?.assignedUserId && step1.assignedUserId === actorId);

  if (!isAdminOrStationeryApprover && !isStep1Approver) {
    throw new AppError(`Bạn không có quyền ${actionLabel} yêu cầu này`, 403);
  }

  return { isAdminOrStationeryApprover, currentStep, totalSteps, round };
}

/**
 * 3: Approve request (Luồng duyệt 2 cấp: Bước 1 -> Bước 2; Bước 2 -> APPROVED + trừ kho atomic)
 */
export async function approveStationeryRequest(
  requestId: string,
  actorId: string,
  actorName: string,
  role: string,
  extraRoles: string[] = [],
  email?: string | null
) {
  const request = await prisma.stationeryRequest.findUnique({
    where: { id: requestId },
    include: {
      requester: { select: { id: true, managerId: true } },
      approvalSteps: {
        select: { round: true, stepNumber: true, assignedUserId: true },
      },
    },
  });

  if (!request) throw new AppError("Không tìm thấy yêu cầu", 404);

  const { currentStep, totalSteps, round } = await assertCanActOnApprovalStep(
    request,
    actorId,
    role,
    extraRoles,
    email,
    "phê duyệt"
  );

  if (request.status !== "PENDING_APPROVAL") {
    throw new AppError("Chỉ có thể phê duyệt yêu cầu đang ở trạng thái 'Đang xử lý'", 400);
  }

  const now = new Date();
  const isFinalStep = currentStep >= totalSteps;

  if (!isFinalStep) {
    // ── BƯỚC 1 → BƯỚC 2 (KHÔNG trừ kho ở Bước 1) ─────────────────────────────
    const nextStep = currentStep + 1;
    const updated = await prisma.$transaction(async (tx) => {
      const claimed = await tx.stationeryRequest.updateMany({
        where: {
          id: requestId,
          status: "PENDING_APPROVAL",
          currentStep,
          submitRound: round,
        },
        data: {
          currentStep: nextStep,
          currentStepName: STEP_2_NAME,
        },
      });
      if (claimed.count !== 1) {
        throw new AppError("Yêu cầu đã được xử lý ở bước này trước đó", 409);
      }

      await tx.stationeryApprovalStep.upsert({
        where: {
          requestId_round_stepNumber: { requestId, round, stepNumber: currentStep },
        },
        update: {
          status: "APPROVED",
          actedById: actorId,
          actedByName: actorName,
          actedAt: now,
        },
        create: {
          requestId,
          round,
          stepNumber: currentStep,
          stepName: STEP_1_NAME,
          approverType: "SUPERVISOR",
          assignedUserId: request.approverId || actorId,
          assignedName: request.approverName || request.directSupervisorName || actorName,
          status: "APPROVED",
          actedById: actorId,
          actedByName: actorName,
          actedAt: now,
        },
      });

      await tx.stationeryApprovalStep.upsert({
        where: {
          requestId_round_stepNumber: { requestId, round, stepNumber: nextStep },
        },
        update: {},
        create: {
          requestId,
          round,
          stepNumber: nextStep,
          stepName: STEP_2_NAME,
          approverType: "ADMIN",
          assignedUserId: null,
          assignedName: "Hành chính (StationeryAdminOffice)",
          status: "PENDING",
        },
      });

      const refreshed = await tx.stationeryRequest.findUnique({
        where: { id: requestId },
        include: REQUEST_DETAIL_INCLUDE,
      });
      if (!refreshed) throw new AppError("Không tìm thấy yêu cầu", 404);
      return refreshed;
    });

    // Thông báo nhóm Hành chính (StationeryAdminOffice) cho Bước 2
    const adminOfficeIds = await getAdminOfficeNotifyUserIds([actorId, request.requesterId]);
    for (const officeUserId of adminOfficeIds) {
      await createNotification({
        userId: officeUserId,
        category: "REQUEST",
        type: "STATIONERY_PENDING_APPROVAL",
        targetId: request.id,
        ticketCode: request.requestCode,
        ticketTitle: `Yêu cầu VPP ${request.requestCode} chờ duyệt Bước 2 (Hành chính)`,
        actorName,
        message: `${actorName} đã duyệt Bước 1 cho phiếu VPP ${request.requestCode}. Phiếu đang chờ Hành chính phê duyệt Bước 2/2`,
        linkUrl: `/stationery?id=${request.id}`,
        round,
        stepNumber: nextStep,
      });
    }

    return updated;
  }

  // ── BƯỚC 2 (FINAL) → APPROVED + TRỪ KHO ATOMIC ─────────────────────────────
  const cfg = await getStationeryConfigs();
  const updated = await prisma.$transaction(async (tx) => {
    const claimed = await tx.stationeryRequest.updateMany({
      where: {
        id: requestId,
        status: "PENDING_APPROVAL",
        currentStep,
        submitRound: round,
      },
      data: {
        status: "APPROVED",
        approvedAt: now,
        approverId: actorId,
        approverName: actorName,
        currentStepName: "Đã duyệt",
        deadlineStock: addDays(now, cfg.deadlineStockDays),
        deadlineVendor: addDays(now, cfg.deadlineVendorDays),
      },
    });
    if (claimed.count !== 1) {
      throw new AppError("Yêu cầu đã được xử lý trước đó, không thể phê duyệt lại", 409);
    }

    await tx.stationeryApprovalStep.upsert({
      where: {
        requestId_round_stepNumber: { requestId, round, stepNumber: currentStep },
      },
      update: {
        status: "APPROVED",
        actedById: actorId,
        actedByName: actorName,
        actedAt: now,
      },
      create: {
        requestId,
        round,
        stepNumber: currentStep,
        stepName: currentStep === 1 ? STEP_1_NAME : STEP_2_NAME,
        approverType: currentStep === 1 ? "SUPERVISOR" : "ADMIN",
        assignedUserId: currentStep === 1 ? request.approverId : null,
        assignedName: currentStep === 1 ? request.approverName || actorName : "Hành chính (StationeryAdminOffice)",
        status: "APPROVED",
        actedById: actorId,
        actedByName: actorName,
        actedAt: now,
      },
    });

    // Tự động chuyển các dòng đang PENDING (chưa bị DECLINED) sang APPROVED
    await tx.stationeryRequestItem.updateMany({
      where: {
        requestId,
        OR: [{ itemStatus: null }, { itemStatus: "PENDING" }],
      },
      data: { itemStatus: "APPROVED" },
    });

    const approvedRequest = await tx.stationeryRequest.findUnique({
      where: { id: requestId },
      include: REQUEST_DETAIL_INCLUDE,
    });
    if (!approvedRequest) {
      throw new AppError("Không tìm thấy yêu cầu", 404);
    }

    // Chặn trừ kho trùng (defense-in-depth): chỉ trừ nếu chưa có giao dịch OUT nào cho phiếu này
    const existingOutCount = await tx.stationeryTransaction.count({
      where: { requestId: approvedRequest.id, type: "OUT" },
    });

    if (existingOutCount === 0) {
      // Chỉ trừ kho các dòng KHÔNG bị DECLINED và có số lượng hợp lệ > 0
      const activeItems = approvedRequest.items
        .filter((it) => it.itemStatus !== "DECLINED")
        .map((it) => {
          const allocated =
            it.reuseQuantity != null || it.newQuantity != null
              ? Math.min(it.quantity, Math.max(0, (it.reuseQuantity ?? 0) + (it.newQuantity ?? 0)))
              : it.quantity;
          return { item: it, deductQty: allocated };
        })
        .filter((entry) => entry.deductQty > 0);

      const sortedItemIds = Array.from(
        new Set(activeItems.map((e) => e.item.itemId).filter((id): id is string => Boolean(id)))
      ).sort();
      if (sortedItemIds.length > 0) {
        await tx.$queryRaw`SELECT id FROM stationery_items WHERE id = ANY(${sortedItemIds}::text[]) ORDER BY id FOR UPDATE`;
      }

      for (const { item, deductQty } of activeItems) {
        let balanceAfter: number | null = null;
        if (item.itemId) {
          const dbItem = await tx.stationeryItem.findUnique({
            where: { id: item.itemId },
            select: { id: true, name: true, totalAvailable: true },
          });
          if (dbItem && dbItem.totalAvailable != null) {
            const decremented = await tx.stationeryItem.updateMany({
              where: {
                id: item.itemId,
                totalAvailable: { gte: deductQty },
              },
              data: {
                totalAvailable: { decrement: deductQty },
              },
            });
            if (decremented.count !== 1) {
              throw new AppError(
                `Không thể phê duyệt: vật phẩm "${dbItem.name}" không đủ tồn kho (hiện còn ${dbItem.totalAvailable}, yêu cầu ${deductQty})`,
                400
              );
            }
            const refreshedItem = await tx.stationeryItem.findUnique({
              where: { id: item.itemId },
              select: { totalAvailable: true },
            });
            balanceAfter = refreshedItem?.totalAvailable ?? null;
          }
        }

        await tx.stationeryTransaction.create({
          data: {
            itemId: item.itemId,
            itemCode: item.itemCode,
            itemName: item.itemName,
            type: "OUT",
            quantity: deductQty,
            balanceAfter,
            requestId: approvedRequest.id,
            requestCode: approvedRequest.requestCode,
            reason: `Cấp phát theo phiếu yêu cầu ${approvedRequest.requestCode} (${approvedRequest.userName})`,
            actorId,
            actorName,
          },
        });
      }
    }

    return approvedRequest;
  });

  // Notify requester (đơn PowerApps cũ có thể chưa gắn tài khoản → bỏ qua)
  if (request.requesterId) {
    await createNotification({
      userId: request.requesterId,
      category: "REQUEST",
      type: "STATIONERY_APPROVED",
      targetId: request.id,
      ticketCode: request.requestCode,
      ticketTitle: `Yêu cầu VPP ${request.requestCode} đã được duyệt`,
      actorName,
      message: `Yêu cầu văn phòng phẩm ${request.requestCode} của bạn đã được ${actorName} phê duyệt hoàn tất`,
      linkUrl: `/stationery?id=${request.id}`,
      round,
      stepNumber: currentStep,
    });
  }

  return updated;
}

/**
 * 3: Reject request (chặn trạng thái kết thúc, ghi nhận bước bị từ chối)
 */
export async function rejectStationeryRequest(
  requestId: string,
  actorId: string,
  actorName: string,
  role: string,
  reason?: string,
  extraRoles: string[] = [],
  email?: string | null
) {
  const request = await prisma.stationeryRequest.findUnique({
    where: { id: requestId },
    include: {
      requester: { select: { id: true, managerId: true } },
      approvalSteps: {
        select: { round: true, stepNumber: true, assignedUserId: true },
      },
    },
  });

  if (!request) throw new AppError("Không tìm thấy yêu cầu", 404);

  const { currentStep, round } = await assertCanActOnApprovalStep(
    request,
    actorId,
    role,
    extraRoles,
    email,
    "từ chối"
  );

  if (request.status !== "PENDING_APPROVAL") {
    throw new AppError("Chỉ có thể từ chối yêu cầu đang ở trạng thái 'Đang xử lý'", 400);
  }

  const now = new Date();
  const trimmedReason = reason?.trim() || null;

  const updated = await prisma.$transaction(async (tx) => {
    const claimed = await tx.stationeryRequest.updateMany({
      where: {
        id: requestId,
        status: "PENDING_APPROVAL",
        currentStep,
        submitRound: round,
      },
      data: {
        status: "REJECTED",
        rejectedAt: now,
        rejectReason: trimmedReason,
        approverId: actorId,
        approverName: actorName,
        currentStepName: "Từ chối",
      },
    });
    if (claimed.count !== 1) {
      throw new AppError("Yêu cầu đã được xử lý trước đó, không thể từ chối lại", 409);
    }

    await tx.stationeryApprovalStep.upsert({
      where: {
        requestId_round_stepNumber: { requestId, round, stepNumber: currentStep },
      },
      update: {
        status: "REJECTED",
        actedById: actorId,
        actedByName: actorName,
        comment: trimmedReason,
        actedAt: now,
      },
      create: {
        requestId,
        round,
        stepNumber: currentStep,
        stepName: currentStep === 1 ? STEP_1_NAME : STEP_2_NAME,
        approverType: currentStep === 1 ? "SUPERVISOR" : "ADMIN",
        assignedUserId: currentStep === 1 ? request.approverId : null,
        assignedName: currentStep === 1 ? request.approverName || actorName : "Hành chính (StationeryAdminOffice)",
        status: "REJECTED",
        actedById: actorId,
        actedByName: actorName,
        comment: trimmedReason,
        actedAt: now,
      },
    });

    await tx.stationeryApprovalStep.updateMany({
      where: { requestId, round, status: "PENDING" },
      data: { status: "SKIPPED" },
    });

    const rejectedRequest = await tx.stationeryRequest.findUnique({
      where: { id: requestId },
      include: REQUEST_DETAIL_INCLUDE,
    });
    if (!rejectedRequest) {
      throw new AppError("Không tìm thấy yêu cầu", 404);
    }
    return rejectedRequest;
  });

  if (request.requesterId) {
    await createNotification({
      userId: request.requesterId,
      category: "REQUEST",
      type: "STATIONERY_REJECTED",
      targetId: request.id,
      ticketCode: request.requestCode,
      ticketTitle: `Yêu cầu VPP ${request.requestCode} bị từ chối`,
      actorName,
      message: `Yêu cầu văn phòng phẩm ${request.requestCode} của bạn đã bị từ chối${trimmedReason ? `: ${trimmedReason}` : ""}`,
      linkUrl: `/stationery?id=${request.id}`,
      reason: trimmedReason,
      round,
      stepNumber: currentStep,
    });
  }

  return updated;
}

/**
 * 3: Return request for edits (PENDING_APPROVAL → RETURNED)
 */
export async function returnStationeryRequest(
  requestId: string,
  actorId: string,
  actorName: string,
  role: string,
  reason: string,
  extraRoles: string[] = [],
  email?: string | null
) {
  const trimmedReason = reason?.trim();
  if (!trimmedReason) {
    throw new AppError("Vui lòng nhập lý do yêu cầu chỉnh sửa", 400);
  }

  const request = await prisma.stationeryRequest.findUnique({
    where: { id: requestId },
    include: {
      requester: { select: { id: true, managerId: true } },
      approvalSteps: {
        select: { round: true, stepNumber: true, assignedUserId: true },
      },
    },
  });

  if (!request) throw new AppError("Không tìm thấy yêu cầu", 404);

  const { currentStep, round } = await assertCanActOnApprovalStep(
    request,
    actorId,
    role,
    extraRoles,
    email,
    "trả về chỉnh sửa"
  );

  if (request.status !== "PENDING_APPROVAL") {
    throw new AppError("Chỉ có thể trả về chỉnh sửa yêu cầu đang ở trạng thái 'Đang xử lý'", 400);
  }

  const now = new Date();
  const updated = await prisma.$transaction(async (tx) => {
    const claimed = await tx.stationeryRequest.updateMany({
      where: {
        id: requestId,
        status: "PENDING_APPROVAL",
        currentStep,
        submitRound: round,
      },
      data: {
        status: "RETURNED",
        returnedAt: now,
        returnReason: trimmedReason,
        currentStepName: "Trả về chỉnh sửa",
      },
    });
    if (claimed.count !== 1) {
      throw new AppError("Yêu cầu đã được xử lý trước đó, không thể trả về lại", 409);
    }

    await tx.stationeryApprovalStep.upsert({
      where: {
        requestId_round_stepNumber: { requestId, round, stepNumber: currentStep },
      },
      update: {
        status: "RETURNED",
        actedById: actorId,
        actedByName: actorName,
        comment: trimmedReason,
        actedAt: now,
      },
      create: {
        requestId,
        round,
        stepNumber: currentStep,
        stepName: currentStep === 1 ? STEP_1_NAME : STEP_2_NAME,
        approverType: currentStep === 1 ? "SUPERVISOR" : "ADMIN",
        assignedUserId: currentStep === 1 ? request.approverId : null,
        assignedName: currentStep === 1 ? request.approverName || actorName : "Hành chính (StationeryAdminOffice)",
        status: "RETURNED",
        actedById: actorId,
        actedByName: actorName,
        comment: trimmedReason,
        actedAt: now,
      },
    });

    await tx.stationeryApprovalStep.updateMany({
      where: { requestId, round, status: "PENDING" },
      data: { status: "SKIPPED" },
    });

    const refreshed = await tx.stationeryRequest.findUnique({
      where: { id: requestId },
      include: REQUEST_DETAIL_INCLUDE,
    });
    if (!refreshed) throw new AppError("Không tìm thấy yêu cầu", 404);
    return refreshed;
  });

  if (request.requesterId) {
    await createNotification({
      userId: request.requesterId,
      category: "REQUEST",
      type: "STATIONERY_RETURNED",
      targetId: request.id,
      ticketCode: request.requestCode,
      ticketTitle: `Yêu cầu VPP ${request.requestCode} cần chỉnh sửa`,
      actorName,
      message: `${actorName} đã trả lại phiếu VPP ${request.requestCode} để bạn chỉnh sửa: ${trimmedReason}`,
      linkUrl: `/stationery?id=${request.id}`,
      reason: trimmedReason,
      round,
      stepNumber: currentStep,
    });
  }

  return updated;
}

/**
 * 3: Resubmit returned request (RETURNED → PENDING_APPROVAL, submitRound + 1, reset về Bước 1)
 */
export async function resubmitStationeryRequest(
  requestId: string,
  userId: string,
  input: CreateStationeryRequestInput
) {
  if (!input.area?.trim()) {
    throw new AppError("Vui lòng chọn khu vực (Miền Nam hoặc Miền Bắc)", 400);
  }
  if (!input.purpose?.trim()) {
    throw new AppError("Vui lòng nhập mục đích yêu cầu", 400);
  }

  const existing = await prisma.stationeryRequest.findUnique({
    where: { id: requestId },
    select: {
      id: true,
      requestCode: true,
      requesterId: true,
      status: true,
      submitRound: true,
      approverId: true,
      directSupervisorName: true,
      userName: true,
    },
  });

  if (!existing) throw new AppError("Không tìm thấy yêu cầu", 404);
  if (existing.requesterId !== userId) {
    throw new AppError("Chỉ người tạo đơn mới có quyền chỉnh sửa và nộp lại yêu cầu này", 403);
  }
  if (existing.status !== "RETURNED") {
    throw new AppError("Chỉ có thể nộp lại yêu cầu đang ở trạng thái 'Yêu cầu chỉnh sửa'", 400);
  }

  const [{ totalAmount, requestItemsData }, cfg] = await Promise.all([
    prepareStationeryRequestItems(input.items),
    getStationeryConfigs(),
  ]);
  const oldRound = existing.submitRound || 1;
  const newRound = oldRound + 1;
  const now = new Date();
  const requestType =
    input.requestType === "LATE" || input.requestType === "URGENT" ? input.requestType : "NEW";

  const updated = await prisma.$transaction(async (tx) => {
    const claimed = await tx.stationeryRequest.updateMany({
      where: {
        id: requestId,
        status: "RETURNED",
        submitRound: oldRound,
      },
      data: {
        area: input.area.trim(),
        requestType,
        deadlineStock: addDays(now, cfg.deadlineStockDays),
        deadlineVendor: addDays(now, cfg.deadlineVendorDays),
        address: input.address?.trim() || null,
        floor: input.floor?.trim() || null,
        purpose: input.purpose.trim(),
        mobilePhone: input.mobilePhone?.trim() || undefined,
        attachments: input.attachments !== undefined ? (input.attachments as any) : undefined,
        totalAmount,
        status: "PENDING_APPROVAL",
        currentStep: 1,
        totalSteps: 2,
        submitRound: newRound,
        currentStepName: STEP_1_NAME,
        returnedAt: null,
        returnReason: null,
      },
    });
    if (claimed.count !== 1) {
      throw new AppError("Yêu cầu đã thay đổi trạng thái, không thể nộp lại", 409);
    }

    await tx.stationeryRequestItem.deleteMany({ where: { requestId } });
    await tx.stationeryRequestItem.createMany({
      data: requestItemsData.map((it) => ({ ...it, requestId })),
    });

    await tx.stationeryApprovalStep.createMany({
      data: buildTwoStepApprovalRows(newRound, existing.approverId, existing.directSupervisorName).map(
        (s) => ({ ...s, requestId })
      ),
    });

    const refreshed = await tx.stationeryRequest.findUnique({
      where: { id: requestId },
      include: REQUEST_DETAIL_INCLUDE,
    });
    if (!refreshed) throw new AppError("Không tìm thấy yêu cầu", 404);
    return refreshed;
  });

  if (existing.approverId && existing.approverId !== userId) {
    await createNotification({
      userId: existing.approverId,
      category: "REQUEST",
      type: "STATIONERY_PENDING_APPROVAL",
      targetId: existing.id,
      ticketCode: existing.requestCode,
      ticketTitle: `Yêu cầu VPP ${existing.requestCode} đã được nộp lại (Vòng ${newRound})`,
      actorName: existing.userName,
      message: `${existing.userName} đã chỉnh sửa và nộp lại phiếu VPP ${existing.requestCode} (Vòng ${newRound}) cần bạn phê duyệt Bước 1/2`,
      linkUrl: `/stationery?id=${existing.id}`,
      round: newRound,
      stepNumber: 1,
    });
  }

  return updated;
}

/**
 * 3: Cancel request (PENDING_APPROVAL / RETURNED / APPROVED → CANCELLED)
 * - Nếu hủy đơn đã APPROVED (đã trừ kho): hoàn kho atomic trong cùng $transaction (chặn hoàn trùng).
 */
export async function cancelStationeryRequest(
  requestId: string,
  actorId: string,
  actorName: string,
  role: string,
  reason?: string,
  extraRoles: string[] = [],
  email?: string | null
) {
  const request = await prisma.stationeryRequest.findUnique({
    where: { id: requestId },
    select: {
      id: true,
      requestCode: true,
      requesterId: true,
      userName: true,
      status: true,
      submitRound: true,
    },
  });

  if (!request) throw new AppError("Không tìm thấy yêu cầu", 404);

  const isAdminOrStationeryApprover = await isStationeryAdminOrApprover({
    id: actorId,
    role,
    extraRoles,
    email,
  });
  const isOwner = Boolean(request.requesterId && request.requesterId === actorId);

  if (request.status === "APPROVED") {
    if (!isAdminOrStationeryApprover) {
      throw new AppError("Chỉ Quản trị / Hành chính VPP mới có quyền hủy phiếu đã phê duyệt", 403);
    }
  } else if (request.status === "PENDING_APPROVAL" || request.status === "RETURNED") {
    if (!isOwner && !isAdminOrStationeryApprover) {
      throw new AppError("Bạn không có quyền hủy yêu cầu này", 403);
    }
  } else {
    throw new AppError(
      "Không thể hủy yêu cầu đã ở trạng thái kết thúc (Từ chối / Đã hủy / Hoàn tất)",
      400
    );
  }

  const now = new Date();
  const trimmedReason = reason?.trim() || null;
  const previousStatus = request.status;

  const updated = await prisma.$transaction(async (tx) => {
    const claimed = await tx.stationeryRequest.updateMany({
      where: {
        id: requestId,
        status: previousStatus,
      },
      data: {
        status: "CANCELLED",
        cancelledAt: now,
        cancelledById: actorId,
        cancelledByName: actorName,
        cancelReason: trimmedReason,
        currentStepName: "Đã hủy",
      },
    });
    if (claimed.count !== 1) {
      throw new AppError("Trạng thái yêu cầu vừa thay đổi, không thể hủy", 409);
    }

    await tx.stationeryApprovalStep.updateMany({
      where: { requestId, status: "PENDING" },
      data: { status: "SKIPPED" },
    });

    // Nếu đơn đã APPROVED trước khi hủy → hoàn kho atomic (chỉ hoàn nếu có giao dịch OUT và chưa từng hoàn IN)
    if (previousStatus === "APPROVED") {
      const existingRestoreCount = await tx.stationeryTransaction.count({
        where: { requestId, type: "IN" },
      });
      if (existingRestoreCount === 0) {
        const outTransactions = await tx.stationeryTransaction.findMany({
          where: { requestId, type: "OUT" },
          orderBy: { createdAt: "asc" },
        });
        const sortedItemIds = Array.from(
          new Set(
            outTransactions
              .filter((t) => t.itemId && t.balanceAfter != null && t.quantity > 0)
              .map((t) => t.itemId as string)
          )
        ).sort();
        if (sortedItemIds.length > 0) {
          await tx.$queryRaw`SELECT id FROM stationery_items WHERE id = ANY(${sortedItemIds}::text[]) ORDER BY id FOR UPDATE`;
        }

        for (const outTx of outTransactions) {
          if (!outTx.itemId || outTx.balanceAfter == null || outTx.quantity <= 0) continue;
          const dbItem = await tx.stationeryItem.findUnique({
            where: { id: outTx.itemId },
            select: { id: true, code: true, name: true, totalAvailable: true },
          });
          if (!dbItem || dbItem.totalAvailable == null) continue;

          await tx.stationeryItem.update({
            where: { id: dbItem.id },
            data: { totalAvailable: { increment: outTx.quantity } },
          });
          const afterRestore = await tx.stationeryItem.findUnique({
            where: { id: dbItem.id },
            select: { totalAvailable: true },
          });

          await tx.stationeryTransaction.create({
            data: {
              itemId: dbItem.id,
              itemCode: dbItem.code,
              itemName: dbItem.name,
              type: "IN",
              quantity: outTx.quantity,
              balanceAfter: afterRestore?.totalAvailable ?? null,
              requestId,
              requestCode: request.requestCode,
              reason: `Hoàn kho do hủy phiếu yêu cầu ${request.requestCode}${trimmedReason ? ` (${trimmedReason})` : ""}`,
              actorId,
              actorName,
            },
          });
        }
      }
    }

    const refreshed = await tx.stationeryRequest.findUnique({
      where: { id: requestId },
      include: REQUEST_DETAIL_INCLUDE,
    });
    if (!refreshed) throw new AppError("Không tìm thấy yêu cầu", 404);
    return refreshed;
  });

  if (request.requesterId && request.requesterId !== actorId) {
    await createNotification({
      userId: request.requesterId,
      category: "REQUEST",
      type: "STATIONERY_CANCELLED",
      targetId: request.id,
      ticketCode: request.requestCode,
      ticketTitle: `Yêu cầu VPP ${request.requestCode} đã bị hủy`,
      actorName,
      message: `Phiếu VPP ${request.requestCode} đã được ${actorName} hủy${trimmedReason ? `: ${trimmedReason}` : ""}`,
      linkUrl: `/stationery?id=${request.id}`,
      reason: trimmedReason,
      round: request.submitRound || 1,
    });
  }

  return updated;
}

/**
 * 3: Complete request (APPROVED → COMPLETED, chỉ Admin / Hành chính VPP)
 */
export async function completeStationeryRequest(
  requestId: string,
  actorId: string,
  actorName: string,
  role: string,
  extraRoles: string[] = [],
  email?: string | null
) {
  const isAdminOrStationeryApprover = await isStationeryAdminOrApprover({
    id: actorId,
    role,
    extraRoles,
    email,
  });
  if (!isAdminOrStationeryApprover) {
    throw new AppError("Chỉ Hành chính / Quản lý VPP mới có quyền xác nhận hoàn tất bàn giao", 403);
  }

  const request = await prisma.stationeryRequest.findUnique({
    where: { id: requestId },
    select: { id: true, requestCode: true, requesterId: true, status: true, submitRound: true },
  });
  if (!request) throw new AppError("Không tìm thấy yêu cầu", 404);
  if (request.status !== "APPROVED") {
    throw new AppError("Chỉ có thể xác nhận hoàn tất cho yêu cầu đã được phê duyệt ('Đã duyệt')", 400);
  }

  const now = new Date();
  const updated = await prisma.$transaction(async (tx) => {
    const claimed = await tx.stationeryRequest.updateMany({
      where: { id: requestId, status: "APPROVED" },
      data: {
        status: "COMPLETED",
        completedAt: now,
        currentStepName: "Hoàn tất",
      },
    });
    if (claimed.count !== 1) {
      throw new AppError("Yêu cầu đã thay đổi trạng thái, không thể hoàn tất", 409);
    }

    const refreshed = await tx.stationeryRequest.findUnique({
      where: { id: requestId },
      include: REQUEST_DETAIL_INCLUDE,
    });
    if (!refreshed) throw new AppError("Không tìm thấy yêu cầu", 404);
    return refreshed;
  });

  if (request.requesterId && request.requesterId !== actorId) {
    await createNotification({
      userId: request.requesterId,
      category: "REQUEST",
      type: "STATIONERY_COMPLETED",
      targetId: request.id,
      ticketCode: request.requestCode,
      ticketTitle: `Yêu cầu VPP ${request.requestCode} đã hoàn tất bàn giao`,
      actorName,
      message: `Phiếu VPP ${request.requestCode} của bạn đã được ${actorName} xác nhận hoàn tất bàn giao`,
      linkUrl: `/stationery?id=${request.id}`,
      round: request.submitRound || 1,
    });
  }

  return updated;
}

/**
 * 4: Hành chính / Quản lý VPP / Admin cập nhật phân bổ reuseQuantity / newQuantity / itemStatus từng dòng hàng
 * - Khi PENDING_APPROVAL: cho phép cập nhật reuseQuantity, newQuantity (tổng <= quantity), itemStatus (PENDING/APPROVED/DECLINED), tính lại Total_Price = newQuantity * unitPrice & totalAmount.
 * - Khi APPROVED: khóa số lượng (đã trừ kho), chỉ cho phép cập nhật trạng thái cấp phát itemStatus (APPROVED/COMPLETE_REUSED/COMPLETE_NEW/COMPLETE_ALL) & note.
 */
export async function updateStationeryRequestItems(
  requestId: string,
  actorId: string,
  role: string,
  extraRoles: string[] = [],
  email: string | null | undefined,
  updates: Array<{
    id: string;
    reuseQuantity?: number;
    newQuantity?: number;
    itemStatus?: "PENDING" | "APPROVED" | "DECLINED" | "COMPLETE_REUSED" | "COMPLETE_NEW" | "COMPLETE_ALL";
    note?: string | null;
  }>
) {
  const isAdminOrApprover = await isStationeryAdminOrApprover({
    id: actorId,
    role,
    extraRoles,
    email,
  });
  if (!isAdminOrApprover) {
    throw new AppError("Chỉ Hành chính / Quản lý VPP mới có quyền điều chỉnh từng dòng vật tư", 403);
  }

  return prisma.$transaction(async (tx) => {
    const request = await tx.stationeryRequest.findUnique({
      where: { id: requestId },
      include: { items: true },
    });
    if (!request) throw new AppError("Không tìm thấy yêu cầu", 404);
    if (request.status !== "PENDING_APPROVAL" && request.status !== "APPROVED") {
      throw new AppError("Chỉ có thể cập nhật dòng vật tư khi phiếu đang chờ duyệt hoặc đã duyệt", 400);
    }

    const itemById = new Map(request.items.map((it) => [it.id, it]));
    const updatedLineTotals = new Map<string, number>(request.items.map((it) => [it.id, it.totalPrice]));

    for (const upd of updates) {
      const line = itemById.get(upd.id);
      if (!line) {
        throw new AppError(`Không tìm thấy dòng vật tư (ID: ${upd.id}) trong phiếu này`, 404);
      }

      if (request.status === "APPROVED") {
        // Sau khi duyệt (đã trừ kho), không cho đổi số lượng — chỉ cập nhật trạng thái cấp phát & ghi chú
        if (line.itemStatus === "DECLINED") {
          // Dòng đã bị từ chối trước khi duyệt (không trừ kho, tiền = 0): khóa trạng thái DECLINED, chỉ cho phép sửa ghi chú
          if (upd.itemStatus && upd.itemStatus !== "DECLINED") {
            throw new AppError("Không thể đổi trạng thái dòng đã bị từ chối sau khi phiếu đã duyệt", 400);
          }
          if (upd.note !== undefined) {
            await tx.stationeryRequestItem.update({
              where: { id: line.id },
              data: { note: upd.note?.trim() || null },
            });
          }
          continue;
        }
        const allowedPostApprove = new Set(["APPROVED", "COMPLETE_REUSED", "COMPLETE_NEW", "COMPLETE_ALL"]);
        if (upd.itemStatus && !allowedPostApprove.has(upd.itemStatus)) {
          throw new AppError("Không thể đổi trạng thái dòng đã duyệt sang PENDING/DECLINED", 400);
        }
        await tx.stationeryRequestItem.update({
          where: { id: line.id },
          data: {
            ...(upd.itemStatus ? { itemStatus: upd.itemStatus } : {}),
            ...(upd.note !== undefined ? { note: upd.note?.trim() || null } : {}),
          },
        });
      } else {
        const nextStatus = upd.itemStatus ?? line.itemStatus ?? "PENDING";
        const allowedPreApprove = new Set(["PENDING", "APPROVED", "DECLINED"]);
        if (!allowedPreApprove.has(nextStatus)) {
          throw new AppError("Khi phiếu đang chờ duyệt chỉ chấp nhận trạng thái dòng: PENDING, APPROVED hoặc DECLINED", 400);
        }
        const nextReuse =
          upd.reuseQuantity !== undefined ? Math.floor(Number(upd.reuseQuantity)) : (line.reuseQuantity ?? 0);
        const nextNew =
          upd.newQuantity !== undefined
            ? Math.floor(Number(upd.newQuantity))
            : (line.newQuantity ?? Math.max(0, line.quantity - nextReuse));

        if (nextReuse < 0 || nextNew < 0) {
          throw new AppError("Số lượng tái sử dụng và mua mới phải lớn hơn hoặc bằng 0", 400);
        }
        if (nextReuse + nextNew > line.quantity) {
          throw new AppError(
            `Tổng Tái sử dụng (${nextReuse}) + Mua mới (${nextNew}) của "${line.itemName}" không được vượt quá số lượng đặt (${line.quantity})`,
            400
          );
        }

        // Công thức PowerApps: Total_Price = newQuantity * unitPrice (dòng DECLINED = 0)
        const nextTotalPrice = nextStatus === "DECLINED" ? 0 : nextNew * line.unitPrice;
        updatedLineTotals.set(line.id, nextTotalPrice);

        await tx.stationeryRequestItem.update({
          where: { id: line.id },
          data: {
            reuseQuantity: nextReuse,
            newQuantity: nextNew,
            itemStatus: nextStatus,
            totalPrice: nextTotalPrice,
            ...(upd.note !== undefined ? { note: upd.note?.trim() || null } : {}),
          },
        });
      }
    }

    if (request.status === "PENDING_APPROVAL") {
      const nextRequestTotal = Array.from(updatedLineTotals.values()).reduce((sum, v) => sum + v, 0);
      await tx.stationeryRequest.update({
        where: { id: requestId },
        data: { totalAmount: nextRequestTotal },
      });
    }

    const refreshed = await tx.stationeryRequest.findUnique({
      where: { id: requestId },
      include: REQUEST_DETAIL_INCLUDE,
    });
    if (!refreshed) throw new AppError("Không tìm thấy yêu cầu", 404);
    return refreshed;
  });
}
export interface StockTransactionItemInput {
  itemId: string;
  quantity: number;
  reason?: string;
}

export interface StockTransactionsMultiInput {
  items: StockTransactionItemInput[];
  type: "IN" | "OUT" | "ADJUST";
  reason?: string;
  actorId?: string;
  actorName?: string;
}

export async function createStationeryStockTransactionsMulti(data: StockTransactionsMultiInput) {
  if (!data.items || !Array.isArray(data.items) || data.items.length === 0) {
    throw new AppError("Danh sách mặt hàng giao dịch không được để trống", 400);
  }

  // Validate all items before processing
  for (const it of data.items) {
    if (!it.itemId) throw new AppError("Mỗi dòng giao dịch phải chọn văn phòng phẩm", 400);
    const qty = Number(it.quantity);
    if (isNaN(qty) || (data.type === "ADJUST" ? qty < 0 : qty <= 0)) {
      throw new AppError(
        data.type === "ADJUST"
          ? "Số lượng điều chỉnh phải lớn hơn hoặc bằng 0"
          : "Số lượng giao dịch phải lớn hơn 0",
        400
      );
    }
  }

  return await prisma.$transaction(async (tx) => {
    const createdTransactions = [];

    // Khóa hàng theo thứ tự ID tăng dần (FOR UPDATE) để chặn race condition & deadlock khi nhiều giao dịch chạy đồng thời.
    const sortedItemIds = Array.from(new Set(data.items.map((i) => i.itemId))).sort();
    if (sortedItemIds.length > 0) {
      await tx.$queryRaw`SELECT id FROM stationery_items WHERE id = ANY(${sortedItemIds}::text[]) ORDER BY id FOR UPDATE`;
    }

    for (const it of data.items) {
      const item = await tx.stationeryItem.findUnique({ where: { id: it.itemId } });
      if (!item) {
        throw new AppError(`Không tìm thấy văn phòng phẩm (ID: ${it.itemId})`, 404);
      }

      const qty = Math.floor(Number(it.quantity));
      const currentBalance = item.totalAvailable ?? 0;
      let newBalance = currentBalance;
      if (data.type === "IN") {
        newBalance = currentBalance + qty;
        await tx.stationeryItem.update({
          where: { id: item.id },
          data: { totalAvailable: newBalance },
        });
      } else if (data.type === "OUT") {
        if (currentBalance < qty) {
          throw new AppError(
            `Vật phẩm "${item.name}" không đủ tồn kho để xuất (hiện còn ${currentBalance}, yêu cầu xuất ${qty})`,
            400
          );
        }
        const dec = await tx.stationeryItem.updateMany({
          where: { id: item.id, totalAvailable: { gte: qty } },
          data: { totalAvailable: { decrement: qty } },
        });
        if (dec.count !== 1) {
          throw new AppError(
            `Vật phẩm "${item.name}" không đủ tồn kho để xuất (vừa thay đổi bởi giao dịch khác)`,
            409
          );
        }
        newBalance = currentBalance - qty;
      } else if (data.type === "ADJUST") {
        newBalance = qty;
        await tx.stationeryItem.update({
          where: { id: item.id },
          data: { totalAvailable: newBalance },
        });
      }

      const fallbackReason =
        data.type === "IN"
          ? "Nhập kho văn phòng phẩm"
          : data.type === "OUT"
          ? "Xuất kho văn phòng phẩm"
          : "Điều chỉnh số lượng tồn kho";

      const finalReason = it.reason?.trim() || data.reason?.trim() || fallbackReason;

      const created = await tx.stationeryTransaction.create({
        data: {
          itemId: item.id,
          itemCode: item.code,
          itemName: item.name,
          type: data.type,
          // ADJUST: lưu số chênh lệch (mới - cũ) thay vì tồn mới; IN/OUT giữ số lượng nhập/xuất.
          quantity: data.type === "ADJUST" ? newBalance - currentBalance : qty,
          balanceAfter: newBalance,
          reason: finalReason,
          actorId: data.actorId || null,
          actorName: data.actorName || "Hệ thống",
        },
      });

      createdTransactions.push(created);
    }

    return {
      count: createdTransactions.length,
      transactions: createdTransactions,
    };
  });
}

export async function createStationeryStockTransaction(data: {
  itemId: string;
  type: "IN" | "OUT" | "ADJUST";
  quantity: number;
  reason?: string;
  actorId?: string;
  actorName?: string;
}) {
  const result = await createStationeryStockTransactionsMulti({
    items: [{ itemId: data.itemId, quantity: data.quantity, reason: data.reason }],
    type: data.type,
    reason: data.reason,
    actorId: data.actorId,
    actorName: data.actorName,
  });
  return result.transactions[0];
}

export async function listStationeryTransactions(query: {
  type?: string;
  search?: string;
  itemId?: string;
  page?: number;
  limit?: number;
}) {
  const page = Math.max(1, Number(query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(query.limit) || 20));
  const skip = (page - 1) * limit;

  const where: any = {};
  if (query.type && query.type !== "ALL") {
    where.type = query.type;
  }
  if (query.itemId) {
    where.itemId = query.itemId;
  }
  if (query.search?.trim()) {
    const q = query.search.trim();
    where.OR = [
      { itemName: { contains: q, mode: "insensitive" } },
      { itemCode: { contains: q, mode: "insensitive" } },
      { requestCode: { contains: q, mode: "insensitive" } },
      { reason: { contains: q, mode: "insensitive" } },
      { actorName: { contains: q, mode: "insensitive" } },
    ];
  }

  const [total, transactions] = await Promise.all([
    prisma.stationeryTransaction.count({ where }),
    prisma.stationeryTransaction.findMany({
      where,
      skip,
      take: limit,
      orderBy: { createdAt: "desc" },
      include: {
        item: {
          select: {
            id: true,
            code: true,
            name: true,
            unit: true,
            category: true,
            unitPrice: true,
            totalAvailable: true,
          },
        },
      },
    }),
  ]);

  return {
    transactions,
    total,
    page,
    limit,
    totalPages: Math.ceil(total / limit),
  };
}

