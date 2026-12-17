import { prisma } from "../lib/prisma";
import { logger } from "../lib/logger";
import { generateReport } from "../lib/report-generator";
import { emailQueue } from "../lib/queue";
import { calcNextRun, parseReportFilters } from "../lib/report-utils";
import { Prisma } from "@prisma/client";

const POLL_INTERVAL_MS = 5 * 60 * 1000; // check every 5 minutes
const STALE_RUN_RETRY_MS = 30 * 60 * 1000;
const DUE_SCHEDULE_BATCH_SIZE = 50;

function isUniqueConstraintError(err: unknown): boolean {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002";
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message.slice(0, 1000) : String(err).slice(0, 1000);
}

async function completeEnqueuedRun(schedule: {
  id: string;
  nextRunAt: Date | null;
  frequency: string;
  dayOfWeek: number | null;
  dayOfMonth: number | null;
  hour: number;
}, scheduledFor: Date): Promise<void> {
  const nextRunAt = calcNextRun(schedule, scheduledFor);
  await prisma.$transaction([
    prisma.reportScheduleRun.updateMany({
      where: { scheduleId: schedule.id, scheduledFor, status: "ENQUEUED" },
      data: { status: "COMPLETED", completedAt: new Date(), error: null },
    }),
    prisma.reportSchedule.updateMany({
      where: { id: schedule.id, isActive: true, nextRunAt: scheduledFor },
      data:  { lastRunAt: scheduledFor, nextRunAt },
    }),
  ]);
}

async function claimScheduleRun(schedule: {
  id: string;
  nextRunAt: Date | null;
  frequency: string;
  dayOfWeek: number | null;
  dayOfMonth: number | null;
  hour: number;
}, scheduledFor: Date): Promise<{ id: string } | null> {
  try {
    const created = await prisma.reportScheduleRun.create({
      data: { scheduleId: schedule.id, scheduledFor, status: "QUEUED" },
      select: { id: true },
    });
    return created;
  } catch (err) {
    if (!isUniqueConstraintError(err)) throw err;
  }

  const existing = await prisma.reportScheduleRun.findFirst({
    where: { scheduleId: schedule.id, scheduledFor },
    select: { id: true, status: true, updatedAt: true },
  });
  if (!existing || existing.status === "COMPLETED") return null;
  if (existing.status === "ENQUEUED") {
    await completeEnqueuedRun(schedule, scheduledFor);
    return null;
  }

  const staleCutoff = new Date(Date.now() - STALE_RUN_RETRY_MS);
  const retryable = existing.status === "FAILED" || (["QUEUED", "ENQUEUEING"].includes(existing.status) && existing.updatedAt <= staleCutoff);
  if (!retryable) return null;

  const claim = await prisma.reportScheduleRun.updateMany({
    where: {
      id: existing.id,
      status: { not: "COMPLETED" },
      ...(existing.status === "FAILED" ? {} : { updatedAt: { lte: staleCutoff } }),
    },
    data: { status: "QUEUED", error: null, completedAt: null },
  });
  return claim.count === 1 ? { id: existing.id } : null;
}

async function runDueSchedules(): Promise<void> {
  const now = new Date();
  const due = await prisma.reportSchedule.findMany({
    where: { isActive: true, nextRunAt: { lte: now } },
    orderBy: [{ nextRunAt: "asc" }, { id: "asc" }],
    // ponytail: process at most 50 due schedules per poll; upgrade to cursor pagination if tenants need larger report backlogs.
    take: DUE_SCHEDULE_BATCH_SIZE,
  });
  if (due.length === DUE_SCHEDULE_BATCH_SIZE) {
    logger.warn({ limit: DUE_SCHEDULE_BATCH_SIZE }, "[ReportWorker] due schedule batch limit reached");
  }

  for (const schedule of due) {
    const scheduledFor = schedule.nextRunAt;
    if (!scheduledFor) continue;
    let enqueuedToQueue = false;

    try {
      logger.info({ scheduleId: schedule.id, name: schedule.name }, "[ReportWorker] running scheduled report");

      const claimedRun = await claimScheduleRun(schedule, scheduledFor);
      if (!claimedRun) {
        logger.info({ scheduleId: schedule.id, scheduledFor }, "[ReportWorker] schedule run already claimed");
        continue;
      }

      const recipients = Array.from(new Set(schedule.recipients.map((r) => r.trim().toLowerCase()).filter(Boolean)));
      if (recipients.length === 0) {
        await prisma.reportScheduleRun.updateMany({
          where: { id: claimedRun.id, status: { not: "COMPLETED" } },
          data: { status: "ENQUEUED", error: null },
        });
        await completeEnqueuedRun(schedule, scheduledFor);
        logger.info({ scheduleId: schedule.id, scheduledFor }, "[ReportWorker] schedule has no recipients; advanced without enqueue");
        continue;
      }

      const filters = parseReportFilters(schedule.filters ?? {});
      if (!filters.ok) throw new Error(filters.error);
      const { csv } = await generateReport(schedule.reportType, filters.filters);

      const enqueueClaim = await prisma.reportScheduleRun.updateMany({
        where: { scheduleId: schedule.id, scheduledFor, status: "QUEUED" },
        data: { status: "ENQUEUEING", csv, error: null },
      });
      if (enqueueClaim.count !== 1) {
        logger.info({ scheduleId: schedule.id, scheduledFor }, "[ReportWorker] schedule run enqueue already claimed");
        continue;
      }

      try {
        await prisma.reportScheduleRunRecipient.createMany({
          data: recipients.map((recipient, i) => ({
            runId: claimedRun.id,
            recipient,
            jobId: `scheduled-report-${schedule.id}-${scheduledFor.getTime()}-${i}`,
            idempotencyKey: `scheduled-report-${schedule.id}-${scheduledFor.getTime()}-${i}`,
          })),
          skipDuplicates: true,
        });
      } catch (err) {
        if (!isUniqueConstraintError(err)) throw err;
      }

      const recipientJobs = await prisma.reportScheduleRunRecipient.findMany({
        where: { runId: claimedRun.id, status: { in: ["PENDING", "FAILED"] } },
        select: { id: true, jobId: true },
        orderBy: { createdAt: "asc" },
      });

      const enqueueAttempt = Date.now();
      const jobs = recipientJobs.map((recipient) => ({
        name: "scheduled_report",
        data: { recipientId: recipient.id },
        opts: { jobId: `${recipient.jobId}-${enqueueAttempt}` },
      }));
      if (jobs.length === 0) {
        await completeEnqueuedRun(schedule, scheduledFor);
        logger.info({ scheduleId: schedule.id, scheduledFor }, "[ReportWorker] schedule run had no pending recipient jobs; advanced");
        continue;
      }
      await emailQueue.addBulk(jobs);
      enqueuedToQueue = true;

      const enqueued = await prisma.reportScheduleRun.updateMany({
        where: { scheduleId: schedule.id, scheduledFor, status: "ENQUEUEING" },
        data: { status: "ENQUEUED", error: null },
      });
      if (enqueued.count !== 1) throw new Error("Report run enqueue marker was not updated");

      const nextRunAt = calcNextRun(schedule, scheduledFor);
      await prisma.$transaction([
        prisma.reportScheduleRun.updateMany({
          where: { scheduleId: schedule.id, scheduledFor, status: "ENQUEUED" },
          data: { status: "COMPLETED", completedAt: new Date(), error: null },
        }),
        prisma.reportSchedule.updateMany({
          where: { id: schedule.id, isActive: true, nextRunAt: scheduledFor },
          data:  { lastRunAt: scheduledFor, nextRunAt },
        }),
      ]);

      logger.info({ scheduleId: schedule.id, scheduledFor, nextRunAt }, "[ReportWorker] schedule advanced");
    } catch (err) {
      await prisma.reportScheduleRun.updateMany({
        where: { scheduleId: schedule.id, scheduledFor, status: { not: "COMPLETED" } },
        data: enqueuedToQueue
          ? { status: "ENQUEUED", error: errorMessage(err) }
          : { status: "FAILED", error: errorMessage(err) },
      }).catch((updateErr) =>
        logger.error({ err: updateErr, scheduleId: schedule.id, scheduledFor }, "[ReportWorker] failed to mark schedule run failed"),
      );
      logger.error({ err, scheduleId: schedule.id }, "[ReportWorker] schedule execution failed");
    }
  }
}

export function startReportWorker(): NodeJS.Timeout {
  logger.info("[ReportWorker] started — polling every 5 minutes");

  // Run once at startup to catch any missed schedules
  runDueSchedules().catch((err) =>
    logger.error({ err }, "[ReportWorker] initial run failed"),
  );

  return setInterval(() => {
    runDueSchedules().catch((err) =>
      logger.error({ err }, "[ReportWorker] poll failed"),
    );
  }, POLL_INTERVAL_MS);
}
