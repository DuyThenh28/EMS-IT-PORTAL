import jwt from "jsonwebtoken";
import { prisma } from "../lib/prisma";
import { AppError } from "../lib/app-error";

const CSAT_TOKEN_TTL_DAYS = 7;

function getCsatSecret(): string {
  const s = process.env.NEXTAUTH_SECRET;
  if (!s) throw new Error("NEXTAUTH_SECRET must be set to generate CSAT tokens");
  return s;
}

export function generateCsatToken(requestId: string, requesterId: string): string {
  return jwt.sign({ requestId, requesterId }, getCsatSecret(), { expiresIn: `${CSAT_TOKEN_TTL_DAYS}d` });
}

export function verifyCsatToken(token: string): { requestId: string; requesterId: string } {
  const secret = getCsatSecret();
  try {
    const payload = jwt.verify(token, secret, { algorithms: ["HS256"] });
    if (
      typeof payload !== "object" || payload === null ||
      typeof (payload as any).requestId !== "string" ||
      typeof (payload as any).requesterId !== "string"
    ) {
      throw new Error("invalid payload");
    }
    return payload as { requestId: string; requesterId: string };
  } catch {
    throw new AppError("Link phản hồi không hợp lệ hoặc đã hết hạn", 400);
  }
}

export async function submitCsat(token: string, score: number, comment?: string) {
  if (!Number.isInteger(score) || score < 1 || score > 5) {
    throw new AppError("Score phải là số nguyên từ 1 đến 5", 400);
  }
  const { requestId, requesterId } = verifyCsatToken(token);

  const request = await prisma.request.findUnique({
    where:  { id: requestId },
    select: { id: true, status: true, requesterId: true },
  });
  if (!request) throw new AppError("Request not found", 404);
  // Verify token belongs to the actual requester — prevents one user's token from rating another request
  if (request.requesterId !== requesterId) throw new AppError("Token không hợp lệ", 403);
  if (request.status !== "RESOLVED" && request.status !== "CLOSED") {
    throw new AppError("Request chưa được xử lý xong", 400);
  }

  return prisma.csatResponse.upsert({
    where:  { requestId },
    create: { requestId, score, comment: comment ?? null },
    update: { score, comment: comment ?? null },
  });
}

export async function getCsatSummary(opts: { from?: Date; to?: Date; departmentId?: string }) {
  const where: Record<string, unknown> = {};
  if (opts.from || opts.to) {
    where.submittedAt = {};
    if (opts.from) (where.submittedAt as any).gte = opts.from;
    if (opts.to)   (where.submittedAt as any).lte = opts.to;
  }

  if (opts.departmentId) {
    where.request = { departmentId: opts.departmentId };
  }

  const filtered = await prisma.csatResponse.findMany({
    where,
    include: { request: { select: { departmentId: true } } },
  });

  const total = filtered.length;
  const satisfied = filtered.filter((r) => r.score >= 4).length;
  const avg = total ? filtered.reduce((s, r) => s + r.score, 0) / total : 0;

  return {
    total,
    satisfied,
    csatPct: total ? Math.round((satisfied / total) * 100) : 0,
    avgScore: Math.round(avg * 10) / 10,
    distribution: [1, 2, 3, 4, 5].map((s) => ({
      score: s,
      count: filtered.filter((r) => r.score === s).length,
    })),
  };
}
