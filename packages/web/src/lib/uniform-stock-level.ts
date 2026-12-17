/**
 * Ngưỡng cảnh báo tồn (HC 03/10/2026): dưới 200 ⇒ sắp hết (vàng cam), dưới 100 ⇒ rất ít,
 * cần nhập gấp (đỏ). Tính cho từng size, và cho cả món với vật phẩm không theo size.
 * Dùng chung trang Kho và Báo cáo tồn kho — hai trang phải cùng một cách tô màu.
 */
export const LOW_STOCK = 200;
export const CRITICAL_STOCK = 100;

export function stockTone(v: number): string {
  if (v < CRITICAL_STOCK) return "bg-red-50 text-red-700";
  if (v < LOW_STOCK) return "bg-amber-50 text-amber-700";
  return "text-main";
}
