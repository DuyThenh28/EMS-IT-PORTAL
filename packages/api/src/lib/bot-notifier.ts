import { prisma } from "./prisma";
import { logger } from "./logger";
import { botReplyQueue } from "./queue";

async function safeEnqueueNotification(sideEffectId: string): Promise<boolean> {
  const effect = await prisma.botSideEffect.findUnique({
    where:  { id: sideEffectId },
    select: { id: true, status: true, attempts: true },
  });
  if (!effect || effect.status !== "pending") return true;
  const jobId = `${sideEffectId}:attempt:${effect.attempts + 1}`;
  try {
    await botReplyQueue.add("bot_reply", { sideEffectId }, {
      jobId,
      attempts: 1,
      removeOnComplete: true,
      removeOnFail: true,
    });
    return true;
  } catch (err) {
    if (err instanceof Error && /(?:already exists|duplicat)/i.test(err.message)) return true;
    logger.warn({ err, sideEffectId }, "[BotNotifier] enqueue failed");
    return false;
  }
}

export async function sendBotNotification(
  requestId: string,
  type: string,
  text: string,
): Promise<void> {
  const request = await prisma.request.findUnique({
    where: { id: requestId },
    select: { botInboundEventId: true },
  });
  if (!request?.botInboundEventId) return;

  const event = await prisma.botInboundEvent.findUnique({
    where: { id: request.botInboundEventId },
    select: { channel: true, senderId: true, payload: true },
  });
  if (!event) return;

  const payload = event.payload as Record<string, unknown> | null;
  const conversationId = typeof payload?.conversationId === "string" ? payload.conversationId : null;
  const replyTo = event.channel === "ZALO" ? event.senderId : null;

  const idempotencyKey = `bot_notify:${type}:${requestId}`;
  try {
    const sideEffect = await prisma.botSideEffect.upsert({
      where: { idempotencyKey },
      create: {
        idempotencyKey,
        requestId,
        channel: event.channel,
        type,
        payload: { replyText: text, conversationId, replyTo },
        status: "pending",
      },
      update: {},
    });
    await safeEnqueueNotification(sideEffect.id);
  } catch (err) {
    logger.warn({ err, requestId, type }, "[BotNotifier] push notification failed");
  }
}
