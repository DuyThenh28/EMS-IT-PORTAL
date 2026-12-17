/**
 * Kiểm thử máy trạng thái yêu cầu đồng phục (business spec Mục 6).
 * Bao gồm TC-04, TC-05, TC-06 — phần suy trạng thái, không cần DB.
 * Chạy: pnpm --filter @ctd/api check:uniform
 */
import assert from "node:assert/strict";
import {
  canIssueMore,
  deriveRequestStatus,
  formatUniformCode,
  isLineClosed,
  outstandingOf,
  resolveLineStatus,
} from "./uniform-status";

// ─── Mã yêu cầu ──────────────────────────────────────────────────────────────

assert.equal(formatUniformCode(new Date(2026, 8, 21), "clx123abcd"), "DP-260921-ABCD");
// Id ngắn / có ký tự lạ vẫn ra mã hợp lệ 4 ký tự.
assert.equal(formatUniformCode(new Date(2026, 0, 5), "x-y"), "DP-260105-00XY");
assert.equal(formatUniformCode(new Date(2026, 11, 31), "----"), "DP-261231-0000");
// Cùng id ⇒ cùng mã (ổn định, không dùng bộ đếm nên không có race).
assert.equal(
  formatUniformCode(new Date(2026, 8, 21), "abc9999"),
  formatUniformCode(new Date(2026, 8, 21), "abc9999"),
);

// ─── Trạng thái dòng ─────────────────────────────────────────────────────────

assert.equal(resolveLineStatus(0, 0), "REJECTED", "chốt 0 = từ chối dòng");
assert.equal(resolveLineStatus(6, 0), "APPROVED", "đã chốt, chưa cấp");
assert.equal(resolveLineStatus(6, 4), "PARTIALLY_ISSUED", "TC-04: cấp một phần");
assert.equal(resolveLineStatus(6, 6), "FULLY_ISSUED", "TC-05: cấp nốt phần còn lại");

assert.equal(isLineClosed("RECEIVED"), true);
assert.equal(isLineClosed("REJECTED"), true);
assert.equal(isLineClosed("CANCELLED"), true);
assert.equal(isLineClosed("FULLY_ISSUED"), false, "cấp đủ nhưng chưa ai xác nhận nhận");
assert.equal(isLineClosed("PENDING"), false);

// ─── BR-32 / BR-34: phần còn thiếu và nút "Bổ sung" ─────────────────────────

// TC-04 · Kho chỉ còn 4, HC chốt 6 cấp 4 ⇒ còn thiếu 2, nút Bổ sung hoạt động.
assert.equal(outstandingOf({ qtyApproved: 6, qtyIssued: 4 }), 2, "TC-04 còn thiếu 2");
assert.equal(canIssueMore({ qtyApproved: 6, qtyIssued: 4, status: "PARTIALLY_ISSUED" }), true, "TC-04 nút Bổ sung phải bật");

// TC-05 · Đợt bổ sung cấp nốt 2 ⇒ hết thiếu, nút tắt.
assert.equal(outstandingOf({ qtyApproved: 6, qtyIssued: 6 }), 0, "TC-05 hết thiếu");
assert.equal(canIssueMore({ qtyApproved: 6, qtyIssued: 6, status: "FULLY_ISSUED" }), false, "TC-05 nút Bổ sung phải tắt");

// Không bao giờ ra số âm dù dữ liệu lệch.
assert.equal(outstandingOf({ qtyApproved: 2, qtyIssued: 5 }), 0);

// Dòng chưa chốt thì chưa cấp được.
assert.equal(canIssueMore({ qtyApproved: 0, qtyIssued: 0, status: "PENDING" }), false, "chưa chốt thì chưa cấp");
// Dòng bị từ chối / đã nhận thì không cấp thêm.
assert.equal(canIssueMore({ qtyApproved: 0, qtyIssued: 0, status: "REJECTED" }), false);
assert.equal(canIssueMore({ qtyApproved: 3, qtyIssued: 3, status: "RECEIVED" }), false);

// ─── Trạng thái yêu cầu ──────────────────────────────────────────────────────

// DRAFT và CANCELLED do người quyết định, máy không được ghi đè.
assert.equal(deriveRequestStatus(["PENDING"], "DRAFT"), "DRAFT");
assert.equal(deriveRequestStatus(["RECEIVED"], "CANCELLED"), "CANCELLED");
// Không có dòng nào ⇒ giữ nguyên.
assert.equal(deriveRequestStatus([], "SUBMITTED"), "SUBMITTED");

// Đã gửi, HC chưa chốt dòng nào.
assert.equal(deriveRequestStatus(["PENDING", "PENDING"], "SUBMITTED"), "SUBMITTED");
// Đổi size (30/09/2026): còn dòng chờ đổi ⇒ việc ở phía HC ⇒ Đang xử lý, KHÔNG đóng, KHÔNG "chờ xác nhận".
assert.equal(deriveRequestStatus(["RECEIVED", "EXCHANGE_PENDING"], "COMPLETED"), "IN_PROGRESS");
assert.equal(deriveRequestStatus(["FULLY_ISSUED", "EXCHANGE_PENDING"], "COMPLETED"), "IN_PROGRESS");
assert.equal(deriveRequestStatus(["RECEIVED", "FULLY_ISSUED"], "IN_PROGRESS"), "COMPLETED", "HC đổi xong ⇒ lại chờ thư ký xác nhận");
// HC đã chốt nhưng chưa cấp.
assert.equal(deriveRequestStatus(["APPROVED", "PENDING"], "SUBMITTED"), "IN_PROGRESS");
assert.equal(deriveRequestStatus(["APPROVED", "APPROVED"], "SUBMITTED"), "IN_PROGRESS");
// Có dòng bị từ chối cũng là đã xử lý.
assert.equal(deriveRequestStatus(["REJECTED", "PENDING"], "SUBMITTED"), "IN_PROGRESS");

// Bắt đầu cấp.
assert.equal(deriveRequestStatus(["PARTIALLY_ISSUED", "APPROVED"], "IN_PROGRESS"), "PARTIALLY_ISSUED");
assert.equal(deriveRequestStatus(["FULLY_ISSUED", "APPROVED"], "IN_PROGRESS"), "PARTIALLY_ISSUED");

// Cấp đủ hết nhưng thư ký chưa bấm "Đã nhận".
assert.equal(deriveRequestStatus(["FULLY_ISSUED", "FULLY_ISSUED"], "PARTIALLY_ISSUED"), "COMPLETED");
assert.equal(deriveRequestStatus(["FULLY_ISSUED", "REJECTED"], "PARTIALLY_ISSUED"), "COMPLETED");

// TC-06 · Mọi dòng RECEIVED ⇒ Request tự chuyển CLOSED (BR-35).
assert.equal(deriveRequestStatus(["RECEIVED", "RECEIVED"], "COMPLETED"), "CLOSED", "TC-06");
// Trộn RECEIVED / REJECTED / CANCELLED vẫn đóng.
assert.equal(deriveRequestStatus(["RECEIVED", "REJECTED", "CANCELLED"], "COMPLETED"), "CLOSED");
// Còn một dòng chưa nhận ⇒ chưa đóng.
assert.equal(deriveRequestStatus(["RECEIVED", "FULLY_ISSUED"], "COMPLETED"), "COMPLETED");
assert.equal(deriveRequestStatus(["RECEIVED", "PARTIALLY_ISSUED"], "COMPLETED"), "PARTIALLY_ISSUED");

// TC-10 · Ba người × hai món: mỗi dòng đóng độc lập, không ảnh hưởng nhau.
assert.equal(
  deriveRequestStatus(["RECEIVED", "RECEIVED", "PENDING", "APPROVED", "PARTIALLY_ISSUED", "REJECTED"], "IN_PROGRESS"),
  "PARTIALLY_ISSUED",
  "TC-10: một dòng xong không kéo cả yêu cầu sang đóng",
);

console.log("✅ uniform-status.selfcheck: tất cả kiểm tra đều đạt");
