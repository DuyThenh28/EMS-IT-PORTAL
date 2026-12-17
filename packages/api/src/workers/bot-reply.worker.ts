import crypto from "crypto";
import { Worker } from "bullmq";
import { prisma } from "../lib/prisma";
import { logger } from "../lib/logger";
import { positiveIntEnv, signTeamsReplyBody } from "../lib/bot-security";
import { sendZaloTextMessage } from "../lib/zalo";

const redisConnection = {
  url: process.env.REDIS_URL || "redis://localhost:6379",
  maxRetriesPerRequest: null,
  enableReadyCheck: false,
  lazyConnect: true,
};

const MAX_ATTEMPTS = positiveIntEnv("BOT_SIDE_EFFECT_MAX_ATTEMPTS", 3);
const BOT_REPLY_LEASE_MS = positiveIntEnv("BOT_REPLY_LEASE_MS", 600_000);

type ReplyPayload = {
  replyText?: unknown;
  conversationId?: unknown;
  replyTo?: unknown;
};

function sanitizeError(err: unknown): string {
  return (err instanceof Error ? err.message : String(err)).slice(0, 500);
}

function payloadText(payload: unknown): string {
  const value = (payload as ReplyPayload | null)?.replyText;
  if (typeof value !== "string" || !value.trim()) throw new Error("Bot reply payload missing replyText");
  return value.slice(0, 2000);
}

async function sendTeamsReply(sideEffectId: string, payload: ReplyPayload): Promise<void> {
  const url = process.env.BOT_TEAMS_REPLY_WEBHOOK_URL?.trim();
  if (!url) throw new Error("BOT_TEAMS_REPLY_WEBHOOK_URL is not configured");
  const conversationId = typeof payload.conversationId === "string" ? payload.conversationId.trim() : "";
  if (!conversationId) throw new Error("Teams reply missing conversationId");
  const body = JSON.stringify({
    clientTraceId: sideEffectId,
    conversationId,
    replyText: payloadText(payload),
  });
  const sig = signTeamsReplyBody(body);
  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Bot-Reply-Timestamp": sig.timestamp,
      "X-Bot-Reply-Signature": sig.signature,
    },
    body,
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`Teams reply PA flow ${res.status}: ${text.slice(0, 200)}`);
  }
}

async function sendN8nReply(sideEffectId: string, payload: ReplyPayload): Promise<void> {
  const url = process.env.BOT_N8N_REPLY_WEBHOOK_URL?.trim();
  if (!url) throw new Error("BOT_N8N_REPLY_WEBHOOK_URL is not configured");
  const conversationId = typeof payload.conversationId === "string" ? payload.conversationId.trim() : "";
  const body = JSON.stringify({
    clientTraceId: sideEffectId,
    conversationId: conversationId || null,
    replyText: payloadText(payload),
  });
  const sig = signTeamsReplyBody(body);
  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Bot-Reply-Timestamp": sig.timestamp,
      "X-Bot-Reply-Signature": sig.signature,
    },
    body,
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`n8n reply webhook ${res.status}: ${text.slice(0, 200)}`);
  }
}

async function sendBotReply(sideEffect: { id: string; channel: string; payload: unknown }) {
  const payload = sideEffect.payload as ReplyPayload;
  if (sideEffect.channel === "TEAMS") {
    await sendTeamsReply(sideEffect.id, payload);
    return;
  }
  if (sideEffect.channel === "ZALO") {
    const replyTo = typeof payload.replyTo === "string" ? payload.replyTo.trim() : "";
    if (!replyTo) throw new Error("Zalo reply missing replyTo");
    await sendZaloTextMessage(replyTo, payloadText(payload));
    return;
  }
  if (sideEffect.channel === "N8N") {
    await sendN8nReply(sideEffect.id, payload);
    return;
  }
  throw new Error(`Unsupported bot channel: ${sideEffect.channel}`);
}

async function processReply(sideEffectId: string) {
  const processorId = crypto.randomUUID();
  const claimed = await prisma.botSideEffect.updateMany({
    where: { id: sideEffectId, status: "pending", attempts: { lt: MAX_ATTEMPTS } },
    data: {
      status: "processing",
      attempts: { increment: 1 },
      processorId,
      lastAttemptAt: new Date(),
      leaseUntil: new Date(Date.now() + BOT_REPLY_LEASE_MS),
    },
  });
  if (claimed.count === 0) return;

  const sideEffect = await prisma.botSideEffect.findUnique({
    where: { id: sideEffectId },
    select: { id: true, channel: true, payload: true, attempts: true },
  });
  if (!sideEffect) return;

  try {
    await sendBotReply(sideEffect);
    await prisma.botSideEffect.updateMany({
      where: { id: sideEffectId, status: "processing", processorId },
      data: { status: "sent", sentAt: new Date(), processorId: null, leaseUntil: null, lastError: null },
    });
  } catch (err) {
    const exhausted = sideEffect.attempts >= MAX_ATTEMPTS;
    await prisma.botSideEffect.updateMany({
      where: { id: sideEffectId, status: "processing", processorId },
      data: {
        status: exhausted ? "failed" : "pending",
        processorId: null,
        leaseUntil: null,
        lastError: sanitizeError(err),
      },
    });
    logger.warn({ err, sideEffectId, exhausted }, "[BotReply] send failed");
  }
}

export function startBotReplyWorker() {
  const worker = new Worker(
    "bot-reply",
    async (job) => {
      const sideEffectId = job.data?.sideEffectId;
      if (typeof sideEffectId !== "string" || !sideEffectId) throw new Error("Invalid bot reply job data");
      await processReply(sideEffectId);
    },
    { connection: redisConnection, concurrency: 5 }
  );

  worker.on("failed", (job, err) => logger.error({ jobId: job?.id, err: err.message }, "[BotReply] Job failed"));
  worker.on("completed", (job) => logger.info({ jobId: job.id }, "[BotReply] Job completed"));
  logger.info("[BotReply] Worker started");
  return worker;
}
