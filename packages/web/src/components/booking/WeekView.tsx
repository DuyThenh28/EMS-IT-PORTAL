"use client";

import { useMemo, useState, useRef, useEffect } from "react";
import { Users } from "lucide-react";
import { cn, formatRoomDisplayName } from "@/lib/utils";
import type { Booking, Room } from "@/types";

import { sameDay, WEEKDAY_LABELS } from "@/lib/calendar-utils";

interface WeekViewProps {
  days: Date[]; // 7 (Mon→Sun)
  bookings: Booking[];
  rooms?: Room[];
  dayStartHour?: number;
  dayEndHour?: number;
  isLoading?: boolean;
  /** roomId is undefined in overview mode (user picks the room in the modal). */
  defaultRoomId?: string;
  onCreateSlot: (roomId: string | undefined, start: Date, end: Date) => void;
  onSelectBooking?: (b: Booking) => void;
  /** When true, single-room view active. */
  singleRoom?: boolean;
}

const HOUR_H = 56; // px per hour
const TIME_COL = 84; // px width for time axis & header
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

type Positioned = { b: Booking; top: number; height: number; lane: number; lanes: number };

type DisplayRoom = {
  id: string;
  name: string;
  capacity?: number;
  floor?: number | null;
  roomType?: string;
  amenities?: string[];
  status?: string;
};

/** Assign overlapping bookings to lanes within a single day column. */
function layoutDay(
  dayBookings: Booking[],
  day: Date,
  startMin: number,
  endMin: number,
  totalMin: number,
  colHeight: number,
): Positioned[] {
  const items = dayBookings
    .map((b) => {
      const s = new Date(b.startTime);
      const e = new Date(b.endTime);
      const sMin = (s.getTime() - day.getTime()) / 60000;
      const eMin = (e.getTime() - day.getTime()) / 60000;
      return { b, s: Math.max(sMin, startMin), e: Math.min(eMin, endMin) };
    })
    .filter((x) => x.e > x.s)
    .sort((a, b) => a.s - b.s);

  const laneEnds: number[] = [];
  const withLane = items.map((it) => {
    let lane = laneEnds.findIndex((end) => end <= it.s);
    if (lane === -1) {
      lane = laneEnds.length;
      laneEnds.push(it.e);
    } else {
      laneEnds[lane] = it.e;
    }
    return { ...it, lane };
  });
  const lanes = Math.max(1, laneEnds.length);

  return withLane.map((it) => ({
    b: it.b,
    top: ((it.s - startMin) / totalMin) * colHeight,
    height: Math.max(((it.e - it.s) / totalMin) * colHeight - 2, 14),
    lane: it.lane,
    lanes,
  }));
}

export function WeekView({
  days,
  bookings,
  rooms,
  dayStartHour = 7,
  dayEndHour = 18,
  isLoading = false,
  defaultRoomId,
  onCreateSlot,
  onSelectBooking,
  singleRoom = false,
}: WeekViewProps) {
  const startMin = dayStartHour * 60;
  const endMin = dayEndHour * 60;
  const totalMin = Math.max(1, endMin - startMin);
  const colHeight = (totalMin / 60) * HOUR_H;
  const hours = useMemo(
    () => Array.from({ length: dayEndHour - dayStartHour }, (_, i) => dayStartHour + i),
    [dayStartHour, dayEndHour],
  );
  const today = new Date();

  // Combine rooms from prop and bookings to ensure all rooms are discoverable
  const displayRooms = useMemo<DisplayRoom[]>(() => {
    const roomMap = new Map<string, DisplayRoom>();

    if (rooms) {
      for (const r of rooms) {
        roomMap.set(r.id, r);
      }
    }

    for (const b of bookings) {
      if (b.roomId && !roomMap.has(b.roomId)) {
        roomMap.set(b.roomId, {
          id: b.roomId,
          name: b.room?.name || `Phòng ${b.roomId}`,
        });
      }
    }

    const allRooms = Array.from(roomMap.values());

    if (defaultRoomId || singleRoom) {
      const targetId = defaultRoomId || rooms?.[0]?.id;
      if (targetId) {
        const found = allRooms.filter((r) => r.id === targetId);
        if (found.length > 0) return found;
      }
    }

    // Count bookings per room for sorting
    const roomBookingCounts = new Map<string, number>();
    for (const b of bookings) {
      if (b.roomId) {
        roomBookingCounts.set(b.roomId, (roomBookingCounts.get(b.roomId) || 0) + 1);
      }
    }

    // Sort rooms: rooms with bookings first, then rooms with 0 bookings after
    return allRooms.slice().sort((a, b) => {
      const countA = roomBookingCounts.get(a.id) || 0;
      const countB = roomBookingCounts.get(b.id) || 0;
      if (countA > 0 && countB === 0) return -1;
      if (countA === 0 && countB > 0) return 1;
      if (countA !== countB) return countB - countA;
      return a.name.localeCompare(b.name, "vi");
    });
  }, [rooms, bookings, defaultRoomId, singleRoom]);

  // Pre-calculate per-room per-day layout
  const perRoomPerDay = useMemo(() => {
    const map = new Map<string, Positioned[][]>();
    for (const room of displayRooms) {
      const roomBookings = bookings.filter((b) => b.roomId === room.id);
      const dayLayouts = days.map((day) => {
        const dayStart = new Date(day);
        dayStart.setHours(0, 0, 0, 0);
        const list = roomBookings.filter((b) => sameDay(new Date(b.startTime), dayStart));
        return layoutDay(list, dayStart, startMin, endMin, totalMin, colHeight);
      });
      map.set(room.id, dayLayouts);
    }
    return map;
  }, [displayRooms, bookings, days, startMin, endMin, totalMin, colHeight]);

  // Count total bookings per room in this week
  const roomBookingCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const b of bookings) {
      counts.set(b.roomId, (counts.get(b.roomId) || 0) + 1);
    }
    return counts;
  }, [bookings]);

  // Drag selection state
  const [dragState, setDragState] = useState<{
    roomId: string;
    day: Date;
    startMin: number;
    currentMin: number;
  } | null>(null);

  const dragRef = useRef<{
    roomId: string;
    day: Date;
    startMin: number;
    currentMin: number;
    rect: DOMRect;
  } | null>(null);

  useEffect(() => {
    function handleMouseMove(e: MouseEvent) {
      if (!dragRef.current) return;
      const { rect } = dragRef.current;
      const fraction = Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height));
      const absMin = startMin + fraction * totalMin;
      const snapped = Math.min(endMin - SNAP_MINUTES, Math.max(startMin, Math.floor(absMin / SNAP_MINUTES) * SNAP_MINUTES));
      if (snapped !== dragRef.current.currentMin) {
        dragRef.current.currentMin = snapped;
        setDragState({ ...dragRef.current });
      }
    }

    function handleMouseUp() {
      if (!dragRef.current) return;
      const { roomId, day, startMin: sMin, currentMin: cMin } = dragRef.current;
      const fromMin = Math.min(sMin, cMin);
      const toMin = Math.min(endMin, Math.max(sMin, cMin) + SNAP_MINUTES);
      const start = new Date(day);
      start.setHours(0, 0, 0, 0);
      start.setMinutes(fromMin);
      const end = new Date(day);
      end.setHours(0, 0, 0, 0);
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
  }, [startMin, endMin, totalMin, onCreateSlot]);

  function handleColumnMouseDown(roomId: string, day: Date, e: React.MouseEvent<HTMLDivElement>) {
    if (e.button !== 0) return;
    e.preventDefault();
    const rect = e.currentTarget.getBoundingClientRect();
    const fraction = Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height));
    const absMin = startMin + fraction * totalMin;
    const snapped = Math.min(endMin - SNAP_MINUTES, Math.max(startMin, Math.floor(absMin / SNAP_MINUTES) * SNAP_MINUTES));
    dragRef.current = { roomId, day, startMin: snapped, currentMin: snapped, rect };
    setDragState({ roomId, day, startMin: snapped, currentMin: snapped });
  }

  const hasBookingsThisWeek = bookings.length > 0;

  return (
    <div className="rounded-card border border-border bg-surface overflow-hidden flex flex-col h-full">
      <div className="overflow-auto flex-1">
        <div style={{ minWidth: TIME_COL + 7 * 110 }}>
          {/* Header: weekday + date (Sticky top height=48px) */}
          <div className="flex border-b border-border sticky top-0 z-30 bg-surface shadow-sm h-[48px]">
            <div
              className="flex-shrink-0 border-r border-border bg-surface flex items-center justify-center px-3 text-xs font-semibold text-muted whitespace-nowrap"
              style={{ width: TIME_COL }}
            >
              Phòng / Giờ
            </div>
            {days.map((d, i) => {
              const isToday = sameDay(d, today);
              return (
                <div
                  key={d.toISOString()}
                  className={cn(
                    "flex-1 min-w-[110px] px-2 flex flex-col justify-center text-center border-l border-border/60",
                    isToday && "bg-turquoise/10",
                  )}
                >
                  <div className="text-[11px] font-semibold uppercase text-muted leading-tight">{WEEKDAY_LABELS[i]}</div>
                  <div className={cn("text-sm font-semibold tabular-nums leading-tight", isToday ? "text-turquoise" : "text-main")}>
                    {String(d.getDate()).padStart(2, "0")}/{String(d.getMonth() + 1).padStart(2, "0")}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Body */}
          {isLoading ? (
            <div className="px-4 py-10 text-center text-sm text-muted">Đang tải lịch tuần…</div>
          ) : displayRooms.length === 0 ? (
            <div className="px-4 py-10 text-center text-sm text-muted">Không có phòng họp nào.</div>
          ) : (
            <div>
              {!hasBookingsThisWeek && !singleRoom && (
                <div className="px-4 py-2.5 bg-amber-500/10 border-b border-amber-500/20 text-xs text-amber-700 dark:text-amber-300 flex items-center justify-between">
                  <span>Chưa có lượt đặt nào trong tuần này. Hiển thị lịch tất cả phòng để bạn có thể chọn và đặt phòng.</span>
                </div>
              )}

              {displayRooms.map((room) => {
                const dayLayouts = perRoomPerDay.get(room.id) ?? [];
                const bookingCount = roomBookingCounts.get(room.id) || 0;

                return (
                  <div key={room.id} className="border-b-4 border-border/70 last:border-b-0">
                    {/* Room Header Banner (sticky top-[48px] perfectly flush) */}
                    <div className="sticky top-[48px] z-20 bg-slate-50 dark:bg-slate-900 border-y border-border px-4 py-2 flex items-center justify-between shadow-xs">
                      <div className="flex items-center gap-2 flex-wrap min-w-0">
                        <span className="font-bold text-sm text-main truncate">{formatRoomDisplayName(room)}</span>
                        {room.roomType === "VIP" && (
                          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-navy text-white flex-shrink-0">
                            Cần duyệt
                          </span>
                        )}
                        {room.capacity != null && (
                          <span className="inline-flex items-center gap-1 text-xs text-muted font-medium bg-surface px-2 py-0.5 rounded border border-border">
                            <Users size={12} aria-hidden="true" />
                            {room.capacity} chỗ
                          </span>
                        )}
                      </div>

                      <div className="text-xs font-medium flex-shrink-0">
                        {bookingCount > 0 ? (
                          <span className="px-2 py-0.5 rounded-full bg-turquoise/15 text-turquoise font-semibold">
                            {bookingCount} lượt đặt
                          </span>
                        ) : (
                          <span className="text-muted/60">Chưa có lượt đặt</span>
                        )}
                      </div>
                    </div>

                    {/* Timeline 0:00 - 24:00 grid */}
                    <div className="flex relative" style={{ height: colHeight }}>
                      {/* Time axis */}
                      <div className="flex-shrink-0 relative border-r border-border bg-surface/50" style={{ width: TIME_COL }}>
                        {hours.map((h) => (
                          <div
                            key={h}
                            className="absolute right-2 -translate-y-1/2 text-[10px] text-muted tabular-nums font-medium"
                            style={{ top: ((h * 60 - startMin) / totalMin) * colHeight }}
                          >
                            {String(h).padStart(2, "0")}:00
                          </div>
                        ))}
                        <div
                          className="absolute right-2 -translate-y-1/2 text-[10px] text-muted tabular-nums font-medium"
                          style={{ top: colHeight }}
                        >
                          {String(dayEndHour).padStart(2, "0")}:00
                        </div>
                      </div>

                      {/* Day columns for this room */}
                      {days.map((day, di) => {
                        const dayPositions = dayLayouts[di] || [];
                        return (
                          <div
                            key={day.toISOString()}
                            className="flex-1 min-w-[110px] relative border-l border-border/60 cursor-crosshair select-none bg-surface hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
                            onMouseDown={(e) => handleColumnMouseDown(room.id, day, e)}
                            role="button"
                            tabIndex={-1}
                            title={`Kéo hoặc nhấp để chọn khung giờ đặt ${room.name}`}
                          >
                            {/* Hour gridlines */}
                            {hours.map((h) => (
                              <div
                                key={h}
                                className="absolute left-0 right-0 border-t border-border/40"
                                style={{ top: ((h * 60 - startMin) / totalMin) * colHeight }}
                              />
                            ))}
                            <div
                              className="absolute left-0 right-0 border-t border-border/40"
                              style={{ top: colHeight }}
                            />

                            {/* Drag selection preview */}
                            {dragState && dragState.roomId === room.id && sameDay(dragState.day, day) && (() => {
                              const fromMin = Math.min(dragState.startMin, dragState.currentMin);
                              const toMin = Math.min(endMin, Math.max(dragState.startMin, dragState.currentMin) + SNAP_MINUTES);
                              const top = ((fromMin - startMin) / totalMin) * colHeight;
                              const height = ((toMin - fromMin) / totalMin) * colHeight;
                              return (
                                <div
                                  className="absolute left-1 right-1 bg-turquoise/25 border-2 border-dashed border-turquoise rounded-md z-20 pointer-events-none flex flex-col items-center justify-center p-1 text-center shadow-md animate-in fade-in duration-100"
                                  style={{ top, height: Math.max(height - 2, 14) }}
                                >
                                  <span className="text-[10px] font-bold text-turquoise bg-surface/95 dark:bg-slate-900/95 px-1.5 py-0.5 rounded shadow-xs tabular-nums border border-turquoise/40 leading-none">
                                    {fmtMin(fromMin)} – {fmtMin(toMin)}
                                  </span>
                                </div>
                              );
                            })()}

                            {/* Booking blocks */}
                            {dayPositions.map(({ b, top, height, lane, lanes }) => {
                              const isPending = b.status === "PENDING";
                              const isCompleted = b.status === "COMPLETED";
                              const style = isPending ? BLOCK_STYLES.PENDING : isCompleted ? BLOCK_STYLES.COMPLETED : BLOCK_STYLES.APPROVED;
                              const s = new Date(b.startTime);
                              const e = new Date(b.endTime);
                              const widthPct = 100 / lanes;
                              const statusLabel = isPending ? "Chờ duyệt" : isCompleted ? "Đã hoàn thành" : "Đã đặt";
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
                                    "absolute rounded-md px-2.5 py-1 text-left overflow-hidden transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-turquoise z-10 flex items-center gap-2",
                                    style,
                                  )}
                                  style={{
                                    top,
                                    height,
                                    left: `calc(${lane * widthPct}% + 1px)`,
                                    width: `calc(${widthPct}% - 2px)`,
                                  }}
                                  title={`${b.title}\n${fmtTime(s)}–${fmtTime(e)}${b.createdBy?.name ? `\nNgười đặt: ${b.createdBy.name}` : ""}\nTrạng thái: ${statusLabel}`}
                                >
                                  <span className="text-xs font-bold leading-none flex-shrink-0 text-white">
                                    {fmtTime(s)}
                                  </span>
                                  {b.title && (
                                    <span className="text-xs leading-none truncate text-white font-medium">
                                      {b.title}
                                    </span>
                                  )}
                                </button>
                              );
                            })}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

      </div>
    </div>
  );
}
