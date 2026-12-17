import { prisma } from "../lib/prisma";
import { logger } from "../lib/logger";
import { notifyAll } from "../lib/notifier";
import { AppError } from "../lib/app-error";
import { isAdminRole } from "../lib/roles";

type JourneyActor = { id: string; role: string; departmentId?: string | null };

export function buildJourneyWhere(opts: { status?: string }, actor: JourneyActor) {
  const where: Record<string, unknown> = {};
  if (opts.status) where.status = opts.status;
  if (!isAdminRole(actor.role)) {
    const visibleSteps: Record<string, unknown>[] = [
      { assigneeId: actor.id },
      { assigneeId: null, departmentId: null, status: "IN_PROGRESS" },
    ];
    if (actor.departmentId) visibleSteps.push({ assigneeId: null, departmentId: actor.departmentId, status: "IN_PROGRESS" });
    where.steps = { some: { OR: visibleSteps } };
  }
  return where;
}

export async function listJourneys(opts: { status?: string; page?: number; limit?: number }, actor: JourneyActor) {
  const where = buildJourneyWhere(opts, actor);

  const rawLimit = Number(opts.limit);
  const rawPage  = Number(opts.page);
  const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(Math.trunc(rawLimit), 1), 200) : 50;
  const page  = Number.isFinite(rawPage)  ? Math.max(Math.trunc(rawPage), 1) : 1;

  const [data, total] = await prisma.$transaction([
    prisma.journey.findMany({
      where,
      include: { steps: { orderBy: { order: "asc" } } },
      orderBy: { createdAt: "desc" },
      take:    limit,
      skip:    (page - 1) * limit,
    }),
    prisma.journey.count({ where }),
  ]);

  return { data, total, page, limit };
}

export async function getJourney(id: string, actor: JourneyActor) {
  const journey = await prisma.journey.findUnique({
    where:   { id },
    include: {
      steps: {
        orderBy: { order: "asc" },
        include: { assignee: { select: { id: true, name: true, email: true } } } as any,
      },
    },
  });
  if (!journey) throw new AppError("Journey not found", 404);
  if (!isAdminRole(actor.role)) {
    const visible = journey.steps.some((step) =>
      step.assigneeId === actor.id ||
      (!!actor.departmentId && !step.assigneeId && step.departmentId === actor.departmentId && step.status === "IN_PROGRESS") ||
      (!step.assigneeId && !step.departmentId && step.status === "IN_PROGRESS")
    );
    if (!visible) throw new AppError("Forbidden", 403);
  }
  return journey;
}

export async function createJourney(createdById: string, data: {
  type:          string;
  employeeName:  string;
  employeeEmail?: string;
  departmentId?: string;
  startDate:     string;
  steps:         Array<{
    title:        string;
    description?: string;
    departmentId?: string;
    assigneeId?:  string;
    order:        number;
    dueDate?:     string;
  }>;
}) {
  if (!Array.isArray(data.steps) || data.steps.length === 0) throw new AppError("Journey phải có ít nhất một bước", 400);

  const journey = await prisma.$transaction(async (tx) => {
    return tx.journey.create({
      data: {
        type:          data.type,
        employeeName:  data.employeeName,
        employeeEmail: data.employeeEmail ?? null,
        departmentId:  data.departmentId  ?? null,
        startDate:     (() => { const d = new Date(data.startDate); if (isNaN(d.getTime())) throw new AppError("startDate không hợp lệ", 400); return d; })(),
        createdById,
        steps: {
          create: data.steps.map((s, i) => {
            const title = s.title?.trim();
            if (!title) throw new AppError(`steps[${i}].title không được để trống`, 400);
            const dueDate = s.dueDate ? new Date(s.dueDate) : null;
            if (dueDate && isNaN(dueDate.getTime())) throw new AppError(`steps[${i}].dueDate không hợp lệ`, 400);
            const rawOrder = s.order ?? i;
            if (!Number.isInteger(rawOrder) || rawOrder < 0) throw new AppError(`steps[${i}].order phải là số nguyên >= 0`, 400);
            return {
              title,
              description:  s.description  ?? null,
              departmentId: s.departmentId ?? null,
              assigneeId:   s.assigneeId   ?? null,
              order:        rawOrder,
              status:       i === 0 ? "IN_PROGRESS" : "PENDING",
              dueDate,
            };
          }),
        },
      },
      include: { steps: { orderBy: { order: "asc" } } },
    });
  });

  // Notify agents for the first step — best-effort, outside transaction
  const firstStep = journey.steps[0];
  if (firstStep && firstStep.departmentId) {
    notifyDeptAgents(firstStep.departmentId, "journey_step", {
      journeyId:    journey.id,
      journeyType:  journey.type,
      employeeName: journey.employeeName,
      stepTitle:    firstStep.title,
      stepId:       firstStep.id,
    }).catch(() => undefined);
  }

  return journey;
}

export async function completeStep(stepId: string, actorId: string, actorRole: string) {
  const step = await prisma.journeyStep.findUnique({ where: { id: stepId } });
  if (!step) throw new AppError("Step not found", 404);

  // Defense-in-depth: reject non-staff roles at the service layer even if the route
  // guard already blocks them — route guards can be bypassed by future refactors
  const STAFF_ROLES = new Set(["AGENT", "IT", "ADMIN"]);
  if (!STAFF_ROLES.has(actorRole)) throw new AppError("Forbidden", 403);

  // Authorization:
  // - ADMIN/IT: always allowed
  // - Step has assigneeId: only that assignee
  // - Step unassigned + has departmentId: only agents in that department
  // - Step unassigned + no departmentId: any AGENT/ADMIN
  const isAdmin = isAdminRole(actorRole);
  if (!isAdmin) {
    if (step.assigneeId) {
      if (step.assigneeId !== actorId) throw new AppError("Forbidden", 403);
    } else if (step.departmentId) {
      const actor = await prisma.user.findUnique({ where: { id: actorId }, select: { departmentId: true } });
      if (actor?.departmentId !== step.departmentId) throw new AppError("Forbidden", 403);
    }
  }

  const completedAt = new Date(); // captured once so DB write and response have the same timestamp

  // Re-read journey steps INSIDE the transaction to avoid stale nextStep under concurrent modifications
  const { journey, nextStep, isLast } = await prisma.$transaction(async (tx) => {
    const j = await tx.journey.findUnique({
      where:   { id: step.journeyId },
      include: { steps: { orderBy: [{ order: "asc" }, { id: "asc" }] } }, // stable secondary sort
    });
    if (!j) throw new AppError("Journey not found", 404);

    // Atomic: only update if still IN_PROGRESS — prevents out-of-order and double-complete races
    const result = await tx.journeyStep.updateMany({
      where: { id: stepId, status: "IN_PROGRESS" },
      data:  { status: "DONE", completedAt },
    });
    if (result.count === 0) throw new AppError("Step không ở trạng thái IN_PROGRESS", 409);

    const currentIdx = j.steps.findIndex((s) => s.id === stepId);
    if (currentIdx === -1) throw new AppError("Step không thuộc journey này", 409);
    const next = j.steps[currentIdx + 1];
    const last       = !next;

    if (next) {
      // Guard against concurrent completions: only activate if still PENDING
      const activated = await tx.journeyStep.updateMany({
        where: { id: next.id, status: "PENDING" },
        data:  { status: "IN_PROGRESS" },
      });
      if (activated.count !== 1) throw new AppError("Không thể kích hoạt bước kế tiếp — trạng thái không còn hợp lệ", 409);
    } else {
      await tx.journey.update({ where: { id: j.id }, data: { status: "COMPLETED" } });
    }

    return { journey: j, nextStep: next, isLast: last };
  });

  // Notify agents for the next step — best-effort, outside transaction
  if (nextStep?.departmentId) {
    notifyDeptAgents(nextStep.departmentId, "journey_step", {
      journeyId:    journey.id,
      journeyType:  journey.type,
      employeeName: journey.employeeName,
      stepTitle:    nextStep.title,
      stepId:       nextStep.id,
    }).catch((err) => logger.error({ err, journeyId: journey.id, stepId: nextStep.id }, "[completeStep] notify error"));
  }

  return { completed: { id: stepId, status: "DONE", completedAt }, next: nextStep ?? null, journeyDone: isLast };
}

async function notifyDeptAgents(departmentId: string, jobName: string, payload: Record<string, unknown>) {
  const agents = await prisma.user.findMany({
    where:  { departmentId, role: { in: ["AGENT", "IT", "ADMIN"] } },
    select: { email: true, notifPref: true },
  });
  await notifyAll(agents, jobName, payload);
}
