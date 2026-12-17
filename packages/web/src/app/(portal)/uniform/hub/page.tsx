"use client";
/**
 * Trang "Đồng phục" dạng thẻ (demo 16/11, triển khai 17/11/2026): mục "Đồng phục" duy nhất trong nhóm Dịch vụ của
 * thanh bên mở trang này; bấm thẻ ⇒ mở trang tương ứng.
 * Thẻ nào hiện theo đúng quyền như thanh bên hiện nay (Sidebar.tsx · uniformAllowed).
 */
import Link from "next/link";
import { ArrowRight, BookOpen, Boxes, Megaphone, PackagePlus, ScrollText, Settings2, Shirt, type LucideIcon } from "lucide-react";
import { TopBar } from "@/components/layout/TopBar";
import { Spinner } from "@/components/ui/Spinner";
import { useUniformMe } from "@/hooks/useUniform";
import { useUniformSettingsAccess } from "@/components/uniform/SettingsTabs";
import { HubTodo } from "@/components/uniform/HubTodo";

import useSWR from "swr";
import { fetcher } from "@/lib/fetcher";

/** disabled = thẻ xám, không bấm được (vd chưa có kế hoạch nào mở cho thư ký — 18/11/2026). */
type Card = { href: string; icon: LucideIcon; title: string; desc: string; tone: string; disabled?: boolean; badge?: string };

export default function UniformHubPage() {
  const { me, isLoading } = useUniformMe();
  const { manage } = useUniformSettingsAccess();
  const hc = !!me?.isHc || !!me?.isHcHead;
  // Tuyển dụng không có hướng dẫn sử dụng (Thy 19/11/2026).
  const noGuide = !!me?.isRecruiter && !me?.isSecretary && !hc && !manage;
  const reports = !!me?.canViewReports;
  // Thư ký: thẻ Kế hoạch chỉ sáng khi P.HC đã mở kế hoạch có đơn vị mình (đang đăng ký hoặc chờ nhận hàng).
  const { data: active } = useSWR<{ data: { count: number } }>(me && !hc ? "/api/uniform/campaigns/active-count" : null, fetcher);
  const campaignCount = active?.data.count ?? 0;
  const campaignOff = !hc && campaignCount === 0;

  const main: Card[] = [
    hc
      ? { href: "/uniform", icon: Shirt, title: "Yêu cầu đồng phục onboard", desc: "Duyệt, chuẩn bị hàng và gửi về đơn vị các yêu cầu cấp đồng phục.", tone: "bg-sky-50 text-sky-700 dark:bg-sky-900/30 dark:text-sky-200" }
      : { href: "/uniform", icon: Shirt, title: "Yêu cầu đồng phục onboard", desc: "Tạo yêu cầu cấp đồng phục cho nhân viên mới, theo dõi và xác nhận đã nhận hàng.", tone: "bg-sky-50 text-sky-700 dark:bg-sky-900/30 dark:text-sky-200" },
    {
      href: "/uniform/campaigns", icon: Megaphone, title: "Kế hoạch đồng phục khác",
      desc: hc
        ? "Mở đợt đăng ký size, chốt danh sách, đặt hàng NCC và phân bổ về đơn vị."
        : campaignOff
          ? "Chưa có kế hoạch nào đang mở cho đơn vị của bạn. P.HC mở đăng ký thì thẻ này sáng lên."
          : "Đăng ký size cho nhân viên đơn vị trong các đợt cấp áo.",
      tone: "bg-violet-50 text-violet-700 dark:bg-violet-900/30 dark:text-violet-200",
      disabled: campaignOff,
      badge: !hc && campaignCount > 0 ? `${campaignCount} đang mở` : undefined,
    },
    ...(reports ? [
      { href: "/uniform/stock", icon: Boxes, title: "Kho & báo cáo", desc: "Tồn kho, nhập – xuất và báo cáo cấp phát theo đơn vị, theo kỳ.", tone: "bg-emerald-50 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-200" },
      { href: "/uniform/extra", icon: PackagePlus, title: "Cấp phát sinh", desc: "Cấp ngoài định mức: đổi size, hư hỏng, bổ sung theo đề nghị.", tone: "bg-amber-50 text-amber-700 dark:bg-amber-900/30 dark:text-amber-200" },
    ] : []),
  ];
  const more: Card[] = manage
    ? [
      { href: "/uniform/settings", icon: Settings2, title: "Thiết lập đồng phục", desc: "Định mức, danh mục vật phẩm, phân quyền thư ký, chính sách và nhật ký thay đổi.", tone: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200" },
      { href: "/uniform/guide", icon: BookOpen, title: "Hướng dẫn sử dụng", desc: "Các bước làm việc trên app, theo từng vai trò.", tone: "bg-teal-50 text-teal-700 dark:bg-teal-900/30 dark:text-teal-200" },
    ]
    : [
      ...(noGuide ? [] : [{ href: "/uniform/guide", icon: BookOpen, title: "Hướng dẫn sử dụng", desc: "Các bước làm việc trên app, theo từng vai trò.", tone: "bg-teal-50 text-teal-700 dark:bg-teal-900/30 dark:text-teal-200" }]),
      { href: "/uniform/regulations", icon: ScrollText, title: "Chính sách & quy định", desc: "Chính sách cấp phát, định mức và bảng thông số size.", tone: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200" },
    ];

  return (
    <>
      <TopBar title="Đồng phục" />
      <div className="mx-auto max-w-5xl space-y-6 p-6 max-md:space-y-4 max-md:p-3">
        {isLoading ? (
          <div className="flex justify-center py-16"><Spinner /></div>
        ) : (
          <>
            {/* Lời chào + Việc cần làm hôm nay (Thy 18/11/2026 — trang chỉ có thẻ thì trống trải). */}
            <HubTodo />
            <CardGrid cards={main} big />
            <section className="space-y-2">
              <h2 className="text-xs font-semibold uppercase tracking-wide text-muted">{manage ? "Tra cứu & thiết lập" : "Tra cứu"}</h2>
              <CardGrid cards={more} />
            </section>
          </>
        )}
      </div>
    </>
  );
}

function CardGrid({ cards, big = false }: { cards: Card[]; big?: boolean }) {
  return (
    <div className={big ? "grid gap-4 sm:grid-cols-2 max-md:gap-3" : "grid gap-3 sm:grid-cols-2"}>
      {cards.map((c) => {
        const Icon = c.icon;
        if (c.disabled) {
          return (
            <div
              key={c.href}
              aria-disabled="true"
              title={c.desc}
              className="flex cursor-not-allowed items-start gap-4 rounded-xl border border-dashed border-border bg-app/60 p-5 opacity-60 grayscale max-md:gap-3 max-md:p-4"
            >
              <span className={`flex shrink-0 items-center justify-center rounded-xl ${big ? "h-12 w-12" : "h-10 w-10"} bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400`}>
                <Icon size={big ? 24 : 20} />
              </span>
              <span className="min-w-0 flex-1">
                <span className={`block font-semibold text-main ${big ? "text-base" : "text-sm"}`}>{c.title}</span>
                <span className="mt-0.5 block text-sm text-muted">{c.desc}</span>
              </span>
            </div>
          );
        }
        return (
          <Link
            key={c.href}
            href={c.href}
            className="group flex items-start gap-4 rounded-xl border border-border bg-surface p-5 shadow-sm transition hover:-translate-y-0.5 hover:border-turquoise/60 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-turquoise/50 max-md:gap-3 max-md:p-4"
          >
            <span className={`flex shrink-0 items-center justify-center rounded-xl ${big ? "h-12 w-12" : "h-10 w-10"} ${c.tone}`}>
              <Icon size={big ? 24 : 20} />
            </span>
            <span className="min-w-0 flex-1">
              <span className={`flex flex-wrap items-center gap-2 font-semibold text-main ${big ? "text-base" : "text-sm"}`}>
                {c.title}
                {c.badge && <span className="rounded-badge bg-violet-100 px-2 py-0.5 text-[11px] font-semibold text-violet-800 ring-1 ring-violet-200">{c.badge}</span>}
              </span>
              <span className="mt-0.5 block text-sm text-muted">{c.desc}</span>
            </span>
            <ArrowRight size={18} className="mt-1 shrink-0 text-muted transition group-hover:translate-x-0.5 group-hover:text-turquoise-dark" />
          </Link>
        );
      })}
    </div>
  );
}
