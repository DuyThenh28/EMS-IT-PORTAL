/** Selfcheck hàm thuần của chiến dịch đồng phục — chạy: ts-node --transpile-only src/lib/uniform-campaign.selfcheck.ts */
import assert from "node:assert/strict";
import { campaignCode, canSecretaryEdit, defaultForm, formsOf, isPastDeadline, qtyOf, tally, validateChoice } from "./uniform-campaign";

const split = { id: "a", sizeKind: "SPLIT", sizesNam: ["M", "L"], sizesNu: ["S"], sizesUni: [], allowExtra: true, maxExtra: 2 };
const none = { id: "b", sizeKind: "NONE", sizesNam: [], sizesNu: [], sizesUni: [], allowExtra: false, maxExtra: 2 };

assert.deepEqual(formsOf(split), ["NAM", "NU"]);
assert.deepEqual(formsOf(none), []);
assert.equal(defaultForm(split, "NU"), "NU");
assert.equal(defaultForm(split, null), "NAM");
assert.equal(defaultForm({ sizeKind: "MALE" }, "NU"), "NAM"); // món chỉ nam ⇒ form nam dù là nữ
assert.equal(validateChoice(split, { form: "NAM", size: "L" }), null);
assert.match(validateChoice(split, { form: "NAM", size: "S" })!, /không có/);
assert.equal(validateChoice(split, { form: "NAM", size: null }), null); // chưa chọn = nháp hợp lệ
assert.match(validateChoice(none, { form: null, size: "M" })!, /không chọn size/);
assert.match(validateChoice(split, { form: "NAM", size: "L", extraQty: 3, extraReason: "x" })!, /từ 2 đến 2/);
assert.match(validateChoice(split, { form: "NAM", size: "L", extraQty: 2, extraReason: " " })!, /lý do/);
assert.equal(validateChoice(split, { form: "NAM", size: "L", extraQty: 2, extraReason: "Thợ hàn" }), null);

assert.equal(qtyOf({ declined: "Nghỉ việc", extraQty: null, extraDecision: null }), 0);
assert.equal(qtyOf({ declined: null, extraQty: 2, extraDecision: "PENDING" }), 1);
assert.equal(qtyOf({ declined: null, extraQty: 2, extraDecision: "PENDING" }, true), 2);
assert.equal(qtyOf({ declined: null, extraQty: 2, extraDecision: "ONE" }, true), 1);
assert.equal(qtyOf({ declined: null, extraQty: 2, extraDecision: "APPROVED" }), 2);

const t = tally([
  { itemId: "a", form: "NAM", size: "L", declined: null, extraQty: null, extraDecision: null },
  { itemId: "a", form: "NAM", size: "L", declined: null, extraQty: 2, extraDecision: "APPROVED" },
  { itemId: "a", form: "NU", size: "S", declined: "x", extraQty: null, extraDecision: null },
  { itemId: "b", form: null, size: null, declined: null, extraQty: null, extraDecision: null },
]);
assert.equal(t.get("a|NAM|L"), 3);
assert.equal(t.get("a|NU|S"), undefined);
assert.equal(t.get("b||"), 1);

// Hạn 20/11 còn tới 23:59 giờ VN ngày 20/11 (= 16:59 UTC).
const dl = new Date("2026-11-20T00:00:00Z");
assert.equal(isPastDeadline(dl, new Date("2026-11-20T16:58:00Z")), false);
assert.equal(isPastDeadline(dl, new Date("2026-11-20T17:00:00Z")), true);

assert.equal(canSecretaryEdit("OPEN", "DRAFT", false), true);
assert.equal(canSecretaryEdit("OPEN", "RETURNED", false), true);
assert.equal(canSecretaryEdit("OPEN", "SENT", false), false);
assert.equal(canSecretaryEdit("OPEN", "DRAFT", true), false);
assert.equal(canSecretaryEdit("CLOSED", "DRAFT", false), false);

assert.equal(campaignCode(new Date(2026, 10, 4), 7), "CD-2611-007");
console.log("uniform-campaign selfcheck OK");

// Tồn chiến dịch
import { docCode, stockBucket, stockEffect } from "./uniform-campaign";
assert.equal(docCode("CDN", new Date("2026-12-16T18:00:00Z"), 3), "CDN-261217-003"); // 01:00 sáng 17/12 giờ VN
assert.equal(stockEffect({ type: "RECEIVE", reason: "NCC", status: "DONE" }, { qty: 5, pending: false, good: true }), 5);
assert.equal(stockEffect({ type: "RETURN", reason: "RET", status: "SENT" }, { qty: 1, pending: true, good: true }), 0);
assert.equal(stockEffect({ type: "RETURN", reason: "RET", status: "RECEIVED" }, { qty: 1, pending: true, good: true }), 1);
assert.equal(stockEffect({ type: "RETURN", reason: "RET", status: "RECEIVED" }, { qty: 1, pending: true, good: false }), 0);
assert.equal(stockEffect({ type: "STOCK_OUT", reason: "LATE", status: "CANCELLED" }, { qty: -1, pending: false, good: true }), 0);
assert.equal(stockBucket({ type: "STOCK_OUT", reason: "SWAP", status: "SENT" }, { qty: 1, pending: true, good: true }), "back");
assert.equal(stockBucket({ type: "ALLOCATE", reason: null, status: "SENT" }, { qty: -3, pending: false, good: true }), "base");
console.log("uniform-campaign stock selfcheck OK");

// Gộp tên bộ phận chỉ khác cách viết (Thy 23/11/2026)
import { canonicalSiteNames, canonicalSiteResolver, companyPrefix } from "./uniform-campaign";
{
  const m = canonicalSiteNames(["Champarama Resort & spa", "UNC|CHAMPARAMA RESORT & SPA", "Champarama Resort & spa", "CTD|CHARM RESORT HỒ TRÀM|CT289", "Phòng  Hành chính", "phòng hành chính", null]);
  assert.equal(m.get("Champarama Resort & spa"), "UNC|CHAMPARAMA RESORT & SPA");
  assert.equal(m.get("UNC|CHAMPARAMA RESORT & SPA"), "UNC|CHAMPARAMA RESORT & SPA");
  assert.equal(m.get("CTD|CHARM RESORT HỒ TRÀM|CT289"), "CTD|CHARM RESORT HỒ TRÀM|CT289");
  assert.equal(m.get("Phòng  Hành chính"), m.get("phòng hành chính")); // cùng nhóm
  // Khác tên thật thì không gộp
  const n = canonicalSiteNames(["UNC|CHAMPARAMA RESORT & SPA", "UNC|CHAMPARAMA VILLA"]);
  assert.notEqual(n.get("UNC|CHAMPARAMA RESORT & SPA"), n.get("UNC|CHAMPARAMA VILLA"));
  // Hai pháp nhân cùng tên ⇒ không gộp; tên không tiền tố không đoán thuộc bên nào, chỉ gộp các cách viết của nhau
  const j = canonicalSiteNames(["CTD|JADE SQUARE", "UNC|JADE SQUARE", "Jade Square", "JADE SQUARE"]);
  assert.notEqual(j.get("CTD|JADE SQUARE"), j.get("UNC|JADE SQUARE"));
  assert.equal(j.get("Jade Square"), j.get("JADE SQUARE"));
  assert.ok(!j.get("Jade Square")!.includes("|"));
  // Chỉ khác hoa/thường
  const g = canonicalSiteNames(["Sân bay quốc tế Gia Bình", "Sân bay quốc tế Gia Bình", "Sân Bay Quốc Tế Gia Bình"]);
  assert.equal(g.get("Sân Bay Quốc Tế Gia Bình"), "Sân bay quốc tế Gia Bình");
  // Biết pháp nhân từng người ⇒ "Sân bay Phú Quốc" của người CTD vào CTD|, của người UNC vào UNC|
  const pq = canonicalSiteResolver([{ name: "CTD|SÂN BAY PHÚ QUỐC" }, { name: "UNC|SÂN BAY PHÚ QUỐC" }, { name: "Sân bay Phú Quốc", company: "CTD" }, { name: "Sân bay Phú Quốc", company: "UNC" }]);
  assert.equal(pq("Sân bay Phú Quốc", "CTD"), "CTD|SÂN BAY PHÚ QUỐC");
  assert.equal(pq("Sân bay Phú Quốc", "BU-UNC"), "UNC|SÂN BAY PHÚ QUỐC");
  assert.equal(pq("Sân bay Phú Quốc", null), "Sân bay Phú Quốc"); // không biết ⇒ không đoán
  assert.equal(pq("CTD|SÂN BAY PHÚ QUỐC", "UNC"), "CTD|SÂN BAY PHÚ QUỐC"); // tên Workday giữ nguyên
  assert.equal(companyPrefix("GEO FOUNDATIONS VIETNAM COMPANY LIMITED"), "GEO");
  console.log("uniform-campaign site-name selfcheck OK");
}
