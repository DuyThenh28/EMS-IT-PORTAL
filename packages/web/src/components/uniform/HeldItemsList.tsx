"use client";
/**
 * ĐỒ ĐANG GIỮ (18/11/2026): đồ chưa dùng của người nghỉ việc mà thư ký giữ lại, chưa có người nhận.
 * Gom theo yêu cầu × người; bấm ⇒ mở yêu cầu, hộp Chuyển giao tick sẵn các món đang giữ.
 * Thư ký: khung trên trang danh sách. P.HC: tab "Đồ đang giữ" (chỉ xem để nhắc thư ký — P.HC không chuyển giao).
 */
import Link from "next/link";
import { NO_CODE_LABEL, type HeldItem } from "@/types/uniform";
import { EmptyLine } from "./HcWorkPanel";

const daysSince = (iso: string) => Math.max(Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000), 0);

function groupsOf(held: HeldItem[]) {
  const map = new Map<string, HeldItem[]>();
  for (const h of held) map.set(`${h.requestId}|${h.employeeKey}`, [...(map.get(`${h.requestId}|${h.employeeKey}`) ?? []), h]);
  return [...map.values()];
}

export function HeldItemsList({ held, showSecretary }: { held: HeldItem[]; showSecretary?: boolean }) {
  if (held.length === 0) return <EmptyLine text="Không có đồ nào đang giữ." />;
  return (
    <ul className="max-h-80 divide-y divide-border overflow-y-auto">
      {groupsOf(held).map((rows) => {
        const x = rows[0];
        const days = daysSince(rows.reduce((a, r) => (r.heldAt < a ? r.heldAt : a), x.heldAt));
        return (
          <li key={`${x.requestId}|${x.employeeKey}`}>
            <Link
              href={`/uniform/requests/${x.requestId}#dang-giu`}
              className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-2.5 text-sm hover:bg-amber-50/70 dark:hover:bg-amber-950/20"
            >
              <span className="w-[130px] font-medium text-turquoise-dark">{x.requestCode}</span>
              <span className="min-w-[220px] flex-1">
                <span className="font-medium text-main">{x.employeeName}</span>
                <span className="text-xs text-muted"> {x.employeeCode ?? NO_CODE_LABEL}</span>
                <span className="block text-muted">
                  {rows.map((r) => `${r.quantity} ${r.itemName}${r.sizeCode ? ` ${r.sizeCode}` : ""}`).join(" · ")}
                </span>
                <span className="block truncate text-xs text-muted" title={x.reason}>Lý do: {x.reason}</span>
              </span>
              <span className="text-xs text-muted">
                {showSecretary ? `${x.secretaryName ?? "Thư ký"} · ` : ""}giữ {days === 0 ? "từ hôm nay" : `${days} ngày`}
              </span>
              {showSecretary
                ? <span className="rounded-lg border border-amber-400 px-3 py-1 text-xs font-semibold text-amber-800 dark:text-amber-200">Xem yêu cầu →</span>
                : <span className="rounded-lg bg-amber-500 px-3 py-1 text-xs font-semibold text-white">Chuyển giao / trả kho →</span>}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

/** Khung cho thư ký trên trang danh sách — chỉ hiện khi có đồ đang giữ. */
export function HeldItemsPanel({ held }: { held: HeldItem[] }) {
  if (held.length === 0) return null;
  const total = held.reduce((n, h) => n + h.quantity, 0);
  return (
    <section className="overflow-hidden rounded-xl border border-amber-300 bg-amber-50/40 dark:border-amber-900/60 dark:bg-amber-950/20">
      <div className="flex flex-wrap items-center gap-2 border-b border-amber-200 px-5 py-2.5 dark:border-amber-900/60">
        <h2 className="text-sm font-semibold text-amber-900 dark:text-amber-100">Đồ đang giữ</h2>
        <span className="rounded-badge bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900 ring-1 ring-amber-200">{total} món</span>
        <span className="text-xs text-amber-800 dark:text-amber-200">Đồ chưa dùng của người nghỉ việc bạn đang giữ — chuyển cho người mới hoặc trả về kho.</span>
      </div>
      <HeldItemsList held={held} />
    </section>
  );
}

/**
 * P.HC: THƯ KÝ NÀO ĐANG GIỮ ĐỒ (Thy 18/11/2026) — chỉ để biết, không phải việc của P.HC.
 * Gom theo thư ký: số món, giữ lâu nhất bao nhiêu ngày; mở ra là từng món (bấm mở yêu cầu).
 */
export function HeldBySecretary({ held }: { held: HeldItem[] }) {
  if (held.length === 0) return <EmptyLine text="Không thư ký nào đang giữ đồ." />;
  const bySec = new Map<string, HeldItem[]>();
  for (const h of held) {
    const k = h.secretaryName ?? "Chưa rõ thư ký";
    bySec.set(k, [...(bySec.get(k) ?? []), h]);
  }
  return (
    <div>
      <p className="border-b border-border px-5 py-2 text-xs text-muted">
        Đồ của nhân viên nghỉ việc mà thư ký giữ lại, chưa có người nhận. Chỉ để biết — thư ký tự chuyển cho người khác hoặc trả kho.
      </p>
      <ul className="max-h-80 divide-y divide-border overflow-y-auto">
        {[...bySec].sort((x, y) => x[0].localeCompare(y[0], "vi")).map(([sec, rows]) => {
          const qty = rows.reduce((n, r) => n + r.quantity, 0);
          const oldest = daysSince(rows.reduce((a, r) => (r.heldAt < a ? r.heldAt : a), rows[0].heldAt));
          return (
            <li key={sec}>
              <details className="group">
                <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-3 gap-y-1 px-5 py-2.5 text-sm hover:bg-app [&::-webkit-details-marker]:hidden">
                  <span className="font-medium text-main">{sec}</span>
                  <span className="text-muted">đang giữ {qty} món</span>
                  <span className="text-xs text-muted">· lâu nhất {oldest === 0 ? "từ hôm nay" : `${oldest} ngày`}</span>
                  <span className="ml-auto text-xs text-muted group-open:hidden">Xem chi tiết</span>
                  <span className="ml-auto hidden text-xs text-muted group-open:inline">Thu gọn</span>
                </summary>
                <ul className="space-y-1 bg-app/40 px-5 pb-2.5 pt-1 text-sm">
                  {rows.map((r) => (
                    <li key={r.id} className="flex flex-wrap gap-x-2">
                      <Link href={`/uniform/requests/${r.requestId}#dang-giu`} className="font-medium text-turquoise-dark hover:underline">{r.requestCode}</Link>
                      <span className="text-main">{r.employeeName}</span>
                      <span className="text-muted">{r.quantity} {r.itemName}{r.sizeCode ? ` ${r.sizeCode}` : ""}</span>
                    </li>
                  ))}
                </ul>
              </details>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
