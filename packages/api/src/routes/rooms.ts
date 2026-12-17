import { Router } from "express";
import { requireAuth, AuthRequest } from "../middleware/auth";
import { handleError } from "../lib/handle-error";
import { AppError } from "../lib/app-error";
import { roomQuerySchema } from "../schemas";
import * as service from "../services/rooms.service";

const router = Router();
router.use(requireAuth);

// GET /api/rooms — list active meeting rooms (with optional filters)
router.get("/", async (req: AuthRequest, res) => {
  try {
    const parsed = roomQuerySchema.safeParse(req.query);
    if (!parsed.success) throw new AppError(parsed.error.issues[0]?.message ?? "Tham số không hợp lệ", 400);
    const amenities = parsed.data.amenities
      ? parsed.data.amenities.split(",").map((s) => s.trim()).filter(Boolean)
      : undefined;
    const rooms = await service.listRooms({
      minCapacity: parsed.data.minCapacity,
      roomType: parsed.data.roomType,
      status: parsed.data.status,
      amenities,
    });
    res.json({ data: rooms });
  } catch (err) {
    handleError(err, res, req);
  }
});

export { router as roomsRouter };
