"use client";
/**
 * LẬP PHIẾU KHO — nhập kho / trả nhà cung cấp / nhận lại / kiểm kê, nhiều món một lần.
 *
 * Lưới giống bảng tồn: mỗi loại áo một hàng, mỗi size một ô — gõ số rồi Tab sang
 * ô kế, bấm Lưu MỘT lần cho cả phiếu (thay cho "chọn 1 món → OK → chọn món khác").
 *  · Trả NCC: hiện tồn dưới từng ô, chặn ngay khi gõ quá tồn (API kiểm lại lần nữa).
 *  · Kiểm kê: ô nhập là SỐ ĐẾM THỰC TẾ; dưới ô hiện số trên sổ và chênh lệch. Ô để
 *    trống = không kiểm ô đó. Hệ thống tự điều chỉnh phần lệch khi lưu.
 * Đã nhập dở mà bấm Huỷ / X / Esc ⇒ hỏi lại trước khi bỏ.
 * "Huỷ & tạo lại" mở hộp này với số của phiếu cũ (`draft.lines`).
 * Nhập kho (Thy 20/10/2026): ô size / món SẮP HẾT viền cam (tồn dưới 200) / đỏ (dưới 100) kèm "tồn N"
 * ngay dưới ô — không thêm khung nhắc riêng cho đỡ chiếm chỗ.
 */
import { useMemo, useState } from "react";
import { Plus } from "lucide-react";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { confirmTicket } from "@/components/ui/confirm";
import { useToast } from "@/components/ui/Toast";
import { uniformMutate, useStockBalance, useSuppliers } from "@/hooks/useUniform";
import { STOCK_DOC_LABELS, type StockDocType, type UniformItem } from "@/types/uniform";
import { cn } from "@/lib/utils";
import { CRITICAL_STOCK, LOW_STOCK } from "@/lib/uniform-stock-level";

export interface StockDocumentDraft {
  docType: StockDocType;
  supplierId?: string | null;
  returnFrom?: string | null;
  invoiceNo?: string | null;
  note?: string | null;
  /** quantity = số lượng; kiểm kê dùng countedQty. */
  lines?: { itemId: string; sizeId: string | null; quantity: number; countedQty?: number | null }[];
  /** Phiếu cũ mà phiếu này thay thế. */
  replacesId?: string | null;
  replacesCode?: string | null;
  /** Lý do huỷ phiếu cũ — phiếu cũ chỉ bị huỷ khi phiếu này LƯU thành công (cùng một lần ghi). */
  replaceReason?: string | null;
  /** Ngày của phiếu cũ (YYYY-MM-DD) — tạo lại giữ đúng ngày, không nhảy sang hôm nay. */
  docDate?: string | null;
}

const HELP: Record<StockDocType, string> = {
  RECEIPT: "Hàng mua về từ nhà cung cấp — tăng tồn. Gõ số lượng từng size, Tab để sang ô kế.",
  SUPPLIER_RETURN: "Hàng lỗi / sai size gửi trả nhà cung cấp — giảm tồn. Dưới mỗi ô là số đang tồn.",
  SITE_RETURN: "Công trường / nhân viên trả hàng về kho (đổi size, nghỉ việc, chưa dùng) — tăng tồn.",
  STOCKTAKE:
    "Đếm hàng thực tế trong kho rồi nhập SỐ ĐẾM ĐƯỢC vào từng ô. Hệ thống so với số trên sổ và tự điều chỉnh phần chênh lệch. Ô để trống = không kiểm ô đó.",
};

// Ngày theo giờ máy (VN), không theo UTC: toISOString() trước 07:00 sáng ra ngày hôm qua.
const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const cellKey = (itemId: string, sizeId: string | null) => `${itemId}::${sizeId ?? "_"}`;
const parseKey = (key: string) => {
  const [itemId, size] = key.split("::");
  return { itemId, sizeId: size === "_" ? null : size };
};

export function StockDocumentModal({
  draft,
  items,
  onClose,
  onDone,
}: {
  draft: StockDocumentDraft;
  items: UniformItem[];
  onClose: () => void;
  onDone: (doc: { id: string; code: string }) => void;
}) {
  const { toast } = useToast();
  const { docType } = draft;
  const isStocktake = docType === "STOCKTAKE";
  const isReturnToSupplier = docType === "SUPPLIER_RETURN";
  const isReceipt = docType === "RECEIPT";
  // HC 03/10/2026: bỏ quản lý nhà cung cấp — phiếu nhập không còn chọn NCC.
  const needsSupplier = false;
  const showStock = isStocktake || isReturnToSupplier;
  const { suppliers, mutate: mutateSuppliers } = useSuppliers(needsSupplier);
  const { balance } = useStockBalance(true);
  const onHand = useMemo(() => new Map(balance.map((r) => [cellKey(r.itemId, r.sizeId), r.quantity])), [balance]);

  const [docDate, setDocDate] = useState(draft.docDate ?? todayIso());
  const [supplierId, setSupplierId] = useState(draft.supplierId ?? "");
  const [newSupplier, setNewSupplier] = useState<string | null>(null);
  const [returnFrom, setReturnFrom] = useState(draft.returnFrom ?? "");
  const [invoiceNo, setInvoiceNo] = useState(draft.invoiceNo ?? "");
  const [note, setNote] = useState(draft.note ?? "");
  /** Giá trị ô: số (đã nhập) hoặc undefined (trống). Kiểm kê cần phân biệt "0" với "không kiểm". */
  const [cells, setCells] = useState<Record<string, number | undefined>>(() =>
    Object.fromEntries(
      (draft.lines ?? []).map((l) => [cellKey(l.itemId, l.sizeId), isStocktake ? l.countedQty ?? undefined : l.quantity]),
    ),
  );
  const [busy, setBusy] = useState(false);
  const [askDiscard, setAskDiscard] = useState(false);

  const active = useMemo(() => items.filter((i) => i.isActive).sort((a, b) => a.sortOrder - b.sortOrder), [items]);
  const sized = active.filter((i) => i.hasSize);
  const unsized = active.filter((i) => !i.hasSize);

  // Size / món sắp hết — chỉ tính ô ĐÃ CÓ giao dịch (size chưa từng nhập như 8XL không phải "sắp hết"),
  // cùng cách đếm với ô "N size / món sắp hết" trên trang Kho.
  const lowCells = useMemo(() => {
    if (!isReceipt) return [];
    return active.flatMap((item) => {
      const sizes = item.hasSize ? [...item.sizes].sort((a, b) => a.sortOrder - b.sortOrder) : [null];
      return sizes
        .map((sz) => ({ item, sizeCode: sz?.code ?? null, key: cellKey(item.id, sz?.id ?? null) }))
        .filter((c) => onHand.has(c.key) && (onHand.get(c.key) ?? 0) < LOW_STOCK)
        .map((c) => ({ ...c, stock: onHand.get(c.key) ?? 0 }));
    });
  }, [isReceipt, active, onHand]);
  const lowKeys = useMemo(() => new Set(lowCells.map((c) => c.key)), [lowCells]);
  const entered = Object.entries(cells).filter(([, v]) => v !== undefined && (isStocktake || v > 0)) as [string, number][];
  const lines = entered.map(([key, v]) =>
    isStocktake ? { ...parseKey(key), quantity: 0, countedQty: v } : { ...parseKey(key), quantity: v },
  );
  const total = isStocktake ? 0 : lines.reduce((s, l) => s + l.quantity, 0);
  const diffs = isStocktake ? entered.map(([key, v]) => v - (onHand.get(key) ?? 0)) : [];
  const plus = diffs.filter((d) => d > 0).reduce((s, d) => s + d, 0);
  const minus = diffs.filter((d) => d < 0).reduce((s, d) => s - d, 0);
  const over = isReturnToSupplier ? entered.filter(([key, v]) => v > (onHand.get(key) ?? 0)) : [];

  // Đã nhập gì chưa — để hỏi lại trước khi đóng (không hỏi với ô trống).
  const dirty =
    entered.length > 0 ||
    !!note.trim() ||
    !!invoiceNo.trim() ||
    (!!returnFrom.trim() && returnFrom !== (draft.returnFrom ?? "")) ||
    (!!supplierId && supplierId !== (draft.supplierId ?? ""));

  function requestClose() {
    if (busy) return;
    if (dirty) setAskDiscard(true);
    else onClose();
  }

  function setCell(key: string, raw: string) {
    setCells((prev) => ({
      ...prev,
      [key]: raw === "" ? undefined : Math.max(0, Math.min(100000, Math.floor(Number(raw) || 0))),
    }));
  }

  /** Kiểm kê: điền số trên sổ vào các ô còn trống — HC chỉ sửa ô đếm khác sổ. */
  function fillFromBook() {
    setCells((prev) => {
      const next = { ...prev };
      for (const item of active) {
        const keys = item.hasSize ? item.sizes.map((s) => cellKey(item.id, s.id)) : [cellKey(item.id, null)];
        for (const k of keys) if (next[k] === undefined) next[k] = onHand.get(k) ?? 0;
      }
      return next;
    });
  }

  async function addSupplier() {
    const name = newSupplier?.trim();
    if (!name) return;
    const ok = await confirmTicket({ title: `Thêm nhà cung cấp "${name}"?`, body: "Nhà cung cấp được lưu vào danh mục để chọn ở các phiếu sau.", confirmLabel: "Thêm" });
    if (!ok) return;
    try {
      const created = await uniformMutate<{ id: string }>("/api/uniform/stock/suppliers", { name }, "POST", ok);
      await mutateSuppliers();
      setSupplierId(created.id);
      setNewSupplier(null);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Không thêm được nhà cung cấp", "error");
    }
  }

  async function save() {
    if (needsSupplier && !supplierId) return toast("Chọn nhà cung cấp", "error");
    if (docType === "SITE_RETURN" && !returnFrom.trim()) return toast("Ghi rõ nhận lại từ công trường / người nào", "error");
    if (isStocktake && !note.trim()) return toast("Ghi đợt / lý do kiểm kê", "error");
    if (lines.length === 0) return toast(isStocktake ? "Nhập số đếm cho ít nhất một ô" : "Nhập số lượng cho ít nhất một ô", "error");
    if (over.length) return toast("Có ô trả vượt tồn — sửa các ô viền đỏ", "error");
    const ok = await confirmTicket({
      title: `Lập ${STOCK_DOC_LABELS[docType].toLowerCase()}${draft.replacesCode ? ` thay ${draft.replacesCode}` : ""}?`,
      body: isStocktake
        ? `${lines.length} ô đã đếm · chênh tăng ${plus} · chênh giảm ${minus}. Tồn kho được điều chỉnh theo số đếm.`
        : `${lines.length} dòng · tổng ${total} món · ngày ${new Date(docDate).toLocaleDateString("vi-VN")}. Tồn kho được cập nhật ngay.${
          draft.replacesCode ? ` Phiếu ${draft.replacesCode} bị huỷ cùng lúc.` : ""}`,
      confirmLabel: "Lập phiếu",
    });
    if (!ok) return;
    setBusy(true);
    try {
      const created = await uniformMutate<{ id: string; code: string }>("/api/uniform/stock/documents", {
        docType,
        docDate,
        supplierId: needsSupplier ? supplierId : null,
        returnFrom: docType === "SITE_RETURN" ? returnFrom.trim() : null,
        invoiceNo: invoiceNo.trim() || null,
        note: note.trim() || null,
        replacesId: draft.replacesId ?? null,
        replaceReason: draft.replaceReason ?? null,
        lines,
      }, "POST", ok);
      onDone(created);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Không lưu được phiếu", "error");
    } finally {
      setBusy(false);
    }
  }

  const input = "rounded-lg border border-border bg-app px-2.5 py-1.5 text-sm text-main focus:outline-none focus:ring-2 focus:ring-turquoise/40";

  // Hàm trả JSX (không phải component) — khai báo component trong component làm
  // ô nhập bị dựng lại mỗi lần gõ và mất focus.
  function qtyCell(item: UniformItem, sizeId: string | null, label?: string) {
    const key = cellKey(item.id, sizeId);
    const value = cells[key];
    const stock = onHand.get(key) ?? 0;
    const has = value !== undefined && (isStocktake || value > 0);
    const tooMuch = isReturnToSupplier && (value ?? 0) > stock;
    const diff = isStocktake && value !== undefined ? value - stock : 0;
    const low = isReceipt && lowKeys.has(key);
    const critical = low && stock < CRITICAL_STOCK;
    return (
      <label key={key} className="flex w-16 shrink-0 flex-col items-center gap-0.5">
        {label && <span className="text-[10px] font-medium uppercase tracking-wide text-muted">{label}</span>}
        <input
          type="number"
          inputMode="numeric"
          min={0}
          value={value === undefined || (!isStocktake && value === 0) ? "" : value}
          placeholder={isStocktake ? "–" : "0"}
          onChange={(e) => setCell(key, e.target.value)}
          onFocus={(e) => e.target.select()}
          aria-label={`${item.name}${label ? ` size ${label}` : ""}`}
          className={cn(
            "w-full rounded-md border px-1 py-1.5 text-center text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-turquoise/40",
            tooMuch
              ? "border-red-500 bg-red-50 text-red-700"
              : isStocktake && value !== undefined && diff !== 0
                ? "border-amber-400 bg-amber-50 font-semibold text-amber-900"
                : has
                  ? "border-turquoise/60 bg-turquoise/5 font-semibold text-main"
                  : low
                    ? critical ? "border-red-400 bg-red-50/60 text-main" : "border-amber-400 bg-amber-50/60 text-main"
                    : "border-border bg-app text-main",
          )}
        />
        {low && (
          <span className={cn("text-[10px] font-medium tabular-nums", critical ? "text-red-600" : "text-amber-700")}>tồn {stock}</span>
        )}
        {showStock && (
          <span className={cn("text-[10px] tabular-nums", tooMuch ? "text-red-600" : "text-muted")}>
            {isStocktake ? "sổ" : "tồn"} {stock}
          </span>
        )}
        {isStocktake && value !== undefined && (
          <span className={cn("text-[10px] font-semibold tabular-nums", diff > 0 ? "text-emerald-700" : diff < 0 ? "text-red-600" : "text-muted")}>
            {diff === 0 ? "khớp" : diff > 0 ? `+${diff}` : diff}
          </span>
        )}
      </label>
    );
  }

  const rowTotal = (item: UniformItem) =>
    item.sizes.reduce((s, sz) => s + (cells[cellKey(item.id, sz.id)] ?? 0), 0);

  return (
    <>
      <Modal
        open
        onClose={requestClose}
        title={draft.replacesCode ? `${STOCK_DOC_LABELS[docType]} — tạo lại thay ${draft.replacesCode}` : STOCK_DOC_LABELS[docType]}
        maxWidthClass="w-[min(calc(100vw-2rem),64rem)]"
        closeOnOverlayClick={false}
      >
        <div className="space-y-5">
          <p className="text-sm text-muted">{HELP[docType]}</p>

          {/* Đầu phiếu */}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <label className="flex flex-col gap-1">
              <span className="text-xs font-medium text-muted">{isStocktake ? "Ngày kiểm kê" : "Ngày phiếu"}</span>
              <input type="date" value={docDate} onChange={(e) => setDocDate(e.target.value)} className={input} />
            </label>
            {needsSupplier ? (
              <label className="flex flex-col gap-1 lg:col-span-2">
                <span className="text-xs font-medium text-muted">Nhà cung cấp</span>
                {newSupplier === null ? (
                  <div className="flex gap-2">
                    <select value={supplierId} onChange={(e) => setSupplierId(e.target.value)} className={cn(input, "min-w-0 flex-1")}>
                      <option value="">— chọn nhà cung cấp —</option>
                      {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                    </select>
                    <button type="button" onClick={() => setNewSupplier("")} className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-turquoise-dark hover:underline">
                      <Plus size={12} /> NCC mới
                    </button>
                  </div>
                ) : (
                  <div className="flex gap-2">
                    <input
                      autoFocus
                      value={newSupplier}
                      onChange={(e) => setNewSupplier(e.target.value)}
                      onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addSupplier(); } }}
                      placeholder="Tên nhà cung cấp"
                      className={cn(input, "min-w-0 flex-1")}
                    />
                    <Button size="sm" type="button" onClick={addSupplier} disabled={!newSupplier.trim()}>Thêm</Button>
                    <Button size="sm" variant="ghost" type="button" onClick={() => setNewSupplier(null)}>Huỷ</Button>
                  </div>
                )}
              </label>
            ) : docType === "SITE_RETURN" ? (
              <label className="flex flex-col gap-1 lg:col-span-2">
                <span className="text-xs font-medium text-muted">Nhận lại từ</span>
                <input value={returnFrom} onChange={(e) => setReturnFrom(e.target.value)} placeholder="VD: Công trường Landmark A — Tú (thư ký)" className={input} />
              </label>
            ) : isStocktake ? (
              // Chỉ phiếu KIỂM KÊ (20/10/2026: trước rơi cả vào phiếu Nhập kho, trùng ô Ghi chú bên dưới).
              <label className="flex flex-col gap-1 lg:col-span-3">
                <span className="text-xs font-medium text-muted">Đợt / lý do kiểm kê (bắt buộc)</span>
                <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="VD: Kiểm kê cuối quý 1 FY2027" className={input} />
              </label>
            ) : null}
            {!isStocktake && (
              <label className="flex flex-col gap-1">
                <span className="text-xs font-medium text-muted">{needsSupplier ? "Số hoá đơn / chứng từ" : "Số chứng từ (nếu có)"}</span>
                <input value={invoiceNo} onChange={(e) => setInvoiceNo(e.target.value)} placeholder="VD: HD-000123" className={input} />
              </label>
            )}
          </div>

          {isStocktake && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-app/60 px-3 py-2 text-xs text-muted">
              <span>Đếm cả kho? Điền sẵn số trên sổ rồi chỉ sửa những ô đếm ra khác.</span>
              <button type="button" onClick={fillFromBook} className="font-medium text-turquoise-dark hover:underline">
                Điền số trên sổ vào ô trống
              </button>
            </div>
          )}

          {/* Lưới số lượng */}
          <div className="overflow-hidden rounded-xl border border-border">
            {sized.map((item) => (
              <div key={item.id} className="flex flex-wrap items-start gap-3 border-b border-border px-4 py-3 last:border-0">
                <div className="w-32 shrink-0 pt-4">
                  <p className="text-sm font-medium text-main">{item.name}</p>
                  <p className="text-[11px] text-muted">{!isStocktake && rowTotal(item) > 0 ? `${rowTotal(item)} ${item.unit}` : item.unit}</p>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {[...item.sizes].sort((a, b) => a.sortOrder - b.sortOrder).map((sz) => qtyCell(item, sz.id, sz.code))}
                </div>
              </div>
            ))}
            {unsized.length > 0 && (
              <div className="flex flex-wrap items-start gap-6 bg-app/40 px-4 py-3">
                {unsized.map((item) => (
                  <div key={item.id} className="flex items-start gap-2">
                    <div className="pt-1.5">
                      <p className="text-sm font-medium text-main">{item.name}</p>
                      <p className="text-[11px] text-muted">{item.unit}</p>
                    </div>
                    {qtyCell(item, null)}
                  </div>
                ))}
              </div>
            )}
          </div>

          {!isStocktake && (
            <label className="flex flex-col gap-1">
              <span className="text-xs font-medium text-muted">Ghi chú</span>
              <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Không bắt buộc" className={input} />
            </label>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
            <p className="text-sm text-muted">
              {isStocktake ? (
                lines.length > 0 ? (
                  <>
                    Đã đếm <strong className="text-main">{lines.length}</strong> ô · thừa <strong className="text-emerald-700">+{plus}</strong> · thiếu{" "}
                    <strong className="text-red-600">−{minus}</strong>
                  </>
                ) : (
                  "Chưa nhập số đếm"
                )
              ) : total > 0 ? (
                <>
                  <strong className="text-main">{total}</strong> món · {lines.length} dòng
                  {over.length > 0 && <span className="ml-2 text-red-600">· {over.length} ô trả vượt tồn</span>}
                </>
              ) : (
                "Chưa nhập số lượng"
              )}
            </p>
            <div className="flex gap-2">
              <Button variant="ghost" size="sm" onClick={requestClose} disabled={busy}>Huỷ</Button>
              <Button size="sm" loading={busy} disabled={lines.length === 0 || over.length > 0} onClick={save}>
                {isStocktake ? "Lưu & điều chỉnh tồn" : "Lưu phiếu"}
              </Button>
            </div>
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={askDiscard}
        title="Bỏ phiếu đang nhập?"
        confirmLabel="Bỏ phiếu"
        cancelLabel="Tiếp tục nhập"
        tone="danger"
        onConfirm={() => { setAskDiscard(false); onClose(); }}
        onClose={() => setAskDiscard(false)}
      >
        Các số đã nhập trên phiếu sẽ mất và không lưu vào kho.
        {draft.replacesCode && ` Phiếu ${draft.replacesCode} vẫn giữ nguyên, chưa bị huỷ.`}
      </ConfirmDialog>
    </>
  );
}
