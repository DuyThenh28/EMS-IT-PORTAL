/**
 * SỔ KHO ĐỒNG PHỤC — BR-50 → BR-52.
 *
 * ┌─────────────────────────────────────────────────────────────────────────┐
 * │ uniform_stock_transactions là BẢNG GHI DUY NHẤT của mọi biến động kho.   │
 * │ Tồn kho = TỔNG quantity của các giao dịch. Không có bảng số dư, không có │
 * │ chỗ nào sửa thẳng số tồn (BR-51).                                        │
 * └─────────────────────────────────────────────────────────────────────────┘
 *
 * Quy ước dấu: quantity > 0 làm TĂNG tồn, quantity < 0 làm GIẢM tồn.
 * Tồn quản lý theo Item × Size, không gộp theo Item (BR-50) — "còn 10 áo" là vô
 * nghĩa nếu 10 cái đó đều size S mà người cần là size XL.
 */
import { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { AppError } from "../lib/app-error";
import { STOCK_OUTBOUND_TYPES, STOCK_TRX_TYPE, type StockTrxType } from "../lib/uniform-constants";
import { fiscalYearOf, fiscalYearsRange } from "../lib/uniform-fiscal-year";

// ─── Logic thuần (test được, không cần DB) ───────────────────────────────────

/**
 * Chuẩn hoá dấu của quantity theo loại giao dịch.
 *
 * Người dùng nhập số dương ("xuất 5 cái"), hệ thống tự quy ra dấu. Nhận cả số âm
 * do người gọi truyền sẵn để không phụ thuộc thứ tự — ADJUST là loại duy nhất
 * được phép mang dấu tuỳ ý (kiểm kê có thể tăng hoặc giảm).
 */
export function signedQuantity(trxType: StockTrxType, rawQuantity: number): number {
  if (!Number.isInteger(rawQuantity)) {
    throw new AppError("Số lượng phải là số nguyên", 400);
  }
  if (trxType === STOCK_TRX_TYPE.ADJUST || trxType === STOCK_TRX_TYPE.VOID) {
    if (rawQuantity === 0) throw new AppError("Điều chỉnh kiểm kê phải khác 0", 400);
    return rawQuantity;
  }
  const magnitude = Math.abs(rawQuantity);
  if (magnitude === 0) throw new AppError("Số lượng phải lớn hơn 0", 400);
  return STOCK_OUTBOUND_TYPES.includes(trxType) ? -magnitude : magnitude;
}

/**
 * BR-52: không cho tồn kho xuống âm.
 * Trả về thông báo lỗi kèm SỐ TỒN THỰC TẾ — người dùng cần biết còn bao nhiêu để
 * quyết định cấp từng phần, chứ không phải chỉ nhận được "không đủ hàng".
 */
export function assertStockNotNegative(
  current: number,
  delta: number,
  label: string,
): void {
  const after = current + delta;
  if (after < 0) {
    throw new AppError(
      `Không đủ tồn kho cho ${label}: cần ${Math.abs(delta)}, hiện chỉ còn ${current}.`,
      409,
    );
  }
}

export interface StockKey {
  itemId: string;
  sizeId: string | null;
}

/** Khoá gộp Item × Size để đối chiếu trong bộ nhớ. */
export function stockKeyOf(key: StockKey): string {
  return `${key.itemId}::${key.sizeId ?? "_"}`;
}

/** Cộng dồn danh sách giao dịch thành bảng tồn. Dùng cho cả báo cáo lẫn kiểm thử. */
export function aggregateBalance(
  transactions: ReadonlyArray<{ itemId: string; sizeId: string | null; quantity: number }>,
): Map<string, number> {
  const balance = new Map<string, number>();
  for (const trx of transactions) {
    const key = stockKeyOf(trx);
    balance.set(key, (balance.get(key) ?? 0) + trx.quantity);
  }
  return balance;
}

// ─── Truy vấn tồn kho ────────────────────────────────────────────────────────

export interface StockBalanceRow {
  itemId: string;
  itemCode: string;
  itemName: string;
  sizeId: string | null;
  sizeCode: string | null;
  quantity: number;
}

/**
 * Tồn kho hiện tại theo Item × Size.
 * Luôn tính bằng groupBy trên bảng giao dịch — đây là cách duy nhất đảm bảo
 * "số tồn luôn bằng tổng các giao dịch" (BR-51).
 */
export async function getStockBalance(filter: { itemId?: string } = {}): Promise<StockBalanceRow[]> {
  // Món đã ngừng dùng (isActive=false, VD áo gộp hai giới, đồ bảo hộ) không còn quản lý ở kho.
  const where: Prisma.UniformStockTransactionWhereInput = { item: { isActive: true } };
  if (filter.itemId) where.itemId = filter.itemId;

  const grouped = await prisma.uniformStockTransaction.groupBy({
    by: ["itemId", "sizeId"],
    where,
    _sum: { quantity: true },
  });

  const itemIds = [...new Set(grouped.map((g) => g.itemId))];
  const sizeIds = [...new Set(grouped.map((g) => g.sizeId).filter((x): x is string => !!x))];

  const [items, sizes] = await Promise.all([
    prisma.uniformItem.findMany({ where: { id: { in: itemIds } }, select: { id: true, code: true, name: true } }),
    sizeIds.length
      ? prisma.uniformSize.findMany({ where: { id: { in: sizeIds } }, select: { id: true, code: true, sortOrder: true } })
      : Promise.resolve([] as { id: string; code: string; sortOrder: number }[]),
  ]);

  const itemMap = new Map(items.map((i) => [i.id, i]));
  const sizeMap = new Map(sizes.map((s) => [s.id, s]));

  return grouped
    .map((g) => ({
      itemId: g.itemId,
      itemCode: itemMap.get(g.itemId)?.code ?? g.itemId,
      itemName: itemMap.get(g.itemId)?.name ?? g.itemId,
      sizeId: g.sizeId,
      sizeCode: g.sizeId ? sizeMap.get(g.sizeId)?.code ?? null : null,
      quantity: g._sum.quantity ?? 0,
      _sizeOrder: g.sizeId ? sizeMap.get(g.sizeId)?.sortOrder ?? 0 : -1,
    }))
    .sort((a, b) => a.itemName.localeCompare(b.itemName) || a._sizeOrder - b._sizeOrder)
    .map(({ _sizeOrder, ...row }) => row);
}

/**
 * TỒN KHO THEO NĂM TÀI CHÍNH — HC 22/09/2026 ("TỒN KHO ĐP theo FY").
 *
 * HC muốn đọc đúng ba con số cho mỗi ô: **tổng nhập trong FY · tổng xuất trong FY
 * · tồn = nhập − xuất**, ở hai cấp: gộp theo loại áo, và chi tiết theo từng size.
 *
 * ⚠️ Đây KHÁC `getStockBalance()`. Hàm kia cộng dồn toàn bộ lịch sử từ ngày đầu,
 *    tức "còn bao nhiêu trong kho lúc này" — đúng cho việc chặn cấp quá tồn
 *    (BR-52) nhưng không trả lời được "năm nay nhập bao nhiêu, xuất bao nhiêu".
 *    Hai con số phục vụ hai câu hỏi khác nhau, giữ cả hai.
 *
 * Quy ước: nhập = tổng các giao dịch quantity > 0 (RECEIPT, RETURN, ADJUST tăng);
 *          xuất = tổng trị tuyệt đối các giao dịch quantity < 0 (ISSUE, ADJUST giảm).
 * Cộng theo DẤU chứ không theo loại giao dịch, để một lần kiểm kê điều chỉnh âm
 * cũng được tính vào phần xuất thay vì biến mất khỏi cả hai cột.
 */
export interface FiscalStockSizeRow {
  sizeId: string | null;
  sizeCode: string | null;
  /** Tồn ĐẦU KỲ — cộng dồn mọi giao dịch trước ngày đầu năm tài chính. */
  opening: number;
  received: number;
  issued: number;
  /** Nhập − xuất TRONG năm (giữ để tương thích báo cáo cũ). */
  balance: number;
  /** Tồn CUỐI KỲ = đầu kỳ + nhập − xuất. */
  closing: number;
}

export interface FiscalStockItemRow {
  itemId: string;
  itemCode: string;
  itemName: string;
  hasSize: boolean;
  opening: number;
  received: number;
  issued: number;
  balance: number;
  closing: number;
  sizes: FiscalStockSizeRow[];
}

export interface FiscalStockReport {
  /** Năm muộn nhất của kỳ — giữ cho màn hình / báo cáo cũ chỉ biết một năm. */
  fiscalYear: number;
  /** Các năm đã chọn (tăng dần). Kỳ tính liền từ năm đầu đến năm cuối. */
  fiscalYears: number[];
  /** "FY2027" hoặc "FY2026–FY2027". */
  shortLabel: string;
  /** "FY2026–FY2027 (01/07/2025 – 30/06/2027)". */
  label: string;
  /** false khi chọn cách quãng — màn hình ghi chú "Tính liền từ … đến …". */
  contiguous: boolean;
  from: Date;
  to: Date;
  items: FiscalStockItemRow[];
  totals: { opening: number; received: number; issued: number; balance: number; closing: number };
  /** Năm tài chính có giao dịch đầu tiên — để màn hình dựng danh sách chọn FY. */
  firstFiscalYear: number | null;
  /** Nhập / xuất theo tháng (YYYY-MM), đủ mọi tháng của kỳ (12 × số năm trong kỳ). */
  months: { month: string; received: number; issued: number }[];
  /** Tổng trong kỳ theo loại giao dịch (RECEIPT/ISSUE/RETURN/SUPPLIER_RETURN: độ lớn · ADJUST: ròng có dấu). */
  byType: Record<string, number>;
}

/**
 * Nhận một năm hoặc nhiều năm (03/10/2026: bộ lọc năm tài chính cho chọn nhiều năm).
 * Nhiều năm = MỘT kỳ liền: đầu kỳ tại đầu năm sớm nhất, tồn cuối tại cuối năm muộn nhất.
 */
export async function getStockByFiscalYear(fiscalYears: number | number[]): Promise<FiscalStockReport> {
  const span = fiscalYearsRange(fiscalYears);
  const range = { from: span.from, to: span.to };

  const [rows, openingRows, first] = await Promise.all([
    prisma.uniformStockTransaction.findMany({
      where: { trxDate: { gte: range.from, lte: range.to }, item: { isActive: true } },
      select: { itemId: true, sizeId: true, quantity: true, trxType: true, trxDate: true, refId: true },
    }),
    // Tồn đầu kỳ: mọi giao dịch TRƯỚC năm tài chính này.
    prisma.uniformStockTransaction.groupBy({
      by: ["itemId", "sizeId"],
      where: { trxDate: { lt: range.from }, item: { isActive: true } },
      _sum: { quantity: true },
    }),
    prisma.uniformStockTransaction.findFirst({
      where: { item: { isActive: true } },
      orderBy: { trxDate: "asc" },
      select: { trxDate: true },
    }),
  ]);

  const itemIds = [...new Set([...rows, ...openingRows].map((r) => r.itemId))];
  const sizeIds = [...new Set([...rows, ...openingRows].map((r) => r.sizeId).filter((x): x is string => !!x))];

  const [items, sizes] = await Promise.all([
    prisma.uniformItem.findMany({
      where: { id: { in: itemIds } },
      select: { id: true, code: true, name: true, hasSize: true, sortOrder: true },
    }),
    sizeIds.length
      ? prisma.uniformSize.findMany({
          where: { id: { in: sizeIds } },
          select: { id: true, code: true, sortOrder: true },
        })
      : Promise.resolve([] as { id: string; code: string; sortOrder: number }[]),
  ]);
  const itemMap = new Map(items.map((i) => [i.id, i]));
  const sizeMap = new Map(sizes.map((s) => [s.id, s]));

  // Gom theo (item, size) rồi mới gộp lên cấp item, để hai cấp luôn khớp nhau.
  // Nhập / xuất theo THÁNG của năm tài chính — cùng quy tắc cột như bảng (huỷ phiếu trừ ngược).
  const monthKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
  const months: { month: string; received: number; issued: number }[] = [];
  const monthCap = 12 * span.spanYears.length;
  for (let d = new Date(range.from.getFullYear(), range.from.getMonth(), 1); d < range.to && months.length < monthCap; d = new Date(d.getFullYear(), d.getMonth() + 1, 1)) {
    months.push({ month: monthKey(d), received: 0, issued: 0 });
  }
  const monthByKey = new Map(months.map((m) => [m.month, m]));
  for (const row of rows) {
    const m = monthByKey.get(monthKey(row.trxDate));
    if (!m) continue;
    if (row.trxType === STOCK_TRX_TYPE.VOID) {
      if (row.quantity < 0) m.received += row.quantity;
      else m.issued -= row.quantity;
    } else if (row.quantity >= 0) m.received += row.quantity;
    else m.issued += -row.quantity;
  }

  // Tổng theo LOẠI giao dịch (độ lớn, dương). Huỷ phiếu trừ vào đúng loại của phiếu gốc.
  const DOC_TRX: Record<string, string> = { RECEIPT: "RECEIPT", SUPPLIER_RETURN: "SUPPLIER_RETURN", SITE_RETURN: "RETURN", STOCKTAKE: "ADJUST" };
  const voidRefIds = [...new Set(rows.filter((r) => r.trxType === STOCK_TRX_TYPE.VOID && r.refId).map((r) => r.refId!))];
  const voidDocs = voidRefIds.length
    ? await prisma.uniformStockDocument.findMany({ where: { id: { in: voidRefIds } }, select: { id: true, docType: true } })
    : [];
  const voidTypeOf = new Map(voidDocs.map((d) => [d.id, DOC_TRX[d.docType]]));
  const byType: Record<string, number> = { RECEIPT: 0, ISSUE: 0, RETURN: 0, SUPPLIER_RETURN: 0, ADJUST: 0 };
  for (const row of rows) {
    if (row.trxType === STOCK_TRX_TYPE.VOID) {
      const t = row.refId ? voidTypeOf.get(row.refId) : undefined;
      if (t && t !== "ADJUST") byType[t] -= Math.abs(row.quantity);
      else if (t === "ADJUST") byType.ADJUST += row.quantity;
      continue;
    }
    if (row.trxType === STOCK_TRX_TYPE.ADJUST) byType.ADJUST += row.quantity; // điều chỉnh: giữ dấu (ròng)
    else byType[row.trxType] = (byType[row.trxType] ?? 0) + Math.abs(row.quantity);
  }

  const cells = new Map<string, { itemId: string; sizeId: string | null; opening: number; received: number; issued: number }>();
  for (const row of openingRows) {
    const opening = row._sum.quantity ?? 0;
    if (opening === 0) continue;
    cells.set(stockKeyOf(row), { itemId: row.itemId, sizeId: row.sizeId, opening, received: 0, issued: 0 });
  }
  for (const row of rows) {
    const key = stockKeyOf(row);
    const cell = cells.get(key) ?? { itemId: row.itemId, sizeId: row.sizeId, opening: 0, received: 0, issued: 0 };
    if (row.trxType === STOCK_TRX_TYPE.VOID) {
      // Huỷ phiếu trừ NGƯỢC vào đúng cột gốc: huỷ phiếu nhập (âm) làm giảm "nhập",
      // huỷ phiếu trả NCC (dương) làm giảm "xuất" — không phồng cả hai cột.
      if (row.quantity < 0) cell.received += row.quantity;
      else cell.issued -= row.quantity;
    } else if (row.quantity >= 0) cell.received += row.quantity;
    else cell.issued += -row.quantity;
    cells.set(key, cell);
  }

  const byItem = new Map<string, FiscalStockItemRow>();
  for (const cell of cells.values()) {
    const meta = itemMap.get(cell.itemId);
    const entry = byItem.get(cell.itemId) ?? {
      itemId: cell.itemId,
      itemCode: meta?.code ?? cell.itemId,
      itemName: meta?.name ?? cell.itemId,
      hasSize: meta?.hasSize ?? false,
      opening: 0,
      received: 0,
      issued: 0,
      balance: 0,
      closing: 0,
      sizes: [] as FiscalStockSizeRow[],
    };
    entry.opening += cell.opening;
    entry.received += cell.received;
    entry.issued += cell.issued;
    entry.balance = entry.received - entry.issued;
    entry.closing = entry.opening + entry.balance;
    entry.sizes.push({
      sizeId: cell.sizeId,
      sizeCode: cell.sizeId ? sizeMap.get(cell.sizeId)?.code ?? null : null,
      opening: cell.opening,
      received: cell.received,
      issued: cell.issued,
      balance: cell.received - cell.issued,
      closing: cell.opening + cell.received - cell.issued,
    });
    byItem.set(cell.itemId, entry);
  }

  const sizeOrder = (sizeId: string | null) => (sizeId ? sizeMap.get(sizeId)?.sortOrder ?? 0 : -1);
  const list = [...byItem.values()]
    .map((entry) => ({
      ...entry,
      sizes: entry.sizes.sort((a, b) => sizeOrder(a.sizeId) - sizeOrder(b.sizeId)),
    }))
    .sort(
      (a, b) =>
        (itemMap.get(a.itemId)?.sortOrder ?? 0) - (itemMap.get(b.itemId)?.sortOrder ?? 0) ||
        a.itemName.localeCompare(b.itemName),
    );

  return {
    fiscalYear: span.last,
    fiscalYears: span.fiscalYears,
    shortLabel: span.shortLabel,
    label: span.label,
    contiguous: span.contiguous,
    from: range.from,
    to: range.to,
    items: list,
    totals: {
      opening: list.reduce((sum, i) => sum + i.opening, 0),
      received: list.reduce((sum, i) => sum + i.received, 0),
      issued: list.reduce((sum, i) => sum + i.issued, 0),
      balance: list.reduce((sum, i) => sum + i.balance, 0),
      closing: list.reduce((sum, i) => sum + i.closing, 0),
    },
    firstFiscalYear: first ? fiscalYearOf(first.trxDate) : null,
    months,
    byType,
  };
}

/** Tồn của đúng một Item × Size. Dùng trong transaction khi cấp phát. */
export async function getQuantityOnHand(
  tx: Prisma.TransactionClient,
  itemId: string,
  sizeId: string | null,
): Promise<number> {
  const result = await tx.uniformStockTransaction.aggregate({
    where: { itemId, sizeId },
    _sum: { quantity: true },
  });
  return result._sum.quantity ?? 0;
}

// ─── Ghi giao dịch ───────────────────────────────────────────────────────────

export interface RecordTransactionInput {
  itemId: string;
  sizeId: string | null;
  trxType: StockTrxType;
  quantity: number;
  refType?: string | null;
  refId?: string | null;
  trxDate?: Date;
  createdById: string;
  note?: string | null;
  /**
   * Bỏ kiểm tồn âm cho RIÊNG giao dịch này — chỉ dùng khi bên gọi tự kiểm tồn ròng ở cuối cùng
   * transaction (Huỷ & tạo lại phiếu: đảo phiếu cũ trước, cộng phiếu mới sau).
   */
  skipStockCheck?: boolean;
}

/**
 * Ghi một giao dịch kho, có kiểm tra không cho tồn âm.
 *
 * ⚠️ Nhận `tx` từ bên ngoài, KHÔNG tự mở transaction. Khi cấp phát, việc ghi kho
 *    và việc ghi UniformIssue phải nằm trong CÙNG MỘT transaction — nếu tách ra,
 *    sẽ có lúc trừ kho mà không có issue, hoặc ngược lại.
 */
export async function recordTransaction(
  tx: Prisma.TransactionClient,
  input: RecordTransactionInput,
) {
  const quantity = signedQuantity(input.trxType, input.quantity);

  if (quantity < 0 && !input.skipStockCheck) {
    const onHand = await getQuantityOnHand(tx, input.itemId, input.sizeId);
    const item = await tx.uniformItem.findUnique({ where: { id: input.itemId }, select: { name: true } });
    const size = input.sizeId
      ? await tx.uniformSize.findUnique({ where: { id: input.sizeId }, select: { code: true } })
      : null;
    const label = `${item?.name ?? input.itemId}${size ? ` size ${size.code}` : ""}`;
    assertStockNotNegative(onHand, quantity, label);
  }

  return tx.uniformStockTransaction.create({
    data: {
      itemId: input.itemId,
      sizeId: input.sizeId,
      trxType: input.trxType,
      quantity,
      refType: input.refType ?? null,
      refId: input.refId ?? null,
      trxDate: input.trxDate ?? new Date(),
      createdById: input.createdById,
      note: input.note ?? null,
    },
  });
}

/** Nhập kho (mua về, nhận từ nhà cung cấp). */
export async function receiveStock(input: Omit<RecordTransactionInput, "trxType">) {
  return prisma.$transaction((tx) =>
    recordTransaction(tx, { ...input, trxType: STOCK_TRX_TYPE.RECEIPT, refType: input.refType ?? "PURCHASE" }),
  );
}

/** Nhập trả (đổi size, trả lại hàng chưa dùng). */
export async function returnStock(input: Omit<RecordTransactionInput, "trxType">) {
  return prisma.$transaction((tx) =>
    recordTransaction(tx, { ...input, trxType: STOCK_TRX_TYPE.RETURN }),
  );
}

/** Điều chỉnh kiểm kê — quantity mang dấu tuỳ ý, bắt buộc có lý do. */
export async function adjustStock(input: Omit<RecordTransactionInput, "trxType">) {
  if (!input.note || !input.note.trim()) {
    throw new AppError("Điều chỉnh kiểm kê bắt buộc phải ghi lý do", 400);
  }
  return prisma.$transaction((tx) =>
    recordTransaction(tx, { ...input, trxType: STOCK_TRX_TYPE.ADJUST, refType: input.refType ?? "STOCKTAKE" }),
  );
}

export interface StockHistoryFilter {
  search?: string;
  itemId?: string;
  sizeId?: string;
  trxType?: StockTrxType;
  from?: Date;
  to?: Date;
  limit?: number;
  offset?: number;
}

export async function listTransactions(filter: StockHistoryFilter = {}) {
  const where: Prisma.UniformStockTransactionWhereInput = { item: { isActive: true } };
  if (filter.itemId) where.itemId = filter.itemId;
  if (filter.sizeId) where.sizeId = filter.sizeId;
  if (filter.trxType) where.trxType = filter.trxType;
  const q = filter.search?.trim();
  if (q) {
    where.OR = [
      { note: { contains: q, mode: "insensitive" } },
      { item: { name: { contains: q, mode: "insensitive" } } },
      { size: { code: { equals: q, mode: "insensitive" } } },
    ];
  }
  if (filter.from || filter.to) {
    where.trxDate = {};
    if (filter.from) where.trxDate.gte = filter.from;
    if (filter.to) where.trxDate.lte = filter.to;
  }

  const take = Math.min(Math.max(filter.limit ?? 50, 1), 200);
  const [data, total] = await Promise.all([
    prisma.uniformStockTransaction.findMany({
      where,
      include: {
        item: { select: { code: true, name: true } },
        size: { select: { code: true } },
      },
      orderBy: [{ trxDate: "desc" }, { createdAt: "desc" }],
      take,
      skip: Math.max(filter.offset ?? 0, 0),
    }),
    prisma.uniformStockTransaction.count({ where }),
  ]);

  // Xuất cấp: gắn yêu cầu + người nhận để HC bấm từ ô tồn (món + size) ra đúng
  // những yêu cầu đã lấy hàng đó (HC họp 22/09 §5). refId = id dòng yêu cầu.
  const lineIds = data.filter((t) => t.refType === "UNIFORM_ISSUE" && t.refId).map((t) => t.refId!);
  const lines = lineIds.length
    ? await prisma.uniformRequestLine.findMany({
        where: { id: { in: lineIds } },
        select: { id: true, employeeName: true, uniformRequest: { select: { id: true, code: true } } },
      })
    : [];
  const lineMap = new Map(lines.map((l) => [l.id, l]));
  const withRequest = data.map((t) => {
    const line = t.refType === "UNIFORM_ISSUE" && t.refId ? lineMap.get(t.refId) : undefined;
    return {
      ...t,
      request: line ? { id: line.uniformRequest.id, code: line.uniformRequest.code, employeeName: line.employeeName } : null,
    };
  });

  return { data: withRequest, total };
}
