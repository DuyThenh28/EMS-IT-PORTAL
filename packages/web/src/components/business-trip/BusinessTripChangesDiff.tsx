"use client";

import React, { useMemo, useState } from "react";
import { BusinessTripRequest, BusinessTripSnapshot } from "@/types/business-trip";
import {
  GitCompare,
  Clock,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  AlertCircle,
  Plane,
  Hotel,
  Car,
  Users,
  DollarSign,
  FileText,
} from "lucide-react";

const REGION_LABEL: Record<string, string> = {
  DOMESTIC: "Trong nước",
  NORTH: "Trong nước",
  CENTRAL: "Trong nước",
  SOUTHERN: "Trong nước",
  ABROAD: "Nước ngoài",
};

const STAY_TYPE_LABEL: Record<string, string> = {
  OFFICIAL_HOUSE: "Nhà công vụ",
  PUBLIC_HOUSE: "Nhà công vụ",
  HOTEL: "Khách sạn",
};

const TICKET_CLASS_LABEL: Record<string, string> = {
  ECONOMY: "Phổ thông (Economy)",
  BUSINESS: "Thương gia (Business)",
};

const VN_TIME_ZONE = "Asia/Ho_Chi_Minh";

function normText(val: unknown): string {
  return String(val ?? "").trim();
}

function normStayType(val: unknown): string {
  const s = normText(val).toUpperCase();
  if (s === "OFFICIAL_HOUSE") return "PUBLIC_HOUSE";
  return s || "PUBLIC_HOUSE";
}

function formatCurrency(val: unknown): string {
  const num = Number(val ?? 0);
  if (isNaN(num)) return "0 ₫";
  return new Intl.NumberFormat("vi-VN", {
    style: "currency",
    currency: "VND",
    maximumFractionDigits: 0,
  }).format(num);
}

function formatDateTime(dateStr?: string | null): string {
  if (!dateStr) return "—";
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return "—";
  return d.toLocaleString("vi-VN", {
    timeZone: VN_TIME_ZONE,
    hour: "2-digit",
    minute: "2-digit",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

function formatDateOnly(dateStr?: string | null): string {
  if (!dateStr) return "—";
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("vi-VN", {
    timeZone: VN_TIME_ZONE,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

export interface DiffChangeItem {
  id: string;
  category: "GENERAL" | "COST" | "PARTICIPANTS" | "ITINERARIES" | "STAYS" | "CARS";
  label: string;
  oldValue: string;
  newValue: string;
}

function computeSnapshotDiff(
  snapshot: BusinessTripSnapshot | null | undefined,
  trip: BusinessTripRequest
): DiffChangeItem[] {
  if (!snapshot) return [];

  const changes: DiffChangeItem[] = [];

  // 1. Thông tin chung
  if (normText(snapshot.title) !== normText(trip.title)) {
    changes.push({
      id: "title",
      category: "GENERAL",
      label: "Tiêu đề / Mục đích chuyến đi",
      oldValue: normText(snapshot.title) || "—",
      newValue: normText(trip.title) || "—",
    });
  }

  if (normText(snapshot.purpose) !== normText(trip.purpose)) {
    changes.push({
      id: "purpose",
      category: "GENERAL",
      label: "Chi tiết mục đích công tác",
      oldValue: normText(snapshot.purpose) || "—",
      newValue: normText(trip.purpose) || "—",
    });
  }

  const oldDepLabel = REGION_LABEL[snapshot.departureRegion] || normText(snapshot.departureRegion);
  const newDepLabel = REGION_LABEL[trip.departureRegion] || normText(trip.departureRegion);
  if (oldDepLabel !== newDepLabel) {
    changes.push({
      id: "departureRegion",
      category: "GENERAL",
      label: "Khu vực xuất phát",
      oldValue: oldDepLabel || "—",
      newValue: newDepLabel || "—",
    });
  }

  if (normText(snapshot.administrativeRegion) !== normText(trip.administrativeRegion)) {
    changes.push({
      id: "administrativeRegion",
      category: "GENERAL",
      label: "Khu vực hành chính tiếp nhận",
      oldValue: REGION_LABEL[snapshot.administrativeRegion] || normText(snapshot.administrativeRegion) || "—",
      newValue: REGION_LABEL[trip.administrativeRegion] || normText(trip.administrativeRegion) || "—",
    });
  }

  if (normText(snapshot.note) !== normText(trip.note)) {
    changes.push({
      id: "note",
      category: "GENERAL",
      label: "Ghi chú chung",
      oldValue: normText(snapshot.note) || "(Trống)",
      newValue: normText(trip.note) || "(Trống)",
    });
  }

  // 2. Chi phí dự kiến
  if (Number(snapshot.estimatePlaneCost || 0) !== Number(trip.estimatePlaneCost || 0)) {
    changes.push({
      id: "estimatePlaneCost",
      category: "COST",
      label: "Chi phí vé máy bay dự kiến",
      oldValue: formatCurrency(snapshot.estimatePlaneCost),
      newValue: formatCurrency(trip.estimatePlaneCost),
    });
  }

  if (Number(snapshot.estimateHotelCost || 0) !== Number(trip.estimateHotelCost || 0)) {
    changes.push({
      id: "estimateHotelCost",
      category: "COST",
      label: "Chi phí khách sạn / lưu trú dự kiến",
      oldValue: formatCurrency(snapshot.estimateHotelCost),
      newValue: formatCurrency(trip.estimateHotelCost),
    });
  }

  if (Number(snapshot.estimateOtherCost || 0) !== Number(trip.estimateOtherCost || 0)) {
    changes.push({
      id: "estimateOtherCost",
      category: "COST",
      label: "Chi phí công tác / phụ phí khác",
      oldValue: formatCurrency(snapshot.estimateOtherCost),
      newValue: formatCurrency(trip.estimateOtherCost),
    });
  }

  if (Number(snapshot.totalEstimateCost || 0) !== Number(trip.totalEstimateCost || 0)) {
    changes.push({
      id: "totalEstimateCost",
      category: "COST",
      label: "Tổng dự toán kinh phí",
      oldValue: formatCurrency(snapshot.totalEstimateCost),
      newValue: formatCurrency(trip.totalEstimateCost),
    });
  }

  // 3. Thành viên đoàn công tác
  const oldParticipants = snapshot.participants || [];
  const newParticipants = trip.participants || [];
  const formatParticipantSummary = (p: {
    fullName: string;
    businessEmail: string;
    idCardNumber?: string | null;
    passportNumber?: string | null;
  }) => {
    const idDoc = normText(p.idCardNumber) || normText(p.passportNumber);
    const name = normText(p.fullName);
    const email = normText(p.businessEmail).toLowerCase();
    return `${name} (${email})${idDoc ? ` - CCCD/HC: ${idDoc}` : ""}`;
  };

  const oldPText = oldParticipants.map(formatParticipantSummary).join(" | ");
  const newPText = newParticipants.map(formatParticipantSummary).join(" | ");
  if (oldPText !== newPText) {
    changes.push({
      id: "participants",
      category: "PARTICIPANTS",
      label: `Danh sách nhân sự (${oldParticipants.length} → ${newParticipants.length} người)`,
      oldValue: oldPText || "(Trống)",
      newValue: newPText || "(Trống)",
    });
  }

  // 4. Lịch trình chuyến bay
  const oldItineraries = snapshot.itineraries || [];
  const newItineraries = trip.itineraries || [];
  const maxItLen = Math.max(oldItineraries.length, newItineraries.length);

  for (let i = 0; i < maxItLen; i++) {
    const o = oldItineraries[i];
    const n = newItineraries[i];
    const formatLeg = (leg?: {
      fromLocation: string;
      toLocation: string;
      departureTime: string;
      ticketClass: string;
    }) => {
      if (!leg) return "(Không có chặng này)";
      const tc = normText(leg.ticketClass) || "ECONOMY";
      return `${normText(leg.fromLocation)} → ${normText(leg.toLocation)} | Khởi hành: ${formatDateTime(
        leg.departureTime
      )} | ${TICKET_CLASS_LABEL[tc] || tc}`;
    };

    const oStr = formatLeg(o);
    const nStr = formatLeg(n);
    if (oStr !== nStr) {
      changes.push({
        id: `itinerary-${i}`,
        category: "ITINERARIES",
        label: `Chặng bay #${i + 1}`,
        oldValue: oStr,
        newValue: nStr,
      });
    }
  }

  // 5. Lưu trú / Khách sạn
  const oldStays = snapshot.stays || [];
  const newStays = trip.stays || [];
  const maxStayLen = Math.max(oldStays.length, newStays.length);

  for (let i = 0; i < maxStayLen; i++) {
    const o = oldStays[i];
    const n = newStays[i];
    const formatStay = (s?: {
      stayType: string;
      location: string;
      checkIn?: string;
      checkOut?: string;
      checkInDate?: string;
      checkOutDate?: string;
      nights?: number;
      totalNights?: number;
      hotelName?: string | null;
    }) => {
      if (!s) return "(Không có lưu trú này)";
      const checkIn = s.checkInDate || s.checkIn;
      const checkOut = s.checkOutDate || s.checkOut;
      const nights = s.totalNights ?? s.nights ?? 1;
      const hotelText = normText(s.hotelName);
      const hotel = hotelText ? ` - ${hotelText}` : "";
      const stType = normStayType(s.stayType);
      return `${STAY_TYPE_LABEL[stType] || stType} tại ${normText(s.location)}${hotel} (${formatDateOnly(
        checkIn
      )} → ${formatDateOnly(checkOut)}, ${nights} đêm)`;
    };

    const oStr = formatStay(o);
    const nStr = formatStay(n);
    if (oStr !== nStr) {
      changes.push({
        id: `stay-${i}`,
        category: "STAYS",
        label: `Lưu trú #${i + 1}`,
        oldValue: oStr,
        newValue: nStr,
      });
    }
  }

  // 6. Điều xe công tác (lịch sử)
  const oldCars = snapshot.carRequests || [];
  const newCars = trip.carRequests || [];
  const maxCarLen = Math.max(oldCars.length, newCars.length);

  for (let i = 0; i < maxCarLen; i++) {
    const o = oldCars[i];
    const n = newCars[i];
    const formatCar = (c?: {
      pickupPoint: string;
      dropoffPoint: string;
      pickupTime?: string;
      startTime?: string;
      passengerCount?: number;
      numberOfPassengers?: number;
    }) => {
      if (!c) return "(Không có yêu cầu xe này)";
      const time = c.startTime || c.pickupTime;
      const pax = c.numberOfPassengers ?? c.passengerCount ?? 1;
      return `${normText(c.pickupPoint)} → ${normText(c.dropoffPoint)} | Đón lúc: ${formatDateTime(time)} (${pax} khách)`;
    };

    const oStr = formatCar(o);
    const nStr = formatCar(n);
    if (oStr !== nStr) {
      changes.push({
        id: `car-${i}`,
        category: "CARS",
        label: `Điều xe công tác #${i + 1}`,
        oldValue: oStr,
        newValue: nStr,
      });
    }
  }

  return changes;
}

const CATEGORY_ICON: Record<DiffChangeItem["category"], React.ReactNode> = {
  GENERAL: <FileText className="w-3.5 h-3.5 text-blue-600" />,
  COST: <DollarSign className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />,
  PARTICIPANTS: <Users className="w-3.5 h-3.5 text-indigo-600" />,
  ITINERARIES: <Plane className="w-3.5 h-3.5 text-sky-600" />,
  STAYS: <Hotel className="w-3.5 h-3.5 text-amber-600" />,
  CARS: <Car className="w-3.5 h-3.5 text-purple-600" />,
};

interface BusinessTripChangesDiffProps {
  trip: BusinessTripRequest;
  compact?: boolean;
}

export const BusinessTripChangesDiff: React.FC<BusinessTripChangesDiffProps> = React.memo(
  ({ trip, compact = false }) => {
    const [expanded, setExpanded] = useState(true);

    const diffItems = useMemo(
      () => computeSnapshotDiff(trip.previousSnapshot, trip),
      [trip]
    );

    if (!trip.isResubmitted && !trip.previousSnapshot) {
      return null;
    }

    const revisionReason =
      trip.revisionReason || trip.previousSnapshot?.revisionReason || null;
    const capturedBy = trip.previousSnapshot?.capturedBy?.name || "Admin / Người phê duyệt";

    return (
      <div className="bg-gradient-to-br from-sky-50/90 via-white to-teal-50/60 dark:from-slate-900/95 dark:via-slate-900/90 dark:to-slate-900/95 border-2 border-sky-200 dark:border-sky-500/30 rounded-xl shadow-sm overflow-hidden">
        {/* Header */}
        <div
          onClick={() => setExpanded((prev) => !prev)}
          className="px-4 py-3.5 bg-sky-100/70 dark:bg-sky-500/10 border-b border-sky-200 dark:border-sky-500/20 flex flex-wrap items-center justify-between gap-2 cursor-pointer select-none hover:bg-sky-100 dark:hover:bg-sky-500/15 transition-colors"
        >
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-sky-600 dark:bg-sky-500/25 dark:border dark:border-sky-400/30 text-white dark:text-sky-300 flex items-center justify-center shrink-0 shadow-xs">
              <GitCompare className="w-4 h-4" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Thông tin đã chỉnh sửa / bổ sung (Changes Diff)
                </h3>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-sky-600 dark:bg-sky-500/20 text-white dark:text-sky-300 dark:border dark:border-sky-400/30">
                  🔄 Đã bổ sung ({diffItems.length} thay đổi)
                </span>
              </div>
              {trip.resubmittedAt && (
                <p className="text-xs text-slate-600 dark:text-slate-400 flex items-center gap-1 mt-0.5">
                  <Clock className="w-3 h-3 text-sky-600 dark:text-sky-400" />
                  Gửi lại lúc:{" "}
                  <strong className="text-slate-800 dark:text-slate-200">
                    {formatDateTime(trip.resubmittedAt)}
                  </strong>
                </p>
              )}
            </div>
          </div>

          <button
            type="button"
            className="text-xs font-semibold text-sky-700 dark:text-sky-300 hover:text-sky-900 dark:hover:text-sky-200 inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-white/80 dark:bg-slate-800/80 border border-sky-200 dark:border-sky-500/30 transition-colors"
          >
            {expanded ? (
              <>
                Thu gọn <ChevronUp className="w-3.5 h-3.5" />
              </>
            ) : (
              <>
                Xem chi tiết ({diffItems.length}) <ChevronDown className="w-3.5 h-3.5" />
              </>
            )}
          </button>
        </div>

        {expanded && (
          <div className={compact ? "p-3 space-y-3" : "p-4 space-y-4"}>
            {/* Lý do yêu cầu sửa trước đó của Admin/Approver */}
            {revisionReason && (
              <div className="p-3 rounded-lg bg-amber-50/90 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/25 flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                <div className="text-xs text-amber-950 dark:text-amber-200 leading-relaxed">
                  <span className="font-bold text-amber-800 dark:text-amber-300">
                    Yêu cầu chỉnh sửa trước đó ({capturedBy}):
                  </span>{" "}
                  <span className="italic">&ldquo;{revisionReason}&rdquo;</span>
                </div>
              </div>
            )}

            {/* Bảng so sánh Diff */}
            {diffItems.length === 0 ? (
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/70 text-xs text-slate-600 dark:text-slate-300">
                Người tạo đơn đã xác nhận và gửi lại phê duyệt (các trường dữ liệu chính giữ nguyên so với bản trước).
              </div>
            ) : (
              <div className="space-y-2">
                {diffItems.map((item) => (
                  <div
                    key={item.id}
                    className="p-3 rounded-lg bg-white dark:bg-slate-950/60 border border-slate-200/90 dark:border-slate-800 shadow-2xs hover:border-sky-300 dark:hover:border-sky-500/40 transition-colors"
                  >
                    <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800 dark:text-slate-200 mb-2">
                      {CATEGORY_ICON[item.category]}
                      <span>{item.label}</span>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-11 gap-2 items-center text-xs">
                      {/* Giá trị cũ */}
                      <div className="md:col-span-5 p-2 rounded-md bg-rose-50/80 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/25 text-rose-900 dark:text-rose-200">
                        <div className="text-[10px] font-bold uppercase tracking-wider text-rose-600 dark:text-rose-400 mb-0.5">
                          Trước khi sửa
                        </div>
                        <div className="line-through decoration-rose-500/70 dark:decoration-rose-400/70 break-words font-medium">
                          {item.oldValue}
                        </div>
                      </div>

                      {/* Mũi tên */}
                      <div className="md:col-span-1 flex items-center justify-center">
                        <div className="w-6 h-6 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center">
                          <ArrowRight className="w-3.5 h-3.5" />
                        </div>
                      </div>

                      {/* Giá trị mới */}
                      <div className="md:col-span-5 p-2 rounded-md bg-teal-50 text-teal-800 border border-teal-700/20 dark:bg-teal-500/[0.12] dark:text-teal-300 dark:border-teal-400/25">
                        <div className="text-[10px] font-bold uppercase tracking-wider text-teal-800 dark:text-teal-300 mb-0.5">
                          Sau khi sửa (Mới)
                        </div>
                        <div className="font-bold break-words">{item.newValue}</div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    );
  }
);

BusinessTripChangesDiff.displayName = "BusinessTripChangesDiff";
export default BusinessTripChangesDiff;

