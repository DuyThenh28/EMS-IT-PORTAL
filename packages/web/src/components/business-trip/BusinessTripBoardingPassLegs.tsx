"use client";
import React, { useState } from "react";
import { Plane, Copy, Check, Download, Clock, Users, StickyNote } from "lucide-react";
import { useToast } from "@/components/ui/Toast";
import { formatAirportDisplay } from "@/lib/business-trip-locations";
import {
  formatLegTicketForDisplay,
  formatTicketDataForDisplay,
} from "@/lib/business-trip-ticket";
import type {
  BusinessTripItinerary,
  BusinessTripRequest,
} from "@/types/business-trip";

export function getLegPnr(it: BusinessTripItinerary, isConfirmed = false): string {
  return formatLegTicketForDisplay(it, [], isConfirmed).pnr;
}

export function getLegFlightCode(
  it: BusinessTripItinerary,
  isConfirmed = false
): string {
  return formatLegTicketForDisplay(it, [], isConfirmed).flightNo;
}

function fmtDateTime(d: string | null | undefined): string {
  if (!d) return "—";
  const dt = new Date(d);
  if (isNaN(dt.getTime())) return d;
  return dt.toLocaleString("vi-VN", {
    hour: "2-digit",
    minute: "2-digit",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

interface Props {
  trip: BusinessTripRequest;
  /** Compact mode dùng trong Modal QR (ẩn danh sách hành khách chi tiết) */
  compact?: boolean;
}

/**
 * Boarding Pass điện tử theo từng chặng bay: PNR (copy nhanh), số hiệu chuyến,
 * giờ dự kiến, hành khách trên chặng và nút tải vé. Không hiển thị CCCD/Passport.
 */
export function BusinessTripBoardingPassLegs({ trip, compact = false }: Props) {
  const { toast } = useToast();
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  async function copy(text: string, key: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      toast(`Đã sao chép mã đặt chỗ ${text}`, "success");
      setTimeout(() => setCopiedKey(null), 2000);
    } catch {
      toast("Không thể sao chép tự động, vui lòng copy thủ công", "error");
    }
  }

  const tickets = formatTicketDataForDisplay(trip);
  if (!tickets.length) return null;

  return (
    <div className="space-y-3" data-testid="boarding-pass-legs">
      {tickets.map((ticket, idx) => {
        const key = ticket.itineraryId || String(idx);
        const pnr = ticket.pnr;
        const flight = ticket.flightNo;
        const est = ticket.estimatedTime;
        const note = ticket.note;
        const fileUrl = ticket.ticketUrl;
        const pax = ticket.passengers;
        const isReturn = ticket.isReturnTrip;
        const it = trip.itineraries[idx];

        return (
          <div
            key={key}
            className="rounded-2xl border border-border bg-surface shadow-sm overflow-hidden"
          >
            <div className="flex items-center justify-between gap-2 px-4 py-2 bg-[#0B2545] text-white text-[11px] font-extrabold uppercase">
              <span className="inline-flex items-center gap-1.5">
                <Plane className="w-3.5 h-3.5 text-turquoise" />
                {isReturn ? "Chặng về" : "Chặng đi"} · {idx + 1}/
                {trip.itineraries.length}
              </span>
              <span className="text-slate-300 normal-case font-semibold">
                {it.ticketClass === "BUSINESS" ? "👑 Business" : "💺 Economy"}
              </span>
            </div>

            <div className="p-4 space-y-3">
              <div className="text-base sm:text-lg font-black text-main leading-snug">
                {formatAirportDisplay(it.fromLocation)}{" "}
                <span className="text-turquoise">→</span>{" "}
                {formatAirportDisplay(it.toLocation)}
              </div>

              {/* PNR nổi bật */}
              <div className="rounded-xl border-2 border-dashed border-[#0D9488] bg-teal-50 dark:bg-teal-950/40 p-3 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-[10px] font-extrabold uppercase tracking-wider text-[#0B2545] dark:text-teal-300">
                    Mã đặt chỗ (PNR)
                  </div>
                  {pnr ? (
                    <div
                      className="text-2xl sm:text-3xl font-black tracking-[0.2em] text-[#0B2545] dark:text-teal-300 font-mono"
                      data-testid="boarding-pass-pnr"
                    >
                      {pnr}
                    </div>
                  ) : (
                    <div className="text-xs font-bold text-amber-600 dark:text-amber-400 flex items-center gap-1 mt-0.5">
                      <Clock className="w-3.5 h-3.5" />
                      Chưa có mã đặt chỗ — chờ Hành chính cập nhật
                    </div>
                  )}
                </div>
                {pnr && (
                  <button
                    type="button"
                    onClick={() => copy(pnr, key)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#0D9488] hover:bg-teal-700 text-white text-xs font-bold shrink-0 transition-colors"
                    aria-label="Copy mã đặt chỗ"
                  >
                    {copiedKey === key ? (
                      <Check className="w-4 h-4" />
                    ) : (
                      <Copy className="w-4 h-4" />
                    )}
                    {copiedKey === key ? "Đã copy" : "Copy"}
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                <div className="p-2.5 rounded-lg bg-surface border border-border">
                  <div className="text-[10px] uppercase font-bold text-muted">
                    Số hiệu chuyến bay
                  </div>
                  <div className="font-black text-main text-sm mt-0.5">
                    {flight
                      ? ticket.airlineName
                        ? `${flight} (${ticket.airlineName})`
                        : flight
                      : "—"}
                  </div>
                </div>
                <div className="p-2.5 rounded-lg bg-surface border border-border">
                  <div className="text-[10px] uppercase font-bold text-muted">
                    Khởi hành
                  </div>
                  <div className="font-black text-main text-sm mt-0.5">
                    {fmtDateTime(it.departureTime)}
                  </div>
                </div>
                <div className="p-2.5 rounded-lg bg-surface border border-border">
                  <div className="text-[10px] uppercase font-bold text-muted">
                    Giờ dự kiến
                  </div>
                  <div className="font-black text-main text-sm mt-0.5">
                    {est || "—"}
                  </div>
                </div>
              </div>

              {note && (
                <div className="text-[11px] text-muted flex items-start gap-1.5">
                  <StickyNote className="w-3.5 h-3.5 mt-0.5 shrink-0 text-amber-500" />
                  <span>{note}</span>
                </div>
              )}

              {!compact && (
                <div className="space-y-1.5">
                  <div className="text-[11px] font-extrabold uppercase text-main flex items-center gap-1.5">
                    <Users className="w-3.5 h-3.5 text-turquoise" />
                    Hành khách trên chặng ({pax.length})
                  </div>
                  <div className="divide-y divide-border rounded-xl border border-border bg-surface text-xs overflow-hidden">
                    {pax.map((p, i) => (
                      <div
                        key={p.id || i}
                        className="px-3 py-2 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="font-bold text-main truncate">
                            {p.fullName}
                          </div>
                          <div className="text-[11px] text-muted truncate">
                            {p.businessEmail}
                          </div>
                        </div>
                        <span className="text-[11px] text-muted shrink-0">
                          {p.jobTitle || p.employeeRank || "Thành viên"}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {fileUrl ? (
                <a
                  href={fileUrl}
                  download
                  target="_blank"
                  rel="noreferrer"
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#0B2545] hover:bg-[#13386b] text-white text-xs font-black transition-colors"
                >
                  <Download className="w-4 h-4" />
                  Tải vé chặng này
                </a>
              ) : (
                <div className="text-[11px] text-muted italic">
                  Chưa có file vé cho chặng này.
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

