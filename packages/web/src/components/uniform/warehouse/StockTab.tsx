"use client";
/**
 * U-07 — Kho: nhập kho, nhận lại, tồn theo Item × Size theo từng năm tài chính.
 * 20/10/2026: là tab "Tồn kho" của trang Kho & báo cáo (/uniform/stock) — bộ chọn năm ở trang cha.
 *
 * HC 03/10/2026: bỏ nhà cung cấp / trả NCC / kiểm kê / phiếu kho / lịch sử giao dịch —
 * nhập, xuất đã nắm khi làm; trang chỉ còn tồn kho + cảnh báo sắp hết.
 *
 * BR-50  Tồn quản lý theo Item × Size, KHÔNG gộp theo Item.
 * BR-51  Mọi biến động đi qua bảng giao dịch. Màn hình này không có chỗ nào
 *        "đặt" số tồn — chỉ ghi giao dịch, tồn là tổng của chúng.
 */
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowDownToLine, CheckCircle2, Download, Undo2, X } from "lucide-react";
import { StockDocumentModal, type StockDocumentDraft } from "@/components/uniform/StockDocumentModal";
import { StockItemDocsModal } from "@/components/uniform/StockItemDocsModal";
import { effectiveFiscalYears, fiscalSpanLabel, fiscalYearsKey } from "@/components/uniform/FiscalYearPicker";
import { Spinner } from "@/components/ui/Spinner";
import { EmptyState } from "@/components/ui/EmptyState";
import { useToast } from "@/components/ui/Toast";
import {
  useFiscalStock,
  useStockBalance,
  useUniformItems,
} from "@/hooks/useUniform";
import { cn } from "@/lib/utils";
import { CRITICAL_STOCK, LOW_STOCK, stockTone } from "@/lib/uniform-stock-level";
import { NumBar, StockChip } from "./StockChip";

/** Tab "Tồn kho" của trang Kho & báo cáo — HC (có nút nhập kho / nhận lại). */
export function StockTab({ fyYears }: { fyYears: number[] }) {
  const { toast } = useToast();
  const { items } = useUniformItems();
  const { mutate: mutateBalance } = useStockBalance();

  // [] = năm tài chính hiện tại (API tự chọn). Nhớ lại năm hiện tại ở lần
  // tải đầu để dựng danh sách chọn: năm cũ → hiện tại → năm sau (dựng sẵn).
  // 03/10/2026: bộ lọc năm tài chính cho chọn nhiều năm — nhiều năm = một kỳ liền.
  const [currentFy, setCurrentFy] = useState<number | null>(null);
  const { report, isLoading, error, mutate: mutateFy } = useFiscalStock(fyYears.length ? fyYears : undefined);
  useEffect(() => {
    if (fyYears.length === 0 && report) setCurrentFy(report.fiscalYear);
  }, [fyYears, report]);
  const selectedYears = useMemo(() => effectiveFiscalYears(fyYears, currentFy), [fyYears, currentFy]);
  const spanLabel = fiscalSpanLabel(selectedYears);
  // Đang tải kỳ khác ⇒ report cũ còn trong bộ nhớ ⇒ coi như chưa có số.
  const fresh = !!report && fiscalYearsKey(report.fiscalYears ?? [report.fiscalYear]) === fiscalYearsKey(selectedYears);

  const [docDraft, setDocDraft] = useState<StockDocumentDraft | null>(null);
  // Phiếu vừa lập — dải thông báo có nút "Xem / sửa phiếu" (09/10/2026: toast không gắn được nút).
  const [lastDoc, setLastDoc] = useState<{ id: string; code: string } | null>(null);
  // Bấm số "Nhập" của một món ⇒ các phiếu đã nhập món đó trong kỳ đang xem.
  const [docsFor, setDocsFor] = useState<{ id: string; name: string } | null>(null);
  // Số theo loại giao dịch của năm đang xem (tính cả giao dịch lẻ trước khi có phiếu).
  const byType = fresh ? report.byType : undefined;

  // Ghép danh mục (các món ĐANG DÙNG, đủ size) với số liệu năm — size chưa có giao
  // dịch nào vẫn hiện (gạch) để HC thấy còn thiếu size nào.
  const cards = useMemo(() => {
    const byItem = new Map((report?.items ?? []).map((i) => [i.itemId, i]));
    return items
      .filter((i) => i.isActive)
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((item) => {
        const row = byItem.get(item.id);
        const bySize = new Map((row?.sizes ?? []).map((s) => [s.sizeId ?? "_", s]));
        const sizes = item.hasSize
          ? [...item.sizes].sort((a, b) => a.sortOrder - b.sortOrder).map((s) => ({ id: s.id, code: s.code, row: bySize.get(s.id) ?? null }))
          : [];
        const total = {
          opening: row?.opening ?? 0,
          received: row?.received ?? 0,
          issued: row?.issued ?? 0,
          closing: row?.closing ?? 0,
        };
        // Size dưới 100 (nhập gấp) và 100–199 (sắp hết) tách riêng để hiện hai chip (HC 31/10/2026).
        const critical = item.hasSize ? sizes.filter((s) => s.row && s.row.closing < CRITICAL_STOCK).map((s) => s.code) : [];
        const warn = item.hasSize ? sizes.filter((s) => s.row && s.row.closing >= CRITICAL_STOCK && s.row.closing < LOW_STOCK).map((s) => s.code) : [];
        const low = item.hasSize ? critical.length + warn.length : row && total.closing < LOW_STOCK ? 1 : 0;
        return { item, sizes, total, low, critical, warn, hasData: !!row };
      });
  }, [items, report]);

  const sized = cards.filter((c) => c.item.hasSize);
  const unsized = cards.filter((c) => !c.item.hasSize);
  const totals = fresh ? report.totals : undefined;
  const lowCount = cards.reduce((s, c) => s + c.low, 0);

  return (
    <>
      <div className="space-y-6">
        {lastDoc && (
          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300">
            <CheckCircle2 size={16} className="shrink-0" />
            <span>Đã lập phiếu <strong>{lastDoc.code}</strong>. Nhập sai số thì mở phiếu và bấm “Huỷ &amp; tạo lại”.</span>
            <Link href={`/uniform/stock/documents/${lastDoc.id}`} className="font-semibold underline underline-offset-2">
              Xem / sửa phiếu
            </Link>
            <button type="button" onClick={() => setLastDoc(null)} aria-label="Đóng" className="ml-auto rounded p-1 hover:bg-emerald-100 dark:hover:bg-emerald-900/50">
              <X size={14} />
            </button>
          </div>
        )}
        {/*
          Hàng đầu = KHU THAO TÁC, không lặp số của bảng "Tổng hợp theo loại":
          biểu đồ nhập/xuất theo tháng + 2 thao tác kho (HC 03/10/2026: bỏ trả NCC, kiểm kê), mỗi ô nói rõ dùng khi nào
          và một con số liên quan của năm đang xem. Bấm cả ô để mở phiếu.
        */}
        {/* Điện thoại (Thy 05/11/2026): biểu đồ rộng hết, hai ô Nhập kho / Nhận lại nằm cạnh nhau. */}
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <MonthlyChart months={fresh ? report.months : undefined} />
          <ActionCard
            icon={<ArrowDownToLine size={16} />}
            title="Nhập kho"
            description="Hàng mua về nhập vào kho"
            stat={byType ? `Đã nhập ${byType.RECEIPT ?? 0} trong ${spanLabel}` : undefined}
            alert={totals && lowCount > 0 ? `${lowCount} ${lowCount > 1 ? "size / món" : "size"} sắp hết — cần nhập thêm` : undefined}
            primary
            onClick={() => setDocDraft({ docType: "RECEIPT" })}
          />
          <ActionCard
            icon={<Undo2 size={16} />}
            title="Nhận lại"
            description="Công trường / nhân viên trả hàng về kho"
            stat={byType ? `Đã nhận lại ${byType.RETURN ?? 0} trong ${spanLabel}` : undefined}
            onClick={() => setDocDraft({ docType: "SITE_RETURN" })}
          />
        </div>

        {/* Tổng hợp THEO LOẠI — mỗi loại một dòng: đầu kỳ · nhập · xuất · tồn (chi tiết size ở bảng bên dưới) */}
        {totals && cards.length > 0 && (
          <section className="overflow-hidden rounded-xl border border-border bg-surface">
            <div className="border-b border-border px-5 py-3 max-md:px-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-main">Tổng hợp theo loại{spanLabel ? ` · ${spanLabel}` : ""}</h2>
                {/* File tồn kho (theo loại · theo size · Site · BO) — trước ở trang Báo cáo (gộp 20/10/2026). */}
                <a
                  href={`/api/uniform/stock/fy.xlsx?fiscalYear=${fiscalYearsKey(selectedYears)}`}
                  download={`ton-kho-${spanLabel.replace(/–/g, "-")}.xlsx`}
                  className="ml-auto inline-flex items-center gap-1.5 rounded-lg bg-turquoise px-3 py-1.5 text-xs font-semibold text-navy hover:bg-turquoise-dark max-md:order-last max-md:h-10 max-md:w-full max-md:justify-center max-md:text-sm"
                >
                  <Download size={14} /> Tải Excel tồn kho
                </a>
                <span className="flex items-center gap-3 text-[11px] text-muted">
                  <span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm bg-amber-400" /> Tồn dưới {LOW_STOCK}</span>
                  <span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm bg-red-500" /> Dưới {CRITICAL_STOCK} — nhập gấp</span>
                </span>
              </div>
            </div>
            {/* Điện thoại (Thy 05/11/2026): mỗi loại một thẻ — tên + chip sắp hết, thanh số Đầu kỳ | Nhập | Xuất | Tồn; dòng Tổng cộng cuối. */}
            <ul className="divide-y divide-border/60 md:hidden">
              {cards.map((c) => (
                <li key={c.item.id} className="space-y-2 px-4 py-3 text-sm">
                  <div className="flex items-start justify-between gap-2">
                    <a href={`#item-${c.item.id}`} className="min-w-0 font-semibold leading-snug text-main">
                      {c.item.name} <span className="text-xs font-normal text-muted">({c.item.unit})</span>
                    </a>
                    {lowChips(c)}
                  </div>
                  <NumBar cells={totalCells(c.total)} />
                </li>
              ))}
              <li className="space-y-2 bg-app/60 px-4 py-3 text-sm">
                <div className="flex items-center justify-between gap-2 font-semibold text-main">
                  Tổng cộng
                  {lowCount > 0 && <span className="text-xs font-medium text-amber-700">{lowCount} size / món sắp hết</span>}
                </div>
                <NumBar cells={totalCells(totals)} className="bg-surface" />
              </li>
            </ul>
            <div className="overflow-x-auto max-md:hidden">
              <table className="w-full text-sm tabular-nums">
                <thead>
                  <tr className="border-b border-border bg-app/50 text-xs text-muted">
                    <th className="px-5 py-2 text-left font-medium">Loại</th>
                    <th className="px-3 py-2 text-right font-medium">Đầu kỳ</th>
                    <th className="px-3 py-2 text-right font-medium">Nhập</th>
                    <th className="px-3 py-2 text-right font-medium">Xuất</th>
                    <th className="px-3 py-2 text-right font-medium text-main">Tồn cuối</th>
                    <th className="px-5 py-2 text-right font-medium">Sắp hết</th>
                  </tr>
                </thead>
                <tbody>
                  {cards.map((c) => (
                    <tr key={c.item.id} className="border-b border-border/60">
                      <td className="px-5 py-2.5 text-main">
                        <a href={`#item-${c.item.id}`} className="hover:underline">{c.item.name}</a>
                        <span className="ml-1 text-xs text-muted">({c.item.unit})</span>
                      </td>
                      <td className="px-3 py-2.5 text-right text-muted">{c.total.opening}</td>
                      <td className={cn("px-3 py-2.5 text-right", c.total.received > 0 ? "text-emerald-700" : "text-muted")}>{c.total.received}</td>
                      <td className="px-3 py-2.5 text-right text-main">{c.total.issued}</td>
                      <td className={cn("px-3 py-2.5 text-right font-semibold", stockTone(c.total.closing))}>
                        {c.total.closing}
                      </td>
                      <td className="px-5 py-2.5 text-right text-xs">
                        {lowChips(c) ?? <span className="text-muted">—</span>}
                      </td>
                    </tr>
                  ))}
                  <tr className="bg-app/60 font-semibold text-main">
                    <td className="px-5 py-2.5">Tổng cộng</td>
                    <td className="px-3 py-2.5 text-right">{totals.opening}</td>
                    <td className="px-3 py-2.5 text-right">{totals.received}</td>
                    <td className="px-3 py-2.5 text-right">{totals.issued}</td>
                    <td className="px-3 py-2.5 text-right">{totals.closing}</td>
                    <td className="px-5 py-2.5 text-right text-xs">{lowCount > 0 ? lowCount : "—"}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>
        )}

        {error && <div className="rounded-xl bg-red-50 p-4 text-sm text-red-800">Không tải được số liệu kho.</div>}

        {isLoading && !totals ? (
          <div className="flex justify-center py-12"><Spinner /></div>
        ) : cards.length === 0 ? (
          <EmptyState title="Chưa có vật phẩm" description="Thêm vật phẩm ở danh mục đồng phục." />
        ) : (
          <>
            {/* Mỗi loại áo một bảng: cột là size, hàng là đầu kỳ · nhập · xuất · tồn — như bảng Excel của HC */}
            {sized.map((c) => (
              <section key={c.item.id} id={`item-${c.item.id}`} className="scroll-mt-4 overflow-hidden rounded-xl border border-border bg-surface">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-3 max-md:px-4">
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <h2 className="mr-1 text-sm font-semibold text-main">{c.item.name}</h2>
                    {c.critical.length > 0 && (
                      <StockChip tone="critical" className="max-md:whitespace-normal" title={`Tồn dưới ${CRITICAL_STOCK} — cần nhập gấp: ${c.critical.join(", ")}`}>
                        Nhập gấp · dưới {CRITICAL_STOCK}: {c.critical.join(", ")}
                      </StockChip>
                    )}
                    {c.warn.length > 0 && (
                      <StockChip tone="warn" className="max-md:whitespace-normal" title={`Tồn từ ${CRITICAL_STOCK} đến dưới ${LOW_STOCK}: ${c.warn.join(", ")}`}>
                        Sắp hết · dưới {LOW_STOCK}: {c.warn.join(", ")}
                      </StockChip>
                    )}
                    {c.low === 0 && (
                      <StockChip tone={c.hasData ? "ok" : "none"}>{c.hasData ? "Đủ hàng các size" : "Chưa có giao dịch"}</StockChip>
                    )}
                  </div>
                </div>
                {/*
                  Điện thoại (Thy 05/11/2026): thay bảng size × (đầu kỳ, nhập, xuất, tồn) phải vuốt ngang bằng lưới ô size —
                  mỗi ô: mã size, TỒN CUỐI tô màu như bảng, dưới là +nhập −xuất (đầu kỳ khác 0 thì ghi thêm). Cuối là thanh tổng của món.
                */}
                <div className="space-y-2 px-4 py-3 md:hidden">
                  <p className="text-[11px] text-muted">Mỗi ô: tồn cuối · <span className="text-emerald-700">+nhập</span> −xuất</p>
                  <ul className="grid grid-cols-4 gap-1.5">
                    {c.sizes.map((s) => (
                      <li key={s.id} className={cn("flex min-w-0 flex-col items-center rounded-lg border border-border/70 px-1 py-1 tabular-nums", s.row ? stockTone(s.row.closing) : "bg-app")}>
                        <span className="text-[11px] font-medium text-muted">{s.code}</span>
                        <span className={cn("text-sm font-semibold", !s.row && "text-muted/50")}>{s.row ? s.row.closing : "–"}</span>
                        {s.row && (
                          <span className="whitespace-nowrap text-[10px] text-muted">
                            {s.row.opening !== 0 && <>đk {s.row.opening} </>}
                            <span className={s.row.received > 0 ? "text-emerald-700" : undefined}>+{s.row.received}</span> −{s.row.issued}
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                  <NumBar cells={totalCells(c.total, () => setDocsFor({ id: c.item.id, name: c.item.name }))} />
                </div>
                <div className="overflow-x-auto max-md:hidden">
                  <table className="w-full text-sm tabular-nums">
                    <thead>
                      <tr className="border-b border-border bg-app/50 text-xs text-muted">
                        <th className="w-28 px-5 py-2 text-left font-medium">Size</th>
                        {c.sizes.map((s) => (
                          <th key={s.id} className="px-2 py-2 text-center font-medium">{s.code}</th>
                        ))}
                        <th className="border-l border-border px-5 py-2 text-right font-semibold text-main">Tổng</th>
                      </tr>
                    </thead>
                    <tbody>
                      {MATRIX_ROWS.map((r) => (
                        <tr key={r.key} className={cn("border-b border-border/60 last:border-0", r.key === "closing" && "bg-app/40")}>
                          <td className={cn("px-5 py-2 text-xs", r.key === "closing" ? "font-semibold text-main" : "text-muted")}>
                            {r.key === "received" ? (
                              <button type="button" onClick={() => setDocsFor({ id: c.item.id, name: c.item.name })} className="text-turquoise-dark hover:underline" title="Xem các phiếu đã nhập món này">
                                {r.label}
                              </button>
                            ) : r.label}
                          </td>
                          {c.sizes.map((s) => {
                            const v = s.row ? s.row[r.key] : null;
                            return (
                              <td
                                key={s.id}
                                className={cn(
                                  "px-2 py-2 text-center",
                                  v === null
                                    ? "text-muted/50"
                                    : r.key === "closing"
                                      ? cn("font-semibold rounded", stockTone(v))
                                      : r.key === "received" && v > 0 ? "text-emerald-700"
                                      : r.key === "issued" && v > 0 ? "text-main" : "text-muted",
                                )}
                              >
                                {v === null ? "–" : v}
                              </td>
                            );
                          })}
                          <td className={cn("border-l border-border px-5 py-2 text-right", r.key === "closing" ? "text-base font-semibold text-main" : "font-medium text-main")}>
                            {r.key === "received" ? (
                              <button type="button" onClick={() => setDocsFor({ id: c.item.id, name: c.item.name })} className="text-turquoise-dark underline decoration-dotted underline-offset-2 hover:decoration-solid" title="Xem các phiếu đã nhập món này">
                                {c.total[r.key]}
                              </button>
                            ) : c.total[r.key]}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            ))}

            {unsized.length > 0 && (
              <section className="overflow-hidden rounded-xl border border-border bg-surface">
                <div className="border-b border-border px-5 py-3 max-md:px-4">
                  <h2 className="text-sm font-semibold text-main">Vật phẩm không theo size</h2>
                </div>
                {/* Điện thoại (Thy 05/11/2026): mỗi vật phẩm một thẻ — tên + chip, thanh số (bấm số Nhập xem phiếu). */}
                <ul className="divide-y divide-border/60 md:hidden">
                  {unsized.map((c) => (
                    <li key={c.item.id} className="space-y-2 px-4 py-3 text-sm">
                      <div className="flex items-start justify-between gap-2">
                        <span className="min-w-0 font-semibold leading-snug text-main">
                          {c.item.name} <span className="text-xs font-normal text-muted">({c.item.unit})</span>
                        </span>
                        {c.hasData && lowChips(c)}
                      </div>
                      <NumBar cells={totalCells(c.total, () => setDocsFor({ id: c.item.id, name: c.item.name }))} />
                    </li>
                  ))}
                </ul>
                <table className="w-full text-sm tabular-nums max-md:hidden">
                  <thead>
                    <tr className="border-b border-border bg-app/50 text-xs text-muted">
                      <th className="px-5 py-2 text-left font-medium">Vật phẩm</th>
                      {MATRIX_ROWS.map((r) => (
                        <th key={r.key} className={cn("px-3 py-2 text-right font-medium", r.key === "closing" && "text-main")}>{r.label}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {unsized.map((c) => (
                      <tr key={c.item.id} id={`item-${c.item.id}`} className="scroll-mt-4 border-b border-border/60 last:border-0">
                        <td className="px-5 py-2.5 text-main">{c.item.name} <span className="text-xs text-muted">({c.item.unit})</span></td>
                        <td className="px-3 py-2.5 text-right text-muted">{c.total.opening}</td>
                        <td className="px-3 py-2.5 text-right">
                          <button type="button" onClick={() => setDocsFor({ id: c.item.id, name: c.item.name })} className={cn("underline decoration-dotted underline-offset-2 hover:decoration-solid", c.total.received > 0 ? "text-emerald-700" : "text-muted")} title="Xem các phiếu đã nhập món này">
                            {c.total.received}
                          </button>
                        </td>
                        <td className="px-3 py-2.5 text-right text-main">
                          {c.total.issued}
                        </td>
                        <td className={cn("px-3 py-2.5 text-right font-semibold", stockTone(c.total.closing))}>
                          {c.total.closing}
                          {c.hasData && c.total.closing < LOW_STOCK && (
                            <StockChip tone={c.total.closing < CRITICAL_STOCK ? "critical" : "warn"} className="ml-2">
                              {c.total.closing < CRITICAL_STOCK ? "Nhập gấp" : "Sắp hết"}
                            </StockChip>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>
            )}
          </>
        )}

      </div>

      {docsFor && (
        <StockItemDocsModal item={docsFor} fiscalYears={selectedYears} spanLabel={spanLabel} onClose={() => setDocsFor(null)} />
      )}

      {docDraft && (
        <StockDocumentModal
          draft={docDraft}
          items={items}
          onClose={() => setDocDraft(null)}
          onDone={async (doc) => {
            setDocDraft(null);
            await Promise.all([mutateBalance(), mutateFy()]);
            toast(`Đã lập ${doc.code}`, "success");
            setLastDoc({ id: doc.id, code: doc.code });
          }}
        />
      )}

    </>
  );
}

type Totals = { opening: number; received: number; issued: number; closing: number };

/** Chip sắp hết của một loại — dùng chung bảng (máy tính) và thẻ (điện thoại). null = đủ hàng. */
function lowChips(c: { item: { hasSize: boolean }; low: number; critical: string[]; warn: string[]; total: Totals }) {
  if (c.low === 0) return null;
  return (
    <span className="inline-flex shrink-0 flex-wrap justify-end gap-1">
      {c.item.hasSize ? (
        <>
          {c.critical.length > 0 && <StockChip tone="critical">{c.critical.length} size &lt; {CRITICAL_STOCK}</StockChip>}
          {c.warn.length > 0 && <StockChip tone="warn">{c.warn.length} size &lt; {LOW_STOCK}</StockChip>}
        </>
      ) : (
        <StockChip tone={c.total.closing < CRITICAL_STOCK ? "critical" : "warn"}>
          {c.total.closing < CRITICAL_STOCK ? "Nhập gấp" : "Sắp hết"}
        </StockChip>
      )}
    </span>
  );
}

/** Ô thanh số điện thoại: Đầu kỳ | Nhập | Xuất | Tồn. Có `onDocs` ⇒ số Nhập bấm được (xem các phiếu đã nhập). */
function totalCells(t: Totals, onDocs?: () => void) {
  return [
    { label: "Đầu kỳ", value: t.opening, tone: "text-muted" },
    {
      label: "Nhập",
      value: onDocs ? (
        <button type="button" onClick={onDocs} className="underline decoration-dotted underline-offset-2" title="Xem các phiếu đã nhập món này">{t.received}</button>
      ) : t.received,
      tone: t.received > 0 ? "text-emerald-700" : "text-muted",
    },
    { label: "Xuất", value: t.issued },
    { label: "Tồn", value: t.closing, tone: cn("rounded px-1", stockTone(t.closing)) },
  ];
}

const MATRIX_ROWS = [
  { key: "opening", label: "Đầu kỳ" },
  { key: "received", label: "Nhập" },
  { key: "issued", label: "Xuất" },
  { key: "closing", label: "Tồn cuối" },
] as const;
function ActionCard({
  icon,
  title,
  description,
  stat,
  alert,
  primary,
  onClick,
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
  stat?: string;
  /** Việc cần làm ngay (VD hàng sắp hết) — hiện màu cam dưới số liệu. */
  alert?: string;
  primary?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "group flex min-w-0 flex-col items-start gap-2 rounded-xl border bg-surface px-4 py-3 text-left max-md:px-3 transition-all hover:-translate-y-0.5 hover:shadow-panel focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-turquoise",
        primary ? "border-turquoise/60" : "border-border hover:border-turquoise/40",
      )}
    >
      <span className="flex items-center gap-2">
        <span className={cn("flex h-8 w-8 items-center justify-center rounded-lg", primary ? "bg-turquoise text-navy" : "bg-app text-main group-hover:bg-turquoise/15")}>
          {icon}
        </span>
        <span className="text-sm font-semibold text-main">{title}</span>
      </span>
      <span className="text-xs leading-snug text-muted">{description}</span>
      <span className="mt-auto text-xs font-medium tabular-nums text-main">{stat ?? "–"}</span>
      {alert && <span className="-mt-1 text-xs font-medium text-amber-700">{alert}</span>}
    </button>
  );
}

/**
 * Nhập / xuất theo tháng của kỳ đang xem — cột đôi, rê chuột xem số.
 * Kỳ nhiều năm (24, 36 tháng…) ⇒ cột hẹp lại, chỉ ghi nhãn mỗi 3 tháng kèm năm cho đỡ rối.
 */
function MonthlyChart({ months }: { months?: { month: string; received: number; issued: number }[] }) {
  const dense = (months?.length ?? 0) > 12;
  const max = Math.max(1, ...(months ?? []).flatMap((m) => [m.received, m.issued]));
  const totalIn = (months ?? []).reduce((s, m) => s + m.received, 0);
  const totalOut = (months ?? []).reduce((s, m) => s + m.issued, 0);
  return (
    <section className="col-span-2 rounded-xl border border-border bg-surface px-4 py-3" aria-label="Nhập xuất theo tháng">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-sm font-semibold text-main max-md:whitespace-nowrap">Nhập / xuất theo tháng</h2>
        <span className="flex items-center gap-3 text-[11px] text-muted max-md:whitespace-nowrap">
          <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-sm bg-emerald-500" />Nhập {months ? totalIn : "–"}</span>
          <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-sm bg-slate-400" />Xuất {months ? totalOut : "–"}</span>
        </span>
      </div>
      <div className="mt-3 flex h-24 items-end gap-1">
        {(months ?? Array.from({ length: 12 }, (_, i) => ({ month: String(i), received: 0, issued: 0 }))).map((m, i) => (
          <div key={m.month} className="flex h-full min-w-0 flex-1 flex-col justify-end" title={months ? `Tháng ${m.month.slice(5)}/${m.month.slice(0, 4)}: nhập ${m.received} · xuất ${m.issued}` : undefined}>
            <div className="flex h-full items-end justify-center gap-px">
              <div className="w-1/2 max-w-[10px] rounded-t-sm bg-emerald-500" style={{ height: `${(m.received / max) * 100}%`, minHeight: m.received ? 2 : 0 }} />
              <div className="w-1/2 max-w-[10px] rounded-t-sm bg-slate-400" style={{ height: `${(m.issued / max) * 100}%`, minHeight: m.issued ? 2 : 0 }} />
            </div>
            <span className="mt-1 whitespace-nowrap text-center text-[10px] tabular-nums text-muted">
              {!months ? "" : !dense ? m.month.slice(5) : i % 3 === 0 ? `${m.month.slice(5)}/${m.month.slice(2, 4)}` : ""}
            </span>
          </div>
        ))}
      </div>
    </section>
  );
}

/** Thanh phân trang: "Hiển thị 1–15 / 82" · ‹ 1 2 3 … 6 › */
