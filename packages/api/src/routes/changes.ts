import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { requireAuth, requireRole, hasExtraRole, AuthRequest } from "../middleware/auth";
import { handleError } from "../lib/handle-error";
import { canViewRequest } from "../lib/request-authz";
import { isAdminRole } from "../lib/roles";

export const changesRouter = Router();
changesRouter.use(requireAuth);
const CHANGE_STATUSES = ["DRAFT", "RFC", "PENDING_CAB", "APPROVED", "IN_PROGRESS", "DONE", "REJECTED"] as const;
type ChangeStatus = typeof CHANGE_STATUSES[number];

function opsRole(role: string) {
  return role;
}

function isElevatedUser(user: NonNullable<Express.Request["user"]>) {
  return isAdminRole(user.role) || (user.role === "DEPT_ADMIN" && hasExtraRole(user, "IT"));
}

// Middleware: chỉ cho phép ADMIN, IT, AGENT, hoặc DEPT_ADMIN có extraRole IT
export function requireChangeAccess(req: AuthRequest, res: any, next: any) {
  const user = req.user!;
  if (isAdminRole(user.role) || user.role === "IT" || user.role === "AGENT" ||
      (user.role === "DEPT_ADMIN" && hasExtraRole(user, "IT"))) {
    return next();
  }
  return res.status(403).json({ error: "Forbidden" });
}

export function changeVisibilityWhere(user: NonNullable<Express.Request["user"]>) {
  if (isElevatedUser(user)) return {};
  return {
    OR: [
      { requestedById: user.id },
      { assigneeId: user.id },
      { cabReviews: { some: { reviewerId: user.id } } },
    ],
  };
}

export function changeCalendarWhere(user: NonNullable<Express.Request["user"]>, start: Date, end: Date, status?: ChangeStatus) {
  return {
    AND: [
      changeVisibilityWhere(user),
      status ? { status } : {},
      { changeWindowStart: { not: null } },
      { changeWindowEnd: { not: null } },
      { changeWindowStart: { lt: end } },
      { changeWindowEnd: { gt: start } },
    ],
  };
}

// Duyệt/quản lý change: phải là ADMIN, hoặc DEPT_ADMIN có extraRole IT, hoặc là người tạo/được gán
export function canManageChange(user: NonNullable<Express.Request["user"]>, change: { requestedById: string; assigneeId: string | null }) {
  const isDeptAdminWithIT = user.role === "DEPT_ADMIN" && hasExtraRole(user, "IT");
  return isAdminRole(user.role) || isDeptAdminWithIT || change.requestedById === user.id || change.assigneeId === user.id;
}

export function canViewChange(user: NonNullable<Express.Request["user"]>, change: { requestedById: string; assigneeId: string | null; cabReviews: { reviewerId: string }[] }) {
  return canManageChange(user, change) || change.cabReviews.some((r) => r.reviewerId === user.id);
}

async function requireVisibleRequest(user: NonNullable<Express.Request["user"]>, requestId: string) {
  const request = await prisma.request.findUnique({
    where:  { id: requestId },
    select: { requesterId: true, assigneeId: true, departmentId: true },
  });
  if (!request) return false;
  return canViewRequest(opsRole(user.role), user.id, user.departmentId, request);
}

async function visibleRequestIds(user: NonNullable<Express.Request["user"]>, requestIds: string[]) {
  if (requestIds.length === 0) return new Set<string>();
  const requests = await prisma.request.findMany({
    where:  { id: { in: requestIds } },
    select: { id: true, requesterId: true, assigneeId: true, departmentId: true },
  });
  return new Set(requests
    .filter((request) => canViewRequest(opsRole(user.role), user.id, user.departmentId, request))
    .map((request) => request.id));
}

const VALID_TRANSITIONS: Record<string, string[]> = {
  DRAFT:       ["RFC", "REJECTED"],
  RFC:         ["PENDING_CAB", "REJECTED"],
  PENDING_CAB: ["APPROVED", "REJECTED"],
  APPROVED:    ["IN_PROGRESS", "REJECTED"],
  IN_PROGRESS: ["DONE", "REJECTED"],
  DONE:        [],
  REJECTED:    [],
};

const createChangeSchema = z.object({
  title:              z.string().min(1).max(300).trim(),
  description:        z.string().min(1).max(5000).trim(),
  riskLevel:          z.enum(["LOW", "MEDIUM", "HIGH", "CRITICAL"]).default("MEDIUM"),
  impact:             z.string().min(1).max(1000).trim(),
  rollbackPlan:       z.string().max(2000).trim().optional(),
  changeWindowStart:  z.string().datetime().optional(),
  changeWindowEnd:    z.string().datetime().optional(),
  assigneeId:         z.string().cuid().optional(),
  cabReviewerIds:     z.array(z.string().cuid()).max(10).default([])
                       .refine((ids) => new Set(ids).size === ids.length, "cabReviewerIds must be unique"),
  linkedRequestIds:   z.array(z.string().cuid()).max(50).default([])
                       .refine((ids) => new Set(ids).size === ids.length, "linkedRequestIds must be unique"),
}).refine(
  (d) => !(d.changeWindowStart && d.changeWindowEnd) || new Date(d.changeWindowEnd) > new Date(d.changeWindowStart),
  { message: "changeWindowEnd must be after changeWindowStart", path: ["changeWindowEnd"] },
);

const paginationSchema = z.object({
  page:   z.coerce.number().int().min(1).default(1),
  limit:  z.coerce.number().int().min(1).max(100).default(20),
  status: z.enum(CHANGE_STATUSES).optional(),
});

const calendarQuerySchema = z.object({
  start:  z.string().datetime(),
  end:    z.string().datetime(),
  status: z.enum(CHANGE_STATUSES).optional(),
}).refine((data) => new Date(data.end) > new Date(data.start), {
  message: "end must be after start",
  path: ["end"],
}).refine((data) => new Date(data.end).getTime() - new Date(data.start).getTime() <= 370 * 24 * 60 * 60 * 1000, {
  message: "calendar range is too large",
  path: ["end"],
});

// GET /api/changes
changesRouter.get("/", requireChangeAccess, async (req, res) => {
  try {
    const q = paginationSchema.safeParse(req.query);
    if (!q.success) return res.status(400).json({ error: q.error.flatten() });
    const { page, limit, status } = q.data;

    const where = { AND: [changeVisibilityWhere(req.user!), status ? { status } : {}] };
    const [total, changes] = await Promise.all([
      prisma.changeRequest.count({ where }),
      prisma.changeRequest.findMany({
        where,
        include: {
          requestedBy: { select: { id: true, name: true, email: true } },
          assignee:    { select: { id: true, name: true, email: true } },
          cabReviews:  { include: { reviewer: { select: { id: true, name: true } } } },
          _count:      { select: { linkedRequests: true } },
        },
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);

    res.json({ data: changes, total, page, limit });
  } catch (err) {
    handleError(err, res, req);
  }
});

// GET /api/changes/calendar?start=&end=&status=
changesRouter.get("/calendar", requireChangeAccess, async (req, res) => {
  try {
    const q = calendarQuerySchema.safeParse(req.query);
    if (!q.success) return res.status(400).json({ error: q.error.flatten() });
    const start = new Date(q.data.start);
    const end = new Date(q.data.end);
    const status = q.data.status;

    const where = changeCalendarWhere(req.user!, start, end, status);

    const changes = await prisma.changeRequest.findMany({
      where,
      select: {
        id:                true,
        title:             true,
        status:            true,
        riskLevel:         true,
        changeWindowStart: true,
        changeWindowEnd:   true,
        requestedBy:       { select: { id: true, name: true } },
        assignee:          { select: { id: true, name: true } },
        _count:            { select: { linkedRequests: true } },
      },
      orderBy: [{ changeWindowStart: "asc" }, { title: "asc" }],
      take: 500,
    });

    res.json({ data: changes, start, end });
  } catch (err) {
    handleError(err, res, req);
  }
});

// GET /api/changes/:id
changesRouter.get("/:id", requireChangeAccess, async (req, res) => {
  try {
    const change = await prisma.changeRequest.findUnique({
      where: { id: req.params.id },
      include: {
        requestedBy:   { select: { id: true, name: true, email: true } },
        assignee:      { select: { id: true, name: true, email: true } },
        cabReviews:    { include: { reviewer: { select: { id: true, name: true, email: true } } } },
        linkedRequests: { include: { request: { select: { id: true, title: true, status: true, requesterId: true, assigneeId: true, departmentId: true } } } },
      },
    });
    if (!change) return res.status(404).json({ error: "Not found" });
    if (!isAdminRole(req.user!.role) && !canViewChange(req.user!, change)) {
      return res.status(403).json({ error: "Forbidden" });
    }
    if (!isAdminRole(req.user!.role)) {
      change.linkedRequests = change.linkedRequests.filter((link) =>
        canViewRequest(opsRole(req.user!.role), req.user!.id, req.user!.departmentId, link.request)
      );
    }
    const safeChange = {
      ...change,
      linkedRequests: change.linkedRequests.map((link) => ({
        ...link,
        request: {
          id: link.request.id,
          title: link.request.title,
          status: link.request.status,
        },
      })),
    };
    res.json(safeChange);
  } catch (err) {
    handleError(err, res, req);
  }
});

// POST /api/changes
changesRouter.post("/", requireChangeAccess, async (req, res) => {
  try {
    const body = createChangeSchema.safeParse(req.body);
    if (!body.success) return res.status(400).json({ error: body.error.flatten() });

    const userId = req.user!.id;
    const { cabReviewerIds, linkedRequestIds, changeWindowStart, changeWindowEnd, ...rest } = body.data;
    const visibleLinkedRequestIds = await visibleRequestIds(req.user!, linkedRequestIds);
    if (visibleLinkedRequestIds.size !== linkedRequestIds.length) {
      return res.status(403).json({ error: "Cannot link a request you cannot view" });
    }

    const change = await prisma.changeRequest.create({
      data: {
        ...rest,
        changeWindowStart: changeWindowStart ? new Date(changeWindowStart) : undefined,
        changeWindowEnd:   changeWindowEnd   ? new Date(changeWindowEnd)   : undefined,
        requestedById: userId,
        cabReviews: {
          create: cabReviewerIds.map((rid) => ({ reviewerId: rid })),
        },
        linkedRequests: {
          create: linkedRequestIds.map((rid) => ({ requestId: rid })),
        },
      },
      include: {
        requestedBy: { select: { id: true, name: true } },
        cabReviews:  { include: { reviewer: { select: { id: true, name: true } } } },
      },
    });
    res.status(201).json(change);
  } catch (err) {
    handleError(err, res, req);
  }
});

const updateChangeSchema = z.object({
  title:             z.string().min(1).max(300).trim().optional(),
  description:       z.string().min(1).max(5000).trim().optional(),
  impact:            z.string().min(1).max(1000).trim().optional(),
  rollbackPlan:      z.string().max(2000).trim().nullable().optional(),
  changeWindowStart: z.string().datetime().optional(),
  changeWindowEnd:   z.string().datetime().optional(),
  assigneeId:        z.string().cuid().nullable().optional(),
  status:            z.enum(["DRAFT","RFC","PENDING_CAB","APPROVED","IN_PROGRESS","DONE","REJECTED"]).optional(),
  riskLevel:         z.enum(["LOW","MEDIUM","HIGH","CRITICAL"]).optional(),
});

// PATCH /api/changes/:id  — update fields or advance status
changesRouter.patch("/:id", requireChangeAccess, async (req, res) => {
  try {
    const body = updateChangeSchema.safeParse(req.body);
    if (!body.success) return res.status(400).json({ error: body.error.flatten() });

    const userId = req.user!.id;
    const userRole = req.user!.role;

    const change = await prisma.changeRequest.findUnique({ where: { id: req.params.id } });
    if (!change) return res.status(404).json({ error: "Not found" });

    if (!canManageChange(req.user!, change)) {
      return res.status(403).json({ error: "Forbidden" });
    }
    // Only ADMIN can reassign — prevents unauthorized ownership changes
    if (body.data.assigneeId !== undefined && userRole !== "ADMIN") {
      return res.status(403).json({ error: "Only ADMIN can change the assignee" });
    }

    const { status: newStatus, changeWindowStart, changeWindowEnd, ...rest } = body.data;

    // Validate merged window ordering for partial updates
    const mergedStart = changeWindowStart ? new Date(changeWindowStart) : change.changeWindowStart;
    const mergedEnd   = changeWindowEnd   ? new Date(changeWindowEnd)   : change.changeWindowEnd;
    if (mergedStart && mergedEnd && mergedEnd <= mergedStart) {
      return res.status(400).json({ error: "changeWindowEnd must be after changeWindowStart" });
    }

    if (newStatus && newStatus !== change.status) {
      if (!VALID_TRANSITIONS[change.status]?.includes(newStatus)) {
        return res.status(400).json({ error: `Cannot transition from ${change.status} → ${newStatus}` });
      }
      // PENDING_CAB transitions must go through /cab-review — not direct PATCH
      if (change.status === "PENDING_CAB") {
        return res.status(400).json({ error: "Use /cab-review to advance a change in PENDING_CAB status" });
      }
    }

    // RFC → PENDING_CAB: skip directly to APPROVED when no CAB reviewers are assigned
    let resolvedStatus = newStatus ?? change.status;
    if (newStatus === "PENDING_CAB") {
      const reviewerCount = await prisma.cabReview.count({ where: { changeId: req.params.id } });
      if (reviewerCount === 0) resolvedStatus = "APPROVED";
    }

    const statusChanged = !!newStatus && resolvedStatus !== change.status;
    const updateData = {
      ...rest,
      changeWindowStart: changeWindowStart ? new Date(changeWindowStart) : undefined,
      changeWindowEnd:   changeWindowEnd   ? new Date(changeWindowEnd)   : undefined,
      status:            resolvedStatus,
      completedAt:       resolvedStatus === "DONE" ? new Date() : statusChanged ? null : undefined,
    };
    const updateResult = statusChanged
      ? await prisma.changeRequest.updateMany({
          where: { id: req.params.id, status: change.status },
          data: updateData,
        })
      : await prisma.changeRequest.updateMany({
          where: { id: req.params.id },
          data: updateData,
        });
    if (updateResult.count !== 1) return res.status(409).json({ error: "Change was updated by another request. Please refresh and retry." });
    const updated = await prisma.changeRequest.findUniqueOrThrow({ where: { id: req.params.id } });
    res.json(updated);
  } catch (err) {
    handleError(err, res, req);
  }
});

// POST /api/changes/:id/cab-review  — CAB member submits decision
changesRouter.post("/:id/cab-review", requireChangeAccess, async (req, res) => {
  try {
    const schema = z.object({
      decision: z.enum(["APPROVED", "REJECTED"]),
      comment:  z.string().max(500).optional(),
    });
    const body = schema.safeParse(req.body);
    if (!body.success) return res.status(400).json({ error: body.error.flatten() });

    const userId = req.user!.id;

    const change = await prisma.changeRequest.findUnique({ where: { id: req.params.id } });
    if (!change) return res.status(404).json({ error: "Not found" });
    if (change.status !== "PENDING_CAB") {
      return res.status(400).json({ error: "Change is not pending CAB review" });
    }

    const existingReview = await prisma.cabReview.findUnique({
      where: { changeId_reviewerId: { changeId: req.params.id, reviewerId: userId } },
    });
    if (!existingReview) {
      return res.status(403).json({ error: "You are not a designated CAB reviewer for this change" });
    }
    if (existingReview.decidedAt !== null) {
      return res.status(409).json({ error: "You have already submitted a CAB decision for this change" });
    }

    // Atomic update — only succeeds if not yet decided (guards against concurrent submissions)
    const updateResult = await prisma.cabReview.updateMany({
      where: { changeId: req.params.id, reviewerId: userId, decidedAt: null },
      data:  { ...body.data, decidedAt: new Date() },
    });
    if (updateResult.count === 0) {
      return res.status(409).json({ error: "You have already submitted a CAB decision for this change" });
    }

    const review = await prisma.cabReview.findUniqueOrThrow({
      where: { changeId_reviewerId: { changeId: req.params.id, reviewerId: userId } },
    });

    // Any single REJECTED vote immediately rejects the change
    if (body.data.decision === "REJECTED") {
      // Guard: only update if still PENDING_CAB — prevents overwriting a concurrent APPROVED resolution
      await prisma.changeRequest.updateMany({
        where: { id: req.params.id, status: "PENDING_CAB" },
        data:  { status: "REJECTED" },
      });
    } else {
      // Auto-approve only when ALL designated reviewers have explicitly approved and none rejected
      const [total, approved, anyRejected] = await Promise.all([
        prisma.cabReview.count({ where: { changeId: req.params.id } }),
        prisma.cabReview.count({
          where: { changeId: req.params.id, decision: "APPROVED", decidedAt: { not: null } },
        }),
        prisma.cabReview.count({
          where: { changeId: req.params.id, decision: "REJECTED" },
        }),
      ]);
      if (total > 0 && approved === total && anyRejected === 0) {
        // Guard: only update if still PENDING_CAB — prevents race with a concurrent REJECTED resolution
        await prisma.changeRequest.updateMany({
          where: { id: req.params.id, status: "PENDING_CAB" },
          data:  { status: "APPROVED" },
        });
      }
    }

    res.json(review);
  } catch (err) {
    handleError(err, res, req);
  }
});

// POST /api/changes/:id/link-request
changesRouter.post("/:id/link-request", requireChangeAccess, async (req, res) => {
  try {
    const linkSchema = z.object({ requestId: z.string().cuid() });
    const linkBody = linkSchema.safeParse(req.body);
    if (!linkBody.success) return res.status(400).json({ error: linkBody.error.flatten() });
    const { requestId } = linkBody.data;

    const userId   = req.user!.id;
    const userRole = req.user!.role;
    const change   = await prisma.changeRequest.findUnique({
      where:  { id: req.params.id },
      select: { requestedById: true, assigneeId: true },
    });
    if (!change) return res.status(404).json({ error: "Not found" });
    if (!canManageChange(req.user!, change)) {
      return res.status(403).json({ error: "Forbidden" });
    }
    if (!await requireVisibleRequest(req.user!, requestId)) {
      return res.status(403).json({ error: "Cannot link a request you cannot view" });
    }

    const link = await prisma.changeLinkedRequest.upsert({
      where:  { changeId_requestId: { changeId: req.params.id, requestId } },
      create: { changeId: req.params.id, requestId },
      update: {},
    });
    res.status(201).json(link);
  } catch (err) {
    handleError(err, res, req);
  }
});
