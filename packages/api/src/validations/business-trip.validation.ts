import { z } from "zod";

// Helper chuẩn hóa chuỗi rỗng / whitespace thành null để tránh lỗi Invalid Date hoặc enum rỗng
const emptyStringToNull = (val: unknown) => {
  if (val === "" || val === undefined) return null;
  if (typeof val === "string" && !val.trim()) return null;
  return val;
};

function getVnTodayDate(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh" }).format(new Date());
}

function addTemporalTripIssues(
  data: { itineraries?: Array<{ departureTime: string }>; stays?: Array<{ checkInDate: string; checkOutDate: string }> },
  ctx: z.RefinementCtx
) {
  const minimumDeparture = Date.now() - 2 * 60 * 1000;
  for (const [index, itinerary] of (data.itineraries || []).entries()) {
    const departure = Date.parse(itinerary.departureTime);
    if (!Number.isNaN(departure) && departure <= minimumDeparture) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Giờ khởi hành Chặng ${index + 1} phải sau thời điểm hiện tại`,
        path: ["itineraries", index, "departureTime"],
      });
    }
  }

  const today = getVnTodayDate();
  for (const [index, stay] of (data.stays || []).entries()) {
    if (stay.checkInDate.slice(0, 10) < today) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Ngày nhận phòng không được trước ngày hôm nay",
        path: ["stays", index, "checkInDate"],
      });
    }
    if (stay.checkOutDate < stay.checkInDate) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Ngày Check-out phải sau hoặc cùng ngày Check-in",
        path: ["stays", index, "checkOutDate"],
      });
    }
  }
}

function findInvalidReturnFlight(
  itineraries: Array<{
    departureTime: string;
    isReturnTrip?: boolean;
    passengerEmails?: string[];
  }>
): { index: number; message: string } | null {
  if (!itineraries || itineraries.length < 2) return null;
  const outboundLegs = itineraries
    .map((it, idx) => ({ it, idx, time: new Date(it.departureTime).getTime() }))
    .filter((x) => !x.it.isReturnTrip && !isNaN(x.time));

  if (outboundLegs.length === 0) return null;

  for (let i = 0; i < itineraries.length; i++) {
    const leg = itineraries[i];
    if (!leg.isReturnTrip) continue;
    const retTime = new Date(leg.departureTime).getTime();
    if (isNaN(retTime)) continue;

    const retPax = (leg.passengerEmails || []).map((e) => e.trim().toLowerCase()).filter(Boolean);
    const matchingOutbounds = outboundLegs.filter((o) => {
      const outPax = (o.it.passengerEmails || []).map((e) => e.trim().toLowerCase()).filter(Boolean);
      if (retPax.length === 0 || outPax.length === 0) return true;
      return retPax.some((e) => outPax.includes(e));
    });

    const compareOutbounds = matchingOutbounds.length > 0 ? matchingOutbounds : [outboundLegs[0]];
    const earliestOutTime = Math.min(...compareOutbounds.map((o) => o.time));
    if (retTime <= earliestOutTime) {
      return {
        index: i,
        message: `Thời gian khởi hành chiều về (Chặng ${i + 1}) phải sau chiều đi tương ứng`,
      };
    }
  }
  return null;
}

// Helper chặn các scheme nguy hiểm (XSS qua javascript:, vbscript:, data:text/html)
const isSafeFileUrl = (val: string | null | undefined): boolean => {
  if (!val) return true;
  const trimmed = val.trim().toLowerCase();
  if (
    trimmed.startsWith("javascript:") ||
    trimmed.startsWith("vbscript:") ||
    trimmed.startsWith("data:text/html") ||
    trimmed.startsWith("data:image/svg")
  ) {
    return false;
  }
  return true;
};

export const btRegionSchema = z.enum(["NORTH", "CENTRAL", "SOUTHERN", "ABROAD"]);
export const btTransportSchema = z.enum(["FLIGHTS"]);
export const btTicketClassSchema = z.enum(["ECONOMY", "BUSINESS"]);
export const btStayTypeSchema = z.enum(["PUBLIC_HOUSE", "HOTEL"]);

export const BT_STAY_PROVINCE_CODES = ["HP", "HN", "ĐN", "VT", "HCM"] as const;
export const BT_STAY_PROVINCE_LABELS = [
  "Tp.Hải Phòng",
  "Tp.Hà Nội",
  "Tp.Đà Nẵng",
  "Tp.Vũng Tàu",
  "Tp.Hồ Chí Minh",
] as const;
export const BT_STAY_PROVINCES = [
  ...BT_STAY_PROVINCE_CODES,
  ...BT_STAY_PROVINCE_LABELS,
] as const;
export const btStayProvinceSchema = z.enum(BT_STAY_PROVINCES);
export const btStatusSchema = z.enum([
  "DRAFT",
  "WAITING_FOR_APPROVAL",
  "REQUEST_UPDATE",
  "WAITING_FOR_ADMINISTRATIVE",
  "CONFIRMED",
  "REJECTED",
  "CANCELLED",
  "CANCEL_REQUESTED",
  "RESCHEDULE_REQUESTED",
]);
export const btChangeTypeSchema = z.enum(["UPDATE_SCHEDULE", "RESCHEDULE", "CANCEL_TRIP"]);

// Schema cho từng thành viên / người đi cùng tham gia chuyến đi
export const participantInputSchema = z.object({
  id: z.string().optional(),
  userId: z.string().optional().nullable(),
  employeeCode: z.string().optional().nullable(),
  fullName: z.string().min(1, "Họ tên không được để trống"),
  dateOfBirth: z
    .preprocess(emptyStringToNull, z.string().optional().nullable())
    .refine((val) => !val || !isNaN(Date.parse(val)), "Ngày sinh không hợp lệ"),
  businessEmail: z
    .preprocess(emptyStringToNull, z.string().email("Email không hợp lệ").optional().nullable()),
  phoneNumber: z.string().optional().nullable(),
  jobTitle: z.string().optional().nullable(),
  departmentName: z.string().optional().nullable(),
  employeeRank: z.string().optional().nullable(),
  costCenterCode: z.string().optional().nullable(),
  haveVisa: z.boolean().default(false),
  passportNumber: z.preprocess(emptyStringToNull, z.string().optional().nullable()),
  idCardNumber: z.preprocess(emptyStringToNull, z.string().optional().nullable()),
  cccdExpiryDate: z
    .preprocess(
      emptyStringToNull,
      z
        .string({ message: "Vui lòng nhập Hạn CCCD" })
        .min(1, "Vui lòng nhập Hạn CCCD")
    )
    .refine((val) => !isNaN(Date.parse(val)), "Ngày hết hạn CCCD không hợp lệ"),
  lineManagerEmail: z
    .preprocess(emptyStringToNull, z.string().email("Email quản lý không hợp lệ").optional().nullable()),
  deptHeadEmail: z
    .preprocess(emptyStringToNull, z.string().email("Email trưởng bộ phận không hợp lệ").optional().nullable()),
}).refine(
  (data) => Boolean((data.idCardNumber && data.idCardNumber.trim()) || (data.passportNumber && data.passportNumber.trim())),
  {
    message: "Vui lòng nhập số CCCD / Passport",
    path: ["idCardNumber"],
  }
);

// Schema cho 1 chặng di chuyển (vé máy bay / tàu xe)
export const itineraryInputSchema = z.object({
  id: z.string().optional(),
  transport: btTransportSchema.default("FLIGHTS"),
  ticketClass: btTicketClassSchema.default("ECONOMY"),
  fromLocation: z.string().min(1, "Vui lòng nhập nơi xuất phát"),
  toLocation: z.string().min(1, "Vui lòng nhập nơi đến"),
  departureTime: z.string().refine((val) => !isNaN(Date.parse(val)), "Thời gian khởi hành không hợp lệ"),
  isReturnTrip: z.boolean().default(false),
  passengerEmails: z.array(z.string().email()).default([]),
  flightCode: z.string().optional().nullable(),
  bookingCode: z.string().optional().nullable(),
  pnr: z.string().optional().nullable(),
  estimatedTime: z.preprocess(emptyStringToNull, z.string().optional().nullable()),
  ticketNote: z.preprocess(emptyStringToNull, z.string().optional().nullable()),
  ticketPrice: z.number().nonnegative().optional().nullable(),
  ticketFileUrl: z.preprocess(emptyStringToNull, z.string().optional().nullable()),
  note: z.preprocess(emptyStringToNull, z.string().optional().nullable()),
});

// Schema cho 1 chặng lưu trú
export const stayInputSchema = z
  .object({
    id: z.string().optional(),
    stayType: btStayTypeSchema.default("PUBLIC_HOUSE"),
    province: z.preprocess(emptyStringToNull, btStayProvinceSchema.optional().nullable()),
    location: z.preprocess(
      (val) => (typeof val === "string" && val.trim() ? val.trim() : "Địa điểm công tác"),
      z.string().min(1, "Vui lòng nhập địa điểm lưu trú")
    ),
    checkInDate: z.string().refine((val) => !isNaN(Date.parse(val)), "Ngày check-in không hợp lệ"),
    checkOutDate: z.string().refine((val) => !isNaN(Date.parse(val)), "Ngày check-out không hợp lệ"),
    totalNights: z.number().int().positive().default(1),
    passengerEmails: z.array(z.string().email()).default([]),
    officialHouseBedId: z.string().optional().nullable(),
    hotelName: z.preprocess(emptyStringToNull, z.string().optional().nullable()),
    hotelPreferenceNote: z.preprocess(emptyStringToNull, z.string().optional().nullable()),
    budgetPerNight: z.number().nonnegative().optional().nullable(),
    note: z.preprocess(emptyStringToNull, z.string().optional().nullable()),
  })
  .refine(
    (data) => new Date(data.checkInDate) <= new Date(data.checkOutDate),
    {
      message: "Ngày Check-in phải trước hoặc cùng ngày Check-out",
      path: ["checkOutDate"],
    }
  );

// Schema cho yêu cầu điều xe công tác (lịch sử)
export const carRequestInputSchema = z
  .object({
    id: z.string().optional(),
    pickupPoint: z.string().min(1, "Vui lòng nhập điểm đón"),
    dropoffPoint: z.string().min(1, "Vui lòng nhập điểm đến"),
    startTime: z.string().refine((val) => !isNaN(Date.parse(val)), "Thời gian đón không hợp lệ"),
    endTime: z.string().refine((val) => !isNaN(Date.parse(val)), "Thời gian trả không hợp lệ"),
    numberOfPassengers: z.number().int().positive().default(1),
    isRoundTrip: z.boolean().default(false),
    isOvernight: z.boolean().default(false),
  })
  .refine((data) => new Date(data.startTime) <= new Date(data.endTime), {
    message: "Thời gian đón phải trước hoặc bằng thời gian trả",
    path: ["endTime"],
  });

// Schema tạo mới chuyến công tác
export const createBusinessTripSchema = z
  .object({
    title: z.string().min(3, "Tiêu đề công tác phải từ 3 ký tự trở lên"),
    purpose: z.preprocess(emptyStringToNull, z.string().optional().nullable()),
    departmentId: z.preprocess(emptyStringToNull, z.string().optional().nullable()),
    costCenterCode: z.preprocess(emptyStringToNull, z.string().optional().nullable()),
    departureRegion: btRegionSchema.default("SOUTHERN"),
    administrativeRegion: btRegionSchema.default("SOUTHERN"),
    isDraft: z.boolean().default(false),

    estimatePlaneCost: z.number().nonnegative().default(0),
    estimateHotelCost: z.number().nonnegative().default(0),
    estimateOtherCost: z.number().nonnegative().default(0),
    totalCostNote: z.preprocess(emptyStringToNull, z.string().optional().nullable()),
    foreignTripFormUrl: z.preprocess(emptyStringToNull, z.string().optional().nullable()),
    totalSteps: z.number().int().min(1).max(3).optional(),

    hasCarBooking: z.boolean().default(false),
    carBookingNote: z.preprocess(emptyStringToNull, z.string().optional().nullable()),
    note: z.preprocess(emptyStringToNull, z.string().optional().nullable()),

    participants: z.array(participantInputSchema).min(1, "Cần ít nhất 1 người tham gia chuyến đi"),
    itineraries: z.array(itineraryInputSchema).default([]),
    stays: z.array(stayInputSchema).default([]),
    carRequests: z.array(carRequestInputSchema).default([]),
  })
  .superRefine((data, ctx) => {
    if (data.isDraft) return;

    addTemporalTripIssues(data, ctx);
    const invalidReturn = findInvalidReturnFlight(data.itineraries || []);
    if (invalidReturn) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: invalidReturn.message,
        path: ["itineraries", invalidReturn.index, "departureTime"],
      });
    }
  })
  .refine(
    (data) => {
      // Tách dịch vụ độc lập: từng mảng dịch vụ được phép rỗng, nhưng khi submit
      // chính thức (không phải DRAFT) phải chọn ít nhất 1 dịch vụ.
      if (data.isDraft) return true;
      const hasFlight = Boolean(data.itineraries && data.itineraries.length > 0);
      const hasStay = Boolean(data.stays && data.stays.length > 0);
      const hasCar = Boolean(data.carRequests && data.carRequests.length > 0);
      return hasFlight || hasStay || hasCar;
    },
    {
      message: "Vui lòng chọn ít nhất 1 dịch vụ: Vé máy bay hoặc Lưu trú",
      path: ["itineraries"],
    }
  )
  .refine(
    (data) => {
      if (data.isDraft || !data.stays || data.stays.length === 0) return true;
      return data.stays.every(
        (st) => Array.isArray(st.passengerEmails) && st.passengerEmails.length >= 1
      );
    },
    {
      message: "Mỗi địa điểm lưu trú phải chọn ít nhất 1 hành khách",
      path: ["stays"],
    }
  );

// Schema cập nhật chuyến công tác (khi DRAFT hoặc REQUEST_UPDATE)
export const updateBusinessTripSchema = z
  .object({
    title: z.string().min(3, "Tiêu đề công tác phải từ 3 ký tự trở lên").optional(),
    purpose: z.string().optional().nullable(),
    departmentId: z.string().optional().nullable(),
    costCenterCode: z.string().optional().nullable(),
    departureRegion: btRegionSchema.optional(),
    administrativeRegion: btRegionSchema.optional(),
    isDraft: z.boolean().optional(),

    estimatePlaneCost: z.number().nonnegative().optional(),
    estimateHotelCost: z.number().nonnegative().optional(),
    estimateOtherCost: z.number().nonnegative().optional(),
    totalCostNote: z.string().optional().nullable(),
    foreignTripFormUrl: z.string().optional().nullable(),
    totalSteps: z.number().int().min(1).max(3).optional(),

    hasCarBooking: z.boolean().optional(),
    carBookingNote: z.string().optional().nullable(),
    note: z.string().optional().nullable(),

    participants: z.array(participantInputSchema).optional(),
    itineraries: z.array(itineraryInputSchema).optional(),
    stays: z.array(stayInputSchema).optional(),
    carRequests: z.array(carRequestInputSchema).optional(),
  })
  .superRefine((data, ctx) => {
    if (data.isDraft) return;

    addTemporalTripIssues(data, ctx);
    const invalidReturn = findInvalidReturnFlight(data.itineraries || []);
    if (invalidReturn) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: invalidReturn.message,
        path: ["itineraries", invalidReturn.index, "departureTime"],
      });
    }
  })
  .refine(
    (data) => {
      // Tách dịch vụ độc lập cho PATCH: chỉ kiểm tra khi request có gửi kèm
      // ít nhất 1 mảng dịch vụ (PATCH một phần không kèm dịch vụ -> bỏ qua,
      // service tự merge dữ liệu cũ trong updateBusinessTrip).
      if (data.isDraft) return true;
      const sendsAnyService =
        data.itineraries !== undefined ||
        data.stays !== undefined ||
        data.carRequests !== undefined;
      if (!sendsAnyService) return true;
      const hasFlight = Boolean(data.itineraries && data.itineraries.length > 0);
      const hasStay = Boolean(data.stays && data.stays.length > 0);
      const hasCar = Boolean(data.carRequests && data.carRequests.length > 0);
      return hasFlight || hasStay || hasCar;
    },
    {
      message: "Vui lòng chọn ít nhất 1 dịch vụ: Vé máy bay hoặc Lưu trú",
      path: ["itineraries"],
    }
  )
  .refine(
    (data) => {
      if (data.isDraft || !data.stays || data.stays.length === 0) return true;
      return data.stays.every(
        (st) => Array.isArray(st.passengerEmails) && st.passengerEmails.length >= 1
      );
    },
    {
      message: "Mỗi địa điểm lưu trú phải chọn ít nhất 1 hành khách",
      path: ["stays"],
    }
  );

// Schema phê duyệt / từ chối / yêu cầu cập nhật
export const reviewTripSchema = z
  .object({
    action: z.enum(["APPROVE", "REJECT", "REQUEST_UPDATE"]),
    comment: z.string().optional().nullable(),
  })
  .refine(
    (data) => {
      if (data.action === "REJECT" || data.action === "REQUEST_UPDATE") {
        return Boolean(data.comment && data.comment.trim().length > 0);
      }
      return true;
    },
    {
      message: "Bắt buộc nhập lý do khi Từ chối hoặc Yêu cầu cập nhật",
      path: ["comment"],
    }
  );

// Schema Hành chính gửi thông tin vé dự kiến (Send Provisional Ticket)
export const provisionalTicketItemSchema = z.object({
  itineraryId: z.string().optional().nullable(),
  fromLocation: z.string().optional().nullable(),
  toLocation: z.string().optional().nullable(),
  ticketClass: btTicketClassSchema.optional().nullable(),
  provisionalFlightNumber: z.string().min(1, "Mã chuyến bay dự kiến không được để trống"),
  provisionalDepartureTime: z
    .string()
    .refine((val) => !isNaN(Date.parse(val)), "Thời gian bay dự kiến không hợp lệ"),
  provisionalNote: z.string().optional().nullable(),
});

export const sendProvisionalTicketSchema = z
  .object({
    flightNumber: z.string().optional().nullable(),
    departureTime: z.string().optional().nullable(),
    note: z.string().optional().nullable(),
    itineraries: z.array(provisionalTicketItemSchema).optional(),
  })
  .refine(
    (data) => {
      const hasList = Array.isArray(data.itineraries) && data.itineraries.length > 0;
      const hasSingle = Boolean(data.flightNumber && data.flightNumber.trim().length > 0);
      return hasList || hasSingle;
    },
    {
      message: "Vui lòng nhập thông tin mã chuyến bay và thời gian bay dự kiến",
      path: ["flightNumber"],
    }
  );

// Schema Hành chính cập nhật vé máy bay/tàu xe
export const adminFulfillTicketSchema = z
  .object({
    bookingCode: z.string().optional().nullable(),
    pnr: z.string().optional().nullable(),
    flightNumber: z.string().optional().nullable(),
    flightCode: z.string().optional().nullable(),
    estimatedTime: z.string().optional().nullable(),
    ticketNote: z.string().optional().nullable(),
    ticketPrice: z.number().nonnegative("Giá tiền chặng phải lớn hơn hoặc bằng 0").optional().nullable(),
    cost: z.number().nonnegative("Giá tiền chặng phải lớn hơn hoặc bằng 0").optional().nullable(),
    ticketFileUrl: z.string().optional().nullable(),
    actualCost: z.number().nonnegative("Chi phí vé phải lớn hơn hoặc bằng 0").optional().nullable(),
    adminNotes: z.string().optional().nullable(),
    ticketAttachmentUrl: z.string().optional().nullable(),
    totalCostNote: z.string().optional().nullable(),
    // Gom nhóm hành khách đi chung chặng: 1 PNR/1 file vé áp dụng cho cả nhóm
    passengerEmails: z.array(z.string()).optional().nullable(),
  })
  .refine(
    (data) => Boolean((data.bookingCode && data.bookingCode.trim()) || (data.pnr && data.pnr.trim())),
    {
      message: "Mã đặt chỗ (bookingCode / PNR) không được để trống",
      path: ["bookingCode"],
    }
  )
  .refine(
    (data) => Boolean((data.flightNumber && data.flightNumber.trim()) || (data.flightCode && data.flightCode.trim())),
    {
      message: "Mã máy bay / Số hiệu chuyến bay không được để trống",
      path: ["flightNumber"],
    }
  );

// Schema Hành chính cập nhật chỗ ở
export const adminFulfillStaySchema = z.object({
  stayType: btStayTypeSchema.optional(),
  province: btStayProvinceSchema.optional().nullable(),
  officialHouseBedId: z.string().optional().nullable(),
  hotelName: z.string().optional().nullable(),
  confirmedHotelName: z.string().trim().optional().nullable(),
  bookingCode: z.string().trim().optional().nullable(),
  hotelPreferenceNote: z.string().optional().nullable(),
  actualCost: z.number().nonnegative("Chi phí khách sạn phải lớn hơn hoặc bằng 0").optional().nullable(),
  adminNotes: z.string().optional().nullable(),
});

// Schema Hành chính điều xe
export const adminFulfillCarSchema = z.object({
  carMethod: z.string().optional().nullable(), // COMPANY_CAR | RENTAL_CAR
  assignedCarNumber: z.string().optional().nullable(),
  driverName: z.string().optional().nullable(),
  driverPhone: z.string().optional().nullable(),
  status: z.string().optional().nullable(), // PENDING | ASSIGNED | COMPLETED | CANCELLED
  adminNotes: z.string().optional().nullable(),
});

// Schema tạo Change Request (đổi vé / hủy chuyến)
export const createChangeRequestSchema = z.object({
  classify: btChangeTypeSchema.default("UPDATE_SCHEDULE"),
  reason: z.string().min(3, "Vui lòng nhập lý do thay đổi/hủy chuyến"),
  additionalCost: z.number().nonnegative().default(0),
  newDepartureTime: z.string().optional().nullable(),
  newReturnTime: z.string().optional().nullable(),
  itineraryId: z.string().optional().nullable(),
});

// Schema xử lý Change Request
export const processChangeRequestSchema = z.object({
  action: z.enum(["APPROVE", "REJECT"]),
  adminNotes: z.string().optional().nullable(),
  additionalCost: z.number().nonnegative().optional(),
});

// Schema truy vấn danh sách chuyến công tác
export const businessTripQuerySchema = z.object({
  page: z.string().optional(),
  limit: z.string().optional(),
  status: btStatusSchema.optional().or(z.literal("")),
  departmentId: z.string().optional(),
  departureRegion: z.string().optional(),
  administrativeRegion: z.string().optional(),
  service: z.enum(["FLIGHT", "STAY"]).optional().or(z.literal("")),
  search: z.string().optional(),
  from: z.string().optional(),
  to: z.string().optional(),
  tab: z.enum(["my_requests", "pending_approvals", "admin_queue", "all"]).optional(),
});

// ── Business Trip Phase 8: Expense Claims Validation ─────────────────────────
export const btExpenseCategorySchema = z.enum([
  "FLIGHT",
  "HOTEL",
  "PUBLIC_HOUSE",
  "TAXI",
  "MEAL_ALLOWANCE",
  "OTHER",
]);

export const btExpenseItemInputSchema = z.object({
  id: z.string().optional(),
  category: btExpenseCategorySchema.default("OTHER"),
  amount: z.number().nonnegative("Số tiền phải lớn hơn hoặc bằng 0"),
  currency: z.string().default("VND"),
  invoiceNumber: z.string().optional().nullable(),
  invoiceDate: z.string().optional().nullable(),
  attachmentUrl: z.string().optional().nullable(),
  note: z.string().optional().nullable(),
});

export const upsertExpenseClaimSchema = z.object({
  advanceAmount: z.number().nonnegative("Số tiền tạm ứng không hợp lệ").default(0),
  notes: z.string().optional().nullable(),
  isSubmit: z.boolean().default(false), // true = gửi duyệt ngay (PENDING_APPROVAL), false = lưu nháp (DRAFT)
  items: z.array(btExpenseItemInputSchema).default([]),
});

export const reviewExpenseClaimSchema = z.object({
  action: z.enum(["APPROVE", "REJECT", "PAY"]),
  rejectionReason: z.string().optional().nullable(),
  notes: z.string().optional().nullable(),
});

export type UpsertExpenseClaimInput = z.infer<typeof upsertExpenseClaimSchema>;
export type ReviewExpenseClaimInput = z.infer<typeof reviewExpenseClaimSchema>;

// ── Business Trip Phase 9: Analytics & Export Validation ────────────────────
export const businessTripAnalyticsQuerySchema = z.object({
  from: z.string().optional(),
  to: z.string().optional(),
  departmentId: z.string().optional(),
});

/**
 * Cập nhật "Phiếu Đăng Ký Công Tác" (Nước ngoài) từ trang chi tiết.
 * action = "SET" khi upload/đổi file (url bắt buộc), "CLEAR" khi xóa file (url bỏ qua).
 */
export const updateForeignTripFormSchema = z
  .object({
    action: z.enum(["SET", "CLEAR"]),
    url: z.string().trim().optional().nullable(),
  })
  .refine(
    (v) => v.action === "CLEAR" || Boolean(v.url && v.url.trim()),
    { path: ["url"], message: "Đường dẫn tệp phiếu công tác không được để trống" }
  )
  .refine(
    (v) => v.action === "CLEAR" || isSafeFileUrl(v.url),
    { path: ["url"], message: "Đường dẫn tệp phiếu công tác không hợp lệ hoặc không an toàn" }
  );

export type UpdateForeignTripFormInput = z.infer<typeof updateForeignTripFormSchema>;

/** Tháng đối soát dạng YYYY-MM (VD: 2026-11); rỗng/không gửi = xuất tất cả. */
const btExportMonthSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Tháng phải có định dạng YYYY-MM")
  .optional()
  .or(z.literal(""));

export const businessTripExportQuerySchema = z.object({
  from: z.string().optional(),
  to: z.string().optional(),
  month: btExportMonthSchema,
  departmentId: z.string().optional(),
  status: z.string().optional(),
  service: z.enum(["FLIGHT", "STAY"]).optional().or(z.literal("")),
  format: z.enum(["xlsx", "csv"]).default("xlsx"),
});

export type BusinessTripAnalyticsQuery = z.infer<typeof businessTripAnalyticsQuerySchema>;
export type BusinessTripExportQuery = z.infer<typeof businessTripExportQuerySchema>;

// ── Business Trip Phase 10: Administrative Upload (Step 4) Validation ────────
export const btFlightLegSchema = z.enum(["DEPARTURE", "RETURN", "GENERAL"]);

export const adminUploadAttachmentItemSchema = z.object({
  id: z.string().optional(),
  fileName: z.string().min(1, "Tên file không được để trống"),
  fileUrl: z
    .string()
    .min(1, "Đường dẫn/nội dung file không được để trống")
    .refine((v) => isSafeFileUrl(v), "Đường dẫn tệp không hợp lệ hoặc không an toàn"),
  flightLeg: btFlightLegSchema.default("GENERAL"),
  itineraryId: z.string().optional().nullable(),
  fileSize: z.number().nonnegative().optional().nullable(),
  mimeType: z.string().optional().nullable(),
  bookingCode: z.string().optional().nullable(),
  pnr: z.string().optional().nullable(),
  flightNumber: z.string().optional().nullable(),
  flightCode: z.string().optional().nullable(),
  estimatedTime: z.string().optional().nullable(),
  ticketNote: z.string().optional().nullable(),
  ticketPrice: z.number().nonnegative().optional().nullable(),
  ticketFileUrl: z
    .string()
    .optional()
    .nullable()
    .refine((v) => isSafeFileUrl(v), "Đường dẫn tệp không hợp lệ hoặc không an toàn"),
  actualCost: z.number().nonnegative().optional().nullable(),
  uploadedAt: z.string().optional(),
  uploadedBy: z.string().optional(),
  uploadedByEmail: z.string().optional(),
});

export const adminUploadTicketSchema = z.object({
  attachments: z.array(adminUploadAttachmentItemSchema).default([]),
  submitComplete: z.boolean().default(false),
  comment: z.string().optional().nullable(),
  totalCostNote: z.string().optional().nullable(),
  replaceAll: z.boolean().default(false),
});

export type AdminUploadAttachmentItem = z.infer<typeof adminUploadAttachmentItemSchema>;
export type AdminUploadTicketInput = z.infer<typeof adminUploadTicketSchema>;

// ── Business Trip Phase 12: Cancel & Reschedule Approval Flow ────────────────
export const requestCancelSchema = z.object({
  reason: z.string().min(1, "Vui lòng nhập lý do hủy chuyến"),
});

export const requestRescheduleSchema = z.object({
  reason: z.string().min(1, "Vui lòng nhập lý do thay đổi lịch trình"),
  newDepartureTime: z.string().optional().nullable(),
  newReturnTime: z.string().optional().nullable(),
  itineraryId: z.string().optional().nullable(),
  additionalCost: z.coerce.number().nonnegative().optional(),
});

export const reviewCancelRescheduleSchema = z.object({
  comment: z.string().optional().nullable(),
  adminNotes: z.string().optional().nullable(),
  additionalCost: z.coerce.number().nonnegative().optional(),
});

export type RequestCancelInput = z.infer<typeof requestCancelSchema>;
export type RequestRescheduleInput = z.infer<typeof requestRescheduleSchema>;
export type ReviewCancelRescheduleInput = z.infer<typeof reviewCancelRescheduleSchema>;


