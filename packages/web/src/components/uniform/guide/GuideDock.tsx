"use client";
/**
 * KHUNG "VỪA ĐỌC VỪA LÀM" (Thy 29/10/2026) — HC báo thư ký đọc hướng dẫn xong phải bật lại tab
 * Tạo yêu cầu, đọc tới đâu quên tới đó. Khung này mở NGAY BÊN CẠNH màn hình đang làm, đi từng bước
 * một (hình minh hoạ + một câu), giữ nguyên khi chuyển trang trong module đồng phục (nằm ở
 * uniform/layout.tsx) và khi tải lại trang (sessionStorage — mất thì chỉ là khung đóng lại).
 *
 *   · Màn rộng (xl): cột bên phải, đẩy nội dung sang trái — không che nút nào.
 *   · Màn hẹp: thẻ nổi ở đáy, thu nhỏ được thành một nút "Bước 2/6".
 *
 * Mở bằng nút "Hướng dẫn" trên đầu trang (GuideButton) hoặc nút "Xem chi tiết thực tế" ở trang Hướng dẫn.
 * 18/11/2026 (HC): đi XUYÊN SUỐT — bước cuối của một mục thuộc luồng chính có nút "Tiếp: <mục kế>" thay vì "Xong",
 * thư ký làm liền từ bước 1 tới khi xác nhận nhận hàng. Bước có ảnh chụp thật thì hiện ảnh đó.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { BookOpen, ChevronLeft, ChevronRight, Minimize2, X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { GUIDE_PARTS, partOf, ROLE_GUIDES, type RoleGuide } from "@/components/uniform/guide-content";
import { GuideImage } from "@/components/uniform/guide/GuideImage";
import { GuideShot } from "@/components/uniform/guide/GuideShots";
import { Rich } from "@/components/uniform/guide/Rich";
import { flowTopics, sectionNo, stepsOf, useVisibleGuides } from "@/components/uniform/guide/useVisibleGuides";
import { cn } from "@/lib/utils";

interface DockState {
  role: RoleGuide["key"];
  topic: string;
  step: number;
  minimized: boolean;
}

const STORE_KEY = "uniform-guide-dock";
const DockCtx = createContext<{
  state: DockState | null;
  open: (role: RoleGuide["key"], topic: string) => void;
  close: () => void;
} | null>(null);

export function GuideDockProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<DockState | null>(null);

  // Khôi phục sau khi tải lại trang.
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(STORE_KEY);
      if (raw) setState(JSON.parse(raw) as DockState);
    } catch {
      /* bộ nhớ trình duyệt bị chặn — bỏ qua */
    }
  }, []);
  useEffect(() => {
    try {
      if (state) sessionStorage.setItem(STORE_KEY, JSON.stringify(state));
      else sessionStorage.removeItem(STORE_KEY);
    } catch {
      /* bỏ qua */
    }
  }, [state]);

  const open = useCallback((role: RoleGuide["key"], topic: string) => setState({ role, topic, step: 0, minimized: false }), []);
  const close = useCallback(() => setState(null), []);
  const value = useMemo(() => ({ state, open, close }), [state, open, close]);

  return (
    <DockCtx.Provider value={value}>
      <div className="flex min-h-full">
        <div className="min-w-0 flex-1">{children}</div>
        {state && <Dock state={state} setState={setState} />}
      </div>
    </DockCtx.Provider>
  );
}

export function useGuideDock() {
  return useContext(DockCtx);
}

/**
 * Nút "Hướng dẫn" trên đầu trang — mở mục hợp với màn hình đang xem, theo phần của người xem
 * (thư ký / tuyển dụng / HC — HC từ 29/10/2026).
 * `topic` không có trong phần của người xem thì lấy mục có bước đầu tiên.
 */
export function GuideButton({ topic, className, compact }: { topic: string; className?: string; compact?: boolean }) {
  const dock = useGuideDock();
  const guides = useVisibleGuides();
  const guide = guides[0];
  if (!dock || !guide) return null;
  const fallback = guide.sections.find((s) => stepsOf(guide, s.id).length > 0)?.id ?? topic;
  const target = guide.sections.some((s) => s.id === topic) ? topic : fallback;
  const isOpen = !!dock.state;
  return (
    <Button
      variant="ghost"
      size="sm"
      className={className}
      aria-pressed={isOpen}
      onClick={() => (isOpen ? dock.close() : dock.open(guide.key, target))}
      // compact: máy tính vừa (768–1535px) chỉ hiện biểu tượng — giữ thanh đầu trang một dòng (Thy 17/11/2026).
      aria-label={isOpen ? "Đóng hướng dẫn" : "Hướng dẫn"}
      title={compact ? (isOpen ? "Đóng hướng dẫn" : "Hướng dẫn") : undefined}
    >
      <BookOpen size={14} className={compact ? "inline max-md:mr-1 2xl:mr-1" : "mr-1 inline"} />
      <span className={compact ? "md:max-2xl:hidden" : undefined}>{isOpen ? "Đóng hướng dẫn" : "Hướng dẫn"}</span>
    </Button>
  );
}

function Dock({ state, setState }: { state: DockState; setState: (s: DockState | null) => void }) {
  const guide = ROLE_GUIDES.find((g) => g.key === state.role) ?? ROLE_GUIDES[0];
  const topics = guide.sections.filter((s) => stepsOf(guide, s.id).length > 0);
  const steps = stepsOf(guide, state.topic);
  const i = Math.min(state.step, Math.max(steps.length - 1, 0));
  const step = steps[i];
  const set = (patch: Partial<DockState>) => setState({ ...state, ...patch });
  // Mục kế trong luồng chính của CÙNG phần (onboard / kế hoạch khác).
  const cur = guide.sections.find((s) => s.id === state.topic);
  const flow = flowTopics(guide, cur ? partOf(cur) : "onboard");
  // Bước nhỏ đánh "số mục.số bước" — 1.1, 1.2 (Thy 19/11/2026).
  const stepNo = `${sectionNo(guide, state.topic)}.${i + 1}`;
  const flowIdx = flow.findIndex((t) => t.id === state.topic);
  const nextTopic = flowIdx >= 0 ? flow[flowIdx + 1] : undefined;
  const prevTopic = flowIdx > 0 ? flow[flowIdx - 1] : undefined;

  if (state.minimized) {
    return (
      <button
        type="button"
        onClick={() => set({ minimized: false })}
        className="fixed bottom-4 right-4 z-40 inline-flex items-center gap-2 rounded-full bg-navy px-4 py-2.5 text-sm font-medium text-white shadow-lg hover:brightness-110 dark:bg-turquoise dark:text-navy"
      >
        <BookOpen size={15} />
        Hướng dẫn · Bước {stepNo}
      </button>
    );
  }

  return (
    <aside
      aria-label="Hướng dẫn từng bước"
      className={cn(
        "fixed inset-x-3 bottom-3 z-40 flex max-h-[75vh] flex-col rounded-xl border border-border bg-surface shadow-xl",
        "sm:left-auto sm:right-4 sm:w-[380px]",
        "xl:sticky xl:inset-auto xl:top-0 xl:z-auto xl:h-[100dvh] xl:max-h-none xl:w-[360px] xl:shrink-0 xl:rounded-none xl:border-y-0 xl:border-r-0 xl:shadow-none",
      )}
    >
      <header className="flex items-center gap-2 border-b border-border px-4 py-3">
        <BookOpen size={15} className="shrink-0 text-turquoise-dark" />
        <span className="text-sm font-semibold text-main">Hướng dẫn từng bước</span>
        <button
          type="button"
          onClick={() => set({ minimized: true })}
          aria-label="Thu nhỏ"
          className="ml-auto rounded-md p-1 text-muted hover:bg-app hover:text-main xl:hidden"
        >
          <Minimize2 size={15} />
        </button>
        <button type="button" onClick={() => setState(null)} aria-label="Đóng hướng dẫn" className="rounded-md p-1 text-muted hover:bg-app hover:text-main xl:ml-auto">
          <X size={16} />
        </button>
      </header>

      <div className="border-b border-border px-4 py-2.5">
        <label className="sr-only" htmlFor="guide-dock-topic">Việc cần làm</label>
        <select
          id="guide-dock-topic"
          value={state.topic}
          onChange={(e) => set({ topic: e.target.value, step: 0 })}
          className="w-full rounded-lg border border-border bg-app px-2.5 py-1.5 text-sm font-medium text-main focus:outline-none focus:ring-2 focus:ring-turquoise/40"
        >
          {GUIDE_PARTS.map((p) => {
            const list = topics.filter((t) => partOf(t) === p.key);
            return list.length ? (
              <optgroup key={p.key} label={p.label}>
                {list.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}
              </optgroup>
            ) : null;
          })}
        </select>
        {/* Thanh tiến độ — bấm một vạch để nhảy tới bước đó. */}
        <div className="mt-2.5 flex gap-1" role="tablist" aria-label="Các bước">
          {steps.map((_, k) => (
            <button
              key={k}
              type="button"
              role="tab"
              aria-selected={k === i}
              aria-label={`Bước ${sectionNo(guide, state.topic)}.${k + 1}`}
              onClick={() => set({ step: k })}
              className={cn("h-1.5 flex-1 rounded-full transition-colors", k <= i ? "bg-turquoise" : "bg-border")}
            />
          ))}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
        {step ? (
          <>
            <p className="text-xs font-semibold uppercase tracking-wide text-muted">Bước {stepNo}</p>
            <p className="mt-1.5 text-sm leading-relaxed text-main"><Rich text={step.text} /></p>
            {step.img && <GuideImage img={step.img} className="mt-4" />}
            {step.shot && <GuideShot id={step.shot} className="mt-4" />}
          </>
        ) : (
          <p className="text-sm text-muted">Mục này không có bước nào.</p>
        )}
      </div>

      <footer className="space-y-2.5 border-t border-border px-4 py-3">
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="sm" disabled={i === 0 && !prevTopic} onClick={() => (i === 0 && prevTopic ? set({ topic: prevTopic.id, step: stepsOf(guide, prevTopic.id).length - 1 }) : set({ step: i - 1 }))}>
            <ChevronLeft size={14} className="mr-0.5 inline" />
            Trước
          </Button>
          {i < steps.length - 1 ? (
            <Button size="sm" className="ml-auto" onClick={() => set({ step: i + 1 })}>
              Bước tiếp
              <ChevronRight size={14} className="ml-0.5 inline" />
            </Button>
          ) : nextTopic ? (
            <Button size="sm" className="ml-auto max-w-[70%]" onClick={() => set({ topic: nextTopic.id, step: 0 })} title={nextTopic.title}>
              <span className="truncate">Tiếp: {nextTopic.title.replace(/^Bước [\d &]+:\s*/, "")}</span>
              <ChevronRight size={14} className="ml-0.5 inline shrink-0" />
            </Button>
          ) : (
            <Button size="sm" className="ml-auto" onClick={() => setState(null)}>Xong</Button>
          )}
        </div>
        <Link href={cur && partOf(cur) === "campaign" ? "/uniform/guide?phan=ke-hoach" : "/uniform/guide"} className="block text-center text-xs text-muted hover:text-main hover:underline">
          Xem toàn bộ hướng dẫn
        </Link>
      </footer>
    </aside>
  );
}
