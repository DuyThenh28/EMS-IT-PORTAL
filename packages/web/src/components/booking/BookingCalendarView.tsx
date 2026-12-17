"use client";
import { useMemo, useState, useEffect } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import {
  ChevronLeft,
  ChevronRight,
  Plus,
  Users,
  MapPin,
  AlertTriangle,
  Check,
  X,
  Coffee,
  XCircle,
  ChevronDown,
  RotateCcw,
  Search,
  Filter,
  CheckSquare,
  Square,
  Sparkles,
  QrCode,
  CheckCircle2,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { cn, formatRoomDisplayName } from "@/lib/utils";
import { TopBar } from "@/components/layout/TopBar";
import { CalendarRequestModal } from "@/components/requests/CalendarRequestModal";
import { useRooms, useBookings } from "@/hooks/useRoomBookings";
import {
  type ViewMode,
  addDays,
  addMonths,
  startOfDay,
  startOfWeek,
  weekDays,
  monthGridDays,
  rangeForView,
  isoDateInput,
} from "@/lib/calendar-utils";
import { RoomTimelineCalendar } from "@/components/booking/RoomTimelineCalendar";
import { WeekView } from "@/components/booking/WeekView";
import { MonthView } from "@/components/booking/MonthView";
import { RoomQrModal } from "@/components/booking/RoomQrModal";
import { Modal } from "@/components/ui/Modal";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Button } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";
import { type Booking, type Room } from "@/types";

const MODES: { value: ViewMode; label: string }[] = [
  { value: "day", label: "Ngày" },
  { value: "week", label: "Tuần" },
  { value: "month", label: "Tháng" },
];



const ROOM_TYPE_OPTIONS = [
  { value: "Normal", label: "Thường" },
  { value: "VIP", label: "Cần duyệt" },
];

function fmtShort(d: Date): string {
  return d.toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric" });
}

export function BookingCalendarView() {
  const { data: session } = useSession();
  const { toast } = useToast();
  const router = useRouter();
  const [modalOpen, setModalOpen] = useState(false);
  const [editRequest, setEditRequest] = useState<Booking | null>(null);
  const [qrModalOpen, setQrModalOpen] = useState(false);
  const [qrSelectedRoom, setQrSelectedRoom] = useState<Room | null>(null);
  const userId = session?.user?.id;
  const role = String(session?.user?.role ?? "").toUpperCase();
  const isAdmin = role === "ADMIN" || role === "IT" || role.includes("ADMIN");
  const userEmail = session?.user?.email?.toLowerCase() || "";
  const approverList = process.env.NEXT_PUBLIC_ROOM_APPROVER_EMAILS
    ? process.env.NEXT_PUBLIC_ROOM_APPROVER_EMAILS.split(",").map((e: string) => e.trim().toLowerCase())
    : ["it@coteccons.vn"];
  const isRoomApprover = isAdmin || approverList.includes(userEmail);
  const canViewBooking = (selected: any) => isRoomApprover || session?.user?.id === selected?.createdById;

  const [mode, setMode] = useState<ViewMode>("day");
  const [date, setDate] = useState<Date>(() => startOfDay(new Date()));

  // ── Multi-select & Capacity filter states ────────────────────────────
  const [capacityMin, setCapacityMin] = useState<number>(0);
  const [capacityMax, setCapacityMax] = useState<number>(250);
  const [selectedRoomTypes, setSelectedRoomTypes] = useState<string[]>([]);
  const [selectedRoomIds, setSelectedRoomIds] = useState<string[]>([]);
  const [selectedAmenities, setSelectedAmenities] = useState<string[]>([]);
  const [roomSearch, setRoomSearch] = useState<string>("");

  const [openPopover, setOpenPopover] = useState<"capacity" | "roomType" | "room" | "amenity" | null>(null);

  // Close popover when clicking outside
  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      const target = e.target as HTMLElement;
      if (!target.closest(".filter-popover-container")) {
        setOpenPopover(null);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // Fetch all rooms (client-side multi-filtering)
  const { rooms, isLoading: roomsLoading, error: roomsError, mutate: refetchRooms } = useRooms();

  // Range label per mode & fetch bookings
  const range = useMemo(() => rangeForView(mode, date), [mode, date]);
  const {
    bookings,
    isLoading: bookingsLoading,
    error: bookingsError,
    updateBookingStatus,
    mutate: refetchBookings,
  } = useBookings(range.from.toISOString(), range.to.toISOString());

  const loadError = roomsError || bookingsError;

  // Filtered rooms logic
  const displayedRooms = useMemo(() => {
    return rooms.filter((room) => {
      // 1. Capacity filter
      const roomCap = typeof room.capacity === "number" ? room.capacity : 0;
      if (roomCap < capacityMin || (capacityMax < 250 && roomCap > capacityMax)) return false;

      // 2. Room type multi-select ("VIP" = Cần duyệt, "Normal" = Thường)
      if (selectedRoomTypes.length > 0) {
        const effectiveType = room.requiresApproval || room.roomType === "VIP" ? "VIP" : "Normal";
        if (!selectedRoomTypes.includes(effectiveType)) return false;
      }

      // 3. Room ID multi-select
      if (selectedRoomIds.length > 0) {
        if (!selectedRoomIds.includes(room.id)) return false;
      }

      // 4. Amenities multi-select (must match ALL selected amenities)
      if (selectedAmenities.length > 0) {
        const roomAmenities = room.amenities || [];
        const matchesAll = selectedAmenities.every((a) => roomAmenities.includes(a));
        if (!matchesAll) return false;
      }

      return true;
    });
  }, [rooms, capacityMin, capacityMax, selectedRoomTypes, selectedRoomIds, selectedAmenities]);

  // Bookings filtered by currently displayed rooms
  const viewBookings = useMemo(() => {
    const roomSet = new Set(displayedRooms.map((r) => r.id));
    return bookings.filter((b) => roomSet.has(b.roomId));
  }, [bookings, displayedRooms]);

  // Check active filters
  const hasActiveFilters = Boolean(
    capacityMin > 0 ||
    capacityMax < 250 ||
    selectedRoomTypes.length > 0 ||
    selectedRoomIds.length > 0 ||
    selectedAmenities.length > 0
  );

  const resetFilters = () => {
    setCapacityMin(0);
    setCapacityMax(250);
    setSelectedRoomTypes([]);
    setSelectedRoomIds([]);
    setSelectedAmenities([]);
    setRoomSearch("");
    setOpenPopover(null);
  };

  // Booking modal state
  const [defaults, setDefaults] = useState<{ roomId?: string; start?: Date; end?: Date }>({});
  const [initialConfirmLunch, setInitialConfirmLunch] = useState(false);
  const [pendingLunchSlot, setPendingLunchSlot] = useState<{ roomId?: string; start: Date; end: Date } | null>(null);
  const initialRoomId = defaults.roomId;
  const initialStartDate = defaults.start;
  const initialEndDate = defaults.end;

  // Booking detail state
  const [selected, setSelected] = useState<Booking | null>(null);
  const [acting, setActing] = useState(false);
  const [rejectDialogOpen, setRejectDialogOpen] = useState(false);
  const [cancelDialogOpen, setCancelDialogOpen] = useState(false);

  function checkIsLunchSlotOverlap(start?: Date, end?: Date): boolean {
    if (!start || !end) return false;
    const sMin = start.getHours() * 60 + start.getMinutes();
    let eMin = end.getHours() * 60 + end.getMinutes();
    if (eMin === 0 && end.getTime() > start.getTime()) {
      eMin = 24 * 60;
    } else if (end.toDateString() !== start.toDateString() && end.getTime() > start.getTime()) {
      eMin += 24 * 60;
    }
    return sMin < 780 && eMin > 720;
  }

  function openCreate(rid?: string, start?: Date, end?: Date) {
    if (start && end && checkIsLunchSlotOverlap(start, end)) {
      setPendingLunchSlot({ roomId: rid, start, end });
      return;
    }
    setDefaults({ roomId: rid, start, end });
    setInitialConfirmLunch(false);
    setEditRequest(null);
    setModalOpen(true);
  }

  function handleConfirmLunchSlot(agree: boolean) {
    if (!pendingLunchSlot) return;
    const { roomId, start, end } = pendingLunchSlot;
    if (agree) {
      setDefaults({ roomId, start, end });
      setInitialConfirmLunch(true);
    } else {
      // Lùi giờ lại đến 12h trưa
      const newEnd = new Date(start);
      newEnd.setHours(12, 0, 0, 0);
      let newStart = new Date(start);
      if (newStart.getHours() >= 12) {
        newStart.setHours(11, 0, 0, 0);
      }
      setDefaults({ roomId, start: newStart, end: newEnd });
      setInitialConfirmLunch(false);
    }
    setPendingLunchSlot(null);
    setEditRequest(null);
    setModalOpen(true);
  }

  function shift(dir: -1 | 1) {
    setDate((prev) => (mode === "day" ? addDays(prev, dir) : mode === "week" ? addDays(prev, 7 * dir) : addMonths(prev, dir)));
  }

  function goToday() {
    setDate(startOfDay(new Date()));
  }

  async function act(status: "APPROVED" | "REJECTED" | "CANCELLED", reason?: string) {
    if (!selected) return;
    setActing(true);
    try {
      await updateBookingStatus(selected.id, status, reason);
      toast(status === "CANCELLED" ? "Đã hủy lượt đặt" : status === "APPROVED" ? "Đã duyệt" : "Đã từ chối", "success");
      setRejectDialogOpen(false);
      setCancelDialogOpen(false);
      setSelected(null);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Thao tác thất bại", "error");
    } finally {
      setActing(false);
    }
  }

  const rangeLabel = useMemo(() => {
    if (mode === "day") return date.toLocaleDateString("vi-VN", { weekday: "long", day: "2-digit", month: "2-digit", year: "numeric" });
    if (mode === "week") {
      const s = startOfWeek(date);
      return `${fmtShort(s)} – ${fmtShort(addDays(s, 6))}`;
    }
    return `Tháng ${date.getMonth() + 1}/${date.getFullYear()}`;
  }, [mode, date]);

  const loading = roomsLoading || bookingsLoading;

  // Rooms list for popover filtering
  const searchableRooms = useMemo(() => {
    if (!roomSearch.trim()) return rooms;
    const query = roomSearch.toLowerCase();
    return rooms.filter((r) => formatRoomDisplayName(r).toLowerCase().includes(query));
  }, [rooms, roomSearch]);

  return (
    <div className="flex flex-col h-full overflow-hidden bg-app">
      <TopBar title="Lịch phòng họp">
        <div className="flex items-center gap-3 whitespace-nowrap">
          <div
            role="group"
            aria-label="Chuyển trang"
            className="flex items-center rounded-lg border border-border bg-app overflow-hidden"
          >
            <Link href="/booking" className="flex items-center gap-1.5 px-3 h-8 text-[12px] font-medium transition-all bg-navy text-white">
              Lịch phòng họp
            </Link>
            <Link href="/booking/requests" className="flex items-center gap-1.5 px-3 h-8 text-[12px] font-medium transition-all text-muted hover:text-main hover:bg-muted/5">
              Yêu cầu đặt phòng
            </Link>
          </div>
          <button
            type="button"
            onClick={() => { setEditRequest(null); setModalOpen(true); }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-navy hover:bg-navy/90 text-white rounded-md text-xs font-semibold transition-colors shadow-sm"
          >
            <Plus size={14} />
            <span>Đặt phòng họp</span>
          </button>
        </div>
      </TopBar>

      <div className="flex-1 overflow-hidden p-4 md:p-6 lg:p-8 max-w-[95%] w-full mx-auto flex flex-col min-h-0">

        {/* Toolbar */}
        <div className="flex flex-wrap items-center gap-3 mb-4">
          {/* View mode toggle */}
          <div className="inline-flex rounded-lg border border-border bg-surface p-0.5" role="tablist" aria-label="Chế độ xem">
            {MODES.map((m) => (
              <button
                key={m.value}
                type="button"
                role="tab"
                aria-selected={mode === m.value}
                onClick={() => setMode(m.value)}
                className={cn(
                  "px-3 py-1.5 text-sm font-medium rounded-md transition-colors",
                  mode === m.value ? "bg-turquoise text-navy shadow-sm" : "text-muted hover:text-main",
                )}
              >
                {m.label}
              </button>
            ))}
          </div>

          {/* Prev / Next */}
          <div className="inline-flex items-center gap-1 rounded-lg border border-border bg-surface p-1">
            <button type="button" onClick={() => shift(-1)} aria-label="Trước" className="p-1.5 rounded-md text-muted hover:bg-muted/10 hover:text-main">
              <ChevronLeft size={16} />
            </button>
            <button type="button" onClick={() => shift(1)} aria-label="Sau" className="p-1.5 rounded-md text-muted hover:bg-muted/10 hover:text-main">
              <ChevronRight size={16} />
            </button>
          </div>
          <Button variant="ghost" size="sm" onClick={goToday}>
            Hôm nay
          </Button>

          {/* Quick date jump */}
          <input
            type="date"
            value={isoDateInput(date)}
            onChange={(e) => {
              const d = new Date(e.target.value);
              if (!Number.isNaN(d.getTime())) setDate(startOfDay(d));
            }}
            className="rounded-lg border border-border bg-surface px-2 py-1.5 text-sm text-main focus:outline-none focus-visible:ring-2 focus-visible:ring-turquoise"
            aria-label="Chọn ngày"
          />

          {/* Current range label */}
          <span className="text-sm font-semibold text-main capitalize">{rangeLabel}</span>

          {/* ── FILTER BAR (Multi-select & Capacity) ────────────────────────────── */}
          <div className="ml-auto flex items-center gap-2 flex-wrap">

            {/* 5. Reset All Filters Button */}
            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-muted hover:text-main hover:bg-muted/10 hover:border-muted rounded-lg transition-colors cursor-pointer"
                title="Đặt lại bộ lọc"
              >
                <X size={13} />
                <span>Xóa lọc</span>
              </button>
            )}

            {/* 1. Sức chứa Popover */}
            <div className="relative filter-popover-container">
              <button
                type="button"
                onClick={() => setOpenPopover(openPopover === "capacity" ? null : "capacity")}
                className={cn(
                  "inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border transition-all cursor-pointer shadow-xs",
                  capacityMin > 0 || capacityMax < 250
                    ? "bg-turquoise/15 text-navy border-turquoise dark:bg-turquoise/20 dark:text-cyan-300"
                    : "bg-surface text-main border-border hover:bg-muted/10"
                )}
              >
                <Users size={14} className="shrink-0 text-muted" />
                <span className="w-full min-w-[80px] text-center tabular-nums">
                  {capacityMin > 0 || capacityMax < 250
                    ? `Sức chứa: ${capacityMin} - ${capacityMax}`
                    : "Sức chứa"}
                </span>
                <ChevronDown size={13} className="shrink-0 text-muted" />
              </button>

              {openPopover === "capacity" && (
                <div className="absolute right-0 mt-1.5 w-72 p-4 bg-surface border border-border rounded-xl shadow-lg z-50 text-xs space-y-4">
                  <div className="font-semibold text-main flex items-center justify-between border-b border-border pb-2">
                    <span>Lọc theo sức chứa</span>
                    <button
                      type="button"
                      onClick={() => { setCapacityMin(0); setCapacityMax(250); }}
                      className="text-[11px] text-turquoise hover:underline"
                    >
                      Đặt lại
                    </button>
                  </div>

                  <div className="px-1 pt-2 pb-4">
                    <div className="relative h-6 flex items-center">
                      {/* Track background */}
                      <div className="absolute w-full h-1.5 bg-slate-200 dark:bg-slate-700 rounded-full" />
                      {/* Active Track */}
                      <div
                        className="absolute h-1.5 bg-teal-500 rounded-full"
                        style={{
                          left: `${(capacityMin / 250) * 100}%`,
                          right: `${100 - (capacityMax / 250) * 100}%`
                        }}
                      />

                      {/* Min slider */}
                      <input
                        type="range"
                        min="0"
                        max="250"
                        value={capacityMin}
                        onChange={(e) => setCapacityMin(Math.min(Number(e.target.value), capacityMax - 1))}
                        className="absolute w-full appearance-none bg-transparent pointer-events-none [&::-webkit-slider-thumb]:pointer-events-auto [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-4 [&::-webkit-slider-thumb]:h-4 [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-white [&::-webkit-slider-thumb]:border-2 [&::-webkit-slider-thumb]:border-teal-600 [&::-webkit-slider-thumb]:cursor-pointer [&::-webkit-slider-thumb]:shadow-md z-20"
                      />
                      {/* Max slider */}
                      <input
                        type="range"
                        min="0"
                        max="250"
                        value={capacityMax}
                        onChange={(e) => setCapacityMax(Math.max(Number(e.target.value), capacityMin + 1))}
                        className="absolute w-full appearance-none bg-transparent pointer-events-none [&::-webkit-slider-thumb]:pointer-events-auto [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-4 [&::-webkit-slider-thumb]:h-4 [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-white [&::-webkit-slider-thumb]:border-2 [&::-webkit-slider-thumb]:border-teal-600 [&::-webkit-slider-thumb]:cursor-pointer [&::-webkit-slider-thumb]:shadow-md z-30"
                      />
                    </div>
                  </div>

                  <div className="flex items-center gap-3">
                    <div className="flex-1 space-y-1">
                      <label className="text-[11px] font-medium text-muted block">Từ (người)</label>
                      <input
                        type="number"
                        min="0"
                        max={capacityMax}
                        value={capacityMin}
                        onChange={(e) => setCapacityMin(Math.min(Number(e.target.value), capacityMax))}
                        className="w-full px-2.5 py-1.5 border border-border rounded-lg bg-app text-main text-xs focus:ring-1 focus:ring-turquoise outline-none"
                      />
                    </div>
                    <div className="text-muted mt-5">-</div>
                    <div className="flex-1 space-y-1">
                      <label className="text-[11px] font-medium text-muted block">Đến (người)</label>
                      <input
                        type="number"
                        min={capacityMin}
                        max="250"
                        value={capacityMax}
                        onChange={(e) => setCapacityMax(Math.max(Number(e.target.value), capacityMin))}
                        className="w-full px-2.5 py-1.5 border border-border rounded-lg bg-app text-main text-xs focus:ring-1 focus:ring-turquoise outline-none"
                      />
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* 2. Loại phòng Multi-Select Popover */}
            <div className="relative filter-popover-container">
              <button
                type="button"
                onClick={() => setOpenPopover(openPopover === "roomType" ? null : "roomType")}
                className={cn(
                  "inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border transition-all cursor-pointer shadow-xs",
                  selectedRoomTypes.length > 0
                    ? "bg-turquoise/15 text-navy border-turquoise dark:bg-turquoise/20 dark:text-cyan-300"
                    : "bg-surface text-main border-border hover:bg-muted/10"
                )}
              >
                <Filter size={14} className="shrink-0 text-muted" />
                <span>
                  {selectedRoomTypes.length === 0
                    ? "Loại phòng"
                    : selectedRoomTypes.length === 1
                      ? ROOM_TYPE_OPTIONS.find((t) => t.value === selectedRoomTypes[0])?.label
                      : `Loại phòng (${selectedRoomTypes.length})`}
                </span>
                <ChevronDown size={13} className="shrink-0 text-muted" />
              </button>

              {openPopover === "roomType" && (
                <div className="absolute right-0 mt-1.5 w-52 p-3 bg-surface border border-border rounded-xl shadow-lg z-50 text-xs space-y-2">
                  <div className="font-semibold text-main flex items-center justify-between border-b border-border pb-1.5">
                    <span>Loại phòng</span>
                    <button
                      type="button"
                      onClick={() => setSelectedRoomTypes([])}
                      className="text-[11px] text-turquoise hover:underline"
                    >
                      Bỏ chọn
                    </button>
                  </div>

                  {ROOM_TYPE_OPTIONS.map((opt) => {
                    const checked = selectedRoomTypes.includes(opt.value);
                    return (
                      <label
                        key={opt.value}
                        className="flex items-center gap-2 p-1.5 rounded hover:bg-muted/10 cursor-pointer text-main"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => {
                            setSelectedRoomTypes((prev) =>
                              checked ? prev.filter((t) => t !== opt.value) : [...prev, opt.value]
                            );
                          }}
                          className="rounded border-border text-turquoise focus:ring-turquoise accent-teal-600"
                        />
                        <span>{opt.label}</span>
                      </label>
                    );
                  })}
                </div>
              )}
            </div>

            {/* 3. Chọn phòng Multi-Select Popover */}
            <div className="relative filter-popover-container">
              <button
                type="button"
                onClick={() => setOpenPopover(openPopover === "room" ? null : "room")}
                className={cn(
                  "inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border transition-all cursor-pointer shadow-xs max-w-[200px] truncate",
                  selectedRoomIds.length > 0
                    ? "bg-turquoise/15 text-navy border-turquoise dark:bg-turquoise/20 dark:text-cyan-300"
                    : "bg-surface text-main border-border hover:bg-muted/10"
                )}
              >
                <MapPin size={14} className="shrink-0 text-muted" />
                <span className="truncate">
                  {selectedRoomIds.length === 0
                    ? "Tất cả phòng"
                    : selectedRoomIds.length === 1
                      ? formatRoomDisplayName(rooms.find((r) => r.id === selectedRoomIds[0]))
                      : `Phòng họp (${selectedRoomIds.length})`}
                </span>
                <ChevronDown size={13} className="shrink-0 text-muted" />
              </button>

              {openPopover === "room" && (
                <div className="absolute right-0 mt-1.5 w-64 p-3 bg-surface border border-border rounded-xl shadow-lg z-50 text-xs space-y-2">
                  <div className="font-semibold text-main flex items-center justify-between border-b border-border pb-1.5">
                    <span>Chọn phòng</span>
                    <div className="flex items-center gap-2 text-[11px]">
                      <button
                        type="button"
                        onClick={() => setSelectedRoomIds(rooms.map((r) => r.id))}
                        className="text-turquoise hover:underline"
                      >
                        Tất cả
                      </button>
                      <span className="text-muted">•</span>
                      <button
                        type="button"
                        onClick={() => setSelectedRoomIds([])}
                        className="text-turquoise hover:underline"
                      >
                        Bỏ chọn
                      </button>
                    </div>
                  </div>

                  <div className="relative">
                    <Search size={13} className="absolute left-2.5 top-2 text-muted" />
                    <input
                      type="text"
                      placeholder="Tìm theo tên phòng..."
                      value={roomSearch}
                      onChange={(e) => setRoomSearch(e.target.value)}
                      className="w-full pl-8 pr-2.5 py-1 border border-border rounded-lg bg-app text-main text-xs outline-none focus:ring-1 focus:ring-turquoise"
                    />
                  </div>

                  <div className="max-h-48 overflow-y-auto space-y-1 pr-1">
                    {searchableRooms.map((r) => {
                      const checked = selectedRoomIds.includes(r.id);
                      return (
                        <label
                          key={r.id}
                          className="flex items-center justify-between gap-2 p-1.5 rounded hover:bg-muted/10 cursor-pointer text-main"
                        >
                          <div className="flex items-center gap-2 min-w-0 flex-1">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => {
                                setSelectedRoomIds((prev) =>
                                  checked ? prev.filter((id) => id !== r.id) : [...prev, r.id]
                                );
                              }}
                              className="rounded border-border text-turquoise focus:ring-turquoise accent-teal-600 shrink-0"
                            />
                            <span className="truncate">{formatRoomDisplayName(r)}</span>
                          </div>
                          <span className="text-[10px] text-muted shrink-0">({r.capacity} chỗ)</span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>

        </div>

        {/* Error banner */}
        {loadError && (
          <div className="mb-4 flex items-center justify-between gap-3 rounded-lg bg-red-50 text-red-700 ring-1 ring-red-200 px-4 py-3 text-sm">
            <span className="flex items-center gap-2">
              <AlertTriangle size={16} aria-hidden="true" />
              {loadError.message || "Không tải được dữ liệu lịch phòng."}
            </span>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                void refetchRooms();
                void refetchBookings();
              }}
            >
              Thử lại
            </Button>
          </div>
        )}

        {/* View body */}
        {mode === "day" && (
          <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
            <RoomTimelineCalendar
              rooms={displayedRooms}
              bookings={bookings}
              date={date}
              dayStartHour={7}
              dayEndHour={18}
              isLoading={loading}
              onCreateSlot={openCreate}
              onSelectBooking={setSelected}
            />
          </div>
        )}
        {mode === "week" && (
          <WeekView
            days={weekDays(date)}
            bookings={viewBookings}
            rooms={displayedRooms}
            dayStartHour={7}
            dayEndHour={18}
            isLoading={loading}
            defaultRoomId={selectedRoomIds.length === 1 ? selectedRoomIds[0] : undefined}
            singleRoom={selectedRoomIds.length === 1}
            onCreateSlot={openCreate}
            onSelectBooking={setSelected}
          />
        )}
        {mode === "month" && (
          <div className="overflow-auto flex-1 flex flex-col min-h-0">
            <MonthView
              monthDate={date}
              cells={monthGridDays(date)}
              bookings={viewBookings}
              isLoading={loading}
              onSelectDay={(day) => {
                setDate(startOfDay(day));
                setMode("day");
              }}
            />
          </div>
        )}

        {/* Detail modal */}
        <Modal open={Boolean(selected)} onClose={() => { setSelected(null); setRejectDialogOpen(false); setCancelDialogOpen(false); }} title="Chi tiết lượt đặt">
          {selected && (
            <div className="space-y-3 text-sm">
              <h3 className="text-base font-semibold text-main">{selected.title}</h3>
              <dl className="space-y-2">
                <div className="flex gap-2">
                  <dt className="w-24 text-muted flex-shrink-0">Phòng</dt>
                  <dd className="text-main flex items-center gap-1">
                    <MapPin size={14} aria-hidden="true" />
                    {formatRoomDisplayName(selected.room || rooms.find((r) => r.id === selected.roomId))}
                  </dd>
                </div>
                <div className="flex gap-2">
                  <dt className="w-24 text-muted flex-shrink-0">Thời gian</dt>
                  <dd className="text-main">
                    {new Date(selected.startTime).toLocaleString("vi-VN", { dateStyle: "short", timeStyle: "short" })} –{" "}
                    {new Date(selected.endTime).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })}
                  </dd>
                </div>
                <div className="flex gap-2">
                  <dt className="w-24 text-muted flex-shrink-0">Người đặt</dt>
                  <dd className="text-main flex items-center gap-1.5 flex-wrap">
                    <span>{selected.createdBy?.name ?? "—"}</span>
                    {selected.createdBy?.email && (
                      <a
                        href={`https://teams.microsoft.com/l/chat/0/0?users=${selected.createdBy.email}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-xs text-turquoise hover:underline inline-flex"
                        title="Chat qua Teams"
                      >
                        ({selected.createdBy.email})
                      </a>
                    )}
                  </dd>
                </div>
                {selected.department?.displayName && (
                  <div className="flex gap-2">
                    <dt className="w-24 text-muted flex-shrink-0">Phòng ban</dt>
                    <dd className="text-main">{selected.department.displayName}</dd>
                  </div>
                )}
                {selected.attendeesNumber != null && (
                  <div className="flex gap-2">
                    <dt className="w-24 text-muted flex-shrink-0">Tham dự</dt>
                    <dd className="text-main">{selected.attendeesNumber} người</dd>
                  </div>
                )}
                {selected.purpose && (
                  <div className="flex gap-2">
                    <dt className="w-24 text-muted flex-shrink-0">Mục đích</dt>
                    <dd className="text-main whitespace-pre-wrap">{selected.purpose}</dd>
                  </div>
                )}
                {checkIsLunchSlotOverlap(new Date(selected.startTime), new Date(selected.endTime)) && (
                  <div className="flex gap-2 items-center">
                    <dt className="w-24 text-muted flex-shrink-0">Khung giờ</dt>
                    <dd>
                      <span className="text-xs font-semibold px-2 py-0.5 rounded bg-amber-100 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300 border border-amber-200 dark:border-amber-800 inline-flex items-center gap-1.5 shadow-sm">
                        <AlertTriangle size={13} className="shrink-0 text-amber-700 dark:text-amber-400" />
                        <span>Họp xuyên trưa (12:00 - 13:00)</span>
                      </span>
                    </dd>
                  </div>
                )}
                {(() => {
                  const room = rooms.find((r) => r.id === selected.roomId) || selected.room;
                  const isTeabreakRoom = room?.allowTeabreak === true || selected.room?.allowTeabreak === true;
                  if (!isTeabreakRoom) return null;
                  const hasTeabreak = Boolean(selected.isTeabreakRequested || selected.requiresTeabreak);

                  return (
                    <div className="flex gap-2 items-start">
                      <dt className="w-24 text-muted flex-shrink-0 pt-0.5">Teabreak</dt>
                      <dd>
                        {hasTeabreak ? (
                          <span className="text-xs font-semibold px-2 py-0.5 rounded bg-amber-100 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300 border border-amber-200 dark:border-amber-800 inline-flex items-center gap-1.5 shadow-sm">
                            <Coffee size={13} className="shrink-0 text-amber-700 dark:text-amber-400" />
                            <span>Có yêu cầu Teabreak</span>
                          </span>
                        ) : (
                          <span className="text-xs font-medium text-main">Không</span>
                        )}
                      </dd>
                    </div>
                  );
                })()}
                <div className="flex gap-2">
                  <dt className="w-24 text-muted flex-shrink-0">Trạng thái</dt>
                  {selected.status === "PENDING" ? (
                    <dd className="text-orange-500 font-semibold">Chờ duyệt</dd>
                  ) : selected.status === "REJECTED" ? (
                    <dd className="text-red-500 font-semibold">Bị từ chối</dd>
                  ) : selected.status === "CANCELLED" ? (
                    <dd className="text-red-500 font-semibold">Đã hủy</dd>
                  ) : selected.status === "COMPLETED" ? (
                    <dd className="text-blue-600 dark:text-blue-400 font-semibold">Đã hoàn thành</dd>
                  ) : (
                    <dd className="text-emerald-600 font-semibold">Đã đặt</dd>
                  )}
                </div>
                {Boolean((selected as any).checkedInAt) && (
                  <div className="flex gap-2 items-center">
                    <dt className="w-24 text-muted flex-shrink-0">Check-in</dt>
                    <dd className="text-xs font-semibold px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 inline-flex items-center gap-1.5">
                      <CheckCircle2 size={13} className="text-emerald-600 dark:text-emerald-400" />
                      <span>Đã check-in lúc {new Date((selected as any).checkedInAt).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })}</span>
                    </dd>
                  </div>
                )}
                {selected.status === "REJECTED" && selected.rejectReason && (
                  <div className="flex gap-2">
                    <dt className="w-24 text-muted flex-shrink-0">Lý do từ chối</dt>
                    <dd className="text-red-600 font-medium whitespace-pre-wrap">{selected.rejectReason}</dd>
                  </div>
                )}
                {selected.status === "CANCELLED" && selected.rejectReason && (
                  <div className="flex gap-2">
                    <dt className="w-24 text-muted flex-shrink-0">Lý do hủy phòng</dt>
                    <dd className="text-red-600 font-medium whitespace-pre-wrap">{selected.rejectReason}</dd>
                  </div>
                )}
              </dl>

              {((isRoomApprover || session?.user?.id === selected.createdById) && selected.status !== "CANCELLED" && selected.status !== "REJECTED" && selected.status !== "COMPLETED") ? (
                <div className="flex items-center justify-end gap-2 pt-3 border-t border-border">
                  {isRoomApprover && selected.status === "PENDING" && (
                    <button
                      type="button"
                      disabled={acting}
                      onClick={() => act("APPROVED")}
                      className="py-1.5 px-3 bg-emerald-600 hover:bg-emerald-700 text-white rounded-md text-xs font-semibold transition-colors disabled:opacity-50 flex items-center gap-1 shadow-sm"
                    >
                      <Check size={14} />
                      <span>Phê duyệt</span>
                    </button>
                  )}

                  {isRoomApprover && selected.status === "PENDING" && (
                    <button
                      type="button"
                      disabled={acting}
                      onClick={() => setRejectDialogOpen(true)}
                      className="py-1.5 px-3 bg-orange-500 hover:bg-orange-600 text-white rounded-md text-xs font-semibold transition-colors disabled:opacity-50 flex items-center gap-1 shadow-sm"
                    >
                      <XCircle size={14} />
                      <span>Từ chối</span>
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={acting}
                    onClick={() => setCancelDialogOpen(true)}
                    className="py-1.5 px-3 bg-red-600 hover:bg-red-700 text-white rounded-md text-xs font-semibold transition-colors disabled:opacity-50 flex items-center gap-1 shadow-sm"
                  >
                    <X size={14} />
                    <span>Hủy phòng</span>
                  </button>
                  
                  {canViewBooking(selected) && (
                    <Link
                      href={`/booking/requests?id=${selected.id}`}
                      className="py-1.5 px-3 bg-navy hover:bg-navy/90 text-white rounded-md text-xs font-semibold transition-colors"
                    >
                      Xem chi tiết
                    </Link>
                  )}
                </div>
              ) : canViewBooking(selected) ? (
                <div className="flex items-center justify-end gap-2 pt-3 border-t border-border">
                  <Link
                    href={`/booking/requests?id=${selected.id}`}
                    className="py-1.5 px-3 bg-navy hover:bg-navy/90 text-white rounded-md text-xs font-semibold transition-colors"
                  >
                    Xem chi tiết
                  </Link>
                </div>
              ) : null}
            </div>
          )}
        </Modal>

        <ConfirmDialog
          open={rejectDialogOpen}
          title="Từ chối đặt phòng"
          tone="danger"
          confirmLabel="Xác nhận từ chối"
          busy={acting}
          reason={{
            label: "Lý do từ chối",
            placeholder: "Vui lòng nhập lý do từ chối đặt phòng...",
            maxLength: 500,
          }}
          onConfirm={(reason) => act("REJECTED", reason)}
          onClose={() => setRejectDialogOpen(false)}
        >
          Bạn có chắc chắn muốn từ chối yêu cầu đặt phòng{selected?.title ? ` "${selected.title}"` : ""}?
        </ConfirmDialog>

        <ConfirmDialog
          open={cancelDialogOpen}
          title="Hủy đặt phòng"
          tone="danger"
          confirmLabel="Xác nhận hủy"
          busy={acting}
          reason={{
            label: "Lý do hủy phòng",
            placeholder: "Vui lòng nhập lý do hủy phòng (ví dụ: Thay đổi kế hoạch, dời lịch họp)...",
            maxLength: 500,
          }}
          onConfirm={(reason) => act("CANCELLED", reason)}
          onClose={() => setCancelDialogOpen(false)}
        >
          Bạn có chắc chắn muốn hủy lượt đặt phòng{selected?.title ? ` "${selected.title}"` : ""}?
        </ConfirmDialog>



        <CalendarRequestModal
          open={modalOpen}
          onClose={() => { setModalOpen(false); setEditRequest(null); setInitialConfirmLunch(false); }}
          editRequest={editRequest}
          initialRoomId={initialRoomId}
          initialStartDate={initialStartDate}
          initialEndDate={initialEndDate}
          initialConfirmLunch={initialConfirmLunch}
          onUpdated={() => {
            refetchBookings();
            refetchRooms();
          }}
        />

        {/* Modal xác nhận họp xuyên trưa khi chọn slot trên Calendar */}
        <Modal
          open={Boolean(pendingLunchSlot)}
          onClose={() => setPendingLunchSlot(null)}
          title="Xác nhận họp xuyên trưa"
          maxWidthClass="w-[min(calc(100vw-2rem),28rem)]"
        >
          <div className="space-y-4 text-sm text-slate-700 dark:text-slate-200">
            <div className="flex items-start gap-3 p-3.5 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 rounded-lg">
              <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-semibold text-amber-900 dark:text-amber-200">
                  Khung giờ đặt phòng trùng với giờ nghỉ trưa (12:00 - 13:00)
                </p>
                <p className="text-xs text-amber-800/90 dark:text-amber-300/90 leading-relaxed">
                  Bạn có xác nhận muốn tổ chức cuộc họp trong khung giờ nghỉ trưa này không? (Nếu không sẽ lùi thời gian về 12:00)
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => handleConfirmLunchSlot(false)}
                className="px-3.5 py-2 text-xs font-semibold rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 transition-colors cursor-pointer"
              >
                Từ chối
              </button>
              <button
                type="button"
                onClick={() => handleConfirmLunchSlot(true)}
                className="px-4 py-2 text-xs font-semibold rounded-md bg-[#16315E] hover:bg-[#16315E]/90 text-white transition-colors shadow-sm cursor-pointer"
              >
                Đồng ý
              </button>
            </div>
          </div>
        </Modal>

        {/* Status Legend */}
        <div className="flex items-center p-3 gap-3 text-xs text-muted">
          <span className="text-slate-700 dark:text-slate-300 font-medium flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm bg-teal-600" aria-hidden="true"></span>
            Đã đặt
          </span>
          <span className="text-slate-300 dark:text-slate-600">|</span>
          <span className="text-slate-700 dark:text-slate-300 font-medium flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm bg-orange-400" aria-hidden="true"></span>
            Chờ duyệt
          </span>
        </div>

        {/* QR Check-in Modal */}
        <RoomQrModal
          open={qrModalOpen}
          onClose={() => setQrModalOpen(false)}
          selectedRoom={qrSelectedRoom}
          rooms={rooms}
          onSelectRoom={setQrSelectedRoom}
        />
      </div>
    </div>
  );
}
