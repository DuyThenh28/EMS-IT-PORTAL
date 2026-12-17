"use client";
import { useState } from "react";
import { cn } from "@/lib/utils";
import { Skeleton } from "@/components/ui/Skeleton";
import { EmptyState } from "@/components/ui/EmptyState";
import { BoardCard } from "./board-card";
import type { Request } from "@/types";
import type { LucideIcon } from "lucide-react";

interface BoardColumnProps {
  id: string;
  label: string;
  icon: LucideIcon;
  accent: string;
  accentText: string;
  requests: Request[];
  isLoading: boolean;
  draggingId: string | null;
  /** Whether any card is currently being dragged (regardless of source status). */
  isDragging: boolean;
  /** Whether the currently-dragged card can validly be dropped on this column. */
  canDrop: boolean;
  onDragStart: (id: string, fromStatus: string) => void;
  onDragEnd: () => void;
  onDrop: (status: string) => void;
  onCardClick: (request: Request) => void;
}

export function BoardColumn({
  id,
  label,
  icon: Icon,
  accent,
  accentText,
  requests,
  isLoading,
  draggingId,
  isDragging,
  canDrop,
  onDragStart,
  onDragEnd,
  onDrop,
  onCardClick,
}: BoardColumnProps) {
  const [isDragOver, setIsDragOver] = useState(false);
  // Only show drag-over highlight if this is a valid drop target
  const showDropHighlight = isDragOver && canDrop;
  const showForbidden = isDragging && !canDrop;

  return (
    <section
      aria-label={`Cột ${label}`}
      className={cn(
        "flex flex-col w-[320px] flex-shrink-0 rounded-2xl border transition-all duration-200",
        "bg-app/60 dark:bg-slate-800/40 border-border dark:border-slate-700/60",
        showDropHighlight &&
        "ring-2 ring-turquoise border-turquoise/40 bg-turquoise/5 dark:bg-turquoise/5 dark:border-turquoise/40",
        showForbidden &&
        "ring-2 ring-red-400/60 border-red-300/40 opacity-50 dark:ring-red-500/50 dark:border-red-700/40"
      )}
      onDragOver={(e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = canDrop ? "move" : "none";
        if (canDrop) setIsDragOver(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) {
          setIsDragOver(false);
        }
      }}
      onDrop={(e) => {
        e.preventDefault();
        setIsDragOver(false);
        if (canDrop) onDrop(id);
      }}
    >
      <div className="flex items-center gap-3 px-4 pt-4 pb-3 border-b border-border dark:border-slate-700/60 flex-shrink-0">
        <div
          className={cn(
            "w-7 h-7 rounded-lg flex items-center justify-center flex-shrink-0",
            accent
          )}
        >
          <Icon size={15} className="text-white" />
        </div>
        <h2 className={cn("text-sm font-semibold flex-1 truncate", accentText)}>
          {label}
        </h2>
        <span
          className={cn(
            "inline-flex items-center justify-center min-w-[24px] h-6 rounded-full px-2 text-xs font-bold",
            accent
          )}
        >
          <span className="text-white">{isLoading ? "..." : requests.length}</span>
        </span>
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-2.5 min-h-[200px] max-h-[calc(100vh-220px)]">
        {isLoading ? (
          <div
            className="space-y-2.5"
            role="status"
            aria-busy="true"
            aria-label="Đang tải..."
          >
            <span className="sr-only">Đang tải...</span>
            {[0, 1, 2].map((i) => (
              <div
                key={i}
                className="rounded-xl border border-border bg-surface p-3.5 space-y-2 dark:border-slate-700/70 dark:bg-slate-900/80"
              >
                <Skeleton className="h-3 w-16 rounded" />
                <Skeleton className="h-4 w-full rounded" />
                <Skeleton className="h-3 w-3/4 rounded" />
                <div className="flex gap-1.5 pt-1">
                  <Skeleton className="h-4 w-14 rounded-md" />
                  <Skeleton className="h-4 w-16 rounded-md" />
                </div>
              </div>
            ))}
          </div>
        ) : requests.length === 0 ? (
          <EmptyState title="Không có yêu cầu" description="Kéo thả yêu cầu từ cột khác vào đây" />
        ) : (
          <>
            {requests.map((req) => (
              <BoardCard
                key={req.id}
                request={req}
                isDragging={draggingId === req.id}
                onDragStart={onDragStart}
                onDragEnd={onDragEnd}
                onClick={onCardClick}
              />
            ))}
            {showDropHighlight && (
              <div className="rounded-xl border-2 border-dashed border-turquoise/50 bg-turquoise/5 h-16 flex items-center justify-center">
                <span className="text-xs text-turquoise font-medium">Thả vào đây</span>
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}
