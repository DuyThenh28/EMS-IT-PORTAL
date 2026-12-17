"use client";
/**
 * "CẦN CẤP ĐỒNG PHỤC" — một panel cho thư ký, gộp hai nguồn:
 *   PROBATION — nhân viên MỚI VÀO LÀM chưa nhận (đủ) đồ thử việc (mốc: ngày onboard)
 *   OFFICIAL  — nhân viên VỪA LÊN CHÍNH THỨC còn áo chưa nhận (mốc: ngày chính thức
 *               trên Workday) → cấp bù
 * Hai danh sách trùng cột, trùng thao tác (chọn size → gửi HC), chỉ khác mốc ngày —
 * tách hai panel là bắt thư ký đọc hai bảng giống nhau. Gộp lại, phân biệt bằng
 * cột "Nhóm HĐ" và nút lọc Tất cả / Thử việc / Chính thức — cùng một cách gọi.
 *
 * Bảng có chiều cao trần + cuộn: 2 người hay 200 thì panel vẫn cao bấy nhiêu.
 * Thy 03/10/2026: thư ký TICK chọn người cần cấp (ô đầu bảng = chọn hết người đang
 * hiện) — nút tạo yêu cầu chỉ lấy người đã tick, không còn tự lấy cả tab.
 */
import { useMemo, useState } from "react";
import Link from "next/link";
import { BellRing, ChevronDown, ChevronUp, Search } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { cn, formatDateOnly } from "@/lib/utils";
import { NO_CODE_LABEL, itemQty, type TopupCandidate } from "@/types/uniform";

/** Từ bao nhiêu người thì hiện ô tìm. */
const SEARCH_THRESHOLD = 6;

type Segment = "ALL" | "PROBATION" | "OFFICIAL" | "NEW" | "CHECK";

function normalize(text: string): string {
  return text.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/gi, "d").toLowerCase();
}

function ago(days: number | null): string {
  if (days === null) return "—";
  // Số âm = SẮP vào làm (nạp trước từ Workday, 12/10/2026).
  if (days < 0) return `còn ${-days} ngày nữa`;
  return days === 0 ? "hôm nay" : `${days} ngày trước`;
}

export function TopupPanel({
  newHires,
  officials,
  draftOnly = false,
  title,
  subtitle,
  hcCheck = false,
  embedded = false,
}: {
  /** Mới vào làm (stage PROBATION). */
  newHires: TopupCandidate[];
  /** Vừa lên chính thức (stage OFFICIAL). */
  officials: TopupCandidate[];
  /** Nhân viên công trường (07/10/2026): chỉ soạn nháp giùm thư ký ⇒ nút ghi "Soạn nháp". */
  draftOnly?: boolean;
  /** Ghi đè tiêu đề / dòng phụ — khung của HC "người mới chưa có thư ký" (08/10/2026). */
  title?: string;
  subtitle?: string;
  /**
   * Danh sách của HC (08/10/2026): tách "Mới vào làm" và "Cần kiểm tra" (vào làm đã lâu, chưa thấy nhận —
   * văn phòng thường phát ngày onboard). HC xác minh với phòng ban trước khi cấp.
   */
  hcCheck?: boolean;
  /** Nằm trong tab của khung "Việc cần làm" (HC, 14/10/2026) — bỏ khung, tiêu đề và nút thu gọn riêng. */
  embedded?: boolean;
}) {
  const action = draftOnly ? "Soạn nháp" : "Tạo yêu cầu";
  const [open, setOpen] = useState(true);
  const [segment, setSegment] = useState<Segment>("ALL");
  const [query, setQuery] = useState("");
  // Người đã tick — giữ nguyên khi đổi tab / tìm, chỉ tính người còn trong danh sách.
  const [picked, setPicked] = useState<Set<string>>(new Set());

  const all = useMemo(() => [...newHires, ...officials], [newHires, officials]);
  const visible = useMemo(() => {
    const q = normalize(query.trim());
    return all
      .filter((c) =>
        segment === "ALL"
        || (segment === "NEW" && !c.needsCheck)
        || (segment === "CHECK" && !!c.needsCheck)
        || (c.stage ?? "OFFICIAL") === segment)
      .filter((c) => !q || normalize(`${c.fullName} ${c.code ?? ""} ${c.oldCodes.join(" ")} ${c.department ?? ""}`).includes(q))
      .sort((a, b) => (a.daysSincePassed ?? 9999) - (b.daysSincePassed ?? 9999));
  }, [all, segment, query]);

  if (all.length === 0) return null;

  const pickedKeys = all.filter((c) => picked.has(c.employeeKey)).map((c) => c.employeeKey);
  const allVisiblePicked = visible.length > 0 && visible.every((c) => picked.has(c.employeeKey));
  const someVisiblePicked = visible.some((c) => picked.has(c.employeeKey));
  const toggle = (key: string, on: boolean) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (on) next.add(key);
      else next.delete(key);
      return next;
    });
  const toggleVisible = (on: boolean) =>
    setPicked((prev) => {
      const next = new Set(prev);
      for (const c of visible) on ? next.add(c.employeeKey) : next.delete(c.employeeKey);
      return next;
    });

  const checkCount = all.filter((c) => c.needsCheck).length;
  const segments: { key: Segment; label: string; n: number }[] = hcCheck
    ? [
        { key: "ALL", label: "Tất cả", n: all.length },
        { key: "NEW", label: "Cần cấp", n: all.length - checkCount },
        { key: "CHECK", label: "Cần kiểm tra", n: checkCount },
      ]
    : [
        { key: "ALL", label: "Tất cả", n: all.length },
        { key: "PROBATION", label: "Thử việc", n: newHires.length },
        { key: "OFFICIAL", label: "Chính thức", n: officials.length },
      ];

  return (
    <section className={cn("overflow-hidden", embedded ? "bg-sky-50/40" : "rounded-xl border border-sky-200 bg-sky-50")}>
      {/*
        Điện thoại (Thy 05/11/2026): hàng 1 = chuông + tiêu đề + nút thu gọn; hàng 2 = lọc Tất cả / Thử việc / Chính thức
        chia đều; ô tìm rộng hết; nút tạo theo người đã chọn rộng hết, chỉ hiện khi đã tick (mỗi thẻ đã có nút riêng).
      */}
      <header className={cn("flex flex-wrap items-center gap-3 px-4 max-md:gap-y-2.5", embedded ? "py-2" : "py-3")}>
        {!embedded && <BellRing size={16} className="shrink-0 text-sky-700" />}
        <div className="min-w-0 max-md:flex-1">
          {!embedded && (
            <h2 className="text-sm font-semibold text-sky-900">
              {/* HC 12/10/2026: tiêu đề ngắn gọn, số người / số món đưa xuống dòng phụ. */}
              {title ?? "Thông tin CBNV cần cấp phát"}
            </h2>
          )}
          {/* Thy 20/10/2026: bỏ dòng đếm "N nhân viên, còn N món…" — chỉ giữ mô tả riêng nếu chỗ gọi truyền vào. */}
          {subtitle && <p className="text-xs text-sky-800/80">{subtitle}</p>}
        </div>

        <div className="ml-auto flex flex-wrap items-center gap-2 max-md:contents">
          {/* Lọc nhanh theo loại — LUÔN hiện (Thy 03/10/2026), tab 0 người thì mờ. */}
          {open && (!title || hcCheck || embedded) && (
            <div className="flex rounded-lg border border-sky-200 bg-white p-0.5 text-xs max-md:order-3 max-md:w-full max-md:text-[13px]">
              {segments.map((s) => (
                <button
                  key={s.key}
                  type="button"
                  onClick={() => setSegment(s.key)}
                  disabled={s.n === 0}
                  className={cn(
                    "whitespace-nowrap rounded-md px-2.5 py-1 font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40 max-md:flex-1 max-md:py-1.5",
                    segment === s.key ? "bg-sky-600 text-white" : "text-sky-800 enabled:hover:bg-sky-50",
                  )}
                >
                  {s.label} <span className="tabular-nums opacity-70">{s.n}</span>
                </button>
              ))}
            </div>
          )}
          {all.length >= SEARCH_THRESHOLD && open && (
            <div className="relative max-md:order-4 max-md:w-full">
              <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-sky-700/60" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Tìm tên, mã, đơn vị…"
                className="w-48 max-md:w-full rounded-lg border border-sky-200 bg-white py-1.5 pl-8 pr-2 text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-300"
              />
            </div>
          )}
          {pickedKeys.length > 0 ? (
            <div className="flex items-center gap-2 max-md:order-5 max-md:w-full">
              <button type="button" onClick={() => setPicked(new Set())} className="shrink-0 text-xs text-sky-800 hover:underline max-md:px-1 max-md:py-2">
                Bỏ chọn
              </button>
              <Link href={newRequestHref(pickedKeys)} className="max-md:flex-1">
                <Button size="sm" className="max-md:h-10 max-md:w-full max-md:justify-center">{action} ({pickedKeys.length} người đã chọn)</Button>
              </Link>
            </div>
          ) : (
            <Button size="sm" disabled className="max-md:hidden" title="Tick chọn người cần cấp ở bảng bên dưới">
              {action}
            </Button>
          )}
          {!embedded && (
            <button
              type="button"
              onClick={() => setOpen((v) => !v)}
              className="rounded-lg p-1.5 text-sky-700 transition-colors hover:bg-sky-100 max-md:order-2"
              aria-label={open ? "Thu gọn danh sách" : "Mở danh sách"}
            >
              {open ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
            </button>
          )}
        </div>
      </header>

      {open && (
        // Trần chiều cao: 20 người hay 200 thì panel vẫn cao bấy nhiêu.
        <div className="max-h-[26rem] overflow-y-auto border-t border-sky-200 bg-white md:max-h-72">
          {/* Cột CỐ ĐỊNH độ rộng — đổi Tất cả / Thử việc / Chính thức không làm bảng nhảy. */}
          {/*
            ĐIỆN THOẠI (Thy 05/11/2026): mỗi người một thẻ — ô tick + tên + nhóm HĐ, mã · chức danh, món còn được cấp,
            mốc thời gian + nút Tạo yêu cầu. Bảng cột cố định chỉ từ md trở lên.
          */}
          <ul className="divide-y divide-slate-100 md:hidden">
            {visible.length === 0 && <li className="px-4 py-4 text-center text-sm text-slate-500">Không có ai khớp bộ lọc.</li>}
            {/* Ô "Chọn tất cả" như ô đầu cột của bảng máy tính — dính trên đầu khi cuộn danh sách (Thy 05/11/2026). */}
            {visible.length > 1 && (
              <li className="sticky top-0 z-10 bg-sky-100/95 px-4 py-2 backdrop-blur">
                <label className="flex items-center gap-3 text-sm font-medium text-sky-900">
                  <input
                    type="checkbox"
                    className="h-5 w-5 shrink-0"
                    checked={allVisiblePicked}
                    ref={(el) => { if (el) el.indeterminate = !allVisiblePicked && someVisiblePicked; }}
                    onChange={(e) => toggleVisible(e.target.checked)}
                    aria-label="Chọn tất cả người đang hiện"
                  />
                  Chọn tất cả <span className="font-normal text-sky-800/80">({visible.length} người đang hiện)</span>
                </label>
              </li>
            )}
            {visible.map((c) => {
              const probation = c.stage === "PROBATION";
              const items = c.items.map((i) => itemQty(i.itemName, i.remaining)).join(" · ");
              const at = probation ? c.hireDate : c.officialDate;
              return (
                <li key={c.employeeKey} className={cn("px-4 py-3", picked.has(c.employeeKey) && "bg-sky-50/70")}>
                  <div className="flex items-start gap-3">
                    <input
                      type="checkbox"
                      className="mt-0.5 h-5 w-5 shrink-0"
                      checked={picked.has(c.employeeKey)}
                      onChange={(e) => toggle(c.employeeKey, e.target.checked)}
                      aria-label={`Chọn ${c.fullName}`}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-2">
                        <span className="font-semibold leading-snug text-slate-800">{c.fullName}</span>
                        <span className={cn("shrink-0 whitespace-nowrap rounded-badge px-2 py-0.5 text-[11px] font-semibold ring-1", probation ? "bg-emerald-50 text-emerald-700 ring-emerald-200" : "bg-amber-50 text-amber-700 ring-amber-200")}>
                          {probation ? "Thử việc" : "Chính thức"}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500">{c.code ?? NO_CODE_LABEL}{c.jobTitle ? ` · ${c.jobTitle}` : ""}{c.oldCodes.length > 0 ? ` · MSNV cũ ${c.oldCodes.join(", ")}` : ""}</p>
                      {c.fileNeedsMore && <span className="mt-1 inline-flex rounded-badge bg-amber-50 px-1.5 py-0.5 text-[11px] font-semibold text-amber-800 ring-1 ring-amber-200">File P.HC: cần bổ sung</span>}
                      {(c.sameNameRecords ?? []).map((r) => (
                        <p key={r.employeeKey} className="mt-1 text-[11px] leading-snug text-amber-700">
                          Có thể đã nhận: hồ sơ cùng tên {r.employeeKey.replace(/^PA:/, "")} · {r.department ?? "—"} · {r.issuedQty} món
                        </p>
                      ))}
                      <p className="mt-1.5 text-sm text-slate-700">{items}</p>
                      <div className="mt-2 flex items-center justify-between gap-3">
                        <span className={cn("text-xs", (c.daysSincePassed ?? 0) < 0 ? "font-medium text-amber-700" : "text-slate-500")}>
                          {/* Ngắt dòng ở giữa hai cụm, không bẻ "3 ngày / trước". */}
                          <span className="whitespace-nowrap">{probation ? "Vào làm" : "Chính thức"} {at ? formatDateOnly(at) : "—"}</span>
                          {" · "}
                          <span className="whitespace-nowrap">{(c.daysSincePassed ?? 0) < 0 ? `sắp onboard, ${ago(c.daysSincePassed)}` : ago(c.daysSincePassed)}</span>
                          {hcCheck && c.needsCheck && <span className="block font-medium text-amber-700">Kiểm tra đã cấp chưa</span>}
                        </span>
                        <Link href={newRequestHref([c.employeeKey])} className="shrink-0 rounded-lg border border-sky-200 bg-white px-2.5 py-1 text-xs font-semibold text-sky-700 active:bg-sky-50">
                          {action}
                        </Link>
                      </div>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
          <table className="w-full text-sm max-md:hidden md:min-w-[900px] md:table-fixed">
            <colgroup>
              <col className="w-10" />
              <col className="w-[20%]" />
              <col className="w-[110px]" />
              <col className="w-[110px]" />
              <col className="w-[20%]" />
              <col />
              <col className="w-[170px]" />
              <col className="w-[110px]" />
            </colgroup>
            <thead className="sticky top-0 z-10 bg-sky-100/90 backdrop-blur">
              <tr className="text-xs text-sky-900">
                <th className="pl-4 pr-1 py-2">
                  <input
                    type="checkbox"
                    checked={allVisiblePicked}
                    ref={(el) => { if (el) el.indeterminate = !allVisiblePicked && someVisiblePicked; }}
                    onChange={(e) => toggleVisible(e.target.checked)}
                    aria-label="Chọn tất cả người đang hiện"
                    title="Chọn / bỏ chọn tất cả người đang hiện"
                  />
                </th>
                <th className="px-3 py-2 text-left font-medium">CBNV</th>
                <th className="px-3 py-2 text-left font-medium" title="Mã trong file Excel của P.HC trước khi có hệ thống">MSNV cũ</th>
                <th className="px-3 py-2 text-left font-medium">Nhóm HĐ</th>
                <th className="px-3 py-2 text-left font-medium">Đơn vị</th>
                <th className="px-3 py-2 text-left font-medium" title="Các món người này còn được cấp theo định mức">Cấp phát</th>
                <th className="px-3 py-2 text-left font-medium">Mốc thời gian</th>
                <th className="px-4 py-2" />
              </tr>
            </thead>
            <tbody>
              {visible.length === 0 && (
                <tr>
                  <td colSpan={8} className="px-4 py-4 text-center text-sm text-slate-500">Không có ai khớp bộ lọc.</td>
                </tr>
              )}
              {visible.map((c) => {
                const probation = c.stage === "PROBATION";
                const items = c.items.map((i) => itemQty(i.itemName, i.remaining)).join(", ");
                return (
                  <tr
                    key={c.employeeKey}
                    className={cn("border-b border-slate-100 last:border-0", picked.has(c.employeeKey) && "bg-sky-50/70")}
                  >
                    <td className="pl-4 pr-1 py-2">
                      <input
                        type="checkbox"
                        checked={picked.has(c.employeeKey)}
                        onChange={(e) => toggle(c.employeeKey, e.target.checked)}
                        aria-label={`Chọn ${c.fullName}`}
                      />
                    </td>
                    <td className="px-3 py-2">
                      <span className="block truncate font-medium text-slate-800" title={c.fullName}>{c.fullName}</span>
                      <span className="block text-[11px] text-slate-500">{c.code ?? NO_CODE_LABEL}{c.jobTitle ? ` · ${c.jobTitle}` : ""}</span>
                      {c.fileNeedsMore && (
                        <span className="mt-1 inline-flex rounded-badge bg-amber-50 px-1.5 py-0.5 text-[11px] font-semibold text-amber-800 ring-1 ring-amber-200">
                          File P.HC: cần bổ sung
                        </span>
                      )}
                      {(c.sameNameRecords ?? []).map((r) => (
                        <span
                          key={r.employeeKey}
                          className="mt-1 block text-[11px] leading-snug text-amber-700"
                          title="Hồ sơ tạm từ file Excel P.HC, không khớp được Workday lúc nhập. Nếu là cùng người thì người này đã nhận đồ — đừng cấp lại."
                        >
                          Có thể đã nhận: hồ sơ cùng tên {r.employeeKey.replace(/^PA:/, "")} · {r.department ?? "—"}
                          {r.hireDate ? ` · vào ${formatDateOnly(r.hireDate)}` : ""} · {r.issuedQty} món
                        </span>
                      ))}
                    </td>
                    <td className="px-3 py-2 text-xs text-slate-600">{c.oldCodes.length > 0 ? c.oldCodes.join(", ") : "—"}</td>
                    <td className="px-3 py-2">
                      <span
                        className={cn(
                          "inline-flex whitespace-nowrap rounded-badge px-2 py-0.5 text-[11px] font-semibold ring-1",
                          probation ? "bg-emerald-50 text-emerald-700 ring-emerald-200" : "bg-amber-50 text-amber-700 ring-amber-200",
                        )}
                        title={probation ? "Mới vào làm — cấp đồ thử việc" : "Vừa lên chính thức — cấp bổ sung cho đủ định mức cả năm"}
                      >
                        {probation ? "Thử việc" : "Chính thức"}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-slate-600">
                      <span className="block truncate" title={c.department ?? ""}>{c.department ?? "—"}</span>
                    </td>
                    <td className="px-3 py-2 text-slate-600">
                      <span className="block truncate" title={items}>{items}</span>
                    </td>
                    <td className="px-3 py-2 text-slate-600">
                      {/* Ngày cụ thể + bao lâu rồi (08/10/2026: trước chỉ có "N ngày trước"). */}
                      <span className="block whitespace-nowrap">
                        {probation ? "Vào làm" : "Chính thức"}{" "}
                        {(probation ? c.hireDate : c.officialDate) ? formatDateOnly((probation ? c.hireDate : c.officialDate)!) : "—"}
                      </span>
                      <span className={`block whitespace-nowrap text-[11px] ${(c.daysSincePassed ?? 0) < 0 ? "font-medium text-amber-700" : "text-slate-500"}`}>
                        {(c.daysSincePassed ?? 0) < 0 ? `Sắp onboard · ${ago(c.daysSincePassed)}` : ago(c.daysSincePassed)}
                      </span>
                      {hcCheck && c.needsCheck && (
                        <span className="mt-0.5 block text-[11px] font-medium text-amber-700">Kiểm tra đã cấp chưa</span>
                      )}
                    </td>
                    <td className="px-4 py-2 text-right">
                      <Link
                        href={newRequestHref([c.employeeKey])}
                        className="whitespace-nowrap text-xs font-medium text-sky-700 hover:underline"
                      >
                        {action}
                      </Link>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/** Trang tạo yêu cầu đọc `?employee=` (nhiều người cách nhau dấu phẩy) để chọn sẵn. */
function newRequestHref(employeeKeys: string[]): string {
  return `/uniform/new?employee=${employeeKeys.map(encodeURIComponent).join(",")}`;
}
