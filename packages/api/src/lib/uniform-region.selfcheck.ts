/**
 * Selfcheck cho lib/uniform-region.ts — chạy bằng:
 *   pnpm --filter @ctd/api exec ts-node --transpile-only src/lib/uniform-region.selfcheck.ts
 *
 * Không đụng database: chỉ kiểm phần suy luận thuần (normalize + đọc chuỗi + tra map).
 */
import assert from "assert";
import {
  normalizeBu,
  regionFromBuText,
  resolveRegionWith,
} from "./uniform-region";
import type { Region } from "./uniform-constants";

// ─── normalizeBu ─────────────────────────────────────────────────────────────
assert.equal(normalizeBu("  Miền  BẮC "), "mien bac");
assert.equal(normalizeBu("Khu Vực Miền Đông"), "khu vuc mien dong");
assert.equal(normalizeBu(null), "");
assert.equal(normalizeBu(undefined), "");
assert.equal(normalizeBu(""), "");

// ─── Chuỗi NÓI RÕ miền thì đọc được ─────────────────────────────────────────
assert.equal(regionFromBuText("Miền Bắc"), "BAC");
assert.equal(regionFromBuText("miền trung"), "TRUNG");
assert.equal(regionFromBuText("Khu vực miền Nam"), "NAM");
assert.equal(regionFromBuText("BU Bắc"), "BAC");
assert.equal(regionFromBuText("BU NAM"), "NAM");
assert.equal(regionFromBuText("Region Trung"), "TRUNG");
// Cả chuỗi chỉ là một từ vùng.
assert.equal(regionFromBuText("Bắc"), "BAC");
assert.equal(regionFromBuText("nam"), "NAM");
// Đã là mã miền viết sẵn.
assert.equal(regionFromBuText("BAC"), "BAC");
assert.equal(regionFromBuText("TRUNG"), "TRUNG");

// ─── Chuỗi KHÔNG nói rõ thì TỪ CHỐI, không đoán ─────────────────────────────
// Đây là phần quan trọng nhất: đoán bừa sẽ gán sai miền cho hàng loạt công
// trường mà không ai phát hiện.
assert.equal(regionFromBuText("Việt Nam"), null);
assert.equal(regionFromBuText("Công ty Nam Long"), null);
assert.equal(regionFromBuText("Bắc Ninh"), null);
assert.equal(regionFromBuText("Tây Bắc Bộ"), null);
assert.equal(regionFromBuText("Trung tâm điều hành"), null);
assert.equal(regionFromBuText("BU1"), null);
assert.equal(regionFromBuText(""), null);
assert.equal(regionFromBuText(null), null);

// ─── Bảng khai của HC thắng phần tự đọc ─────────────────────────────────────
const map = new Map<string, Region>([
  [normalizeBu("BU1"), "BAC"],
  [normalizeBu("BU2"), "NAM"],
  // HC khai ngược với nghĩa mặt chữ — bảng vẫn phải thắng.
  [normalizeBu("Miền Bắc"), "NAM"],
]);

assert.equal(resolveRegionWith(map, "BU1"), "BAC");
assert.equal(resolveRegionWith(map, "bu1"), "BAC", "so khớp không phân biệt hoa thường");
assert.equal(resolveRegionWith(map, " BU2 "), "NAM", "so khớp bỏ qua khoảng trắng thừa");
assert.equal(resolveRegionWith(map, "Miền Bắc"), "NAM", "bảng khai của HC thắng phần tự đọc");

// Không có trong bảng thì rơi xuống phần tự đọc.
assert.equal(resolveRegionWith(map, "Khu vực miền Trung"), "TRUNG");
// Không có trong bảng và cũng không đọc được ⇒ null, KHÔNG chặn gì.
assert.equal(resolveRegionWith(map, "BU9"), null);
assert.equal(resolveRegionWith(map, null), null);

// Miền theo tỉnh nơi làm việc trên Workday (12/10/2026).
{
  const { regionFromProvinceCode } = require("./uniform-region") as typeof import("./uniform-region");
  assert.equal(regionFromProvinceCode("VNM-SG"), "NAM", "TP.HCM");
  assert.equal(regionFromProvinceCode("VNM-HN"), "BAC", "Hà Nội");
  assert.equal(regionFromProvinceCode("VNM-DN"), "TRUNG", "Đà Nẵng");
  assert.equal(regionFromProvinceCode("VNM-47"), "NAM", "Kiên Giang / Phú Quốc");
  assert.equal(regionFromProvinceCode("VNM-56"), "BAC", "Bắc Ninh");
  assert.equal(regionFromProvinceCode("VNM-21"), "TRUNG", "Thanh Hóa");
  assert.equal(regionFromProvinceCode("VN-SG"), "NAM");
  assert.equal(regionFromProvinceCode(null), null);
  assert.equal(regionFromProvinceCode("VNM-99"), null);
}

console.log("✅ uniform-region.selfcheck: tất cả kiểm tra đều đạt");
