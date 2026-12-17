"use client";
import { cn, timeAgo, getInitials, formatDurationVi } from "@/lib/utils";
import { PRIORITY_LABELS, CATEGORY_LABELS, type Request } from "@/types";
import { AlertTriangle, GripVertical } from "lucide-react";
import { reqCode, calcRemaining, formatSlaShort, calcCompleteTime, getUniqueAssignees } from "../it-utils";


const PRIORITY_STYLE: Record<string, string> = {
  CRITICAL: "bg-red-100 text-red-700 dark:bg-red-400/15 dark:text-red-300",
  HIGH: "bg-orange-100 text-orange-700 dark:bg-orange-400/15 dark:text-orange-300",
  MEDIUM: "bg-blue-100 text-blue-700 dark:bg-blue-400/15 dark:text-blue-300",
  LOW: "bg-slate-100 text-slate-600 dark:bg-slate-700 dark:text-slate-300",
};

interface BoardCardProps {
  request: Request;
  isDragging: boolean;
  onDragStart: (id: string, fromStatus: string) => void;
  onDragEnd: () => void;
  onClick: (request: Request) => void;
}

export function BoardCard({ request, isDragging, onDragStart, onDragEnd, onClick }: BoardCardProps) {
  const isDone = ["RESOLVED", "CLOSED", "REJECTED"].includes(request.status);
  const remaining = calcRemaining(request.slaDeadline, request);
  const done = calcCompleteTime(request.completedAt);
  const isBreached =
    request.slaBreached ||
    (remaining !== null && remaining <= 0 && !isDone);

  const code = reqCode(request);
  const assigneeName = request.assignee?.name ?? null;
  const initials = assigneeName ? getInitials(assigneeName) : null;

  // SLA display block
  const slaSection = (() => {
    if (remaining === null || ["CLOSED"].includes(request.status)) return null;

    if (isBreached) {
      return (
        <div className="flex items-center gap-1 text-[11px] font-semibold text-red-500 dark:text-red-400">
          <AlertTriangle size={11} className="flex-shrink-0" />
          <span>{formatSlaShort(remaining)}</span>
        </div>
      );
    }
    else if (["RESOLVED"].includes(request.status)) {
      return (
        <div className="flex items-center gap-1 text-[11px] font-medium text-green-500 dark:text-green-400">
          <span>Hoàn thành {done} trước</span>
        </div>
      );
    }
    else {
      return (
        <div className="flex items-center gap-1 text-[11px] font-medium text-muted dark:text-slate-400">
          <span>{formatSlaShort(remaining)}</span>
        </div>
      );
    }
  })();

  return (
    <div
      id={`board-card-${request.id}`}
      draggable
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", request.id);
        onDragStart(request.id, request.status);
      }}
      onDragEnd={onDragEnd}
      onClick={() => onClick(request)}
      role="button"
      tabIndex={0}
      aria-label={`Xem chi tiết yêu cầu ${code}: ${request.title}`}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onClick(request); }
      }}
      className={cn(
        "group relative flex flex-col gap-2.5 rounded-xl border bg-surface p-3.5 shadow-sm",
        "cursor-grab active:cursor-grabbing select-none transition-all duration-200",
        "border-border dark:border-slate-700/70 dark:bg-slate-900/80",
        "hover:border-navy/40 hover:shadow-md dark:hover:border-cyan-400/30 dark:hover:shadow-[0_4px_20px_rgba(16,207,201,0.08)]",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-navy focus-visible:ring-offset-2 dark:focus-visible:ring-turquoise dark:focus-visible:ring-offset-slate-950",
        isDragging && "opacity-40 ring-2 ring-navy dark:ring-turquoise scale-95"
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] font-bold tracking-widest text-muted dark:text-slate-500 uppercase">
          {code}
        </span>
        <div aria-hidden="true" className="text-muted/40 dark:text-slate-600 opacity-0 group-hover:opacity-100 transition-opacity">
          <GripVertical size={14} />
        </div>
      </div>

      <p className="text-sm font-semibold text-main leading-snug line-clamp-2 dark:text-slate-100">
        {request.title}
      </p>

      <div className="flex flex-wrap items-center gap-1.5">
        <span className={cn("inline-flex items-center rounded-md px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide", PRIORITY_STYLE[request.priority] ?? PRIORITY_STYLE.LOW)}>
          {PRIORITY_LABELS[request.priority] ?? request.priority}
        </span>
        <span className="inline-flex items-center rounded-md bg-app px-2 py-0.5 text-[10px] font-medium text-muted dark:bg-slate-800 dark:text-slate-400">
          {CATEGORY_LABELS[request.category] ?? request.category}
        </span>
      </div>

      {slaSection}

      <div className="flex items-center justify-between gap-2 pt-0.5 border-t border-border/60 dark:border-slate-700/50">
        {(() => {
          const uniq = getUniqueAssignees(request);
          if (uniq.length === 0) {
            return <span className="text-[11px] text-muted/60 dark:text-slate-600 italic">Chưa được gán</span>;
          }
          if (uniq.length === 1) {
            const u = uniq[0];
            return (
              <div className="flex items-center gap-1.5 min-w-0">
                <div className="w-5 h-5 rounded-md bg-navy dark:bg-turquoise flex items-center justify-center text-white dark:text-navy text-[9px] font-bold flex-shrink-0">
                  {getInitials(u.name)}
                </div>
                <span className="text-[11px] text-muted dark:text-slate-400 truncate max-w-[100px]" title={u.name}>{u.name}</span>
              </div>
            );
          }
          const names = uniq.map(u => u.name).join(", ");
          return (
            <div className="flex items-center gap-1.5 min-w-0" title={names}>
              <div className="flex -space-x-1 overflow-hidden shrink-0">
                {uniq.slice(0, 3).map((u) => (
                  <div key={u.id} className="w-5 h-5 rounded-md bg-navy dark:bg-turquoise border border-surface dark:border-slate-900 flex items-center justify-center text-white dark:text-navy text-[8px] font-bold">
                    {getInitials(u.name)}
                  </div>
                ))}
              </div>
              <span className="text-[11px] text-muted dark:text-slate-400 truncate max-w-[100px]">{names}</span>
            </div>
          );
        })()}
        <span className="text-[11px] text-muted dark:text-slate-500 tabular-nums flex-shrink-0">
          {timeAgo(request.updatedAt)}
        </span>
      </div>
    </div>
  );
}
