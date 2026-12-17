/**
 * Zod schema của module đồng phục (zod v4 — phía api).
 *
 * ⚠️ KHÔNG chia sẻ file này với packages/web: web dùng zod v3, api dùng zod v4,
 *    hai major khác nhau (01-codebase-survey.md §1). Phía web khai riêng.
 *
 * Tách khỏi schemas.ts cho gọn — file đó đã 373 dòng và thuộc phần lõi.
 */
import { z } from "zod";
import {
  EMPLOYMENT_GROUP,
  GENDER,
  KHOI,
  LEGAL_ENTITY,
  POLICY_MODE,
  SENIORITY_TIER,
  SCOPE_TYPE,
  STOCK_TRX_TYPE,
  UNIFORM_ROLE,
} from "./lib/uniform-constants";

const cuid = z.string().cuid();
const trimmed = (max: number) => z.string().trim().min(1).max(max);

/** FY hợp lệ — chặn số vô nghĩa lọt vào truy vấn. */
export const fiscalYearSchema = z.coerce.number().int().min(2000).max(2100);

/**
 * Một hoặc NHIỀU năm tài chính: `?fiscalYear=2027` hoặc `?fiscalYear=2026,2027`
 * (03/10/2026: bộ lọc năm tài chính cho chọn nhiều năm). Luôn trả mảng, đã bỏ trùng.
 */
export const fiscalYearListSchema = z.preprocess(
  (v) => (Array.isArray(v) ? v.join(",") : v),
  z.union([z.string(), z.number()]).transform((v, ctx) => {
    const years = [...new Set(String(v).split(",").map((x) => x.trim()).filter(Boolean))].map(Number);
    if (years.length === 0 || years.length > 20 || years.some((y) => !Number.isInteger(y) || y < 2000 || y > 2100)) {
      ctx.addIssue({ code: "custom", message: "Năm tài chính không hợp lệ" });
      return z.NEVER;
    }
    return years;
  }),
);

export const paginationSchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).optional(),
  offset: z.coerce.number().int().min(0).optional(),
});

// ─── Danh mục ────────────────────────────────────────────────────────────────

export const createItemSchema = z.object({
  code: trimmed(50).regex(/^[A-Z0-9_-]+$/, "Mã chỉ gồm chữ HOA, số, gạch ngang, gạch dưới"),
  name: trimmed(200),
  hasSize: z.boolean().default(true),
  unit: trimmed(20).default("cai"),
  sortOrder: z.number().int().min(0).max(9999).default(0),
  isActive: z.boolean().default(true),
  // Giới tính áp dụng. null = cả hai giới (sổ tay, văn phòng phẩm, bảo hộ).
  // Bộ size khác nhau theo cả loại áo lẫn giới tính nên áo phải tách đôi.
  gender: z.enum(GENDER).nullish(),
  // Khối được tick sẵn khi tạo yêu cầu, ví dụ "VP,SITE". Thư ký sửa được.
  autoIncludeKhoi: z
    .string()
    .trim()
    .max(50)
    .regex(/^$|^[A-Z_]+(,[A-Z_]+)*$/, 'Danh sách khối viết dạng "VP,SITE"')
    .default(""),
});

export const updateItemSchema = createItemSchema.partial().omit({ code: true });

export const createSizeSchema = z.object({
  itemId: cuid,
  code: trimmed(20),
  sortOrder: z.number().int().min(0).max(9999).default(0),
  // BR-41: bảng số đo tham chiếu hiển thị cạnh ô chọn size.
  measurementNote: z.string().trim().max(200).nullish(),
});

export const updateSizeSchema = createSizeSchema.partial().omit({ itemId: true });

// ─── Chính sách ──────────────────────────────────────────────────────────────

export const policyLineSchema = z.object({
  itemId: cuid,
  quantity: z.number().int().min(0).max(99),
  maxPerItem: z.number().int().min(0).max(99).nullish(),
});

export const policyGroupSchema = z.object({
  khoi: z.enum(KHOI),
  gender: z.enum(GENDER),
  employmentGroup: z.enum(EMPLOYMENT_GROUP),
  legalEntity: z.enum(LEGAL_ENTITY).default("*"),
  mode: z.enum(POLICY_MODE).default("FIXED_PER_ITEM"),
  maxTotal: z.number().int().min(0).max(99).nullish(),
  sourceNote: z.string().trim().max(500).nullish(),
  lines: z.array(policyLineSchema).min(1),
});

export const createPolicySchema = z.object({
  code: trimmed(50),
  name: trimmed(200),
  effectiveFrom: z.coerce.date(),
  effectiveTo: z.coerce.date().nullish(),
  sourceDoc: z.string().trim().max(100).nullish(),
  note: z.string().trim().max(1000).nullish(),
  groups: z.array(policyGroupSchema).min(1),
}).refine(
  (v) => !v.effectiveTo || v.effectiveTo > v.effectiveFrom,
  { message: "Ngày hết hiệu lực phải sau ngày bắt đầu", path: ["effectiveTo"] },
);

// TOTAL_CAP bắt buộc có trần tổng, nếu không engine không biết lấy gì làm ngân sách.
export const policyGroupRefined = policyGroupSchema.refine(
  (g) => g.mode !== "TOTAL_CAP" || (typeof g.maxTotal === "number" && g.maxTotal > 0),
  { message: "Chế độ trần tổng bắt buộc khai maxTotal > 0", path: ["maxTotal"] },
);

// ─── Nhân viên ───────────────────────────────────────────────────────────────

export const employeeSearchSchema = z.object({
  // BR-33b / OQ-45: tra được bằng email HOẶC mã nhân viên HOẶC họ tên.
  q: z.string().trim().max(100).optional().default(""),
  /** Lọc theo một hay nhiều đơn vị Workday (gồm cả đơn vị con; lặp tham số) — có đơn vị thì không cần gõ q (22/10/2026). */
  department: z.union([z.string(), z.array(z.string())]).optional()
    .transform((v) => (v === undefined ? [] : Array.isArray(v) ? v : [v]).map((d) => d.trim()).filter(Boolean))
    .pipe(z.array(z.string().max(300)).max(30)),
  includeInactive: z.coerce.boolean().optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
}).refine((v) => v.q.length >= 2 || v.department.length > 0, { message: "Nhập ít nhất 2 ký tự", path: ["q"] });

export const employeeKeySchema = z.string().trim().min(3).max(120).regex(
  /^(PA|MB):[A-Za-z0-9_-]+$/,
  "Khoá nhân viên không hợp lệ",
);

export const createExternalEmployeeSchema = z.object({
  code: trimmed(50),
  fullName: trimmed(200),
  email: z.string().trim().email().max(200).nullish(),
  gender: z.enum(GENDER).nullish(),
  khoi: z.enum(KHOI).default("MAT_BAO"),
  orgName: z.string().trim().max(200).nullish(),
  hireDate: z.coerce.date().nullish(),
  endDate: z.coerce.date().nullish(),
  isActive: z.boolean().default(true),
  note: z.string().trim().max(1000).nullish(),
});

export const updateExternalEmployeeSchema = createExternalEmployeeSchema.partial().omit({ code: true });

// ─── Yêu cầu ─────────────────────────────────────────────────────────────────

export const draftLineSchema = z.object({
  employeeKey: employeeKeySchema,
  itemId: cuid,
  sizeId: cuid.nullish(),
  qtyRequested: z.number().int().min(1).max(99),
  /**
   * Cấp phát sinh trong yêu cầu của thư ký — ĐÃ BỎ (Thy 26/10/2026): cấp vượt định mức chỉ còn
   * một đường là HC nhập ở trang Cấp phát sinh (/uniform/extra), không tính vào định mức. Giữ cột
   * để đọc lại các yêu cầu cũ; yêu cầu mới gửi cờ này lên thì bị chặn.
   */
  isExtraRequest: z.literal(false, { error: "Cấp phát sinh không xin qua yêu cầu nữa — Hành chính nhập ở trang Cấp phát sinh" }).default(false),
});

/**
 * Ảnh/video đính kèm — dùng chung định dạng với luồng upload sẵn có của repo
 * (schemas.ts: publicAttachmentSchema). Client upload qua POST /api/upload trước,
 * rồi gửi kèm url + uploadToken ở bước tạo yêu cầu.
 */
/** Chặn ký tự có thể dùng để thoát thư mục hoặc chèn dòng — giống schemas.ts. */
const FILENAME_UNSAFE = /[<>\\/\r\n\0]/;

export const uniformAttachmentSchema = z.object({
  url: z.string().regex(/^\/uploads\/[0-9a-f]{32}$/),
  type: z.enum(["image", "video"]),
  filename: z.string().min(1).max(200).refine(
    (v) => !FILENAME_UNSAFE.test(v),
    "Tên file không hợp lệ",
  ),
  mimeType: z.string().max(100).regex(/^(image|video)\//).optional(),
  sizeBytes: z.number().int().positive().max(20 * 1024 * 1024).optional(),
}).strict();

export const createRequestSchema = z.object({
  fiscalYear: fiscalYearSchema.optional(),
  note: z.string().trim().max(2000).nullish(),
  departmentId: cuid.nullish(),
  // Thư ký chịu trách nhiệm, khi người bấm nút tạo giùm cho người khác
  // (HC 22/09/2026). Bỏ trống ⇒ chính người đang đăng nhập.
  secretaryUserId: cuid.nullish(),
  secretaryName: z.string().trim().max(200).nullish(),
  secretaryEmail: z.string().trim().email("Email thư ký không hợp lệ").max(200).nullish(),
  lines: z.array(draftLineSchema).min(1, "Yêu cầu phải có ít nhất một dòng").max(500),
  attachments: z.array(uniformAttachmentSchema).max(5).optional(),
  uploadToken: z.string().uuid().optional(),
});

export const listRequestsSchema = paginationSchema.extend({
  status: z.string().trim().max(30).optional(),
  fiscalYear: fiscalYearListSchema.optional(),
  mine: z.coerce.boolean().optional(),
  search: z.string().trim().max(100).optional(),
  place: z.string().trim().max(200).optional(),
  khoi: z.enum(KHOI).optional(),
  /** Tương thích bản cũ: có staleDays ⇒ coi như status=OVERDUE. */
  staleDays: z.coerce.number().int().min(1).max(365).optional(),
});

/** HC chốt số lượng. qtyApproved = 0 nghĩa là từ chối dòng, bắt buộc có lý do. */
export const approveLinesSchema = z.object({
  decisions: z.array(z.object({
    lineId: cuid,
    qtyApproved: z.number().int().min(0).max(99),
    rejectReason: z.string().trim().max(500).nullish(),
    /** Size THỰC CẤP khi khác size thư ký đăng ký — kho trừ theo size này. */
    actualSizeId: cuid.nullish(),
    /** Ghi chú khi cấp thay món khác giới (vd "Hết size nữ"). */
    actualNote: z.string().trim().max(300).nullish(),
  })).min(1),
});

/** Một đợt cấp. Đợt bổ sung dùng đúng endpoint này (BR-34). */
export const issueLinesSchema = z.object({
  issues: z.array(z.object({
    lineId: cuid,
    quantity: z.number().int().min(1).max(99),
    note: z.string().trim().max(500).nullish(),
  })).min(1),
  // HC nhập đúng lúc bấm Cấp — hàng rời kho ngày nào, mã OM là gì (Thy chốt
  // 23/09/2026). BẮT BUỘC (28/09/2026): mail báo thư ký và đồng hồ nhắc "đã nhận
  // hàng chưa" đều dựa vào hai giá trị này — thiếu thì không cho cấp.
  deliveryDate: z.coerce.date({ message: "Nhập ngày gửi hàng" }),
  omCode: z.string({ message: "Nhập mã OM của chuyến hàng" }).trim().min(1, "Nhập mã OM của chuyến hàng").max(60),
});

/**
 * CẤP THEO ĐỢT — một chuyến hàng cho một đơn vị: nhiều yêu cầu, MỘT phiếu OM,
 * MỘT ngày gửi (giống Excel HC: cả công trường chung một mã OM).
 */
export const issueBatchSchema = z.object({
  requestIds: z.array(cuid).min(1, "Chọn ít nhất một yêu cầu").max(200),
  omCode: z.string({ message: "Nhập mã OM của chuyến hàng" }).trim().min(1, "Nhập mã OM của chuyến hàng").max(60),
  deliveryDate: z.coerce.date({ message: "Nhập ngày gửi hàng" }),
});

/**
 * Thư ký yêu cầu đổi size SAU KHI đã xác nhận nhận hàng (HC 03/10/2026: xác nhận cho
 * xong xuôi rồi mới đổi). Đổi CẢ DÒNG (mọi cái của món đó).
 */
export const sizeExchangeRequestSchema = z.object({
  exchanges: z
    .array(z.object({ lineId: cuid, toSizeId: cuid, reason: trimmed(300) }))
    .min(1, "Chọn ít nhất một dòng cần đổi size")
    .max(200),
  /**
   * HC ĐỔI NGOÀI HẠN (Thy 07/10/2026): quá exchangeWindowDays() ngày kể từ khi nhận, thư ký không
   * tự đổi được nữa — HC đổi thay khi có lý do chính đáng (đi phép, áo còn tem…). Có trường này ⇒
   * chỉ HC gọi được, bắt buộc lý do.
   */
  overrideReason: z.string().trim().min(5, "Ghi lý do cho đổi ngoài hạn (ít nhất 5 ký tự)").max(500).optional(),
  /** Trả kho / đổi size: thư ký gửi hàng về P.HC bằng phiếu OM nào, ngày nào (18/11/2026). */
  returnOmCode: z.string().trim().max(40).nullish(),
  returnShipDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Ngày gửi hàng không hợp lệ").nullish(),
});

export const confirmReceiptSchema = z.object({
  note: z.string().trim().max(1000).nullish(),
  /**
   * Chốt 30/09/2026: thư ký phải xác nhận đã cho NV mặc thử — bấm "Đã nhận" là
   * chốt size. Mặc định true để client cũ không vỡ; màn hình mới luôn gửi rõ.
   */
  tried: z.boolean().default(true),
  /** Dòng không vừa ⇒ đổi CẢ DÒNG sang size khác thay vì xác nhận. */
  exchanges: z
    .array(z.object({ lineId: cuid, toSizeId: cuid, reason: trimmed(300) }))
    .max(200)
    .default([]),
});

/** HC xử lý một yêu cầu đổi size: đã nhận lại áo cũ + gửi size mới, hoặc không đổi được. */
export const resolveExchangeSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("DONE"),
    omCode: z.string().trim().max(50).nullish(),
    deliveryDate: z.coerce.date().nullish(),
  }),
  z.object({ action: z.literal("REJECT"), reason: trimmed(500) }),
]);

/** Trả kho / chuyển người khác món đã nhận (HC 02/11/2026). Chỉ đồ chưa giặt, còn tag. */
/** Chuyển giao / trả kho / giữ lại (18/11/2026): món của một hay nhiều người, mỗi món một nơi đến. */
export const handbackRequestSchema = z.object({
  items: z
    .array(
      z
        .object({
          lineId: cuid,
          quantity: z.number().int().min(1).max(99),
          action: z.enum(["TRANSFER", "RETURN", "HOLD"]),
          toEmployeeKey: z.string().trim().max(100).nullish(),
        })
        .refine((v) => v.action !== "TRANSFER" || !!v.toEmployeeKey, { message: "Chọn người nhận", path: ["toEmployeeKey"] }),
    )
    .min(1, "Chọn ít nhất một món")
    .max(100),
  reason: trimmed(300),
  unwornConfirmed: z.boolean(),
  /** Trả kho / đổi size: thư ký gửi hàng về P.HC bằng phiếu OM nào, ngày nào (18/11/2026). */
  returnOmCode: z.string().trim().max(40).nullish(),
  returnShipDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Ngày gửi hàng không hợp lệ").nullish(),
});

export const resolveHandbackSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("DONE") }),
  z.object({ action: z.literal("REJECT"), reason: trimmed(500) }),
]);

/** HC xử lý cả bộ một lần thư ký gửi — một mail báo thư ký (02/11/2026). */
export const resolveHandbackBatchSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("DONE"), ids: z.array(cuid).min(1).max(50) }),
  z.object({ action: z.literal("REJECT"), ids: z.array(cuid).min(1).max(50), reason: trimmed(500) }),
]);

export const cancelRequestSchema = z.object({
  reason: trimmed(500),
  /** Huỷ riêng một nhân viên (17/11/2026). Bỏ trống = cả yêu cầu. */
  employeeKey: z.string().trim().min(1).max(100).optional().nullable(),
});

export const resolveCancelSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("APPROVE") }),
  z.object({ action: z.literal("REJECT"), reason: z.string().trim().min(1, "Từ chối bắt buộc ghi lý do").max(500) }),
]);

// ─── Kho ─────────────────────────────────────────────────────────────────────

export const stockMovementSchema = z.object({
  itemId: cuid,
  sizeId: cuid.nullish(),
  quantity: z.number().int().refine((n) => n !== 0, "Số lượng phải khác 0"),
  trxDate: z.coerce.date().optional(),
  note: z.string().trim().max(500).nullish(),
});

export const stockHistorySchema = paginationSchema.extend({
  /** Tìm trong ghi chú (tên nhân viên, số phiếu, mã OM…), tên vật phẩm, size. */
  search: z.string().trim().max(100).optional(),
  itemId: cuid.optional(),
  sizeId: cuid.optional(),
  trxType: z.enum(Object.values(STOCK_TRX_TYPE) as [string, ...string[]]).optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
});

// ─── Điều chỉnh định mức (ngoại lệ) ──────────────────────────────────────────

export const createAdjustmentSchema = z.object({
  employeeKey: employeeKeySchema,
  fiscalYear: fiscalYearSchema,
  itemId: cuid,
  // Dương = cấp thêm ngoài định mức, âm = giảm trừ. Bắt buộc có lý do.
  quantity: z.number().int().min(-99).max(99).refine((n) => n !== 0, "Số lượng phải khác 0"),
  reason: trimmed(500),
  note: z.string().trim().max(1000).nullish(),
});

// ─── Phân quyền ──────────────────────────────────────────────────────────────

export const grantRoleSchema = z.object({
  userId: cuid,
  role: z.enum(Object.values(UNIFORM_ROLE) as [string, ...string[]]),
});

export const grantScopeSchema = z.object({
  userId: cuid,
  scopeType: z.enum(Object.values(SCOPE_TYPE) as [string, ...string[]]),
  scopeValue: trimmed(200),
});

/** HC khai email chỉ huy trưởng cho một đơn vị. email null ⇒ xoá bản khai tay. */
export const siteCommanderSchema = z.object({
  orgId: z.string().trim().min(1, "Thiếu đơn vị"),
  email: z.string().trim().email("Email chỉ huy trưởng không hợp lệ").nullable(),
});

// ─── Phiếu kho ───────────────────────────────────────────────────────────────

export const stockDocumentSchema = z.object({
  docType: z.enum(["RECEIPT", "SUPPLIER_RETURN", "SITE_RETURN", "STOCKTAKE"], { message: "Loại phiếu không hợp lệ" }),
  docDate: z.coerce.date({ message: "Nhập ngày phiếu" }),
  supplierId: cuid.nullish(),
  returnFrom: z.string().trim().max(200).nullish(),
  invoiceNo: z.string().trim().max(60).nullish(),
  note: z.string().trim().max(500).nullish(),
  replacesId: cuid.nullish(),
  /** Có ⇒ huỷ phiếu cũ (replacesId) cùng lúc lập phiếu này. */
  replaceReason: z.string().trim().min(3, "Ghi lý do huỷ phiếu cũ").max(500).nullish(),
  lines: z
    .array(z.object({
      itemId: cuid,
      sizeId: cuid.nullish(),
      quantity: z.number().int().min(0).max(100000).default(0),
      /** Kiểm kê: số đếm thực tế (hệ thống tự tính chênh lệch). */
      countedQty: z.number().int().min(0).max(100000).nullish(),
    }))
    .min(1, "Phiếu chưa có dòng nào")
    .max(500),
});

export const voidStockDocumentSchema = z.object({
  reason: z.string({ message: "Ghi lý do huỷ phiếu" }).trim().min(3, "Ghi lý do huỷ phiếu").max(500),
});

export const supplierSchema = z.object({
  name: z.string({ message: "Nhập tên nhà cung cấp" }).trim().min(2, "Nhập tên nhà cung cấp").max(200),
  taxCode: z.string().trim().max(20).nullish(),
  phone: z.string().trim().max(30).nullish(),
});

// ─── HC lưu bản nháp định mức ────────────────────────────────────────────────

export const savePolicyDraftSchema = z.object({
  name: z.string({ message: "Nhập tên phiên bản" }).trim().min(3, "Nhập tên phiên bản").max(200),
  /** Áp dụng từ năm tài chính nào — server tự tính ngày bắt đầu theo tháng đầu FY. */
  effectiveFiscalYear: z.coerce.number({ message: "Chọn năm tài chính áp dụng" }).int().min(2020).max(2100),
  sourceDoc: z.string().trim().max(200).nullish(),
  note: z.string().trim().max(1000).nullish(),
  groups: z
    .array(z.object({
      khoi: z.enum(KHOI),
      gender: z.enum(GENDER),
      employmentGroup: z.enum(EMPLOYMENT_GROUP),
      legalEntity: z.enum(LEGAL_ENTITY).default("*"),
      seniorityTier: z.enum(SENIORITY_TIER).default("*"),
      mode: z.enum(POLICY_MODE).default("FIXED_PER_ITEM"),
      maxTotal: z.number().int().min(0).max(99).nullish(),
      sourceNote: z.string().trim().max(500).nullish(),
      lines: z.array(z.object({
        itemId: cuid,
        quantity: z.number().int().min(0).max(99).default(0),
        maxPerItem: z.number().int().min(0).max(99).nullish(),
      })).max(50),
    }))
    .min(1, "Bản nháp cần ít nhất một nhóm định mức")
    .max(100),
});

/**
 * Đính kèm của phiếu cấp phát sinh HC nhập: ảnh / video NHƯ uniformAttachmentSchema, cộng PDF (chứng từ —
 * Thy 22/10/2026). Yêu cầu cấp phát sinh của thư ký vẫn dùng uniformAttachmentSchema (chỉ ảnh / video).
 */
export const extraIssueAttachmentSchema = z.object({
  url: z.string().regex(/^\/uploads\/[0-9a-f]{32}$/),
  type: z.enum(["image", "video", "document"]),
  filename: z.string().min(1).max(200).refine((v) => !FILENAME_UNSAFE.test(v), "Tên file không hợp lệ"),
  mimeType: z.string().max(100).regex(/^(image\/|video\/|application\/pdf$)/).optional(),
  sizeBytes: z.number().int().positive().max(20 * 1024 * 1024).optional(),
}).strict().refine((a) => (a.type === "document") === (a.mimeType === "application/pdf"), "Loại tệp đính kèm không khớp");

const extraIssueLineSchema = z.object({
  itemId: z.string().cuid(),
  sizeId: z.string().cuid().nullish(),
  quantity: z.number().int().min(1).max(999),
});

/** Cấp phát sinh HC nhập thẳng (20/10/2026): Sự kiện / Cấp thêm — trừ kho ngay, không tính định mức. */
export const createExtraIssueSchema = z.object({
  /** HC chọn bằng radio (Thy 22/10/2026 — thay cho tự suy theo ô người sử dụng). */
  kind: z.enum(["EVENT", "EXTRA"], { error: "Chưa chọn loại phát sinh" }),
  eventName: z.string().trim().max(200).nullish(),
  requestDate: z.coerce.date(),
  requesterName: z.string().trim().min(1, "Chưa nhập người yêu cầu").max(200),
  place: z.string().trim().max(300).optional().default(""),
  /** Cấp sự kiện: nhiều đơn vị tổ chức (22/10/2026) — có thì thay cho `place`. */
  places: z.array(z.string().trim().min(1).max(300)).max(30, "Tối đa 30 đơn vị một phiếu").optional(),
  employeeKey: z.string().trim().max(100).nullish(),
  /**
   * Người nhận của Cấp sự kiện — tuỳ chọn, một hay nhiều người, kèm món · size của TỪNG người (22/10/2026).
   * Kho trừ = các dòng `lines` (món ngoài danh sách, vd áo dự phòng) + món của mọi người nhận.
   */
  recipients: z.array(z.object({
    employeeKey: z.string().trim().min(1).max(100),
    items: z.array(extraIssueLineSchema).max(10).default([]),
  })).max(300, "Tối đa 300 người nhận một phiếu").optional(),
  issuedAt: z.coerce.date(),
  reason: z.string().trim().min(1, "Chưa nhập lý do").max(1000),
  lines: z.array(extraIssueLineSchema).max(30).default([]),
  attachments: z.array(extraIssueAttachmentSchema).max(5).optional(),
  uploadToken: z.string().uuid().optional(),
})
  .refine((v) => v.place.length > 0 || (v.places?.length ?? 0) > 0, { message: "Chưa nhập phòng ban / site / đơn vị", path: ["place"] })
  .refine((v) => v.lines.length > 0 || (v.recipients ?? []).some((r) => r.items.length > 0), { message: "Chưa có món nào để cấp", path: ["lines"] });

export const cancelExtraIssueSchema = z.object({
  reason: z.string().trim().min(1, "Huỷ phiếu phải ghi lý do").max(500),
});
