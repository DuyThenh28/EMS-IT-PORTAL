/**
 * Bộ kiểm thử engine định mức — business spec Mục 10 (TC-01 → TC-12) + 4 ca bổ sung.
 *
 * Chạy:  pnpm --filter @ctd/api check:uniform
 *
 * Theo đúng convention 35 file *.selfcheck.ts đang có trong repo: node:assert/strict,
 * không framework, không cần DB. Engine là hàm thuần nên chạy trong vài giây.
 *
 * ⚠️ Đây là hàng rào bảo vệ chính chống lỗi tính sai định mức. Chạy nó là MỤC BẮT
 *    BUỘC trong checklist review của mọi PR chạm vào engine (quyết định D4 —
 *    docs/uniform/06-implementation-plan.md).
 *
 * 🔴 TC-03 là test quan trọng nhất: nó phân biệt mô hình "bù cho đủ" (đúng) với
 *    "cộng dồn" (sai). Nếu TC-03 ra thun 2 / sơ mi 3 thì engine sai hoàn toàn.
 */
import assert from "node:assert/strict";
import {
  checkAgainstEntitlement,
  computeEntitlement,
  type EntitlementInput,
  type ResolvedPolicy,
  type ResolvedPolicyLine,
  type UniformEmployeeProfile,
} from "./uniform-entitlement.service";
import {
  currentFiscalYear,
  fiscalYearOf,
  fiscalYearRange,
  isWithinFiscalYear,
} from "../lib/uniform-fiscal-year";

// ─── Dữ liệu dựng sẵn ────────────────────────────────────────────────────────

const THUN = { itemId: "it-thun", itemCode: "AOTHUN", itemName: "Áo thun" };
const SOMI = { itemId: "it-somi", itemCode: "AOSOMI", itemName: "Áo sơ mi" };

function line(item: typeof THUN, quantity: number, maxPerItem: number | null = null): ResolvedPolicyLine {
  return { ...item, quantity, maxPerItem };
}

function profile(over: Partial<UniformEmployeeProfile> = {}): UniformEmployeeProfile {
  return {
    employeeKey: "emp-1",
    code: "000023",
    fullName: "Nguyen Van A",
    email: "a@coteccons.vn",
    khoi: "SITE",
    gender: "NAM",
    employmentGroup: "THU_VIEC",
    legalEntity: "CTD",
    hireDate: new Date("2026-08-01T00:00:00.000Z"),
    officialDate: null,
    seniorityYears: 0,
    isActive: true,
    department: "Cong truong A",
    region: null,
    aliasCodes: [],
    source: "PA",
    missingFields: [],
    ...over,
  };
}

function policy(over: Partial<ResolvedPolicy> = {}): ResolvedPolicy {
  return {
    policyId: "pol-new",
    policyCode: "UNIFORM_2025",
    policyName: "Chính sách từ 01/07/2025",
    policyStatus: "ACTIVE",
    groupId: "grp-1",
    khoi: "SITE",
    gender: "NAM",
    employmentGroup: "THU_VIEC",
    legalEntity: "*",
    seniorityTier: "*",
    mode: "FIXED_PER_ITEM",
    maxTotal: null,
    lines: [line(THUN, 2), line(SOMI, 1)],
    ...over,
  };
}

function input(over: Partial<EntitlementInput> = {}): EntitlementInput {
  return {
    profile: profile(),
    fiscalYear: 2027,
    policy: policy(),
    issued: {},
    pending: {},
    adjustments: {},
    ...over,
  };
}

/** Lấy phần còn lại của một món cho gọn. */
function remainingOf(result: ReturnType<typeof computeEntitlement>, itemId: string): number {
  const row = result.perItem.find((r) => r.itemId === itemId);
  assert.ok(row, `không tìm thấy dòng ${itemId}`);
  return row.remaining;
}

// ═════════════════════════════════════════════════════════════════════════════
// Năm tài chính (BR-10)
// ═════════════════════════════════════════════════════════════════════════════

// 21/09/2026 thuộc FY2027 — ví dụ ghi thẳng trong business spec §2.
assert.equal(fiscalYearOf(new Date("2026-09-21T00:00:00.000Z")), 2027);
// Ngày đầu FY.
assert.equal(fiscalYearOf(new Date("2026-07-01T00:00:00.000Z")), 2027);
// Ngày cuối FY trước.
assert.equal(fiscalYearOf(new Date("2026-06-30T23:59:59.000Z")), 2026);
assert.equal(fiscalYearOf(new Date("2025-07-01T00:00:00.000Z")), 2026);

const fy2027 = fiscalYearRange(2027);
assert.equal(fy2027.from.toISOString(), "2026-07-01T00:00:00.000Z");
assert.equal(fy2027.to.toISOString(), "2027-06-30T23:59:59.999Z");
assert.equal(isWithinFiscalYear(new Date("2026-07-01T00:00:00.000Z"), 2027), true);
assert.equal(isWithinFiscalYear(new Date("2026-06-30T23:59:59.999Z"), 2027), false);
assert.equal(isWithinFiscalYear(new Date("2027-07-01T00:00:00.000Z"), 2027), false);
assert.equal(typeof currentFiscalYear(), "number");

// Tháng bắt đầu FY là tham số, không hardcode (BR-12).
assert.equal(fiscalYearOf(new Date("2026-09-21T00:00:00.000Z"), 1), 2026);

// ═════════════════════════════════════════════════════════════════════════════
// TC-01 → TC-03  Mô hình BÙ CHO ĐỦ (BR-20 → BR-24)
// ═════════════════════════════════════════════════════════════════════════════

// TC-01 · CTD Nam, chính sách mới, đang thử việc. Định mức 2 thun + 1 sơ mi.
{
  const r = computeEntitlement(input());
  assert.equal(r.blocked, null, "TC-01 không được bị chặn");
  assert.equal(remainingOf(r, THUN.itemId), 2, "TC-01 thun");
  assert.equal(remainingOf(r, SOMI.itemId), 1, "TC-01 sơ mi");
}

// TC-02 · Đã cấp đủ 2 thun + 1 sơ mi ⇒ còn 0 / 0.
{
  const r = computeEntitlement(input({ issued: { [THUN.itemId]: 2, [SOMI.itemId]: 1 } }));
  assert.equal(remainingOf(r, THUN.itemId), 0, "TC-02 thun");
  assert.equal(remainingOf(r, SOMI.itemId), 0, "TC-02 sơ mi");
  assert.equal(r.perItem.every((row) => !row.isOverIssued), true, "TC-02 không được báo cấp vượt");
}

// TC-03 🔴 · Pass thử việc → định mức CẢ NĂM 2 thun + 3 sơ mi, đã nhận 2 thun + 1 sơ mi.
//            Còn lại phải là thun 0 / sơ mi 2 — KHÔNG phải thun 2 / sơ mi 3.
{
  const r = computeEntitlement(input({
    profile: profile({ employmentGroup: "CHINH_THUC", officialDate: new Date("2026-11-01T00:00:00.000Z") }),
    policy: policy({ employmentGroup: "CHINH_THUC", lines: [line(THUN, 2), line(SOMI, 3)] }),
    issued: { [THUN.itemId]: 2, [SOMI.itemId]: 1 },
  }));
  assert.equal(remainingOf(r, THUN.itemId), 0, "TC-03 thun phải là 0 — mô hình bù cho đủ, KHÔNG cộng dồn");
  assert.equal(remainingOf(r, SOMI.itemId), 2, "TC-03 sơ mi phải là 2");
  // Tổng cả năm = 5 áo (2 thun + 3 sơ mi), không phải 8.
  assert.equal(r.totals.entitled, 5, "TC-03 tổng định mức cả năm = 5");
  assert.equal(r.totals.issued + r.totals.remaining, 5, "TC-03 đã cấp + còn lại = 5");
}

// TC-03b · Mắt Bão Nam, chính sách cũ. Đủ 1 tháng nhận 1 thun + 1 sơ mi;
//          đủ 3 tháng định mức cả năm 2 thun + 2 sơ mi ⇒ còn 1 / 1. Tổng 4 áo,
//          khớp Công văn 2472/2024 ("Tổng định mức: 04 áo (02 sơ mi & 02 thun)").
{
  const r = computeEntitlement(input({
    profile: profile({ khoi: "MAT_BAO", employmentGroup: "CHINH_THUC" }),
    policy: policy({
      policyCode: "UNIFORM_LEGACY",
      khoi: "MAT_BAO",
      employmentGroup: "CHINH_THUC",
      lines: [line(THUN, 2), line(SOMI, 2)],
    }),
    issued: { [THUN.itemId]: 1, [SOMI.itemId]: 1 },
  }));
  assert.equal(remainingOf(r, THUN.itemId), 1, "TC-03b thun");
  assert.equal(remainingOf(r, SOMI.itemId), 1, "TC-03b sơ mi");
  assert.equal(r.totals.entitled, 4, "TC-03b tổng định mức = 4 áo");
}

// TC-03c · Nữ bất kỳ khối nào ⇒ không có dòng sơ mi trong chính sách.
{
  const r = computeEntitlement(input({
    profile: profile({ gender: "NU" }),
    policy: policy({ gender: "NU", lines: [line(THUN, 1)] }),
  }));
  assert.equal(r.perItem.length, 1, "TC-03c chỉ có một món");
  assert.equal(r.perItem[0].itemId, THUN.itemId);
  assert.equal(r.perItem.find((x) => x.itemId === SOMI.itemId), undefined, "TC-03c không được có sơ mi");
}

// ═════════════════════════════════════════════════════════════════════════════
// TC-07, TC-08  Reset theo năm tài chính (BR-13)
// ═════════════════════════════════════════════════════════════════════════════

// TC-07 · Sang FY mới, đã cấp của FY mới = 0 ⇒ nhận lại toàn bộ định mức.
{
  const r = computeEntitlement(input({ fiscalYear: 2028, issued: {}, pending: {} }));
  assert.equal(remainingOf(r, THUN.itemId), 2, "TC-07 thun FY mới");
  assert.equal(remainingOf(r, SOMI.itemId), 1, "TC-07 sơ mi FY mới");
  assert.equal(r.explain.fiscalYear, 2028);
}

// TC-08 · FY2027 chỉ nhận 3/6 áo. Sang FY2028 tổng quyền vẫn là 6, KHÔNG phải 9 —
//         phần chưa dùng của FY trước bị bỏ, không cộng dồn (BR-13).
{
  const sixItemPolicy = policy({ employmentGroup: "CHINH_THUC", lines: [line(THUN, 3), line(SOMI, 3)] });
  const fy2027 = computeEntitlement(input({
    fiscalYear: 2027,
    profile: profile({ employmentGroup: "CHINH_THUC" }),
    policy: sixItemPolicy,
    issued: { [THUN.itemId]: 2, [SOMI.itemId]: 1 },
  }));
  assert.equal(fy2027.totals.entitled, 6);
  assert.equal(fy2027.totals.remaining, 3, "TC-08 FY2027 còn 3");

  // FY2028: `issued` do lớp gọi nạp theo đúng FY nên bằng 0, không mang nợ sang.
  const fy2028 = computeEntitlement(input({
    fiscalYear: 2028,
    profile: profile({ employmentGroup: "CHINH_THUC" }),
    policy: sixItemPolicy,
    issued: {},
  }));
  assert.equal(fy2028.totals.entitled, 6, "TC-08 FY2028 tổng quyền phải là 6, KHÔNG phải 9");
  assert.equal(fy2028.totals.remaining, 6, "TC-08 FY2028 còn nguyên 6");
}

// ═════════════════════════════════════════════════════════════════════════════
// TC-09  Cấp vượt định mức (BR-24)
// ═════════════════════════════════════════════════════════════════════════════

// Dữ liệu cũ: đã cấp 8, định mức 6 ⇒ còn 0, đánh cờ, KHÔNG ra số âm.
{
  const r = computeEntitlement(input({
    profile: profile({ employmentGroup: "CHINH_THUC" }),
    policy: policy({ employmentGroup: "CHINH_THUC", lines: [line(THUN, 3), line(SOMI, 3)] }),
    issued: { [THUN.itemId]: 5, [SOMI.itemId]: 3 },
  }));
  assert.equal(remainingOf(r, THUN.itemId), 0, "TC-09 không được âm");
  assert.equal(remainingOf(r, SOMI.itemId), 0);
  const thunRow = r.perItem.find((x) => x.itemId === THUN.itemId)!;
  assert.equal(thunRow.isOverIssued, true, "TC-09 phải đánh cờ cấp vượt ở món thun");
  assert.equal(r.perItem.find((x) => x.itemId === SOMI.itemId)!.isOverIssued, false, "TC-09 sơ mi không vượt");
  assert.equal(r.totals.isOverIssued, true);
  assert.equal(r.totals.remaining, 0);
}

// ═════════════════════════════════════════════════════════════════════════════
// Đang chờ cấp & điều chỉnh ngoại lệ (BR-23)
// ═════════════════════════════════════════════════════════════════════════════

// Dòng đang chờ cũng chiếm định mức — nếu không trừ, thư ký sẽ xin trùng.
{
  const r = computeEntitlement(input({ pending: { [THUN.itemId]: 1 } }));
  assert.equal(remainingOf(r, THUN.itemId), 1, "đang chờ phải bị trừ vào phần còn lại");
}

// Điều chỉnh dương = cấp thêm ngoài định mức (áo hỏng do công việc).
{
  const r = computeEntitlement(input({
    issued: { [THUN.itemId]: 2 },
    adjustments: { [THUN.itemId]: 1 },
  }));
  assert.equal(remainingOf(r, THUN.itemId), 1, "điều chỉnh dương phải cộng vào định mức");
  assert.equal(r.perItem.find((x) => x.itemId === THUN.itemId)!.isOverIssued, false);
}

// Điều chỉnh âm = giảm trừ.
{
  const r = computeEntitlement(input({ adjustments: { [THUN.itemId]: -1 } }));
  assert.equal(remainingOf(r, THUN.itemId), 1, "điều chỉnh âm phải trừ vào định mức");
}

// ═════════════════════════════════════════════════════════════════════════════
// TC-13 → TC-16  Ca bổ sung
// ═════════════════════════════════════════════════════════════════════════════

// TC-13 🔴 · Thiếu giới tính ⇒ CHẶN, không được trả định mức 0.
//            "Không tính được" khác hẳn "được cấp 0 cái" — trả 0 sẽ khiến thư ký
//            tưởng nhân viên đã hết định mức. (OQ-40: 31% NV tuyển mới thiếu trường này.)
{
  const r = computeEntitlement(input({ profile: profile({ gender: null }) }));
  assert.equal(r.blocked?.reason, "MISSING_GENDER", "TC-13 phải chặn");
  assert.equal(r.perItem.length, 0, "TC-13 không được trả dòng định mức nào");
  assert.equal(r.totals.remaining, 0);
  assert.ok(r.blocked!.message.includes("giới tính"), "TC-13 thông báo phải nói rõ thiếu gì");
  assert.deepEqual(r.blocked!.fields, ["gender"]);
}

// Thiếu khối / thiếu nhóm hợp đồng / nghỉ việc / không có chính sách — cùng nguyên tắc.
{
  assert.equal(computeEntitlement(input({ profile: profile({ khoi: null }) })).blocked?.reason, "MISSING_KHOI");
  assert.equal(
    computeEntitlement(input({ profile: profile({ employmentGroup: null }) })).blocked?.reason,
    "MISSING_EMPLOYMENT_GROUP",
  );
  assert.equal(computeEntitlement(input({ profile: profile({ isActive: false }) })).blocked?.reason, "EMPLOYEE_INACTIVE");
  assert.equal(computeEntitlement(input({ policy: null })).blocked?.reason, "NO_POLICY");
  // Thực tập sinh không được cấp (08/10/2026) — kể cả khi nhóm hợp đồng trống (Intern không có ngày hết thử việc).
  assert.equal(computeEntitlement(input({ profile: profile({ workerType: "Intern" }) })).blocked?.reason, "NOT_ELIGIBLE_INTERN");
  assert.equal(
    computeEntitlement(input({ profile: profile({ workerType: "Intern", employmentGroup: null }) })).blocked?.reason,
    "NOT_ELIGIBLE_INTERN",
  );
  assert.equal(computeEntitlement(input({ profile: profile({ workerType: "CTD Partner" }) })).blocked, null);
}

// Chính sách chưa được HC ký duyệt ⇒ chặn cấp phát thật, nhưng cho xem trước.
{
  const draft = policy({ policyStatus: "DRAFT" });
  assert.equal(computeEntitlement(input({ policy: draft })).blocked?.reason, "POLICY_NOT_ACTIVE");
  const preview = computeEntitlement(input({ policy: draft, allowDraftPolicy: true }));
  assert.equal(preview.blocked, null, "xem trước phải tính được");
  assert.equal(remainingOf(preview, THUN.itemId), 2);
}

// TC-14 · Chế độ TOTAL_CAP: VP Nam trần tổng 5, trần phụ sơ mi 3.
//         Xin 5 thun / 0 sơ mi ⇒ HỢP LỆ (ngược với chế độ cố định theo món).
{
  const totalCap = policy({
    khoi: "VP",
    employmentGroup: "CHINH_THUC",
    mode: "TOTAL_CAP",
    maxTotal: 5,
    lines: [line(THUN, 0, null), line(SOMI, 0, 3)],
  });
  const r = computeEntitlement(input({
    profile: profile({ khoi: "VP", employmentGroup: "CHINH_THUC" }),
    policy: totalCap,
  }));
  assert.equal(r.totals.maxTotal, 5);
  assert.equal(r.totals.remaining, 5, "TC-14 ngân sách tổng còn 5");
  assert.equal(remainingOf(r, THUN.itemId), 5, "TC-14 thun không có trần phụ ⇒ tới trần tổng");
  assert.equal(remainingOf(r, SOMI.itemId), 3, "TC-14 sơ mi bị trần phụ chặn ở 3");

  assert.deepEqual(
    checkAgainstEntitlement(r, { [THUN.itemId]: 5 }),
    [],
    "TC-14 xin 5 thun phải hợp lệ ở chế độ trần tổng",
  );
  // Nhưng 4 sơ mi thì vượt trần phụ.
  assert.equal(checkAgainstEntitlement(r, { [SOMI.itemId]: 4 }).length, 1, "TC-14 4 sơ mi phải bị chặn");
  // Và 3 thun + 3 sơ mi = 6 vượt trần tổng 5.
  const overTotal = checkAgainstEntitlement(r, { [THUN.itemId]: 3, [SOMI.itemId]: 3 });
  assert.equal(overTotal.some((v) => v.itemId === "__TOTAL__"), true, "TC-14 phải chặn vì vượt trần tổng");
}

// Trần tổng còn ràng buộc phần còn lại của từng món khi đã cấp gần hết ngân sách.
{
  const totalCap = policy({
    mode: "TOTAL_CAP",
    maxTotal: 5,
    lines: [line(THUN, 0, null), line(SOMI, 0, 3)],
  });
  const r = computeEntitlement(input({ policy: totalCap, issued: { [THUN.itemId]: 4 } }));
  assert.equal(r.totals.remaining, 1, "ngân sách tổng còn 1");
  assert.equal(remainingOf(r, SOMI.itemId), 1, "sơ mi bị ngân sách tổng chặn xuống 1 dù trần phụ là 3");
}

// TC-14b · TOTAL_CAP có CÁCH CHIA của HC (VP Nam cũ: 2 thun + 3 sơ mi, trần 5, sơ mi ≤ 3).
//          Bùi Minh Trí 102985 nhận đủ 2 + 3 ⇒ phải "Đủ" — trước 01/10/2026 hiện "thun 5, cần bổ sung".
{
  const vp = policy({
    khoi: "VP",
    employmentGroup: "CHINH_THUC",
    mode: "TOTAL_CAP",
    maxTotal: 5,
    lines: [line(THUN, 2, null), line(SOMI, 3, 3)],
  });
  const p = profile({ khoi: "VP", employmentGroup: "CHINH_THUC" });
  const row = (r: ReturnType<typeof computeEntitlement>, id: string) => r.perItem.find((x) => x.itemId === id)!;

  const full = computeEntitlement(input({ profile: p, policy: vp, issued: { [THUN.itemId]: 2, [SOMI.itemId]: 3 } }));
  assert.equal(row(full, THUN.itemId).entitled, 2, "TC-14b định mức hiển thị theo cách chia của HC, không phải trần 5");
  assert.equal(row(full, THUN.itemId).fulfillment, "DU");
  assert.equal(row(full, SOMI.itemId).fulfillment, "DU");
  assert.equal(full.fulfillment?.status, "DU", "TC-14b nhận đủ 2 + 3 = 5 ⇒ Đủ");
  assert.equal(full.totals.remaining, 0);

  // Lệch cách chia nhưng trong trần (3 thun + 2 sơ mi) ⇒ vẫn đủ, không phải cấp dư.
  const swapped = computeEntitlement(input({ profile: p, policy: vp, issued: { [THUN.itemId]: 3, [SOMI.itemId]: 2 } }));
  assert.equal(swapped.fulfillment?.status, "DU", "TC-14b 3 thun + 2 sơ mi vẫn trong trần 5");
  assert.equal(row(swapped, THUN.itemId).isOverIssued, false);

  // Mới nhận thun ⇒ còn thiếu sơ mi; thiếu = phần ngân sách tổng chưa nhận.
  const half = computeEntitlement(input({ profile: p, policy: vp, issued: { [THUN.itemId]: 2 } }));
  assert.equal(row(half, THUN.itemId).fulfillment, "DU");
  assert.equal(row(half, SOMI.itemId).fulfillment, "CHUA_CAP");
  assert.equal(half.fulfillment?.status, "CAN_BO_SUNG");
  assert.equal(half.fulfillment?.shortBy, 3);
  assert.deepEqual(half.fulfillment?.shortItems, [SOMI.itemName]);

  // Vượt trần tổng ⇒ cấp dư.
  const over = computeEntitlement(input({ profile: p, policy: vp, issued: { [THUN.itemId]: 3, [SOMI.itemId]: 3 } }));
  assert.equal(over.fulfillment?.status, "CAP_DU", "TC-14b 6 áo vượt trần 5");
}

// TC-15 · Cùng đầu vào nhưng chế độ FIXED_PER_ITEM ⇒ 5 thun bị chặn ở 2.
{
  const r = computeEntitlement(input({
    profile: profile({ employmentGroup: "CHINH_THUC" }),
    policy: policy({ employmentGroup: "CHINH_THUC", lines: [line(THUN, 2), line(SOMI, 3)] }),
  }));
  assert.equal(r.totals.maxTotal, null, "TC-15 chế độ cố định không có trần tổng");
  assert.equal(remainingOf(r, THUN.itemId), 2);
  const violations = checkAgainstEntitlement(r, { [THUN.itemId]: 5 });
  assert.equal(violations.length, 1, "TC-15 xin 5 thun phải bị chặn");
  assert.equal(violations[0].remaining, 2);
  // Đúng 2 thun + 3 sơ mi thì hợp lệ.
  assert.deepEqual(checkAgainstEntitlement(r, { [THUN.itemId]: 2, [SOMI.itemId]: 3 }), []);
}

// TC-16 · officialDate = null ⇒ nhóm hợp đồng do cấu hình quyết định (OQ-33).
//         Engine không tự đoán: nó nhận employmentGroup đã quy đổi sẵn. Ca null
//         (cấu hình UNKNOWN) phải bị chặn chứ không âm thầm coi là chính thức.
{
  const asOfficial = computeEntitlement(input({
    profile: profile({ employmentGroup: "CHINH_THUC", officialDate: null }),
    policy: policy({ employmentGroup: "CHINH_THUC", lines: [line(THUN, 2), line(SOMI, 3)] }),
  }));
  assert.equal(asOfficial.blocked, null);
  assert.equal(remainingOf(asOfficial, SOMI.itemId), 3);

  const unknown = computeEntitlement(input({ profile: profile({ employmentGroup: null, officialDate: null }) }));
  assert.equal(unknown.blocked?.reason, "MISSING_EMPLOYMENT_GROUP");
}

// ═════════════════════════════════════════════════════════════════════════════
// checkAgainstEntitlement — các ca biên
// ═════════════════════════════════════════════════════════════════════════════

{
  const r = computeEntitlement(input());
  // Xin đúng phần còn lại ⇒ hợp lệ.
  assert.deepEqual(checkAgainstEntitlement(r, { [THUN.itemId]: 2, [SOMI.itemId]: 1 }), []);
  // Xin món không có trong chính sách ⇒ chặn.
  const unknownItem = checkAgainstEntitlement(r, { "it-giay": 1 });
  assert.equal(unknownItem.length, 1);
  assert.equal(unknownItem[0].remaining, 0);
  // Không xin gì ⇒ không vi phạm.
  assert.deepEqual(checkAgainstEntitlement(r, {}), []);
  // Hồ sơ bị chặn ⇒ không trả vi phạm (lớp gọi phải xử lý `blocked` trước).
  const blocked = computeEntitlement(input({ profile: profile({ gender: null }) }));
  assert.deepEqual(checkAgainstEntitlement(blocked, { [THUN.itemId]: 99 }), []);
}

// ═════════════════════════════════════════════════════════════════════════════
// BR-25 — kết quả phải GIẢI THÍCH ĐƯỢC
// ═════════════════════════════════════════════════════════════════════════════

{
  const r = computeEntitlement(input());
  assert.equal(r.explain.policyCode, "UNIFORM_2025");
  assert.equal(r.explain.khoi, "SITE");
  assert.equal(r.explain.gender, "NAM");
  assert.equal(r.explain.employmentGroup, "THU_VIEC");
  assert.equal(r.explain.policyMode, "FIXED_PER_ITEM");
  assert.equal(r.explain.fiscalYear, 2027);
  assert.ok(r.explain.formula.includes("tổng định mức áo"), "công thức phải nói rõ áo tính theo tổng");
  // Mỗi dòng phải đủ số liệu để người dùng tự cộng trừ lại được.
  for (const row of r.perItem) {
    assert.equal(typeof row.entitled, "number");
    assert.equal(typeof row.issued, "number");
    assert.equal(typeof row.pending, "number");
    assert.equal(typeof row.adjustment, "number");
    assert.equal(row.remaining, Math.max(row.entitled + row.adjustment - row.issued - row.pending, 0));
  }
}

// Dữ liệu vào hỏng (NaN / undefined) không được làm engine ra số rác.
{
  const r = computeEntitlement(input({
    issued: { [THUN.itemId]: Number.NaN },
    pending: { [SOMI.itemId]: undefined as unknown as number },
  }));
  assert.equal(remainingOf(r, THUN.itemId), 2);
  assert.equal(remainingOf(r, SOMI.itemId), 1);
}

// ═════════════════════════════════════════════════════════════════════════════
// HIỆN TRẠNG CẤP PHÁT — đủ / cần bổ sung / cấp dư (HC yêu cầu đích danh)
// ═════════════════════════════════════════════════════════════════════════════

// Chưa nhận món nào.
{
  const r = computeEntitlement(input());
  assert.equal(r.fulfillment?.status, "CHUA_CAP");
  assert.equal(r.fulfillment?.shortBy, 3, "thiếu 2 thun + 1 sơ mi");
  assert.deepEqual(r.fulfillment?.shortItems, ["Áo thun", "Áo sơ mi"]);
}

// Nhận một phần ⇒ cần bổ sung, và nói rõ thiếu MÓN NÀO (BR-23).
{
  const r = computeEntitlement(input({ issued: { [THUN.itemId]: 2 } }));
  assert.equal(r.fulfillment?.status, "CAN_BO_SUNG");
  assert.equal(r.fulfillment?.shortBy, 1);
  assert.deepEqual(r.fulfillment?.shortItems, ["Áo sơ mi"], "phải chỉ đúng món còn thiếu");
}

// Nhận đủ.
{
  const r = computeEntitlement(input({ issued: { [THUN.itemId]: 2, [SOMI.itemId]: 1 } }));
  assert.equal(r.fulfillment?.status, "DU");
  assert.equal(r.fulfillment?.shortBy, 0);
  assert.deepEqual(r.fulfillment?.shortItems, []);
}

// Cấp vượt ⇒ CAP_DU, ưu tiên cao nhất kể cả khi món khác còn thiếu.
{
  const r = computeEntitlement(input({ issued: { [THUN.itemId]: 5 } }));
  assert.equal(r.fulfillment?.status, "CAP_DU", "cấp vượt phải nổi lên trên");
  assert.equal(r.fulfillment?.overBy, 3);
  assert.deepEqual(r.fulfillment?.overItems, ["Áo thun"]);
  assert.deepEqual(r.fulfillment?.shortItems, ["Áo sơ mi"], "vẫn phải báo món còn thiếu");
}

// 🔴 Dòng ĐANG CHỜ cấp không được tính là đã xong.
// Nếu tính, HC sẽ tưởng đã lo xong cho người này trong khi hàng chưa tới tay.
{
  const r = computeEntitlement(input({ pending: { [THUN.itemId]: 2, [SOMI.itemId]: 1 } }));
  assert.equal(r.fulfillment?.status, "CHUA_CAP", "đang chờ ≠ đã nhận");
  assert.equal(r.fulfillment?.shortBy, 3);
  assert.equal(r.totals.remaining, 0, "nhưng phần còn XIN được thì đã hết vì đang chờ");
}

// Điều chỉnh ngoại lệ được tính vào hiện trạng.
{
  const r = computeEntitlement(input({
    issued: { [THUN.itemId]: 2, [SOMI.itemId]: 1 },
    adjustments: { [THUN.itemId]: 1 },
  }));
  assert.equal(r.fulfillment?.status, "CAN_BO_SUNG", "được cấp thêm 1 thun nên lại thiếu");
  assert.deepEqual(r.fulfillment?.shortItems, ["Áo thun"]);
}

// Bị chặn ⇒ fulfillment PHẢI là null, không được là "DU".
{
  const r = computeEntitlement(input({ profile: profile({ gender: null }) }));
  assert.equal(r.fulfillment, null, "không tính được thì không kết luận hiện trạng");
}

// Từng món cũng mang hiện trạng riêng.
{
  const r = computeEntitlement(input({ issued: { [THUN.itemId]: 2 } }));
  assert.equal(r.perItem.find((x) => x.itemId === THUN.itemId)!.fulfillment, "DU");
  assert.equal(r.perItem.find((x) => x.itemId === SOMI.itemId)!.fulfillment, "CHUA_CAP");
}

// ═════════════════════════════════════════════════════════════════════════════
// ĐỐI CHIẾU BẢNG GỐC CỦA HC — BẢNG-A và BẢNG-B (ảnh chụp 22/09/2026)
//
// Đây là hàng rào chống lỗi nhập liệu: nếu ai đó sửa nhầm một con số trong
// seed hoặc trong engine, các ca dưới đây sẽ đỏ.
// ═════════════════════════════════════════════════════════════════════════════

/** Dựng nhanh một nhóm định mức rồi lấy tổng đã tính ra. */
function totalFor(thun: number, somi: number, issued: Record<string, number> = {}): number {
  const lines = [line(THUN, thun)];
  if (somi > 0) lines.push(line(SOMI, somi));
  return computeEntitlement(input({ policy: policy({ lines }), issued })).totals.entitled;
}

// BẢNG-A — onboard trước 01/07/2025 (chính sách cũ)
assert.equal(totalFor(1, 1), 2, "BẢNG-A · BO/VP Nam Thử việc = 2");
assert.equal(totalFor(1, 0), 1, "BẢNG-A · BO/VP Nữ Thử việc = 1");
assert.equal(totalFor(2, 3), 5, "BẢNG-A · BO/VP Nam Chính thức = 5");
assert.equal(totalFor(1, 0), 1, "BẢNG-A · BO/VP Nữ Chính thức = 1");
assert.equal(totalFor(1, 2), 3, "BẢNG-A · SITE/CTD Nam Thử việc = 3");
assert.equal(totalFor(3, 3), 6, "BẢNG-A · SITE/CTD Nam Chính thức = 6");
assert.equal(totalFor(2, 0), 2, "BẢNG-A · SITE/CTD Nữ Chính thức = 2");
assert.equal(totalFor(2, 2), 4, "BẢNG-A · Mắt Bão Nam Chính thức = 4 (khớp CV 2472)");
assert.equal(totalFor(2, 0), 2, "BẢNG-A · Mắt Bão Nữ Chính thức = 2 (khớp CV 2472)");

// BẢNG-B — onboard sau 01/07/2025 (chính sách mới, khớp HR-RE.1400 rev 01)
assert.equal(totalFor(1, 0), 1, "BẢNG-B · BO/VP Nam Thử việc = 1");
assert.equal(totalFor(1, 1), 2, "BẢNG-B · BO/VP Nam Chính thức = 2 (VB-3: 1 thun + 1 sơ mi)");
assert.equal(totalFor(1, 0), 1, "BẢNG-B · BO/VP Nữ Chính thức = 1 (VB-3: 1 áo thun)");
assert.equal(totalFor(2, 1), 3, "BẢNG-B · SITE/CTD Nam Thử việc = 3 (VB-3: tối đa 3 áo khi thử việc)");
assert.equal(totalFor(2, 3), 5, "BẢNG-B · SITE/CTD Nam Chính thức = 5 (VB-3: 2 thun + 3 sơ mi)");
assert.equal(totalFor(2, 0), 2, "BẢNG-B · SITE/CTD Nữ Chính thức = 2 (VB-3: 2 áo thun)");

// 🔴 Ca nghiệp vụ trọn vẹn theo chính sách mới, khối công trường, Nam:
// thử việc nhận 2 thun + 1 sơ mi → pass → định mức cả năm 2 thun + 3 sơ mi.
{
  const afterPass = computeEntitlement(input({
    profile: profile({ employmentGroup: "CHINH_THUC" }),
    policy: policy({ employmentGroup: "CHINH_THUC", lines: [line(THUN, 2), line(SOMI, 3)] }),
    issued: { [THUN.itemId]: 2, [SOMI.itemId]: 1 },
  }));
  assert.equal(remainingOf(afterPass, THUN.itemId), 0);
  assert.equal(remainingOf(afterPass, SOMI.itemId), 2);
  assert.equal(afterPass.fulfillment?.status, "CAN_BO_SUNG");
  assert.deepEqual(afterPass.fulfillment?.shortItems, ["Áo sơ mi"]);
  assert.equal(afterPass.fulfillment?.shortBy, 2, "còn thiếu đúng 2 áo sơ mi");
}

// ═════════════════════════════════════════════════════════════════════════════
// CHÍNH SÁCH CŨ — trần tổng + bậc thâm niên (Thông báo 2430/2024)
//
// VB-1 viết định mức CBNV Nam chính thức dạng TỔNG kèm trần phụ, và chia hai bậc
// thâm niên. Đây là nơi chế độ TOTAL_CAP được dùng thật, không phải chỉ để dự phòng.
// ═════════════════════════════════════════════════════════════════════════════

/** Nhóm chính sách cũ cho CBNV Nam chính thức. */
function legacyMale(maxTotal: number, somiCap: number, tier: "LT_2Y" | "GTE_2Y"): ResolvedPolicy {
  return policy({
    policyCode: "UNIFORM_LEGACY",
    policyName: "Chính sách đồng phục cũ",
    employmentGroup: "CHINH_THUC",
    seniorityTier: tier,
    mode: "TOTAL_CAP",
    maxTotal,
    lines: [line(THUN, 0, null), line(SOMI, 0, somiCap)],
  });
}

// VP Nam, thâm niên < 2 năm: "05 áo (tối đa 03 áo sơ mi)".
{
  const r = computeEntitlement(input({
    profile: profile({ khoi: "VP", employmentGroup: "CHINH_THUC", seniorityYears: 1 }),
    policy: legacyMale(5, 3, "LT_2Y"),
  }));
  assert.equal(r.totals.maxTotal, 5, "VB-1 VP Nam <2 năm: trần tổng 5 áo");
  assert.equal(r.totals.remaining, 5);
  assert.equal(remainingOf(r, SOMI.itemId), 3, "sơ mi bị trần phụ chặn ở 3");
  assert.equal(remainingOf(r, THUN.itemId), 5, "thun không có trần phụ ⇒ tới trần tổng");

  // 5 thun / 0 sơ mi — VB-1 cho phép ("đăng ký theo nhu cầu"), BẢNG-A thì không.
  assert.deepEqual(checkAgainstEntitlement(r, { [THUN.itemId]: 5 }), []);
  // 4 sơ mi vượt trần phụ 3.
  assert.equal(checkAgainstEntitlement(r, { [SOMI.itemId]: 4 }).length, 1);
  // 3 thun + 3 sơ mi = 6 vượt trần tổng 5.
  assert.equal(
    checkAgainstEntitlement(r, { [THUN.itemId]: 3, [SOMI.itemId]: 3 }).some((v) => v.itemId === "__TOTAL__"),
    true,
  );
}

// Công trường Nam, thâm niên < 2 năm: "06 áo (tối đa 04 áo sơ mi)".
{
  const r = computeEntitlement(input({
    profile: profile({ employmentGroup: "CHINH_THUC", seniorityYears: 0 }),
    policy: legacyMale(6, 4, "LT_2Y"),
  }));
  assert.equal(r.totals.maxTotal, 6);
  assert.equal(remainingOf(r, SOMI.itemId), 4);
  assert.deepEqual(checkAgainstEntitlement(r, { [THUN.itemId]: 2, [SOMI.itemId]: 4 }), [], "2 thun + 4 sơ mi = 6, hợp lệ");
  assert.equal(checkAgainstEntitlement(r, { [SOMI.itemId]: 5 }).length > 0, true, "5 sơ mi vượt trần phụ 4");
}

// 🔴 Thâm niên >= 2 năm: "không quá 03 áo (tối đa 02 áo sơ mi)".
// Nếu bỏ chiều thâm niên, người này bị tính 5–6 áo thay vì 3 — sai gần gấp đôi.
{
  const r = computeEntitlement(input({
    profile: profile({ employmentGroup: "CHINH_THUC", seniorityYears: 7 }),
    policy: legacyMale(3, 2, "GTE_2Y"),
  }));
  assert.equal(r.totals.maxTotal, 3, "thâm niên >=2 năm chỉ còn 3 áo");
  assert.equal(remainingOf(r, SOMI.itemId), 2);
  assert.equal(r.explain.seniorityTier, "GTE_2Y", "phải giải thích được đang áp bậc nào");
  assert.deepEqual(checkAgainstEntitlement(r, { [THUN.itemId]: 1, [SOMI.itemId]: 2 }), []);
  assert.equal(
    checkAgainstEntitlement(r, { [THUN.itemId]: 2, [SOMI.itemId]: 2 }).some((v) => v.itemId === "__TOTAL__"),
    true,
    "4 áo vượt trần 3",
  );
}

// Đã nhận gần hết ngân sách thì trần phụ của món cũng bị kéo xuống theo.
{
  const r = computeEntitlement(input({
    profile: profile({ employmentGroup: "CHINH_THUC", seniorityYears: 5 }),
    policy: legacyMale(3, 2, "GTE_2Y"),
    issued: { [THUN.itemId]: 2 },
  }));
  assert.equal(r.totals.remaining, 1, "còn 1 trong ngân sách 3");
  assert.equal(remainingOf(r, SOMI.itemId), 1, "sơ mi bị ngân sách tổng kéo xuống 1 dù trần phụ là 2");
  assert.equal(r.fulfillment?.status, "CAN_BO_SUNG");
}

// Chính sách MỚI không phân bậc thâm niên — dù thâm niên bao nhiêu vẫn cùng định mức.
{
  const newPolicy = policy({ employmentGroup: "CHINH_THUC", lines: [line(THUN, 2), line(SOMI, 3)] });
  const junior = computeEntitlement(input({
    profile: profile({ employmentGroup: "CHINH_THUC", seniorityYears: 0 }),
    policy: newPolicy,
  }));
  const senior = computeEntitlement(input({
    profile: profile({ employmentGroup: "CHINH_THUC", seniorityYears: 12 }),
    policy: newPolicy,
  }));
  assert.equal(junior.totals.entitled, 5);
  assert.equal(senior.totals.entitled, 5, "HR-RE.1400 đã bỏ bậc thâm niên");
  assert.equal(senior.explain.seniorityTier, "*");
}

// Áo tính theo TỔNG giống file HC (09/10/2026) — chỉ áp cho món mã THUN_* / SOMI_*.
{
  const T = { itemId: "t", itemCode: "THUN_NAM", itemName: "Thun nam" };
  const S = { itemId: "s", itemCode: "SOMI_NAM", itemName: "Sơ mi nam" };
  const so = { itemId: "st", itemCode: "SOTAY", itemName: "Sổ tay" };
  const pol = policy({ employmentGroup: "CHINH_THUC", lines: [line(T, 2), line(S, 3), line(so, 1)] });
  // Nguyễn Văn Phong: 1 thun + 4 sơ mi = 5 ⇒ đủ áo, không cấp dư; sổ tay vẫn tính riêng.
  const phong = computeEntitlement(input({ policy: pol, issued: { t: 1, s: 4, st: 1 } }));
  assert.equal(remainingOf(phong, "t"), 0, "đủ tổng 5 áo ⇒ không còn thun");
  assert.equal(remainingOf(phong, "s"), 0);
  assert.equal(phong.perItem.find((r) => r.itemId === "s")!.fulfillment, "DU", "sơ mi nhận quá phần chia nhưng không vượt tổng ⇒ ĐỦ, không phải cấp dư");
  assert.equal(phong.totals.isOverIssued, false);
  assert.equal(phong.fulfillment?.status, "DU", "tóm tắt cả người cũng phải ĐỦ, không báo cấp dư");
  assert.deepEqual(phong.fulfillment?.overItems, []);
  // 3 thun + 0 sơ mi: thun đủ, sơ mi chưa nhận ⇒ thiếu 2 áo (tổng), không phải 3, không cấp dư.
  const lech = computeEntitlement(input({ policy: pol, issued: { t: 3, st: 1 } }));
  assert.equal(lech.fulfillment?.status, "CAN_BO_SUNG");
  assert.equal(lech.fulfillment?.shortBy, 2);
  assert.deepEqual(lech.fulfillment?.overItems, []);
  // Nguyễn Công Tâm: mới nhận 3 sơ mi ⇒ còn 2 áo, chia cho thun; sổ tay còn 1.
  const tam = computeEntitlement(input({ policy: pol, issued: { s: 3 } }));
  assert.equal(remainingOf(tam, "t"), 2);
  assert.equal(remainingOf(tam, "s"), 0);
  assert.equal(remainingOf(tam, "st"), 1);
  // Vượt tổng (6 áo / định mức 5) ⇒ món nhận quá phần chia là cấp dư.
  const over = computeEntitlement(input({ policy: pol, issued: { t: 1, s: 5 } }));
  assert.equal(over.perItem.find((r) => r.itemId === "s")!.fulfillment, "CAP_DU");
  assert.equal(over.fulfillment?.status, "CAP_DU");
  assert.equal(over.fulfillment?.overBy, 2);
  assert.equal(remainingOf(over, "t"), 0);
  // Đang chờ cấp cũng trừ vào tổng.
  const pend = computeEntitlement(input({ policy: pol, issued: { s: 2 }, pending: { s: 2 } }));
  assert.equal(remainingOf(pend, "t") + remainingOf(pend, "s"), 1);
}

console.log("✅ uniform-entitlement.selfcheck: tất cả kiểm tra đều đạt");
