/**
 * TRA CHÍNH SÁCH ĐỊNH MỨC.
 *
 * Đây là NƠI DUY NHẤT quyết định "nhân viên này, năm tài chính này, áp bảng định
 * mức nào". Mọi câu hỏi nghiệp vụ chưa chốt về việc chọn chính sách đều tập trung
 * ở file này — khi HC trả lời, chỉ sửa một chỗ.
 *
 * BR-11  Nhiều chính sách theo thời gian, mỗi bản có effective_from / effective_to
 * BR-12  ❌ Cấm hardcode định mức. Thêm chính sách mới = nhập dữ liệu, không deploy
 * BR-13  Định mức reset mỗi đầu năm tài chính, KHÔNG cộng dồn
 */
import { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma";
import {
  policyResolutionStrategy,
  SENIORITY_THRESHOLD_YEARS,
  type PolicyResolutionStrategy,
  type PolicyStatus,
  type SeniorityTier,
} from "../lib/uniform-constants";
import { fiscalYearOf, fiscalYearRange } from "../lib/uniform-fiscal-year";
import type { ResolvedPolicy, UniformEmployeeProfile } from "./uniform-entitlement.service";

export interface ResolvePolicyOptions {
  /** Cho phép trả về chính sách chưa được HC ký duyệt (màn hình xem trước). */
  includeDraft?: boolean;
  /** Ghi đè chiến lược chọn chính sách — dùng cho màn hình so sánh hai cách hiểu. */
  strategy?: PolicyResolutionStrategy;
}

const POLICY_INCLUDE = {
  groups: {
    include: {
      lines: {
        include: { item: { select: { id: true, code: true, name: true } } },
        // Thứ tự món theo danh mục (Thun → Sơ mi → Sổ tay → VPP) — mọi bảng định mức hiện cùng một thứ tự (02/11/2026).
        orderBy: { item: { sortOrder: "asc" } },
      },
    },
  },
} satisfies Prisma.UniformPolicyInclude;

type PolicyWithGroups = Prisma.UniformPolicyGetPayload<{ include: typeof POLICY_INCLUDE }>;

/**
 * Chọn BẢN chính sách áp dụng.
 *
 * ✅ OQ-31 GIẢI QUYẾT — HC 21/09/2026: "Trước 1/7/25 chính sách cũ, sau 1/7/25 theo
 *    chính sách mới; [thường niên] luôn theo chính sách mới."
 *
 *    Mốc đổi chính sách 01/07/2025 trùng đúng ranh giới năm tài chính, nên
 *    BY_FISCAL_YEAR cho đúng kết quả HC mô tả mà không cần thêm chiều "ngày onboard":
 *      FY2025 → chính sách cũ · FY2026 trở đi → chính sách mới.
 *
 *    BY_HIRE_DATE giữ lại phòng khi HC đổi sang "áp vĩnh viễn theo ngày onboard";
 *    đổi bằng biến môi trường UNIFORM_POLICY_STRATEGY, không sửa code.
 *
 * ✅ 01/10/2026 — mặc định HIRE_DATE_TRANSITION: file HC cho thấy FY2026 là năm
 *    chuyển tiếp, người vào làm trước 01/07/2025 vẫn theo bảng CŨ trong FY2026.
 *    Chi tiết ở POLICY_RESOLUTION_STRATEGY (lib/uniform-constants.ts).
 */
export function pickPolicy<P extends Pick<PolicyWithGroups, "id" | "effectiveFrom" | "effectiveTo">>(
  policies: P[],
  profile: UniformEmployeeProfile,
  fiscalYear: number,
  strategy: PolicyResolutionStrategy,
): P | null {
  if (policies.length === 0) return null;

  if (strategy === "HIRE_DATE_TRANSITION") {
    const byFy = pickPolicy(policies, profile, fiscalYear, "BY_FISCAL_YEAR");
    const anchor = profile.hireDate;
    // Không biết ngày vào làm ⇒ theo năm tài chính (như trước 01/10/2026), không đoán là người cũ.
    if (!anchor || !byFy) return byFy;
    const atHire = pickPolicy(policies, profile, fiscalYear, "BY_HIRE_DATE");
    // Chính sách lúc onboard đã hết hiệu lực ngay trước FY này ⇒ đây là năm chuyển tiếp, giữ bản cũ.
    if (atHire && atHire.id !== byFy.id && atHire.effectiveTo && fiscalYearOf(atHire.effectiveTo) + 1 === fiscalYear) {
      return atHire;
    }
    return byFy;
  }

  if (strategy === "BY_HIRE_DATE") {
    // Chính sách có hiệu lực tại NGÀY ONBOARD, áp vĩnh viễn cho người đó.
    const anchor = profile.hireDate;
    if (!anchor) return null; // không biết ngày vào làm ⇒ không đoán
    const matches = policies.filter(
      (p) => p.effectiveFrom <= anchor && (!p.effectiveTo || p.effectiveTo >= anchor),
    );
    return latestByEffectiveFrom(matches);
  }

  // BY_FISCAL_YEAR: chính sách nào còn hiệu lực trong khoảng của FY thì áp.
  const { from, to } = fiscalYearRange(fiscalYear);
  const matches = policies.filter(
    (p) => p.effectiveFrom <= to && (!p.effectiveTo || p.effectiveTo >= from),
  );
  return latestByEffectiveFrom(matches);
}

/** Nhiều bản cùng khớp ⇒ lấy bản mới nhất. Không im lặng lấy bản đầu tiên. */
function latestByEffectiveFrom<P extends Pick<PolicyWithGroups, "effectiveFrom">>(policies: P[]): P | null {
  if (policies.length === 0) return null;
  return policies.reduce((best, cur) =>
    cur.effectiveFrom.getTime() > best.effectiveFrom.getTime() ? cur : best,
  );
}

/** Bậc thâm niên của một người tại thời điểm tính. null = không biết ngày vào làm. */
export function seniorityTierOf(seniorityYears: number | null): SeniorityTier | null {
  if (seniorityYears === null) return null;
  return seniorityYears >= SENIORITY_THRESHOLD_YEARS ? "GTE_2Y" : "LT_2Y";
}

/**
 * Chọn NHÓM trong bản chính sách theo: 3 chiều chính + pháp nhân + bậc thâm niên.
 *
 * Quy tắc ưu tiên: dòng khai ĐÍCH DANH thắng dòng dùng chung "*". Nhờ vậy thêm một
 * bảng riêng cho Unicons, hoặc một bậc thâm niên mới, chỉ là nhập dữ liệu —
 * không sửa code (BR-12).
 *
 * Không biết thâm niên (thiếu ngày vào làm) mà chính sách lại phân bậc ⇒ trả null
 * để engine chặn kèm thông báo rõ. KHÔNG đoán bậc: đoán sai bậc là sai định mức
 * gấp đôi (5–6 áo so với 3 áo theo Thông báo 2430/2024).
 */
function pickGroup(policy: PolicyWithGroups, profile: UniformEmployeeProfile) {
  const tier = seniorityTierOf(profile.seniorityYears);

  const candidates = policy.groups.filter(
    (g) =>
      g.khoi === profile.khoi &&
      g.gender === profile.gender &&
      g.employmentGroup === profile.employmentGroup &&
      (g.legalEntity === "*" || g.legalEntity === profile.legalEntity) &&
      (g.seniorityTier === "*" || g.seniorityTier === tier),
  );
  if (candidates.length === 0) return null;

  // Điểm càng cao càng cụ thể: khai đích danh hơn dùng chung.
  const score = (g: PolicyWithGroups["groups"][number]) =>
    (g.legalEntity === "*" ? 0 : 2) + (g.seniorityTier === "*" ? 0 : 1);
  return candidates.reduce((best, cur) => (score(cur) > score(best) ? cur : best));
}

/**
 * Tra định mức cho một nhân viên trong một năm tài chính.
 * Trả null khi không có dòng nào khớp — engine sẽ chặn với thông báo rõ ràng,
 * KHÔNG được coi là "định mức bằng 0".
 */
export async function resolvePolicy(
  profile: UniformEmployeeProfile,
  fiscalYear: number,
  opts: ResolvePolicyOptions = {},
): Promise<ResolvedPolicy | null> {
  if (!profile.khoi || !profile.gender || !profile.employmentGroup) return null;

  const allowedStatuses: PolicyStatus[] = opts.includeDraft ? ["ACTIVE", "DRAFT"] : ["ACTIVE"];
  const policies = await prisma.uniformPolicy.findMany({
    where: { status: { in: allowedStatuses } },
    include: POLICY_INCLUDE,
  });

  const strategy = opts.strategy ?? policyResolutionStrategy();
  return resolveFromLoaded(policies, profile, fiscalYear, strategy);
}

/** Phần khớp thuần trên dữ liệu đã nạp — dùng chung cho bản lẻ và bản hàng loạt. */
function resolveFromLoaded(
  policies: PolicyWithGroups[],
  profile: UniformEmployeeProfile,
  fiscalYear: number,
  strategy: ReturnType<typeof policyResolutionStrategy>,
): ResolvedPolicy | null {
  if (!profile.khoi || !profile.gender || !profile.employmentGroup) return null;

  const policy = pickPolicy(policies, profile, fiscalYear, strategy);
  if (!policy) return null;

  const group = pickGroup(policy, profile);
  if (!group) return null;

  return {
    policyId: policy.id,
    policyCode: policy.code,
    policyName: policy.name,
    policyStatus: policy.status as PolicyStatus,
    groupId: group.id,
    khoi: profile.khoi,
    gender: profile.gender,
    employmentGroup: profile.employmentGroup,
    legalEntity: group.legalEntity as ResolvedPolicy["legalEntity"],
    seniorityTier: group.seniorityTier as SeniorityTier,
    mode: group.mode as ResolvedPolicy["mode"],
    maxTotal: group.maxTotal,
    lines: group.lines.map((l) => ({
      itemId: l.itemId,
      itemCode: l.item.code,
      itemName: l.item.name,
      quantity: l.quantity,
      maxPerItem: l.maxPerItem,
    })),
  };
}

/**
 * Tra định mức cho NHIỀU nhân viên cùng lúc.
 *
 * `resolvePolicy` nạp lại toàn bộ bảng chính sách ở mỗi lần gọi. Quét vài trăm
 * người vừa hết thử việc mà gọi từng lần thì thành vài trăm truy vấn giống hệt
 * nhau. Hàm này nạp MỘT lần rồi khớp trong bộ nhớ — phần chọn nhóm vẫn dùng đúng
 * `pickPolicy`/`pickGroup` như bản lẻ, không có nhánh logic thứ hai để lệch nhau.
 */
export async function resolvePolicyBulk(
  profiles: UniformEmployeeProfile[],
  fiscalYear: number,
  opts: ResolvePolicyOptions = {},
): Promise<Map<string, ResolvedPolicy | null>> {
  const out = new Map<string, ResolvedPolicy | null>();
  if (profiles.length === 0) return out;

  const allowedStatuses: PolicyStatus[] = opts.includeDraft ? ["ACTIVE", "DRAFT"] : ["ACTIVE"];
  const policies = await prisma.uniformPolicy.findMany({
    where: { status: { in: allowedStatuses } },
    include: POLICY_INCLUDE,
  });
  const strategy = opts.strategy ?? policyResolutionStrategy();

  for (const profile of profiles) {
    out.set(profile.employeeKey, resolveFromLoaded(policies, profile, fiscalYear, strategy));
  }
  return out;
}

// ─── CRUD chính sách (màn hình U-09) ─────────────────────────────────────────

export async function listPolicies() {
  return prisma.uniformPolicy.findMany({
    include: {
      groups: {
        include: { lines: { include: { item: { select: { id: true, code: true, name: true } } }, orderBy: { item: { sortOrder: "asc" } } } },
        orderBy: [{ khoi: "asc" }, { gender: "asc" }, { employmentGroup: "asc" }],
      },
    },
    orderBy: { effectiveFrom: "desc" },
  });
}

export async function getPolicy(id: string) {
  return prisma.uniformPolicy.findUnique({ where: { id }, include: POLICY_INCLUDE });
}

/**
 * Kích hoạt một chính sách sau khi HC đã ký xác nhận.
 *
 * 05-policy-data.md ghi rõ "Bản 0.1 — chưa được HC xác nhận. Không dùng làm căn cứ
 * lập trình" và "Không seed vào hệ thống trước khi có xác nhận". Seed vì vậy luôn
 * tạo DRAFT; bước này là cửa duy nhất đưa một bảng định mức vào sử dụng thật.
 */
export async function activatePolicy(id: string, actorId: string) {
  return prisma.uniformPolicy.update({
    where: { id },
    data: { status: "ACTIVE", confirmedById: actorId, confirmedAt: new Date() },
  });
}

export async function archivePolicy(id: string) {
  return prisma.uniformPolicy.update({ where: { id }, data: { status: "ARCHIVED" } });
}
