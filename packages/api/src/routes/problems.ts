import { Router } from "express";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { requireRole } from "../middleware/auth";
import { handleError } from "../lib/handle-error";
import { canViewRequest } from "../lib/request-authz";
import { isAdminRole } from "../lib/roles";

export const problemsRouter = Router();

function opsRole(role: string) {
  return role;
}

export function problemVisibilityWhere(user: NonNullable<Express.Request["user"]>) {
  return ["AGENT", "IT", "ADMIN"].includes(user.role) ? {} : { ownerId: user.id };
}

export function canManageProblem(user: NonNullable<Express.Request["user"]>, problem: { ownerId: string }) {
  return isAdminRole(user.role) || problem.ownerId === user.id;
}

async function requireVisibleRequest(user: NonNullable<Express.Request["user"]>, requestId: string) {
  const request = await prisma.request.findUnique({
    where:  { id: requestId },
    select: { requesterId: true, assigneeId: true, departmentId: true },
  });
  if (!request) return false;
  return canViewRequest(opsRole(user.role), user.id, user.departmentId, request);
}

const createProblemSchema = z.object({
  title:       z.string().min(1).max(300).trim(),
  description: z.string().min(1).max(5000).trim().optional(),
  rootCause:   z.string().max(2000).trim().optional(),
  workaround:  z.string().max(2000).trim().optional(),
  isKnownError: z.boolean().default(false),
  ownerId:     z.string().cuid().optional(),
});

const paginationSchema = z.object({
  page:        z.coerce.number().int().min(1).default(1),
  limit:       z.coerce.number().int().min(1).max(100).default(20),
  status:      z.enum(["OPEN", "UNDER_REVIEW", "KNOWN_ERROR", "RESOLVED"]).optional(),
  isKnownError: z.enum(["true", "false"]).optional(),
  q:            z.string().trim().max(120).optional(),
});

// GET /api/problems
problemsRouter.get("/", requireRole("AGENT", "IT", "ADMIN"), async (req, res) => {
  try {
    const q = paginationSchema.safeParse(req.query);
    if (!q.success) return res.status(400).json({ error: q.error.flatten() });
    const { page, limit, status, isKnownError } = q.data;
    const search = q.data.q?.trim();

    const where: Prisma.ProblemWhereInput = {};
    if (status) where.status = status;
    if (isKnownError !== undefined) where.isKnownError = isKnownError === "true";
    if (search) {
      where.OR = [
        { title: { contains: search, mode: "insensitive" } },
        { description: { contains: search, mode: "insensitive" } },
        { rootCause: { contains: search, mode: "insensitive" } },
        { workaround: { contains: search, mode: "insensitive" } },
      ];
    }
    const scopedWhere = { AND: [problemVisibilityWhere(req.user!), where] };

    const [total, problems] = await Promise.all([
      prisma.problem.count({ where: scopedWhere }),
      prisma.problem.findMany({
        where: scopedWhere,
        include: {
          owner: { select: { id: true, name: true } },
          _count: { select: { linkedIncidents: true } },
        },
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);

    res.json({
      data: problems.map((problem) => ({
        ...problem,
        _count: isAdminRole(req.user!.role) ? problem._count : undefined,
      })),
      total,
      page,
      limit,
    });
  } catch (err) {
    handleError(err, res, req);
  }
});

// GET /api/problems/:id
problemsRouter.get("/:id", requireRole("AGENT", "IT", "ADMIN"), async (req, res) => {
  try {
    const problem = await prisma.problem.findUnique({
      where: { id: req.params.id },
      include: {
        owner: { select: { id: true, name: true } },
        linkedIncidents: {
          include: {
            request: { select: { id: true, title: true, status: true, priority: true, createdAt: true, requesterId: true, assigneeId: true, departmentId: true } },
          },
        },
      },
    });
    if (!problem) return res.status(404).json({ error: "Not found" });
    if (!isAdminRole(req.user!.role)) {
      problem.linkedIncidents = problem.linkedIncidents.filter((link) =>
        canViewRequest(opsRole(req.user!.role), req.user!.id, req.user!.departmentId, link.request)
      );
    }
    res.json({
      ...problem,
      linkedIncidents: problem.linkedIncidents.map((link) => ({
        ...link,
        request: {
          id: link.request.id,
          title: link.request.title,
          status: link.request.status,
          priority: link.request.priority,
          createdAt: link.request.createdAt,
        },
      })),
    });
  } catch (err) {
    handleError(err, res, req);
  }
});

// POST /api/problems
problemsRouter.post("/", requireRole("AGENT", "IT", "ADMIN"), async (req, res) => {
  try {
    const body = createProblemSchema.safeParse(req.body);
    if (!body.success) return res.status(400).json({ error: body.error.flatten() });

    const problem = await prisma.problem.create({
      data: { ...body.data, description: body.data.description ?? "", ownerId: req.user!.id },
      include: { owner: { select: { id: true, name: true } } },
    });
    res.status(201).json(problem);
  } catch (err) {
    handleError(err, res, req);
  }
});

const updateProblemSchema = z.object({
  title:        z.string().min(1).max(300).trim().optional(),
  description:  z.string().min(1).max(5000).trim().optional(),
  rootCause:    z.string().max(2000).trim().nullable().optional(),
  workaround:   z.string().max(2000).trim().nullable().optional(),
  status:       z.enum(["OPEN", "UNDER_REVIEW", "KNOWN_ERROR", "RESOLVED"]).optional(),
  isKnownError: z.boolean().optional(),
});

// PATCH /api/problems/:id
problemsRouter.patch("/:id", requireRole("AGENT", "IT", "ADMIN"), async (req, res) => {
  try {
    const body = updateProblemSchema.safeParse(req.body);
    if (!body.success) return res.status(400).json({ error: body.error.flatten() });

    const current = await prisma.problem.findUnique({ where: { id: req.params.id }, select: { status: true, ownerId: true } });
    if (!current) return res.status(404).json({ error: "Not found" });
    if (!canManageProblem(req.user!, current)) return res.status(403).json({ error: "Forbidden" });

    const updateData: Record<string, unknown> = { ...body.data };
    if (body.data.isKnownError === true && !body.data.status) {
      updateData.status = "KNOWN_ERROR";
    } else if (body.data.isKnownError === false && !body.data.status && current.status === "KNOWN_ERROR") {
      updateData.status = "OPEN";
    }

    const problem = await prisma.problem.update({
      where: { id: req.params.id },
      data:  updateData,
      include: { owner: { select: { id: true, name: true } } },
    });
    res.json(problem);
  } catch (err) {
    handleError(err, res, req);
  }
});

// POST /api/problems/:id/link-incident
problemsRouter.post("/:id/link-incident", requireRole("AGENT", "IT", "ADMIN"), async (req, res) => {
  try {
    const linkSchema = z.object({ requestId: z.string().cuid() });
    const linkBody = linkSchema.safeParse(req.body);
    if (!linkBody.success) return res.status(400).json({ error: linkBody.error.flatten() });
    const { requestId } = linkBody.data;

    const exists = await prisma.problem.findUnique({ where: { id: req.params.id }, select: { id: true, ownerId: true } });
    if (!exists) return res.status(404).json({ error: "Not found" });
    if (!canManageProblem(req.user!, exists)) return res.status(403).json({ error: "Forbidden" });
    if (!await requireVisibleRequest(req.user!, requestId)) {
      return res.status(403).json({ error: "Cannot link a request you cannot view" });
    }

    const link = await prisma.problemIncident.upsert({
      where:  { problemId_requestId: { problemId: req.params.id, requestId } },
      create: { problemId: req.params.id, requestId },
      update: {},
    });
    res.status(201).json(link);
  } catch (err) {
    handleError(err, res, req);
  }
});

// DELETE /api/problems/:id/link-incident/:requestId
problemsRouter.delete("/:id/link-incident/:requestId", requireRole("AGENT", "IT", "ADMIN"), async (req, res) => {
  try {
    const exists = await prisma.problem.findUnique({ where: { id: req.params.id }, select: { id: true, ownerId: true } });
    if (!exists) return res.status(404).json({ error: "Not found" });
    if (!canManageProblem(req.user!, exists)) return res.status(403).json({ error: "Forbidden" });
    await prisma.problemIncident.deleteMany({
      where: { problemId: req.params.id, requestId: req.params.requestId },
    });
    res.status(204).send();
  } catch (err) {
    handleError(err, res, req);
  }
});

// DELETE /api/problems/:id
problemsRouter.delete("/:id", requireRole("ADMIN"), async (req, res) => {
  try {
    await prisma.problem.delete({ where: { id: req.params.id } });
    res.status(204).send();
  } catch (err) {
    handleError(err, res, req);
  }
});
