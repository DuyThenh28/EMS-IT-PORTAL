import { Worker } from "bullmq";
import { prisma } from "../lib/prisma";
import { notifyAll } from "../lib/notifier";
import { logAudit } from "../lib/audit";
import { slaQueue } from "../lib/queue";
import { logger } from "../lib/logger";
import { Prisma } from "@prisma/client";

const redisConnection = {
  url: process.env.REDIS_URL || "redis://localhost:6379",
  maxRetriesPerRequest: null,
  enableReadyCheck: false,
  lazyConnect: true,
};

const ESCALATION_DELAY_MS = 2 * 60 * 60 * 1000; // 2 hours after breach
const ACTIVE_SLA_STATUSES = ["PENDING_APPROVAL", "OPEN", "IN_PROGRESS"];
const KNOWN_JOBS = new Set(["sla_check", "sla_respond_check", "sla_escalate"]);

export function startSlaWorker() {
  const worker = new Worker(
    "sla",
    async (job) => {
      if (job.name === "sla_sweep") {
        await sweepMissedBreaches();
        return;
      }
      if (!KNOWN_JOBS.has(job.name)) throw new Error(`[SLA] Unknown job name: ${job.name}`);
      const requestId = job.data?.requestId;
      if (!requestId || typeof requestId !== "string") {
        throw new Error(`[SLA] Invalid job data for ${job.name}: missing requestId`);
      }
      if (job.name === "sla_check") {
        await handleSlaCheck(requestId);
      } else if (job.name === "sla_respond_check") {
        await handleSlaRespondCheck(requestId);
      } else if (job.name === "sla_escalate") {
        await handleSlaEscalate(requestId);
      }
    },
    { connection: redisConnection, concurrency: 10 }
  );

  worker.on("completed", (job) =>
    logger.info({ jobId: job.id, name: job.name }, "[SLA] Job completed")
  );
  worker.on("failed", (job, err) =>
    logger.error({ jobId: job?.id, name: job?.name, err: err.message }, "[SLA] Job failed")
  );

  // Startup sweep + recurring every 15 min to catch missed breaches
  sweepMissedBreaches().catch(e => logger.error({ err: e }, "[SLA] startup sweep failed"));
  slaQueue.add("sla_sweep", {}, { repeat: { every: 15 * 60 * 1000 }, jobId: "sla-sweep-recurring" })
    .catch(e => logger.error({ err: e }, "[SLA] failed to schedule recurring sweep"));

  logger.info("[SLA] Worker started");
  return worker;
}

/** Bulk-fix requests where deadline passed but worker job was lost (e.g. Redis restart). */
async function sweepMissedBreaches() {
  const now = new Date();
  const result = await prisma.request.updateMany({
    where: {
      status: { in: ACTIVE_SLA_STATUSES },
      slaBreached: false,
      slaDeadline: { lte: now },
    },
    data: { slaBreached: true },
  });
  if (result.count > 0) {
    logger.info({ fixed: result.count }, "[SLA] sweep fixed missed breaches");
  }
}

async function handleSlaCheck(requestId: string) {
  const request = await prisma.request.findUnique({
    where:   { id: requestId },
    include: {
      assignee:   { select: { email: true, notifPref: true, name: true } },
      department: { select: { id: true, displayName: true } },
    },
  });

  if (!request) return;
  if (request.status === "RESOLVED" || request.status === "CLOSED" || request.status === "REJECTED" || request.status === "ON_HOLD") return;

  // Idempotent + deadline-safe: only breach if deadline has actually passed and status is still SLA-active.
  const breachResult = await prisma.$transaction(async (tx) => {
    const now = new Date();
    const count = await tx.request.updateMany({
      where: { id: requestId, status: { in: ACTIVE_SLA_STATUSES }, slaBreached: false, slaDeadline: { lte: now } },
      data:  { slaBreached: true },
    });
    if (count.count === 0) return false; // already breached
    await logAudit(tx, {
      requestId,
      actorId:  null,
      action:   "SLA_BREACHED",
      toValue:  new Date().toISOString(),
    });
    return true;
  });

  if (!breachResult) return; // deadline not yet reached or already processed in a prior run

  const breached = await prisma.request.findUnique({
    where:   { id: requestId },
    include: {
      assignee:   { select: { email: true, notifPref: true, name: true } },
      department: { select: { id: true, displayName: true } },
    },
  });
  if (!breached) return;

  // Enqueue escalation — BullMQ jobId makes this idempotent on retry
  await slaQueue.add(
    "sla_escalate",
    { requestId },
    { delay: ESCALATION_DELAY_MS, jobId: `sla-escalate-${requestId}` }
  );

  // Notify assignee + DEPT_ADMINs of the request's department about breach
  const notifyTargets: { email: string; notifPref?: string | null }[] = [];
  if (breached.assignee) notifyTargets.push(breached.assignee);

  if (breached.departmentId) {
    const deptAdmins = await prisma.user.findMany({
      where: { role: "DEPT_ADMIN", departmentId: breached.departmentId },
      select: { email: true, notifPref: true },
    });
    notifyTargets.push(...deptAdmins);
  }

  if (notifyTargets.length > 0) {
    notifyAll(notifyTargets, "sla_breach", {
      requestId,
      requestTitle:   breached.title,
      departmentName: breached.department?.displayName ?? "",
    }).catch((err) => logger.error({ err }, "[SLA] notify breach error"));
  }
}

async function handleSlaRespondCheck(requestId: string) {
  const request = await prisma.request.findUnique({
    where:   { id: requestId },
    include: {
      assignee:   { select: { email: true, notifPref: true, name: true } },
      department: { select: { id: true, displayName: true } },
    },
  });

  if (!request) return;
  if (request.status === "RESOLVED" || request.status === "CLOSED" || request.status === "REJECTED" || request.status === "ON_HOLD") return;
  if (request.slaRespondBreached) return; // already processed

  const breachResult = await prisma.$transaction(async (tx) => {
    const now = new Date();
    const count = await tx.request.updateMany({
      where: { id: requestId, status: { in: ACTIVE_SLA_STATUSES }, slaRespondBreached: false, slaRespondDeadline: { lte: now } },
      data:  { slaRespondBreached: true },
    });
    if (count.count === 0) return false;
    await logAudit(tx, {
      requestId,
      actorId: null,
      action:  "SLA_RESPOND_BREACHED",
      toValue: new Date().toISOString(),
    });
    return true;
  });

  if (!breachResult) return;

  const breached = await prisma.request.findUnique({
    where:   { id: requestId },
    include: {
      assignee:   { select: { email: true, notifPref: true, name: true } },
      department: { select: { id: true, displayName: true } },
    },
  });
  if (!breached) return;

  const notifyTargets: { email: string; notifPref?: string | null }[] = [];
  if (breached.assignee) notifyTargets.push(breached.assignee);
  if (breached.departmentId) {
    const deptAdmins = await prisma.user.findMany({
      where:  { role: "DEPT_ADMIN", departmentId: breached.departmentId },
      select: { email: true, notifPref: true },
    });
    notifyTargets.push(...deptAdmins);
  }

  if (notifyTargets.length > 0) {
    notifyAll(notifyTargets, "sla_respond_breach", {
      requestId,
      requestTitle:   breached.title,
      departmentName: breached.department?.displayName ?? "",
    }).catch((err) => logger.error({ err }, "[SLA] notify respond breach error"));
  }
}

async function handleSlaEscalate(requestId: string) {
  const request = await prisma.request.findUnique({
    where:   { id: requestId },
    include: { department: { select: { id: true, displayName: true } } },
  });

  if (!request) return;
  if (request.status === "RESOLVED" || request.status === "CLOSED" || request.status === "REJECTED" || request.status === "ON_HOLD") return;

  // Idempotent + race-safe: re-read status AND check for existing audit inside the same transaction
  // so a concurrent ON_HOLD transition cannot slip through between the outer guard and the write.
  const escalated = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Request" WHERE id = ${requestId} FOR UPDATE`;
    const fresh = await tx.request.findUnique({
      where:  { id: requestId },
      select: { status: true },
    });
    if (!fresh) return false;
    if (fresh.status === "RESOLVED" || fresh.status === "CLOSED" || fresh.status === "REJECTED" || fresh.status === "ON_HOLD") return false;
    const existing = await tx.auditLog.findFirst({
      where:  { requestId, action: "SLA_ESCALATED" },
      select: { id: true },
    });
    if (existing) return false;
    await logAudit(tx, {
      requestId,
      actorId:  null,
      action:   "SLA_ESCALATED",
      toValue:  new Date().toISOString(),
    });
    return true;
  }).catch((err) => {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") return false;
    throw err;
  });
  if (!escalated) return;

  const fresh = await prisma.request.findUnique({
    where:   { id: requestId },
    include: { department: { select: { id: true, displayName: true } } },
  });
  if (!fresh) return;

  // Notify dept head(s) — only include dept heads for the specific department (not all)
  const escalateWhere: object[] = [{ role: "ADMIN" }];
  if (fresh.departmentId) escalateWhere.push({ isDeptHead: true, departmentId: fresh.departmentId });
  const escalatees = await prisma.user.findMany({
    where:  { OR: escalateWhere },
    select: { email: true, notifPref: true },
    take:   5,
  });

  // Best-effort: audit is already committed; a notify failure must not cause a retry that re-escalates
  notifyAll(escalatees, "sla_escalation", {
    requestId,
    requestTitle:   fresh.title,
    departmentName: fresh.department?.displayName ?? "",
    priority:       fresh.priority,
  }).catch((err) => logger.error({ err, requestId }, "[SLA] notify escalation error"));
}
