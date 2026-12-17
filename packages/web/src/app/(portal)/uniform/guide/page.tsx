"use client";
/**
 * HƯỚNG DẪN SỬ DỤNG — /uniform/guide (Thy 28/10/2026).
 *
 * Mỗi vai trò một phần: Thư ký · Tuyển dụng · Hành chính. Người xem mở ra là thấy đúng phần
 * của mình; HC và Trưởng phòng HC chọn được cả ba để hỗ trợ người khác.
 * Lối vào: HC (và ai thấy Thiết lập) — tab cuối của Thiết lập đồng phục, vì menu HC đã nhiều mục;
 * thư ký / tuyển dụng — mục "Hướng dẫn sử dụng" riêng ở menu trái.
 * Nội dung chữ nằm ở components/uniform/guide-content.ts.
 * 29/10/2026: bước có hình minh hoạ; khung hướng dẫn từng bước mở cạnh màn hình (guide/GuideDock.tsx).
 * 18/11/2026 (HC): một nút "Xem chi tiết thực tế" ở đầu trang (thay nút "Làm theo từng bước" ở từng mục) —
 * mở từ bước 1 và đi liền cả luồng chính; ảnh chụp thật P.HC cắt (GuideImage).
 * 19/11/2026 (Thy): tách 2 phần — Đồng phục onboard / pass thử việc · Kế hoạch đồng phục khác (?phan=ke-hoach);
 * bước nhỏ đánh "số mục.số bước" (1.1, 1.2).
 */
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowUp,
  AlertTriangle, ArrowLeftRight, ArrowRight, BellOff, Boxes, CalendarDays, Check, ChevronDown, Clock, FileText, Inbox,
  Lightbulb, Mail, Map as MapIcon, Package, PlayCircle, Plus, RefreshCw, Search, Settings, Shirt, Truck, Undo2, Users, X,
  type LucideIcon,
} from "lucide-react";
import { TopBar } from "@/components/layout/TopBar";
import { Button } from "@/components/ui/Button";
import { SettingsTabs, useUniformSettingsAccess } from "@/components/uniform/SettingsTabs";
import { GUIDE_PARTS, type GuideBlock, type GuideIcon, type GuidePart, type GuideSection, type RoleGuide } from "@/components/uniform/guide-content";
import { useGuideDock } from "@/components/uniform/guide/GuideDock";
import { GuideImage } from "@/components/uniform/guide/GuideImage";
import { GuideShot } from "@/components/uniform/guide/GuideShots";
import { Rich } from "@/components/uniform/guide/Rich";
import { flowTopics, sectionsOf, useVisibleGuides } from "@/components/uniform/guide/useVisibleGuides";
import { cn } from "@/lib/utils";

export default function UniformGuidePage() {
  const { manage } = useUniformSettingsAccess();
  const guides = useVisibleGuides();
  const [picked, setPicked] = useState<RoleGuide["key"] | null>(null);
  const guide = guides.find((g) => g.key === picked) ?? guides[0];
  // Phần đang xem — mở thẳng phần Kế hoạch bằng ?phan=ke-hoach (nút "Xem toàn bộ hướng dẫn" ở trang kế hoạch).
  const [partPicked, setPart] = useState<GuidePart>("onboard");
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("phan") === "ke-hoach") setPart("campaign");
  }, []);
  const parts = GUIDE_PARTS.filter((p) => p.key === "onboard" || !!guide?.campaign);
  const part: GuidePart = parts.some((p) => p.key === partPicked) ? partPicked : "onboard";
  const sections = guide ? sectionsOf(guide, part) : [];

  // Tuyển dụng không có hướng dẫn (Thy 19/11/2026).
  if (!guide) {
    return (
      <>
        <TopBar title="Hướng dẫn sử dụng" />
        <p className="p-6 text-sm text-muted">Chưa có hướng dẫn cho vai trò của bạn.</p>
      </>
    );
  }

  return (
    <>
      {manage ? (
        <>
          <TopBar title="Thiết lập đồng phục" />
          <SettingsTabs />
        </>
      ) : (
        <TopBar title="Hướng dẫn sử dụng" />
      )}
      <div className="px-4 py-6 sm:px-6">
        <div className="mx-auto flex max-w-6xl gap-10">
          <Toc key={`${guide.key}-${part}`} sections={sections} />
          <article className="min-w-0 max-w-3xl flex-1 space-y-6">
            {/* Thanh chọn vai trò + phần hướng dẫn DÍNH đầu khung khi cuộn (Thy 21/11/2026). */}
            {(guides.length > 1 || parts.length > 1) && (
            <div className="sticky z-10 -mx-1 space-y-3 bg-app px-1 pt-2" style={{ top: "calc(var(--topbar-h, 0px) + var(--subnav-h, 0px))" }}>
            {guides.length > 1 && (
              <div role="tablist" aria-label="Hướng dẫn theo vai trò" className="inline-flex rounded-lg border border-border bg-app p-0.5 text-sm">
                {guides.map((g) => (
                  <button
                    key={g.key}
                    type="button"
                    role="tab"
                    aria-selected={g.key === guide.key}
                    onClick={() => setPicked(g.key)}
                    className={cn(
                      "rounded-md px-3 py-1.5 font-medium transition-colors",
                      g.key === guide.key ? "bg-surface text-main shadow-sm" : "text-muted hover:text-main",
                    )}
                  >
                    {g.label}
                  </button>
                ))}
              </div>
            )}

            {/* Hai phần hướng dẫn tách riêng (Thy 19/11/2026). */}
            {parts.length > 1 && (
              <div role="tablist" aria-label="Phần hướng dẫn" className="flex flex-wrap gap-x-6 border-b border-border text-sm">
                {parts.map((p) => (
                  <button
                    key={p.key}
                    type="button"
                    role="tab"
                    aria-selected={p.key === part}
                    onClick={() => setPart(p.key)}
                    className={cn(
                      "-mb-px border-b-2 py-2 font-medium transition-colors",
                      p.key === part ? "border-turquoise text-main" : "border-transparent text-muted hover:text-main",
                    )}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            )}
            </div>
            )}

            <Intro guide={guide} part={part} />
            {sections.map((s, i) => (
              <section
                key={`${guide.key}-${s.id}`}
                id={s.id}
                className="scroll-mt-20 rounded-xl border border-border bg-surface p-5 shadow-sm sm:p-6"
              >
                <h3 className="mb-3 flex items-baseline gap-2.5 text-base font-semibold text-main">
                  <span className="text-sm font-semibold tabular-nums text-muted">{i + 1}.</span>
                  {s.title}
                </h3>
                <div className="space-y-3 text-sm leading-relaxed text-main">
                  {s.blocks.map((b, j) => <Block key={j} block={b} no={i + 1} start={stepsBefore(s, j)} />)}
                </div>
              </section>
            ))}
            <Faq faq={part === "campaign" ? guide.campaign?.faq ?? [] : guide.faq} />
            <p className="pb-4 text-center text-xs text-muted">Cần hỗ trợ thêm: liên hệ Hành chính hoặc IT.</p>
            <BackToTop />
          </article>
        </div>
      </div>
    </>
  );
}

/** Số bước đã có ở các khối "steps" trước khối j — đánh số liền trong một mục. */
function stepsBefore(s: GuideSection, j: number) {
  return s.blocks.slice(0, j).reduce((n, b) => n + (b.kind === "steps" ? b.items.length : 0), 0);
}

function Intro({ guide, part }: { guide: RoleGuide; part: GuidePart }) {
  const head = part === "campaign" && guide.campaign
    ? guide.campaign
    : { title: guide.title, summary: guide.summary, flow: guide.flow };
  return (
    <header className="rounded-xl border border-border bg-surface p-5 shadow-sm sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold uppercase tracking-wide text-turquoise-dark">Dành cho {guide.label}</p>
          <h2 className="mt-1 text-lg font-semibold text-main">{head.title ?? head.summary}</h2>
          {head.title && <p className="mt-1 text-sm text-muted">{head.summary}</p>}
        </div>
        <TryButton guide={guide} part={part} />
      </div>
      <ol className={cn("mt-5 grid gap-3 sm:grid-cols-2", head.flow.length === 5 ? "lg:grid-cols-5" : "lg:grid-cols-4")}>
        {head.flow.map((f, i) => (
          <li key={f.title} className="flex gap-3 rounded-lg bg-app px-3 py-3">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-navy text-xs font-semibold text-white dark:bg-turquoise dark:text-navy">
              {i + 1}
            </span>
            <div className="min-w-0">
              <p className="text-sm font-medium text-main">{f.title}</p>
              <p className="mt-0.5 text-xs text-muted">{f.sub}</p>
            </div>
          </li>
        ))}
      </ol>
    </header>
  );
}

/** Mục lục bên trái (màn rộng) — tô mục đang đọc. */
function Toc({ sections }: { sections: GuideSection[] }) {
  const [active, setActive] = useState<string | null>(null);
  useEffect(() => {
    setActive(null);
    const els = sections.map((s) => document.getElementById(s.id)).filter((e): e is HTMLElement => !!e);
    const io = new IntersectionObserver(
      (entries) => {
        const top = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
        if (top) setActive(top.target.id);
      },
      { rootMargin: "0px 0px -65% 0px" },
    );
    els.forEach((e) => io.observe(e));
    return () => io.disconnect();
  }, [sections]);

  const items = [...sections.map((s) => ({ id: s.id, title: s.title })), { id: "hoi-dap", title: "Câu hỏi thường gặp" }];
  return (
    <aside className="hidden w-52 shrink-0 lg:block">
      <nav aria-label="Mục lục" className="sticky" style={{ top: "calc(var(--topbar-h, 0px) + var(--subnav-h, 0px) + 1.5rem)" }}>
        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">Mục lục</p>
        <ul className="space-y-0.5 border-l border-border text-sm">
          {items.map((it) => (
            <li key={it.id}>
              <a
                href={`#${it.id}`}
                onClick={(e) => {
                  e.preventDefault();
                  document.getElementById(it.id)?.scrollIntoView({ behavior: "smooth", block: "start" });
                  setActive(it.id);
                }}
                className={cn(
                  "-ml-px block border-l-2 py-1 pl-3 transition-colors",
                  active === it.id ? "border-turquoise font-medium text-main" : "border-transparent text-muted hover:text-main",
                )}
              >
                {it.title}
              </a>
            </li>
          ))}
        </ul>
      </nav>
    </aside>
  );
}

// Khối thẻ / luồng (20/11/2026 — HC: "show sao sinh động, đừng nhiều chữ").
const ICONS: Record<GuideIcon, LucideIcon> = {
  calendar: CalendarDays, mail: Mail, "bell-off": BellOff, inbox: Inbox, check: Check, truck: Truck, package: Package,
  swap: ArrowLeftRight, undo: Undo2, x: X, plus: Plus, boxes: Boxes, settings: Settings, users: Users, search: Search,
  file: FileText, clock: Clock, alert: AlertTriangle, shirt: Shirt, refresh: RefreshCw, map: MapIcon,
};
const CARD_TONE = {
  teal: "bg-turquoise/15 text-turquoise-dark dark:text-turquoise",
  amber: "bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300",
  red: "bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300",
  violet: "bg-violet-100 text-violet-700 dark:bg-violet-900/40 dark:text-violet-300",
  slate: "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300",
} as const;

/** `no` = số của mục; bước nhỏ hiện "no.k" (1.1, 1.2…); `start` = số bước đã đánh ở các khối trước trong mục. */
function Block({ block, no, start }: { block: GuideBlock; no: number; start: number }) {
  switch (block.kind) {
    case "cards":
      return (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {block.items.map((c, i) => {
            const Icon = ICONS[c.icon];
            return (
              <li key={i} className="flex gap-3 rounded-xl border border-border bg-surface p-3.5">
                <span className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-lg", CARD_TONE[c.tone ?? "teal"])}><Icon size={18} /></span>
                <div className="min-w-0">
                  <p className="font-semibold text-main"><Rich text={c.title} /></p>
                  <p className="mt-0.5 text-[13px] leading-snug text-muted"><Rich text={c.text} /></p>
                </div>
              </li>
            );
          })}
        </ul>
      );
    case "flow":
      return (
        <ol className="flex flex-wrap items-stretch gap-2">
          {block.items.map((f, i) => (
            <li key={i} className="flex items-center gap-2">
              {i > 0 && <ArrowRight size={16} className="shrink-0 text-turquoise" aria-hidden />}
              <span className="rounded-lg border border-turquoise/40 bg-turquoise/10 px-3 py-1.5">
                <span className="block text-sm font-medium text-main"><Rich text={f.title} /></span>
                {f.sub && <span className="block text-xs text-muted">{f.sub}</span>}
              </span>
            </li>
          ))}
        </ol>
      );
    case "p":
      return <p><Rich text={block.text} /></p>;
    case "h":
      return <h4 className="pt-2 font-semibold text-main first:pt-0">{block.text}</h4>;
    case "shot":
      return <GuideShot id={block.id} className="max-w-md" />;
    case "img":
      return <GuideImage img={block} />;
    case "steps":
      return (
        <ol className="space-y-4">
          {block.items.map((it, i) => {
            const step = typeof it === "string" ? { text: it } : it;
            return (
              <li key={i} className="flex gap-3">
                <span className="mt-px flex h-5 min-w-[2rem] shrink-0 items-center justify-center rounded-full bg-turquoise/15 px-1.5 text-[11px] font-semibold tabular-nums text-navy dark:text-turquoise">
                  {no}.{start + i + 1}
                </span>
                <div className="min-w-0 flex-1 space-y-2.5">
                  <p><Rich text={step.text} /></p>
                  {step.img && <GuideImage img={step.img} />}
                  {step.shot && <GuideShot id={step.shot} className="max-w-md" />}
                </div>
              </li>
            );
          })}
        </ol>
      );
    case "list":
      return (
        <ul className="space-y-2">
          {block.items.map((t, i) => (
            <li key={i} className="flex gap-3">
              <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-turquoise" aria-hidden />
              <span><Rich text={t} /></span>
            </li>
          ))}
        </ul>
      );
    case "tip":
    case "warn": {
      const warn = block.kind === "warn";
      const Icon = warn ? AlertTriangle : Lightbulb;
      return (
        <div
          className={cn(
            "flex gap-3 rounded-lg px-4 py-3",
            warn
              ? "bg-amber-50 text-amber-900 dark:bg-amber-950/40 dark:text-amber-200"
              : "bg-sky-50 text-sky-900 dark:bg-sky-950/40 dark:text-sky-200",
          )}
        >
          <Icon size={16} className={cn("mt-0.5 shrink-0", warn ? "text-amber-600" : "text-sky-600")} />
          <div className="space-y-1">
            {block.title && <p className="font-semibold">{block.title}</p>}
            {block.items.map((t, i) => <p key={i}><Rich text={t} /></p>)}
          </div>
        </div>
      );
    }
    case "table":
      return (
        <div className="overflow-x-auto rounded-lg border border-border">
          <table className="w-full text-sm">
            <thead className="bg-app">
              <tr>
                {block.head.map((h, i) => (
                  <th key={i} className="px-3 py-2 text-left text-xs font-medium text-muted">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {block.rows.map((r, i) => (
                <tr key={i} className="border-t border-border">
                  {r.map((c, j) => (
                    <td key={j} className={cn("px-3 py-2 align-top", j === 0 ? "font-medium text-main" : "text-main")}>
                      <Rich text={c} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
  }
}

/**
 * "Xem chi tiết thực tế" (HC 18/11/2026, trước là "Làm theo từng bước" ở từng mục): mở màn hình bước 1
 * kèm khung hướng dẫn bên cạnh; bấm "Bước tiếp" đi liền qua các mục của luồng chính tới bước cuối.
 */
function TryButton({ guide, part }: { guide: RoleGuide; part: GuidePart }) {
  const router = useRouter();
  const dock = useGuideDock();
  const first = flowTopics(guide, part)[0];
  if (!dock || !first) return null;
  return (
    <Button
      size="sm"
      className="shrink-0"
      onClick={() => {
        dock.open(guide.key, first.id);
        if (first.go) router.push(first.go);
      }}
    >
      <PlayCircle size={14} className="mr-1 inline" />
      Xem chi tiết thực tế
    </Button>
  );
}

function Faq({ faq }: { faq: RoleGuide["faq"] }) {
  if (faq.length === 0) return null;
  return (
    <section id="hoi-dap" className="scroll-mt-20 rounded-xl border border-border bg-surface p-5 shadow-sm sm:p-6">
      <h3 className="mb-2 text-base font-semibold text-main">Câu hỏi thường gặp</h3>
      <div className="divide-y divide-border">
        {faq.map((f) => (
          <details key={f.q} className="group py-1">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-3 py-2.5 text-sm font-medium text-main [&::-webkit-details-marker]:hidden">
              {f.q}
              <ChevronDown size={16} className="shrink-0 text-muted transition-transform group-open:rotate-180" />
            </summary>
            <p className="pb-3 text-sm leading-relaxed text-muted">{f.a}</p>
          </details>
        ))}
      </div>
    </section>
  );
}

/** Nút "Về đầu trang" — hiện khi đã cuộn xuống; trang cuộn trong khung #main-content (Thy 21/11/2026). */
function BackToTop() {
  const [show, setShow] = useState(false);
  useEffect(() => {
    const el = document.getElementById("main-content");
    if (!el) return;
    const on = () => setShow(el.scrollTop > 500);
    on();
    el.addEventListener("scroll", on, { passive: true });
    return () => el.removeEventListener("scroll", on);
  }, []);
  if (!show) return null;
  return (
    <button
      type="button"
      onClick={() => document.getElementById("main-content")?.scrollTo({ top: 0, behavior: "smooth" })}
      className="fixed bottom-6 right-6 z-30 inline-flex items-center gap-1.5 rounded-full border border-border bg-surface px-3.5 py-2 text-xs font-medium text-main shadow-lg hover:bg-app max-md:bottom-24 max-md:right-4"
    >
      <ArrowUp size={14} /> Về đầu trang
    </button>
  );
}
