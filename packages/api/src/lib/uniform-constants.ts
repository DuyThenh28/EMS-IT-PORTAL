/**
 * Hằng số của module đồng phục.
 *
 * Repo chỉ có duy nhất 1 enum Prisma (UploadFinalizationStatus) — convention là
 * dùng String + hằng số trong lib/, đúng cách `User.role` đang làm. Giữ nguyên.
 *
 * ❌ KHÔNG đặt con số định mức ở file này (BR-12). Định mức chỉ nằm trong bảng
 *    uniform_policy_lines, nhập bằng dữ liệu, không sửa code không deploy lại.
 */

// ─── Chiều tra cứu định mức (05-policy-data.md §3) ───────────────────────────

/** Khối. VP = văn phòng · SITE = công trường Coteccons · MAT_BAO = NSDA thuê ngoài. */
export const KHOI = ["VP", "SITE", "MAT_BAO"] as const;
export type Khoi = (typeof KHOI)[number];

export const GENDER = ["NAM", "NU"] as const;
export type Gender = (typeof GENDER)[number];

/**
 * Nhóm hợp đồng. OQ-29 hỏi HC còn nhóm nào khác (thời vụ, CTV, thực tập) không —
 * chưa có câu trả lời, nên chỉ khai 2 nhóm mà bảng định mức thật sự đang dùng.
 * // TODO(BUSINESS): OQ-29 — bổ sung nhóm mới khi HC xác nhận.
 */
export const EMPLOYMENT_GROUP = ["THU_VIEC", "CHINH_THUC"] as const;
export type EmploymentGroup = (typeof EMPLOYMENT_GROUP)[number];

/**
 * Bậc thâm niên — chiều thứ tư của bảng tra, chỉ chính sách CŨ dùng tới.
 *
 * ✅ OQ-23 GIẢI QUYẾT 22/09/2026: Thông báo 2430/2024 chia CBNV Nam làm hai bậc:
 *      thâm niên < 2 năm  → VP 05 áo (tối đa 03 sơ mi) · CT 06 áo (tối đa 04 sơ mi)
 *      thâm niên >= 2 năm → "Đăng ký theo nhu cầu và không quá 03 áo (tối đa 02 sơ mi)"
 *    BẢNG-A của HC chỉ có bậc dưới. Bậc trên vẫn phải có trong hệ thống, nếu không
 *    người thâm niên sẽ được tính định mức cao gấp đôi thực tế ở dữ liệu FY2025.
 *
 *    Quy định mới HR-RE.1400 (07/2025) BỎ bậc thâm niên — các nhóm của chính sách
 *    mới đều để "*".
 *
 * "*" = không phân biệt thâm niên (áp cho mọi bậc).
 */
export const SENIORITY_TIER = ["*", "LT_2Y", "GTE_2Y"] as const;
export type SeniorityTier = (typeof SENIORITY_TIER)[number];

/** Mốc chia bậc thâm niên, tính bằng năm kể từ ngày vào làm. */
export const SENIORITY_THRESHOLD_YEARS = 2;

/**
 * Khối MAT_BAO tính theo THỜI GIAN LÀM VIỆC, không theo hợp đồng thử việc.
 * Công văn 2472/2024: đủ 01 tháng nhận đợt 1, đủ 03 tháng đạt tổng định mức.
 * Chưa đủ 01 tháng ⇒ CHƯA phát sinh định mức (khác với "định mức bằng 0").
 */
export const MAT_BAO_FIRST_MONTHS = 1;
export const MAT_BAO_FULL_MONTHS = 3;

/** Pháp nhân. "*" = áp cho mọi pháp nhân. Unicons dùng chung định mức (VB-3 mục II). */
export const LEGAL_ENTITY = ["*", "CTD", "UNC"] as const;
export type LegalEntity = (typeof LEGAL_ENTITY)[number];

// ─── Miền (HC 22/09/2026) ────────────────────────────────────────────────────

/**
 * Miền của đơn vị công tác. HC muốn thấy trường này trên hồ sơ nhân viên khi
 * tạo yêu cầu.
 *
 * ⚠️ `asset_employees` KHÔNG có trường miền nào (04-employee-data-source.md §3
 *    liệt kê đủ 21 field). HC 22/09/2026 chốt "miền dựa vào BU", nên miền được
 *    SUY RA từ `AssetOrg.businessUnit` qua bảng `uniform_bu_regions` — xem
 *    lib/uniform-region.ts. Không tra được ⇒ null, hiển thị "—", KHÔNG chặn gì:
 *    miền chỉ để xem và lọc, không tham gia công thức tính định mức.
 */
export const REGION = ["BAC", "TRUNG", "NAM"] as const;
export type Region = (typeof REGION)[number];

export const REGION_LABELS: Record<Region, string> = {
  BAC: "Miền Bắc",
  TRUNG: "Miền Trung",
  NAM: "Miền Nam",
};

export function isRegion(value: string): value is Region {
  return (REGION as readonly string[]).includes(value);
}

// ─── Danh mục tự động tick theo khối (HC 22/09/2026) ─────────────────────────

/**
 * `UniformItem.autoIncludeKhoi` là danh sách khối ngăn cách bằng dấu phẩy, ví dụ
 * "VP,SITE". Khi thư ký chọn một nhân viên, các món có khối của người đó trong
 * danh sách này được TICK SẴN — thư ký vẫn bỏ tick được.
 *
 * HC 22/09: sổ tay cả VP lẫn Site; văn phòng phẩm CHỈ khối VP, Site thư ký tự mua.
 */
export function parseAutoIncludeKhoi(raw: string | null | undefined): Khoi[] {
  if (!raw) return [];
  return raw
    .split(",")
    .map((part) => part.trim().toUpperCase())
    .filter((part): part is Khoi => (KHOI as readonly string[]).includes(part));
}

export function isAutoIncludedFor(raw: string | null | undefined, khoi: Khoi | null): boolean {
  if (!khoi) return false;
  return parseAutoIncludeKhoi(raw).includes(khoi);
}

// ─── Chính sách ──────────────────────────────────────────────────────────────

export const POLICY_STATUS = ["DRAFT", "ACTIVE", "ARCHIVED"] as const;
export type PolicyStatus = (typeof POLICY_STATUS)[number];

/**
 * Hai cách đọc bảng định mức. Engine chạy được cả hai; DỮ LIỆU quyết định dùng cái nào.
 *   FIXED_PER_ITEM  cố định theo món: đã cấp[thun] ≤ 2 VÀ đã cấp[sơ mi] ≤ 3
 *   TOTAL_CAP       trần tổng + trần phụ: tổng đã cấp ≤ 5 VÀ đã cấp[sơ mi] ≤ 3
 *
 * ✅ OQ-26 GIẢI QUYẾT 22/09/2026 — câu trả lời KHÁC NHAU theo từng chính sách,
 *    và cả hai đều đọc thẳng từ cách văn bản gốc diễn đạt:
 *
 *    Chính sách CŨ (Thông báo 2430/2024) viết dạng TỔNG kèm trần phụ:
 *      "05 áo (tối đa 03 áo sơ mi)" · "06 áo (tối đa 04 áo sơ mi)"
 *      "Đăng ký theo nhu cầu và không quá 03 áo (tối đa 02 áo sơ mi)"
 *      ⇒ các nhóm CBNV Nam chính thức dùng TOTAL_CAP.
 *
 *    Chính sách MỚI (HR-RE.1400 rev 01) liệt kê SỐ RỜI từng món:
 *      "1 áo thun / 1 áo sơ mi" · "2 áo thun / 3 áo sơ mi"
 *      ⇒ toàn bộ dùng FIXED_PER_ITEM. Không còn chữ "tối đa" nào.
 *
 *    Công văn 2472 (Mắt Bão) ghi rõ cơ cấu "02 sơ mi & 02 thun" ⇒ FIXED_PER_ITEM.
 */
export const POLICY_MODE = ["FIXED_PER_ITEM", "TOTAL_CAP"] as const;
export type PolicyMode = (typeof POLICY_MODE)[number];

export const DEFAULT_POLICY_MODE: PolicyMode = "FIXED_PER_ITEM";

/**
 * Chọn chính sách nào cho một nhân viên trong một năm tài chính.
 *
 * ✅ OQ-31 ĐÃ GỠ — họp HC 21/09/2026 (ảnh ghi chép): "Trước 1/7/25 chính sách cũ,
 *    sau 1/7/25 theo chính sách mới; [thường niên] luôn theo chính sách mới."
 *
 *    ⇒ BY_FISCAL_YEAR cho đúng kết quả đó mà không cần chiều "ngày onboard":
 *        FY2025 (01/07/2024–30/06/2025)  → chính sách cũ
 *        FY2026 (01/07/2025–30/06/2026)  → chính sách mới
 *        FY2027 trở đi                    → chính sách mới
 *      Mốc đổi chính sách 01/07/2025 trùng đúng ranh giới năm tài chính, nên
 *      "onboard trước/sau 01/07/2025" (cách HC đặt tên hai bảng) và "FY nào"
 *      cho cùng một đáp án ở lần cấp đầu tiên, còn các năm sau đều là chính sách mới.
 *
 *   BY_HIRE_DATE giữ lại phòng khi HC đổi ý sang "áp vĩnh viễn theo ngày onboard".
 *
 * ✅ 01/10/2026 (Thy, đối chiếu file HC "UNC - DONG PHUC - MASTER") — mặc định
 *    HIRE_DATE_TRANSITION: BY_FISCAL_YEAR sai ở NĂM CHUYỂN TIẾP. Người vào làm trước
 *    01/07/2025 được HC cấp trong FY2026 theo bảng CŨ (nam công trường 3 thun + 3
 *    sơ mi, Mắt Bão 2 + 2), không phải bảng mới (2 + 3).
 *        vào làm trước 01/07/2025 · FY2026        → chính sách cũ
 *        vào làm từ 01/07/2025    · FY2026        → chính sách mới
 *        mọi người                · FY2027 trở đi → chính sách mới (thường niên)
 *    Tức: chính sách có hiệu lực lúc onboard được giữ thêm đúng MỘT năm tài chính
 *    ngay sau khi nó hết hiệu lực; sau đó theo năm tài chính.
 */
export const POLICY_RESOLUTION_STRATEGY = ["HIRE_DATE_TRANSITION", "BY_FISCAL_YEAR", "BY_HIRE_DATE"] as const;
export type PolicyResolutionStrategy = (typeof POLICY_RESOLUTION_STRATEGY)[number];

// ─── Hiện trạng cấp phát ─────────────────────────────────────────────────────

/**
 * Hiện trạng cấp phát của một nhân viên trong một năm tài chính.
 * HC yêu cầu đích danh ba nhóm này (họp 21/09/2026: "hiện trạng cấp phát —
 * đủ, cần bs, cấp dư"), cộng nhóm "chưa cấp" để lọc người chưa nhận gì.
 *
 * Đây là thứ HC dùng để trả lời câu hỏi vận hành hằng ngày: ai còn thiếu áo?
 */
/**
 * Món tính GỘP thành "tổng số áo" giống file Excel HC (Thy 09/10/2026: HC dùng file để lưu lên phần mềm —
 * file đếm tổng áo, vd 1 thun + 4 sơ mi = 5 là đủ). Sổ tay, VPP vẫn tính riêng từng món.
 */
export function isShirtItem(itemCode: string): boolean {
  return /^(THUN|SOMI)_/i.test(itemCode);
}

export const FULFILLMENT_STATUS = {
  CHUA_CAP:     "CHUA_CAP",     // chưa nhận món nào trong FY
  CAN_BO_SUNG:  "CAN_BO_SUNG",  // đã nhận một phần, còn thiếu
  DU:           "DU",           // đã nhận đủ định mức
  CAP_DU:       "CAP_DU",       // đã nhận vượt định mức — cần HC kiểm tra
} as const;
export type FulfillmentStatus = (typeof FULFILLMENT_STATUS)[keyof typeof FULFILLMENT_STATUS];

export const FULFILLMENT_LABELS: Record<FulfillmentStatus, string> = {
  CHUA_CAP:    "Chưa cấp",
  CAN_BO_SUNG: "Cần bổ sung",
  DU:          "Đủ",
  CAP_DU:      "Cấp dư",
};

// ─── Trạng thái (business spec Mục 6) ────────────────────────────────────────

export const REQUEST_STATUS = {
  DRAFT:            "DRAFT",
  SUBMITTED:        "SUBMITTED",
  IN_PROGRESS:      "IN_PROGRESS",
  PARTIALLY_ISSUED: "PARTIALLY_ISSUED",
  COMPLETED:        "COMPLETED",
  CLOSED:           "CLOSED",
  CANCELLED:        "CANCELLED",
} as const;
export type RequestStatus = (typeof REQUEST_STATUS)[keyof typeof REQUEST_STATUS];

export const LINE_STATUS = {
  PENDING:          "PENDING",
  APPROVED:         "APPROVED",
  REJECTED:         "REJECTED",
  PARTIALLY_ISSUED: "PARTIALLY_ISSUED",
  FULLY_ISSUED:     "FULLY_ISSUED",
  RECEIVED:         "RECEIVED",
  CANCELLED:        "CANCELLED",
  // Thư ký cho NV thử, không vừa ⇒ báo đổi size; chờ HC nhận lại áo cũ + gửi size mới.
  EXCHANGE_PENDING: "EXCHANGE_PENDING",
} as const;
export type LineStatus = (typeof LINE_STATUS)[keyof typeof LINE_STATUS];

/** Dòng đã chốt xong, không còn chờ cấp nữa. */
export const LINE_TERMINAL_STATUSES: readonly LineStatus[] = [
  LINE_STATUS.RECEIVED,
  LINE_STATUS.REJECTED,
  LINE_STATUS.CANCELLED,
];

/** Dòng còn chiếm định mức ở dạng "đang chờ" (BR-23 `dang_cho`). */
export const LINE_PENDING_STATUSES: readonly LineStatus[] = [
  LINE_STATUS.PENDING,
  LINE_STATUS.APPROVED,
  LINE_STATUS.PARTIALLY_ISSUED,
];

// ─── Kho (BR-51) ─────────────────────────────────────────────────────────────

export const STOCK_TRX_TYPE = {
  RECEIPT: "RECEIPT", // nhập kho
  ISSUE:   "ISSUE",   // xuất cấp
  RETURN:  "RETURN",  // nhận lại từ công trường / nhân viên
  ADJUST:  "ADJUST",  // điều chỉnh kiểm kê
  SUPPLIER_RETURN: "SUPPLIER_RETURN", // trả nhà cung cấp (giảm tồn)
  VOID:    "VOID",    // huỷ phiếu — giao dịch đảo ngược, số có dấu như ADJUST
} as const;
export type StockTrxType = (typeof STOCK_TRX_TYPE)[keyof typeof STOCK_TRX_TYPE];

/** Loại giao dịch làm GIẢM tồn — quantity bắt buộc âm. */
export const STOCK_OUTBOUND_TYPES: readonly StockTrxType[] = [STOCK_TRX_TYPE.ISSUE, STOCK_TRX_TYPE.SUPPLIER_RETURN];

/** Loại phiếu kho — mỗi loại quyết định chiều của giao dịch sinh ra. */
export const STOCK_DOC_TYPE = {
  RECEIPT: "RECEIPT",                 // nhập từ nhà cung cấp — tăng tồn
  SUPPLIER_RETURN: "SUPPLIER_RETURN", // trả nhà cung cấp — giảm tồn
  SITE_RETURN: "SITE_RETURN",         // nhận lại từ công trường / nhân viên — tăng tồn
  STOCKTAKE: "STOCKTAKE",             // kiểm kê — nhập số ĐẾM THỰC TẾ, hệ thống tự điều chỉnh chênh lệch
} as const;
export type StockDocType = (typeof STOCK_DOC_TYPE)[keyof typeof STOCK_DOC_TYPE];

// ─── Vai trò của module ──────────────────────────────────────────────────────

/**
 * ⚠️ KHÔNG dùng User.extraRoles cho các giá trị này.
 * middleware/auth.ts:24 lọc extraRoles qua VALID_ROLES (6 giá trị cứng) và
 * api-proxy-policy.ts:3 lọc lần nữa qua VALID_PROXY_ROLES — giá trị lạ bị loại bỏ
 * IM LẶNG, không báo lỗi. Vai trò đồng phục vì vậy nằm ở bảng
 * uniform_role_assignments, đọc qua lib/uniform-authz.ts.
 */
export const UNIFORM_ROLE = {
  SECRETARY: "SECRETARY", // thư ký: tạo yêu cầu, xác nhận đã nhận
  HC:        "HC",        // hành chính: chốt số lượng, cấp phát, quản lý kho
  ADMIN:     "ADMIN",     // quản trị: chính sách, danh mục, phân quyền
  MANAGER:   "MANAGER",   // chỉ xem báo cáo trong phạm vi
  // Tuyển dụng (HC 12/10/2026): như thư ký nhưng chỉ cho NGƯỜI MỚI khối văn phòng đang thử việc.
  // Phạm vi tự động = mọi đơn vị khối VP (không gán tay). Lên chính thức ⇒ thư ký / admin phòng ban tạo.
  RECRUITER: "RECRUITER",
  // Trưởng phòng Hành chính (Thy 27/10/2026): XEM mọi thứ HC xem, không sửa gì; nhận mail CC các mốc
  // của yêu cầu (gửi HC, cấp phát, đã nhận, tự xác nhận) — không nhận mail việc của HC.
  HC_HEAD: "HC_HEAD",
} as const;
export type UniformRole = (typeof UNIFORM_ROLE)[keyof typeof UNIFORM_ROLE];

export const SCOPE_TYPE = {
  ALL:       "ALL",       // thấy toàn bộ nhân viên
  ORG:       "ORG",       // theo AssetOrg.id
  DEPT_NAME: "DEPT_NAME", // theo AssetEmployee.department (text)
  PROJECT:   "PROJECT",   // cả dự án Workday — khoá lib/uniform-project.ts, mở thành ORG lúc nạp quyền
} as const;
export type ScopeType = (typeof SCOPE_TYPE)[keyof typeof SCOPE_TYPE];

// ─── Vỏ Request (D1) ─────────────────────────────────────────────────────────

/**
 * Category cố định của Request vỏ. Dùng để lọc yêu cầu đồng phục ra/vào khỏi
 * hàng đợi ticket chung. ❌ Không bao giờ set slaDeadline trên Request vỏ —
 * sla.worker.ts lọc theo `slaDeadline: { lte: now }` nên bản ghi null không bị quét.
 */
export const UNIFORM_REQUEST_CATEGORY = "UNIFORM";

/**
 * Nhân viên trong file HC chưa có mã ("Chưa cập nhật") vẫn được nhập lịch sử cấp
 * phát — giữ chỗ bằng mã nội bộ có tiền tố này, hiển thị là "Chưa cập nhật" cho
 * tới khi đối chiếu được mã thật (prisma/import-uniform-legacy.ts).
 */
export const NO_CODE_PREFIX = "CCN-";
export function isPlaceholderCode(code: string | null | undefined): boolean {
  return !!code && code.startsWith(NO_CODE_PREFIX);
}
export const UNIFORM_REQUEST_SOURCE = "UNIFORM_MODULE";

export const REQUEST_SOURCE = {
  PORTAL:        "PORTAL",
  LEGACY_IMPORT: "LEGACY_IMPORT",
  // Hệ thống tự tạo khi HC duyệt CHUYỂN đồ chưa dùng của người nghỉ cho người mới (02/11/2026).
  TRANSFER:      "TRANSFER",
} as const;

// ─── Cấu hình đọc từ biến môi trường (BR-12: không hardcode) ────────────────

/**
 * Người mới vào làm quá số ngày này mà app chưa thấy đã nhận đồ thử việc ⇒ tách sang nhóm "HC kiểm tra
 * trước" (văn phòng thường phát ngày đầu đi làm, có khi không ghi vào file). Thy 08/10/2026.
 */
export function newHireCheckDays(): number {
  const n = Number(process.env.UNIFORM_NEW_HIRE_CHECK_DAYS ?? "");
  return Number.isInteger(n) && n >= 1 && n <= 180 ? n : 14;
}

function readIntEnv(name: string, fallback: number, min: number, max: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed < min || parsed > max) return fallback;
  return parsed;
}

/** Tháng bắt đầu năm tài chính (BR-10: 01/07). Cấu hình, không hardcode. */
export function fiscalYearStartMonth(): number {
  return readIntEnv("UNIFORM_FY_START_MONTH", 7, 1, 12);
}

/** Số ngày chờ trước khi gửi email nhắc, lặp lại mỗi chừng đó ngày (BR-36). */
export function reminderIntervalDays(): number {
  return readIntEnv("UNIFORM_REMINDER_DAYS", 3, 1, 90);
}

/**
 * Số giờ trừ đi cho khâu giao hàng trước khi bắt đầu tính giờ nhắc.
 *
 * ✅ Gỡ phần "không tính những ngày đang vận chuyển" của BR-36 — họp HC 21/09/2026:
 *    "nhắc lại mail 3 ngày/lần, trừ 24h giao hàng".
 * ✅ Thy chốt 23/09/2026 nâng lên 72h (3 ngày): hàng đi công trường tỉnh mất
 *    2–3 ngày, 24h là quá ngắn. Cộng chu kỳ nhắc 3 ngày ⇒ lần nhắc đầu rơi vào
 *    ngày thứ 6 kể từ ngày HC ghi là gửi hàng.
 *    Sau khi HC cấp hàng, cho 24h để hàng tới nơi rồi mới bắt đầu đếm ngày nhắc
 *    thư ký xác nhận. Không có khoảng đệm này, thư ký bị nhắc ngay hôm hàng còn
 *    trên đường.
 */
export function deliveryGraceHours(): number {
  return readIntEnv("UNIFORM_DELIVERY_GRACE_HOURS", 72, 0, 720);
}

/**
 * HẠN XÁC NHẬN NHẬN HÀNG — đếm theo ngày lịch giờ VN, từ NGÀY GỬI HÀNG HC nhập (D):
 *   HC 20/11/2026 (HDSD bản HC sửa): xác nhận trong 12 ngày (hết ngày D+12); ngày 13 nhắc lần 1, ngày 14 nhắc
 *   lần 2; hết ngày 14 vẫn chưa ⇒ HỆ THỐNG TỰ XÁC NHẬN (sáng D+15), đóng yêu cầu, báo thư ký, HC, chỉ huy trưởng.
 *   · hạn = ngày gửi + UNIFORM_RECEIPT_DUE_DAYS (12). Qua hạn ⇒ mail "quá hạn lần 1" cho thư ký.
 *   · thêm UNIFORM_OVERDUE_SECOND_DAYS (1) ngày ⇒ "quá hạn lần 2" (cũng chỉ gửi thư ký).
 *   · thêm UNIFORM_AUTO_CONFIRM_DAYS (1) ngày ⇒ tự xác nhận. (Trước 20/11/2026: 7 / 3 / 2.)
 * Thay cho chu kỳ "nhắc mỗi 3 ngày, trừ 72h vận chuyển" (23/09/2026) ở phía thư ký.
 */
/**
 * Nhìn trước bao nhiêu ngày để lấy NGƯỜI SẮP VÀO LÀM từ Workday (Thy 12/10/2026): khối VP phải cấp áo,
 * sổ tay ngay ngày onboard ⇒ cần biết trước. Job 05:00 và lượt mỗi giờ đọc Workday "tính tới" hôm nay + N ngày.
 * 16/11/2026 (Thy): Tuyển dụng nhập hire là có MSNV ngay (kể cả Hire chưa duyệt xong — đã thử EE26004494) ⇒ lấy
 * người đó LUÔN, không chờ gần ngày onboard: mặc định 365 ngày (coi như không giới hạn). Trước đây 14.
 */
export function upcomingHireDays(): number {
  return readIntEnv("UNIFORM_UPCOMING_HIRE_DAYS", 365, 0, 730);
}

export function receiptDueDays(): number {
  return readIntEnv("UNIFORM_RECEIPT_DUE_DAYS", 12, 1, 90);
}
export function overdueSecondDays(): number {
  return readIntEnv("UNIFORM_OVERDUE_SECOND_DAYS", 1, 1, 90);
}
export function autoConfirmDays(): number {
  return readIntEnv("UNIFORM_AUTO_CONFIRM_DAYS", 1, 1, 90);
}

/**
 * Được yêu cầu đổi size trong bao nhiêu ngày kể từ khi thư ký xác nhận đã nhận
 * (HC 03/10/2026: xác nhận nhận hàng trước, đổi size sau). Quá hạn ⇒ không đổi —
 * áo đã mặc lâu, tránh đổi tràn lan.
 * HC 29/10/2026: rút từ 30 xuống 7 ngày; HC 19/11/2026: còn 3 ngày — chỉ đổi áo chưa giặt, chưa rách, lý do chật / rộng
 * hoặc lỗi nhà sản xuất (thư ký tick cam kết ở hộp Yêu cầu đổi size).
 */
export function exchangeWindowDays(): number {
  return readIntEnv("UNIFORM_EXCHANGE_DAYS", 3, 1, 365);
}

/** Mặc định HIRE_DATE_TRANSITION — xem ghi chú ở POLICY_RESOLUTION_STRATEGY. */
export function policyResolutionStrategy(): PolicyResolutionStrategy {
  const raw = (process.env.UNIFORM_POLICY_STRATEGY ?? "").trim().toUpperCase();
  return (POLICY_RESOLUTION_STRATEGY as readonly string[]).includes(raw)
    ? (raw as PolicyResolutionStrategy)
    : "HIRE_DATE_TRANSITION";
}

/**
 * Nhân viên không có ngày chính thức trong hệ thống thì coi là gì? (OQ-33)
 * ✅ Chốt 30/09/2026 (Thy): "NV phải có ngày chính thức mới được tính cấp thêm áo"
 *    ⇒ mặc định THU_VIEC — chỉ được định mức thử việc, chưa có phần cấp bù chính thức.
 * Biến môi trường vẫn giữ để đổi nhanh nếu dữ liệu Workday production khác dự kiến.
 */
export function employmentGroupWhenNoOfficialDate(): EmploymentGroup | null {
  const raw = (process.env.UNIFORM_NO_OFFICIAL_DATE_GROUP ?? "").trim().toUpperCase();
  if (raw === "CHINH_THUC") return "CHINH_THUC";
  if (raw === "UNKNOWN") return null; // chặn lại, bắt HC xử lý từng ca
  return "THU_VIEC";
}

/**
 * Món "cùng loại khác giới" — THUN_NAM ↔ THUN_NU (Thy 13/10/2026): nữ hết size thì HC cấp thay thun nam.
 * Cùng gốc mã (bỏ hậu tố _NAM / _NU) ⇒ thay được cho nhau.
 */
export const garmentBase = (code: string) => code.replace(/_(NAM|NU)$/, "");
export const isSubstituteItem = (a: string, b: string) => a !== b && /_(NAM|NU)$/.test(a) && /_(NAM|NU)$/.test(b) && garmentBase(a) === garmentBase(b);
