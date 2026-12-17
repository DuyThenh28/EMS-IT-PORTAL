import type {
  BtRegion,
  BtStayProvince,
  BtStayType,
  BusinessTripItinerary,
  BusinessTripParticipant,
  BusinessTripStay,
} from "@/types/business-trip";
import { BT_AIRPORTS, type AirportLocation } from "@/lib/business-trip-locations";

export interface StayLocationOption {
  value: string;
  label: string;
  subLabel?: string;
  isPreferred?: boolean;
  badge?: string;
  iconType: "city";
}

// Các tỉnh/thành nội địa thường đi công tác nhưng chưa có sân bay thương mại
const EXTRA_DOMESTIC_STAY_LOCATIONS: Array<{ label: string; regionLabel: string }> = [
  { label: "Tp. Vũng Tàu", regionLabel: "Bà Rịa - Vũng Tàu" },
  { label: "Bình Dương", regionLabel: "Đông Nam Bộ" },
  { label: "Đồng Nai", regionLabel: "Đông Nam Bộ" },
  { label: "Long An", regionLabel: "Đồng bằng sông Cửu Long" },
  { label: "Tây Ninh", regionLabel: "Đông Nam Bộ" },
  { label: "Bình Phước", regionLabel: "Đông Nam Bộ" },
  { label: "Bình Thuận", regionLabel: "Nam Trung Bộ" },
  { label: "Bắc Ninh", regionLabel: "Đồng bằng sông Hồng" },
  { label: "Bắc Giang", regionLabel: "Đông Bắc Bộ" },
  { label: "Hưng Yên", regionLabel: "Đồng bằng sông Hồng" },
  { label: "Hải Dương", regionLabel: "Đồng bằng sông Hồng" },
  { label: "Vĩnh Phúc", regionLabel: "Đồng bằng sông Hồng" },
  { label: "Thái Nguyên", regionLabel: "Đông Bắc Bộ" },
  { label: "Hà Nam", regionLabel: "Đồng bằng sông Hồng" },
  { label: "Nam Định", regionLabel: "Đồng bằng sông Hồng" },
  { label: "Ninh Bình", regionLabel: "Đồng bằng sông Hồng" },
  { label: "Phú Thọ", regionLabel: "Đông Bắc Bộ" },
  { label: "Lào Cai (Sa Pa)", regionLabel: "Tây Bắc Bộ" },
  { label: "Hòa Bình", regionLabel: "Tây Bắc Bộ" },
  { label: "Thái Bình", regionLabel: "Đồng bằng sông Hồng" },
  { label: "Quảng Ngãi", regionLabel: "Nam Trung Bộ" },
  { label: "Hà Tĩnh", regionLabel: "Bắc Trung Bộ" },
  { label: "Quảng Trị", regionLabel: "Bắc Trung Bộ" },
  { label: "Ninh Thuận (Phan Rang)", regionLabel: "Nam Trung Bộ" },
  { label: "Kon Tum", regionLabel: "Tây Nguyên" },
  { label: "Đắk Nông", regionLabel: "Tây Nguyên" },
  { label: "Tiền Giang", regionLabel: "Đồng bằng sông Cửu Long" },
  { label: "Bến Tre", regionLabel: "Đồng bằng sông Cửu Long" },
  { label: "Vĩnh Long", regionLabel: "Đồng bằng sông Cửu Long" },
  { label: "An Giang", regionLabel: "Đồng bằng sông Cửu Long" },
  { label: "Đồng Tháp", regionLabel: "Đồng bằng sông Cửu Long" },
];

const MAJOR_DOMESTIC_LABELS = [
  "Tp. Hồ Chí Minh",
  "Tp. Hà Nội",
  "Tp. Đà Nẵng",
  "Tp. Hải Phòng",
  "Tp. Vũng Tàu",
];

function normalizeLocationKey(str: string): string {
  return str
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .replace(/^tp\.?\s*/i, "")
    .toLowerCase()
    .trim();
}

function formatDomesticAirportCity(airport: AirportLocation): string {
  const matched = matchPublicHouseProvince(airport.displayName);
  if (matched === "HN") return "Tp. Hà Nội";
  if (matched === "HP") return "Tp. Hải Phòng";
  if (matched === "ĐN") return "Tp. Đà Nẵng";
  if (matched === "VT") return "Tp. Vũng Tàu";
  if (matched === "HCM") return "Tp. Hồ Chí Minh";

  // Đổi dạng "Nha Trang (Khánh Hòa)" -> "Khánh Hòa (Nha Trang)" để dễ tìm cả tên tỉnh lẫn tên TP
  const parenMatch = airport.city.match(/^(.+?)\s*\((.+?)\)$/);
  if (parenMatch) {
    const cityName = parenMatch[1].trim();
    const provName = parenMatch[2].trim();
    if (cityName.toLowerCase() !== provName.toLowerCase()) {
      return `${provName} (${cityName})`;
    }
  }
  return extractStayCityFromAirport(airport.displayName, false) || airport.city;
}

/**
 * Xây dựng danh sách gợi ý Địa điểm lưu trú (unique) từ dữ liệu Sân bay hiện có:
 * - Nhóm Trong nước (DOMESTIC): trích từ sân bay nội địa + bổ sung các tỉnh/TP công tác lớn
 * - Nhóm Nước ngoài (ABROAD): trích toàn bộ "Thành phố, Quốc gia" từ danh sách sân bay quốc tế
 */
export function buildStayLocationOptions(
  departureRegion: BtRegion,
  worldAirports?: AirportLocation[] | null
): StayLocationOption[] {
  const seen = new Set<string>();
  const results: StayLocationOption[] = [];

  if (departureRegion === "ABROAD") {
    const featuredAbroad = BT_AIRPORTS.filter((a) => a.region === "ABROAD");
    const mergedAirports = [
      ...featuredAbroad,
      ...(Array.isArray(worldAirports) ? worldAirports : []),
    ];

    for (const airport of mergedAirports) {
      const countryLower = (airport.country || "").trim().toLowerCase();
      if (countryLower === "việt nam" || countryLower === "vietnam") continue;

      const label = extractStayCityFromAirport(airport.displayName, true);
      if (!label) continue;

      const key = normalizeLocationKey(label);
      if (!key || seen.has(key)) continue;
      seen.add(key);

      const isFeatured = featuredAbroad.some((f) => f.iata === airport.iata);
      results.push({
        value: label,
        label,
        subLabel: airport.country || undefined,
        isPreferred: isFeatured,
        badge: isFeatured ? "Phổ biến" : undefined,
        iconType: "city",
      });
    }

    return results;
  }

  // Nhóm Trong nước (DOMESTIC): ưu tiên 5 TP lớn trước, tiếp theo các tỉnh có sân bay nội địa, cuối cùng tỉnh bổ sung
  for (const major of MAJOR_DOMESTIC_LABELS) {
    const key = normalizeLocationKey(major);
    if (seen.has(key)) continue;
    seen.add(key);
    results.push({
      value: major,
      label: major,
      subLabel: "Việt Nam",
      isPreferred: true,
      badge: "Nội địa VN",
      iconType: "city",
    });
  }

  const domesticAirports = BT_AIRPORTS.filter((a) => a.region !== "ABROAD");
  for (const airport of domesticAirports) {
    const label = formatDomesticAirportCity(airport);
    if (!label) continue;
    const key = normalizeLocationKey(label);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    results.push({
      value: label,
      label,
      subLabel: `Sân bay ${airport.iata} · Việt Nam`,
      isPreferred: false,
      iconType: "city",
    });
  }

  for (const extra of EXTRA_DOMESTIC_STAY_LOCATIONS) {
    const key = normalizeLocationKey(extra.label);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    results.push({
      value: extra.label,
      label: extra.label,
      subLabel: `${extra.regionLabel} · Việt Nam`,
      isPreferred: false,
      iconType: "city",
    });
  }

  return results;
}

export const STAY_PROVINCE_OPTIONS: Array<{
  code: BtStayProvince;
  label: string;
  region: BtRegion;
}> = [
  { code: "HN", label: "Tp.Hà Nội", region: "NORTH" },
  { code: "HP", label: "Tp.Hải Phòng", region: "NORTH" },
  { code: "ĐN", label: "Tp.Đà Nẵng", region: "CENTRAL" },
  { code: "VT", label: "Tp.Vũng Tàu", region: "SOUTHERN" },
  { code: "HCM", label: "Tp.Hồ Chí Minh", region: "SOUTHERN" },
];

export interface StayDirtyFlag {
  checkInDirty?: boolean;
  checkOutDirty?: boolean;
  locationDirty?: boolean;
}

export function getProvinceLabelByCode(code?: string | null): string {
  const found = STAY_PROVINCE_OPTIONS.find((p) => p.code === code);
  return found ? found.label : "Tp.Hà Nội";
}

export function getDefaultProvinceByRegion(region: BtRegion): {
  code: BtStayProvince;
  label: string;
} {
  if (region === "NORTH") return { code: "HN", label: "Tp.Hà Nội" };
  if (region === "CENTRAL") return { code: "ĐN", label: "Tp.Đà Nẵng" };
  return { code: "HCM", label: "Tp.Hồ Chí Minh" };
}

export function normalizeStayType(raw?: string | null): "PUBLIC_HOUSE" | "HOTEL" {
  if (raw === "PUBLIC_HOUSE" || raw === "OFFICIAL_HOUSE") return "PUBLIC_HOUSE";
  return "HOTEL";
}

/**
 * Khớp mã sân bay / tên địa điểm nội địa sang 1 trong 5 tỉnh/TP Nhà công vụ Coteccons.
 * Trả null nếu không thuộc 5 TP (để tránh ép sai tỉnh).
 */
export function matchPublicHouseProvince(locationStr?: string | null): BtStayProvince | null {
  const loc = (locationStr || "").toLowerCase();
  if (!loc) return null;
  if (loc.includes("hải phòng") || loc.includes("hai phong") || /\b(hph|hp)\b/.test(loc)) return "HP";
  if (loc.includes("hà nội") || loc.includes("ha noi") || /\b(han|hn)\b/.test(loc)) return "HN";
  if (loc.includes("đà nẵng") || loc.includes("da nang") || /\b(dad|đn|dn)\b/.test(loc)) return "ĐN";
  if (loc.includes("vũng tàu") || loc.includes("vung tau") || /\b(vcs|vt)\b/.test(loc)) return "VT";
  if (
    loc.includes("hồ chí minh") ||
    loc.includes("ho chi minh") ||
    /\b(sgn|hcm)\b/.test(loc)
  ) {
    return "HCM";
  }
  return null;
}

export function inferProvinceCodeFromLocation(
  province?: string | null,
  location?: string | null
): BtStayProvince {
  if (province) {
    const upper = province.trim().toUpperCase();
    if (upper === "HP" || upper === "HN" || upper === "ĐN" || upper === "VT" || upper === "HCM") {
      return upper as BtStayProvince;
    }
    if (upper === "DN") return "ĐN";
  }
  return matchPublicHouseProvince(location) || "HN";
}

/**
 * Parse sạch tên Thành phố / Quốc gia từ chuỗi sân bay:
 * - "Sân bay Quốc tế John F. Kennedy (JFK) - New York, Mỹ" -> "New York, Mỹ"
 * - "Sân bay Quốc tế Changi (SIN) - Singapore, Singapore" -> "Singapore"
 * - "Sân bay Quốc tế Nội Bài (HAN) - Hà Nội, Việt Nam" -> "Tp. Hà Nội"
 * - "Sân bay Quốc tế Cam Ranh (CXR) - Nha Trang, Việt Nam" -> "Nha Trang"
 */
export function extractStayCityFromAirport(
  toLocation?: string | null,
  isAbroad = false
): string {
  const raw = (toLocation || "").trim();
  if (!raw) return "";

  const dashParts = raw.split(" - ");
  const placePart = dashParts.length > 1 ? dashParts.slice(1).join(" - ").trim() : raw;
  const commaParts = placePart
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  if (isAbroad) {
    if (commaParts.length >= 2) {
      return commaParts[0].toLowerCase() === commaParts[1].toLowerCase()
        ? commaParts[0]
        : `${commaParts[0]}, ${commaParts[1]}`;
    }
    return commaParts[0] || placePart;
  }

  // Nội địa: chuẩn hóa 5 TP lớn thành "Tp. <Tên>" nếu khớp, các tỉnh khác bỏ ", Việt Nam"
  const matched = matchPublicHouseProvince(raw);
  if (matched === "HN") return "Tp. Hà Nội";
  if (matched === "HP") return "Tp. Hải Phòng";
  if (matched === "ĐN") return "Tp. Đà Nẵng";
  if (matched === "VT") return "Tp. Vũng Tàu";
  if (matched === "HCM") return "Tp. Hồ Chí Minh";

  if (
    commaParts.length >= 2 &&
    commaParts[commaParts.length - 1].toLowerCase() === "việt nam"
  ) {
    return commaParts.slice(0, -1).join(", ");
  }
  return commaParts[0] || placePart;
}

function toDateOnlyStr(isoOrLocal?: string | null): string {
  if (!isoOrLocal) return "";
  const trimmed = isoOrLocal.trim();
  if (!trimmed) return "";
  const datePart = trimmed.split("T")[0];
  return /^\d{4}-\d{2}-\d{2}$/.test(datePart) ? datePart : "";
}

function calcTotalNights(checkInDate: string, checkOutDate: string): number {
  if (!checkInDate || !checkOutDate) return 1;
  const diff = Math.round(
    (new Date(checkOutDate).getTime() - new Date(checkInDate).getTime()) /
      (1000 * 60 * 60 * 24)
  );
  return Math.max(1, isNaN(diff) ? 1 : diff);
}

export function getParticipantTokens(participants: BusinessTripParticipant[]): string[] {
  return participants
    .map((p, i) => (p.businessEmail || "").trim().toLowerCase() || `pax_${i + 1}`)
    .filter(Boolean);
}

/**
 * Tính auto-fill cho 1 thẻ lưu trú dựa trên đúng các chặng bay của nhóm hành khách trong thẻ đó:
 * - Check-in = ngày bay đi sớm nhất (min)
 * - Check-out = ngày bay về muộn nhất (max), để trống nếu chỉ 1 chiều
 * - Địa điểm = điểm đến chặng đi đầu của nhóm hành khách (tôn trọng dirtyFlags)
 */
export function applyAutoFillToStays(params: {
  stays: BusinessTripStay[];
  itineraries: BusinessTripItinerary[];
  participants: BusinessTripParticipant[];
  departureRegion: BtRegion;
  stayDirtyFlags: Record<number, StayDirtyFlag>;
  stayExplicitPax: Record<number, boolean>;
}): { stays: BusinessTripStay[]; changed: boolean } {
  const { stays, itineraries, participants, departureRegion, stayDirtyFlags, stayExplicitPax } =
    params;

  if (itineraries.length === 0 || stays.length === 0) {
    return { stays, changed: false };
  }

  const allPaxTokens = getParticipantTokens(participants);
  const validTokenSet = new Set(allPaxTokens);
  const isAbroad = departureRegion === "ABROAD";

  let changed = false;
  const next = stays.map((st, idx) => {
    const flags = stayDirtyFlags[idx];
    const rawStayTokens = (st.passengerEmails || [])
      .map((e) => e.trim().toLowerCase())
      .filter((e) => validTokenSet.has(e));
    const isImplicitAll = !stayExplicitPax[idx] && rawStayTokens.length === 0;
    const stayPaxSet = new Set(isImplicitAll ? allPaxTokens : rawStayTokens);

    if (stayPaxSet.size === 0) return st;

    // Lọc các chặng bay có chứa ít nhất 1 hành khách thuộc thẻ lưu trú này
    const matchingLegs = itineraries.filter((leg) => {
      const legTokens = (leg.passengerEmails || [])
        .map((e) => e.trim().toLowerCase())
        .filter((e) => validTokenSet.has(e));
      const effectiveLegTokens = legTokens.length > 0 ? legTokens : allPaxTokens;
      return effectiveLegTokens.some((t) => stayPaxSet.has(t));
    });

    if (matchingLegs.length === 0) return st;

    const outboundLegs = matchingLegs.filter((leg) => !leg.isReturnTrip);
    const effectiveOutbound = outboundLegs.length > 0 ? outboundLegs : matchingLegs;
    const inboundLegs = matchingLegs.filter((leg) => leg.isReturnTrip);

    // Check-in = ngày bay đi sớm nhất (min); Check-out = ngày bay về muộn nhất (max)
    const outboundDates = effectiveOutbound
      .map((l) => toDateOnlyStr(l.departureTime))
      .filter(Boolean)
      .sort();
    const inboundDates = inboundLegs
      .map((l) => toDateOnlyStr(l.departureTime))
      .filter(Boolean)
      .sort();

    const checkInCandidate = outboundDates[0] || "";
    const checkOutCandidate =
      inboundDates.length > 0 ? inboundDates[inboundDates.length - 1] : "";

    const updated: BusinessTripStay = { ...st };

    // Chuyến đi Nước ngoài luôn mặc định Khách sạn (khóa Nhà công vụ)
    if (isAbroad && normalizeStayType(updated.stayType) !== "HOTEL") {
      updated.stayType = "HOTEL";
      updated.province = "";
      changed = true;
    }

    if (!flags?.checkInDirty && checkInCandidate && updated.checkInDate !== checkInCandidate) {
      updated.checkInDate = checkInCandidate;
      changed = true;
    }
    if (!flags?.checkOutDirty && updated.checkOutDate !== checkOutCandidate) {
      updated.checkOutDate = checkOutCandidate;
      changed = true;
    }
    if (updated.checkInDate && updated.checkOutDate) {
      const diffDays = calcTotalNights(updated.checkInDate, updated.checkOutDate);
      if (updated.totalNights !== diffDays) {
        updated.totalNights = diffDays;
        changed = true;
      }
    }

    // Địa điểm lưu trú lấy từ điểm đến của chặng đi đầu tiên thuộc nhóm hành khách
    const primaryOutbound = effectiveOutbound[0];
    if (!flags?.locationDirty && primaryOutbound?.toLocation) {
      if (isAbroad) {
        const city = extractStayCityFromAirport(primaryOutbound.toLocation, true);
        if (city && (updated.location !== city || updated.province !== "")) {
          updated.province = "";
          updated.location = city;
          changed = true;
        }
      } else if (normalizeStayType(updated.stayType) === "PUBLIC_HOUSE") {
        const matchedProv = matchPublicHouseProvince(primaryOutbound.toLocation);
        if (matchedProv) {
          const provLabel = getProvinceLabelByCode(matchedProv);
          if (updated.province !== matchedProv || updated.location !== provLabel) {
            updated.province = matchedProv;
            updated.location = provLabel;
            changed = true;
          }
        }
      } else {
        const city = extractStayCityFromAirport(primaryOutbound.toLocation, false);
        if (city && updated.location !== city) {
          updated.location = city;
          changed = true;
        }
      }
    }

    return updated;
  });

  return { stays: changed ? next : stays, changed };
}

/**
 * Khi bật công tắc Lưu trú trong khi Khối 3 đã có các chặng bay:
 * Tự động gom chặng đi theo điểm đến (tỉnh/quốc gia) để sinh sẵn số thẻ lưu trú tương ứng
 * với đúng nhóm hành khách, địa điểm và ngày Check-in (min) / Check-out (max).
 * Nếu mọi người bay cùng 1 điểm đến -> gom thành 1 thẻ chọn tất cả.
 */
export function buildGroupedStaysFromItineraries(params: {
  itineraries: BusinessTripItinerary[];
  participants: BusinessTripParticipant[];
  departureRegion: BtRegion;
}): BusinessTripStay[] {
  const { itineraries, participants, departureRegion } = params;
  const isAbroad = departureRegion === "ABROAD";
  const allPaxTokens = getParticipantTokens(participants);
  const validTokenSet = new Set(allPaxTokens);

  const outboundLegs = itineraries.filter((l) => !l.isReturnTrip && Boolean(l.toLocation?.trim()));
  if (outboundLegs.length === 0) return [];

  // Gom nhóm chặng đi theo điểm đến đã chuẩn hóa
  type DestGroup = {
    key: string;
    sampleToLocation: string;
    paxTokens: Set<string>;
  };
  const groups: DestGroup[] = [];
  const groupByKey = new Map<string, DestGroup>();

  for (const leg of outboundLegs) {
    const cityLabel = extractStayCityFromAirport(leg.toLocation, isAbroad);
    const key = (cityLabel || leg.toLocation).trim().toLowerCase();
    let group = groupByKey.get(key);
    if (!group) {
      group = { key, sampleToLocation: leg.toLocation, paxTokens: new Set<string>() };
      groupByKey.set(key, group);
      groups.push(group);
    }

    const legTokens = (leg.passengerEmails || [])
      .map((e) => e.trim().toLowerCase())
      .filter((e) => validTokenSet.has(e));
    const effectiveTokens = legTokens.length > 0 ? legTokens : allPaxTokens;
    effectiveTokens.forEach((t) => group!.paxTokens.add(t));
  }

  return groups.map((g) => {
    const paxList = Array.from(g.paxTokens);
    const matchedProv = isAbroad ? null : matchPublicHouseProvince(g.sampleToLocation);
    const stayType: BtStayType = isAbroad
      ? "HOTEL"
      : matchedProv
      ? "PUBLIC_HOUSE"
      : "HOTEL";
    const province = !isAbroad && stayType === "PUBLIC_HOUSE" && matchedProv ? matchedProv : "";
    const location =
      !isAbroad && stayType === "PUBLIC_HOUSE" && matchedProv
        ? getProvinceLabelByCode(matchedProv)
        : extractStayCityFromAirport(g.sampleToLocation, isAbroad);

    // Tính Check-in (min chặng đi) & Check-out (max chặng về) của nhóm hành khách này
    const matchingLegs = itineraries.filter((leg) => {
      const legTokens = (leg.passengerEmails || [])
        .map((e) => e.trim().toLowerCase())
        .filter((e) => validTokenSet.has(e));
      const effectiveLegTokens = legTokens.length > 0 ? legTokens : allPaxTokens;
      return effectiveLegTokens.some((t) => g.paxTokens.has(t));
    });

    const outDates = matchingLegs
      .filter((l) => !l.isReturnTrip)
      .map((l) => toDateOnlyStr(l.departureTime))
      .filter(Boolean)
      .sort();
    const inDates = matchingLegs
      .filter((l) => l.isReturnTrip)
      .map((l) => toDateOnlyStr(l.departureTime))
      .filter(Boolean)
      .sort();

    const checkInDate = outDates[0] || "";
    const checkOutDate = inDates.length > 0 ? inDates[inDates.length - 1] : "";

    return {
      stayType,
      province,
      location,
      checkInDate,
      checkOutDate,
      totalNights: calcTotalNights(checkInDate, checkOutDate),
      passengerEmails: paxList,
      hotelName: "",
      hotelPreferenceNote: "",
    };
  });
}
