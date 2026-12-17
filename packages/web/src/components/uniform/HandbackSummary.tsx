/**
 * Thân hộp xác nhận của luồng TRẢ KHO / CHUYỂN NGƯỜI (02/11/2026) — dùng chung cho thư ký gửi và HC
 * xử lý. Thay đoạn chữ dài: ai → ai, bảng món có dòng Tổng cộng, rồi "kiểm trước" / "sau khi xác nhận".
 */
import { CheckCircle2, ListChecks } from "lucide-react";
import { NO_CODE_LABEL } from "@/types/uniform";

export interface HandbackSummaryRow {
  itemName: string;
  size: string | null;
  quantity: number;
}

export function HandbackSummary({
  from,
  to,
  rows,
  reason,
  checks,
  effects,
}: {
  from: { name: string; code?: string | null };
  /** Chuyển người ⇒ người nhận; trả kho ⇒ null (về Hành chính). */
  to: { name: string; code?: string | null } | null;
  rows: HandbackSummaryRow[];
  reason?: string;
  /** Việc phải chắc trước khi bấm. */
  checks?: string[];
  /** Điều xảy ra sau khi bấm. */
  effects: string[];
}) {
  const total = rows.reduce((s, r) => s + r.quantity, 0);
  return (
    <div className="space-y-3 text-sm">
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <span className="font-semibold text-main">{from.name}</span>
        {from.code !== undefined && <span className="text-xs text-muted">{from.code ?? NO_CODE_LABEL}</span>}
        <span className="text-muted">→</span>
        {to ? (
          <>
            <span className="font-semibold text-main">{to.name}</span>
            {to.code !== undefined && <span className="text-xs text-muted">{to.code ?? NO_CODE_LABEL}</span>}
          </>
        ) : (
          <span className="font-semibold text-main">Kho Hành chính</span>
        )}
      </div>

      <div className="overflow-hidden rounded-lg border border-border">
        <table className="w-full">
          <thead className="bg-app">
            <tr className="text-xs text-muted">
              <th className="px-3 py-1.5 text-left font-medium">Loại áo / vật phẩm</th>
              <th className="px-3 py-1.5 text-left font-medium">Size</th>
              <th className="px-3 py-1.5 text-right font-medium">Số lượng</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i} className="border-t border-border">
                <td className="px-3 py-1.5 text-main">{r.itemName}</td>
                <td className="px-3 py-1.5">{r.size ?? "—"}</td>
                <td className="px-3 py-1.5 text-right tabular-nums">{r.quantity}</td>
              </tr>
            ))}
            <tr className="border-t border-border bg-app/50 font-semibold">
              <td className="px-3 py-1.5 text-main" colSpan={2}>Tổng cộng</td>
              <td className="px-3 py-1.5 text-right tabular-nums text-main">{total}</td>
            </tr>
          </tbody>
        </table>
      </div>

      {reason && (
        <p className="text-muted">
          Lý do: <span className="text-main">{reason}</span>
        </p>
      )}

      {checks && checks.length > 0 && (
        <div className="rounded-lg bg-amber-50 px-3 py-2 text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
          <p className="flex items-center gap-1.5 font-medium"><ListChecks size={14} /> Kiểm trước khi xác nhận</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5">
            {checks.map((c) => <li key={c}>{c}</li>)}
          </ul>
        </div>
      )}

      <div className="rounded-lg bg-app px-3 py-2">
        <p className="flex items-center gap-1.5 font-medium text-main"><CheckCircle2 size={14} className="text-emerald-600" /> Sau khi xác nhận</p>
        <ul className="mt-1 list-disc space-y-0.5 pl-5 text-muted">
          {effects.map((e) => <li key={e}>{e}</li>)}
        </ul>
      </div>
    </div>
  );
}
