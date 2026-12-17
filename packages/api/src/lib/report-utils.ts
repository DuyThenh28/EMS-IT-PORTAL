import { z } from "zod";
import { prisma } from "./prisma";

export type ReportFilters = {
  from?: Date;
  to?: Date;
  departmentId?: string;
};

export type ReportFilterJson = {
  from?: string;
  to?: string;
  departmentId?: string;
};

type FilterResult =
  | { ok: true; filters: ReportFilters; json: ReportFilterJson }
  | { ok: false; error: string };

const dateLikeSchema = z.union([z.string().datetime(), z.date()]);
const filterSchema = z.object({
  from:         dateLikeSchema.optional(),
  to:           dateLikeSchema.optional(),
  departmentId: z.string().cuid().optional(),
}).strict();

export function safeCsvValue(value: unknown): string {
  const raw = value == null ? "" : String(value);
  const neutralized = /^[\s]*[=+\-@]/.test(raw) ? `'${raw}` : raw;
  return `"${neutralized.replace(/"/g, '""')}"`;
}

export function toCsvRow(values: unknown[]): string {
  return values.map(safeCsvValue).join(",");
}

export function parseReportFilters(input: unknown): FilterResult {
  const parsed = filterSchema.safeParse(input ?? {});
  if (!parsed.success) return { ok: false, error: "Invalid report filters" };

  const from = parsed.data.from ? new Date(parsed.data.from) : undefined;
  const to = parsed.data.to ? new Date(parsed.data.to) : undefined;
  if (from && to && from > to) return { ok: false, error: "from must be before to" };

  return {
    ok: true,
    filters: {
      ...(from ? { from } : {}),
      ...(to ? { to } : {}),
      ...(parsed.data.departmentId ? { departmentId: parsed.data.departmentId } : {}),
    },
    json: {
      ...(from ? { from: from.toISOString() } : {}),
      ...(to ? { to: to.toISOString() } : {}),
      ...(parsed.data.departmentId ? { departmentId: parsed.data.departmentId } : {}),
    },
  };
}

export async function validateReportFilters(input: unknown): Promise<FilterResult> {
  const parsed = parseReportFilters(input);
  if (!parsed.ok) return parsed;
  if (!parsed.filters.departmentId) return parsed;

  const department = await prisma.department.findUnique({
    where:  { id: parsed.filters.departmentId },
    select: { id: true },
  });
  if (!department) return { ok: false, error: "departmentId does not exist" };
  return parsed;
}

export function parseReportIds(input: unknown): { ok: true; ids?: string[] } | { ok: false; error: string } {
  if (input === undefined || input === null || input === "") return { ok: true };
  if (typeof input !== "string") return { ok: false, error: "ids must be a comma-separated string" };

  const ids = input.split(",").map((id) => id.trim()).filter(Boolean);
  const parsed = z.array(z.string().cuid()).min(1).max(100).safeParse(ids);
  if (!parsed.success) return { ok: false, error: "ids must contain 1-100 valid request ids" };
  return { ok: true, ids: Array.from(new Set(parsed.data)) };
}

export function calcNextRun(schedule: {
  frequency: string;
  dayOfWeek?: number | null;
  dayOfMonth?: number | null;
  hour: number;
}, now = new Date()): Date {
  const next = new Date(now);
  next.setSeconds(0);
  next.setMilliseconds(0);
  next.setMinutes(0);
  next.setHours(schedule.hour);

  if (schedule.frequency === "DAILY") {
    if (next <= now) next.setDate(next.getDate() + 1);
    return next;
  }

  if (schedule.frequency === "WEEKLY") {
    const target = schedule.dayOfWeek ?? 1;
    const diff = (target - next.getDay() + 7) % 7;
    next.setDate(next.getDate() + (diff === 0 && next <= now ? 7 : diff));
    return next;
  }

  const target = Math.max(1, Math.min(31, schedule.dayOfMonth ?? 1));
  const buildMonthlyRun = (year: number, month: number) => {
    const lastDay = new Date(year, month + 1, 0).getDate();
    return new Date(year, month, Math.min(target, lastDay), schedule.hour, 0, 0, 0);
  };

  let monthlyRun = buildMonthlyRun(now.getFullYear(), now.getMonth());
  if (monthlyRun <= now) {
    const nextMonth = new Date(now.getFullYear(), now.getMonth() + 1, 1);
    monthlyRun = buildMonthlyRun(nextMonth.getFullYear(), nextMonth.getMonth());
  }
  return monthlyRun;
}
