/**
 * Kiểm thử logic thuần của sổ kho (BR-50 → BR-52).
 * Chạy: pnpm --filter @ctd/api check:uniform
 *
 * Chỉ kiểm phần không cần DB. Các ca cần DB (TC-11, TC-12) nằm ở
 * uniform-request.service — kiểm bằng tay theo kịch bản trong business spec Mục 10.
 */
import assert from "node:assert/strict";
import { AppError } from "../lib/app-error";
import {
  aggregateBalance,
  assertStockNotNegative,
  signedQuantity,
  stockKeyOf,
} from "./uniform-stock.service";

// ─── Quy ước dấu ─────────────────────────────────────────────────────────────

assert.equal(signedQuantity("RECEIPT", 10), 10, "nhập kho làm tăng tồn");
assert.equal(signedQuantity("RETURN", 3), 3, "nhập trả làm tăng tồn");
assert.equal(signedQuantity("ISSUE", 5), -5, "xuất cấp làm giảm tồn");
// Người gọi lỡ truyền sẵn số âm cho ISSUE thì vẫn ra -5, không thành +5.
assert.equal(signedQuantity("ISSUE", -5), -5, "ISSUE luôn âm bất kể dấu đầu vào");
assert.equal(signedQuantity("RECEIPT", -10), 10, "RECEIPT luôn dương bất kể dấu đầu vào");

// ADJUST là loại duy nhất giữ nguyên dấu — kiểm kê có thể tăng hoặc giảm.
assert.equal(signedQuantity("ADJUST", 7), 7);
assert.equal(signedQuantity("ADJUST", -7), -7);

// ─── Dữ liệu vào không hợp lệ ────────────────────────────────────────────────

assert.throws(() => signedQuantity("RECEIPT", 0), AppError, "số lượng 0 phải bị từ chối");
assert.throws(() => signedQuantity("ISSUE", 0), AppError);
assert.throws(() => signedQuantity("ADJUST", 0), AppError, "điều chỉnh 0 là vô nghĩa");
assert.throws(() => signedQuantity("RECEIPT", 1.5), AppError, "số lẻ phải bị từ chối");
assert.throws(() => signedQuantity("RECEIPT", Number.NaN), AppError);

// Thông báo lỗi phải nói rõ, không phải lỗi chung chung.
try {
  signedQuantity("RECEIPT", 0);
  assert.fail("phải ném lỗi");
} catch (err) {
  assert.ok(err instanceof AppError);
  assert.equal(err.status, 400);
}

// ─── BR-52: không cho tồn âm ─────────────────────────────────────────────────

// Đủ hàng ⇒ không ném lỗi.
assert.doesNotThrow(() => assertStockNotNegative(10, -10, "Áo thun size L"));
assert.doesNotThrow(() => assertStockNotNegative(10, -3, "Áo thun size L"));
assert.doesNotThrow(() => assertStockNotNegative(0, 5, "Áo thun size L"), "nhập kho vào tồn 0 luôn hợp lệ");

// Thiếu hàng ⇒ chặn, và thông báo phải kèm SỐ TỒN THỰC TẾ (BR-52).
try {
  assertStockNotNegative(4, -6, "Áo thun size L");
  assert.fail("phải chặn khi vượt tồn");
} catch (err) {
  assert.ok(err instanceof AppError);
  assert.equal(err.status, 409);
  assert.ok(err.message.includes("4"), "thông báo phải nói rõ còn bao nhiêu");
  assert.ok(err.message.includes("6"), "thông báo phải nói rõ cần bao nhiêu");
  assert.ok(err.message.includes("Áo thun size L"), "thông báo phải nói rõ món nào size nào");
}

// Tồn 0 mà muốn xuất ⇒ chặn.
assert.throws(() => assertStockNotNegative(0, -1, "Áo sơ mi size M"), AppError);

// ─── TC-04/TC-05: cấp từng phần khi kho không đủ ────────────────────────────

// Kho còn 4, cần 6 ⇒ chặn cả cục, nhưng cấp 4 thì được (HC cấp được bao nhiêu
// thì tạo Issue bấy nhiêu — BR-34, phần còn thiếu để nút "Bổ sung" xử lý sau).
assert.throws(() => assertStockNotNegative(4, -6, "Áo thun size L"), AppError, "TC-04: không cho cấp quá tồn");
assert.doesNotThrow(() => assertStockNotNegative(4, -4, "Áo thun size L"), "TC-04: cấp đúng 4 thì được");

// ─── Cộng dồn tồn kho (BR-51: tồn = tổng giao dịch) ─────────────────────────

{
  const balance = aggregateBalance([
    { itemId: "thun", sizeId: "L", quantity: 100 },  // nhập
    { itemId: "thun", sizeId: "L", quantity: -30 },  // xuất
    { itemId: "thun", sizeId: "M", quantity: 50 },
    { itemId: "thun", sizeId: "L", quantity: 5 },    // nhập trả
    { itemId: "somi", sizeId: null, quantity: 20 },  // món không có size
  ]);
  assert.equal(balance.get(stockKeyOf({ itemId: "thun", sizeId: "L" })), 75);
  assert.equal(balance.get(stockKeyOf({ itemId: "thun", sizeId: "M" })), 50, "BR-50: size M tách khỏi size L");
  assert.equal(balance.get(stockKeyOf({ itemId: "somi", sizeId: null })), 20);
  assert.equal(balance.size, 3);
}

// Không có giao dịch ⇒ bảng tồn rỗng, không phải lỗi.
assert.equal(aggregateBalance([]).size, 0);

// Giao dịch triệt tiêu nhau ⇒ tồn 0 nhưng dòng vẫn tồn tại (có lịch sử).
{
  const balance = aggregateBalance([
    { itemId: "thun", sizeId: "S", quantity: 10 },
    { itemId: "thun", sizeId: "S", quantity: -10 },
  ]);
  assert.equal(balance.get(stockKeyOf({ itemId: "thun", sizeId: "S" })), 0);
  assert.equal(balance.size, 1);
}

// BR-50: cùng item khác size KHÔNG được gộp chung.
{
  const balance = aggregateBalance([
    { itemId: "thun", sizeId: "S", quantity: 10 },
    { itemId: "thun", sizeId: "XL", quantity: 10 },
  ]);
  assert.equal(balance.size, 2, "size khác nhau phải là hai dòng tồn riêng");
  assert.notEqual(
    stockKeyOf({ itemId: "thun", sizeId: "S" }),
    stockKeyOf({ itemId: "thun", sizeId: null }),
    "size null và size có giá trị không được trùng khoá",
  );
}

console.log("✅ uniform-stock.selfcheck: tất cả kiểm tra đều đạt");
