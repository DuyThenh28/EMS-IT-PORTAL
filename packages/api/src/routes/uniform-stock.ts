/**
 * Kho & báo cáo (màn hình U-07, U-08).
 *
 * BR-51: mọi biến động đi qua uniform_stock_transactions. Không có endpoint nào
 * cho phép "đặt" số tồn — chỉ ghi giao dịch, tồn là tổng của chúng.
 */
import { intersectCompany, parseCompany } from "../lib/uniform-company";
import { Router } from "express";
import { requireAuth } from "../middleware/auth";
import { attachUniformActor, requireHc, requireUniformAccess } from "../middleware/uniform-auth";
import { handleError } from "../lib/handle-error";
import { AppError } from "../lib/app-error";
import { canViewUniformReports, employeeKeysInScope, resolveReportScope } from "../lib/uniform-authz";
import { currentFiscalYear, fiscalYearRange, fiscalYearsRange } from "../lib/uniform-fiscal-year";
import {
  fiscalYearListSchema,
  fiscalYearSchema,
  stockDocumentSchema,
  stockHistorySchema,
  stockMovementSchema,
  supplierSchema,
  voidStockDocumentSchema,
} from "../schemas-uniform";
import * as docService from "../services/uniform-stock-document.service";
import { buildXlsxBook, type SheetRow } from "../lib/xlsx-lite";
import { getIssuanceReportDetail, itemColumns, siteLabelOf, unitKindResolver, type IssuanceRow } from "../services/uniform-report.service";
import { EXTRA_KIND_LABEL, listExtraIssues, recipientItemsText } from "../services/uniform-extra-issue.service";
import { prisma } from "../lib/prisma";
import * as stockService from "../services/uniform-stock.service";
import { getIssuanceReport } from "../services/uniform-request.service";
import type { StockTrxType } from "../lib/uniform-constants";
import { auditUniformWrites, STOCK_SNAPSHOTS } from "../lib/uniform-audit";

const router = Router();
router.use(requireAuth, attachUniformActor, requireUniformAccess);
// BR-02: mọi thao tác ghi thành công ⇒ uniform_audit_logs (lib/uniform-audit.ts).
router.use(auditUniformWrites("STOCK", STOCK_SNAPSHOTS));

/**
 * `?fiscalYear=2027` hoặc `?fiscalYear=2026,2027` → mảng năm (03/10/2026: bộ lọc năm
 * tài chính cho chọn nhiều năm). Không truyền ⇒ năm hiện tại, như trước.
 */
function parseFiscalYears(raw: unknown): number[] {
  if (raw === undefined || raw === "") return [currentFiscalYear()];
  const parsed = fiscalYearListSchema.safeParse(raw);
  if (!parsed.success) throw new AppError("Năm tài chính không hợp lệ", 400);
  return parsed.data;
}

/**
 * Báo cáo tổng hợp (`/report`, `/report.csv`) cho NHIỀU năm: getIssuanceReport chỉ
 * nhận một năm (file của luồng yêu cầu), nên gọi từng năm trong kỳ liền rồi cộng lại
 * theo đúng khoá nhóm của nó.
 */
async function getIssuanceReportSpan(years: number[], employeeKeys: string[] | null) {
  const span = fiscalYearsRange(years);
  const parts = await Promise.all(span.spanYears.map((y) => getIssuanceReport(y, employeeKeys)));
  const issuance = new Map<string, (typeof parts)[number]["issuance"][number]>();
  const movement = new Map<string, (typeof parts)[number]["stockMovement"][number]>();
  for (const p of parts) {
    for (const r of p.issuance) {
      const k = `${r.itemId}::${r.khoi}`;
      const cur = issuance.get(k);
      if (!cur) issuance.set(k, { ...r });
      else {
        cur.lineCount += r.lineCount;
        cur.qtyRequested += r.qtyRequested;
        cur.qtyApproved += r.qtyApproved;
        cur.qtyIssued += r.qtyIssued;
      }
    }
    for (const r of p.stockMovement) {
      const k = `${r.itemId}::${r.sizeId ?? "_"}::${r.trxType}`;
      const cur = movement.get(k);
      if (!cur) movement.set(k, { ...r });
      else cur.quantity += r.quantity;
    }
  }
  return {
    fiscalYear: span.last,
    fiscalYears: span.fiscalYears,
    shortLabel: span.shortLabel,
    label: span.label,
    contiguous: span.contiguous,
    from: span.from,
    to: span.to,
    issuance: [...issuance.values()],
    stockMovement: [...movement.values()],
  };
}

/** Tên file an toàn: "FY2026–FY2027" → "FY2026-FY2027". */
const fileLabel = (shortLabel: string) => shortLabel.replace(/–/g, "-");

// GET /api/uniform/stock/balance — tồn theo Item × Size (BR-50)
// Tồn kho & giao dịch kho là việc của HC — thư ký không cần và không được xem.
router.get("/balance", requireHc, async (req, res) => {
  try {
    const itemId = typeof req.query.itemId === "string" ? req.query.itemId : undefined;
    const rows = await stockService.getStockBalance({ itemId });
    res.json({ data: rows });
  } catch (err) {
    handleError(err, res, req);
  }
});

// GET /api/uniform/stock/transactions
router.get("/transactions", requireHc, async (req, res) => {
  try {
    const parsed = stockHistorySchema.safeParse(req.query);
    if (!parsed.success) throw new AppError(parsed.error.issues[0]?.message ?? "Tham số không hợp lệ", 400);
    const result = await stockService.listTransactions({
      ...parsed.data,
      trxType: parsed.data.trxType as StockTrxType | undefined,
    });
    res.json(result);
  } catch (err) {
    handleError(err, res, req);
  }
});

// POST /api/uniform/stock/receipt — nhập kho
router.post("/receipt", requireHc, async (req, res) => {
  try {
    const parsed = stockMovementSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ", 400);
    const trx = await stockService.receiveStock({
      itemId: parsed.data.itemId,
      sizeId: parsed.data.sizeId ?? null,
      quantity: parsed.data.quantity,
      trxDate: parsed.data.trxDate,
      note: parsed.data.note ?? null,
      createdById: req.user!.id,
    });
    res.status(201).json({ data: trx });
  } catch (err) {
    handleError(err, res, req);
  }
});

// POST /api/uniform/stock/return — nhập trả
router.post("/return", requireHc, async (req, res) => {
  try {
    const parsed = stockMovementSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ", 400);
    const trx = await stockService.returnStock({
      itemId: parsed.data.itemId,
      sizeId: parsed.data.sizeId ?? null,
      quantity: parsed.data.quantity,
      trxDate: parsed.data.trxDate,
      note: parsed.data.note ?? null,
      createdById: req.user!.id,
    });
    res.status(201).json({ data: trx });
  } catch (err) {
    handleError(err, res, req);
  }
});

/**
 * POST /api/uniform/stock/adjust — điều chỉnh kiểm kê.
 * Quantity mang dấu tuỳ ý (kiểm kê có thể tăng hoặc giảm), BẮT BUỘC ghi lý do.
 */
router.post("/adjust", requireHc, async (req, res) => {
  try {
    const parsed = stockMovementSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ", 400);
    if (!parsed.data.note?.trim()) throw new AppError("Điều chỉnh kiểm kê bắt buộc ghi lý do", 400);
    const trx = await stockService.adjustStock({
      itemId: parsed.data.itemId,
      sizeId: parsed.data.sizeId ?? null,
      quantity: parsed.data.quantity,
      trxDate: parsed.data.trxDate,
      note: parsed.data.note,
      createdById: req.user!.id,
    });
    res.status(201).json({ data: trx });
  } catch (err) {
    handleError(err, res, req);
  }
});

// ─── Báo cáo (U-08) ──────────────────────────────────────────────────────────

// GET /api/uniform/stock/report?fiscalYear=2027
router.get("/report", async (req, res) => {
  try {
    if (!canViewUniformReports(req.uniformActor!)) {
      throw new AppError("Bạn không có quyền xem báo cáo", 403);
    }
    const years = parseFiscalYears(req.query.fiscalYear);
    const [report, balance] = await Promise.all([getIssuanceReportSpan(years, await employeeKeysInScope(resolveReportScope(req.uniformActor!))), stockService.getStockBalance()]);
    res.json({ data: { ...report, balance } });
  } catch (err) {
    handleError(err, res, req);
  }
});

/**
 * GET /api/uniform/stock/fy?fiscalYear=2027
 *
 * Tồn kho THEO NĂM TÀI CHÍNH, đúng bảng HC vẽ trong buổi họp 22/09/2026:
 * mỗi loại áo một dòng (tổng nhập · tổng xuất · tồn), bung ra được chi tiết
 * từng size. Khác `/balance` — cái đó là tồn tích luỹ từ ngày đầu, dùng để chặn
 * cấp quá tồn; còn cái này trả lời "năm nay nhập bao nhiêu, xuất bao nhiêu".
 */
router.get("/fy", async (req, res) => {
  try {
    if (!canViewUniformReports(req.uniformActor!)) {
      throw new AppError("Bạn không có quyền xem báo cáo", 403);
    }
    // Nhãn ("FY2026–FY2027 (…)") do service dựng sẵn theo kỳ liền.
    const report = await stockService.getStockByFiscalYear(parseFiscalYears(req.query.fiscalYear));
    res.json({ data: report });
  } catch (err) {
    handleError(err, res, req);
  }
});

/**
 * GET /api/uniform/stock/report.csv?fiscalYear=2027
 * Xuất CSV — Excel mở trực tiếp. Không thêm thư viện xlsx chỉ để xuất bảng.
 */
router.get("/report.csv", async (req, res) => {
  try {
    if (!canViewUniformReports(req.uniformActor!)) {
      throw new AppError("Bạn không có quyền xem báo cáo", 403);
    }
    const report = await getIssuanceReportSpan(parseFiscalYears(req.query.fiscalYear), await employeeKeysInScope(resolveReportScope(req.uniformActor!)));

    const escape = (v: unknown) => {
      const s = String(v ?? "");
      return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const rows = [
      ["Ma vat pham", "Ten vat pham", "Khoi", "So dong", "De xuat", "Da chot", "Da cap"],
      ...report.issuance.map((r) => [
        r.itemCode, r.itemName, r.khoi, r.lineCount, r.qtyRequested, r.qtyApproved, r.qtyIssued,
      ]),
    ];

    // BOM để Excel nhận đúng UTF-8 khi mở trực tiếp.
    const csv = "﻿" + rows.map((r) => r.map(escape).join(",")).join("\r\n");
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="uniform-${fileLabel(report.shortLabel)}.csv"`);
    res.send(csv);
  } catch (err) {
    handleError(err, res, req);
  }
});

// ─── Phiếu kho (nhập / trả NCC / nhận lại) + nhà cung cấp ────────────────────

// GET /api/uniform/stock/suppliers · POST — thêm nhanh (gõ lại tên đã có ⇒ dùng lại)
router.get("/suppliers", requireHc, async (req, res) => {
  try {
    res.json({ data: await docService.listSuppliers() });
  } catch (err) {
    handleError(err, res, req);
  }
});
router.post("/suppliers", requireHc, async (req, res) => {
  try {
    const parsed = supplierSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ", 400);
    res.json({ data: await docService.createSupplier(parsed.data, req.user!.id) });
  } catch (err) {
    handleError(err, res, req);
  }
});

// GET /api/uniform/stock/documents?docType=&fiscalYear= · POST — lập phiếu
router.get("/documents", requireHc, async (req, res) => {
  try {
    // ?fiscalYear=2027 hoặc ?fiscalYears=2026,2027 (kỳ liền nhiều năm, như bộ chọn năm trang Kho).
    const years = String(req.query.fiscalYears ?? req.query.fiscalYear ?? "")
      .split(",").map((y) => y.trim()).filter(Boolean).map((y) => fiscalYearSchema.parse(y));
    const from = years.length ? fiscalYearRange(Math.min(...years)).from : undefined;
    const to = years.length ? fiscalYearRange(Math.max(...years)).to : undefined;
    const docType = typeof req.query.docType === "string" && req.query.docType ? req.query.docType : undefined;
    const itemId = typeof req.query.itemId === "string" && req.query.itemId ? req.query.itemId : undefined;
    res.json({ data: await docService.listDocuments({ docType, from, to, itemId, limit: 200 }) });
  } catch (err) {
    handleError(err, res, req);
  }
});
router.post("/documents", requireHc, async (req, res) => {
  try {
    const parsed = stockDocumentSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ", 400);
    const doc = await docService.createDocument({
      ...parsed.data,
      lines: parsed.data.lines.map((l) => ({ itemId: l.itemId, sizeId: l.sizeId ?? null, quantity: l.quantity, countedQty: l.countedQty ?? null })),
      createdById: req.user!.id,
    });
    res.json({ data: doc });
  } catch (err) {
    handleError(err, res, req);
  }
});

// GET /api/uniform/stock/documents/:id
router.get("/documents/:id", requireHc, async (req, res) => {
  try {
    const doc = await docService.getDocument(req.params.id);
    if (!doc) throw new AppError("Không tìm thấy phiếu", 404);
    res.json({ data: doc });
  } catch (err) {
    handleError(err, res, req);
  }
});

// POST /api/uniform/stock/documents/:id/void — huỷ phiếu (giao dịch đảo ngược)
router.post("/documents/:id/void", requireHc, async (req, res) => {
  try {
    const parsed = voidStockDocumentSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ", 400);
    res.json({ data: await docService.voidDocument(req.params.id, parsed.data.reason, req.user!.id) });
  } catch (err) {
    handleError(err, res, req);
  }
});

// GET /api/uniform/stock/documents/:id/export.xlsx — phiếu dạng Excel
router.get("/documents/:id/export.xlsx", requireHc, async (req, res) => {
  try {
    const doc = await docService.getDocument(req.params.id);
    if (!doc) throw new AppError("Không tìm thấy phiếu", 404);
    const date = (d: Date | string) => new Date(d).toLocaleDateString("vi-VN");
    const stocktake = doc.docType === "STOCKTAKE";
    const rows: SheetRow[] = [
      { cells: [], kind: "logo" },
      { cells: [`${doc.label.toUpperCase()} ĐỒNG PHỤC`], kind: "title" },
      { cells: [] },
      { cells: ["Số phiếu", doc.code], kind: "meta" },
      { cells: ["Ngày", date(doc.docDate)], kind: "meta" },
      doc.supplier
        ? { cells: ["Nhà cung cấp", doc.supplier.name], kind: "meta" }
        : stocktake ? { cells: ["Đợt / lý do kiểm kê", doc.note ?? ""], kind: "meta" } : { cells: ["Nhận lại từ", doc.returnFrom ?? ""], kind: "meta" },
      { cells: ["Số hoá đơn / chứng từ", doc.invoiceNo ?? "—"], kind: "meta" },
      ...(stocktake ? [] : [{ cells: ["Ghi chú", doc.note ?? "—"], kind: "meta" as const }]),
      { cells: ["Trạng thái", doc.status === "VOIDED" ? `ĐÃ HUỶ — ${doc.voidReason ?? ""}` : "Đã ghi sổ"], kind: "meta" },
      { cells: [] },
      ...(stocktake
        ? [
            { cells: ["STT", "Vật phẩm", "Size", "Đơn vị", "Trên sổ", "Đếm thực tế", "Chênh lệch"], kind: "header" as const },
            ...doc.lines.map((l, i) => ({ cells: [i + 1, l.item.name, l.size?.code ?? "—", l.item.unit, l.systemQty ?? 0, l.countedQty ?? 0, l.quantity] })),
            { cells: ["", "Tổng chênh lệch", "", "", "", "", doc.totalQuantity], kind: "total" as const },
          ]
        : [
            { cells: ["STT", "Vật phẩm", "Size", "Đơn vị", "Số lượng"], kind: "header" as const },
            ...doc.lines.map((l, i) => ({ cells: [i + 1, l.item.name, l.size?.code ?? "—", l.item.unit, l.quantity] })),
            { cells: ["", "Tổng cộng", "", "", doc.totalQuantity], kind: "total" as const },
          ]),
      { cells: [] },
      { cells: [] },
      // Khối ký tên — in ra để ký giấy đối chiếu kế toán.
      { cells: ["", "Người lập phiếu", "", stocktake ? "Người kiểm kê" : "Thủ kho", "", "Trưởng phòng HC"], kind: "section" },
      { cells: ["", "(Ký, ghi rõ họ tên)", "", "(Ký, ghi rõ họ tên)", "", "(Ký, ghi rõ họ tên)"], kind: "note" },
      { cells: [] },
      { cells: [] },
      { cells: ["", doc.createdByName ?? ""], kind: "section" },
    ];
    const buf = await buildXlsxBook([{ name: doc.code, rows, colWidths: [7, 30, 10, 10, 13, 14, 14], metaSpan: 2 }]);
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename="${doc.code}.xlsx"`);
    res.send(buf);
  } catch (err) {
    handleError(err, res, req);
  }
});

// ─── Báo cáo tải về cho HC: xuất hàng + tồn kho (theo năm tài chính) ─────────

const dmy = (d: Date | string | null) => (d ? new Date(d).toLocaleDateString("vi-VN") : "");
const utcDmy = (d: Date) => d.toLocaleDateString("vi-VN", { timeZone: "UTC" });
/**
 * "Kỳ báo cáo" tách từng năm tài chính (Thy 20/10/2026): chọn FY2026 + FY2027 ⇒
 * "1/7/2025 – 30/6/2026 & 1/7/2026 – 30/6/2027" thay vì một khoảng liền "1/7/2025 – 30/6/2027".
 * Chọn cách quãng vẫn liệt kê cả năm ở giữa — số liệu tính liền cả kỳ (có dòng ghi chú riêng).
 */
function periodLabel(years: number[]): string {
  const first = Math.min(...years);
  const last = Math.max(...years);
  const parts: string[] = [];
  for (let y = first; y <= last; y++) {
    const { from, to } = fiscalYearRange(y);
    parts.push(`${utcDmy(from)} – ${utcDmy(to)}`);
  }
  return parts.join(" & ");
}
const KHOI_VI: Record<string, string> = { VP: "Văn phòng", SITE: "Công trường", MAT_BAO: "Mắt Bão" };

function sendXlsx(res: import("express").Response, filename: string, buf: Buffer) {
  res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  // Tên file có dấu (đơn vị lọc, vd "…HIỆN TRƯỜNG") làm Node từ chối header ⇒ 500 (22/10/2026).
  // filename ASCII để dự phòng + filename* UTF-8 (RFC 5987) cho trình duyệt hiện đúng tên.
  const ascii = filename.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D").replace(/[^\x20-\x7e]/g, "_");
  res.setHeader("Content-Disposition", `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(filename)}`);
  res.send(buf);
}

// GET /api/uniform/stock/issuance?fiscalYear=&place= — báo cáo xuất hàng (JSON cho màn hình)
router.get("/issuance", async (req, res) => {
  try {
    if (!canViewUniformReports(req.uniformActor!)) throw new AppError("Bạn không có quyền xem báo cáo", 403);
    const years = parseFiscalYears(req.query.fiscalYear);
    const place = typeof req.query.place === "string" && req.query.place ? req.query.place : undefined;
    const employeeKeys = await intersectCompany(await employeeKeysInScope(resolveReportScope(req.uniformActor!)), parseCompany(req));
    res.json({ data: await getIssuanceReportDetail(years, { place, employeeKeys }) });
  } catch (err) {
    handleError(err, res, req);
  }
});

// GET /api/uniform/stock/issuance.xlsx — 2 sheet: Tổng hợp · Chi tiết từng lượt cấp
router.get("/issuance.xlsx", async (req, res) => {
  try {
    if (!canViewUniformReports(req.uniformActor!)) throw new AppError("Bạn không có quyền xem báo cáo", 403);
    const years = parseFiscalYears(req.query.fiscalYear);
    const place = typeof req.query.place === "string" && req.query.place ? req.query.place : undefined;
    const r = await getIssuanceReportDetail(years, {
      place,
      employeeKeys: await intersectCompany(await employeeKeysInScope(resolveReportScope(req.uniformActor!)), parseCompany(req)),
    });

    const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
    const heading = (t: string, note?: string): SheetRow[] => [
      { cells: [], kind: "logo" },
      { cells: [`${t} — NĂM TÀI CHÍNH ${r.shortLabel.replace(/FY/g, "")}`], kind: "title" },
      { cells: ["Kỳ báo cáo", periodLabel(r.fiscalYears)], kind: "meta" },
      ...(r.contiguous ? [] : [{ cells: ["Ghi chú", `Tính liền từ FY${r.fiscalYears[0]} đến FY${r.fiscalYear}`], kind: "meta" as const }]),
      { cells: ["Đơn vị", place ?? "Tất cả đơn vị"], kind: "meta" },
      { cells: ["Ngày xuất", dmy(new Date())], kind: "meta" },
      ...(note ? [{ cells: [note], kind: "note" as const }] : []),
      { cells: [] },
    ];
    // Thy 20/10/2026: bảng "Theo đơn vị" dài quá ⇒ hai bảng Site (gom theo dự án) | BO (phòng ban) ĐẶT CẠNH NHAU,
    // cột = số lượng từng món (theo món THỰC rời kho). Mắt Bão không tách riêng — làm ở đâu tính vào đó.
    const cols = await itemColumns();
    const kindOfUnit = await unitKindResolver(r.rows);
    const unitQty: Record<"SITE" | "BO", Map<string, Map<string, number>>> = { SITE: new Map(), BO: new Map() };
    for (const x of r.rows) {
      const kind = kindOfUnit(x);
      const name = kind === "SITE" ? siteLabelOf(x.place) : x.place;
      const q = unitQty[kind].get(name) ?? new Map<string, number>();
      const item = x.actualItemName ?? x.itemName;
      q.set(item, (q.get(item) ?? 0) + x.quantity);
      unitQty[kind].set(name, q);
    }
    const qtyHead = cols.map((c) => (c.hasSize ? `SL ${c.name.toLowerCase()}` : c.name));
    const unitTable = (firstCol: string, m: Map<string, Map<string, number>>): SheetRow[] => {
      const rows = [...m.entries()]
        .map(([name, q]) => ({ name, nums: cols.map((c) => q.get(c.name) ?? 0) }))
        .sort((a, b) => sum(b.nums) - sum(a.nums));
      return [
        { cells: [firstCol, ...qtyHead], kind: "header" },
        ...rows.map((u) => ({ cells: [u.name, ...u.nums] })),
        { cells: ["Tổng cộng", ...cols.map((_, k) => sum(rows.map((u) => u.nums[k])))], kind: "total" },
      ];
    };
    /** Hai bảng trên cùng các dòng: trái | 1 cột trống | phải. Bảng ngắn hết thì phần đó để trống không kẻ. */
    const sideBySide = (leftTitle: string, left: SheetRow[], rightTitle: string, right: SheetRow[]): SheetRow[] => {
      const lw = left[0].cells.length;
      const rw = right[0].cells.length;
      const pad = (n: number) => new Array(n).fill("");
      const out: SheetRow[] = [{ cells: [leftTitle, ...pad(lw), rightTitle], kind: "section" }];
      for (let k = 0; k < Math.max(left.length, right.length); k++) {
        const a = left[k];
        const b = right[k];
        out.push({
          cells: [...(a?.cells ?? pad(lw)), "", ...(b?.cells ?? pad(rw))],
          kind: k === 0 ? "header" : "data",
          cellKinds: [
            ...pad(lw).map(() => (a ? a.kind ?? "data" : "blank")),
            "blank",
            ...pad(rw).map(() => (b ? b.kind ?? "data" : "blank")),
          ] as SheetRow["cellKinds"],
        });
      }
      return out;
    };
    const summary: SheetRow[] = [
      ...heading("BÁO CÁO XUẤT HÀNG ĐỒNG PHỤC"),
      { cells: ["TỔNG QUAN"], kind: "section" },
      { cells: ["Chỉ số", "Giá trị"], kind: "header" },
      { cells: ["Tổng số món đã xuất", r.summary.quantity] },
      { cells: ["Số nhân viên được cấp", r.summary.employees] },
      { cells: ["Số phiếu OM", r.summary.omCount] },
      { cells: ["Số món chờ thư ký xác nhận nhận hàng", r.summary.pendingReceipt] },
      { cells: [] },
      ...sideBySide("THEO CÔNG TRƯỜNG (SITE)", unitTable("Tên site", unitQty.SITE), "THEO VĂN PHÒNG (BO)", unitTable("Tên phòng ban", unitQty.BO)),
      { cells: [] },
      { cells: ["THEO VẬT PHẨM (yêu cầu trong năm)"], kind: "section" },
      { cells: ["Vật phẩm", "Thư ký đề xuất", "P.HC chốt", "Đã cấp", "Còn chờ cấp"], kind: "header" },
      ...r.byItem.map((i) => ({ cells: [i.itemName, i.requested, i.approved, i.issued, i.waiting] })),
      {
        cells: ["Tổng cộng", sum(r.byItem.map((i) => i.requested)), sum(r.byItem.map((i) => i.approved)), sum(r.byItem.map((i) => i.issued)), sum(r.byItem.map((i) => i.waiting))],
        kind: "total",
      },
      { cells: [] },
      { cells: ["THEO VẬT PHẨM × SIZE (đã xuất)"], kind: "section" },
      { cells: ["Vật phẩm", "Size", "Số lượng", "Trong đó cấp thay khác giới"], kind: "header" },
      ...r.bySize.map((b) => ({ cells: [b.itemName, b.sizeCode ?? "—", b.quantity, b.substituted || ""] })),
      { cells: ["Tổng cộng", "", sum(r.bySize.map((b) => b.quantity)), sum(r.bySize.map((b) => b.substituted)) || ""], kind: "total" },
    ];
    // Thy 20/10/2026: một dòng = một người × một yêu cầu × một lần cấp (ngày + OM).
    // Dòng cấp phát sinh (xin vượt định mức) tách sang sheet "Cấp phát sinh".
    const colOf = new Map(cols.map((c, i) => [c.name, i]));
    type Cells = Map<number, { size: string | null; qty: number; note: string | null }[]>;
    const addCell = (cells: Cells, r: IssuanceRow) => {
      const name = r.actualItemName ?? r.itemName;
      const idx = colOf.get(name);
      if (idx === undefined) return;
      const list = cells.get(idx) ?? [];
      const note = r.actualItemName ? `thay ${r.itemName.toLowerCase()}` : null;
      const same = list.find((x) => x.size === r.sizeCode && x.note === note);
      if (same) same.qty += r.quantity;
      else list.push({ size: r.sizeCode, qty: r.quantity, note });
      cells.set(idx, list);
    };
    // Thy 20/10/2026: mỗi món có size = 2 cột "Size | SL" dưới tiêu đề gộp tên món (SL là số ⇒ cộng / lọc được);
    // món không size (Sổ tay, VPP) = 1 cột số. Nhiều size trong một lần cấp ⇒ "M, L" và SL là tổng.
    const itemCells = (cells: Cells) =>
      cols.flatMap((c, i) => {
        const list = cells.get(i);
        const qty = list?.reduce((n, x) => n + x.qty, 0) ?? 0;
        if (!c.hasSize) return [qty || ""];
        if (!list?.length) return ["", ""];
        return [list.map((x) => `${x.size ?? "—"}${x.note ? ` (${x.note})` : ""}`).join(", "), qty];
      });
    const itemWidths = cols.flatMap((c) => (c.hasSize ? [9, 6] : [9]));
    /** Tiêu đề cột 2 tầng: cột thường gộp dọc 2 dòng, món có size gộp ngang trên "Size | SL". */
    const twoRowHeader = (before: string[], after: string[]): SheetRow[] => {
      const top: (string | number)[] = [...before];
      const bottom: (string | number)[] = before.map(() => "");
      const merges: { col: number; span?: number; down?: number }[] = before.map((_, i) => ({ col: i, down: 2 }));
      for (const c of cols) {
        if (c.hasSize) {
          merges.push({ col: top.length, span: 2 });
          top.push(c.name, "");
          bottom.push("Size", "SL");
        } else {
          merges.push({ col: top.length, down: 2 });
          top.push(c.name);
          bottom.push("");
        }
      }
      for (const a of after) {
        merges.push({ col: top.length, down: 2 });
        top.push(a);
        bottom.push("");
      }
      return [{ cells: top, kind: "header", merges }, { cells: bottom, kind: "header" }];
    };
    const totalCells = (rows: { cells: Cells }[]) =>
      cols.flatMap((c, i) => {
        const n = rows.reduce((m, r) => m + (r.cells.get(i) ?? []).reduce((k, x) => k + x.qty, 0), 0);
        return c.hasSize ? ["", n] : [n];
      });
    const groupRows = (rows: IssuanceRow[]) => {
      const groups = new Map<string, { first: IssuanceRow; cells: Cells }>();
      for (const x of rows) {
        const k = `${x.requestCode}|${x.employeeKey}|${dmy(x.issuedAt)}|${x.omCode ?? ""}`;
        const g = groups.get(k) ?? { first: x, cells: new Map() };
        addCell(g.cells, x);
        groups.set(k, g);
      }
      return [...groups.values()].sort((a, b) => a.first.issuedAt.getTime() - b.first.issuedAt.getTime());
    };
    const GROUP_VI: Record<string, string> = { THU_VIEC: "Thử việc", CHINH_THUC: "Chính thức" };

    const mainGroups = groupRows(r.rows.filter((x) => !x.isExtra));
    const detail: SheetRow[] = [
      ...heading("CHI TIẾT CẤP PHÁT ĐỒNG PHỤC", "Mỗi dòng là một nhân viên trong một lần cấp (một ngày cấp, một mã OM). Cấp phát sinh xem ở sheet \"Cấp phát sinh\"."),
      ...twoRowHeader(["STT", "FY", "Mã yêu cầu", "MSNV", "MSNV cũ", "Họ tên", "Đơn vị", "Khối", "Nhóm HĐ"], ["Thư ký", "Ngày cấp", "Mã OM"]),
      ...mainGroups.map((g, i) => {
        const x = g.first;
        return {
          cells: [
            i + 1, `FY${x.fiscalYear}`, x.requestCode, x.employeeCode ?? "Chưa cập nhật", x.employeeOldCode ?? "", x.employeeName,
            x.place, KHOI_VI[x.khoi] ?? x.khoi, GROUP_VI[x.employmentGroup ?? ""] ?? "",
            ...itemCells(g.cells),
            x.secretaryName ?? "", dmy(x.issuedAt), x.omCode ?? "",
          ],
        };
      }),
      { cells: ["Tổng cộng", "", "", "", "", "", "", "", "", ...totalCells(mainGroups), "", "", ""], kind: "total" },
    ];

    // ── Sheet Cấp phát sinh: phiếu HC nhập thẳng (Cấp sự kiện / Cấp yêu cầu khác) + dòng phát sinh trong yêu cầu ──
    const extraIssues = (await listExtraIssues({
      fiscalYears: years,
      employeeKeys: await intersectCompany(await employeeKeysInScope(resolveReportScope(req.uniformActor!)), parseCompany(req)),
    })).filter((x) => !place || x.place === place || x.places.includes(place));
    const extraFromRequests = groupRows(r.rows.filter((x) => x.isExtra));
    type ExtraOut = { at: Date; head: (string | number)[]; cells: Cells; tail: (string | number)[] };
    const extraOut: ExtraOut[] = [
      ...extraIssues.map((x) => {
        const cells: Cells = new Map();
        for (const l of x.lines) {
          const idx = colOf.get(l.item.name);
          if (idx === undefined) continue;
          const list = cells.get(idx) ?? [];
          list.push({ size: l.size?.code ?? null, qty: l.quantity, note: null });
          cells.set(idx, list);
        }
        return {
          at: x.issuedAt,
          // Cấp sự kiện: người nhận (nếu có) gộp vào một ô, cách nhau bằng dấu chấm phẩy (22/10/2026).
          head: [`FY${x.fiscalYear}`, EXTRA_KIND_LABEL[x.kind] ?? x.kind, x.code, x.eventName ?? "", dmy(x.requestDate), x.requesterName, x.place,
            ...(x.recipients.length
              ? [
                  // Người nhận kèm món · size của từng người: "Nguyễn A (Thun nam L); Trần B (Thun nữ S)".
                  x.recipients.map((p) => (p.items.length ? `${p.employeeName} (${recipientItemsText(p.items)})` : p.employeeName)).join("; "),
                  x.recipients.map((p) => p.employeeCode ?? "Chưa cập nhật").join("; "),
                  "",
                ]
              : [x.employeeName ?? "", x.employeeCode ?? "", x.employeeOldCode ?? ""])],
          cells,
          tail: [dmy(x.issuedAt), x.reason, x.attachments.length || ""],
        };
      }),
      ...extraFromRequests.map((g) => {
        const x = g.first;
        return {
          at: x.issuedAt,
          head: [`FY${x.fiscalYear}`, "Yêu cầu phát sinh", x.requestCode, "", dmy(x.submittedAt), x.secretaryName ?? "", x.place,
            x.employeeName, x.employeeCode ?? "Chưa cập nhật", x.employeeOldCode ?? ""],
          cells: g.cells,
          tail: [dmy(x.issuedAt), x.extraReason ?? "", ""],
        };
      }),
    ].sort((a, b) => a.at.getTime() - b.at.getTime());
    const extraSheet: SheetRow[] = [
      ...heading("CẤP PHÁT SINH ĐỒNG PHỤC", "Ngoài định mức: phiếu P.HC nhập (Cấp sự kiện / Cấp yêu cầu khác) và dòng phát sinh thư ký xin trong yêu cầu. Không tính vào định mức của nhân viên."),
      ...twoRowHeader(
        ["STT", "FY", "Loại", "Mã phiếu / yêu cầu", "Sự kiện / trường hợp", "Ngày yêu cầu", "Người yêu cầu", "Đơn vị", "Người sử dụng", "MSNV", "MSNV cũ"],
        ["Ngày cấp", "Lý do", "Số tệp đính kèm"],
      ),
      ...extraOut.map((x, i) => ({ cells: [i + 1, ...x.head, ...itemCells(x.cells), ...x.tail] })),
      { cells: ["Tổng cộng", "", "", "", "", "", "", "", "", "", "", ...totalCells(extraOut), "", "", ""], kind: "total" },
    ];
    summary.splice(summary.findIndex((row) => row.cells[0] === "Số món chờ thư ký xác nhận nhận hàng") + 1, 0, {
      cells: ["Cấp phát sinh P.HC nhập (cấp sự kiện / cấp yêu cầu khác)", extraIssues.reduce((n, x) => n + x.lines.reduce((m, l) => m + l.quantity, 0), 0)],
    });
    const buf = await buildXlsxBook([
      { name: "Tổng hợp", rows: summary, colWidths: [40, ...cols.map(() => 13), 3, 40, ...cols.map(() => 13)], noFreeze: true },
      { name: "Chi tiết", rows: detail, colWidths: [6, 9, 17, 13, 13, 24, 30, 12, 11, ...itemWidths, 24, 11, 18], autoFilter: true, centerCols: itemWidths.map((_, k) => 9 + k) },
      { name: "Cấp phát sinh", rows: extraSheet, colWidths: [6, 9, 16, 17, 22, 12, 22, 30, 24, 13, 13, ...itemWidths, 11, 36, 8], autoFilter: true, centerCols: itemWidths.map((_, k) => 11 + k) },
    ]);
    sendXlsx(res, `xuat-hang-${fileLabel(r.shortLabel)}${place ? "-" + place.replace(/[^\p{L}\p{N}]+/gu, "_") : ""}.xlsx`, buf);
  } catch (err) {
    handleError(err, res, req);
  }
});

// GET /api/uniform/stock/fy.xlsx — tồn kho năm tài chính: theo loại + theo size, tách cột theo loại giao dịch
router.get("/fy.xlsx", async (req, res) => {
  try {
    if (!canViewUniformReports(req.uniformActor!)) throw new AppError("Bạn không có quyền xem báo cáo", 403);
    const report = await stockService.getStockByFiscalYear(parseFiscalYears(req.query.fiscalYear));
    // Kỳ liền của các năm đã chọn — cùng mốc với số đầu kỳ / tồn cuối trong report.
    const range = { from: report.from, to: report.to };

    // Tách theo loại giao dịch (có dấu) để Đầu kỳ + các cột = Tồn cuối.
    const grouped = await prisma.uniformStockTransaction.groupBy({
      by: ["itemId", "sizeId", "trxType"],
      where: { trxDate: { gte: range.from, lte: range.to }, item: { isActive: true } },
      _sum: { quantity: true },
    });
    const byCell = new Map<string, Record<string, number>>();
    for (const g of grouped) {
      const key = `${g.itemId}::${g.sizeId ?? "_"}`;
      const cur = byCell.get(key) ?? {};
      cur[g.trxType] = (cur[g.trxType] ?? 0) + (g._sum.quantity ?? 0);
      byCell.set(key, cur);
    }
    // HC 03/10/2026: bỏ trả NCC / kiểm kê / huỷ phiếu khỏi quy trình ⇒ cột chính chỉ còn
    // Nhập kho · Nhận lại · Xuất (cấp phát, số dương như màn hình). Dữ liệu cũ còn các loại
    // kia thì gộp vào MỘT cột "Điều chỉnh khác (±)" — chỉ hiện khi khác 0 — cho phương trình vẫn khớp.
    const OTHER = ["SUPPLIER_RETURN", "ADJUST", "VOID"] as const;
    const hasOther = [...byCell.values()].some((t) => OTHER.some((k) => (t[k] ?? 0) !== 0));
    const head = ["Đầu kỳ", "Nhập kho", "Nhận lại", "Xuất (cấp phát)", ...(hasOther ? ["Điều chỉnh khác (±)"] : []), "Tồn cuối"];
    const typeCells = (t: Record<string, number>) => [
      t.RECEIPT ?? 0,
      t.RETURN ?? 0,
      -(t.ISSUE ?? 0),
      ...(hasOther ? [OTHER.reduce((sum, k) => sum + (t[k] ?? 0), 0)] : []),
    ];
    const TYPES = ["RECEIPT", "RETURN", "ISSUE", ...OTHER] as const;

    // Sheet chính GIỐNG màn hình: dòng loại (đậm) rồi ngay dưới là từng size thụt vào.
    const groupedRows: SheetRow[] = [];
    const bySizeRows: SheetRow[] = [];
    const totals = new Array(head.length).fill(0);
    for (const item of report.items) {
      const itemTypes: Record<string, number> = {};
      const sizeRows: SheetRow[] = [];
      for (const sz of item.sizes) {
        const t = byCell.get(`${item.itemId}::${sz.sizeId ?? "_"}`) ?? {};
        for (const k of TYPES) itemTypes[k] = (itemTypes[k] ?? 0) + (t[k] ?? 0);
        const nums = [sz.opening, ...typeCells(t), sz.closing];
        if (item.hasSize) sizeRows.push({ cells: [`Size ${sz.sizeCode ?? "—"}`, ...nums], indent: true });
        bySizeRows.push({ cells: [item.itemName, item.hasSize ? sz.sizeCode ?? "—" : "—", ...nums] });
      }
      const cells = [item.opening, ...typeCells(itemTypes), item.closing];
      cells.forEach((v, i) => (totals[i] += v));
      groupedRows.push({ cells: [item.itemName, ...cells], kind: item.hasSize ? "group" : "data" }, ...sizeRows);
    }

    // Sheet "Nhận lại" (Thy 03/11/2026): từng lần hàng về kho — phiếu Nhận lại công trường và trả kho từ
    // yêu cầu (người nghỉ việc chưa dùng đồ). Tổng = cột "Nhận lại" của sheet Tồn kho.
    const returnTrx = await prisma.uniformStockTransaction.findMany({
      where: { trxType: "RETURN", trxDate: { gte: range.from, lte: range.to }, item: { isActive: true } },
      include: { item: { select: { name: true, sortOrder: true } }, size: { select: { code: true, sortOrder: true } } },
      orderBy: [{ trxDate: "asc" }, { createdAt: "asc" }],
    });
    const returnDocIds = [...new Set(returnTrx.filter((t) => t.refType === docService.STOCK_DOC_REF && t.refId).map((t) => t.refId!))];
    const returnDocs = new Map(
      (returnDocIds.length
        ? await prisma.uniformStockDocument.findMany({ where: { id: { in: returnDocIds } }, select: { id: true, code: true, returnFrom: true, note: true, status: true } })
        : []
      ).map((d) => [d.id, d]),
    );
    const returnRows: SheetRow[] = returnTrx.map((t) => {
      const doc = t.refType === docService.STOCK_DOC_REF && t.refId ? returnDocs.get(t.refId) : undefined;
      return {
        cells: [
          dmy(t.trxDate),
          doc ? `${doc.code}${doc.status === "VOIDED" ? " (đã huỷ)" : ""}` : "—",
          doc?.returnFrom ?? "",
          t.item.name,
          t.size?.code ?? "—",
          t.quantity,
          doc?.note ?? t.note ?? "",
        ],
      };
    });
    const returnTotal = returnTrx.reduce((sum, t) => sum + t.quantity, 0);

    const title = (t: string, note?: string): SheetRow[] => [
      { cells: [], kind: "logo" },
      { cells: [`${t} — NĂM TÀI CHÍNH ${report.shortLabel.replace(/FY/g, "")}`], kind: "title" },
      ...(report.contiguous ? [] : [{ cells: ["Ghi chú", `Tính liền từ FY${report.fiscalYears[0]} đến FY${report.fiscalYear}`], kind: "meta" as const }]),
      // Mốc kỳ tính theo UTC (30/06 23:59:59 UTC) — in theo giờ VN sẽ nhảy sang 1/7.
      { cells: ["Kỳ báo cáo", periodLabel(report.fiscalYears)], kind: "meta" },
      { cells: ["Ngày xuất", dmy(new Date())], kind: "meta" },
      ...(note ? [{ cells: [note], kind: "note" as const }] : []),
      { cells: [] },
    ];
    const buf = await buildXlsxBook([
      {
        name: "Tồn kho",
        rows: [
          ...title("BÁO CÁO TỒN KHO ĐỒNG PHỤC", hasOther ? "Đầu kỳ + Nhập kho + Nhận lại − Xuất ± Điều chỉnh khác = Tồn cuối." : "Đầu kỳ + Nhập kho + Nhận lại − Xuất = Tồn cuối."),
          { cells: ["Vật phẩm / size", ...head], kind: "header" },
          ...groupedRows,
          { cells: ["Tổng cộng", ...totals], kind: "total" },
        ],
        colWidths: [26, 11, 11, 11, 15, ...(hasOther ? [18] : []), 12],
      },
      {
        name: "Theo size",
        rows: [
          ...title("TỒN KHO ĐỒNG PHỤC THEO SIZE", "Mỗi dòng là một món × size — bấm mũi tên ở dòng tiêu đề để lọc theo vật phẩm hoặc size."),
          { cells: ["Vật phẩm", "Size", ...head], kind: "header" },
          ...bySizeRows,
        ],
        colWidths: [22, 9, 11, 11, 11, 15, ...(hasOther ? [18] : []), 12],
        autoFilter: true,
      },
      {
        name: "Nhận lại",
        rows: [
          ...title(
            "HÀNG NHẬN LẠI VỀ KHO",
            returnRows.length
              ? "Mỗi dòng là một món × size của một lần nhận lại: phiếu Nhận lại từ công trường, và trả kho đồ chưa dùng của người nghỉ việc."
              : "Chưa có lần nhận lại nào trong kỳ.",
          ),
          { cells: ["Ngày", "Số phiếu", "Nhận lại từ", "Vật phẩm", "Size", "Số lượng", "Ghi chú / lý do"], kind: "header" },
          ...returnRows,
          { cells: ["Tổng cộng", "", "", "", "", returnTotal, ""], kind: "total" },
        ],
        colWidths: [11, 16, 40, 18, 8, 10, 60],
        autoFilter: returnRows.length > 0,
      },
    ]);
    sendXlsx(res, `ton-kho-${fileLabel(report.shortLabel)}.xlsx`, buf);
  } catch (err) {
    handleError(err, res, req);
  }
});

export { router as uniformStockRouter };
