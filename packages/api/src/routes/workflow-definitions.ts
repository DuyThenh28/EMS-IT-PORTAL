import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { requireRole } from "../middleware/auth";
import { isAdminRole } from "../lib/roles";

export const workflowDefinitionsRouter = Router();

const cuidSchema = z.string().cuid();
const dynamicSupervisorTargets = ["directSupervisor", "seniorManager", "userManager"];
const nodeDataSchema = z.record(z.string().max(50), z.unknown())
  .refine((data) => Object.keys(data).length <= 20, "Node data quá lớn");

const nodeSchema = z.object({
  id:       z.string().min(1).max(100),
  type:     z.enum(["start", "end", "approval", "condition", "notify", "assign"]),
  position: z.object({ x: z.number(), y: z.number() }),
  data:     nodeDataSchema,
}).superRefine((node, ctx) => {
  const data = node.data as Record<string, unknown>;
  const stringField = (key: string) => typeof data[key] === "string" && String(data[key]).trim().length > 0;
  const add = (key: string, message: string) => ctx.addIssue({ code: "custom", path: ["data", key], message });

  if (node.type === "condition") {
    if (!["status", "priority", "category", "departmentId", "catalogItemId", "requesterId"].includes(String(data.field ?? ""))) add("field", "Condition field không hợp lệ");
    if (!["eq", "neq", "in"].includes(String(data.operator ?? ""))) add("operator", "Condition operator không hợp lệ");
    if (!stringField("value")) add("value", "Condition value là bắt buộc");
  }

  if (node.type === "notify") {
    if (!["role", "user", "dynamic"].includes(String(data.recipientType ?? ""))) add("recipientType", "Recipient type không hợp lệ");
    if (data.recipientType === "user" && !cuidSchema.safeParse(data.recipientId).success) add("recipientId", "Recipient user không hợp lệ");
    if (data.recipientType === "role" && !["USER", "AGENT", "IT", "SECURITY", "DEPT_ADMIN", "ADMIN"].includes(String(data.recipientRole ?? ""))) add("recipientRole", "Recipient role không hợp lệ");
    if (data.recipientType === "dynamic" && data.dynamicPath !== undefined && !dynamicSupervisorTargets.includes(String(data.dynamicPath))) add("dynamicPath", "Người nhận động không hợp lệ");
    if (data.channels !== undefined && (!Array.isArray(data.channels) || data.channels.length > 2 || data.channels.some((ch) => ch !== "email" && ch !== "teams"))) add("channels", "Channels không hợp lệ");
    if (data.messageTemplate !== undefined && (typeof data.messageTemplate !== "string" || data.messageTemplate.length > 500)) add("messageTemplate", "Message template quá dài");
  }

  if (node.type === "assign") {
    if (!["user", "role", "dynamic"].includes(String(data.assigneeType ?? ""))) add("assigneeType", "Assignee type không hợp lệ");
    if (data.assigneeType === "user" && !cuidSchema.safeParse(data.assigneeId).success) add("assigneeId", "Assignee không hợp lệ");
    if (data.assigneeType === "role" && !["AGENT", "IT", "ADMIN"].includes(String(data.assigneeRole ?? ""))) add("assigneeRole", "Assignee role không hợp lệ");
    if (data.assigneeType === "dynamic" && data.dynamicPath !== undefined && !dynamicSupervisorTargets.includes(String(data.dynamicPath))) add("dynamicPath", "Người được gán động không hợp lệ");
  }

  if (node.type === "approval") {
    if (!["user", "role", "dynamic"].includes(String(data.approverType ?? ""))) add("approverType", "Approver type không hợp lệ");
    if (data.approverType === "user" && !cuidSchema.safeParse(data.approverId).success) add("approverId", "Approver không hợp lệ");
    if (data.approverType === "role" && !["AGENT", "IT", "DEPT_ADMIN", "ADMIN"].includes(String(data.approverRole ?? ""))) add("approverRole", "Approver role không hợp lệ");
    if (data.approverType === "dynamic" && data.dynamicPath !== undefined && !dynamicSupervisorTargets.includes(String(data.dynamicPath))) add("dynamicPath", "Người phê duyệt động không hợp lệ");
  }
});

const edgeSchema = z.object({
  id:           z.string().min(1).max(100),
  source:       z.string().min(1).max(100),
  target:       z.string().min(1).max(100),
  label:        z.string().max(50).optional(),
  sourceHandle: z.string().max(50).optional(),
});

export const workflowDefSchema = z.object({
  name:              z.string().min(1).max(200).trim(),
  description:       z.string().max(500).trim().optional(),
  departmentId:      z.string().cuid().optional(),
  trigger:           z.enum(["ON_CREATE", "ON_STATUS_CHANGE"]),
  triggerFromStatus: z.string().optional(),
  triggerToStatus:   z.string().optional(),
  nodes:             z.array(nodeSchema).default([]),
  edges:             z.array(edgeSchema).default([]),
  isActive:          z.boolean().default(true),
}).refine(
  ({ nodes }) => nodes.filter(n => n.type === "start").length === 1,
  { message: "Workflow phải có đúng một Start node", path: ["nodes"] }
);

function assertDeptScope(user: NonNullable<Express.Request["user"]>, deptId: string): void {
  if (isAdminRole(user.role)) return;
  if (user.role === "DEPT_ADMIN" && user.departmentId === deptId) return;
  throw Object.assign(new Error("Forbidden"), { status: 403 });
}

// GET /api/workflow-definitions
workflowDefinitionsRouter.get("/", requireRole("DEPT_ADMIN", "ADMIN"), async (req, res) => {
  const user = req.user!;
  const where =
    isAdminRole(user.role)
      ? req.query.departmentId ? { departmentId: String(req.query.departmentId) } : {}
      : { departmentId: user.departmentId ?? "__none__" };
  const defs = await prisma.workflowDefinition.findMany({
    where,
    orderBy: { updatedAt: "desc" },
    take: 200,
  });
  res.json(defs);
});

// GET /api/workflow-definitions/:id
workflowDefinitionsRouter.get("/:id", requireRole("DEPT_ADMIN", "ADMIN"), async (req, res) => {
  const def = await prisma.workflowDefinition.findUnique({ where: { id: req.params.id } });
  if (!def) return void res.status(404).json({ error: "Not found" });
  try { assertDeptScope(req.user!, def.departmentId); } catch { return void res.status(403).json({ error: "Forbidden" }); }
  res.json(def);
});

// POST /api/workflow-definitions
workflowDefinitionsRouter.post("/", requireRole("DEPT_ADMIN", "ADMIN"), async (req, res) => {
  const parsed = workflowDefSchema.safeParse(req.body);
  if (!parsed.success) return void res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid input" });

  const { departmentId: bodyDeptId, ...rest } = parsed.data;
  const user = req.user!;
  const deptId = isAdminRole(user.role) ? (bodyDeptId ?? user.departmentId ?? "") : (user.departmentId ?? "");
  if (!deptId) return void res.status(400).json({ error: "departmentId là bắt buộc" });

  try { assertDeptScope(user, deptId); } catch { return void res.status(403).json({ error: "Forbidden" }); }

  const def = await prisma.workflowDefinition.create({
    data: { ...rest, departmentId: deptId, createdById: user.id, nodes: rest.nodes as any, edges: rest.edges as any },
  });
  res.status(201).json(def);
});

// PUT /api/workflow-definitions/:id
workflowDefinitionsRouter.put("/:id", requireRole("DEPT_ADMIN", "ADMIN"), async (req, res) => {
  const existing = await prisma.workflowDefinition.findUnique({ where: { id: req.params.id } });
  if (!existing) return void res.status(404).json({ error: "Not found" });
  try { assertDeptScope(req.user!, existing.departmentId); } catch { return void res.status(403).json({ error: "Forbidden" }); }

  const parsed = workflowDefSchema.safeParse(req.body);
  if (!parsed.success) return void res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid input" });

  const { departmentId: _ignore, ...rest } = parsed.data;
  const def = await prisma.workflowDefinition.update({
    where: { id: req.params.id },
    data: { ...rest, nodes: rest.nodes as any, edges: rest.edges as any },
  });
  res.json(def);
});

// PATCH /api/workflow-definitions/:id
workflowDefinitionsRouter.patch("/:id", requireRole("DEPT_ADMIN", "ADMIN"), async (req, res) => {
  const existing = await prisma.workflowDefinition.findUnique({ where: { id: req.params.id } });
  if (!existing) return void res.status(404).json({ error: "Not found" });
  try { assertDeptScope(req.user!, existing.departmentId); } catch { return void res.status(403).json({ error: "Forbidden" }); }

  const partial = workflowDefSchema.partial().safeParse(req.body);
  if (!partial.success) return void res.status(400).json({ error: partial.error.issues[0]?.message ?? "Invalid input" });

  const { departmentId: _ignore, nodes, edges, ...rest } = partial.data;
  if (nodes !== undefined || edges !== undefined) {
    const full = workflowDefSchema.safeParse({
      name:              rest.name ?? existing.name,
      description:       rest.description ?? existing.description ?? undefined,
      departmentId:      existing.departmentId,
      trigger:           rest.trigger ?? existing.trigger,
      triggerFromStatus: rest.triggerFromStatus ?? existing.triggerFromStatus ?? undefined,
      triggerToStatus:   rest.triggerToStatus ?? existing.triggerToStatus ?? undefined,
      nodes:             nodes ?? existing.nodes,
      edges:             edges ?? existing.edges,
      isActive:          rest.isActive ?? existing.isActive,
    });
    if (!full.success) return void res.status(400).json({ error: full.error.issues[0]?.message ?? "Invalid input" });
  }

  const def = await prisma.workflowDefinition.update({
    where: { id: req.params.id },
    data: {
      ...rest,
      ...(nodes !== undefined ? { nodes: nodes as any } : {}),
      ...(edges !== undefined ? { edges: edges as any } : {}),
    },
  });
  res.json(def);
});

// DELETE /api/workflow-definitions/:id
workflowDefinitionsRouter.delete("/:id", requireRole("DEPT_ADMIN", "ADMIN"), async (req, res) => {
  const existing = await prisma.workflowDefinition.findUnique({ where: { id: req.params.id } });
  if (!existing) return void res.status(404).json({ error: "Not found" });
  try { assertDeptScope(req.user!, existing.departmentId); } catch { return void res.status(403).json({ error: "Forbidden" }); }

  await prisma.workflowDefinition.delete({ where: { id: req.params.id } });
  res.status(204).end();
});
