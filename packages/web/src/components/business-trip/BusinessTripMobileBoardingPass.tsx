"use client";
import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  Plane,
  Copy,
  Check,
  QrCode,
  Clock,
  Pencil,
} from "lucide-react";
import { useToast } from "@/components/ui/Toast";
import { BT_AIRPORTS } from "@/lib/business-trip-locations";
import { formatTicketDataForDisplay } from "@/lib/business-trip-ticket";
import type { BusinessTripRequest } from "@/types/business-trip";

export interface ParsedAirport {
  iata: string;
  city: string;
}

/**
 * Tự động bóc tách mã IATA sân bay (3 chữ cái) và tên thành phố từ chuỗi địa điểm.
 * VD: "Tân Sơn Nhất (SGN)" -> { iata: "SGN", city: "TP. Hồ Chí Minh" }
 */
export function parseAirportInfo(raw: string | null | undefined): ParsedAirport {
  const str = (raw || "").trim();
  if (!str) return { iata: "---", city: "Chưa xác định" };

  // 1. Ưu tiên bóc mã IATA trong ngoặc đơn hoặc mã 3 ký tự viết hoa đứng độc lập
  const parenMatch = str.match(/\(([A-Z]{3})\)/i);
  const wordMatch = str.match(/\b([A-Z]{3})\b/);
  const candidateIata = (parenMatch?.[1] || wordMatch?.[1] || "").toUpperCase();

  if (candidateIata) {
    const matched = BT_AIRPORTS.find((a) => a.iata === candidateIata);
    if (matched) {
      return { iata: matched.iata, city: matched.city };
    }
    const dashParts = str.split(" - ");
    const fallbackCity =
      dashParts.length > 1
        ? dashParts[1].split(",")[0].trim()
        : str.replace(/\([A-Z]{3}\)/i, "").trim() || candidateIata;
    return { iata: candidateIata, city: fallbackCity };
  }

  // 2. Fallback: dò theo tên sân bay / thành phố trong BT_AIRPORTS
  const lower = str.toLowerCase();
  const byCity = BT_AIRPORTS.find(
    (a) =>
      lower.includes(a.city.toLowerCase()) ||
      lower.includes(a.name.toLowerCase())
  );
  if (byCity) {
    return { iata: byCity.iata, city: byCity.city };
  }

  // 3. Fallback cuối: lấy 3 ký tự đầu viết hoa
  return {
    iata: str.slice(0, 3).toUpperCase(),
    city: str,
  };
}

/**
 * Tính giờ lên máy bay (Boarding Time): tự động lùi 40 phút so với giờ khởi hành
 * nếu chưa có giá trị riêng.
 */
export function resolveBoardingTime(
  departureIso: string | null | undefined,
  explicitBoardingTime?: string | null
): string {
  if (explicitBoardingTime && explicitBoardingTime.trim()) {
    return explicitBoardingTime.trim();
  }
  if (!departureIso) return "—";
  const dep = new Date(departureIso);
  if (isNaN(dep.getTime())) return "—";
  const boarding = new Date(dep.getTime() - 40 * 60 * 1000);
  return boarding.toLocaleTimeString("vi-VN", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatDepartureDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const dt = new Date(iso);
  if (isNaN(dt.getTime())) return "—";
  return dt.toLocaleDateString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

function formatDepartureTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const dt = new Date(iso);
  if (isNaN(dt.getTime())) return "—";
  return dt.toLocaleTimeString("vi-VN", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

const STATUS_LABELS: Record<string, { label: string; tone: string }> = {
  CONFIRMED: {
    label: "Đã xuất vé",
    tone: "text-emerald-600 dark:text-emerald-400",
  },
  WAITING_FOR_ADMINISTRATIVE: {
    label: "Chờ xuất vé (HC)",
    tone: "text-amber-600 dark:text-amber-400",
  },
  WAITING_FOR_APPROVAL: {
    label: "Đang chờ duyệt",
    tone: "text-sky-600 dark:text-sky-400",
  },
  CANCELLED: {
    label: "Đã hủy",
    tone: "text-rose-600 dark:text-rose-400",
  },
  REJECTED: {
    label: "Từ chối",
    tone: "text-rose-600 dark:text-rose-400",
  },
};

export interface BusinessTripMobileBoardingPassProps {
  trip: BusinessTripRequest;
  qrDataUrl: string;
  isAdminOrHc?: boolean;
  hasFulfillmentPermission?: boolean;
  onEditTicket?: () => void;
  /** Render extra action buttons below the scan notice (e.g. Tải QR, Copy Link) */
  extraActions?: React.ReactNode;
}

export function BusinessTripMobileBoardingPass({
  trip,
  qrDataUrl,
  isAdminOrHc = false,
  hasFulfillmentPermission = false,
  onEditTicket,
  extraActions,
}: BusinessTripMobileBoardingPassProps) {
  const { toast } = useToast();
  const [selectedLegIdx, setSelectedLegIdx] = useState(0);
  const [copiedPnr, setCopiedPnr] = useState(false);

  const tickets = useMemo(() => formatTicketDataForDisplay(trip), [trip]);
  const activeTicket = tickets[selectedLegIdx] || tickets[0];
  const itineraries = trip.itineraries || [];

  const origin = useMemo(
    () => parseAirportInfo(activeTicket?.fromLocation),
    [activeTicket?.fromLocation]
  );
  const destination = useMemo(
    () => parseAirportInfo(activeTicket?.toLocation),
    [activeTicket?.toLocation]
  );

  const pnr = activeTicket?.pnr || "";
  const flightNo = activeTicket?.flightNo || "";
  const departureTimeSource = activeTicket?.departureTime || "";
  const departureDate = formatDepartureDate(departureTimeSource);
  const departureTime = formatDepartureTime(departureTimeSource);
  const boardingTime = resolveBoardingTime(departureTimeSource);
  const paxList = activeTicket?.passengers || [];
  const passengerNamesFull =
    paxList.length > 0
      ? paxList.map((p) => p.fullName).join(", ")
      : trip.requester?.name || "—";
  const actualFlightTimeDisplay =
    activeTicket?.estimatedTime ||
    (departureDate !== "—" ? `${departureTime} · ${departureDate}` : "—");

  const ticketClassLabel =
    activeTicket?.ticketClass === "BUSINESS" ? "Business" : "Economy";
  const statusInfo = STATUS_LABELS[trip.status] || {
    label: trip.status,
    tone: "text-slate-600 dark:text-slate-300",
  };

  async function handleCopyPnr() {
    if (!pnr) return;
    try {
      await navigator.clipboard.writeText(pnr);
      setCopiedPnr(true);
      toast(`Đã sao chép mã đặt chỗ ${pnr}`, "success");
      setTimeout(() => setCopiedPnr(false), 2000);
    } catch {
      toast("Không thể sao chép tự động, vui lòng copy thủ công", "error");
    }
  }

  return (
    <div
      className="w-full max-w-md mx-auto bg-white dark:bg-slate-900 rounded-3xl shadow-xl border border-slate-200 dark:border-slate-800 overflow-hidden"
      data-testid="mobile-boarding-pass"
    >
      {/* ================= PHẦN 1: HEADER & LỘ TRÌNH (ROUTE) ================= */}
      <div className="bg-gradient-to-br from-[#0B2545] via-[#102E57] to-[#163B6E] text-white px-5 pt-5 pb-6">
        {/* Dòng trên cùng: Logo công ty/hãng bay + Chuyến bay */}
        <div className="flex items-center justify-between gap-3 mb-5">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-white/10 border border-white/15 flex items-center justify-center font-black text-xs text-[#5EEAD4] shrink-0">
              EMS
            </div>
            <div className="min-w-0">
              <p className="text-[10px] uppercase tracking-[0.18em] text-slate-300 font-bold">
                Boarding Pass
              </p>
              <p className="text-xs font-extrabold text-white truncate">
                #{trip.code}
              </p>
            </div>
          </div>

          <div className="text-right shrink-0">
            <span className="block text-[10px] uppercase tracking-wider text-slate-300 font-semibold">
              Chuyến bay
            </span>
            <span className="text-sm sm:text-base font-black tracking-wide text-[#5EEAD4]">
              {flightNo || "CHỜ CẬP NHẬT"}
            </span>
          </div>
        </div>

        {/* Bộ chọn chặng nếu có nhiều hơn 1 chặng */}
        {itineraries.length > 1 && (
          <div className="flex flex-wrap gap-1.5 mb-4">
            {itineraries.map((leg, idx) => {
              const fromCode = parseAirportInfo(leg.fromLocation).iata;
              const toCode = parseAirportInfo(leg.toLocation).iata;
              const isActive = idx === selectedLegIdx;
              return (
                <button
                  key={leg.id || idx}
                  type="button"
                  onClick={() => setSelectedLegIdx(idx)}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-bold transition-colors ${isActive
                    ? "bg-[#5EEAD4] text-[#0B2545]"
                    : "bg-white/10 text-slate-200 hover:bg-white/20"
                    }`}
                >
                  {leg.isReturnTrip || idx > 0 ? "Chặng về" : "Chặng đi"}:{" "}
                  {fromCode} → {toCode}
                </button>
              );
            })}
          </div>
        )}

        {/* Điểm nhấn lớn nhất: Mã Sân Bay Đi ➔ Mã Sân Bay Đến */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex-1 min-w-0">
            <div className="text-4xl sm:text-5xl font-black tracking-tight leading-none">
              {origin.iata}
            </div>
            <p className="text-xs text-slate-300 mt-1.5 truncate">
              {origin.city}
            </p>
          </div>

          <div className="flex flex-col items-center px-2 shrink-0">
            <div className="flex items-center gap-1 text-[#5EEAD4]">
              <span className="w-4 border-t border-dashed border-[#5EEAD4]/60" />
              <Plane className="w-4 h-4" />
              <span className="w-4 border-t border-dashed border-[#5EEAD4]/60" />
            </div>
            <span className="text-[10px] uppercase tracking-wider text-slate-300 mt-1">
              {activeTicket?.isReturnTrip ? "Chặng về" : "Chặng đi"}
            </span>
          </div>

          <div className="flex-1 min-w-0 text-right">
            <div className="text-4xl sm:text-5xl font-black tracking-tight leading-none">
              {destination.iata}
            </div>
            <p className="text-xs text-slate-300 mt-1.5 truncate">
              {destination.city}
            </p>
          </div>
        </div>
      </div>

      {/* Dải phân cách nét đứt + khuyết vé 1 */}
      <div className="relative flex items-center bg-white dark:bg-slate-900">
        <div className="w-4 h-8 -ml-2 rounded-r-full bg-slate-100 dark:bg-slate-950 border-r border-y border-slate-200 dark:border-slate-800 shrink-0" />
        <div className="flex-1 border-t-2 border-dashed border-slate-200 dark:border-slate-700 mx-1" />
        <div className="w-4 h-8 -mr-2 rounded-l-full bg-slate-100 dark:bg-slate-950 border-l border-y border-slate-200 dark:border-slate-800 shrink-0" />
      </div>

      {/* ================= PHẦN 2: CHI TIẾT HÀNH KHÁCH & CHUYẾN ĐI ================= */}
              <div className="px-5 py-4 grid grid-cols-2 gap-4">
                {/* Mã đặt chỗ (PNR) - To & rõ nhất */}
                <div>
                  <span className="block text-xs text-gray-500 dark:text-slate-400">
                    Mã đặt chỗ (PNR)
                  </span>
                  {pnr ? (
                    <button
                      type="button"
                      onClick={handleCopyPnr}
                      title="Nhấn để sao chép PNR"
                      className="inline-flex items-center gap-1.5 text-xl font-black font-mono tracking-wider text-navy dark:text-[#5EEAD4] hover:opacity-80 mt-0.5"
                      data-testid="track-pnr"
                    >
                      <span>{pnr}</span>
                      {copiedPnr ? (
                        <Check className="w-4 h-4 text-emerald-500" />
                      ) : (
                        <Copy className="w-4 h-4 opacity-70" />
                      )}
                    </button>
                  ) : (
            <span
              className="inline-flex items-center gap-1 text-xs font-semibold text-amber-600 dark:text-amber-400 mt-1"
              data-testid="track-pnr"
            >
              <Clock className="w-3.5 h-3.5" />
              Chờ cấp PNR
            </span>
          )}
              </div>

              {/* Mã chuyến bay (Flight No) - To & rõ nhất */}
              <div className="text-right">
                <span className="block text-xs text-gray-500 dark:text-slate-400">
                  Mã chuyến bay
                </span>
                <span className="block text-xl font-black tracking-wide text-gray-900 dark:text-white mt-0.5">
                  {flightNo || "—"}
                </span>
              </div>

                {/* Thời gian bay thực tế */}
                <div>
                  <span className="block text-xs text-gray-500 dark:text-slate-400">
                    Giờ bay thực tế
                  </span>
                  <span className="block text-sm font-semibold text-gray-900 dark:text-white mt-0.5">
                    {actualFlightTimeDisplay}
                  </span>
                </div>

                {/* Giờ lên máy bay (Boarding) */}
                <div className="text-right">
                  <span className="block text-xs text-gray-500 dark:text-slate-400">
                    Giờ lên máy bay
                  </span>
                  <span className="block text-sm font-semibold text-rose-600 dark:text-rose-400 mt-0.5">
                    {boardingTime}
                  </span>
                </div>

                {/* Hạng vé */}
                <div>
                  <span className="block text-xs text-gray-500 dark:text-slate-400">
                    Hạng vé (Class)
                  </span>
                  <span className="block text-sm font-semibold text-gray-900 dark:text-white mt-0.5">
                    {ticketClassLabel}
                  </span>
                </div>

                  {/* Trạng thái */}
                  <div className="text-right">
                    <span className="block text-xs text-gray-500 dark:text-slate-400">
                      Trạng thái
                    </span>
                    <span className={`inline-block text-xs font-semibold mt-0.5 ${statusInfo.tone}`}>
                      {statusInfo.label}
                    </span>
                  </div>

                  {/* Hành khách bay chặng này (full width) */}
                  <div className="col-span-2 pt-2 border-t border-gray-100 dark:border-slate-800">
                    <span className="block text-xs text-gray-500 dark:text-slate-400">
                      Hành khách bay chặng này ({paxList.length || 1})
                    </span>
                    <span className="block text-sm font-semibold text-gray-900 dark:text-white mt-0.5 leading-snug">
                      {passengerNamesFull}
                    </span>
                  </div>
                </div>

                {/* Dải phân cách nét đứt + khuyết vé 2 */}
                <div className="relative flex items-center bg-white dark:bg-slate-900">
                  <div className="w-4 h-8 -ml-2 rounded-r-full bg-slate-100 dark:bg-slate-950 border-r border-y border-slate-200 dark:border-slate-800 shrink-0" />
                  <div className="flex-1 border-t-2 border-dashed border-slate-200 dark:border-slate-700 mx-1" />
                  <div className="w-4 h-8 -mr-2 rounded-l-full bg-slate-100 dark:bg-slate-950 border-l border-y border-slate-200 dark:border-slate-800 shrink-0" />
                </div>

                {/* ================= PHẦN 3: KHU VỰC QUÉT MÃ QR (SCAN AREA) ================= */}
                <div className="px-5 pt-4 pb-6 flex flex-col items-center text-center">
                  {/* Nền trắng tinh bg-white bắt buộc để máy quét sân bay không bị lóa */}
                  <div className="p-3 bg-white rounded-2xl border border-slate-200 shadow-sm">
                    {qrDataUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={qrDataUrl}
                        alt={`QR Boarding Pass ${trip.code}`}
                        className="w-[220px] h-[220px] block object-contain"
                      />
                    ) : (
                      <div className="w-[220px] h-[220px] flex items-center justify-center bg-white">
                        <QrCode className="w-12 h-12 text-slate-300 animate-pulse" />
                      </div>
                    )}
                  </div>

                  <p className="mt-3 text-xs font-medium text-rose-500 dark:text-rose-400">
                    Vui lòng tăng độ sáng màn hình tối đa khi quét mã
                  </p>

                  {extraActions && (
                    <div className="mt-3 w-full flex flex-wrap items-center justify-center gap-2">
                      {extraActions}
                    </div>
                  )}

                  {/* Nút Action dành riêng cho Hành Chính / Admin */}
                  {(isAdminOrHc || hasFulfillmentPermission) &&
                    (onEditTicket ? (
                      <button
                        type="button"
                        onClick={onEditTicket}
                        className="mt-4 w-full inline-flex items-center justify-center gap-1.5 py-2.5 px-4 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        Chỉnh sửa thông tin vé
                      </button>
                    ) : (
                      <Link
                        href={`/business-trip/${trip.id}`}
                        className="mt-4 w-full inline-flex items-center justify-center gap-1.5 py-2.5 px-4 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        Chỉnh sửa thông tin vé
                      </Link>
                    ))}
                </div>
              </div>
              );
}
