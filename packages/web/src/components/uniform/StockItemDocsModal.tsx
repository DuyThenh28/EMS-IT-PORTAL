"use client";
/**
 * Các phiếu kho có một món trong kỳ đang xem — mở từ trang Kho khi bấm số "Nhập" của món đó
 * (Thy 09/10/2026). Bấm số phiếu ⇒ trang chi tiết phiếu, nhập sai thì "Huỷ & tạo lại" ở đó.
 * HC 03/10/2026 đã bỏ khung "Phiếu kho" lớn khỏi trang Kho — đây là lối vào gọn theo từng món.
 */
import Link from "next/link";
import { Modal } from "@/components/ui/Modal";
import { Spinner } from "@/components/ui/Spinner";
import { useStockDocumentsForItem } from "@/hooks/useUniform";
import { cn } from "@/lib/utils";

const SIGN: Record<string, 1 | -1> = { RECEIPT: 1, SITE_RETURN: 1, SUPPLIER_RETURN: -1 };

type Doc = { docType: string; itemQuantity?: number | null };
/** Số của món trong phiếu, có dấu (trả NCC là âm) — dùng chung bảng và thẻ điện thoại. */
const qtyOf = (d: Doc) => (d.itemQuantity ?? 0) * (SIGN[d.docType] ?? 1);
const qtyText = (d: Doc) => {
  const qty = qtyOf(d);
  return d.docType === "STOCKTAKE" ? (qty > 0 ? `+${qty}` : qty < 0 ? `−${-qty}` : "khớp") : qty < 0 ? `−${-qty}` : `+${qty}`;
};

export function StockItemDocsModal({
  item,
  fiscalYears,
  spanLabel,
  onClose,
}: {
  item: { id: string; name: string };
  fiscalYears: number[];
  spanLabel: string;
  onClose: () => void;
}) {
  const { documents, isLoading } = useStockDocumentsForItem(item.id, fiscalYears);

  return (
    <Modal open onClose={onClose} title={`Phiếu kho có ${item.name}`}>
      <div className="space-y-3 text-sm">
        <p className="text-muted">
          {spanLabel} · bấm số phiếu để xem chi tiết. Nhập sai số lượng thì mở phiếu và bấm <strong className="text-main">Huỷ &amp; tạo lại</strong>.
        </p>
        {isLoading ? (
          <div className="flex justify-center py-6"><Spinner /></div>
        ) : documents.length === 0 ? (
          <p className="rounded-lg border border-border px-3 py-6 text-center text-muted">Chưa có phiếu nào có món này trong kỳ đang xem.</p>
        ) : (
          <>
          {/* Điện thoại (Thy 05/11/2026): mỗi phiếu một dòng thẻ — số phiếu + số lượng bên phải, dòng phụ loại · ngày · người lập. */}
          <ul className="max-h-[60vh] divide-y divide-border overflow-y-auto rounded-lg border border-border md:hidden">
            {documents.map((d) => {
              const voided = d.status === "VOIDED";
              return (
                <li key={d.id} className={cn("px-3 py-2", voided && "text-muted")}>
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="min-w-0">
                      <Link href={`/uniform/stock/documents/${d.id}`} className={cn("font-semibold text-turquoise-dark hover:underline", voided && "line-through")}>
                        {d.code}
                      </Link>
                      {voided && <span className="ml-1.5 whitespace-nowrap rounded bg-red-50 px-1.5 py-0.5 text-[11px] font-medium text-red-700">Đã huỷ</span>}
                    </span>
                    <span className={cn("shrink-0 font-semibold tabular-nums", !voided && (qtyOf(d) < 0 ? "text-red-700" : "text-emerald-700"))}>{qtyText(d)}</span>
                  </div>
                  <p className="text-xs text-muted">
                    {d.label} · {new Date(d.docDate).toLocaleDateString("vi-VN")} · {d.createdByName ?? "—"}
                  </p>
                </li>
              );
            })}
          </ul>
          <div className="max-h-[60vh] overflow-y-auto rounded-lg border border-border max-md:hidden">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-app text-xs text-muted">
                <tr>
                  <th className="px-3 py-2 text-left font-medium">Số phiếu</th>
                  <th className="px-3 py-2 text-left font-medium">Loại</th>
                  <th className="px-3 py-2 text-left font-medium">Ngày</th>
                  <th className="px-3 py-2 text-right font-medium">{item.name}</th>
                  <th className="px-3 py-2 text-left font-medium">Người lập</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {documents.map((d) => {
                  const voided = d.status === "VOIDED";
                  const qty = qtyOf(d);
                  return (
                    <tr key={d.id} className={cn(voided && "text-muted")}>
                      <td className="px-3 py-2">
                        <Link href={`/uniform/stock/documents/${d.id}`} className={cn("font-semibold text-turquoise-dark hover:underline", voided && "line-through")}>
                          {d.code}
                        </Link>
                        {voided && <span className="ml-1.5 rounded bg-red-50 px-1.5 py-0.5 text-[11px] font-medium text-red-700">Đã huỷ</span>}
                      </td>
                      <td className="px-3 py-2 text-xs">{d.label}</td>
                      <td className="whitespace-nowrap px-3 py-2 text-xs tabular-nums">{new Date(d.docDate).toLocaleDateString("vi-VN")}</td>
                      <td className={cn("px-3 py-2 text-right font-semibold tabular-nums", !voided && (qty < 0 ? "text-red-700" : "text-emerald-700"))}>
                        {qtyText(d)}
                      </td>
                      <td className="px-3 py-2 text-xs text-muted">{d.createdByName ?? "—"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          </>
        )}
      </div>
    </Modal>
  );
}
