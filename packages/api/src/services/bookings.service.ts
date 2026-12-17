import { Prisma } from "@prisma/client";
import {
  normalizeCcEmails,
  generateBookingEmailTemplate,
  BookingEmailTemplateData,
  sendRejectEmail,
  sendBookingApprovalRequestEmail,
} from "../lib/mailer";
export { normalizeCcEmails };

function extractCcEmails(data: any): string {
  const ccList = normalizeCcEmails(data?.cc);
  const attendeeList = normalizeCcEmails(data?.attendees);
  return [...new Set([...ccList, ...attendeeList])].join(", ");
}

function formatRoomName(room: any): string {
  if (!room || !room.name) return "Phòng họp";
  let name = String(room.name).replace(/\(\s*\)/g, "").trim();
  if (room.floor) {
    const floorStr = String(room.floor).trim();
    if (floorStr && !name.toLowerCase().includes("tầng")) {
      name = `${name} - Tầng ${floorStr}`;
    }
  }
  return name || "Phòng họp";
}

import { prisma } from "../lib/prisma";
import { AppError } from "../lib/app-error";
import { isAdminRole } from "../lib/roles";
import { formatRequestCode } from "../lib/request-code";
import { createGraphEvent, cancelGraphEvent, updateGraphMeeting } from "./graph.service";
import { logger } from "../lib/logger";
import { emailQueue, bookingCompleteQueue, teamsQueue } from "../lib/queue";

const ACTIVE_STATUSES = ["PENDING", "APPROVED", "COMPLETED"] as const;

export function getRoomApproverEmails(): string[] {
  const defaultApprovers = ["it@coteccons.vn"];
  return process.env.ROOM_APPROVER_EMAILS
    ? process.env.ROOM_APPROVER_EMAILS.split(",").map((e) => e.trim().toLowerCase()).filter(Boolean)
    : defaultApprovers;
}

export function isUserRoomApprover(email?: string | null): boolean {
  if (!email) return false;
  const approvers = getRoomApproverEmails();
  return approvers.includes(email.trim().toLowerCase());
}

export function getTeabreakAdminEmails(): string[] {
  const defaultAdmins = ["it@coteccons.vn"];
  return process.env.TEABREAK_ADMIN_EMAILS
    ? process.env.TEABREAK_ADMIN_EMAILS.split(",").map((e) => e.trim().toLowerCase()).filter(Boolean)
    : defaultAdmins;
}

const bookingInclude = {
  room: true,
  createdBy: { select: { id: true, name: true, email: true } },
  department: { select: { id: true, displayName: true, slug: true } },
  bookingRequest: {
    include: {
      requester: { select: { id: true, name: true, email: true } },
    },
  },
} satisfies Prisma.BookingInclude;

function notifyTeabreakRequested(booking: any, roomName: string, start: Date, description?: string | null) {
  if (!booking?.isTeabreakRequested) return;
  const userEmail = booking.createdBy?.email || "người dùng";
  const adminEmails = getTeabreakAdminEmails();
  const desc = (description && description.trim()) || booking.bookingRequest?.detail || booking.purpose || "";
  console.log('📦 DATA TRƯỚC KHI VÀO QUEUE [teabreak_requested]:', { id: booking.id, description: desc });
  emailQueue.add(
    "teabreak_requested",
    {
      bookingId: booking.id,
      roomName: roomName || "Phòng họp",
      userEmail,
      startTime: start.toISOString(),
      endTime: booking.endTime?.toISOString(),
      attendeesNumber: booking.attendeesNumber,
      teabreakBudget: booking.teabreakBudget,
      adminEmails,
      description: desc,
      detail: desc,
    },
    { jobId: `email-teabreak-${booking.id}-${Date.now()}` }
  ).catch((err) => {
    console.error('❌ LỖI GỬI MAIL:', err?.response?.data || err?.message);
    logger.error({ err }, "[bookings.service] teabreak_requested queue error");
  });

  const teabreakRecipients = [...adminEmails, userEmail].filter(Boolean);
  for (const recipient of teabreakRecipients) {
    teamsQueue.add(
      "booking_teabreak_notify",
      {
        bookingId: booking.id,
        roomName: roomName || "Phòng họp",
        recipientEmail: recipient,
        title: booking.title || "Yêu cầu Tea break",
        startTime: start.toISOString(),
        endTime: booking.endTime?.toISOString(),
        requesterName: booking.createdBy?.name || userEmail,
        teabreakBudget: booking.teabreakBudget ? String(booking.teabreakBudget) : undefined,
      },
      { jobId: `teams-teabreak-${booking.id}-${recipient}-${Date.now()}` }
    ).catch((err) => {
      logger.error({ err, recipient }, "[bookings.service] teabreak teams queue error");
    });
  }
}

/** The Postgres exclusion constraint raises SQLSTATE 23P01; Prisma surfaces it
 *  without a modelled error code, so we match on the constraint name / SQLSTATE. */
function isOverlapViolation(err: unknown): boolean {
  if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2010") return true;
  const message = err instanceof Error ? err.message : String(err);
  return /23P01|bookings_no_overlap|exclusion constraint/i.test(message);
}

/** Check if booking time window overlaps with lunch break: 12:00 (720m) - 13:00 (780m) in GMT+7 */
export function isLunchBreakOverlap(startTime: string | Date, endTime: string | Date): boolean {
  const s = new Date(startTime);
  const e = new Date(endTime);
  if (isNaN(s.getTime()) || isNaN(e.getTime())) return false;
  const vnOffsetMs = 7 * 60 * 60 * 1000;
  const sVn = new Date(s.getTime() + vnOffsetMs);
  const eVn = new Date(e.getTime() + vnOffsetMs);
  const sMin = sVn.getUTCHours() * 60 + sVn.getUTCMinutes();
  let eMin = eVn.getUTCHours() * 60 + eVn.getUTCMinutes();
  if (eMin === 0 && eVn.getUTCDate() !== sVn.getUTCDate()) {
    eMin = 24 * 60;
  }
  return sMin < 780 && eMin > 720;
}

export interface AttendeeRecord {
  name: string;
  email: string;
}

/**
 * Helper to retrieve and attach resolved attendee records (name, email)
 * from associated request data and the users table.
 */
export async function attachAttendeesToBookings<T extends { id: string }>(bookings: T[]): Promise<(T & { attendees: AttendeeRecord[], cc: AttendeeRecord[], external: string | null })[]> {
  if (bookings.length === 0) return [];

  const bookingIds = bookings.map((b) => b.id);

  // Retrieve the linked requests matching booking IDs
  const requests = await prisma.bookingRequest.findMany({
    where: { bookingId: { in: bookingIds } },
    select: { bookingId: true, attendees: true, cc: true, external: true },
  });

  const requestMap = new Map<string, typeof requests[0]>();
  for (const r of requests) {
    if (r.bookingId) requestMap.set(r.bookingId, r);
  }

  // Parse emails/objects from request attendees
  const emailsToLookup = new Set<string>();
  const rawAttendeesByBooking = new Map<string, { attendees: Array<{ name?: string; email: string }>; cc: Array<{ name?: string; email: string }>; external: string | null }>();

  for (const booking of bookings) {
    const req = requestMap.get(booking.id);
    const rawList: Array<{ name?: string; email: string }> = [];
    const rawCcList: Array<{ name?: string; email: string }> = [];
    const seenLocal = new Set<string>();

    if (req) {
      const parseItems = (input: any, targetList: Array<{ name?: string; email: string }>) => {
        if (!input) return;
        if (Array.isArray(input)) {
          for (const item of input) {
            if (typeof item === "string") {
              const email = item.trim();
              if (email) {
                const lower = email.toLowerCase();
                if (!seenLocal.has(lower)) {
                  seenLocal.add(lower);
                  targetList.push({ email });
                  emailsToLookup.add(lower);
                }
              }
            } else if (item && typeof item === "object") {
              const email = String(item.email || "").trim();
              const name = item.name ? String(item.name).trim() : undefined;
              if (email) {
                const lower = email.toLowerCase();
                if (!seenLocal.has(lower)) {
                  seenLocal.add(lower);
                  targetList.push({ name, email });
                  emailsToLookup.add(lower);
                }
              }
            }
          }
        } else if (typeof input === "string") {
          const parts = input.split(/[;,]/);
          for (const part of parts) {
            const email = part.trim();
            if (email) {
              const lower = email.toLowerCase();
              if (!seenLocal.has(lower)) {
                seenLocal.add(lower);
                targetList.push({ email });
                emailsToLookup.add(lower);
              }
            }
          }
        }
      };

      parseItems(req.attendees, rawList);
      parseItems(req.cc, rawCcList);
    }

    rawAttendeesByBooking.set(booking.id, { attendees: rawList, cc: rawCcList, external: req?.external || null });
  }

  // Lookup users in DB to resolve names for attendees that only have email
  const userMap = new Map<string, string>();
  if (emailsToLookup.size > 0) {
    const users = await prisma.user.findMany({
      where: { email: { in: Array.from(emailsToLookup), mode: "insensitive" } },
      select: { email: true, name: true },
    });
    for (const u of users) {
      userMap.set(u.email.toLowerCase(), u.name);
    }
  }

  return bookings.map((booking) => {
    const rawLists = rawAttendeesByBooking.get(booking.id) || { attendees: [], cc: [], external: null };

    const resolveList = (list: Array<{ name?: string; email: string }>) => {
      return list.map((att) => {
        const lower = att.email.toLowerCase();
        const resolvedName = att.name || userMap.get(lower) || att.email.split("@")[0] || att.email;
        return {
          name: resolvedName,
          email: att.email,
        };
      });
    };

    const attendees: AttendeeRecord[] = resolveList(rawLists.attendees);
    const cc: AttendeeRecord[] = resolveList(rawLists.cc);

    return {
      ...booking,
      attendees,
      cc,
      external: rawLists.external,
    };
  });
}

/** Fetch a single booking's details including resolved attendee records. */
export async function getBooking(bookingId: string) {
  const booking = await prisma.booking.findUnique({
    where: { id: bookingId },
    include: bookingInclude,
  });
  if (!booking) throw new AppError("Không tìm thấy lượt đặt phòng", 404);

  const [bookingWithAttendees] = await attachAttendeesToBookings([booking]);
  return bookingWithAttendees;
}

/** Bookings that overlap the [from, to) window, active statuses only. */
export async function listBookings(params: { from: Date; to: Date; roomId?: string }) {
  const where: Prisma.BookingWhereInput = {
    status: { in: [...ACTIVE_STATUSES] },
    startTime: { lt: params.to },
    endTime: { gt: params.from },
  };
  if (params.roomId) where.roomId = params.roomId;

  const bookings = await prisma.booking.findMany({
    where,
    orderBy: { startTime: "asc" },
    include: bookingInclude,
  });

  return attachAttendeesToBookings(bookings);
}

export async function searchBookings(opts: {
  userId: string;
  role: string;
  userEmail?: string;
  status?: string;
  search?: string;
  page: string | undefined;
  limit: string | undefined;
}) {
  const page = Math.max(1, parseInt(opts.page || "1", 10) || 1);
  const limit = Math.max(1, Math.min(500, parseInt(opts.limit || "20", 10) || 20));
  const skip = (page - 1) * limit;

  const isApprover = isUserRoomApprover(opts.userEmail);
  const where: Prisma.BookingWhereInput = {};
  if (!isAdminRole(opts.role) && !isApprover) {
    where.createdById = opts.userId;
  }

  if (opts.status && opts.status !== "ALL") {
    const statuses = opts.status.split(",");
    where.status = { in: statuses };
  }

  if (opts.search) {
    const search = opts.search.trim();
    if (search) {
      where.OR = [
        { id: { contains: search, mode: "insensitive" } },
        { title: { contains: search, mode: "insensitive" } },
        { purpose: { contains: search, mode: "insensitive" } },
        { room: { name: { contains: search, mode: "insensitive" } } },
        { createdBy: { name: { contains: search, mode: "insensitive" } } },
      ];
    }
  }

  const [data, total] = await Promise.all([
    prisma.booking.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip,
      take: limit,
      include: bookingInclude,
    }),
    prisma.booking.count({ where }),
  ]);

  const augmentedData = await attachAttendeesToBookings(data);
  return {
    data: augmentedData,
    total,
    page,
    limit,
    totalPages: Math.ceil(total / limit),
  };
}

export async function createBooking(
  userId: string,
  data: {
    roomId: string;
    title: string;
    purpose?: string;
    attendeesNumber?: number;
    startTime: string;
    endTime: string;
    departmentId?: string;
    detail?: string | null;
    cc?: any;
    attendees?: any;
    msTeamsMeeting?: string | null;
    external?: any;
    isTeabreakRequested?: boolean;
    teabreakBudgetPerPerson?: string | number | null;
    externalEmails?: string[];
    confirmLunchMeeting?: boolean;
  },
) {
  const start = new Date(data.startTime);
  const end = new Date(data.endTime);

  if (isLunchBreakOverlap(data.startTime, data.endTime) && !data.confirmLunchMeeting) {
    throw new AppError("Khung giờ đặt phòng trùng với giờ nghỉ trưa (12:00 - 13:00). Vui lòng xác nhận họp xuyên trưa để tiếp tục.", 400);
  }

  const room = await prisma.room.findUnique({
    where: { id: data.roomId },
    select: { id: true, name: true, status: true, isActive: true, capacity: true, requiresApproval: true, roomType: true },
  });
  if (!room || !room.isActive) throw new AppError("Phòng họp không tồn tại", 404);
  if (room.status === "Unavailable") throw new AppError("Phòng họp hiện không khả dụng", 409);
  if (room.capacity > 0 && data.attendeesNumber && data.attendeesNumber > room.capacity) {
    throw new AppError(`Số người tham dự vượt quá sức chứa của phòng (${room.capacity})`, 400);
  }

  const requiresRoomApproval = room.requiresApproval || room.roomType === "VIP";
  const isTeabreakReq = data.isTeabreakRequested ?? false;
  const initialStatus = requiresRoomApproval ? "PENDING" : "APPROVED";

  // Friendly pre-check for the common case. The DB EXCLUDE constraint below is the
  // real, race-condition-safe guarantee against two concurrent overlapping inserts.
  const conflict = await prisma.booking.findFirst({
    where: {
      roomId: data.roomId,
      status: { in: [...ACTIVE_STATUSES] },
      startTime: { lt: end },
      endTime: { gt: start },
    },
    select: { id: true },
  });
  if (conflict) throw new AppError("Khung giờ này đã có người đặt, vui lòng chọn thời gian khác", 409);

  try {
    let content = (data.detail && data.detail.trim()) || (data.purpose && data.purpose.trim()) || "";
    if (isLunchBreakOverlap(data.startTime, data.endTime) && !content.includes("xuyên trưa")) {
      const lunchNote = "[Cuộc họp diễn ra xuyên trưa (12:00 - 13:00)]";
      content = content ? `${content}\n${lunchNote}` : lunchNote;
    }

    const result = await prisma.$transaction(async (tx) => {
      const booking = await tx.booking.create({
        data: {
          roomId: data.roomId,
          title: data.title,
          purpose: content || null,
          attendeesNumber: data.attendeesNumber,
          startTime: start,
          endTime: end,
          createdById: userId,
          departmentId: data.departmentId,
          status: initialStatus,
          isTeabreakRequested: isTeabreakReq,
          teabreakBudget: data.teabreakBudgetPerPerson ? String(data.teabreakBudgetPerPerson) : null,
        },
        include: bookingInclude,
      });

      await tx.bookingRequest.create({
        data: {
          title: data.title,
          status: initialStatus,
          requesterId: userId,
          departmentId: data.departmentId || null,
          startDate: start,
          endDate: end,
          attendeesNumber: data.attendeesNumber || null,
          roomId: data.roomId,
          bookingId: booking.id,
          detail: content || null,
          cc: data.cc || null,
          attendees: data.attendees || null,
          msTeamsMeeting: data.msTeamsMeeting || null,
          external: data.externalEmails && data.externalEmails.length > 0 ? data.externalEmails.join(";") : (data.external || null),
          teabreakBudget: data.teabreakBudgetPerPerson ? String(data.teabreakBudgetPerPerson) : null,
        },
      });

      const finalRoomName = formatRoomName(booking.room || room);
      const meetingDescription = content || "";
      const creatorUser = await prisma.user.findUnique({ where: { id: userId }, select: { name: true, email: true } });

      if (initialStatus === "APPROVED") {
        emailQueue.add("booking_created", {
          to: creatorUser?.email,
          bookingId: booking.id,
          title: booking.title,
          roomName: finalRoomName,
          startTime: start.toISOString(),
          endTime: end.toISOString(),
          userId: userId,
          description: meetingDescription,
          detail: meetingDescription,
          cc: data.cc,
          ccEmails: normalizeCcEmails(data.cc).join(", "),
          attendees: Array.isArray(data.attendees)
            ? data.attendees.map((a: any) => (typeof a === "string" ? a : a?.email || a?.userPrincipalName)).filter(Boolean)
            : [],
          externalEmails: data.externalEmails || [],
        }, { jobId: `email-booking-created-${booking.id}` }).catch(console.error);

        if (creatorUser?.email) {
          teamsQueue.add(
            "booking_created",
            {
              bookingId: booking.id,
              title: booking.title,
              roomName: finalRoomName,
              startTime: start.toISOString(),
              endTime: end.toISOString(),
              recipientEmail: creatorUser.email,
              userEmail: creatorUser.email,
              organizerName: creatorUser.name || "Người dùng",
              teamsMeetingUrl: booking.teamsMeetingUrl,
            },
            { jobId: `teams-booking-created-${booking.id}` }
          ).catch((err) => {
            logger.error({ err, bookingId: booking.id }, "[createBooking] Failed to enqueue Teams booking_created");
          });
        }
      } else {
        // Phòng cần duyệt (PENDING): Tuyệt đối KHÔNG gửi mail cho người đặt lúc này (chỉ gửi mail chờ duyệt cho admin)
        const approverEmails = process.env.ROOM_APPROVER_EMAILS
          ? process.env.ROOM_APPROVER_EMAILS.split(",").map((e: string) => e.trim().toLowerCase()).filter(Boolean)
          : ["it@coteccons.vn"];
        for (const approverEmail of approverEmails) {
          sendBookingApprovalRequestEmail({
            to: approverEmail,
            data: {
              title: booking.title,
              roomName: finalRoomName,
              description: meetingDescription,
              startTime: start,
              endTime: end,
              organizerName: creatorUser?.name || "Người dùng",
              organizerEmail: creatorUser?.email || "",
              bookingId: booking.id,
            },
          }).catch((err) => logger.error({ err, bookingId: booking.id }, "[createSyncedBooking] Lỗi gửi email chờ duyệt"));
        }

        emailQueue.add("booking_approval_request", {
          bookingId: booking.id,
          title: booking.title,
          roomName: finalRoomName,
          startTime: start.toISOString(),
          endTime: end.toISOString(),
          userId: userId,
          description: meetingDescription,
          detail: meetingDescription,
        }, { jobId: `email-booking-approver-${booking.id}` }).catch(console.error);

        for (const approverEmail of approverEmails) {
          teamsQueue.add(
            "booking_approval_request",
            {
              bookingId: booking.id,
              title: booking.title,
              roomName: finalRoomName,
              startTime: start.toISOString(),
              endTime: end.toISOString(),
              recipientEmail: approverEmail,
              requesterName: creatorUser?.name || "Người dùng",
              description: meetingDescription,
            },
            { jobId: `teams-booking-appreq-${booking.id}-${approverEmail}` }
          ).catch((err) => {
            logger.error({ err, bookingId: booking.id }, "[createBooking] Failed to enqueue Teams booking_approval_request");
          });
        }
      }

      // Teabreak: thông báo (không nằm trong workflow duyệt)
      if (isTeabreakReq) {
        emailQueue.add("booking_teabreak_notify", {
          bookingId: booking.id,
          title: booking.title,
          roomName: finalRoomName,
          startTime: start.toISOString(),
          endTime: end.toISOString(),
          userId: userId,
          description: meetingDescription,
          detail: meetingDescription,
          teabreakBudget: data.teabreakBudgetPerPerson ? String(data.teabreakBudgetPerPerson) : null,
        }, { jobId: `email-booking-teabreak-notify-${booking.id}` }).catch(console.error);

        const teabreakApprovers = getRoomApproverEmails();
        for (const teabreakEmail of teabreakApprovers) {
          teamsQueue.add(
            "booking_teabreak_notify",
            {
              bookingId: booking.id,
              title: booking.title,
              roomName: finalRoomName,
              startTime: start.toISOString(),
              endTime: end.toISOString(),
              recipientEmail: teabreakEmail,
              requesterName: creatorUser?.name || "Người dùng",
              teabreakBudget: data.teabreakBudgetPerPerson ? String(data.teabreakBudgetPerPerson) : null,
            },
            { jobId: `teams-booking-teabreak-${booking.id}-${teabreakEmail}` }
          ).catch((err) => {
            logger.error({ err, bookingId: booking.id }, "[createBooking] Failed to enqueue Teams booking_teabreak_notify");
          });
        }
      }

      return booking;
    });

    // Enrich response with resolved attendee lists (queried outside the transaction
    // so the committed BookingRequest row is visible).
    const [bookingWithAttendees] = await attachAttendeesToBookings([result]);
    return bookingWithAttendees;
  } catch (err) {
    if (isOverlapViolation(err)) {
      throw new AppError("Khung giờ này đã có người đặt, vui lòng chọn thời gian khác", 409);
    }
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2003") {
      throw new AppError("Dữ liệu liên kết không hợp lệ (Tài khoản của bạn hoặc phòng ban không còn tồn tại). Vui lòng đăng xuất và đăng nhập lại hoặc làm mới trang.", 400);
    }
    throw err;
  }
}

export async function updateBooking(
  bookingId: string,
  userId: string,
  data: {
    roomId: string;
    title: string;
    purpose?: string;
    attendeesNumber?: number;
    startTime: string;
    endTime: string;
    departmentId?: string;
    detail?: string | null;
    cc?: any;
    attendees?: any;
    msTeamsMeeting?: string | null;
    external?: any;
    isTeabreakRequested?: boolean;
    externalEmails?: string[];
    confirmLunchMeeting?: boolean;
  },
) {
  const start = new Date(data.startTime);
  const end = new Date(data.endTime);

  if (isLunchBreakOverlap(data.startTime, data.endTime) && !data.confirmLunchMeeting) {
    throw new AppError("Khung giờ đặt phòng trùng với giờ nghỉ trưa (12:00 - 13:00). Vui lòng xác nhận họp xuyên trưa để tiếp tục.", 400);
  }

  if (start.getTime() <= Date.now() - 60_000) {
    throw new AppError("Không thể dời lịch họp về thời gian trong quá khứ", 400);
  }

  const booking = await prisma.booking.findUnique({
    where: { id: bookingId },
    select: { id: true, createdById: true, status: true, graphEventId: true },
  });
  if (!booking) throw new AppError("Không tìm thấy yêu cầu", 404);
  if (booking.createdById !== userId) throw new AppError("Bạn không có quyền sửa yêu cầu này", 403);
  if (booking.status !== "APPROVED" && booking.status !== "PENDING") {
    throw new AppError("Chỉ có thể sửa yêu cầu đang chờ duyệt hoặc đã được duyệt", 400);
  }

  const room = await prisma.room.findUnique({
    where: { id: data.roomId },
    select: { id: true, name: true, status: true, isActive: true, capacity: true, requiresApproval: true, roomType: true },
  });
  if (!room || !room.isActive) throw new AppError("Phòng họp không tồn tại", 404);
  if (room.status === "Unavailable") throw new AppError("Phòng họp hiện không khả dụng", 409);
  if (room.capacity > 0 && data.attendeesNumber && data.attendeesNumber > room.capacity) {
    throw new AppError(`Số người tham dự vượt quá sức chứa của phòng (${room.capacity})`, 400);
  }

  const conflict = await prisma.booking.findFirst({
    where: {
      id: { not: bookingId },
      roomId: data.roomId,
      status: { in: [...ACTIVE_STATUSES] },
      startTime: { lt: end },
      endTime: { gt: start },
    },
    select: { id: true },
  });
  if (conflict) throw new AppError("Khung giờ này đã có người đặt, vui lòng chọn thời gian khác", 409);

  // Chống bypass duyệt phòng: Nếu phòng mới yêu cầu duyệt hoặc là VIP, reset status về PENDING
  const requiresRoomApproval = room.requiresApproval || room.roomType === "VIP";
  const newStatus = requiresRoomApproval ? "PENDING" : "APPROVED";

  try {
    let content = (data.detail && data.detail.trim()) || (data.purpose && data.purpose.trim()) || "";
    if (isLunchBreakOverlap(data.startTime, data.endTime) && !content.includes("xuyên trưa")) {
      const lunchNote = "[Cuộc họp diễn ra xuyên trưa (12:00 - 13:00)]";
      content = content ? `${content}\n${lunchNote}` : lunchNote;
    }

    const result = await prisma.$transaction(async (tx) => {
      const updatedBooking = await tx.booking.update({
        where: { id: bookingId },
        data: {
          roomId: data.roomId,
          title: data.title,
          purpose: content || undefined,
          attendeesNumber: data.attendeesNumber,
          startTime: start,
          endTime: end,
          departmentId: data.departmentId,
          status: newStatus,
          ...(data.isTeabreakRequested !== undefined ? { isTeabreakRequested: data.isTeabreakRequested } : {}),
          ...((data as any).teabreakBudgetPerPerson !== undefined ? { teabreakBudget: (data as any).teabreakBudgetPerPerson ? String((data as any).teabreakBudgetPerPerson) : null } : {}),
        },
        include: bookingInclude,
      });

      await tx.bookingRequest.upsert({
        where: { bookingId: bookingId },
        update: {
          title: data.title,
          status: newStatus,
          departmentId: data.departmentId || null,
          startDate: start,
          endDate: end,
          attendeesNumber: data.attendeesNumber || null,
          roomId: data.roomId,
          detail: content || null,
          cc: data.cc || null,
          attendees: data.attendees || null,
          msTeamsMeeting: data.msTeamsMeeting || null,
          external: data.externalEmails && data.externalEmails.length > 0 ? data.externalEmails.join(";") : (data.external || null),
          ...((data as any).teabreakBudgetPerPerson !== undefined ? { teabreakBudget: (data as any).teabreakBudgetPerPerson ? String((data as any).teabreakBudgetPerPerson) : null } : {}),
        },
        create: {
          title: data.title,
          requesterId: userId,
          status: newStatus,
          departmentId: data.departmentId || null,
          startDate: start,
          endDate: end,
          attendeesNumber: data.attendeesNumber || null,
          roomId: data.roomId,
          bookingId: bookingId,
          detail: content || null,
          cc: data.cc || null,
          attendees: data.attendees || null,
          msTeamsMeeting: data.msTeamsMeeting || null,
          external: data.externalEmails && data.externalEmails.length > 0 ? data.externalEmails.join(";") : (data.external || null),
          ...((data as any).teabreakBudgetPerPerson !== undefined ? { teabreakBudget: (data as any).teabreakBudgetPerPerson ? String((data as any).teabreakBudgetPerPerson) : null } : {}),
        },
      });

      const finalRoomName = formatRoomName(updatedBooking.room || room);
      const meetingDescription = content || "";

      if (newStatus === "APPROVED") {
        emailQueue.add("booking_created", {
          bookingId: bookingId,
          title: updatedBooking.title,
          roomName: finalRoomName,
          startTime: start.toISOString(),
          endTime: end.toISOString(),
          userId: userId,
          description: meetingDescription,
          detail: meetingDescription,
          cc: data.cc,
          ccEmails: normalizeCcEmails(data.cc).join(", "),
          isUpdate: true,
          attendees: Array.isArray(data.attendees)
            ? data.attendees.map((a: any) => (typeof a === "string" ? a : a?.email || a?.userPrincipalName)).filter(Boolean)
            : [],
          externalEmails: data.externalEmails || [],
        }, { jobId: `email-booking-updated-${bookingId}-${Date.now()}` }).catch((err) => {
          logger.error({ err }, "[updateBooking] email queue error");
        });

        const creatorEmail = updatedBooking.createdBy?.email;
        if (creatorEmail) {
          teamsQueue.add(
            "booking_created",
            {
              bookingId: bookingId,
              title: updatedBooking.title,
              roomName: finalRoomName,
              startTime: start.toISOString(),
              endTime: end.toISOString(),
              recipientEmail: creatorEmail,
              userEmail: creatorEmail,
              organizerName: updatedBooking.createdBy?.name || "Người dùng",
              isUpdate: true,
              teamsMeetingUrl: updatedBooking.teamsMeetingUrl,
            },
            { jobId: `teams-booking-updated-${bookingId}-${Date.now()}` }
          ).catch((err) => {
            logger.error({ err, bookingId }, "[updateBooking] teams queue error");
          });
        }

        const completeDelay = Math.max(0, new Date(end).getTime() - Date.now());
        bookingCompleteQueue.add(
          "auto_complete_booking",
          { bookingId: bookingId },
          { delay: completeDelay, jobId: `complete-booking-${bookingId}` }
        ).catch((err) => {
          logger.error({ err }, "[createBooking] booking complete queue error");
        });
      } else {
        emailQueue.add("booking_waiting_approval", {
          bookingId: bookingId,
          title: updatedBooking.title,
          roomName: finalRoomName,
          startTime: start.toISOString(),
          endTime: end.toISOString(),
          userId: userId,
        }, { jobId: `email-booking-waiting-${bookingId}-${Date.now()}` }).catch(console.error);

        emailQueue.add("booking_approval_request", {
          bookingId: bookingId,
          title: updatedBooking.title,
          roomName: finalRoomName,
          startTime: start.toISOString(),
          endTime: end.toISOString(),
          userId: userId,
          description: meetingDescription,
          detail: meetingDescription,
        }, { jobId: `email-booking-approver-${bookingId}-${Date.now()}` }).catch(console.error);

        const approverEmails = process.env.ROOM_APPROVER_EMAILS
          ? process.env.ROOM_APPROVER_EMAILS.split(",").map((e: string) => e.trim().toLowerCase()).filter(Boolean)
          : ["it@coteccons.vn"];
        for (const approverEmail of approverEmails) {
          teamsQueue.add(
            "booking_approval_request",
            {
              bookingId: bookingId,
              title: updatedBooking.title,
              roomName: finalRoomName,
              startTime: start.toISOString(),
              endTime: end.toISOString(),
              recipientEmail: approverEmail,
              requesterName: updatedBooking.createdBy?.name || "Người dùng",
              description: meetingDescription,
            },
            { jobId: `teams-booking-approver-${bookingId}-${approverEmail}-${Date.now()}` }
          ).catch((err) => {
            logger.error({ err, bookingId }, "[updateBooking] teams queue approval request error");
          });
        }
      }

      notifyTeabreakRequested(updatedBooking, finalRoomName, start, meetingDescription);

      return updatedBooking;
    });

    // Enrich response with resolved attendee lists.
    const [bookingWithAttendees] = await attachAttendeesToBookings([result]);
    return bookingWithAttendees;
  } catch (err) {
    if (isOverlapViolation(err)) {
      throw new AppError("Khung giờ này đã có người đặt, vui lòng chọn thời gian khác", 409);
    }
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2003") {
      throw new AppError("Dữ liệu liên kết không hợp lệ (Tài khoản của bạn hoặc phòng ban không còn tồn tại). Vui lòng đăng xuất và đăng nhập lại hoặc làm mới trang.", 400);
    }
    throw err;
  }
}


/**
 * POST /api/bookings/sync — create a Teams-enabled Microsoft Graph calendar
 * event (room mailbox invited as a `resource` attendee) and mirror it into
 * our own `bookings` table so it shows up on the same timeline/calendar as
 * internally-created bookings.
 *
 * The Graph call happens BEFORE the DB write (an external side effect can't
 * be rolled back by a Postgres transaction). If the DB insert then fails —
 * e.g. a race lost to the no-overlap constraint — the Graph event has
 * already been created; we log its id so it can be cleaned up manually,
 * since this pass doesn't implement a compensating DELETE /me/events/{id}.
 */
export async function createSyncedBooking(
  userId: string,
  accessToken: string,
  data: {
    subject: string;
    startTime: string;
    endTime: string;
    roomId: string;
    attendees: string[];
    detail?: string | null;
    cc?: any;
    msTeamsMeeting?: string | null;
    external?: any;
    isTeabreakRequested?: boolean;
    externalEmails?: string[];
    attendeesNumber?: number | null;
    requiresTeabreak?: boolean;
    confirmLunchMeeting?: boolean;
  },
) {
  const start = new Date(data.startTime);
  const end = new Date(data.endTime);

  if (isLunchBreakOverlap(data.startTime, data.endTime) && !data.confirmLunchMeeting) {
    throw new AppError("Khung giờ đặt phòng trùng với giờ nghỉ trưa (12:00 - 13:00). Vui lòng xác nhận họp xuyên trưa để tiếp tục.", 400);
  }

  const room = await prisma.room.findUnique({
    where: { id: data.roomId },
    select: { id: true, name: true, status: true, isActive: true, email: true, roomType: true, requiresApproval: true, capacity: true },
  });
  if (!room || !room.isActive) throw new AppError("Không tìm thấy phòng họp", 404);
  if (room.status === "Unavailable") throw new AppError("Phòng họp hiện không khả dụng", 409);

  const attendeeCount = data.attendeesNumber ?? (Array.isArray(data.attendees) ? data.attendees.length : 0);
  if (room.capacity > 0 && attendeeCount > room.capacity) {
    throw new AppError(`Số người tham dự (${attendeeCount}) vượt quá sức chứa của phòng (${room.capacity})`, 400);
  }

  const requiresRoomApproval = room.requiresApproval || room.roomType === "VIP";
  const isTeabreakReq = (data.isTeabreakRequested ?? data.requiresTeabreak) ?? false;
  const initialStatus = requiresRoomApproval ? "PENDING" : "APPROVED";

  const conflict = await prisma.booking.findFirst({
    where: {
      roomId: room.id,
      status: { in: [...ACTIVE_STATUSES] },
      startTime: { lt: end },
      endTime: { gt: start },
    },
    select: { id: true },
  });
  if (conflict) throw new AppError("Khung giờ này đã có người đặt, vui lòng chọn thời gian khác", 409);

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { name: true, email: true },
  });

  let content = (data.detail && data.detail.trim()) || ((data as any).purpose && (data as any).purpose.trim()) || "";
  if (isLunchBreakOverlap(data.startTime, data.endTime) && !content.includes("xuyên trưa")) {
    const lunchNote = "[Cuộc họp diễn ra xuyên trưa (12:00 - 13:00)]";
    content = content ? `${content}\n${lunchNote}` : lunchNote;
  }

  let graphEvent: any = { eventId: null, teamsMeetingUrl: null, webLink: null };
  const shouldCreateOnlineMeeting = data.msTeamsMeeting !== "false" && (data.msTeamsMeeting as any) !== false;
  if (initialStatus === "APPROVED") {
    graphEvent = await createGraphEvent({
      subject: data.subject,
      startTime: data.startTime,
      endTime: data.endTime,
      roomEmail: room.email || "",
      roomName: room.name,
      organizerName: user?.name || undefined,
      organizerEmail: user?.email || undefined,
      description: content,
      attendees: data.attendees || [],
      externalEmails: data.externalEmails || [],
      cc: extractCcEmails(data).split(",").filter(Boolean),
      isOnlineMeeting: shouldCreateOnlineMeeting,
    });
  }

  const rawBudget = (data as any).teabreakBudgetPerPerson || (data as any).teabreakBudget;
  const teabreakBudgetVal = rawBudget ? String(rawBudget) : null;

  try {
    const result = await prisma.$transaction(async (tx) => {
      const booking = await tx.booking.create({
        data: {
          roomId: room.id,
          title: data.subject,
          purpose: content || null,
          attendeesNumber: (data.attendeesNumber ?? data.attendees.length) || null,
          startTime: start,
          endTime: end,
          createdById: userId,
          status: initialStatus,
          graphEventId: graphEvent.eventId,
          teamsMeetingUrl: graphEvent.teamsMeetingUrl,
          isTeabreakRequested: isTeabreakReq,
          teabreakBudget: teabreakBudgetVal,
        },
        include: bookingInclude,
      });

      await tx.bookingRequest.create({
        data: {
          title: data.subject,
          status: initialStatus,
          requesterId: userId,
          departmentId: null,
          startDate: start,
          endDate: end,
          attendeesNumber: (data.attendeesNumber ?? data.attendees.length) || null,
          roomId: room.id,
          bookingId: booking.id,
          detail: content || null,
          cc: data.cc || null,
          attendees: data.attendees || null,
          msTeamsMeeting: graphEvent.teamsMeetingUrl || data.msTeamsMeeting || "auto",
          external: data.externalEmails && data.externalEmails.length > 0 ? data.externalEmails.join(";") : (data.external || null),
          teabreakBudget: teabreakBudgetVal,
        },
      });
      if (isTeabreakReq) {
        await tx.bookingRequest.update({
          where: { bookingId: booking.id },
          data: { detail: content ? `${content}\n\n[YÊU CẦU ĐẶC BIỆT]: Có sử dụng Tea Break.` : `[YÊU CẦU ĐẶC BIỆT]: Có sử dụng Tea Break.` },
        });
      }

      const finalRoomName = formatRoomName(booking.room || room);
      const meetingDescription = content || "";

      if (initialStatus === "APPROVED") {
        emailQueue.add("booking_created", {
          to: user?.email,
          bookingId: booking.id,
          title: booking.title,
          roomName: finalRoomName,
          startTime: start.toISOString(),
          endTime: end.toISOString(),
          userId: userId,
          description: meetingDescription,
          detail: meetingDescription,
          cc: data.cc,
          ccEmails: normalizeCcEmails(data.cc).join(", "),
          teamsMeetingUrl: graphEvent.teamsMeetingUrl,
          attendees: data.attendees || [],
          externalEmails: data.externalEmails || [],
        }, { jobId: `email-booking-created-${booking.id}` }).catch(console.error);

        if (user?.email) {
          teamsQueue.add(
            "booking_created",
            {
              bookingId: booking.id,
              title: booking.title,
              roomName: finalRoomName,
              startTime: start.toISOString(),
              endTime: end.toISOString(),
              recipientEmail: user.email,
              userEmail: user.email,
              organizerName: user.name || "Người dùng",
              teamsMeetingUrl: graphEvent.teamsMeetingUrl,
            },
            { jobId: `teams-booking-created-${booking.id}` }
          ).catch((err) => {
            logger.error({ err, bookingId: booking.id }, "[createSyncedBooking] Failed to enqueue Teams booking_created");
          });
        }

        const completeDelay = Math.max(0, new Date(end).getTime() - Date.now());
        bookingCompleteQueue.add(
          "auto_complete_booking",
          { bookingId: booking.id },
          { delay: completeDelay, jobId: `complete-booking-${booking.id}` }
        ).catch((err) => {
          logger.error({ err }, "[createSyncedBooking] booking complete queue error");
        });
      } else {
        // Phòng cần duyệt (PENDING): Tuyệt đối KHÔNG gửi mail cho người đặt lúc này (chỉ gửi mail chờ duyệt cho admin)
        emailQueue.add("booking_approval_request", {
          bookingId: booking.id,
          title: booking.title,
          roomName: finalRoomName,
          startTime: start.toISOString(),
          endTime: end.toISOString(),
          userId: userId,
          description: meetingDescription,
          detail: meetingDescription,
        }, { jobId: `email-booking-approver-${booking.id}` }).catch(console.error);

        const approverEmails = process.env.ROOM_APPROVER_EMAILS
          ? process.env.ROOM_APPROVER_EMAILS.split(",").map((e: string) => e.trim().toLowerCase()).filter(Boolean)
          : ["it@coteccons.vn"];
        for (const approverEmail of approverEmails) {
          teamsQueue.add(
            "booking_approval_request",
            {
              bookingId: booking.id,
              title: booking.title,
              roomName: finalRoomName,
              startTime: start.toISOString(),
              endTime: end.toISOString(),
              recipientEmail: approverEmail,
              requesterName: user?.name || "Người dùng",
              description: meetingDescription,
            },
            { jobId: `teams-booking-appreq-${booking.id}-${approverEmail}` }
          ).catch((err) => {
            logger.error({ err, bookingId: booking.id }, "[createSyncedBooking] Failed to enqueue Teams booking_approval_request");
          });
        }
      }

      // Teabreak: thông báo (không nằm trong workflow duyệt)
      if (isTeabreakReq) {
        emailQueue.add("booking_teabreak_notify", {
          bookingId: booking.id,
          title: booking.title,
          roomName: finalRoomName,
          startTime: start.toISOString(),
          endTime: end.toISOString(),
          userId: userId,
          description: meetingDescription,
          detail: meetingDescription,
          teabreakBudget: teabreakBudgetVal,
        }, { jobId: `email-booking-teabreak-notify-${booking.id}` }).catch(console.error);

        const teabreakApprovers = getRoomApproverEmails();
        for (const teabreakEmail of teabreakApprovers) {
          teamsQueue.add(
            "booking_teabreak_notify",
            {
              bookingId: booking.id,
              title: booking.title,
              roomName: finalRoomName,
              startTime: start.toISOString(),
              endTime: end.toISOString(),
              recipientEmail: teabreakEmail,
              requesterName: user?.name || "Người dùng",
              teabreakBudget: teabreakBudgetVal,
            },
            { jobId: `teams-booking-teabreak-${booking.id}-${teabreakEmail}` }
          ).catch((err) => {
            logger.error({ err, bookingId: booking.id }, "[createSyncedBooking] Failed to enqueue Teams booking_teabreak_notify");
          });
        }
      }


      return booking;
    });

    // Enrich response with resolved attendee lists.
    const [bookingWithAttendees] = await attachAttendeesToBookings([result]);
    return bookingWithAttendees;
  } catch (err) {
    logger.error(
      { err, graphEventId: graphEvent.eventId, roomId: room.id },
      "[bookings.service] Graph event created but local booking insert failed — rolling back Graph event",
    );
    // Compensating action: gỡ bỏ sự kiện trên Graph nếu insert DB thất bại
    try {
      await cancelGraphEvent(graphEvent.eventId, "Hủy sự kiện do đặt phòng không thành công");
    } catch (cancelErr) {
      logger.error({ cancelErr, graphEventId: graphEvent.eventId }, "[bookings.service] Failed to rollback Graph event");
    }
    if (isOverlapViolation(err)) {
      throw new AppError("Khung giờ này đã có người đặt, vui lòng chọn thời gian khác", 409);
    }
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2003") {
      throw new AppError("Dữ liệu liên kết không hợp lệ (Tài khoản của bạn hoặc phòng ban không còn tồn tại). Vui lòng đăng xuất và đăng nhập lại hoặc làm mới trang.", 400);
    }
    throw err;
  }
}

export async function updateSyncedBooking(
  bookingId: string,
  userId: string,
  accessToken: string,
  data: {
    subject: string;
    startTime: string;
    endTime: string;
    roomId: string;
    attendees: string[];
    detail?: string | null;
    cc?: any;
    msTeamsMeeting?: string | null;
    external?: any;
    isTeabreakRequested?: boolean;
    externalEmails?: string[];
    attendeesNumber?: number | null;
    confirmLunchMeeting?: boolean;
  },
) {
  const start = new Date(data.startTime);
  const end = new Date(data.endTime);

  if (isLunchBreakOverlap(data.startTime, data.endTime) && !data.confirmLunchMeeting) {
    throw new AppError("Khung giờ đặt phòng trùng với giờ nghỉ trưa (12:00 - 13:00). Vui lòng xác nhận họp xuyên trưa để tiếp tục.", 400);
  }

  if (start.getTime() <= Date.now() - 60_000) {
    throw new AppError("Không thể dời lịch họp về thời gian trong quá khứ", 400);
  }

  const room = await prisma.room.findUnique({
    where: { id: data.roomId },
    select: { id: true, name: true, status: true, isActive: true, email: true, capacity: true, roomType: true, requiresApproval: true },
  });
  if (!room || !room.isActive) throw new AppError("Không tìm thấy phòng họp", 404);
  if (room.status === "Unavailable") throw new AppError("Phòng họp hiện không khả dụng", 409);

  const attendeeCount = data.attendeesNumber ?? (Array.isArray(data.attendees) ? data.attendees.length : 0);
  if (room.capacity > 0 && attendeeCount > room.capacity) {
    throw new AppError(`Số người tham dự (${attendeeCount}) vượt quá sức chứa của phòng (${room.capacity})`, 400);
  }

  const booking = await prisma.booking.findUnique({
    where: { id: bookingId },
    select: {
      id: true,
      createdById: true,
      status: true,
      graphEventId: true,
      teamsMeetingUrl: true,
      createdBy: { select: { name: true, email: true } },
    },
  });
  if (!booking) throw new AppError("Không tìm thấy yêu cầu", 404);
  if (booking.createdById !== userId) throw new AppError("Bạn không có quyền sửa yêu cầu này", 403);
  if (booking.status !== "APPROVED" && booking.status !== "PENDING") {
    throw new AppError("Chỉ có thể sửa yêu cầu đang chờ duyệt hoặc đã được duyệt", 400);
  }
  const conflict = await prisma.booking.findFirst({
    where: {
      id: { not: bookingId },
      roomId: room.id,
      status: { in: [...ACTIVE_STATUSES] },
      startTime: { lt: end },
      endTime: { gt: start },
    },
    select: { id: true },
  });
  if (conflict) throw new AppError("Khung giờ này đã có người đặt, vui lòng chọn thời gian khác", 409);

  // Chống bypass duyệt phòng: Nếu phòng mới yêu cầu duyệt hoặc là VIP, reset status về PENDING
  const requiresRoomApproval = room.requiresApproval || room.roomType === "VIP";
  const newStatus = requiresRoomApproval ? "PENDING" : "APPROVED";

  let graphEventId = booking.graphEventId;
  let teamsMeetingUrl = null;

  let content = (data.detail && data.detail.trim()) || ((data as any).purpose && (data as any).purpose.trim()) || "";
  if (isLunchBreakOverlap(data.startTime, data.endTime) && !content.includes("xuyên trưa")) {
    const lunchNote = "[Cuộc họp diễn ra xuyên trưa (12:00 - 13:00)]";
    content = content ? `${content}\n${lunchNote}` : lunchNote;
  }

  const shouldCreateOnlineMeeting = data.msTeamsMeeting !== "false" && (data.msTeamsMeeting as any) !== false;
  if (graphEventId) {
    await updateGraphMeeting(graphEventId, {
      subject: data.subject,
      startTime: data.startTime,
      endTime: data.endTime,
      roomEmail: room.email || "",
      roomName: room.name,
      organizerName: booking.createdBy?.name || undefined,
      organizerEmail: booking.createdBy?.email || undefined,
      description: content,
      attendees: data.attendees || [],
      externalEmails: data.externalEmails || [],
      cc: extractCcEmails(data).split(",").filter(Boolean),
      isOnlineMeeting: shouldCreateOnlineMeeting,
      teamsMeetingUrl: booking.teamsMeetingUrl,
    });
  } else {
    const graphEvent = await createGraphEvent({
      subject: data.subject,
      startTime: data.startTime,
      endTime: data.endTime,
      roomEmail: room.email || "",
      roomName: room.name,
      organizerName: booking.createdBy?.name || undefined,
      organizerEmail: booking.createdBy?.email || undefined,
      description: content,
      attendees: data.attendees || [],
      externalEmails: data.externalEmails || [],
      cc: extractCcEmails(data).split(",").filter(Boolean),
      isOnlineMeeting: shouldCreateOnlineMeeting,
    });
    graphEventId = graphEvent.eventId;
    teamsMeetingUrl = graphEvent.teamsMeetingUrl;
  }

  const rawBudget = (data as any).teabreakBudgetPerPerson || (data as any).teabreakBudget;
  const teabreakBudgetVal = rawBudget ? String(rawBudget) : null;

  try {
    const result = await prisma.$transaction(async (tx) => {
      const updatedBooking = await tx.booking.update({
        where: { id: bookingId },
        data: {
          roomId: room.id,
          title: data.subject,
          purpose: content || undefined,
          attendeesNumber: (data.attendeesNumber ?? data.attendees.length) || null,
          startTime: start,
          endTime: end,
          departmentId: null,
          status: newStatus,
          ...(data.isTeabreakRequested !== undefined ? { isTeabreakRequested: data.isTeabreakRequested } : {}),
          ...(teabreakBudgetVal !== null ? { teabreakBudget: teabreakBudgetVal } : {}),
          ...(graphEventId !== booking.graphEventId && {
            graphEventId,
            teamsMeetingUrl,
          }),
        },
        include: bookingInclude,
      });

      await tx.bookingRequest.upsert({
        where: { bookingId: bookingId },
        update: {
          title: data.subject,
          departmentId: null,
          status: newStatus,
          startDate: start,
          endDate: end,
          attendeesNumber: (data.attendeesNumber ?? data.attendees.length) || null,
          roomId: room.id,
          detail: content || null,
          cc: data.cc || null,
          attendees: data.attendees || null,
          ...(graphEventId !== booking.graphEventId && {
            msTeamsMeeting: teamsMeetingUrl || data.msTeamsMeeting,
          }),
          external: data.externalEmails && data.externalEmails.length > 0 ? data.externalEmails.join(";") : (data.external || null),
          ...(teabreakBudgetVal !== null ? { teabreakBudget: teabreakBudgetVal } : {}),
        },
        create: {
          title: data.subject,
          requesterId: userId,
          status: newStatus,
          departmentId: null,
          startDate: start,
          endDate: end,
          attendeesNumber: (data.attendeesNumber ?? data.attendees.length) || null,
          roomId: room.id,
          bookingId: bookingId,
          detail: content || null,
          cc: data.cc || null,
          attendees: data.attendees || null,
          msTeamsMeeting: teamsMeetingUrl || data.msTeamsMeeting || null,
          external: data.externalEmails && data.externalEmails.length > 0 ? data.externalEmails.join(";") : (data.external || null),
          ...(teabreakBudgetVal !== null ? { teabreakBudget: teabreakBudgetVal } : {}),
        },
      });

      const finalRoomName = formatRoomName(updatedBooking.room || room);
      const meetingDescription = content || "";

      if (newStatus === "APPROVED") {
        emailQueue.add("booking_created", {
          bookingId: bookingId,
          title: data.subject,
          roomName: finalRoomName,
          startTime: start.toISOString(),
          endTime: end.toISOString(),
          userId: userId,
          description: meetingDescription,
          detail: meetingDescription,
          cc: data.cc,
          ccEmails: normalizeCcEmails(data.cc).join(", "),
          isUpdate: true,
          teamsMeetingUrl: teamsMeetingUrl || booking.teamsMeetingUrl,
          attendees: data.attendees || [],
          externalEmails: data.externalEmails || [],
        }, { jobId: `email-booking-updated-${bookingId}-${Date.now()}` }).catch((err) => {
          logger.error({ err }, "[updateSyncedBooking] email queue error");
        });

        const creatorEmail = booking.createdBy?.email;
        if (creatorEmail) {
          teamsQueue.add(
            "booking_created",
            {
              bookingId: bookingId,
              title: data.subject,
              roomName: finalRoomName,
              startTime: start.toISOString(),
              endTime: end.toISOString(),
              recipientEmail: creatorEmail,
              userEmail: creatorEmail,
              organizerName: booking.createdBy?.name || "Người dùng",
              isUpdate: true,
              teamsMeetingUrl: teamsMeetingUrl || booking.teamsMeetingUrl,
            },
            { jobId: `teams-booking-updated-${bookingId}-${Date.now()}` }
          ).catch((err) => {
            logger.error({ err, bookingId }, "[updateSyncedBooking] Failed to enqueue Teams booking_created");
          });
        }
      } else {
        emailQueue.add("booking_waiting_approval", {
          bookingId: bookingId,
          title: data.subject,
          roomName: finalRoomName,
          startTime: start.toISOString(),
          endTime: end.toISOString(),
          userId: userId,
        }, { jobId: `email-booking-waiting-${bookingId}-${Date.now()}` }).catch(console.error);

        emailQueue.add("booking_approval_request", {
          bookingId: bookingId,
          title: data.subject,
          roomName: finalRoomName,
          startTime: start.toISOString(),
          endTime: end.toISOString(),
          userId: userId,
          description: meetingDescription,
          detail: meetingDescription,
        }, { jobId: `email-booking-approver-${bookingId}-${Date.now()}` }).catch(console.error);

        const approverEmails = process.env.ROOM_APPROVER_EMAILS
          ? process.env.ROOM_APPROVER_EMAILS.split(",").map((e: string) => e.trim().toLowerCase()).filter(Boolean)
          : ["it@coteccons.vn"];
        for (const approverEmail of approverEmails) {
          teamsQueue.add(
            "booking_approval_request",
            {
              bookingId: bookingId,
              title: data.subject,
              roomName: finalRoomName,
              startTime: start.toISOString(),
              endTime: end.toISOString(),
              recipientEmail: approverEmail,
              requesterName: booking.createdBy?.name || "Người dùng",
              description: meetingDescription,
            },
            { jobId: `teams-booking-appreq-${bookingId}-${approverEmail}-${Date.now()}` }
          ).catch((err) => {
            logger.error({ err, bookingId }, "[updateSyncedBooking] Failed to enqueue Teams booking_approval_request");
          });
        }
      }

      notifyTeabreakRequested(updatedBooking, finalRoomName, start, meetingDescription);

      return updatedBooking;
    });

    // Enrich response with resolved attendee lists.
    const [bookingWithAttendees] = await attachAttendeesToBookings([result]);
    return bookingWithAttendees;
  } catch (err) {
    if (isOverlapViolation(err)) {
      throw new AppError("Khung giờ này đã có người đặt, vui lòng chọn thời gian khác", 409);
    }
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2003") {
      throw new AppError("Dữ liệu liên kết không hợp lệ (Tài khoản của bạn hoặc phòng ban không còn tồn tại). Vui lòng đăng xuất và đăng nhập lại hoặc làm mới trang.", 400);
    }
    throw err;
  }
}


/** Approve/reject (admins) or cancel (owner or admin) a booking. */
export async function setBookingStatus(
  bookingId: string,
  status: "APPROVED" | "REJECTED" | "CANCELLED",
  actor: { id: string; role: string; email?: string },
  accessToken?: string | null,
  reason?: string | null,
) {
  // Lý do chỉ có ý nghĩa với REJECTED hoặc CANCELLED; chuẩn hoá để tránh lưu chuỗi rỗng/khoảng trắng.
  const finalReason = (status === "REJECTED" || status === "CANCELLED") ? (reason ?? "").trim() : "";
  if (status === "REJECTED" && !finalReason) {
    throw new AppError("Vui lòng nhập lý do từ chối", 400);
  }
  if (status === "CANCELLED" && !finalReason) {
    throw new AppError("Vui lòng nhập lý do hủy phòng", 400);
  }

  const booking = await prisma.booking.findUnique({
    where: { id: bookingId },
    include: bookingInclude,
  });
  if (!booking) throw new AppError("Không tìm thấy lượt đặt phòng", 404);

  if (booking.status === "CANCELLED" || booking.status === "REJECTED") {
    throw new AppError("Lượt đặt đã kết thúc, không thể thay đổi", 409);
  }

  const admin = isAdminRole(actor.role);
  const isRoomApprover = isUserRoomApprover(actor.email);

  if (status === "CANCELLED") {
    if (new Date(booking.endTime).getTime() < Date.now()) {
      throw new AppError("Không thể hủy cuộc họp đã kết thúc trong quá khứ", 400);
    }

    if (booking.createdById !== actor.id && !admin && !isRoomApprover) {
      throw new AppError("Bạn chỉ có thể hủy lượt đặt của mình", 403);
    }
  }

  let canApprove = admin;
  if (!canApprove && booking.status === "PENDING" && isRoomApprover) {
    canApprove = true;
  }

  if (status !== "CANCELLED" && !canApprove) {
    throw new AppError("Bạn không có quyền duyệt yêu cầu này", 403);
  }

  let updatedBookingRecord: any;
  let bookingReqRecord: any;

  try {
    const txResult = await prisma.$transaction(async (tx) => {
      const foundReq = await tx.bookingRequest.findFirst({
        where: { bookingId },
        include: { requester: { select: { id: true, name: true, email: true } } },
      });

      const updated = await tx.booking.update({
        where: { id: bookingId },
        data: (status === "REJECTED" || status === "CANCELLED") ? { status, rejectReason: finalReason } : { status },
        include: bookingInclude,
      });

      (updated as any).creator = updated.createdBy || (foundReq as any)?.requester;

      await tx.bookingRequest.updateMany({
        where: { bookingId },
        data: (status === "REJECTED" || status === "CANCELLED") ? { status, rejectReason: finalReason } : { status },
      });

      return { updated, req: foundReq };
    });

    updatedBookingRecord = txResult.updated;
    bookingReqRecord = txResult.req;
  } catch (err) {
    if (isOverlapViolation(err)) {
      throw new AppError("Khung giờ này đã có lượt đặt khác được duyệt", 409);
    }
    throw err;
  }

  const updated = updatedBookingRecord;
  const req = bookingReqRecord;

  const finalRoomName = (updated.room?.name || "Phòng họp").replace(/\(\s*\)/g, "").trim() || "Phòng họp";
  const reqDetail = req?.detail?.trim();
  const bookingReqDetail = (booking as any).bookingRequest?.detail?.trim();
  const updatedReqDetail = (updated as any).bookingRequest?.detail?.trim();
  const bookingPurpose = booking.purpose?.trim();
  const updatedPurpose = updated.purpose?.trim();

  const rawMeetingDescription = reqDetail || bookingReqDetail || updatedReqDetail || bookingPurpose || updatedPurpose || "";
  const meetingDescription = rawMeetingDescription
    .replace(/(\r?\n)*\[Thông tin đặt phòng\][\s\S]*$/i, "")
    .trim();

  // Người tạo lịch đặt phòng thực tế (creator)
  const creatorUser =
    updated.createdBy ||
    booking.createdBy ||
    (updated as any).creator ||
    (updated as any).bookingRequest?.requester ||
    (req as any)?.requester ||
    (booking as any).bookingRequest?.requester;

  let rawCreatorEmail =
    creatorUser?.email ||
    updated.createdBy?.email ||
    booking.createdBy?.email ||
    (booking as any).bookingRequest?.publicRequesterEmail ||
    (req as any)?.publicRequesterEmail ||
    (booking as any).bookingRequest?.requesterEmail ||
    "";

  if (!rawCreatorEmail && (updated.createdById || booking.createdById)) {
    const foundUser = await prisma.user.findUnique({
      where: { id: updated.createdById || booking.createdById },
      select: { id: true, name: true, email: true },
    });
    if (foundUser?.email) {
      rawCreatorEmail = foundUser.email;
      if (!updated.createdBy) updated.createdBy = foundUser;
    }
  }

  const creatorEmail = typeof rawCreatorEmail === "string" ? rawCreatorEmail.trim() : "";
  const dbStatus = updated.status;
  const dbReason = updated.rejectReason || finalReason || reason || "";

  if (dbStatus === "APPROVED") {
    // Create Microsoft Graph calendar event now that the booking is approved
    if (!booking.graphEventId) {
      try {
        const reqAttendees = Array.isArray(booking.bookingRequest?.attendees)
          ? (booking.bookingRequest?.attendees as any[]).map((a: any) => typeof a === "string" ? a : a?.email || "").filter(Boolean)
          : [];
        const reqExternal = booking.bookingRequest?.external
          ? (booking.bookingRequest?.external as string).split(/[;,]/).map((e: string) => e.trim()).filter(Boolean)
          : [];
        const reqCc = normalizeCcEmails(booking.bookingRequest?.cc);

        const emailTemplateData: BookingEmailTemplateData = {
          title: updated.title,
          roomName: finalRoomName,
          description: meetingDescription,
          startTime: updated.startTime,
          endTime: updated.endTime,
          organizerName: updated.createdBy?.name || booking.createdBy?.name || "Người đặt phòng",
          organizerEmail: creatorEmail,
          bookingId: updated.id,
          teamsMeetingUrl: booking.teamsMeetingUrl || null,
          isCalendarEvent: true,
        };
        const htmlTemplateString = generateBookingEmailTemplate(emailTemplateData, "APPROVED");

        const ge = await createGraphEvent({
          subject: `[EMS] Xác nhận đặt phòng: ${updated.title}`,
          startTime: updated.startTime.toISOString(),
          endTime: updated.endTime.toISOString(),
          roomEmail: booking.room?.email || "",
          roomName: finalRoomName,
          organizerName: updated.createdBy?.name || undefined,
          organizerEmail: updated.createdBy?.email || creatorEmail || undefined,
          description: meetingDescription,
          customHtmlBody: htmlTemplateString,
          requestId: updated.id,
          attendees: reqAttendees,
          externalEmails: reqExternal,
          cc: reqCc,
          isOnlineMeeting: booking.bookingRequest?.msTeamsMeeting !== "false",
          teamsMeetingUrl: booking.teamsMeetingUrl || null,
        });
        if (ge.eventId) {
          await prisma.booking.update({
            where: { id: bookingId },
            data: {
              graphEventId: ge.eventId,
              teamsMeetingUrl: ge.teamsMeetingUrl || updated.teamsMeetingUrl,
            },
          });
          updated.teamsMeetingUrl = ge.teamsMeetingUrl || updated.teamsMeetingUrl;
        }
      } catch (err) {
        logger.error({ err, bookingId }, "[setBookingStatus] createGraphEvent on approval failed");
        console.error("[setBookingStatus] createGraphEvent on approval failed:", err);
      }
    }

    // Đã dùng Microsoft Graph API tạo lịch và gửi thư mời native (kèm RSVP & HTML template EMS),
    // Tắt các job gửi email trùng lặp từ queue để không spam nhiều email:
    /*
    try {
      emailQueue.add("booking_step_approved", {
        to: creatorEmail,
        bookingId: updated.id,
        title: updated.title,
        stepName: "Duyệt phòng",
        userId: updated.createdById,
      }, { jobId: `email-booking-step-app-${updated.id}-${Date.now()}` }).catch(console.error);
    } catch (err) {
      console.error("[setBookingStatus] Error adding booking_step_approved to queue:", err);
    }
    */

    // Send final booking confirmation with CC
    const rawCc = req?.cc || booking.bookingRequest?.cc;
    const ccList = normalizeCcEmails(rawCc);

    try {
      /*
      emailQueue.add("booking_approved", {
        to: creatorEmail,
        userEmail: creatorEmail,
        email: creatorEmail,
        bookingId: updated.id,
        title: updated.title,
        subject: updated.title,
        roomName: finalRoomName,
        startTime: updated.startTime.toISOString(),
        endTime: updated.endTime.toISOString(),
        description: meetingDescription,
        detail: meetingDescription,
        cc: ccList,
        ccEmails: ccList.join(", "),
        isTeabreakRequested: updated.isTeabreakRequested,
      }, { jobId: `email-booking-app-${updated.id}-${Date.now()}` }).catch(console.error);

      emailQueue.add("booking_created", {
        to: creatorEmail,
        bookingId: updated.id,
        title: updated.title,
        roomName: finalRoomName,
        startTime: updated.startTime.toISOString(),
        endTime: updated.endTime.toISOString(),
        userId: updated.createdById,
        description: meetingDescription,
        detail: meetingDescription,
        cc: ccList,
        ccEmails: ccList.join(", "),
        teamsMeetingUrl: updated.teamsMeetingUrl,
      }, { jobId: `email-booking-created-${updated.id}-${Date.now()}` }).catch(console.error);
      */

      if (creatorEmail) {
        teamsQueue.add("booking_approved", {
          recipientEmail: creatorEmail,
          bookingId: updated.id,
          title: updated.title,
          roomName: finalRoomName,
          startTime: updated.startTime.toISOString(),
          endTime: updated.endTime.toISOString(),
          organizerName: updated.createdBy?.name || "Người đặt phòng",
          teamsMeetingUrl: updated.teamsMeetingUrl,
        }, { jobId: `teams-booking-approved-${updated.id}-${Date.now()}` }).catch((err) => {
          logger.warn({ err, creatorEmail }, "[setBookingStatus] Failed to enqueue booking_approved Teams notification");
        });
      }

      const completeDelay = Math.max(0, new Date(updated.endTime).getTime() - Date.now());
      bookingCompleteQueue.add(
        "auto_complete_booking",
        { bookingId: updated.id },
        { delay: completeDelay, jobId: `complete-booking-${updated.id}` }
      ).catch((err) => {
        logger.error({ err }, "[setBookingStatus] booking complete queue error");
      });

      if (creatorEmail) {
        teamsQueue.add(
          "booking_approved",
          {
            bookingId: updated.id,
            title: updated.title,
            roomName: finalRoomName,
            startTime: updated.startTime.toISOString(),
            endTime: updated.endTime.toISOString(),
            recipientEmail: creatorEmail,
            userEmail: creatorEmail,
            organizerName: updated.createdBy?.name || creatorUser?.name || "Người dùng",
            teamsMeetingUrl: updated.teamsMeetingUrl,
          },
          { jobId: `teams-booking-approved-${updated.id}-${Date.now()}` }
        ).catch((err) => {
          logger.error({ err, bookingId: updated.id }, "[setBookingStatus] Failed to enqueue Teams booking_approved");
        });
      }
    } catch (err) {
      console.error("[setBookingStatus] Queue error on approval:", err);
    }
  } else if (dbStatus === "REJECTED" || status === "REJECTED") {
    // Booking bị từ chối khi còn PENDING → chưa có graphEventId.
    // TUYỆT ĐỐI KHÔNG gọi Microsoft Graph ở nhánh này.
    const updatedBooking = {
      ...updated,
      creator: {
        id: creatorUser?.id || updated.createdById || booking.createdById,
        name: creatorUser?.name || updated.createdBy?.name || booking.createdBy?.name || "Người đặt phòng",
        email: creatorEmail,
      },
      bookingRequest: updated.bookingRequest || req || booking.bookingRequest,
    };

    if (!updatedBooking.creator.email) {
      console.error(`[REJECTED] ❌ Không tìm thấy email người đặt cho booking ${updated.id} — bỏ qua gửi mail`);
    } else {
      // Trích xuất danh sách email CC từ updatedBooking.bookingRequest (cc, attendees, external, ccEmails)
      const bReq = updatedBooking.bookingRequest || req || booking.bookingRequest;
      const rawCcSources = [
        bReq?.cc,
        bReq?.attendees,
        bReq?.external,
        (bReq as any)?.ccEmails,
        req?.cc,
        req?.attendees,
        req?.external,
        (req as any)?.ccEmails,
      ];

      const extractedCcEmails: string[] = normalizeCcEmails(rawCcSources).filter(
        (email) => email && email.toLowerCase() !== updatedBooking.creator.email.toLowerCase()
      );

      console.log(`[REJECTED] Danh sách CC trích xuất cho booking ${updated.id}:`, extractedCcEmails);

      const emailTemplateData: BookingEmailTemplateData = {
        title: updated.title,
        roomName: finalRoomName,
        description: meetingDescription,
        startTime: updated.startTime,
        endTime: updated.endTime,
        organizerName: updatedBooking.creator.name,
        organizerEmail: updatedBooking.creator.email,
        bookingId: updated.id,
      };

      try {
        emailQueue.add(
          "booking_rejected",
          {
            to: updatedBooking.creator.email,
            userEmail: updatedBooking.creator.email,
            email: updatedBooking.creator.email,
            bookingId: updated.id,
            title: updated.title,
            subject: updated.title,
            roomName: finalRoomName,
            startTime: updated.startTime.toISOString(),
            endTime: updated.endTime.toISOString(),
            userId: updated.createdById,
            userName: updatedBooking.creator.name,
            organizerName: updatedBooking.creator.name,
            description: meetingDescription,
            detail: meetingDescription,
            cc: extractedCcEmails,
            ccEmails: extractedCcEmails.join(", "),
            reason: dbReason,
            data: emailTemplateData,
          },
          { jobId: `email-booking-rejected-${updated.id}-${Date.now()}` }
        ).catch(console.error);

        teamsQueue.add(
          "booking_rejected",
          {
            bookingId: updated.id,
            title: updated.title,
            roomName: finalRoomName,
            startTime: updated.startTime.toISOString(),
            endTime: updated.endTime.toISOString(),
            recipientEmail: updatedBooking.creator.email,
            userEmail: updatedBooking.creator.email,
            userName: updatedBooking.creator.name,
            reason: dbReason,
          },
          { jobId: `teams-booking-rejected-${updated.id}-${Date.now()}` }
        ).catch((err) => {
          logger.error({ err, bookingId: updated.id }, "[setBookingStatus] Failed to enqueue Teams booking_rejected");
        });

        console.log(`[REJECTED] ✅ Đã đẩy job email từ chối vào queue cho ${updatedBooking.creator.email} (booking ${updated.id})${extractedCcEmails.length > 0 ? ` (CC: ${extractedCcEmails.join(", ")})` : ""}`);
      } catch (err) {
        console.error("[setBookingStatus] Queue error on reject:", err);
      }
    }
  } else if (dbStatus === "CANCELLED") {
    const rawCc = req?.cc || booking.bookingRequest?.cc;
    const ccList = normalizeCcEmails(rawCc);

    const cancelEmailData: BookingEmailTemplateData = {
      title: updated.title,
      roomName: finalRoomName,
      description: meetingDescription,
      startTime: updated.startTime,
      endTime: updated.endTime,
      organizerName: updated.createdBy?.name || booking.createdBy?.name || "Người đặt phòng",
      organizerEmail: creatorEmail,
      bookingId: updated.id,
    };

    // 1. Luồng HỦY (CANCELLED): Hủy sự kiện trên Microsoft Graph nếu phòng đã APPROVED (đã có graphEventId)
    const graphId = booking.graphEventId || updated.graphEventId;
    if (graphId) {
      try {
        const cancelHtml = generateBookingEmailTemplate({ ...cancelEmailData, isCalendarEvent: true }, "CANCELLED", dbReason);
        await cancelGraphEvent(graphId, cancelHtml, dbReason);
        logger.info({ bookingId: updated.id, graphEventId: graphId }, "[setBookingStatus] Đã hủy sự kiện Microsoft Graph thành công");

        if (creatorEmail) {
          teamsQueue.add("booking_cancelled", {
            recipientEmail: creatorEmail,
            bookingId: updated.id,
            title: updated.title,
            roomName: finalRoomName,
            startTime: updated.startTime.toISOString(),
            endTime: updated.endTime.toISOString(),
            reason: dbReason,
            organizerName: updated.createdBy?.name || "Người đặt phòng",
          }, { jobId: `teams-booking-cancelled-${updated.id}-${Date.now()}` }).catch((err) => {
            logger.warn({ err, creatorEmail }, "[setBookingStatus] Failed to enqueue booking_cancelled Teams notification");
          });
        }
      } catch (graphErr) {
        logger.error(
          { err: graphErr, bookingId: updated.id, graphEventId: graphId },
          "[setBookingStatus] Lỗi khi hủy sự kiện trên Microsoft Graph (bỏ qua để không chặn luồng gửi mail)",
        );
        console.error("[setBookingStatus] Lỗi khi hủy sự kiện trên Microsoft Graph:", graphErr);
      }
    }

    // 2. Đẩy job vào queue gửi mail hủy nếu sự kiện KHÔNG có trên Microsoft Graph (tránh spam 2 mail hủy)
    if (!graphId) {
      try {
        emailQueue.add("booking_cancelled", {
          to: creatorEmail,
          bookingId: updated.id,
          title: updated.title,
          roomName: finalRoomName,
          startTime: updated.startTime.toISOString(),
          endTime: updated.endTime.toISOString(),
          userId: updated.createdById,
          description: meetingDescription,
          detail: meetingDescription,
          cc: ccList,
          ccEmails: ccList.join(", "),
          reason: dbReason,
          data: cancelEmailData,
        }, { jobId: `email-booking-cancelled-${updated.id}-${Date.now()}` }).catch(console.error);
      } catch (err) {
        console.error("[setBookingStatus] Queue error on cancel:", err);
      }
    }

    if (creatorEmail) {
      teamsQueue.add(
        "booking_cancelled",
        {
          bookingId: updated.id,
          title: updated.title,
          roomName: finalRoomName,
          startTime: updated.startTime.toISOString(),
          endTime: updated.endTime.toISOString(),
          recipientEmail: creatorEmail,
          userEmail: creatorEmail,
          reason: dbReason,
        },
        { jobId: `teams-booking-cancelled-${updated.id}-${Date.now()}` }
      ).catch((err) => {
        logger.error({ err, bookingId: updated.id }, "[setBookingStatus] Failed to enqueue Teams booking_cancelled");
      });
    }
  }

  return updated;
}

/** Convenience helper specifically for approving a booking. */
export async function approveBooking(
  bookingId: string,
  actor: { id: string; role: string; email?: string },
  accessToken?: string | null,
) {
  return setBookingStatus(bookingId, "APPROVED", actor, accessToken);
}

/** Convenience helper specifically for rejecting a booking. */
export async function rejectBooking(
  bookingId: string,
  actor: { id: string; role: string; email?: string },
  reason?: string | null,
) {
  return setBookingStatus(bookingId, "REJECTED", actor, undefined, reason);
}

/** Convenience helper specifically for cancelling a booking with MS Graph deletion. */
export async function cancelBooking(
  bookingId: string,
  actor: { id: string; role: string; email?: string },
  accessToken?: string | null,
  reason?: string | null,
) {
  return setBookingStatus(bookingId, "CANCELLED", actor, accessToken, reason);
}

/** Get booking confirmation info by token (public endpoint) */
export async function getBookingConfirmationInfo(token: string) {
  if (!token || typeof token !== "string") {
    throw new AppError("Token xác nhận không hợp lệ", 400);
  }

  const booking = await prisma.booking.findUnique({
    where: { confirmationToken: token },
    include: {
      room: { select: { id: true, name: true, floor: true } },
      createdBy: { select: { name: true, email: true } },
    },
  });

  if (!booking) {
    throw new AppError("Link xác nhận không hợp lệ hoặc đã hết hạn", 404);
  }

  return {
    id: booking.id,
    title: booking.title,
    startTime: booking.startTime,
    endTime: booking.endTime,
    status: booking.status,
    confirmationStatus: booking.confirmationStatus,
    roomName: formatRoomName(booking.room),
    createdByName: booking.createdBy?.name || booking.createdBy?.email || "Người dùng",
  };
}

/** Confirm or cancel a booking via token from email link (public endpoint) */
export async function confirmOrCancelBookingByToken(token: string, action: "confirm" | "cancel") {
  if (!token || typeof token !== "string") {
    throw new AppError("Token không hợp lệ", 400);
  }

  const booking = await prisma.booking.findUnique({
    where: { confirmationToken: token },
    include: {
      room: { select: { id: true, name: true, floor: true } },
      createdBy: { select: { name: true, email: true } },
    },
  });

  if (!booking) {
    throw new AppError("Link xác nhận không hợp lệ hoặc đã hết hạn", 404);
  }

  const roomName = formatRoomName(booking.room);

  if (action === "confirm") {
    if (booking.status === "CANCELLED" || booking.confirmationStatus === "AUTO_CANCELLED" || booking.confirmationStatus === "USER_CANCELLED") {
      throw new AppError("Phòng họp đã bị hủy trước đó do quá thời gian xác nhận hoặc người dùng tự hủy.", 400);
    }

    if (booking.confirmationStatus === "CONFIRMED") {
      return {
        ok: true,
        message: "Lượt đặt phòng đã được xác nhận giữ phòng thành công trước đó.",
        booking: {
          id: booking.id,
          title: booking.title,
          roomName,
          startTime: booking.startTime,
          endTime: booking.endTime,
          status: booking.status,
          confirmationStatus: "CONFIRMED",
        },
      };
    }

    await prisma.booking.update({
      where: { id: booking.id },
      data: { confirmationStatus: "CONFIRMED" },
    });

    return {
      ok: true,
      message: "Đã xác nhận giữ phòng họp thành công!",
      booking: {
        id: booking.id,
        title: booking.title,
        roomName,
        startTime: booking.startTime,
        endTime: booking.endTime,
        status: booking.status,
        confirmationStatus: "CONFIRMED",
      },
    };
  } else if (action === "cancel") {
    if (booking.status === "CANCELLED") {
      return {
        ok: true,
        message: "Phòng họp đã được hủy trước đó.",
        booking: {
          id: booking.id,
          title: booking.title,
          roomName,
          startTime: booking.startTime,
          endTime: booking.endTime,
          status: "CANCELLED",
          confirmationStatus: booking.confirmationStatus || "USER_CANCELLED",
        },
      };
    }

    await prisma.$transaction(async (tx) => {
      await tx.booking.update({
        where: { id: booking.id },
        data: {
          status: "CANCELLED",
          confirmationStatus: "USER_CANCELLED",
        },
      });

      await tx.bookingRequest.updateMany({
        where: { bookingId: booking.id },
        data: { status: "CANCELLED" },
      });
    });

    if (booking.graphEventId) {
      try {
        const cancelEmailData: BookingEmailTemplateData = {
          title: booking.title,
          roomName,
          description: ((booking as any).bookingRequest?.detail || booking.purpose || "")
            .replace(/(\r?\n)*\[Thông tin đặt phòng\][\s\S]*$/i, "")
            .trim(),
          startTime: booking.startTime,
          endTime: booking.endTime,
          organizerName: booking.createdBy?.name,
          organizerEmail: booking.createdBy?.email,
          bookingId: booking.id,
          isCalendarEvent: true,
        };
        const cancelHtml = generateBookingEmailTemplate(
          cancelEmailData,
          "CANCELLED",
          "Người đặt đã bấm hủy phòng họp qua email xác nhận."
        );
        await cancelGraphEvent(booking.graphEventId, cancelHtml);
      } catch (err) {
        logger.error({ err, bookingId: booking.id }, "[bookings.service] Error cancelling Graph event from confirmation token");
      }
    }

    if (booking.createdBy?.email) {
      teamsQueue.add("booking_cancelled", {
        recipientEmail: booking.createdBy.email,
        bookingId: booking.id,
        title: booking.title,
        roomName,
        startTime: booking.startTime.toISOString(),
        endTime: booking.endTime.toISOString(),
        reason: "Người đặt đã bấm hủy phòng họp qua email/Teams xác nhận.",
        organizerName: booking.createdBy.name || "Người đặt phòng",
      }, { jobId: `teams-booking-token-cancel-${booking.id}-${Date.now()}` }).catch((err) => {
        logger.warn({ err, bookingId: booking.id }, "[confirmOrCancelBookingByToken] Failed to enqueue booking_cancelled Teams notification");
      });
    }

    return {
      ok: true,
      message: "Đã hủy phòng họp thành công!",
      booking: {
        id: booking.id,
        title: booking.title,
        roomName,
        startTime: booking.startTime,
        endTime: booking.endTime,
        status: "CANCELLED",
        confirmationStatus: "USER_CANCELLED",
      },
    };
  } else {
    throw new AppError("Hành động không hợp lệ", 400);
  }
}

// ─── QR Check-in ──────────────────────────────────────────────────────────────

/**
 * Check-in cuộc họp (bằng bookingId trực tiếp hoặc bằng QR tại cửa phòng roomId).
 *
 * Logic:
 *  1. Nếu có `bookingId`: lấy đích danh cuộc họp.
 *     Nếu chỉ có `roomId`: tìm booking APPROVED của phòng có startTime trong vòng 15 phút tới hoặc đang diễn ra.
 *  2. Kiểm tra cuộc họp APPROVED, chưa kết thúc, và không sớm hơn 15 phút trước giờ bắt đầu.
 *  3. Kiểm tra quyền: user là host (createdById), attendee/cc, hoặc admin/approver.
 *  4. Cập nhật `checkedInAt` và `checkedInById` (idempotent: nếu đã check-in rồi vẫn trả về thông tin thành công).
 */
export async function checkIn(opts: {
  bookingId?: string;
  roomId?: string;
  userId: string;
  userEmail: string;
  userRole?: string;
}): Promise<{
  bookingId: string;
  title: string;
  roomName: string;
  startTime: Date;
  endTime: Date;
  alreadyCheckedIn: boolean;
  checkedInAt: Date;
}> {
  const { bookingId, roomId, userId, userEmail, userRole } = opts;

  let booking: any = null;

  if (bookingId) {
    booking = await prisma.booking.findUnique({
      where: { id: bookingId },
      include: {
        room: { select: { id: true, name: true, floor: true, isActive: true } },
        bookingRequest: {
          select: {
            attendees: true,
            cc: true,
            external: true,
          },
        },
      },
    });

    if (!booking) {
      throw new AppError("Không tìm thấy cuộc họp.", 404);
    }
  } else if (roomId) {
    // 1. Verify room exists
    const room = await prisma.room.findUnique({
      where: { id: roomId },
      select: { id: true, name: true, floor: true, isActive: true },
    });
    if (!room || !room.isActive) {
      throw new AppError("Phòng họp không tồn tại hoặc không còn hoạt động.", 404);
    }

    const now = new Date();
    const maxAllowedStartTime = new Date(now.getTime() + 15 * 60 * 1000);

    booking = await prisma.booking.findFirst({
      where: {
        roomId,
        status: "APPROVED",
        startTime: { lte: maxAllowedStartTime },
        endTime: { gte: now },
      },
      orderBy: { startTime: "asc" },
      include: {
        room: { select: { id: true, name: true, floor: true, isActive: true } },
        bookingRequest: {
          select: {
            attendees: true,
            cc: true,
            external: true,
          },
        },
      },
    });

    if (!booking) {
      const todayEnd = new Date(now);
      todayEnd.setHours(23, 59, 59, 999);

      const upcomingMeeting = await prisma.booking.findFirst({
        where: {
          roomId,
          endTime: { gte: now },
          startTime: { lte: todayEnd },
        },
        orderBy: { startTime: "asc" },
        select: { title: true, status: true, startTime: true },
      });

      if (upcomingMeeting) {
        const timeStr = upcomingMeeting.startTime.toLocaleTimeString("vi-VN", {
          timeZone: "Asia/Ho_Chi_Minh",
          hour: "2-digit",
          minute: "2-digit",
        });
        if (upcomingMeeting.status === "PENDING" || upcomingMeeting.status === "PENDING_TEABREAK") {
          throw new AppError(
            `Cuộc họp "${upcomingMeeting.title}" tại phòng này chưa được phê duyệt (Trạng thái: Chờ duyệt).`,
            400,
          );
        }
        if (upcomingMeeting.startTime > maxAllowedStartTime) {
          throw new AppError(
            `Cuộc họp "${upcomingMeeting.title}" bắt đầu lúc ${timeStr}. Bạn chỉ có thể check-in trước giờ họp tối đa 15 phút.`,
            400,
          );
        }
      }

      throw new AppError(
        "Hiện tại không có cuộc họp nào đang diễn ra hoặc sắp bắt đầu tại phòng này.",
        404,
      );
    }
  } else {
    throw new AppError("Cần cung cấp bookingId hoặc roomId để check-in.", 400);
  }

  // 2. Validate status
  if (booking.status !== "APPROVED") {
    const statusText =
      booking.status === "PENDING" || booking.status === "PENDING_TEABREAK"
        ? "Chờ duyệt"
        : booking.status === "REJECTED"
          ? "Bị từ chối"
          : booking.status === "CANCELLED"
            ? "Đã hủy"
            : booking.status;
    throw new AppError(`Cuộc họp chưa được phê duyệt (Trạng thái: ${statusText}).`, 400);
  }

  const now = new Date();
  if (booking.endTime < now) {
    throw new AppError("Cuộc họp này đã kết thúc.", 400);
  }

  const maxAllowedStartTime = new Date(now.getTime() + 15 * 60 * 1000);
  if (booking.startTime > maxAllowedStartTime) {
    const timeStr = booking.startTime.toLocaleTimeString("vi-VN", {
      timeZone: "Asia/Ho_Chi_Minh",
      hour: "2-digit",
      minute: "2-digit",
    });
    const dateStr = booking.startTime.toLocaleDateString("vi-VN", {
      timeZone: "Asia/Ho_Chi_Minh",
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    });
    throw new AppError(
      `Cuộc họp "${booking.title}" bắt đầu lúc ${timeStr} ngày ${dateStr}. Bạn chỉ có thể check-in trước giờ họp tối đa 15 phút.`,
      400,
    );
  }

  // 3. Authorization check
  const isHost = booking.createdById === userId;
  const isAdmin = userRole === "ADMIN" || userRole === "SUPER_ADMIN" || userRole === "ROOM_APPROVER";

  let isAttendee = false;
  if (!isHost && !isAdmin && booking.bookingRequest) {
    const { attendees, cc } = booking.bookingRequest;
    const emailLower = userEmail.toLowerCase();

    const parseEmails = (raw: unknown): string[] => {
      if (!raw) return [];
      const list = Array.isArray(raw) ? raw : [];
      return list.flatMap((item) => {
        if (typeof item === "string") return [item.trim().toLowerCase()];
        if (item && typeof item === "object" && "email" in item) {
          return [String((item as { email: string }).email).trim().toLowerCase()];
        }
        return [];
      });
    };

    const attendeeEmails = parseEmails(attendees);
    const ccEmails = parseEmails(cc);
    isAttendee = attendeeEmails.includes(emailLower) || ccEmails.includes(emailLower);
  }

  if (!isHost && !isAttendee && !isAdmin) {
    throw new AppError(
      "Bạn không phải là người đặt phòng hoặc người được mời tham dự cuộc họp này.",
      403,
    );
  }

  // 4. Idempotent check-in
  const alreadyCheckedIn = booking.checkedInAt !== null;
  if (alreadyCheckedIn) {
    return {
      bookingId: booking.id,
      title: booking.title,
      roomName: formatRoomName(booking.room),
      startTime: booking.startTime,
      endTime: booking.endTime,
      alreadyCheckedIn: true,
      checkedInAt: booking.checkedInAt as Date,
    };
  }

  // 5. Stamp check-in and confirm status
  const checkedInAt = new Date();
  await prisma.booking.update({
    where: { id: booking.id },
    data: {
      checkedInAt,
      checkedInById: userId,
      confirmationStatus: "CONFIRMED",
    },
  });

  logger.info(
    { bookingId: booking.id, roomId: booking.roomId, userId, userEmail },
    "[bookings.service] Check-in successful",
  );

  return {
    bookingId: booking.id,
    title: booking.title,
    roomName: formatRoomName(booking.room),
    startTime: booking.startTime,
    endTime: booking.endTime,
    alreadyCheckedIn: false,
    checkedInAt,
  };
}

export async function checkInByRoom(opts: {
  roomId: string;
  userId: string;
  userEmail: string;
}) {
  return checkIn(opts);
}
