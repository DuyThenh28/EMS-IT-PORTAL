/**
 * CHIẾN DỊCH ĐỒNG PHỤC — hằng số và hàm thuần (không đụng DB) để selfcheck chạy không cần CSDL.
 * Thy 03–04/11/2026, bản thiết kế artifact WxXPN4MvULUCmvapFMGMNx.
 *
 * Từ ngữ (Thy 04/11): HC "chốt" danh sách từng đơn vị (không dùng "duyệt"); "khoá sổ" = đóng cả chiến dịch.
 */

export const CAMPAIGN_STATUS = {
  DRAFT: "DRAFT",
  OPEN: "OPEN",
  CLOSED: "CLOSED",
  ORDERED: "ORDERED",
  CANCELLED: "CANCELLED",
} as const;
export type CampaignStatus = (typeof CAMPAIGN_STATUS)[keyof typeof CAMPAIGN_STATUS];

export const UNIT_STATUS = {
  NOREP: "NOREP", // chưa có thư ký
  DRAFT: "DRAFT", // chưa gửi
  SENT: "SENT", // chờ HC chốt
  RETURNED: "RETURNED", // HC trả lại
  APPROVED: "APPROVED", // HC đã chốt
  LATE: "LATE", // không gửi kịp (khoá sổ khi chưa gửi)
} as const;
export type UnitStatus = (typeof UNIT_STATUS)[keyof typeof UNIT_STATUS];

export const SIZE_KIND = ["SPLIT", "UNISEX", "MALE", "FEMALE", "NONE"] as const;
export type SizeKind = (typeof SIZE_KIND)[number];
export type Form = "NAM" | "NU" | "UNI";

/** Bộ size chuẩn bật sẵn khi HC chọn kiểu size (HC chỉ tắt size NCC không may hoặc gõ thêm size lạ). */
export const PRESET_SIZES = {
  NAM: ["S", "M", "L", "XL", "2XL", "3XL"],
  NU: ["XS", "S", "M", "L", "XL", "2XL"],
  UNI: ["S", "M", "L", "XL", "2XL"],
};

export interface CampaignItemLike {
  id: string;
  sizeKind: string;
  sizesNam: string[];
  sizesNu: string[];
  sizesUni: string[];
  allowExtra: boolean;
  maxExtra: number;
}

/** Form áo được phép của một món. NONE ⇒ [] (không chọn size). */
export function formsOf(item: Pick<CampaignItemLike, "sizeKind">): Form[] {
  switch (item.sizeKind) {
    case "SPLIT": return ["NAM", "NU"];
    case "UNISEX": return ["UNI"];
    case "MALE": return ["NAM"];
    case "FEMALE": return ["NU"];
    default: return [];
  }
}

export function sizesOf(item: CampaignItemLike, form: Form | null): string[] {
  if (form === "NAM") return item.sizesNam;
  if (form === "NU") return item.sizesNu;
  if (form === "UNI") return item.sizesUni;
  return [];
}

/** Form mặc định theo giới tính Workday (đổi được). Không rõ giới tính ⇒ form đầu tiên của món. */
export function defaultForm(item: Pick<CampaignItemLike, "sizeKind">, gender: string | null): Form | null {
  const forms = formsOf(item);
  if (forms.length === 0) return null;
  if (gender === "NAM" || gender === "NU") return forms.includes(gender) ? gender : forms[0];
  return forms[0];
}

/** Giới tính Workday NAM | NU → chữ hiện trên Excel. */
export const genderVi = (g: string | null | undefined) => (g === "NAM" ? "Nam" : g === "NU" ? "Nữ" : "");

/**
 * Ghi chú khi chọn form KHÁC giới tính Workday (Thy 20/11/2026): "Giới tính nữ nhưng chọn size nam".
 * Món UNISEX / không size không tính. Rỗng khi khớp hoặc không rõ giới tính.
 */
export function genderMismatchNote(gender: string | null | undefined, rows: { form: string | null; declined?: string | null }[]): string {
  if (gender !== "NAM" && gender !== "NU") return "";
  const other = gender === "NAM" ? "NU" : "NAM";
  if (!rows.some((r) => !r.declined && r.form === other)) return "";
  return gender === "NU" ? "Giới tính nữ nhưng chọn size nam" : "Giới tính nam nhưng chọn size nữ";
}

/**
 * Kiểm một lựa chọn của thư ký. Trả lỗi (tiếng Việt) hoặc null.
 * `size` rỗng = chưa chọn (hợp lệ khi đang nháp). Món không size: form/size phải rỗng.
 */
export function validateChoice(
  item: CampaignItemLike,
  choice: { form: string | null; size: string | null; extraQty?: number | null; extraReason?: string | null },
): string | null {
  const forms = formsOf(item);
  if (forms.length === 0) {
    if (choice.size) return "Món này không chọn size";
  } else if (choice.form || choice.size) {
    if (!choice.form || !forms.includes(choice.form as Form)) return "Form áo không hợp lệ";
    if (choice.size && !sizesOf(item, choice.form as Form).includes(choice.size)) return `Size ${choice.size} không có trong form này`;
  }
  if (choice.extraQty != null) {
    if (!item.allowExtra) return "Món này không cho xin thêm";
    if (!Number.isInteger(choice.extraQty) || choice.extraQty < 2 || choice.extraQty > item.maxExtra)
      return `Số áo xin phải từ 2 đến ${item.maxExtra}`;
    if (!choice.extraReason || !choice.extraReason.trim()) return "Cần ghi lý do xin thêm";
  }
  return null;
}

/** Số cái tính cho một dòng. HC đã đồng ý ⇒ extraQty; còn chờ và `countPending` ⇒ extraQty; còn lại 1. */
export function qtyOf(
  e: { declined: string | null; extraQty: number | null; extraDecision: string | null },
  countPending = false,
): number {
  if (e.declined) return 0;
  if (e.extraQty && (e.extraDecision === "APPROVED" || (countPending && e.extraDecision !== "ONE"))) return e.extraQty;
  return 1;
}

/** Hạn hiệu lực của đơn vị: hạn riêng nếu có, không thì hạn chung. */
export function effectiveDeadline(unitDeadline: Date | null, campaignDeadline: Date): Date {
  return unitDeadline ?? campaignDeadline;
}

/** Hạn lưu là ngày (UTC 00:00) — còn hạn tới hết ngày đó theo giờ VN (UTC+7). */
export function isPastDeadline(deadline: Date, now: Date): boolean {
  const endVN = Date.UTC(deadline.getUTCFullYear(), deadline.getUTCMonth(), deadline.getUTCDate(), 23, 59, 59) - 7 * 3600_000;
  return now.getTime() > endVN;
}

/** Thư ký sửa được danh sách khi: chiến dịch đang mở, chưa quá hạn, đơn vị đang nháp / bị trả lại. */
export function canSecretaryEdit(campaignStatus: string, unitStatus: string, pastDeadline: boolean): boolean {
  return campaignStatus === CAMPAIGN_STATUS.OPEN && !pastDeadline
    && (unitStatus === UNIT_STATUS.DRAFT || unitStatus === UNIT_STATUS.RETURNED);
}

/** Mã chiến dịch CD-YYMM-NNN (NNN = số thứ tự trong tháng, bắt đầu 001). */
export function campaignCode(now: Date, seq: number): string {
  const yy = String(now.getFullYear() % 100).padStart(2, "0");
  const mm = String(now.getMonth() + 1).padStart(2, "0");
  return `CD-${yy}${mm}-${String(seq).padStart(3, "0")}`;
}

/** Cộng dồn số cái theo món × form × size. Khoá: `${itemId}|${form}|${size}` (món không size: form/size rỗng). */
export function tally(
  entries: { itemId: string; form: string | null; size: string | null; declined: string | null; extraQty: number | null; extraDecision: string | null }[],
  countPending = false,
): Map<string, number> {
  const out = new Map<string, number>();
  for (const e of entries) {
    if (e.declined) continue;
    const key = `${e.itemId}|${e.form ?? ""}|${e.size ?? ""}`;
    out.set(key, (out.get(key) ?? 0) + qtyOf(e, countPending));
  }
  return out;
}

// ─── Tồn chiến dịch (đợt 2–3) ────────────────────────────────────────────────

export const DOC_PREFIX: Record<string, string> = { RECEIVE: "CDN", STOCK_IN: "CDN", ALLOCATE: "CDP", STOCK_OUT: "CDX", RETURN: "CDT" };

/** Mã phiếu LOẠI-YYMMDD-NNN theo giờ VN. */
export function docCode(prefix: string, now: Date, seq: number): string {
  const vn = new Date(now.getTime() + 7 * 3600_000);
  const d = `${String(vn.getUTCFullYear() % 100).padStart(2, "0")}${String(vn.getUTCMonth() + 1).padStart(2, "0")}${String(vn.getUTCDate()).padStart(2, "0")}`;
  return `${prefix}-${d}-${String(seq).padStart(3, "0")}`;
}

export interface DocLike { type: string; reason: string | null; status: string }
export interface LineLike { qty: number; pending: boolean; good: boolean }

/** Số một dòng phiếu đang tính vào tồn (có dấu). Phiếu huỷ = 0; dòng chờ chỉ tính khi phiếu RECEIVED và áo còn tốt. */
export function stockEffect(doc: DocLike, line: LineLike): number {
  if (doc.status === "CANCELLED") return 0;
  if (line.pending) return doc.status === "RECEIVED" && line.good ? line.qty : 0;
  return line.qty;
}

/** Cột của bảng chi tiết tồn: Dư sau phân bổ (nhận NCC − phân bổ) · Nhập thêm · Trả về · Đã xuất. */
export function stockBucket(doc: DocLike, line: LineLike): "base" | "in" | "back" | "out" {
  if (doc.type === "RECEIVE" || doc.type === "ALLOCATE") return "base";
  if (doc.type === "STOCK_IN") return doc.reason === "RET_DIRECT" ? "back" : "in";
  if (doc.type === "RETURN") return "back";
  return line.qty > 0 ? "back" : "out"; // STOCK_OUT: dòng dương = áo size cũ nhận về (đổi size)
}

/**
 * GỘP TÊN BỘ PHẬN chỉ khác cách viết (Thy 23/11/2026): "Champarama Resort & spa" (dữ liệu cũ / nhập tay, KHÔNG có
 * tiền tố pháp nhân) và "UNC|CHAMPARAMA RESORT & SPA" (Workday) là MỘT công trường.
 *   · Tên có tiền tố KHÁC NHAU ("CTD|X" vs "UNC|X") là hai pháp nhân (hai Cost Center trên Workday) ⇒ KHÔNG gộp.
 *   · Tên không tiền tố: gộp vào nhóm CÙNG PHÁP NHÂN của chính người đó (businessUnit CTD/UNC/GEO — vd "Sân bay
 *     Phú Quốc" của người CTD ⇒ "CTD|SÂN BAY PHÚ QUỐC"). Không biết pháp nhân: gộp khi chỉ có đúng một pháp nhân cùng
 *     tên; có từ hai trở lên thì không đoán — các cách viết không tiền tố chỉ gộp với nhau (hoa/thường, dấu cách).
 * Áp dụng trong phạm vi một danh sách (một đơn vị), không đổi dữ liệu gốc.
 */
const spaced = (name: string) => name.normalize("NFC").replace(/\s+/g, " ").trim();
const PREFIX = /^([A-Za-z]{2,6})\|/;
export const siteKey = (name: string) => spaced(name).replace(PREFIX, "").toLocaleLowerCase("vi");
/** businessUnit Workday → tiền tố tên bộ phận: "CTD" · "UNC" / "BU-UNC" · "GEO FOUNDATIONS…" ⇒ GEO. */
export function companyPrefix(bu: string | null | undefined): string | null {
  const v = (bu ?? "").trim().toUpperCase().replace(/^BU-/, "");
  if (!v) return null;
  if (v.startsWith("GEO")) return "GEO";
  return /^[A-Z]{2,6}$/.test(v) ? v : null;
}
export function canonicalSiteResolver(entries: { name: string | null | undefined; company?: string | null }[]): (name: string | null | undefined, company?: string | null) => string | null | undefined {
  // base key → full key (lower, giữ tiền tố) → cách viết → số lần
  const groups = new Map<string, Map<string, Map<string, number>>>();
  for (const { name } of entries) {
    const n = name?.trim();
    if (!n) continue;
    const base = siteKey(n);
    const full = spaced(n).toLocaleLowerCase("vi");
    const g = groups.get(base) ?? new Map<string, Map<string, number>>();
    const v = g.get(full) ?? new Map<string, number>();
    v.set(n, (v.get(n) ?? 0) + 1);
    g.set(full, v);
    groups.set(base, g);
  }
  const most = (v: Map<string, number>) => [...v.entries()].sort((a, b) => b[1] - a[1])[0][0];
  const byName = new Map<string, string>();
  const byCompany = new Map<string, string>(); // `${base}|${PREFIX}` → tên hiển thị của nhóm pháp nhân đó
  for (const [base, g] of groups) {
    const prefixed = [...g.entries()].filter(([full]) => PREFIX.test(full));
    const plain = [...g.entries()].filter(([full]) => !PREFIX.test(full));
    for (const [full, v] of prefixed) {
      const best = most(v);
      for (const n of v.keys()) byName.set(n, best);
      byCompany.set(`${base}|${full.match(PREFIX)![1].toUpperCase()}`, best);
    }
    if (!plain.length) continue;
    const merged = new Map<string, number>();
    for (const [, v] of plain) for (const [n, c] of v) merged.set(n, (merged.get(n) ?? 0) + c);
    const target = prefixed.length === 1 ? most(prefixed[0][1]) : most(merged);
    for (const n of merged.keys()) byName.set(n, target);
  }
  return (name, company) => {
    const n = name?.trim();
    if (!n) return name;
    if (!PREFIX.test(n)) {
      const p = companyPrefix(company);
      const hit = p ? byCompany.get(`${siteKey(n)}|${p}`) : undefined;
      if (hit) return hit;
    }
    return byName.get(n) ?? name;
  };
}
/** Dạng map theo tên (không biết pháp nhân từng người). */
export function canonicalSiteNames(names: (string | null | undefined)[]): Map<string, string> {
  const resolve = canonicalSiteResolver(names.map((name) => ({ name })));
  const out = new Map<string, string>();
  for (const raw of names) { const n = raw?.trim(); if (n) out.set(n, resolve(n) as string); }
  return out;
}
