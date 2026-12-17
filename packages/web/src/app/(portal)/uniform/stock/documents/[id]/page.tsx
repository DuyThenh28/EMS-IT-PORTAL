"use client";
/**
 * Chi tiết PHIẾU KHO — in / lưu PDF, tải Excel, huỷ phiếu, huỷ & tạo lại.
 *
 * Sửa sai = HUỶ (giao dịch đảo ngược, có lý do) rồi TẠO LẠI từ số cũ — không sửa
 * thẳng số đã ghi. Hàng của phiếu đã được cấp đi làm tồn âm thì API chặn huỷ và
 * nói rõ size nào; khi đó dùng Kiểm kê.
 */
import { useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { ArrowLeft, Ban, FileSpreadsheet, Printer, RotateCcw } from "lucide-react";
import { TopBar } from "@/components/layout/TopBar";
import { UniformAccessGuard } from "@/components/uniform/UniformAccessGuard";
import { StockDocumentModal, type StockDocumentDraft } from "@/components/uniform/StockDocumentModal";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { CONFIRMED_IN_DIALOG } from "@/components/ui/confirm";
import { Spinner } from "@/components/ui/Spinner";
import { useToast } from "@/components/ui/Toast";
import { uniformMutate, useStockDocument, useUniformItems } from "@/hooks/useUniform";
import type { StockDocumentDetail } from "@/types/uniform";

const PARTY_LABEL: Record<string, string> = {
  RECEIPT: "Người giao hàng",
  SUPPLIER_RETURN: "Người nhận hàng (NCC)",
  SITE_RETURN: "Người trả hàng",
  STOCKTAKE: "Người kiểm đếm",
};

export default function StockDocumentPage() {
  return (
    <UniformAccessGuard need="HC" title="Phiếu kho">
      <StockDocumentContent />
    </UniformAccessGuard>
  );
}

function StockDocumentContent() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const { toast } = useToast();
  const { document: doc, isLoading, error, mutate } = useStockDocument(params.id);
  const { items } = useUniformItems();
  const [voidMode, setVoidMode] = useState<"void" | "recreate" | null>(null);
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState<StockDocumentDraft | null>(null);

  if (isLoading) return <div className="flex justify-center py-20"><Spinner /></div>;
  if (error || !doc) {
    return (
      <div className="p-6 text-sm text-muted">
        Không tìm thấy phiếu. <Link href="/uniform/stock" className="text-turquoise-dark hover:underline">Về kho</Link>
      </div>
    );
  }

  const voided = doc.status === "VOIDED";

  async function doVoid(reason?: string) {
    if (!doc || !reason) return;
    if (voidMode === "recreate") {
      // KHÔNG huỷ ở đây: phiếu cũ chỉ bị huỷ khi phiếu mới lưu thành công (server gộp một transaction).
      setDraft({
        docType: doc.docType,
        supplierId: doc.supplier?.id ?? null,
        returnFrom: doc.returnFrom,
        invoiceNo: doc.invoiceNo,
        note: doc.note,
        lines: doc.lines.map((l) => ({ itemId: l.itemId, sizeId: l.sizeId, quantity: l.quantity, countedQty: l.countedQty })),
        replacesId: doc.id,
        replacesCode: doc.code,
        replaceReason: reason,
        docDate: String(doc.docDate).slice(0, 10),
      });
      setVoidMode(null);
      return;
    }
    setBusy(true);
    try {
      await uniformMutate(`/api/uniform/stock/documents/${doc.id}/void`, { reason }, "POST", CONFIRMED_IN_DIALOG); // ConfirmDialog có ô lý do
      await mutate();
      toast(`Đã huỷ ${doc.code} — tồn kho đã được trả lại như trước khi lập phiếu`, "success");
      setVoidMode(null);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Không huỷ được phiếu", "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <TopBar title={doc.code} subtitle={doc.label}>
        {/* Điện thoại (Thy 05/11/2026): nút chia đôi bề ngang, chữ một dòng; nút lẻ cuối giãn hết hàng. */}
        <div className="flex flex-wrap gap-2 max-md:w-full max-md:[&>*]:flex-1 max-md:[&>*]:basis-[calc(50%-4px)] max-md:[&_button]:w-full max-md:[&_button]:justify-center max-md:[&_button]:whitespace-nowrap">
          <Link href="/uniform/stock">
            <Button variant="ghost" size="sm"><ArrowLeft size={14} className="inline mr-1" />Quay lại</Button>
          </Link>
          <Button variant="ghost" size="sm" onClick={() => window.print()}>
            <Printer size={14} className="inline mr-1" />In / Lưu PDF
          </Button>
          <a href={`/api/uniform/stock/documents/${doc.id}/export.xlsx`} download={`${doc.code}.xlsx`}>
            <Button variant="ghost" size="sm"><FileSpreadsheet size={14} className="inline mr-1" />Tải Excel</Button>
          </a>
          {!voided && !doc.sourceRequests?.length && (
            <>
              <Button variant="ghost" size="sm" onClick={() => setVoidMode("recreate")}>
                <RotateCcw size={14} className="inline mr-1" />Huỷ & tạo lại
              </Button>
              <Button variant="danger" size="sm" onClick={() => setVoidMode("void")}>
                <Ban size={14} className="inline mr-1" />Huỷ phiếu
              </Button>
            </>
          )}
        </div>
      </TopBar>

      <div className="p-6 space-y-4 max-md:p-3">
        {voided && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-5 py-3 text-sm text-red-800 max-md:px-4">
            <p className="font-semibold">Phiếu đã huỷ</p>
            <p className="mt-0.5">
              Lý do: {doc.voidReason ?? "—"} · {doc.voidedByName ?? "—"}
              {doc.voidedAt ? ` · ${new Date(doc.voidedAt).toLocaleString("vi-VN")}` : ""}
            </p>
            {doc.replacedBy && (
              <p className="mt-0.5">
                Đã tạo lại bằng phiếu{" "}
                <Link href={`/uniform/stock/documents/${doc.replacedBy.id}`} className="font-semibold underline">{doc.replacedBy.code}</Link>
              </p>
            )}
          </div>
        )}
        {doc.replaces && (
          <div className="rounded-xl border border-border bg-surface px-5 py-3 text-sm text-muted max-md:px-4">
            Phiếu này lập lại thay cho{" "}
            <Link href={`/uniform/stock/documents/${doc.replaces.id}`} className="font-semibold text-turquoise-dark hover:underline">{doc.replaces.code}</Link>
            {" "}(đã huỷ).
          </div>
        )}

        <PrintableDocument doc={doc} />
      </div>

      <ConfirmDialog
        open={!!voidMode}
        title={voidMode === "recreate" ? `Huỷ ${doc.code} và tạo lại` : `Huỷ ${doc.code}`}
        confirmLabel={voidMode === "recreate" ? "Mở phiếu mới" : "Huỷ phiếu"}
        cancelLabel="Quay lại"
        tone="danger"
        busy={busy}
        reason={{ label: "Lý do huỷ", placeholder: "VD: nhập nhầm số lượng size L, sai nhà cung cấp…" }}
        onConfirm={doVoid}
        onClose={() => setVoidMode(null)}
      >
        <p>
          Hệ thống ghi giao dịch <strong>đảo ngược</strong> từng dòng của phiếu, tồn kho trở về như trước khi lập.
          Phiếu vẫn được giữ lại với dấu “Đã huỷ” để đối chiếu.
        </p>
        {voidMode === "recreate" && (
          <p className="mt-2 text-xs text-muted">Phiếu mới mở sẵn với số cũ — sửa ô sai rồi lưu. {doc.code} chỉ bị huỷ khi phiếu mới lưu xong; đóng phiếu mới thì {doc.code} giữ nguyên.</p>
        )}
      </ConfirmDialog>

      {draft && (
        <StockDocumentModal
          draft={draft}
          items={items}
          onClose={() => setDraft(null)}
          onDone={(created) => {
            setDraft(null);
            toast(`Đã lập ${created.code}`, "success");
            router.push(`/uniform/stock/documents/${created.id}`);
          }}
        />
      )}
    </>
  );
}

/** Tờ phiếu — cũng là vùng được in (.print-area). */
function PrintableDocument({ doc }: { doc: StockDocumentDetail }) {
  const date = (d: string) => new Date(d).toLocaleDateString("vi-VN");
  return (
    // Điện thoại (Thy 05/11/2026) — chỉ màn hình (`@media screen`), bản in A4 hẹp hơn 768px vẫn giữ nguyên mẫu cũ: lề p-4, đầu phiếu xếp dọc, dòng hàng thành danh sách (bảng chỉ còn trên máy tính / bản in).
    <article className="print-area mx-auto max-w-4xl rounded-xl border border-border bg-surface p-8 text-main [@media_screen_and_(max-width:767px)]:p-4">
      <header className="flex items-start justify-between gap-6 border-b border-border pb-4 [@media_screen_and_(max-width:767px)]:flex-col [@media_screen_and_(max-width:767px)]:gap-2">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-muted">Phòng Hành chính · Kho đồng phục</p>
          <h1 className="mt-1 text-xl font-bold uppercase">{doc.label}</h1>
          {doc.status === "VOIDED" && <p className="mt-1 text-sm font-bold uppercase text-red-600">Đã huỷ</p>}
        </div>
        <dl className="text-right text-sm [@media_screen_and_(max-width:767px)]:text-left">
          <div><dt className="inline text-muted">Số phiếu: </dt><dd className="inline font-semibold">{doc.code}</dd></div>
          <div><dt className="inline text-muted">Ngày: </dt><dd className="inline">{date(doc.docDate)}</dd></div>
        </dl>
      </header>

      <dl className="grid grid-cols-[10rem_1fr] gap-x-4 gap-y-1.5 py-4 text-sm [@media_screen_and_(max-width:767px)]:grid-cols-[7.5rem_minmax(0,1fr)] [@media_screen_and_(max-width:767px)]:gap-x-3 [@media_screen_and_(max-width:767px)]:[overflow-wrap:anywhere]">
        {doc.supplier ? (
          <>
            <dt className="text-muted">Nhà cung cấp</dt>
            <dd className="font-medium">{doc.supplier.name}{doc.supplier.taxCode ? ` · MST ${doc.supplier.taxCode}` : ""}</dd>
          </>
        ) : doc.docType === "SITE_RETURN" ? (
          <>
            <dt className="text-muted">Nhận lại từ</dt>
            <dd className="font-medium">{doc.returnFrom ?? "—"}</dd>
          </>
        ) : null}
        {!!doc.sourceRequests?.length && (
          <>
            <dt className="text-muted">Trả kho từ yêu cầu</dt>
            <dd>
              {doc.sourceRequests.map((r, i) => (
                <span key={r.id}>
                  {i > 0 && ", "}
                  <Link href={`/uniform/requests/${r.id}#tra-kho`} className="font-medium text-turquoise-dark hover:underline">{r.code}</Link>
                  <span className="text-muted"> ({r.employeeName})</span>
                </span>
              ))}
              <span className="block text-xs text-muted print:hidden">Phiếu tự tạo khi P.HC xác nhận nhận lại — không huỷ ở đây.</span>
            </dd>
          </>
        )}
        {doc.docType !== "STOCKTAKE" && (
          <>
            <dt className="text-muted">Số hoá đơn / chứng từ</dt>
            <dd>{doc.invoiceNo ?? "—"}</dd>
          </>
        )}
        {doc.note && (
          <>
            <dt className="text-muted">{doc.docType === "STOCKTAKE" ? "Đợt / lý do kiểm kê" : "Ghi chú"}</dt>
            <dd>{doc.note}</dd>
          </>
        )}
      </dl>

      <ul className="divide-y divide-border/60 border-y border-border text-sm md:hidden print:!hidden">
        {doc.lines.map((l, i) => (
          <li key={l.id} className="flex items-baseline gap-2 py-2">
            <span className="w-5 shrink-0 text-right text-xs tabular-nums text-muted">{i + 1}</span>
            <span className="min-w-0 flex-1">
              <span className="font-medium">{l.item.name}</span>
              {l.size && <span className="ml-1.5 rounded bg-app px-1.5 py-0.5 text-xs font-semibold ring-1 ring-inset ring-border">{l.size.code}</span>}
              {doc.docType === "STOCKTAKE" && (
                <span className="block text-xs text-muted">Trên sổ {l.systemQty ?? "—"} · đếm thực tế <b className="text-main">{l.countedQty ?? "—"}</b></span>
              )}
            </span>
            {doc.docType === "STOCKTAKE" ? (
              <span className={`shrink-0 font-semibold tabular-nums ${l.quantity > 0 ? "text-emerald-700" : l.quantity < 0 ? "text-red-600" : "text-muted"}`}>
                {l.quantity === 0 ? "khớp" : l.quantity > 0 ? `+${l.quantity}` : l.quantity}
              </span>
            ) : (
              <span className="shrink-0 tabular-nums"><b>{l.quantity}</b> <span className="text-xs text-muted">{l.item.unit}</span></span>
            )}
          </li>
        ))}
        <li className="flex items-baseline justify-between py-2 font-semibold">
          {doc.docType === "STOCKTAKE" ? "Tổng chênh lệch" : "Tổng cộng"}
          <span className="tabular-nums">{doc.docType === "STOCKTAKE" && doc.totalQuantity > 0 ? `+${doc.totalQuantity}` : doc.totalQuantity}</span>
        </li>
      </ul>
      {doc.docType === "STOCKTAKE" ? (
        <table className="w-full border-collapse text-sm max-md:hidden print:!table">
          <thead>
            <tr className="border-y border-border bg-app/60 text-xs text-muted">
              <th className="w-12 px-3 py-2 text-center font-medium">STT</th>
              <th className="px-3 py-2 text-left font-medium">Vật phẩm</th>
              <th className="w-16 px-3 py-2 text-center font-medium">Size</th>
              <th className="w-24 px-3 py-2 text-right font-medium">Trên sổ</th>
              <th className="w-28 px-3 py-2 text-right font-medium">Đếm thực tế</th>
              <th className="w-24 px-3 py-2 text-right font-medium">Chênh lệch</th>
            </tr>
          </thead>
          <tbody>
            {doc.lines.map((l, i) => (
              <tr key={l.id} className="border-b border-border/60">
                <td className="px-3 py-1.5 text-center tabular-nums text-muted">{i + 1}</td>
                <td className="px-3 py-1.5">{l.item.name}</td>
                <td className="px-3 py-1.5 text-center">{l.size?.code ?? "—"}</td>
                <td className="px-3 py-1.5 text-right tabular-nums text-muted">{l.systemQty ?? "—"}</td>
                <td className="px-3 py-1.5 text-right font-medium tabular-nums">{l.countedQty ?? "—"}</td>
                <td className={`px-3 py-1.5 text-right font-semibold tabular-nums ${l.quantity > 0 ? "text-emerald-700" : l.quantity < 0 ? "text-red-600" : "text-muted"}`}>
                  {l.quantity === 0 ? "khớp" : l.quantity > 0 ? `+${l.quantity}` : l.quantity}
                </td>
              </tr>
            ))}
            <tr className="border-b border-border font-semibold">
              <td colSpan={5} className="px-3 py-2 text-right">Tổng chênh lệch</td>
              <td className="px-3 py-2 text-right tabular-nums">{doc.totalQuantity > 0 ? `+${doc.totalQuantity}` : doc.totalQuantity}</td>
            </tr>
          </tbody>
        </table>
      ) : (
        <table className="w-full border-collapse text-sm max-md:hidden print:!table">
          <thead>
            <tr className="border-y border-border bg-app/60 text-xs text-muted">
              <th className="w-12 px-3 py-2 text-center font-medium">STT</th>
              <th className="px-3 py-2 text-left font-medium">Vật phẩm</th>
              <th className="w-20 px-3 py-2 text-center font-medium">Size</th>
              <th className="w-20 px-3 py-2 text-center font-medium">ĐVT</th>
              <th className="w-24 px-3 py-2 text-right font-medium">Số lượng</th>
            </tr>
          </thead>
          <tbody>
            {doc.lines.map((l, i) => (
              <tr key={l.id} className="border-b border-border/60">
                <td className="px-3 py-1.5 text-center tabular-nums text-muted">{i + 1}</td>
                <td className="px-3 py-1.5">{l.item.name}</td>
                <td className="px-3 py-1.5 text-center">{l.size?.code ?? "—"}</td>
                <td className="px-3 py-1.5 text-center text-muted">{l.item.unit}</td>
                <td className="px-3 py-1.5 text-right font-medium tabular-nums">{l.quantity}</td>
              </tr>
            ))}
            <tr className="border-b border-border font-semibold">
              <td colSpan={4} className="px-3 py-2 text-right">Tổng cộng</td>
              <td className="px-3 py-2 text-right tabular-nums">{doc.totalQuantity}</td>
            </tr>
          </tbody>
        </table>
      )}

      <footer className="mt-10 grid grid-cols-3 gap-6 text-center text-sm [@media_screen_and_(max-width:767px)]:mt-6 [@media_screen_and_(max-width:767px)]:gap-2 [@media_screen_and_(max-width:767px)]:text-xs">
        {[
          { title: "Người lập phiếu", name: doc.createdByName },
          { title: "Thủ kho", name: null },
          { title: PARTY_LABEL[doc.docType] ?? "Người giao / nhận", name: null },
        ].map((s) => (
          <div key={s.title}>
            <p className="font-semibold">{s.title}</p>
            <p className="text-xs text-muted">(Ký, ghi rõ họ tên)</p>
            <div className="h-20 [@media_screen_and_(max-width:767px)]:h-12" />
            <p>{s.name ?? ""}</p>
          </div>
        ))}
      </footer>
      <p className="mt-6 text-right text-[11px] text-muted">
        Lập lúc {new Date(doc.createdAt).toLocaleString("vi-VN")}
      </p>
    </article>
  );
}
