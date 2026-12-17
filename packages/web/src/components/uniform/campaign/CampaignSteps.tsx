"use client";
/**
 * Thanh các bước của chiến dịch cho HC (bản thiết kế "flow" — Thy 04/11/2026: mở một màn không biết quay về
 * từng màn thế nào). Bước nào đã mở được thì bấm để chuyển; bước chưa tới thì mờ, rê chuột xem khi nào mở.
 * ✓ = đã qua theo trạng thái chiến dịch · vòng đậm = màn đang mở.
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check } from "lucide-react";
import { cn } from "@/lib/utils";

export type StepKey = "list" | "edit" | "track" | "unit" | "summary" | "shipping" | "stock";

const STEPS: { key: StepKey; label: string }[] = [
  { key: "list", label: "Danh sách kế hoạch" },
  { key: "edit", label: "Tạo kế hoạch" },
  { key: "track", label: "Theo dõi đăng ký" },
  { key: "unit", label: "Chốt danh sách đơn vị" },
  { key: "summary", label: "Tổng hợp & xuất Excel" },
  { key: "shipping", label: "Nhận hàng & phân bổ" },
  { key: "stock", label: "Tồn kế hoạch" },
];

/** Bước "đang ở" theo trạng thái chiến dịch — các bước trước đó là đã qua. */
const STATUS_STEP: Record<string, number> = { DRAFT: 1, OPEN: 2, CLOSED: 4, ORDERED: 5 };

export function CampaignSteps({ campaign, current, unitHref, guard }: {
  campaign: { id: string; status: string; received?: boolean } | null;
  current: StepKey;
  /** Màn chốt danh sách của một đơn vị đang mở (để bước 4 trỏ đúng đơn vị). */
  unitHref?: string;
  /** Hỏi trước khi rời màn (form còn thay đổi chưa lưu) — trả false để ở lại. */
  guard?: () => Promise<boolean>;
}) {
  const router = useRouter();
  const st = campaign?.status ?? "DRAFT";
  const base = campaign ? `/uniform/campaigns/${campaign.id}` : null;
  const reached = STATUS_STEP[st] ?? 1;
  const link: Record<StepKey, { href: string | null; why?: string }> = {
    list: { href: "/uniform/campaigns" },
    edit: !campaign ? { href: "/uniform/campaigns/new" } : st === "DRAFT" || st === "OPEN" ? { href: `${base}/edit` } : { href: null, why: "Đã khoá sổ — không sửa kế hoạch được" },
    track: base && st !== "DRAFT" ? { href: base } : { href: null, why: "Mở khi bấm Mở đăng ký" },
    unit: unitHref ? { href: unitHref } : base && st !== "DRAFT" ? { href: null, why: "Mỗi đơn vị chốt riêng: chọn đơn vị ở Theo dõi đăng ký (nút Xem & chốt)" } : { href: null, why: "Mở khi đơn vị gửi danh sách" },
    summary: base && (st === "CLOSED" || st === "ORDERED") ? { href: `${base}/summary` } : { href: null, why: "Mở khi khoá sổ" },
    shipping: base && st === "ORDERED" ? { href: `${base}/shipping` } : { href: null, why: "Mở khi đã gửi đơn cho NCC" },
    stock: base && st === "ORDERED" && campaign?.received !== false ? { href: `${base}/stock` } : { href: null, why: st === "ORDERED" ? "Mở khi đã nhập số thực nhận từ NCC" : "Mở khi đã gửi đơn cho NCC" },
  };
  const hereIdx = STEPS.findIndex((s) => s.key === current);
  const go = (href: string) => (guard ? async (e: React.MouseEvent) => { e.preventDefault(); if (await guard()) router.push(href); } : undefined);
  return (
    <nav aria-label="Các bước kế hoạch" className="rounded-xl border border-border bg-surface px-3 py-2.5 md:overflow-x-auto md:py-2">
      {/* Điện thoại (Thy 05/11/2026): không kéo ngang 7 bước — vạch tiến trình, bước đang ở, các màn mở được. */}
      <div className="md:hidden">
        <div className="flex gap-1" aria-hidden>
          {STEPS.map((s, i) => <span key={s.key} className={cn("h-1.5 flex-1 rounded-full", i === hereIdx ? "bg-navy dark:bg-white" : i < reached ? "bg-turquoise" : "bg-border")} />)}
        </div>
        <p className="mt-2 text-sm font-semibold text-main">Bước {hereIdx + 1}/{STEPS.length}: {STEPS[hereIdx]?.label}</p>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {STEPS.map((s, i) => {
            const l = link[s.key];
            if (s.key === current || !l.href) return null;
            return (
              <Link key={s.key} href={l.href} onClick={go(l.href)} className="inline-flex items-center gap-1 rounded-md border border-border px-2 py-1 text-xs text-main active:bg-app">
                <span className="tabular-nums text-muted">{i + 1}</span>{s.label}
              </Link>
            );
          })}
        </div>
      </div>
      <ol className="hidden w-full min-w-max items-center md:flex lg:min-w-0">
        {STEPS.map((s, i) => {
          const here = s.key === current;
          const done = i < reached && !here;
          const l = link[s.key];
          const dot = (
            <span className={cn(
              "grid h-6 w-6 shrink-0 place-items-center rounded-full border text-[11px] font-semibold",
              here ? "border-navy bg-navy text-white dark:border-white dark:bg-white dark:text-navy"
                : done ? "border-turquoise bg-turquoise text-navy" : "border-border text-muted",
            )}>{done ? <Check size={13} strokeWidth={3} /> : i + 1}</span>
          );
          const body = <>{dot}<span className={cn("whitespace-nowrap text-[13px] 2xl:text-sm", here ? "font-semibold text-main" : l.href ? "text-main" : "text-muted")}>{s.label}</span></>;
          return (
            <li key={s.key} className={cn("flex items-center", i > 0 && "flex-1")}>
              {i > 0 && <span className={cn("mx-1 h-px min-w-2 flex-1 2xl:mx-1.5", i <= reached ? "bg-turquoise" : "bg-border")} aria-hidden />}
              {here || !l.href
                ? <span className={cn("flex items-center gap-1.5 rounded-md px-1 py-1 2xl:gap-2 2xl:px-1.5", !here && "cursor-not-allowed opacity-70")} title={here ? undefined : l.why} aria-current={here ? "step" : undefined}>{body}</span>
                : <Link href={l.href} className="flex items-center gap-1.5 rounded-md px-1 py-1 hover:bg-app 2xl:gap-2 2xl:px-1.5"
                    onClick={guard ? async (e) => { e.preventDefault(); const href = l.href!; if (await guard()) router.push(href); } : undefined}>{body}</Link>}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

const vn = (d?: string | null) => (d ? new Date(d).toLocaleDateString("vi-VN") : "");

/**
 * Tiến trình của MỘT đơn vị (màn đăng ký/nhận hàng) — cùng kiểu với thanh bước của HC (Thy 05/11).
 * Mỗi bước ghi rõ AI làm: Thư ký gửi danh sách → HC chốt → Đang vận chuyển (HC đặt NCC, gửi về đơn vị) → Thư ký xác nhận nhận hàng.
 */
export function UnitSteps({ unit, campaign }: {
  unit: { status: string; sentAt: string | null; approvedAt: string | null; effectiveDeadline: string; proxyById?: string | null; shipStatus?: string | null; shippedAt?: string | null; receivedAt?: string | null };
  campaign: { status: string; orderedAt?: string | null };
}) {
  const proxy = !!unit.proxyById;
  const sent = unit.status === "SENT" || unit.status === "APPROVED";
  const approved = unit.status === "APPROVED";
  const ship = unit.shipStatus ?? null;
  const steps = [
    { label: proxy ? "Nhập danh sách size" : "Gửi danh sách size", who: proxy ? "P.HC nhập thay" : "Thư ký",
      sub: sent ? (unit.sentAt ? `Đã gửi ${vn(unit.sentAt)}` : "Đã gửi") : unit.status === "LATE" ? "Quá hạn, không gửi" : `Hạn ${vn(unit.effectiveDeadline)}`, done: sent },
    { label: "Chốt danh sách", who: "P.HC", sub: approved ? `Đã chốt${unit.approvedAt ? ` ${vn(unit.approvedAt)}` : ""}` : sent ? "Chờ P.HC chốt" : "", done: approved },
    { label: "Đang vận chuyển", who: "P.HC đặt NCC, gửi về đơn vị",
      sub: ship ? `P.HC đã gửi ${vn(unit.shippedAt)}` : campaign.status === "ORDERED" ? `P.HC đã đặt NCC${campaign.orderedAt ? ` ${vn(campaign.orderedAt)}` : ""}` : approved ? "Chờ P.HC khoá sổ, đặt NCC" : "", done: !!ship },
    { label: "Nhận hàng", who: "Thư ký xác nhận",
      // Đã nhận rồi mới báo vấn đề (luồng 05/11) vẫn tính là xong bước Nhận hàng.
      sub: unit.receivedAt ? `Đã nhận ${vn(unit.receivedAt)}${ship === "ISSUE" ? " · đang báo vấn đề" : ""}` : ship === "ISSUE" ? "Đã báo vấn đề, chưa xác nhận" : ship === "SENT" ? "Chờ xác nhận" : "", done: !!unit.receivedAt },
  ];
  const cur = steps.findIndex((s) => !s.done);
  const focus = steps[cur === -1 ? steps.length - 1 : cur];
  return (
    <nav aria-label="Tiến trình đơn vị" className="rounded-xl border border-border bg-surface px-3 py-2.5 sm:overflow-x-auto">
      {/* Điện thoại (Thy 05/11/2026): 4 vạch tiến trình + bước đang ở, thay cho thanh ngang bị cắt. */}
      <div className="sm:hidden">
        <div className="flex gap-1" aria-hidden>
          {steps.map((s, i) => <span key={s.label} className={cn("h-1.5 flex-1 rounded-full", s.done ? "bg-turquoise" : i === cur ? "bg-navy dark:bg-white" : "bg-border")} />)}
        </div>
        <p className="mt-2 flex items-center gap-2 text-sm">
          <span className={cn("grid h-6 w-6 shrink-0 place-items-center rounded-full border text-[11px] font-semibold", cur === -1 ? "border-turquoise bg-turquoise text-navy" : "border-navy bg-navy text-white dark:border-white dark:bg-white dark:text-navy")}>
            {cur === -1 ? <Check size={13} strokeWidth={3} /> : cur + 1}
          </span>
          <span className="leading-tight">
            <span className="block font-semibold text-main">Bước {cur === -1 ? steps.length : cur + 1}/{steps.length}: {focus.label}</span>
            <span className="block text-xs text-muted"><b className="font-medium">{focus.who}</b>{focus.sub ? ` · ${focus.sub}` : ""}</span>
          </span>
        </p>
      </div>
      <ol className="hidden w-full min-w-max items-center sm:flex lg:min-w-0">
        {steps.map((s, i) => {
          const here = i === cur;
          return (
            <li key={s.label} className={cn("flex items-center", i > 0 && "flex-1")}>
              {i > 0 && <span className={cn("mx-2 h-px min-w-4 flex-1", steps[i - 1].done ? "bg-turquoise" : "bg-border")} aria-hidden />}
              <span className="flex items-center gap-2 px-1" aria-current={here ? "step" : undefined}>
                <span className={cn(
                  "grid h-6 w-6 shrink-0 place-items-center rounded-full border text-[11px] font-semibold",
                  here ? "border-navy bg-navy text-white dark:border-white dark:bg-white dark:text-navy"
                    : s.done ? "border-turquoise bg-turquoise text-navy" : "border-border text-muted",
                )}>{s.done ? <Check size={13} strokeWidth={3} /> : i + 1}</span>
                <span className="leading-tight">
                  <span className={cn("block whitespace-nowrap text-sm", here ? "font-semibold text-main" : s.done ? "text-main" : "text-muted")}>{s.label}</span>
                  <span className="block whitespace-nowrap text-[11px] text-muted"><b className="font-medium">{s.who}</b>{s.sub ? ` · ${s.sub}` : ""}</span>
                </span>
              </span>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
