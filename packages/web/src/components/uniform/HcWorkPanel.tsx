"use client";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { CheckCircle2, ChevronDown, ChevronRight, ChevronUp, Clock, Plus } from "lucide-react";
import { cn } from "@/lib/utils";
import type { PendingFollowUp } from "@/hooks/useUniform";
import { itemQty, type IssueQueueRequest, type PendingSizeExchange } from "@/types/uniform";

export interface HcWorkTab {
  key: string;
  label: string;
  count: number;
  /** Màu số đếm — giữ màu nhận diện của các panel cũ (tím = chốt, xanh = cấp, vàng = đổi size). */
  tone: string;
  /** Có việc quá hạn ⇒ chấm cam cạnh số. */
  alert?: boolean;
  /**
   * Chỉ để BIẾT, không phải việc của P.HC (Thy 18/11/2026 — "Đồ đang giữ" có số như việc cần làm làm HC hiểu nhầm):
   * đứng cuối sau vạch ngăn, số xám trong ngoặc, không cộng vào tổng việc, không tự mở.
   */
  info?: boolean;
  content: ReactNode;
}

/**
 * MỘT khung "Việc cần làm" của HC (Thy 14/10/2026: 3 panel chồng nhau rối mắt). Mỗi việc là
 * một tab có số đếm, mỗi lúc chỉ mở một danh sách. Mặc định mở tab đầu tiên còn việc; tab 0
 * việc thì mờ; hết sạch việc ⇒ cả khung còn một dòng xanh. Không theo bộ lọc của bảng dưới.
 */
export function HcWorkPanel({ tabs }: { tabs: HcWorkTab[] }) {
  const [picked, setPicked] = useState<string | null>(null);
  const [open, setOpen] = useState(true);
  // Mở thẳng một tab từ trang "Đồng phục" (khung Việc cần làm hôm nay — 18/11/2026): /uniform#viec-<key>.
  useEffect(() => {
    const m = window.location.hash.match(/^#viec-([\w-]+)$/);
    if (m) setPicked(m[1]);
  }, []);
  const work = tabs.filter((t) => !t.info);
  const total = work.reduce((s, t) => s + t.count, 0);
  const infoCount = tabs.filter((t) => t.info).reduce((s, t) => s + t.count, 0);
  // Tab đang chọn hết việc (vừa chốt xong) thì vẫn đứng yên để HC thấy dòng "đã xong".
  const active = tabs.find((t) => t.key === picked)
    ?? work.find((t) => t.count > 0)
    ?? (total === 0 ? tabs.find((t) => t.info && t.count > 0) : undefined)
    ?? tabs[0];

  if (total === 0 && infoCount === 0) {
    return (
      <section className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50/60 px-5 py-3 text-sm text-emerald-800">
        <CheckCircle2 size={16} /> Không còn việc nào chờ P.HC — không có yêu cầu cần kiểm tra số lượng, cập nhật cấp phát, cấp bổ sung hay đổi size.
      </section>
    );
  }
  return (
    <section className="overflow-hidden rounded-xl border border-border bg-surface">
      <div className="flex flex-wrap items-center gap-x-1 gap-y-2 border-b border-border px-3 py-1.5">
        <h2 className="mr-2 pl-2 text-sm font-semibold text-main">Việc cần làm</h2>
        <div role="tablist" aria-label="Việc cần làm của P.HC" className="flex flex-wrap items-center gap-1 max-md:order-last max-md:grid max-md:w-full max-md:grid-cols-2 max-md:gap-1.5 max-md:pb-2 max-[379px]:grid-cols-1">
          {tabs.map((t, i) => {
            const on = open && t.key === active.key;
            if (t.info) {
              // Tab "để biết": chữ thường, số xám trong ngoặc, vạch ngăn với các việc.
              return (
                <span key={t.key} className="contents">
                  {!tabs[i - 1]?.info && <span aria-hidden className="mx-1 h-5 w-px bg-border max-md:hidden" />}
                  <button
                    type="button"
                    role="tab"
                    aria-selected={on}
                    disabled={t.count === 0}
                    onClick={() => { setPicked(t.key); setOpen(true); }}
                    title="Chỉ để biết — không phải việc của P.HC"
                    className={cn(
                      "inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-sm transition-colors disabled:cursor-default disabled:opacity-40",
                      "max-md:h-10 max-md:min-w-0 max-md:justify-between max-md:border max-md:border-dashed max-md:px-2.5 max-md:text-[13px]",
                      on ? "bg-app text-main ring-1 ring-border" : "text-muted enabled:hover:bg-app enabled:hover:text-main max-md:border-border",
                    )}
                  >
                    <span className="whitespace-nowrap max-md:min-w-0 max-md:truncate">{t.label}</span>
                    <span className="text-xs tabular-nums text-muted">({t.count})</span>
                  </button>
                </span>
              );
            }
            return (
              <button
                key={t.key}
                type="button"
                role="tab"
                aria-selected={on}
                disabled={t.count === 0 && t.key !== active.key}
                onClick={() => {
                  setPicked(t.key);
                  setOpen(true);
                }}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors disabled:cursor-default disabled:opacity-40",
                  // Điện thoại (Thy 05/11/2026): ô lưới — tên MỘT dòng bên trái, số bên phải, chấm quá hạn gắn góc ô số.
                  "max-md:h-10 max-md:min-w-0 max-md:justify-between max-md:border max-md:px-2.5 max-md:text-[13px]",
                  on ? "bg-app text-main ring-1 ring-border max-md:border-navy/40 max-md:bg-navy/5 max-md:ring-0 dark:max-md:border-white/40" : "text-muted enabled:hover:bg-app enabled:hover:text-main max-md:border-border",
                )}
              >
                <span className="whitespace-nowrap max-md:min-w-0 max-md:truncate">{t.label}</span>
                <span className="relative inline-flex shrink-0 items-center gap-1.5">
                  <span className={cn("rounded-full px-1.5 text-[11px] font-semibold tabular-nums", t.count ? t.tone : "bg-app text-muted")}>{t.count}</span>
                  {t.alert && <span className="h-1.5 w-1.5 rounded-full bg-amber-500 max-md:absolute max-md:-right-1 max-md:-top-1 max-md:h-2 max-md:w-2 max-md:ring-2 max-md:ring-surface" title="Có việc quá hạn" />}
                </span>
              </button>
            );
          })}
        </div>
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="ml-auto rounded-lg p-1.5 text-muted transition-colors hover:bg-app hover:text-main"
          aria-label={open ? "Thu gọn" : "Mở"}
        >
          {open ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
        </button>
      </div>
      {open && <div role="tabpanel">{active.content}</div>}
    </section>
  );
}

const daysSince = (iso: string) => Math.max(Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000), 0);
/** Chờ HC chốt/cấp quá 3 ngày ⇒ quá hạn — cùng mốc với cột trạng thái của bảng. */
const OVERDUE_DAYS = 3;

/** Đã chốt, chưa cấp (đủ) — không gồm yêu cầu còn chờ chốt (tab riêng). */
export const awaitingIssue = (queue: IssueQueueRequest[]) => queue.filter((q) => q.status !== "SUBMITTED");

/**
 * Tab "Cập nhật cấp phát": yêu cầu HC đã chốt, hàng chưa rời kho — gom theo đơn vị (một chuyến hàng).
 * Tick ⇒ dùng chung lựa chọn với bảng dưới, thanh "Cấp theo đợt" hiện ở đáy trang như cũ.
 */
export function IssueQueueTab({
  queue,
  picked,
  onPick,
}: {
  queue: IssueQueueRequest[];
  picked: Set<string>;
  onPick: (ids: string[], on: boolean) => void;
}) {
  const groups = useMemo(() => {
    const byPlace = new Map<string, IssueQueueRequest[]>();
    for (const q of [...queue].sort((a, b) => (a.submittedAt ?? "").localeCompare(b.submittedAt ?? ""))) {
      byPlace.set(q.place, [...(byPlace.get(q.place) ?? []), q]);
    }
    return [...byPlace.entries()].map(([place, list]) => ({
      place,
      list,
      pickable: list.filter((q) => !q.hasPendingExtra).map((q) => q.id),
      qty: list.reduce((s, q) => s + q.lines.reduce((s2, l) => s2 + l.toIssue, 0), 0),
      waitDays: list[0].submittedAt ? daysSince(list[0].submittedAt) : 0,
    }));
  }, [queue]);
  const [closed, setClosed] = useState<Set<string>>(new Set());

  if (queue.length === 0) {
    return <EmptyLine text="Không có yêu cầu nào đã chốt mà chưa cấp." />;
  }
  return (
    <div>
      {/* Bỏ dòng chú thích nhỏ đầu tab cho đỡ rối (Thy 05/11/2026) — cách cấp theo đợt có ở Hướng dẫn. */}
      <ul className="max-h-80 divide-y divide-border overflow-y-auto">
        {groups.map((g) => {
          const expanded = !closed.has(g.place);
          const allOn = g.pickable.length > 0 && g.pickable.every((id) => picked.has(id));
          return (
            <li key={g.place}>
              <div className="flex items-center gap-3 py-2 pl-5 pr-5 hover:bg-app/60">
                <input
                  type="checkbox"
                  checked={allOn}
                  disabled={g.pickable.length === 0}
                  onChange={() => onPick(g.pickable, !allOn)}
                  aria-label={`Chọn cả ${g.place} để cấp theo đợt`}
                  title="Chọn cả đơn vị để cấp một đợt"
                />
                <button
                  type="button"
                  onClick={() => setClosed((prev) => {
                    const next = new Set(prev);
                    if (next.has(g.place)) next.delete(g.place);
                    else next.add(g.place);
                    return next;
                  })}
                  aria-expanded={expanded}
                  className="flex min-w-0 flex-1 flex-wrap items-center gap-x-4 gap-y-1 text-left text-sm"
                >
                  <ChevronRight size={14} className={cn("shrink-0 text-muted transition-transform", expanded && "rotate-90")} />
                  <span className="min-w-[200px] flex-1 truncate font-medium text-main" title={g.place}>{g.place}</span>
                  {/* "1 yêu cầu · còn 6 món" khó hiểu (HC 02/11/2026) ⇒ nói thẳng việc: chờ gửi bao nhiêu món. */}
                  <span className="text-xs text-muted">
                    Chờ gửi <strong className="font-semibold text-main">{g.qty}</strong> món{g.list.length > 1 ? ` · ${g.list.length} yêu cầu` : ""}
                  </span>
                  <span className={cn("flex items-center gap-1 text-[11px]", g.waitDays > OVERDUE_DAYS ? "font-medium text-amber-700" : "text-muted")}>
                    <Clock size={11} /> chờ lâu nhất {g.waitDays === 0 ? "hôm nay" : `${g.waitDays} ngày`}
                  </span>
                </button>
              </div>
              {expanded && (
                <ul className="divide-y divide-border/60 bg-app/30">
                  {g.list.map((q) => {
                    const names = [...new Set(q.lines.map((l) => l.employeeName))];
                    // Từng món còn phải gửi — HC biết lấy gì trong kho mà không phải mở yêu cầu.
                    const byItem = new Map<string, { qty: number; order: number }>();
                    for (const l of q.lines) {
                      const cur = byItem.get(l.itemName) ?? { qty: 0, order: l.itemOrder };
                      cur.qty += l.toIssue;
                      byItem.set(l.itemName, cur);
                    }
                    const items = [...byItem].sort((a, b) => a[1].order - b[1].order).map(([n, v]) => itemQty(n, v.qty)).join(" · ");
                    const days = q.submittedAt ? daysSince(q.submittedAt) : 0;
                    return (
                      <li key={q.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2 pl-11 pr-5 text-sm">
                        <input
                          type="checkbox"
                          checked={picked.has(q.id)}
                          disabled={q.hasPendingExtra}
                          onChange={() => onPick([q.id], !picked.has(q.id))}
                          title={q.hasPendingExtra ? "Có cấp phát sinh — mở yêu cầu để duyệt riêng" : "Chọn để cấp theo đợt"}
                          aria-label={`Chọn ${q.code} để cấp theo đợt`}
                        />
                        <Link href={`/uniform/requests/${q.id}`} className="w-[130px] font-medium text-turquoise-dark hover:underline">{q.code}</Link>
                        <span className="min-w-[160px] flex-1 truncate text-main">{q.secretaryName ?? "—"}</span>
                        <span className="max-w-[420px] truncate text-xs text-muted" title={`${names.join(", ")} — ${items}`}>
                          <span className="text-main">{names.slice(0, 2).join(", ")}</span>
                          {names.length > 2 && ` +${names.length - 2}`} · {items}
                          {q.status === "PARTIALLY_ISSUED" && " (đã gửi một phần)"}
                        </span>
                        {days > OVERDUE_DAYS && (
                          <span className="flex items-center gap-1 text-[11px] font-medium text-amber-700">
                            <Clock size={11} /> chờ {days} ngày
                          </span>
                        )}
                        <Link href={`/uniform/requests/${q.id}`} className="rounded-lg bg-turquoise px-3 py-1 text-xs font-semibold text-navy hover:brightness-95">
                          Cấp
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/**
 * Tab "Cấp bổ sung" (HC 02/11/2026): yêu cầu HC đã chốt bớt (kho hết size…) mà người đó còn được nhận, chưa có
 * yêu cầu cấp nốt. Trước chỉ là nhãn "Còn N cấp sau" lẫn trong bảng — bị đẩy xuống trang sau là quên.
 * Gom theo đơn vị; [Tạo yêu cầu] mở trang tạo yêu cầu chọn sẵn đúng người, điền sẵn phần còn được nhận.
 * Tạo xong (hoặc người đó đã được cấp đủ) ⇒ tự rời danh sách.
 */
export function FollowUpTab({ followUps }: { followUps: PendingFollowUp[] }) {
  const groups = useMemo(() => {
    const byPlace = new Map<string, PendingFollowUp[]>();
    for (const f of followUps) byPlace.set(f.place, [...(byPlace.get(f.place) ?? []), f]);
    return [...byPlace.entries()].sort((a, b) => a[0].localeCompare(b[0], "vi"));
  }, [followUps]);
  if (followUps.length === 0) return <EmptyLine text="Không còn ai chờ cấp bổ sung phần P.HC đã chốt bớt." />;
  return (
    <div>
      <ul className="max-h-80 divide-y divide-border overflow-y-auto">
        {groups.map(([place, list]) => (
          <li key={place}>
            <p className="bg-app/50 px-5 py-1.5 text-xs font-semibold text-main">{place}</p>
            <ul className="divide-y divide-border/60">
              {list.map((f) => {
                const days = f.since ? daysSince(f.since) : 0;
                const names = f.employees.map((e) => e.name);
                return (
                  <li key={f.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-2 text-sm">
                    <Link href={`/uniform/requests/${f.id}`} className="w-[130px] font-medium text-turquoise-dark hover:underline">{f.code}</Link>
                    <span className="min-w-[200px] flex-1">
                      <span className="font-medium text-main">{names.slice(0, 2).join(", ")}{names.length > 2 ? ` +${names.length - 2}` : ""}</span>
                      <span className="block text-xs text-muted">
                        Còn cấp {f.quantity} món{f.items.length ? ` — P.HC bớt: ${f.items.map((i) => itemQty(i.name, i.qty)).join(" · ")}` : ""}
                      </span>
                    </span>
                    <span className="text-xs text-muted">{f.secretaryName ?? "—"}</span>
                    {days > 0 && (
                      <span className={cn("flex items-center gap-1 text-[11px]", days > 14 ? "font-medium text-amber-700" : "text-muted")}>
                        <Clock size={11} /> {days} ngày
                      </span>
                    )}
                    <Link
                      href={`/uniform/new?employee=${encodeURIComponent(f.employees.map((e) => e.key).join(","))}`}
                      className="inline-flex items-center gap-1 rounded-lg bg-turquoise px-3 py-1 text-xs font-semibold text-navy hover:brightness-95"
                    >
                      <Plus size={13} /> Tạo yêu cầu
                    </Link>
                  </li>
                );
              })}
            </ul>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Tab "Đổi size" (Thy 06/10/2026): CẢ DÒNG bấm được — mở yêu cầu, cuộn thẳng tới khung
 * "Chờ đổi size" (nhập OM, xem tồn size mới, xử lý).
 */
export function ExchangeTab({ exchanges }: { exchanges: PendingSizeExchange[] }) {
  if (exchanges.length === 0) return <EmptyLine text="Không có yêu cầu đổi size nào." />;
  return (
    <div>
      <p className="border-b border-border px-5 py-2 text-xs text-muted">Thư ký báo mặc thử không vừa — nhận lại áo cũ rồi gửi size mới.</p>
      <ul className="max-h-80 divide-y divide-border overflow-y-auto">
        {exchanges.map((x) => {
          const days = daysSince(x.requestedAt);
          return (
            <li key={x.id}>
              <Link
                href={`/uniform/requests/${x.requestId}#doi-size`}
                className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-2.5 text-sm hover:bg-amber-50/70"
              >
                <span className="w-[130px] font-medium text-turquoise-dark">{x.requestCode}</span>
                <span className="min-w-[220px] flex-1">
                  <span className="font-medium text-main">{x.employeeName}</span>
                  <span className="text-muted"> — {itemQty(x.itemName, x.quantity)} </span>
                  <span className="whitespace-nowrap rounded-md bg-white px-1.5 py-0.5 text-xs font-semibold text-main ring-1 ring-amber-200">
                    {x.fromSize ?? "—"} → {x.toSize ?? "—"}
                  </span>
                  <span className="block truncate text-xs text-amber-800" title={x.reason}>Lý do: {x.reason}</span>
                  {x.returnOmCode && (
                    <span className="block text-xs text-muted">
                      Áo cũ gửi về {x.returnShipDate ? x.returnShipDate.slice(0, 10).split("-").reverse().join("/") : "—"} · OM {x.returnOmCode}
                    </span>
                  )}
                </span>
                <span className="text-xs text-muted">
                  {x.secretaryName ?? "Thư ký"} · {days === 0 ? "báo hôm nay" : `chờ ${days} ngày`}
                </span>
                <span className="rounded-lg bg-amber-500 px-3 py-1 text-xs font-semibold text-white">Đổi size →</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function EmptyLine({ text }: { text: string }) {
  return (
    <p className="flex items-center gap-2 px-5 py-3 text-sm text-emerald-800">
      <CheckCircle2 size={16} /> {text}
    </p>
  );
}
