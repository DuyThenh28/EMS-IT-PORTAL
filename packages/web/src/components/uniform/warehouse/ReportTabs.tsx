"use client";
/**
 * U-08 — Báo cáo đồng phục theo năm tài chính, HAI báo cáo HC cần tải về:
 * 20/10/2026: là tab "Xuất hàng" (và "Tồn kho" chỉ xem cho Quản lý) của trang Kho & báo cáo.
 *
 *  · XUẤT HÀNG (cấp phát) — hàng HC cấp trong năm: theo dự án / đơn vị (gom theo dự án,
 *    05/10/2026), theo vật phẩm (đề xuất → chốt → đã cấp → còn chờ). Lọc theo đơn vị.
 *    Chi tiết từng lượt chỉ còn trong file Excel.
 *    Excel 2 sheet: Tổng hợp · Chi tiết.
 *  · TỒN KHO — đầu kỳ · nhập · xuất · tồn cuối theo loại, bung ra từng size. Cùng
 *    nguồn số với trang Kho. Excel 2 sheet: theo loại · theo size, tách cột theo
 *    loại giao dịch (đầu kỳ + các cột = tồn cuối).
 */
import { useUniformCompany } from "@/hooks/useUniformCompany";
import { Fragment, useEffect, useMemo, useState } from "react";
import { ChevronDown, Download } from "lucide-react";
import { Spinner } from "@/components/ui/Spinner";
import { EmptyState } from "@/components/ui/EmptyState";
import { fiscalSpanLabel, fiscalYearsKey } from "@/components/uniform/FiscalYearPicker";
import { useFiscalStock, useIssuanceReport } from "@/hooks/useUniform";
import { cn } from "@/lib/utils";
import { CRITICAL_STOCK, LOW_STOCK, stockTone } from "@/lib/uniform-stock-level";
import { NumBar, StockChip } from "./StockChip";

/** Card "Theo đơn vị": số dự án hiện sẵn, còn lại bấm "Xem thêm". */
const PLACE_TOP = 10;

function DownloadButton({ href, filename, label = "Tải Excel" }: { href: string; filename: string; label?: string }) {
  return (
    <a
      href={href}
      download={filename}
      className="inline-flex items-center gap-1.5 rounded-lg bg-turquoise px-3 py-1.5 text-xs font-semibold text-navy shadow-[0_2px_8px_rgba(16,207,201,0.25)] transition-colors hover:bg-turquoise-dark max-md:h-10 max-md:w-full max-md:justify-center max-md:text-sm"
    >
      <Download size={14} /> {label}
    </a>
  );
}

function SectionHeader({ title, description, children }: { title: string; description?: string; children?: React.ReactNode }) {
  return (
    // Điện thoại (Thy 05/11/2026): lề px-4; ô lọc / nút tải bên phải xuống dòng và rộng hết khung.
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-3 max-md:px-4 max-md:[&>*:nth-child(2)]:w-full">
      <div>
        <h2 className="text-sm font-semibold text-main">{title}</h2>
        {description && <p className="mt-0.5 text-xs text-muted">{description}</p>}
      </div>
      {children}
    </div>
  );
}

function Stat({ label, value, hint, warn }: { label: string; value: number | undefined; hint?: string; warn?: boolean }) {
  return (
    <div className="rounded-xl border border-border bg-surface px-4 py-3">
      <p className="text-xs text-muted">{label}</p>
      <p className={cn("mt-1 text-2xl font-semibold tabular-nums", warn ? "text-amber-700" : "text-main")}>{value ?? "–"}</p>
      {hint && <p className="text-[11px] text-muted">{hint}</p>}
    </div>
  );
}

// ─── Báo cáo xuất hàng ───────────────────────────────────────────────────────

export function IssuanceReport({ fiscalYears }: { fiscalYears: number[] }) {
  const [place, setPlace] = useState("");
  const { company } = useUniformCompany();
  // Đổi công ty ⇒ đơn vị đang chọn có thể không thuộc công ty mới ⇒ về "Tất cả đơn vị".
  useEffect(() => setPlace(""), [company]);
  const { report, isLoading, error } = useIssuanceReport(fiscalYears.length ? fiscalYears : null, place);

  if (error) return <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">Không tải được báo cáo — có thể bạn không có quyền xem báo cáo.</div>;
  if (isLoading && !report) return <div className="flex justify-center py-16"><Spinner /></div>;
  if (!report) return null;

  // Tải về theo ĐÚNG các năm đang hiện trên màn hình (kỳ liền của báo cáo đã tải).
  const reportYears = report.fiscalYears ?? [report.fiscalYear];
  const spanLabel = report.shortLabel ?? fiscalSpanLabel(reportYears);
  const qs = new URLSearchParams({ fiscalYear: fiscalYearsKey(reportYears) });
  if (place) qs.set("place", place);
  if (company) qs.set("company", company);

  return (
    <div className="space-y-5">
      <section className="rounded-xl border border-border bg-surface">
        <SectionHeader title="Báo cáo xuất hàng (cấp phát)" description={`Hàng P.HC đã cấp${company ? ` cho ${company}` : ""} trong ${spanLabel} — chi tiết từng lượt cấp có trong file Excel`}>
          <div className="flex flex-wrap items-center gap-2 max-md:grid max-md:grid-cols-1">
            <select
              value={place}
              onChange={(e) => setPlace(e.target.value)}
              aria-label="Lọc theo đơn vị"
              className="rounded-lg border border-border bg-app px-2 py-1.5 text-xs text-main focus:outline-none focus:ring-2 focus:ring-turquoise/40 max-md:h-[34px] max-md:w-full max-md:min-w-0 max-md:text-sm"
            >
              <option value="">Tất cả đơn vị</option>
              {report.places.map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
            <DownloadButton href={`/api/uniform/stock/issuance.xlsx?${qs.toString()}`} filename={`xuat-hang-${company ? company + "-" : ""}${spanLabel.replace(/–/g, "-")}${place ? "-" + place : ""}.xlsx`} />
          </div>
        </SectionHeader>
        <div className="grid grid-cols-2 gap-3 p-4 lg:grid-cols-4 max-md:gap-2 max-md:p-3">
          <Stat label="Đã xuất" value={report.summary.quantity} hint="món" />
          <Stat label="Nhân viên được cấp" value={report.summary.employees} />
          <Stat label="Phiếu OM" value={report.summary.omCount} />
          <Stat label="Chờ thư ký xác nhận" value={report.summary.pendingReceipt} hint="món đã gửi, chưa bấm Đã nhận" warn={report.summary.pendingReceipt > 0} />
        </div>
      </section>

      {report.rows.length === 0 ? (
        <section className="rounded-xl border border-border bg-surface">
          <EmptyState title="Chưa có lượt cấp nào" description={`Không có hàng xuất trong ${spanLabel}${place ? ` cho ${place}` : ""}.`} />
        </section>
      ) : (
        <>
          <div className="grid items-start gap-5 lg:grid-cols-2">
            <ByPlaceCard rows={report.byPlace} place={place} onPlace={setPlace} />

            <section className="overflow-hidden rounded-xl border border-border bg-surface">
              <SectionHeader title="Theo vật phẩm" description="Thư ký đề xuất → P.HC chốt → đã cấp → còn chờ cấp" />
              {/* Điện thoại (Thy 05/11/2026): mỗi vật phẩm một thẻ — tên + "còn chờ" bên phải, thanh Đề xuất | HC chốt | Đã cấp. */}
              <ul className="divide-y divide-border/60 md:hidden">
                {report.byItem.map((i) => (
                  <li key={i.itemName} className="space-y-2 px-4 py-3 text-sm">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="min-w-0 font-semibold leading-snug text-main">{i.itemName}</span>
                      <span className={cn("shrink-0 whitespace-nowrap text-xs", i.waiting > 0 ? "font-medium text-amber-700" : "text-muted")}>
                        {i.waiting > 0 ? `Còn chờ cấp ${i.waiting}` : "Không còn chờ"}
                      </span>
                    </div>
                    <NumBar cells={[
                      { label: "Đề xuất", value: i.requested, tone: "text-muted" },
                      { label: "P.HC chốt", value: i.approved, tone: "text-muted" },
                      { label: "Đã cấp", value: i.issued },
                    ]} />
                  </li>
                ))}
              </ul>
              <table className="w-full text-sm tabular-nums max-md:hidden">
                <thead>
                  <tr className="border-b border-border bg-app/50 text-xs text-muted">
                    <th className="px-5 py-2 text-left font-medium">Vật phẩm</th>
                    <th className="px-3 py-2 text-right font-medium">Đề xuất</th>
                    <th className="px-3 py-2 text-right font-medium">P.HC chốt</th>
                    <th className="px-3 py-2 text-right font-medium">Đã cấp</th>
                    <th className="px-5 py-2 text-right font-medium">Còn chờ cấp</th>
                  </tr>
                </thead>
                <tbody>
                  {report.byItem.map((i) => (
                    <tr key={i.itemName} className="border-b border-border/60 last:border-0">
                      <td className="px-5 py-2.5 text-main">{i.itemName}</td>
                      <td className="px-3 py-2.5 text-right text-muted">{i.requested}</td>
                      <td className="px-3 py-2.5 text-right text-muted">{i.approved}</td>
                      <td className="px-3 py-2.5 text-right font-semibold text-main">{i.issued}</td>
                      <td className={cn("px-5 py-2.5 text-right", i.waiting > 0 ? "font-medium text-amber-700" : "text-muted")}>{i.waiting || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          </div>

        </>
      )}
    </div>
  );
}

// ─── Theo đơn vị: gom theo dự án ─────────────────────────────────────────────

type PlaceRow = { place: string; employees: number; quantity: number; pendingReceipt: number };

/** Bỏ dấu + chữ thường — gõ "bai dat" vẫn ra "BÃI ĐẤT ĐỎ". */
function fold(text: string): string {
  return text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/gi, "d").toLowerCase();
}

/**
 * Dự án của một đơn vị Workday — cùng quy tắc api lib/uniform-project.ts: "CTD|BÃI ĐẤT ĐỎ|S5-S6-S7-S12_VĂN
 * PHÒNG 2" ⇒ "CTD|BÃI ĐẤT ĐỎ". Đơn vị không theo mẫu (phòng ban, "Chưa rõ đơn vị") là nhóm của riêng nó.
 */
function projectOfPlace(place: string): string {
  const parts = place.split("|").map((p) => p.trim());
  if (parts.length < 2 || !["CTD", "UNC"].includes(parts[0].toUpperCase())) return place;
  return `${parts[0].toUpperCase()}|${parts[1].split("_")[0].replace(/\s+/g, " ").trim().toUpperCase()}`;
}

/**
 * Thy 05/10/2026: bảng phẳng hơn 100 đơn vị dài cả trang ⇒ gom theo DỰ ÁN (bấm để xem đơn vị con),
 * chỉ hiện 10 dự án nhiều hàng nhất + ô tìm không dấu. Bấm tên đơn vị vẫn lọc cả báo cáo như cũ.
 */
function ByPlaceCard({ rows, place, onPlace }: { rows: PlaceRow[]; place: string; onPlace: (p: string) => void }) {
  const [query, setQuery] = useState("");
  const [showAll, setShowAll] = useState(false);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const groups = useMemo(() => {
    const map = new Map<string, { key: string; units: PlaceRow[]; employees: number; quantity: number; pendingReceipt: number }>();
    for (const r of rows) {
      const key = projectOfPlace(r.place);
      const g = map.get(key) ?? { key, units: [], employees: 0, quantity: 0, pendingReceipt: 0 };
      g.units.push(r);
      g.employees += r.employees;
      g.quantity += r.quantity;
      g.pendingReceipt += r.pendingReceipt;
      map.set(key, g);
    }
    return [...map.values()].sort((a, b) => b.quantity - a.quantity);
  }, [rows]);
  const q = fold(query.trim());
  const filtered = q
    ? groups
        .map((g) => (fold(g.key).includes(q) ? g : { ...g, units: g.units.filter((u) => fold(u.place).includes(q)) }))
        .filter((g) => g.units.length > 0)
    : groups;
  const visible = q || showAll ? filtered : filtered.slice(0, PLACE_TOP);
  const toggle = (k: string) => setOpen((prev) => { const n = new Set(prev); if (n.has(k)) n.delete(k); else n.add(k); return n; });

  return (
    <section className="overflow-hidden rounded-xl border border-border bg-surface">
      <SectionHeader title="Theo dự án / đơn vị" description={`${groups.length} dự án · ${rows.length} đơn vị — nhiều hàng nhất ở trên, bấm dự án để xem từng đơn vị`}>
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Tìm dự án, đơn vị…"
          aria-label="Tìm dự án hoặc đơn vị"
          className="w-44 rounded-lg border border-border bg-app px-2.5 py-1.5 text-xs text-main placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-turquoise/40"
        />
      </SectionHeader>
      {/*
        Điện thoại (Thy 05/11/2026): mỗi dự án một thẻ — tên (bấm mở đơn vị / lọc) + số đã xuất bên phải,
        dòng phụ nhân viên · chờ xác nhận; đơn vị con thụt vào, chữ nhỏ.
      */}
      <ul className="divide-y divide-border/60 md:hidden">
        {visible.length === 0 && <li className="px-4 py-6 text-center text-sm text-muted">Không có dự án / đơn vị nào khớp.</li>}
        {visible.map((g) => {
          const single = g.units.length === 1 && g.units[0].place === g.key;
          const isOpen = !single && (open.has(g.key) || !!q);
          return (
            <li key={g.key} className={cn("px-4 py-2.5 text-sm", g.key === place && "bg-turquoise/5")}>
              <button
                type="button"
                onClick={() => (single ? onPlace(g.key === place ? "" : g.key) : toggle(g.key))}
                className="flex w-full items-start gap-1.5 text-left"
                title={single ? "Lọc theo đơn vị này" : undefined}
              >
                {single ? <span className="w-[14px] shrink-0" /> : (
                  <ChevronDown size={14} className={cn("mt-0.5 shrink-0 text-muted transition-transform", !isOpen && "-rotate-90")} />
                )}
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold leading-snug text-main [overflow-wrap:anywhere]">{g.key}</span>
                  <span className="block text-xs text-muted">
                    {!single && <>{g.units.length} đơn vị · </>}{g.employees} nhân viên
                    {g.pendingReceipt > 0 && <span className="font-medium text-amber-700"> · chờ xác nhận {g.pendingReceipt}</span>}
                  </span>
                </span>
                <span className="shrink-0 text-right tabular-nums">
                  <b className="text-main">{g.quantity}</b>
                  <span className="block text-[11px] text-muted">đã xuất</span>
                </span>
              </button>
              {isOpen && (
                <ul className="ml-5 mt-2 space-y-1.5 border-l border-border pl-3">
                  {[...g.units].sort((a, b) => b.quantity - a.quantity).map((u) => (
                    <li key={u.place}>
                      <button
                        type="button"
                        onClick={() => onPlace(u.place === place ? "" : u.place)}
                        className={cn("flex w-full items-baseline gap-2 text-left text-xs", u.place === place ? "text-main" : "text-muted")}
                        title="Lọc theo đơn vị này"
                      >
                        <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{u.place}</span>
                        <span className="shrink-0 whitespace-nowrap tabular-nums">
                          {u.employees} NV · <b className="text-main">{u.quantity}</b>
                          {u.pendingReceipt > 0 && <span className="text-amber-700"> · chờ {u.pendingReceipt}</span>}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
      <table className="w-full text-sm tabular-nums max-md:hidden">
        <thead>
          <tr className="border-b border-border bg-app/50 text-xs text-muted">
            <th className="px-5 py-2 text-left font-medium">Dự án · đơn vị</th>
            <th className="px-3 py-2 text-right font-medium">Nhân viên</th>
            <th className="px-3 py-2 text-right font-medium">Đã xuất</th>
            <th className="whitespace-nowrap px-5 py-2 text-right font-medium">Chờ xác nhận</th>
          </tr>
        </thead>
        <tbody>
          {visible.length === 0 && (
            <tr><td colSpan={4} className="px-5 py-6 text-center text-sm text-muted">Không có dự án / đơn vị nào khớp.</td></tr>
          )}
          {visible.map((g) => {
            const single = g.units.length === 1 && g.units[0].place === g.key;
            const isOpen = !single && (open.has(g.key) || !!q);
            return (
              <Fragment key={g.key}>
                <tr className="border-b border-border/60">
                  <td className="px-5 py-2.5 text-main">
                    {single ? (
                      <button type="button" onClick={() => onPlace(g.key === place ? "" : g.key)} className="text-left hover:underline" title="Lọc theo đơn vị này">
                        <span className="inline-block w-[18px]" />{g.key}
                      </button>
                    ) : (
                      <button type="button" onClick={() => toggle(g.key)} className="inline-flex items-center gap-1 text-left hover:underline">
                        <ChevronDown size={14} className={cn("shrink-0 text-muted transition-transform", !isOpen && "-rotate-90")} />
                        {g.key}
                        <span className="ml-1 text-xs font-normal text-muted">· {g.units.length} đơn vị</span>
                      </button>
                    )}
                  </td>
                  <td className="px-3 py-2.5 text-right text-muted">{g.employees}</td>
                  <td className="px-3 py-2.5 text-right font-semibold text-main">{g.quantity}</td>
                  <td className={cn("px-5 py-2.5 text-right", g.pendingReceipt > 0 ? "font-medium text-amber-700" : "text-muted")}>{g.pendingReceipt || "—"}</td>
                </tr>
                {isOpen &&
                  g.units.sort((a, b) => b.quantity - a.quantity).map((u) => (
                    <tr key={u.place} className="border-b border-border/40 bg-app/30 text-xs">
                      <td className="py-1.5 pl-10 pr-5">
                        <button type="button" onClick={() => onPlace(u.place === place ? "" : u.place)} className="text-left text-muted hover:text-main hover:underline" title="Lọc theo đơn vị này">
                          {u.place}
                        </button>
                      </td>
                      <td className="px-3 py-1.5 text-right text-muted">{u.employees}</td>
                      <td className="px-3 py-1.5 text-right text-main">{u.quantity}</td>
                      <td className={cn("px-5 py-1.5 text-right", u.pendingReceipt > 0 ? "text-amber-700" : "text-muted")}>{u.pendingReceipt || "—"}</td>
                    </tr>
                  ))}
              </Fragment>
            );
          })}
        </tbody>
      </table>
      {!q && filtered.length > PLACE_TOP && (
        <button
          type="button"
          onClick={() => setShowAll((v) => !v)}
          className="w-full border-t border-border px-5 py-2 text-center text-xs font-medium text-turquoise-dark hover:bg-app"
        >
          {showAll ? "Thu gọn" : `Xem thêm ${filtered.length - PLACE_TOP} dự án / đơn vị`}
        </button>
      )}
    </section>
  );
}

// ─── Báo cáo tồn kho ─────────────────────────────────────────────────────────

/** Tồn kho chỉ xem — cho Quản lý (không có quyền thao tác kho). */
export function StockReport({
  fiscalYears,
  stock,
  loading,
}: {
  fiscalYears: number[];
  stock: ReturnType<typeof useFiscalStock>["report"];
  loading: boolean;
}) {
  const [open, setOpen] = useState<Set<string>>(new Set());
  if (loading && !stock) return <div className="flex justify-center py-16"><Spinner /></div>;
  if (!stock) return null;
  const toggle = (id: string) => setOpen((prev) => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const spanLabel = stock.shortLabel ?? fiscalSpanLabel(fiscalYears);
  const multi = (stock.fiscalYears ?? [stock.fiscalYear]).length > 1;
  const lowOf = (i: (typeof stock.items)[number]) => (i.hasSize ? i.sizes.filter((z) => z.closing < LOW_STOCK).length : i.closing < LOW_STOCK ? 1 : 0);
  // Chip đỏ / cam như trang Kho (HC 31/10/2026) — kèm tên size để khỏi phải mở từng loại.
  const sizesBelow = (i: (typeof stock.items)[number], min: number, max: number) =>
    i.sizes.filter((z) => z.closing >= min && z.closing < max).map((z) => z.sizeCode ?? "—");
  const lowCount = stock.items.reduce((s, i) => s + lowOf(i), 0);

  return (
    <div className="space-y-5">
      <section className="rounded-xl border border-border bg-surface">
        <SectionHeader title="Báo cáo tồn kho" description={`Kho chung CTD và UNC · đầu kỳ + nhập − xuất = tồn cuối · ${spanLabel} — file Excel gồm sheet theo loại và theo size`}>
          <DownloadButton
            href={`/api/uniform/stock/fy.xlsx?fiscalYear=${fiscalYearsKey(stock.fiscalYears ?? [stock.fiscalYear])}`}
            filename={`ton-kho-${spanLabel.replace(/–/g, "-")}.xlsx`}
          />
        </SectionHeader>
        <div className="grid grid-cols-2 gap-3 p-4 lg:grid-cols-5">
          <Stat label="Tồn đầu kỳ" value={stock.totals.opening} />
          <Stat label={multi ? "Nhập trong kỳ" : "Nhập trong năm"} value={stock.totals.received} hint="hàng vào kho" />
          <Stat label={multi ? "Xuất trong kỳ" : "Xuất trong năm"} value={stock.totals.issued} hint="hàng ra khỏi kho" />
          <Stat label="Tồn cuối kỳ" value={stock.totals.closing} />
          <Stat label="Sắp hết" value={lowCount} hint={`size / món tồn dưới ${LOW_STOCK} — cần nhập thêm`} warn={lowCount > 0} />
        </div>
      </section>

      <section className="overflow-hidden rounded-xl border border-border bg-surface">
        <SectionHeader title="Tồn theo loại" description="Bấm một loại để xem từng size">
          <span className="flex items-center gap-3 text-[11px] text-muted">
            <span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm bg-amber-400" /> Tồn dưới {LOW_STOCK}</span>
            <span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm bg-red-500" /> Dưới {CRITICAL_STOCK} — nhập gấp</span>
          </span>
        </SectionHeader>
        {stock.items.length === 0 ? (
          <EmptyState title="Chưa có giao dịch kho trong năm này" />
        ) : (
          <>
          {/*
            Điện thoại (Thy 05/11/2026): mỗi loại một thẻ — tên + chip sắp hết, thanh Đầu kỳ | Nhập | Xuất | Tồn;
            bấm thẻ có size ⇒ lưới ô size (tồn cuối tô màu, dưới là +nhập −xuất). Tổng cộng cuối danh sách.
          */}
          <ul className="divide-y divide-border/60 md:hidden">
            {stock.items.map((item) => {
              const isOpen = open.has(item.itemId);
              const crit = item.hasSize ? sizesBelow(item, -Infinity, CRITICAL_STOCK) : [];
              const warn = item.hasSize ? sizesBelow(item, CRITICAL_STOCK, LOW_STOCK) : [];
              return (
                <li key={item.itemId} className="space-y-2 px-4 py-3 text-sm">
                  <button
                    type="button"
                    onClick={() => item.hasSize && toggle(item.itemId)}
                    className="flex w-full items-start gap-1.5 text-left"
                    disabled={!item.hasSize}
                  >
                    {item.hasSize ? (
                      <ChevronDown size={14} className={cn("mt-1 shrink-0 text-muted transition-transform", !isOpen && "-rotate-90")} />
                    ) : <span className="w-[14px] shrink-0" />}
                    <span className="min-w-0 flex-1 font-semibold leading-snug text-main">{item.itemName}</span>
                    {lowOf(item) > 0 && (
                      <span className="inline-flex shrink-0 flex-wrap justify-end gap-1">
                        {item.hasSize ? (
                          <>
                            {crit.length > 0 && <StockChip tone="critical">{crit.length} size &lt; {CRITICAL_STOCK}</StockChip>}
                            {warn.length > 0 && <StockChip tone="warn">{warn.length} size &lt; {LOW_STOCK}</StockChip>}
                          </>
                        ) : (
                          <StockChip tone={item.closing < CRITICAL_STOCK ? "critical" : "warn"}>{item.closing < CRITICAL_STOCK ? "Nhập gấp" : "Sắp hết"}</StockChip>
                        )}
                      </span>
                    )}
                  </button>
                  <NumBar cells={[
                    { label: "Đầu kỳ", value: item.opening, tone: "text-muted" },
                    { label: "Nhập", value: item.received, tone: "text-emerald-700" },
                    { label: "Xuất", value: item.issued },
                    { label: "Tồn", value: item.closing, tone: cn("rounded px-1", stockTone(item.closing)) },
                  ]} />
                  {isOpen && (
                    <ul className="grid grid-cols-4 gap-1.5">
                      {item.sizes.map((sz) => (
                        <li key={sz.sizeId ?? "_"} className={cn("flex min-w-0 flex-col items-center rounded-lg border border-border/70 px-1 py-1 tabular-nums", stockTone(sz.closing))}>
                          <span className="text-[11px] font-medium text-muted">{sz.sizeCode ?? "—"}</span>
                          <span className="text-sm font-semibold">{sz.closing}</span>
                          <span className="whitespace-nowrap text-[10px] text-muted">
                            {sz.opening !== 0 && <>đk {sz.opening} </>}+{sz.received} −{sz.issued}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              );
            })}
            <li className="space-y-2 bg-app/60 px-4 py-3 text-sm">
              <div className="flex items-center justify-between gap-2 font-semibold text-main">
                Tổng cộng
                {lowCount > 0 && <span className="text-xs font-medium text-amber-700">{lowCount} size / món sắp hết</span>}
              </div>
              <NumBar className="bg-surface" cells={[
                { label: "Đầu kỳ", value: stock.totals.opening },
                { label: "Nhập", value: stock.totals.received },
                { label: "Xuất", value: stock.totals.issued },
                { label: "Tồn", value: stock.totals.closing },
              ]} />
            </li>
          </ul>
          <table className="w-full text-sm tabular-nums max-md:hidden">
            <thead>
              <tr className="border-b border-border bg-app/50 text-xs text-muted">
                <th className="px-5 py-2 text-left font-medium">Vật phẩm</th>
                <th className="px-3 py-2 text-right font-medium">Đầu kỳ</th>
                <th className="px-3 py-2 text-right font-medium">Nhập</th>
                <th className="px-3 py-2 text-right font-medium">Xuất</th>
                <th className="px-3 py-2 text-right font-medium text-main">Tồn cuối</th>
                <th className="px-5 py-2 text-right font-medium">Sắp hết</th>
              </tr>
            </thead>
            <tbody>
              {stock.items.map((item) => {
                const isOpen = open.has(item.itemId);
                return (
                  <Fragment key={item.itemId}>
                    <tr
                      className={cn("border-b border-border/60", item.hasSize && "cursor-pointer hover:bg-app/50")}
                      onClick={() => item.hasSize && toggle(item.itemId)}
                    >
                      <td className="px-5 py-2.5 text-main">
                        <span className="inline-flex items-center gap-1.5">
                          {item.hasSize ? (
                            <ChevronDown size={14} className={cn("text-muted transition-transform", !isOpen && "-rotate-90")} />
                          ) : (
                            <span className="w-[14px]" />
                          )}
                          {item.itemName}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-right text-muted">{item.opening}</td>
                      <td className="px-3 py-2.5 text-right text-emerald-700">{item.received}</td>
                      <td className="px-3 py-2.5 text-right text-main">{item.issued}</td>
                      <td className="px-3 py-2.5 text-right"><span className={cn("rounded px-1.5 py-0.5 font-semibold", stockTone(item.closing))}>{item.closing}</span></td>
                      <td className="px-5 py-2.5 text-right text-xs">
                        {lowOf(item) === 0 ? <span className="text-muted">—</span> : item.hasSize ? (
                          <span className="inline-flex flex-wrap justify-end gap-1">
                            {sizesBelow(item, -Infinity, CRITICAL_STOCK).length > 0 && (
                              <StockChip tone="critical" title={`Dưới ${CRITICAL_STOCK} — nhập gấp`}>Nhập gấp: {sizesBelow(item, -Infinity, CRITICAL_STOCK).join(", ")}</StockChip>
                            )}
                            {sizesBelow(item, CRITICAL_STOCK, LOW_STOCK).length > 0 && (
                              <StockChip tone="warn" title={`Từ ${CRITICAL_STOCK} đến dưới ${LOW_STOCK} — sắp hết`}>Sắp hết: {sizesBelow(item, CRITICAL_STOCK, LOW_STOCK).join(", ")}</StockChip>
                            )}
                          </span>
                        ) : (
                          <StockChip tone={item.closing < CRITICAL_STOCK ? "critical" : "warn"}>{item.closing < CRITICAL_STOCK ? "Nhập gấp" : "Sắp hết"}</StockChip>
                        )}
                      </td>
                    </tr>
                    {isOpen &&
                      item.sizes.map((sz) => (
                        <tr key={`${item.itemId}-${sz.sizeId ?? "_"}`} className="border-b border-border/40 bg-app/30 text-xs">
                          <td className="py-1.5 pl-12 pr-5 text-muted">size {sz.sizeCode ?? "—"}</td>
                          <td className="px-3 py-1.5 text-right text-muted">{sz.opening}</td>
                          <td className="px-3 py-1.5 text-right text-muted">{sz.received}</td>
                          <td className="px-3 py-1.5 text-right text-muted">{sz.issued}</td>
                          <td className="px-3 py-1.5 text-right"><span className={cn("rounded px-1.5 py-0.5 font-medium", stockTone(sz.closing))}>{sz.closing}</span></td>
                          <td className="px-5 py-1.5" />
                        </tr>
                      ))}
                  </Fragment>
                );
              })}
              <tr className="bg-app/60 font-semibold text-main">
                <td className="px-5 py-2.5">Tổng cộng</td>
                <td className="px-3 py-2.5 text-right">{stock.totals.opening}</td>
                <td className="px-3 py-2.5 text-right">{stock.totals.received}</td>
                <td className="px-3 py-2.5 text-right">{stock.totals.issued}</td>
                <td className="px-3 py-2.5 text-right">{stock.totals.closing}</td>
                <td className="px-5 py-2.5 text-right text-xs">{lowCount > 0 ? lowCount : "—"}</td>
              </tr>
            </tbody>
          </table>
          </>
        )}
      </section>
    </div>
  );
}
