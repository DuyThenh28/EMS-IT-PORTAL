/**
 * Cấp THAY món cùng loại khác giới (Thy 13/10/2026): nhân viên nữ không có size vừa bên Thun nữ ⇒ HC
 * chọn size bên Thun nam. Kho trừ Thun nam, định mức vẫn tính vào Thun nữ. Khớp với API
 * (lib/uniform-constants.ts isSubstituteItem): cùng gốc mã, khác hậu tố _NAM / _NU.
 */
import type { UniformItem } from "@/types/uniform";

const base = (code: string) => code.replace(/_(NAM|NU)$/, "");
export const isSubstituteItem = (a: string, b: string) =>
  a !== b && /_(NAM|NU)$/.test(a) && /_(NAM|NU)$/.test(b) && base(a) === base(b);

export interface SizeGroup {
  itemId: string;
  itemName: string;
  /** true = món khác giới, chọn ở đây là cấp thay. */
  substitute: boolean;
  sizes: { id: string; code: string }[];
}

/** Size chọn được cho một dòng: món đăng ký trước, rồi món cùng loại khác giới. */
export function sizeGroupsOf(items: UniformItem[], itemId: string): SizeGroup[] {
  const own = items.find((i) => i.id === itemId);
  if (!own) return [];
  const groups: SizeGroup[] = [{ itemId: own.id, itemName: own.name, substitute: false, sizes: own.sizes }];
  for (const other of items) {
    if (other.isActive && other.hasSize && isSubstituteItem(own.code, other.code)) {
      groups.push({ itemId: other.id, itemName: other.name, substitute: true, sizes: other.sizes });
    }
  }
  return groups;
}

/** sizeId → { code, itemId, itemName } trên mọi món. */
export function sizeIndex(items: UniformItem[]): Map<string, { code: string; itemId: string; itemName: string }> {
  const map = new Map<string, { code: string; itemId: string; itemName: string }>();
  for (const i of items) for (const z of i.sizes) map.set(z.id, { code: z.code, itemId: i.id, itemName: i.name });
  return map;
}

/** "L" hoặc "Thun nam L" khi size thuộc món khác món của dòng. */
export function sizeText(
  size: { code: string; itemId?: string; item?: { name: string } | null; itemName?: string } | null | undefined,
  lineItemId: string,
): string | null {
  if (!size) return null;
  const name = size.item?.name ?? size.itemName;
  return size.itemId && size.itemId !== lineItemId && name ? `${name} ${size.code}` : size.code;
}
