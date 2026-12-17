import type {
  BusinessTripItinerary,
  BusinessTripParticipant,
  BusinessTripRequest,
} from "@/types/business-trip";
import { estimateFlightSchedule } from "@/lib/business-trip-locations";
import {
  resolveAirlineFromFlightCode,
  parseEstimatedDateTimeParts,
  computeCalendarDayOffset,
  formatLocalArrivalHint,
  VN_TIME_ZONE,
} from "@/lib/business-trip-flight-ui";

const PLACEHOLDERS = new Set(["CHUA_CAP_PNR", "CHUA_CO_MA_BAY"]);

function cleanStr(v: unknown): string {
  const t = String(v ?? "").trim();
  return PLACEHOLDERS.has(t) ? "" : t;
}

/** YYYY-MM-DD theo giờ VN để so chênh lệch ngày khởi hành / ngày đến. */
function toVnYmd(date: string | Date | null | undefined): string | null {
  if (!date) return null;
  const d = new Date(date);
  if (isNaN(d.getTime())) return null;
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: VN_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(d);
  const pick = (type: string) => parts.find((p) => p.type === type)?.value || "";
  const yyyy = pick("year");
  const mm = pick("month");
  const dd = pick("day");
  return yyyy && mm && dd ? `${yyyy}-${mm}-${dd}` : null;
}

export interface FormattedTicketPassenger {
  id?: string;
  fullName: string;
  businessEmail: string;
  jobTitle?: string | null;
  employeeRank?: string | null;
  idCardNumber: string;
  passportNumber: string;
  cccdExpiryDate: string;
}

export interface FormattedLegTicket {
  itineraryId: string;
  legIndex: number;
  isReturnTrip: boolean;
  fromLocation: string;
  toLocation: string;
  ticketClass: string;
  pnr: string;
  flightNo: string;
  /** Tên hãng bay suy ra từ mã chuyến (VD: VN651 -> Vietnam Airlines); rỗng nếu không nhận diện được. */
  airlineName: string;
  departureTime: string;
  estimatedTime: string;
  /** Nhãn thời lượng bay ước tính, VD "2 giờ 05 phút". */
  flightDurationLabel: string;
  /** Giờ đến dự kiến theo giờ VN, VD "14:55 03/12/2026". */
  estimatedArrivalTime: string;
  /** Số ngày chênh lệch theo lịch so với ngày khởi hành (VD +1 cho chuyến qua ngày). */
  arrivalDayOffset: number;
  /** Giờ địa phương nơi đến (chỉ có với chuyến quốc tế). */
  localArrivalHint: string;
  price: number | null;
  ticketUrl: string;
  note: string;
  isIssued: boolean;
  passengers: FormattedTicketPassenger[];
}

export function resolveTicketPassengers(
  it: BusinessTripItinerary,
  allParticipants: BusinessTripParticipant[]
): FormattedTicketPassenger[] {
  const list = Array.isArray(allParticipants) ? allParticipants : [];
  const emails = (it?.passengerEmails || [])
    .map((e) => String(e ?? "").toLowerCase().trim())
    .filter(Boolean);

  const matched =
    emails.length > 0
      ? list.filter((p) =>
          emails.includes(String(p.businessEmail ?? "").toLowerCase().trim())
        )
      : list;

  const source = matched.length > 0 ? matched : list;
  return source.map((p) => ({
    id: p.id,
    fullName: p.fullName || p.businessEmail || "—",
    businessEmail: p.businessEmail || "",
    jobTitle: p.jobTitle ?? null,
    employeeRank: p.employeeRank ?? null,
    idCardNumber: p.idCardNumber || "",
    passportNumber: p.passportNumber || "",
    cccdExpiryDate: p.cccdExpiryDate ? String(p.cccdExpiryDate) : "",
  }));
}

/**
 * Single Source of Truth (Frontend): Chuẩn hóa dữ liệu vé của 1 chặng bay.
 * Ưu tiên dữ liệu `it.ticket` từ API (nếu có) hoặc tính theo cùng quy tắc với Backend.
 */
export function formatLegTicketForDisplay(
  it: BusinessTripItinerary,
  allParticipants: BusinessTripParticipant[],
  isTripConfirmed: boolean,
  legIndex = 0
): FormattedLegTicket {
  if (it?.ticket) {
    const t = it.ticket;
    return {
      ...t,
      airlineName: t.airlineName || "",
      flightDurationLabel: t.flightDurationLabel || "",
      estimatedArrivalTime: t.estimatedArrivalTime || "",
      arrivalDayOffset: t.arrivalDayOffset ?? 0,
      localArrivalHint: t.localArrivalHint || "",
      passengers: (t.passengers || []).map((p) => ({
        id: p.id,
        fullName: p.fullName || p.businessEmail || "—",
        businessEmail: p.businessEmail || "",
        idCardNumber: p.idCardNumber || "",
        passportNumber: p.passportNumber || "",
        cccdExpiryDate: p.cccdExpiryDate ? String(p.cccdExpiryDate) : "",
      })),
    };
  }

  const officialPnr = cleanStr(it?.pnr) || cleanStr(it?.bookingCode);
  const officialFlightNo = cleanStr(it?.flightCode) || cleanStr(it?.flightNumber);
  const provisionalFlightNo = cleanStr(it?.provisionalFlightNumber);
  const ticketUrl = cleanStr(it?.ticketFileUrl) || cleanStr(it?.ticketAttachmentUrl);

  const isIssued =
    isTripConfirmed || Boolean(officialPnr || officialFlightNo || ticketUrl);

  const flightNo =
    officialFlightNo || (!isTripConfirmed ? provisionalFlightNo : "");

  const departureTime = isIssued
    ? it?.departureTime || it?.provisionalDepartureTime || ""
    : it?.provisionalDepartureTime || it?.departureTime || "";

  const rawPrice = it?.ticketPrice ?? it?.actualCost;
  const parsedPrice =
    rawPrice !== null && rawPrice !== undefined && !isNaN(Number(rawPrice))
      ? Number(rawPrice)
      : null;

  // Ước tính thời lượng / giờ đến dùng chung công thức với trang chi tiết & email.
  const schedule = departureTime
    ? estimateFlightSchedule(it?.fromLocation, it?.toLocation, departureTime)
    : null;
  const arrivalParts = parseEstimatedDateTimeParts(schedule?.estimatedArrivalTime);
  const departureYmd = toVnYmd(departureTime);
  const arrivalDayOffset =
    arrivalParts && departureYmd
      ? computeCalendarDayOffset(departureYmd, arrivalParts.ymd)
      : 0;
  const airline = resolveAirlineFromFlightCode(flightNo);

  return {
    itineraryId: it?.id || `leg-${legIndex}`,
    legIndex: legIndex + 1,
    isReturnTrip: Boolean(it?.isReturnTrip) || legIndex > 0,
    fromLocation: it?.fromLocation || "",
    toLocation: it?.toLocation || "",
    ticketClass: it?.ticketClass || "ECONOMY",
    pnr: officialPnr,
    flightNo,
    airlineName: airline?.name || "",
    departureTime,
    estimatedTime: cleanStr(it?.estimatedTime),
    flightDurationLabel: schedule?.durationLabel || "",
    estimatedArrivalTime: schedule?.estimatedArrivalTime || "",
    arrivalDayOffset,
    localArrivalHint:
      schedule?.localArrivalTime && schedule.estimatedArrivalTime
        ? formatLocalArrivalHint(schedule.localArrivalTime, schedule.estimatedArrivalTime)
        : "",
    price: parsedPrice,
    ticketUrl,
    note: cleanStr(it?.ticketNote) || cleanStr(it?.adminNotes) || cleanStr(it?.note),
    isIssued,
    passengers: resolveTicketPassengers(it, allParticipants),
  };
}

/**
 * Chuẩn hóa toàn bộ danh sách vé theo từng chặng cho Web UI, PDF Export và QR Boarding Pass.
 */
export function formatTicketDataForDisplay(
  trip: BusinessTripRequest
): FormattedLegTicket[] {
  const isConfirmed = String(trip?.status || "").toUpperCase() === "CONFIRMED";
  const itineraries = Array.isArray(trip?.itineraries) ? trip.itineraries : [];
  const participants = Array.isArray(trip?.participants) ? trip.participants : [];

  return itineraries.map((it, idx) =>
    formatLegTicketForDisplay(it as any, participants, isConfirmed, idx)
  );
}
