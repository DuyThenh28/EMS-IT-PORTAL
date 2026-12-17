import { Worker } from "bullmq";
import { prisma } from "../lib/prisma";
import { logger } from "../lib/logger";
import { botReconcilerQueue } from "../lib/queue";
import { processBotEventById, processBotRateLimitGateById, safeEnqueue } from "../services/bot.service";
import { positiveIntEnv } from "../lib/bot-security";

const redisConnection = {
  url: process.env.REDIS_URL || "redis://localhost:6379",
  maxRetriesPerRequest: null,
  enableReadyCheck: false,
  lazyConnect: true,
};

const MAX_EVENT_ATTEMPTS = positiveIntEnv("BOT_MAX_ATTEMPTS", 3);
const MAX_SIDE_EFFECT_ATTEMPTS = positiveIntEnv("BOT_SIDE_EFFECT_MAX_ATTEMPTS", 3);
const PENDING_ENQUEUE_AFTER_MS = 30_000;
const RATE_LIMIT_PENDING_AFTER_MS = 30_000;
const BATCH_SIZE = 50;

async function reconcileSideEffects(now: Date) {
  const stalePending = await prisma.botSideEffect.findMany({
    where: {
      status: "pending",
      attempts: { lt: MAX_SIDE_EFFECT_ATTEMPTS },
      createdAt: { lt: new Date(now.getTime() - PENDING_ENQUEUE_AFTER_MS) },
    },
    select: { id: true },
    take: BATCH_SIZE,
    orderBy: { createdAt: "asc" },
  });
  for (const effect of stalePending) await safeEnqueue(effect.id);

  await prisma.botSideEffect.updateMany({
    where: { status: "processing", leaseUntil: { lt: now }, attempts: { lt: MAX_SIDE_EFFECT_ATTEMPTS } },
    data:  { status: "pending", processorId: null, leaseUntil: null },
  });
  await prisma.botSideEffect.updateMany({
    where: {
      OR: [
        { status: "processing", leaseUntil: { lt: now }, attempts: { gte: MAX_SIDE_EFFECT_ATTEMPTS } },
        { status: "pending", attempts: { gte: MAX_SIDE_EFFECT_ATTEMPTS } },
      ],
    },
    data: { status: "failed", processorId: null, leaseUntil: null },
  });
}

async function reconcileInboundEvents(now: Date) {
  await prisma.botInboundEvent.updateMany({
    where: { status: "processing", leaseUntil: { lt: now }, attemptCount: { lt: MAX_EVENT_ATTEMPTS } },
    data:  { status: "error", processorId: null, leaseUntil: null },
  });
  await prisma.botInboundEvent.updateMany({
    where: { status: "processing", leaseUntil: { lt: now }, attemptCount: { gte: MAX_EVENT_ATTEMPTS } },
    data:  { status: "failed", processorId: null, leaseUntil: null },
  });
  await prisma.botInboundEvent.updateMany({
    where: { status: "rate_limit_checking", leaseUntil: { lt: now } },
    data:  { status: "rate_limit_pending", processorId: null, leaseUntil: null },
  });
  const rateLimitPendingEvents = await prisma.botInboundEvent.findMany({
    where: { status: "rate_limit_pending", receivedAt: { lt: new Date(now.getTime() - RATE_LIMIT_PENDING_AFTER_MS) } },
    select: { id: true },
    take: BATCH_SIZE,
    orderBy: { receivedAt: "asc" },
  });
  for (const event of rateLimitPendingEvents) {
    await processBotRateLimitGateById(event.id).catch((err) => logger.warn({ err, eventId: event.id }, "[BotReconciler] rate-limit gate retry failed"));
  }
  await prisma.botInboundEvent.updateMany({
    where: { status: "error", attemptCount: { lt: MAX_EVENT_ATTEMPTS } },
    data:  { status: "received", processorId: null, leaseUntil: null },
  });
  await prisma.botInboundEvent.updateMany({
    where: { status: "error", attemptCount: { gte: MAX_EVENT_ATTEMPTS } },
    data:  { status: "failed", processorId: null, leaseUntil: null },
  });

  const retryEvents = await prisma.botInboundEvent.findMany({
    where: { status: "received", attemptCount: { lt: MAX_EVENT_ATTEMPTS } },
    select: { id: true },
    take: BATCH_SIZE,
    orderBy: { receivedAt: "asc" },
  });
  for (const event of retryEvents) {
    await processBotEventById(event.id).catch((err) => logger.warn({ err, eventId: event.id }, "[BotReconciler] event retry failed"));
  }
}

async function reconcileBot() {
  const now = new Date();
  await reconcileSideEffects(now);
  await reconcileInboundEvents(now);
}

export async function scheduleBotReconciler() {
  await botReconcilerQueue.upsertJobScheduler(
    "bot-reconciler-30s",
    { every: 30_000 },
    { name: "bot_reconcile", data: {} }
  );
}

export function startBotReconcilerWorker() {
  const worker = new Worker(
    "bot-reconciler",
    async (job) => {
      if (job.name !== "bot_reconcile") throw new Error(`[BotReconciler] Unknown job ${job.name}`);
      await reconcileBot();
    },
    { connection: redisConnection, concurrency: 1 }
  );
  worker.on("failed", (job, err) => logger.error({ jobId: job?.id, err: err.message }, "[BotReconciler] Job failed"));
  logger.info("[BotReconciler] Worker started");
  return worker;
}
