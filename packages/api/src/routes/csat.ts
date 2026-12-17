import { Router } from "express";
import { requireAuth, requireRole } from "../middleware/auth";
import { handleError } from "../lib/handle-error";
import * as service from "../services/csat.service";
import { csatSubmitSchema, reportQuerySchema } from "../schemas";
import { AppError } from "../lib/app-error";

const router = Router();

// POST /api/public/csat — no auth, validates signed JWT token
router.post("/submit", async (req, res) => {
  try {
    if (!req.is("application/json")) throw new AppError("Content-Type phải là application/json", 415);
    const parsed = csatSubmitSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(parsed.error.issues[0]?.message ?? "Invalid", 400);
    const result = await service.submitCsat(parsed.data.token, parsed.data.score, parsed.data.comment);
    res.json({ ok: true, score: result.score });
  } catch (err) {
    handleError(err, res);
  }
});

// GET /api/admin/csat/summary — ADMIN only
router.get("/summary", requireAuth, requireRole("ADMIN"), async (req, res) => {
  try {
    const parsed = reportQuerySchema.safeParse(req.query);
    if (!parsed.success) throw new AppError("Invalid query", 400);
    const summary = await service.getCsatSummary({
      from:         parsed.data.from ? new Date(parsed.data.from) : undefined,
      to:           parsed.data.to   ? new Date(parsed.data.to)   : undefined,
      departmentId: parsed.data.departmentId,
    });
    res.json(summary);
  } catch (err) {
    handleError(err, res);
  }
});

export { router as csatRouter };
