import type { BtRegion } from "@/types/business-trip";
import worldAirportGeoRaw from "@/data/world-airport-geo.json";

/**
 * Tọa độ + múi giờ cho ~570 sân bay quốc tế (sinh bởi
 * `packages/web/scripts/fetch-world-airport-geo.mjs` từ nguồn OpenFlights).
 * File rỗng `{}` khi chưa chạy script — khi đó estimate cho các mã ngoài danh mục
 * chuẩn sẽ trả `null` thay vì ước tính sai.
 */
const WORLD_AIRPORT_GEO = worldAirportGeoRaw as Record<string, AirportGeo>;

export interface AirportGeo {
  lat: number;
  lng: number;
  timeZone: string; // Múi giờ chuẩn IANA: "Asia/Ho_Chi_Minh", "Europe/Kyiv", "Asia/Almaty"...
}

export interface AirportInfo {
  iata: string;
  name: string;
  city: string;
  country: string;
  region: BtRegion;
  displayName: string; // "Sân bay Quốc tế Tân Sơn Nhất (SGN) - TP. Hồ Chí Minh, Việt Nam"
}

/**
 * Sân bay trong danh mục chuẩn của module — BẮT BUỘC đủ `lat`, `lng`, `timeZone`.
 * Nếu thêm sân bay mới mà quên tọa độ/múi giờ, `tsc --noEmit` sẽ báo lỗi ngay.
 */
export interface Airport extends AirportInfo, AirportGeo {}

/**
 * Alias tương thích cho các nơi đang import (dropdown sân bay thế giới tải từ JSON
 * không kèm tọa độ nên phần geo để optional; danh mục chuẩn dùng `Airport`).
 */
export type AirportLocation = AirportInfo & Partial<AirportGeo>;

/** Toàn bộ mã IATA có mặt trong danh mục sân bay của module. */
export type AirportIata =
  // Nội địa — Miền Nam
  | "SGN" | "PQC" | "VCA" | "VCS" | "VKG" | "CAH"
  // Nội địa — Miền Bắc
  | "HAN" | "HPH" | "VDO" | "DIN" | "THD"
  // Nội địa — Miền Trung & Tây Nguyên
  | "DAD" | "CXR" | "HUI" | "UIH" | "VII" | "VCL" | "TBB" | "VDH" | "DLI" | "BMV" | "PXU"
  // Quốc tế
  | "SIN" | "BKK" | "DMK" | "HKT" | "KUL" | "CGK" | "DPS" | "MNL" | "PNH" | "SAI" | "VTE"
  | "ICN" | "GMP" | "PUS" | "NRT" | "HND" | "KIX" | "PVG" | "PEK" | "CAN" | "SZX" | "TPE" | "KHH" | "HKG"
  | "DXB" | "AUH" | "ALA" | "NQZ" | "SYD" | "MEL" | "CDG" | "FRA" | "LHR" | "KBP"
  | "LAX" | "SFO" | "JFK";

/**
 * Nguồn sự thật duy nhất cho tọa độ + múi giờ.
 * `Record<AirportIata, AirportGeo>` buộc MỌI mã IATA trong danh mục phải có đủ dữ liệu.
 */
export const AIRPORT_GEO: Record<AirportIata, AirportGeo> = {
  SGN: { lat: 10.8188, lng: 106.6519, timeZone: "Asia/Ho_Chi_Minh" },
  HAN: { lat: 21.2212, lng: 105.8072, timeZone: "Asia/Ho_Chi_Minh" },
  DAD: { lat: 16.0439, lng: 108.1994, timeZone: "Asia/Ho_Chi_Minh" },
  CXR: { lat: 11.9982, lng: 109.2194, timeZone: "Asia/Ho_Chi_Minh" },
  PQC: { lat: 10.1698, lng: 103.9931, timeZone: "Asia/Ho_Chi_Minh" },
  SIN: { lat: 1.3644, lng: 103.9915, timeZone: "Asia/Singapore" },
  BKK: { lat: 13.6900, lng: 100.7501, timeZone: "Asia/Bangkok" },
  ICN: { lat: 37.4602, lng: 126.4407, timeZone: "Asia/Seoul" },
  NRT: { lat: 35.7720, lng: 140.3929, timeZone: "Asia/Tokyo" },
  ALA: { lat: 43.3521, lng: 77.0405, timeZone: "Asia/Almaty" },
  MEL: { lat: -37.6690, lng: 144.8410, timeZone: "Australia/Melbourne" },
  SYD: { lat: -33.9399, lng: 151.1753, timeZone: "Australia/Sydney" },
  KUL: { lat: 2.7456, lng: 101.7072, timeZone: "Asia/Kuala_Lumpur" },
  HKG: { lat: 22.3080, lng: 113.9185, timeZone: "Asia/Hong_Kong" },
  DXB: { lat: 25.2532, lng: 55.3657, timeZone: "Asia/Dubai" },
  CDG: { lat: 49.0097, lng: 2.5479, timeZone: "Europe/Paris" },
  FRA: { lat: 50.0379, lng: 8.5622, timeZone: "Europe/Berlin" },
  LHR: { lat: 51.4700, lng: -0.4543, timeZone: "Europe/London" },
  KBP: { lat: 50.3450, lng: 30.8947, timeZone: "Europe/Kyiv" },
  LAX: { lat: 33.9416, lng: -118.4085, timeZone: "America/Los_Angeles" },
  JFK: { lat: 40.6413, lng: -73.7781, timeZone: "America/New_York" },
  VCA: { lat: 10.0851, lng: 105.7111, timeZone: "Asia/Ho_Chi_Minh" },
  VCS: { lat: 8.7318, lng: 106.6326, timeZone: "Asia/Ho_Chi_Minh" },
  VKG: { lat: 9.9580, lng: 105.1324, timeZone: "Asia/Ho_Chi_Minh" },
  CAH: { lat: 9.1777, lng: 105.1778, timeZone: "Asia/Ho_Chi_Minh" },
  HPH: { lat: 20.8194, lng: 106.7247, timeZone: "Asia/Ho_Chi_Minh" },
  VDO: { lat: 21.1178, lng: 107.4142, timeZone: "Asia/Ho_Chi_Minh" },
  DIN: { lat: 21.3975, lng: 103.0078, timeZone: "Asia/Ho_Chi_Minh" },
  THD: { lat: 19.9017, lng: 105.4678, timeZone: "Asia/Ho_Chi_Minh" },
  HUI: { lat: 16.4015, lng: 107.7028, timeZone: "Asia/Ho_Chi_Minh" },
  UIH: { lat: 13.9550, lng: 109.0422, timeZone: "Asia/Ho_Chi_Minh" },
  VII: { lat: 18.7376, lng: 105.6709, timeZone: "Asia/Ho_Chi_Minh" },
  VCL: { lat: 15.4033, lng: 108.7058, timeZone: "Asia/Ho_Chi_Minh" },
  TBB: { lat: 13.0496, lng: 109.3337, timeZone: "Asia/Ho_Chi_Minh" },
  VDH: { lat: 17.5150, lng: 106.5906, timeZone: "Asia/Ho_Chi_Minh" },
  DLI: { lat: 11.7506, lng: 108.3669, timeZone: "Asia/Ho_Chi_Minh" },
  BMV: { lat: 12.6683, lng: 108.1203, timeZone: "Asia/Ho_Chi_Minh" },
  PXU: { lat: 14.0045, lng: 108.0172, timeZone: "Asia/Ho_Chi_Minh" },
  DMK: { lat: 13.9126, lng: 100.6068, timeZone: "Asia/Bangkok" },
  HKT: { lat: 8.1132, lng: 98.3169, timeZone: "Asia/Bangkok" },
  CGK: { lat: -6.1256, lng: 106.6559, timeZone: "Asia/Jakarta" },
  DPS: { lat: -8.7482, lng: 115.1672, timeZone: "Asia/Makassar" },
  MNL: { lat: 14.5086, lng: 121.0194, timeZone: "Asia/Manila" },
  PNH: { lat: 11.5466, lng: 104.8441, timeZone: "Asia/Phnom_Penh" },
  SAI: { lat: 13.3690, lng: 104.2225, timeZone: "Asia/Phnom_Penh" },
  VTE: { lat: 17.9883, lng: 102.5633, timeZone: "Asia/Vientiane" },
  GMP: { lat: 37.5583, lng: 126.7906, timeZone: "Asia/Seoul" },
  PUS: { lat: 35.1795, lng: 128.9382, timeZone: "Asia/Seoul" },
  HND: { lat: 35.5494, lng: 139.7798, timeZone: "Asia/Tokyo" },
  KIX: { lat: 34.4347, lng: 135.2440, timeZone: "Asia/Tokyo" },
  PVG: { lat: 31.1443, lng: 121.8083, timeZone: "Asia/Shanghai" },
  PEK: { lat: 40.0799, lng: 116.6031, timeZone: "Asia/Shanghai" },
  CAN: { lat: 23.3924, lng: 113.2988, timeZone: "Asia/Shanghai" },
  SZX: { lat: 22.6393, lng: 113.8107, timeZone: "Asia/Shanghai" },
  TPE: { lat: 25.0797, lng: 121.2342, timeZone: "Asia/Taipei" },
  KHH: { lat: 22.5771, lng: 120.3500, timeZone: "Asia/Taipei" },
  AUH: { lat: 24.4330, lng: 54.6511, timeZone: "Asia/Dubai" },
  NQZ: { lat: 51.0222, lng: 71.4669, timeZone: "Asia/Almaty" },
  SFO: { lat: 37.6213, lng: -122.3790, timeZone: "America/Los_Angeles" },
};

export interface FlightScheduleEstimate {
  durationMinutes: number;
  durationLabel: string;
  estimatedArrivalTime: string;
  localArrivalTime?: string;
}

/** Trích mã IATA: ưu tiên "(XXX)" trong chuỗi hiển thị, sau đó mã đứng riêng, cuối cùng là token in hoa. */
function extractIataCode(input: string): string | undefined {
  const inParentheses = input.match(/\(\s*([A-Za-z]{3})\s*\)/);
  if (inParentheses?.[1]) return inParentheses[1].toUpperCase();

  const standalone = input.trim().match(/^([A-Za-z]{3})$/);
  if (standalone?.[1]) return standalone[1].toUpperCase();

  const upperToken = input.match(/(?:^|[^A-Za-z])([A-Z]{3})(?=[^A-Za-z]|$)/);
  return upperToken?.[1];
}

export interface ResolvedAirportGeo extends AirportGeo {
  iata: string;
}

function findAirport(input: string | null | undefined): ResolvedAirportGeo | undefined {
  if (!input) return undefined;
  const raw = input.trim();
  const normalized = raw.toLowerCase();
  const code = extractIataCode(raw);

  const pick = (airport: Airport): ResolvedAirportGeo => ({
    iata: airport.iata,
    lat: airport.lat,
    lng: airport.lng,
    timeZone: airport.timeZone,
  });

  // 1. Khớp chính xác displayName
  const byDisplayName = BT_AIRPORTS.find(
    (item) => item.displayName.toLowerCase() === normalized
  );
  if (byDisplayName) return pick(byDisplayName);

  // 2. Khớp mã IATA: ưu tiên danh mục chuẩn, sau đó tới chỉ mục tọa độ 570 sân bay quốc tế
  if (code) {
    const byIata = BT_AIRPORTS.find((item) => item.iata === code);
    if (byIata) return pick(byIata);

    const worldGeo = WORLD_AIRPORT_GEO[code];
    if (worldGeo) return { iata: code, ...worldGeo };
  }

  // 3. Fallback: dò theo tên sân bay rồi tới thành phố
  const byName = BT_AIRPORTS.find((item) =>
    normalized.includes(item.name.toLowerCase())
  );
  if (byName) return pick(byName);

  const byCity = BT_AIRPORTS.find((item) =>
    normalized.includes(item.city.toLowerCase())
  );
  if (byCity) return pick(byCity);

  return undefined;
}

export function estimateFlightSchedule(
  fromLocation: string | null | undefined,
  toLocation: string | null | undefined,
  departureTime: string | Date | null | undefined
): FlightScheduleEstimate | null {
  try {
    const from = findAirport(fromLocation);
    const to = findAirport(toLocation);
    const departure = departureTime ? new Date(departureTime) : null;
    if (
      !from ||
      !to ||
      !departure ||
      Number.isNaN(departure.getTime()) ||
      !Number.isFinite(from.lat) ||
      !Number.isFinite(from.lng) ||
      !Number.isFinite(to.lat) ||
      !Number.isFinite(to.lng)
    ) {
      return null;
    }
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
    const estimatedArrivalTime =
      format("Asia/Ho_Chi_Minh") ?? arrival.toLocaleString("vi-VN");
    const targetTz = typeof to.timeZone === "string" ? to.timeZone.trim() : "";
    const localArrivalTime =
      targetTz && targetTz !== "Asia/Ho_Chi_Minh"
        ? format(targetTz) ?? undefined
        : undefined;
    return { durationMinutes, durationLabel, estimatedArrivalTime, localArrivalTime };
  } catch {
    return null;
  }
}

export interface CityLocation {
  name: string;
  province?: string;
  country: string;
  region: BtRegion;
  displayName: string;
}

// ─────────────────────────────────────────────────────────────────────────────
// DANH MỤC SÂN BAY ĐẦY ĐỦ PHÂN THEO 4 KHU VỰC
// Format chuẩn: {Tên sân bay} ({Mã IATA}) - {Thành phố}, {Quốc gia}
// Tọa độ/múi giờ KHÔNG khai báo ở đây: lấy từ AIRPORT_GEO theo `iata`.
// `AirportSeed` buộc `iata` phải nằm trong `AirportIata`, nên thêm sân bay mới
// mà quên bổ sung AIRPORT_GEO sẽ bị `tsc --noEmit` báo lỗi ngay.
// ─────────────────────────────────────────────────────────────────────────────
interface AirportSeed extends AirportInfo {
  iata: AirportIata;
}

const AIRPORT_SEEDS: AirportSeed[] = [
  // ── MIỀN NAM (SOUTHERN) ─────────────────────────────────────────────────────
  {
    iata: "SGN",
    name: "Sân bay Quốc tế Tân Sơn Nhất",
    city: "TP. Hồ Chí Minh",
    country: "Việt Nam",
    region: "SOUTHERN",
    displayName: "Sân bay Quốc tế Tân Sơn Nhất (SGN) - TP. Hồ Chí Minh, Việt Nam",
  },
  {
    iata: "PQC",
    name: "Sân bay Quốc tế Phú Quốc",
    city: "Phú Quốc (Kiên Giang)",
    country: "Việt Nam",
    region: "SOUTHERN",
    displayName: "Sân bay Quốc tế Phú Quốc (PQC) - Kiên Giang, Việt Nam",
  },
  {
    iata: "VCA",
    name: "Sân bay Quốc tế Cần Thơ",
    city: "Cần Thơ",
    country: "Việt Nam",
    region: "SOUTHERN",
    displayName: "Sân bay Quốc tế Cần Thơ (VCA) - Cần Thơ, Việt Nam",
  },
  {
    iata: "VCS",
    name: "Sân bay Côn Đảo",
    city: "Côn Đảo (Bà Rịa - Vũng Tàu)",
    country: "Việt Nam",
    region: "SOUTHERN",
    displayName: "Sân bay Côn Đảo (VCS) - Bà Rịa - Vũng Tàu, Việt Nam",
  },
  {
    iata: "VKG",
    name: "Sân bay Rạch Giá",
    city: "Rạch Giá (Kiên Giang)",
    country: "Việt Nam",
    region: "SOUTHERN",
    displayName: "Sân bay Rạch Giá (VKG) - Kiên Giang, Việt Nam",
  },
  {
    iata: "CAH",
    name: "Sân bay Cà Mau",
    city: "Cà Mau",
    country: "Việt Nam",
    region: "SOUTHERN",
    displayName: "Sân bay Cà Mau (CAH) - Cà Mau, Việt Nam",
  },

  // ── MIỀN BẮC (NORTH) ────────────────────────────────────────────────────────
  {
    iata: "HAN",
    name: "Sân bay Quốc tế Nội Bài",
    city: "Hà Nội",
    country: "Việt Nam",
    region: "NORTH",
    displayName: "Sân bay Quốc tế Nội Bài (HAN) - Hà Nội, Việt Nam",
  },
  {
    iata: "HPH",
    name: "Sân bay Quốc tế Cát Bi",
    city: "Hải Phòng",
    country: "Việt Nam",
    region: "NORTH",
    displayName: "Sân bay Quốc tế Cát Bi (HPH) - Hải Phòng, Việt Nam",
  },
  {
    iata: "VDO",
    name: "Sân bay Quốc tế Vân Đồn",
    city: "Quảng Ninh",
    country: "Việt Nam",
    region: "NORTH",
    displayName: "Sân bay Quốc tế Vân Đồn (VDO) - Quảng Ninh, Việt Nam",
  },
  {
    iata: "DIN",
    name: "Sân bay Điện Biên Phủ",
    city: "Điện Biên",
    country: "Việt Nam",
    region: "NORTH",
    displayName: "Sân bay Điện Biên Phủ (DIN) - Điện Biên, Việt Nam",
  },
  {
    iata: "THD",
    name: "Sân bay Thọ Xuân",
    city: "Thanh Hóa",
    country: "Việt Nam",
    region: "NORTH",
    displayName: "Sân bay Thọ Xuân (THD) - Thanh Hóa, Việt Nam",
  },

  // ── MIỀN TRUNG & TÂY NGUYÊN (CENTRAL) ────────────────────────────────────────
  {
    iata: "DAD",
    name: "Sân bay Quốc tế Đà Nẵng",
    city: "Đà Nẵng",
    country: "Việt Nam",
    region: "CENTRAL",
    displayName: "Sân bay Quốc tế Đà Nẵng (DAD) - Đà Nẵng, Việt Nam",
  },
  {
    iata: "CXR",
    name: "Sân bay Quốc tế Cam Ranh",
    city: "Nha Trang (Khánh Hòa)",
    country: "Việt Nam",
    region: "CENTRAL",
    displayName: "Sân bay Quốc tế Cam Ranh (CXR) - Khánh Hòa, Việt Nam",
  },
  {
    iata: "HUI",
    name: "Sân bay Quốc tế Phú Bài",
    city: "Huế (Thừa Thiên Huế)",
    country: "Việt Nam",
    region: "CENTRAL",
    displayName: "Sân bay Quốc tế Phú Bài (HUI) - Thừa Thiên Huế, Việt Nam",
  },
  {
    iata: "UIH",
    name: "Sân bay Phù Cát",
    city: "Quy Nhơn (Bình Định)",
    country: "Việt Nam",
    region: "CENTRAL",
    displayName: "Sân bay Phù Cát (UIH) - Bình Định, Việt Nam",
  },
  {
    iata: "VII",
    name: "Sân bay Quốc tế Vinh",
    city: "Vinh (Nghệ An)",
    country: "Việt Nam",
    region: "CENTRAL",
    displayName: "Sân bay Quốc tế Vinh (VII) - Nghệ An, Việt Nam",
  },
  {
    iata: "VCL",
    name: "Sân bay Chu Lai",
    city: "Quảng Nam",
    country: "Việt Nam",
    region: "CENTRAL",
    displayName: "Sân bay Chu Lai (VCL) - Quảng Nam, Việt Nam",
  },
  {
    iata: "TBB",
    name: "Sân bay Tuy Hòa",
    city: "Tuy Hòa (Phú Yên)",
    country: "Việt Nam",
    region: "CENTRAL",
    displayName: "Sân bay Tuy Hòa (TBB) - Phú Yên, Việt Nam",
  },
  {
    iata: "VDH",
    name: "Sân bay Đồng Hới",
    city: "Đồng Hới (Quảng Bình)",
    country: "Việt Nam",
    region: "CENTRAL",
    displayName: "Sân bay Đồng Hới (VDH) - Quảng Bình, Việt Nam",
  },
  {
    iata: "DLI",
    name: "Sân bay Quốc tế Liên Khương",
    city: "Đà Lạt (Lâm Đồng)",
    country: "Việt Nam",
    region: "CENTRAL",
    displayName: "Sân bay Quốc tế Liên Khương (DLI) - Lâm Đồng, Việt Nam",
  },
  {
    iata: "BMV",
    name: "Sân bay Buôn Ma Thuột",
    city: "Buôn Ma Thuột (Đắk Lắk)",
    country: "Việt Nam",
    region: "CENTRAL",
    displayName: "Sân bay Buôn Ma Thuột (BMV) - Đắk Lắk, Việt Nam",
  },
  {
    iata: "PXU",
    name: "Sân bay Pleiku",
    city: "Pleiku (Gia Lai)",
    country: "Việt Nam",
    region: "CENTRAL",
    displayName: "Sân bay Pleiku (PXU) - Gia Lai, Việt Nam",
  },

  // ── NƯỚC NGOÀI (ABROAD) ─────────────────────────────────────────────────────
  // Đông Nam Á
  {
    iata: "SIN",
    name: "Sân bay Quốc tế Changi",
    city: "Singapore",
    country: "Singapore",
    region: "ABROAD",
    displayName: "Sân bay Quốc tế Changi (SIN) - Singapore, Singapore",
  },
  {
    iata: "BKK",
    name: "Sân bay Quốc tế Suvarnabhumi",
    city: "Bangkok",
    country: "Thái Lan",
    region: "ABROAD",
    displayName: "Sân bay Quốc tế Suvarnabhumi (BKK) - Bangkok, Thái Lan",
  },
  {
    iata: "DMK",
    name: "Sân bay Quốc tế Don Mueang",
    city: "Bangkok",
    country: "Thái Lan",
    region: "ABROAD",
    displayName: "Sân bay Quốc tế Don Mueang (DMK) - Bangkok, Thái Lan",
  },
  {
    iata: "HKT",
    name: "Sân bay Quốc tế Phuket",
    city: "Phuket",
    country: "Thái Lan",
    region: "ABROAD",
    displayName: "Sân bay Quốc tế Phuket (HKT) - Phuket, Thái Lan",
  },
  {
    iata: "KUL",
    name: "Sân bay Quốc tế Kuala Lumpur",
    city: "Kuala Lumpur",
    country: "Malaysia",
    region: "ABROAD",
    displayName: "Sân bay Quốc tế Kuala Lumpur (KUL) - Kuala Lumpur, Malaysia",
  },
  {
    iata: "CGK",
    name: "Sân bay Quốc tế Soekarno-Hatta",
    city: "Jakarta",
    country: "Indonesia",
    region: "ABROAD",
    displayName: "Sân bay Quốc tế Soekarno-Hatta (CGK) - Jakarta, Indonesia",
  },
  {
    iata: "DPS",
    name: "Sân bay Quốc tế Ngurah Rai (Bali)",
    city: "Bali",
    country: "Indonesia",
    region: "ABROAD",
    displayName: "Sân bay Quốc tế Ngurah Rai (DPS) - Bali, Indonesia",
  },
  {
    iata: "MNL",
    name: "Sân bay Quốc tế Ninoy Aquino",
    city: "Manila",
    country: "Philippines",
    region: "ABROAD",
    displayName: "Sân bay Quốc tế Ninoy Aquino (MNL) - Manila, Philippines",
  },
  {
    iata: "PNH",
    name: "Sân bay Quốc tế Phnom Penh",
    city: "Phnom Penh",
    country: "Campuchia",
    region: "ABROAD",
    displayName: "Sân bay Quốc tế Phnom Penh (PNH) - Phnom Penh, Campuchia",
  },
  {
    iata: "SAI",
    name: "Sân bay Quốc tế Siem Reap–Angkor",
    city: "Siem Reap",
    country: "Campuchia",
    region: "ABROAD",
    displayName: "Sân bay Quốc tế Siem Reap–Angkor (SAI) - Siem Reap, Campuchia",
  },
  {
    iata: "VTE",
    name: "Sân bay Quốc tế Wattay",
    city: "Vientiane",
    country: "Lào",
    region: "ABROAD",
    displayName: "Sân bay Quốc tế Wattay (VTE) - Vientiane, Lào",
  },

  // Đông Bắc Á
  {
    iata: "ICN",
    name: "Sân bay Quốc tế Incheon",
    city: "Seoul",
    country: "Hàn Quốc",
    region: "ABROAD",
    displayName: "Sân bay Quốc tế Incheon (ICN) - Seoul, Hàn Quốc",
  },
  {
    iata: "GMP",
    name: "Sân bay Quốc tế Gimpo",
    city: "Seoul",
    country: "Hàn Quốc",
    region: "ABROAD",
    displayName: "Sân bay Quốc tế Gimpo (GMP) - Seoul, Hàn Quốc",
  },
  {
    iata: "PUS",
    name: "Sân bay Quốc tế Gimhae (Busan)",
    city: "Busan",
    country: "Hàn Quốc",
    region: "ABROAD",
    displayName: "Sân bay Quốc tế Gimhae (PUS) - Busan, Hàn Quốc",
  },
  {
    iata: "NRT",
    name: "Sân bay Quốc tế Narita",
    city: "Tokyo",
    country: "Nhật Bản",
    region: "ABROAD",
    displayName: "Sân bay Quốc tế Narita (NRT) - Tokyo, Nhật Bản",
  },
  {
    iata: "HND",
    name: "Sân bay Quốc tế Haneda",
    city: "Tokyo",
    country: "Nhật Bản",
    region: "ABROAD",
    displayName: "Sân bay Quốc tế Haneda (HND) - Tokyo, Nhật Bản",
  },
  {
    iata: "KIX",
    name: "Sân bay Quốc tế Kansai",
    city: "Osaka",
    country: "Nhật Bản",
    region: "ABROAD",
    displayName: "Sân bay Quốc tế Kansai (KIX) - Osaka, Nhật Bản",
  },
  {
    iata: "PVG",
    name: "Sân bay Quốc tế Phố Đông (Pudong)",
    city: "Thượng Hải",
    country: "Trung Quốc",
    region: "ABROAD",
    displayName: "Sân bay Quốc tế Phố Đông (PVG) - Thượng Hải, Trung Quốc",
  },
  {
    iata: "PEK",
    name: "Sân bay Quốc tế Thủ Đô Bắc Kinh",
    city: "Bắc Kinh",
    country: "Trung Quốc",
    region: "ABROAD",
    displayName: "Sân bay Quốc tế Thủ Đô (PEK) - Bắc Kinh, Trung Quốc",
  },
  {
    iata: "CAN",
    name: "Sân bay Quốc tế Bạch Vân (Baiyun)",
    city: "Quảng Châu",
    country: "Trung Quốc",
    region: "ABROAD",
    displayName: "Sân bay Quốc tế Bạch Vân (CAN) - Quảng Châu, Trung Quốc",
  },
  {
    iata: "SZX",
    name: "Sân bay Quốc tế Bảo An (Bao'an)",
    city: "Thâm Quyến",
    country: "Trung Quốc",
    region: "ABROAD",
    displayName: "Sân bay Quốc tế Bảo An (SZX) - Thâm Quyến, Trung Quốc",
  },
  {
    iata: "TPE",
    name: "Sân bay Quốc tế Đào Viên (Taoyuan)",
    city: "Đài Bắc",
    country: "Đài Loan",
    region: "ABROAD",
    displayName: "Sân bay Quốc tế Đào Viên (TPE) - Đài Bắc, Đài Loan",
  },
  {
    iata: "KHH",
    name: "Sân bay Quốc tế Cao Hùng",
    city: "Cao Hùng",
    country: "Đài Loan",
    region: "ABROAD",
    displayName: "Sân bay Quốc tế Cao Hùng (KHH) - Cao Hùng, Đài Loan",
  },
  {
    iata: "HKG",
    name: "Sân bay Quốc tế Hồng Kông",
    city: "Hồng Kông",
    country: "Hồng Kông",
    region: "ABROAD",
    displayName: "Sân bay Quốc tế Hồng Kông (HKG) - Hồng Kông, Hồng Kông",
  },

  // Trung Đông, Châu Âu, Úc, Mỹ
  {
    iata: "DXB",
    name: "Sân bay Quốc tế Dubai",
    city: "Dubai",
    country: "UAE",
    region: "ABROAD",
    displayName: "Sân bay Quốc tế Dubai (DXB) - Dubai, UAE",
  },
  {
    iata: "AUH",
    name: "Sân bay Quốc tế Zayed (Abu Dhabi)",
    city: "Abu Dhabi",
    country: "UAE",
    region: "ABROAD",
    displayName: "Sân bay Quốc tế Zayed (AUH) - Abu Dhabi, UAE",
  },
  {
    iata: "ALA",
    name: "Sân bay Quốc tế Almaty",
    city: "Almaty",
    country: "Kazakhstan",
    region: "ABROAD",
    displayName: "Sân bay Quốc tế Almaty (ALA) - Almaty, Kazakhstan",
  },
  {
    iata: "NQZ",
    name: "Sân bay Quốc tế Nursultan Nazarbayev",
    city: "Astana",
    country: "Kazakhstan",
    region: "ABROAD",
    displayName: "Sân bay Quốc tế Nursultan Nazarbayev (NQZ) - Astana, Kazakhstan",
  },
  {
    iata: "SYD",
    name: "Sân bay Quốc tế Kingsford Smith",
    city: "Sydney",
    country: "Úc",
    region: "ABROAD",
    displayName: "Sân bay Quốc tế Kingsford Smith (SYD) - Sydney, Úc",
  },
  {
    iata: "MEL",
    name: "Sân bay Quốc tế Melbourne",
    city: "Melbourne",
    country: "Úc",
    region: "ABROAD",
    displayName: "Sân bay Quốc tế Melbourne (MEL) - Melbourne, Úc",
  },
  {
    iata: "CDG",
    name: "Sân bay Quốc tế Charles de Gaulle",
    city: "Paris",
    country: "Pháp",
    region: "ABROAD",
    displayName: "Sân bay Quốc tế Charles de Gaulle (CDG) - Paris, Pháp",
  },
  {
    iata: "FRA",
    name: "Sân bay Quốc tế Frankfurt",
    city: "Frankfurt",
    country: "Đức",
    region: "ABROAD",
    displayName: "Sân bay Quốc tế Frankfurt (FRA) - Frankfurt, Đức",
  },
  {
    iata: "LHR",
    name: "Sân bay Quốc tế London Heathrow",
    city: "London",
    country: "Anh",
    region: "ABROAD",
    displayName: "Sân bay Quốc tế London Heathrow (LHR) - London, Anh",
  },
  {
    iata: "KBP",
    name: "Sân bay Quốc tế Boryspil",
    city: "Kyiv",
    country: "Ukraina",
    region: "ABROAD",
    displayName: "Sân bay Quốc tế Boryspil (KBP) - Kyiv, Ukraina",
  },
  {
    iata: "LAX",
    name: "Sân bay Quốc tế Los Angeles",
    city: "Los Angeles",
    country: "Mỹ",
    region: "ABROAD",
    displayName: "Sân bay Quốc tế Los Angeles (LAX) - Los Angeles, Mỹ",
  },
  {
    iata: "SFO",
    name: "Sân bay Quốc tế San Francisco",
    city: "San Francisco",
    country: "Mỹ",
    region: "ABROAD",
    displayName: "Sân bay Quốc tế San Francisco (SFO) - San Francisco, Mỹ",
  },
  {
    iata: "JFK",
    name: "Sân bay Quốc tế John F. Kennedy",
    city: "New York",
    country: "Mỹ",
    region: "ABROAD",
    displayName: "Sân bay Quốc tế John F. Kennedy (JFK) - New York, Mỹ",
  },
];

/** Danh mục sân bay chuẩn — mỗi phần tử LUÔN có đủ `lat`, `lng`, `timeZone`. */
export const BT_AIRPORTS: Airport[] = AIRPORT_SEEDS.map((seed) => ({
  ...seed,
  ...AIRPORT_GEO[seed.iata],
}));

// ─────────────────────────────────────────────────────────────────────────────
// ─────────────────────────────────────────────────────────────────────────────
export const BT_CITIES_BY_REGION: Record<BtRegion, string[]> = {
  SOUTHERN: [
    "TP. Hồ Chí Minh",
    "Bình Dương",
    "Đồng Nai",
    "Bà Rịa - Vũng Tàu",
    "Long An",
    "Tây Ninh",
    "Cần Thơ",
    "Kiên Giang (Phú Quốc)",
    "Tiền Giang",
    "Bến Tre",
    "Vĩnh Long",
    "Trà Vinh",
    "Hậu Giang",
    "Sóc Trăng",
    "Đồng Tháp",
    "An Giang",
    "Bạc Liêu",
    "Cà Mau",
    "Bình Phước",
    "Bình Thuận",
  ],
  NORTH: [
    "Hà Nội",
    "Hải Phòng",
    "Quảng Ninh (Hạ Long / Vân Đồn)",
    "Bắc Ninh",
    "Hưng Yên",
    "Hải Dương",
    "Vĩnh Phúc",
    "Bắc Giang",
    "Thái Nguyên",
    "Hà Nam",
    "Nam Định",
    "Ninh Bình",
    "Thanh Hóa",
    "Phú Thọ",
    "Lào Cai (Sa Pa)",
    "Hòa Bình",
    "Lạng Sơn",
    "Sơn La",
    "Điện Biên",
    "Yên Bái",
    "Tuyên Quang",
    "Thái Bình",
  ],
  CENTRAL: [
    "Đà Nẵng",
    "Thừa Thiên Huế",
    "Khánh Hòa (Nha Trang / Cam Ranh)",
    "Bình Định (Quy Nhơn)",
    "Quảng Nam (Hội An / Tam Kỳ)",
    "Quảng Ngãi",
    "Phú Yên (Tuy Hòa)",
    "Nghệ An (Vinh)",
    "Hà Tĩnh",
    "Quảng Bình (Đồng Hới)",
    "Quảng Trị",
    "Lâm Đồng (Đà Lạt)",
    "Đắk Lắk (Buôn Ma Thuột)",
    "Gia Lai (Pleiku)",
    "Kon Tum",
    "Đắk Nông",
    "Ninh Thuận (Phan Rang)",
  ],
  ABROAD: [
    "Singapore (Singapore)",
    "Bangkok (Thái Lan)",
    "Phuket (Thái Lan)",
    "Kuala Lumpur (Malaysia)",
    "Jakarta (Indonesia)",
    "Bali (Indonesia)",
    "Manila (Philippines)",
    "Phnom Penh (Campuchia)",
    "Siem Reap (Campuchia)",
    "Vientiane (Lào)",
    "Seoul (Hàn Quốc)",
    "Busan (Hàn Quốc)",
    "Tokyo (Nhật Bản)",
    "Osaka (Nhật Bản)",
    "Thượng Hải (Trung Quốc)",
    "Bắc Kinh (Trung Quốc)",
    "Quảng Châu (Trung Quốc)",
    "Thâm Quyến (Trung Quốc)",
    "Đài Bắc (Đài Loan)",
    "Cao Hùng (Đài Loan)",
    "Hồng Kông (Hồng Kông)",
    "Dubai (UAE)",
    "Abu Dhabi (UAE)",
    "Almaty (Kazakhstan)",
    "Astana (Kazakhstan)",
    "Sydney (Úc)",
    "Melbourne (Úc)",
    "Paris (Pháp)",
    "Frankfurt (Đức)",
    "London (Anh)",
    "Los Angeles (Mỹ)",
    "San Francisco (Mỹ)",
    "New York (Mỹ)",
  ],
};

// ─────────────────────────────────────────────────────────────────────────────
// HÀM HELPER CHUẨN HÓA HIỂN THỊ SÂN BAY (Tên Sân Bay - Thành phố, Quốc Gia)
// Tự động map từ mã ngắn cũ (SGN, HAN, Hồ Chí Minh (SGN)...) sang tên đầy đủ
// ─────────────────────────────────────────────────────────────────────────────
export function formatAirportDisplay(input: string | null | undefined): string {
  if (!input) return "—";
  const str = input.trim();

  // 1. Kiểm tra nếu đã khớp với displayName của sân bay có sẵn
  const exact = BT_AIRPORTS.find((a) => a.displayName.toLowerCase() === str.toLowerCase());
  if (exact) return exact.displayName;

  // 2. Tìm theo mã IATA, ưu tiên mã nằm trong ngoặc: "... (KBP) - Kyiv, Ukraina"
  const code = extractIataCode(str);
  if (code) {
    const foundByIata = BT_AIRPORTS.find((a) => a.iata === code);
    if (foundByIata) return foundByIata.displayName;
  }

  // 3. Tìm theo từ khóa thành phố / tên sân bay
  const lower = str.toLowerCase();
  const foundByCity = BT_AIRPORTS.find(
    (a) =>
      lower.includes(a.city.toLowerCase()) ||
      lower.includes(a.name.toLowerCase()) ||
      lower.includes(a.iata.toLowerCase())
  );
  if (foundByCity) return foundByCity.displayName;

  // 4. Nếu là chuỗi tự nhập khác, giữ nguyên hiển thị
  return str;
}

// ─────────────────────────────────────────────────────────────────────────────
// LỌC DANH SÁCH SÂN BAY THEO KHU VỰC
// ─────────────────────────────────────────────────────────────────────────────
export function getAirportsByRegion(region: BtRegion): AirportLocation[] {
  return BT_AIRPORTS.filter((a) => a.region === region);
}

// ─────────────────────────────────────────────────────────────────────────────
// LỌC TỈNH/THÀNH PHỐ THEO KHU VỰC
// ─────────────────────────────────────────────────────────────────────────────
export function getCitiesByRegion(region: BtRegion): string[] {
  return BT_CITIES_BY_REGION[region] || [];
}

// ─────────────────────────────────────────────────────────────────────────────
// LAZY-LOAD DANH SÁCH SÂN BAY QUỐC TẾ (~600 airports)
// Chỉ tải khi user chọn "Nước Ngoài" lần đầu tiên → tối ưu bundle size
// ─────────────────────────────────────────────────────────────────────────────
let worldAirportsCache: AirportLocation[] | null = null;

export async function getWorldAirports(): Promise<AirportLocation[]> {
  if (worldAirportsCache) {
    return worldAirportsCache;
  }

  try {
    const mod = await import("@/data/world-airports.json");
    const airports = (mod.default ?? mod) as AirportLocation[];
    // Gắn tọa độ/múi giờ nếu chỉ mục đã được sinh (script fetch-world-airport-geo).
    worldAirportsCache = (Array.isArray(airports) ? airports : []).map((airport) => {
      const geo = WORLD_AIRPORT_GEO[String(airport.iata || "").toUpperCase()];
      return geo ? { ...airport, ...geo } : airport;
    });
    return worldAirportsCache;
  } catch (error) {
    console.error("Failed to load world-airports.json:", error);
    // Fallback: trả về danh sách ABROAD hiện tại từ BT_AIRPORTS
    return BT_AIRPORTS.filter((a) => a.region === "ABROAD");
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// SẮP XẾP SÂN BAY: VN HUBS (SGN/HAN/DAD/CXR) LÊN ĐẦU DANH SÁCH ABROAD
// ─────────────────────────────────────────────────────────────────────────────
const VN_HUB_IATA = ["SGN", "HAN", "DAD", "CXR"];

export function sortAirportsWithVNFirst(airports: AirportLocation[]): AirportLocation[] {
  return [...airports].sort((a, b) => {
    const aIsVN = VN_HUB_IATA.includes(a.iata);
    const bIsVN = VN_HUB_IATA.includes(b.iata);

    if (aIsVN && !bIsVN) return -1;
    if (!aIsVN && bIsVN) return 1;

    // Nếu cả 2 đều VN hoặc đều không VN, giữ nguyên thứ tự alphabet
    return a.displayName.localeCompare(b.displayName, "vi");
  });
}

