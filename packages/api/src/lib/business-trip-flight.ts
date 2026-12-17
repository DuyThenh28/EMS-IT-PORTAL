/**
 * Ước tính thời gian bay / giờ đến / hãng bay cho module Business Trip (server-side).
 *
 * Đây là bản mirror của `packages/web/src/lib/business-trip-locations.ts`
 * (`estimateFlightSchedule`) và `packages/web/src/lib/business-trip-flight-ui.ts`
 * (`resolveAirlineFromFlightCode`, `computeCalendarDayOffset`,
 * `formatLocalArrivalHint`). Giữ nguyên công thức để Email / PDF / Trang chi tiết
 * cho ra cùng một con số. Khi sửa công thức ở web, BẮT BUỘC cập nhật file này.
 */
import { resolveAirlineFromFlightCode as resolveGlobalAirlineFromFlightCode } from "./airlines-iata";

export const VN_TIME_ZONE = "Asia/Ho_Chi_Minh";

export interface AirportGeo {
  lat: number;
  lng: number;
  timeZone: string;
}

/** Toạ độ + múi giờ các sân bay có trong danh mục Business Trip (đồng bộ web AIRPORT_GEO). */
const AIRPORT_GEO: Record<string, AirportGeo> = {
  SGN: { lat: 10.8188, lng: 106.6519, timeZone: "Asia/Ho_Chi_Minh" },
  HAN: { lat: 21.2212, lng: 105.8072, timeZone: "Asia/Ho_Chi_Minh" },
  DAD: { lat: 16.0439, lng: 108.1994, timeZone: "Asia/Ho_Chi_Minh" },
  CXR: { lat: 11.9982, lng: 109.2194, timeZone: "Asia/Ho_Chi_Minh" },
  PQC: { lat: 10.1698, lng: 103.9931, timeZone: "Asia/Ho_Chi_Minh" },
  SIN: { lat: 1.3644, lng: 103.9915, timeZone: "Asia/Singapore" },
  BKK: { lat: 13.69, lng: 100.7501, timeZone: "Asia/Bangkok" },
  ICN: { lat: 37.4602, lng: 126.4407, timeZone: "Asia/Seoul" },
  NRT: { lat: 35.772, lng: 140.3929, timeZone: "Asia/Tokyo" },
  ALA: { lat: 43.3521, lng: 77.0405, timeZone: "Asia/Almaty" },
  MEL: { lat: -37.669, lng: 144.841, timeZone: "Australia/Melbourne" },
  SYD: { lat: -33.9399, lng: 151.1753, timeZone: "Australia/Sydney" },
  KUL: { lat: 2.7456, lng: 101.7072, timeZone: "Asia/Kuala_Lumpur" },
  HKG: { lat: 22.308, lng: 113.9185, timeZone: "Asia/Hong_Kong" },
  DXB: { lat: 25.2532, lng: 55.3657, timeZone: "Asia/Dubai" },
  CDG: { lat: 49.0097, lng: 2.5479, timeZone: "Europe/Paris" },
  FRA: { lat: 50.0379, lng: 8.5622, timeZone: "Europe/Berlin" },
  LHR: { lat: 51.47, lng: -0.4543, timeZone: "Europe/London" },
  KBP: { lat: 50.345, lng: 30.8947, timeZone: "Europe/Kyiv" },
  LAX: { lat: 33.9416, lng: -118.4085, timeZone: "America/Los_Angeles" },
  JFK: { lat: 40.6413, lng: -73.7781, timeZone: "America/New_York" },
  VCA: { lat: 10.0851, lng: 105.7111, timeZone: "Asia/Ho_Chi_Minh" },
  VCS: { lat: 8.7318, lng: 106.6326, timeZone: "Asia/Ho_Chi_Minh" },
  VKG: { lat: 9.958, lng: 105.1324, timeZone: "Asia/Ho_Chi_Minh" },
  CAH: { lat: 9.1777, lng: 105.1778, timeZone: "Asia/Ho_Chi_Minh" },
  HPH: { lat: 20.8194, lng: 106.7247, timeZone: "Asia/Ho_Chi_Minh" },
  VDO: { lat: 21.1178, lng: 107.4142, timeZone: "Asia/Ho_Chi_Minh" },
  DIN: { lat: 21.3975, lng: 103.0078, timeZone: "Asia/Ho_Chi_Minh" },
  THD: { lat: 19.9017, lng: 105.4678, timeZone: "Asia/Ho_Chi_Minh" },
  HUI: { lat: 16.4015, lng: 107.7028, timeZone: "Asia/Ho_Chi_Minh" },
  UIH: { lat: 13.955, lng: 109.0422, timeZone: "Asia/Ho_Chi_Minh" },
  VII: { lat: 18.7376, lng: 105.6709, timeZone: "Asia/Ho_Chi_Minh" },
  VCL: { lat: 15.4033, lng: 108.7058, timeZone: "Asia/Ho_Chi_Minh" },
  TBB: { lat: 13.0496, lng: 109.3337, timeZone: "Asia/Ho_Chi_Minh" },
  VDH: { lat: 17.515, lng: 106.5906, timeZone: "Asia/Ho_Chi_Minh" },
  DLI: { lat: 11.7506, lng: 108.3669, timeZone: "Asia/Ho_Chi_Minh" },
  BMV: { lat: 12.6683, lng: 108.1203, timeZone: "Asia/Ho_Chi_Minh" },
  PXU: { lat: 14.0045, lng: 108.0172, timeZone: "Asia/Ho_Chi_Minh" },
  DMK: { lat: 13.9126, lng: 100.6068, timeZone: "Asia/Bangkok" },
  HKT: { lat: 8.1132, lng: 98.3169, timeZone: "Asia/Bangkok" },
  CGK: { lat: -6.1256, lng: 106.6559, timeZone: "Asia/Jakarta" },
  DPS: { lat: -8.7482, lng: 115.1672, timeZone: "Asia/Makassar" },
  MNL: { lat: 14.5086, lng: 121.0194, timeZone: "Asia/Manila" },
  PNH: { lat: 11.5466, lng: 104.8441, timeZone: "Asia/Phnom_Penh" },
  SAI: { lat: 13.369, lng: 104.2225, timeZone: "Asia/Phnom_Penh" },
  VTE: { lat: 17.9883, lng: 102.5633, timeZone: "Asia/Vientiane" },
  GMP: { lat: 37.5583, lng: 126.7906, timeZone: "Asia/Seoul" },
  PUS: { lat: 35.1795, lng: 128.9382, timeZone: "Asia/Seoul" },
  HND: { lat: 35.5494, lng: 139.7798, timeZone: "Asia/Tokyo" },
  KIX: { lat: 34.4347, lng: 135.244, timeZone: "Asia/Tokyo" },
  PVG: { lat: 31.1443, lng: 121.8083, timeZone: "Asia/Shanghai" },
  PEK: { lat: 40.0799, lng: 116.6031, timeZone: "Asia/Shanghai" },
  CAN: { lat: 23.3924, lng: 113.2988, timeZone: "Asia/Shanghai" },
  SZX: { lat: 22.6393, lng: 113.8107, timeZone: "Asia/Shanghai" },
  TPE: { lat: 25.0797, lng: 121.2342, timeZone: "Asia/Taipei" },
  KHH: { lat: 22.5771, lng: 120.35, timeZone: "Asia/Taipei" },
  AUH: { lat: 24.433, lng: 54.6511, timeZone: "Asia/Dubai" },
  NQZ: { lat: 51.0222, lng: 71.4669, timeZone: "Asia/Almaty" },
  SFO: { lat: 37.6213, lng: -122.379, timeZone: "America/Los_Angeles" },
};

export interface FlightScheduleEstimate {
  durationMinutes: number;
  durationLabel: string;
  estimatedArrivalTime: string;
  localArrivalTime?: string;
}

export interface FlightDateTimeParts {
  time: string;
  date: string;
  ymd: string;
  full: string;
}

/** Trích mã IATA: ưu tiên "(XXX)", sau đó mã đứng riêng, cuối cùng token in hoa. */
function extractIataCode(input: string): string | undefined {
  const inParentheses = input.match(/\(\s*([A-Za-z]{3})\s*\)/);
  if (inParentheses?.[1]) return inParentheses[1].toUpperCase();

  const standalone = input.trim().match(/^([A-Za-z]{3})$/);
  if (standalone?.[1]) return standalone[1].toUpperCase();

  const upperToken = input.match(/(?:^|[^A-Za-z])([A-Z]{3})(?=[^A-Za-z]|$)/);
  return upperToken?.[1];
}

/** Tìm toạ độ sân bay từ chuỗi vị trí (displayName hoặc mã IATA). */
export function resolveAirportGeo(
  input: string | null | undefined
): (AirportGeo & { iata: string }) | undefined {
  if (!input) return undefined;
  const raw = String(input).trim();
  if (!raw) return undefined;
  const code = extractIataCode(raw);
  if (code && AIRPORT_GEO[code]) return { iata: code, ...AIRPORT_GEO[code] };

  const upper = raw.toUpperCase();
  for (const key of Object.keys(AIRPORT_GEO)) {
    const re = new RegExp(`(?:^|[^A-Z])${key}(?:[^A-Z]|$)`);
    if (re.test(upper)) return { iata: key, ...AIRPORT_GEO[key] };
  }
  return undefined;
}

/**
 * Ước tính thời lượng bay + giờ đến dự kiến (VN) + giờ địa phương nơi đến.
 * Công thức giống hệt web: haversine, tốc độ 720/820/860 km/h, buffer 30/35 phút, làm tròn 5 phút.
 */
export function estimateFlightSchedule(
  fromLocation: string | null | undefined,
  toLocation: string | null | undefined,
  departureTime: string | Date | null | undefined
): FlightScheduleEstimate | null {
  try {
    const from = resolveAirportGeo(fromLocation);
    const to = resolveAirportGeo(toLocation);
    const departure = departureTime ? new Date(departureTime) : null;
    if (!from || !to || !departure || Number.isNaN(departure.getTime())) return null;

    const radians = (value: number) => (value * Math.PI) / 180;
    const dLat = radians(to.lat - from.lat);
    const dLng = radians(to.lng - from.lng);
    const rawA =
      Math.sin(dLat / 2) ** 2 +
      Math.cos(radians(from.lat)) * Math.cos(radians(to.lat)) * Math.sin(dLng / 2) ** 2;
    const a = Math.min(1, Math.max(0, rawA));
    const distance = 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    const speed = distance < 800 ? 720 : distance <= 3000 ? 820 : 860;
    const buffer = distance < 800 ? 30 : 35;
    const durationMinutes = Math.max(5, Math.round(((distance / speed) * 60 + buffer) / 5) * 5);

    const arrival = new Date(departure.getTime() + durationMinutes * 60_000);
    if (Number.isNaN(arrival.getTime())) return null;

    const format = (timeZone: string): string | null => {
      try {
        return arrival.toLocaleString("vi-VN", {
          timeZone,
          hour: "2-digit",
          minute: "2-digit",
          day: "2-digit",
          month: "2-digit",
          year: "numeric",
        });
      } catch {
        return null;
      }
    };

    const durationLabel = `${Math.floor(durationMinutes / 60)} giờ ${String(
      durationMinutes % 60
    ).padStart(2, "0")} phút`;
    const estimatedArrivalTime = format(VN_TIME_ZONE) ?? arrival.toLocaleString("vi-VN");
    const targetTz = typeof to.timeZone === "string" ? to.timeZone.trim() : "";
    const localArrivalTime =
      targetTz && targetTz !== VN_TIME_ZONE ? format(targetTz) ?? undefined : undefined;

    return { durationMinutes, durationLabel, estimatedArrivalTime, localArrivalTime };
  } catch {
    return null;
  }
}

/** "2h05" — nhãn thời lượng bay gọn cho dòng thông tin. */
export function formatCompactFlightDuration(durationMinutes: number): string {
  if (!Number.isFinite(durationMinutes) || durationMinutes <= 0) return "";
  const h = Math.floor(durationMinutes / 60);
  const m = durationMinutes % 60;
  if (h <= 0) return `${m}p`;
  return `${h}h${String(m).padStart(2, "0")}`;
}

/** Tách giờ & ngày từ chuỗi của estimateFlightSchedule ("14:55 03/12/2026"). */
export function parseEstimatedDateTimeParts(
  formatted: string | null | undefined
): FlightDateTimeParts | null {
  if (!formatted) return null;
  const str = formatted.trim();

  const timeFirst = str.match(/^(\d{2}:\d{2})[,\s]+(\d{2})\/(\d{2})\/(\d{4})$/);
  if (timeFirst) {
    const [, time, dd, mo, yyyy] = timeFirst;
    const date = `${dd}/${mo}/${yyyy}`;
    return { time, date, ymd: `${yyyy}-${mo}-${dd}`, full: `${time} · ${date}` };
  }

  const dateFirst = str.match(/^(\d{2})\/(\d{2})\/(\d{4})[,\s]+(\d{2}:\d{2})$/);
  if (dateFirst) {
    const [, dd, mo, yyyy, time] = dateFirst;
    const date = `${dd}/${mo}/${yyyy}`;
    return { time, date, ymd: `${yyyy}-${mo}-${dd}`, full: `${time} · ${date}` };
  }

  return null;
}

/** Số ngày chênh lệch theo lịch giữa ngày khởi hành (VN) và ngày đến (VN). */
export function computeCalendarDayOffset(
  departureYmd: string | null | undefined,
  arrivalYmd: string | null | undefined
): number {
  if (!departureYmd || !arrivalYmd) return 0;
  const dm = departureYmd.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const am = arrivalYmd.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!dm || !am) return 0;
  const depUtc = Date.UTC(Number(dm[1]), Number(dm[2]) - 1, Number(dm[3]));
  const arrUtc = Date.UTC(Number(am[1]), Number(am[2]) - 1, Number(am[3]));
  return Math.round((arrUtc - depUtc) / 86_400_000);
}

/** Giờ địa phương nơi đến; chỉ kèm ngày khi khác ngày đến theo giờ VN. */
export function formatLocalArrivalHint(
  localArrivalTime: string,
  vnArrivalTime: string
): string {
  const localParts = parseEstimatedDateTimeParts(localArrivalTime);
  const vnParts = parseEstimatedDateTimeParts(vnArrivalTime);
  if (localParts && vnParts) {
    if (localParts.ymd === vnParts.ymd) return `${localParts.time} giờ địa phương`;
    return `${localParts.time} · ${localParts.date} giờ địa phương`;
  }
  return `${localArrivalTime} giờ địa phương`;
}

/** Nhận diện hãng bay từ 2 ký tự đầu mã chuyến (VD: "VN651" -> Vietnam Airlines). */
export function resolveAirlineFromFlightCode(
  flightCode: string | null | undefined
): { code: string; name: string } | null {
  const resolved = resolveGlobalAirlineFromFlightCode(flightCode);
  return resolved ? { code: resolved.iataCode, name: resolved.name } : null;
}

/** Định dạng ngày (YYYY-MM-DD, giờ VN) để so sánh chênh lệch ngày. */
export function toVnYmd(date: Date | string | null | undefined): string | null {
  if (!date) return null;
  const d = new Date(date);
  if (Number.isNaN(d.getTime())) return null;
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
