"use client";
import { useEffect, useRef, useState } from "react";
import { Info } from "lucide-react";
import { cn } from "@/lib/utils";
import { useUniformMe } from "@/hooks/useUniform";
import { uniformStatusText } from "@/types/uniform";
import { SECRETARY_STATUS_TONE, STATUS_TONE } from "@/components/uniform/uniform-tones";

// Màu lấy từ bảng chung (components/uniform/uniform-tones — trong vùng Tailwind quét) — khớp tab Việc cần làm và chấm ở trang Đồng phục (Thy 19/11/2026).
const STYLES: Record<string, string> = Object.fromEntries(Object.entries(STATUS_TONE).map(([k, v]) => [k, v.badge]));
const SECRETARY_STYLES: Record<string, string> = Object.fromEntries(Object.entries(SECRETARY_STATUS_TONE).map(([k, v]) => [k, v.badge]));

/** Quá hạn hiện bằng chấm đỏ trên nhãn thay cho dòng chữ (Thy 23/10/2026); quá hạn lần 2 có thêm viền. */
export type OverdueMark = { days: number; stage?: number | null; waitingOn?: string | null };

/** Đỏ (không dùng cam — trùng màu "Cấp bổ sung"); lần 2 thêm viền. */
export const OVERDUE_DOT: Record<1 | 2, string> = { 1: "bg-red-500", 2: "bg-red-600 ring-2 ring-red-200" };
const overdueTone = (o: OverdueMark) => OVERDUE_DOT[o.stage && o.stage >= 2 ? 2 : 1];
const overdueTitle = (o: OverdueMark) =>
  o.waitingOn === "SECRETARY"
    ? `Quá hạn ${o.days} ngày · chờ thư ký xác nhận đã nhận${(o.stage ?? 1) >= 2 ? " · sắp tự xác nhận và đóng" : ""}`
    : `Quá hạn ${o.days} ngày · chờ Hành chính xử lý`;

/** `wrap`: cho chữ xuống dòng — dùng trong cột bảng hẹp. Nhãn theo người xem (HC / thư ký). */
export function UniformStatusBadge({ status, wrap = false, overdue }: { status: string; wrap?: boolean; overdue?: OverdueMark | null }) {
  const { me } = useUniformMe();
  const hcView = !!me?.isHc || !!me?.isHcHead;
  const { label, hint } = uniformStatusText(status, hcView);
  return (
    <span
      title={overdue ? `${overdueTitle(overdue)}${hint ? `\n${hint}` : ""}` : hint}
      className={cn(
        "inline-flex items-center gap-1.5 px-2 py-0.5 rounded-badge text-xs font-medium ring-1",
        // Cột bảng hẹp: tối đa ~7rem ⇒ "Chờ thư ký nhận hàng" xuống 2 dòng gọn.
        wrap ? "max-w-[7rem] whitespace-normal py-1 leading-tight" : "whitespace-nowrap",
        (hcView ? STYLES : SECRETARY_STYLES)[status] ?? "bg-app text-muted ring-slate-200",
      )}
    >
      {overdue && <span className={cn("h-2 w-2 shrink-0 rounded-full", overdueTone(overdue))} aria-label="Quá hạn" />}
      {label}
    </span>
  );
}

const LEGEND_ORDER = ["DRAFT", "SUBMITTED", "IN_PROGRESS", "PARTIALLY_ISSUED", "COMPLETED", "EXCHANGING", "CLOSED", "CANCELLED"];

/**
 * Chú thích màu trạng thái (Thy 23/10/2026): nút nhỏ "Chú thích màu" ⇒ khung liệt kê từng nhãn (đúng màu như
 * ở bảng, theo người xem) kèm một câu giải thích; HC có thêm ý nghĩa chấm quá hạn.
 */
export function UniformStatusLegend({ className }: { className?: string }) {
  const { me } = useUniformMe();
  const hcView = !!me?.isHc || !!me?.isHcHead;
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const styles = hcView ? STYLES : SECRETARY_STYLES;
  const seen = new Set<string>();
  const entries = LEGEND_ORDER.filter((s) => !(hcView && s === "DRAFT")).flatMap((s) => {
    const { label, hint } = uniformStatusText(s, hcView);
    if (seen.has(label)) return [];
    seen.add(label);
    return [{ status: s, label, hint: (hcView ? LEGEND_SHORT_HC : LEGEND_SHORT_SECRETARY)[s] ?? hint }];
  });

  return (
    <div ref={ref} className={cn("relative", className)}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs text-muted hover:bg-muted/10 hover:text-main"
      >
        <Info size={13} /> Chú thích màu
      </button>
      {open && (
        // Gọn kiểu Jira/Zendesk (Thy 27/10/2026): nhãn + vài chữ; số ngày quá hạn để ở tooltip của nhãn.
        <div role="dialog" aria-label="Chú thích màu trạng thái" className="absolute right-0 top-full z-30 mt-1 w-72 rounded-xl border border-border bg-surface p-3 shadow-lg">
          <ul className="grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-2">
            {entries.map((e) => (
              <li key={e.status} className="contents">
                <span className={cn("justify-self-start whitespace-nowrap rounded-badge px-2 py-0.5 text-xs font-medium ring-1", styles[e.status])}>
                  {e.label}
                </span>
                <span className="text-xs text-muted">{e.hint}</span>
              </li>
            ))}
          </ul>
          {hcView && (
            <div className="mt-3 flex items-center gap-4 border-t border-border pt-2.5 text-xs text-muted">
              <span className="flex items-center gap-1.5"><span className={cn("h-2 w-2 rounded-full", OVERDUE_DOT[1])} />Quá hạn</span>
              <span className="flex items-center gap-1.5"><span className={cn("h-2 w-2 rounded-full", OVERDUE_DOT[2])} />Sắp tự đóng</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** Chú thích màu — vài chữ cho mỗi nhãn; câu đầy đủ vẫn ở tooltip của nhãn trên bảng. */
const LEGEND_SHORT_HC: Record<string, string> = {
  SUBMITTED: "Chờ P.HC chốt số lượng",
  IN_PROGRESS: "Chờ P.HC gửi hàng",
  PARTIALLY_ISSUED: "Còn món chưa gửi",
  COMPLETED: "Chờ thư ký xác nhận",
  EXCHANGING: "Nhận áo cũ, gửi size mới",
  CLOSED: "Hoàn tất",
  CANCELLED: "Dừng, không cấp",
};
const LEGEND_SHORT_SECRETARY: Record<string, string> = {
  DRAFT: "Chưa gửi P.HC",
  SUBMITTED: "P.HC đang xử lý",
  PARTIALLY_ISSUED: "Hàng đã gửi đi",
  EXCHANGING: "Chờ P.HC gửi size mới",
  CLOSED: "Hoàn tất",
  CANCELLED: "Dừng, không cấp",
};
