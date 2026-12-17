import assert from "node:assert/strict";
import { transferDateOf } from "./uniform-transfer";
import { inPeriod, periodAt } from "./uniform-period";

const D = (s: string) => new Date(`${s}T00:00:00Z`);

// Lê Văn Trọng (EE25001917): vào UNC 2025, chuyển CTD 01/09/2026, thâm niên giữ từ 2025 ⇒ chuyển công ty.
assert.equal(transferDateOf({ dateEmployment: D("2026-09-01"), originalHireDate: D("2025-03-01"), continuousServiceDate: D("2025-03-01") })?.toISOString(), D("2026-09-01").toISOString());
// Không có thâm niên liên tục ⇒ vẫn tính chuyển công ty (Workday thiếu trường).
assert.ok(transferDateOf({ dateEmployment: D("2026-09-01"), originalHireDate: D("2025-03-01"), continuousServiceDate: null }));
// Nghỉ hẳn rồi tuyển lại: thâm niên đặt lại từ ngày vào làm mới ⇒ không phải chuyển công ty.
assert.equal(transferDateOf({ dateEmployment: D("2026-08-03"), originalHireDate: D("2024-01-10"), continuousServiceDate: D("2026-08-03") }), null);
// Người mới bình thường: hai ngày bằng nhau.
assert.equal(transferDateOf({ dateEmployment: D("2026-10-05"), originalHireDate: D("2026-10-05"), continuousServiceDate: D("2026-10-05") }), null);
// Chưa có Original_Hire_Date (chưa đồng bộ) ⇒ coi như người thường.
assert.equal(transferDateOf({ dateEmployment: D("2026-10-05") }), null);

// Kỳ đầu của người chuyển công ty: đồ nhận TRƯỚC ngày chuyển (ở công ty cũ) không thuộc kỳ.
const k = { ...periodAt(D("2026-09-01"), D("2026-11-02")), strictStart: true };
assert.ok(!inPeriod(k, D("2025-07-01")), "đồ nhận ở UNC năm 2025 không trừ vào định mức CTD");
assert.ok(inPeriod(k, D("2026-09-15")));
// Người mới thường: kỳ đầu vẫn tính đồ nhận trước ngày vào làm (HC phát áo trước ngày đi làm).
const n = periodAt(D("2026-09-01"), D("2026-11-02"));
assert.ok(inPeriod(n, D("2026-08-28")));

console.log("✓ uniform-transfer selfcheck");
