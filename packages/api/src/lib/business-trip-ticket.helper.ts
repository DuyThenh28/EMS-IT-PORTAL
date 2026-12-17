import {
  estimateFlightSchedule,
  resolveAirlineFromFlightCode,
  toVnYmd,
  parseEstimatedDateTimeParts,
  computeCalendarDayOffset,
  formatLocalArrivalHint,
} from "./business-trip-flight";

const PLACEHOLDERS = new Set(["CHUA_CAP_PNR", "CHUA_CO_MA_BAY"]);

function cleanStr(v: unknown): string {
  const t = String(v ?? "").trim();
  return PLACEHOLDERS.has(t) ? "" : t;
}

export interface FormattedTicketPassenger {
  id?: string;
  fullName: string;
  businessEmail: string;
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
  it: any,
  allParticipants: any[]
): FormattedTicketPassenger[] {
  const list = Array.isArray(allParticipants) ? allParticipants : [];
  const rawEmails: string[] = Array.isArray(it?.passengerEmails)
    ? it.passengerEmails
    : [];
  const emails = rawEmails
    .map((e) => String(e ?? "").toLowerCase().trim())
    .filter(Boolean);

  const matched =
    emails.length > 0
      ? list.filter((p) =>
          emails.includes(String(p?.businessEmail ?? "").toLowerCase().trim())
        )
      : list;

  const source = matched.length > 0 ? matched : list;
  return source.map((p) => ({
    id: p?.id,
    fullName: String(p?.fullName || p?.businessEmail || "—"),
    businessEmail: String(p?.businessEmail || ""),
    idCardNumber: String(p?.idCardNumber || ""),
    passportNumber: String(p?.passportNumber || ""),
    cccdExpiryDate: p?.cccdExpiryDate ? String(p.cccdExpiryDate) : "",
  }));
}

/**
 * Single Source of Truth: Chuẩn hóa dữ liệu vé của 1 chặng bay.
 * Khi vé đã xuất (CONFIRMED hoặc đã có PNR / Số hiệu / File vé chính thức),
 * thông tin chính thức sẽ ghi đè thông tin dự kiến ban đầu.
 */
export function formatLegTicketForDisplay(
  it: any,
  allParticipants: any[],
  isTripConfirmed: boolean,
  legIndex = 0
): FormattedLegTicket {
  const officialPnr = cleanStr(it?.pnr) || cleanStr(it?.bookingCode);
  const officialFlightNo = cleanStr(it?.flightCode) || cleanStr(it?.flightNumber);
  const provisionalFlightNo = cleanStr(it?.provisionalFlightNumber);
  const ticketUrl = cleanStr(it?.ticketFileUrl) || cleanStr(it?.ticketAttachmentUrl);

  const isIssued =
    isTripConfirmed || Boolean(officialPnr || officialFlightNo || ticketUrl);

  const flightNo =
    officialFlightNo || (!isTripConfirmed ? provisionalFlightNo : "");

  const officialDeparture = it?.departureTime
    ? new Date(it.departureTime).toISOString()
    : "";
  const provisionalDeparture = it?.provisionalDepartureTime
    ? new Date(it.provisionalDepartureTime).toISOString()
    : "";

  const departureTime = isIssued
    ? officialDeparture || provisionalDeparture
    : provisionalDeparture || officialDeparture;

  const rawPrice = it?.ticketPrice ?? it?.actualCost;
  const parsedPrice =
    rawPrice !== null && rawPrice !== undefined && !isNaN(Number(rawPrice))
      ? Number(rawPrice)
      : null;

  // Ước tính thời lượng / giờ đến dùng chung công thức với web & PDF.
  const schedule = departureTime
    ? estimateFlightSchedule(it?.fromLocation, it?.toLocation, departureTime)
    : null;
  const arrivalParts = parseEstimatedDateTimeParts(schedule?.estimatedArrivalTime);
  const departureYmd = toVnYmd(departureTime);
  const arrivalDayOffset =
    arrivalParts && departureYmd
      ? computeCalendarDayOffset(departureYmd, arrivalParts.ymd)
      : 0;
  const localArrivalHint =
    schedule?.localArrivalTime && schedule.estimatedArrivalTime
      ? formatLocalArrivalHint(schedule.localArrivalTime, schedule.estimatedArrivalTime)
      : "";
  const airline = resolveAirlineFromFlightCode(flightNo);

  return {
    itineraryId: String(it?.id || `leg-${legIndex}`),
    legIndex: legIndex + 1,
    isReturnTrip: Boolean(it?.isReturnTrip) || legIndex > 0,
    fromLocation: String(it?.fromLocation || ""),
    toLocation: String(it?.toLocation || ""),
    ticketClass: String(it?.ticketClass || "ECONOMY"),
    pnr: officialPnr,
    flightNo,
    airlineName: airline?.name || "",
    departureTime,
    estimatedTime: cleanStr(it?.estimatedTime),
    flightDurationLabel: schedule?.durationLabel || "",
    estimatedArrivalTime: schedule?.estimatedArrivalTime || "",
    arrivalDayOffset,
    localArrivalHint,
    price: parsedPrice,
    ticketUrl,
    note: cleanStr(it?.ticketNote) || cleanStr(it?.adminNotes) || cleanStr(it?.note),
    isIssued,
    passengers: resolveTicketPassengers(it, allParticipants),
  };
}

/**
 * Chuẩn hóa toàn bộ danh sách vé theo từng chặng cho cả API, Email, PDF và Web UI.
 */
export function formatTicketDataForDisplay(trip: any): FormattedLegTicket[] {
  const isConfirmed = String(trip?.status || "").toUpperCase() === "CONFIRMED";
  const itineraries: any[] = Array.isArray(trip?.itineraries) ? trip.itineraries : [];
  const participants: any[] = Array.isArray(trip?.participants) ? trip.participants : [];

  return itineraries.map((it, idx) =>
    formatLegTicketForDisplay(it, participants, isConfirmed, idx)
  );
}

/**
 * Gắn object `ticket` chuẩn hóa vào từng itinerary trong response của API GET /business-trips/:id
 * và ghi đè các trường dự kiến bằng thông tin vé chính thức khi đã xuất vé.
 */
export function applyTicketSourceOfTruth<T extends { status?: string; itineraries?: any[]; participants?: any[] }>(
  trip: T
): T {
  if (!trip || !Array.isArray(trip.itineraries)) return trip;
  const isConfirmed = String(trip.status || "").toUpperCase() === "CONFIRMED";
  const participants = Array.isArray(trip.participants) ? trip.participants : [];

  const normalizedItineraries = trip.itineraries.map((it, idx) => {
    const ticket = formatLegTicketForDisplay(it, participants, isConfirmed, idx);
    if (!ticket.isIssued) {
      return { ...it, ticket };
    }
    return {
      ...it,
      bookingCode: ticket.pnr || it.bookingCode,
      pnr: ticket.pnr || it.pnr,
      flightNumber: ticket.flightNo || it.flightNumber,
      flightCode: ticket.flightNo || it.flightCode,
      provisionalFlightNumber: isConfirmed
        ? ticket.flightNo || null
        : it.provisionalFlightNumber,
      provisionalDepartureTime: isConfirmed
        ? it.departureTime
        : it.provisionalDepartureTime,
      ticket,
    };
  });

  return {
    ...trip,
    itineraries: normalizedItineraries,
  };
}
