import { Router } from "express";
import { requireAuth, AuthRequest } from "../middleware/auth";
import { handleError } from "../lib/handle-error";
import * as service from "../services/approvals.service";
import { approvalDecisionSchema } from "../schemas";
import { AppError } from "../lib/app-error";
import { clearRequestIdempotency, prepareRequestIdempotency, sendIdempotentJson, type RequestIdempotency } from "../lib/request-idempotency";

const router = Router();
router.use(requireAuth);

// GET /api/approvals/history — approver views their processed approvals
router.get("/history", async (req: AuthRequest, res) => {
  try {
    const result = await service.getApprovalHistory(req.user!.id);
    res.json(result);
  } catch (err) {
    handleError(err, res);
  }
});

// GET /api/approvals/pending — approver views their queue
router.get("/pending", async (req: AuthRequest, res) => {
  try {
    const result = await service.getPendingApprovals(req.user!.id);
    res.json(result);
  } catch (err) {
    handleError(err, res);
  }
});

// POST /api/approvals/:id/approve — service re-checks approver identity.
router.post("/:id/approve", async (req: AuthRequest, res) => {
  let idempotency: RequestIdempotency = null;
  try {
    const parsed = approvalDecisionSchema.safeParse(req.body ?? {});
    if (!parsed.success) throw new AppError(parsed.error.issues[0]?.message ?? "Invalid", 400);
    const body = { comment: parsed.data.comment?.normalize("NFC").trim() || undefined };
    const prepared = await prepareRequestIdempotency(req, res, `approval:${req.params.id}:approve`, { kind: "user", value: req.user!.id }, body);
    if (prepared === "handled") return;
    idempotency = prepared;
    await service.approveRequest(req.params.id, req.user!.id, body.comment);
    await sendIdempotentJson(res, idempotency, 200, { ok: true });
  } catch (err) {
    try { await clearRequestIdempotency(idempotency); } catch { /* preserve original error */ }
    handleError(err, res);
  }
});

// POST /api/approvals/:id/reject — service re-checks approver identity.
router.post("/:id/reject", async (req: AuthRequest, res) => {
  let idempotency: RequestIdempotency = null;
  try {
    const parsed = approvalDecisionSchema.safeParse(req.body ?? {});
    if (!parsed.success) throw new AppError(parsed.error.issues[0]?.message ?? "Invalid", 400);
    const body = { comment: parsed.data.comment?.normalize("NFC").trim() || undefined };
    const prepared = await prepareRequestIdempotency(req, res, `approval:${req.params.id}:reject`, { kind: "user", value: req.user!.id }, body);
    if (prepared === "handled") return;
    idempotency = prepared;
    await service.rejectRequest(req.params.id, req.user!.id, body.comment);
    await sendIdempotentJson(res, idempotency, 200, { ok: true });
  } catch (err) {
    try { await clearRequestIdempotency(idempotency); } catch { /* preserve original error */ }
    handleError(err, res);
  }
});

export { router as approvalsRouter };
