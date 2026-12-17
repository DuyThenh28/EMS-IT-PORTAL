import { Prisma } from "@prisma/client";
import { AppError } from "../lib/app-error";
import { prisma } from "../lib/prisma";
import { hashEmail } from "../lib/email-delivery-log";

const STATUSES = new Set(["PENDING", "SENDING", "SENT", "FAILED", "TIMEOUT"]);
const TYPES = new Set([
  "REQUEST_COMPLETION",
  "REQUEST_CLAIM",
  "REQUEST_STATUS_CHANGE",
  "GENERIC_NOTIFICATION",
  "ASSET_MANAGER_APPROVAL",
  "ASSET_IT_APPROVAL",
  "ASSET_EXPORT_NOTIFICATION",
  "ASSET_IMPORT_NOTIFICATION",
]);

export interface EmailDeliveryLogQuery {
  status?: string | null;
  type?: string | null;
  entityType?: string | null;
  entityId?: string | null;
  q?: string | null;
  page?: string | null;
  limit?: string | null;
}

export async function listEmailDeliveryLogs(query: EmailDeliveryLogQuery) {
  const page = parseIntBounded(query.page, 1, 10_000, 1, "page");
  const limit = parseIntBounded(query.limit, 1, 100, 25, "limit");
  const where = buildWhere(query);

  const [data, total, summaryRows] = await prisma.$transaction([
    prisma.emailDeliveryLog.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * limit,
      take: limit,
      select: {
        id: true,
        idempotencyKey: true,
        type: true,
        to: true,
        subject: true,
        entityType: true,
        entityId: true,
        status: true,
        attempt: true,
        statusCode: true,
        error: true,
        requestBodySize: true,
        sentAt: true,
        createdAt: true,
        updatedAt: true,
      },
    }),
    prisma.emailDeliveryLog.count({ where }),
    prisma.emailDeliveryLog.groupBy({
      by: ["status"],
      where,
      orderBy: { status: "asc" },
      _count: { _all: true },
    }),
  ]);

  const summary = Object.fromEntries([...STATUSES].map((status) => [status, 0]));
  for (const row of summaryRows) {
    summary[row.status] = typeof row._count === "object" ? row._count?._all ?? 0 : 0;
  }
  return { data, total, page, limit, summary };
}

function buildWhere(query: EmailDeliveryLogQuery): Prisma.EmailDeliveryLogWhereInput {
  const where: Prisma.EmailDeliveryLogWhereInput = {};
  const status = normalizeEnum(query.status, STATUSES, "status");
  const type = normalizeEnum(query.type, TYPES, "type");
  const entityType = normalizeText(query.entityType, "entityType", 80);
  const entityId = normalizeText(query.entityId, "entityId", 120);
  const q = normalizeText(query.q, "q", 120);

  if (status) where.status = status;
  if (type) where.type = type;
  if (entityType) where.entityType = entityType;
  if (entityId) where.entityId = entityId;
  if (q) {
    const emailHash = q.includes("@") ? hashEmail(q) : "";
    where.OR = [
      { subject: { contains: q, mode: "insensitive" } },
      { type: { contains: q, mode: "insensitive" } },
      { entityId: { contains: q, mode: "insensitive" } },
      { idempotencyKey: { contains: q, mode: "insensitive" } },
      { to: { contains: q, mode: "insensitive" } },
      ...(emailHash ? [{ toHash: emailHash }] : []),
    ];
  }
  return where;
}

function normalizeEnum(value: string | null | undefined, allowed: Set<string>, name: string): string | undefined {
  const normalized = normalizeText(value, name, 80)?.toUpperCase();
  if (!normalized) return undefined;
  if (!allowed.has(normalized)) throw new AppError(`${name} không hợp lệ`, 400);
  return normalized;
}

function normalizeText(value: string | null | undefined, name: string, max: number): string | undefined {
  const trimmed = value?.trim();
  if (!trimmed) return undefined;
  if (trimmed.length > max) throw new AppError(`${name} quá dài`, 400);
  return trimmed;
}

function parseIntBounded(value: string | null | undefined, min: number, max: number, fallback: number, name: string): number {
  if (!value) return fallback;
  if (!/^\d+$/.test(value)) throw new AppError(`${name} phải là số nguyên`, 400);
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < min || parsed > max) {
    throw new AppError(`${name} phải nằm trong khoảng ${min}-${max}`, 400);
  }
  return parsed;
}
