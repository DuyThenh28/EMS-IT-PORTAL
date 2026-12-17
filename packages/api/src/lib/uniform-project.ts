/**
 * DỰ ÁN / CỤM của một đơn vị Workday — để gán phạm vi thư ký theo nhánh (Thy 03 → 05/10/2026).
 *
 * Tên Supervisory Org trên Workday là một ĐƯỜNG DẪN phân cấp, mỗi tầng ngăn bởi "|", tầng cuối
 * có thể kèm hậu tố chức năng sau "_":
 *   "CTD|GLOBAL CITY|CT 8, CT9_VĂN PHÒNG"            → CTD › GLOBAL CITY › CT 8, CT9
 *   "CTD|GLOBAL CITY|CT7|PHẦN THÂN|MEP_OFFICE"       → CTD › GLOBAL CITY › CT7 › PHẦN THÂN › MEP
 *   "UNC|CHAMPARAMA RESORT & SPA_HIỆN  TRƯỜNG"        → UNC › CHAMPARAMA RESORT & SPA
 * Một dự án lớn (Global City: 21 đơn vị) chia nhiều CỤM, mỗi cụm một thư ký ⇒ phạm vi thư ký là
 * một NHÁNH (khoá "CTD|GLOBAL CITY|CT 8, CT9"): gồm mọi đơn vị có đường dẫn bắt đầu bằng nhánh đó.
 * Khoá 2 tầng ("CTD|GLOBAL CITY") = cả dự án.
 *
 * Tên không theo mẫu (phòng ban trụ sở, "BU2|…", đơn vị nhập từ file HC) ⇒ null — không thuộc
 * dự án nào, gán theo "Từng đơn vị".
 */
const PROJECT_PREFIXES = new Set(["CTD", "UNC"]);

/** Các tầng của đường dẫn, đã bỏ hậu tố sau "_", gom khoảng trắng, chữ hoa. */
export function orgPathOf(orgName: string | null | undefined): string[] | null {
  if (!orgName) return null;
  const parts = orgName.normalize("NFC").split("|").map((p) => p.split("_")[0].replace(/\s+/g, " ").trim().toUpperCase());
  if (parts.length < 2 || !PROJECT_PREFIXES.has(parts[0]) || !parts[1]) return null;
  // Tầng rỗng (vd "…|_VĂN PHÒNG") ⇒ dừng ở tầng trước.
  const end = parts.findIndex((p) => !p);
  return end === -1 ? parts : parts.slice(0, end);
}

/** Khoá dự án (2 tầng đầu): "CTD|GLOBAL CITY". */
export function projectKeyOf(orgName: string | null | undefined): string | null {
  const path = orgPathOf(orgName);
  return path ? path.slice(0, 2).join("|") : null;
}

/** Khoá nhánh đầy đủ của đơn vị: "CTD|GLOBAL CITY|CT 8, CT9" — phạm vi đề xuất cho thư ký ngồi ở đó. */
export function nodeKeyOf(orgName: string | null | undefined): string | null {
  return orgPathOf(orgName)?.join("|") ?? null;
}

/** Đơn vị có nằm trong nhánh `node` không (chính nó hoặc đơn vị con). */
export function inNode(orgName: string | null | undefined, node: string): boolean {
  const key = nodeKeyOf(orgName);
  const n = node.normalize("NFC").replace(/\s+/g, " ").trim().toUpperCase();
  return !!key && (key === n || key.startsWith(`${n}|`));
}

/** Khoá nhánh hợp lệ (≥ 2 tầng, tiền tố CTD / UNC) — chuẩn hoá về dạng so sánh. */
export function normalizeNodeKey(node: string): string | null {
  const parts = node.normalize("NFC").split("|").map((p) => p.replace(/\s+/g, " ").trim().toUpperCase());
  if (parts.length < 2 || !PROJECT_PREFIXES.has(parts[0]) || parts.some((p) => !p)) return null;
  return parts.join("|");
}
