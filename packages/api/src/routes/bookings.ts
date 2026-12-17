import { Router } from "express";
import { z } from "zod";
import { requireAuth, extractBearerToken, AuthRequest } from "../middleware/auth";
import { handleError } from "../lib/handle-error";
import { AppError } from "../lib/app-error";
import { bookingQuerySchema, createBookingSchema, updateBookingStatusSchema, graphBookingSyncSchema, updateBookingDetailSchema, updateGraphBookingSyncSchema } from "../schemas";
import * as service from "../services/bookings.service";

const router = Router();
router.use(requireAuth);

const idParamSchema = z.object({ id: z.string().cuid() });
const checkInBodySchema = z
  .object({
    roomId: z.string().min(1).optional(),
    bookingId: z.string().min(1).optional(),
  })
  .refine((data) => Boolean(data.roomId || data.bookingId), {
    message: "Cần cung cấp bookingId hoặc roomId",
  });

// GET /api/bookings?from=&to=&roomId= — bookings overlapping a time window
router.get("/", async (req: AuthRequest, res) => {
  try {
    const parsed = bookingQuerySchema.safeParse(req.query);
    if (!parsed.success) throw new AppError(parsed.error.issues[0]?.message ?? "Tham số không hợp lệ", 400);
    const bookings = await service.listBookings({
      from: new Date(parsed.data.from),
      to: new Date(parsed.data.to),
      roomId: parsed.data.roomId,
    });
    res.json({ data: bookings });
  } catch (err) {
    handleError(err, res, req);
  }
});

// GET /api/bookings/search — bookings with pagination and filters
router.get("/search", async (req: AuthRequest, res) => {
  try {
    const { status, search, page, limit } = req.query;
    const result = await service.searchBookings({
      userId: req.user!.id,
      role: req.user!.role,
      userEmail: req.user!.email,
      status: status as string,
      search: search as string,
      page: page as string | undefined,
      limit: limit as string | undefined,
    });
    res.json(result);
  } catch (err) {
    handleError(err, res, req);
  }
});

// POST /api/bookings/check-in — QR check-in for meeting or at room door
// Body: { bookingId?: string, roomId?: string }
// Auth: session user (x-user-id / x-user-email injected by Next.js proxy)
router.post("/check-in", async (req: AuthRequest, res) => {
  try {
    const parsed = checkInBodySchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(parsed.error.issues[0]?.message ?? "Dữ liệu check-in không hợp lệ", 400);
    const result = await service.checkIn({
      bookingId: parsed.data.bookingId,
      roomId:    parsed.data.roomId,
      userId:    req.user!.id,
      userEmail: req.user!.email,
      userRole:  req.user!.role,
    });
    res.json({ data: result });
  } catch (err) {
    handleError(err, res, req);
  }
});

// GET /api/bookings/:id — booking details with attendees
router.get("/:id", async (req: AuthRequest, res) => {
  try {
    const idParsed = idParamSchema.safeParse({ id: req.params.id });
    if (!idParsed.success) throw new AppError("ID không hợp lệ", 400);
    const booking = await service.getBooking(idParsed.data.id);
    res.json(booking);
  } catch (err) {
    handleError(err, res, req);
  }
});

// POST /api/bookings — create a booking (conflict-checked, status PENDING)
router.post("/", async (req: AuthRequest, res) => {
  console.log('PAYLOAD TỪ FRONTEND:', req.body.cc);
  try {
    const parsed = createBookingSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ", 400);
    if (new Date(parsed.data.startTime).getTime() < Date.now() - 60_000) {
      throw new AppError("Không thể chọn thời gian đặt phòng trong quá khứ!", 400);
    }
    const booking = await service.createBooking(req.user!.id, parsed.data);
    res.status(201).json(booking);
  } catch (err) {
    handleError(err, res, req);
  }
});

// POST /api/bookings/sync — create a Teams-enabled Microsoft Graph event (room
// mailbox as a "resource" attendee) and mirror it into our bookings table.
// Requires the caller's Azure AD access token as `Authorization: Bearer <token>`
// (forwarded by the Next.js server from the NextAuth session) — this is a
// passthrough credential for Graph, separate from the x-user-* app-auth headers
// that requireAuth already validated above.
router.post("/sync", async (req: AuthRequest, res) => {
  console.log('PAYLOAD TỪ FRONTEND:', req.body.cc);
  try {
    const parsed = graphBookingSyncSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ", 400);
    if (new Date(parsed.data.startTime).getTime() < Date.now() - 60_000) {
      throw new AppError("Không thể chọn thời gian đặt phòng trong quá khứ!", 400);
    }
    const accessToken = extractBearerToken(req) || "mock-token";
    // if (!accessToken) throw new AppError("Thiếu Azure AD access token (Authorization: Bearer) — vui lòng đăng nhập lại Microsoft", 401);
    const booking = await service.createSyncedBooking(req.user!.id, accessToken, parsed.data);
    res.status(201).json(booking);
  } catch (err) {
    handleError(err, res, req);
  }
});

// PATCH /api/bookings/:id/status — approve/reject (admin) or cancel (owner/admin)
router.patch("/:id/status", async (req: AuthRequest, res) => {
  try {
    const idParsed = idParamSchema.safeParse({ id: req.params.id });
    if (!idParsed.success) throw new AppError("ID không hợp lệ", 400);
    const parsed = updateBookingStatusSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ", 400);
    const booking = await service.setBookingStatus(idParsed.data.id, parsed.data.status, {
      id: req.user!.id,
      role: req.user!.role,
      email: req.user!.email,
    }, undefined, parsed.data.reason);
    res.json(booking);
  } catch (err) {
    handleError(err, res, req);
  }
});

// PATCH /api/bookings/:id — update a booking (conflict-checked)
router.patch("/:id", async (req: AuthRequest, res) => {
  try {
    const idParsed = idParamSchema.safeParse({ id: req.params.id });
    if (!idParsed.success) throw new AppError("ID không hợp lệ", 400);
    const parsed = updateBookingDetailSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ", 400);
    const booking = await service.updateBooking(idParsed.data.id, req.user!.id, parsed.data);
    res.json(booking);
  } catch (err) {
    handleError(err, res, req);
  }
});

// PATCH /api/bookings/:id/sync — update a Teams-enabled Microsoft Graph event and DB
router.patch("/:id/sync", async (req: AuthRequest, res) => {
  try {
    const idParsed = idParamSchema.safeParse({ id: req.params.id });
    if (!idParsed.success) throw new AppError("ID không hợp lệ", 400);
    const parsed = updateGraphBookingSyncSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ", 400);
    const accessToken = extractBearerToken(req) || "mock-token";
    // if (!accessToken) throw new AppError("Thiếu Azure AD access token (Authorization: Bearer) — vui lòng đăng nhập lại Microsoft", 401);
    const booking = await service.updateSyncedBooking(idParsed.data.id, req.user!.id, accessToken, parsed.data);
    res.json(booking);
  } catch (err) {
    handleError(err, res, req);
  }
});

export { router as bookingsRouter };
