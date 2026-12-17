import { formatAirportDisplay } from "@/lib/business-trip-locations";
import { resolveAirlineFromFlightCode as resolveGlobalAirlineFromFlightCode } from "@/lib/airlines-iata";

export const VN_TIME_ZONE = "Asia/Ho_Chi_Minh";

export interface AirlineInfo {
  code: string;
  name: string;
  badgeClass: string;
}

const AIRLINE_MAP: Record<string, { name: string; badgeClass: string }> = {
  VN: {
    name: "Vietnam Airlines",
    badgeClass:
      "bg-sky-50/90 text-sky-800 border-sky-200/80 dark:bg-sky-950/40 dark:text-sky-300 dark:border-sky-800/60",
  },
  VJ: {
    name: "Vietjet Air",
    badgeClass:
      "bg-rose-50/90 text-rose-800 border-rose-200/80 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800/60",
  },
  QH: {
    name: "Bamboo Airways",
    badgeClass:
      "bg-emerald-50/90 text-emerald-800 border-emerald-200/80 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/60",
  },
  VU: {
    name: "Vietravel Airlines",
    badgeClass:
      "bg-amber-50/90 text-amber-800 border-amber-200/80 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800/60",
  },
  BL: {
    name: "Pacific Airlines",
    badgeClass:
      "bg-slate-100 text-slate-700 border-slate-200/80 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-700",
  },
  SQ: {
    name: "Singapore Airlines",
    badgeClass:
      "bg-amber-50/90 text-amber-900 border-amber-200/80 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800/60",
  },
  TG: {
    name: "Thai Airways",
    badgeClass:
      "bg-purple-50/90 text-purple-800 border-purple-200/80 dark:bg-purple-950/40 dark:text-purple-300 dark:border-purple-800/60",
  },
  KE: {
    name: "Korean Air",
    badgeClass:
      "bg-sky-50/90 text-sky-800 border-sky-200/80 dark:bg-sky-950/40 dark:text-sky-300 dark:border-sky-800/60",
  },
  OZ: {
    name: "Asiana Airlines",
    badgeClass:
      "bg-slate-100 text-slate-700 border-slate-200/80 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-700",
  },
  NH: {
    name: "ANA",
    badgeClass:
      "bg-blue-50/90 text-blue-800 border-blue-200/80 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800/60",
  },
  JL: {
    name: "Japan Airlines",
    badgeClass:
      "bg-rose-50/90 text-rose-800 border-rose-200/80 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800/60",
  },
  QR: {
    name: "Qatar Airways",
    badgeClass:
      "bg-fuchsia-50/90 text-fuchsia-900 border-fuchsia-200/80 dark:bg-fuchsia-950/40 dark:text-fuchsia-300 dark:border-fuchsia-800/60",
  },
  EK: {
    name: "Emirates",
    badgeClass:
      "bg-red-50/90 text-red-800 border-red-200/80 dark:bg-red-950/40 dark:text-red-300 dark:border-red-800/60",
  },
  CX: {
    name: "Cathay Pacific",
    badgeClass:
      "bg-teal-50/90 text-teal-800 border-teal-200/80 dark:bg-teal-950/40 dark:text-teal-300 dark:border-teal-800/60",
  },
  QF: {
    name: "Qantas",
    badgeClass:
      "bg-rose-50/90 text-rose-800 border-rose-200/80 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800/60",
  },
  MH: {
    name: "Malaysia Airlines",
    badgeClass:
      "bg-blue-50/90 text-blue-800 border-blue-200/80 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800/60",
  },
  AK: {
    name: "AirAsia",
    badgeClass:
      "bg-rose-50/90 text-rose-800 border-rose-200/80 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800/60",
  },
  TR: {
    name: "Scoot",
    badgeClass:
      "bg-amber-50/90 text-amber-800 border-amber-200/80 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800/60",
  },
  CI: {
    name: "China Airlines",
    badgeClass:
      "bg-indigo-50/90 text-indigo-800 border-indigo-200/80 dark:bg-indigo-950/40 dark:text-indigo-300 dark:border-indigo-800/60",
  },
  BR: {
    name: "EVA Air",
    badgeClass:
      "bg-emerald-50/90 text-emerald-800 border-emerald-200/80 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/60",
  },
  AF: {
    name: "Air France",
    badgeClass:
      "bg-blue-50/90 text-blue-800 border-blue-200/80 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800/60",
  },
  LH: {
    name: "Lufthansa",
    badgeClass:
      "bg-slate-100 text-slate-800 border-slate-200/80 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-700",
  },
  BA: {
    name: "British Airways",
    badgeClass:
      "bg-blue-50/90 text-blue-800 border-blue-200/80 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800/60",
  },
  TK: {
    name: "Turkish Airlines",
    badgeClass:
      "bg-rose-50/90 text-rose-800 border-rose-200/80 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800/60",
  },
  EY: {
    name: "Etihad Airways",
    badgeClass:
      "bg-amber-50/90 text-amber-800 border-amber-200/80 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800/60",
  },
};

/**
 * Nhận diện hãng bay từ 2 ký tự đầu mã chuyến bay IATA (VD: "VN651" -> Vietnam Airlines)
 */
export function resolveAirlineFromFlightCode(
  flightCode: string | null | undefined
): AirlineInfo | null {
  const resolved = resolveGlobalAirlineFromFlightCode(flightCode);
  if (!resolved) return null;
  const entry = AIRLINE_MAP[resolved.iataCode];
  return {
    code: resolved.iataCode,
    name: resolved.name,
    badgeClass:
      entry?.badgeClass ||
      "bg-slate-100 text-slate-700 border-slate-200/80 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-700",
  };
}

export interface ParsedAirportDisplay {
  iata: string | null;
  airportName: string;
  cityCountry: string;
  subtitle: string;
  fullText: string;
}

/**
 * Tách mã IATA (VD: SGN, SIN, JFK), tên sân bay và thành phố cho giao diện Boarding Pass & Form đặt vé
 */
export function parseAirportDisplayParts(
  raw: string | null | undefined
): ParsedAirportDisplay {
  if (!raw || !raw.trim()) {
    return {
      iata: null,
      airportName: "",
      cityCountry: "",
      subtitle: "",
      fullText: "",
    };
  }

  const fullText = formatAirportDisplay(raw);
  const parenMatch = fullText.match(/\(\s*([A-Za-z]{3})\s*\)/);
  if (parenMatch?.[1]) {
    const iata = parenMatch[1].toUpperCase();
    const withoutCode = fullText
      .replace(/\s*\(\s*[A-Za-z]{3}\s*\)\s*/, " ")
      .replace(/\s+/g, " ")
      .trim();
    const parts = withoutCode.split(/\s*-\s*/);
    const airportName = (parts[0] || "").trim();
    const cityCountry = parts.slice(1).join(" - ").trim();
    const subtitle = cityCountry
      ? `${airportName} · ${cityCountry}`
      : airportName || fullText;
    return {
      iata,
      airportName: airportName || fullText,
      cityCountry,
      subtitle,
      fullText,
    };
  }

  const standalone = fullText.trim().match(/^([A-Za-z]{3})$/);
  if (standalone?.[1]) {
    return {
      iata: standalone[1].toUpperCase(),
      airportName: "",
      cityCountry: "",
      subtitle: "",
      fullText,
    };
  }

  return {
    iata: null,
    airportName: fullText,
    cityCountry: "",
    subtitle: "",
    fullText,
  };
}

/**
 * Định dạng thời lượng bay rút gọn (VD: 115 phút -> "1g 55p")
 */
export function formatCompactFlightDuration(minutes: number): string {
  const safe = Math.max(0, Math.round(minutes));
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  if (h <= 0) return `${m}p`;
  if (m === 0) return `${h}g`;
  return `${h}g ${String(m).padStart(2, "0")}p`;
}

export interface FlightDateTimeParts {
  time: string; // "13:00"
  date: string; // "03/12/2026"
  ymd: string; // "2026-12-03"
  full: string; // "13:00 · 03/12/2026"
}

/**
 * Tách giờ & ngày theo múi giờ Việt Nam (Asia/Ho_Chi_Minh)
 */
export function extractVnDateTimeParts(
  d: string | null | undefined
): FlightDateTimeParts | null {
  if (!d) return null;
  const trimmed = d.trim();
  if (!trimmed) return null;

  // Chuỗi datetime-local chưa kèm offset -> gắn +07:00 để hiển thị nhất quán
  const normalized =
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(trimmed)
      ? `${trimmed}:00+07:00`
      : /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(trimmed)
      ? `${trimmed}+07:00`
      : trimmed;

  try {
    const parsed = new Date(normalized);
    if (isNaN(parsed.getTime())) return null;
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: VN_TIME_ZONE,
      hour: "2-digit",
      minute: "2-digit",
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour12: false,
    }).formatToParts(parsed);
    const pick = (type: string) => parts.find((p) => p.type === type)?.value || "00";
    const hh = pick("hour") === "24" ? "00" : pick("hour");
    const mm = pick("minute");
    const dd = pick("day");
    const mo = pick("month");
    const yyyy = pick("year");
    return {
      time: `${hh}:${mm}`,
      date: `${dd}/${mo}/${yyyy}`,
      ymd: `${yyyy}-${mo}-${dd}`,
      full: `${hh}:${mm} · ${dd}/${mo}/${yyyy}`,
    };
  } catch {
    return null;
  }
}

/**
 * Tách giờ & ngày từ chuỗi định dạng của estimateFlightSchedule ("14:55 03/12/2026" hoặc "14:55, 03/12/2026")
 */
export function parseEstimatedDateTimeParts(
  formatted: string | null | undefined
): FlightDateTimeParts | null {
  if (!formatted) return null;
  const str = formatted.trim();

  const timeFirst = str.match(/^(\d{2}:\d{2})[,\s]+(\d{2})\/(\d{2})\/(\d{4})$/);
  if (timeFirst) {
    const [, time, dd, mo, yyyy] = timeFirst;
    const date = `${dd}/${mo}/${yyyy}`;
    return {
      time,
      date,
      ymd: `${yyyy}-${mo}-${dd}`,
      full: `${time} · ${date}`,
    };
  }

  const dateFirst = str.match(/^(\d{2})\/(\d{2})\/(\d{4})[,\s]+(\d{2}:\d{2})$/);
  if (dateFirst) {
    const [, dd, mo, yyyy, time] = dateFirst;
    const date = `${dd}/${mo}/${yyyy}`;
    return {
      time,
      date,
      ymd: `${yyyy}-${mo}-${dd}`,
      full: `${time} · ${date}`,
    };
  }

  return null;
}

/**
 * Tính số ngày chênh lệch theo lịch giữa ngày khởi hành và ngày đến (VD: +1 ngày)
 */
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

/**
 * Chuỗi chú thích giờ địa phương gọn gàng (chỉ thêm ngày nếu khác ngày đến VN)
 */
export function formatLocalArrivalHint(
  localArrivalTime: string,
  vnArrivalTime: string
): string {
  const localParts = parseEstimatedDateTimeParts(localArrivalTime);
  const vnParts = parseEstimatedDateTimeParts(vnArrivalTime);
  if (localParts && vnParts) {
    if (localParts.ymd === vnParts.ymd) {
      return `${localParts.time} giờ địa phương`;
    }
    return `${localParts.time} · ${localParts.date} giờ địa phương`;
  }
  return `${localArrivalTime} giờ địa phương`;
}

/**
 * Tính số đêm lưu trú giữa checkInDate và checkOutDate (YYYY-MM-DD).
 * Trả null nếu thiếu hoặc checkOutDate < checkInDate.
 */
export function calculateStayNights(
  checkInDate: string | null | undefined,
  checkOutDate: string | null | undefined
): number | null {
  if (!checkInDate || !checkOutDate) return null;
  const inMatch = checkInDate.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const outMatch = checkOutDate.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!inMatch || !outMatch) return null;
  const inUtc = Date.UTC(Number(inMatch[1]), Number(inMatch[2]) - 1, Number(inMatch[3]));
  const outUtc = Date.UTC(Number(outMatch[1]), Number(outMatch[2]) - 1, Number(outMatch[3]));
  const diffDays = Math.round((outUtc - inUtc) / 86_400_000);
  if (diffDays < 0) return null;
  return diffDays;
}
