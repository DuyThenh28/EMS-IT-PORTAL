import { cn } from "@/lib/utils";
import type { Status, Priority, Category } from "@/types";
import { STATUS_LABELS, PRIORITY_LABELS, CATEGORY_LABELS } from "@/types";

export function StatusBadge({ status }: { status: Status | string }) {
  const styles: Record<string, string> = {
    PENDING_APPROVAL: "bg-violet-50 text-violet-700 ring-1 ring-violet-200",
    OPEN:             "bg-app text-muted ring-1 ring-slate-200",
    IN_PROGRESS:      "bg-cyan-50 text-cyan-700 ring-1 ring-cyan-200",
    ON_HOLD:          "bg-amber-50 text-amber-700 ring-1 ring-amber-200",
    RESOLVED:         "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200",
    CLOSED:           "bg-app text-muted ring-1 ring-slate-200",
    REJECTED:         "bg-red-50 text-red-700 ring-1 ring-red-200",
    CANCELLED:        "bg-slate-50 text-slate-500 ring-1 ring-slate-200",
  };

  const label = STATUS_LABELS[status as Status] ?? status;

  return (
    <span className={cn("inline-flex items-center gap-1 px-2 py-0.5 rounded-badge text-xs font-medium", styles[status] ?? "bg-app text-muted")}>
      {status === "IN_PROGRESS" && (
        <span className="w-1.5 h-1.5 rounded-full bg-cyan-500 animate-pulse flex-shrink-0" />
      )}
      {status === "ON_HOLD" && (
        <span className="w-1.5 h-1.5 rounded-full bg-amber-400 flex-shrink-0" />
      )}
      {status === "PENDING_APPROVAL" && (
        <span className="w-1.5 h-1.5 rounded-full bg-violet-500 animate-pulse flex-shrink-0" />
      )}
      {status === "REJECTED" && (
        <span className="w-1.5 h-1.5 rounded-full bg-red-500 flex-shrink-0" />
      )}
      {status === "CANCELLED" && (
        <span className="w-1.5 h-1.5 rounded-full bg-slate-400 flex-shrink-0" />
      )}
      {label}
    </span>
  );
}

export function PriorityBadge({ priority }: { priority: Priority | string }) {
  const styles: Record<string, string> = {
    CRITICAL: "bg-red-50 text-red-700 ring-1 ring-red-200",
    HIGH:     "bg-orange-50 text-orange-700 ring-1 ring-orange-200",
    MEDIUM:   "bg-amber-50 text-amber-700 ring-1 ring-amber-200",
    LOW:      "bg-app text-muted ring-1 ring-slate-200",
  };
  const dots: Record<string, string> = {
    CRITICAL: "bg-red-500",
    HIGH:     "bg-orange-500",
    MEDIUM:   "bg-amber-500",
    LOW:      "bg-slate-400",
  };
  const label = PRIORITY_LABELS[priority as Priority] ?? priority;

  return (
    <span className={cn("inline-flex items-center gap-1 px-2 py-0.5 rounded-badge text-xs font-medium", styles[priority] ?? "bg-app text-muted")}>
      <span className={cn("w-1.5 h-1.5 rounded-full flex-shrink-0", dots[priority] ?? "bg-slate-400")} />
      {label}
    </span>
  );
}

export function CategoryBadge({ category }: { category: Category | string }) {
  const label = CATEGORY_LABELS[category as Category] ?? category;
  return (
    <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-badge text-xs font-medium bg-app text-muted ring-1 ring-slate-200">
      {label}
    </span>
  );
}

export function SourceBadge({ source }: { source: string | null | undefined }) {
  if (source === "PUBLIC") {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-badge text-xs font-medium bg-amber-50 text-amber-700 ring-1 ring-amber-200">
        <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M3.055 11H5a2 2 0 012 2v1a2 2 0 002 2 2 2 0 012 2v2.945M8 3.935V5.5A2.5 2.5 0 0010.5 8h.5a2 2 0 012 2 2 2 0 104 0 2 2 0 012-2h1.064M15 20.488V18a2 2 0 012-2h3.064" /></svg>
        Public
      </span>
    );
  }
  if (source === "INTERNAL" || source === "PORTAL") {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-badge text-xs font-medium bg-blue-50 text-blue-700 ring-1 ring-blue-200">
        <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" /></svg>
        Nội bộ
      </span>
    );
  }
  return null;
}

export function DeptBadge({ slug, displayName }: { slug: string; displayName: string }) {
  const colors: Record<string, string> = {
    IT:         "bg-cyan-50 text-cyan-700 ring-1 ring-cyan-200",
    HR:         "bg-pink-50 text-pink-700 ring-1 ring-pink-200",
    FINANCE:    "bg-green-50 text-green-700 ring-1 ring-green-200",
    FACILITIES: "bg-orange-50 text-orange-700 ring-1 ring-orange-200",
    LEGAL:      "bg-indigo-50 text-indigo-700 ring-1 ring-indigo-200",
    SECURITY:   "bg-red-50 text-red-700 ring-1 ring-red-200",
  };
  return (
    <span className={cn("inline-flex items-center px-2 py-0.5 rounded-badge text-xs font-medium", colors[slug] ?? "bg-app text-muted ring-1 ring-slate-200")}>
      {displayName}
    </span>
  );
}
