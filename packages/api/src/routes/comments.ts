import { Router } from "express";
import { requireAuth, AuthRequest } from "../middleware/auth";
import { handleError } from "../lib/handle-error";
import * as service from "../services/comments.service";
import { createCommentSchema, updateCommentSchema } from "../schemas";
import { AppError } from "../lib/app-error";

const router = Router({ mergeParams: true }); // mergeParams for /:requestId/comments
router.use(requireAuth);

// GET /api/requests/:requestId/comments
router.get("/", async (req: AuthRequest, res) => {
  try {
    const comments = await service.listComments(req.params.requestId, req.user!.id, req.user!.role, req.user!.departmentId, req.user!.email);
    res.json(comments);
  } catch (err) {
    handleError(err, res);
  }
});

// POST /api/requests/:requestId/comments
router.post("/", async (req: AuthRequest, res) => {
  try {
    const parsed = createCommentSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(parsed.error.issues[0]?.message ?? "Invalid", 400);
    const comment = await service.createComment(
      req.params.requestId,
      req.user!.id,
      req.user!.role,
      req.user!.departmentId,
      parsed.data.body,
      parsed.data.isInternal ?? false,
      req.user!.email,
    );
    res.status(201).json(comment);
  } catch (err) {
    handleError(err, res);
  }
});

export { router as commentsRouter };

// Standalone comment update/delete (mounted separately)
export function makeCommentActionsRouter() {
  const r = Router();
  r.use(requireAuth);

  r.patch("/:id", async (req: AuthRequest, res) => {
    try {
      const parsed = updateCommentSchema.safeParse(req.body);
      if (!parsed.success) throw new AppError(parsed.error.issues[0]?.message ?? "Invalid", 400);
      const comment = await service.updateComment(req.params.id, req.user!.id, parsed.data.body);
      res.json(comment);
    } catch (err) {
      handleError(err, res);
    }
  });

  r.delete("/:id", async (req: AuthRequest, res) => {
    try {
      await service.deleteComment(req.params.id, req.user!.id, req.user!.role, req.user!.departmentId);
      res.json({ ok: true });
    } catch (err) {
      handleError(err, res);
    }
  });

  return r;
}
