import { Router } from "express";
import { requireAuth, requireRole, AuthRequest } from "../middleware/auth";
import { handleError } from "../lib/handle-error";
import { clearRequestIdempotency, prepareRequestIdempotency, sendIdempotentJson, type RequestIdempotency } from "../lib/request-idempotency";
import { createRequestSchema } from "../schemas";
import * as service from "../services/requests.service";
import { isAdminRole } from "../lib/roles";

const router = Router();
router.use(requireAuth);

// GET /api/requests
router.get("/", async (req: AuthRequest, res) => {
  try {
    const { status, category, priority, assignedToMe, unassigned, slaBreached, departmentId, search, page, limit } = req.query;
    const role = req.user!.role;

    // ADMIN/IT: allow query-param departmentId for cross-dept filtering.
    // DEPT_ADMIN: always enforce session departmentId (scope cannot be overridden by URL param).
    // AGENT: always use session departmentId (their dept family scope).
    const resolvedDepartmentId =
      isAdminRole(role)
        ? (departmentId as string)
        : req.user!.departmentId;

    const result = await service.listRequests({
      userId: req.user!.id,
      email: req.user!.email,
      role,
      status: status as string,
      category: category as string,
      priority: priority as string,
      assignedToMe: assignedToMe as string,
      unassigned: unassigned as string,
      slaBreached: slaBreached as string,
      departmentId: resolvedDepartmentId,
      search: search as string,
      page: page as string | undefined,
      limit: limit as string | undefined,
    });
    res.json(result);
  } catch (err) {
    handleError(err, res);
  }
});

// POST /api/requests
router.post("/", async (req: AuthRequest, res) => {
  let idempotency: RequestIdempotency = null;
  try {
    const parsed = createRequestSchema.safeParse(req.body);
    if (!parsed.success) return void res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid input" });
    req.body = parsed.data;
    const prepared = await prepareRequestIdempotency(req, res, "auth-create-request", { kind: "user", value: req.user!.id });
    if (prepared === "handled") return;
    idempotency = prepared;
    const request = await service.createRequest(req.user!.id, req.body);
    await sendIdempotentJson(res, idempotency, 201, request);
  } catch (err) {
    await clearRequestIdempotency(idempotency);
    handleError(err, res);
  }
});

// GET /api/requests/:id
router.get("/:id", async (req: AuthRequest, res) => {
  try {
    const request = req.query.graph === "true"
      ? await service.getRequestWithGraph(req.params.id, req.user!.id, req.user!.role, req.user!.departmentId, req.user!.email)
      : await service.getRequest(req.params.id, req.user!.id, req.user!.role, req.user!.departmentId, req.user!.email);
    res.json(request);
  } catch (err) {
    handleError(err, res);
  }
});

// PATCH /api/requests/:id
router.patch("/:id", requireRole("AGENT", "IT", "ADMIN"), async (req: AuthRequest, res) => {
  try {
    const request = await service.patchRequest(req.params.id, req.body, req.user!.role, req.user!.id);
    res.json(request);
  } catch (err) {
    handleError(err, res);
  }
});

// POST /api/requests/:id/claim
router.post("/:id/claim", requireRole("AGENT", "IT", "ADMIN"), async (req: AuthRequest, res) => {
  try {
    const request = await service.claimRequest(req.params.id, req.user!.id, req.user!.role, req.user!.departmentId);
    res.json(request);
  } catch (err) {
    handleError(err, res);
  }
});

// GET /api/requests/:id/assignable-users
router.get("/:id/assignable-users", requireRole("AGENT", "IT", "ADMIN", "DEPT_ADMIN"), async (req: AuthRequest, res) => {
  try {
    const forStep = req.query.forStep === "true";
    const users = await service.listAssignableUsersForRequest(req.params.id, req.user!.id, req.user!.role, req.user!.departmentId, forStep);
    res.json({ data: users });
  } catch (err) {
    handleError(err, res);
  }
});

// POST /api/requests/:id/assign
router.post("/:id/assign", requireRole("AGENT", "IT", "ADMIN", "DEPT_ADMIN"), async (req: AuthRequest, res) => {
  try {
    const assigneeId = typeof req.body?.assigneeId === "string" ? req.body.assigneeId : "";
    const note = typeof req.body?.note === "string" ? req.body.note.trim().slice(0, 500) : undefined;
    const request = await service.assignRequest(req.params.id, assigneeId, req.user!.id, req.user!.role, req.user!.departmentId, note);
    res.json(request);
  } catch (err) {
    handleError(err, res);
  }
});

// POST /api/requests/:id/request-approval
router.post("/:id/request-approval", async (req: AuthRequest, res) => {
  try {
    const approverId = typeof req.body?.approverId === "string" ? req.body.approverId.trim() : undefined;
    const request = await service.requestApproval(req.params.id, req.user!.id, req.user!.role, req.user!.departmentId, approverId);
    res.json(request);
  } catch (err) {
    handleError(err, res);
  }
});

// POST /api/requests/:id/complete
router.post("/:id/complete", requireRole("AGENT", "IT", "ADMIN", "DEPT_ADMIN"), async (req: AuthRequest, res) => {
  try {
    const request = await service.completeRequest(req.params.id, req.user!.id, req.body.notes, req.user!.role);
    res.json(request);
  } catch (err) {
    handleError(err, res);
  }
});

// POST /api/requests/:id/close — RESOLVED → CLOSED
router.post("/:id/close", requireRole("AGENT", "IT", "ADMIN"), async (req: AuthRequest, res) => {
  try {
    const request = await service.closeRequest(req.params.id, req.user!.id, req.user!.role);
    res.json(request);
  } catch (err) {
    handleError(err, res);
  }
});

// POST /api/requests/:id/accept — requester confirms RESOLVED → CLOSED
router.post("/:id/accept", async (req: AuthRequest, res) => {
  try {
    const request = await service.acceptRequest(req.params.id, req.user!.id);
    res.json(request);
  } catch (err) {
    handleError(err, res);
  }
});

// POST /api/requests/:id/cancel
router.post("/:id/cancel", async (req: AuthRequest, res) => {
  try {
    const request = await service.cancelRequest(req.params.id, req.user!.id, req.user!.role);
    res.json(request);
  } catch (err) {
    handleError(err, res);
  }
});

// POST /api/requests/:id/hold — IN_PROGRESS → ON_HOLD (SLA max 1 ngày)
router.post("/:id/hold", requireRole("AGENT", "IT", "ADMIN"), async (req: AuthRequest, res) => {
  try {
    const request = await service.holdRequest(req.params.id, req.user!.id, req.user!.role);
    res.json(request);
  } catch (err) {
    handleError(err, res);
  }
});

// POST /api/requests/:id/resume — ON_HOLD → IN_PROGRESS
router.post("/:id/resume", requireRole("AGENT", "IT", "ADMIN"), async (req: AuthRequest, res) => {
  try {
    const request = await service.resumeRequest(req.params.id, req.user!.id, req.user!.role);
    res.json(request);
  } catch (err) {
    handleError(err, res);
  }
});

// GET /api/requests/:id/steps
router.get("/:id/steps", async (req: AuthRequest, res) => {
  try {
    const steps = await service.getRequestSteps(req.params.id, req.user!.id, req.user!.role);
    res.json({ data: steps });
  } catch (err) {
    handleError(err, res);
  }
});

// POST /api/requests/:id/steps
router.post("/:id/steps", requireRole("AGENT", "IT", "ADMIN", "DEPT_ADMIN"), async (req: AuthRequest, res) => {
  try {
    const step = await service.addRequestStep(req.params.id, req.body, req.user!.id, req.user!.role);
    res.status(201).json(step);
  } catch (err) {
    handleError(err, res);
  }
});

// POST /api/requests/:id/steps/:stepId/advance
router.post("/:id/steps/:stepId/advance", async (req: AuthRequest, res) => {
  try {
    const result = await service.advanceStep(req.params.id, req.params.stepId, req.body, req.user!.id, req.user!.role);
    res.json(result);
  } catch (err) {
    handleError(err, res);
  }
});

// POST /api/requests/:id/steps/:stepId/claim — PENDING → ACTIVE
router.post("/:id/steps/:stepId/claim", async (req: AuthRequest, res) => {
  try {
    const result = await service.claimStep(req.params.id, req.params.stepId, req.user!.id, req.user!.role);
    res.json(result);
  } catch (err) {
    handleError(err, res);
  }
});

// PATCH /api/requests/:id/steps/:stepId — edit title/assignee/note (step assignee or privileged role)
router.patch("/:id/steps/:stepId", async (req: AuthRequest, res) => {
  try {
    const result = await service.editStep(req.params.id, req.params.stepId, req.body, req.user!.id, req.user!.role);
    res.json(result);
  } catch (err) {
    handleError(err, res);
  }
});

// DELETE /api/requests/:id/steps/:stepId — PENDING only
router.delete("/:id/steps/:stepId", requireRole("AGENT", "IT", "ADMIN", "DEPT_ADMIN"), async (req: AuthRequest, res) => {
  try {
    const result = await service.deleteStep(req.params.id, req.params.stepId, req.user!.id, req.user!.role);
    res.json(result);
  } catch (err) {
    handleError(err, res);
  }
});

export { router as requestsRouter };
