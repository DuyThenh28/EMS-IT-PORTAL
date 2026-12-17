import { Router } from "express";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { requireRole } from "../middleware/auth";
import { evaluateRules } from "../lib/automation-engine";

export const automationRulesRouter = Router();

const conditionSchema = z.object({
  field:    z.enum(["priority", "status", "category", "departmentId", "catalogItemId", "requesterId"]),
  operator: z.enum(["EQUALS", "NOT_EQUALS", "IN", "NOT_IN", "IS_NULL", "IS_NOT_NULL"]),
  value:    z.union([z.string(), z.array(z.string())]).optional(),
}).superRefine((condition, ctx) => {
  if (condition.operator === "IS_NULL" || condition.operator === "IS_NOT_NULL") return;
  const value = condition.value;
  const hasValue = Array.isArray(value)
    ? value.some((item) => item.trim().length > 0)
    : typeof value === "string" && value.trim().length > 0;
  if (!hasValue) {
    ctx.addIssue({ code: "custom", path: ["value"], message: `value is required for ${condition.operator}` });
  }
});

const actionBaseSchema = z.object({
  type: z.enum([
    "ASSIGN_AGENT",
    "SET_PRIORITY",
    "SET_DEPARTMENT",
    "ADD_WATCHER",
    "NOTIFY_EMAIL",
    "NOTIFY_TEAMS",
  ]),
  agentId:      z.string().cuid().optional(),
  priority:     z.enum(["LOW", "MEDIUM", "HIGH", "CRITICAL"]).optional(),
  departmentId: z.string().cuid().optional(),
  watcherId:    z.string().cuid().optional(),
  message:      z.string().max(500).optional(),
}).strict();

const actionSchema = actionBaseSchema.superRefine((action, ctx) => {
  const requiredByType: Record<string, keyof z.infer<typeof actionBaseSchema>> = {
    ASSIGN_AGENT:   "agentId",
    SET_PRIORITY:   "priority",
    SET_DEPARTMENT: "departmentId",
    ADD_WATCHER:    "watcherId",
  };
  const required = requiredByType[action.type];
  if (required && !action[required]) {
    ctx.addIssue({ code: "custom", path: [required], message: `${required} is required for ${action.type}` });
  }
});

function validateAutomationScope(data: { scope?: string; departmentId?: string }, ctx: z.RefinementCtx) {
  if (data.scope === "DEPARTMENT" && !data.departmentId) {
    ctx.addIssue({ code: "custom", path: ["departmentId"], message: "departmentId is required for DEPARTMENT scope" });
  }
  if (data.scope === "ALL" && data.departmentId) {
    ctx.addIssue({ code: "custom", path: ["departmentId"], message: "departmentId is only allowed for DEPARTMENT scope" });
  }
}

const ruleBaseSchema = z.object({
  name:         z.string().min(1).max(200).trim(),
  description:  z.string().max(500).trim().optional(),
  trigger:      z.enum(["REQUEST_CREATED", "STATUS_CHANGED", "COMMENT_ADDED", "SLA_BREACHED", "ASSIGNED"]),
  scope:        z.enum(["ALL", "DEPARTMENT"]).default("ALL"),
  departmentId: z.string().cuid().optional(),
  conditions:   z.array(conditionSchema).max(10).default([]),
  actions:      z.array(actionSchema).min(1).max(10),
  priority:     z.number().int().min(1).max(1000).default(100),
  isActive:     z.boolean().default(true),
});

const createRuleSchema = ruleBaseSchema.superRefine(validateAutomationScope);

const patchRuleSchema = ruleBaseSchema.partial().superRefine((data, ctx) => {
  if (!("scope" in data) && !("departmentId" in data)) return;
  if (!("scope" in data) && "departmentId" in data) {
    ctx.addIssue({ code: "custom", path: ["scope"], message: "scope is required when changing departmentId" });
    return;
  }
  validateAutomationScope(data, ctx);
});

// GET /api/automation-rules
automationRulesRouter.get("/", requireRole("ADMIN"), async (req, res) => {
  const rules = await prisma.automationRule.findMany({
    orderBy: [{ priority: "asc" }, { createdAt: "asc" }],
  });
  res.json(rules);
});

// GET /api/automation-rules/:id
automationRulesRouter.get("/:id", requireRole("ADMIN"), async (req, res) => {
  const rule = await prisma.automationRule.findUnique({ where: { id: req.params.id } });
  if (!rule) return res.status(404).json({ error: "Not found" });
  res.json(rule);
});

// POST /api/automation-rules
automationRulesRouter.post("/", requireRole("ADMIN"), async (req, res) => {
  const body = createRuleSchema.safeParse(req.body);
  if (!body.success) return res.status(400).json({ error: body.error.flatten() });

  const data: Prisma.AutomationRuleUncheckedCreateInput = { ...body.data, createdById: req.user!.id };
  if (data.scope === "ALL") data.departmentId = null;
  const rule = await prisma.automationRule.create({
    data,
  });
  res.status(201).json(rule);
});

// PATCH /api/automation-rules/:id
automationRulesRouter.patch("/:id", requireRole("ADMIN"), async (req, res) => {
  const body = patchRuleSchema.safeParse(req.body);
  if (!body.success) return res.status(400).json({ error: body.error.flatten() });

  try {
    const data: Prisma.AutomationRuleUncheckedUpdateInput = { ...body.data };
    if (data.scope === "ALL") data.departmentId = null;
    const rule = await prisma.automationRule.update({
      where: { id: req.params.id },
      data,
    });
    res.json(rule);
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2025") {
      return res.status(404).json({ error: "Not found" });
    }
    throw err;
  }
});

// DELETE /api/automation-rules/:id
automationRulesRouter.delete("/:id", requireRole("ADMIN"), async (req, res) => {
  try {
    await prisma.automationRule.delete({ where: { id: req.params.id } });
    res.status(204).send();
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2025") {
      return res.status(404).json({ error: "Not found" });
    }
    throw err;
  }
});

// POST /api/automation-rules/:id/test  — dry-run against a sample request
automationRulesRouter.post("/:id/test", requireRole("ADMIN"), async (req, res) => {
  const rule = await prisma.automationRule.findUnique({ where: { id: req.params.id } });
  if (!rule) return res.status(404).json({ error: "Not found" });

  const { requestId } = req.body;
  if (!requestId) return res.status(400).json({ error: "requestId required" });

  const request = await prisma.request.findUnique({ where: { id: requestId } });
  if (!request) return res.status(404).json({ error: "Request not found" });

  const result = evaluateRules([rule], request, { dryRun: true });
  res.json({ matched: result.matched, wouldExecute: result.actions });
});
