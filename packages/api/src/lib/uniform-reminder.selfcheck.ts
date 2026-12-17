/**
 * Kiểm thử mốc nhắc việc (BR-36).
 * Chạy: pnpm --filter @ctd/api check:uniform
 *
 * HC chốt 21/09/2026: "nhắc lại mail 3 ngày/lần, trừ 24h giao hàng".
 */
import assert from "node:assert/strict";
import { reminderMilestone } from "./uniform-reminder";

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

const submitted = new Date("2026-09-01T00:00:00.000Z");
const at = (days: number, hours = 0) => new Date(submitted.getTime() + days * DAY + hours * HOUR);

// ─── Chưa cấp hàng: đếm từ ngày gửi ─────────────────────────────────────────

assert.equal(reminderMilestone(submitted, at(0), 3, null, 24), 0, "vừa gửi thì chưa nhắc");
assert.equal(reminderMilestone(submitted, at(2), 3, null, 24), 0, "ngày 2 chưa tới hạn");
assert.equal(reminderMilestone(submitted, at(2, 23), 3, null, 24), 0, "sát ngày 3 vẫn chưa");
assert.equal(reminderMilestone(submitted, at(3), 3, null, 24), 1, "đúng ngày 3 nhắc lần 1");
assert.equal(reminderMilestone(submitted, at(5), 3, null, 24), 1, "ngày 5 vẫn là mốc 1");
assert.equal(reminderMilestone(submitted, at(6), 3, null, 24), 2, "ngày 6 nhắc lần 2");
assert.equal(reminderMilestone(submitted, at(9), 3, null, 24), 3, "ngày 9 nhắc lần 3");
assert.equal(reminderMilestone(submitted, at(30), 3, null, 24), 10, "lặp đều mỗi 3 ngày");

// Mốc phải TĂNG ĐƠN ĐIỆU theo thời gian — nếu nhảy lùi thì idempotencyKey
// sẽ trùng lại mốc cũ và email im lặng không gửi.
{
  let previous = 0;
  for (let d = 0; d <= 60; d++) {
    const current = reminderMilestone(submitted, at(d), 3, null, 24);
    assert.ok(current >= previous, `mốc không được giảm (ngày ${d})`);
    previous = current;
  }
}

// ─── 🔴 Trừ 24h giao hàng (HC chốt) ─────────────────────────────────────────

// HC cấp hàng ở ngày 5. Đồng hồ nhắc khởi động lại từ ngày 5 + 24h = ngày 6.
{
  const issuedDay5 = at(5);

  // Ngày 7: mới 1 ngày kể từ khi hết 24h giao hàng ⇒ chưa nhắc,
  // dù tính từ ngày gửi thì đã 7 ngày (đáng lẽ là mốc 2).
  assert.equal(
    reminderMilestone(submitted, at(7), 3, issuedDay5, 24),
    0,
    "vừa giao hàng xong không được nhắc ngay",
  );
  assert.equal(
    reminderMilestone(submitted, at(7), 3, null, 24),
    2,
    "đối chứng: không có mốc giao hàng thì ngày 7 đã là mốc 2",
  );

  // Ngày 9 = ngày 6 + 3 ngày ⇒ mốc 1.
  assert.equal(reminderMilestone(submitted, at(9), 3, issuedDay5, 24), 1, "3 ngày sau khi hàng tới nơi mới nhắc");
  assert.equal(reminderMilestone(submitted, at(12), 3, issuedDay5, 24), 2);
}

// Cấp hàng rất sớm (trước cả mốc nhắc đầu) thì không được rút ngắn đồng hồ:
// mốc vẫn phải tính từ ngày gửi vì nó muộn hơn.
{
  const issuedSameDay = at(0);
  assert.equal(
    reminderMilestone(submitted, at(3), 3, issuedSameDay, 24),
    0,
    "giao ngay hôm gửi ⇒ đồng hồ chạy từ ngày 1, ngày 3 chưa đủ 3 ngày",
  );
  assert.equal(reminderMilestone(submitted, at(4), 3, issuedSameDay, 24), 1);
}

// Khoảng đệm là cấu hình: đặt 0 thì quay về hành vi cũ.
assert.equal(
  reminderMilestone(submitted, at(8), 3, at(5), 0),
  1,
  "grace = 0 ⇒ đếm thẳng từ lúc cấp hàng",
);
// Đệm dài hơn đẩy mốc ra xa hơn.
assert.equal(reminderMilestone(submitted, at(8), 3, at(5), 72), 0, "đệm 72h thì ngày 8 chưa tới hạn");

// ─── Ca biên ─────────────────────────────────────────────────────────────────

// Thời điểm hiện tại trước cả ngày gửi (lệch đồng hồ) ⇒ không nhắc, không âm.
assert.equal(reminderMilestone(submitted, new Date(submitted.getTime() - DAY), 3, null, 24), 0);

// Chu kỳ 1 ngày.
assert.equal(reminderMilestone(submitted, at(1), 1, null, 24), 1);
assert.equal(reminderMilestone(submitted, at(5), 1, null, 24), 5);



// ─── Ngày gửi hàng HC nhập thắng thời điểm hệ thống ghi nhận đợt cấp ────────
// Thy chốt 23/09/2026: "trừ 3 ngày lúc vận chuyển, cộng 3 ngày nữa mà thư ký
// quên bấm xác nhận thì nhắc" ⇒ lần nhắc đầu rơi vào NGÀY THỨ 6 kể từ ngày gửi.
{
  const shippedDay2 = at(2);   // HC ghi: hàng rời kho ngày 2
  const issuedDay5 = at(5);    // nhưng tới ngày 5 mới bấm nút trên phần mềm
  const GRACE_3D = 72;

  // Đồng hồ chạy từ ngày 2 + 3 ngày vận chuyển = ngày 5.
  assert.equal(
    reminderMilestone(submitted, at(7), 3, issuedDay5, GRACE_3D, shippedDay2),
    0,
    "ngày 7 — mới 2 ngày kể từ lúc hàng đáng lẽ tới nơi, chưa nhắc",
  );
  assert.equal(
    reminderMilestone(submitted, at(8), 3, issuedDay5, GRACE_3D, shippedDay2),
    1,
    "NGÀY THỨ 6 kể từ ngày gửi hàng (2 + 3 vận chuyển + 3 chờ) — nhắc lần đầu",
  );
  assert.equal(
    reminderMilestone(submitted, at(11), 3, issuedDay5, GRACE_3D, shippedDay2),
    2,
    "ba ngày sau nữa — nhắc lần hai",
  );

  // Không có ngày gửi hàng thì lùi về thời điểm hệ thống ghi nhận đợt cấp.
  assert.equal(
    reminderMilestone(submitted, at(8), 3, issuedDay5, GRACE_3D, null),
    0,
    "không có ngày gửi ⇒ đếm từ ngày 5 + 3 = ngày 8, chưa đủ chu kỳ",
  );
  assert.equal(reminderMilestone(submitted, at(11), 3, issuedDay5, GRACE_3D, null), 1);
}

console.log("✅ uniform-reminder.selfcheck: tất cả kiểm tra đều đạt");

// ─── overdueOf: chờ AI ───────────────────────────────────────────────────────
{
  const { overdueOf } = require("./uniform-reminder") as typeof import("./uniform-reminder");
  const t0 = new Date("2026-09-01T00:00:00.000Z");
  const day = (n: number) => new Date(t0.getTime() + n * 86_400_000);
  const base = { submittedAt: t0, deliveryDate: null };

  // Mới gửi, HC chưa chốt: ngày 2 chưa quá hạn, ngày 3 quá hạn phía HC.
  const waitingHc = { ...base, status: "SUBMITTED", lines: [{ status: "PENDING", lastIssuedAt: null }] };
  assert.equal(overdueOf(waitingHc, day(2), 3), null, "HC mới 2 ngày chưa quá hạn");
  assert.deepEqual(overdueOf(waitingHc, day(3), 3), { waitingOn: "HC", days: 3 }, "HC chưa chốt 3 ngày ⇒ quá hạn phía HC");

  // HC 20/11/2026: gửi hàng ngày 1 ⇒ hạn xác nhận hết ngày 1 + 12 = ngày 13; ngày 14 quá hạn lần 1,
  // ngày 15 lần 2, ngày 16 tự xác nhận.
  const waitingSec = {
    ...base, status: "COMPLETED", deliveryDate: day(1),
    lines: [{ status: "FULLY_ISSUED", lastIssuedAt: day(1) }],
  };
  assert.equal(overdueOf(waitingSec, day(13), 3), null, "ngày thứ 12 sau khi gửi vẫn trong hạn");
  assert.deepEqual(overdueOf(waitingSec, day(14), 3), { waitingOn: "SECRETARY", days: 1, stage: 1 }, "ngày 13 ⇒ quá hạn lần 1");
  assert.deepEqual(overdueOf(waitingSec, day(15), 3), { waitingOn: "SECRETARY", days: 2, stage: 2 }, "ngày 14 ⇒ lần 2");
  assert.deepEqual(overdueOf(waitingSec, day(16), 3), { waitingOn: "SECRETARY", days: 3, stage: 3 }, "hết ngày 14 ⇒ tự xác nhận");

  // Đã đóng / đã huỷ / nháp: không bao giờ quá hạn.
  for (const status of ["CLOSED", "CANCELLED", "DRAFT"]) {
    assert.equal(overdueOf({ ...waitingHc, status }, day(30), 3), null, `${status} không quá hạn`);
  }
}
// Mốc giao hàng gần nhất: áo đổi size gửi sau lần gửi đầu ⇒ lấy ngày gửi áo đổi (07/10/2026)
{
  const { latestShipment } = require("./uniform-reminder") as typeof import("./uniform-reminder");
  const first = new Date("2026-10-07T00:00:00Z");
  const swap = new Date("2026-10-10T00:00:00Z");
  assert.deepEqual(latestShipment(first, []), { at: first, exchange: false });
  assert.deepEqual(latestShipment(first, [{ deliveryDate: swap, resolvedAt: null }]), { at: swap, exchange: true });
  // áo đổi không ghi ngày ⇒ dùng lúc HC bấm xử lý
  assert.deepEqual(latestShipment(first, [{ deliveryDate: null, resolvedAt: swap }]), { at: swap, exchange: true });
  // áo đổi gửi TRƯỚC (dữ liệu cũ) ⇒ giữ lần gửi đầu
  assert.deepEqual(latestShipment(swap, [{ deliveryDate: first, resolvedAt: null }]), { at: swap, exchange: false });
}

// receiptStage theo NGÀY LỊCH giờ VN: gửi 23:30 tối 01/10 (VN) vẫn tính là ngày 01/10.
{
  const { receiptStage } = require("./uniform-reminder") as typeof import("./uniform-reminder");
  const shipped = new Date("2026-10-01T16:30:00Z"); // 23:30 VN ngày 01/10
  const vn = (d: string, hh = "09:00") => new Date(`${d}T${hh}:00+07:00`);
  assert.equal(receiptStage(shipped, vn("2026-10-08", "23:59"), 7, 3, 2).stage, 0, "08/10 còn hạn (01/10 + 7)");
  assert.deepEqual(
    { ...receiptStage(shipped, vn("2026-10-09", "00:10"), 7, 3, 2), dueDate: undefined },
    { stage: 1, daysOverdue: 1, dueDate: undefined },
    "00:10 ngày 09/10 ⇒ quá hạn lần 1",
  );
  assert.equal(receiptStage(shipped, vn("2026-10-11"), 7, 3, 2).stage, 1);
  assert.equal(receiptStage(shipped, vn("2026-10-12"), 7, 3, 2).stage, 2, "12/10 ⇒ lần 2");
  assert.equal(receiptStage(shipped, vn("2026-10-13"), 7, 3, 2).stage, 2);
  assert.equal(receiptStage(shipped, vn("2026-10-14"), 7, 3, 2).stage, 3, "14/10 ⇒ tự xác nhận");
  assert.equal(receiptStage(shipped, vn("2026-10-08")).dueDate.toISOString().slice(0, 10), "2026-10-13", "mặc định 12 ngày (HC 20/11/2026)");
}

console.log("✅ uniform-reminder.selfcheck (overdueOf): đạt");

// Mặc định mới (HC 20/11/2026): gửi 01/11 ⇒ còn hạn tới hết 13/11 (D+12), 14/11 nhắc lần 1, 15/11 lần 2, 16/11 tự xác nhận.
{
  const { receiptStage } = require("./uniform-reminder") as typeof import("./uniform-reminder");
  const d = (s: string) => new Date(`${s}T03:00:00.000Z`);
  const sh = new Date("2026-11-01T03:00:00.000Z");
  assert.equal(receiptStage(sh, d("2026-11-13")).stage, 0, "D+12 còn hạn");
  assert.equal(receiptStage(sh, d("2026-11-14")).stage, 1, "ngày 13 ⇒ nhắc lần 1");
  assert.equal(receiptStage(sh, d("2026-11-15")).stage, 2, "ngày 14 ⇒ nhắc lần 2");
  assert.equal(receiptStage(sh, d("2026-11-16")).stage, 3, "hết ngày 14 ⇒ tự xác nhận");
  console.log("receiptStage mặc định 12/1/1 OK");
}
