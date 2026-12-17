import { Router } from "express";
import { requireAuth, requireRole, AuthRequest } from "../middleware/auth";
import { handleError } from "../lib/handle-error";
import * as service from "../services/journeys.service";
import { createJourneySchema, paginationSchema } from "../schemas";
import { AppError } from "../lib/app-error";
import { z } from "zod";

const journeyQuerySchema = paginationSchema.extend({
  status: z.string().max(50).optional(),
});

const router = Router();
router.use(requireAuth);

// GET /api/journeys
router.get("/", requireRole("AGENT", "IT", "ADMIN"), async (req, res) => {
  try {
    const parsed = journeyQuerySchema.safeParse(req.query);
    if (!parsed.success) throw new AppError(parsed.error.issues[0]?.message ?? "Invalid query", 400);
    res.json(await service.listJourneys(parsed.data, req.user!));
  } catch (err) {
    handleError(err, res);
  }
});

// GET /api/journeys/:id
router.get("/:id", requireRole("AGENT", "IT", "ADMIN"), async (req, res) => {
  try {
    res.json(await service.getJourney(req.params.id, req.user!));
  } catch (err) {
    handleError(err, res);
  }
});

// POST /api/journeys — ADMIN only
router.post("/", requireRole("ADMIN"), async (req: AuthRequest, res) => {
  try {
    const parsed = createJourneySchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(parsed.error.issues[0]?.message ?? "Invalid", 400);
    const journey = await service.createJourney(req.user!.id, parsed.data as any);
    res.status(201).json(journey);
  } catch (err) {
    handleError(err, res);
  }
});

// POST /api/journeys/steps/:stepId/complete
router.post("/steps/:stepId/complete", requireRole("AGENT", "IT", "ADMIN"), async (req: AuthRequest, res) => {
  try {
    const result = await service.completeStep(req.params.stepId, req.user!.id, req.user!.role);
    res.json(result);
  } catch (err) {
    handleError(err, res);
  }
});

export { router as journeysRouter };
