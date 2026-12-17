import { Worker } from "bullmq";
import { randomBytes } from "crypto";
import { prisma } from "../lib/prisma";
import { bookingReminderQueue, emailQueue, teamsQueue } from "../lib/queue";
import { logger } from "../lib/logger";
import { cancelGraphEvent } from "../services/graph.service";
import { generateBookingEmailTemplate } from "../lib/mailer";

const redisConnection = {
  url: process.env.REDIS_URL || "redis://localhost:6379",
  maxRetriesPerRequest: null,
  enableReadyCheck: false,
  lazyConnect: true,
};

const KNOWN_JOBS = new Set(["booking_reminder_check"]);

export async function scheduleBookingReminderCheck() {
  await bookingReminderQueue.upsertJobScheduler(
    "booking-reminder-check-cron",
    { pattern: "*/1 * * * *" }, // Run every 1 minute
    { name: "booking_reminder_check", data: {} }
  );
}

export function startBookingReminderWorker() {
  const worker = new Worker(
    "booking-reminder",
    async (job) => {
      if (!KNOWN_JOBS.has(job.name)) throw new Error(`[BookingReminder] Unknown job name: ${job.name}`);
      if (job.name === "booking_reminder_check") {
        await handleBookingReminderCheck();
      }
    },
    { connection: redisConnection, concurrency: 1 }
  );

  worker.on("completed", (job) =>
    logger.info({ jobId: job.id, name: job.name }, "[BookingReminder] Job completed")
  );
  worker.on("failed", (job, err) =>
    logger.error({ jobId: job?.id, name: job?.name, err: err?.message }, "[BookingReminder] Job failed")
  );

  logger.info("[BookingReminder] Worker started");
  return worker;
}

export async function handleBookingReminderCheck() {
  const now = new Date();
  // Window for 15-minute confirmation email: meetings starting in the next 15 minutes
  const fifteenMinsFromNow = new Date(now.getTime() + 15 * 60 * 1000);

  // ─────────────────────────────────────────────────────────────────────────────
  // 1. Send 15-minute confirmation email to requester
  // ─────────────────────────────────────────────────────────────────────────────
  const upcomingBookings = await prisma.booking.findMany({
    where: {
      status: "APPROVED",
      isReminderSent: false,
      startTime: { gte: now, lte: fifteenMinsFromNow },
      endTime: { gt: now },
    },
    include: {
      room: { select: { id: true, name: true, floor: true } },
      createdBy: { select: { id: true, name: true, email: true } },
    },
  });

  for (const booking of upcomingBookings) {
    try {
      const confirmationToken = randomBytes(24).toString("hex");
      const updated = await prisma.booking.updateMany({
        where: { id: booking.id, isReminderSent: false },
        data: {
          isReminderSent: true,
          reminderSentAt: now,
          confirmationToken,
          confirmationStatus: "PENDING",
        },
      });

      if (updated.count === 0) continue;

      const roomName = (booking.room?.name || "Phòng họp").replace(/\(\s*\)/g, "").trim();
      const floorStr = booking.room?.floor ? ` - Tầng ${booking.room.floor}` : "";
      const fullRoomName = `${roomName}${floorStr}`;

      emailQueue.add(
        "booking_15min_confirmation",
        {
          bookingId: booking.id,
          title: booking.title,
          roomName: fullRoomName,
          startTime: booking.startTime.toISOString(),
          endTime: booking.endTime.toISOString(),
          userEmail: booking.createdBy.email,
          userName: booking.createdBy.name,
          confirmationToken,
        },
        { jobId: `email-booking-15min-${booking.id}` }
      ).catch((err) => {
        logger.error({ err, bookingId: booking.id }, "[BookingReminder] Failed to enqueue 15min confirmation email");
      });

      teamsQueue.add(
        "booking_15min_confirmation",
        {
          bookingId: booking.id,
          title: booking.title,
          roomName: fullRoomName,
          startTime: booking.startTime.toISOString(),
          endTime: booking.endTime.toISOString(),
          recipientEmail: booking.createdBy.email,
          userEmail: booking.createdBy.email,
          userName: booking.createdBy.name,
          confirmationToken,
        },
        { jobId: `teams-booking-15min-${booking.id}` }
      ).catch((err) => {
        logger.error({ err, bookingId: booking.id }, "[BookingReminder] Failed to enqueue 15min confirmation Teams");
      });

      logger.info(
        { bookingId: booking.id, userEmail: booking.createdBy.email, startTime: booking.startTime },
        "[BookingReminder] 15min confirmation email queued"
      );
    } catch (err: any) {
      logger.error({ err: err.message, bookingId: booking.id }, "[BookingReminder] Error processing 15min reminder for booking");
    }
  }

  // ─────────────────────────────────────────────────────────────────────────────
  // 2. Auto-cancel unconfirmed meetings past start time
  // ─────────────────────────────────────────────────────────────────────────────
  const unconfirmedPastBookings = await prisma.booking.findMany({
    where: {
      status: "APPROVED",
      isReminderSent: true,
      confirmationStatus: "PENDING",
      startTime: { lte: now },
      endTime: { gt: now },
    },
    include: {
      room: { select: { id: true, name: true, floor: true } },
      createdBy: { select: { id: true, name: true, email: true } },
    },
  });

  for (const booking of unconfirmedPastBookings) {
    try {
      await prisma.$transaction(async (tx) => {
        const count = await tx.booking.updateMany({
          where: { id: booking.id, status: "APPROVED", confirmationStatus: "PENDING" },
          data: {
            status: "CANCELLED",
            confirmationStatus: "AUTO_CANCELLED",
          },
        });

        if (count.count === 0) return;

        await tx.bookingRequest.updateMany({
          where: { bookingId: booking.id },
          data: { status: "CANCELLED" },
        });

        const roomName = (booking.room?.name || "Phòng họp").replace(/\(\s*\)/g, "").trim();
        const floorStr = booking.room?.floor ? ` - Tầng ${booking.room.floor}` : "";
        const fullRoomName = `${roomName}${floorStr}`;

        if (booking.graphEventId) {
          try {
            const autoCancelReason = "Tự động hủy phòng do người đặt không xác nhận trước giờ họp 15 phút.";
            const cancelHtml = generateBookingEmailTemplate(
              {
                title: booking.title,
                roomName: fullRoomName,
                startTime: booking.startTime,
                endTime: booking.endTime,
                organizerName: booking.createdBy?.name,
                organizerEmail: booking.createdBy?.email,
                bookingId: booking.id,
              },
              "CANCELLED",
              autoCancelReason,
            );
            await cancelGraphEvent(booking.graphEventId, cancelHtml);
          } catch (cancelErr: any) {
            logger.error({ err: cancelErr, bookingId: booking.id }, "[BookingReminder] Error cancelling Graph event on auto-cancel");
          }
        }

        emailQueue.add(
          "booking_auto_cancelled",
          {
            bookingId: booking.id,
            title: booking.title,
            roomName: fullRoomName,
            startTime: booking.startTime.toISOString(),
            userEmail: booking.createdBy.email,
            userName: booking.createdBy.name,
          },
          { jobId: `email-booking-autocancel-${booking.id}` }
        ).catch((err) => {
          logger.error({ err, bookingId: booking.id }, "[BookingReminder] Failed to enqueue auto-cancel email");
        });

        teamsQueue.add(
          "booking_auto_cancelled",
          {
            bookingId: booking.id,
            title: booking.title,
            roomName: fullRoomName,
            startTime: booking.startTime.toISOString(),
            recipientEmail: booking.createdBy.email,
            userEmail: booking.createdBy.email,
            userName: booking.createdBy.name,
          },
          { jobId: `teams-booking-autocancel-${booking.id}` }
        ).catch((err) => {
          logger.error({ err, bookingId: booking.id }, "[BookingReminder] Failed to enqueue auto-cancel Teams");
        });

        logger.info(
          { bookingId: booking.id, userEmail: booking.createdBy.email },
          "[BookingReminder] Booking auto-cancelled due to lack of confirmation"
        );
      });
    } catch (err: any) {
      logger.error({ err: err.message, bookingId: booking.id }, "[BookingReminder] Error auto-cancelling unconfirmed booking");
    }
  }
}
