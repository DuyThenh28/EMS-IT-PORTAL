/**
 * Kiểu dữ liệu module đồng phục (phía web).
 *
 * ⚠️ Khai riêng, KHÔNG import từ packages/api: api dùng zod v4, web dùng zod v3 —
 *    hai major khác nhau nên không chia sẻ schema giữa hai package
 *    (01-codebase-survey.md §1). Hai bên phải giữ đồng bộ bằng tay.
 */

export type Khoi = "VP" | "SITE" | "MAT_BAO";
export type Region = "BAC" | "TRUNG" | "NAM";
export type Gender = "NAM" | "NU";
export type EmploymentGroup = "THU_VIEC" | "CHINH_THUC";
export type PolicyMode = "FIXED_PER_ITEM" | "TOTAL_CAP";
export type PolicyStatus = "DRAFT" | "ACTIVE" | "ARCHIVED";

export const KHOI_LABELS: Record<string, string> = {
  VP: "Văn phòng",
  SITE: "Công trường",
  MAT_BAO: "Mắt Bão (NSDA)",
};

export const GENDER_LABELS: Record<string, string> = { NAM: "Nam", NU: "Nữ" };

export const REGION_LABELS: Record<string, string> = {
  BAC: "Miền Bắc",
  TRUNG: "Miền Trung",
  NAM: "Miền Nam",
};

/** Số lượng món hiện 2 chữ số: "Thun nam: 02" (Thy 19/10/2026 — thay kiểu "Thun nam ×2"). */
export const fmtQty = (n: number) => String(n).padStart(2, "0");

/** "Thun nam: 02" — một món kèm số lượng, dùng chung mọi chỗ liệt kê món. */
export const itemQty = (name: string, n: number) => `${name}: ${fmtQty(n)}`;

/** Người chưa có mã nhân viên (file HC ghi "Chưa cập nhật") — hiện đúng chữ HC dùng. */
export const NO_CODE_LABEL = "Chưa cập nhật";

/** Dấu kỹ thuật của script nhập lịch sử Excel (file · sheet · số dòng) — không hiện cho người dùng. */
const LEGACY_IMPORT_MARK = "[Nhập từ Excel P.HC]";

/** Ghi chú để HIỆN: bỏ ghi chú do script nhập Excel tự sinh (Thy 03/10/2026). */
export function displayNote(note: string | null | undefined): string | null {
  if (!note || note.startsWith(LEGACY_IMPORT_MARK)) return null;
  return note;
}

export const EMPLOYMENT_GROUP_LABELS: Record<string, string> = {
  THU_VIEC: "Thử việc",
  CHINH_THUC: "Chính thức",
};

/**
 * Nhãn nói rõ ĐANG CHỜ AI — dùng chung cho badge và tab lọc, để hai chỗ không
 * lệch chữ nhau ("Chờ chốt" ở tab nhưng "Đã gửi" ở badge là hai tên một thứ).
 */
/**
 * Phía HC (Thy 19/10/2026): nhãn = VIỆC HC PHẢI LÀM tiếp, không phải "chờ gì".
 *   SUBMITTED ⇒ kiểm tra số lượng thư ký đề xuất rồi chốt
 *   IN_PROGRESS ⇒ nhập ngày gửi hàng + mã OM rồi bấm Cấp phát
 */
export const UNIFORM_REQUEST_STATUS_LABELS: Record<string, string> = {
  DRAFT: "Nháp",
  SUBMITTED: "Kiểm tra số lượng",
  IN_PROGRESS: "Cập nhật cấp phát",
  // Như "Cập nhật cấp phát", khác ở chỗ đã gửi được một phần ⇒ cấp nốt phần còn thiếu.
  PARTIALLY_ISSUED: "Cấp bổ sung",
  COMPLETED: "Chờ thư ký nhận hàng",
  CLOSED: "Đã đóng",
  CANCELLED: "Đã huỷ",
  // Trạng thái HIỂN THỊ (18/11/2026) — suy từ trả kho, không lưu trên yêu cầu: còn món chờ P.HC nhận / đã nhận hết.
  RETURNING: "Trả hàng",
  RETURNED: "Hoàn tất trả hàng",
  EXCHANGING: "Chờ đổi size",
};

/** Giải thích một câu cho từng trạng thái (phía HC). */
export const UNIFORM_REQUEST_STATUS_HINTS: Record<string, string> = {
  SUBMITTED: "Thư ký đã gửi — kiểm tra và chốt số lượng từng món",
  IN_PROGRESS: "Đã chốt số lượng — nhập ngày gửi hàng, mã OM rồi bấm Cấp phát",
  PARTIALLY_ISSUED: "Đã gửi một phần — nhập ngày gửi, mã OM cho các món còn thiếu",
  COMPLETED: "Đã cấp đủ, chờ thư ký bấm Đã nhận",
  RETURNING: "Thư ký đã gửi hàng trả về — nhận hàng, kiểm còn tag rồi bấm Đã nhận lại — nhập kho",
  RETURNED: "P.HC đã nhận lại hàng trả về và nhập kho",
  EXCHANGING: "Thư ký báo đổi size — nhận lại áo cũ, gửi size mới",
};

/**
 * Phía THƯ KÝ (Thy 19/10/2026): thư ký không cần biết HC đang chốt hay đang soạn hàng —
 * gộp lại "Chờ xử lý". HC bấm Cấp phát (đã có ngày gửi + mã OM) ⇒ "Đang vận chuyển" tới khi
 * thư ký bấm Đã nhận. Gửi một phần cũng là đang vận chuyển (phần còn lại HC gửi tiếp).
 */
export const UNIFORM_SECRETARY_STATUS_LABELS: Record<string, string> = {
  DRAFT: "Nháp",
  SUBMITTED: "Chờ xử lý",
  IN_PROGRESS: "Chờ xử lý",
  PARTIALLY_ISSUED: "Đang vận chuyển",
  COMPLETED: "Đang vận chuyển",
  CLOSED: "Đã đóng",
  CANCELLED: "Đã huỷ",
  RETURNING: "Trả hàng",
  RETURNED: "Hoàn tất trả hàng",
  EXCHANGING: "Chờ đổi size",
};

export const UNIFORM_SECRETARY_STATUS_HINTS: Record<string, string> = {
  SUBMITTED: "Đã gửi Hành chính, đang chờ xử lý",
  IN_PROGRESS: "Đã gửi Hành chính, đang chờ xử lý",
  PARTIALLY_ISSUED: "Hành chính đã gửi một phần hàng, phần còn lại gửi sau — nhận được thì bấm Đã nhận",
  COMPLETED: "Hành chính đã gửi hàng — nhận được thì bấm Đã nhận",
  RETURNING: "Đã gửi hàng trả về Hành chính — chờ Hành chính nhận lại",
  RETURNED: "Hành chính đã nhận lại hàng trả về",
  EXCHANGING: "Đã báo đổi size — chờ Hành chính gửi size mới",
};

/**
 * Trạng thái hiển thị của yêu cầu (18/11/2026): còn món trả kho chờ P.HC nhận ⇒ "Trả hàng"; yêu cầu đã đóng và
 * P.HC đã nhận hết hàng trả ⇒ "Hoàn tất trả hàng". Còn lại giữ trạng thái thật.
 */
export function displayRequestStatus(
  status: string,
  returnState: "RETURNING" | "RETURNED" | null | undefined,
  exchanging?: boolean,
): string {
  if (status === "CANCELLED") return status;
  // Còn món chờ đổi size (19/11/2026): yêu cầu đã đóng mà thư ký báo đổi ⇒ mở lại, nhãn "Chờ đổi size".
  if (exchanging) return "EXCHANGING";
  if (!returnState) return status;
  if (returnState === "RETURNING") return "RETURNING";
  return status === "CLOSED" ? "RETURNED" : status;
}

/** Nhãn + giải thích theo người xem: HC thấy việc của HC, thư ký thấy chặng của hàng. */
export function uniformStatusText(status: string, hcView: boolean): { label: string; hint?: string } {
  const labels = hcView ? UNIFORM_REQUEST_STATUS_LABELS : UNIFORM_SECRETARY_STATUS_LABELS;
  const hints = hcView ? UNIFORM_REQUEST_STATUS_HINTS : UNIFORM_SECRETARY_STATUS_HINTS;
  return { label: labels[status] ?? status, hint: hints[status] };
}

export const UNIFORM_LINE_STATUS_LABELS: Record<string, string> = {
  PENDING: "Chờ kiểm tra",
  APPROVED: "Đã chốt",
  REJECTED: "Bị từ chối",
  PARTIALLY_ISSUED: "Cấp một phần",
  FULLY_ISSUED: "Đã gửi đủ · chờ nhận", // 18/11/2026: "Đã cấp đủ" dễ hiểu nhầm là đã nhận
  RECEIVED: "Đã nhận",
  CANCELLED: "Đã huỷ",
  EXCHANGE_PENDING: "Chờ đổi size",
};

/**
 * Hiện trạng cấp phát — HC yêu cầu đích danh ba nhóm "đủ / cần bổ sung / cấp dư"
 * (họp 21/09/2026), cộng "chưa cấp" để lọc người chưa nhận gì.
 */
export type FulfillmentStatus = "CHUA_CAP" | "CAN_BO_SUNG" | "DU" | "CAP_DU";

export const FULFILLMENT_LABELS: Record<FulfillmentStatus, string> = {
  CHUA_CAP: "Chưa cấp",
  CAN_BO_SUNG: "Cần bổ sung",
  DU: "Đã nhận đủ",
  CAP_DU: "Cấp dư",
};

export const FULFILLMENT_STYLES: Record<FulfillmentStatus, string> = {
  CHUA_CAP: "bg-slate-50 text-slate-600 ring-slate-200",
  CAN_BO_SUNG: "bg-amber-50 text-amber-700 ring-amber-200",
  DU: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  CAP_DU: "bg-red-50 text-red-700 ring-red-200",
};

export const STOCK_TRX_LABELS: Record<string, string> = {
  RECEIPT: "Nhập kho",
  ISSUE: "Xuất cấp",
  RETURN: "Nhận lại",
  ADJUST: "Điều chỉnh",
  SUPPLIER_RETURN: "Trả NCC",
  VOID: "Huỷ phiếu",
};

// ─── Phiếu kho ───────────────────────────────────────────────────────────────

export type StockDocType = "RECEIPT" | "SUPPLIER_RETURN" | "SITE_RETURN" | "STOCKTAKE";

export const STOCK_DOC_LABELS: Record<StockDocType, string> = {
  RECEIPT: "Phiếu nhập kho",
  SUPPLIER_RETURN: "Phiếu trả nhà cung cấp",
  SITE_RETURN: "Phiếu nhận lại",
  STOCKTAKE: "Phiếu kiểm kê",
};

export interface UniformSupplier {
  id: string;
  name: string;
  taxCode: string | null;
  phone: string | null;
}

export interface StockDocumentSummary {
  id: string;
  code: string;
  docType: StockDocType;
  label: string;
  docDate: string;
  status: "POSTED" | "VOIDED";
  supplierName: string | null;
  returnFrom: string | null;
  invoiceNo: string | null;
  lineCount: number;
  totalQuantity: number;
  /** Số lượng của riêng món đang lọc (?itemId=). */
  itemQuantity?: number | null;
  createdByName: string | null;
}

export interface StockDocumentDetail {
  id: string;
  code: string;
  docType: StockDocType;
  label: string;
  docDate: string;
  status: "POSTED" | "VOIDED";
  supplier: UniformSupplier | null;
  returnFrom: string | null;
  invoiceNo: string | null;
  note: string | null;
  voidReason: string | null;
  voidedAt: string | null;
  voidedByName: string | null;
  createdAt: string;
  createdByName: string | null;
  totalQuantity: number;
  replacedBy: { id: string; code: string } | null;
  replaces: { id: string; code: string } | null;
  /** Phiếu tự tạo khi HC nhận lại đồ trả kho (03/11/2026): yêu cầu gốc. Có ⇒ không huỷ được. */
  sourceRequests?: { id: string; code: string; employeeName: string }[];
  lines: {
    id: string;
    itemId: string;
    sizeId: string | null;
    /** Kiểm kê: chênh lệch có dấu (đếm − sổ). Loại khác: số lượng dương. */
    quantity: number;
    systemQty: number | null;
    countedQty: number | null;
    item: { id: string; name: string; unit: string; sortOrder: number; hasSize: boolean };
    size: { id: string; code: string; sortOrder: number } | null;
  }[];
}

// ─── Danh mục ────────────────────────────────────────────────────────────────

export interface UniformSize {
  id: string;
  itemId: string;
  code: string;
  sortOrder: number;
  /** Bảng số đo tham chiếu (BR-41). null = HC chưa cung cấp. */
  measurementNote: string | null;
}

/** Nhân sự khối Mắt Bão nhập tay — không có trên Workday (OQ-28). */
export interface ExternalEmployee {
  id: string;
  code: string;
  fullName: string;
  email: string | null;
  gender: Gender | null;
  khoi: string;
  orgName: string | null;
  hireDate: string | null;
  endDate: string | null;
  isActive: boolean;
  note: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface UniformItem {
  id: string;
  code: string;
  name: string;
  hasSize: boolean;
  unit: string;
  isActive: boolean;
  sortOrder: number;
  /**
   * Giới tính áp dụng. null = cả hai giới (sổ tay, văn phòng phẩm).
   * Bộ size khác nhau theo cả loại áo lẫn giới tính nên áo tách đôi
   * (THUN_NAM / THUN_NU / SOMI_NAM) — HC 22/09/2026.
   */
  gender: Gender | null;
  /** Khối được tick sẵn khi tạo yêu cầu, dạng "VP,SITE". Thư ký sửa được. */
  autoIncludeKhoi: string;
  sizes: UniformSize[];
}

/** Món này có được tick sẵn cho khối của nhân viên đang chọn không. */
export function isAutoIncluded(item: UniformItem, khoi: Khoi | null): boolean {
  if (!khoi || !item.autoIncludeKhoi) return false;
  return item.autoIncludeKhoi.split(",").map((k) => k.trim().toUpperCase()).includes(khoi);
}

/**
 * Món PHỤ (sổ tay, văn phòng phẩm) — thư ký bỏ tick được. Áo là định mức bắt
 * buộc, không có ô tick. Áo luôn tách theo giới tính (THUN_NAM / THUN_NU /
 * SOMI_NAM) nên món dùng chung hai giới chính là món phụ.
 */
export function isOptionalItem(item: UniformItem): boolean {
  return item.gender === null;
}

/** Món này có hợp với giới tính của nhân viên đang chọn không. */
export function matchesGender(item: UniformItem, gender: Gender | null): boolean {
  return item.gender === null || item.gender === gender;
}


// ─── Định mức ────────────────────────────────────────────────────────────────

export interface EntitlementItemRow {
  itemId: string;
  itemCode: string;
  itemName: string;
  entitled: number;
  adjustment: number;
  issued: number;
  pending: number;
  remaining: number;
  isOverIssued: boolean;
  fulfillment: FulfillmentStatus;
}

export interface EntitlementBlock {
  reason:
    | "MISSING_GENDER"
    | "MISSING_KHOI"
    | "MISSING_EMPLOYMENT_GROUP"
    | "EMPLOYEE_INACTIVE"
    | "NO_POLICY"
    | "POLICY_NOT_ACTIVE"
    | "NOT_ELIGIBLE_INTERN";
  message: string;
  fields: string[];
}

/** BR-25: màn hình phải giải thích được con số, không chỉ hiện con số. */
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
  legalEntity: string | null;
  formula: string;
}

export interface EntitlementTotals {
  entitled: number;
  adjustment: number;
  issued: number;
  pending: number;
  remaining: number;
  maxTotal: number | null;
  isOverIssued: boolean;
}

export interface EmployeeProfile {
  /** Loại nhân viên Workday (Regular / Intern / CTD Partner…). Intern không được cấp (08/10/2026). */
  workerType?: string | null;
  /** Nhóm HĐ lấy từ Workday / file HC / mặc định (Workday trống ngày chính thức) — 09/10/2026. */
  employmentGroupSource?: "WORKDAY" | "HC_FILE" | "DEFAULT" | "TRANSFER" | null;
  /** Ngày chuyển công ty CTD ↔ UNC — cấp định mức mới, tính chính thức (02/11/2026). */
  transferredAt?: string | null;
  /** Công ty trước khi chuyển + ngày vào làm lần đầu (02/11/2026). */
  transferredFrom?: "CTD" | "UNC" | null;
  firstHireDate?: string | null;
  employeeKey: string;
  code: string | null;
  fullName: string;
  email: string | null;
  khoi: Khoi | null;
  gender: Gender | null;
  employmentGroup: EmploymentGroup | null;
  legalEntity: string | null;
  isActive: boolean;
  /** Hồ sơ tuyển bị huỷ trên Workday (16/11/2026). */
  hireRescinded?: boolean;
  /** Phòng ban / công trường. */
  department: string | null;
  /** Chức danh trên Workday (30/10/2026). */
  jobTitle?: string | null;
  /** Miền: bảng BU → Miền của HC, không có thì theo tỉnh nơi làm việc trên Workday. */
  region: Region | null;
  /** Tỉnh/thành nơi làm việc trên Workday. */
  workProvince?: string | null;
  /** MSNV cũ đã biết (BR-80). Thư ký thường cầm mã cũ nên phải hiện cả hai. */
  aliasCodes: string[];
  hireDate?: string | null;
  officialDate?: string | null;
  seniorityYears?: number | null;
  source: "PA" | "MANUAL";
  /** Trường còn thiếu — UI dùng để nói rõ vì sao không tính được định mức. */
  missingFields: string[];
  /** Kết quả tìm NGOÀI phạm vi thư ký: chỉ có tên · mã · đơn vị, không chọn được. */
  outOfScope?: boolean;
  /** Thư ký đang phụ trách đơn vị của người này (chỉ có khi outOfScope). */
  responsibleSecretaries?: string[];
}

const MISSING_FIELD_LABELS: Record<string, string> = {
  gender: "giới tính",
  khoi: "khối (văn phòng / công trường)",
  employmentGroup: "nhóm hợp đồng",
  hireDate: "ngày vào làm",
};

/**
 * Câu cảnh báo hồ sơ thiếu trường (03/11/2026). Thiếu EMAIL không ảnh hưởng định mức — chỉ không CC mail
 * được người đó; trước đây gộp chung câu "Định mức có thể không tính được" làm thư ký / HC lo thừa.
 */
export function missingFieldsNotes(fields: string[]): string[] {
  const quota = fields.filter((f) => f !== "email");
  return [
    ...(quota.length
      ? [`Hồ sơ còn thiếu: ${quota.map((f) => MISSING_FIELD_LABELS[f] ?? f).join(", ")}. Định mức có thể không tính được cho tới khi bổ sung.`]
      : []),
    ...(fields.includes("email") ? ["Thiếu email công việc: không gửi được mail CC cho người này. Định mức vẫn tính bình thường."] : []),
  ];
}

export interface FulfillmentSummary {
  status: FulfillmentStatus;
  shortBy: number;
  overBy: number;
  shortItems: string[];
  overItems: string[];
}

export interface EntitlementView {
  /** Kỳ định mức đang xét (05/10/2026). */
  period?: EntitlementPeriod;
  /** Kỳ thâm niên (tháng 13+) đang khoá — HC chưa bật cấp lại theo thâm niên. */
  renewal?: { locked: boolean; message: string | null };
  employeeKey: string;
  /** Khác null ⇒ KHÔNG tính được định mức. Đây KHÁC "định mức bằng 0". */
  blocked: EntitlementBlock | null;
  perItem: EntitlementItemRow[];
  totals: EntitlementTotals;
  /** null khi bị chặn — không tính được thì cũng không kết luận được hiện trạng. */
  fulfillment: FulfillmentSummary | null;
  explain: EntitlementExplain;
  employee: EmployeeProfile;
}

// ─── Hồ sơ chi tiết & lịch sử (màn hình U-03) ────────────────────────────────

export interface DossierIssue {
  issueId: string;
  batchNo: number;
  quantity: number;
  issuedAt: string;
  issuedById: string;
  issuedByName: string | null;
  note: string | null;
  /** Phiếu OM + ngày gửi hàng của CHÍNH đợt này. */
  omCode?: string | null;
  deliveryDate?: string | null;
}

export interface DossierLine {
  lineId: string;
  requestId: string;
  requestCode: string;
  requestStatus: string;
  requestSource: string;
  createdById: string;
  createdByName: string | null;
  itemId: string;
  itemName: string;
  sizeCode: string | null;
  /** Cấp thay bằng món khác giới (vd "Thun nam") — sizeCode là size của món đó. */
  substituteItemName?: string | null;
  actualNote?: string | null;
  /** Nhóm HĐ lúc tạo dòng — THU_VIEC = cấp lúc thử việc. */
  employmentGroup: string | null;
  qtyRequested: number;
  qtyApproved: number;
  qtyIssued: number;
  outstanding: number;
  status: string;
  rejectReason: string | null;
  createdAt: string;
  receivedAt: string | null;
  /** Ai bấm "Đã nhận"; receivedAuto = hệ thống tự xác nhận khi quá hạn. */
  receivedByName: string | null;
  receivedAuto: boolean;
  /** Dòng cấp phát sinh (ngoài định mức). */
  isExtraRequest: boolean;
  issues: DossierIssue[];
}

/** Điều chỉnh định mức ngoài bảng (cộng / trừ) của một năm tài chính. */
export interface DossierAdjustment {
  id: string;
  itemId: string;
  itemName: string;
  quantity: number;
  reason: string;
  note: string | null;
  approvedByName: string | null;
  approvedAt: string;
  /** Tự sinh khi HC chốt dòng cấp phát sinh. */
  fromExtraRequest: boolean;
}

/** Một khối năm tài chính — tự mang theo chính sách đang áp và định mức của năm đó. */
/** Kỳ định mức 12 tháng từ ngày vào làm (api lib/uniform-period.ts). */
export interface EntitlementPeriod {
  /** 0 = kỳ 1; -1 = tính theo năm tài chính (thiếu ngày vào làm). */
  index: number;
  start: string;
  /** Mốc cuối kỳ, KHÔNG bao gồm. */
  end: string;
  fiscalYear: number;
  anchor: "HIRE_DATE" | "FISCAL_YEAR";
  /** "Kỳ 1 · 01/04/2026 – 31/03/2027" */
  label: string;
}

/** Ghi rõ kỳ thay cho "năm nay": "kỳ 01/04/2026 – 31/03/2027" hoặc "năm tài chính FY2026" (02/11/2026). */
export function periodText(period: EntitlementPeriod | null | undefined): string {
  if (!period) return "kỳ hiện tại";
  if (period.anchor === "FISCAL_YEAR") return `năm tài chính FY${period.fiscalYear}`;
  const dmy = (d: Date) => d.toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric" });
  return `kỳ ${dmy(new Date(period.start))} – ${dmy(new Date(new Date(period.end).getTime() - 86_400_000))}`;
}

/** Một KỲ định mức của hồ sơ (tên "Year" giữ cho tương thích). */
export interface DossierYear {
  fiscalYear: number;
  label: string;
  period: EntitlementPeriod;
  entitlement: Omit<EntitlementView, "employee">;
  lines: DossierLine[];
  adjustments: DossierAdjustment[];
  totalIssued: number;
}

export interface EmployeeDossier {
  employee: EmployeeProfile;
  hireDate: string | null;
  officialDate: string | null;
  /** FY mới nhất trước. */
  years: DossierYear[];
  current: { fiscalYear: number; period: EntitlementPeriod; entitlement: Omit<EntitlementView, "employee"> } | null;
  /** Người chuyển công ty CTD ↔ UNC: đồ nhận ở công ty cũ — chỉ để xem, không trừ định mức mới (02/11/2026). */
  beforeTransfer?: { transferredAt: string; lines: DossierYear["lines"]; totalIssued: number } | null;
  /** Phiếu cấp phát sinh HC nhập — ngoài định mức, không cộng vào "đã cấp" (26/10/2026). */
  extraIssues?: EmployeeExtraIssue[];
}

/** Một phiếu cấp phát sinh trong hồ sơ nhân viên — chỉ món của chính người này. */
export interface EmployeeExtraIssue {
  id: string;
  code: string;
  kind: "EVENT" | "EXTRA";
  eventName: string | null;
  issuedAt: string;
  requesterName: string;
  reason: string;
  items: { itemName: string; sizeCode: string | null; quantity: number }[];
  attachments: { url: string; type: string; filename: string; mimeType: string | null }[];
}

// ─── Yêu cầu ─────────────────────────────────────────────────────────────────

export interface UniformIssue {
  id: string;
  batchNo: number;
  quantity: number;
  issuedById: string;
  issuedAt: string;
  note: string | null;
  /** Phiếu OM + ngày gửi hàng của CHÍNH đợt này. */
  omCode?: string | null;
  deliveryDate?: string | null;
}

export interface UniformRequestLine {
  id: string;
  employeeKey: string;
  employeeName: string;
  employeeCode: string | null;
  employeeEmail: string | null;
  khoi: string;
  gender: string | null;
  employmentGroup: string | null;
  itemId: string;
  sizeId: string | null;
  qtyRequested: number;
  qtyApproved: number;
  qtyIssued: number;
  status: string;
  rejectReason: string | null;
  /** Size THỰC CẤP khi HC phát khác size đăng ký — kho trừ theo size này. */
  actualSizeId?: string | null;
  /** itemId ≠ món của dòng ⇒ CẤP THAY món cùng loại khác giới (vd nữ nhận Thun nam, 13/10/2026). */
  actualSize?: { id: string; code: string; itemId?: string; item?: { name: string } | null } | null;
  /** Ghi chú HC khi cấp thay. */
  actualNote?: string | null;
  /** Dòng xin VƯỢT định mức — bắt buộc có lý do và ảnh bằng chứng. */
  isExtraRequest: boolean;
  extraReason: string | null;
  /** Bản ghi điều chỉnh định mức hệ thống tự tạo khi HC chốt dòng phát sinh. */
  adjustment: { id: string; quantity: number; reason: string; approvedAt: string } | null;
  item: { id: string; code: string; name: string; unit: string };
  size: { id: string; code: string } | null;
  issues: UniformIssue[];
  /** Lịch sử đổi size của dòng (mới nhất trước) — REQUESTED là đang chờ HC. */
  exchanges?: UniformSizeExchange[];
  /** Trả kho / chuyển người khác (02/11/2026). */
  handbacks?: UniformHandback[];
}

/** Đổi size trước khi xác nhận nhận hàng (chốt 30/09/2026) — đổi cả dòng. */
export interface UniformSizeExchange {
  id: string;
  requestLineId: string;
  quantity: number;
  fromSizeId: string | null;
  toSizeId: string;
  reason: string;
  status: "REQUESTED" | "DONE" | "REJECTED";
  requestedAt: string;
  resolvedAt: string | null;
  rejectReason: string | null;
  omCode: string | null;
  deliveryDate: string | null;
  /** Thư ký gửi hàng về P.HC: mã OM + ngày gửi (18/11/2026). */
  returnOmCode?: string | null;
  returnShipDate?: string | null;
}

/** Một yêu cầu đổi size đang chờ HC — cho khung nhắc ở trang Tiếp nhận yêu cầu. */
/** Trả kho / chuyển người khác món đã nhận — nhân viên nghỉ việc chưa dùng (HC 02/11/2026). */
export interface UniformHandback {
  id: string;
  /** HOLD = thư ký giữ lại, chưa có người nhận (18/11/2026). */
  kind: "RETURN" | "TRANSFER" | "HOLD";
  quantity: number;
  reason: string;
  /** HELD = đang giữ (chỉ với HOLD); chuyển giao từ 18/11/2026 tạo thẳng DONE. */
  status: "REQUESTED" | "DONE" | "REJECTED" | "HELD";
  toEmployeeKey: string | null;
  toEmployeeName: string | null;
  toEmployeeCode: string | null;
  toRequestId: string | null;
  requestedAt: string;
  resolvedAt: string | null;
  rejectReason: string | null;
  /** Thư ký gửi hàng về P.HC: mã OM + ngày gửi (18/11/2026). */
  returnOmCode?: string | null;
  returnShipDate?: string | null;
}

/** Thư ký đề nghị huỷ phần P.HC đã cấp — chờ P.HC duyệt (17/11/2026). */
export interface UniformCancelRequest {
  id: string;
  employeeKey: string | null;
  employeeName: string | null;
  reason: string;
  status: "REQUESTED" | "APPROVED" | "REJECTED" | "WITHDRAWN";
  requestedById: string;
  requestedAt: string;
  resolvedById: string | null;
  resolvedAt: string | null;
  rejectReason: string | null;
  stockDocumentId: string | null;
}

/** Hàng chờ duyệt huỷ của P.HC. */
export interface PendingCancel {
  id: string;
  requestId: string;
  code: string;
  secretaryName: string | null;
  omCode: string | null;
  deliveryDate: string | null;
  employeeKey: string | null;
  employeeName: string | null;
  people: number;
  issuedQty: number;
  reason: string;
  requestedAt: string;
}

/**
 * Phần sẽ bị huỷ + có cần P.HC duyệt không — khớp planCancel ở API (17/11/2026).
 * Dòng đã nhận / đã huỷ / từ chối không tính. Đã cấp ít nhất một món ⇒ APPROVAL.
 */
export function cancelPlanOf<L extends Pick<UniformRequestLine, "employeeKey" | "status" | "qtyIssued">>(lines: L[], employeeKey: string | null) {
  const scope = employeeKey ? lines.filter((l) => l.employeeKey === employeeKey) : lines;
  const open = scope.filter((l) => l.status !== "RECEIVED" && l.status !== "CANCELLED" && l.status !== "REJECTED");
  const issued = open.reduce((s, l) => s + Math.max(l.qtyIssued, 0), 0);
  return {
    open,
    issued,
    mode: open.length === 0 ? ("NONE" as const) : issued > 0 ? ("APPROVAL" as const) : ("DIRECT" as const),
    exchangePending: open.some((l) => l.status === "EXCHANGE_PENDING"),
  };
}

export interface PendingHandback {
  id: string;
  kind: "RETURN" | "TRANSFER";
  requestId: string;
  requestCode: string;
  secretaryName: string | null;
  employeeKey: string;
  employeeName: string;
  itemName: string;
  sizeCode: string | null;
  quantity: number;
  reason: string;
  toEmployeeName: string | null;
  toEmployeeCode: string | null;
  requestedAt: string;
  /** Thư ký gửi hàng về P.HC: mã OM + ngày gửi (18/11/2026). */
  returnOmCode?: string | null;
  returnShipDate?: string | null;
}

export const HANDBACK_KIND_LABELS = { RETURN: "Trả kho", TRANSFER: "Chuyển người khác", HOLD: "Giữ lại" } as const;

/** Đồ thư ký đang giữ của người nghỉ, chưa có người nhận (18/11/2026). */
export interface HeldItem {
  id: string;
  requestId: string;
  requestCode: string;
  secretaryName: string | null;
  employeeKey: string;
  employeeName: string;
  employeeCode: string | null;
  itemName: string;
  sizeCode: string | null;
  quantity: number;
  reason: string;
  heldAt: string;
}

/** Số còn trả / chuyển được của một dòng đã nhận = đã cấp − phần đang chờ HC. */
export function handbackAvailable(line: Pick<UniformRequestLine, "qtyIssued" | "handbacks">): number {
  const pending = (line.handbacks ?? []).filter((h) => h.status === "REQUESTED").reduce((s, h) => s + h.quantity, 0);
  return line.qtyIssued - pending;
}

export interface PendingSizeExchange {
  id: string;
  requestId: string;
  requestCode: string;
  secretaryName: string | null;
  employeeName: string;
  itemName: string;
  quantity: number;
  fromSize: string | null;
  toSize: string | null;
  reason: string;
  requestedAt: string;
  /** Thư ký gửi hàng về P.HC: mã OM + ngày gửi (18/11/2026). */
  returnOmCode?: string | null;
  returnShipDate?: string | null;
}

/** Ảnh/video đã tải lên, trả về từ POST /api/upload. */
export interface UniformAttachment {
  url: string;
  /** "document" = PDF — chỉ phiếu cấp phát sinh HC nhập nhận (22/10/2026). */
  type: "image" | "video" | "document";
  filename: string;
  mimeType?: string;
  sizeBytes?: number;
}

export interface UniformRequest {
  id: string;
  requestId: string | null;
  code: string;
  fiscalYear: number;
  source: string;
  createdById: string;
  /** Thư ký chịu trách nhiệm — có thể khác người bấm nút tạo (HC 22/09/2026). */
  /** Chỉ huy trưởng các đơn vị trong yêu cầu — được CC khi HC cấp hàng. */
  commanders?: (SiteCommander & { place: string })[];
  /** Số ngày được yêu cầu đổi size sau khi xác nhận nhận hàng — chỉ có ở API chi tiết. */
  exchangeWindowDays?: number;
  /**
   * Mốc nhỏ nhất của ô ngày gửi (YYYY-MM-DD, giờ VN) — 06/10/2026. issue: không trước ngày HC
   * chốt; exchange[id]: không trước ngày gửi lần đầu / ngày thư ký báo đổi size.
   */
  deliveryFloors?: { issue: string | null; exchange: Record<string, string> };
  /** Hiện trạng cấp phát theo định mức năm, khoá `${employeeKey}|${itemId}` — chỉ có ở API chi tiết. */
  fulfillment?: Record<string, { status: string; remaining: number; entitled: number; issued: number }>;
  /** MSNV cũ (file Excel HC) theo employeeKey — chỉ có ở API chi tiết. */
  oldCodes?: Record<string, string[]>;
  /** Chức danh Workday theo employeeKey — chỉ có ở API chi tiết (30/10/2026). */
  jobTitles?: Record<string, string>;
  /** Hồ sơ tuyển bị huỷ trên Workday: employeeKey → lúc app ghi nhận (16/11/2026). */
  rescinded?: Record<string, string>;
  /** Người đã báo nghỉ trên Workday: employeeKey → ngày nghỉ việc (18/11/2026). */
  quit?: Record<string, string>;
  /** Lịch sử giao hàng — mọi lần gửi có ngày + mã OM, cũ → mới (19/11/2026). */
  shipments?: UniformShipment[];
  secretaryUserId: string | null;
  secretaryName: string | null;
  secretaryEmail: string | null;
  /** HC tự nhập khi duyệt. */
  deliveryDate: string | null;
  omCode: string | null;
  status: string;
  submittedAt: string | null;
  closedAt: string | null;
  note: string | null;
  createdAt: string;
  lines: UniformRequestLine[];
  /** Ảnh bằng chứng, lưu trên Request vỏ (quyết định D1). */
  attachments?: UniformAttachment[];
  receipts: Array<{ id: string; confirmedById: string; confirmedAt: string; note: string | null }>;
  createdByName?: string | null;
  /** Đề nghị huỷ (17/11/2026) — chỉ có ở API chi tiết. employeeKey null = cả yêu cầu. */
  cancelRequests?: UniformCancelRequest[];
  history: Array<{
    id: string;
    lineId: string | null;
    fromStatus: string | null;
    toStatus: string;
    actorId: string | null;
    actorName?: string | null;
    reason: string | null;
    createdAt: string;
  }>;
}

export interface UniformRequestSummary {
  id: string;
  code: string;
  fiscalYear: number;
  status: string;
  createdById: string;
  /** Thư ký phụ trách — khác người tạo khi được soạn / tạo giùm. */
  secretaryUserId?: string | null;
  createdByName?: string | null;
  secretaryName?: string | null;
  secretaryEmail?: string | null;
  deliveryDate?: string | null;
  omCode?: string | null;
  /** Đơn vị của các nhân viên trong yêu cầu — để tra "request từ công trường nào". */
  places?: string[];
  /** Còn đổi size được tới lúc này (hạn muộn nhất của các dòng đã nhận); null = hết hạn / không áp dụng. */
  exchangeUntil?: string | null;
  /** Lần gửi áo ĐỔI SIZE gần nhất (07/10/2026) — cột "Giao hàng" hiện thêm, không chỉ lần gửi đầu. */
  exchangeShipment?: { deliveryDate: string | null; omCode: string | null; count: number } | null;
  /** Trả hàng về kho (18/11/2026): trạng thái + mã OM / ngày thư ký gửi về. */
  returnInfo?: { state: "RETURNING" | "RETURNED"; omCode: string | null; shipDate: string | null } | null;
  /** Cột "Giao hàng" (19/11/2026): lần gửi mới nhất của P.HC hoặc thư ký + tổng số lần. */
  lastShipment?: UniformShipment | null;
  shipmentCount?: number;
  /** Còn món chờ đổi size ⇒ nhãn "Chờ đổi size". */
  exchanging?: boolean;
  /** Công trường chính (dự án 2 tầng, đông người nhất) + số công trường khác trong cùng yêu cầu. */
  site?: { name: string; others: number };
  /** Công ty của người nhận — nhãn CTD / UNC trên danh sách HC (13/10/2026). */
  company?: "CTD" | "UNC" | null;
  employeeCount?: number;
  totalQty?: number;
  /** Đang quá hạn: chờ ai, bao nhiêu ngày. null = không quá hạn / đã đóng. */
  /** stage: quá hạn xác nhận lần 1 / 2 (3 = sắp tự xác nhận) — chỉ phía thư ký. */
  overdue?: { waitingOn: "HC" | "SECRETARY"; days: number; stage?: 1 | 2 | 3 } | null;
  submittedAt: string | null;
  createdAt: string;
  note: string | null;
  /**
   * Phần HC chốt bớt mà người nhận VẪN còn được cấp (chưa nhận, chưa nằm trong yêu cầu
   * nào đang chờ). null ⇒ không còn gì phải cấp sau — ẩn nhãn.
   */
  followUp?: { quantity: number; employeeKeys: string[] } | null;
  /** "LEGACY_IMPORT" = nhập từ file Excel HC. */
  source?: string;
  lines: Array<{
    id: string;
    employeeKey: string;
    employeeName: string;
    itemId: string;
    qtyRequested: number;
    qtyApproved: number;
    qtyIssued: number;
    status: string;
    /** Nhóm HĐ của người nhận LÚC TẠO yêu cầu — THU_VIEC ⇒ đây là đợt cấp thử việc. */
    employmentGroup?: string | null;
    isExtraRequest?: boolean;
    item?: { name: string; sortOrder: number };
    employeeCode?: string | null;
    size?: { code: string } | null;
  }>;
}

// ─── Kho ─────────────────────────────────────────────────────────────────────

export interface StockBalanceRow {
  itemId: string;
  itemCode: string;
  itemName: string;
  sizeId: string | null;
  sizeCode: string | null;
  quantity: number;
}

export interface StockTransaction {
  id: string;
  itemId: string;
  sizeId: string | null;
  trxType: string;
  quantity: number;
  refType: string | null;
  refId: string | null;
  trxDate: string;
  createdById: string;
  note: string | null;
  item: { code: string; name: string };
  size: { code: string } | null;
  /** Xuất cấp: yêu cầu + người nhận của giao dịch này. */
  request?: { id: string; code: string; employeeName: string } | null;
}

// ─── Chính sách ──────────────────────────────────────────────────────────────

export interface PolicyLine {
  id: string;
  itemId: string;
  quantity: number;
  maxPerItem: number | null;
  item?: { id: string; code: string; name: string };
}

export interface PolicyGroup {
  id: string;
  khoi: string;
  gender: string;
  employmentGroup: string;
  legalEntity: string;
  /** "*" | LT_2Y | GTE_2Y — chính sách cũ chia bậc thâm niên. */
  seniorityTier: string;
  mode: PolicyMode;
  maxTotal: number | null;
  sourceNote: string | null;
  lines: PolicyLine[];
}

export interface UniformPolicy {
  id: string;
  code: string;
  name: string;
  status: PolicyStatus;
  effectiveFrom: string;
  effectiveTo: string | null;
  sourceDoc: string | null;
  confirmedById: string | null;
  confirmedAt: string | null;
  note: string | null;
  basedOnId?: string | null;
  /** Năm tài chính chứa ngày hiệu lực (chỉ có ở API chi tiết). */
  effectiveFiscalYear?: number;
  groups: PolicyGroup[];
  attachments?: PolicyAttachment[];
}

export interface PolicyAttachment {
  id: string;
  fileName: string;
  mimeType: string;
  size: number;
  createdAt: string;
}

/** Nhóm định mức ở dạng nhập liệu (lưới / Excel / AI) — chưa lưu. */
export interface PolicyGroupDraft {
  khoi: string;
  gender: string;
  employmentGroup: string;
  legalEntity: string;
  seniorityTier: string;
  mode: PolicyMode;
  maxTotal: number | null;
  sourceNote: string | null;
  lines: { itemId: string; quantity: number; maxPerItem: number | null }[];
}

// ─── Báo cáo ─────────────────────────────────────────────────────────────────

export interface IssuanceReport {
  fiscalYear: number;
  /** Các năm đã chọn (tăng dần) — 03/10/2026: bộ lọc năm tài chính cho chọn nhiều năm. */
  fiscalYears?: number[];
  /** "FY2027" hoặc "FY2026–FY2027". */
  shortLabel?: string;
  /** false khi chọn cách quãng — kỳ vẫn tính liền từ năm đầu đến năm cuối. */
  contiguous?: boolean;
  label: string;
  from: string;
  to: string;
  issuance: Array<{
    itemId: string;
    itemCode: string;
    itemName: string;
    khoi: string;
    lineCount: number;
    qtyRequested: number;
    qtyApproved: number;
    qtyIssued: number;
  }>;
  stockMovement: Array<{
    itemId: string;
    itemCode: string;
    itemName: string;
    sizeId: string | null;
    trxType: string;
    quantity: number;
  }>;
  balance: StockBalanceRow[];
}

/** Phần còn thiếu của một dòng (BR-32). Không lưu trong DB, luôn tính. */
export function outstandingOf(line: { qtyApproved: number; qtyIssued: number }): number {
  return Math.max(line.qtyApproved - line.qtyIssued, 0);
}

// ─── Tồn kho theo năm tài chính (HC 22/09/2026) ──────────────────────────────

export interface FiscalStockSizeRow {
  sizeId: string | null;
  sizeCode: string | null;
  /** Tồn đầu kỳ — cộng dồn trước ngày đầu năm tài chính. */
  opening: number;
  received: number;
  issued: number;
  /** Nhập − xuất trong năm. */
  balance: number;
  /** Tồn cuối kỳ = đầu kỳ + nhập − xuất. */
  closing: number;
}

export interface FiscalStockItemRow {
  itemId: string;
  itemCode: string;
  itemName: string;
  hasSize: boolean;
  opening: number;
  received: number;
  issued: number;
  balance: number;
  closing: number;
  sizes: FiscalStockSizeRow[];
}

export interface FiscalStockReport {
  fiscalYear: number;
  /** Các năm đã chọn (tăng dần) — 03/10/2026: bộ lọc năm tài chính cho chọn nhiều năm. */
  fiscalYears?: number[];
  /** "FY2027" hoặc "FY2026–FY2027". */
  shortLabel?: string;
  /** false khi chọn cách quãng — kỳ vẫn tính liền từ năm đầu đến năm cuối. */
  contiguous?: boolean;
  label: string;
  from: string;
  to: string;
  items: FiscalStockItemRow[];
  totals: { opening: number; received: number; issued: number; balance: number; closing: number };
  /** Năm tài chính có giao dịch đầu tiên — dựng danh sách chọn FY. */
  firstFiscalYear: number | null;
  /** Nhập / xuất theo tháng (YYYY-MM), đủ 12 tháng của năm tài chính. */
  months: { month: string; received: number; issued: number }[];
  /** Tổng trong năm theo loại giao dịch (ADJUST là ròng, có dấu). */
  byType: Record<string, number>;
}

// ─── "Vừa pass thử việc — còn áo chưa nhận" (việc 9) ─────────────────────────

export interface TopupItemRow {
  itemId: string;
  itemCode: string;
  itemName: string;
  remaining: number;
  /** Size lần gần nhất người này nhận chính món này — null = chưa từng nhận. */
  suggestedSizeId: string | null;
  suggestedSizeCode: string | null;
}

export interface TopupReceivedRow {
  itemName: string;
  sizeCode: string | null;
  quantity: number;
  issuedAt: string;
  /** Ngày giao HC nhập (bỏ trống ⇒ ngày cấp). */
  deliveryDate: string;
  /** Ngày thư ký xác nhận đã nhận — null nếu chưa xác nhận. */
  receivedAt: string | null;
  fiscalYear: number;
  requestId: string;
  requestCode: string;
}

export interface TopupCandidate {
  employeeKey: string;
  code: string | null;
  /** MSNV cũ (file Excel HC). */
  oldCodes: string[];
  fullName: string;
  email: string | null;
  department: string | null;
  /** Chức danh trên Workday (30/10/2026). */
  jobTitle?: string | null;
  khoi: Khoi | null;
  region: Region | null;
  officialDate: string | null;
  /** Ngày onboard (vào làm). */
  hireDate?: string | null;
  /** OFFICIAL = vừa lên chính thức (cấp bù) · PROBATION = mới vào làm (đồ thử việc). */
  stage?: "OFFICIAL" | "PROBATION";
  /** Số ngày kể từ mốc của giai đoạn: ngày chính thức / ngày onboard. */
  daysSincePassed: number | null;
  /** true = đã nhận phần thử việc, cần cấp NỐT. false = pass rồi mà chưa nhận gì. */
  hasIssued: boolean;
  items: TopupItemRow[];
  totalRemaining: number;
  /** Mọi lần đã nhận (mọi năm), mới nhất trước — thường chính là áo thử việc. */
  received: TopupReceivedRow[];
  /** Hồ sơ tạm (file Excel HC) CÙNG TÊN đã nhận đồ — có thể chính người này, HC kiểm tra trước khi cấp. */
  sameNameRecords?: { employeeKey: string; department: string | null; hireDate: string | null; issuedQty: number }[];
  /** Danh sách HC: vào làm đã lâu mà chưa thấy nhận ⇒ HC kiểm tra trước (08/10/2026). */
  needsCheck?: boolean;
  /** Đợt mới nhất trong file Excel HC ghi "CẦN BỔ SUNG" (09/10/2026). */
  fileNeedsMore?: boolean;
}

// ─── Cấp theo đợt (HC) ───────────────────────────────────────────────────────

export interface IssueQueueLine {
  id: string;
  employeeKey: string;
  employeeName: string;
  employeeCode: string | null;
  itemId: string;
  itemName: string;
  itemOrder: number;
  /** Size SẼ TRỪ KHO — size thực cấp nếu HC đã đổi, không thì size đăng ký. */
  sizeId: string | null;
  sizeCode: string | null;
  sizeChanged: boolean;
  status: string;
  isExtraRequest: boolean;
  /** Số còn phải cấp (chưa chốt thì theo số đề xuất). */
  toIssue: number;
}

export interface SiteCommander {
  orgId: string;
  email: string | null;
  name: string | null;
  title: string | null;
  source: "OVERRIDE" | "ORG_MANAGER" | null;
}

export interface IssueQueueRequest {
  id: string;
  code: string;
  status: string;
  secretaryName: string | null;
  submittedAt: string | null;
  /** Đơn vị của người nhận — khoá gom nhóm (một chuyến hàng / một đơn vị). */
  place: string;
  /** asset_orgs.id của đơn vị — khoá để khai chỉ huy trưởng. */
  placeOrgId: string | null;
  /** Chỉ huy trưởng sẽ được CC khi cấp đợt; email null = chưa tìm ra. */
  commander: SiteCommander | null;
  needsApproval: boolean;
  hasPendingExtra: boolean;
  lines: IssueQueueLine[];
}

// ─── Báo cáo xuất hàng (cấp phát) ────────────────────────────────────────────

export interface IssuanceDetailReport {
  fiscalYear: number;
  /** Các năm đã chọn (tăng dần) — 03/10/2026: bộ lọc năm tài chính cho chọn nhiều năm. */
  fiscalYears?: number[];
  /** "FY2027" hoặc "FY2026–FY2027". */
  shortLabel?: string;
  /** false khi chọn cách quãng — kỳ vẫn tính liền từ năm đầu đến năm cuối. */
  contiguous?: boolean;
  label: string;
  from: string;
  to: string;
  places: string[];
  summary: { quantity: number; employees: number; omCount: number; pendingReceipt: number };
  byPlace: { place: string; quantity: number; employees: number; pendingReceipt: number; omCount: number }[];
  byItem: { itemName: string; requested: number; approved: number; issued: number; waiting: number }[];
  bySize: { itemName: string; sizeCode: string | null; quantity: number }[];
  rows: {
    issuedAt: string;
    deliveryDate: string | null;
    omCode: string | null;
    batchNo: number;
    requestCode: string;
    requestId: string;
    employeeName: string;
    employeeCode: string | null;
    place: string;
    khoi: string;
    kind: string;
    itemName: string;
    sizeCode: string | null;
    quantity: number;
    secretaryName: string | null;
    received: boolean;
  }[];
}

// ─── Nhật ký (BR-02) + lịch sử đồng bộ Workday ──────────────────────────────

export type UniformAuditArea = "CATALOG" | "POLICY" | "STOCK" | "EMPLOYEE" | "REQUEST" | "PERMISSION" | "CAMPAIGN";

export const AUDIT_AREA_LABELS: Record<UniformAuditArea, string> = {
  CATALOG: "Danh mục",
  POLICY: "Chính sách",
  STOCK: "Kho",
  EMPLOYEE: "Nhân sự Mắt Bão",
  REQUEST: "Yêu cầu đồng phục onboard",
  PERMISSION: "Phân quyền",
  CAMPAIGN: "Kế hoạch đồng phục khác",
};

export interface UniformAuditLog {
  id: string;
  area: UniformAuditArea;
  action: string;
  entityId: string | null;
  actorId: string | null;
  actorName: string | null;
  before: unknown;
  after: unknown;
  payload: unknown;
  statusCode: number;
  actorEmail: string | null;
  path: string | null;
  ip: string | null;
  durationMs: number | null;
  error: string | null;
  /** Tên dễ đọc của bản ghi bị tác động: mã yêu cầu, chiến dịch › đơn vị, mã phiếu… */
  target: string | null;
  createdAt: string;
}

export interface UniformSyncRun {
  id: string;
  kind: "ORGS" | "EMPLOYEES";
  trigger: "SCHEDULE" | "MANUAL";
  actorId: string | null;
  actorName: string | null;
  startedAt: string;
  finishedAt: string | null;
  ok: boolean;
  totalReceived: number;
  synced: number;
  skipped: number;
  failed: number;
  error: string | null;
  errors: string[] | null;
}

// ─── Cấp phát sinh HC nhập thẳng (20/10/2026) ────────────────────────────────

export type ExtraIssueKind = "EVENT" | "EXTRA";
export const EXTRA_KIND_LABELS: Record<ExtraIssueKind, string> = { EVENT: "Sự kiện", EXTRA: "Cấp thêm" };

export interface ExtraIssue {
  id: string;
  code: string;
  kind: ExtraIssueKind;
  eventName: string | null;
  fiscalYear: number;
  requestDate: string;
  requesterName: string;
  place: string;
  employeeKey: string | null;
  employeeName: string | null;
  employeeCode: string | null;
  employeeOldCode: string | null;
  /** Người nhận của Cấp sự kiện — tuỳ chọn, một hay nhiều người (22/10/2026). */
  recipients: {
    employeeKey: string;
    employeeName: string;
    employeeCode: string | null;
    employeeDepartment: string | null;
    /** Món · size của người này (cấp sự kiện theo người). */
    items: { itemName: string; sizeCode: string | null; quantity: number }[];
  }[];
  issuedAt: string;
  reason: string;
  cancelledAt: string | null;
  cancelReason: string | null;
  createdAt: string;
  lines: {
    id: string;
    quantity: number;
    item: { id: string; name: string; sortOrder: number; hasSize: boolean };
    size: { id: string; code: string } | null;
  }[];
  attachments: { url: string; type: string; filename: string; mimeType: string | null }[];
}

/**
 * Người đã bị huỷ riêng (mọi dòng Đã huỷ / Từ chối) trong một yêu cầu còn chạy — ẩn khỏi danh sách (Thy 18/11/2026).
 * Yêu cầu huỷ cả thì giữ hết để biết đã huỷ những ai.
 */
export function cancelledPeopleOf(lines: Pick<UniformRequestLine, "employeeKey" | "status">[]): Set<string> {
  const closed = (s: string) => s === "CANCELLED" || s === "REJECTED";
  if (lines.every((l) => closed(l.status))) return new Set();
  const keys = new Set(lines.map((l) => l.employeeKey));
  return new Set([...keys].filter((k) => lines.filter((l) => l.employeeKey === k).every((l) => l.status === "CANCELLED")));
}

/** Một lần gửi hàng có ngày + mã OM (19/11/2026) — của P.HC (cấp, gửi size mới) hoặc thư ký (gửi đổi size, trả kho). */
export interface UniformShipment {
  kind: "ISSUE" | "EXCHANGE_BACK" | "EXCHANGE_NEW" | "RETURN";
  by: "HC" | "SECRETARY";
  shipDate: string | null;
  omCode: string | null;
  at: string;
  quantity: number;
  items: string[];
}

export const SHIPMENT_KIND_LABELS: Record<UniformShipment["kind"], string> = {
  ISSUE: "Cấp phát",
  EXCHANGE_BACK: "Gửi đổi size",
  EXCHANGE_NEW: "Gửi size mới",
  RETURN: "Trả kho",
};
export const SHIPMENT_BY_LABELS: Record<UniformShipment["by"], string> = { HC: "HC", SECRETARY: "Thư ký" };
