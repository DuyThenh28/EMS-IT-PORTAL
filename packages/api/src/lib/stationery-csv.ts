/**
 * Shared CSV / Excel row mapping for the Stationery catalog.
 *
 * Used by:
 *  - packages/api/prisma/seed-stationery.ts (seedStationeryItems)
 *  - packages/api/src/services/stationery.service.ts (ensureStationerySeeded, importStationeryItemsFromBuffer)
 *
 * Keep this module free of Prisma imports so the seed script (tsconfig.seed.json) can use it.
 */

export const DEFAULT_STATIONERY_CATEGORY = "VĂN PHÒNG PHẨM";
export const DEFAULT_STATIONERY_UNIT = "Cái";
export const OPENING_STOCK_NOTE = "Tồn đầu kỳ";

export interface MappedStationeryItem {
  code: string | null;
  name: string;
  category: string;
  unit: string;
  unitPrice: number;
  specOrigin: string | null;
  /** null = không quản lý tồn (cho đăng ký, không trừ kho). */
  totalAvailable: number | null;
  status: "Available" | "Unavailable";
  isAvailable: boolean;
  hidden: boolean;
  itemType: string;
}

/* ───────────────────────── CSV parsing ───────────────────────── */

export function parseCSV(csvText: string): string[][] {
  const text = csvText.replace(/^﻿/, "");
  const lines: string[][] = [];
  let currentLine: string[] = [];
  let currentToken = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    const nextChar = text[i + 1];

    if (inQuotes) {
      if (char === '"') {
        if (nextChar === '"') {
          currentToken += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        currentToken += char;
      }
    } else if (char === '"') {
      inQuotes = true;
    } else if (char === ",") {
      currentLine.push(currentToken.trim());
      currentToken = "";
    } else if (char === "\n" || char === "\r") {
      currentLine.push(currentToken.trim());
      currentToken = "";
      if (currentLine.some((c) => c !== "")) lines.push(currentLine);
      currentLine = [];
      if (char === "\r" && nextChar === "\n") i++;
    } else {
      currentToken += char;
    }
  }

  if (currentToken.length > 0 || currentLine.length > 0) {
    currentLine.push(currentToken.trim());
    if (currentLine.some((c) => c !== "")) lines.push(currentLine);
  }

  return lines;
}

/** Parse CSV text into header-keyed records (header BOM/quotes stripped). */
export function parseStationeryCsv(csvText: string): Record<string, string>[] {
  const rows = parseCSV(csvText);
  if (rows.length <= 1) return [];
  const header = rows[0].map((h) => h.replace(/^﻿/, "").replace(/^["']|["']$/g, "").trim());
  return rows.slice(1).map((row) => {
    const rec: Record<string, string> = {};
    header.forEach((h, idx) => {
      if (h) rec[h] = row[idx] ?? "";
    });
    return rec;
  });
}

/* ───────────────────────── Value helpers ───────────────────────── */

function text(raw: unknown): string {
  if (raw === null || raw === undefined) return "";
  return String(raw).normalize("NFC").replace(/\s+/g, " ").trim();
}

function pick(row: Record<string, unknown>, keys: string[]): unknown {
  for (const k of keys) {
    const v = row[k];
    if (v !== undefined && v !== null && String(v).trim() !== "") return v;
  }
  return undefined;
}

const AVAILABLE_WORDS = new Set(["available", "true", "1", "có", "bật", "active", "yes", "khả dụng"]);
const TRUE_WORDS = new Set(["true", "1", "yes", "có", "x"]);

const UNIT_ALIASES: Record<string, string> = {
  "cái": "Cái",
  "chiếc": "Chiếc",
  "quyển": "Quyển",
  "quyễn": "Quyển",
  "cuốn": "Cuốn",
  "hộp": "Hộp",
  "cây": "Cây",
  "bộ": "Bộ",
  "xấp": "Xấp",
  "tập": "Tập",
  "gói": "Gói",
  "cuộn": "Cuộn",
  "lọ": "Lọ",
  "chai": "Chai",
  "thùng": "Thùng",
  "tờ": "Tờ",
  "ream": "Ream",
  "reams": "Ream",
  "rim": "Ream",
  "ram": "Ream",
  "viên": "Viên",
  "cục": "Cục",
  "túi": "Túi",
  "bịch": "Bịch",
  "vỉ": "Vỉ",
  "cặp": "Cặp",
  "bình": "Bình",
  "hũ": "Hũ",
  "hủ": "Hũ",
  "gram": "Gram",
  "gr": "Gram",
  "kg": "Kg",
};

export function normalizeUnit(raw: unknown): string {
  const u = text(raw);
  if (!u) return DEFAULT_STATIONERY_UNIT;
  const key = u.toLowerCase();
  if (UNIT_ALIASES[key]) return UNIT_ALIASES[key];
  // Giữ nguyên viết tắt ngắn (kg, m, ml...) và đơn vị đã có chữ hoa; chỉ viết hoa chữ đầu nếu toàn chữ thường.
  if (u.length > 2 && u === key) return u.charAt(0).toUpperCase() + u.slice(1);
  return u;
}

/**
 * Parse Vietnamese-formatted price: "12.500" → 12500, "12.500,5" → 12500.5,
 * "12,500" → 12500, "1,5" → 1.5, "15.000 đ" → 15000.
 */
export function parseVnPrice(raw: unknown): number {
  if (typeof raw === "number") return Number.isFinite(raw) && raw >= 0 ? raw : 0;
  let s = text(raw).replace(/[^\d.,-]/g, "");
  if (!s) return 0;

  const hasDot = s.includes(".");
  const hasComma = s.includes(",");
  if (hasDot && hasComma) {
    // Dấu xuất hiện sau cùng là dấu thập phân.
    if (s.lastIndexOf(",") > s.lastIndexOf(".")) s = s.replace(/\./g, "").replace(",", ".");
    else s = s.replace(/,/g, "");
  } else if (hasComma) {
    s = /^-?\d{1,3}(,\d{3})+$/.test(s) ? s.replace(/,/g, "") : s.replace(",", ".");
  } else if (hasDot) {
    if (/^-?\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, "");
  }

  const num = parseFloat(s);
  return Number.isFinite(num) && num >= 0 ? num : 0;
}

export interface StockInspection {
  /** null = không quản lý tồn (rỗng) hoặc giá trị lỗi. */
  value: number | null;
  /** Có giá trị = dữ liệu nguồn sai, KHÔNG được ghi đè tồn kho. */
  error: "decimal" | "negative" | "invalid" | null;
}

/**
 * Kiểm tra tồn kho nghiêm ngặt (không làm tròn, không bỏ dấu tùy tiện):
 *  "12" → 12, "2.995" → 2995 (dấu chấm nhóm nghìn), "" → null,
 *  "2,88" / "2,556" / "1,21" → error "decimal" (dấu phẩy = thập phân → nghi sai nguồn).
 */
export function inspectStock(raw: unknown): StockInspection {
  if (raw === null || raw === undefined) return { value: null, error: null };
  if (typeof raw === "number") {
    if (!Number.isFinite(raw)) return { value: null, error: "invalid" };
    if (raw < 0) return { value: null, error: "negative" };
    if (!Number.isInteger(raw)) return { value: null, error: "decimal" };
    return { value: raw, error: null };
  }
  const s = text(raw).replace(/\s/g, "");
  if (!s) return { value: null, error: null };
  if (s.startsWith("-")) return { value: null, error: "negative" };
  if (/^\d+$/.test(s)) return { value: parseInt(s, 10), error: null };
  if (/^\d{1,3}(\.\d{3})+$/.test(s)) return { value: parseInt(s.replace(/\./g, ""), 10), error: null };
  if (/^\d+[.,]\d+$/.test(s) || s.includes(",")) return { value: null, error: "decimal" };
  return { value: null, error: "invalid" };
}

/** Tồn kho: rỗng / lỗi / âm / thập phân → null (không quản lý tồn, không ghi sai số). */
export function parseStock(raw: unknown): number | null {
  return inspectStock(raw).value;
}

/* ───────────────────────── PowerApps legacy helpers ───────────────────────── */

/** Ký tự cp1252 thay cho byte 0x80–0x9F (khi file UTF-8 bị mở bằng Windows-1252). */
const CP1252_REVERSE: Record<string, number> = {
  "€": 0x80, "‚": 0x82, "ƒ": 0x83, "„": 0x84, "…": 0x85, "†": 0x86, "‡": 0x87, "ˆ": 0x88,
  "‰": 0x89, "Š": 0x8a, "‹": 0x8b, "Œ": 0x8c, "Ž": 0x8e, "‘": 0x91, "’": 0x92, "“": 0x93,
  "”": 0x94, "•": 0x95, "–": 0x96, "—": 0x97, "˜": 0x98, "™": 0x99, "š": 0x9a, "›": 0x9b,
  "œ": 0x9c, "ž": 0x9e, "Ÿ": 0x9f,
};
const CP1252_CHARS = Object.keys(CP1252_REVERSE).join("");
/** Byte đầu UTF-8 (C2–F4) theo sau là byte tiếp nối (80–BF, kể cả dạng cp1252). */
const MOJIBAKE_RE = new RegExp(`[\\u00C2-\\u00F4][\\u0080-\\u00BF${CP1252_CHARS}]`);
const UTF8_STRICT = new TextDecoder("utf-8", { fatal: true });

function toLegacyBytes(s: string): Uint8Array | null {
  const out: number[] = [];
  for (const ch of s) {
    const cp = ch.codePointAt(0)!;
    if (cp <= 0xff) out.push(cp);
    else if (ch in CP1252_REVERSE) out.push(CP1252_REVERSE[ch]);
    else return null; // có ký tự Unicode thật (vd "Đ", "ấ") → không phải mojibake thuần
  }
  return Uint8Array.from(out);
}

/**
 * Sửa chuỗi UTF-8 bị đọc nhầm thành latin1/cp1252:
 *  "GIáº¤Y" → "GIẤY", "Há»†" → "HỆ".
 * Giữ nguyên chuỗi đúng ("NHÃN", "Đà") và mọi chuỗi giải mã ra UTF-8 không hợp lệ.
 */
export function fixMojibake(raw: string): string {
  if (!raw || !MOJIBAKE_RE.test(raw)) return raw;
  const bytes = toLegacyBytes(raw);
  if (!bytes) return raw;
  try {
    const decoded = UTF8_STRICT.decode(bytes);
    return decoded.includes("�") ? raw : decoded;
  } catch {
    return raw;
  }
}

/** Chuẩn hóa text nguồn: sửa mojibake, NFC, gộp khoảng trắng. */
export function cleanText(raw: unknown): string {
  if (raw === null || raw === undefined) return "";
  return text(fixMojibake(String(raw)));
}

const VN_OFFSET_MS = 7 * 60 * 60 * 1000;

/**
 * Parse ngày giờ SharePoint VN: "26/07/2023 3:42 CH", "05/09/2023 8:34 SA", "20/09/2023".
 * Hiểu là giờ Việt Nam (UTC+7), trả Date UTC. Sai định dạng / ngày không tồn tại → null.
 */
export function parseVnDateTime(raw: unknown): Date | null {
  const s = text(raw);
  if (!s) return null;
  const m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(SA|CH|AM|PM)?)?$/i);
  if (!m) return null;
  const [, dd, mm, yyyy, hh, mi, ss, ap] = m;
  const day = +dd;
  const month = +mm;
  const year = +yyyy;
  let hour = hh ? +hh : 0;
  const minute = mi ? +mi : 0;
  const second = ss ? +ss : 0;
  if (ap) {
    const pm = /^(CH|PM)$/i.test(ap);
    if (hour < 1 || hour > 12) return null;
    if (pm && hour < 12) hour += 12;
    if (!pm && hour === 12) hour = 0;
  }
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 59) return null;
  const utcMs = Date.UTC(year, month - 1, day, hour, minute, second) - VN_OFFSET_MS;
  const check = new Date(utcMs + VN_OFFSET_MS);
  if (check.getUTCDate() !== day || check.getUTCMonth() !== month - 1) return null;
  return new Date(utcMs);
}

export interface EnumMapResult<T> {
  value: T | null;
  known: boolean;
}

function mapEnum<T>(table: Record<string, T>, raw: unknown, emptyValue: T | null = null): EnumMapResult<T> {
  const key = text(raw).toLowerCase();
  if (!key) return { value: emptyValue, known: emptyValue !== null };
  return key in table ? { value: table[key], known: true } : { value: null, known: false };
}

/** SM_List_Request.Request_Status (gồm lỗi chính tả gốc "Comleted"). */
const REQUEST_STATUS_MAP: Record<string, string> = {
  "in progress": "PENDING_APPROVAL",
  "pending": "PENDING_APPROVAL",
  "approved": "APPROVED",
  "rejected": "REJECTED",
  "returned": "RETURNED",
  "cancelled": "CANCELLED",
  "canceled": "CANCELLED",
  "completed": "COMPLETED",
  "comleted": "COMPLETED",
  "complete": "COMPLETED",
};
export const mapRequestStatus = (raw: unknown) => mapEnum(REQUEST_STATUS_MAP, raw);

/** SM_Approval_Step.Item_Status. */
const STEP_STATUS_MAP: Record<string, string> = {
  "approved": "APPROVED",
  "in progress": "PENDING",
  "pending": "PENDING",
  "rejected": "REJECTED",
  "returned": "RETURNED",
  "skipped": "SKIPPED",
};
export const mapStepStatus = (raw: unknown) => mapEnum(STEP_STATUS_MAP, raw);

/** SM_Approval_Step.ApporveType (giữ lỗi chính tả cột gốc). */
const APPROVER_TYPE_MAP: Record<string, string> = {
  "user": "SUPERVISOR",
  "group": "ADMIN",
};
export const mapApproverType = (raw: unknown) => mapEnum(APPROVER_TYPE_MAP, raw);

/** SM_List_Request_Item.Status — rỗng coi như PENDING. */
const ITEM_STATUS_MAP: Record<string, string> = {
  "pending": "PENDING",
  "approved": "APPROVED",
  "decline": "DECLINED",
  "declined": "DECLINED",
  "rejected": "DECLINED",
  "complete new": "COMPLETE_NEW",
  "complete all": "COMPLETE_ALL",
};
export const mapItemStatus = (raw: unknown) => mapEnum(ITEM_STATUS_MAP, raw, "PENDING");

/** SM_List_Request.RequestType (gồm lỗi chính tả gốc "Ugent"). */
const REQUEST_TYPE_MAP: Record<string, string> = {
  "new": "NEW",
  "ugent": "URGENT",
  "urgent": "URGENT",
  "late": "LATE",
};
export const mapRequestType = (raw: unknown) => mapEnum(REQUEST_TYPE_MAP, raw);

/** SM_List_Request.Area → giá trị khu vực module VPP đang dùng. */
const AREA_MAP: Record<string, string> = {
  "southern": "Miền Nam",
  "south": "Miền Nam",
  "northern": "Miền Bắc",
  "north": "Miền Bắc",
  "central": "Miền Trung",
};
export const mapArea = (raw: unknown) => mapEnum(AREA_MAP, raw);

/** Danh mục: sửa mojibake, "..." → "VPP KHÁC", rỗng → mặc định. */
export function normalizeCategory(raw: unknown): string {
  const c = cleanText(raw);
  if (!c) return DEFAULT_STATIONERY_CATEGORY;
  return c === "..." ? "VPP KHÁC" : c;
}

/* ───────────────────────── Row mapping ───────────────────────── */

/**
 * Map one CSV/Excel row (header-keyed) to a StationeryItem payload.
 * Returns null when the row has no name.
 *
 * Quy tắc trạng thái:
 *  - hidden = Hidden="true" HOẶC Item_Type = NYP
 *  - isAvailable = !hidden && Status thuộc AVAILABLE_WORDS
 *  - Nếu file không có / để trống Status → isAvailable = !hidden
 */
export function mapCsvRowToItem(row: Record<string, unknown>): MappedStationeryItem | null {
  const name = cleanText(pick(row, ["Name", "Tên", "Tên VPP", "name"]));
  if (!name) return null;

  const category = normalizeCategory(pick(row, ["Title", "Danh mục", "Category", "category"]));
  const unit = normalizeUnit(pick(row, ["Unit", "ĐVT", "Đơn vị", "unit"]));
  const unitPrice = parseVnPrice(pick(row, ["Unit_Price", "Đơn giá", "Price", "price"]));
  const specOrigin = text(pick(row, ["SpecificationAndOrigin", "Quy cách", "specOrigin"])) || null;
  const totalAvailable = parseStock(pick(row, ["TotalAvailable", "Số lượng tồn", "Tồn kho"]));
  const code = text(pick(row, ["ID", "Mã", "Mã VPP", "code"])) || null;
  const rawStatus = text(pick(row, ["Status", "Trạng thái", "Available"])).toLowerCase();
  const csvHidden = TRUE_WORDS.has(text(pick(row, ["Hidden", "Ẩn"])).toLowerCase());
  const itemType = text(pick(row, ["Item_Type", "Loại"])).toUpperCase() || "VPP";

  const hidden = csvHidden || itemType === "NYP";
  const isAvailable = !hidden && (rawStatus ? AVAILABLE_WORDS.has(rawStatus) : true);

  return {
    code,
    name,
    category,
    unit,
    unitPrice,
    specOrigin,
    totalAvailable,
    status: isAvailable ? "Available" : "Unavailable",
    isAvailable,
    hidden,
    itemType,
  };
}
