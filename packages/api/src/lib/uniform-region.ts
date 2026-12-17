/**
 * SUY MIỀN (Bắc / Trung / Nam) TỪ BU CỦA ĐƠN VỊ.
 *
 * HC 22/09/2026 chốt: "miền dựa vào BU". Bảng `asset_employees` không có trường
 * miền nào, còn `asset_orgs.businessUnit` là chuỗi tự do do Power Automate đổ về
 * — repo không biết trước tập giá trị thật của nó.
 *
 * Vì vậy miền được giải theo HAI lớp, ưu tiên từ trên xuống:
 *
 *   1. Bảng `uniform_bu_regions` — HC tự khai "BU nào thuộc miền nào". Đây là
 *      nguồn đúng, sửa được mà không cần deploy lại (BR-12).
 *   2. Tự đọc từ chính chuỗi BU — CHỈ khi chuỗi nói rõ ràng, ví dụ "Miền Bắc",
 *      "Khu vực miền Trung", hoặc đúng bằng "BAC" / "TRUNG" / "NAM".
 *
 * ⚠️ Vì sao lớp 2 phải khắt khe: chữ "nam" xuất hiện khắp nơi trong tiếng Việt
 *    ("Việt Nam", "Nam Long", "nam giới") và "bắc" cũng vậy ("Tây Bắc Bộ",
 *    "Bắc Ninh"). Đoán bừa sẽ gán sai miền cho hàng loạt công trường mà không ai
 *    biết. Nên lớp 2 chỉ nhận khi có từ khoá chỉ vùng đứng kèm ("miền", "khu vực",
 *    "region", "BU") hoặc cả chuỗi chỉ gồm đúng một từ vùng.
 *
 * Không tra ra ⇒ trả null. Miền chỉ để xem và lọc, KHÔNG tham gia công thức tính
 * định mức, nên null không chặn bất cứ thao tác nào.
 */
import { prisma } from "./prisma";
import { isRegion, type Region } from "./uniform-constants";

/** Bỏ dấu tiếng Việt, hạ chữ thường, gom khoảng trắng. */
export function normalizeBu(raw: string | null | undefined): string {
  if (!raw) return "";
  return raw
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/gi, "d")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

const REGION_WORD: Record<string, Region> = {
  bac: "BAC",
  trung: "TRUNG",
  nam: "NAM",
};

/** Từ khoá chỉ vùng đứng trước tên miền — có nó mới dám kết luận. */
const AREA_PREFIX = /(?:mien|khu vuc|region|bu)\s+(bac|trung|nam)\b/;

/**
 * Tự đọc miền từ chính chuỗi BU. Trả null khi chuỗi không nói rõ.
 *
 * Nhận:  "Miền Bắc" · "BU Nam" · "Khu vực miền Trung" · "BAC" · "nam"
 * Từ chối: "Việt Nam" · "Nam Long" · "Bắc Ninh" · "" — vì không có từ chỉ vùng
 *          đứng kèm và cũng không phải một từ vùng đứng một mình.
 */
export function regionFromBuText(raw: string | null | undefined): Region | null {
  const text = normalizeBu(raw);
  if (!text) return null;

  const withPrefix = AREA_PREFIX.exec(text);
  if (withPrefix) return REGION_WORD[withPrefix[1]] ?? null;

  // Cả chuỗi chỉ là đúng một từ vùng.
  if (REGION_WORD[text]) return REGION_WORD[text];

  // Hoặc đã là mã miền viết hoa sẵn ("BAC" / "TRUNG" / "NAM" ở dạng gốc).
  const upper = (raw ?? "").trim().toUpperCase();
  if (isRegion(upper)) return upper;

  return null;
}

/** Bảng khai của HC, khoá đã chuẩn hoá để so khớp không phụ thuộc dấu và hoa thường. */
export async function loadBuRegionMap(): Promise<Map<string, Region>> {
  const rows = await prisma.uniformBuRegion.findMany({ select: { bu: true, region: true } });
  const map = new Map<string, Region>();
  for (const row of rows) {
    if (isRegion(row.region)) map.set(normalizeBu(row.bu), row.region);
  }
  return map;
}

/**
 * Giải miền cho một BU, dùng bảng đã nạp sẵn.
 * Tách riêng khỏi `loadBuRegionMap` để tra hàng loạt nhân viên chỉ tốn một truy vấn.
 */
export function resolveRegionWith(
  map: Map<string, Region>,
  bu: string | null | undefined,
): Region | null {
  const key = normalizeBu(bu);
  if (!key) return null;
  return map.get(key) ?? regionFromBuText(bu);
}

/** Giải miền cho một BU đơn lẻ. Tra một người thì dùng hàm này. */
export async function resolveRegion(bu: string | null | undefined): Promise<Region | null> {
  if (!normalizeBu(bu)) return null;
  const map = await loadBuRegionMap();
  return resolveRegionWith(map, bu);
}

/**
 * MIỀN THEO TỈNH/THÀNH NƠI LÀM VIỆC (HC 12/10/2026). BU trên Workday chỉ là "CTD" / "UNC" nên không suy
 * ra miền; địa điểm làm việc (Business_Site) thì có tỉnh theo mã ISO 3166-2:VN ("VNM-SG", "VNM-47"…).
 * Chia theo 3 miền thông dụng: Bắc = Bắc Bộ; Trung = Bắc Trung Bộ, duyên hải Nam Trung Bộ, Tây Nguyên;
 * Nam = Đông Nam Bộ, Tây Nam Bộ. Bảng BU→Miền của HC (nếu khớp) vẫn được ưu tiên hơn.
 */
const PROVINCE_REGION: Record<string, Region> = {
  // Bắc
  HN: "BAC", HP: "BAC", "01": "BAC", "02": "BAC", "03": "BAC", "04": "BAC", "05": "BAC", "06": "BAC",
  "07": "BAC", "09": "BAC", "13": "BAC", "14": "BAC", "18": "BAC", "20": "BAC", "53": "BAC", "54": "BAC",
  "56": "BAC", "61": "BAC", "63": "BAC", "66": "BAC", "67": "BAC", "68": "BAC", "69": "BAC", "70": "BAC", "71": "BAC",
  // Trung
  DN: "TRUNG", "21": "TRUNG", "22": "TRUNG", "23": "TRUNG", "24": "TRUNG", "25": "TRUNG", "26": "TRUNG",
  "27": "TRUNG", "28": "TRUNG", "29": "TRUNG", "30": "TRUNG", "31": "TRUNG", "32": "TRUNG", "33": "TRUNG",
  "34": "TRUNG", "35": "TRUNG", "36": "TRUNG", "40": "TRUNG", "72": "TRUNG",
  // Nam
  SG: "NAM", CT: "NAM", "37": "NAM", "39": "NAM", "41": "NAM", "43": "NAM", "44": "NAM", "45": "NAM",
  "46": "NAM", "47": "NAM", "49": "NAM", "50": "NAM", "51": "NAM", "52": "NAM", "55": "NAM", "57": "NAM",
  "58": "NAM", "59": "NAM", "73": "NAM",
};

/** "VNM-SG" / "VN-SG" / "SG" ⇒ miền; không nhận ra ⇒ null. */
export function regionFromProvinceCode(code: string | null | undefined): Region | null {
  const suffix = (code ?? "").trim().toUpperCase().split("-").pop() ?? "";
  return PROVINCE_REGION[suffix] ?? null;
}
