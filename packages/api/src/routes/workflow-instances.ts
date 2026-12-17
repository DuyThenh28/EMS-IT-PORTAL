import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { requireRole } from "../middleware/auth";
import { isAdminRole } from "../lib/roles";

export const workflowInstancesRouter = Router();

// ─── Scope helper ─────────────────────────────────────────────────────────────
// Returns true when the actor is allowed to read/act on an instance whose
// parent request lives in `requestDeptId`, was created by `requesterId`, and
// is assigned to `assigneeId`.
function canAccessInstance(
  actorRole:     string,
  actorId:       string,
  actorDeptId:   string | null | undefined,
  requestDeptId: string | null | undefined,
  requesterId:   string,
  assigneeId:    string | null | undefined,
): boolean {
  if (isAdminRole(actorRole)) return true;
  if (actorRole === "DEPT_ADMIN") return !!actorDeptId && actorDeptId === requestDeptId;
  // AGENT/IT: same dept OR explicitly assigned to this request
  if (actorRole === "AGENT" || actorRole === "IT") {
    return (!!actorDeptId && actorDeptId === requestDeptId) || assigneeId === actorId;
  }
  return false;
}

// GET /api/workflow-instances?requestId=:id
workflowInstancesRouter.get("/", requireRole("AGENT", "IT", "DEPT_ADMIN", "ADMIN"), async (req, res) => {
  // Reject array values (e.g. ?requestId=a&requestId=b → Express gives string[])
  if (Array.isArray(req.query.requestId)) {
    return void res.status(400).json({ error: "requestId phải là một giá trị duy nhất" });
  }
  const requestId = req.query.requestId ? String(req.query.requestId) : undefined;
  if (!requestId) return void res.status(400).json({ error: "requestId là bắt buộc" });

  const request = await prisma.request.findUnique({
    where: { id: requestId },
    select: { departmentId: true, requesterId: true, assigneeId: true },
  });
  if (!request) return void res.status(404).json({ error: "Request không tồn tại" });

  const actor = req.user!;
  if (!canAccessInstance(actor.role, actor.id, actor.departmentId, request.departmentId, request.requesterId, request.assigneeId)) {
    return void res.status(403).json({ error: "Không có quyền xem workflow của request này" });
  }

  const instances = await prisma.workflowInstance.findMany({
    where: { requestId },
    include: {
      definition: { select: { id: true, name: true, trigger: true } },
      logs:       { orderBy: { executedAt: "asc" } },
      approvals:  { include: { approver: { select: { id: true, name: true, email: true } } } },
    },
    orderBy: { createdAt: "desc" },
  });
  res.json(instances);
});

// GET /api/workflow-instances/:id
workflowInstancesRouter.get("/:id", requireRole("AGENT", "IT", "DEPT_ADMIN", "ADMIN"), async (req, res) => {
  const instance = await prisma.workflowInstance.findUnique({
    where: { id: req.params.id },
    include: {
      definition: { select: { id: true, name: true, trigger: true, departmentId: true } },
      logs:       { orderBy: { executedAt: "asc" } },
      approvals:  { include: { approver: { select: { id: true, name: true, email: true } } } },
    },
  });
  if (!instance) return void res.status(404).json({ error: "Not found" });

  const request = await prisma.request.findUnique({
    where: { id: instance.requestId },
    select: { departmentId: true, requesterId: true, assigneeId: true },
  });
  const actor = req.user!;
  if (!request || !canAccessInstance(actor.role, actor.id, actor.departmentId, request.departmentId, request.requesterId, request.assigneeId)) {
    return void res.status(403).json({ error: "Không có quyền xem workflow instance này" });
  }

  res.json(instance);
});

const resumeSchema = z.object({
  nodeId:   z.string(),
  decision: z.enum(["APPROVED", "REJECTED"]),
  comment:  z.string().max(1000).optional(),
});

// POST /api/workflow-instances/:id/resume
workflowInstancesRouter.post("/:id/resume", requireRole("AGENT", "IT", "DEPT_ADMIN", "ADMIN"), async (req, res) => {
  const parsed = resumeSchema.safeParse(req.body);
  if (!parsed.success) return void res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid input" });

  const { nodeId, decision, comment } = parsed.data;
  const actorId   = req.user!.id;
  const actorRole = req.user!.role;
  const actor     = req.user!;

  const instance = await prisma.workflowInstance.findUnique({
    where: { id: req.params.id },
    select: { id: true, status: true, requestId: true },
  });
  if (!instance) return void res.status(404).json({ error: "Not found" });
  if (instance.status !== "RUNNING") return void res.status(409).json({ error: "Instance không ở trạng thái RUNNING" });

  const request = await prisma.request.findUnique({
    where: { id: instance.requestId },
    select: { departmentId: true, requesterId: true, assigneeId: true },
  });
  if (!request || !canAccessInstance(actor.role, actor.id, actor.departmentId, request.departmentId, request.requesterId, request.assigneeId)) {
    return void res.status(403).json({ error: "Không có quyền thao tác trên workflow instance này" });
  }

  const approval = await prisma.workflowApproval.findFirst({
    where: { instanceId: instance.id, nodeId, status: "PENDING" },
  });
  if (!approval) return void res.status(404).json({ error: "Không tìm thấy approval đang chờ cho node này" });

  // Only the designated approver or ADMIN/IT can decide
  if (approval.approverId !== actorId && !isAdminRole(actorRole)) {
    return void res.status(403).json({ error: "Chỉ người được chỉ định mới có thể phê duyệt" });
  }

  // Enqueue resume job — jobId deduplicates concurrent requests for the same approval.
  // isAdmin lets the worker query approval without approverId filter.
  const { workflowQueue } = await import("../lib/queue");
  const isAdmin = isAdminRole(actorRole);
  await workflowQueue.add(
    "resume",
    { instanceId: instance.id, nodeId, decision, actorId, comment, isAdmin },
    { jobId: `resume-${approval.id}` },
  );

  res.json({ ok: true });
});
