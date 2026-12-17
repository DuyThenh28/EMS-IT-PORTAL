/**
 * PHIẾU KHO — nhập / trả nhà cung cấp / nhận lại, nhiều dòng trong MỘT lần lưu.
 *
 * Mỗi dòng phiếu sinh một giao dịch kho (refType "STOCK_DOC", refId = id phiếu),
 * nên tồn vẫn là tổng giao dịch (BR-51) và các báo cáo cũ không đổi.
 *
 * SỬA SAI = HUỶ PHIẾU: ghi giao dịch ĐẢO NGƯỢC từng dòng (trxType VOID) kèm lý do,
 * phiếu chuyển VOIDED. Không sửa / xoá giao dịch đã ghi. "Huỷ & tạo lại" ở giao
 * diện chỉ là huỷ rồi mở sẵn phiếu mới với số cũ; phiếu mới trỏ ngược qua
 * `replacedById` của phiếu cũ.
 *
 * Mọi thao tác KIỂM TỒN CẢ PHIẾU trước khi ghi: thiếu ở đâu báo hết một lần, không
 * ghi nửa phiếu.
 */
import type { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { AppError } from "../lib/app-error";
import { STOCK_DOC_TYPE, STOCK_TRX_TYPE, type StockDocType, type StockTrxType } from "../lib/uniform-constants";
import { getQuantityOnHand, recordTransaction } from "./uniform-stock.service";

export const STOCK_DOC_REF = "STOCK_DOC";

const DOC_META: Record<StockDocType, { prefix: string; trxType: StockTrxType; sign: 1 | -1; label: string }> = {
  RECEIPT: { prefix: "PNK", trxType: STOCK_TRX_TYPE.RECEIPT, sign: 1, label: "Phiếu nhập kho" },
  SUPPLIER_RETURN: { prefix: "PXT", trxType: STOCK_TRX_TYPE.SUPPLIER_RETURN, sign: -1, label: "Phiếu trả nhà cung cấp" },
  SITE_RETURN: { prefix: "PNL", trxType: STOCK_TRX_TYPE.RETURN, sign: 1, label: "Phiếu nhận lại" },
  // Kiểm kê: quantity của dòng là CHÊNH LỆCH có dấu (đếm − sổ) ⇒ sign 1.
  STOCKTAKE: { prefix: "PKK", trxType: STOCK_TRX_TYPE.ADJUST, sign: 1, label: "Phiếu kiểm kê" },
};

export function docLabel(type: string): string {
  return DOC_META[type as StockDocType]?.label ?? "Phiếu kho";
}

export interface DocumentLineInput {
  itemId: string;
  sizeId: string | null;
  quantity: number;
  /** Kiểm kê: số đếm thực tế. */
  countedQty?: number | null;
}

export interface CreateDocumentInput {
  docType: StockDocType;
  docDate: Date;
  supplierId?: string | null;
  returnFrom?: string | null;
  invoiceNo?: string | null;
  note?: string | null;
  lines: DocumentLineInput[];
  createdById: string;
  /** "Huỷ & tạo lại": phiếu cũ mà phiếu này thay thế. */
  replacesId?: string | null;
  /**
   * Có lý do ⇒ phiếu cũ (còn hiệu lực) được huỷ NGAY TRONG transaction lập phiếu mới (12/10/2026).
   * Trước đây huỷ trước rồi mới mở phiếu mới: HC đóng hộp là phiếu cũ mất mà không có phiếu thay.
   */
  replaceReason?: string | null;
}

/** Gộp dòng trùng (cùng món × size), bỏ dòng 0. */
function mergeLines(lines: DocumentLineInput[]): DocumentLineInput[] {
  const map = new Map<string, DocumentLineInput>();
  for (const l of lines) {
    if (!l.quantity) continue;
    const key = `${l.itemId}::${l.sizeId ?? "_"}`;
    const cur = map.get(key) ?? { itemId: l.itemId, sizeId: l.sizeId, quantity: 0 };
    cur.quantity += l.quantity;
    map.set(key, cur);
  }
  return [...map.values()].filter((l) => l.quantity > 0);
}

/** Số phiếu: PNK-260928-001 — đếm theo loại + ngày phiếu. */
async function nextCode(tx: Prisma.TransactionClient, docType: StockDocType, docDate: Date): Promise<string> {
  const d = docDate;
  const ymd = `${String(d.getFullYear()).slice(2)}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
  const prefix = `${DOC_META[docType].prefix}-${ymd}-`;
  const last = await tx.uniformStockDocument.findFirst({
    where: { code: { startsWith: prefix } },
    orderBy: { code: "desc" },
    select: { code: true },
  });
  const seq = last ? Number(last.code.slice(prefix.length)) + 1 : 1;
  return `${prefix}${String(seq).padStart(3, "0")}`;
}

/**
 * Kiểm tồn cho cả loạt thay đổi (đã có dấu). Thiếu ở đâu gom hết vào MỘT lỗi —
 * HC sửa một lần, không phải bấm lưu rồi mới biết từng size.
 */
async function assertBatchNotNegative(
  tx: Prisma.TransactionClient,
  deltas: { itemId: string; sizeId: string | null; delta: number }[],
): Promise<void> {
  const shortages: string[] = [];
  for (const d of deltas) {
    if (d.delta >= 0) continue;
    const onHand = await getQuantityOnHand(tx, d.itemId, d.sizeId);
    if (onHand + d.delta < 0) {
      const [item, size] = await Promise.all([
        tx.uniformItem.findUnique({ where: { id: d.itemId }, select: { name: true } }),
        d.sizeId ? tx.uniformSize.findUnique({ where: { id: d.sizeId }, select: { code: true } }) : null,
      ]);
      shortages.push(`${item?.name ?? d.itemId}${size ? ` size ${size.code}` : ""}: cần ${-d.delta}, còn ${onHand}`);
    }
  }
  if (shortages.length) {
    throw new AppError(`Không đủ tồn kho — ${shortages.join(" · ")}`, 409);
  }
}

async function assertLinesValid(tx: Prisma.TransactionClient, lines: DocumentLineInput[]) {
  const items = await tx.uniformItem.findMany({
    where: { id: { in: [...new Set(lines.map((l) => l.itemId))] } },
    include: { sizes: { select: { id: true } } },
  });
  const byId = new Map(items.map((i) => [i.id, i]));
  for (const l of lines) {
    const item = byId.get(l.itemId);
    if (!item || !item.isActive) throw new AppError("Có vật phẩm không tồn tại hoặc đã ngừng dùng", 400);
    if (item.hasSize && !item.sizes.some((s) => s.id === l.sizeId)) {
      throw new AppError(`${item.name}: size không hợp lệ`, 400);
    }
    if (!item.hasSize && l.sizeId) throw new AppError(`${item.name} không quản lý theo size`, 400);
  }
}

/**
 * KIỂM KÊ: HC nhập số ĐẾM THỰC TẾ từng ô. Hệ thống đọc số trên sổ ngay trong
 * transaction, ghi dòng (sổ · đếm · chênh) và chỉ sinh giao dịch ADJUST cho ô lệch.
 * Ô khớp vẫn lưu dòng để phiếu in ra chứng minh đã đếm.
 */
async function createStocktake(input: CreateDocumentInput) {
  const counted = new Map<string, DocumentLineInput>();
  for (const l of input.lines) {
    if (l.countedQty === null || l.countedQty === undefined) continue;
    counted.set(`${l.itemId}::${l.sizeId ?? "_"}`, l);
  }
  const lines = [...counted.values()];
  if (lines.length === 0) throw new AppError("Nhập số đếm thực tế cho ít nhất một ô", 400);
  if (!input.note?.trim()) throw new AppError("Ghi đợt / lý do kiểm kê", 400);

  return prisma.$transaction(async (tx) => {
    await assertLinesValid(tx, lines);
    const rows = [];
    for (const l of lines) {
      const systemQty = await getQuantityOnHand(tx, l.itemId, l.sizeId);
      rows.push({ itemId: l.itemId, sizeId: l.sizeId, systemQty, countedQty: l.countedQty!, quantity: l.countedQty! - systemQty });
    }
    const code = await nextCode(tx, STOCK_DOC_TYPE.STOCKTAKE, input.docDate);
    const doc = await tx.uniformStockDocument.create({
      data: {
        code,
        docType: STOCK_DOC_TYPE.STOCKTAKE,
        docDate: input.docDate,
        note: input.note!.trim(),
        createdById: input.createdById,
        lines: { create: rows },
      },
    });
    for (const r of rows) {
      if (r.quantity === 0) continue;
      await recordTransaction(tx, {
        itemId: r.itemId,
        sizeId: r.sizeId,
        trxType: STOCK_TRX_TYPE.ADJUST,
        quantity: r.quantity,
        refType: STOCK_DOC_REF,
        refId: doc.id,
        trxDate: input.docDate,
        createdById: input.createdById,
        note: `${code}: sổ ${r.systemQty} → đếm ${r.countedQty}`,
      });
    }
    if (input.replacesId) {
      await tx.uniformStockDocument.updateMany({
        where: { id: input.replacesId, status: "VOIDED", replacedById: null },
        data: { replacedById: doc.id },
      });
    }
    return doc;
  });
}

export async function createDocument(input: CreateDocumentInput) {
  const meta = DOC_META[input.docType];
  if (!meta) throw new AppError("Loại phiếu không hợp lệ", 400);
  if (input.docType === STOCK_DOC_TYPE.STOCKTAKE) {
    if (input.replaceReason) throw new AppError("Phiếu kiểm kê không tạo lại được — lập phiếu kiểm kê mới", 400);
    return createStocktake(input);
  }
  const lines = mergeLines(input.lines);
  if (lines.length === 0) throw new AppError("Phiếu chưa có dòng nào có số lượng", 400);
  // HC 03/10/2026: bỏ quản lý nhà cung cấp ⇒ phiếu nhập không bắt chọn NCC nữa.
  // Trả NCC (không còn trên giao diện) vẫn cần biết trả cho ai.
  if (input.docType === STOCK_DOC_TYPE.SUPPLIER_RETURN && !input.supplierId) {
    throw new AppError("Chọn nhà cung cấp", 400);
  }
  if (input.docType === STOCK_DOC_TYPE.SITE_RETURN && !input.returnFrom?.trim()) {
    throw new AppError("Ghi rõ nhận lại từ công trường / người nào", 400);
  }

  return prisma.$transaction(async (tx) => {
    await assertLinesValid(tx, lines);
    // Huỷ & tạo lại: đảo phiếu cũ trước (chưa kiểm tồn), rồi kiểm tồn SAU CÙNG trên kết quả ròng —
    // phiếu nhập 10 đã cấp đi 2 vẫn sửa được thành 8, chỉ chặn khi phiếu mới ít hơn phần đã cấp.
    const reversedKeys = input.replacesId && input.replaceReason
      ? await reverseDocument(tx, input.replacesId, input.replaceReason, input.createdById)
      : [];
    if (input.supplierId) {
      const sup = await tx.uniformSupplier.findUnique({ where: { id: input.supplierId } });
      if (!sup) throw new AppError("Nhà cung cấp không tồn tại", 400);
    }
    await assertBatchNotNegative(tx, lines.map((l) => ({ ...l, delta: meta.sign * l.quantity })));

    const code = await nextCode(tx, input.docType, input.docDate);
    const doc = await tx.uniformStockDocument.create({
      data: {
        code,
        docType: input.docType,
        docDate: input.docDate,
        supplierId: input.supplierId ?? null,
        returnFrom: input.returnFrom?.trim() || null,
        invoiceNo: input.invoiceNo?.trim() || null,
        note: input.note?.trim() || null,
        createdById: input.createdById,
        lines: { create: lines.map((l) => ({ itemId: l.itemId, sizeId: l.sizeId, quantity: l.quantity })) },
      },
    });
    for (const l of lines) {
      await recordTransaction(tx, {
        itemId: l.itemId,
        sizeId: l.sizeId,
        trxType: meta.trxType,
        quantity: l.quantity,
        refType: STOCK_DOC_REF,
        refId: doc.id,
        trxDate: input.docDate,
        createdById: input.createdById,
        note: code,
      });
    }
    await assertOnHandNotNegative(tx, reversedKeys, "Phiếu mới ít hơn số hàng của phiếu cũ đã cấp đi");
    if (input.replacesId) {
      await tx.uniformStockDocument.updateMany({
        where: { id: input.replacesId, status: "VOIDED", replacedById: null },
        data: { replacedById: doc.id },
      });
    }
    return doc;
  });
}

/**
 * Lập phiếu cho giao dịch ĐÃ GHI ở luồng khác (trả kho từ yêu cầu — 03/11/2026): chỉ tạo phiếu + dòng,
 * KHÔNG ghi giao dịch kho; bên gọi tự chuyển giao dịch sang phiếu này.
 */
export async function createLinkedDocument(
  tx: Prisma.TransactionClient,
  input: Pick<CreateDocumentInput, "docType" | "docDate" | "returnFrom" | "note" | "createdById"> & { lines: DocumentLineInput[] },
) {
  const code = await nextCode(tx, input.docType, input.docDate);
  return tx.uniformStockDocument.create({
    data: {
      code,
      docType: input.docType,
      docDate: input.docDate,
      returnFrom: input.returnFrom ?? null,
      note: input.note ?? null,
      createdById: input.createdById,
      lines: { create: input.lines.map((l) => ({ itemId: l.itemId, sizeId: l.sizeId, quantity: l.quantity })) },
    },
  });
}

/** Phiếu tự tạo khi HC nhận lại đồ trả kho — huỷ phiếu không hoàn tác được số đã nhận của người trả. */
async function assertNotHandbackDocument(tx: Prisma.TransactionClient, id: string) {
  if (await tx.uniformHandback.count({ where: { stockDocumentId: id } })) {
    throw new AppError("Phiếu này tự tạo khi P.HC xác nhận nhận lại đồ trả kho từ yêu cầu — không huỷ / tạo lại được ở đây.", 409);
  }
}

/**
 * Đảo một phiếu còn hiệu lực trong transaction đang mở, KHÔNG kiểm tồn (bên gọi tự kiểm).
 * Chuyển trạng thái có điều kiện POSTED → VOIDED: hai lệnh huỷ đồng thời không đảo hai lần.
 * Trả về các ô (món × size) bị đổi tồn.
 */
async function reverseDocument(tx: Prisma.TransactionClient, id: string, reason: string, actorId: string) {
  await assertNotHandbackDocument(tx, id);
  const claimed = await tx.uniformStockDocument.updateMany({
    where: { id, status: "POSTED" },
    data: { status: "VOIDED", voidReason: reason, voidedAt: new Date(), voidedById: actorId },
  });
  if (claimed.count === 0) {
    const exists = await tx.uniformStockDocument.findUnique({ where: { id }, select: { id: true } });
    throw new AppError(exists ? "Phiếu đã huỷ trước đó" : "Không tìm thấy phiếu", exists ? 409 : 404);
  }
  const doc = await tx.uniformStockDocument.findUniqueOrThrow({ where: { id }, include: { lines: true } });
  const meta = DOC_META[doc.docType as StockDocType];
  const reversals = doc.lines
    .map((l) => ({ itemId: l.itemId, sizeId: l.sizeId, delta: -meta.sign * l.quantity }))
    .filter((r) => r.delta !== 0);
  for (const r of reversals) {
    await recordTransaction(tx, {
      itemId: r.itemId,
      sizeId: r.sizeId,
      trxType: STOCK_TRX_TYPE.VOID,
      quantity: r.delta,
      refType: STOCK_DOC_REF,
      refId: doc.id,
      createdById: actorId,
      note: `Huỷ ${doc.code}: ${reason}`,
      skipStockCheck: true, // bên gọi kiểm tồn: voidDocument kiểm trước, tạo lại kiểm ròng ở cuối
    });
  }
  return reversals.map(({ itemId, sizeId }) => ({ itemId, sizeId }));
}

/** Kiểm tồn HIỆN TẠI (trong transaction) của các ô không âm; âm ở đâu gom hết vào một lỗi. */
async function assertOnHandNotNegative(
  tx: Prisma.TransactionClient,
  keys: { itemId: string; sizeId: string | null }[],
  why: string,
): Promise<void> {
  const shortages: string[] = [];
  const seen = new Set<string>();
  for (const k of keys) {
    const key = `${k.itemId}::${k.sizeId ?? "_"}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const onHand = await getQuantityOnHand(tx, k.itemId, k.sizeId);
    if (onHand >= 0) continue;
    const [item, size] = await Promise.all([
      tx.uniformItem.findUnique({ where: { id: k.itemId }, select: { name: true } }),
      k.sizeId ? tx.uniformSize.findUnique({ where: { id: k.sizeId }, select: { code: true } }) : null,
    ]);
    shortages.push(`${item?.name ?? k.itemId}${size ? ` size ${size.code}` : ""}: thiếu ${-onHand}`);
  }
  if (shortages.length) throw new AppError(`${why} — ${shortages.join(" · ")}`, 409);
}

/** Huỷ phiếu: giao dịch đảo ngược từng dòng + lý do. Chặn nếu làm tồn âm. */
export async function voidDocument(id: string, reason: string, actorId: string) {
  return prisma.$transaction(async (tx) => {
    const doc = await tx.uniformStockDocument.findUnique({ where: { id }, include: { lines: true } });
    if (!doc) throw new AppError("Không tìm thấy phiếu", 404);
    if (doc.status === "VOIDED") throw new AppError("Phiếu đã huỷ trước đó", 409);
    await assertNotHandbackDocument(tx, id);
    const meta = DOC_META[doc.docType as StockDocType];

    const reversals = doc.lines
      .map((l) => ({ itemId: l.itemId, sizeId: l.sizeId, delta: -meta.sign * l.quantity }))
      .filter((r) => r.delta !== 0);
    try {
      await assertBatchNotNegative(tx, reversals);
    } catch (err) {
      if (err instanceof AppError) {
        throw new AppError(
          `${err.message}. Hàng của phiếu đã được cấp đi — không huỷ hẳn được. Dùng "Huỷ & tạo lại" để sửa số (phiếu mới vẫn phải đủ phần đã cấp).`,
          409,
        );
      }
      throw err;
    }

    await reverseDocument(tx, id, reason, actorId);
    return tx.uniformStockDocument.findUniqueOrThrow({ where: { id } });
  });
}

const DOC_INCLUDE = {
  supplier: { select: { id: true, name: true, taxCode: true, phone: true } },
  lines: {
    include: {
      item: { select: { id: true, name: true, unit: true, sortOrder: true, hasSize: true } },
      size: { select: { id: true, code: true, sortOrder: true } },
    },
  },
} satisfies Prisma.UniformStockDocumentInclude;

async function userNames(ids: (string | null)[]) {
  const list = [...new Set(ids.filter((x): x is string => !!x))];
  const users = list.length ? await prisma.user.findMany({ where: { id: { in: list } }, select: { id: true, name: true } }) : [];
  return new Map(users.map((u) => [u.id, u.name]));
}

function sortLines<T extends { item: { sortOrder: number }; size: { sortOrder: number } | null }>(lines: T[]): T[] {
  return [...lines].sort((a, b) => a.item.sortOrder - b.item.sortOrder || (a.size?.sortOrder ?? 0) - (b.size?.sortOrder ?? 0));
}

export async function getDocument(id: string) {
  const doc = await prisma.uniformStockDocument.findUnique({ where: { id }, include: DOC_INCLUDE });
  if (!doc) return null;
  const [names, replacedBy, replaces, handbacks] = await Promise.all([
    userNames([doc.createdById, doc.voidedById]),
    doc.replacedById
      ? prisma.uniformStockDocument.findUnique({ where: { id: doc.replacedById }, select: { id: true, code: true } })
      : null,
    prisma.uniformStockDocument.findFirst({ where: { replacedById: doc.id }, select: { id: true, code: true } }),
    prisma.uniformHandback.findMany({
      where: { stockDocumentId: doc.id },
      select: { requestLine: { select: { employeeName: true, uniformRequest: { select: { id: true, code: true } } } } },
    }),
  ]);
  // Phiếu tự tạo từ trả kho: các yêu cầu gốc (bấm mở được), không cho huỷ.
  const sourceRequests = [...new Map(handbacks.map((h) => [h.requestLine.uniformRequest.id, {
    id: h.requestLine.uniformRequest.id, code: h.requestLine.uniformRequest.code, employeeName: h.requestLine.employeeName,
  }])).values()];
  return {
    ...doc,
    label: docLabel(doc.docType),
    lines: sortLines(doc.lines),
    totalQuantity: doc.lines.reduce((s, l) => s + l.quantity, 0),
    createdByName: names.get(doc.createdById) ?? null,
    voidedByName: doc.voidedById ? names.get(doc.voidedById) ?? null : null,
    replacedBy,
    replaces,
    sourceRequests,
  };
}

export async function listDocuments(filter: { docType?: string; from?: Date; to?: Date; limit?: number; itemId?: string } = {}) {
  const where: Prisma.UniformStockDocumentWhereInput = {};
  if (filter.docType) where.docType = filter.docType;
  // Phiếu có món này (trang Kho: bấm số "Nhập" của một món ⇒ các phiếu đã nhập món đó — 09/10/2026).
  if (filter.itemId) where.lines = { some: { itemId: filter.itemId } };
  if (filter.from || filter.to) where.docDate = { ...(filter.from ? { gte: filter.from } : {}), ...(filter.to ? { lte: filter.to } : {}) };
  const rows = await prisma.uniformStockDocument.findMany({
    where,
    include: { supplier: { select: { name: true } }, lines: { select: { quantity: true, itemId: true } } },
    orderBy: [{ docDate: "desc" }, { createdAt: "desc" }],
    take: Math.min(Math.max(filter.limit ?? 50, 1), 200),
  });
  const names = await userNames(rows.map((r) => r.createdById));
  return rows.map((r) => ({
    id: r.id,
    code: r.code,
    docType: r.docType,
    label: docLabel(r.docType),
    docDate: r.docDate,
    status: r.status,
    supplierName: r.supplier?.name ?? null,
    returnFrom: r.returnFrom,
    invoiceNo: r.invoiceNo,
    lineCount: r.lines.length,
    totalQuantity: r.lines.reduce((s, l) => s + l.quantity, 0),
    /** Số lượng của riêng món đang lọc (null khi không lọc theo món). */
    itemQuantity: filter.itemId ? r.lines.filter((l) => l.itemId === filter.itemId).reduce((s, l) => s + l.quantity, 0) : null,
    createdByName: names.get(r.createdById) ?? null,
  }));
}

// ─── Nhà cung cấp ────────────────────────────────────────────────────────────

export function listSuppliers() {
  return prisma.uniformSupplier.findMany({ where: { isActive: true }, orderBy: { name: "asc" } });
}

export async function createSupplier(input: { name: string; taxCode?: string | null; phone?: string | null }, actorId: string) {
  const name = input.name.trim().replace(/\s+/g, " ");
  const existing = await prisma.uniformSupplier.findFirst({ where: { name: { equals: name, mode: "insensitive" } } });
  if (existing) {
    // Gõ lại tên đã có (khác hoa/thường) ⇒ dùng lại, không tạo trùng.
    if (!existing.isActive) return prisma.uniformSupplier.update({ where: { id: existing.id }, data: { isActive: true } });
    return existing;
  }
  return prisma.uniformSupplier.create({
    data: { name, taxCode: input.taxCode?.trim() || null, phone: input.phone?.trim() || null, createdById: actorId },
  });
}
