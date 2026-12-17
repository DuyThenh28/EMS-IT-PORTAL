import { Prisma, type WorkflowDefinition } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { emailQueue, teamsQueue } from "../lib/queue";
import { logger } from "../lib/logger";
import { AppError } from "../lib/app-error";
import { canAssignRequestToUser } from "../lib/request-assignment-policy";
import { normalizeDynamicSupervisorTarget, resolveSupervisorUserForRequester } from "../lib/employee-supervisor";

// ─── Types ────────────────────────────────────────────────────────────────────

const WORKFLOW_ROLE_RECIPIENT_LIMIT = 500;
const WORKFLOW_TRIGGER_LIMIT = 50;
const workflowJobPart = (value: string) => Buffer.from(value, "utf8").toString("base64url");

interface NodeData {
  approverType?:  "user" | "role" | "dynamic";
  approverId?:    string;
  approverRole?:  string;
  field?:         string;
  operator?:      "eq" | "neq" | "in";
  value?:         string;
  recipientType?: "role" | "user" | "dynamic";
  recipientId?:   string;
  recipientRole?: string;
  dynamicPath?:    string;
  channels?:      ("email" | "teams")[];
  messageTemplate?: string;
  assigneeType?:  "user" | "role" | "dynamic";
  assigneeId?:    string;
  assigneeRole?:  string;
}

interface FlowNode {
  id:   string;
  type: string;
  data: NodeData;
}

interface FlowEdge {
  id:           string;
  source:       string;
  target:       string;
  sourceHandle?: string;
  label?:       string;
}

interface WorkflowRequestContext {
  id: string;
  requesterId: string;
  departmentId: string | null;
  priority: string;
  status: string;
  category: string;
  catalogItemId: string | null;
}

// ─── Trigger entry points ─────────────────────────────────────────────────────

export async function triggerWorkflowOnCreate(requestId: string, departmentId: string) {
  const request = await loadWorkflowRequestContext(requestId);
  if (!request) return;
  const defs = capWorkflowDefinitions(await prisma.workflowDefinition.findMany({
    where: { departmentId, trigger: "ON_CREATE", isActive: true },
    orderBy: { id: "asc" },
    // ponytail: supported ceiling is 50 workflow definitions per department trigger; upgrade with admin quotas and deterministic priority if exceeded.
    take: WORKFLOW_TRIGGER_LIMIT + 1,
  }), { departmentId, trigger: "ON_CREATE" });
  for (const def of defs) {
    await startInstance(def, request);
  }
}

export async function triggerWorkflowOnStatusChange(
  requestId:    string,
  departmentId: string,
  fromStatus:   string,
  toStatus:     string,
) {
  const request = await loadWorkflowRequestContext(requestId);
  if (!request) return;
  const defs = capWorkflowDefinitions(await prisma.workflowDefinition.findMany({
    where: {
      departmentId,
      trigger:           "ON_STATUS_CHANGE",
      triggerFromStatus: fromStatus,
      triggerToStatus:   toStatus,
      isActive:          true,
    },
    orderBy: { id: "asc" },
    // ponytail: supported ceiling is 50 workflow definitions per department trigger; upgrade with admin quotas and deterministic priority if exceeded.
    take: WORKFLOW_TRIGGER_LIMIT + 1,
  }), { departmentId, trigger: "ON_STATUS_CHANGE", fromStatus, toStatus });
  for (const def of defs) {
    await startInstance(def, request);
  }
}

function capWorkflowDefinitions(defs: WorkflowDefinition[], context: Record<string, string>) {
  if (defs.length <= WORKFLOW_TRIGGER_LIMIT) return defs;
  logger.warn({ ...context, limit: WORKFLOW_TRIGGER_LIMIT }, "Workflow definition ceiling exceeded; excess definitions skipped");
  return defs.slice(0, WORKFLOW_TRIGGER_LIMIT);
}

// ─── Instance lifecycle ───────────────────────────────────────────────────────

async function startInstance(def: WorkflowDefinition, request: WorkflowRequestContext) {
  const definitionId = def.id;
  const nodes = Array.isArray(def.nodes) ? (def.nodes as unknown as FlowNode[]) : [];
  const edges = Array.isArray(def.edges) ? (def.edges as unknown as FlowEdge[]) : [];

  if (!nodes.length) {
    logger.warn({ definitionId }, "Workflow definition has no nodes — skipping");
    return;
  }

  const startNode = nodes.find(n => n.type === "start");
  if (!startNode) {
    logger.warn({ definitionId }, "Workflow has no start node");
    return;
  }

  let instance: { id: string };
  try {
    instance = await prisma.workflowInstance.create({
      data: {
        definitionId,
        requestId: request.id,
        status:        "RUNNING",
        currentNodeId: startNode.id,
        context:       {},
      },
      select: { id: true },
    });
  } catch (err) {
    if (!(err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002")) throw err;
    logger.info({ definitionId, requestId: request.id }, "Workflow instance already running; treating duplicate trigger as idempotent");
    return;
  }

  await executeNode(instance.id, startNode, nodes, edges, request);
}

function loadWorkflowRequestContext(requestId: string) {
  return prisma.request.findUnique({
    where: { id: requestId },
    select: {
      id: true,
      requesterId: true,
      departmentId: true,
      priority: true,
      status: true,
      category: true,
      catalogItemId: true,
    },
  });
}

async function executeNode(
  instanceId: string,
  node:       FlowNode,
  nodes:      FlowNode[],
  edges:      FlowEdge[],
  request:    WorkflowRequestContext,
  depth = 0,
) {
  if (depth > 50) {
    logger.error({ instanceId }, "Workflow execution depth exceeded — aborting");
    await prisma.workflowInstance.update({ where: { id: instanceId }, data: { status: "FAILED" } });
    return;
  }

  try {
    let nextHandleId: string | null = null;

    switch (node.type) {
      case "start": {
        await logStep(instanceId, node.id, "start", "COMPLETED");
        break;
      }

      case "end": {
        await logStep(instanceId, node.id, "end", "COMPLETED");
        await prisma.workflowInstance.update({ where: { id: instanceId }, data: { status: "COMPLETED", currentNodeId: node.id } });
        return; // terminal
      }

      case "condition": {
        const passed = evaluateCondition(node.data, request);
        nextHandleId = passed ? "true" : "false";
        await logStep(instanceId, node.id, "condition", "COMPLETED", { result: passed });
        break;
      }

      case "notify": {
        await executeNotify(instanceId, node, request);
        await logStep(instanceId, node.id, "notify", "COMPLETED");
        break;
      }

      case "assign": {
        await executeAssign(instanceId, node, request.id);
        await logStep(instanceId, node.id, "assign", "COMPLETED");
        break;
      }

      case "approval": {
        await executeApproval(instanceId, node, request);
        // Approval pauses — do NOT follow edges
        await prisma.workflowInstance.update({ where: { id: instanceId }, data: { currentNodeId: node.id } });
        return;
      }

      default: {
        await logStep(instanceId, node.id, node.type, "SKIPPED");
      }
    }

    // Follow outgoing edges — if no next on a non-terminal node, mark FAILED (stuck instance)
    const next = nextNode(node.id, nextHandleId, edges, nodes);
    if (next) {
      await prisma.workflowInstance.update({ where: { id: instanceId }, data: { currentNodeId: next.id } });
      await executeNode(instanceId, next, nodes, edges, request, depth + 1);
    } else if (node.type !== "end" && node.type !== "approval") {
      logger.error({ instanceId, nodeId: node.id, nodeType: node.type }, "Workflow dead-end: no outgoing edge on non-terminal node");
      await logStep(instanceId, node.id, node.type, "FAILED", undefined, "No outgoing edge");
      await prisma.workflowInstance.update({ where: { id: instanceId }, data: { status: "FAILED" } });
    }
  } catch (err) {
    logger.error({ instanceId, nodeId: node.id, err }, "Workflow node execution failed");
    try {
      await logStep(instanceId, node.id, node.type, "FAILED", undefined, String(err));
    } catch (logErr) {
      logger.warn({ instanceId, logErr }, "logStep failed in catch — proceeding to mark instance FAILED");
    }
    await prisma.workflowInstance.update({ where: { id: instanceId }, data: { status: "FAILED" } });
  }
}

// ─── Node handlers ────────────────────────────────────────────────────────────

function evaluateCondition(data: NodeData, request: WorkflowRequestContext | null): boolean {
  if (!request || !data.field) return false;
  const fields: Record<string, string | null> = {
    priority: request.priority,
    status: request.status,
    category: request.category,
    departmentId: request.departmentId,
    catalogItemId: request.catalogItemId,
  };
  const actual = String(fields[data.field] ?? "");
  switch (data.operator) {
    case "eq":  return actual === data.value;
    case "neq": return actual !== data.value;
    case "in":  return (data.value ?? "").split(",").map(v => v.trim()).includes(actual);
    default:    return false;
  }
}

async function executeNotify(instanceId: string, node: FlowNode, request: WorkflowRequestContext) {
  const d = node.data;
  const requestId = request.id;

  let targetUserIds: string[] = [];

  if (d.recipientType === "user" && d.recipientId) {
    targetUserIds = [d.recipientId];
  } else if (d.recipientType === "role" && d.recipientRole) {
    const users = await prisma.user.findMany({ where: { role: d.recipientRole as string }, select: { id: true }, take: WORKFLOW_ROLE_RECIPIENT_LIMIT });
    targetUserIds = users.map(u => u.id);
  } else if (d.recipientType === "dynamic") {
    const recipient = await resolveSupervisorUserForRequester(
      request.requesterId,
      normalizeDynamicSupervisorTarget(d.dynamicPath),
    );
    if (recipient) targetUserIds = [recipient.id];
  }

  const channels = d.channels ?? ["email"];
  for (const uid of targetUserIds) {
    if (channels.includes("email")) {
      const idempotencyKey = `email:workflow:${instanceId}:${node.id}:${uid}`;
      const jobId = `email-workflow-${workflowJobPart(instanceId)}-${workflowJobPart(node.id)}-${workflowJobPart(uid)}`;
      await emailQueue.add("notify_workflow", {
        userId: uid, requestId,
        message: d.messageTemplate ?? `Workflow thông báo cho yêu cầu ${requestId}`,
        idempotencyKey,
      }, { jobId });
    }
    if (channels.includes("teams")) {
      const idempotencyKey = `teams:workflow:${instanceId}:${node.id}:${uid}`;
      const jobId = `teams-workflow-${workflowJobPart(instanceId)}-${workflowJobPart(node.id)}-${workflowJobPart(uid)}`;
      await teamsQueue.add("notify_workflow", {
        userId: uid, requestId,
        message: d.messageTemplate ?? `Workflow thông báo cho yêu cầu ${requestId}`,
        idempotencyKey,
      }, { jobId });
    }
  }
}

async function executeAssign(instanceId: string, node: FlowNode, requestId: string) {
  const d = node.data;
  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Request" WHERE id = ${requestId} FOR UPDATE`;
    const request = await tx.request.findUnique({ where: { id: requestId }, select: { departmentId: true, requesterId: true } });
    if (!request) throw new AppError("Request not found", 404);

    let assignee: { id: string; role: string; departmentId: string | null } | null = null;
    if (d.assigneeType === "user" && d.assigneeId) {
      const rows = await tx.$queryRaw<Array<{ id: string; role: string; departmentId: string | null }>>(Prisma.sql`
        SELECT id, role, "departmentId" FROM "User" WHERE id = ${d.assigneeId} FOR UPDATE
      `);
      assignee = rows[0] ?? null;
    } else if (d.assigneeType === "role" && d.assigneeRole) {
      assignee = await tx.user.findFirst({
        where: d.assigneeRole === "ADMIN"
          ? { role: "ADMIN" }
          : { role: d.assigneeRole as string, departmentId: request.departmentId },
        select: { id: true, role: true, departmentId: true },
      });
    } else if (d.assigneeType === "dynamic") {
      const dynamicAssignee = await resolveSupervisorUserForRequester(
        request.requesterId,
        normalizeDynamicSupervisorTarget(d.dynamicPath),
        tx,
      );
      if (dynamicAssignee) {
        const rows = await tx.$queryRaw<Array<{ id: string; role: string; departmentId: string | null }>>(Prisma.sql`
          SELECT id, role, "departmentId" FROM "User" WHERE id = ${dynamicAssignee.id} FOR UPDATE
        `);
        assignee = rows[0] ?? null;
      }
    }

    if (!canAssignRequestToUser(request.departmentId, assignee)) throw new AppError("Workflow assignee không thuộc phòng ban của request", 409);
    await tx.request.update({ where: { id: requestId }, data: { assigneeId: assignee!.id } });
  });
}

async function executeApproval(instanceId: string, node: FlowNode, request: WorkflowRequestContext) {
  const d = node.data;
  const requestId = request.id;
  let approverId: string | null = null;

  if (d.approverType === "user" && d.approverId) {
    approverId = d.approverId;
  } else if (d.approverType === "role" && d.approverRole) {
    const user = await prisma.user.findFirst({ where: { role: d.approverRole as string } });
    approverId = user?.id ?? null;
  } else if (d.approverType === "dynamic") {
    const approver = await resolveSupervisorUserForRequester(
      request.requesterId,
      normalizeDynamicSupervisorTarget(d.dynamicPath),
    );
    approverId = approver?.id ?? null;
  }

  if (!approverId) {
    // Let executeNode's catch block handle logStep + FAILED update — avoids double-log
    throw new AppError("Approval node: no approver resolved", 500);
  }

  try {
    await prisma.workflowApproval.create({
      data: { instanceId, nodeId: node.id, approverId, status: "PENDING" },
    });
  } catch (err) {
    if (!(err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002")) throw err;
    logger.info({ instanceId, nodeId: node.id, approverId }, "Workflow approval already pending; treating duplicate create as idempotent");
  }

  const idempotencyKey = `email:workflow-approval:${instanceId}:${node.id}:${approverId}`;
  const jobId = `email-workflow-approval-${workflowJobPart(instanceId)}-${workflowJobPart(node.id)}-${workflowJobPart(approverId)}`;
  await emailQueue.add("workflow_approval_request", { approverId, instanceId, nodeId: node.id, requestId, idempotencyKey }, { jobId });
  await logStep(instanceId, node.id, "approval", "COMPLETED", { approverId, status: "PENDING" });
}

// ─── Resume (after approval decision) ────────────────────────────────────────

export async function resumeWorkflow(
  instanceId: string,
  nodeId:     string,
  decision:   "APPROVED" | "REJECTED",
  actorId:    string,
  comment?:   string,
  isAdmin?:   boolean,
) {
  const claimed = await prisma.$transaction(async (tx) => {
    const instance = await tx.workflowInstance.findUnique({
      where: { id: instanceId },
      // ADMIN can decide on any pending approval for this node; non-admin must own it
      include: { definition: true, approvals: {
        where: isAdmin
          ? { nodeId, status: "PENDING" }
          : { nodeId, approverId: actorId, status: "PENDING" },
      } },
    });
    if (!instance) throw new AppError("Instance not found", 404);
    if (instance.status !== "RUNNING") throw new AppError("Instance is not running", 400);
    if (instance.currentNodeId !== nodeId) throw new AppError("Node không phải node hiện tại của instance", 409);

    const approval = instance.approvals[0];
    if (!approval) throw new AppError("No pending approval for this actor on this node", 403);

    const def = instance.definition;
    const nodes = Array.isArray(def.nodes) ? (def.nodes as unknown as FlowNode[]) : [];
    const edges = Array.isArray(def.edges) ? (def.edges as unknown as FlowEdge[]) : [];
    if (!nodes.length) throw new AppError("Workflow definition không hợp lệ (nodes rỗng)", 500);
    if (!nodes.find(n => n.id === nodeId)) throw new AppError("Node not found in definition", 500);

    const handleId = decision === "APPROVED" ? "approve" : "reject";
    const next = nextNode(nodeId, handleId, edges, nodes);
    const advanced = await tx.workflowInstance.updateMany({
      where: { id: instanceId, status: "RUNNING", currentNodeId: nodeId },
      data:  next ? { currentNodeId: next.id } : { status: "COMPLETED" },
    });
    if (advanced.count === 0) throw new AppError("Workflow đã được xử lý trước đó", 409);

    const updated = await tx.workflowApproval.updateMany({
      where: { id: approval.id, status: "PENDING" },
      data:  { status: decision, comment: comment ?? null, decidedAt: new Date() },
    });
    if (updated.count === 0) throw new AppError("Approval đã được xử lý trước đó", 409);

    return { requestId: instance.requestId, nodes, edges, next };
  });

  if (claimed.next) {
    const request = await loadWorkflowRequestContext(claimed.requestId);
    if (!request) throw new AppError("Request not found", 404);
    await executeNode(instanceId, claimed.next, claimed.nodes, claimed.edges, request, 0);
  }
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function nextNode(
  sourceId:     string,
  handleId:     string | null,
  edges:        FlowEdge[],
  nodes:        FlowNode[],
): FlowNode | null {
  const edge = edges.find(e => {
    if (e.source !== sourceId) return false;
    if (handleId) return (e.sourceHandle === handleId) || (e.label === handleId);
    return true;
  });
  if (!edge) return null;
  return nodes.find(n => n.id === edge.target) ?? null;
}

async function logStep(
  instanceId: string,
  nodeId:     string,
  nodeType:   string,
  status:     "COMPLETED" | "FAILED" | "SKIPPED",
  output?:    unknown,
  error?:     string,
) {
  await prisma.workflowStepLog.create({
    data: { instanceId, nodeId, nodeType, status, output: output !== undefined ? (output as Prisma.InputJsonValue) : Prisma.JsonNull, error },
  });
}
