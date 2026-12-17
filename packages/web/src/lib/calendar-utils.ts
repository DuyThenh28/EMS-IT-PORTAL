import {
  startOfWeek,
  endOfWeek,
  addDays,
  addMonths,
  startOfDay,
  startOfMonth,
  endOfMonth,
  isSameMonth,
  isSameDay,
  format,
} from "date-fns";

export type ViewMode = "day" | "week" | "month";

export { startOfWeek, endOfWeek, addDays, addMonths, startOfDay, startOfMonth, endOfMonth, isSameMonth };

export const WEEKDAY_LABELS = ["Thứ 2", "Thứ 3", "Thứ 4", "Thứ 5", "Thứ 6", "Thứ 7", "Chủ nhật"];

export interface MonthGridCell {
  date: Date;
  isCurrentMonth: boolean;
  isToday: boolean;
}

export function sameDay(a: Date | string, b: Date | string): boolean {
  return isSameDay(new Date(a), new Date(b));
}

export function isoDateInput(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function rangeForView(mode: ViewMode, refDate: Date): { from: Date; to: Date } {
  if (mode === "day") {
    const s = startOfDay(refDate);
    const e = new Date(s.getTime() + 24 * 60 * 60 * 1000 - 1);
    return { from: s, to: e };
  }
  if (mode === "week") {
    const s = startOfWeek(refDate, { weekStartsOn: 1 });
    const e = endOfWeek(refDate, { weekStartsOn: 1 });
    return { from: s, to: e };
  }
  // Month
  const mStart = startOfMonth(refDate);
  const mEnd = endOfMonth(refDate);
  const s = startOfWeek(mStart, { weekStartsOn: 1 });
  const e = endOfWeek(mEnd, { weekStartsOn: 1 });
  return { from: s, to: e };
}

/** Return 7 Dates for Monday..Sunday of the week containing `refDate`. */
export function weekDays(refDate: Date): Date[] {
  const start = startOfWeek(refDate, { weekStartsOn: 1 });
  return Array.from({ length: 7 }, (_, i) => addDays(start, i));
}

/**
 * Return grid cells for a 5-week or 6-week month calendar starting on Monday.
 * Aligns grid to complete 7-day rows covering the whole month.
 */
export function monthGridDays(refDate: Date): MonthGridCell[] {
  const monthStart = startOfMonth(refDate);
  const monthEnd = endOfMonth(refDate);
  const gridStart = startOfWeek(monthStart, { weekStartsOn: 1 });
  const gridEnd = endOfWeek(monthEnd, { weekStartsOn: 1 });

  const todayStr = new Date().toDateString();
  const cells: MonthGridCell[] = [];
  let cursor = gridStart;
  while (cursor <= gridEnd) {
    cells.push({
      date: cursor,
      isCurrentMonth: isSameMonth(cursor, refDate),
      isToday: cursor.toDateString() === todayStr,
    });
    cursor = addDays(cursor, 1);
  }
  // Always pad to 6 full weeks (42 cells) so 7 columns span full grid height
  while (cells.length < 42) {
    cells.push({
      date: cursor,
      isCurrentMonth: false,
      isToday: cursor.toDateString() === todayStr,
    });
    cursor = addDays(cursor, 1);
  }
  return cells;
}

/** Format a Date range as a readable header string, e.g. "Tháng 8, 2026" or "18 - 24 Tháng 8, 2026". */
export function formatHeaderRange(mode: ViewMode, date: Date): string {
  if (mode === "day") {
    return date.toLocaleDateString("vi-VN", {
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric",
    });
  }
  if (mode === "month") {
    return date.toLocaleDateString("vi-VN", { month: "long", year: "numeric" });
  }
  // Week mode
  const days = weekDays(date);
  const first = days[0];
  const last = days[6];
  if (first.getMonth() === last.getMonth()) {
    return `${first.getDate()} - ${last.getDate()} ${last.toLocaleDateString("vi-VN", { month: "long", year: "numeric" })}`;
  }
  return `${first.getDate()} ${first.toLocaleDateString("vi-VN", { month: "short" })} - ${last.getDate()} ${last.toLocaleDateString("vi-VN", { month: "long", year: "numeric" })}`;
}
