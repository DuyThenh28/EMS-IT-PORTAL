import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { requireRole } from "../middleware/auth";
import { handleError } from "../lib/handle-error";
import { canViewRequest } from "../lib/request-authz";
import { isAdminRole } from "../lib/roles";

export const documentsRouter = Router();

const templateFieldSchema = z.object({
  key:      z.string().min(1).max(50),
  label:    z.string().min(1).max(100),
  type:     z.enum(["text", "textarea", "date", "select"]),
  options:  z.array(z.string()).optional(),
  required: z.boolean().default(false),
});

const createTemplateSchema = z.object({
  name:        z.string().min(1).max(200).trim(),
  type:        z.string().min(1).max(50).trim(),
  description: z.string().max(500).trim().optional(),
  fields:      z.array(templateFieldSchema).default([]),
  isActive: z.boolean().default(true),
});

const createDocRequestSchema = z.object({
  templateId:     z.string().cuid().optional(),
  type:           z.string().min(1).max(50).trim().optional(),
  fields:         z.record(z.string(), z.unknown()).default({}),
  approverId:     z.string().cuid().optional(),
  notes:          z.string().max(1000).trim().optional(),
  expiryDate:     z.string().datetime().optional(),
  linkedRequestId: z.string().cuid().optional(),
});

function opsRole(role: string) {
  return role;
}

export function documentVisibilityWhere(user: NonNullable<Express.Request["user"]>) {
  if (isAdminRole(user.role)) return {};
  return { OR: [{ requesterId: user.id }, { approverId: user.id }] };
}

export function canViewDocument(user: NonNullable<Express.Request["user"]>, doc: { requesterId: string; approverId: string | null }) {
  return isAdminRole(user.role) || doc.requesterId === user.id || doc.approverId === user.id;
}

function isStrictDate(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return date.getUTCFullYear() === Number(match[1])
    && date.getUTCMonth() + 1 === Number(match[2])
    && date.getUTCDate() === Number(match[3]);
}

async function requireVisibleRequest(user: NonNullable<Express.Request["user"]>, requestId: string) {
  const request = await prisma.request.findUnique({
    where:  { id: requestId },
    select: { requesterId: true, assigneeId: true, departmentId: true },
  });
  if (!request) return false;
  return canViewRequest(opsRole(user.role), user.id, user.departmentId, request);
}

export function validateTemplateFields(templateFields: unknown, values: Record<string, unknown>) {
  const parsed = z.array(templateFieldSchema).safeParse(templateFields);
  if (!parsed.success) return "Template configuration invalid";
  const fields = parsed.data;
  const allowedKeys = new Set(fields.map((f) => f.key));
  for (const key of Object.keys(values)) {
    if (!allowedKeys.has(key)) return `Unknown field: ${key}`;
  }
  for (const field of fields) {
    const raw = values[field.key];
    const value = typeof raw === "string" ? raw.trim() : raw;
    if (field.required && (value === undefined || value === null || value === "")) {
      return `${field.label} is required`;
    }
    if (value === undefined || value === null || value === "") continue;
    if (field.type === "select" && field.options?.length && !field.options.includes(String(value))) {
      return `${field.label} has invalid option`;
    }
    if (field.type === "date" && !isStrictDate(String(value))) {
      return `${field.label} must be a valid date`;
    }
  }
  return null;
}

// ── Templates (ADMIN CRUD) ────────────────────────────────────────────────────

documentsRouter.get("/templates", requireRole("AGENT", "IT", "ADMIN"), async (_req, res) => {
  try {
    const templates = await prisma.documentTemplate.findMany({
      where:   { isActive: true },
      orderBy: { name: "asc" },
    });
    res.json(templates);
  } catch (err) {
    handleError(err, res);
  }
});

documentsRouter.post("/templates", requireRole("ADMIN"), async (req, res) => {
  try {
    const body = createTemplateSchema.safeParse(req.body);
    if (!body.success) return res.status(400).json({ error: body.error.flatten() });
    const tmpl = await prisma.documentTemplate.create({ data: body.data });
    res.status(201).json(tmpl);
  } catch (err) {
    handleError(err, res, req);
  }
});

documentsRouter.patch("/templates/:id", requireRole("ADMIN"), async (req, res) => {
  try {
    const body = createTemplateSchema.partial().safeParse(req.body);
    if (!body.success) return res.status(400).json({ error: body.error.flatten() });
    const tmpl = await prisma.documentTemplate.update({ where: { id: req.params.id }, data: body.data });
    res.json(tmpl);
  } catch (err) {
    handleError(err, res, req);
  }
});

documentsRouter.delete("/templates/:id", requireRole("ADMIN"), async (req, res) => {
  try {
    await prisma.documentTemplate.update({ where: { id: req.params.id }, data: { isActive: false } });
    res.status(204).send();
  } catch (err) {
    handleError(err, res, req);
  }
});

// ── Document Requests ─────────────────────────────────────────────────────────

const listSchema = z.object({
  page:   z.coerce.number().int().min(1).default(1),
  limit:  z.coerce.number().int().min(1).max(100).default(20),
  status: z.string().optional(),
  mine:   z.enum(["true", "false"]).default("false"),
});

function effectiveStatus(doc: { status: string; expiryDate: Date | null }): string {
  if (doc.status === "ISSUED" && doc.expiryDate && doc.expiryDate < new Date()) return "EXPIRED";
  return doc.status;
}

function statusWhere(status: string | undefined): Record<string, unknown> {
  if (!status) return {};
  if (status === "EXPIRED") return { status: "ISSUED", expiryDate: { lt: new Date() } };
  if (status === "ISSUED")  return { status: "ISSUED", OR: [{ expiryDate: null }, { expiryDate: { gte: new Date() } }] };
  return { status };
}

documentsRouter.get("/", requireRole("USER", "AGENT", "IT", "ADMIN"), async (req, res) => {
  try {
    const userId = req.user!.id;

    const q = listSchema.safeParse(req.query);
    if (!q.success) return res.status(400).json({ error: q.error.flatten() });
    const { page, limit, status, mine } = q.data;

    const statusFilter = statusWhere(status);
    const scopedWhere = mine === "true"
      ? { AND: [{ requesterId: userId }, statusFilter] }
      : { AND: [documentVisibilityWhere(req.user!), statusFilter] };

    const [total, docs] = await Promise.all([
      prisma.documentRequest.count({ where: scopedWhere }),
      prisma.documentRequest.findMany({
        where: scopedWhere,
        include: {
          requester: { select: { id: true, name: true, email: true } },
          approver:  { select: { id: true, name: true, email: true } },
          template:  { select: { id: true, name: true, type: true } },
        },
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);

    res.json({ data: docs.map((d) => ({ ...d, status: effectiveStatus(d) })), total, page, limit });
  } catch (err) {
    handleError(err, res, req);
  }
});

documentsRouter.get("/:id", requireRole("USER", "AGENT", "IT", "ADMIN"), async (req, res) => {
  try {
    const role   = req.user!.role;
    const userId = req.user!.id;

    const doc = await prisma.documentRequest.findUnique({
      where: { id: req.params.id },
      include: {
        requester:     { select: { id: true, name: true, email: true } },
        approver:      { select: { id: true, name: true, email: true } },
        template:      { select: { id: true, name: true, type: true } },
        linkedRequest: { select: { id: true, title: true, status: true, requesterId: true, assigneeId: true, departmentId: true } },
      },
    });
    if (!doc) return res.status(404).json({ error: "Not found" });
    if (!canViewDocument(req.user!, doc)) {
      return res.status(403).json({ error: "Forbidden" });
    }
    const linkedRequest = doc.linkedRequest &&
      canViewRequest(opsRole(req.user!.role), req.user!.id, req.user!.departmentId, doc.linkedRequest)
      ? { id: doc.linkedRequest.id, title: doc.linkedRequest.title, status: doc.linkedRequest.status }
      : null;
    res.json({ ...doc, linkedRequest });
  } catch (err) {
    handleError(err, res, req);
  }
});

documentsRouter.post("/", requireRole("USER", "AGENT", "IT", "ADMIN"), async (req, res) => {
  try {
    const body = createDocRequestSchema.safeParse(req.body);
    if (!body.success) return res.status(400).json({ error: body.error.flatten() });

    const userId = req.user!.id;
    const { expiryDate, templateId, type, fields, linkedRequestId, ...rest } = body.data;
    const template = templateId
      ? await prisma.documentTemplate.findFirst({ where: { id: templateId, isActive: true } })
      : null;
    if (templateId && !template) return res.status(400).json({ error: "Template not found or inactive" });
    const resolvedType = template?.type ?? type;
    if (!resolvedType) return res.status(400).json({ error: "type is required when no templateId is provided" });
    if (template) {
      const validationError = validateTemplateFields(template.fields, fields);
      if (validationError) return res.status(400).json({ error: validationError });
    }
    if (linkedRequestId && !await requireVisibleRequest(req.user!, linkedRequestId)) {
      return res.status(403).json({ error: "Cannot link a request you cannot view" });
    }

    // Auto-assign approver: level-1 manager → level-2 manager (manager's manager) → first ADMIN
    let approverId = rest.approverId ?? null;
    if (!approverId) {
      const requester = await prisma.user.findUnique({
        where: { id: userId },
        select: { managerId: true, manager: { select: { managerId: true } } },
      });
      if (requester?.managerId) {
        approverId = requester.managerId;
      } else if (requester?.manager?.managerId) {
        approverId = requester.manager.managerId;
      } else {
        const admin = await prisma.user.findFirst({ where: { role: "ADMIN" }, select: { id: true }, orderBy: { createdAt: "asc" } });
        approverId = admin?.id ?? null;
      }
    }

    const doc = await prisma.documentRequest.create({
      data: {
        ...rest,
        templateId,
        type: resolvedType,
        fields: fields as unknown as import("@prisma/client").Prisma.InputJsonValue,
        linkedRequestId,
        requesterId: userId,
        approverId,
        expiryDate: expiryDate ? new Date(expiryDate) : undefined,
      },
      include: {
        requester: { select: { id: true, name: true } },
        template:  { select: { id: true, name: true } },
      },
    });
    res.status(201).json(doc);
  } catch (err) {
    handleError(err, res, req);
  }
});

// Strict document lifecycle: PENDING → APPROVED/REJECTED; APPROVED → ISSUED
const DOC_TRANSITIONS: Record<string, string[]> = {
  PENDING:  ["APPROVED", "REJECTED"],
  APPROVED: ["ISSUED"],
};

// POST /api/documents/:id/approve  — approver decides
documentsRouter.post("/:id/approve", requireRole("AGENT", "IT", "ADMIN"), async (req, res) => {
  try {
    const schema = z.object({
      decision: z.enum(["APPROVED", "REJECTED", "ISSUED"]),
      notes:    z.string().max(500).optional(),
      generatedUrl: z.string().url().optional(),
    }).refine((d) => d.decision !== "ISSUED" || !!d.generatedUrl, {
      message: "generatedUrl is required when decision is ISSUED",
      path: ["generatedUrl"],
    });
    const body = schema.safeParse(req.body);
    if (!body.success) return res.status(400).json({ error: body.error.flatten() });

    const userId   = req.user!.id;
    const userRole = req.user!.role;

    const existing = await prisma.documentRequest.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ error: "Not found" });

    // Reject if no approver is assigned and caller is not ADMIN
    if (userRole !== "ADMIN" && !existing.approverId) {
      return res.status(403).json({ error: "No approver assigned — only ADMIN can decide" });
    }
    // Only the designated approver or an ADMIN may decide
    if (userRole !== "ADMIN" && existing.approverId !== userId) {
      return res.status(403).json({ error: "Forbidden — not the designated approver" });
    }

    const allowed = DOC_TRANSITIONS[existing.status] ?? [];
    if (!allowed.includes(body.data.decision)) {
      return res.status(400).json({
        error: `Cannot transition document from ${existing.status} → ${body.data.decision}`,
      });
    }

    // Atomic update — guards against concurrent approvers racing on the same document
    const updateWhere = userRole === "ADMIN"
      ? { id: req.params.id, status: existing.status }
      : { id: req.params.id, status: existing.status, approverId: userId };
    const updateResult = await prisma.documentRequest.updateMany({
      where: updateWhere,
      data:  {
        status:       body.data.decision,
        notes:        body.data.notes,
        generatedUrl: body.data.generatedUrl,
        approverId:   userId,
      },
    });
    if (updateResult.count === 0) {
      return res.status(409).json({ error: "Document status changed concurrently — please retry" });
    }

    const doc = await prisma.documentRequest.findUniqueOrThrow({ where: { id: req.params.id } });
    res.json(doc);
  } catch (err) {
    handleError(err, res, req);
  }
});
