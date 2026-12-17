"use client";
import { useMemo } from "react";
import { cn, formatRoomDisplayName } from "@/lib/utils";
import type { Booking } from "@/types";
import { isSameMonth, isoDateInput, sameDay, WEEKDAY_LABELS } from "@/lib/calendar-utils";

interface MonthViewProps {
  /** Anchor date — used to dim days outside this month. */
  monthDate: Date;
  cells: any[]; // MonthGridCell[] or Date[] (42 days, Mon→Sun)
  bookings: Booking[];
  isLoading?: boolean;
  onSelectDay: (day: Date) => void;
}

const MAX_ITEMS = 3;

function fmtTime(iso: string): string {
  return new Date(iso).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit", hour12: false });
}

export function MonthView({ monthDate, cells, bookings, isLoading = false, onSelectDay }: MonthViewProps) {
  const today = new Date();

  // Group bookings by local calendar day, sorted by start time.
  const byDay = useMemo(() => {
    const map = new Map<string, Booking[]>();
    for (const b of bookings) {
      const key = isoDateInput(new Date(b.startTime));
      const arr = map.get(key);
      if (arr) arr.push(b);
      else map.set(key, [b]);
    }
    for (const arr of map.values()) {
      arr.sort((a, b) => new Date(a.startTime).getTime() - new Date(b.startTime).getTime());
    }
    return map;
  }, [bookings]);

  return (
    <div className="rounded-card border border-border bg-slate-100/50 dark:bg-slate-950/40 overflow-hidden flex flex-col h-full">
      {/* Weekday header */}
      <div className="grid grid-cols-7 border-b border-border shrink-0 bg-slate-50 dark:bg-slate-900">
        {WEEKDAY_LABELS.map((w) => (
          <div key={w} className="px-2 py-1.5 text-center text-[12px] font-semibold uppercase text-muted">
            {w}
          </div>
        ))}
      </div>

      {isLoading ? (
        <div className="flex-1 flex items-center justify-center px-4 py-10 text-center text-sm text-muted">Đang tải lịch tháng…</div>
      ) : (
        <div className="grid grid-cols-7 grid-rows-6 flex-1 min-h-0 bg-slate-100/50 dark:bg-slate-950/40">
          {cells.map((c) => {
            const day = c instanceof Date ? c : c.date;
            const dayItems = byDay.get(isoDateInput(day)) ?? [];
            const inMonth = isSameMonth(day, monthDate);
            const isToday = sameDay(day, today);
            return (
              <button
                key={day.toISOString()}
                type="button"
                onClick={() => onSelectDay(day)}
                title="Xem chi tiết ngày này"
                className={cn(
                  "border-b border-l border-border/60 p-1.5 text-left align-top transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-turquoise focus-visible:-outline-offset-2 flex flex-col min-h-0 h-full overflow-hidden",
                  inMonth
                    ? "bg-surface hover:bg-slate-50 dark:hover:bg-slate-800/40"
                    : "bg-slate-100/80 dark:bg-slate-900/80 text-muted/60 hover:bg-slate-100 dark:hover:bg-slate-900",
                )}
              >
                <div className="flex items-center justify-between mb-1 shrink-0">
                  <span
                    className={cn(
                      "inline-flex items-center justify-center w-6 h-6 rounded-full text-xs font-semibold tabular-nums",
                      isToday ? "bg-turquoise text-navy" : inMonth ? "text-main" : "text-muted",
                    )}
                  >
                    {day.getDate()}
                  </span>
                  {dayItems.length > 0 && (
                    <span className="text-[11px] font-medium text-muted">{dayItems.length} lịch</span>
                  )}
                </div>

                <div className="space-y-0.5 overflow-hidden flex-1 min-h-0">
                  {dayItems.slice(0, MAX_ITEMS).map((b) => {
                    const isPending = b.status === "PENDING";
                    const isCompleted = b.status === "COMPLETED";
                    const dot = isPending ? "bg-orange-400" : isCompleted ? "bg-blue-600" : "bg-teal-600";
                    return (
                      <div key={b.id} className="flex items-center gap-1 text-[11px] leading-tight truncate">
                        <span className={cn("w-1.5 h-1.5 rounded-full flex-shrink-0", dot)} />
                        <span className="text-main truncate">{formatRoomDisplayName(b.room)}: </span>
                        <span className="text-main truncate">{b.title}</span>
                        <span className="text-muted tabular-nums">{fmtTime(b.startTime)}</span>
                      </div>
                    );
                  })}
                  {dayItems.length > MAX_ITEMS && (
                    <div className="text-[10px] text-muted">+{dayItems.length - MAX_ITEMS} lịch khác</div>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
