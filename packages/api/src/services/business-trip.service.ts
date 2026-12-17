import { Prisma } from "@prisma/client";
import crypto from "crypto";
import fs from "fs";
import path from "path";
import { prisma } from "../lib/prisma";
import { AppError } from "../lib/app-error";
import { logger } from "../lib/logger";
import { emailQueue } from "../lib/queue";
import { UPLOAD_DIR } from "../lib/upload-dir";
import {
  syncBusinessTripCalendarOnApproved,
  syncBusinessTripCalendarOnCancelled,
  syncBusinessTripCalendarOnReschedule,
} from "./business-trip-calendar.service";
import { buildXlsxBook, Sheet, SheetRow } from "../lib/xlsx-lite";
import { applyTicketSourceOfTruth } from "../lib/business-trip-ticket.helper";
import {
  createBusinessTripSchema,
  updateBusinessTripSchema,
  reviewTripSchema,
  sendProvisionalTicketSchema,
  adminFulfillTicketSchema,
  adminFulfillStaySchema,
  adminFulfillCarSchema,
  createChangeRequestSchema,
  processChangeRequestSchema,
  businessTripQuerySchema,
  upsertExpenseClaimSchema,
  reviewExpenseClaimSchema,
  businessTripAnalyticsQuerySchema,
  businessTripExportQuerySchema,
  adminUploadTicketSchema,
  requestCancelSchema,
  requestRescheduleSchema,
  reviewCancelRescheduleSchema,
  BT_STAY_PROVINCES,
  UpsertExpenseClaimInput,
  ReviewExpenseClaimInput,
  BusinessTripAnalyticsQuery,
  BusinessTripExportQuery,
  AdminUploadTicketInput,
  RequestCancelInput,
  RequestRescheduleInput,
  ReviewCancelRescheduleInput,
  UpdateForeignTripFormInput,
} from "../validations/business-trip.validation";
import {
  getLevel3ApproverEmail,
  getAdminThyEmail,
  getPublicHousePicEmails,
  extractUniquePassengerEmails,
  getBusinessTripStatusText,
  resolveApprovers,
} from "../workers/business-trip-email.helper";
import { z } from "zod";
import { can, type BusinessTripPolicyTrip } from "../policies/business-trip.policy";
import {
  assertBusinessTripProdConfig,
  businessTripSelfApprovalAllowed,
  isStrictBusinessTripProd,
} from "../lib/business-trip-prod-config";

assertBusinessTripProdConfig();

export { getBusinessTripStatusText };

type CreateBusinessTripInput = z.infer<typeof createBusinessTripSchema>;
type UpdateBusinessTripInput = z.infer<typeof updateBusinessTripSchema>;
type ReviewTripInput = z.infer<typeof reviewTripSchema>;
type SendProvisionalTicketInput = z.infer<typeof sendProvisionalTicketSchema>;
type AdminFulfillTicketInput = z.infer<typeof adminFulfillTicketSchema>;
type AdminFulfillStayInput = z.infer<typeof adminFulfillStaySchema>;
type AdminFulfillCarInput = z.infer<typeof adminFulfillCarSchema>;
type CreateChangeRequestInput = z.infer<typeof createChangeRequestSchema>;
type ProcessChangeRequestInput = z.infer<typeof processChangeRequestSchema>;
type BusinessTripQuery = z.infer<typeof businessTripQuerySchema>;

export interface CurrentUser {
  id: string;
  role: string;
  extraRoles: string[];
  email: string;
  name: string;
  departmentId?: string;
  /** Quyền Business Trip nạp từ DB (UserPermission) bởi btPermissions middleware. */
  btPermissions?: string[];
}

// ─── Transaction timeout options ──────────────────────────────────────────────
export const BT_TX_OPTIONS = { maxWait: 5000, timeout: 15000 };

// ─── Anti-spam: BullMQ email enqueue helpers ──────────────────────────────────
const BT_EMAIL_JOB_OPTIONS = {
  attempts: 3,
  backoff: { type: "exponential" as const, delay: 5000 },
  removeOnComplete: { age: 30 * 24 * 3600, count: 5000 },
  removeOnFail: { age: 30 * 24 * 3600, count: 5000 },
};

/**
 * Helper kiểm tra cờ mở khóa tự phê duyệt (Dev/Test).
 * Trên Production mặc định luôn khóa (false) trừ khi bật tường minh ALLOW_SELF_APPROVAL="true".
 */
function isBtSelfApprovalAllowed(): boolean {
  return businessTripSelfApprovalAllowed();
}

function resolveDefaultMailStatusText(name: string, payload: Record<string, unknown>): string {
  if (typeof payload.statusText === "string" && payload.statusText.trim()) {
    return payload.statusText.trim();
  }
  const step = Number(payload.step) > 0 ? Number(payload.step) : 1;
  switch (name) {
    case "bt-approval-request":
    case "business_trip_approval_request":
      return getBusinessTripStatusText("WAITING_FOR_APPROVAL", step);
    case "bt-admin-queue":
    case "business_trip_admin_queue":
      return getBusinessTripStatusText("PENDING_HC");
    case "bt-confirmed":
    case "business_trip_confirmed":
    case "bt-admin-ticket-uploaded":
      return getBusinessTripStatusText("CONFIRMED");
    case "bt-rejected":
    case "business_trip_rejected":
      return getBusinessTripStatusText("REJECTED");
    case "bt-request-update":
    case "business_trip_request_update":
      return getBusinessTripStatusText("REQUEST_UPDATE");
    case "bt-resubmitted":
    case "business_trip_resubmitted":
      return getBusinessTripStatusText((payload.status as string) || "WAITING_FOR_APPROVAL", step);
    case "bt-cancelled":
    case "business_trip_cancelled":
    case "bt-cancel-approved":
      return getBusinessTripStatusText("CANCELLED");
    case "bt-cancel-requested":
      return getBusinessTripStatusText("CANCEL_REQUESTED");
    case "bt-reschedule-requested":
      return getBusinessTripStatusText("RESCHEDULE_REQUESTED");
    case "bt-cancel-rejected":
      return getBusinessTripStatusText("CANCEL_REJECTED");
    case "bt-reschedule-approved":
      return getBusinessTripStatusText("RESCHEDULE_APPROVED");
    case "bt-reschedule-rejected":
      return getBusinessTripStatusText("RESCHEDULE_REJECTED");
    case "business_trip_provisional_ticket":
    case "bt-provisional-ticket":
      return getBusinessTripStatusText("PROVISIONAL_TICKET", step);
    default:
      return getBusinessTripStatusText((payload.status as string) || "WAITING_FOR_APPROVAL", step);
  }
}

/**
 * Đẩy job email Business Trip với jobId chuẩn hóa cố định (Deterministic).
 * Tuyệt đối KHÔNG dùng Date.now(), Math.random(), hay uuid.
 * removeOnComplete: false để BullMQ ghi nhớ và tự động chặn gửi trùng (deduplication).
 */
async function queueBtEmail(
  name: string,
  payload: Record<string, unknown>,
  jobId: string
): Promise<void> {
  const tripId = (payload.tripId as string) || (payload.id as string) || "";
  const statusText = resolveDefaultMailStatusText(name, payload);
  if (isStrictBusinessTripProd()) {
    const configOk = assertBusinessTripProdConfig();
    if (!configOk || process.env.BT_EMAIL_TEST_MODE !== "false") {
      logger.error({ tripId, name }, "[CRITICAL][BusinessTrip] Email blocked by invalid production configuration");
      return;
    }
  }
  try {
    await emailQueue.add(
      name,
      { ...payload, tripId, statusText, statusVi: statusText },
      { ...BT_EMAIL_JOB_OPTIONS, jobId }
    );
    logger.info({ jobId, name, tripId, statusText }, `[BT Queue] Đã enqueue email job: ${jobId}`);
  } catch (err) {
    logger.warn({ err, tripId, jobId }, `Không thể enqueue email ${name}`);
  }
}

/** Số lần một action đã xảy ra (dùng làm chu kỳ c{n} trong jobId khi phiếu bị yêu cầu sửa rồi nộp lại). */
function countLogs(logs: Array<{ action: string }> | undefined, action: string): number {
  return (logs ?? []).filter((l) => l.action === action).length;
}

/**
 * State guard nguyên tử: chỉ cho 1 request chuyển trạng thái từ (status, currentStep) hiện tại.
 * Request thứ 2 (double-click / chạy song song) sẽ nhận 409 và KHÔNG được enqueue email.
 */
async function claimTripTransition(
  tx: Prisma.TransactionClient,
  trip: { id: string; status: string; currentStep: number }
): Promise<void> {
  const claimed = await tx.businessTripRequest.updateMany({
    where: { id: trip.id, status: trip.status as any, currentStep: trip.currentStep },
    data: { updatedAt: new Date() },
  });
  if (claimed.count === 0) {
    throw new AppError("Phiếu công tác vừa được xử lý bởi một thao tác khác, vui lòng tải lại trang", 409);
  }
}

/**
 * Sinh mã đơn công tác duy nhất dạng: BT-YYYY-XXXX (ví dụ: BT-2026-0001)
 * Hỗ trợ truyền TransactionClient để sinh mã bên trong transaction.
 */
export async function generateTripCode(
  db: Prisma.TransactionClient | typeof prisma = prisma,
  offset = 0
): Promise<string> {
  const currentYear = new Date().getFullYear();
  const prefix = `BT-${currentYear}-`;

  const totalInYear = await db.businessTripRequest.count({
    where: {
      code: { startsWith: prefix },
    },
  });

  let nextSequence = totalInYear + 1 + offset;
  let candidate = `${prefix}${String(nextSequence).padStart(4, "0")}`;

  // Kiểm tra tránh trùng lặp nếu có đơn bị xóa hoặc nhảy số
  while (await db.businessTripRequest.findUnique({ where: { code: candidate }, select: { id: true } })) {
    nextSequence += 1;
    candidate = `${prefix}${String(nextSequence).padStart(4, "0")}`;
  }

  return candidate;
}

/**
 * Helper: Đẩy job thông báo Nhà Công Vụ (PUBLIC_HOUSE) tới 2 người phụ trách
 * (ở môi trường local test, cả 2 địa chỉ nhận về thanhdnd@coteccons.vn)
 */
async function enqueuePublicHouseNotifyIfNeeded(trip: any, cycleSuffix = ""): Promise<void> {
  const hasPublicHouse = (trip.stays ?? []).some(
    (st: any) => st.stayType === "PUBLIC_HOUSE"
  );
  if (!hasPublicHouse) return;

  const picEmails = getPublicHousePicEmails();
  await queueBtEmail(
    "bt-public-house-notify",
    {
      tripId: trip.id,
      tripCode: trip.code,
      picEmails,
    },
    `bt-${trip.id}-public-house-notify${cycleSuffix}`
  );
}

/**
 * Helper: Đẩy job thông báo Đa hành khách (trích xuất toàn bộ email, loại bỏ trùng lặp bằng Set,
 * ở môi trường local tự động gom về thanhdnd@coteccons.vn)
 */
async function enqueueMultiPassengersNotifyIfNeeded(
  trip: any,
  event: "SUBMITTED" | "TICKET_ISSUED",
  cycleSuffix = ""
): Promise<void> {
  const uniqueEmails = Array.from(new Set(extractUniquePassengerEmails(trip)));
  const isMultiPassenger = (trip.participants ?? []).length > 1 || uniqueEmails.length > 1;
  if (!isMultiPassenger || uniqueEmails.length === 0) return;

  await queueBtEmail(
    "bt-multi-passengers-notify",
    {
      tripId: trip.id,
      tripCode: trip.code,
      event,
      passengerEmails: uniqueEmails,
    },
    `bt-${trip.id}-multi-passengers-${event.toLowerCase()}${cycleSuffix}`
  );
}

/**
 * Xác định số cấp phê duyệt của đơn công tác:
 * - Đơn đi Nước ngoài (departureRegion === "ABROAD" | administrativeRegion === "ABROAD" | có foreignTripFormUrl):
 *   BẮT BUỘC phải qua 3 cấp duyệt: Cấp 1 (Manager) -> Cấp 2 (BOD) -> Cấp 3 (Giám Đốc QTNNL) -> Hành Chính.
 * - Đơn đi Trong nước:
 *   Chỉ qua 2 cấp duyệt: Cấp 1 (Manager) -> Cấp 2 (BOD) -> Hành Chính.
 */
function resolveTripTotalSteps(opts: {
  departureRegion?: string | null;
  administrativeRegion?: string | null;
  foreignTripFormUrl?: string | null;
  totalSteps?: number | null;
}): number {
  const isForeignTrip =
    opts.departureRegion === "ABROAD" ||
    opts.administrativeRegion === "ABROAD" ||
    Boolean(opts.foreignTripFormUrl && opts.foreignTripFormUrl.trim());
  return isForeignTrip ? 3 : 2;
}

/**
 * Helper: Tự động đối chiếu và bổ sung lineManagerEmail / deptHeadEmail chuẩn từ DB (AssetEmployee / User)
 * theo email nhân sự, ngăn chặn việc gửi thiếu hoặc giả mạo người phê duyệt từ phía client.
 */
async function resolveVerifiedParticipantApprovers(
  participants: Array<{
    businessEmail?: string | null;
    lineManagerEmail?: string | null;
    deptHeadEmail?: string | null;
  }>
): Promise<Map<string, { lineManagerEmail: string | null; deptHeadEmail: string | null }>> {
  const result = new Map<string, { lineManagerEmail: string | null; deptHeadEmail: string | null }>();
  const emails = Array.from(
    new Set(
      participants
        .map((p) => (p.businessEmail || "").trim().toLowerCase())
        .filter(Boolean)
    )
  );
  if (emails.length === 0) return result;

  const [assetEmps, users] = await Promise.all([
    prisma.assetEmployee.findMany({
      where: { businessEmail: { in: emails, mode: "insensitive" } },
      select: {
        businessEmail: true,
        directSupervisorId: true,
        seniorManagerId: true,
        orgManagerId: true,
      },
    }),
    prisma.user.findMany({
      where: { email: { in: emails, mode: "insensitive" } },
      select: {
        email: true,
        manager: { select: { email: true } },
      },
    }),
  ]);

  const supCodes = Array.from(
    new Set(
      assetEmps
        .flatMap((a) => [a.directSupervisorId, a.seniorManagerId, a.orgManagerId])
        .filter((c): c is string => Boolean(c && c.trim()))
    )
  );

  const supervisors = supCodes.length
    ? await prisma.assetEmployee.findMany({
        where: { code: { in: supCodes } },
        select: { code: true, businessEmail: true },
      })
    : [];
  const supMap = new Map(supervisors.map((s) => [s.code, s.businessEmail?.trim() || null]));
  const userMap = new Map(
    users.map((u) => [u.email.trim().toLowerCase(), u.manager?.email?.trim() || null])
  );
  const assetMap = new Map(
    assetEmps
      .filter((a) => a.businessEmail)
      .map((a) => [a.businessEmail!.trim().toLowerCase(), a])
  );

  for (const email of emails) {
    const asset = assetMap.get(email);
    const directEmail =
      (asset?.directSupervisorId ? supMap.get(asset.directSupervisorId) : null) ||
      userMap.get(email) ||
      null;
    const seniorEmail =
      (asset?.seniorManagerId ? supMap.get(asset.seniorManagerId) : null) ||
      (asset?.orgManagerId ? supMap.get(asset.orgManagerId) : null) ||
      null;
    if (directEmail || seniorEmail) {
      result.set(email, {
        lineManagerEmail: directEmail,
        deptHeadEmail: seniorEmail || directEmail,
      });
    }
  }

  return result;
}

const VN_TIME_ZONE = "Asia/Ho_Chi_Minh";

/**
 * Helper: Chuyển đổi an toàn giá trị date thành Date hợp lệ, tránh lỗi `Invalid Date` làm sập Prisma Transaction.
 * Nếu chuỗi ISO thiếu timezone (`YYYY-MM-DDTHH:mm` hoặc `YYYY-MM-DDTHH:mm:ss`), mặc định hiểu là giờ Việt Nam (+07:00)
 * để container Docker chạy UTC không bị lùi/tăng lệch 7 tiếng.
 */
function parseSafeDate(val: unknown): Date | null {
  if (!val) return null;
  if (val instanceof Date) {
    return isNaN(val.getTime()) ? null : val;
  }
  if (typeof val === "string" || typeof val === "number") {
    const str = String(val).trim();
    if (!str || str === "null" || str === "undefined") return null;
    const normalized = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(str)
      ? `${str}${str.length === 16 ? ":00" : ""}+07:00`
      : str;
    const d = new Date(normalized);
    return isNaN(d.getTime()) ? null : d;
  }
  return null;
}

function getVnDateParts(val: unknown): {
  year: string;
  month: string;
  day: string;
  hour: string;
  minute: string;
} | null {
  const d = parseSafeDate(val);
  if (!d) return null;
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: VN_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(d);
  const pick = (type: string) => parts.find((p) => p.type === type)?.value || "00";
  const rawHour = pick("hour");
  return {
    year: pick("year"),
    month: pick("month"),
    day: pick("day"),
    hour: rawHour === "24" ? "00" : rawHour,
    minute: pick("minute"),
  };
}

function toVnDateOnly(val: unknown): string | null {
  if (typeof val === "string" && /^\d{4}-\d{2}-\d{2}$/.test(val.trim())) {
    return val.trim();
  }
  const p = getVnDateParts(val);
  return p ? `${p.year}-${p.month}-${p.day}` : null;
}

function toVnMinuteKey(val: unknown): string {
  const p = getVnDateParts(val);
  return p ? `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}` : "";
}

function normText(val: unknown): string {
  return String(val ?? "").trim();
}

function normStayType(val: unknown): string {
  const s = normText(val).toUpperCase();
  if (s === "OFFICIAL_HOUSE") return "PUBLIC_HOUSE";
  return s || "PUBLIC_HOUSE";
}

/**
 * 1. TẠO MỚI YÊU CẦU CÔNG TÁC
 */
export async function createBusinessTrip(input: CreateBusinessTripInput, currentUser: CurrentUser) {
  const totalEstimateCost =
    (input.estimatePlaneCost || 0) +
    (input.estimateHotelCost || 0) +
    (input.estimateOtherCost || 0);

  const initialStatus = input.isDraft ? "DRAFT" : "WAITING_FOR_APPROVAL";

  // Luồng phê duyệt: Nội địa mặc định 2 cấp (hoặc 3 cấp nếu cấu hình), Nước ngoài bắt buộc 3 cấp (qua Giám Đốc QTNNL ở Cấp 3)
  const totalSteps = resolveTripTotalSteps({
    departureRegion: input.departureRegion,
    administrativeRegion: input.administrativeRegion,
    foreignTripFormUrl: input.foreignTripFormUrl,
    totalSteps: input.totalSteps,
  });

  const verifiedApprovers = await resolveVerifiedParticipantApprovers(input.participants);

  let result: any;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      result = await prisma.$transaction(async (tx) => {
        const code = await generateTripCode(tx, attempt);
        const trip = await tx.businessTripRequest.create({
          data: {
            code,
        title: input.title,
        purpose: input.purpose ?? null,
        departmentId: input.departmentId || currentUser.departmentId || null,
        costCenterCode: input.costCenterCode ?? null,
        departureRegion: input.departureRegion,
        administrativeRegion: input.administrativeRegion,
        status: initialStatus,
        currentStep: 1,
        totalSteps,
        requesterId: currentUser.id,
        createdById: currentUser.id,
        estimatePlaneCost: new Prisma.Decimal(input.estimatePlaneCost || 0),
        estimateHotelCost: new Prisma.Decimal(input.estimateHotelCost || 0),
        estimateOtherCost: new Prisma.Decimal(input.estimateOtherCost || 0),
        totalEstimateCost: new Prisma.Decimal(totalEstimateCost),
        actualCost: new Prisma.Decimal(0),
        totalCostNote: input.totalCostNote ?? null,
        foreignTripFormUrl: input.foreignTripFormUrl ?? null,
        hasCarBooking: input.hasCarBooking,
        carBookingNote: input.carBookingNote ?? null,
        note: input.note ?? null,
        participants: {
          create: input.participants.map((p) => {
            const normEmail = (p.businessEmail || "").trim().toLowerCase();
            const verified = normEmail ? verifiedApprovers.get(normEmail) : undefined;
            return {
              userId: p.userId || null,
              employeeCode: p.employeeCode || null,
              fullName: p.fullName,
              dateOfBirth: parseSafeDate(p.dateOfBirth),
              businessEmail: normEmail,
              phoneNumber: p.phoneNumber || null,
              jobTitle: p.jobTitle || null,
              departmentName: p.departmentName || null,
              employeeRank: p.employeeRank || null,
              costCenterCode: p.costCenterCode || null,
              haveVisa: Boolean(p.haveVisa),
              passportNumber: p.passportNumber || null,
              idCardNumber: p.idCardNumber || null,
              cccdExpiryDate: parseSafeDate(p.cccdExpiryDate),
              lineManagerEmail: verified?.lineManagerEmail || p.lineManagerEmail || null,
              deptHeadEmail: verified?.deptHeadEmail || p.deptHeadEmail || null,
            };
          }),
        },
        itineraries: {
          create: input.itineraries.map((it) => {
            const pnrOrBooking = it.pnr || it.bookingCode || null;
            const flightCodeOrNum = it.flightCode || null;
            const priceDec =
              it.ticketPrice !== undefined && it.ticketPrice !== null
                ? new Prisma.Decimal(it.ticketPrice)
                : null;
            const depTime = parseSafeDate(it.departureTime) || new Date();
            return {
              transport: "FLIGHTS",
              ticketClass: it.ticketClass || "ECONOMY",
              fromLocation: it.fromLocation,
              toLocation: it.toLocation,
              departureTime: depTime,
              isReturnTrip: Boolean(it.isReturnTrip),
              passengerEmails: it.passengerEmails ?? [],
              flightCode: flightCodeOrNum,
              bookingCode: pnrOrBooking,
              pnr: pnrOrBooking,
              estimatedTime: it.estimatedTime ?? null,
              ticketNote: it.ticketNote ?? null,
              ticketPrice: priceDec,
              ticketFileUrl: it.ticketFileUrl ?? null,
              note: it.note ?? null,
            };
          }),
        },
        stays: {
          create: input.stays.map((st) => ({
            stayType: st.stayType,
            province: st.province ?? null,
            location: st.location || "Địa điểm công tác",
            checkInDate: parseSafeDate(st.checkInDate) || new Date(),
            checkOutDate: parseSafeDate(st.checkOutDate) || new Date(),
            totalNights: st.totalNights || 1,
            passengerEmails: st.passengerEmails ?? [],
            officialHouseBedId: st.officialHouseBedId || null,
            hotelName: st.hotelName || null,
            hotelPreferenceNote: st.hotelPreferenceNote ?? null,
            budgetPerNight: st.budgetPerNight ? new Prisma.Decimal(st.budgetPerNight) : null,
            note: st.note ?? null,
          })),
        },
        carRequests: {
          create: input.carRequests.map((c) => ({
            pickupPoint: c.pickupPoint,
            dropoffPoint: c.dropoffPoint,
            startTime: parseSafeDate(c.startTime) || new Date(),
            endTime: parseSafeDate(c.endTime) || new Date(),
            numberOfPassengers: c.numberOfPassengers || 1,
            isRoundTrip: Boolean(c.isRoundTrip),
            isOvernight: Boolean(c.isOvernight),
          })),
        },
        approvalLogs: {
          create: {
            step: 1,
            stepName: input.isDraft ? "Lưu bản nháp" : "Gửi yêu cầu phê duyệt",
            actorId: currentUser.id,
            actorEmail: currentUser.email,
            actorName: currentUser.name,
            action: input.isDraft ? "DRAFT_SAVED" : "SUBMITTED",
            comment: input.note || null,
          },
        },
      },
      include: {
        participants: true,
        itineraries: true,
        stays: true,
        carRequests: true,
        approvalLogs: true,
      },
    });

    return trip;
  }, BT_TX_OPTIONS);
      break;
    } catch (err: any) {
      if (err?.code === "P2002" && attempt < 2) {
        continue;
      }
      throw err;
    }
  }

  // Gửi job email ra hàng đợi ngoài transaction (jobId chuẩn hóa: bt-${id}-created)
  // Bọc trong try/catch để đảm bảo không sập request tạo đơn khi hàng đợi Redis gặp sự cố
  if (!input.isDraft) {
    try {
      const step1Approvers = await resolveApprovers(result, 1);
      await queueBtEmail(
        "bt-approval-request",
        {
          tripId: result.id,
          tripCode: result.code,
          requesterName: currentUser.name,
          requesterEmail: currentUser.email,
          title: result.title,
          step: 1,
          totalSteps: result.totalSteps,
          status: "PENDING_MANAGER",
          statusText: getBusinessTripStatusText("PENDING_MANAGER", 1),
          approverName: step1Approvers.approverName,
          approverEmail: step1Approvers.approverEmail,
        },
        `bt-${result.id}-created`
      );

      // Nếu chọn Nhà công vụ -> gửi thông báo tới 2 người phụ trách (test qua thanhdnd@coteccons.vn)
      await enqueuePublicHouseNotifyIfNeeded(result);

      // Nếu có nhiều hành khách -> trích xuất Set email và gửi thông báo (test qua thanhdnd@coteccons.vn)
      await enqueueMultiPassengersNotifyIfNeeded(result, "SUBMITTED");
    } catch (queueErr) {
      logger.warn(
        { err: queueErr, tripId: result.id, tripCode: result.code },
        "Không thể đẩy job email BullMQ sau khi tạo chuyến công tác thành công"
      );
    }
  }

  return result;
}

/**
 * 2. LẤY CHI TIẾT CHUYẾN CÔNG TÁC
 */
export async function getBusinessTripById(id: string, currentUser?: CurrentUser) {
  const cleanId = String(id || "").trim();
  const rawCode = cleanId.replace(/^#/, "");

  const trip = await prisma.businessTripRequest.findFirst({
    where: {
      OR: [{ id: cleanId }, { code: cleanId }, { code: rawCode }],
    },
    include: {
      requester: {
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          departmentId: true,
          department: {
            select: { id: true, displayName: true, slug: true },
          },
          manager: {
            select: { id: true, name: true, email: true },
          },
        },
      },
      creator: {
        select: { id: true, name: true, email: true },
      },
      department: {
        select: { id: true, displayName: true, slug: true },
      },
      participants: {
        include: {
          user: {
            select: { id: true, name: true, email: true },
          },
        },
      },
      itineraries: {
        orderBy: { departureTime: "asc" },
      },
      stays: {
        orderBy: { checkInDate: "asc" },
        include: {
          officialHouseBed: {
            include: {
              room: {
                include: {
                  house: true,
                },
              },
            },
          },
        },
      },
      carRequests: {
        orderBy: { startTime: "asc" },
      },
      approvalLogs: {
        orderBy: { recordTime: "desc" },
        include: {
          actor: {
            select: { id: true, name: true, email: true },
          },
        },
      },
      changeRequests: {
        orderBy: { createdAt: "desc" },
        include: {
          requestedBy: {
            select: { id: true, name: true, email: true },
          },
        },
      },
    },
  });

  if (!trip) {
    console.error(
      `[GET /api/business-trips/:id] 404 Not Found - Không tìm thấy chuyến công tác trong DB với param id: "${id}" (cleanId: "${cleanId}", rawCode: "${rawCode}")`
    );
    throw new AppError("Không tìm thấy thông tin chuyến công tác", 404);
  }

  // Kiểm soát phân quyền truy cập (Data Isolation / IDOR Guard)
  // Policy tập trung tại business-trip.policy.ts (Owner / Participant / Approver / Hành chính / Admin)
  if (currentUser && !can(currentUser, "view", asPolicyTrip(trip))) {
    console.error(
      `[GET /api/business-trips/:id] 403 Forbidden - Người dùng không có quyền truy cập:`,
      JSON.stringify({
        userId: currentUser.id,
        userEmail: currentUser.email,
        role: currentUser.role,
        extraRoles: currentUser.extraRoles,
        tripId: trip.id,
        tripCode: trip.code,
        requesterId: trip.requesterId,
        createdById: trip.createdById,
      })
    );
    throw new AppError("Bạn không có quyền truy cập thông tin chuyến công tác này", 403);
  }

  const normalizedTrip = applyTicketSourceOfTruth(trip);
  if (!currentUser) return normalizedTrip;
  // Cờ hiển thị nút Duyệt cho UI — tính bằng đúng policy backend
  // (lineManagerEmail / deptHeadEmail / UserPermission / chặn tự duyệt) để UI không lệch API.
  return {
    ...normalizedTrip,
    viewerCanApprove: trip.status === "WAITING_FOR_APPROVAL" && canApproveTripStep(trip, currentUser),
  };
}

function sniffTripFileMimeType(filePath: string, fallbackName: string): string {
  try {
    const fd = fs.openSync(filePath, "r");
    const buf = Buffer.alloc(12);
    const bytes = fs.readSync(fd, buf, 0, 12, 0);
    fs.closeSync(fd);
    if (bytes >= 4 && buf.subarray(0, 4).toString("ascii") === "%PDF") return "application/pdf";
    if (bytes >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return "image/png";
    if (bytes >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
    if (bytes >= 4 && buf.subarray(0, 4).toString("ascii") === "GIF8") return "image/gif";
    if (bytes >= 12 && buf.subarray(0, 4).toString("ascii") === "RIFF" && buf.subarray(8, 12).toString("ascii") === "WEBP") return "image/webp";
  } catch {
    // fallback by extension
  }
  const ext = path.extname(fallbackName || filePath).toLowerCase();
  const extMap: Record<string, string> = {
    ".pdf": "application/pdf",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
    ".gif": "image/gif",
    ".doc": "application/msword",
    ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ".xls": "application/vnd.ms-excel",
    ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  };
  return extMap[ext] || "application/octet-stream";
}

/**
 * 2A. XÁC THỰC & PHÂN QUYỀN TẢI / XEM FILE ĐÍNH KÈM CỦA CHUYẾN CÔNG TÁC
 * Bảo vệ Phiếu công tác nước ngoài (foreignTripFormUrl) và Vé máy bay PDF khỏi truy cập trái phép (IDOR).
 */
export async function resolveAuthorizedTripFile(
  tripId: string,
  rawFileUrl: string,
  currentUser: CurrentUser
): Promise<{ fullPath: string; fileName: string; mimeType: string }> {
  const cleanUrl = String(rawFileUrl || "").trim();
  if (!cleanUrl || !cleanUrl.startsWith("/uploads/")) {
    throw new AppError("Đường dẫn tệp không hợp lệ", 400);
  }

  // Tái sử dụng hoàn toàn IDOR guard của getBusinessTripById (Owner / Participant / Approver / HC / Admin)
  const trip = await getBusinessTripById(tripId, currentUser);

  const allowedFiles = new Map<string, string>();
  const addAllowed = (url: unknown, name?: unknown) => {
    if (typeof url === "string" && url.trim()) {
      const normalized = url.trim();
      const base = path.basename(normalized);
      allowedFiles.set(normalized, typeof name === "string" && name.trim() ? name.trim() : base);
    }
  };

  addAllowed(trip.foreignTripFormUrl, `Phieu-Cong-Tac-${trip.code}.pdf`);
  const adminAtts = Array.isArray(trip.adminAttachments) ? (trip.adminAttachments as Array<Record<string, any>>) : [];
  for (const att of adminAtts) {
    addAllowed(att?.fileUrl, att?.fileName);
    addAllowed(att?.ticketFileUrl, att?.fileName);
  }
  for (const it of trip.itineraries || []) {
    addAllowed(it.ticketFileUrl, `Ve-${trip.code}.pdf`);
    addAllowed(it.ticketAttachmentUrl, `Ve-${trip.code}.pdf`);
  }

  const matchedFileName = allowedFiles.get(cleanUrl);
  if (!matchedFileName) {
    throw new AppError("Tệp đính kèm không thuộc chuyến công tác này hoặc đã bị xóa", 404);
  }

  const safeBaseName = path.basename(cleanUrl);
  if (!safeBaseName || safeBaseName.includes("..") || safeBaseName.includes("/") || safeBaseName.includes("\\")) {
    throw new AppError("Tên tệp không hợp lệ", 400);
  }

  const uploadsDir = UPLOAD_DIR;
  const fullPath = path.resolve(uploadsDir, safeBaseName);
  if (!fullPath.startsWith(uploadsDir + path.sep)) {
    throw new AppError("Đường dẫn tệp không hợp lệ", 400);
  }

  if (!fs.existsSync(fullPath)) {
    throw new AppError("Không tìm thấy tệp vật lý trên máy chủ", 404);
  }

  const mimeType = sniffTripFileMimeType(fullPath, matchedFileName);
  return { fullPath, fileName: matchedFileName, mimeType };
}

/**
 * 2B. LẤY THÔNG TIN TRA CỨU CÔNG KHAI (QUICK TRACK / MOBILE BOARDING PASS)
 * Tuân thủ Nghị định 13/2023/NĐ-CP: Tuyệt đối KHÔNG trả về CCCD, Passport, SĐT riêng tư.
 */
export async function getBusinessTripForTracking(id: string) {
  const trip = await prisma.businessTripRequest.findFirst({
    where: {
      OR: [{ id }, { code: id }],
    },
    select: {
      id: true,
      code: true,
      title: true,
      purpose: true,
      status: true,
      currentStep: true,
      totalSteps: true,
      departureRegion: true,
      administrativeRegion: true,
      totalCostNote: true,
      adminUploadedAt: true,
      adminAttachments: true,
      cancelReason: true,
      rescheduleReason: true,
      createdAt: true,
      updatedAt: true,
      requester: {
        select: { id: true, name: true, email: true },
      },
      department: {
        select: { id: true, displayName: true, slug: true },
      },
      participants: {
        select: {
          id: true,
          fullName: true,
          businessEmail: true,
          jobTitle: true,
          employeeRank: true,
          departmentName: true,
          // TUYỆT ĐỐI KHÔNG select: idCardNumber, passportNumber, phoneNumber, dateOfBirth, cccdExpiryDate (bảo vệ thông tin cá nhân)
        },
      },
      itineraries: {
        select: {
          id: true,
          fromLocation: true,
          toLocation: true,
          departureTime: true,
          isReturnTrip: true,
          ticketClass: true,
          bookingCode: true,
          pnr: true,
          flightNumber: true,
          flightCode: true,
          estimatedTime: true,
          ticketNote: true,
          ticketFileUrl: true,
          transport: true,
          passengerEmails: true,
          note: true,
          provisionalFlightNumber: true,
          provisionalDepartureTime: true,
        },
        orderBy: { departureTime: "asc" },
      },
      stays: {
        select: {
          id: true,
          stayType: true,
          province: true,
          hotelName: true,
          confirmedHotelName: true,
          bookingCode: true,
          hotelPreferenceNote: true,
          location: true,
          checkInDate: true,
          checkOutDate: true,
          totalNights: true,
          passengerEmails: true,
          note: true,
          officialHouseBed: {
            select: {
              bedName: true,
              room: {
                select: {
                  roomName: true,
                  house: {
                    select: { name: true, address: true },
                  },
                },
              },
            },
          },
        },
        orderBy: { checkInDate: "asc" },
      },
      approvalLogs: {
        select: {
          id: true,
          step: true,
          stepName: true,
          action: true,
          actorName: true,
          recordTime: true,
          comment: true,
        },
        orderBy: { recordTime: "desc" },
      },
      changeRequests: {
        select: {
          id: true,
          classify: true,
          status: true,
          reason: true,
          createdAt: true,
        },
        orderBy: { createdAt: "desc" },
      },
    },
  });

  if (!trip) {
    throw new AppError("Không tìm thấy thông tin phiếu công tác", 404);
  }

  return applyTicketSourceOfTruth(trip);
}

/**
 * 3. DANH SÁCH CHUYẾN CÔNG TÁC (PHÂN TRANG + TÌM KIẾM + PHÂN QUYỀN)
 */
function isUserAdminOrAgent(currentUser: CurrentUser): boolean {
  return can(currentUser, "view_all");
}

function asPolicyTrip(trip: any): BusinessTripPolicyTrip {
  return trip as BusinessTripPolicyTrip;
}

/**
 * Chuẩn hóa điều kiện lọc `where` cho từng Tab (Single Source of Truth cho cả List & Count):
 * - all: Toàn bộ đơn (không lọc status; user thường chỉ thấy đơn liên quan)
 * - my_requests: Đơn do currentUser tạo (createdById / requesterId)
 * - pending_approvals: Đơn chờ Line Manager cấp 1/2/3 duyệt (WAITING_FOR_APPROVAL)
 *   - Admin/HC thấy toàn bộ đơn WAITING_FOR_APPROVAL (không loại trừ đơn legacy lệch step)
 *   - Manager thường chỉ thấy đơn đang đúng lượt duyệt của mình (step 1: lineManager, step 2: deptHead, step 3: level3)
 * - admin_queue: Đơn chờ Hành chính xử lý/xuất vé hoặc duyệt yêu cầu hủy/đổi lịch
 *   (WAITING_FOR_ADMINISTRATIVE, CANCEL_REQUESTED, RESCHEDULE_REQUESTED)
 */
function buildBusinessTripTabWhere(
  tab: "all" | "my_requests" | "pending_approvals" | "admin_queue",
  currentUser: CurrentUser,
  isAdminOrAgent: boolean
): Prisma.BusinessTripRequestWhereInput {
  const userEmail = (currentUser.email || "").trim();
  const userEmailLower = userEmail.toLowerCase();
  const level3Email = getLevel3ApproverEmail().toLowerCase().trim();
  const isLevel3Approver = Boolean(userEmailLower) && userEmailLower === level3Email;

  const participantEmailFilter = (
    field: "businessEmail" | "lineManagerEmail" | "deptHeadEmail"
  ): Prisma.BusinessTripParticipantWhereInput => ({
    [field]: { equals: userEmail, mode: "insensitive" },
  });

  if (tab === "pending_approvals") {
    if (!isAdminOrAgent) {
      const stepConditions: Prisma.BusinessTripRequestWhereInput[] = [
        {
          currentStep: 1,
          participants: {
            some: participantEmailFilter("lineManagerEmail"),
          },
        },
        {
          currentStep: 2,
          participants: {
            some: participantEmailFilter("deptHeadEmail"),
          },
        },
      ];
      if (isLevel3Approver) {
        stepConditions.push({ currentStep: 3 });
      }
      return {
        status: "WAITING_FOR_APPROVAL",
        OR: stepConditions,
      };
    }
    return {
      status: "WAITING_FOR_APPROVAL",
    };
  }

  if (tab === "admin_queue") {
    const baseWhere: Prisma.BusinessTripRequestWhereInput = {
      status: {
        in: ["WAITING_FOR_ADMINISTRATIVE", "CANCEL_REQUESTED", "RESCHEDULE_REQUESTED"],
      },
    };
    if (!isAdminOrAgent) {
      return {
        ...baseWhere,
        OR: [
          { requesterId: currentUser.id },
          { createdById: currentUser.id },
          {
            participants: {
              some: {
                OR: [
                  participantEmailFilter("businessEmail"),
                  participantEmailFilter("lineManagerEmail"),
                  participantEmailFilter("deptHeadEmail"),
                ],
              },
            },
          },
        ],
      };
    }
    return baseWhere;
  }

  if (tab === "my_requests") {
    return {
      OR: [
        { createdById: currentUser.id },
        { requesterId: currentUser.id },
      ],
    };
  }

  // Tab "all"
  if (!isAdminOrAgent) {
    const allOr: Prisma.BusinessTripRequestWhereInput[] = [
      { requesterId: currentUser.id },
      { createdById: currentUser.id },
      {
        participants: {
          some: {
            OR: [
              participantEmailFilter("businessEmail"),
              participantEmailFilter("lineManagerEmail"),
              participantEmailFilter("deptHeadEmail"),
            ],
          },
        },
      },
    ];
    if (isLevel3Approver) {
      allOr.push({ totalSteps: 3 });
    }
    return { OR: allOr };
  }

  return {};
}

export async function getBusinessTripTabCounts(currentUser: CurrentUser) {
  const isAdminOrAgent = isUserAdminOrAgent(currentUser);
  const allWhere = buildBusinessTripTabWhere("all", currentUser, isAdminOrAgent);
  const confirmedWhere: Prisma.BusinessTripRequestWhereInput =
    Object.keys(allWhere).length > 0
      ? { AND: [allWhere, { status: "CONFIRMED" }] }
      : { status: "CONFIRMED" };

  const [totalCount, myCount, managerCount, adminCount, confirmedCount] = await Promise.all([
    prisma.businessTripRequest.count({
      where: allWhere,
    }),
    prisma.businessTripRequest.count({
      where: buildBusinessTripTabWhere("my_requests", currentUser, isAdminOrAgent),
    }),
    prisma.businessTripRequest.count({
      where: buildBusinessTripTabWhere("pending_approvals", currentUser, isAdminOrAgent),
    }),
    prisma.businessTripRequest.count({
      where: buildBusinessTripTabWhere("admin_queue", currentUser, isAdminOrAgent),
    }),
    prisma.businessTripRequest.count({
      where: confirmedWhere,
    }),
  ]);

  return {
    totalCount,
    myCount,
    managerCount,
    adminCount,
    confirmedCount,
  };
}

export async function listBusinessTrips(query: BusinessTripQuery, currentUser: CurrentUser) {
  const page = Math.max(1, parseInt(query.page || "1", 10));
  const limit = Math.max(1, Math.min(100, parseInt(query.limit || "20", 10)));
  const skip = (page - 1) * limit;

  const andFilters: Prisma.BusinessTripRequestWhereInput[] = [];

  // Lọc theo trạng thái
  if (query.status) {
    andFilters.push({ status: query.status as any });
  }

  // Lọc theo phòng ban
  if (query.departmentId) {
    andFilters.push({ departmentId: query.departmentId });
  }

  // Lọc theo khu vực (DOMESTIC gom toàn bộ enum trong nước NORTH/CENTRAL/SOUTHERN để không mất đơn cũ)
  if (query.departureRegion) {
    if (query.departureRegion === "DOMESTIC") {
      andFilters.push({ departureRegion: { in: ["NORTH", "CENTRAL", "SOUTHERN"] } });
    } else if (query.departureRegion === "ABROAD") {
      andFilters.push({ departureRegion: "ABROAD" });
    } else {
      andFilters.push({ departureRegion: query.departureRegion as any });
    }
  }
  if (query.administrativeRegion) {
    andFilters.push({ administrativeRegion: query.administrativeRegion as any });
  }

  // Lọc theo dịch vụ (dùng some: {} để không sót đơn đăng ký cả 2 dịch vụ)
  if (query.service === "FLIGHT") {
    andFilters.push({ itineraries: { some: {} } });
  } else if (query.service === "STAY") {
    andFilters.push({ stays: { some: {} } });
  }

  // Lọc theo khoảng ngày (bỏ qua nếu ngày không hợp lệ để tránh lỗi Prisma Invalid Date)
  if (query.from || query.to) {
    const fromDate = parseSafeDate(query.from);
    const toDate = parseSafeDate(query.to);
    if (fromDate || toDate) {
      const dateFilter: Prisma.DateTimeFilter = {};
      if (fromDate) dateFilter.gte = fromDate;
      if (toDate) dateFilter.lte = toDate;
      andFilters.push({ createdAt: dateFilter });
    }
  }

  // Tìm kiếm từ khóa (mã đơn, tiêu đề, mục đích, người đề xuất, tên/email hành khách)
  if (query.search && query.search.trim()) {
    const s = query.search.trim();
    andFilters.push({
      OR: [
        { code: { contains: s, mode: "insensitive" } },
        { title: { contains: s, mode: "insensitive" } },
        { purpose: { contains: s, mode: "insensitive" } },
        {
          requester: {
            OR: [
              { name: { contains: s, mode: "insensitive" } },
              { email: { contains: s, mode: "insensitive" } },
            ],
          },
        },
        {
          participants: {
            some: {
              OR: [
                { fullName: { contains: s, mode: "insensitive" } },
                { businessEmail: { contains: s, mode: "insensitive" } },
              ],
            },
          },
        },
      ],
    });
  }

  // Phân quyền theo tab và vai trò người dùng (dùng chung buildBusinessTripTabWhere với API Count)
  const isAdminOrAgent = isUserAdminOrAgent(currentUser);
  const activeTab =
    query.tab === "pending_approvals" ||
    query.tab === "admin_queue" ||
    query.tab === "my_requests"
      ? query.tab
      : "all";
  const tabWhere = buildBusinessTripTabWhere(activeTab, currentUser, isAdminOrAgent);
  if (Object.keys(tabWhere).length > 0) {
    andFilters.push(tabWhere);
  }

  const whereClause: Prisma.BusinessTripRequestWhereInput =
    andFilters.length > 0 ? { AND: andFilters } : {};

  const [total, items] = await Promise.all([
    prisma.businessTripRequest.count({ where: whereClause }),
    prisma.businessTripRequest.findMany({
      where: whereClause,
      skip,
      take: limit,
      orderBy:
        query.tab === "pending_approvals" || query.tab === "admin_queue"
          ? [{ isResubmitted: "desc" }, { updatedAt: "desc" }, { createdAt: "desc" }]
          : [{ updatedAt: "desc" }, { createdAt: "desc" }],
      include: {
        requester: {
          select: { id: true, name: true, email: true },
        },
        department: {
          select: { id: true, displayName: true, slug: true },
        },
        participants: {
          select: { id: true, fullName: true, dateOfBirth: true, businessEmail: true, jobTitle: true },
        },
        itineraries: {
          select: {
            id: true,
            transport: true,
            ticketClass: true,
            fromLocation: true,
            toLocation: true,
            departureTime: true,
            provisionalFlightNumber: true,
            provisionalDepartureTime: true,
          },
        },
        stays: {
          select: { id: true, stayType: true, location: true, checkInDate: true, checkOutDate: true },
        },
        carRequests: {
          select: { id: true, pickupPoint: true, dropoffPoint: true, status: true },
        },
      },
    }),
  ]);

  return {
    data: items,
    meta: {
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit) || 1,
    },
  };
}

/**
 * Tạo snapshot toàn bộ dữ liệu chuyến công tác ngay trước khi chuyển sang REQUEST_UPDATE
 * để làm cơ sở so sánh (Changes Diff) khi người đặt chỉnh sửa và gửi lại.
 */
export interface BusinessTripSnapshotData {
  snapshotAt: string;
  revisionReason: string;
  requestedBy: {
    id: string;
    name: string;
    email: string;
  };
  previousStatus: string;
  previousStep: number;
  title: string;
  purpose: string | null;
  costCenterCode: string | null;
  departureRegion: string;
  administrativeRegion: string;
  estimatePlaneCost: number;
  estimateHotelCost: number;
  estimateOtherCost: number;
  totalEstimateCost: number;
  hasCarBooking: boolean;
  carBookingNote: string | null;
  note: string | null;
  participants: Array<{
    fullName: string;
    dateOfBirth: string | null;
    businessEmail: string;
    phoneNumber: string | null;
    jobTitle: string | null;
    employeeRank: string | null;
    idCardNumber: string | null;
    passportNumber: string | null;
    lineManagerEmail: string | null;
    deptHeadEmail: string | null;
  }>;
  itineraries: Array<{
    transport: string;
    ticketClass: string;
    fromLocation: string;
    toLocation: string;
    departureTime: string;
    isReturnTrip: boolean;
    note: string | null;
  }>;
  stays: Array<{
    stayType: string;
    location: string;
    checkInDate: string;
    checkOutDate: string;
    totalNights: number;
    hotelName: string | null;
    officialHouseBedId: string | null;
    budgetPerNight: number | null;
    note: string | null;
  }>;
  carRequests: Array<{
    pickupPoint: string;
    dropoffPoint: string;
    startTime: string;
    endTime: string;
    numberOfPassengers: number;
    isRoundTrip: boolean;
    isOvernight: boolean;
  }>;
}

function buildBusinessTripSnapshot(
  trip: any,
  reason: string,
  actor: CurrentUser
): BusinessTripSnapshotData {
  return {
    snapshotAt: new Date().toISOString(),
    revisionReason: reason,
    requestedBy: {
      id: actor.id,
      name: actor.name,
      email: actor.email,
    },
    previousStatus: trip.status,
    previousStep: trip.currentStep,
    title: trip.title || "",
    purpose: trip.purpose ?? null,
    costCenterCode: trip.costCenterCode ?? null,
    departureRegion: trip.departureRegion || "SOUTHERN",
    administrativeRegion: trip.administrativeRegion || "SOUTHERN",
    estimatePlaneCost: Number(trip.estimatePlaneCost || 0),
    estimateHotelCost: Number(trip.estimateHotelCost || 0),
    estimateOtherCost: Number(trip.estimateOtherCost || 0),
    totalEstimateCost: Number(trip.totalEstimateCost || 0),
    hasCarBooking: Boolean(trip.hasCarBooking),
    carBookingNote: trip.carBookingNote ?? null,
    note: trip.note ?? null,
    participants: (trip.participants || []).map((p: any) => ({
      fullName: p.fullName || "",
      dateOfBirth: toVnDateOnly(p.dateOfBirth),
      businessEmail: p.businessEmail || "",
      phoneNumber: p.phoneNumber ?? null,
      jobTitle: p.jobTitle ?? null,
      employeeRank: p.employeeRank ?? null,
      idCardNumber: p.idCardNumber ?? null,
      passportNumber: p.passportNumber ?? null,
      lineManagerEmail: p.lineManagerEmail ?? null,
      deptHeadEmail: p.deptHeadEmail ?? null,
    })),
    itineraries: (trip.itineraries || []).map((it: any) => ({
      transport: it.transport || "FLIGHTS",
      ticketClass: it.ticketClass || "ECONOMY",
      fromLocation: it.fromLocation || "",
      toLocation: it.toLocation || "",
      departureTime: it.departureTime ? new Date(it.departureTime).toISOString() : "",
      isReturnTrip: Boolean(it.isReturnTrip),
      note: it.note ?? null,
    })),
    stays: (trip.stays || []).map((st: any) => ({
      stayType: st.stayType || "PUBLIC_HOUSE",
      location: st.location || "",
      checkInDate: toVnDateOnly(st.checkInDate) || "",
      checkOutDate: toVnDateOnly(st.checkOutDate) || "",
      totalNights: Number(st.totalNights || 1),
      hotelName: st.hotelName ?? null,
      officialHouseBedId: st.officialHouseBedId ?? null,
      budgetPerNight: st.budgetPerNight !== null && st.budgetPerNight !== undefined ? Number(st.budgetPerNight) : null,
      note: st.note ?? null,
    })),
    carRequests: (trip.carRequests || []).map((c: any) => ({
      pickupPoint: c.pickupPoint || "",
      dropoffPoint: c.dropoffPoint || "",
      startTime: c.startTime ? new Date(c.startTime).toISOString() : "",
      endTime: c.endTime ? new Date(c.endTime).toISOString() : "",
      numberOfPassengers: Number(c.numberOfPassengers || 1),
      isRoundTrip: Boolean(c.isRoundTrip),
      isOvernight: Boolean(c.isOvernight),
    })),
  };
}

function formatMoneyVnd(val: unknown): string {
  const num = Number(val || 0);
  return new Intl.NumberFormat("vi-VN").format(num) + " ₫";
}

function formatShortDateTime(val: unknown): string {
  if (!val) return "—";
  const d = parseSafeDate(val);
  if (!d) return String(val);
  return d.toLocaleString("vi-VN", {
    timeZone: VN_TIME_ZONE,
    hour: "2-digit",
    minute: "2-digit",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

/**
 * So sánh dữ liệu chuyến công tác mới với `previousSnapshot` để ghi nhận vào AuditLog & Email.
 * Chuẩn hóa text (`.trim()`, `null`/`undefined`/`""` bằng nhau), ngày giờ theo `Asia/Ho_Chi_Minh` (đến phút),
 * và loại lưu trú trước khi đối chiếu — chỉ trả về các mục thực sự thay đổi.
 */
export function summarizeSnapshotChanges(
  snapshot: BusinessTripSnapshotData | null | undefined,
  current: any
): string[] {
  if (!snapshot) return [];
  const changes: string[] = [];

  if (normText(snapshot.title) !== normText(current.title)) {
    changes.push(`Tiêu đề: "${normText(snapshot.title) || "—"}" → "${normText(current.title) || "—"}"`);
  }
  if (normText(snapshot.purpose) !== normText(current.purpose)) {
    changes.push(`Mục đích: "${normText(snapshot.purpose) || "—"}" → "${normText(current.purpose) || "—"}"`);
  }
  const toScopeLabel = (r?: string | null) => (r === "ABROAD" ? "Nước ngoài" : "Trong nước");
  if (toScopeLabel(snapshot.departureRegion) !== toScopeLabel(current.departureRegion)) {
    changes.push(
      `Khu vực công tác: ${toScopeLabel(snapshot.departureRegion)} → ${toScopeLabel(current.departureRegion)}`
    );
  }

  if (Number(snapshot.estimatePlaneCost || 0) !== Number(current.estimatePlaneCost || 0)) {
    changes.push(
      `Dự toán vé máy bay: ${formatMoneyVnd(snapshot.estimatePlaneCost)} → ${formatMoneyVnd(current.estimatePlaneCost)}`
    );
  }
  if (Number(snapshot.estimateHotelCost || 0) !== Number(current.estimateHotelCost || 0)) {
    changes.push(
      `Dự toán khách sạn: ${formatMoneyVnd(snapshot.estimateHotelCost)} → ${formatMoneyVnd(current.estimateHotelCost)}`
    );
  }
  if (Number(snapshot.estimateOtherCost || 0) !== Number(current.estimateOtherCost || 0)) {
    changes.push(
      `Chi phí khác: ${formatMoneyVnd(snapshot.estimateOtherCost)} → ${formatMoneyVnd(current.estimateOtherCost)}`
    );
  }
  if (Number(snapshot.totalEstimateCost || 0) !== Number(current.totalEstimateCost || 0)) {
    changes.push(
      `Tổng dự toán: ${formatMoneyVnd(snapshot.totalEstimateCost)} → ${formatMoneyVnd(current.totalEstimateCost)}`
    );
  }

  // So sánh hành khách (ưu tiên khớp theo email / mã NV trước khi fallback sang vị trí index)
  const oldParts = snapshot.participants || [];
  const newParts = current.participants || [];
  if (oldParts.length !== newParts.length) {
    changes.push(`Số hành khách: ${oldParts.length} người → ${newParts.length} người`);
  }
  const getPartKey = (p: any, idx: number) =>
    (p?.businessEmail && String(p.businessEmail).trim().toLowerCase()) ||
    (p?.employeeCode && String(p.employeeCode).trim().toLowerCase()) ||
    `#idx-${idx}`;

  const oldPartMap = new Map<string, { item: any; idx: number }>();
  oldParts.forEach((op: any, idx: number) => oldPartMap.set(getPartKey(op, idx), { item: op, idx }));
  const matchedOldKeys = new Set<string>();

  newParts.forEach((np: any, idx: number) => {
    const key = getPartKey(np, idx);
    const matched = oldPartMap.get(key) || (idx < oldParts.length && !matchedOldKeys.has(getPartKey(oldParts[idx], idx))
      ? { item: oldParts[idx], idx }
      : undefined);

    if (!matched) {
      changes.push(`Thêm hành khách #${idx + 1}: ${normText(np.fullName)}`);
      return;
    }
    matchedOldKeys.add(getPartKey(matched.item, matched.idx));
    const op = matched.item;
    const partDiffs: string[] = [];
    if (normText(op.fullName) !== normText(np.fullName)) {
      partDiffs.push(`Tên (${normText(op.fullName)} → ${normText(np.fullName)})`);
    }
    const opDob = toVnDateOnly(op.dateOfBirth);
    const npDob = toVnDateOnly(np.dateOfBirth);
    if (opDob !== npDob) partDiffs.push(`Ngày sinh (${opDob || "—"} → ${npDob || "—"})`);
    const opDocRaw = normText(op.idCardNumber) || normText(op.passportNumber);
    const npDocRaw = normText(np.idCardNumber) || normText(np.passportNumber);
    if (opDocRaw !== npDocRaw) {
      partDiffs.push(`CCCD/Passport (${maskSensitiveDoc(opDocRaw) || "—"} → ${maskSensitiveDoc(npDocRaw) || "—"})`);
    }
    if (normText(op.businessEmail).toLowerCase() !== normText(np.businessEmail).toLowerCase()) {
      partDiffs.push(`Email (${normText(op.businessEmail)} → ${normText(np.businessEmail)})`);
    }
    if (normText(op.employeeRank) !== normText(np.employeeRank)) {
      partDiffs.push(`Cấp bậc (${normText(op.employeeRank) || "—"} → ${normText(np.employeeRank) || "—"})`);
    }
    if (partDiffs.length > 0) {
      changes.push(`Hành khách #${idx + 1} (${normText(np.fullName)}): ${partDiffs.join(", ")}`);
    }
  });

  oldParts.forEach((op: any, idx: number) => {
    const key = getPartKey(op, idx);
    if (!matchedOldKeys.has(key)) {
      changes.push(`Xóa hành khách #${idx + 1}: ${normText(op.fullName)}`);
    }
  });

  // So sánh lịch trình chuyến bay
  const oldIts = snapshot.itineraries || [];
  const newIts = current.itineraries || [];
  if (oldIts.length !== newIts.length) {
    changes.push(`Số chặng bay: ${oldIts.length} chặng → ${newIts.length} chặng`);
  }
  const maxIts = Math.max(oldIts.length, newIts.length);
  for (let i = 0; i < maxIts; i++) {
    const oi = oldIts[i];
    const ni = newIts[i];
    if (!oi && ni) {
      changes.push(`Thêm Chặng bay ${i + 1}: ${normText(ni.fromLocation)} → ${normText(ni.toLocation)} (${formatShortDateTime(ni.departureTime)})`);
    } else if (oi && !ni) {
      changes.push(`Xóa Chặng bay ${i + 1}: ${normText(oi.fromLocation)} → ${normText(oi.toLocation)}`);
    } else if (oi && ni) {
      const itDiffs: string[] = [];
      if (normText(oi.fromLocation) !== normText(ni.fromLocation) || normText(oi.toLocation) !== normText(ni.toLocation)) {
        itDiffs.push(`Lộ trình (${normText(oi.fromLocation)} → ${normText(oi.toLocation)} đổi thành ${normText(ni.fromLocation)} → ${normText(ni.toLocation)})`);
      }
      if (toVnMinuteKey(oi.departureTime) !== toVnMinuteKey(ni.departureTime)) {
        itDiffs.push(`Giờ bay (${formatShortDateTime(oi.departureTime)} → ${formatShortDateTime(ni.departureTime)})`);
      }
      if ((normText(oi.ticketClass) || "ECONOMY") !== (normText(ni.ticketClass) || "ECONOMY")) {
        itDiffs.push(`Hạng vé (${oi.ticketClass || "ECONOMY"} → ${ni.ticketClass || "ECONOMY"})`);
      }
      if (itDiffs.length > 0) {
        changes.push(`Chặng bay ${i + 1}: ${itDiffs.join(", ")}`);
      }
    }
  }

  // So sánh lưu trú
  const oldStays = snapshot.stays || [];
  const newStays = current.stays || [];
  if (oldStays.length !== newStays.length) {
    changes.push(`Số điểm lưu trú: ${oldStays.length} → ${newStays.length}`);
  }
  const maxStays = Math.max(oldStays.length, newStays.length);
  for (let i = 0; i < maxStays; i++) {
    const os = oldStays[i];
    const ns = newStays[i];
    if (!os && ns) {
      changes.push(`Thêm Lưu trú #${i + 1}: ${normText(ns.location)} (${normStayType(ns.stayType)})`);
    } else if (os && !ns) {
      changes.push(`Xóa Lưu trú #${i + 1}: ${normText(os.location)}`);
    } else if (os && ns) {
      const stDiffs: string[] = [];
      const osType = normStayType(os.stayType);
      const nsType = normStayType(ns.stayType);
      if (osType !== nsType) stDiffs.push(`Loại hình (${osType} → ${nsType})`);
      if (normText(os.location) !== normText(ns.location)) {
        stDiffs.push(`Địa điểm (${normText(os.location)} → ${normText(ns.location)})`);
      }
      const osIn = toVnDateOnly(os.checkInDate) || "";
      const osOut = toVnDateOnly(os.checkOutDate) || "";
      const nsIn = toVnDateOnly(ns.checkInDate) || "";
      const nsOut = toVnDateOnly(ns.checkOutDate) || "";
      if (osIn !== nsIn || osOut !== nsOut) {
        stDiffs.push(`Thời gian (${osIn}→${osOut} đổi thành ${nsIn}→${nsOut})`);
      }
      if (normText(os.hotelName) !== normText(ns.hotelName)) {
        stDiffs.push(`Khách sạn (${normText(os.hotelName) || "—"} → ${normText(ns.hotelName) || "—"})`);
      }
      if (stDiffs.length > 0) {
        changes.push(`Lưu trú #${i + 1}: ${stDiffs.join(", ")}`);
      }
    }
  }

  return changes;
}

/**
 * Helper guard: Kiểm tra và chặn cứng mọi thao tác mutating đặt/duyệt khi đơn đã Hoàn tất (CONFIRMED)
 */
function assertNotConfirmed(
  trip: { status: string; code?: string },
  actionName = "chỉnh sửa hoặc thay đổi trạng thái đặt dịch vụ"
): void {
  if (trip.status === "CONFIRMED") {
    throw new AppError(
      `Chuyến công tác đã hoàn tất, không thể ${actionName}.`,
      400
    );
  }
}

function maskSensitiveDoc(doc: string | null | undefined): string {
  if (!doc) return "";
  const trimmed = doc.trim();
  if (trimmed.length <= 4) return "***";
  return `${"*".repeat(Math.min(6, trimmed.length - 3))}${trimmed.slice(-3)}`;
}

/**
 * 4. CẬP NHẬT YÊU CẦU CÔNG TÁC & GỬI LẠI PHÊ DUYỆT (RESUBMIT)
 */
export async function updateBusinessTrip(
  id: string,
  input: UpdateBusinessTripInput,
  currentUser: CurrentUser
) {
  const existing = await prisma.businessTripRequest.findUnique({
    where: { id },
    include: {
      participants: true,
      itineraries: { orderBy: { departureTime: "asc" } },
      stays: { orderBy: { checkInDate: "asc" } },
      carRequests: { orderBy: { startTime: "asc" } },
      approvalLogs: true,
    },
  });

  if (!existing) {
    throw new AppError("Không tìm thấy chuyến công tác để cập nhật", 404);
  }

  // Khóa cứng khi chuyến công tác đã Hoàn tất
  assertNotConfirmed(existing, "chỉnh sửa thông tin");

  // Chống IDOR: Chỉ người tạo đơn (requesterId hoặc createdById) hoặc Admin mới được phép cập nhật & gửi lại đơn
  const isOwner = existing.requesterId === currentUser.id || existing.createdById === currentUser.id;
  const isAdmin = can(currentUser, "admin_override");
  if (!isOwner && !isAdmin) {
    throw new AppError(
      "Chỉ người tạo đơn mới có quyền chỉnh sửa và gửi lại phê duyệt chuyến công tác này",
      403
    );
  }

  // Cho phép sửa khi đơn ở trạng thái DRAFT, REQUEST_UPDATE, REJECTED hoặc WAITING_FOR_APPROVAL ở Cấp 1 (chưa có cấp nào duyệt)
  if (
    existing.status !== "DRAFT" &&
    existing.status !== "REQUEST_UPDATE" &&
    existing.status !== "REJECTED" &&
    existing.status !== "WAITING_FOR_APPROVAL"
  ) {
    throw new AppError(
      `Không thể chỉnh sửa chuyến công tác ở trạng thái ${existing.status}. Khi đơn đã duyệt (APPROVED), vui lòng gửi Yêu cầu đổi lịch!`,
      400
    );
  }

  if (existing.status === "WAITING_FOR_APPROVAL" && existing.currentStep !== 1) {
    throw new AppError(
      "Đơn đã được phê duyệt Cấp 1, không thể chỉnh sửa nội dung đơn. Vui lòng nhờ cấp duyệt yêu cầu bổ sung (Request Update) hoặc gửi Yêu cầu đổi lịch.",
      400
    );
  }

  const isSubmitting = input.isDraft === false;
  const isResubmittingFromRejected = isSubmitting && existing.status === "REJECTED";
  const isResubmittingFromRevision =
    isSubmitting &&
    !isResubmittingFromRejected &&
    (existing.status === "REQUEST_UPDATE" ||
      Boolean(existing.revisionReason) ||
      Boolean(existing.previousSnapshot));

  // Khi gửi lại từ REQUEST_UPDATE, khôi phục về trạng thái chờ duyệt tương ứng (WAITING_FOR_APPROVAL hoặc WAITING_FOR_ADMINISTRATIVE)
  // Khi gửi lại từ REJECTED, reset sạch về WAITING_FOR_APPROVAL bước 1
  const targetApprovalStatus =
    existing.status === "REQUEST_UPDATE" && existing.previousStatus === "WAITING_FOR_ADMINISTRATIVE"
      ? "WAITING_FOR_ADMINISTRATIVE"
      : "WAITING_FOR_APPROVAL";

  const newStatus = isSubmitting ? targetApprovalStatus : existing.status;
  const newStep =
    existing.status === "REQUEST_UPDATE"
      ? existing.currentStep || 1
      : existing.status === "WAITING_FOR_APPROVAL" || existing.status === "REJECTED"
        ? 1
        : existing.currentStep;

  const totalEstimateCost =
    input.estimatePlaneCost !== undefined || input.estimateHotelCost !== undefined || input.estimateOtherCost !== undefined
      ? (input.estimatePlaneCost ?? Number(existing.estimatePlaneCost)) +
      (input.estimateHotelCost ?? Number(existing.estimateHotelCost)) +
      (input.estimateOtherCost ?? Number(existing.estimateOtherCost))
      : undefined;

  // Chuẩn bị dữ liệu mới để đối chiếu với previousSnapshot
  const candidateForDiff = {
    title: input.title ?? existing.title,
    purpose: input.purpose !== undefined ? input.purpose : existing.purpose,
    costCenterCode: input.costCenterCode !== undefined ? input.costCenterCode : existing.costCenterCode,
    departureRegion: input.departureRegion ?? existing.departureRegion,
    administrativeRegion: input.administrativeRegion ?? existing.administrativeRegion,
    estimatePlaneCost: input.estimatePlaneCost !== undefined ? input.estimatePlaneCost : Number(existing.estimatePlaneCost),
    estimateHotelCost: input.estimateHotelCost !== undefined ? input.estimateHotelCost : Number(existing.estimateHotelCost),
    estimateOtherCost: input.estimateOtherCost !== undefined ? input.estimateOtherCost : Number(existing.estimateOtherCost),
    totalEstimateCost: totalEstimateCost !== undefined ? totalEstimateCost : Number(existing.totalEstimateCost),
    hasCarBooking: input.hasCarBooking !== undefined ? input.hasCarBooking : existing.hasCarBooking,
    participants: input.participants ?? existing.participants,
    itineraries: input.itineraries ?? existing.itineraries,
    stays: input.stays ?? existing.stays,
    carRequests: input.carRequests ?? existing.carRequests,
  };

  const changesSummary = isResubmittingFromRevision
    ? summarizeSnapshotChanges(existing.previousSnapshot as unknown as BusinessTripSnapshotData, candidateForDiff)
    : [];

  const logCommentParts: string[] = [];
  if (input.note && input.note.trim()) {
    logCommentParts.push(input.note.trim());
  }
  if (isResubmittingFromRevision) {
    if (changesSummary.length > 0) {
      logCommentParts.push(`Đã bổ sung & chỉnh sửa (${changesSummary.length} mục): ${changesSummary.join(" | ")}`);
    } else {
      logCommentParts.push("Đã kiểm tra và gửi lại đơn phê duyệt theo yêu cầu");
    }
  }

  const now = new Date();
  const verifiedApprovers = input.participants
    ? await resolveVerifiedParticipantApprovers(input.participants)
    : new Map<string, { lineManagerEmail: string | null; deptHeadEmail: string | null }>();

  const updatedTrip = await prisma.$transaction(async (tx) => {
    await claimTripTransition(tx, existing);
    // Cập nhật quan hệ nếu có payload
    if (input.participants) {
      await tx.businessTripParticipant.deleteMany({ where: { tripId: id } });
      await tx.businessTripParticipant.createMany({
        data: input.participants.map((p) => {
          const normEmail = (p.businessEmail || "").trim().toLowerCase();
          const verified = normEmail ? verifiedApprovers.get(normEmail) : undefined;
          return {
            tripId: id,
            userId: p.userId || null,
            employeeCode: p.employeeCode || null,
            fullName: p.fullName,
            dateOfBirth: parseSafeDate(p.dateOfBirth),
            businessEmail: normEmail,
            phoneNumber: p.phoneNumber || null,
            jobTitle: p.jobTitle || null,
            departmentName: p.departmentName || null,
            employeeRank: p.employeeRank || null,
            costCenterCode: p.costCenterCode || null,
            haveVisa: Boolean(p.haveVisa),
            passportNumber: p.passportNumber || null,
            idCardNumber: p.idCardNumber || null,
            cccdExpiryDate: parseSafeDate(p.cccdExpiryDate),
            lineManagerEmail: verified?.lineManagerEmail || p.lineManagerEmail || null,
            deptHeadEmail: verified?.deptHeadEmail || p.deptHeadEmail || null,
          };
        }),
      });
    }

    if (input.itineraries) {
      const existingItMap = new Map(existing.itineraries.map((it) => [it.id, it]));
      const keptItineraryIds = new Set(
        input.itineraries
          .map((it) => it.id)
          .filter((itId): itId is string => Boolean(itId && existingItMap.has(itId)))
      );
      const removedItineraryIds = existing.itineraries
        .filter((it) => !keptItineraryIds.has(it.id))
        .map((it) => it.id);

      if (removedItineraryIds.length > 0) {
        await tx.businessTripItinerary.deleteMany({
          where: { tripId: id, id: { in: removedItineraryIds } },
        });
      }

      for (const it of input.itineraries) {
        const depTime = parseSafeDate(it.departureTime) || new Date();
        if (it.id && existingItMap.has(it.id)) {
          // Chỉ cập nhật các trường nhân viên được phép sửa, bảo toàn 100% thông tin vé/chi phí của Hành chính
          await tx.businessTripItinerary.update({
            where: { id: it.id },
            data: {
              transport: "FLIGHTS",
              ticketClass: it.ticketClass || "ECONOMY",
              fromLocation: it.fromLocation,
              toLocation: it.toLocation,
              departureTime: depTime,
              isReturnTrip: Boolean(it.isReturnTrip),
              passengerEmails: it.passengerEmails ?? [],
              ...(it.note !== undefined ? { note: it.note ?? null } : {}),
            },
          });
        } else {
          const pnrOrBooking = it.pnr || it.bookingCode || null;
          const flightCodeOrNum = it.flightCode || null;
          const priceDec =
            it.ticketPrice !== undefined && it.ticketPrice !== null
              ? new Prisma.Decimal(it.ticketPrice)
              : null;
          await tx.businessTripItinerary.create({
            data: {
              tripId: id,
              transport: "FLIGHTS",
              ticketClass: it.ticketClass || "ECONOMY",
              fromLocation: it.fromLocation,
              toLocation: it.toLocation,
              departureTime: depTime,
              isReturnTrip: Boolean(it.isReturnTrip),
              passengerEmails: it.passengerEmails ?? [],
              flightCode: flightCodeOrNum,
              bookingCode: pnrOrBooking,
              pnr: pnrOrBooking,
              estimatedTime: it.estimatedTime ?? null,
              ticketNote: it.ticketNote ?? null,
              ticketPrice: priceDec,
              ticketFileUrl: it.ticketFileUrl ?? null,
              note: it.note ?? null,
            },
          });
        }
      }
    }

    if (input.stays) {
      const existingStayMap = new Map(existing.stays.map((st) => [st.id, st]));
      const keptStayIds = new Set(
        input.stays
          .map((st) => st.id)
          .filter((stId): stId is string => Boolean(stId && existingStayMap.has(stId)))
      );
      const removedStayIds = existing.stays
        .filter((st) => !keptStayIds.has(st.id))
        .map((st) => st.id);

      if (removedStayIds.length > 0) {
        await tx.businessTripStay.deleteMany({
          where: { tripId: id, id: { in: removedStayIds } },
        });
      }

      for (const st of input.stays) {
        if (st.id && existingStayMap.has(st.id)) {
          // Chỉ cập nhật các trường nhân viên được phép sửa, bảo toàn 100% confirmedHotelName / bookingCode / actualCost / adminNotes của Hành chính
          await tx.businessTripStay.update({
            where: { id: st.id },
            data: {
              stayType: st.stayType,
              province: st.province ?? null,
              location: st.location || "Địa điểm công tác",
              checkInDate: parseSafeDate(st.checkInDate) || new Date(),
              checkOutDate: parseSafeDate(st.checkOutDate) || new Date(),
              totalNights: st.totalNights || 1,
              passengerEmails: st.passengerEmails ?? [],
              hotelName: st.hotelName || null,
              hotelPreferenceNote: st.hotelPreferenceNote ?? null,
              ...(st.note !== undefined ? { note: st.note ?? null } : {}),
            },
          });
        } else {
          await tx.businessTripStay.create({
            data: {
              tripId: id,
              stayType: st.stayType,
              province: st.province ?? null,
              location: st.location || "Địa điểm công tác",
              checkInDate: parseSafeDate(st.checkInDate) || new Date(),
              checkOutDate: parseSafeDate(st.checkOutDate) || new Date(),
              totalNights: st.totalNights || 1,
              passengerEmails: st.passengerEmails ?? [],
              officialHouseBedId: st.officialHouseBedId || null,
              hotelName: st.hotelName || null,
              hotelPreferenceNote: st.hotelPreferenceNote ?? null,
              budgetPerNight: st.budgetPerNight ? new Prisma.Decimal(st.budgetPerNight) : null,
              note: st.note ?? null,
            },
          });
        }
      }
    }

    if (input.carRequests) {
      await tx.businessTripCarRequest.deleteMany({ where: { tripId: id } });
      await tx.businessTripCarRequest.createMany({
        data: input.carRequests.map((c) => ({
          tripId: id,
          pickupPoint: c.pickupPoint,
          dropoffPoint: c.dropoffPoint,
          startTime: parseSafeDate(c.startTime) || new Date(),
          endTime: parseSafeDate(c.endTime) || new Date(),
          numberOfPassengers: c.numberOfPassengers || 1,
          isRoundTrip: Boolean(c.isRoundTrip),
          isOvernight: Boolean(c.isOvernight),
        })),
      });
    }

    const effectiveDepartureRegion = input.departureRegion ?? existing.departureRegion;
    const effectiveAdminRegion = input.administrativeRegion ?? existing.administrativeRegion;
    const effectiveForeignFormUrl =
      input.foreignTripFormUrl !== undefined ? input.foreignTripFormUrl : (existing as any).foreignTripFormUrl;
    const resolvedSteps = resolveTripTotalSteps({
      departureRegion: effectiveDepartureRegion,
      administrativeRegion: effectiveAdminRegion,
      foreignTripFormUrl: effectiveForeignFormUrl,
      totalSteps: input.totalSteps ?? existing.totalSteps,
    });

    // Đồng bộ lại Tổng Kinh Phí thực tế = tổng chi phí chặng bay + tổng chi phí lưu trú + chi phí đổi vé đã duyệt
    const [txItineraries, txStays, txApprovedChanges] = await Promise.all([
      tx.businessTripItinerary.findMany({
        where: { tripId: id },
        select: { ticketPrice: true, actualCost: true },
      }),
      tx.businessTripStay.findMany({
        where: { tripId: id },
        select: { actualCost: true },
      }),
      tx.businessTripChangeRequest.findMany({
        where: { tripId: id, status: "APPROVED" },
        select: { additionalCost: true },
      }),
    ]);
    const syncedActualCost =
      txItineraries.reduce((sum, it) => sum + (Number(it.ticketPrice ?? it.actualCost ?? 0) || 0), 0) +
      txStays.reduce((sum, st) => sum + (st.actualCost ? Number(st.actualCost) : 0), 0) +
      txApprovedChanges.reduce((sum, cr) => sum + (cr.additionalCost ? Number(cr.additionalCost) : 0), 0);

    const trip = await tx.businessTripRequest.update({
      where: { id },
      data: {
        title: input.title ?? undefined,
        purpose: input.purpose !== undefined ? input.purpose : undefined,
        departmentId: input.departmentId !== undefined ? input.departmentId : undefined,
        costCenterCode: input.costCenterCode !== undefined ? input.costCenterCode : undefined,
        departureRegion: input.departureRegion ?? undefined,
        administrativeRegion: input.administrativeRegion ?? undefined,
        foreignTripFormUrl: input.foreignTripFormUrl !== undefined ? input.foreignTripFormUrl : undefined,
        totalCostNote: input.totalCostNote !== undefined ? input.totalCostNote : undefined,
        actualCost: new Prisma.Decimal(syncedActualCost),
        status: newStatus as any,
        currentStep: newStep,
        totalSteps: resolvedSteps,
        ...(isResubmittingFromRejected
          ? {
            isResubmitted: true,
            resubmittedAt: now,
            revisionReason: null,
            previousSnapshot: Prisma.DbNull,
            provisionalTicketSentAt: null,
            adminAttachments: [] as any,
            adminUploadedAt: null,
          }
          : isResubmittingFromRevision
            ? {
              isResubmitted: true,
              resubmittedAt: now,
              revisionReason: null,
            }
            : {}),
        estimatePlaneCost:
          input.estimatePlaneCost !== undefined ? new Prisma.Decimal(input.estimatePlaneCost) : undefined,
        estimateHotelCost:
          input.estimateHotelCost !== undefined ? new Prisma.Decimal(input.estimateHotelCost) : undefined,
        estimateOtherCost:
          input.estimateOtherCost !== undefined ? new Prisma.Decimal(input.estimateOtherCost) : undefined,
        totalEstimateCost: totalEstimateCost !== undefined ? new Prisma.Decimal(totalEstimateCost) : undefined,
        hasCarBooking: input.hasCarBooking !== undefined ? input.hasCarBooking : undefined,
        carBookingNote: input.carBookingNote !== undefined ? input.carBookingNote : undefined,
        note: input.note !== undefined ? input.note : undefined,
        approvalLogs: {
          create: {
            step: newStep,
            stepName: isResubmittingFromRejected
              ? "Chỉnh sửa & Gửi lại phê duyệt sau khi bị từ chối (Cấp 1)"
              : isResubmittingFromRevision
                ? `Đã chỉnh sửa & Gửi lại phê duyệt (Cấp ${newStep})`
                : isSubmitting
                  ? "Gửi lại phê duyệt"
                  : "Cập nhật thông tin",
            actorId: currentUser.id,
            actorEmail: currentUser.email,
            actorName: currentUser.name,
            action: isSubmitting ? "RESUBMITTED" : "UPDATED",
            comment: logCommentParts.length > 0 ? logCommentParts.join(" — ") : null,
          },
        },
      },
      include: {
        participants: true,
        itineraries: { orderBy: { departureTime: "asc" } },
        stays: { orderBy: { checkInDate: "asc" } },
        carRequests: { orderBy: { startTime: "asc" } },
        approvalLogs: { orderBy: { recordTime: "desc" } },
      },
    });

    return trip;
  }, BT_TX_OPTIONS);

  // Đẩy job vào email.worker.ts (BullMQ) để báo cho Admin/Approver biết đơn đã được sửa xong hoặc gửi duyệt
  // Bọc trong try/catch để đảm bảo không sập request khi Redis gặp sự cố
  try {
    if (isResubmittingFromRevision || isResubmittingFromRejected) {
      const resubmitCycle = countLogs(updatedTrip.approvalLogs, "RESUBMITTED");
      const previousRevisionLog = [...updatedTrip.approvalLogs]
        .filter((log) =>
          log.action === (isResubmittingFromRejected ? "REJECTED" : "REQUEST_UPDATE")
        )
        .sort(
          (a, b) =>
            new Date(b.recordTime).getTime() - new Date(a.recordTime).getTime()
        )[0];
      await queueBtEmail(
        "bt-resubmitted",
        {
          tripId: updatedTrip.id,
          tripCode: updatedTrip.code,
          requesterName: currentUser.name,
          requesterEmail: currentUser.email,
          title: updatedTrip.title,
          step: updatedTrip.currentStep,
          previousStatus: isResubmittingFromRejected ? "REJECTED" : "REQUEST_UPDATE",
          revisionReason: updatedTrip.revisionReason || previousRevisionLog?.comment || null,
          changesSummary,
        },
        `bt-${updatedTrip.id}-resubmitted-c${resubmitCycle}`
      );
      await enqueuePublicHouseNotifyIfNeeded(updatedTrip, `-c${resubmitCycle}`);
      await enqueueMultiPassengersNotifyIfNeeded(updatedTrip, "SUBMITTED", `-c${resubmitCycle}`);
    } else if (isSubmitting) {
      const submitCycle = countLogs(updatedTrip.approvalLogs, "RESUBMITTED");
      const targetStep = updatedTrip.currentStep || 1;
      const targetStatus =
        targetStep === 1 ? "PENDING_MANAGER" : targetStep === 2 ? "PENDING_BOD" : "PENDING_L3";
      const targetApprovers = await resolveApprovers(updatedTrip, targetStep);
      await queueBtEmail(
        "bt-approval-request",
        {
          tripId: updatedTrip.id,
          tripCode: updatedTrip.code,
          requesterName: currentUser.name,
          requesterEmail: currentUser.email,
          title: updatedTrip.title,
          step: targetStep,
          totalSteps: updatedTrip.totalSteps,
          status: targetStatus,
          statusText: getBusinessTripStatusText(targetStatus, targetStep),
          approverName: targetApprovers.approverName,
          approverEmail: targetApprovers.approverEmail,
        },
        `bt-${updatedTrip.id}-resubmit-c${submitCycle}`
      );
      await enqueuePublicHouseNotifyIfNeeded(updatedTrip, `-c${submitCycle}`);
      await enqueueMultiPassengersNotifyIfNeeded(updatedTrip, "SUBMITTED", `-c${submitCycle}`);
    }
  } catch (queueErr) {
    logger.warn(
      { err: queueErr, tripId: updatedTrip.id, tripCode: updatedTrip.code },
      "Không thể đẩy job email BullMQ sau khi cập nhật chuyến công tác"
    );
  }

  return updatedTrip;
}

/**
 * 4B. GỬI LẠI PHÊ DUYỆT SAU KHI CHỈNH SỬA (`POST /api/business-trips/:id/resubmit`)
 */
export async function resubmitBusinessTrip(
  id: string,
  input: UpdateBusinessTripInput,
  currentUser: CurrentUser
) {
  return updateBusinessTrip(id, { ...input, isDraft: false }, currentUser);
}

/**
 * 5. HỦY / RÚT LẠI CHUYẾN CÔNG TÁC (State Machine Phân luồng)
 * - Khi đang PENDING_L1 hoặc PENDING_L2 (WAITING_FOR_APPROVAL / DRAFT / REQUEST_UPDATE): Thu hồi / Hủy trực tiếp không cần duyệt.
 * - Khi đã APPROVED (WAITING_FOR_ADMINISTRATIVE / CONFIRMED): Chuyển sang CANCEL_REQUESTED chờ Quản lý / Hành chính duyệt.
 */
export async function cancelBusinessTrip(id: string, reason: string | undefined, currentUser: CurrentUser) {
  const trip = await prisma.businessTripRequest.findUnique({ where: { id } });
  if (!trip) throw new AppError("Không tìm thấy chuyến công tác", 404);

  const isOwner = trip.requesterId === currentUser.id || trip.createdById === currentUser.id;
  const isAdmin = can(currentUser, "admin_override");

  if (!isOwner && !isAdmin) {
    throw new AppError("Bạn không có quyền hủy chuyến công tác này", 403);
  }

  if (trip.status === "CANCELLED") {
    throw new AppError("Chuyến công tác này đã được hủy trước đó", 400);
  }

  if (trip.status === "CANCEL_REQUESTED") {
    throw new AppError("Chuyến công tác này đang chờ phê duyệt yêu cầu hủy", 400);
  }

  if (trip.status === "REJECTED") {
    throw new AppError("Chuyến công tác đã bị từ chối, không thể hủy", 400);
  }

  const effectiveReason = reason?.trim() || "Người tạo chủ động hủy / rút lại chuyến công tác";

  // Khi chưa duyệt (PENDING_L1 / PENDING_L2 / DRAFT / REQUEST_UPDATE): Thu hồi / Hủy trực tiếp
  const isDirectCancellable =
    trip.status === "WAITING_FOR_APPROVAL" ||
    trip.status === "DRAFT" ||
    trip.status === "REQUEST_UPDATE";

  if (isDirectCancellable) {
    const cancelledTrip = await prisma.$transaction(async (tx) => {
      await claimTripTransition(tx, trip);
      return tx.businessTripRequest.update({
        where: { id },
        data: {
          status: "CANCELLED",
          cancelReason: effectiveReason,
          approvalLogs: {
            create: {
              step: trip.currentStep,
              stepName: "Rút lại / Hủy đơn trực tiếp (Chưa mua vé)",
              actorId: currentUser.id,
              actorEmail: currentUser.email,
              actorName: currentUser.name,
              action: "CANCELLED",
              comment: effectiveReason,
            },
          },
        },
        include: { approvalLogs: true },
      });
    }, BT_TX_OPTIONS);

    await queueBtEmail(
      "business_trip_cancelled",
      { tripCode: cancelledTrip.code, reason: effectiveReason, tripId: cancelledTrip.id },
      `bt-${cancelledTrip.id}-cancelled`
    );

    await syncBusinessTripCalendarOnCancelled(cancelledTrip.id, trip.calendarEventId);
    return cancelledTrip;
  }

  // Khi đã duyệt (APPROVED / WAITING_FOR_ADMINISTRATIVE hoặc CONFIRMED): Phải gửi yêu cầu duyệt hủy
  return requestCancelTrip(id, { reason: effectiveReason }, currentUser);
}

/**
 * 5B. GỬI YÊU CẦU HỦY CHUYẾN CÔNG TÁC (Khi đã APPROVED)
 * Endpoint: POST /api/business-trips/:id/request-cancel
 */
export async function requestCancelTrip(
  tripId: string,
  input: RequestCancelInput,
  currentUser: CurrentUser
) {
  const trip = await prisma.businessTripRequest.findUnique({ where: { id: tripId } });
  if (!trip) throw new AppError("Không tìm thấy chuyến công tác", 404);

  const isOwner = trip.requesterId === currentUser.id || trip.createdById === currentUser.id;
  const isAdmin = can(currentUser, "admin_override");

  if (!isOwner && !isAdmin) {
    throw new AppError("Bạn không có quyền gửi yêu cầu hủy chuyến công tác này", 403);
  }

  if (trip.status === "CANCELLED") {
    throw new AppError("Chuyến công tác này đã được hủy trước đó", 400);
  }
  if (trip.status === "CANCEL_REQUESTED") {
    throw new AppError("Chuyến công tác này đang chờ phê duyệt yêu cầu hủy", 400);
  }
  if (trip.status !== "WAITING_FOR_ADMINISTRATIVE" && trip.status !== "CONFIRMED") {
    throw new AppError(
      "Chỉ có thể gửi yêu cầu hủy khi chuyến công tác đã được duyệt (APPROVED / Chờ xuất vé hoặc Đã xác nhận dịch vụ)",
      400
    );
  }

  const effectiveReason = input.reason?.trim();
  if (!effectiveReason) {
    throw new AppError("Vui lòng nhập lý do hủy chuyến", 400);
  }
  const now = new Date();

  const updatedTrip = await prisma.$transaction(async (tx) => {
    await claimTripTransition(tx, trip);

    const changeReq = await tx.businessTripChangeRequest.create({
      data: {
        tripId,
        classify: "CANCEL_TRIP",
        reason: effectiveReason,
        additionalCost: new Prisma.Decimal(0),
        requestedById: currentUser.id,
        status: "WAITING_ADMIN",
        jsonFlow: [
          {
            action: "SUBMITTED",
            actorEmail: currentUser.email,
            actorName: currentUser.name,
            time: now.toISOString(),
            reason: effectiveReason,
          },
        ] as any,
      },
    });

    const updated = await tx.businessTripRequest.update({
      where: { id: tripId },
      data: {
        previousStatus: trip.status,
        status: "CANCEL_REQUESTED",
        cancelReason: effectiveReason,
        cancelRequestedAt: now,
        actionApprovedBy: null,
        actionApprovedAt: null,
        approvalLogs: {
          create: {
            step: trip.currentStep,
            stepName: "Yêu cầu Hủy chuyến đi (Chờ duyệt)",
            actorId: currentUser.id,
            actorEmail: currentUser.email,
            actorName: currentUser.name,
            action: "CANCEL_REQUESTED",
            comment: effectiveReason,
          },
        },
      },
      include: { approvalLogs: true, changeRequests: true },
    });

    return { updated, changeId: changeReq.id };
  }, BT_TX_OPTIONS);

  const cancelReqCycle = countLogs(updatedTrip.updated.approvalLogs, "CANCEL_REQUESTED");
  await queueBtEmail(
    "bt-cancel-requested",
    {
      tripId: updatedTrip.updated.id,
      tripCode: updatedTrip.updated.code,
      changeId: updatedTrip.changeId,
      reason: effectiveReason,
      actorName: currentUser.name,
      actorEmail: currentUser.email,
    },
    `bt-${updatedTrip.updated.id}-cancel-requested-c${cancelReqCycle}`
  );

  return updatedTrip.updated;
}

/**
 * 5C. GỬI YÊU CẦU ĐỔI LỊCH TRÌNH / VÉ (Khi đã APPROVED)
 * Endpoint: POST /api/business-trips/:id/request-reschedule
 */
export async function requestRescheduleTrip(
  tripId: string,
  input: RequestRescheduleInput,
  currentUser: CurrentUser
) {
  const trip = await prisma.businessTripRequest.findUnique({
    where: { id: tripId },
    include: { requester: true, itineraries: true },
  });
  if (!trip) throw new AppError("Không tìm thấy chuyến công tác", 404);

  assertNotConfirmed(trip, "gửi yêu cầu đổi lịch trình");

  const isOwner = trip.requesterId === currentUser.id || trip.createdById === currentUser.id;
  const isAdmin = can(currentUser, "admin_override");

  if (!isOwner && !isAdmin) {
    throw new AppError("Bạn không có quyền gửi yêu cầu đổi lịch chuyến công tác này", 403);
  }

  if (trip.status === "RESCHEDULE_REQUESTED") {
    throw new AppError("Chuyến công tác này đang chờ phê duyệt yêu cầu đổi lịch", 400);
  }
  if (trip.status !== "WAITING_FOR_ADMINISTRATIVE" && trip.status !== "CONFIRMED") {
    throw new AppError(
      "Chỉ có thể gửi yêu cầu đổi lịch khi chuyến công tác đã được duyệt (APPROVED / Chờ xuất vé hoặc Đã xác nhận dịch vụ)",
      400
    );
  }

  const effectiveReason = input.reason?.trim();
  if (!effectiveReason) {
    throw new AppError("Vui lòng nhập lý do thay đổi lịch trình", 400);
  }
  const now = new Date();

  const initialFlowItem: Record<string, unknown> = {
    action: "SUBMITTED",
    actorEmail: currentUser.email,
    actorName: currentUser.name,
    time: now.toISOString(),
    reason: effectiveReason,
    newDepartureTime: input.newDepartureTime || null,
    newReturnTime: input.newReturnTime || null,
    itineraryId: input.itineraryId || null,
  };

  const changeReq = await prisma.$transaction(async (tx) => {
    const req = await tx.businessTripChangeRequest.create({
      data: {
        tripId,
        classify: "UPDATE_SCHEDULE",
        reason: effectiveReason,
        additionalCost: new Prisma.Decimal(input.additionalCost || 0),
        requestedById: currentUser.id,
        status: "WAITING_ADMIN",
        jsonFlow: [initialFlowItem] as any,
      },
    });

    const updated = await tx.businessTripRequest.update({
      where: { id: tripId },
      data: {
        previousStatus: trip.status,
        status: "RESCHEDULE_REQUESTED",
        rescheduleReason: effectiveReason,
        rescheduleRequestedAt: now,
        actionApprovedBy: null,
        actionApprovedAt: null,
        approvalLogs: {
          create: {
            step: trip.currentStep,
            stepName: "Yêu cầu Đổi vé / Lịch trình (Chờ duyệt)",
            actorId: currentUser.id,
            actorEmail: currentUser.email,
            actorName: currentUser.name,
            action: "RESCHEDULE_REQUESTED",
            comment: effectiveReason,
          },
        },
      },
      include: { approvalLogs: true, changeRequests: true },
    });

    return { updated, req };
  }, BT_TX_OPTIONS);

  const rescheduleReqCycle = countLogs(changeReq.updated.approvalLogs, "RESCHEDULE_REQUESTED");
  await queueBtEmail(
    "bt-reschedule-requested",
    {
      tripId: trip.id,
      tripCode: trip.code,
      title: trip.title,
      changeId: changeReq.req.id,
      reason: effectiveReason,
      actorName: currentUser.name,
      actorEmail: currentUser.email,
    },
    `bt-${trip.id}-reschedule-requested-c${rescheduleReqCycle}`
  );

  return changeReq.updated;
}


/**
 * Kiểm tra quyền của người phê duyệt/từ chối/yêu cầu cập nhật:
 * - Admin luôn có quyền cao nhất
 * - Người tạo/requester KHÔNG được tự duyệt đơn của mình
 * - Cấp 1: Email của currentUser phải khớp lineManagerEmail của nhân sự trong đoàn
 * - Cấp 2: Email của currentUser phải khớp deptHeadEmail (hoặc lineManagerEmail) của nhân sự
 * - Cấp 3: Ban Giám đốc / Admin
 */
/**
 * Phiên bản không ném lỗi của assertApproverPermission — dùng để báo cho UI
 * người xem hiện tại có được duyệt bước hiện tại của đơn hay không.
 * Logic phải giữ đồng nhất với assertApproverPermission bên dưới.
 */
function canApproveTripStep(
  trip: {
    requesterId: string;
    currentStep: number;
    participants?: Array<{ lineManagerEmail?: string | null; deptHeadEmail?: string | null }>;
  },
  currentUser: CurrentUser
): boolean {
  if (isBtSelfApprovalAllowed()) return true;
  if (trip.requesterId === currentUser.id) return false;
  const action = trip.currentStep === 1
    ? "approve_l1"
    : trip.currentStep === 2
      ? "approve_l2"
      : trip.currentStep === 3
        ? "approve_l3"
        : "approve_legacy_step";
  return can(currentUser, action, asPolicyTrip(trip));
}

function assertApproverPermission(
  trip: {
    requesterId: string;
    currentStep: number;
    participants?: Array<{ lineManagerEmail?: string | null; deptHeadEmail?: string | null }>;
  },
  currentUser: CurrentUser,
  actionName = "phê duyệt"
) {
  // Cờ mở khóa tự phê duyệt cho môi trường Dev / Test
  const allowSelfApproval = isBtSelfApprovalAllowed();

  // 1. Chặn tuyệt đối người đề xuất tự duyệt đơn của chính mình trên Production
  // TODO: Bật lại khi lên Production (chặn khi allowSelfApproval = false)
  if (!allowSelfApproval && trip.requesterId === currentUser.id) {
    throw new AppError(`Bạn không thể tự ${actionName} chuyến công tác của chính mình`, 403);
  }

  // Ở môi trường Dev/Test hoặc khi bật ALLOW_SELF_APPROVAL: Cho phép người tạo tự duyệt xuyên suốt mọi bước
  if (allowSelfApproval) {
    return;
  }

  const action = trip.currentStep === 1
    ? "approve_l1"
    : trip.currentStep === 2
      ? "approve_l2"
      : trip.currentStep === 3
        ? "approve_l3"
        : "approve_legacy_step";
  if (!can(currentUser, action, asPolicyTrip(trip))) {
    throw new AppError(`Bạn không có quyền ${actionName} ở Cấp ${trip.currentStep}`, 403);
  }
}

/**
 * Kiểm tra quyền Bộ phận Hành chính / Quản trị viên cho các thao tác xuất vé / gửi vé dự kiến:
 * - Ở Dev/Test (hoặc bật ALLOW_SELF_APPROVAL): mở khóa để test 1 tài khoản.
 * - Ở Production: yêu cầu role ADMIN, AGENT, IT, BOD, DEPT_ADMIN, HC, HR hoặc ADMINISTRATIVE.
 */
function assertAdminOrAgentPermission(
  currentUser: CurrentUser,
  actionName = "thực hiện thao tác Hành chính",
  trip?: BusinessTripPolicyTrip
) {
  if (isBtSelfApprovalAllowed()) return;
  if (!can(currentUser, "fulfill", trip)) {
    throw new AppError(`Chỉ Bộ phận Hành chính hoặc Quản trị viên mới có quyền ${actionName}`, 403);
  }
}

/**
 * Kiểm tra quyền phê duyệt / từ chối Yêu cầu Hủy chuyến hoặc Đổi lịch (Phase 12):
 * - Ở Dev/Test (hoặc bật ALLOW_SELF_APPROVAL): mở khóa để test 1 tài khoản.
 * - Ở Production: người tạo đơn không được tự duyệt yêu cầu của mình (trừ Admin);
 *   người xử lý phải thuộc Hành chính / Quản trị (ADMIN, BOD, AGENT, IT, DEPT_ADMIN, HC, HR, ADMINISTRATIVE).
 *   Manager/Cấp duyệt của đoàn không được dùng lineManagerEmail/deptHeadEmail để thay Hành chính xử lý.
 */
function assertCancelOrRescheduleApprover(
  trip: {
    requesterId: string;
    participants?: Array<{ lineManagerEmail?: string | null; deptHeadEmail?: string | null }>;
  },
  currentUser: CurrentUser,
  actionName = "xử lý yêu cầu thay đổi/hủy chuyến"
) {
  const allowSelfApproval = isBtSelfApprovalAllowed();

  const isAdmin = can(currentUser, "admin_override");

  if (!allowSelfApproval && !isAdmin && trip.requesterId === currentUser.id) {
    throw new AppError(`Bạn không thể tự ${actionName} của chính mình`, 403);
  }

  if (allowSelfApproval) {
    return;
  }

  if (can(currentUser, "review_change", asPolicyTrip(trip))) return;

  throw new AppError(`Chỉ Hành chính hoặc Quản trị viên mới có thẩm quyền để ${actionName}`, 403);
}

/**
 * 6. PHÊ DUYỆT CHUYẾN CÔNG TÁC (CẤP 1: MANAGER -> CẤP 2: BOD -> CẤP 3: GIÁM ĐỐC QTNNL -> HÀNH CHÍNH)
 */
export async function approveBusinessTrip(id: string, comment: string | undefined, currentUser: CurrentUser) {
  const trip = await prisma.businessTripRequest.findUnique({
    where: { id },
    include: { participants: true, requester: true },
  });

  if (!trip) throw new AppError("Không tìm thấy chuyến công tác", 404);

  assertNotConfirmed(trip, "phê duyệt");

  if (trip.status !== "WAITING_FOR_APPROVAL") {
    throw new AppError(`Đơn đang ở trạng thái ${trip.status}, không thể phê duyệt`, 400);
  }

  // Đảm bảo đơn đi Nước ngoài bắt buộc phải qua bước duyệt của Giám Đốc QTNNL ở Cấp 3
  const effectiveTotalSteps = resolveTripTotalSteps({
    departureRegion: trip.departureRegion,
    administrativeRegion: trip.administrativeRegion,
    foreignTripFormUrl: (trip as any).foreignTripFormUrl,
    totalSteps: trip.totalSteps,
  });

  assertApproverPermission(trip, currentUser, "phê duyệt");

  const nextStep = trip.currentStep + 1;
  const isFinalStep = trip.currentStep >= effectiveTotalSteps;
  const nextStatus = isFinalStep ? "WAITING_FOR_ADMINISTRATIVE" : "WAITING_FOR_APPROVAL";

  const stepLabel =
    trip.currentStep === 1
      ? `Cấp duyệt 1/${effectiveTotalSteps} (Manager)`
      : trip.currentStep === 2
        ? `Cấp duyệt 2/${effectiveTotalSteps} (BOD)`
        : `Cấp duyệt 3/${effectiveTotalSteps} (Giám Đốc QTNNL)`;

  const updatedTrip = await prisma.$transaction(async (tx) => {
    await claimTripTransition(tx, trip);
    return tx.businessTripRequest.update({
      where: { id },
      data: {
        currentStep: isFinalStep ? trip.currentStep : nextStep,
        totalSteps: effectiveTotalSteps,
        status: nextStatus as any,
        approvalLogs: {
          create: {
            step: trip.currentStep,
            stepName: stepLabel,
            actorId: currentUser.id,
            actorEmail: currentUser.email,
            actorName: currentUser.name,
            action: "APPROVED",
            comment: comment || "Đồng ý phê duyệt",
          },
        },
      },
      include: { approvalLogs: true },
    });
  }, BT_TX_OPTIONS);

  // Chu kỳ gửi lại (sau Yêu cầu sửa) để jobId không bị BullMQ chặn nhầm ở lần duyệt thứ 2
  const approveCycle = countLogs(updatedTrip.approvalLogs, "RESUBMITTED");

  // Ghi nhận người/cấp vừa phê duyệt để hiển thị rõ trong Email tiếp theo
  const previousActionText =
    trip.currentStep === 1
      ? "Cấp 1 Manager đã duyệt"
      : trip.currentStep === 2
        ? "Cấp 2 BOD đã duyệt"
        : "Cấp 3 Giám Đốc QTNNL đã duyệt";

  // Gửi email thông báo ngoài transaction
  if (isFinalStep) {
    // Đã duyệt xong cấp cuối (Kịch bản 3B: Cấp 2 BOD cho Trong nước, hoặc Kịch bản 4: Cấp 3 Giám Đốc QTNNL cho Nước ngoài)
    // -> Chuyển sang Hành Chính với trạng thái "Chờ Hành chính xử lý / xuất vé"
    const hcStatusText = getBusinessTripStatusText("PENDING_HC");
    await queueBtEmail(
      "bt-admin-queue",
      {
        tripId: trip.id,
        tripCode: trip.code,
        title: trip.title,
        status: "PENDING_HC",
        statusText: hcStatusText,
        previousActionText,
        previousApproverName: currentUser.name,
        previousApproverEmail: currentUser.email,
        administrativeRegion: trip.administrativeRegion,
        adminOfficerEmail: getAdminThyEmail(trip.administrativeRegion),
        requesterEmail: trip.requester.email,
      },
      `bt-${trip.id}-approved-l${trip.currentStep}-c${approveCycle}`
    );

    // Đồng bộ tạo sự kiện Lịch công tác lên Microsoft Outlook Calendar (Azure Graph API)
    const calendarEventId = await syncBusinessTripCalendarOnApproved(trip.id);
    if (calendarEventId) {
      updatedTrip.calendarEventId = calendarEventId;
    }
  } else {
    // Chuyển sang cấp phê duyệt tiếp theo:
    // - Kịch bản 2: Khi Cấp 1 (Manager) duyệt xong -> nextStep = 2 (PENDING_BOD / "Chờ Cấp 2 BOD duyệt", previousActionText = "Cấp 1 Manager đã duyệt")
    // - Kịch bản 3A (Nước ngoài): Khi Cấp 2 (BOD) duyệt xong -> nextStep = 3 (PENDING_L3 / "Chờ Cấp 3 Giám Đốc QTNNL duyệt", previousActionText = "Cấp 2 BOD đã duyệt")
    const nextStepStatus =
      nextStep === 1 ? "PENDING_MANAGER" : nextStep === 2 ? "PENDING_BOD" : "PENDING_L3";
    const nextStatusText = getBusinessTripStatusText(nextStepStatus, nextStep);
    const nextApprovers = await resolveApprovers(trip, nextStep);

    await queueBtEmail(
      "bt-approval-request",
      {
        tripId: trip.id,
        tripCode: trip.code,
        title: trip.title,
        step: nextStep,
        totalSteps: effectiveTotalSteps,
        status: nextStepStatus,
        statusText: nextStatusText,
        previousActionText,
        previousApproverName: currentUser.name,
        previousApproverEmail: currentUser.email,
        approverName: nextApprovers.approverName,
        approverEmail: nextApprovers.approverEmail,
      },
      `bt-${trip.id}-approved-l${trip.currentStep}-c${approveCycle}`
    );
  }

  return updatedTrip;
}

/**
 * 7. TỪ CHỐI CHUYẾN CÔNG TÁC (REJECT)
 */
export async function rejectBusinessTrip(id: string, reason: string, currentUser: CurrentUser) {
  const trip = await prisma.businessTripRequest.findUnique({
    where: { id },
    include: { requester: true, participants: true },
  });

  if (!trip) throw new AppError("Không tìm thấy chuyến công tác", 404);

  assertNotConfirmed(trip, "từ chối");

  if (trip.status === "REJECTED") {
    throw new AppError("Chuyến công tác này đã bị từ chối trước đó", 400);
  }

  if (trip.status !== "WAITING_FOR_APPROVAL") {
    throw new AppError(`Đơn đang ở trạng thái ${trip.status}, không thể từ chối`, 400);
  }

  assertApproverPermission(trip, currentUser, "từ chối");

  const updatedTrip = await prisma.$transaction(async (tx) => {
    await claimTripTransition(tx, trip);
    return tx.businessTripRequest.update({
      where: { id },
      data: {
        status: "REJECTED",
        approvalLogs: {
          create: {
            step: trip.currentStep,
            stepName: `Từ chối tại cấp ${trip.currentStep}`,
            actorId: currentUser.id,
            actorEmail: currentUser.email,
            actorName: currentUser.name,
            action: "REJECTED",
            comment: reason,
          },
        },
      },
      include: { approvalLogs: true },
    });
  }, BT_TX_OPTIONS);

  const rejectCycle = countLogs(updatedTrip.approvalLogs, "REJECTED");

  await queueBtEmail(
    "bt-rejected",
    { tripId: trip.id, tripCode: trip.code, title: trip.title, reason, requesterEmail: trip.requester.email },
    `bt-${trip.id}-rejected-c${rejectCycle}`
  );

  return updatedTrip;
}

/**
 * 8. YÊU CẦU CHỈNH SỬA / BỔ SUNG THÔNG TIN (REQUEST_UPDATE)
 */
export async function requestUpdateBusinessTrip(id: string, reason: string, currentUser: CurrentUser) {
  const trip = await prisma.businessTripRequest.findUnique({
    where: { id },
    include: {
      requester: true,
      participants: true,
      itineraries: { orderBy: { departureTime: "asc" } },
      stays: { orderBy: { checkInDate: "asc" } },
      carRequests: { orderBy: { startTime: "asc" } },
      approvalLogs: true,
    },
  });

  if (!trip) throw new AppError("Không tìm thấy chuyến công tác", 404);

  assertNotConfirmed(trip, "yêu cầu chỉnh sửa / bổ sung thông tin");

  if (trip.status === "REQUEST_UPDATE") {
    throw new AppError("Chuyến công tác đã ở trạng thái yêu cầu chỉnh sửa/bổ sung", 400);
  }

  if (trip.status !== "WAITING_FOR_APPROVAL" && trip.status !== "WAITING_FOR_ADMINISTRATIVE") {
    throw new AppError(`Đơn đang ở trạng thái ${trip.status}, không thể yêu cầu cập nhật`, 400);
  }

  if (trip.status === "WAITING_FOR_ADMINISTRATIVE") {
    assertAdminOrAgentPermission(currentUser, "yêu cầu chỉnh sửa/bổ sung thông tin");
  } else {
    assertApproverPermission(trip, currentUser, "yêu cầu chỉnh sửa");
  }

  const trimmedReason = reason.trim();
  const snapshot = buildBusinessTripSnapshot(trip, trimmedReason, currentUser);

  const updatedTrip = await prisma.$transaction(async (tx) => {
    await claimTripTransition(tx, trip);
    return tx.businessTripRequest.update({
      where: { id },
      data: {
        status: "REQUEST_UPDATE",
        previousStatus: trip.status,
        revisionReason: trimmedReason,
        previousSnapshot: snapshot as any,
        isResubmitted: false,
        approvalLogs: {
          create: {
            step: trip.currentStep,
            stepName:
              trip.status === "WAITING_FOR_ADMINISTRATIVE"
                ? "Hành chính yêu cầu chỉnh sửa / bổ sung"
                : `Yêu cầu chỉnh sửa tại cấp ${trip.currentStep}`,
            actorId: currentUser.id,
            actorEmail: currentUser.email,
            actorName: currentUser.name,
            action: "REQUEST_UPDATE",
            comment: trimmedReason,
          },
        },
      },
      include: { approvalLogs: true },
    });
  }, BT_TX_OPTIONS);

  const requestUpdateCycle = countLogs(updatedTrip.approvalLogs, "REQUEST_UPDATE");

  await queueBtEmail(
    "bt-request-update",
    {
      tripId: trip.id,
      tripCode: trip.code,
      title: trip.title,
      reason: trimmedReason,
      requesterEmail: trip.requester.email,
    },
    `bt-${trip.id}-request-update-c${requestUpdateCycle}`
  );

  return updatedTrip;
}

/**
 * 8B. HÀNH CHÍNH GỬI THÔNG TIN VÉ THAM KHẢO / VÉ DỰ KIẾN (SEND PROVISIONAL TICKET)
 * Nghiệp vụ "Kiểu gì cũng phải đi": Cho phép Hành chính gửi mã chuyến bay & giờ bay dự kiến
 * ngay cả khi đơn đang ở trạng thái chờ duyệt (WAITING_FOR_APPROVAL / PENDING).
 */
export async function sendProvisionalTicket(
  tripId: string,
  input: SendProvisionalTicketInput,
  currentUser: CurrentUser
) {
  assertAdminOrAgentPermission(currentUser, "gửi thông tin vé tham khảo");

  const trip = await prisma.businessTripRequest.findUnique({
    where: { id: tripId },
    include: {
      requester: true,
      participants: true,
      itineraries: { orderBy: { departureTime: "asc" } },
      approvalLogs: true,
    },
  });

  if (!trip) {
    throw new AppError("Không tìm thấy chuyến công tác", 404);
  }

  assertNotConfirmed(trip, "gửi thông tin vé dự kiến");

  if (trip.status === "CANCELLED" || trip.status === "REJECTED") {
    throw new AppError(
      `Không thể gửi vé dự kiến cho chuyến công tác đã ${trip.status === "CANCELLED" ? "hủy" : "bị từ chối"}`,
      400
    );
  }

  // Tách dịch vụ độc lập: đơn không đăng ký chặng bay nào thì không có vé để gửi dự kiến
  if (!trip.itineraries || trip.itineraries.length === 0) {
    throw new AppError(
      "Chuyến công tác này không đăng ký dịch vụ vé máy bay nên không thể gửi thông tin vé dự kiến",
      400
    );
  }

  const itemsToUpdate =
    input.itineraries && input.itineraries.length > 0
      ? input.itineraries
      : [
        {
          itineraryId: trip.itineraries[0]?.id ?? null,
          fromLocation: trip.itineraries[0]?.fromLocation ?? null,
          toLocation: trip.itineraries[0]?.toLocation ?? null,
          ticketClass: trip.itineraries[0]?.ticketClass ?? "ECONOMY",
          provisionalFlightNumber: input.flightNumber!.trim(),
          provisionalDepartureTime:
            input.departureTime ||
            (trip.itineraries[0]?.departureTime
              ? trip.itineraries[0].departureTime.toISOString()
              : new Date().toISOString()),
          provisionalNote: input.note ?? null,
        },
      ];

  const summaryFlights = itemsToUpdate
    .map((it) => `${it.provisionalFlightNumber} (${new Date(it.provisionalDepartureTime).toLocaleString("vi-VN")})`)
    .join(", ");

  const updatedTrip = await prisma.$transaction(async (tx) => {
    for (let i = 0; i < itemsToUpdate.length; i++) {
      const item = itemsToUpdate[i];
      const targetId = item.itineraryId || trip.itineraries[i]?.id;
      if (targetId) {
        await tx.businessTripItinerary.update({
          where: { id: targetId },
          data: {
            provisionalFlightNumber: item.provisionalFlightNumber.trim(),
            provisionalDepartureTime: new Date(item.provisionalDepartureTime),
            provisionalNote: item.provisionalNote ?? input.note ?? null,
          },
        });
      }
    }

    return tx.businessTripRequest.update({
      where: { id: tripId },
      data: {
        provisionalTicketSentAt: new Date(),
        approvalLogs: {
          create: {
            step: trip.currentStep,
            stepName: "Hành chính gửi thông tin vé dự kiến",
            actorId: currentUser.id,
            actorEmail: currentUser.email,
            actorName: currentUser.name,
            action: "PROVISIONAL_TICKET_SENT",
            comment:
              input.note?.trim() ||
              `Đã gửi thông tin chuyến bay dự kiến: ${summaryFlights}`,
          },
        },
      },
      include: {
        requester: true,
        participants: true,
        itineraries: { orderBy: { departureTime: "asc" } },
        stays: true,
        carRequests: true,
        approvalLogs: { orderBy: { recordTime: "desc" } },
      },
    });
  }, BT_TX_OPTIONS);

  const provisionalCycle = countLogs(updatedTrip.approvalLogs, "PROVISIONAL_TICKET_SENT");
  await queueBtEmail(
    "business_trip_provisional_ticket",
    {
      tripId: updatedTrip.id,
      tripCode: updatedTrip.code,
      title: updatedTrip.title,
      requesterEmail: updatedTrip.requester.email,
      senderName: currentUser.name,
      senderEmail: currentUser.email,
      note: input.note ?? null,
      provisionalFlights: itemsToUpdate,
    },
    `bt-${updatedTrip.id}-provisional-ticket-c${provisionalCycle}`
  );

  return updatedTrip;
}

/**
 * 9. HÀNH CHÍNH CẬP NHẬT VÉ MÁY BAY / TÀU XE
 */
export async function updateItineraryFulfillment(
  tripId: string,
  itineraryId: string,
  input: AdminFulfillTicketInput,
  currentUser: CurrentUser
) {
  assertAdminOrAgentPermission(currentUser, "cập nhật thông tin vé máy bay");

  const trip = await prisma.businessTripRequest.findUnique({
    where: { id: tripId },
    select: { status: true, code: true },
  });
  if (!trip) {
    throw new AppError("Không tìm thấy chuyến công tác", 404);
  }

  assertNotConfirmed(trip, "cập nhật thông tin vé máy bay");
  if (trip.status !== "WAITING_FOR_ADMINISTRATIVE") {
    throw new AppError("Chỉ có thể cập nhật thông tin vé khi đơn đã chuyển sang hàng đợi Hành chính", 400);
  }

  const itinerary = await prisma.businessTripItinerary.findFirst({
    where: { id: itineraryId, tripId },
  });

  if (!itinerary) {
    throw new AppError("Không tìm thấy chặng di chuyển tương ứng trong chuyến đi", 404);
  }

  const effectiveBookingCode = (input.bookingCode || input.pnr || itinerary.bookingCode || itinerary.pnr || "").trim();
  const effectiveFlightNumber = (input.flightNumber || input.flightCode || itinerary.flightNumber || itinerary.flightCode || "").trim();
  const effectivePrice =
    input.ticketPrice !== undefined && input.ticketPrice !== null
      ? input.ticketPrice
      : input.cost !== undefined && input.cost !== null
        ? input.cost
        : input.actualCost !== undefined && input.actualCost !== null
          ? input.actualCost
          : Number(itinerary.ticketPrice ?? itinerary.actualCost ?? 0);
  const effectiveFileUrl =
    input.ticketFileUrl !== undefined
      ? input.ticketFileUrl
      : input.ticketAttachmentUrl !== undefined
        ? input.ticketAttachmentUrl
        : itinerary.ticketFileUrl ?? itinerary.ticketAttachmentUrl ?? null;

  const updatedItinerary = await prisma.$transaction(async (tx) => {
    const savedItinerary = await tx.businessTripItinerary.update({
      where: { id: itineraryId },
      data: {
        bookingCode: effectiveBookingCode,
        pnr: effectiveBookingCode,
        flightNumber: effectiveFlightNumber,
        flightCode: input.flightCode !== undefined ? input.flightCode : effectiveFlightNumber,
        estimatedTime: input.estimatedTime !== undefined ? input.estimatedTime : itinerary.estimatedTime,
        ticketNote: input.ticketNote !== undefined ? input.ticketNote : (input.adminNotes ?? itinerary.ticketNote),
        ticketPrice: new Prisma.Decimal(effectivePrice),
        actualCost: new Prisma.Decimal(effectivePrice),
        adminNotes: input.adminNotes !== undefined ? input.adminNotes : (input.ticketNote ?? itinerary.adminNotes),
        ticketFileUrl: effectiveFileUrl,
        ticketAttachmentUrl: effectiveFileUrl,
        // Gom nhóm hành khách: khi Hành chính nhập 1 PNR/1 file vé cho chặng này,
        // danh sách email hành khách quyết định ai được hiệu lực vé khi quét QR.
        ...(input.passengerEmails !== undefined && input.passengerEmails !== null
          ? { passengerEmails: input.passengerEmails }
          : {}),
      },
    });

    // Tự động tính lại tổng chi phí thực tế của chuyến đi trong cùng transaction
    const [itineraries, stays, approvedChanges] = await Promise.all([
      tx.businessTripItinerary.findMany({
        where: { tripId },
        select: { ticketPrice: true, actualCost: true },
      }),
      tx.businessTripStay.findMany({
        where: { tripId },
        select: { actualCost: true },
      }),
      tx.businessTripChangeRequest.findMany({
        where: { tripId, status: "APPROVED" },
        select: { additionalCost: true },
      }),
    ]);

    const itinerarySum = itineraries.reduce((sum, it) => {
      const raw = it.ticketPrice ?? it.actualCost ?? 0;
      return sum + (Number(raw) || 0);
    }, 0);
    const staySum = stays.reduce(
      (sum, st) => sum + (st.actualCost ? Number(st.actualCost) : 0),
      0
    );
    const changeSum = approvedChanges.reduce(
      (sum, cr) => sum + (cr.additionalCost ? Number(cr.additionalCost) : 0),
      0
    );

    await tx.businessTripRequest.update({
      where: { id: tripId },
      data: {
        actualCost: new Prisma.Decimal(itinerarySum + staySum + changeSum),
        ...(input.totalCostNote !== undefined
          ? { totalCostNote: input.totalCostNote }
          : {}),
      },
    });

    return savedItinerary;
  });

  return updatedItinerary;
}

/**
 * 10. HÀNH CHÍNH CẬP NHẬT CHỖ Ở (NHÀ CÔNG VỤ HOẶC KHÁCH SẠN)
 */
export async function updateStayFulfillment(
  tripId: string,
  stayId: string,
  input: AdminFulfillStayInput,
  currentUser: CurrentUser
) {
  assertAdminOrAgentPermission(currentUser, "cập nhật thông tin phòng lưu trú");

  const trip = await prisma.businessTripRequest.findUnique({
    where: { id: tripId },
    select: { status: true, code: true },
  });
  if (!trip) {
    throw new AppError("Không tìm thấy chuyến công tác", 404);
  }

  assertNotConfirmed(trip, "cập nhật thông tin phòng lưu trú");
  if (trip.status !== "WAITING_FOR_ADMINISTRATIVE") {
    throw new AppError("Chỉ có thể cập nhật thông tin lưu trú khi đơn đã chuyển sang hàng đợi Hành chính", 400);
  }

  const stay = await prisma.businessTripStay.findFirst({
    where: { id: stayId, tripId },
  });

  if (!stay) {
    throw new AppError("Không tìm thấy nhu cầu lưu trú tương ứng", 404);
  }

  const nextActualCost =
    input.actualCost !== undefined
      ? new Prisma.Decimal(input.actualCost ?? 0)
      : stay.actualCost ?? new Prisma.Decimal(0);

  const updatedStay = await prisma.businessTripStay.update({
    where: { id: stayId },
    data: {
      stayType: input.stayType ?? stay.stayType,
      province: input.province !== undefined ? input.province : stay.province,
      officialHouseBedId: input.officialHouseBedId !== undefined ? input.officialHouseBedId : stay.officialHouseBedId,
      hotelName: input.hotelName !== undefined ? input.hotelName : stay.hotelName,
      confirmedHotelName:
        input.confirmedHotelName !== undefined
          ? (input.confirmedHotelName || null)
          : stay.confirmedHotelName,
      bookingCode:
        input.bookingCode !== undefined
          ? (input.bookingCode || null)
          : stay.bookingCode,
      hotelPreferenceNote:
        input.hotelPreferenceNote !== undefined ? input.hotelPreferenceNote : stay.hotelPreferenceNote,
      actualCost: nextActualCost,
      adminNotes: input.adminNotes !== undefined ? input.adminNotes : stay.adminNotes,
    },
  });

  // Tự động tính lại chi phí thực tế
  await recalculateActualCost(tripId);

  return updatedStay;
}

/**
 * 11. HÀNH CHÍNH ĐIỀU PHỐI XE CÔNG TÁC
 */
export async function updateCarFulfillment(
  tripId: string,
  carId: string,
  input: AdminFulfillCarInput,
  currentUser: CurrentUser
) {
  assertAdminOrAgentPermission(currentUser, "điều phối xe công tác");

  const trip = await prisma.businessTripRequest.findUnique({
    where: { id: tripId },
    select: { status: true, code: true },
  });
  if (!trip) {
    throw new AppError("Không tìm thấy chuyến công tác", 404);
  }

  assertNotConfirmed(trip, "điều phối xe công tác");
  if (trip.status === "CANCELLED" || trip.status === "REJECTED") {
    throw new AppError(`Không thể điều phối xe cho chuyến công tác ở trạng thái ${trip.status}`, 400);
  }

  const carReq = await prisma.businessTripCarRequest.findFirst({
    where: { id: carId, tripId },
  });

  if (!carReq) {
    throw new AppError("Không tìm thấy yêu cầu điều xe tương ứng", 404);
  }

  const updatedCar = await prisma.businessTripCarRequest.update({
    where: { id: carId },
    data: {
      carMethod: input.carMethod !== undefined ? input.carMethod : carReq.carMethod,
      assignedCarNumber: input.assignedCarNumber !== undefined ? input.assignedCarNumber : carReq.assignedCarNumber,
      driverName: input.driverName !== undefined ? input.driverName : carReq.driverName,
      driverPhone: input.driverPhone !== undefined ? input.driverPhone : carReq.driverPhone,
      status: (input.status !== undefined && input.status !== null) ? input.status : carReq.status,
      adminNotes: input.adminNotes !== undefined ? input.adminNotes : carReq.adminNotes,
    },
  });

  return updatedCar;
}

/**
 * 12. HÀNH CHÍNH XÁC NHẬN HOÀN TẤT CẤP DỊCH VỤ (CONFIRMED)
 */
export async function confirmTripFulfillment(
  tripId: string,
  comment: string | undefined,
  currentUser: CurrentUser
) {
  assertAdminOrAgentPermission(currentUser, "xác nhận hoàn tất cấp dịch vụ");

  const trip = await prisma.businessTripRequest.findUnique({
    where: { id: tripId },
    include: {
      itineraries: true,
      stays: true,
      carRequests: true,
      participants: true,
      requester: true,
    },
  });

  if (!trip) throw new AppError("Không tìm thấy chuyến công tác", 404);

  if (trip.status === "CONFIRMED") {
    throw new AppError("Chuyến công tác này đã được xác nhận dịch vụ trước đó", 400);
  }

  if (trip.status !== "WAITING_FOR_ADMINISTRATIVE") {
    throw new AppError(
      `Không thể xác nhận hoàn tất. Chuyến công tác đang ở trạng thái ${trip.status}`,
      400
    );
  }

  // Chặn cứng đơn Nước ngoài chưa đính kèm Phiếu công tác đã duyệt
  const isForeignTrip =
    trip.departureRegion === "ABROAD" ||
    trip.administrativeRegion === "ABROAD" ||
    Number(trip.totalSteps) >= 3;
  if (isForeignTrip && !(trip.foreignTripFormUrl && trip.foreignTripFormUrl.trim())) {
    throw new AppError(
      "Vui lòng đính kèm Phiếu công tác đã duyệt trước khi hoàn tất chuyến đi Nước ngoài.",
      400
    );
  }

  // Tách dịch vụ độc lập: đơn không đăng ký dịch vụ nào (vé/phòng/xe đều rỗng)
  // vẫn cho phép hoàn tất — calculateTotalActualCost trả 0, không ép upload vé hay nhập PNR.

  // Tính tổng chi phí thực tế
  const totalActual = await calculateTotalActualCost(tripId);

  const confirmedTrip = await prisma.$transaction(async (tx) => {
    await claimTripTransition(tx, trip);
    return tx.businessTripRequest.update({
      where: { id: tripId },
      data: {
        status: "CONFIRMED",
        adminUploadedAt: new Date(),
        actualCost: new Prisma.Decimal(totalActual),
        previousSnapshot: Prisma.DbNull,
        isResubmitted: false,
        revisionReason: null,
        approvalLogs: {
          create: {
            step: trip.totalSteps + 1,
            stepName: "Hành chính hoàn tất cấp dịch vụ",
            actorId: currentUser.id,
            actorEmail: currentUser.email,
            actorName: currentUser.name,
            action: "CONFIRMED",
            comment: comment || "Đã xuất vé và hoàn tất đặt dịch vụ",
          },
        },
      },
      include: {
        approvalLogs: true,
        itineraries: true,
        stays: true,
        carRequests: true,
      },
    });
  }, BT_TX_OPTIONS);

  // Gửi email xác nhận kèm toàn bộ chi tiết vé/phòng/xe ra ngoài transaction (jobId chuẩn hóa: bt-${id}-confirmed)
  await queueBtEmail(
    "bt-confirmed",
    { tripId: trip.id, tripCode: trip.code, title: trip.title, requesterEmail: trip.requester.email },
    `bt-${trip.id}-confirmed-c${countLogs(confirmedTrip.approvalLogs, "CONFIRMED")}`
  );
  // Mail xác nhận (bt-confirmed) đã gửi tới toàn bộ hành khách (Set, đã lọc trùng) -> không enqueue thêm
  // bt-multi-passengers-notify TICKET_ISSUED để tránh gửi trùng 2 email cho cùng 1 người.

  return confirmedTrip;
}

/**
 * 13. TẠO YÊU CẦU ĐỔI LỊCH / HỦY VÉ (CHANGE REQUEST - Phase 12: Chuyển sang CANCEL_REQUESTED / RESCHEDULE_REQUESTED)
 */
export async function createChangeRequest(
  tripId: string,
  input: CreateChangeRequestInput,
  currentUser: CurrentUser
) {
  const trip = await prisma.businessTripRequest.findUnique({
    where: { id: tripId },
    include: { requester: true, itineraries: true, participants: true },
  });
  if (!trip) throw new AppError("Không tìm thấy chuyến công tác", 404);

  if (!can(currentUser, "create_change_request", asPolicyTrip(trip))) {
    throw new AppError("Bạn không có quyền gửi yêu cầu thay đổi/hủy cho chuyến công tác này", 403);
  }

  if (
    trip.status !== "CONFIRMED" &&
    trip.status !== "WAITING_FOR_ADMINISTRATIVE" &&
    trip.status !== "WAITING_FOR_APPROVAL"
  ) {
    throw new AppError(
      "Chỉ có thể tạo yêu cầu đổi vé / hủy chuyến khi chuyến công tác đang xử lý hoặc đã được duyệt",
      400
    );
  }

  const isCancel = input.classify === "CANCEL_TRIP";
  const dbClassify = isCancel ? ("CANCEL_TRIP" as const) : ("UPDATE_SCHEDULE" as const);
  const now = new Date();
  const initialFlowItem: Record<string, unknown> = {
    action: "SUBMITTED",
    actorEmail: currentUser.email,
    actorName: currentUser.name,
    time: now.toISOString(),
    reason: input.reason,
    newDepartureTime: input.newDepartureTime || null,
    newReturnTime: input.newReturnTime || null,
    itineraryId: input.itineraryId || null,
  };

  const { req: changeReq, updatedTrip } = await prisma.$transaction(async (tx) => {
    await claimTripTransition(tx, trip);
    const req = await tx.businessTripChangeRequest.create({
      data: {
        tripId,
        classify: dbClassify,
        reason: input.reason,
        additionalCost: new Prisma.Decimal(input.additionalCost || 0),
        requestedById: currentUser.id,
        status: "WAITING_ADMIN",
        jsonFlow: [initialFlowItem] as any,
      },
    });

    const updatedTrip = await tx.businessTripRequest.update({
      where: { id: tripId },
      data: isCancel
        ? {
          previousStatus: trip.status,
          status: "CANCEL_REQUESTED",
          cancelReason: input.reason,
          cancelRequestedAt: now,
          actionApprovedBy: null,
          actionApprovedAt: null,
          approvalLogs: {
            create: {
              step: trip.currentStep,
              stepName: "Yêu cầu Hủy chuyến đi (Chờ duyệt)",
              actorId: currentUser.id,
              actorEmail: currentUser.email,
              actorName: currentUser.name,
              action: "CANCEL_REQUESTED",
              comment: input.reason,
            },
          },
        }
        : {
          previousStatus: trip.status,
          status: "RESCHEDULE_REQUESTED",
          rescheduleReason: input.reason,
          rescheduleRequestedAt: now,
          actionApprovedBy: null,
          actionApprovedAt: null,
          approvalLogs: {
            create: {
              step: trip.currentStep,
              stepName: "Yêu cầu Đổi vé / Lịch trình (Chờ duyệt)",
              actorId: currentUser.id,
              actorEmail: currentUser.email,
              actorName: currentUser.name,
              action: "RESCHEDULE_REQUESTED",
              comment: input.reason,
            },
          },
        },
      include: { approvalLogs: true },
    });

    return { req, updatedTrip };
  }, BT_TX_OPTIONS);

  if (isCancel) {
    const cancelCycle = countLogs(updatedTrip.approvalLogs, "CANCEL_REQUESTED");
    await queueBtEmail(
      "bt-cancel-requested",
      {
        tripId: trip.id,
        tripCode: trip.code,
        title: trip.title,
        changeId: changeReq.id,
        reason: input.reason,
        actorName: currentUser.name,
        actorEmail: currentUser.email,
      },
      `bt-${trip.id}-cancel-requested-c${cancelCycle}`
    );
  } else {
    const rescheduleCycle = countLogs(updatedTrip.approvalLogs, "RESCHEDULE_REQUESTED");
    await queueBtEmail(
      "bt-reschedule-requested",
      {
        tripId: trip.id,
        tripCode: trip.code,
        title: trip.title,
        changeId: changeReq.id,
        reason: input.reason,
        actorName: currentUser.name,
        actorEmail: currentUser.email,
      },
      `bt-${trip.id}-reschedule-requested-c${rescheduleCycle}`
    );
  }

  return changeReq;
}

function resolveRestoredStatus(trip: { previousStatus?: string | null; adminUploadedAt?: Date | null }): "CONFIRMED" | "WAITING_FOR_ADMINISTRATIVE" | "WAITING_FOR_APPROVAL" {
  const prev = trip.previousStatus;
  if (prev === "CONFIRMED" || prev === "WAITING_FOR_ADMINISTRATIVE" || prev === "WAITING_FOR_APPROVAL") {
    return prev;
  }
  return trip.adminUploadedAt ? "CONFIRMED" : "WAITING_FOR_ADMINISTRATIVE";
}

/**
 * 14A. PHÊ DUYỆT YÊU CẦU HỦY CHUYẾN (`POST /api/business-trips/:id/approve-cancel`)
 */
export async function approveCancelTrip(
  tripId: string,
  input: ReviewCancelRescheduleInput,
  currentUser: CurrentUser
) {
  const trip = await prisma.businessTripRequest.findUnique({
    where: { id: tripId },
    include: {
      participants: true,
      changeRequests: { where: { classify: "CANCEL_TRIP", status: "WAITING_ADMIN" }, orderBy: { createdAt: "desc" } },
    },
  });
  if (!trip) throw new AppError("Không tìm thấy chuyến công tác", 404);

  if (trip.status !== "CANCEL_REQUESTED") {
    throw new AppError(
      `Chỉ có thể xác nhận hủy khi đơn đang ở trạng thái Chờ duyệt hủy (CANCEL_REQUESTED). Trạng thái hiện tại: ${trip.status}`,
      400
    );
  }

  assertCancelOrRescheduleApprover(trip, currentUser, "phê duyệt hủy chuyến");

  const now = new Date();
  const approverLabel = `${currentUser.name} (${currentUser.email})`;
  const note = input.comment || input.adminNotes || "Đã xác nhận phê duyệt hủy chuyến công tác";
  const additionalCost = input.additionalCost ?? 0;

  const updatedTrip = await prisma.$transaction(async (tx) => {
    await claimTripTransition(tx, trip);

    const pendingChange = trip.changeRequests[0];
    if (pendingChange) {
      const currentFlow = Array.isArray(pendingChange.jsonFlow) ? (pendingChange.jsonFlow as any[]) : [];
      currentFlow.push({
        action: "APPROVE",
        actorEmail: currentUser.email,
        actorName: currentUser.name,
        time: now.toISOString(),
        adminNotes: note,
        additionalCost,
      });
      await tx.businessTripChangeRequest.update({
        where: { id: pendingChange.id },
        data: {
          status: "APPROVED",
          adminNotes: note,
          additionalCost: new Prisma.Decimal(additionalCost),
          jsonFlow: currentFlow,
        },
      });
    }

    return tx.businessTripRequest.update({
      where: { id: tripId },
      data: {
        status: "CANCELLED",
        actionApprovedBy: approverLabel,
        actionApprovedAt: now,
        ...(additionalCost > 0 ? { actualCost: { increment: new Prisma.Decimal(additionalCost) } } : {}),
        approvalLogs: {
          create: {
            step: trip.currentStep,
            stepName: "Phê duyệt Hủy chuyến đi",
            actorId: currentUser.id,
            actorEmail: currentUser.email,
            actorName: currentUser.name,
            action: "CANCEL_APPROVED",
            comment: note,
          },
        },
      },
      include: { approvalLogs: true, changeRequests: true },
    });
  }, BT_TX_OPTIONS);

  await syncBusinessTripCalendarOnCancelled(trip.id, trip.calendarEventId);

  const cancelApprovedCycle = countLogs(updatedTrip.approvalLogs, "CANCEL_APPROVED");
  await queueBtEmail(
    "bt-cancel-approved",
    {
      tripId: trip.id,
      reason: trip.cancelReason,
      comment: note,
      approverName: currentUser.name,
      approverEmail: currentUser.email,
      additionalCost,
    },
    `bt-${trip.id}-cancel-approved-c${cancelApprovedCycle}`
  );

  return updatedTrip;
}

/**
 * 14B. TỪ CHỐI YÊU CẦU HỦY CHUYẾN (`POST /api/business-trips/:id/reject-cancel`)
 */
export async function rejectCancelTrip(
  tripId: string,
  input: ReviewCancelRescheduleInput,
  currentUser: CurrentUser
) {
  const trip = await prisma.businessTripRequest.findUnique({
    where: { id: tripId },
    include: {
      participants: true,
      changeRequests: { where: { classify: "CANCEL_TRIP", status: "WAITING_ADMIN" }, orderBy: { createdAt: "desc" } },
    },
  });
  if (!trip) throw new AppError("Không tìm thấy chuyến công tác", 404);

  if (trip.status !== "CANCEL_REQUESTED") {
    throw new AppError(
      `Chỉ có thể từ chối yêu cầu hủy khi đơn đang ở trạng thái Chờ duyệt hủy (CANCEL_REQUESTED). Trạng thái hiện tại: ${trip.status}`,
      400
    );
  }

  assertCancelOrRescheduleApprover(trip, currentUser, "từ chối yêu cầu hủy chuyến");

  const now = new Date();
  const restoredStatus = resolveRestoredStatus(trip);
  const approverLabel = `${currentUser.name} (${currentUser.email})`;
  const note = input.comment || input.adminNotes || "Từ chối yêu cầu hủy chuyến, giữ nguyên lịch trình công tác";

  const updatedTrip = await prisma.$transaction(async (tx) => {
    await claimTripTransition(tx, trip);

    const pendingChange = trip.changeRequests[0];
    if (pendingChange) {
      const currentFlow = Array.isArray(pendingChange.jsonFlow) ? (pendingChange.jsonFlow as any[]) : [];
      currentFlow.push({
        action: "REJECT",
        actorEmail: currentUser.email,
        actorName: currentUser.name,
        time: now.toISOString(),
        adminNotes: note,
      });
      await tx.businessTripChangeRequest.update({
        where: { id: pendingChange.id },
        data: {
          status: "REJECTED",
          adminNotes: note,
          jsonFlow: currentFlow,
        },
      });
    }

    return tx.businessTripRequest.update({
      where: { id: tripId },
      data: {
        status: restoredStatus,
        actionApprovedBy: approverLabel,
        actionApprovedAt: now,
        approvalLogs: {
          create: {
            step: trip.currentStep,
            stepName: "Từ chối yêu cầu Hủy chuyến",
            actorId: currentUser.id,
            actorEmail: currentUser.email,
            actorName: currentUser.name,
            action: "CANCEL_REJECTED",
            comment: note,
          },
        },
      },
      include: { approvalLogs: true, changeRequests: true },
    });
  }, BT_TX_OPTIONS);

  const cancelRejectedCycle = countLogs(updatedTrip.approvalLogs, "CANCEL_REJECTED");
  await queueBtEmail(
    "bt-cancel-rejected",
    {
      tripId: trip.id,
      reason: trip.cancelReason,
      comment: note,
      approverName: currentUser.name,
      approverEmail: currentUser.email,
    },
    `bt-${trip.id}-cancel-rejected-c${cancelRejectedCycle}`
  );

  return updatedTrip;
}

/**
 * 14C. PHÊ DUYỆT YÊU CẦU ĐỔI VÉ / LỊCH TRÌNH (`POST /api/business-trips/:id/approve-reschedule`)
 */
export async function approveRescheduleTrip(
  tripId: string,
  input: ReviewCancelRescheduleInput,
  currentUser: CurrentUser
) {
  const trip = await prisma.businessTripRequest.findUnique({
    where: { id: tripId },
    include: {
      participants: true,
      itineraries: { orderBy: { departureTime: "asc" } },
      changeRequests: { where: { classify: "UPDATE_SCHEDULE", status: "WAITING_ADMIN" }, orderBy: { createdAt: "desc" } },
    },
  });
  if (!trip) throw new AppError("Không tìm thấy chuyến công tác", 404);

  if (trip.status !== "RESCHEDULE_REQUESTED") {
    throw new AppError(
      `Chỉ có thể xác nhận đổi vé/lịch trình khi đơn đang ở trạng thái Chờ duyệt đổi lịch (RESCHEDULE_REQUESTED). Trạng thái hiện tại: ${trip.status}`,
      400
    );
  }

  assertCancelOrRescheduleApprover(trip, currentUser, "phê duyệt đổi lịch trình");

  const now = new Date();
  const restoredStatus = resolveRestoredStatus(trip);
  const approverLabel = `${currentUser.name} (${currentUser.email})`;
  const note = input.comment || input.adminNotes || "Đã xác nhận đổi vé / cập nhật lịch trình mới";
  const pendingChange = trip.changeRequests[0];
  const additionalCost =
    input.additionalCost !== undefined
      ? input.additionalCost
      : Number(pendingChange?.additionalCost || 0);

  const updatedTrip = await prisma.$transaction(async (tx) => {
    await claimTripTransition(tx, trip);

    if (pendingChange) {
      const currentFlow = Array.isArray(pendingChange.jsonFlow) ? (pendingChange.jsonFlow as any[]) : [];
      const submittedItem = currentFlow.find((f) => f?.action === "SUBMITTED") || currentFlow[0] || {};
      currentFlow.push({
        action: "APPROVE",
        actorEmail: currentUser.email,
        actorName: currentUser.name,
        time: now.toISOString(),
        adminNotes: note,
        additionalCost,
      });

      const itineraries = trip.itineraries || [];
      if (submittedItem.newDepartureTime) {
        const targetOutbound =
          (submittedItem.itineraryId
            ? itineraries.find((it) => it.id === submittedItem.itineraryId)
            : itineraries.find((it) => !it.isReturnTrip)) || itineraries[0];
        if (targetOutbound) {
          await tx.businessTripItinerary.update({
            where: { id: targetOutbound.id },
            data: { departureTime: new Date(submittedItem.newDepartureTime) },
          });
        }
      }
      if (submittedItem.newReturnTime) {
        const targetReturn =
          itineraries.find((it) => it.isReturnTrip) ||
          (itineraries.length > 1 ? itineraries[itineraries.length - 1] : undefined);
        if (targetReturn) {
          await tx.businessTripItinerary.update({
            where: { id: targetReturn.id },
            data: { departureTime: new Date(submittedItem.newReturnTime) },
          });
        }
      }

      await tx.businessTripChangeRequest.update({
        where: { id: pendingChange.id },
        data: {
          status: "APPROVED",
          adminNotes: note,
          additionalCost: new Prisma.Decimal(additionalCost),
          jsonFlow: currentFlow,
        },
      });
    }

    return tx.businessTripRequest.update({
      where: { id: tripId },
      data: {
        status: "WAITING_FOR_APPROVAL",
        currentStep: 1, // PENDING_L1: Đi lại luồng duyệt mới
        actionApprovedBy: approverLabel,
        actionApprovedAt: now,
        ...(additionalCost > 0 ? { actualCost: { increment: new Prisma.Decimal(additionalCost) } } : {}),
        approvalLogs: {
          create: {
            step: 1,
            stepName: "Phê duyệt Đổi vé -> Chuyển về Chờ duyệt Cấp 1 (PENDING_L1)",
            actorId: currentUser.id,
            actorEmail: currentUser.email,
            actorName: currentUser.name,
            action: "RESCHEDULE_APPROVED",
            comment: note,
          },
        },
      },
      include: { itineraries: true, approvalLogs: true, changeRequests: true },
    });
  }, BT_TX_OPTIONS);

  await syncBusinessTripCalendarOnReschedule(trip.id);

  const rescheduleApprovedCycle = countLogs(updatedTrip.approvalLogs, "RESCHEDULE_APPROVED");
  await queueBtEmail(
    "bt-reschedule-approved",
    {
      tripId: trip.id,
      reason: trip.rescheduleReason,
      comment: note,
      approverName: currentUser.name,
      approverEmail: currentUser.email,
      additionalCost,
    },
    `bt-${trip.id}-reschedule-approved-c${rescheduleApprovedCycle}`
  );

  // Đẩy email gửi Cấp 1 để đi lại luồng duyệt
  await queueBtEmail(
    "business_trip_approval_request",
    { tripId: trip.id, step: 1 },
    `bt-${trip.id}-approval-step-1-rescheduled-c${rescheduleApprovedCycle}`
  );

  return updatedTrip;
}

/**
 * 14D. TỪ CHỐI YÊU CẦU ĐỔI VÉ / LỊCH TRÌNH (`POST /api/business-trips/:id/reject-reschedule`)
 */
export async function rejectRescheduleTrip(
  tripId: string,
  input: ReviewCancelRescheduleInput,
  currentUser: CurrentUser
) {
  const trip = await prisma.businessTripRequest.findUnique({
    where: { id: tripId },
    include: {
      participants: true,
      changeRequests: { where: { classify: "UPDATE_SCHEDULE", status: "WAITING_ADMIN" }, orderBy: { createdAt: "desc" } },
    },
  });
  if (!trip) throw new AppError("Không tìm thấy chuyến công tác", 404);

  if (trip.status !== "RESCHEDULE_REQUESTED") {
    throw new AppError(
      `Chỉ có thể từ chối đổi vé/lịch trình khi đơn đang ở trạng thái Chờ duyệt đổi lịch (RESCHEDULE_REQUESTED). Trạng thái hiện tại: ${trip.status}`,
      400
    );
  }

  assertCancelOrRescheduleApprover(trip, currentUser, "từ chối đổi lịch trình");

  const now = new Date();
  const restoredStatus = resolveRestoredStatus(trip);
  const approverLabel = `${currentUser.name} (${currentUser.email})`;
  const note = input.comment || input.adminNotes || "Từ chối yêu cầu đổi vé, giữ nguyên lịch trình cũ";

  const updatedTrip = await prisma.$transaction(async (tx) => {
    await claimTripTransition(tx, trip);

    const pendingChange = trip.changeRequests[0];
    if (pendingChange) {
      const currentFlow = Array.isArray(pendingChange.jsonFlow) ? (pendingChange.jsonFlow as any[]) : [];
      currentFlow.push({
        action: "REJECT",
        actorEmail: currentUser.email,
        actorName: currentUser.name,
        time: now.toISOString(),
        adminNotes: note,
      });
      await tx.businessTripChangeRequest.update({
        where: { id: pendingChange.id },
        data: {
          status: "REJECTED",
          adminNotes: note,
          jsonFlow: currentFlow,
        },
      });
    }

    return tx.businessTripRequest.update({
      where: { id: tripId },
      data: {
        status: restoredStatus,
        actionApprovedBy: approverLabel,
        actionApprovedAt: now,
        approvalLogs: {
          create: {
            step: trip.currentStep,
            stepName: "Từ chối yêu cầu Đổi vé / Lịch trình",
            actorId: currentUser.id,
            actorEmail: currentUser.email,
            actorName: currentUser.name,
            action: "RESCHEDULE_REJECTED",
            comment: note,
          },
        },
      },
      include: { approvalLogs: true, changeRequests: true },
    });
  }, BT_TX_OPTIONS);

  const rescheduleRejectedCycle = countLogs(updatedTrip.approvalLogs, "RESCHEDULE_REJECTED");
  await queueBtEmail(
    "bt-reschedule-rejected",
    {
      tripId: trip.id,
      reason: trip.rescheduleReason,
      comment: note,
      approverName: currentUser.name,
      approverEmail: currentUser.email,
    },
    `bt-${trip.id}-reschedule-rejected-c${rescheduleRejectedCycle}`
  );

  return updatedTrip;
}

/**
 * 14E. XỬ LÝ YÊU CẦU ĐỔI LỊCH / HỦY VÉ QUA CHANGE REQUEST ID (Tương thích ngược)
 */
export async function processChangeRequest(
  changeId: string,
  input: ProcessChangeRequestInput,
  currentUser: CurrentUser
) {
  const changeReq = await prisma.businessTripChangeRequest.findUnique({
    where: { id: changeId },
    include: {
      trip: {
        include: {
          participants: true,
          itineraries: { orderBy: { departureTime: "asc" } },
        },
      },
    },
  });

  if (!changeReq) throw new AppError("Không tìm thấy yêu cầu thay đổi", 404);

  if (changeReq.status !== "WAITING_ADMIN") {
    throw new AppError(`Yêu cầu thay đổi này đã được xử lý trước đó (${changeReq.status})`, 409);
  }

  assertCancelOrRescheduleApprover(changeReq.trip, currentUser, "xử lý yêu cầu thay đổi/hủy chuyến");

  const isApproved = input.action === "APPROVE";
  if (changeReq.classify === "CANCEL_TRIP" && changeReq.trip.status === "CANCEL_REQUESTED") {
    const updatedTrip = await (isApproved
      ? approveCancelTrip(changeReq.tripId, { comment: input.adminNotes, additionalCost: input.additionalCost }, currentUser)
      : rejectCancelTrip(changeReq.tripId, { comment: input.adminNotes }, currentUser));

    const finalChange = await prisma.businessTripChangeRequest.findUnique({ where: { id: changeId } });
    return finalChange || updatedTrip;
  }
  if (changeReq.classify === "UPDATE_SCHEDULE" && changeReq.trip.status === "RESCHEDULE_REQUESTED") {
    const updatedTrip = await (isApproved
      ? approveRescheduleTrip(changeReq.tripId, { comment: input.adminNotes, additionalCost: input.additionalCost }, currentUser)
      : rejectRescheduleTrip(changeReq.tripId, { comment: input.adminNotes }, currentUser));

    const finalChange = await prisma.businessTripChangeRequest.findUnique({ where: { id: changeId } });
    return finalChange || updatedTrip;
  }

  const newStatus = isApproved ? "APPROVED" : "REJECTED";
  const additionalCost = input.additionalCost !== undefined ? input.additionalCost : Number(changeReq.additionalCost);

  const currentFlow = Array.isArray(changeReq.jsonFlow) ? (changeReq.jsonFlow as any[]) : [];
  const submittedItem = currentFlow.find((f) => f?.action === "SUBMITTED") || currentFlow[0] || {};
  currentFlow.push({
    action: input.action,
    actorEmail: currentUser.email,
    actorName: currentUser.name,
    time: new Date().toISOString(),
    adminNotes: input.adminNotes || null,
    additionalCost,
  });

  const updatedChangeReq = await prisma.$transaction(async (tx) => {
    const claimed = await tx.businessTripChangeRequest.updateMany({
      where: { id: changeId, status: "WAITING_ADMIN" },
      data: {
        status: newStatus,
        adminNotes: input.adminNotes ?? null,
        additionalCost: new Prisma.Decimal(additionalCost),
        jsonFlow: currentFlow,
      },
    });
    if (claimed.count === 0) {
      throw new AppError("Yêu cầu thay đổi vừa được xử lý bởi người khác", 409);
    }
    const updated = await tx.businessTripChangeRequest.findUniqueOrThrow({
      where: { id: changeId },
    });

    if (isApproved && changeReq.classify === "CANCEL_TRIP") {
      await tx.businessTripRequest.update({
        where: { id: changeReq.tripId },
        data: {
          status: "CANCELLED",
          actualCost: { increment: new Prisma.Decimal(additionalCost) },
        },
      });
    } else if (isApproved) {
      if (changeReq.classify === "UPDATE_SCHEDULE") {
        const itineraries = changeReq.trip.itineraries || [];
        if (submittedItem.newDepartureTime) {
          const targetOutbound =
            (submittedItem.itineraryId
              ? itineraries.find((it) => it.id === submittedItem.itineraryId)
              : itineraries.find((it) => !it.isReturnTrip)) || itineraries[0];
          if (targetOutbound) {
            await tx.businessTripItinerary.update({
              where: { id: targetOutbound.id },
              data: { departureTime: new Date(submittedItem.newDepartureTime) },
            });
          }
        }
        if (submittedItem.newReturnTime) {
          const targetReturn =
            itineraries.find((it) => it.isReturnTrip) ||
            (itineraries.length > 1 ? itineraries[itineraries.length - 1] : undefined);
          if (targetReturn) {
            await tx.businessTripItinerary.update({
              where: { id: targetReturn.id },
              data: { departureTime: new Date(submittedItem.newReturnTime) },
            });
          }
        }
      }

      if (additionalCost > 0) {
        await tx.businessTripRequest.update({
          where: { id: changeReq.tripId },
          data: {
            actualCost: { increment: new Prisma.Decimal(additionalCost) },
          },
        });
      }
    }

    return updated;
  });

  if (isApproved) {
    if (changeReq.classify === "CANCEL_TRIP") {
      await syncBusinessTripCalendarOnCancelled(changeReq.tripId, changeReq.trip.calendarEventId);
    } else if (changeReq.classify === "UPDATE_SCHEDULE") {
      await syncBusinessTripCalendarOnReschedule(changeReq.tripId);
    }
  }

  return updatedChangeReq;
}

/**
 * 15. DANH MỤC NHÀ CÔNG VỤ (MASTER DATA)
 */
export async function listOfficialHouses() {
  // Chỉ lấy các lượt lưu trú có ngày trả phòng từ 30 ngày gần nhất trở đi để tránh tải toàn bộ lịch sử nhiều năm
  const cutoffDate = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  return prisma.officialHouse.findMany({
    where: { isActive: true },
    include: {
      rooms: {
        where: { isBookable: true },
        include: {
          beds: {
            where: { isBookable: true },
            include: {
              stays: {
                where: {
                  checkOutDate: { gte: cutoffDate },
                  trip: {
                    status: { in: ["WAITING_FOR_ADMINISTRATIVE", "CONFIRMED"] },
                  },
                },
                select: {
                  id: true,
                  checkInDate: true,
                  checkOutDate: true,
                },
              },
            },
          },
        },
      },
    },
    orderBy: { region: "asc" },
  });
}

/**
 * 16. CHÍNH SÁCH ĐỊNH MỨC KHÁCH SẠN THEO CẤP BẬC (BUDGET POLICIES)
 */
export async function listBudgetPolicies() {
  return prisma.btBudgetPolicy.findMany({
    orderBy: { maxBudgetPerNight: "desc" },
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// HELPER FUNCTIONS
// ─────────────────────────────────────────────────────────────────────────────

async function calculateTotalActualCost(tripId: string): Promise<number> {
  const [itineraries, stays, approvedChanges] = await Promise.all([
    prisma.businessTripItinerary.findMany({
      where: { tripId },
      select: { ticketPrice: true, actualCost: true },
    }),
    prisma.businessTripStay.findMany({
      where: { tripId },
      select: { actualCost: true },
    }),
    prisma.businessTripChangeRequest.findMany({
      where: { tripId, status: "APPROVED" },
      select: { additionalCost: true },
    }),
  ]);

  const itinerarySum = itineraries.reduce((sum, it) => {
    const raw = it.ticketPrice ?? it.actualCost ?? 0;
    return sum + (Number(raw) || 0);
  }, 0);
  const staySum = stays.reduce((sum, st) => sum + (st.actualCost ? Number(st.actualCost) : 0), 0);
  const changeSum = approvedChanges.reduce(
    (sum, cr) => sum + (cr.additionalCost ? Number(cr.additionalCost) : 0),
    0
  );

  return itinerarySum + staySum + changeSum;
}

async function recalculateActualCost(tripId: string): Promise<void> {
  const total = await calculateTotalActualCost(tripId);
  await prisma.businessTripRequest.update({
    where: { id: tripId },
    data: { actualCost: new Prisma.Decimal(total) },
  });
}

// ── Business Trip Phase 8: Expense Claims (Tạm ứng & Quyết toán công tác phí) ──

export async function getExpenseClaim(tripId: string, currentUser: CurrentUser) {
  const trip = await prisma.businessTripRequest.findUnique({
    where: { id: tripId },
    include: { requester: true, creator: true, participants: true },
  });
  if (!trip) throw new AppError("Không tìm thấy chuyến công tác", 404);

  if (!can(currentUser, "view_expense", asPolicyTrip(trip))) {
    throw new AppError("Bạn không có quyền truy cập bảng kê quyết toán của chuyến công tác này", 403);
  }

  const claim = await prisma.businessTripExpenseClaim.findFirst({
    where: { tripId },
    include: {
      items: { orderBy: { createdAt: "asc" } },
      submittedBy: { select: { id: true, name: true, email: true } },
      reviewedBy: { select: { id: true, name: true, email: true } },
    },
  });

  return { trip, claim };
}

export async function upsertExpenseClaim(
  tripId: string,
  rawInput: UpsertExpenseClaimInput,
  currentUser: CurrentUser
) {
  const input = upsertExpenseClaimSchema.parse(rawInput);

  const trip = await prisma.businessTripRequest.findUnique({
    where: { id: tripId },
    include: { requester: true, creator: true, participants: true },
  });
  if (!trip) throw new AppError("Không tìm thấy chuyến công tác", 404);

  const isAdmin = can(currentUser, "admin_override");
  if (!can(currentUser, "submit_expense", asPolicyTrip(trip))) {
    throw new AppError("Bạn không có quyền lập quyết toán cho chuyến công tác này", 403);
  }

  const totalActual = input.items.reduce((sum, item) => sum + Number(item.amount || 0), 0);
  const advance = Number(input.advanceAmount || 0);
  const netSettlement = totalActual - advance;
  const newStatus = input.isSubmit ? "PENDING_APPROVAL" : "DRAFT";

  const claim = await prisma.$transaction(async (tx) => {
    const existingClaim = await tx.businessTripExpenseClaim.findFirst({
      where: { tripId },
      include: { items: true },
    });

    if (
      existingClaim &&
      (existingClaim.status === "APPROVED" || existingClaim.status === "PAID") &&
      !isAdmin
    ) {
      throw new AppError("Bảng kê quyết toán đã được duyệt/chi trả, không thể chỉnh sửa", 400);
    }

    let savedClaim;
    if (existingClaim) {
      savedClaim = await tx.businessTripExpenseClaim.update({
        where: { id: existingClaim.id },
        data: {
          advanceAmount: new Prisma.Decimal(advance),
          totalActualAmount: new Prisma.Decimal(totalActual),
          netSettlementAmount: new Prisma.Decimal(netSettlement),
          notes: input.notes,
          status: newStatus as any,
          submittedById: input.isSubmit ? currentUser.id : existingClaim.submittedById,
          submittedAt: input.isSubmit ? new Date() : existingClaim.submittedAt,
          rejectionReason: input.isSubmit ? null : existingClaim.rejectionReason,
        },
      });

      await tx.businessTripExpenseItem.deleteMany({ where: { claimId: existingClaim.id } });
    } else {
      savedClaim = await tx.businessTripExpenseClaim.create({
        data: {
          tripId,
          advanceAmount: new Prisma.Decimal(advance),
          totalActualAmount: new Prisma.Decimal(totalActual),
          netSettlementAmount: new Prisma.Decimal(netSettlement),
          notes: input.notes,
          status: newStatus as any,
          submittedById: input.isSubmit ? currentUser.id : null,
          submittedAt: input.isSubmit ? new Date() : null,
        },
      });
    }

    if (input.items.length > 0) {
      await tx.businessTripExpenseItem.createMany({
        data: input.items.map((it) => ({
          claimId: savedClaim.id,
          category: it.category as any,
          amount: new Prisma.Decimal(it.amount),
          currency: it.currency || "VND",
          invoiceNumber: it.invoiceNumber,
          invoiceDate: it.invoiceDate ? new Date(it.invoiceDate) : null,
          attachmentUrl: it.attachmentUrl,
          note: it.note,
        })),
      });
    }

    return tx.businessTripExpenseClaim.findUnique({
      where: { id: savedClaim.id },
      include: {
        items: { orderBy: { createdAt: "asc" } },
        submittedBy: { select: { id: true, name: true, email: true } },
        reviewedBy: { select: { id: true, name: true, email: true } },
      },
    });
  }, BT_TX_OPTIONS);

  if (input.isSubmit && claim) {
    const submitStamp = claim.submittedAt ? claim.submittedAt.getTime() : Date.now();
    await queueBtEmail(
      "bt-expense-claim-submitted",
      {
        tripId: trip.id,
        tripCode: trip.code,
        title: trip.title,
        claimId: claim.id,
        advanceAmount: advance,
        totalActualAmount: totalActual,
        netSettlementAmount: netSettlement,
      },
      `bt-${trip.id}-expense-submitted-${submitStamp}`
    );
  }

  return claim;
}

export async function reviewExpenseClaim(
  tripId: string,
  rawInput: ReviewExpenseClaimInput,
  currentUser: CurrentUser
) {
  const input = reviewExpenseClaimSchema.parse(rawInput);

  const trip = await prisma.businessTripRequest.findUnique({
    where: { id: tripId },
    include: { requester: true, creator: true, participants: true },
  });
  if (!trip) throw new AppError("Không tìm thấy chuyến công tác", 404);

  const claim = await prisma.businessTripExpenseClaim.findFirst({
    where: { tripId },
    include: { items: true, submittedBy: true },
  });
  if (!claim) throw new AppError("Không tìm thấy bảng kê quyết toán để phê duyệt", 404);

  // Cờ mở khóa tự phê duyệt cho môi trường Dev / Test
  const allowSelfApproval = isBtSelfApprovalAllowed();

  const isAdmin = can(currentUser, "admin_override");
  if (!allowSelfApproval && !isAdmin) {
    if (trip.requesterId === currentUser.id || claim.submittedById === currentUser.id) {
      throw new AppError("Bạn không thể tự phê duyệt quyết toán của chính mình", 403);
    }

    if (!can(currentUser, "review_expense", asPolicyTrip(trip))) {
      throw new AppError("Bạn không có thẩm quyền phê duyệt / chi trả quyết toán công tác phí này", 403);
    }
  }

  let nextStatus: string;
  let paidAt: Date | null = claim.paidAt;
  let reviewedAt: Date | null = new Date();
  let rejectionReason: string | null = null;

  if (input.action === "APPROVE") {
    nextStatus = "APPROVED";
  } else if (input.action === "REJECT") {
    nextStatus = "REJECTED";
    rejectionReason = input.rejectionReason || "Từ chối quyết toán";
  } else if (input.action === "PAY") {
    nextStatus = "PAID";
    paidAt = new Date();
  } else {
    throw new AppError("Hành động phê duyệt không hợp lệ", 400);
  }

  // State guard: Nếu đã ở trạng thái đích rồi thì chặn lại ngay
  if (claim.status === nextStatus) {
    throw new AppError(`Bảng kê quyết toán đã ở trạng thái ${nextStatus} rồi`, 400);
  }

  // State machine guard: Chặn nhảy cóc trạng thái (VD: PAY trực tiếp từ DRAFT, hoặc APPROVE khi đã PAID)
  const ALLOWED_EXPENSE_TRANSITIONS: Record<string, string[]> = {
    APPROVE: ["PENDING_APPROVAL", "DRAFT"],
    REJECT: ["PENDING_APPROVAL", "DRAFT"],
    PAY: ["APPROVED"],
  };
  const allowedFrom = ALLOWED_EXPENSE_TRANSITIONS[input.action] || [];
  if (!allowedFrom.includes(claim.status)) {
    throw new AppError(
      `Không thể thực hiện ${input.action} khi bảng kê quyết toán đang ở trạng thái ${claim.status}`,
      400
    );
  }

  const updatedClaim = await prisma.$transaction(async (tx) => {
    const claimed = await tx.businessTripExpenseClaim.updateMany({
      where: { id: claim.id, status: claim.status },
      data: {
        status: nextStatus as any,
        reviewedById: currentUser.id,
        reviewedAt,
        rejectionReason,
        paidAt,
        notes: input.notes
          ? `${claim.notes ? claim.notes + "\n" : ""}[Ghi chú duyệt]: ${input.notes}`
          : claim.notes,
      },
    });
    if (claimed.count === 0) {
      throw new AppError("Bảng kê quyết toán vừa được xử lý bởi người khác, vui lòng tải lại trang", 409);
    }
    return tx.businessTripExpenseClaim.findUniqueOrThrow({
      where: { id: claim.id },
      include: {
        items: { orderBy: { createdAt: "asc" } },
        submittedBy: { select: { id: true, name: true, email: true } },
        reviewedBy: { select: { id: true, name: true, email: true } },
      },
    });
  }, BT_TX_OPTIONS);

  await queueBtEmail(
    "bt-expense-claim-reviewed",
    {
      tripId: trip.id,
      tripCode: trip.code,
      title: trip.title,
      claimId: claim.id,
      action: input.action,
      rejectionReason: rejectionReason || undefined,
      totalActualAmount: Number(claim.totalActualAmount),
      netSettlementAmount: Number(claim.netSettlementAmount),
    },
    `bt-${trip.id}-expense-${nextStatus}-${reviewedAt.getTime()}`
  );

  return updatedClaim;
}

// ── Business Trip Phase 9: Analytics & Excel Export ─────────────────────────

export async function getBusinessTripAnalytics(
  rawQuery: BusinessTripAnalyticsQuery,
  currentUser: CurrentUser
) {
  const query = businessTripAnalyticsQuerySchema.parse(rawQuery);

  const where: Prisma.BusinessTripRequestWhereInput = {};
  if (query.departmentId) where.departmentId = query.departmentId;
  if (query.from || query.to) {
    const fromDate = parseSafeDate(query.from);
    const toDate = parseSafeDate(query.to);
    if (fromDate || toDate) {
      const dateFilter: Prisma.DateTimeFilter = {};
      if (fromDate) dateFilter.gte = fromDate;
      if (toDate) dateFilter.lte = toDate;
      where.createdAt = dateFilter;
    }
  }

  const isAdminOrAgent = can(currentUser, "view_all_reports");

  if (!isAdminOrAgent) {
    where.OR = [
      { requesterId: currentUser.id },
      { createdById: currentUser.id },
      {
        participants: {
          some: {
            OR: [
              { businessEmail: currentUser.email },
              { lineManagerEmail: currentUser.email },
              { deptHeadEmail: currentUser.email },
            ],
          },
        },
      },
    ];
  }

  const trips = await prisma.businessTripRequest.findMany({
    where,
    select: {
      id: true,
      status: true,
      totalEstimateCost: true,
      actualCost: true,
      createdAt: true,
      department: { select: { id: true, displayName: true } },
      participants: { select: { id: true } },
      itineraries: { select: { id: true, ticketClass: true } },
      stays: { select: { id: true, stayType: true, totalNights: true } },
      expenseClaims: {
        where: { status: { in: ["APPROVED", "PAID"] } },
        select: { advanceAmount: true, totalActualAmount: true, netSettlementAmount: true },
      },
    },
    orderBy: { createdAt: "desc" },
  });

  const statusCounts: Record<string, number> = {
    WAITING_FOR_APPROVAL: 0,
    WAITING_FOR_ADMINISTRATIVE: 0,
    CONFIRMED: 0,
    CANCELLED: 0,
    REJECTED: 0,
    DRAFT: 0,
  };

  let totalPassengers = 0;
  let flightEconomyCount = 0;
  let flightBusinessCount = 0;
  let totalFlightLegs = 0;

  let stayHotelCount = 0;
  let stayOfficialHouseCount = 0;
  let stayPublicHouseCount = 0;
  let totalNights = 0;

  let totalEstimateCost = 0;
  let totalActualCost = 0;
  let totalSettlementCost = 0;

  const departmentMap = new Map<string, { name: string; count: number; estimate: number; actual: number }>();
  const monthMap = new Map<string, { month: string; count: number; estimate: number; actual: number }>();

  for (const t of trips) {
    if (statusCounts[t.status] !== undefined) {
      statusCounts[t.status]++;
    }

    totalPassengers += t.participants.length;

    for (const it of t.itineraries) {
      totalFlightLegs++;
      if (it.ticketClass === "BUSINESS") flightBusinessCount++;
      else flightEconomyCount++;
    }

    for (const st of t.stays) {
      totalNights += st.totalNights || 1;
      if (st.stayType === "HOTEL") stayHotelCount++;
      else if (st.stayType === "PUBLIC_HOUSE") stayPublicHouseCount++;
    }

    const estCost = Number(t.totalEstimateCost || 0);
    const actFulfill = Number(t.actualCost || 0);
    const settledExp = t.expenseClaims.reduce((s, c) => s + Number(c.totalActualAmount || 0), 0);
    const actTotal = actFulfill + settledExp;

    totalEstimateCost += estCost;
    totalActualCost += actTotal;
    totalSettlementCost += settledExp;

    const deptName = t.department?.displayName || "Khác / Chưa phân bổ";
    const deptStat = departmentMap.get(deptName) || { name: deptName, count: 0, estimate: 0, actual: 0 };
    deptStat.count++;
    deptStat.estimate += estCost;
    deptStat.actual += actTotal;
    departmentMap.set(deptName, deptStat);

    const m = t.createdAt.toISOString().slice(0, 7); // YYYY-MM
    const mStat = monthMap.get(m) || { month: m, count: 0, estimate: 0, actual: 0 };
    mStat.count++;
    mStat.estimate += estCost;
    mStat.actual += actTotal;
    monthMap.set(m, mStat);
  }

  const byDepartment = Array.from(departmentMap.values()).sort((a, b) => b.actual - a.actual);
  const byMonth = Array.from(monthMap.values()).sort((a, b) => a.month.localeCompare(b.month));

  return {
    totalTrips: trips.length,
    statusCounts,
    flights: {
      totalPassengers,
      totalFlightLegs,
      economyCount: flightEconomyCount,
      businessCount: flightBusinessCount,
    },
    stays: {
      totalNights,
      hotelCount: stayHotelCount,
      officialHouseCount: stayOfficialHouseCount,
      publicHouseCount: stayPublicHouseCount,
    },
    costs: {
      totalEstimateCost,
      totalActualCost,
      totalSettlementCost,
    },
    byDepartment,
    byMonth,
  };
}

export async function exportBusinessTripExcel(
  rawQuery: BusinessTripExportQuery,
  currentUser: CurrentUser
): Promise<{ buffer: Buffer; filename: string; total: number }> {
  const query = businessTripExportQuerySchema.parse(rawQuery);

  // Lọc theo tháng TẠO TICKET (createdAt) theo múi giờ VN (UTC+7).
  // Biên tháng dựng trực tiếp từ chuỗi "YYYY-MM" + offset +07:00 để không lệch vé tạo đầu/cuối tháng.
  const month = typeof query.month === "string" ? query.month.trim() : "";
  let monthRange: { gte: Date; lt: Date } | null = null;
  if (month) {
    const [yearStr, monthStr] = month.split("-");
    const year = Number(yearStr);
    const m = Number(monthStr);
    const nextYear = m === 12 ? year + 1 : year;
    const nextMonth = m === 12 ? 1 : m + 1;
    const pad = (n: number) => String(n).padStart(2, "0");
    monthRange = {
      gte: new Date(`${year}-${pad(m)}-01T00:00:00+07:00`),
      lt: new Date(`${nextYear}-${pad(nextMonth)}-01T00:00:00+07:00`),
    };
  }

  const where: Prisma.BusinessTripRequestWhereInput = {};
  if (query.departmentId) where.departmentId = query.departmentId;
  if (query.status) where.status = query.status as any;
  if (query.service === "FLIGHT") {
    where.itineraries = { some: {} };
  } else if (query.service === "STAY") {
    where.stays = { some: {} };
  }
  if (monthRange) {
    // month thắng from/to khi cả hai cùng được gửi
    where.createdAt = { gte: monthRange.gte, lt: monthRange.lt };
  } else if (query.from || query.to) {
    const fromDate = parseSafeDate(query.from);
    const toDate = parseSafeDate(query.to);
    if (fromDate || toDate) {
      const dateFilter: Prisma.DateTimeFilter = {};
      if (fromDate) dateFilter.gte = fromDate;
      if (toDate) dateFilter.lte = toDate;
      where.createdAt = dateFilter;
    }
  }

  const isAdminOrAgent = can(currentUser, "view_all_reports");

  if (!isAdminOrAgent) {
    where.OR = [
      { requesterId: currentUser.id },
      { createdById: currentUser.id },
      {
        participants: {
          some: {
            OR: [
              { businessEmail: currentUser.email },
              { lineManagerEmail: currentUser.email },
              { deptHeadEmail: currentUser.email },
            ],
          },
        },
      },
    ];
  }

  const trips = await prisma.businessTripRequest.findMany({
    where,
    select: {
      id: true,
      code: true,
      title: true,
      purpose: true,
      status: true,
      currentStep: true,
      totalEstimateCost: true,
      actualCost: true,
      createdAt: true,
      department: { select: { displayName: true } },
      requester: { select: { name: true, email: true } },
      participants: { select: { fullName: true, employeeCode: true, businessEmail: true } },
      itineraries: {
        orderBy: { departureTime: "asc" },
        select: {
          fromLocation: true,
          toLocation: true,
          flightNumber: true,
          bookingCode: true,
          ticketClass: true,
          ticketPrice: true,
          actualCost: true,
          passengerEmails: true,
        },
      },
      stays: {
        select: {
          location: true,
          stayType: true,
          hotelName: true,
          confirmedHotelName: true,
          bookingCode: true,
          actualCost: true,
          totalNights: true,
        },
      },
      expenseClaims: {
        where: { status: { in: ["APPROVED", "PAID"] } },
        select: { totalActualAmount: true },
      },
    },
    orderBy: { createdAt: "desc" },
  });

  // Render dòng meta "Khoảng thời gian lọc" theo mức độ ưu tiên: month > from/to > Tất cả
  let periodLabel = "Tất cả";
  if (month) {
    const [y, m] = month.split("-");
    const monthNum = Number(m);
    const lastDay = new Date(Number(y), monthNum, 0).getDate();
    periodLabel = `Tháng ${m}/${y} (01/${m} – ${lastDay}/${m})`;
  } else if (query.from || query.to) {
    periodLabel = `${query.from || "Tất cả"} - ${query.to || "Tất cả"}`;
  }

  const rows: SheetRow[] = [
    {
      kind: "title",
      cells: ["BẢNG KÊ ĐỐI SOÁT CHI PHÍ CÔNG TÁC & VÉ MÁY BAY - COTECCONS"],
    },
    {
      kind: "meta",
      cells: ["Ngày xuất báo cáo", new Date().toLocaleString("vi-VN")],
    },
    {
      kind: "meta",
      cells: ["Khoảng thời gian lọc", periodLabel],
    },
    {
      kind: "meta",
      cells: ["Tổng số chuyến", trips.length],
    },
    {
      kind: "header",
      cells: [
        "STT",
        "Mã công tác",
        "Tiêu đề / Mục đích",
        "Người đề xuất",
        "Phòng ban",
        "Hành khách",
        "Dịch vụ",
        "Lịch trình bay & PNR",
        "Hạng vé",
        "Lưu trú",
        "Chi phí dự kiến (VNĐ)",
        "Tổng kinh phí dịch vụ (VNĐ)",
        "Quyết toán chi phí (VNĐ)",
        "Trạng thái",
        "Ngày tạo",
      ],
    },
  ];

  let sumEst = 0;
  let sumAct = 0;
  let sumSettle = 0;

  trips.forEach((t, idx) => {
    const est = Number(t.totalEstimateCost || 0);
    const computedServiceCost =
      t.itineraries.reduce((s, it) => s + (Number(it.ticketPrice ?? it.actualCost ?? 0) || 0), 0) +
      t.stays.reduce((s, st) => s + (Number(st.actualCost ?? 0) || 0), 0);
    const storedAct = Number(t.actualCost || 0);
    const act = storedAct > 0 ? storedAct : computedServiceCost;
    const settle = t.expenseClaims.reduce((s, c) => s + Number(c.totalActualAmount || 0), 0);

    sumEst += est;
    sumAct += act;
    sumSettle += settle;

    const servicesList: string[] = [];
    if (t.itineraries.length > 0) servicesList.push("Vé máy bay");
    if (t.stays.length > 0) servicesList.push("Lưu trú");
    const servicesText = servicesList.join(", ") || "—";

    const participantsText = t.participants.map((p) => `${p.fullName} (${p.employeeCode || "NV"})`).join(", ") || "—";

    // Map email → tên HK để render "Chặng 1 [VN123] — Nguyễn A, Trần B" cho từng chặng
    const emailToName = new Map<string, string>();
    t.participants.forEach((p) => {
      emailToName.set(p.businessEmail.toLowerCase(), p.fullName);
    });

    const flightsText =
      t.itineraries
        .map((it) => {
          const route = `${it.fromLocation}→${it.toLocation}`;
          const flightLabel = it.flightNumber ? ` [${it.flightNumber}]` : "";
          const pnrLabel = it.bookingCode ? ` (PNR: ${it.bookingCode})` : "";

          // passengerEmails là Json (mảng email) — chuẩn hóa về string[]
          let passengers: string[] = [];
          if (Array.isArray(it.passengerEmails)) {
            passengers = it.passengerEmails.map((e) => String(e));
          } else if (typeof it.passengerEmails === "string") {
            try {
              const parsed = JSON.parse(it.passengerEmails);
              if (Array.isArray(parsed)) passengers = parsed.map((e) => String(e));
            } catch {
              passengers = [];
            }
          }

          const passengerNames = passengers
            .map((email) => emailToName.get(email.toLowerCase()) || email)
            .join(", ");

          const passengerSuffix = passengerNames ? ` — ${passengerNames}` : "";

          return `${route}${flightLabel}${pnrLabel}${passengerSuffix}`;
        })
        .join(" | ") || "—";
    const ticketClasses = Array.from(new Set(t.itineraries.map((it) => it.ticketClass))).join(", ") || "—";
    const staysText =
      t.stays
        .map((s) => {
          const placeLabel =
            s.confirmedHotelName?.trim() ||
            (s.stayType === "HOTEL"
              ? `KS ${s.hotelName || ""}`.trim()
              : s.hotelName?.trim() || "Nhà công vụ");
          const codeSuffix = s.bookingCode?.trim() ? ` [Mã: ${s.bookingCode.trim()}]` : "";
          const stayCost = Number(s.actualCost || 0);
          const costSuffix = stayCost > 0 ? ` — ${stayCost.toLocaleString("vi-VN")}đ` : "";
          return `${s.location}: ${placeLabel}${codeSuffix} (${s.totalNights} đêm)${costSuffix}`;
        })
        .join(" | ") || "—";

    rows.push({
      kind: "data",
      cells: [
        idx + 1,
        t.code,
        t.purpose || t.title,
        t.requester.name || t.requester.email,
        t.department?.displayName || "—",
        participantsText,
        servicesText,
        flightsText,
        ticketClasses,
        staysText,
        est,
        act,
        settle,
        getBusinessTripStatusText(t.status, t.currentStep),
        t.createdAt.toLocaleDateString("vi-VN"),
      ],
    });
  });

  rows.push({
    kind: "total",
    cells: [
      "TỔNG CỘNG",
      "",
      "",
      "",
      "",
      "",
      "",
      "",
      "",
      "",
      sumEst,
      sumAct,
      sumSettle,
      "",
      "",
    ],
  });

  const sheet: Sheet = {
    name: "Doi_soat_cong_tac",
    rows,
    autoFilter: true,
    colWidths: [6, 16, 32, 22, 22, 30, 20, 35, 14, 34, 20, 22, 20, 20, 14],
  };

  const buffer = await buildXlsxBook([sheet]);

  // Tên file theo tháng chọn (VD: "Doi-Soat-Cong-Tac-2026-11.xlsx") hoặc tất cả + ngày xuất
  let filename: string;
  if (month) {
    filename = `Doi-Soat-Cong-Tac-${month}.xlsx`;
  } else {
    filename = `Doi-Soat-Cong-Tac-Tat-Ca-${new Date().toISOString().slice(0, 10)}.xlsx`;
  }

  return { buffer, filename, total: trips.length };
}

// ── PHASE 10: BƯỚC 4 — ADMINISTRATIVE UPLOAD (ĐÍNH KÈM VÉ & PHIẾU CÔNG TÁC) ──

/**
 * 20. HÀNH CHÍNH UPLOAD FILE VÉ MÁY BAY / CHỨNG TỪ & XÁC NHẬN HOÀN TẤT BƯỚC 4
 */
export async function adminUploadTickets(
  tripId: string,
  rawInput: unknown,
  currentUser: CurrentUser
) {
  assertAdminOrAgentPermission(currentUser, "đính kèm vé & chứng từ công tác");

  const input: AdminUploadTicketInput = adminUploadTicketSchema.parse(rawInput);

  const trip = await prisma.businessTripRequest.findUnique({
    where: { id: tripId },
    include: {
      requester: true,
      participants: true,
      itineraries: { orderBy: { departureTime: "asc" } },
      stays: true,
      carRequests: true,
      approvalLogs: { orderBy: { recordTime: "asc" } },
    },
  });

  if (!trip) {
    throw new AppError("Không tìm thấy chuyến công tác", 404);
  }

  // Chặn tuyệt đối khi đơn đã hoàn tất (CONFIRMED) để tránh sửa sau khi xuất vé và bắn trùng Email Hoàn tất
  assertNotConfirmed(trip, input.submitComplete ? "xác nhận hoàn tất lại" : "tải thêm tệp đính kèm");

  if (trip.status === "CANCELLED" || trip.status === "REJECTED") {
    throw new AppError(
      `Không thể đính kèm vé cho chuyến công tác đã ${trip.status === "CANCELLED" ? "hủy" : "bị từ chối"
      }`,
      400
    );
  }

  if (trip.status !== "WAITING_FOR_ADMINISTRATIVE") {
    throw new AppError("Chỉ có thể đính kèm vé và chứng từ khi đơn đã chuyển sang hàng đợi Hành chính", 400);
  }

  const existingList: Array<Record<string, any>> = Array.isArray(trip.adminAttachments)
    ? (trip.adminAttachments as Array<Record<string, any>>)
    : [];

  const nowIso = new Date().toISOString();
  const normalizedNew = (input.attachments || []).map((att, idx) => {
    const effectiveBooking = att.bookingCode ?? att.pnr ?? null;
    const effectiveFlight = att.flightNumber ?? att.flightCode ?? null;
    const effectivePrice = att.ticketPrice ?? att.actualCost ?? null;
    const effectiveFileUrl = att.ticketFileUrl || att.fileUrl;
    return {
      id: att.id || `att-${crypto.randomUUID()}`,
      fileName: att.fileName.trim(),
      fileUrl: effectiveFileUrl,
      ticketFileUrl: effectiveFileUrl,
      flightLeg: att.flightLeg || "GENERAL",
      itineraryId: att.itineraryId || null,
      fileSize: att.fileSize ?? null,
      mimeType: att.mimeType ?? null,
      bookingCode: effectiveBooking,
      pnr: effectiveBooking,
      flightNumber: effectiveFlight,
      flightCode: att.flightCode ?? effectiveFlight,
      estimatedTime: att.estimatedTime ?? null,
      ticketNote: att.ticketNote ?? null,
      ticketPrice: effectivePrice,
      actualCost: effectivePrice,
      uploadedAt: att.uploadedAt || nowIso,
      uploadedBy: att.uploadedBy || currentUser.name || currentUser.email,
      uploadedByEmail: att.uploadedByEmail || currentUser.email,
    };
  });

  let mergedAttachments: Array<Record<string, any>>;
  if (input.replaceAll) {
    mergedAttachments = normalizedNew;
  } else {
    const mapById = new Map<string, Record<string, any>>();
    for (const item of existingList) {
      if (item && item.id) {
        mapById.set(String(item.id), item);
      }
    }
    for (const item of normalizedNew) {
      mapById.set(String(item.id), item);
    }
    mergedAttachments = Array.from(mapById.values());
  }

  const isCompleting = Boolean(input.submitComplete);

  // Chặn cứng đơn Nước ngoài chưa đính kèm Phiếu công tác đã duyệt khi Hành Chính bấm hoàn tất
  const isForeignTrip =
    trip.departureRegion === "ABROAD" ||
    trip.administrativeRegion === "ABROAD" ||
    Number(trip.totalSteps) >= 3;
  if (isCompleting && isForeignTrip && !(trip.foreignTripFormUrl && trip.foreignTripFormUrl.trim())) {
    throw new AppError(
      "Vui lòng đính kèm Phiếu công tác đã duyệt trước khi hoàn tất chuyến đi Nước ngoài.",
      400
    );
  }

  const updatedTrip = await prisma.$transaction(async (tx) => {
    if (isCompleting && trip.status === "WAITING_FOR_ADMINISTRATIVE") {
      await claimTripTransition(tx, trip);
    }

    // Đồng bộ link vé lên từng chặng bay tương ứng nếu có
    for (const att of normalizedNew) {
      let targetItinerary = att.itineraryId
        ? trip.itineraries.find((it) => it.id === att.itineraryId)
        : undefined;

      if (!targetItinerary && att.flightLeg === "DEPARTURE") {
        targetItinerary =
          trip.itineraries.find((it) => !it.isReturnTrip) || trip.itineraries[0];
      } else if (!targetItinerary && att.flightLeg === "RETURN") {
        targetItinerary =
          trip.itineraries.find((it) => it.isReturnTrip) ||
          (trip.itineraries.length > 1 ? trip.itineraries[1] : undefined);
      }

      if (targetItinerary) {
        await tx.businessTripItinerary.update({
          where: { id: targetItinerary.id },
          data: {
            ticketAttachmentUrl: att.fileUrl,
            ticketFileUrl: att.fileUrl,
            ...(att.bookingCode ? { bookingCode: att.bookingCode, pnr: att.bookingCode } : {}),
            ...(att.flightNumber ? { flightNumber: att.flightNumber } : {}),
            ...(att.flightCode ? { flightCode: att.flightCode } : {}),
            ...(att.estimatedTime ? { estimatedTime: att.estimatedTime } : {}),
            ...(att.ticketNote ? { ticketNote: att.ticketNote } : {}),
            ...(att.actualCost !== null && att.actualCost !== undefined
              ? {
                actualCost: new Prisma.Decimal(att.actualCost),
                ticketPrice: new Prisma.Decimal(att.actualCost),
              }
              : {}),
          },
        });
      }
    }

    const nextStatus =
      isCompleting &&
        (trip.status === "WAITING_FOR_ADMINISTRATIVE" || trip.status === "CONFIRMED")
        ? "CONFIRMED"
        : trip.status;

    const updated = await tx.businessTripRequest.update({
      where: { id: tripId },
      data: {
        adminAttachments: mergedAttachments as any,
        ...(input.totalCostNote !== undefined ? { totalCostNote: input.totalCostNote } : {}),
        ...(isCompleting ? { adminUploadedAt: new Date() } : {}),
        status: nextStatus as any,
        ...(isCompleting
          ? {
            previousSnapshot: Prisma.DbNull,
            isResubmitted: false,
            revisionReason: null,
          }
          : {}),
        ...(isCompleting || normalizedNew.length > 0
          ? {
            approvalLogs: {
              create: {
                step: trip.totalSteps + 1,
                stepName: isCompleting
                  ? "Administrative Upload"
                  : "Hành chính tải tệp đính kèm vé",
                actorId: currentUser.id,
                actorEmail: currentUser.email,
                actorName: currentUser.name,
                action: isCompleting ? "CONFIRMED" : "ATTACHMENT_UPLOADED",
                comment:
                  input.comment?.trim() ||
                  (isCompleting
                    ? `Hành chính đã hoàn tất đính kèm vé & chứng từ công tác (${mergedAttachments.length} tệp)`
                    : `Đã đính kèm tệp: ${normalizedNew.map((a) => a.fileName).join(", ")}`),
              },
            },
          }
          : {}),
      },
      include: {
        requester: true,
        creator: true,
        department: true,
        participants: true,
        itineraries: { orderBy: { departureTime: "asc" } },
        stays: {
          include: {
            officialHouseBed: { include: { room: { include: { house: true } } } },
          },
        },
        carRequests: true,
        approvalLogs: { orderBy: { recordTime: "asc" } },
        changeRequests: { include: { requestedBy: true } },
        expenseClaims: { include: { items: true, submittedBy: true, reviewedBy: true } },
      },
    });

    return updated;
  }, BT_TX_OPTIONS);

  // Tính lại tổng chi phí thực tế khi hoàn tất hoặc khi có cập nhật giá vé
  if (isCompleting || normalizedNew.some((a) => a.actualCost !== null && a.actualCost !== undefined)) {
    await recalculateActualCost(tripId);
  }

  // Khi bấm Submit hoàn tất đính kèm vé -> Gửi đúng 1 email thông báo vé chính thức + thông báo đa hành khách
  if (isCompleting) {
    await queueBtEmail(
      "bt-admin-ticket-uploaded",
      {
        tripId: updatedTrip.id,
        tripCode: updatedTrip.code,
        title: updatedTrip.title,
        requesterEmail: updatedTrip.requester.email,
        attachmentsCount: mergedAttachments.length,
        comment: input.comment ?? null,
      },
      `bt-${updatedTrip.id}-admin-ticket-uploaded-c${countLogs(updatedTrip.approvalLogs, "CONFIRMED")}`
    );
    // Mail vé chính thức đã gửi tới toàn bộ hành khách (Set) -> không enqueue thêm multi-passengers để tránh trùng.
  }

  return getBusinessTripById(tripId);
}

/**
 * 21. XÓA 1 FILE ĐÍNH KÈM CỦA HÀNH CHÍNH
 */
export async function deleteAdminAttachment(
  tripId: string,
  attachmentId: string,
  currentUser: CurrentUser
) {
  assertAdminOrAgentPermission(currentUser, "xóa tệp đính kèm của Hành chính");

  const trip = await prisma.businessTripRequest.findUnique({
    where: { id: tripId },
  });

  if (!trip) {
    throw new AppError("Không tìm thấy chuyến công tác", 404);
  }

  assertNotConfirmed(trip, "xóa tệp đính kèm");

  const existingList: Array<Record<string, any>> = Array.isArray(trip.adminAttachments)
    ? (trip.adminAttachments as Array<Record<string, any>>)
    : [];

  const removedItem = existingList.find((item) => String(item?.id) === String(attachmentId));
  const filtered = existingList.filter((item) => String(item?.id) !== String(attachmentId));

  await prisma.businessTripRequest.update({
    where: { id: tripId },
    data: {
      adminAttachments: filtered as any,
      ...(removedItem
        ? {
            approvalLogs: {
              create: {
                step: trip.totalSteps + 1,
                stepName: "Hành chính xóa tệp đính kèm",
                actorId: currentUser.id,
                actorEmail: currentUser.email,
                actorName: currentUser.name,
                action: "ATTACHMENT_DELETED",
                comment: `Đã xóa tệp đính kèm: ${removedItem.fileName || attachmentId}`,
              },
            },
          }
        : {}),
    },
  });

  // Dọn tệp vật lý trong thư mục uploads nếu là tệp nội bộ /uploads/bt-* và không còn mục nào trong đơn tham chiếu
  const removedUrl = String(removedItem?.fileUrl || removedItem?.ticketFileUrl || "").trim();
  if (removedUrl.startsWith("/uploads/bt-")) {
    const stillUsed = filtered.some(
      (item) => (item?.fileUrl || item?.ticketFileUrl) === removedUrl
    );
    if (!stillUsed) {
      const safeBaseName = path.basename(removedUrl);
      const fullPath = path.join(UPLOAD_DIR, safeBaseName);
      fs.promises.unlink(fullPath).catch(() => {});
    }
  }

  return getBusinessTripById(tripId);
}

/**
 * 22. CẬP NHẬT "PHIẾU ĐĂNG KÝ CÔNG TÁC" (NƯỚC NGOÀI) TỪ TRANG CHI TIẾT
 * Chỉ áp dụng cho đơn đi Nước ngoài.
 * - SET: gắn/đổi đường dẫn file phiếu;
 * - CLEAR: xóa file (đơn vẫn giữ 3 cấp duyệt vì đã có departureRegion/administrativeRegion = ABROAD).
 * Khác với updateBusinessTrip: KHÔNG chặn khi currentStep > 1 — chỉ chặn khi đơn đã kết thúc
 * (CONFIRMED / CANCELLED / REJECTED), để Hành chính/người tạo bổ sung phiếu sau khi qua cấp 1.
 */
export async function updateForeignTripFormUrl(
  id: string,
  input: UpdateForeignTripFormInput,
  currentUser: CurrentUser
) {
  const trip = await prisma.businessTripRequest.findUnique({
    where: { id },
    select: {
      id: true,
      code: true,
      status: true,
      currentStep: true,
      totalSteps: true,
      departureRegion: true,
      administrativeRegion: true,
      foreignTripFormUrl: true,
      requesterId: true,
      createdById: true,
    },
  });

  if (!trip) {
    throw new AppError("Không tìm thấy chuyến công tác", 404);
  }

  const isForeignTrip =
    trip.departureRegion === "ABROAD" ||
    trip.administrativeRegion === "ABROAD" ||
    Boolean(trip.foreignTripFormUrl && trip.foreignTripFormUrl.trim());

  if (!isForeignTrip) {
    throw new AppError(
      "Chỉ chuyến công tác đi Nước ngoài mới có Phiếu Đăng Ký Công Tác",
      400
    );
  }

  if (["CONFIRMED", "CANCELLED", "REJECTED"].includes(trip.status)) {
    throw new AppError(
      "Chuyến công tác đã hoàn tất hoặc đã đóng, không thể thay đổi Phiếu Đăng Ký Công Tác.",
      400
    );
  }

  if (!can(currentUser, "update_foreign_form", asPolicyTrip(trip))) {
    throw new AppError(
      "Chỉ người tạo đơn, Bộ phận Hành chính hoặc Quản trị viên mới được thay đổi Phiếu Đăng Ký Công Tác.",
      403
    );
  }

  const nextUrl = input.action === "CLEAR" ? null : input.url?.trim() || null;
  const previousUrl = trip.foreignTripFormUrl || null;

  if (nextUrl === previousUrl) {
    return getBusinessTripById(id);
  }

  await prisma.businessTripRequest.update({
    where: { id },
    data: {
      foreignTripFormUrl: nextUrl,
      approvalLogs: {
        create: {
          step: trip.currentStep,
          stepName: "Phiếu Đăng Ký Công Tác (Nước ngoài)",
          actorId: currentUser.id,
          actorEmail: currentUser.email,
          actorName: currentUser.name,
          action: input.action === "CLEAR" ? "FOREIGN_FORM_CLEARED" : "FOREIGN_FORM_UPDATED",
          comment:
            input.action === "CLEAR"
              ? `Đã xóa Phiếu Đăng Ký Công Tác${previousUrl ? `: ${previousUrl}` : ""}`
              : `${previousUrl ? "Đã thay" : "Đã tải lên"} Phiếu Đăng Ký Công Tác: ${nextUrl}`,
        },
      },
    },
  });

  return getBusinessTripById(id);
}

/**
 * 23. DANH MỤC TỈNH THÀNH LƯU TRÚ (HP, HN, ĐN, VT, HCM)
 */
export function listStayProvinces() {
  return BT_STAY_PROVINCES;
}

/**
 * 23. API AUTO-FILL THÔNG TIN NHÂN SỰ THEO EMAIL
 * Trả về đầy đủ: Họ tên, Ngày sinh, CCCD, Ngày hết hạn CCCD, Chức danh, Phòng ban, Cấp duyệt (1, 2, 3, HC)
 */
export async function getEmployeeByEmail(rawEmail: string) {
  const email = String(rawEmail || "").trim().toLowerCase();
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new AppError("Vui lòng truyền một địa chỉ email hợp lệ", 400);
  }

  const [assetEmp, user, lastParticipant] = await Promise.all([
    prisma.assetEmployee.findFirst({
      where: { businessEmail: { equals: email, mode: "insensitive" } },
    }),
    prisma.user.findFirst({
      where: { email: { equals: email, mode: "insensitive" } },
      include: {
        department: true,
        manager: { select: { id: true, name: true, email: true } },
      },
    }),
    prisma.businessTripParticipant.findFirst({
      where: { businessEmail: { equals: email, mode: "insensitive" } },
      orderBy: { createdAt: "desc" },
    }),
  ]);

  if (!assetEmp && !user && !lastParticipant) {
    throw new AppError(`Không tìm thấy thông tin nhân sự với email: ${email}`, 404);
  }

  // Tra cứu chuỗi quản lý (Cấp 1: directSupervisorId, Cấp 2: seniorManagerId / orgManagerId) từ bảng AssetEmployee / AssetOrg
  const supervisorCodes = [
    assetEmp?.directSupervisorId,
    assetEmp?.seniorManagerId,
    assetEmp?.orgManagerId,
  ].filter((c): c is string => Boolean(c && c.trim()));

  const [supervisors, assetOrg] = await Promise.all([
    supervisorCodes.length
      ? prisma.assetEmployee.findMany({
          where: { code: { in: supervisorCodes } },
          select: { code: true, name: true, businessEmail: true, jobTitle: true },
        })
      : Promise.resolve([]),
    assetEmp?.orgStructureId
      ? prisma.assetOrg.findUnique({
          where: { id: assetEmp.orgStructureId },
          select: { costCenterCode: true },
        })
      : Promise.resolve(null),
  ]);

  const supMap = new Map(supervisors.map((s) => [s.code, s]));
  const directSup = assetEmp?.directSupervisorId ? supMap.get(assetEmp.directSupervisorId) : undefined;
  const seniorSup = assetEmp?.seniorManagerId
    ? supMap.get(assetEmp.seniorManagerId)
    : assetEmp?.orgManagerId
      ? supMap.get(assetEmp.orgManagerId)
      : undefined;

  const hasWorkday = Boolean(assetEmp || user);

  const wdFullName = assetEmp?.name || user?.name || "";
  const wdDateOfBirth = assetEmp?.dob ? assetEmp.dob.toISOString() : null;
  const wdIdCardNumber = assetEmp?.idNumber || null;
  const wdJobTitle = assetEmp?.jobTitle || null;
  const wdDepartmentName = assetEmp?.department || user?.department?.displayName || null;
  const wdPhoneNumber = assetEmp?.mobilePhone || null;
  const wdEmployeeRank = assetEmp?.employeeLevel || null;
  const wdCostCenterCode = assetOrg?.costCenterCode || null;
  const wdLineManagerEmail = directSup?.businessEmail || user?.manager?.email || null;
  const wdDeptHeadEmail = seniorSup?.businessEmail || null;

  const fullName = wdFullName || lastParticipant?.fullName || "";
  const dateOfBirth =
    wdDateOfBirth ||
    (lastParticipant?.dateOfBirth ? lastParticipant.dateOfBirth.toISOString() : null);
  const idCardNumber =
    wdIdCardNumber || lastParticipant?.idCardNumber || lastParticipant?.passportNumber || null;
  const cccdExpiryDate = lastParticipant?.cccdExpiryDate
    ? lastParticipant.cccdExpiryDate.toISOString()
    : null;
  const passportNumber = lastParticipant?.passportNumber || null;
  const phoneNumber = wdPhoneNumber || lastParticipant?.phoneNumber || null;
  const jobTitle = wdJobTitle || lastParticipant?.jobTitle || null;
  const departmentName = wdDepartmentName || lastParticipant?.departmentName || null;
  const employeeRank = wdEmployeeRank || lastParticipant?.employeeRank || null;
  const costCenterCode = wdCostCenterCode || lastParticipant?.costCenterCode || null;
  const lineManagerEmail = wdLineManagerEmail || lastParticipant?.lineManagerEmail || null;
  const lineManagerName = directSup?.name || user?.manager?.name || null;
  const deptHeadEmail =
    wdDeptHeadEmail ||
    lastParticipant?.deptHeadEmail ||
    (hasWorkday ? lineManagerEmail : null) ||
    null;
  const deptHeadName = seniorSup?.name || null;
  const level3ApproverEmail = getLevel3ApproverEmail();
  const adminOfficerEmail = getAdminThyEmail();

  const supplementedFromHistory = Boolean(
    lastParticipant &&
      ((!wdFullName && Boolean(lastParticipant.fullName)) ||
        (!wdDateOfBirth && Boolean(lastParticipant.dateOfBirth)) ||
        (!wdIdCardNumber && Boolean(lastParticipant.idCardNumber || lastParticipant.passportNumber)) ||
        Boolean(lastParticipant.cccdExpiryDate) ||
        Boolean(lastParticipant.passportNumber) ||
        Boolean(lastParticipant.haveVisa) ||
        (!wdPhoneNumber && Boolean(lastParticipant.phoneNumber)) ||
        (!wdJobTitle && Boolean(lastParticipant.jobTitle)) ||
        (!wdDepartmentName && Boolean(lastParticipant.departmentName)) ||
        (!wdEmployeeRank && Boolean(lastParticipant.employeeRank)) ||
        (!wdCostCenterCode && Boolean(lastParticipant.costCenterCode)) ||
        (!wdLineManagerEmail && Boolean(lastParticipant.lineManagerEmail)) ||
        (!wdDeptHeadEmail && Boolean(lastParticipant.deptHeadEmail)))
  );

  const source: "WORKDAY" | "HISTORY" | "MERGED" = !hasWorkday
    ? "HISTORY"
    : supplementedFromHistory
      ? "MERGED"
      : "WORKDAY";

  return {
    source,
    email,
    businessEmail: assetEmp?.businessEmail || user?.email || lastParticipant?.businessEmail || email,
    userId: user?.id || lastParticipant?.userId || null,
    employeeCode: assetEmp?.code || lastParticipant?.employeeCode || null,
    fullName,
    dateOfBirth,
    cccd: idCardNumber,
    idCardNumber,
    cccdExpiryDate,
    passportNumber,
    haveVisa: Boolean(lastParticipant?.haveVisa),
    phoneNumber,
    jobTitle,
    departmentName,
    departmentId: user?.departmentId || null,
    employeeRank,
    costCenterCode,
    lineManagerEmail,
    lineManagerName,
    deptHeadEmail,
    deptHeadName,
    level3ApproverEmail,
    level3ApproverName: "Giám Đốc QTNNL",
    adminEmail: adminOfficerEmail,
    adminName: "Hành Chính",
    approvalLevels: {
      level1: {
        step: 1,
        role: "Cấp 1 (Manager)",
        name: lineManagerName,
        email: lineManagerEmail,
      },
      level2: {
        step: 2,
        role: "Cấp 2 (BOD)",
        name: deptHeadName,
        email: deptHeadEmail,
      },
      level3: {
        step: 3,
        role: "Cấp 3 (Giám Đốc QTNNL)",
        name: "Giám Đốc QTNNL",
        email: level3ApproverEmail,
      },
      administrative: {
        step: 4,
        role: "Hành Chính",
        name: "Hành Chính",
        email: adminOfficerEmail,
      },
    },
  };
}

