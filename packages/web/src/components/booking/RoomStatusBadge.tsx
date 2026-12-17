import { cn } from "@/lib/utils";
import type { RoomSlotStatus, BookingStatus } from "@/types";

const SLOT_STYLES: Record<RoomSlotStatus, { label: string; cls: string; dot: string; pulse: boolean }> = {
  FREE:      { label: "Còn trống",     cls: "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200", dot: "bg-emerald-500", pulse: false },
  APPROVED:  { label: "Đã đặt",        cls: "bg-red-50 text-red-700 ring-1 ring-red-200",             dot: "bg-red-500",     pulse: false },
  PENDING:   { label: "Chờ duyệt",     cls: "bg-amber-50 text-amber-700 ring-1 ring-amber-200",       dot: "bg-amber-500",   pulse: true  },
  COMPLETED: { label: "Đã hoàn thành", cls: "bg-blue-50 text-blue-700 ring-1 ring-blue-200",         dot: "bg-blue-500",    pulse: false },
  REJECTED:  { label: "Từ chối",       cls: "bg-slate-50 text-slate-700 ring-1 ring-slate-200",       dot: "bg-slate-500",   pulse: false },
};

/** Map a booking's status to the timeline slot status (green/red/yellow/blue). */
export function bookingStatusToSlot(status: BookingStatus): RoomSlotStatus {
  if (status === "APPROVED") return "APPROVED";
  if (status === "PENDING") return "PENDING";
  if (status === "COMPLETED") return "COMPLETED";
  if (status === "REJECTED") return "REJECTED";
  return "FREE"; // CANCELLED frees the slot
}

export function RoomStatusBadge({ status, className }: { status: RoomSlotStatus; className?: string }) {
  const s = SLOT_STYLES[status];
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 px-2 py-0.5 rounded-badge text-xs font-medium whitespace-nowrap",
        s.cls,
        className,
      )}
    >
      <span className={cn("w-1.5 h-1.5 rounded-full flex-shrink-0", s.dot, s.pulse && "animate-pulse")} />
      {s.label}
    </span>
  );
}
