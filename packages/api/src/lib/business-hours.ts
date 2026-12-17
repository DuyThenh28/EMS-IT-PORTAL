// Business hours SLA calculation (Mon–Fri, 08:00–17:30 local time, excluding holidays from DB)

const WORK_START_H = 8;
const WORK_START_M = 0;
const WORK_END_H   = 17;
const WORK_END_M   = 30;
const WORK_MINS_PER_DAY = (WORK_END_H * 60 + WORK_END_M) - (WORK_START_H * 60 + WORK_START_M); // 570

// In-memory holiday cache: refreshed from DB on demand (TTL = 1 hour)
let holidayCache: Set<string> = loadEnvHolidays();
let holidayCacheExpiry = 0;

function loadEnvHolidays(): Set<string> {
  const raw = process.env.HOLIDAY_DATES ?? "";
  return new Set(raw.split(",").map((s) => s.trim()).filter(Boolean));
}

/** Refresh holiday cache from DB for the given year range. Call once at startup and after holiday edits. */
export async function refreshHolidayCache(years?: number[]): Promise<void> {
  try {
    // Dynamic import to avoid circular deps at module load time
    const { prisma } = await import("./prisma");
    const targetYears = years ?? [new Date().getFullYear(), new Date().getFullYear() + 1];
    const allHolidays = await prisma.holiday.findMany({
      where: { OR: [{ isRecurring: false }, { isRecurring: true }] },
    });

    const dates = new Set<string>(loadEnvHolidays());
    for (const h of allHolidays) {
      if (h.isRecurring) {
        const orig = new Date(h.date);
        for (const yr of targetYears) {
          const expanded = new Date(Date.UTC(yr, orig.getUTCMonth(), orig.getUTCDate()));
          dates.add(expanded.toISOString().split("T")[0]);
        }
      } else {
        dates.add(new Date(h.date).toISOString().split("T")[0]);
      }
    }
    holidayCache = dates;
    holidayCacheExpiry = Date.now() + 60 * 60 * 1000; // 1 hour TTL
  } catch {
    // Silently fall back to env-based holidays if DB is unavailable
  }
}

/** Return current holiday cache (may be stale if DB refresh hasn't run yet) */
export function getHolidayCache(): Set<string> {
  return holidayCache;
}

function isWorkday(date: Date): boolean {
  const dow = date.getDay(); // 0=Sun, 6=Sat
  if (dow === 0 || dow === 6) return false;
  // Use local date parts to avoid UTC offset issues
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return !holidayCache.has(`${y}-${m}-${d}`);
}

/** Add `minutes` of standard continuous time (24/7) to `from`. Returns the resulting Date. */
export function addBusinessMinutes(from: Date, minutes: number): Date {
  if (!Number.isFinite(minutes) || !Number.isInteger(minutes) || minutes < 0) {
    throw new Error(`addBusinessMinutes: minutes phải là số nguyên >= 0, nhận được ${minutes}`);
  }
  return new Date(from.getTime() + minutes * 60 * 1000);
}

/** Return the SLA resolve hours for a given priority from an SlaPolicy object */
export function getSlaResolveHours(
  policy: { criticalResolveH: number; highResolveH: number; mediumResolveH: number; lowResolveH: number },
  priority: string
): number {
  switch (priority) {
    case "CRITICAL": return policy.criticalResolveH;
    case "HIGH":     return policy.highResolveH;
    case "MEDIUM":   return policy.mediumResolveH;
    case "LOW":      return policy.lowResolveH;
    default:         return policy.mediumResolveH;
  }
}

/** Return the SLA respond hours for a given priority from an SlaPolicy object */
export function getSlaRespondHours(
  policy: { criticalRespondH: number; highRespondH: number; mediumRespondH: number; lowRespondH: number },
  priority: string
): number {
  switch (priority) {
    case "CRITICAL": return policy.criticalRespondH;
    case "HIGH":     return policy.highRespondH;
    case "MEDIUM":   return policy.mediumRespondH;
    case "LOW":      return policy.lowRespondH;
    default:         return policy.mediumRespondH;
  }
}

/**
 * Compute remaining continuous minutes from `now` to `deadline`.
 * Returns 0 if deadline has already passed.
 * Used to extend SLA deadlines after ON_HOLD resume.
 */
export function remainingBusinessMinutes(now: Date, deadline: Date): number {
  if (deadline <= now) return 0;
  return Math.round((deadline.getTime() - now.getTime()) / 60000);
}
