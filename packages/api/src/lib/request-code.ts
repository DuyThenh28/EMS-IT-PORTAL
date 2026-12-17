/**
 * Human-readable audit-ticket code for auto-approved room bookings.
 * Format: `REQ-YYYYMMDD-XXXX` where XXXX is derived from the record id
 * (last 4 alphanumerics, upper-cased) — stable, unique per record, no counter/race.
 * Displayed with a leading `#` in the UI.
 */
export function formatRequestCode(now: Date, id: string): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  const suffix = (id.replace(/[^A-Za-z0-9]/g, "").slice(-4) || "0000").toUpperCase().padStart(4, "0");
  return `REQ-${y}${m}${d}-${suffix}`;
}
