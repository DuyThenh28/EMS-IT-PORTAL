import { Router } from "express";
import { z } from "zod";
import { AppError } from "../lib/app-error";
import { handleError } from "../lib/handle-error";
import { clearRequestIdempotency, prepareRequestIdempotency, sendIdempotentJson, type RequestIdempotency } from "../lib/request-idempotency";
import { publicByEmailRateLimit, publicByPhraseRateLimit, publicCreateRateLimit, publicTrackLinkRateLimit } from "../middleware/rate-limit";
import { canonicalEmail, isAllowedInternalEmail, publicRequestSchema } from "../schemas";
import * as service from "../services/requests.service";
import { listDepartmentsForPicker } from "../services/departments.service";
import { getBookingConfirmationInfo, confirmOrCancelBookingByToken } from "../services/bookings.service";

const emailSchema = z.string().email();
const trackTokenSchema = z.string().trim().min(20).max(1024).regex(/^[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+){2}$/, "Link tra cứu không hợp lệ");

const router = Router();

async function verifyRecaptcha(token: string | undefined, clientIp: string | undefined): Promise<boolean> {
  const secret = process.env.RECAPTCHA_SECRET_KEY;
  if (!secret) return true;
  if (!token) return false;
  try {
    const params = new URLSearchParams();
    params.set("secret", secret);
    params.set("response", token);
    if (clientIp) params.set("remoteip", clientIp);

    const res = await fetch("https://www.google.com/recaptcha/api/siteverify", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: params.toString(),
    });
    if (!res.ok) return false;
    const body = (await res.json()) as { success?: boolean };
    return body.success === true;
  } catch {
    return false;
  }
}

// POST /api/public/requests
router.post("/requests", publicCreateRateLimit, async (req, res) => {
  let idempotency: RequestIdempotency = null;
  try {
    const parsed = publicRequestSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(parsed.error.issues[0]?.message ?? "Invalid input", 400);
    req.body = parsed.data;

    const captchaOk = await verifyRecaptcha(parsed.data.recaptchaToken, req.ip);
    if (!captchaOk) throw new AppError("Xác thực Google reCAPTCHA thất bại, vui lòng thử lại", 400);

    const { attachments, uploadToken, website, recaptchaToken, ...fingerprintBody } = parsed.data;
    const attachmentFingerprint = (attachments ?? []).map((a) => a.url).sort();
    const prepared = await prepareRequestIdempotency(req, res, "public-create-request", { kind: "email", value: parsed.data.email }, {
      ...fingerprintBody,
      attachments: attachmentFingerprint,
    });
    if (prepared === "handled") return;
    idempotency = prepared;
    const request = await service.createPublicRequest(req.body);
    await sendIdempotentJson(res, idempotency, 201, request);
  } catch (err) {
    await clearRequestIdempotency(idempotency);
    handleError(err, res);
  }
});

// POST /api/public/requests/track-link
router.post("/requests/track-link", publicTrackLinkRateLimit, async (req, res) => {
  try {
    let email: string;
    try {
      email = canonicalEmail(String(req.body?.email ?? ""));
    } catch {
      throw new AppError("Email không hợp lệ", 400);
    }
    const parsed = emailSchema.safeParse(email);
    if (!parsed.success) throw new AppError("Email không hợp lệ", 400);
    if (!isAllowedInternalEmail(parsed.data)) {
      throw new AppError("Chỉ chấp nhận email nội bộ", 403);
    }
    await service.sendPublicTrackLink(parsed.data);
    res.json({ ok: true });
  } catch (err) {
    handleError(err, res);
  }
});

// GET /api/public/requests/by-phrase?phrase=...
router.get("/requests/by-phrase", publicByPhraseRateLimit, async (req, res) => {
  try {
    const phrase = String(req.query.phrase ?? "").trim();
    if (!phrase) throw new AppError("Mã tra cứu không hợp lệ", 400);
    const result = await service.listRequestsByPhrase(phrase);
    res.json(result);
  } catch (err) {
    handleError(err, res);
  }
});

// GET /api/public/requests/by-email?email=...
router.get("/requests/by-email", publicByEmailRateLimit, async (req, res) => {
  try {
    const raw = String(req.query.email ?? "").trim().toLowerCase();
    if (!raw) throw new AppError("Email không hợp lệ", 400);
    const parsed = emailSchema.safeParse(raw);
    if (!parsed.success) throw new AppError("Email không hợp lệ", 400);
    if (!isAllowedInternalEmail(parsed.data)) throw new AppError("Chỉ chấp nhận email nội bộ", 403);
    const result = await service.listRequestsByEmail(parsed.data, { page: req.query.page, limit: req.query.limit });
    res.json(result);
  } catch (err) {
    handleError(err, res);
  }
});

// GET /api/public/requests?token=...
router.get("/requests", async (req, res) => {
  try {
    const rawToken = req.query.token;
    if (Array.isArray(rawToken)) throw new AppError("Chỉ chấp nhận một token tra cứu", 400);
    const parsedToken = trackTokenSchema.safeParse(rawToken);
    if (!parsedToken.success) throw new AppError("Link tra cứu không hợp lệ", 400);
    const requests = await service.listRequestsByPublicToken(parsedToken.data, { page: req.query.page, limit: req.query.limit });
    res.json(requests);
  } catch (err) {
    handleError(err, res);
  }
});

// GET /api/public/departments — lightweight list for public form department picker
router.get("/departments", async (_req, res) => {
  try {
    const depts = await listDepartmentsForPicker();
    res.json({ data: depts });
  } catch (err) {
    handleError(err, res);
  }
});

// GET /api/public/bookings/confirm-info?token=...
router.get("/bookings/confirm-info", async (req, res) => {
  try {
    const token = String(req.query.token ?? "").trim();
    if (!token) throw new AppError("Token không hợp lệ", 400);
    const info = await getBookingConfirmationInfo(token);
    res.json(info);
  } catch (err) {
    handleError(err, res);
  }
});

// POST /api/public/bookings/confirm
router.post("/bookings/confirm", async (req, res) => {
  try {
    const token = String(req.body?.token ?? "").trim();
    const action = String(req.body?.action ?? "").trim();
    if (!token) throw new AppError("Token không hợp lệ", 400);
    if (action !== "confirm" && action !== "cancel") {
      throw new AppError("Hành động không hợp lệ", 400);
    }
    const result = await confirmOrCancelBookingByToken(token, action);
    res.json(result);
  } catch (err) {
    handleError(err, res);
  }
});

export { router as publicRouter };

