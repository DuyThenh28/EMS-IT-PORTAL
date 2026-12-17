/** Kỳ định mức 12 tháng từ ngày vào làm — chạy: ts-node src/lib/uniform-period.selfcheck.ts */
import assert from "node:assert/strict";
import { inPeriod, periodAt } from "./uniform-period";

const D = (s: string) => new Date(`${s}T00:00:00Z`);
// Giờ VN: "2026-04-01 00:30 VN" = 2026-03-31T17:30Z
const VN = (s: string, hh = "12:00") => new Date(new Date(`${s}T${hh}:00+07:00`).toISOString());

// Thy: vào làm 01/04/2026
const hire = D("2026-04-01");
let p = periodAt(hire, VN("2026-07-01"));
assert.equal(p.index, 0, "01/07/2026 vẫn là kỳ 1 (không còn đổi kỳ theo năm tài chính)");
assert.equal(p.label, "Kỳ 1 · 01/04/2026 – 31/03/2027");
p = periodAt(hire, VN("2027-03-31"));
assert.equal(p.index, 0, "31/03/2027 vẫn kỳ 1");
p = periodAt(hire, VN("2027-04-01"));
assert.equal(p.index, 1, "tháng 13 = kỳ 2");
assert.equal(p.label, "Kỳ 2 · 01/04/2027 – 31/03/2028");

// Cấp lúc 00:30 sáng 01/04/2027 giờ VN thuộc kỳ 2, không phải kỳ 1
const k1 = periodAt(hire, VN("2026-10-01"));
const k2 = periodAt(hire, VN("2027-06-01"));
assert.ok(!inPeriod(k1, VN("2027-04-01", "00:30")));
assert.ok(inPeriod(k2, VN("2027-04-01", "00:30")));
// Cấp trước ngày vào làm vài hôm ⇒ tính vào kỳ 1
assert.ok(inPeriod(k1, VN("2026-03-28")));
assert.ok(!inPeriod(k2, VN("2026-03-28")));

// Người cũ vào làm 02/03/2013 — kỳ chạy theo ngày kỷ niệm vào làm
p = periodAt(D("2013-03-02"), VN("2025-10-15"));
assert.equal(p.label, "Kỳ 13 · 02/03/2025 – 01/03/2026");
p = periodAt(D("2013-03-02"), VN("2026-03-02"));
assert.equal(p.index, 13);

// Ngày 31 sang tháng ngắn, 29/02
assert.equal(periodAt(D("2024-02-29"), VN("2025-03-01")).label, "Kỳ 2 · 28/02/2025 – 27/02/2026");
// Chưa vào làm (ngày vào làm ở tương lai) ⇒ kỳ 1 bắt đầu từ ngày vào làm
assert.equal(periodAt(D("2026-12-01"), VN("2026-10-01")).index, 0);
// Thiếu ngày vào làm ⇒ theo năm tài chính
const fy = periodAt(null, VN("2026-10-01"));
assert.equal(fy.anchor, "FISCAL_YEAR");
assert.equal(fy.fiscalYear, 2027);
// Chính sách: kỳ đang chạy dùng năm tài chính của hôm nay
assert.equal(periodAt(D("2013-03-02"), VN("2025-10-15")).fiscalYear, 2026);

console.log("✓ uniform-period selfcheck");
