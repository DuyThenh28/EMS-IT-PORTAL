import crypto from "crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import { logger } from "./logger";

export type EmailDeliveryStatus = "PENDING" | "SENDING" | "SENT" | "FAILED" | "TIMEOUT";

export type EmailDeliveryType =
  | "REQUEST_COMPLETION"
  | "REQUEST_CLAIM"
  | "REQUEST_STATUS_CHANGE"
  | "APPROVAL_REQUEST"
  | "GENERIC_NOTIFICATION"
  | "ASSET_MANAGER_APPROVAL"
  | "ASSET_IT_APPROVAL"
  | "ASSET_EXPORT_NOTIFICATION"
  | "ASSET_IMPORT_NOTIFICATION";

export interface EmailDeliveryMeta {
  idempotencyKey?: string;
  type: EmailDeliveryType;
  to: string;
  subject: string;
  entityType?: string;
  entityId?: string;
  requestBodySize?: number;
}

const SENDING_STALE_MS = 30 * 60 * 1000;

export class EmailDeliveryClaimError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "EmailDeliveryClaimError";
  }
}

export function maskEmail(email: string): string {
  const value = email.trim().toLowerCase();
  const [local, domain] = value.split("@");
  if (!local || !domain) return "***";
  const prefix = local.slice(0, Math.min(2, local.length));
  return `${prefix}${"*".repeat(Math.max(1, local.length - prefix.length))}@${domain}`;
}

export function hashEmail(email: string): string {
  return crypto.createHash("sha256").update(email.trim().toLowerCase()).digest("hex");
}

export function classifyDeliveryError(error: unknown): { status: EmailDeliveryStatus; statusCode?: number; message: string } {
  const message = error instanceof Error ? error.message : String(error);
  const statusCode = Number(message.match(/\b(?:responded with|response status)\s+(\d{3})\b/i)?.[1]);
  return {
    status: /time(?:d)?\s*out|timeout/i.test(message) ? "TIMEOUT" : "FAILED",
    statusCode: Number.isFinite(statusCode) ? statusCode : undefined,
    message: truncate(message, 1000),
  };
}

export function deliveryKey(meta: EmailDeliveryMeta): string {
  const explicit = meta.idempotencyKey?.trim();
  if (explicit) return explicit;
  return `auto:${meta.type}:${Date.now()}:${crypto.randomUUID()}`;
}

export async function withEmailDeliveryLog(meta: EmailDeliveryMeta, send: () => Promise<void>): Promise<void> {
  const idempotencyKey = deliveryKey(meta);
  const logData = {
    type: meta.type,
    to: maskEmail(meta.to),
    toHash: hashEmail(meta.to),
    subject: truncate(meta.subject, 300),
    entityType: meta.entityType,
    entityId: meta.entityId,
    requestBodySize: meta.requestBodySize,
  };

  const claimed = await claimEmailDelivery(idempotencyKey, logData);
  if (claimed === "DUPLICATE_SENT") {
    logger.info({ idempotencyKey, type: meta.type, claim: claimed }, "Skipped duplicate email delivery handoff");
    return;
  }
  if (claimed !== "CLAIMED") {
    throw new EmailDeliveryClaimError(`Email delivery ${claimed} for idempotencyKey ${idempotencyKey}`);
  }

  try {
    await send();
    await prisma.emailDeliveryLog.upsert({
      where: { idempotencyKey },
      create: { idempotencyKey, ...logData, status: "SENT", sentAt: new Date() },
      update: { status: "SENT", statusCode: null, error: null, sentAt: new Date() },
    });
  } catch (err) {
    const failure = classifyDeliveryError(err);
    await prisma.emailDeliveryLog.upsert({
      where: { idempotencyKey },
      create: {
        idempotencyKey,
        ...logData,
        status: failure.status,
        statusCode: failure.statusCode,
        error: failure.message,
      },
      update: { status: failure.status, statusCode: failure.statusCode, error: failure.message },
    });
    throw err;
  }
}

type EmailDeliveryClaim = "CLAIMED" | "DUPLICATE_SENT" | "DUPLICATE_INFLIGHT" | "PREVIOUS_FAILURE" | "STALE_TIMEOUT";

async function claimEmailDelivery(
  idempotencyKey: string,
  logData: Omit<EmailDeliveryMeta, "idempotencyKey" | "to"> & { to: string; toHash: string },
): Promise<EmailDeliveryClaim> {
  try {
    await prisma.emailDeliveryLog.create({
      data: { idempotencyKey, ...logData, status: "SENDING" },
    });
    return "CLAIMED";
  } catch (err) {
    if (!(err instanceof Prisma.PrismaClientKnownRequestError) || err.code !== "P2002") {
      throw err;
    }
  }

  return prisma.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<Array<{ status: string; updatedAt: Date }>>`
      SELECT "status", "updatedAt"
      FROM "email_delivery_logs"
      WHERE "idempotencyKey" = ${idempotencyKey}
      FOR UPDATE
    `;
    const row = rows[0];
    const status = row?.status;
    if (!row) {
      try {
        await tx.emailDeliveryLog.create({
          data: { idempotencyKey, ...logData, status: "SENDING" },
        });
        return "CLAIMED";
      } catch (err) {
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") return "DUPLICATE_INFLIGHT";
        throw err;
      }
    }
    if (status === "SENT") return "DUPLICATE_SENT";
    if (status === "FAILED" || status === "TIMEOUT") return "PREVIOUS_FAILURE";
    if (status === "SENDING") {
      const updatedAt = row?.updatedAt instanceof Date ? row.updatedAt.getTime() : 0;
      if (Date.now() - updatedAt <= SENDING_STALE_MS) return "DUPLICATE_INFLIGHT";
      await tx.$executeRaw`
        UPDATE "email_delivery_logs"
        SET
          "type" = ${logData.type},
          "to" = ${logData.to},
          "toHash" = ${logData.toHash},
          "subject" = ${logData.subject},
          "entityType" = ${logData.entityType ?? null},
          "entityId" = ${logData.entityId ?? null},
          "requestBodySize" = ${logData.requestBodySize ?? null},
          "status" = 'SENDING',
          "statusCode" = NULL,
          "error" = NULL,
          "attempt" = "attempt" + 1,
          "updatedAt" = CURRENT_TIMESTAMP
        WHERE "idempotencyKey" = ${idempotencyKey}
      `;
      return "CLAIMED";
    }
    if (status !== "PENDING") return "DUPLICATE_INFLIGHT";

    await tx.$executeRaw`
      UPDATE "email_delivery_logs"
      SET
        "type" = ${logData.type},
        "to" = ${logData.to},
        "toHash" = ${logData.toHash},
        "subject" = ${logData.subject},
        "entityType" = ${logData.entityType ?? null},
        "entityId" = ${logData.entityId ?? null},
        "requestBodySize" = ${logData.requestBodySize ?? null},
        "status" = 'SENDING',
        "statusCode" = NULL,
        "error" = NULL,
        "attempt" = "attempt" + 1,
        "updatedAt" = CURRENT_TIMESTAMP
      WHERE "idempotencyKey" = ${idempotencyKey}
    `;
    return "CLAIMED";
  });
}

function truncate(value: string, max: number): string {
  if (value.length <= max) return value;
  if (max <= 3) return ".".repeat(max);
  return value.slice(0, max - 3) + "...";
}
