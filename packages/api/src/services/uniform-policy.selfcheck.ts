/**
 * Chọn bản chính sách theo chiến lược (OQ-31). Chạy: pnpm --filter @ctd/api check:uniform
 */
import assert from "node:assert/strict";
import { pickPolicy } from "./uniform-policy.service";
import type { UniformEmployeeProfile } from "./uniform-entitlement.service";

const LEGACY = { id: "legacy", effectiveFrom: new Date("2020-12-18T00:00:00Z"), effectiveTo: new Date("2025-06-30T23:59:59.999Z") };
const NEW = { id: "new", effectiveFrom: new Date("2025-07-01T00:00:00Z"), effectiveTo: null };
const policies = [LEGACY, NEW];
const who = (hireDate: string | null) => ({ hireDate: hireDate ? new Date(hireDate) : null }) as UniformEmployeeProfile;
const pick = (hire: string | null, fy: number) => pickPolicy(policies, who(hire), fy, "HIRE_DATE_TRANSITION")?.id;

// Vào làm trước 01/07/2025: FY2026 là năm chuyển tiếp ⇒ chính sách cũ (khớp file HC UNC).
assert.equal(pick("2025-03-24", 2026), "legacy");
assert.equal(pick("2024-01-10", 2026), "legacy");
assert.equal(pick("2025-06-30", 2026), "legacy", "ngày cuối của chính sách cũ vẫn là người cũ");
// Từ FY2027 cấp thường niên luôn theo chính sách mới (HC 21/09/2026).
assert.equal(pick("2025-03-24", 2027), "new");
assert.equal(pick("2024-01-10", 2028), "new");
// Vào làm từ 01/07/2025 ⇒ chính sách mới.
assert.equal(pick("2025-07-01", 2026), "new");
assert.equal(pick("2026-02-01", 2026), "new");
// FY2025 vẫn là chính sách cũ như trước.
assert.equal(pick("2024-01-10", 2025), "legacy");
// Không biết ngày vào làm ⇒ theo năm tài chính, không đoán.
assert.equal(pick(null, 2026), "new");
assert.equal(pick(null, 2025), "legacy");

// Hai chiến lược cũ giữ nguyên hành vi.
assert.equal(pickPolicy(policies, who("2025-03-24"), 2026, "BY_FISCAL_YEAR")?.id, "new");
assert.equal(pickPolicy(policies, who("2025-03-24"), 2027, "BY_HIRE_DATE")?.id, "legacy");
assert.equal(pickPolicy(policies, who(null), 2026, "BY_HIRE_DATE"), null);

console.log("✅ uniform-policy.selfcheck: tất cả kiểm tra đều đạt");
