"use client";
import { useMemo, useState, useRef, useEffect } from "react";
import { Users, Plus, QrCode } from "lucide-react";
import { cn, formatRoomDisplayName } from "@/lib/utils";
import type { Booking, Room } from "@/types";

interface RoomTimelineCalendarProps {
  rooms: Room[];
  bookings: Booking[];
  /** The local day being displayed. */
  date: Date;
  dayStartHour?: number;
  dayEndHour?: number;
  isLoading?: boolean;
  /** Fired when the user clicks/drags an empty part of a room's track. */
  onCreateSlot: (roomId: string, start: Date, end: Date) => void;
  onSelectBooking?: (booking: Booking) => void;
  onShowRoomQr?: (room: Room) => void;
}

const LABEL_WIDTH = 180; // px, room label column
const ROW_HEIGHT = 56; // px
const SNAP_MINUTES = 30;

const BLOCK_STYLES: Record<"APPROVED" | "PENDING" | "COMPLETED", string> = {
  APPROVED: "bg-teal-600/90 hover:bg-teal-600 text-white ring-1 ring-teal-700/50 shadow-xs",
  PENDING: "bg-orange-400 hover:bg-orange-500 text-white border border-orange-500 shadow-xs",
  COMPLETED: "bg-blue-600/90 hover:bg-blue-600 text-white ring-1 ring-blue-700/50 shadow-xs",
};

function fmtTime(d: Date): string {
  return d.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit", hour12: false });
}

function fmtMin(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export function RoomTimelineCalendar({
  rooms,
  bookings,
  date,
  dayStartHour = 7,
  dayEndHour = 18,
  isLoading = false,
  onCreateSlot,
  onSelectBooking,
  onShowRoomQr,
}: RoomTimelineCalendarProps) {
  const dayMidnight = useMemo(() => {
    const d = new Date(date);
    d.setHours(0, 0, 0, 0);
    return d;
  }, [date]);

  const startMin = dayStartHour * 60;
  const endMin = dayEndHour * 60;
  const totalMin = Math.max(1, endMin - startMin);

  const hours = useMemo(
    () => Array.from({ length: dayEndHour - dayStartHour }, (_, i) => dayStartHour + i),
    [dayStartHour, dayEndHour],
  );

  const bookingsByRoom = useMemo(() => {
    const map = new Map<string, Booking[]>();
    for (const b of bookings) {
      const arr = map.get(b.roomId);
      if (arr) arr.push(b);
      else map.set(b.roomId, [b]);
    }
    return map;
  }, [bookings]);

  // "Now" indicator, only when viewing today.
  const nowLeft = useMemo(() => {
    const now = new Date();
    if (now.toDateString() !== dayMidnight.toDateString()) return null;
    const nowMin = (now.getTime() - dayMidnight.getTime()) / 60000;
    if (nowMin < startMin || nowMin > endMin) return null;
    return `${((nowMin - startMin) / totalMin) * 100}%`;
  }, [dayMidnight, startMin, endMin, totalMin]);

  // Drag selection state
  const [dragState, setDragState] = useState<{
    roomId: string;
    startMin: number;
    currentMin: number;
  } | null>(null);

  const dragRef = useRef<{
    roomId: string;
    startMin: number;
    currentMin: number;
    rect: DOMRect;
  } | null>(null);

  useEffect(() => {
    function handleMouseMove(e: MouseEvent) {
      if (!dragRef.current) return;
      const { rect } = dragRef.current;
      const fraction = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
      const absMin = startMin + fraction * totalMin;
      const snapped = Math.min(endMin - SNAP_MINUTES, Math.max(startMin, Math.floor(absMin / SNAP_MINUTES) * SNAP_MINUTES));
      if (snapped !== dragRef.current.currentMin) {
        dragRef.current.currentMin = snapped;
        setDragState({ ...dragRef.current });
      }
    }

    function handleMouseUp() {
      if (!dragRef.current) return;
      const { roomId, startMin: sMin, currentMin: cMin } = dragRef.current;
      const fromMin = Math.min(sMin, cMin);
      const toMin = Math.min(endMin, Math.max(sMin, cMin) + SNAP_MINUTES);
      const start = new Date(dayMidnight);
      start.setMinutes(fromMin);
      const end = new Date(dayMidnight);
      end.setMinutes(toMin);

      onCreateSlot(roomId, start, end);
      dragRef.current = null;
      setDragState(null);
    }

    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("mouseup", handleMouseUp);
    return () => {
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);
    };
  }, [dayMidnight, startMin, endMin, totalMin, onCreateSlot]);

  function handleTrackMouseDown(room: Room, e: React.MouseEvent<HTMLDivElement>) {
    if (e.button !== 0 || room.status === "Unavailable") return;
    e.preventDefault();
    const rect = e.currentTarget.getBoundingClientRect();
    const fraction = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    const absMin = startMin + fraction * totalMin;
    const snapped = Math.min(endMin - SNAP_MINUTES, Math.max(startMin, Math.floor(absMin / SNAP_MINUTES) * SNAP_MINUTES));
    dragRef.current = { roomId: room.id, startMin: snapped, currentMin: snapped, rect };
    setDragState({ roomId: room.id, startMin: snapped, currentMin: snapped });
  }

  return (
    <div className="rounded-card border border-border bg-surface overflow-hidden flex flex-col flex-1 min-h-0 h-full">
      <div className="overflow-auto flex-1 min-h-0">
        <div className="min-w-[700px] w-full flex flex-col">
          {/* ── Header: time axis ─────────────────────────────────────────── */}
          <div className="flex flex-shrink-0 sticky top-0 z-20 bg-surface border-b border-border">
            <div
              className="flex-shrink-0 sticky left-0 z-10 bg-surface border-r border-border px-4 py-2 text-xs font-semibold uppercase tracking-wide text-muted"
              style={{ width: LABEL_WIDTH }}
            >
              Phòng họp
            </div>
            <div className="relative flex-1" style={{ height: 36 }}>
              {hours.map((h) => (
                <div
                  key={h}
                  className="absolute top-0 bottom-0 border-l border-border/60 text-[11px] text-muted pl-1 pt-1 tabular-nums"
                  style={{ left: `${((h * 60 - startMin) / totalMin) * 100}%` }}
                >
                  {String(h).padStart(2, "0")}:00
                </div>
              ))}
              <div
                className="absolute top-0 bottom-0 text-[11px] text-muted pr-1 pt-1 tabular-nums right-0 text-right"
              >
                {String(dayEndHour).padStart(2, "0")}:00
              </div>
            </div>
          </div>
          {isLoading ? (
            <div className="px-4 py-10 text-center text-sm text-muted">Đang tải lịch phòng…</div>
          ) : rooms.length === 0 ? (
            <div className="px-4 py-10 text-center text-sm text-muted">Không có phòng nào phù hợp bộ lọc.</div>
          ) : (
            rooms.map((room) => {
              const roomBookings = bookingsByRoom.get(room.id) ?? [];
              const unavailable = room.status === "Unavailable";
              const isApprovalRequired = Boolean(room.requiresApproval || room.roomType === "VIP");
              return (
                <div key={room.id} className="flex flex-shrink-0 border-b border-border last:border-b-0 group">
                  {/* Room label */}
                  <div
                    className="flex-shrink-0 sticky left-0 z-10 bg-surface border-r border-border px-2 py-2 flex flex-col justify-center gap-0"
                    style={{ width: LABEL_WIDTH, minHeight: ROW_HEIGHT }}
                  >
                    <div className="flex items-center justify-between min-w-0 gap-1">
                      <span className="text-sm font-semibold text-main truncate" title={formatRoomDisplayName(room)}>
                        {formatRoomDisplayName(room)}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 text-[11px] text-muted flex-wrap mt-0.5">
                      <span className="inline-flex justify-end items-center gap-0.5">
                        <Users size={12} aria-hidden="true" />
                        {room.capacity}
                      </span>
                      {isApprovalRequired && (
                        <span className="text-[10px] font-bold px-1 rounded bg-navy text-white flex-shrink-0">Cần duyệt</span>
                      )}
                    </div>
                  </div>

                  {/* Track */}
                  <div
                    className={cn(
                      "relative flex-1 select-none",
                      unavailable ? "bg-slate-100 dark:bg-slate-800/40 cursor-not-allowed" : "bg-emerald-50/40 dark:bg-emerald-900/10 cursor-crosshair",
                    )}
                    style={{ minHeight: ROW_HEIGHT }}
                    onMouseDown={(e) => handleTrackMouseDown(room, e)}
                    role="button"
                    tabIndex={-1}
                    aria-label={`Đặt phòng ${room.name}`}
                    title={unavailable ? "Phòng không khả dụng" : "Kéo hoặc nhấp để chọn khung giờ đặt phòng"}
                  >
                    {/* Hour gridlines */}
                    {hours.map((h) => (
                      <div
                        key={h}
                        className="absolute top-0 bottom-0 border-l border-border/40"
                        style={{ left: `${((h * 60 - startMin) / totalMin) * 100}%` }}
                      />
                    ))}

                    {/* Drag selection preview */}
                    {dragState && dragState.roomId === room.id && (() => {
                      const fromMin = Math.min(dragState.startMin, dragState.currentMin);
                      const toMin = Math.min(endMin, Math.max(dragState.startMin, dragState.currentMin) + SNAP_MINUTES);
                      const left = `${((fromMin - startMin) / totalMin) * 100}%`;
                      const width = `${((toMin - fromMin) / totalMin) * 100}%`;
                      return (
                        <div
                          className="absolute top-1 bottom-1 bg-turquoise/25 border-2 border-dashed border-turquoise rounded-md z-20 pointer-events-none flex items-center justify-center shadow-md animate-in fade-in duration-100"
                          style={{ left: `calc(${left} + 1px)`, width: `calc(${width} - 2px)` }}
                        >
                          <span className="text-[11px] font-bold text-turquoise bg-surface/90 dark:bg-slate-900/90 px-1.5 py-0.5 rounded shadow-xs tabular-nums border border-turquoise/40">
                            {fmtMin(fromMin)} – {fmtMin(toMin)}
                          </span>
                        </div>
                      );
                    })()}

                    {/* Now indicator */}
                    {nowLeft !== null && (
                      <div className="absolute top-0 bottom-0 w-px bg-red-500 z-10" style={{ left: nowLeft }}>
                        <span className="absolute -top-0.5 -left-1 w-2 h-2 rounded-full bg-red-500" />
                      </div>
                    )}

                    {/* Booking blocks */}
                    {roomBookings.map((b) => {
                      const s = new Date(b.startTime);
                      const e = new Date(b.endTime);
                      const sMin = (s.getTime() - dayMidnight.getTime()) / 60000;
                      const eMin = (e.getTime() - dayMidnight.getTime()) / 60000;
                      const cs = Math.max(sMin, startMin);
                      const ce = Math.min(eMin, endMin);
                      if (ce <= cs) return null;
                      const left = `${((cs - startMin) / totalMin) * 100}%`;
                      const width = `${((ce - cs) / totalMin) * 100}%`;
                      const isPending = b.status === "PENDING";
                      const isCompleted = b.status === "COMPLETED";
                      const style = isPending ? BLOCK_STYLES.PENDING : isCompleted ? BLOCK_STYLES.COMPLETED : BLOCK_STYLES.APPROVED;
                      const who = b.createdBy?.name ?? "—";
                      const dept = b.department?.displayName;
                      const statusLabel = isPending ? " · Chờ duyệt" : isCompleted ? " · Đã hoàn thành" : " · Đã đặt";
                      return (
                        <button
                          key={b.id}
                          type="button"
                          onMouseDown={(ev) => ev.stopPropagation()}
                          onClick={(ev) => {
                            ev.stopPropagation();
                            onSelectBooking?.(b);
                          }}
                          className={cn(
                            "absolute top-1 bottom-1 rounded-md px-2 text-left overflow-hidden transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-turquoise",
                            style,
                          )}
                          style={{ left: `calc(${left} + 1px)`, width: `calc(${width} - 2px)` }}
                          title={`${b.title}\n${fmtTime(s)} – ${fmtTime(e)}\n${who}${dept ? ` · ${dept}` : ""}${statusLabel}`}
                        >
                          <span className="block text-xs font-semibold leading-tight truncate text-white">{b.title}</span>
                          <span className="block text-[10px] leading-tight truncate opacity-90 text-white">
                            {fmtTime(s)}–{fmtTime(e)} · {who}
                          </span>
                        </button>
                      );
                    })}

                    {!unavailable && (
                      <span className="absolute right-2 top-1/2 -translate-y-1/2 opacity-0 group-hover:opacity-100 transition-opacity text-muted pointer-events-none">
                        <Plus size={16} aria-hidden="true" />
                      </span>
                    )}
                  </div>
                </div>
              );
            })
          )}

          {/* Filler for empty space */}
          {rooms.length > 0 && (
            <div className="flex flex-1 min-h-0 pointer-events-none">
              <div
                className="flex-shrink-0 sticky left-0 z-10 bg-slate-50/50 dark:bg-slate-700/30 border-r border-border"
                style={{ width: LABEL_WIDTH }}
              />
              <div className="relative flex-1 bg-slate-50/50 dark:bg-slate-700/30">
                {hours.map((h) => (
                  <div
                    key={h}
                    className="absolute top-0 bottom-0 border-l border-border/40"
                    style={{ left: `${((h * 60 - startMin) / totalMin) * 100}%` }}
                  />
                ))}
              </div>
            </div>
          )}

        </div>
      </div>
    </div>
  );
}
