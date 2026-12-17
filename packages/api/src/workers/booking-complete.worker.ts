import { Worker } from "bullmq";
import { prisma } from "../lib/prisma";
import { logger } from "../lib/logger";
import { bookingCompleteQueue } from "../lib/queue";

const redisConnection = {
  url: process.env.REDIS_URL || "redis://localhost:6379",
  maxRetriesPerRequest: null,
  enableReadyCheck: false,
  lazyConnect: true,
};

export async function scheduleBookingCompleteCheck() {
  await bookingCompleteQueue.upsertJobScheduler(
    "booking-complete-check-cron",
    { pattern: "*/1 * * * *" }, // Run every 1 minute
    { name: "booking_complete_scan", data: {} }
  );
  logger.info("[BookingComplete] Scheduler cron đã được thiết lập (chạy mỗi 1 phút)");
}

export async function handleBookingCompleteScan() {
  const now = new Date();
  // Quét tất cả các lịch APPROVED đã hết giờ (endTime <= now)
  const pastApprovedBookings = await prisma.booking.findMany({
    where: {
      status: "APPROVED",
      endTime: { lte: now },
    },
    select: { id: true, title: true },
  });

  if (pastApprovedBookings.length === 0) return;

  const ids = pastApprovedBookings.map((b) => b.id);
  await prisma.$transaction([
    prisma.booking.updateMany({
      where: { id: { in: ids } },
      data: { status: "COMPLETED" },
    }),
    prisma.bookingRequest.updateMany({
      where: { bookingId: { in: ids } },
      data: { status: "COMPLETED" },
    }),
  ]);

  logger.info({ count: ids.length, ids }, "[BookingComplete] Đã quét và tự động chuyển các lịch hết giờ sang COMPLETED");
}

export function startBookingCompleteWorker() {
  const worker = new Worker(
    "booking-complete",
    async (job) => {
      // 1. Luồng Cron job định kỳ quét toàn bộ database
      if (job.name === "booking_complete_scan") {
        await handleBookingCompleteScan();
        return;
      }

      // 2. Luồng job đơn lẻ (được add theo endTime delay)
      const { bookingId } = job.data as { bookingId?: string };
      if (!bookingId) return;

      const booking = await prisma.booking.findUnique({
        where: { id: bookingId },
        select: { id: true, status: true },
      });

      // Bỏ qua nếu không tồn tại hoặc đã bị HỦY / TỪ CHỐI / ĐÃ HOÀN THÀNH
      if (!booking || booking.status === "CANCELLED" || booking.status === "REJECTED" || booking.status === "COMPLETED") {
        logger.info({ bookingId, status: booking?.status }, "[BookingComplete] Bỏ qua cập nhật vì lịch đã hoàn thành hoặc bị hủy/từ chối");
        return;
      }

      await prisma.$transaction([
        prisma.booking.update({
          where: { id: bookingId },
          data: { status: "COMPLETED" },
        }),
        prisma.bookingRequest.updateMany({
          where: { bookingId },
          data: { status: "COMPLETED" },
        }),
      ]);

      logger.info({ bookingId }, "[BookingComplete] Đã tự động cập nhật trạng thái lịch sang COMPLETED");
    },
    { connection: redisConnection, concurrency: 5 }
  );

  worker.on("completed", (job) => {
    logger.info({ jobId: job.id, name: job.name }, "[BookingComplete] Job hoàn thành");
  });

  worker.on("failed", (job, err) => {
    logger.error({ jobId: job?.id, name: job?.name, err: err?.message }, "[BookingComplete] Job thất bại");
  });

  logger.info("[BookingComplete] Worker đã khởi động");
  return worker;
}
