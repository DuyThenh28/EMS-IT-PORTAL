"use client";

import { AlertTriangle, CheckCircle2 } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Chip cảnh báo tồn (HC 31/10/2026: dòng chữ "10 size tồn dưới 200" không ai để ý). Đỏ = dưới 100, nhập gấp ·
 * cam = dưới 200, sắp hết · xanh = đủ hàng. Cùng màu với ô tồn cuối (stockTone).
 */
export function StockChip({ tone, title, className, children }: {
  tone: "critical" | "warn" | "ok" | "none";
  title?: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <span
      title={title}
      className={cn(
        "inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset",
        tone === "critical" && "bg-red-50 text-red-700 ring-red-200 dark:bg-red-950/40 dark:text-red-300 dark:ring-red-800",
        tone === "warn" && "bg-amber-50 text-amber-800 ring-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:ring-amber-800",
        tone === "ok" && "bg-emerald-50 text-emerald-700 ring-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:ring-emerald-800",
        tone === "none" && "bg-app text-muted ring-border",
        className,
      )}
    >
      {(tone === "critical" || tone === "warn") && <AlertTriangle size={12} className="shrink-0" aria-hidden />}
      {tone === "ok" && <CheckCircle2 size={12} className="shrink-0" aria-hidden />}
      {children}
    </span>
  );
}

/**
 * Điện thoại (Thy 05/11/2026): thanh số gọn của thẻ kho — mỗi ô "nhãn <b>số</b>", chia vạch dọc.
 * Dùng chung tab Tồn kho / Xuất hàng thay cho các cột số của bảng (bảng chỉ còn trên máy tính).
 */
export function NumBar({ cells, className }: {
  cells: { label: string; value: React.ReactNode; tone?: string; title?: string }[];
  className?: string;
}) {
  return (
    <dl
      className={cn("grid divide-x divide-border rounded-lg bg-app py-1 text-xs", className)}
      style={{ gridTemplateColumns: `repeat(${cells.length}, minmax(0, 1fr))` }}
    >
      {cells.map((c) => (
        <div key={c.label} title={c.title} className="flex min-w-0 items-baseline justify-center gap-1 px-1">
          <dt className="whitespace-nowrap text-muted">{c.label}</dt>
          <dd className={cn("font-semibold tabular-nums", c.tone ?? "text-main")}>{c.value}</dd>
        </div>
      ))}
    </dl>
  );
}
