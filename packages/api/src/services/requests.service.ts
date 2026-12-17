import { z } from "zod";
import { prisma } from "../lib/prisma";
import { logger } from "../lib/logger";
import { generateRequestMeta } from "../lib/ai";
import { emailQueue, slaQueue, workflowQueue } from "../lib/queue";
import { logAudit } from "../lib/audit";
import { notify, notifyAll } from "../lib/notifier";
import { validateTransition } from "../lib/state-machine";
import { addBusinessMinutes, remainingBusinessMinutes, getSlaResolveHours, getSlaRespondHours } from "../lib/business-hours";
import { DEFAULT_SLA_POLICY } from "./sla-policy.service";
import { getThirtyDaysAgo } from "../lib/date-utils";

/** Convert SLA hours to business-minutes deadline from `from`. */
function addSlaHours(from: Date, hours: number): Date {
  return addBusinessMinutes(from, Math.round(hours * 60));
}

function remainingMs(now: Date, deadline: Date): number {
  return Math.max(0, deadline.getTime() - now.getTime());
}
import { runAutomationRules } from "../lib/automation-engine";
import { generateUniqueLookupPhrase } from "../lib/lookup-phrase";
import { activeCatalogItemWhere } from "../lib/catalog-item";
import {
  createRequestSchema, completeRequestSchema, publicRequestSchema, paginationSchema,
  STATUS_VALUES, CATEGORY_VALUES, PRIORITY_VALUES, canonicalEmail, isAllowedInternalEmail,
} from "../schemas";
import { AppError } from "../lib/app-error";
import { Prisma } from "@prisma/client";
import crypto from "crypto";
import jwt from "jsonwebtoken";
import { canClaimRequest, canViewRequest } from "../lib/request-authz";
import { canAcceptResolvedRequest, canCloseRequest, isAdminRole } from "../lib/request-close-policy";
import { normalizeDepartmentId, resolveFirstDepartmentId } from "../lib/request-department";
import { resolveRequesterEmployeeChain } from "../lib/employee-supervisor";
import { orgIdToDeptId, resolvePhongDeptId } from "../lib/asset-org-department";
import { validateCatalogFormData } from "../lib/request-form-data";
import { isAgentRole, normalizeRole } from "../lib/roles";
import { getDescendantDepartmentIds, getDepartmentFamilyIds } from "./users.service";
import { attachmentUrlsMatch, claimPendingUpload, commitUploadFinalization, createUploadFinalization, rollbackPendingUpload, type UploadClaim } from "../lib/upload-lifecycle";
import { requestBodyFingerprint } from "../lib/request-idempotency";
import { redis } from "../lib/redis";
import { buildRequestGraph } from "../lib/request-relationship-graph";
import { canAssignRequestToUser } from "../lib/request-assignment-policy";
import { generateApprovalToken } from "./approval-token.service";
import { sendBotNotification } from "../lib/bot-notifier";

const VALID_STATUSES = new Set<string>(STATUS_VALUES);
const VALID_CATEGORIES = new Set<string>(CATEGORY_VALUES);
const VALID_PRIORITIES = new Set<string>(PRIORITY_VALUES);

// BullMQ uses 32-bit signed int for delay — max ~24.8 days
const BULLMQ_MAX_DELAY_MS = 2_147_483_647;
const PUBLIC_TRACK_TOKEN_TTL_DAYS = 7;
const PUBLIC_TRACK_LINK_WINDOW_MS = 5 * 60 * 1000;
const SLA_ESCALATION_DELAY_MS = 2 * 60 * 60 * 1000;
const REQUEST_DEDUPE_WINDOW_MS = 5 * 60 * 1000;
const REQUEST_DEDUPE_LOCK_MS = 30 * 1000;
const REQUEST_DEDUPE_LOCK_RENEW_MS = Math.floor(REQUEST_DEDUPE_LOCK_MS / 2);
const REQUEST_DEDUPE_REDIS_TIMEOUT_MS = 300;
const PUBLIC_INTAKE_USER_EMAIL = "public-intake@system.local";
const PUBLIC_INTAKE_USER_NAME = "Public Intake";
const PUBLIC_INTAKE_DEPARTMENT_SLUG = (process.env.PUBLIC_INTAKE_DEPARTMENT_SLUG ?? "IT").trim();
const PUBLIC_REQUEST_PRIORITY = "MEDIUM";
const jobPart = (value: string) => Buffer.from(value, "utf8").toString("base64url");
const JOB_SCOPE = [process.env.APP_NAME ?? "ctd-ems", process.env.NODE_ENV ?? "development"].map(jobPart).join("-");
const publicLookupPaginationSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

type BotRequestSource = "TEAMS" | "TEAMS_PUBLIC" | "ZALO" | "N8N";

interface BotRequestCoreInput {
  source: BotRequestSource;
  requesterId?: string;
  publicRequesterEmail?: string | null;
  publicRequesterName?: string | null;
  title?: string | null;
  description: string;
  category?: string | null;
  priority?: string | null;
  botInboundEventId: string;
  targetDepartmentId?: string | null;
}

const FULL_REQUEST_INCLUDE = {
  requester: { select: { id: true, name: true, email: true, notifPref: true } },
  assignee: { select: { id: true, name: true, email: true, notifPref: true } },
  attachments: true,
  department: { select: { id: true, slug: true, displayName: true } },
  catalogItem: { select: { id: true, name: true, slug: true } },
  approvals: { select: { id: true, status: true }, orderBy: { createdAt: "desc" as const }, take: 1 },
  steps: {
    select: {
      id: true, order: true, title: true, status: true, assigneeId: true,
      assignee: { select: { id: true, name: true, email: true } },
      assignees: { select: { id: true, name: true, email: true } },
    },
    orderBy: { order: "asc" as const },
  },
} as const;

function normText(value: string) {
  return value.trim().replace(/\s+/g, " ").toLowerCase();
}

function normPhoneForDedupe(value: string | null | undefined) {
  const normalized = value?.replace(/[^\d+]/g, "").replace(/^00/, "+").trim();
  return normalized || null;
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Redis timeout")), ms);
    promise.then(
      (value) => { clearTimeout(timer); resolve(value); },
      (err) => { clearTimeout(timer); reject(err); }
    );
  });
}

async function redisDedupeCommand<T>(op: () => Promise<T>): Promise<T> {
  try {
    return await withTimeout(op(), REQUEST_DEDUPE_REDIS_TIMEOUT_MS);
  } catch (err) {
    logger.warn({ err: err instanceof Error ? err.message : String(err) }, "[RequestDedupe] Redis unavailable");
    throw new AppError("Không thể đảm bảo chống trùng yêu cầu, vui lòng thử lại", 503);
  }
}

async function requestDedupeKey(kind: "auth" | "public", principal: string, payload: unknown) {
  const [{ bucket }] = await prisma.$queryRaw<Array<{ bucket: bigint }>>`
    SELECT FLOOR(EXTRACT(EPOCH FROM NOW()) * 1000 / ${REQUEST_DEDUPE_WINDOW_MS})::bigint AS bucket
  `;
  return `v1:${requestBodyFingerprint({ kind, principal, bucket: bucket.toString(), payload })}`;
}

async function lockRequestDedupe(tx: Prisma.TransactionClient, dedupeKey: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${dedupeKey}, 0))`;
}

async function withRequestDedupeLock<T>(dedupeKey: string, fn: () => Promise<T>): Promise<T> {
  const key = `request:dedupe-lock:${dedupeKey}`;
  const owner = crypto.randomUUID();
  const locked = await redisDedupeCommand(() => redis.set(key, owner, "PX", REQUEST_DEDUPE_LOCK_MS, "NX"));
  if (locked !== "OK") throw new AppError("Yêu cầu tương tự đang được xử lý, vui lòng thử lại sau", 409);
  const renew = setInterval(() => {
    redisDedupeCommand(() => redis.eval(
      "if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('PEXPIRE', KEYS[1], ARGV[2]) end; return 0",
      1,
      key,
      owner,
      String(REQUEST_DEDUPE_LOCK_MS)
    )).catch((err) => logger.warn({ err }, "[RequestDedupe] lock renew failed"));
  }, REQUEST_DEDUPE_LOCK_RENEW_MS);
  renew.unref();
  try {
    return await fn();
  } finally {
    clearInterval(renew);
    await redisDedupeCommand(() => redis.eval(
      "if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) end; return 0",
      1,
      key,
      owner
    )).catch((err) => logger.warn({ err }, "[RequestDedupe] lock release failed"));
  }
}

async function resolveDedupeHitWithUpload<T extends { attachments: Array<{ url: string }> }>(
  existing: T,
  uploadToken: string | undefined,
  attachments: Array<{ url: string }> | undefined,
  logTag: string
): Promise<T> {
  if (!uploadToken) return existing;
  const duplicateClaim = await claimPendingUpload(uploadToken, attachments ?? []);
  try {
    if (!attachmentUrlsMatch(existing.attachments, attachments ?? [])) {
      throw new AppError("Yêu cầu tương tự đã tồn tại với tệp đính kèm khác", 409);
    }
    return existing;
  } finally {
    await rollbackPendingUpload(duplicateClaim)
      .catch((err) => logger.warn({ err, uploadToken }, `[${logTag}] duplicate upload rollback failed`));
  }
}

function isDedupeConflict(err: unknown) {
  const target = err instanceof Prisma.PrismaClientKnownRequestError ? (err.meta as { target?: unknown } | undefined)?.target : undefined;
  return err instanceof Prisma.PrismaClientKnownRequestError
    && err.code === "P2002"
    && Array.isArray(target)
    && target.includes("dedupeKey");
}

function getTokenSecret(): string {
  const s = process.env.PUBLIC_TRACK_TOKEN_SECRET;
  if (!s || Buffer.byteLength(s, "utf8") < 32) {
    throw new Error("PUBLIC_TRACK_TOKEN_SECRET must be set to at least 32 bytes");
  }
  return s;
}

function generatePublicTrackToken(email: string): string {
  return jwt.sign(
    { purpose: "public_track", email },
    getTokenSecret(),
    { algorithm: "HS256", audience: "public-request-tracking", expiresIn: `${PUBLIC_TRACK_TOKEN_TTL_DAYS}d`, issuer: "ctd-ems" },
  );
}

function verifyPublicTrackToken(token: string): string {
  try {
    const payload = jwt.verify(token, getTokenSecret(), { algorithms: ["HS256"], audience: "public-request-tracking", issuer: "ctd-ems" });
    if (
      typeof payload !== "object" || payload === null ||
      (payload as any).purpose !== "public_track" ||
      typeof (payload as any).email !== "string"
    ) {
      throw new Error("invalid payload");
    }
    return (payload as any).email.trim().toLowerCase();
  } catch {
    throw new AppError("Link tra cứu không hợp lệ hoặc đã hết hạn", 400);
  }
}

async function ensurePublicIntakeUser(tx: Prisma.TransactionClient) {
  return tx.user.upsert({
    where: { email: PUBLIC_INTAKE_USER_EMAIL },
    update: { name: PUBLIC_INTAKE_USER_NAME, role: "USER" },
    create: { id: "public-intake", email: PUBLIC_INTAKE_USER_EMAIL, name: PUBLIC_INTAKE_USER_NAME, role: "USER" },
    select: { id: true },
  });
}

function publicRequestLookupWhere(email: string): Prisma.RequestWhereInput {
  return { source: "PUBLIC", publicRequesterEmail: email };
}

function capBotPriority(value: string | null | undefined): string {
  if (value === "LOW" || value === "MEDIUM" || value === "HIGH") return value;
  return "MEDIUM";
}

function normalizeBotCategory(value: string | null | undefined): string {
  return value && VALID_CATEGORIES.has(value) ? value : "Others";
}

async function resolveSlaDeadlines(
  tx: Prisma.TransactionClient,
  departmentId: string | null,
  priority: string
): Promise<{ slaDeadline: Date; slaRespondDeadline: Date }> {
  const now = new Date();
  const policy = departmentId ? await tx.slaPolicy.findUnique({ where: { departmentId } }) : null;
  const companyPolicy = policy ? null : await tx.companySlaPolicy.findUnique({ where: { id: "company" } });
  const effectivePolicy = policy ?? companyPolicy ?? DEFAULT_SLA_POLICY;
  return {
    slaDeadline: addSlaHours(now, getSlaResolveHours(effectivePolicy, priority)),
    slaRespondDeadline: addSlaHours(now, getSlaRespondHours(effectivePolicy, priority)),
  };
}

async function resolveBoundRequesterDepartment(tx: Prisma.TransactionClient, userId: string): Promise<string> {
  const freshRequester = await tx.user.findUnique({
    where: { id: userId },
    select: { departmentId: true },
  });
  if (!freshRequester) throw new AppError("Người gửi yêu cầu không tồn tại", 400);

  const employeeChain = await resolveRequesterEmployeeChain(userId, tx);
  const requesterPaDeptId = await orgIdToDeptId(employeeChain.requesterEmployee?.orgStructureId, tx);
  const directSupervisorPaDeptId = await orgIdToDeptId(employeeChain.directSupervisor?.orgStructureId, tx);
  const seniorManagerPaDeptId = await orgIdToDeptId(employeeChain.seniorManager?.orgStructureId, tx);
  const paDepartmentId = resolveFirstDepartmentId(requesterPaDeptId, directSupervisorPaDeptId, seniorManagerPaDeptId);
  const departmentId = resolveFirstDepartmentId(
    paDepartmentId,
    freshRequester.departmentId,
    employeeChain.directSupervisor?.user?.departmentId,
  );
  if (!departmentId) throw new AppError("Tài khoản và quản lý cấp 1 chưa được gán phòng ban. Vui lòng liên hệ admin.", 400);
  if (paDepartmentId && freshRequester.departmentId !== paDepartmentId) {
    await tx.user.updateMany({
      where: { id: userId, departmentId: freshRequester.departmentId },
      data: { departmentId: paDepartmentId },
    });
  }
  return departmentId;
}

export async function createBotRequestCore(tx: Prisma.TransactionClient, input: BotRequestCoreInput) {
  const description = input.description.trim();
  if (!description) throw new AppError("Mô tả không được để trống", 400);
  const title = (input.title?.trim() || description.slice(0, 80).trim()).slice(0, 200);
  const category = normalizeBotCategory(input.category);
  const priority = capBotPriority(input.priority);
  const initialStatus = "OPEN";

  let requesterId = input.requesterId ?? "";
  let departmentId: string | null = null;
  let publicRequesterEmail: string | null = null;
  let publicRequesterName: string | null = null;

  if (input.source === "TEAMS_PUBLIC") {
    const publicRequester = await ensurePublicIntakeUser(tx);
    requesterId = publicRequester.id;
    publicRequesterEmail = input.publicRequesterEmail ? canonicalEmail(input.publicRequesterEmail) : null;
    publicRequesterName = input.publicRequesterName?.trim() || publicRequesterEmail || "Teams requester";
    const intakeDepartment = await tx.department.findFirst({
      where: { slug: { equals: PUBLIC_INTAKE_DEPARTMENT_SLUG, mode: "insensitive" } },
      select: { id: true },
    });
    departmentId = normalizeDepartmentId(input.targetDepartmentId) ?? normalizeDepartmentId(intakeDepartment?.id);
  } else {
    if (!requesterId) throw new AppError("Bot identity chưa được liên kết với user nội bộ", 400);
    departmentId = await resolveBoundRequesterDepartment(tx, requesterId);
  }

  if (input.targetDepartmentId && input.source !== "TEAMS_PUBLIC") {
    const targetDept = await tx.department.findUnique({ where: { id: input.targetDepartmentId }, select: { id: true } });
    if (!targetDept) throw new AppError("Phòng ban không tồn tại", 400);
    departmentId = targetDept.id;
  }

  const { slaDeadline, slaRespondDeadline } = await resolveSlaDeadlines(tx, departmentId, priority);

  try {
    const request = await tx.request.create({
      data: {
        title,
        description,
        category,
        priority,
        status: initialStatus,
        source: input.source,
        requesterId,
        publicRequesterEmail,
        publicRequesterName,
        departmentId,
        botInboundEventId: input.botInboundEventId,
        slaDeadline,
        slaRespondDeadline,
      },
      include: FULL_REQUEST_INCLUDE,
    });
    await logAudit(tx, {
      requestId: request.id,
      actorId: requesterId,
      action: "CREATED",
      toValue: initialStatus,
      meta: { source: input.source, botInboundEventId: input.botInboundEventId },
    });
    return request;
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      const existing = await tx.request.findUnique({ where: { botInboundEventId: input.botInboundEventId }, include: FULL_REQUEST_INCLUDE });
      if (existing) return existing;
    }
    throw e;
  }
}

export function scheduleRequestPostCreateHooks(
  request: { id: string; departmentId?: string | null; slaDeadline?: Date | null; slaRespondDeadline?: Date | null },
  logPrefix = "botRequest"
) {
  if (request.slaDeadline) {
    const delay = Math.min(Math.max(0, request.slaDeadline.getTime() - Date.now()), BULLMQ_MAX_DELAY_MS);
    slaQueue.add("sla_check", { requestId: request.id }, { delay, jobId: `sla-${request.id}` })
      .catch((err) => logger.error({ err }, `[${logPrefix}] slaQueue error`));
  }
  if (request.slaRespondDeadline) {
    const delay = Math.min(Math.max(0, request.slaRespondDeadline.getTime() - Date.now()), BULLMQ_MAX_DELAY_MS);
    slaQueue.add("sla_respond_check", { requestId: request.id }, { delay, jobId: `sla-respond-${request.id}` })
      .catch((err) => logger.error({ err }, `[${logPrefix}] slaRespondQueue error`));
  }
  runAutomationRules("REQUEST_CREATED", request.id)
    .catch((err) => logger.error({ err }, `[${logPrefix}] automationRules error`));
  if (request.departmentId) {
    workflowQueue.add("trigger_create", { requestId: request.id, departmentId: request.departmentId })
      .catch((err) => logger.error({ err }, `[${logPrefix}] workflowQueue error`));
  }
}

function isDuplicateJobError(err: unknown) {
  return err instanceof Error && /(?:already exists|duplicat)/i.test(err.message);
}

// ─── List requests ────────────────────────────────────────────────────────────

export async function listRequests(opts: {
  userId: string;
  email?: string | null;
  role: string;
  departmentId?: string | null;
  status?: string | null;
  category?: string | null;
  priority?: string | null;
  assignedToMe?: string | null;
  unassigned?: string | null;
  slaBreached?: string | null;
  search?: string | null;
  page?: number | string;
  limit?: number | string;
}) {
  const rawStatus = opts.status?.trim() ?? "";
  const statusList = rawStatus ? rawStatus.split(",").map(s => s.trim().toUpperCase()).filter(s => s && VALID_STATUSES.has(s)) : [];

  const rawPriority = opts.priority?.trim() ?? "";
  const priorityList = rawPriority ? rawPriority.split(",").map(p => p.trim().toUpperCase()).filter(p => p && VALID_PRIORITIES.has(p)) : [];

  const rawCategory = opts.category?.trim() ?? "";
  const categoryList: string[] = [];
  if (rawCategory) {
    for (const c of rawCategory.split(",")) {
      const trimmed = c.trim().toLowerCase();
      const matched = CATEGORY_VALUES.find((cv) => cv.toLowerCase() === trimmed);
      if (matched) categoryList.push(matched);
    }
  }

  const role = normalizeRole(opts.role);
  const departmentId = normalizeDepartmentId(opts.departmentId);
  const isAgent = isAgentRole(role);
  const isAdmin = isAdminRole(role);

  const thirtyDaysAgo = getThirtyDaysAgo();

  let baseWhere: Record<string, unknown> = {};

  if (isAdmin) {
    // ADMIN / IT: see all requests — no baseWhere restriction.
    // Department filtering (if any) is applied below via andClauses.
  } else if (role === "DEPT_ADMIN") {
    // DEPT_ADMIN: sees all requests targeting their department or any descendant department.
    const deptId = normalizeDepartmentId(opts.departmentId);
    if (deptId) {
      const deptIds = await getDescendantDepartmentIds(deptId);
      baseWhere = { departmentId: { in: deptIds } };
    }
    // If DEPT_ADMIN has no departmentId in session, fall back to showing nothing (safe default).
    else {
      baseWhere = { id: { equals: "__no_match__" } };
    }
  } else if (isAgent) {
    // AGENT: see unassigned in their dept family (ancestors + descendants) + own claims + own created
    // Dùng getDepartmentFamilyIds để bộ phận con thấy được request gán cho phòng cha
    let deptFilter: Record<string, unknown>[] = [];
    if (departmentId) {
      const deptIds = await getDepartmentFamilyIds(departmentId);
      deptFilter = [{ assigneeId: null, departmentId: { in: deptIds } }];
    }
    baseWhere = {
      OR: [
        ...deptFilter,
        { assigneeId: opts.userId },
        { requesterId: opts.userId },
        { steps: { some: { assigneeId: opts.userId } } },
      ],
    };
  } else {
    // USER sees own requests + public requests they submitted with the same email
    const userEmail = opts.email ? canonicalEmail(opts.email) : null;
    if (userEmail) {
      baseWhere = { OR: [{ requesterId: opts.userId }, { publicRequesterEmail: userEmail }] };
    } else {
      baseWhere = { requesterId: opts.userId };
    }
  }

  const andClauses: Record<string, unknown>[] = [];

  if (Object.keys(baseWhere).length) andClauses.push(baseWhere);
  if (statusList.length === 1) andClauses.push({ status: statusList[0] });
  else if (statusList.length > 1) andClauses.push({ status: { in: statusList } });

  if (categoryList.length === 1) andClauses.push({ category: { equals: categoryList[0], mode: "insensitive" } });
  else if (categoryList.length > 1) andClauses.push({ category: { in: categoryList, mode: "insensitive" } });

  if (priorityList.length === 1) andClauses.push({ priority: priorityList[0] });
  else if (priorityList.length > 1) andClauses.push({ priority: { in: priorityList } });

  andClauses.push({
    NOT: {
      status: "CLOSED",
      updatedAt: { lt: thirtyDaysAgo },
    },
  });
  if (isAdmin && opts.departmentId) {
    const rawDeptIds = opts.departmentId.split(",").map(d => normalizeDepartmentId(d)).filter(Boolean) as string[];
    if (rawDeptIds.length > 0) {
      const allDeptIds = (await Promise.all(rawDeptIds.map(d => getDescendantDepartmentIds(d)))).flat();
      andClauses.push({ departmentId: { in: Array.from(new Set(allDeptIds)) } });
    }
  }

  const searchTerm = opts.search?.trim();
  if (searchTerm) {
    andClauses.push({
      OR: [
        { title: { contains: searchTerm, mode: "insensitive" } },
        { publicRequesterName: { contains: searchTerm, mode: "insensitive" } },
        { publicRequesterEmail: { contains: searchTerm, mode: "insensitive" } },
        { requester: { name: { contains: searchTerm, mode: "insensitive" } } },
        { requester: { email: { contains: searchTerm, mode: "insensitive" } } },
        { department: { displayName: { contains: searchTerm, mode: "insensitive" } } },
      ],
    });
  }

  const baseAndClauses = [...andClauses];

  if (opts.assignedToMe === "1") {
    andClauses.push({
      OR: [
        { assigneeId: opts.userId },
        { steps: { some: { assigneeId: opts.userId } } },
      ],
    });
  }
  if (opts.unassigned === "1") {
    andClauses.push({
      assigneeId: null,
      status: { not: "CANCELLED" },
      steps: { none: { assigneeId: { not: null } } },
    });
  }
  if (opts.slaBreached === "1") andClauses.push({
    status: { not: "CANCELLED" },
    OR: [
      { slaBreached: true },
      { status: { in: ["PENDING_APPROVAL", "OPEN", "IN_PROGRESS"] }, slaDeadline: { lte: new Date() } },
    ],
  });

  const where = andClauses.length > 1
    ? { AND: andClauses }
    : andClauses.length === 1 ? andClauses[0] : {};

  const { page, limit } = paginationSchema.parse({ page: opts.page, limit: opts.limit });
  const skip = (page - 1) * limit;

  const baseCountWhere = baseAndClauses.length > 1 ? { AND: baseAndClauses } : baseAndClauses.length === 1 ? baseAndClauses[0] : {};

  const [data, total, countAll, countMine, countUnassigned, countSla] = await prisma.$transaction([
    prisma.request.findMany({
      where,
      include: FULL_REQUEST_INCLUDE,
      orderBy: { createdAt: "desc" },
      take: limit,
      skip,
    }),
    prisma.request.count({ where }),
    prisma.request.count({ where: baseCountWhere }),
    prisma.request.count({ where: { AND: [...baseAndClauses, { OR: [{ assigneeId: opts.userId }, { steps: { some: { assigneeId: opts.userId } } }] }] } }),
    prisma.request.count({ where: { AND: [...baseAndClauses, { assigneeId: null, status: { not: "CANCELLED" }, steps: { none: { assigneeId: { not: null } } } }] } }),
    prisma.request.count({ where: { AND: [...baseAndClauses, { status: { not: "CANCELLED" }, OR: [{ slaBreached: true }, { status: { in: ["PENDING_APPROVAL", "OPEN", "IN_PROGRESS"] }, slaDeadline: { lte: new Date() } }] }] } }),
  ]);
  const augmentedData = await augmentRoomsToRequests(data);

  return { data: augmentedData, total, page, limit, totalPages: Math.ceil(total / limit), counts: { all: countAll, mine: countMine, unassigned: countUnassigned, sla: countSla } };
}

// ─── Augment request with room from Booking ──────────────────────────────

async function augmentRoomsToRequests<T extends { id: string, category: string }>(requests: T[]): Promise<Array<T & { room?: { id: string; name: string } | null }>> {
  const facilityIds = requests.filter(r => r.category === "FACILITIES").map(r => r.id);
  if (facilityIds.length === 0) return requests;

  const bookings = await prisma.booking.findMany({
    where: { id: { in: facilityIds } },
    select: { id: true, room: { select: { id: true, name: true } } },
  });
  const roomMap = new Map(bookings.map((b) => [b.id, b.room]));

  return requests.map((r) => {
    if (r.category === "FACILITIES") {
      return { ...r, room: roomMap.get(r.id) || null };
    }
    return r;
  });
}

// ─── Augment request with phone numbers from AssetEmployee ───────────────────

async function augmentRequestPhones<T extends {
  requester: { email: string } | null;
  assignee: { email: string } | null;
  requesterPhone: string | null;
  publicRequesterEmail?: string | null;
}>(request: T): Promise<T & { requesterPhone: string | null; assigneePhone: string | null; requesterJobTitle: string | null; assigneeJobTitle: string | null }> {
  // For public requests, use publicRequesterEmail for phone lookup (requester.email = public-intake@system.local)
  const requesterLookupEmail = request.publicRequesterEmail || request.requester?.email;
  const emails = [requesterLookupEmail, request.assignee?.email].filter(Boolean) as string[];
  const employees = emails.length
    ? await prisma.assetEmployee.findMany({
      where: { businessEmail: { in: emails, mode: "insensitive" } },
      select: { businessEmail: true, mobilePhone: true, jobTitle: true },
    })
    : [];
  const empByEmail = new Map(employees.map((e) => [e.businessEmail?.toLowerCase(), e]));
  const reqEmp = requesterLookupEmail ? empByEmail.get(requesterLookupEmail.toLowerCase()) : null;
  const assEmp = request.assignee?.email ? empByEmail.get(request.assignee.email.toLowerCase()) : null;
  return {
    ...request,
    requesterPhone: request.requesterPhone ?? (reqEmp?.mobilePhone ?? null),
    assigneePhone: assEmp?.mobilePhone ?? null,
    requesterJobTitle: reqEmp?.jobTitle ?? null,
    assigneeJobTitle: assEmp?.jobTitle ?? null,
  };
}

// ─── Get single request ───────────────────────────────────────────────────────

export async function getRequest(id: string, userId: string, role: string, departmentId?: string, userEmail?: string) {
  const normalizedRole = normalizeRole(role);
  const request = await prisma.request.findUnique({
    where: { id },
    include: {
      ...FULL_REQUEST_INCLUDE,
      approvals: {
        include: { approver: { select: { id: true, name: true, email: true } } },
        orderBy: { createdAt: "asc" },
      },
    },
  });
  if (!request) throw new AppError("Not found", 404);

  const isAdmin = isAdminRole(normalizedRole);
  const isStaff = isAgentRole(normalizedRole);
  if (!isAdmin && !isStaff && normalizedRole !== "USER" && normalizedRole !== "SECURITY" && normalizedRole !== "DEPT_ADMIN") throw new AppError("Forbidden", 403);

  const allowedDeptIds = isStaff && departmentId ? await getDepartmentFamilyIds(departmentId) : null;
  if (!canViewRequest(normalizedRole, userId, departmentId, request, userEmail, allowedDeptIds)) throw new AppError("Forbidden", 403);

  const [reqWithRoom] = await augmentRoomsToRequests([request]);
  return augmentRequestPhones(reqWithRoom);
}

export async function getRequestWithGraph(id: string, userId: string, role: string, departmentId?: string, userEmail?: string) {
  const normalizedRole = normalizeRole(role);
  const request = await prisma.request.findUnique({
    where: { id },
    include: {
      ...FULL_REQUEST_INCLUDE,
      approvals: {
        select: { id: true, status: true, decidedAt: true, approver: { select: { id: true, name: true } } },
        orderBy: { createdAt: "asc" },
      },
      linkedAssets: {
        take: 20,
        include: { asset: { select: { id: true, assetTag: true, name: true, type: true, status: true } } },
        orderBy: { createdAt: "desc" },
      },
      linkedChanges: {
        take: 20,
        include: { change: { select: { id: true, title: true, status: true, riskLevel: true } } },
        orderBy: { createdAt: "desc" },
      },
      linkedProblems: {
        take: 20,
        include: { problem: { select: { id: true, title: true, status: true, isKnownError: true } } },
        orderBy: { createdAt: "desc" },
      },
    },
  });
  if (!request) throw new AppError("Not found", 404);

  const isAdmin = isAdminRole(normalizedRole);
  const isStaff = isAgentRole(normalizedRole);
  if (!isAdmin && !isStaff && normalizedRole !== "USER" && normalizedRole !== "SECURITY" && normalizedRole !== "DEPT_ADMIN") throw new AppError("Forbidden", 403);

  const allowedDeptIds = isStaff && departmentId ? await getDepartmentFamilyIds(departmentId) : null;
  if (!canViewRequest(normalizedRole, userId, departmentId, request, userEmail, allowedDeptIds)) throw new AppError("Forbidden", 403);

  const [reqWithRoom] = await augmentRoomsToRequests([request]);
  const augmented = await augmentRequestPhones(reqWithRoom);
  return { ...augmented, graph: buildRequestGraph(request, { assetLinks: isAdminRole(normalizedRole) }) };
}

// ─── Patch request (AGENT/ADMIN) ─────────────────────────────────────────────

export async function patchRequest(id: string, body: unknown, actorRole?: string, actorId?: string) {
  const schema = z.object({
    title: z.string().min(1).max(200).trim().optional(),
    description: z.string().max(2000).trim().optional(),
    priority: z.enum(PRIORITY_VALUES).optional(),
    category: z.enum(CATEGORY_VALUES).optional(),
    departmentId: z.string().cuid().nullable().optional(),
  }).strict();
  const parsed = schema.safeParse(body);
  if (!parsed.success) throw new AppError(parsed.error.issues[0]?.message ?? "Invalid input", 400);

  const role = normalizeRole(actorRole ?? "");
  const isAdmin = isAdminRole(role);
  const canPatch = isAdmin || isAgentRole(role);
  if (!canPatch) throw new AppError("Forbidden", 403);
  const actorKey = actorId?.trim() ?? "";
  if (!isAdmin && !actorKey) throw new AppError("Actor không hợp lệ", 400);
  // Only ADMIN can reassign department
  if (parsed.data.departmentId !== undefined && !isAdmin) {
    throw new AppError("Chỉ admin mới có thể thay đổi phòng ban", 403);
  }

  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Request" WHERE id = ${id} FOR UPDATE`;
    const request = await tx.request.findUnique({
      where: { id },
      select: { assigneeId: true, priority: true, departmentId: true, catalogItemId: true, createdAt: true, slaAccumulatedHoldMs: true }
    });
    if (!request) throw new AppError("Not found", 404);
    if (!isAdmin && request.assigneeId !== actorKey) {
      throw new AppError("Chỉ người được giao request mới có thể chỉnh sửa", 403);
    }

    let slaUpdate = {};
    if ((parsed.data.priority && parsed.data.priority !== request.priority) ||
      (parsed.data.departmentId !== undefined && parsed.data.departmentId !== request.departmentId)) {
      const newPriority = parsed.data.priority ?? request.priority;
      const newDeptId = parsed.data.departmentId !== undefined ? parsed.data.departmentId : request.departmentId;

      let effectivePolicy = null;
      if (request.catalogItemId) {
        const catalogItem = await tx.serviceCatalogItem.findUnique({ where: { id: request.catalogItemId }, select: { catalogSlaPolicy: true } });
        if (catalogItem?.catalogSlaPolicy) effectivePolicy = catalogItem.catalogSlaPolicy;
      }
      if (!effectivePolicy) {
        const policy = newDeptId ? await tx.slaPolicy.findUnique({ where: { departmentId: newDeptId } }) : null;
        const companyPolicy = policy ? null : await tx.companySlaPolicy.findUnique({ where: { id: "company" } });
        effectivePolicy = policy ?? companyPolicy ?? DEFAULT_SLA_POLICY;
      }

      const newResolveHours = getSlaResolveHours(effectivePolicy as any, newPriority);
      const newRespondHours = getSlaRespondHours(effectivePolicy as any, newPriority);

      const baseDeadline = addSlaHours(request.createdAt, newResolveHours);
      const baseRespondDeadline = addSlaHours(request.createdAt, newRespondHours);
      const holdMs = request.slaAccumulatedHoldMs ?? 0;

      slaUpdate = {
        slaDeadline: new Date(baseDeadline.getTime() + holdMs),
        slaRespondDeadline: new Date(baseRespondDeadline.getTime() + holdMs),
      };
    }

    const changed = await tx.request.updateMany({
      where: { id, ...(isAdmin ? {} : { assigneeId: actorKey }) },
      data: { ...parsed.data, ...slaUpdate },
    });
    if (changed.count !== 1) throw new AppError("Request đã thay đổi người phụ trách, vui lòng thử lại", 409);
    return tx.request.findUniqueOrThrow({ where: { id }, include: FULL_REQUEST_INCLUDE });
  });
}

export async function cancelRequest(id: string, actorId: string, actorRole: string) {
  const role = normalizeRole(actorRole);
  const isAdmin = isAdminRole(role);
  const isAgent = isAgentRole(role);

  return prisma.$transaction(async (tx) => {
    const request = await tx.request.findUnique({
      where: { id },
      select: { id: true, status: true, requesterId: true }
    });
    if (!request) throw new AppError("Request không tồn tại", 404);

    const isRequester = request.requesterId === actorId;
    if (!isAdmin && !isAgent && !isRequester) {
      throw new AppError("Không có quyền hủy yêu cầu này", 403);
    }

    if (["RESOLVED", "CLOSED", "REJECTED", "CANCELLED"].includes(request.status)) {
      throw new AppError(`Không thể hủy yêu cầu đang ở trạng thái ${request.status}`, 400);
    }

    await tx.approvalRequest.updateMany({
      where: { requestId: id, status: "PENDING" },
      data: { status: "CANCELLED", comment: "Yêu cầu đã bị hủy bởi người dùng" },
    });

    const updated = await tx.request.update({
      where: { id },
      data: { status: "CANCELLED" },
      include: FULL_REQUEST_INCLUDE,
    });

    await logAudit(tx, {
      requestId: id,
      actorId,
      action: "STATUS_CHANGED",
      fromValue: request.status,
      toValue: "CANCELLED",
    });

    return updated;
  });
}

function canActorAssignRequest(
  row: { status: string; assigneeId: string | null; departmentId: string | null },
  isAdmin: boolean,
  isDepartmentAdmin: boolean,
  actorId: string,
  actorDeptId?: string | null,
) {
  if (row.status !== "OPEN" && row.status !== "IN_PROGRESS") return false;
  if (isAdmin) return true;
  if (isDepartmentAdmin) return !!actorDeptId && row.departmentId === actorDeptId;
  return row.assigneeId === actorId || (!row.assigneeId && !!actorDeptId && row.departmentId === actorDeptId);
}

export async function listAssignableUsersForRequest(id: string, actorId: string, actorRole: string, actorDeptId?: string | null, forStep = false) {
  const role = normalizeRole(actorRole);
  const isAdmin = isAdminRole(role);
  const isDepartmentAdmin = role === "DEPT_ADMIN";
  if (!isAdmin && !isAgentRole(role) && !isDepartmentAdmin) throw new AppError("Forbidden", 403);

  const request = await prisma.request.findUnique({
    where: { id },
    select: { status: true, assigneeId: true, departmentId: true },
  });
  if (!request) throw new AppError("Not found", 404);
  if (!canActorAssignRequest(request, isAdmin, isDepartmentAdmin, actorId, actorDeptId)) throw new AppError("Forbidden", 403);

  const users = await prisma.user.findMany({
    where: {
      // For steps: include DEPT_ADMIN from any department so cross-dept assignment is possible
      role: forStep
        ? { in: ["AGENT", "IT", "ADMIN", "DEPT_ADMIN"] }
        : isAdmin ? { in: ["AGENT", "IT", "ADMIN"] } : { in: ["AGENT", "IT"] },
    },
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      departmentId: true,
      department: { select: { id: true, displayName: true, slug: true } },
    },
    orderBy: [{ role: "asc" }, { name: "asc" }],
    take: 500,
  });
  // For steps: no department filter — allow any AGENT/IT/ADMIN/DEPT_ADMIN across all departments
  const filtered = forStep
    ? users.filter((u) => {
      const r = normalizeRole(u.role);
      return isAdminRole(r) || isAgentRole(r) || r === "DEPT_ADMIN";
    })
    : users.filter((user) => canAssignRequestToUser(request.departmentId, user));

  const emails = filtered.map((u) => u.email);
  const employees = await prisma.assetEmployee.findMany({
    where: { businessEmail: { in: emails } },
    select: { businessEmail: true, mobilePhone: true },
  });
  const phoneByEmail = new Map(employees.map((e) => [e.businessEmail, e.mobilePhone]));

  return filtered.map((u) => ({ ...u, phone: phoneByEmail.get(u.email) ?? null }));
}

export async function assignRequest(id: string, assigneeId: string, actorId: string, actorRole: string, actorDeptId?: string | null, note?: string) {
  const assigneeSchema = z.string().cuid();
  const parsedAssignee = assigneeSchema.safeParse(assigneeId);
  if (!parsedAssignee.success) throw new AppError("assigneeId không hợp lệ", 400);

  const role = normalizeRole(actorRole);
  const isAdmin = isAdminRole(role);
  const isDepartmentAdmin = role === "DEPT_ADMIN";
  if (!isAdmin && !isAgentRole(role) && !isDepartmentAdmin) throw new AppError("Forbidden", 403);
  const actorKey = actorId.trim();
  if (!actorKey) throw new AppError("Actor không hợp lệ", 400);

  const updated = await prisma.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<Array<{ id: string; status: string; assigneeId: string | null; departmentId: string | null }>>(Prisma.sql`
      SELECT id, status, "assigneeId", "departmentId"
      FROM "Request"
      WHERE id = ${id}
      FOR UPDATE
    `);
    const request = rows[0];
    if (!request) throw new AppError("Not found", 404);
    if (!canActorAssignRequest(request, isAdmin, isDepartmentAdmin, actorKey, actorDeptId)) throw new AppError("Không đủ quyền phân công request này", 403);

    const assignee = await tx.user.findUnique({
      where: { id: parsedAssignee.data },
      select: { id: true, role: true, departmentId: true },
    });
    if (!assignee) throw new AppError("Người được phân công không tồn tại", 404);
    if (!canAssignRequestToUser(request.departmentId, assignee)) throw new AppError("Người được phân công không thuộc phạm vi xử lý request", 409);

    if (request.status === "IN_PROGRESS" && request.assigneeId === assignee.id) {
      return tx.request.findUniqueOrThrow({ where: { id }, include: FULL_REQUEST_INCLUDE });
    }

    await tx.request.update({
      where: { id },
      data: { assigneeId: assignee.id, status: "IN_PROGRESS" },
    });

    // Sync steps: if no steps yet → create first ACTIVE step; if ACTIVE step exists → reassign it
    const activeStep = await tx.requestStep.findFirst({
      where: { requestId: id, status: "ACTIVE" },
      select: { id: true },
    });
    if (activeStep) {
      await tx.requestStep.update({
        where: { id: activeStep.id },
        data: { assigneeId: assignee.id },
      });
    } else {
      const firstPendingStep = await tx.requestStep.findFirst({
        where: { requestId: id, status: "PENDING" },
        orderBy: { order: "asc" },
      });

      if (firstPendingStep) {
        await tx.requestStep.update({
          where: { id: firstPendingStep.id },
          data: {
            assigneeId: assignee.id,
            status: "ACTIVE",
            startedAt: new Date(),
          },
        });
      }
    }

    await logAudit(tx, {
      requestId: id,
      actorId: actorKey,
      action: "ASSIGNED",
      fromValue: request.assigneeId,
      toValue: assignee.id,
      meta: { manual: true, ...(note ? { handoverNote: note } : {}) },
    });
    if (note) {
      await tx.comment.create({
        data: { requestId: id, authorId: actorKey, body: note, isInternal: true },
      });
    }
    return tx.request.findUniqueOrThrow({ where: { id }, include: FULL_REQUEST_INCLUDE });
  });

  const targetRequester = updated.requester ?? (updated.publicRequesterEmail ? { email: updated.publicRequesterEmail, name: updated.publicRequesterName, notifPref: "EMAIL" } : null);
  if (targetRequester) {
    notify(targetRequester, "claim", updated as unknown as Record<string, unknown>).catch((err) => logger.error({ err }, "[assignRequest] notify requester error"));
  }

  return updated;
}

export async function requestApproval(id: string, actorId: string, actorRole: string, actorDeptId?: string | null, targetApproverId?: string | null) {
  const actorKey = actorId.trim();
  if (!actorKey) throw new AppError("Actor không hợp lệ", 400);

  const updated = await prisma.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<Array<{
      id: string;
      status: string;
      requesterId: string;
      assigneeId: string | null;
      departmentId: string | null;
    }>>(Prisma.sql`
      SELECT id, status, "requesterId", "assigneeId", "departmentId"
      FROM "Request"
      WHERE id = ${id}
      FOR UPDATE
    `);
    const request = rows[0];
    if (!request) throw new AppError("Not found", 404);
    if (!canViewRequest(actorRole, actorKey, actorDeptId, request)) throw new AppError("Forbidden", 403);
    if (request.status !== "OPEN" && request.status !== "IN_PROGRESS") throw new AppError("Chỉ yêu cầu đang mở hoặc đang xử lý mới có thể gửi duyệt", 400);
    const alreadyApproved = await tx.approvalRequest.findFirst({ where: { requestId: id, status: "APPROVED" } });
    if (alreadyApproved) throw new AppError("Yêu cầu này đã được duyệt trước đó rồi", 409);

    let approver: { id: string; name: string | null; email: string; departmentId: string | null } | null = null;
    let approverSource = "autoCascade";

    if (targetApproverId?.trim()) {
      const selectedApprover = await tx.user.findUnique({
        where: { id: targetApproverId.trim() },
        select: { id: true, name: true, email: true, departmentId: true },
      });
      if (!selectedApprover) throw new AppError("Người duyệt được chọn không tồn tại", 404);
      approver = selectedApprover;
      approverSource = "manualSelection";
    } else {
      const employeeChain = await resolveRequesterEmployeeChain(request.requesterId, tx);

      // Cascade: directSupervisor → seniorManager → orgManager (Head of Div) → DEPT_ADMIN → ADMIN fallback
      approver = employeeChain.directSupervisor?.user ?? null;
      approverSource = "directSupervisor";

      if (!approver?.id) {
        approver = employeeChain.seniorManager?.user ?? null;
        approverSource = "seniorManager";
      }

      if (!approver?.id) {
        approver = employeeChain.orgManager?.user ?? null;
        approverSource = "orgManager";
      }

      if (!approver?.id && request.departmentId) {
        const deptAdmin = await tx.user.findFirst({
          where: { role: "DEPT_ADMIN", departmentId: request.departmentId },
          select: { id: true, name: true, email: true, departmentId: true },
        });
        approver = deptAdmin;
        approverSource = "deptAdmin";
      }

      if (!approver?.id) {
        const adminUser = await tx.user.findFirst({
          where: { role: "ADMIN" },
          select: { id: true, name: true, email: true, departmentId: true },
        });
        approver = adminUser;
        approverSource = "adminFallback";
      }
    }

    if (!approver?.id) {
      throw new AppError(
        "Không tìm được người duyệt phù hợp (quản lý trực tiếp, quản lý cấp cao, hoặc trưởng phòng). Vui lòng liên hệ IT để xử lý.",
        400
      );
    }

    validateTransition(request.status, "PENDING_APPROVAL");
    const changed = await tx.request.updateMany({
      where: { id, status: { in: ["OPEN", "IN_PROGRESS"] } },
      data: { status: "PENDING_APPROVAL" },
    });
    if (changed.count !== 1) throw new AppError("Request đã đổi trạng thái, vui lòng thử lại", 409);

    await tx.approvalRequest.create({
      data: { requestId: id, approverId: approver.id, status: "PENDING" },
    });
    await logAudit(tx, {
      requestId: id,
      actorId: actorKey,
      action: "APPROVAL_REQUESTED",
      fromValue: request.status,
      toValue: approver.id,
      meta: { manual: true, approverSource },
    });
    await logAudit(tx, {
      requestId: id,
      actorId: actorKey,
      action: "STATUS_CHANGED",
      fromValue: request.status,
      toValue: "PENDING_APPROVAL",
      meta: { reason: "manual_approval_requested" },
    });

    return tx.request.findUniqueOrThrow({ where: { id }, include: FULL_REQUEST_INCLUDE });
  });

  prisma.approvalRequest.findFirst({
    where: { requestId: id, status: "PENDING" },
    orderBy: { createdAt: "desc" },
    include: { approver: { select: { email: true, notifPref: true } } },
  }).then((approval) => {
    console.log("[requestApproval] approval found:", approval?.id, "approver email:", approval?.approver?.email ?? "NULL");
    if (approval?.approver) {
      const approvalToken = generateApprovalToken(approval.id, approval.approverId);
      const u = updated as any;
      return notify(approval.approver, "approval_request", {
        approvalId: approval.id,
        approvalToken,
        requestId: id,
        requestTitle: updated.title,
        requestCategory: u.category ?? "",
        requestPriority: u.priority ?? "",
        requestDescription: u.description ?? "",
        requestFormData: u.formData ?? null,
        catalogItemName: u.catalogItem?.name ?? null,
        departmentName: u.department?.displayName ?? null,
        requesterName: u.requester?.name ?? "",
        requesterEmail: u.requester?.email ?? "",
      });
    }
  }).catch((err) => {
    logger.error({ err }, "[requestApproval] approval_request notify error");
    console.error("[requestApproval] notify FAILED:", err?.message ?? err);
  });

  if ((updated as any).departmentId) {
    workflowQueue.add("trigger_status_change", {
      requestId: id,
      departmentId: (updated as any).departmentId,
      fromStatus: "OPEN",
      toStatus: "PENDING_APPROVAL",
    }).catch((err) => logger.error({ err }, "[requestApproval] workflowQueue error"));
  }

  return updated;
}

async function resolveApproverForStep(
  tx: Prisma.TransactionClient,
  stepName: string,
  requesterId: string,
  requestDeptId: string | null
): Promise<string | null> {
  const stepLower = stepName.toLowerCase();

  // If it's a manager/division head step
  if (
    stepLower.includes("head") ||
    stepLower.includes("manager") ||
    stepLower.includes("division") ||
    stepLower.includes("quản lý") ||
    stepLower.includes("trưởng")
  ) {
    const requester = await tx.user.findUnique({
      where: { id: requesterId },
      select: { managerId: true, departmentId: true },
    });

    // 1. Department Head of requester's dept
    if (requester?.departmentId) {
      const deptHead = await tx.user.findFirst({
        where: { departmentId: requester.departmentId, isDeptHead: true },
        select: { id: true },
      });
      if (deptHead) return deptHead.id;
    }

    // 2. Direct Supervisor (Manager)
    if (requester?.managerId) {
      return requester.managerId;
    }

    // 3. Dept Admin of requester's dept
    if (requester?.departmentId) {
      const deptAdmin = await tx.user.findFirst({
        where: { departmentId: requester.departmentId, role: "DEPT_ADMIN" },
        select: { id: true },
      });
      if (deptAdmin) return deptAdmin.id;
    }

    // 4. Dept Head of request's dept
    if (requestDeptId) {
      const deptHead = await tx.user.findFirst({
        where: { departmentId: requestDeptId, isDeptHead: true },
        select: { id: true },
      });
      if (deptHead) return deptHead.id;

      // 5. Dept Admin of request's dept
      const deptAdmin = await tx.user.findFirst({
        where: { departmentId: requestDeptId, role: "DEPT_ADMIN" },
        select: { id: true },
      });
      if (deptAdmin) return deptAdmin.id;
    }
  }

  // If it's a Service Owner or IT step — ONLY role ADMIN
  if (stepLower.includes("owner") || stepLower.includes("it") || stepLower.includes("service")) {
    const systemAdmin = await tx.user.findFirst({
      where: { email: "admin@coteccons.vn", role: "ADMIN" },
      select: { id: true },
    });
    if (systemAdmin) return systemAdmin.id;

    const anyAdmin = await tx.user.findFirst({
      where: { role: "ADMIN" },
      select: { id: true },
    });
    if (anyAdmin) return anyAdmin.id;
  }

  // Fallback to any DEPT_ADMIN in requester's dept, or request's dept
  if (requestDeptId) {
    const deptAdmin = await tx.user.findFirst({
      where: { departmentId: requestDeptId, role: "DEPT_ADMIN" },
      select: { id: true },
    });
    if (deptAdmin) return deptAdmin.id;
  }

  // Final fallback: the first ADMIN user in the system
  const fallbackAdmin = await tx.user.findFirst({
    where: { role: "ADMIN" },
    select: { id: true },
  });
  if (fallbackAdmin) return fallbackAdmin.id;

  const anyUser = await tx.user.findFirst({ select: { id: true } });
  return anyUser?.id ?? null;
}

async function createApprovalStepsForRequest(
  tx: Prisma.TransactionClient,
  requestId: string,
  catalogItem: { requiresApproval: boolean; approvedBy: string } | null,
  creatorId: string,
  requestDeptId: string | null
): Promise<boolean> {
  if (!catalogItem || !catalogItem.requiresApproval || !catalogItem.approvedBy) return false;
  if (catalogItem.approvedBy.toLowerCase() === "no") return false;

  const approvalSteps = catalogItem.approvedBy
    .split(/<br>|\r\n|\n|,/)
    .map((step) => step.trim())
    .filter((step) => step.length > 0);

  if (approvalSteps.length >= 1 && approvalSteps.length <= 2) {
    const now = new Date();
    for (let i = 0; i < approvalSteps.length; i++) {
      const stepName = approvalSteps[i];
      const isFirst = i === 0;

      // Resolve approver user ID
      const approverId = await resolveApproverForStep(tx, stepName, creatorId, requestDeptId);

      if (approverId) {
        // Create RequestStep
        await tx.requestStep.create({
          data: {
            requestId,
            order: i + 1,
            title: `Cấp phê duyệt: ${stepName}`,
            assigneeId: approverId,
            status: isFirst ? "ACTIVE" : "PENDING",
            startedAt: isFirst ? now : null,
            createdBy: creatorId,
          },
        });

        // Create ApprovalRequest ONLY for the first step (sequential approval order)
        if (isFirst) {
          await tx.approvalRequest.create({
            data: {
              requestId,
              approverId,
              status: "PENDING",
            },
          });
        }
      }
    }
    return true;
  }
  return false;
}

// ─── Create request ───────────────────────────────────────────────────────────

export async function createRequest(userId: string, body: unknown) {
  const parsed = createRequestSchema.safeParse(body);
  if (!parsed.success) throw new AppError(parsed.error.issues[0]?.message ?? "Invalid input", 400);

  const { title: rawTitle, description, category: rawCategory, priority, catalogItemId, formData, attachments, uploadToken, targetDepartmentId } = parsed.data;
  let uploadClaim: UploadClaim | null = null;
  let requestCreated = false;

  // AI-generate title + category + catalogSlug if not provided
  let title = (rawTitle ?? "").trim();
  let category = rawCategory;
  let resolvedCatalogItemId = catalogItemId ?? null;
  if (!title || category === "Others" || !resolvedCatalogItemId) {
    try {
      const meta = await generateRequestMeta(description);
      if (!title) title = meta.title;
      if (category === "Others") category = meta.category;
      if (!resolvedCatalogItemId && meta.catalogSlug) {
        const matched = await prisma.serviceCatalogItem.findFirst({
          where: { slug: meta.catalogSlug, isActive: true },
          select: { id: true },
        });
        if (matched) resolvedCatalogItemId = matched.id;
      }
    } catch (err) {
      logger.warn({ err }, "[createRequest] AI meta generation failed, using fallback");
      if (!title) title = description.slice(0, 80).trim();
    }
  }

  try {
    const requester = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        departmentId: true,
        managerId: true,
        manager: { select: { departmentId: true } },
      },
    });
    if (!requester) throw new AppError("Người gửi yêu cầu không tồn tại", 400);

    // Resolve catalog item if provided — throw 400 if ID given but not found
    let catalogItem: { departmentId: string | null; requiresApproval: boolean; approvedBy: string; formSchema: unknown; catalogSlaPolicy: { criticalRespondH: number; criticalResolveH: number; highRespondH: number; highResolveH: number; mediumRespondH: number; mediumResolveH: number; lowRespondH: number; lowResolveH: number } | null } | null = null;
    if (resolvedCatalogItemId) {
      catalogItem = await prisma.serviceCatalogItem.findFirst({
        where: activeCatalogItemWhere(resolvedCatalogItemId),
        select: { departmentId: true, requiresApproval: true, approvedBy: true, formSchema: true, catalogSlaPolicy: true },
      });
      if (!catalogItem) throw new AppError("Catalog item không tồn tại", 400);
    }
    const validatedFormData = resolvedCatalogItemId ? validateCatalogFormData(formData, catalogItem?.formSchema) : formData;

    const dedupeKey = await requestDedupeKey("auth", userId, {
      title: normText(title),
      description: normText(description),
      category,
      priority,
      catalogItemId: resolvedCatalogItemId,
      formData: validatedFormData ?? null,
    });

    const existingBeforeUpload = await prisma.request.findUnique({ where: { dedupeKey }, include: FULL_REQUEST_INCLUDE });
    if (existingBeforeUpload) return resolveDedupeHitWithUpload(existingBeforeUpload, uploadToken, attachments, "createRequest");
    uploadClaim = await claimPendingUpload(uploadToken, attachments ?? []);

    const result = await prisma.$transaction(async (tx) => {
      await lockRequestDedupe(tx, dedupeKey);
      const existing = await tx.request.findUnique({ where: { dedupeKey }, include: FULL_REQUEST_INCLUDE });
      if (existing) {
        if (uploadClaim && !attachmentUrlsMatch(existing.attachments, attachments ?? [])) {
          throw new AppError("Yêu cầu tương tự đã tồn tại với tệp đính kèm khác", 409);
        }
        return { request: existing, created: false };
      }

      const freshRequester = await tx.user.findUnique({
        where: { id: userId },
        select: {
          departmentId: true,
        },
      });
      if (!freshRequester) throw new AppError("Người gửi yêu cầu không tồn tại", 400);
      const employeeChain = await resolveRequesterEmployeeChain(userId, tx);
      const requesterPaDeptId = await orgIdToDeptId(employeeChain.requesterEmployee?.orgStructureId, tx);
      const directSupervisorPaDeptId = await orgIdToDeptId(employeeChain.directSupervisor?.orgStructureId, tx);
      const seniorManagerPaDeptId = await orgIdToDeptId(employeeChain.seniorManager?.orgStructureId, tx);
      const paDepartmentId = resolveFirstDepartmentId(requesterPaDeptId, directSupervisorPaDeptId, seniorManagerPaDeptId);
      const autoDepartmentId = resolveFirstDepartmentId(
        paDepartmentId,
        freshRequester.departmentId,
        employeeChain.directSupervisor?.user?.departmentId,
      );
      // Resolve target department priority: targetDepartmentId -> catalogItem.departmentId -> autoDepartmentId -> default IT dept
      let departmentId: string | null = null;
      if (targetDepartmentId) {
        const targetDept = await tx.department.findUnique({ where: { id: targetDepartmentId }, select: { id: true } });
        if (!targetDept) throw new AppError("Phòng ban không tồn tại", 400);
        departmentId = targetDepartmentId;
      }
      if (!departmentId && catalogItem?.departmentId) {
        departmentId = catalogItem.departmentId;
      }
      if (!departmentId) {
        departmentId = autoDepartmentId;
      }
      if (!departmentId) {
        const defaultDept = await tx.department.findFirst({
          where: { slug: { equals: "IT", mode: "insensitive" } },
          select: { id: true },
        }) ?? await tx.department.findFirst({ select: { id: true } });
        departmentId = defaultDept?.id ?? null;
      }
      if (!departmentId) throw new AppError("Chưa cấu hình phòng ban xử lý trên hệ thống. Vui lòng liên hệ admin.", 400);
      if (paDepartmentId && freshRequester.departmentId !== paDepartmentId) {
        await tx.user.updateMany({
          where: { id: userId, departmentId: freshRequester.departmentId },
          data: { departmentId: paDepartmentId },
        });
      }

      const requiresApproval = catalogItem?.requiresApproval && catalogItem?.approvedBy && catalogItem?.approvedBy.toLowerCase() !== "no";
      const approvalSteps = (requiresApproval && catalogItem?.approvedBy)
        ? catalogItem.approvedBy
          .split(/<br>|\r\n|\n|,/)
          .map((step: string) => step.trim())
          .filter((step: string) => step.length > 0)
        : [];
      const isApprovalFlow = approvalSteps.length >= 1 && approvalSteps.length <= 2;
      const initialStatus = isApprovalFlow ? "PENDING_APPROVAL" : "OPEN";
      const now = new Date();
      let slaDeadline: Date;
      let slaRespondDeadline: Date;
      if (catalogItem?.catalogSlaPolicy) {
        const p = catalogItem.catalogSlaPolicy;
        slaDeadline = addSlaHours(now, getSlaResolveHours(p, priority));
        slaRespondDeadline = addSlaHours(now, getSlaRespondHours(p, priority));
      } else {
        const policy = await tx.slaPolicy.findUnique({ where: { departmentId } });
        const companyPolicy = policy ? null : await tx.companySlaPolicy.findUnique({ where: { id: "company" } });
        const effectivePolicy = policy ?? companyPolicy ?? DEFAULT_SLA_POLICY;
        slaDeadline = addSlaHours(now, getSlaResolveHours(effectivePolicy, priority));
        slaRespondDeadline = addSlaHours(now, getSlaRespondHours(effectivePolicy, priority));
      }

      let request;
      try {
        request = await tx.request.create({
          data: {
            dedupeKey,
            title, description, category, priority,
            status: initialStatus,
            source: "INTERNAL",
            requesterId: userId,
            departmentId,
            catalogItemId: resolvedCatalogItemId,
            formData: validatedFormData as any ?? undefined,
            slaDeadline,
            slaRespondDeadline,
            attachments: attachments?.length
              ? { create: attachments.map((a) => ({ url: a.url, type: a.type, filename: a.filename, mimeType: a.mimeType, sizeBytes: a.sizeBytes })) }
              : undefined,
          },
          include: FULL_REQUEST_INCLUDE,
        });
      } catch (e) {
        if (isDedupeConflict(e)) {
          const existing = await tx.request.findUnique({ where: { dedupeKey }, include: FULL_REQUEST_INCLUDE });
          if (existing) {
            if (uploadClaim && !attachmentUrlsMatch(existing.attachments, attachments ?? [])) {
              throw new AppError("Yêu cầu tương tự đã tồn tại với tệp đính kèm khác", 409);
            }
            return { request: existing, created: false };
          }
        }
        if (e instanceof Prisma.PrismaClientKnownRequestError && (e.code === "P2003" || e.code === "P2025")) {
          throw new AppError("Phòng ban hoặc catalog item không hợp lệ", 400);
        }
        throw e;
      }

      await createUploadFinalization(tx, uploadClaim, request.id);
      await logAudit(tx, {
        requestId: request.id,
        actorId: userId,
        action: "CREATED",
        toValue: initialStatus,
      });

      await createApprovalStepsForRequest(tx, request.id, catalogItem, userId, departmentId);

      return { request, created: true };
    });
    const created = result.request;
    if (!result.created) {
      await rollbackPendingUpload(uploadClaim)
        .catch((rollbackErr) => logger.warn({ err: rollbackErr, uploadToken }, "[createRequest] duplicate upload rollback failed"));
      return created;
    }
    requestCreated = true;

    await commitUploadFinalization(uploadClaim, created.id);

    // Generate unique lookup phrase and persist it
    let lookupPhrase: string | null = null;
    try {
      lookupPhrase = await generateUniqueLookupPhrase(prisma);
      await prisma.$executeRawUnsafe(
        `UPDATE "Request" SET "lookupPhrase" = $1 WHERE id = $2`,
        lookupPhrase,
        created.id,
      );
      (created as any).lookupPhrase = lookupPhrase;
    } catch (err) {
      logger.warn({ err }, "[createRequest] failed to assign lookup phrase");
    }

    // Schedule SLA jobs — best-effort, queue error must not fail the create response
    // Clamp to BullMQ 32-bit limit; Math.max(0) so past deadlines fire immediately
    if (created.slaDeadline) {
      const delay = Math.min(Math.max(0, created.slaDeadline.getTime() - Date.now()), BULLMQ_MAX_DELAY_MS);
      slaQueue.add("sla_check", { requestId: created.id }, { delay, jobId: `sla-${created.id}` })
        .catch((err) => logger.error({ err }, "[createRequest] slaQueue error"));
    }
    if (created.slaRespondDeadline) {
      const delay = Math.min(Math.max(0, created.slaRespondDeadline.getTime() - Date.now()), BULLMQ_MAX_DELAY_MS);
      slaQueue.add("sla_respond_check", { requestId: created.id }, { delay, jobId: `sla-respond-${created.id}` })
        .catch((err) => logger.error({ err }, "[createRequest] slaRespondQueue error"));
    }

    // Fire automation rules asynchronously — must not block or fail the response
    runAutomationRules("REQUEST_CREATED", created.id)
      .catch((err) => logger.error({ err }, "[createRequest] automationRules error"));

    // Trigger ON_CREATE workflows — best-effort
    if (created.departmentId) {
      workflowQueue.add("trigger_create", { requestId: created.id, departmentId: created.departmentId })
        .catch((err) => logger.error({ err }, "[createRequest] workflowQueue error"));
    }

    return created;
  } catch (err) {
    if (!requestCreated) {
      await rollbackPendingUpload(uploadClaim)
        .catch((rollbackErr) => logger.warn({ err: rollbackErr }, "[createRequest] upload rollback failed"));
    }
    throw err;
  }
}

// ─── Public request (no auth) ─────────────────────────────────────────────────

export async function createPublicRequest(body: unknown) {
  const parsed = publicRequestSchema.safeParse(body);
  if (!parsed.success) throw new AppError(parsed.error.issues[0]?.message ?? "Invalid input", 400);

  const { email, name, phone, title: rawTitle, description, category: rawCategory, attachments, uploadToken, catalogItemId, formData, targetDepartmentId } = parsed.data;
  const priority = parsed.data.priority ?? PUBLIC_REQUEST_PRIORITY;
  const publicRequesterEmail = canonicalEmail(email);
  let uploadClaim: UploadClaim | null = null;
  let requestCreated = false;

  // AI-generate title + category + catalogSlug if not provided
  let title = (rawTitle ?? "").trim();
  let category = rawCategory;
  let resolvedCatalogItemId = catalogItemId ?? null;
  if (!title || category === "Others" || !resolvedCatalogItemId) {
    try {
      const meta = await generateRequestMeta(description);
      if (!title) title = meta.title;
      if (category === "Others") category = meta.category;
      if (!resolvedCatalogItemId && meta.catalogSlug) {
        const matched = await prisma.serviceCatalogItem.findFirst({
          where: { slug: meta.catalogSlug, isActive: true },
          select: { id: true },
        });
        if (matched) resolvedCatalogItemId = matched.id;
      }
    } catch (err) {
      logger.warn({ err }, "[createPublicRequest] AI meta generation failed, using fallback");
      if (!title) title = description.slice(0, 80).trim();
    }
  }

  try {
    // Check catalog item — throw 400 if ID provided but not found.
    let catalogDepartmentId: string | null = null;
    let validatedFormData = formData;
    let publicCatalogSlaPolicy: { criticalRespondH: number; criticalResolveH: number; highRespondH: number; highResolveH: number; mediumRespondH: number; mediumResolveH: number; lowRespondH: number; lowResolveH: number } | null = null;
    let catalogItem: { requiresApproval: boolean; approvedBy: string } | null = null;
    if (resolvedCatalogItemId) {
      const item = await prisma.serviceCatalogItem.findFirst({
        where: activeCatalogItemWhere(resolvedCatalogItemId),
        select: { departmentId: true, formSchema: true, catalogSlaPolicy: true, requiresApproval: true, approvedBy: true },
      });
      if (!item) throw new AppError("Catalog item không tồn tại", 400);
      catalogDepartmentId = item.departmentId;
      validatedFormData = validateCatalogFormData(formData, item.formSchema);
      publicCatalogSlaPolicy = item.catalogSlaPolicy;
      catalogItem = { requiresApproval: item.requiresApproval, approvedBy: item.approvedBy };
    }

    const dedupeKey = await requestDedupeKey("public", publicRequesterEmail, {
      title: normText(title),
      description: normText(description),
      category,
      priority,
      phone: normPhoneForDedupe(phone),
      catalogItemId: resolvedCatalogItemId,
      formData: validatedFormData ?? null,
    });

    const result = await withRequestDedupeLock(dedupeKey, async () => {
      const existing = await prisma.request.findUnique({ where: { dedupeKey }, include: FULL_REQUEST_INCLUDE });
      if (existing) return { request: await resolveDedupeHitWithUpload(existing, uploadToken, attachments, "createPublicRequest"), created: false };

      uploadClaim = await claimPendingUpload(uploadToken, attachments ?? []);

      return prisma.$transaction(async (tx) => {
        await lockRequestDedupe(tx, dedupeKey);
        const existing = await tx.request.findUnique({ where: { dedupeKey }, include: FULL_REQUEST_INCLUDE });
        if (existing) {
          if (uploadClaim && !attachmentUrlsMatch(existing.attachments, attachments ?? [])) {
            throw new AppError("Yêu cầu tương tự đã tồn tại với tệp đính kèm khác", 409);
          }
          return { request: existing, created: false };
        }

        const publicRequester = await ensurePublicIntakeUser(tx);
        const intakeDepartment = catalogDepartmentId || targetDepartmentId
          ? null
          : await tx.department.findFirst({ where: { slug: { equals: PUBLIC_INTAKE_DEPARTMENT_SLUG, mode: "insensitive" } }, select: { id: true } });
        const departmentId = normalizeDepartmentId(catalogDepartmentId) ?? normalizeDepartmentId(targetDepartmentId) ?? normalizeDepartmentId(intakeDepartment?.id);
        const requiresApproval = catalogItem?.requiresApproval && catalogItem?.approvedBy && catalogItem?.approvedBy.toLowerCase() !== "no";
        const approvalSteps = (requiresApproval && catalogItem?.approvedBy)
          ? catalogItem.approvedBy
            .split(/<br>|\r\n|\n|,/)
            .map((step: string) => step.trim())
            .filter((step: string) => step.length > 0)
          : [];
        const isApprovalFlow = approvalSteps.length >= 1 && approvalSteps.length <= 2;
        const initialStatus = isApprovalFlow ? "PENDING_APPROVAL" : "OPEN";
        const now = new Date();
        let slaDeadline: Date;
        let slaRespondDeadline: Date;
        if (publicCatalogSlaPolicy) {
          slaDeadline = addSlaHours(now, getSlaResolveHours(publicCatalogSlaPolicy, priority));
          slaRespondDeadline = addSlaHours(now, getSlaRespondHours(publicCatalogSlaPolicy, priority));
        } else {
          const policy = departmentId ? await tx.slaPolicy.findUnique({ where: { departmentId } }) : null;
          const companyPolicy = policy ? null : await tx.companySlaPolicy.findUnique({ where: { id: "company" } });
          const effectivePolicy = policy ?? companyPolicy ?? DEFAULT_SLA_POLICY;
          slaDeadline = addSlaHours(now, getSlaResolveHours(effectivePolicy, priority));
          slaRespondDeadline = addSlaHours(now, getSlaRespondHours(effectivePolicy, priority));
        }

        let r;
        try {
          r = await tx.request.create({
            data: {
              dedupeKey,
              title, description, category, priority,
              status: initialStatus,
              source: "PUBLIC",
              requesterId: publicRequester.id,
              requesterPhone: phone ?? null,
              publicRequesterEmail,
              publicRequesterName: name || publicRequesterEmail,
              departmentId: departmentId ?? null,
              catalogItemId: resolvedCatalogItemId,
              formData: validatedFormData as any ?? undefined,
              slaDeadline,
              slaRespondDeadline,
              attachments: attachments?.length
                ? { create: attachments.map((a) => ({ url: a.url, type: a.type, filename: a.filename, mimeType: a.mimeType, sizeBytes: a.sizeBytes })) }
                : undefined,
            },
            include: FULL_REQUEST_INCLUDE,
          });
        } catch (e) {
          if (isDedupeConflict(e)) {
            const existing = await tx.request.findUnique({ where: { dedupeKey }, include: FULL_REQUEST_INCLUDE });
            if (existing) {
              if (uploadClaim && !attachmentUrlsMatch(existing.attachments, attachments ?? [])) {
                throw new AppError("Yêu cầu tương tự đã tồn tại với tệp đính kèm khác", 409);
              }
              return { request: existing, created: false };
            }
          }
          if (e instanceof Prisma.PrismaClientKnownRequestError && (e.code === "P2003" || e.code === "P2025")) {
            throw new AppError("Catalog item không hợp lệ", 400);
          }
          throw e;
        }

        await createUploadFinalization(tx, uploadClaim, r.id);
        await logAudit(tx, { requestId: r.id, actorId: publicRequester.id, action: "CREATED", toValue: initialStatus });

        await createApprovalStepsForRequest(tx, r.id, catalogItem, publicRequester.id, departmentId);

        return { request: r, created: true };
      });
    });
    const request = result.request;
    if (!result.created) {
      await rollbackPendingUpload(uploadClaim)
        .catch((rollbackErr) => logger.warn({ err: rollbackErr, uploadToken }, "[createPublicRequest] duplicate upload rollback failed"));
      return request;
    }
    requestCreated = true;

    await commitUploadFinalization(uploadClaim, request.id);

    // Generate unique lookup phrase and persist it
    let lookupPhrase: string | null = null;
    try {
      lookupPhrase = await generateUniqueLookupPhrase(prisma);
      await prisma.$executeRawUnsafe(
        `UPDATE "Request" SET "lookupPhrase" = $1 WHERE id = $2`,
        lookupPhrase,
        request.id,
      );
    } catch (err) {
      logger.warn({ err }, "[createPublicRequest] failed to assign lookup phrase");
    }

    if (request.slaDeadline) {
      const delay = Math.min(Math.max(0, request.slaDeadline.getTime() - Date.now()), BULLMQ_MAX_DELAY_MS);
      slaQueue.add("sla_check", { requestId: request.id }, { delay, jobId: `sla-${request.id}` })
        .catch((err) => logger.error({ err }, "[createPublicRequest] slaQueue error"));
    }
    if (request.slaRespondDeadline) {
      const delay = Math.min(Math.max(0, request.slaRespondDeadline.getTime() - Date.now()), BULLMQ_MAX_DELAY_MS);
      slaQueue.add("sla_respond_check", { requestId: request.id }, { delay, jobId: `sla-respond-${request.id}` })
        .catch((err) => logger.error({ err }, "[createPublicRequest] slaRespondQueue error"));
    }

    // Fire automation rules — notifies department agents of new public request
    runAutomationRules("REQUEST_CREATED", request.id)
      .catch((err) => logger.error({ err }, "[createPublicRequest] automationRules error"));

    return { ...request, lookupPhrase };
  } catch (err) {
    if (!requestCreated) {
      await rollbackPendingUpload(uploadClaim)
        .catch((rollbackErr) => logger.warn({ err: rollbackErr }, "[createPublicRequest] upload rollback failed"));
    }
    throw err;
  }
}

// ─── List by email direct (no token needed) ──────────────────────────────────

export async function listRequestsByEmail(rawEmail: string, opts: { page?: unknown; limit?: unknown } = {}) {
  const email = canonicalEmail(rawEmail ?? "");
  const { page, limit } = publicLookupPaginationSchema.parse(opts);
  const skip = (page - 1) * limit;
  const where = publicRequestLookupWhere(email);
  const [requests, total] = await prisma.$transaction([
    prisma.request.findMany({
      where,
      select: {
        id: true, title: true, category: true, priority: true,
        description: true, status: true, createdAt: true, updatedAt: true, completedAt: true,
        assignee: { select: { id: true, name: true, email: true } },
        department: { select: { id: true, slug: true, displayName: true } },
        steps: {
          select: { id: true, order: true, title: true, status: true, note: true, assigneeId: true, assignee: { select: { id: true, name: true, email: true } } },
          orderBy: { order: "asc" },
        },
        comments: {
          where: { isInternal: false },
          select: { id: true, body: true, isInternal: true, createdAt: true, author: { select: { id: true, name: true, role: true } } },
          orderBy: { createdAt: "asc" },
        },
      },
      orderBy: { createdAt: "desc" },
      take: limit,
      skip,
    }),
    prisma.request.count({ where }),
  ]);
  return { email, requests, total, page, limit, totalPages: Math.ceil(total / limit) };
}

// ─── List by email (public lookup) ───────────────────────────────────────────

export async function sendPublicTrackLink(rawEmail: string) {
  let email: string;
  try {
    email = canonicalEmail(rawEmail ?? "");
  } catch {
    throw new AppError("Email không hợp lệ", 400);
  }
  if (!isAllowedInternalEmail(email)) throw new AppError("Chỉ chấp nhận email nội bộ", 400);
  const existingPublicRequests = await prisma.request.count({ where: publicRequestLookupWhere(email) });
  if (existingPublicRequests === 0) return;
  const token = generatePublicTrackToken(email);
  const base = (process.env.FRONTEND_URL ?? "http://localhost:3003").replace(/\/$/, "");
  const windowId = Math.floor(Date.now() / PUBLIC_TRACK_LINK_WINDOW_MS);
  try {
    await emailQueue.add("public_track_link", {
      email,
      trackUrl: `${base}/?token=${encodeURIComponent(token)}`,
    }, { jobId: `${JOB_SCOPE}-public-track-link-${jobPart(email)}-${windowId}` });
  } catch (err) {
    if (!isDuplicateJobError(err)) throw err;
  }
}

export async function listRequestsByPublicToken(token: string, opts: { page?: unknown; limit?: unknown } = {}) {
  const email = verifyPublicTrackToken(token);
  const { page, limit } = publicLookupPaginationSchema.parse(opts);
  const skip = (page - 1) * limit;
  // Return owner-facing fields only after email proof via magic link.
  const where = publicRequestLookupWhere(email);
  const [requests, total] = await prisma.$transaction([
    prisma.request.findMany({
      where,
      select: {
        id: true, title: true, category: true, priority: true,
        description: true, status: true, createdAt: true, updatedAt: true, completedAt: true,
        assignee: { select: { id: true, name: true, email: true } },
        department: { select: { slug: true, displayName: true } },
        steps: {
          select: { id: true, order: true, title: true, status: true, note: true, assigneeId: true, assignee: { select: { id: true, name: true, email: true } } },
          orderBy: { order: "asc" },
        },
        comments: {
          where: { isInternal: false },
          select: { id: true, body: true, isInternal: true, createdAt: true, author: { select: { id: true, name: true, role: true } } },
          orderBy: { createdAt: "asc" },
        },
      },
      orderBy: { createdAt: "desc" },
      take: limit,
      skip,
    }),
    prisma.request.count({ where }),
  ]);
  return { email, requests, total, page, limit, totalPages: Math.ceil(total / limit) };
}

export async function listRequestsByPhrase(rawPhrase: string) {
  const phrase = rawPhrase.trim().replace(/\s+/g, " ").toLowerCase();
  if (!phrase) throw new AppError("Mã tra cứu không hợp lệ", 400);
  const rows = await prisma.request.findMany({
    where: { lookupPhrase: phrase },
    select: {
      id: true, title: true, category: true, priority: true,
      description: true, status: true, source: true, createdAt: true, updatedAt: true, completedAt: true,
      assignee: { select: { id: true, name: true, email: true } },
      department: { select: { id: true, slug: true, displayName: true } },
      steps: {
        select: { id: true, order: true, title: true, status: true, note: true, assigneeId: true, assignee: { select: { id: true, name: true, email: true } } },
        orderBy: { order: "asc" },
      },
      comments: {
        where: { isInternal: false },
        select: { id: true, body: true, isInternal: true, createdAt: true, author: { select: { id: true, name: true, role: true } } },
        orderBy: { createdAt: "asc" },
      },
    },
  });
  return { requests: rows, total: rows.length };
}

// ─── Claim request ────────────────────────────────────────────────────────────

export async function claimRequest(id: string, actorId: string, actorRole: string, actorDeptId?: string | null) {
  const actorKey = actorId.trim();
  if (!actorKey) throw new AppError("Actor không hợp lệ", 400);
  const role = normalizeRole(actorRole);
  const actorDeptKey = normalizeDepartmentId(actorDeptId);
  let fromStatus = "";

  const updated = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Request" WHERE id = ${id} FOR UPDATE`;
    const request = await tx.request.findUnique({ where: { id } });
    if (!request) throw new AppError("Not found", 404);
    const actor = await tx.user.findUnique({ where: { id: actorKey }, select: { role: true, departmentId: true } });
    if (!actor) throw new AppError("Actor không hợp lệ", 403);
    const effectiveRole = normalizeRole(actor.role);
    const effectiveDeptKey = normalizeDepartmentId(actor.departmentId);
    if (request.status === "PENDING_APPROVAL") throw new AppError("Request đang chờ duyệt", 400);
    if (!canClaimRequest(effectiveRole, effectiveDeptKey, request)) throw new AppError("Forbidden", 403);
    validateTransition(request.status, "IN_PROGRESS");
    fromStatus = request.status;

    const now = new Date();
    const isRespondBreached = request.slaRespondDeadline ? now > request.slaRespondDeadline : false;

    // Atomic: only claim if still unassigned AND status unchanged (prevents race/double-claim)
    // Also backfill departmentId from the agent's dept if request has none
    const claimData: Record<string, unknown> = {
      assigneeId: actorKey,
      status: "IN_PROGRESS",
      ...(isRespondBreached && !request.slaRespondBreached && { slaRespondBreached: true }),
    };
    if (!request.departmentId && effectiveDeptKey) claimData.departmentId = effectiveDeptKey;
    // Non-admin agents can claim: requests in their dept OR unassigned requests with no dept
    const deptWhere = (effectiveRole !== "ADMIN" && effectiveDeptKey)
      ? { OR: [{ departmentId: effectiveDeptKey }, { departmentId: null }] }
      : {};
    const count = await tx.request.updateMany({
      where: { id, assigneeId: null, status: request.status, ...deptWhere },
      data: claimData,
    });
    if (count.count === 0) throw new AppError("Request đã được nhận bởi người khác", 409);

    // Sync steps: update active or pending step assignee to actorKey, or create active step if none exist
    const activeStep = await tx.requestStep.findFirst({
      where: { requestId: id, status: "ACTIVE" },
      select: { id: true, assigneeId: true },
    });
    if (activeStep) {
      if (!activeStep.assigneeId) {
        await tx.requestStep.update({
          where: { id: activeStep.id },
          data: { assigneeId: actorKey },
        });
      }
    } else {
      const stepCount = await tx.requestStep.count({ where: { requestId: id } });
      if (stepCount === 0) {
        await tx.requestStep.create({
          data: {
            requestId: id,
            order: 1,
            title: "Xử lý yêu cầu",
            assigneeId: actorKey,
            status: "ACTIVE",
            startedAt: now,
            createdBy: actorKey,
          },
        });
      } else {
        const firstPending = await tx.requestStep.findFirst({
          where: { requestId: id, status: "PENDING" },
          orderBy: { order: "asc" },
          select: { id: true },
        });
        if (firstPending) {
          await tx.requestStep.update({
            where: { id: firstPending.id },
            data: { status: "ACTIVE", assigneeId: actorKey, startedAt: now },
          });
        }
      }
    }

    const r = await tx.request.findUnique({
      where: { id },
      include: {
        ...FULL_REQUEST_INCLUDE,
        watchers: { include: { user: { select: { id: true, email: true, notifPref: true } } } },
      },
    });
    await logAudit(tx, { requestId: id, actorId: actorKey, action: "STATUS_CHANGED", fromValue: request.status, toValue: "IN_PROGRESS" });
    await logAudit(tx, { requestId: id, actorId: actorKey, action: "ASSIGNED", toValue: actorKey });
    return r!;
  });

  // Cancel SLA respond check job since request has been claimed
  await slaQueue.remove(`sla-respond-${id}`).catch(() => undefined);

  // Notify requester about claim — best-effort; queue/email error must not fail the claim response
  const assignee = await prisma.user.findUnique({ where: { id: actorKey }, select: { name: true, email: true } });
  const targetRequester = updated.requester ?? (updated.publicRequesterEmail ? { email: updated.publicRequesterEmail, name: updated.publicRequesterName, notifPref: "EMAIL" } : null);
  if (targetRequester) {
    notify(targetRequester, "claim", updated as unknown as Record<string, unknown>).catch((err) => logger.error({ err }, "[claimRequest] notify requester error"));
  }
  // Notify watchers — exclude the claimer (assigneeId) to avoid self-notification — best-effort
  const watchers = ((updated as any).watchers?.map((w: any) => w.user) ?? [])
    .filter((u: any) => u.id !== actorKey);
  notifyAll(watchers, "status_change", { requestId: id, requestTitle: updated.title, newStatus: "IN_PROGRESS" })
    .catch((err) => logger.error({ err }, "[claimRequest] notify watchers error"));

  sendBotNotification(id, "status_change", `Yêu cầu #${id} đã được tiếp nhận bởi ${assignee?.name ?? "IT"}.`)
    .catch((err) => logger.error({ err }, "[claimRequest] bot notify error"));

  // Trigger ON_STATUS_CHANGE workflows — best-effort
  if ((updated as any).departmentId) {
    workflowQueue.add("trigger_status_change", {
      requestId: id,
      departmentId: (updated as any).departmentId,
      fromStatus,
      toStatus: "IN_PROGRESS",
    }).catch((err) => logger.error({ err }, "[claimRequest] workflowQueue error"));
  }

  return updated;
}

// ─── Hold request ─────────────────────────────────────────────────────────────

export async function holdRequest(id: string, actorId: string, actorRole: string) {
  const actorKey = actorId.trim();
  if (!actorKey) throw new AppError("Actor không hợp lệ", 400);
  const role = normalizeRole(actorRole);

  const updated = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Request" WHERE id = ${id} FOR UPDATE`;
    const request = await tx.request.findUnique({ where: { id } });
    if (!request) throw new AppError("Not found", 404);
    const isAdmin = isAdminRole(role);
    if (!isAdmin && request.assigneeId !== actorKey) throw new AppError("Chỉ người được giao request mới có thể tạm dừng", 403);
    validateTransition(request.status, "ON_HOLD");
    // Atomic: only hold if status is still IN_PROGRESS AND actor still owns it (prevents stale-ownership race)
    const count = await tx.request.updateMany({
      where: { id, status: "IN_PROGRESS", ...(!isAdmin && { assigneeId: actorKey }) },
      data: { status: "ON_HOLD", holdStartedAt: new Date() },
    });
    if (count.count === 0) throw new AppError("Request không ở trạng thái có thể tạm dừng", 409);
    const r = await tx.request.findUnique({ where: { id }, include: FULL_REQUEST_INCLUDE });
    await logAudit(tx, { requestId: id, actorId: actorKey, action: "STATUS_CHANGED", fromValue: "IN_PROGRESS", toValue: "ON_HOLD" });
    return r!;
  });

  // Pause SLA jobs — remove both resolve and respond check so they don't fire while on hold
  await slaQueue.remove(`sla-${id}`).catch(() => undefined);
  await slaQueue.remove(`sla-respond-${id}`).catch(() => undefined);
  await slaQueue.remove(`sla-escalate-${id}`).catch(() => undefined);

  if (updated.requester) {
    notify(updated.requester, "status_change", { requestId: id, requestTitle: updated.title, newStatus: "ON_HOLD" })
      .catch((err) => logger.error({ err }, "[holdRequest] notify error"));
  }

  sendBotNotification(id, "status_change", `Yêu cầu #${id} đã được tạm dừng xử lý.`)
    .catch((err) => logger.error({ err }, "[holdRequest] bot notify error"));

  return updated;
}

// ─── Resume request ───────────────────────────────────────────────────────────

export async function resumeRequest(id: string, actorId: string, actorRole: string) {
  const actorKey = actorId.trim();
  if (!actorKey) throw new AppError("Actor không hợp lệ", 400);
  const role = normalizeRole(actorRole);

  const updated = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Request" WHERE id = ${id} FOR UPDATE`;
    // Re-read inside transaction to get fresh holdStartedAt (prevents stale-read race)
    const fresh = await tx.request.findUnique({ where: { id }, select: { assigneeId: true, status: true, holdStartedAt: true, slaDeadline: true, slaRespondDeadline: true, slaAccumulatedHoldMs: true, slaBreached: true, slaRespondBreached: true } });
    if (!fresh) throw new AppError("Not found", 404);
    const isAdmin = isAdminRole(role);
    if (!isAdmin && fresh.assigneeId !== actorKey) throw new AppError("Chỉ người được giao request mới có thể tiếp tục", 403);
    validateTransition(fresh.status, "IN_PROGRESS");

    // Extend deadline by hold duration (elapsed calendar time while on hold)
    const now = new Date();
    const holdStart = fresh.holdStartedAt ?? now;
    const holdBusinessMs = Math.max(0, remainingBusinessMinutes(holdStart, now)) * 60 * 1000;
    const newDeadline = fresh.slaDeadline
      ? new Date(fresh.slaDeadline.getTime() + holdBusinessMs)
      : null;
    const newRespondDeadline = fresh.slaRespondDeadline && !fresh.slaRespondBreached
      ? new Date(fresh.slaRespondDeadline.getTime() + holdBusinessMs)
      : null;

    // Atomic: only resume if status is still ON_HOLD AND actor still owns it (prevents stale-ownership race)
    const count = await tx.request.updateMany({
      where: { id, status: "ON_HOLD", ...(!isAdmin && { assigneeId: actorKey }) },
      data: {
        status: "IN_PROGRESS",
        holdStartedAt: null,
        slaAccumulatedHoldMs: (fresh.slaAccumulatedHoldMs ?? 0) + holdBusinessMs,
        ...(newDeadline && { slaDeadline: newDeadline }),
        ...(newRespondDeadline && { slaRespondDeadline: newRespondDeadline }),
      },
    });
    if (count.count === 0) throw new AppError("Request không ở trạng thái có thể tiếp tục", 409);

    const r = await tx.request.findUnique({ where: { id }, include: FULL_REQUEST_INCLUDE });
    await logAudit(tx, { requestId: id, actorId: actorKey, action: "STATUS_CHANGED", fromValue: "ON_HOLD", toValue: "IN_PROGRESS" });
    return { r: r!, newDeadline, newRespondDeadline, wasBreached: fresh.slaBreached };
  });

  // Re-enqueue SLA jobs with fresh deadlines — best-effort after DB commit
  // Clamp to BullMQ 32-bit limit; Math.max(0) so past deadlines fire immediately
  if (updated.wasBreached) {
    slaQueue.add("sla_escalate", { requestId: id }, { delay: SLA_ESCALATION_DELAY_MS, jobId: `sla-escalate-${id}` })
      .catch((err) => logger.error({ err }, "[resumeRequest] sla escalate queue error"));
  } else if (updated.newDeadline) {
    const delay = Math.min(Math.max(0, updated.newDeadline.getTime() - Date.now()), BULLMQ_MAX_DELAY_MS);
    slaQueue.add("sla_check", { requestId: id }, { delay, jobId: `sla-${id}` })
      .catch((err) => logger.error({ err }, "[resumeRequest] slaQueue error"));
  }
  if (updated.newRespondDeadline) {
    const delay = Math.min(Math.max(0, updated.newRespondDeadline.getTime() - Date.now()), BULLMQ_MAX_DELAY_MS);
    slaQueue.add("sla_respond_check", { requestId: id }, { delay, jobId: `sla-respond-${id}` })
      .catch((err) => logger.error({ err }, "[resumeRequest] slaRespondQueue error"));
  }

  if (updated.r.requester) {
    notify(updated.r.requester, "status_change", { requestId: id, requestTitle: updated.r.title, newStatus: "IN_PROGRESS" })
      .catch((err) => logger.error({ err }, "[resumeRequest] notify error"));
  }

  sendBotNotification(id, "status_change", `Yêu cầu #${id} đã được tiếp tục xử lý.`)
    .catch((err) => logger.error({ err }, "[resumeRequest] bot notify error"));

  return updated.r;
}

// ─── Complete request ─────────────────────────────────────────────────────────

export async function completeRequest(id: string, actorId: string, rawNotes?: unknown, actorRole?: string) {
  const actorKey = actorId.trim();
  if (!actorKey) throw new AppError("Actor không hợp lệ", 400);
  const role = normalizeRole(actorRole ?? "");
  const parsed = completeRequestSchema.safeParse({ notes: rawNotes });
  if (!parsed.success) throw new AppError(parsed.error.issues[0]?.message ?? "Invalid input", 400);

  const completedAt = new Date();
  let fromStatus = "";
  const updated = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Request" WHERE id = ${id} FOR UPDATE`;
    const request = await tx.request.findUnique({ where: { id }, include: FULL_REQUEST_INCLUDE });
    if (!request) throw new AppError("Not found", 404);
    const isAdmin = isAdminRole(role);
    const isDeptAdmin = role === "DEPT_ADMIN";

    if (!isAdmin && !isDeptAdmin && request.assigneeId !== actorKey) {
      throw new AppError("Chỉ người được giao request mới có thể hoàn thành", 403);
    }

    // If request has steps, only allow complete when actor is on the last active step
    // (no PENDING steps after the current ACTIVE one) — unless admin/dept_admin
    if (!isAdmin && !isDeptAdmin) {
      const steps = await tx.requestStep.findMany({
        where: { requestId: id },
        select: { id: true, order: true, status: true, assigneeId: true },
        orderBy: { order: "asc" },
      });
      if (steps.length > 0) {
        const activeStep = steps.find(s => s.status === "ACTIVE");
        const hasPendingAfter = activeStep
          ? steps.some(s => s.status === "PENDING" && s.order > activeStep.order)
          : false;
        if (hasPendingAfter) {
          throw new AppError("Vẫn còn bước xử lý chưa hoàn thành — hãy dùng 'Chuyển tiếp' thay vì hoàn thành request", 409);
        }
        if (activeStep && activeStep.assigneeId !== actorKey) {
          throw new AppError("Chỉ người đang xử lý bước cuối mới có thể hoàn thành request", 403);
        }
      }
    }

    validateTransition(request.status, "RESOLVED");
    fromStatus = request.status;

    // Check breach status at the time of resolution
    const isBreachedNow = request.slaDeadline ? completedAt > request.slaDeadline : false;
    const isRespondBreachedNow = request.slaRespondDeadline ? completedAt > request.slaRespondDeadline : false;
    const finalSlaBreached = request.slaBreached || isBreachedNow;
    const finalSlaRespondBreached = request.slaRespondBreached || isRespondBreachedNow;

    // Atomic: only resolve if status unchanged since we read it (prevents concurrent state corruption)
    const count = await tx.request.updateMany({
      where: { id, status: request.status, ...(!isAdmin && { assigneeId: actorKey }) },
      data: {
        status: "RESOLVED",
        completedAt,
        assigneeId: request.assigneeId || actorKey,
        slaBreached: finalSlaBreached,
        slaRespondBreached: finalSlaRespondBreached,
      },
    });
    if (count.count === 0) throw new AppError("Trạng thái request đã thay đổi, vui lòng thử lại", 409);

    // Auto-finish any remaining open steps so they don't dangle after resolution
    await tx.requestStep.updateMany({
      where: { requestId: id, status: "ACTIVE" },
      data: { status: "DONE", completedAt, completedBy: actorKey },
    });
    await tx.requestStep.updateMany({
      where: { requestId: id, status: "PENDING" },
      data: { status: "SKIPPED" },
    });

    // Update linked License status and paymentStatus if exists in formData
    const fd = request.formData as any;
    if (fd && typeof fd === "object" && fd.licenseId) {
      await tx.license.update({
        where: { id: fd.licenseId },
        data: {
          status: "ACTIVE",
          paymentStatus: "PAID",
        }
      });
    }

    await logAudit(tx, { requestId: id, actorId: actorKey, action: "STATUS_CHANGED", fromValue: request.status, toValue: "RESOLVED" });

    if (parsed.data.notes) {
      await tx.comment.create({
        data: { requestId: id, authorId: actorKey, body: parsed.data.notes, isInternal: false },
      });
    }

    const r = await tx.request.findUnique({
      where: { id },
      include: {
        ...FULL_REQUEST_INCLUDE,
        watchers: { include: { user: { select: { id: true, email: true, notifPref: true } } } },
      },
    });
    return r!;
  });

  // Cancel SLA job
  await slaQueue.remove(`sla-${id}`).catch(() => undefined);
  await slaQueue.remove(`sla-escalate-${id}`).catch(() => undefined);

  // Trigger ON_STATUS_CHANGE workflows — best-effort
  if ((updated as any).departmentId) {
    workflowQueue.add("trigger_status_change", {
      requestId: id,
      departmentId: (updated as any).departmentId,
      fromStatus,
      toStatus: "RESOLVED",
    }).catch((err) => logger.error({ err }, "[completeRequest] workflowQueue error"));
  }

  // Email/CSAT notifications — fire-and-forget; queue errors must not fail the response
  // after DB has already committed the RESOLVED state. Only pass requestId — worker queries what it needs.
  emailQueue.add("completion", { requestId: id, notes: parsed.data.notes ?? null, idempotencyKey: `email:completion:${id}` }, { jobId: `email-completion-${id}` })
    .catch((err) => logger.error({ err }, "[completeRequest] completion queue error"));
  emailQueue.add("csat_invite", { requestId: id, idempotencyKey: `email:csat-invite:${id}` }, { delay: 60 * 60 * 1000, jobId: `email-csat-invite-${id}` })
    .catch((err) => logger.error({ err }, "[completeRequest] csat_invite queue error"));

  sendBotNotification(id, "resolved", `Yêu cầu #${id} đã được giải quyết. Nếu chưa ổn, gửi /reopen ${id} để mở lại.\nĐánh giá dịch vụ: /rate ${id} <1-5> [nhận xét]`)
    .catch((err) => logger.error({ err }, "[completeRequest] bot notify error"));

  return updated;
}

export async function closeRequest(id: string, actorId: string, actorRole?: string) {
  const actorKey = actorId.trim();
  if (!actorKey) throw new AppError("Actor không hợp lệ", 400);
  let fromStatus = "";
  const updated = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Request" WHERE id = ${id} FOR UPDATE`;
    const request = await tx.request.findUnique({ where: { id }, include: FULL_REQUEST_INCLUDE });
    if (!request) throw new AppError("Not found", 404);
    const isAdmin = isAdminRole(actorRole);
    if (!canCloseRequest(request, actorKey, actorRole)) throw new AppError("Chỉ người được giao request mới có thể đóng", 403);
    if (request.status === "CLOSED") return request;
    validateTransition(request.status, "CLOSED");
    fromStatus = request.status;

    const count = await tx.request.updateMany({
      where: { id, status: "RESOLVED", ...(!isAdmin && { assigneeId: actorKey }) },
      data: { status: "CLOSED" },
    });
    if (count.count === 0) throw new AppError("Request không ở trạng thái có thể đóng", 409);

    const r = await tx.request.findUnique({ where: { id }, include: FULL_REQUEST_INCLUDE });
    await logAudit(tx, { requestId: id, actorId: actorKey, action: "STATUS_CHANGED", fromValue: "RESOLVED", toValue: "CLOSED" });
    return r!;
  });

  if (fromStatus && (updated as any).departmentId) {
    workflowQueue.add("trigger_status_change", {
      requestId: id,
      departmentId: (updated as any).departmentId,
      fromStatus,
      toStatus: "CLOSED",
    }).catch((err) => logger.error({ err }, "[closeRequest] workflowQueue error"));
  }

  emailQueue.add("status_change", { requestId: id, status: "CLOSED", idempotencyKey: `email:status-change:${id}:CLOSED` }, { jobId: `email-status-change-${id}-CLOSED` })
    .catch((err) => logger.error({ err }, "[closeRequest] status_change email error"));

  return updated;
}

export async function acceptRequest(id: string, actorId: string) {
  const actorKey = actorId.trim();
  if (!actorKey) throw new AppError("Actor không hợp lệ", 400);
  let fromStatus = "";
  const updated = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Request" WHERE id = ${id} FOR UPDATE`;
    const request = await tx.request.findUnique({ where: { id }, include: FULL_REQUEST_INCLUDE });
    if (!request) throw new AppError("Not found", 404);
    if (!canAcceptResolvedRequest(request, actorKey)) throw new AppError("Chỉ người tạo yêu cầu mới có thể xác nhận hoàn thành", 403);
    if (request.status === "CLOSED") return request;
    validateTransition(request.status, "CLOSED");
    fromStatus = request.status;

    const count = await tx.request.updateMany({
      where: { id, requesterId: actorKey, status: "RESOLVED" },
      data: { status: "CLOSED" },
    });
    if (count.count === 0) throw new AppError("Request không ở trạng thái có thể xác nhận", 409);

    const r = await tx.request.findUnique({ where: { id }, include: FULL_REQUEST_INCLUDE });
    await logAudit(tx, {
      requestId: id,
      actorId: actorKey,
      action: "STATUS_CHANGED",
      fromValue: "RESOLVED",
      toValue: "CLOSED",
      meta: { acceptedByRequester: true },
    });
    return r!;
  });

  if (fromStatus && (updated as any).departmentId) {
    workflowQueue.add("trigger_status_change", {
      requestId: id,
      departmentId: (updated as any).departmentId,
      fromStatus,
      toStatus: "CLOSED",
    }).catch((err) => logger.error({ err }, "[acceptRequest] workflowQueue error"));
  }

  emailQueue.add("status_change", { requestId: id, status: "CLOSED", idempotencyKey: `email:status-change:${id}:CLOSED` }, { jobId: `email-status-change-${id}-CLOSED` })
    .catch((err) => logger.error({ err }, "[acceptRequest] status_change email error"));

  return updated;
}

// ─── Request Steps ────────────────────────────────────────────────────────────

const STEP_SELECT = {
  id: true,
  order: true,
  title: true,
  assigneeId: true,
  assignee: { select: { id: true, name: true, email: true } },
  assignees: { select: { id: true, name: true, email: true } },
  departmentId: true,
  department: { select: { id: true, displayName: true } },
  note: true,
  status: true,
  startedAt: true,
  completedAt: true,
  completedBy: true,
  createdAt: true,
  createdBy: true,
} as const;

export async function getRequestSteps(requestId: string, actorId: string, actorRole: string) {
  const role = normalizeRole(actorRole);
  const request = await prisma.request.findUnique({
    where: { id: requestId },
    select: { id: true, requesterId: true, assigneeId: true, departmentId: true },
  });
  if (!request) throw new AppError("Not found", 404);
  if (!canViewRequest(role, actorId, null, request)) throw new AppError("Forbidden", 403);

  return prisma.requestStep.findMany({
    where: { requestId },
    orderBy: { order: "asc" },
    select: STEP_SELECT,
  });
}

export async function addRequestStep(
  requestId: string,
  body: unknown,
  actorId: string,
  actorRole: string,
) {
  const schema = z.object({
    title: z.string().trim().min(1).max(200),
    assigneeId: z.string().cuid().optional().nullable(),
    assigneeIds: z.array(z.string().cuid()).optional(),
    note: z.string().trim().max(2000).optional().nullable(),
  });
  const parsed = schema.safeParse(body);
  if (!parsed.success) throw new AppError(parsed.error.issues[0]?.message ?? "Invalid input", 400);

  const rawAssigneeIds = Array.from(new Set([
    ...(parsed.data.assigneeIds ?? []),
    ...(parsed.data.assigneeId ? [parsed.data.assigneeId] : []),
  ]));
  if (rawAssigneeIds.length === 0) {
    throw new AppError("Vui lòng chọn người xử lý", 400);
  }

  const role = normalizeRole(actorRole);
  const isAdmin = isAdminRole(role);
  const actorKey = actorId.trim();

  if (!isAdmin && !isAgentRole(role) && role !== "DEPT_ADMIN") {
    throw new AppError("Forbidden", 403);
  }

  const primaryAssigneeId = rawAssigneeIds[0] ?? null;

  type AddStepEmail = { requestTitle: string; stepId: string; stepTitle: string; stepNote: string | null; assigneeIds: string[] } | null;
  const _addEmail: { payload: AddStepEmail } = { payload: null };

  const step = await prisma.$transaction(async (tx) => {
    const request = await tx.request.findUnique({
      where: { id: requestId },
      select: { id: true, title: true, status: true, assigneeId: true },
    });
    if (!request) throw new AppError("Not found", 404);
    if (request.status === "RESOLVED" || request.status === "CLOSED") {
      throw new AppError("Không thể thêm bước cho request đã đóng", 409);
    }

    // Check if there's already an ACTIVE step
    const count = await tx.requestStep.count({ where: { requestId } });
    const hasActive = await tx.requestStep.findFirst({ where: { requestId, status: "ACTIVE" } });
    const order = count + 1;
    const now = new Date();

    const stepStatus = (!hasActive && request.status === "OPEN") ? "ACTIVE" : "PENDING";
    const deptId = (!hasActive && primaryAssigneeId)
      ? await resolvePhongDeptId(primaryAssigneeId, tx)
      : null;

    const newStep = await tx.requestStep.create({
      data: {
        requestId,
        order,
        title: parsed.data.title,
        assigneeId: primaryAssigneeId,
        assignees: { connect: rawAssigneeIds.map(id => ({ id })) },
        note: parsed.data.note ?? null,
        status: stepStatus,
        startedAt: stepStatus === "ACTIVE" ? now : null,
        departmentId: deptId ?? null,
        createdBy: actorKey,
      },
      select: STEP_SELECT,
    });

    if (stepStatus === "ACTIVE") {
      await tx.request.update({
        where: { id: requestId },
        data: { assigneeId: primaryAssigneeId, status: "IN_PROGRESS" },
      });
      await logAudit(tx, {
        requestId,
        actorId: actorKey,
        action: "ASSIGNED",
        fromValue: request.assigneeId,
        toValue: primaryAssigneeId,
        meta: { action: "step_auto_activated", stepTitle: parsed.data.title, assigneeIds: rawAssigneeIds },
      });
      _addEmail.payload = {
        requestTitle: request.title,
        stepId: newStep.id,
        stepTitle: parsed.data.title,
        stepNote: parsed.data.note ?? null,
        assigneeIds: rawAssigneeIds,
      };
    }

    await logAudit(tx, {
      requestId,
      actorId: actorKey,
      action: "FIELD_UPDATED",
      meta: { action: "step_added", stepTitle: parsed.data.title },
    });

    return newStep;
  });

  if (_addEmail.payload) {
    const p = _addEmail.payload;
    enqueueStepAssignedEmail(requestId, p.requestTitle, p.stepId, p.stepTitle, p.stepNote, p.assigneeIds).catch(() => { });
    const stepIdempotencyKey = `email:status-change:${requestId}:${p.stepId}:${Date.now()}`;
    emailQueue.add("status_change", {
      requestId,
      status: "IN_PROGRESS",
      stepTitle: p.stepTitle,
      idempotencyKey: stepIdempotencyKey,
    }, { jobId: `email-step-add-${requestId}-${p.stepId}-${Date.now()}` })
      .catch((err) => logger.error({ err }, "[createStep] status_change queue error"));
  }

  return step;
}

async function enqueueStepAssignedEmail(
  requestId: string,
  requestTitle: string,
  stepId: string,
  stepTitle: string,
  stepNote: string | null | undefined,
  assigneeIds: string | string[] | null | undefined,
) {
  const ids = Array.isArray(assigneeIds) ? assigneeIds : (assigneeIds ? [assigneeIds] : []);
  const cleanIds = Array.from(new Set(ids.filter(Boolean)));
  if (cleanIds.length === 0) return;

  await emailQueue.add(
    "step_assigned",
    {
      requestId,
      requestTitle,
      stepTitle,
      stepNote: stepNote ?? null,
      assigneeId: cleanIds[0],
      assigneeIds: cleanIds,
      idempotencyKey: `email:step_assigned:${stepId}:${cleanIds.join("_")}:${Date.now()}`
    },
    { jobId: `email-step-assigned-${stepId}-${Date.now()}` },
  );
}

export async function advanceStep(
  requestId: string,
  stepId: string,
  body: unknown,
  actorId: string,
  actorRole: string,
) {
  const schema = z.object({
    // "complete" = mark this step done and activate next; "finish" = mark done and resolve the whole request
    action: z.enum(["complete", "finish"]),
    // optional: create a new next step on-the-fly if no pending steps exist
    nextStep: z.object({
      title: z.string().trim().min(1).max(200),
      assigneeId: z.string().cuid().optional().nullable(),
      assigneeIds: z.array(z.string().cuid()).optional(),
      note: z.string().trim().max(2000).optional().nullable(),
    }).optional(),
    note: z.string().trim().max(2000).optional().nullable(),
    requestApproval: z.boolean().optional(),
    approverId: z.string().cuid().optional().nullable(),
  });
  const parsed = schema.safeParse(body);
  if (!parsed.success) throw new AppError(parsed.error.issues[0]?.message ?? "Invalid input", 400);

  const role = normalizeRole(actorRole);
  const isAdmin = isAdminRole(role);
  const actorKey = actorId.trim();

  const _email: { payload: { requestTitle: string; stepId: string; stepTitle: string; stepNote: string | null; assigneeId?: string; assigneeIds?: string[] } | null } = { payload: null };

  const result = await prisma.$transaction(async (tx) => {
    const request = await tx.request.findUnique({
      where: { id: requestId },
      select: { id: true, title: true, status: true, assigneeId: true, formData: true },
    });
    if (!request) throw new AppError("Not found", 404);

    const step = await tx.requestStep.findUnique({
      where: { id: stepId },
      select: {
        id: true, requestId: true, assigneeId: true, assignees: { select: { id: true } }, order: true, status: true, title: true,
      },
    });
    if (!step || step.requestId !== requestId) throw new AppError("Step không tồn tại", 404);
    if (step.status !== "ACTIVE") throw new AppError("Chỉ có thể chuyển tiếp step đang active", 409);

    const isAssigned = step.assigneeId === actorKey || step.assignees.some((a) => a.id === actorKey);
    if (!isAdmin && !isAgentRole(role) && !isAssigned) {
      throw new AppError("Chỉ người được giao bước này mới có thể chuyển tiếp", 403);
    }
    if (parsed.data.action === "finish" && !parsed.data.note?.trim()) {
      throw new AppError("Bắt buộc nhập ghi chú khi hoàn thành yêu cầu", 400);
    }

    const now = new Date();

    // Mark current step DONE
    await tx.requestStep.update({
      where: { id: stepId },
      data: {
        status: "DONE",
        completedAt: now,
        completedBy: actorKey,
        ...(parsed.data.note ? { note: parsed.data.note } : {}),
      },
    });

    if (parsed.data.note) {
      await tx.comment.create({
        data: { requestId, authorId: actorKey, body: parsed.data.note, isInternal: true },
      });
    }

    if (parsed.data.requestApproval) {
      let approver: { id: string; name: string | null; email: string; departmentId: string | null } | null = null;
      let approverSource = "autoCascade";

      if (parsed.data.approverId?.trim()) {
        const selectedApprover = await tx.user.findUnique({
          where: { id: parsed.data.approverId.trim() },
          select: { id: true, name: true, email: true, departmentId: true },
        });
        if (!selectedApprover) throw new AppError("Người duyệt được chọn không tồn tại", 404);
        approver = selectedApprover;
        approverSource = "manualSelection";
      } else {
        const fullReq = await tx.request.findUnique({ where: { id: requestId }, select: { requesterId: true, departmentId: true } });
        if (!fullReq) throw new AppError("Not found", 404);
        const employeeChain = await resolveRequesterEmployeeChain(fullReq.requesterId, tx);

        approver = employeeChain.directSupervisor?.user ?? null;
        approverSource = "directSupervisor";

        if (!approver?.id) {
          approver = employeeChain.seniorManager?.user ?? null;
          approverSource = "seniorManager";
        }
        if (!approver?.id) {
          approver = employeeChain.orgManager?.user ?? null;
          approverSource = "orgManager";
        }
        if (!approver?.id && fullReq.departmentId) {
          const deptAdmin = await tx.user.findFirst({
            where: { role: "DEPT_ADMIN", departmentId: fullReq.departmentId },
            select: { id: true, name: true, email: true, departmentId: true },
          });
          approver = deptAdmin;
          approverSource = "deptAdmin";
        }
        if (!approver?.id) {
          const adminUser = await tx.user.findFirst({
            where: { role: "ADMIN" },
            select: { id: true, name: true, email: true, departmentId: true },
          });
          approver = adminUser;
          approverSource = "adminFallback";
        }
      }

      if (!approver?.id) {
        throw new AppError("Không tìm được người duyệt phù hợp (quản lý trực tiếp, quản lý cấp cao, hoặc trưởng phòng).", 400);
      }

      const approvalStepTitle = `Cấp phê duyệt: ${approver.name || approver.email}`;

      const approvalStep = await tx.requestStep.create({
        data: {
          requestId,
          order: step.order + 1,
          title: approvalStepTitle,
          assigneeId: approver.id,
          status: "ACTIVE",
          startedAt: now,
          createdBy: actorKey,
        },
        select: STEP_SELECT,
      });

      if (parsed.data.nextStep) {
        await tx.requestStep.create({
          data: {
            requestId,
            order: step.order + 2,
            title: parsed.data.nextStep.title,
            assigneeId: parsed.data.nextStep.assigneeId ?? null,
            note: parsed.data.nextStep.note ?? null,
            status: "PENDING",
            createdBy: actorKey,
          },
        });
      }

      await tx.approvalRequest.create({
        data: { requestId, approverId: approver.id, status: "PENDING" },
      });

      await tx.request.update({
        where: { id: requestId },
        data: { status: "PENDING_APPROVAL", assigneeId: approver.id },
      });

      await logAudit(tx, {
        requestId,
        actorId: actorKey,
        action: "APPROVAL_REQUESTED",
        fromValue: request.status,
        toValue: approver.id,
        meta: { via: "step_advance", stepId, approverSource },
      });

      await logAudit(tx, {
        requestId,
        actorId: actorKey,
        action: "STATUS_CHANGED",
        fromValue: request.status,
        toValue: "PENDING_APPROVAL",
        meta: { reason: "step_advance_approval_requested" },
      });

      return { done: false, approvalRequested: true, nextStep: approvalStep };
    }

    if (parsed.data.action === "finish") {
      // Skip remaining pending steps, then resolve request
      await tx.requestStep.updateMany({
        where: { requestId, status: "PENDING" },
        data: { status: "SKIPPED" },
      });
      const count = await tx.request.updateMany({
        where: { id: requestId, status: { not: "RESOLVED" } },
        data: { status: "RESOLVED", completedAt: now },
      });
      if (count.count > 0) {
        await logAudit(tx, {
          requestId,
          actorId: actorKey,
          action: "STATUS_CHANGED",
          fromValue: request.status,
          toValue: "RESOLVED",
          meta: { via: "step_finish", stepId },
        });

        // Update linked License status and paymentStatus if exists in formData
        const fd = request.formData as any;
        if (fd && typeof fd === "object" && fd.licenseId) {
          await tx.license.update({
            where: { id: fd.licenseId },
            data: {
              status: "ACTIVE",
              paymentStatus: "PAID",
            }
          });
        }
      }
      return { done: true, nextStep: null };
    }

    // action === "complete" — activate the next step
    let nextStep = await tx.requestStep.findFirst({
      where: { requestId, status: "PENDING" },
      orderBy: { order: "asc" },
    });

    if (!nextStep && parsed.data.nextStep) {
      // Create a new step on-the-fly
      const rawNextAssigneeIds = Array.from(new Set([
        ...(parsed.data.nextStep.assigneeIds ?? []),
        ...(parsed.data.nextStep.assigneeId ? [parsed.data.nextStep.assigneeId] : []),
      ])).filter(Boolean);
      const primaryNextAssigneeId = rawNextAssigneeIds[0] ?? null;

      const totalCount = await tx.requestStep.count({ where: { requestId } });
      nextStep = await tx.requestStep.create({
        data: {
          requestId,
          order: totalCount + 1,
          title: parsed.data.nextStep.title,
          assigneeId: primaryNextAssigneeId,
          assignees: { connect: rawNextAssigneeIds.map((id) => ({ id })) },
          note: parsed.data.nextStep.note ?? null,
          status: "PENDING",
          createdBy: actorKey,
        },
      });
    }

    if (nextStep) {
      const nextDeptId = await resolvePhongDeptId(nextStep.assigneeId ?? null, tx);
      await tx.requestStep.update({
        where: { id: nextStep.id },
        data: { status: "ACTIVE", startedAt: now, departmentId: nextDeptId },
      });
      // Update request assigneeId to next step's assignee
      const newAssigneeId = nextStep.assigneeId ?? null;
      await tx.request.update({
        where: { id: requestId },
        data: { assigneeId: newAssigneeId, status: "IN_PROGRESS" },
      });
      const activated = await tx.requestStep.findUnique({
        where: { id: nextStep.id },
        select: STEP_SELECT,
      });
      const stepAssigneeIds = Array.from(new Set([
        ...(activated?.assignees?.map((a) => a.id) ?? []),
        ...(nextStep.assigneeId ? [nextStep.assigneeId] : []),
      ])).filter(Boolean);

      await logAudit(tx, {
        requestId,
        actorId: actorKey,
        action: "ASSIGNED",
        fromValue: step.assigneeId,
        toValue: newAssigneeId,
        meta: { handoffFrom: stepId, handoffTo: nextStep.id, assigneeIds: stepAssigneeIds },
      });
      if (stepAssigneeIds.length > 0) {
        _email.payload = {
          requestTitle: request.title,
          stepId: nextStep.id,
          stepTitle: nextStep.title,
          stepNote: nextStep.note ?? null,
          assigneeIds: stepAssigneeIds,
        };
      }
      return { done: false, nextStep: activated };
    }

    // No next step — last step done, auto-resolve the request
    const count = await tx.request.updateMany({
      where: { id: requestId, status: { not: "RESOLVED" } },
      data: { status: "RESOLVED", completedAt: now },
    });
    if (count.count > 0) {
      await logAudit(tx, {
        requestId,
        actorId: actorKey,
        action: "STATUS_CHANGED",
        fromValue: request.status,
        toValue: "RESOLVED",
        meta: { via: "step_last_done", stepId, stepTitle: step.title },
      });

      // Update linked License status and paymentStatus if exists in formData
      const fd = request.formData as any;
      if (fd && typeof fd === "object" && fd.licenseId) {
        await tx.license.update({
          where: { id: fd.licenseId },
          data: {
            status: "ACTIVE",
            paymentStatus: "PAID",
          }
        });
      }
    }
    return { done: true, nextStep: null };
  });

  // Notify next step assignee after transaction commits
  if (_email.payload) {
    const p = _email.payload;
    enqueueStepAssignedEmail(requestId, p.requestTitle, p.stepId, p.stepTitle, p.stepNote, p.assigneeIds ?? p.assigneeId).catch(() => { });
  }

  // When request resolved via step (action=finish or last step done), notify requester
  if (result.done) {
    emailQueue.add("completion", { requestId, notes: parsed.data.note ?? null, idempotencyKey: `email:completion:${requestId}` }, { jobId: `email-completion-${requestId}` })
      .catch((err) => logger.error({ err }, "[advanceStep] completion queue error"));
    emailQueue.add("csat_invite", { requestId, idempotencyKey: `email:csat-invite:${requestId}` }, { delay: 60 * 60 * 1000, jobId: `email-csat-invite-${requestId}` })
      .catch((err) => logger.error({ err }, "[advanceStep] csat_invite queue error"));
  } else if (result.nextStep) {
    const stepIdempotencyKey = `email:status-change:${requestId}:${result.nextStep.id}:${Date.now()}`;
    emailQueue.add("status_change", {
      requestId,
      status: "IN_PROGRESS",
      stepTitle: result.nextStep.title,
      idempotencyKey: stepIdempotencyKey,
    }, { jobId: `email-step-${requestId}-${result.nextStep.id}-${Date.now()}` })
      .catch((err) => logger.error({ err }, "[advanceStep] status_change queue error"));
  }

  return result;
}

// PENDING → ACTIVE: assignee (or admin/IT) claims a step to start working on it
export async function claimStep(
  requestId: string,
  stepId: string,
  actorId: string,
  actorRole: string,
) {
  const role = normalizeRole(actorRole);
  const isAdmin = isAdminRole(role);
  const actorKey = actorId.trim();

  return prisma.$transaction(async (tx) => {
    const request = await tx.request.findUnique({
      where: { id: requestId },
      select: { id: true, status: true, assigneeId: true },
    });
    if (!request) throw new AppError("Not found", 404);
    if (request.status === "RESOLVED" || request.status === "CLOSED") {
      throw new AppError("Yêu cầu đã đóng", 409);
    }

    const step = await tx.requestStep.findUnique({
      where: { id: stepId },
      select: {
        id: true, requestId: true, assigneeId: true, assignees: { select: { id: true } }, status: true, title: true,
      },
    });
    if (!step || step.requestId !== requestId) throw new AppError("Step không tồn tại", 404);
    if (step.status !== "PENDING") throw new AppError("Chỉ có thể nhận step đang chờ", 409);

    const isAssigned = step.assigneeId === actorKey || step.assignees.some((a) => a.id === actorKey);
    if (!isAdmin && !isAgentRole(role) && !isAssigned) {
      throw new AppError("Chỉ người được giao bước này mới có thể nhận", 403);
    }

    // Only one ACTIVE step at a time
    const existing = await tx.requestStep.findFirst({
      where: { requestId, status: "ACTIVE" },
    });
    if (existing) throw new AppError("Đang có bước khác đang xử lý. Hoàn thành bước đó trước.", 409);

    const now = new Date();
    const deptId = await resolvePhongDeptId(step.assigneeId, tx);

    await tx.requestStep.update({
      where: { id: stepId },
      data: { status: "ACTIVE", startedAt: now, departmentId: deptId },
    });

    // Keep request.assigneeId in sync with whoever is actively working
    const newAssigneeId = step.assigneeId ?? actorKey;
    await tx.request.update({
      where: { id: requestId },
      data: { assigneeId: newAssigneeId, status: "IN_PROGRESS" },
    });

    await logAudit(tx, {
      requestId,
      actorId: actorKey,
      action: "ASSIGNED",
      fromValue: request.assigneeId,
      toValue: newAssigneeId,
      meta: { action: "step_claimed", stepId, stepTitle: step.title },
    });

    return tx.requestStep.findUnique({ where: { id: stepId }, select: STEP_SELECT });
  });
}

// Edit title/assignee/note — allowed on PENDING or ACTIVE steps, admin/IT/DEPT_ADMIN only
export async function editStep(
  requestId: string,
  stepId: string,
  body: unknown,
  actorId: string,
  actorRole: string,
) {
  const schema = z.object({
    title: z.string().trim().min(1).max(200).optional(),
    assigneeId: z.string().cuid().nullable().optional(),
    assigneeIds: z.array(z.string().cuid()).optional(),
    note: z.string().trim().max(2000).nullable().optional(),
  });
  const parsed = schema.safeParse(body);
  if (!parsed.success) throw new AppError(parsed.error.issues[0]?.message ?? "Invalid input", 400);

  const role = normalizeRole(actorRole);
  const isPrivileged = isAdminRole(role) || isAgentRole(role) || role === "DEPT_ADMIN";

  return prisma.$transaction(async (tx) => {
    const step = await tx.requestStep.findUnique({
      where: { id: stepId },
      select: {
        id: true, requestId: true, status: true, assigneeId: true, assignees: { select: { id: true } },
      },
    });
    if (!step || step.requestId !== requestId) throw new AppError("Step không tồn tại", 404);
    if (step.status === "DONE" || step.status === "SKIPPED") {
      throw new AppError("Không thể sửa step đã hoàn thành", 409);
    }

    const isStepAssignee = step.assigneeId === actorId || step.assignees.some((a) => a.id === actorId);
    if (!isPrivileged && !isStepAssignee) throw new AppError("Forbidden", 403);

    const update: Record<string, unknown> = {};
    if (parsed.data.title !== undefined) update.title = parsed.data.title;
    if (parsed.data.note !== undefined) update.note = parsed.data.note;

    let newPrimaryId: string | null = step.assigneeId;
    if (parsed.data.assigneeIds !== undefined || parsed.data.assigneeId !== undefined) {
      const rawIds = Array.from(new Set([
        ...(parsed.data.assigneeIds ?? []),
        ...(parsed.data.assigneeId ? [parsed.data.assigneeId] : []),
      ]));
      newPrimaryId = rawIds[0] ?? null;
      update.assigneeId = newPrimaryId;
      update.assignees = { set: rawIds.map((id) => ({ id })) };
    }

    // If assignee changed on an ACTIVE step, re-resolve department and sync request.assigneeId
    if ((parsed.data.assigneeIds !== undefined || parsed.data.assigneeId !== undefined) && step.status === "ACTIVE") {
      update.departmentId = await resolvePhongDeptId(newPrimaryId, tx);
      if (newPrimaryId) {
        await tx.request.update({
          where: { id: requestId },
          data: { assigneeId: newPrimaryId },
        });
      }
    }

    await tx.requestStep.update({ where: { id: stepId }, data: update });

    await logAudit(tx, {
      requestId,
      actorId: actorId.trim(),
      action: "FIELD_UPDATED",
      meta: { action: "step_edited", stepId },
    });

    return tx.requestStep.findUnique({ where: { id: stepId }, select: STEP_SELECT });
  });
}

// Delete a PENDING step — cannot delete ACTIVE/DONE/SKIPPED
export async function deleteStep(
  requestId: string,
  stepId: string,
  actorId: string,
  actorRole: string,
) {
  const role = normalizeRole(actorRole);
  if (!isAdminRole(role) && !isAgentRole(role) && role !== "DEPT_ADMIN") {
    throw new AppError("Forbidden", 403);
  }

  return prisma.$transaction(async (tx) => {
    const step = await tx.requestStep.findUnique({
      where: { id: stepId },
      select: { id: true, requestId: true, status: true, title: true, order: true },
    });
    if (!step || step.requestId !== requestId) throw new AppError("Step không tồn tại", 404);
    if (step.status !== "PENDING") {
      throw new AppError("Chỉ có thể xóa step đang chờ (PENDING)", 409);
    }

    await tx.requestStep.delete({ where: { id: stepId } });

    // Re-number remaining steps to keep order contiguous
    const remaining = await tx.requestStep.findMany({
      where: { requestId },
      orderBy: { order: "asc" },
      select: { id: true },
    });
    await Promise.all(remaining.map((s, i) =>
      tx.requestStep.update({ where: { id: s.id }, data: { order: i + 1 } })
    ));

    await logAudit(tx, {
      requestId,
      actorId: actorId.trim(),
      action: "FIELD_UPDATED",
      meta: { action: "step_deleted", stepTitle: step.title },
    });

    return { deleted: true };
  });
}
