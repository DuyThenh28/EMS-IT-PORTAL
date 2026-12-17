/**
 * ENGINE ĐỊNH MỨC ĐỒNG PHỤC — lõi nghiệp vụ của module.
 *
 * Quy tắc: BR-20 → BR-26 (docs/uniform/00-uniform-business-spec.md §4.2)
 * Bộ kiểm thử: uniform-entitlement.selfcheck.ts (business spec Mục 10, TC-01 → TC-16)
 *
 * ┌─────────────────────────────────────────────────────────────────────────┐
 * │ MÔ HÌNH: BÙ CHO ĐỦ (top-up) — KHÔNG phải cộng dồn.                      │
 * │                                                                          │
 * │ Định mức cả năm là MỘT CON SỐ TRA BẢNG, không phải tổng nhiều lần cấp.   │
 * │ Khi pass thử việc, định mức mới THAY THẾ định mức cũ; phần đã nhận ở     │
 * │ giai đoạn thử việc được TRỪ vào định mức mới (BR-22).                    │
 * │                                                                          │
 * │ Ví dụ chuẩn HC đã xác nhận 21/09/2026 — CTD Nam, chính sách mới:         │
 * │   thử việc nhận 2 thun + 1 sơ mi → pass → định mức cả năm 2 thun + 3 sơ  │
 * │   mi → CÒN ĐƯỢC NHẬN: thun 0, sơ mi 2. Tổng cả năm 5 áo.                 │
 * │   ❌ KHÔNG phải nhận thêm 2 thun + 3 sơ mi (tổng 8 áo).                  │
 * └─────────────────────────────────────────────────────────────────────────┘
 *
 * ⚠️ File này là HÀM THUẦN — không import prisma, không chạm DB, không đọc giờ hệ
 *    thống. Mọi dữ liệu do lớp gọi nạp sẵn và truyền vào. Nhờ vậy selfcheck chạy
 *    được trong vài giây mà không cần database.
 */
import { FULFILLMENT_STATUS, isShirtItem, type FulfillmentStatus } from "../lib/uniform-constants";
import type {
  EmploymentGroup,
  Gender,
  Khoi,
  LegalEntity,
  PolicyMode,
  PolicyStatus,
  Region,
  SeniorityTier,
} from "../lib/uniform-constants";

// ─── Kiểu dữ liệu vào ────────────────────────────────────────────────────────

/**
 * Hồ sơ nhân viên đã quy đổi về đúng 3 chiều tra bảng định mức.
 * Nguồn thật sự (Power Automate / nhập tay / Workday sau này) bị giấu sau
 * services/uniform-employee.service.ts — engine không biết và không cần biết.
 */
export interface UniformEmployeeProfile {
  employeeKey: string;
  code: string | null;
  fullName: string;
  email: string | null;
  khoi: Khoi | null;
  gender: Gender | null;
  employmentGroup: EmploymentGroup | null;
  legalEntity: Exclude<LegalEntity, "*"> | null;
  hireDate: Date | null;
  officialDate: Date | null;
  /** Số năm thâm niên tính từ ngày vào làm. null = không biết ngày vào làm. */
  seniorityYears: number | null;
  /** Hồ sơ tuyển bị huỷ trên Workday — nhãn "Huỷ tuyển" thay "Đã nghỉ việc" (16/11/2026). */
  hireRescinded?: boolean;
  isActive: boolean;
  /** Phòng ban / công trường — text tự do từ Power Automate (OrgStructureName). */
  department: string | null;
  /**
   * Miền (Bắc/Trung/Nam). HC 22/09/2026: "miền dựa vào BU" — suy từ
   * `AssetOrg.businessUnit` qua lib/uniform-region.ts.
   * null = chưa khai bảng BU→Miền cho đơn vị này. KHÔNG chặn gì: miền chỉ để
   * xem và lọc, không tham gia công thức tính định mức.
   */
  region: Region | null;
  /** Tỉnh/thành nơi làm việc trên Workday (12/10/2026) — hiện kèm Miền. */
  workProvince?: string | null;
  /**
   * Các MSNV cũ đã biết của người này (BR-80). Thư ký thường cầm mã cũ trong
   * tay nên màn hình phải hiện cả hai. Rỗng = chưa có bản ghi ánh xạ nào.
   */
  aliasCodes: string[];
  source: "PA" | "MANUAL";
  /** Loại nhân viên Workday (Regular / Intern / CTD Partner…). Intern ⇒ không được cấp (08/10/2026). */
  workerType?: string | null;
  /** Chức danh trên Workday (Business Title) — chỉ để hiện cạnh tên (30/10/2026). */
  jobTitle?: string | null;
  /**
   * Nhóm HĐ lấy từ đâu: WORKDAY (có ngày hết thử việc) · HC_FILE (Workday trống ngày ⇒ theo dòng đã cấp
   * trong file Excel HC, Thy 09/10/2026) · DEFAULT (trống cả hai ⇒ OQ-33, mặc định thử việc).
   */
  employmentGroupSource?: "WORKDAY" | "HC_FILE" | "DEFAULT" | "TRANSFER";
  /** Ngày chuyển công ty CTD ↔ UNC (TRANSFER) — kỳ định mức tính từ ngày này, đồ ở công ty cũ không trừ (02/11/2026). */
  transferredAt?: Date | null;
  /** Công ty trước khi chuyển (CTD / UNC) và ngày vào làm lần đầu (Original_Hire_Date) — chỉ người chuyển công ty. */
  transferredFrom?: "CTD" | "UNC" | null;
  firstHireDate?: Date | null;
  /** Tên các trường thiếu, để UI nói rõ vì sao không tính được (thay vì im lặng trả 0). */
  missingFields: string[];
}

export interface ResolvedPolicyLine {
  itemId: string;
  itemCode: string;
  itemName: string;
  /** Định mức cả năm, dùng khi mode = FIXED_PER_ITEM. */
  quantity: number;
  /** Trần phụ theo món, dùng khi mode = TOTAL_CAP. null = không có trần riêng. */
  maxPerItem: number | null;
}

export interface ResolvedPolicy {
  policyId: string;
  policyCode: string;
  policyName: string;
  policyStatus: PolicyStatus;
  groupId: string;
  khoi: Khoi;
  gender: Gender;
  employmentGroup: EmploymentGroup;
  legalEntity: LegalEntity;
  seniorityTier: SeniorityTier;
  mode: PolicyMode;
  /** Trần tổng cả năm, chỉ dùng khi mode = TOTAL_CAP. */
  maxTotal: number | null;
  lines: ResolvedPolicyLine[];
}

export interface EntitlementInput {
  profile: UniformEmployeeProfile;
  fiscalYear: number;
  /** null = không tra được dòng chính sách nào khớp. */
  policy: ResolvedPolicy | null;
  /** Đã cấp thực tế trong FY, theo itemId (BR-23 `da_cap`). */
  issued: Readonly<Record<string, number>>;
  /** Đang chờ cấp trong FY, theo itemId (BR-23 `dang_cho`). */
  pending: Readonly<Record<string, number>>;
  /** Điều chỉnh ngoại lệ có người duyệt, theo itemId (BR-23 `dieu_chinh`). */
  adjustments: Readonly<Record<string, number>>;
  /**
   * Cho phép tính thử trên chính sách chưa được HC ký duyệt (status DRAFT).
   * Chỉ dùng cho màn hình xem trước của admin. Luồng cấp phát thật LUÔN để false.
   */
  allowDraftPolicy?: boolean;
}

// ─── Kiểu dữ liệu ra ─────────────────────────────────────────────────────────

export type EntitlementBlockReason =
  | "MISSING_GENDER"
  | "MISSING_KHOI"
  | "MISSING_EMPLOYMENT_GROUP"
  | "EMPLOYEE_INACTIVE"
  | "NO_POLICY"
  | "POLICY_NOT_ACTIVE"
  | "NOT_ELIGIBLE_INTERN";

export interface EntitlementBlock {
  reason: EntitlementBlockReason;
  /** Câu tiếng Việt hiển thị thẳng cho người dùng. */
  message: string;
  /** Trường nào thiếu — để UI chỉ đúng chỗ cần bổ sung. */
  fields: string[];
}

export interface EntitlementItemRow {
  itemId: string;
  itemCode: string;
  itemName: string;
  /**
   * Định mức tra bảng cho món này. Ở chế độ TOTAL_CAP đây là CÁCH CHIA MẶC ĐỊNH của HC
   * (vd VP Nam cũ: 2 thun + 3 sơ mi = 5) — số HC ghi trong file Excel, cũng là số đề
   * xuất mặc định. Được đổi linh hoạt trong `cap`.
   */
  entitled: number;
  /** TOTAL_CAP: trần của món (trần phụ, không khai thì = trần tổng). FIXED_PER_ITEM: null. */
  cap: number | null;
  adjustment: number;
  issued: number;
  pending: number;
  /** BR-23: MAX(entitled + adjustment − issued − pending, 0). Không bao giờ âm. */
  remaining: number;
  /** BR-24: đã cấp vượt định mức. Không tự thu hồi, chỉ đánh cờ. */
  isOverIssued: boolean;
  /** Hiện trạng của riêng món này: chưa cấp / cần bổ sung / đủ / cấp dư. */
  fulfillment: FulfillmentStatus;
}

export interface EntitlementTotals {
  entitled: number;
  adjustment: number;
  issued: number;
  pending: number;
  remaining: number;
  /** Trần tổng của chế độ TOTAL_CAP; null ở chế độ FIXED_PER_ITEM. */
  maxTotal: number | null;
  isOverIssued: boolean;
}

/** Hiện trạng tổng hợp của một người trong một FY — thứ HC lọc hằng ngày. */
export interface FulfillmentSummary {
  status: FulfillmentStatus;
  /** Tổng số món còn thiếu, cộng qua các item. 0 khi đã đủ. */
  shortBy: number;
  /** Tổng số món cấp vượt định mức. 0 khi không ai vượt. */
  overBy: number;
  /** Tên các món còn thiếu — để hiện thẳng trên danh sách, khỏi phải mở chi tiết. */
  shortItems: string[];
  /** Tên các món bị cấp vượt. */
  overItems: string[];
}

/** BR-25: màn hình phải GIẢI THÍCH ĐƯỢC con số, không chỉ hiện con số. */
export interface EntitlementExplain {
  fiscalYear: number;
  policyId: string | null;
  policyCode: string | null;
  policyName: string | null;
  policyStatus: PolicyStatus | null;
  policyMode: PolicyMode | null;
  khoi: Khoi | null;
  gender: Gender | null;
  employmentGroup: EmploymentGroup | null;
  legalEntity: LegalEntity | null;
  seniorityTier: SeniorityTier | null;
  formula: string;
}

export interface EntitlementResult {
  employeeKey: string;
  /** Khác null ⇒ KHÔNG tính được định mức. perItem rỗng. Đây KHÁC "định mức bằng 0". */
  blocked: EntitlementBlock | null;
  perItem: EntitlementItemRow[];
  totals: EntitlementTotals;
  /** null khi bị chặn — không tính được thì cũng không kết luận được hiện trạng. */
  fulfillment: FulfillmentSummary | null;
  explain: EntitlementExplain;
}

// ─── Tiện ích ────────────────────────────────────────────────────────────────

function readQty(map: Readonly<Record<string, number>>, itemId: string): number {
  const raw = map[itemId];
  return Number.isFinite(raw) ? (raw as number) : 0;
}

function clampToZero(value: number): number {
  return value > 0 ? value : 0;
}

const EMPTY_TOTALS: EntitlementTotals = {
  entitled: 0,
  adjustment: 0,
  issued: 0,
  pending: 0,
  remaining: 0,
  maxTotal: null,
  isOverIssued: false,
};

function blockedResult(
  input: EntitlementInput,
  block: EntitlementBlock,
  formula: string,
): EntitlementResult {
  const { profile, fiscalYear, policy } = input;
  return {
    employeeKey: profile.employeeKey,
    blocked: block,
    perItem: [],
    totals: { ...EMPTY_TOTALS },
    // Khong tinh duoc dinh muc thi cung khong ket luan duoc hien trang.
    // Tra "DU" o day se khien HC tuong nguoi nay da nhan du — sai nghiem trong.
    fulfillment: null,
    explain: {
      fiscalYear,
      policyId: policy?.policyId ?? null,
      policyCode: policy?.policyCode ?? null,
      policyName: policy?.policyName ?? null,
      policyStatus: policy?.policyStatus ?? null,
      policyMode: policy?.mode ?? null,
      khoi: profile.khoi,
      gender: profile.gender,
      employmentGroup: profile.employmentGroup,
      legalEntity: policy?.legalEntity ?? null,
      seniorityTier: policy?.seniorityTier ?? null,
      formula,
    },
  };
}

/**
 * Hiện trạng của một món (HC gọi: đủ / cần bổ sung / cấp dư).
 *
 * `pending` KHÔNG tính vào đây: một dòng đang chờ cấp nghĩa là người ta CHƯA nhận,
 * nên vẫn phải coi là "cần bổ sung". Nếu tính pending là đã xong thì HC sẽ tưởng
 * đã lo xong cho người đó trong khi hàng chưa hề tới tay.
 */
/**
 * ÁO TÍNH THEO TỔNG giống file Excel HC (Thy 09/10/2026): thun + sơ mi gộp một "ngân sách áo" = tổng định
 * mức các món áo. Nhận lệch cách chia (1 thun + 4 sơ mi khi định mức 2 + 3) mà đủ tổng ⇒ ĐỦ, không còn gì
 * để cấp, không phải cấp dư. Phần còn thiếu chia lại cho món đang thiếu so với cách chia (thun trước) để
 * thư ký biết cấp món gì. Vượt tổng ⇒ món nhận quá phần chia là CẤP DƯ. Sửa trực tiếp `rows`.
 */
function poolShirts(rows: EntitlementItemRow[]): void {
  const shirts = rows.filter((r) => isShirtItem(r.itemCode));
  if (shirts.length < 2) return;
  const budget = shirts.reduce((n, r) => n + r.entitled + r.adjustment, 0);
  const used = shirts.reduce((n, r) => n + r.issued + r.pending, 0);
  const issued = shirts.reduce((n, r) => n + r.issued, 0);
  let left = clampToZero(budget - used);
  for (const r of shirts) {
    const own = clampToZero(r.entitled + r.adjustment - r.issued - r.pending);
    r.remaining = Math.min(own, left);
    left -= r.remaining;
    const overPool = issued > budget;
    r.isOverIssued = overPool && r.issued > r.entitled + r.adjustment;
    if (r.isOverIssued) r.fulfillment = FULFILLMENT_STATUS.CAP_DU;
    else if (issued >= budget && budget > 0) r.fulfillment = FULFILLMENT_STATUS.DU;
    else r.fulfillment = itemFulfillment(r.entitled, r.adjustment, Math.min(r.issued, r.entitled + r.adjustment));
  }
}

function itemFulfillment(entitled: number, adjustment: number, issued: number): FulfillmentStatus {
  const effective = entitled + adjustment;
  if (issued > effective) return FULFILLMENT_STATUS.CAP_DU;
  if (effective <= 0) return FULFILLMENT_STATUS.DU; // không có định mức ⇒ không thiếu gì
  if (issued <= 0) return FULFILLMENT_STATUS.CHUA_CAP;
  if (issued < effective) return FULFILLMENT_STATUS.CAN_BO_SUNG;
  return FULFILLMENT_STATUS.DU;
}

/**
 * Gộp hiện trạng từng món thành hiện trạng của cả người trong một FY.
 *
 * Thứ tự ưu tiên chọn theo việc HC cần xử lý trước cái gì:
 *   CAP_DU       cấp vượt — bất thường, phải kiểm tra trước tiên
 *   CHUA_CAP     chưa nhận gì — nhóm cần làm ngay
 *   CAN_BO_SUNG  đã nhận một phần, còn thiếu
 *   DU           xong, không cần làm gì
 */
function summarizeFulfillment(rows: EntitlementItemRow[], capTotals: EntitlementTotals | null = null): FulfillmentSummary {
  const shortItems: string[] = [];
  const overItems: string[] = [];
  let shortBy = 0;
  let overBy = 0;
  let shirtGap = 0;

  for (const row of rows) {
    const effective = row.entitled + row.adjustment;
    if (capTotals) {
      // TOTAL_CAP: đọc hiện trạng đã tính theo trần (computeEntitlement).
      if (row.fulfillment === FULFILLMENT_STATUS.CAP_DU) {
        overBy += Math.max(row.issued - (row.cap ?? effective) - row.adjustment, 0);
        overItems.push(row.itemName);
      } else if (row.fulfillment === FULFILLMENT_STATUS.CAN_BO_SUNG || row.fulfillment === FULFILLMENT_STATUS.CHUA_CAP) {
        shortItems.push(row.itemName);
      }
    } else if (row.fulfillment === FULFILLMENT_STATUS.CAP_DU) {
      // Đọc hiện trạng từng món (áo đã gộp ở poolShirts), không so issued > entitled thô:
      // 1 thun + 4 sơ mi khi định mức 2 + 3 là ĐỦ, không phải cấp dư (12/10/2026).
      overBy += Math.max(row.issued - effective, 0);
      overItems.push(row.itemName);
    } else if (row.fulfillment === FULFILLMENT_STATUS.CAN_BO_SUNG || row.fulfillment === FULFILLMENT_STATUS.CHUA_CAP) {
      const gap = Math.max(effective - row.issued, 0);
      if (isShirtItem(row.itemCode)) shirtGap += gap;
      else shortBy += gap;
      shortItems.push(row.itemName);
    }
  }
  if (!capTotals && shirtGap > 0) {
    // Áo tính theo tổng: thiếu không quá phần ngân sách áo chưa nhận (3 thun + 0 sơ mi ⇒ thiếu 2, không phải 3).
    const shirts = rows.filter((r) => isShirtItem(r.itemCode));
    const poolGap = shirts.reduce((n, r) => n + r.entitled + r.adjustment - r.issued, 0);
    shortBy += Math.min(shirtGap, Math.max(poolGap, 0));
  }
  if (capTotals) {
    const totalEffective = capTotals.entitled + capTotals.adjustment;
    // Thiếu = phần ngân sách tổng chưa nhận (đang chờ cũng là chưa nhận); vượt trần tổng cộng vào cấp dư.
    shortBy = shortItems.length > 0 ? Math.max(totalEffective - capTotals.issued, 0) : 0;
    if (capTotals.issued > totalEffective) overBy = Math.max(overBy, capTotals.issued - totalEffective);
  }

  let status: FulfillmentStatus;
  if (overItems.length > 0) status = FULFILLMENT_STATUS.CAP_DU;
  else if (shortItems.length === 0) status = FULFILLMENT_STATUS.DU;
  else if (rows.every((r) => r.issued <= 0)) status = FULFILLMENT_STATUS.CHUA_CAP;
  else status = FULFILLMENT_STATUS.CAN_BO_SUNG;

  return { status, shortBy, overBy, shortItems, overItems };
}

// ─── Hàm chính ───────────────────────────────────────────────────────────────

/**
 * Tính định mức còn lại của một nhân viên trong một năm tài chính.
 *
 * 🔴 BR-23: tính THEO TỪNG MÓN, tuyệt đối không tính trên tổng số áo.
 *    Lấy tổng định mức 5 trừ tổng đã cấp 3 rồi báo "còn 2 áo" là SAI — người dùng
 *    không biết 2 áo đó là thun hay sơ mi, và có thể cấp sai loại.
 *    `totals` dưới đây chỉ để hiển thị tóm tắt; quyết định cấp phát LUÔN đọc perItem.
 */
/** Loại nhân viên Workday là thực tập sinh. */
export function isIntern(workerType: string | null | undefined): boolean {
  return (workerType ?? "").trim().toLowerCase() === "intern";
}

export function computeEntitlement(input: EntitlementInput): EntitlementResult {
  const { profile, fiscalYear, policy } = input;

  // ── Chặn trước: thiếu dữ liệu thì KHÔNG được trả định mức 0 ────────────────
  // "Không tính được" và "được cấp 0 cái" là hai chuyện hoàn toàn khác nhau về
  // nghiệp vụ. Trả 0 sẽ khiến thư ký tưởng nhân viên đã hết định mức (TC-13).

  if (!profile.isActive) {
    return blockedResult(input, {
      reason: "EMPLOYEE_INACTIVE",
      message: "Nhân viên đã nghỉ việc — không cấp phát đồng phục.",
      fields: ["isActive"],
    }, "—");
  }

  // Thực tập sinh không được cấp đồng phục (Thy 08/10/2026). Đặt trước kiểm tra nhóm hợp đồng: Intern
  // không có ngày hết thử việc nên trước đây bị mặc định thành "Thử việc" (OQ-33) và hiện trong danh sách cần cấp.
  if (isIntern(profile.workerType)) {
    return blockedResult(input, {
      reason: "NOT_ELIGIBLE_INTERN",
      message: "Thực tập sinh (Intern) không được cấp đồng phục.",
      fields: ["workerType"],
    }, "—");
  }

  if (!profile.khoi) {
    return blockedResult(input, {
      reason: "MISSING_KHOI",
      message:
        "Chưa xác định được khối (Văn phòng / Công trường) của nhân viên này — " +
        "không tra được định mức. Kiểm tra đơn vị công tác trong hệ thống nhân sự.",
      fields: ["khoi"],
    }, "—");
  }

  if (!profile.gender) {
    // OQ-40: khảo sát Workday cho thấy 31% nhân viên tuyển mới thiếu giới tính.
    // Định mức nam/nữ khác hẳn nhau nên không có cách nào đoán an toàn.
    return blockedResult(input, {
      reason: "MISSING_GENDER",
      message:
        "Chưa có giới tính trong hệ thống nhân sự — không tính được định mức " +
        "(định mức nam và nữ khác nhau). Đề nghị bổ sung rồi thử lại.",
      fields: ["gender"],
    }, "—");
  }

  if (!profile.employmentGroup) {
    // Xảy ra khi UNIFORM_NO_OFFICIAL_DATE_GROUP = UNKNOWN (OQ-33 chưa chốt).
    return blockedResult(input, {
      reason: "MISSING_EMPLOYMENT_GROUP",
      message:
        "Chưa xác định được nhân viên đang thử việc hay đã chính thức — " +
        "không tra được định mức. Kiểm tra ngày chính thức trong hệ thống nhân sự.",
      fields: ["employmentGroup"],
    }, "—");
  }

  if (!policy) {
    return blockedResult(input, {
      reason: "NO_POLICY",
      message:
        `Không có dòng định mức nào khớp với: khối ${profile.khoi}, ` +
        `giới tính ${profile.gender}, nhóm hợp đồng ${profile.employmentGroup}. ` +
        "Kiểm tra bảng chính sách.",
      fields: ["khoi", "gender", "employmentGroup"],
    }, "—");
  }

  // 05-policy-data.md ghi rõ "Không seed vào hệ thống trước khi có xác nhận" và
  // "Bản 0.1 — chưa được HC xác nhận. Không dùng làm căn cứ lập trình."
  // Chính sách DRAFT vì vậy không được dùng để cấp phát thật.
  if (policy.policyStatus !== "ACTIVE" && !input.allowDraftPolicy) {
    return blockedResult(input, {
      reason: "POLICY_NOT_ACTIVE",
      message:
        `Chính sách "${policy.policyName}" chưa được Phòng Hành chính ký xác nhận ` +
        `(đang ở trạng thái ${policy.policyStatus}) — chưa dùng để cấp phát được.`,
      fields: ["policyStatus"],
    }, "—");
  }

  // ── Tính theo từng món (BR-23) ────────────────────────────────────────────

  const isTotalCap = policy.mode === "TOTAL_CAP";

  const rows: EntitlementItemRow[] = policy.lines.map((line) => {
    const adjustment = readQty(input.adjustments, line.itemId);
    const issued = readQty(input.issued, line.itemId);
    const pending = readQty(input.pending, line.itemId);

    // FIXED_PER_ITEM: định mức của món là `quantity`.
    // TOTAL_CAP:      trần của món là trần phụ `maxPerItem` (không khai ⇒ trần tổng) —
    //                 dùng tính phần còn được nhận và cấp dư. Còn `entitled` hiển thị
    //                 là cách chia mặc định `quantity` của HC; bảng không khai cách chia
    //                 (quantity = 0) thì hiển thị bằng trần.
    // Sửa 01/10/2026: trước đây entitled = trần ⇒ VP Nam cũ hiện "thun 5" và báo
    // "Cần bổ sung" cho người đã nhận đủ 2 thun + 3 sơ mi = 5 (Bùi Minh Trí 102985).
    const cap = isTotalCap ? (line.maxPerItem ?? policy.maxTotal ?? 0) : null;
    const entitled = isTotalCap ? (line.quantity > 0 ? Math.min(line.quantity, cap!) : cap!) : line.quantity;
    const limit = (cap ?? entitled) + adjustment;

    return {
      itemId: line.itemId,
      itemCode: line.itemCode,
      itemName: line.itemName,
      entitled,
      cap,
      adjustment,
      issued,
      pending,
      remaining: clampToZero(limit - issued - pending),
      // BR-24: không ra số âm, không tự động thu hồi — chỉ đánh cờ để HC biết.
      isOverIssued: issued > limit,
      fulfillment: itemFulfillment(entitled, adjustment, issued),
    };
  });

  const sum = (pick: (row: EntitlementItemRow) => number) =>
    rows.reduce((acc, row) => acc + pick(row), 0);

  const totalAdjustment = sum((r) => r.adjustment);
  const totalIssued = sum((r) => r.issued);
  const totalPending = sum((r) => r.pending);

  let totals: EntitlementTotals;

  if (isTotalCap) {
    // Chế độ trần tổng (OQ-26 nếu HC xác nhận cách đọc này):
    // ràng buộc kép — tổng đã cấp ≤ maxTotal VÀ từng món ≤ maxPerItem.
    // Phần còn lại của một món vì vậy còn bị chặn thêm bởi ngân sách tổng còn lại.
    const totalEntitled = policy.maxTotal ?? 0;
    const totalEffective = totalEntitled + totalAdjustment;
    const totalRemaining = clampToZero(totalEffective - totalIssued - totalPending);

    for (const row of rows) {
      if (row.remaining > totalRemaining) row.remaining = totalRemaining;
      // Hiện trạng theo TRẦN, không theo cách chia: nhận lệch cách chia mà vẫn trong
      // trần món thì không phải cấp dư; hết ngân sách tổng thì món chưa đủ phần chia
      // cũng là "đủ" — không còn gì để cấp thêm.
      if (row.isOverIssued) row.fulfillment = FULFILLMENT_STATUS.CAP_DU;
      else if (row.issued > row.entitled + row.adjustment) row.fulfillment = FULFILLMENT_STATUS.DU;
      else if (row.fulfillment !== FULFILLMENT_STATUS.DU && row.issued > 0 && row.remaining === 0) row.fulfillment = FULFILLMENT_STATUS.DU;
    }
    if (totalIssued > totalEffective) {
      // Vượt trần tổng: đánh dấu món đã nhận nhiều hơn phần chia của nó.
      for (const row of rows) if (row.issued > row.entitled + row.adjustment) row.fulfillment = FULFILLMENT_STATUS.CAP_DU;
    }

    totals = {
      entitled: totalEntitled,
      adjustment: totalAdjustment,
      issued: totalIssued,
      pending: totalPending,
      remaining: totalRemaining,
      maxTotal: policy.maxTotal,
      isOverIssued: totalIssued > totalEffective || rows.some((r) => r.isOverIssued),
    };
  } else {
    poolShirts(rows);
    // Chế độ cố định theo món: tổng chỉ là con số tóm tắt để hiển thị,
    // KHÔNG phải căn cứ cấp phát (BR-23) — trừ áo, đã gộp ở poolShirts.
    totals = {
      entitled: sum((r) => r.entitled),
      adjustment: totalAdjustment,
      issued: totalIssued,
      pending: totalPending,
      remaining: sum((r) => r.remaining),
      maxTotal: null,
      isOverIssued: rows.some((r) => r.isOverIssued),
    };
  }

  return {
    employeeKey: profile.employeeKey,
    blocked: null,
    perItem: rows,
    totals,
    fulfillment: summarizeFulfillment(rows, isTotalCap ? totals : null),
    explain: {
      fiscalYear,
      policyId: policy.policyId,
      policyCode: policy.policyCode,
      policyName: policy.policyName,
      policyStatus: policy.policyStatus,
      policyMode: policy.mode,
      khoi: profile.khoi,
      gender: profile.gender,
      employmentGroup: profile.employmentGroup,
      legalEntity: policy.legalEntity,
      seniorityTier: policy.seniorityTier,
      formula: isTotalCap
        ? "còn lại = MIN( trần_món + điều_chỉnh − đã_cấp − đang_chờ , ngân_sách_tổng_còn_lại ), không âm"
        : "áo (thun + sơ mi): còn lại = tổng định mức áo − tổng đã cấp − đang chờ, chia cho món đang thiếu · món khác: MAX( định_mức + điều_chỉnh − đã_cấp − đang_chờ , 0 )",
    },
  };
}

/**
 * Kiểm tra một đề xuất cấp phát có vượt định mức không.
 * Dùng khi thư ký thêm dòng (cảnh báo) và khi HC chốt số lượng (chặn).
 *
 * Trả về danh sách vi phạm theo từng món — rỗng nghĩa là hợp lệ.
 */
export interface EntitlementViolation {
  itemId: string;
  itemCode: string;
  itemName: string;
  requested: number;
  remaining: number;
  message: string;
}

export function checkAgainstEntitlement(
  result: EntitlementResult,
  requestedByItem: Readonly<Record<string, number>>,
): EntitlementViolation[] {
  if (result.blocked) return [];

  const violations: EntitlementViolation[] = [];
  let totalRequested = 0;

  for (const row of result.perItem) {
    const requested = readQty(requestedByItem, row.itemId);
    totalRequested += requested;
    if (requested > row.remaining) {
      violations.push({
        itemId: row.itemId,
        itemCode: row.itemCode,
        itemName: row.itemName,
        requested,
        remaining: row.remaining,
        message: `${row.itemName}: đề xuất ${requested}, chỉ còn được nhận ${row.remaining}.`,
      });
    }
  }

  // Món không nằm trong chính sách ⇒ không có định mức ⇒ chặn hẳn.
  const known = new Set(result.perItem.map((r) => r.itemId));
  for (const [itemId, requested] of Object.entries(requestedByItem)) {
    if (known.has(itemId) || requested <= 0) continue;
    totalRequested += requested;
    violations.push({
      itemId,
      itemCode: itemId,
      itemName: itemId,
      requested,
      remaining: 0,
      message: "Món này không có trong định mức của nhân viên.",
    });
  }

  // Ràng buộc tổng chỉ tồn tại ở chế độ TOTAL_CAP.
  if (result.totals.maxTotal !== null && totalRequested > result.totals.remaining) {
    violations.push({
      itemId: "__TOTAL__",
      itemCode: "__TOTAL__",
      itemName: "Tổng số lượng",
      requested: totalRequested,
      remaining: result.totals.remaining,
      message: `Tổng đề xuất ${totalRequested} vượt phần còn lại ${result.totals.remaining} của định mức tổng.`,
    });
  }

  return violations;
}
