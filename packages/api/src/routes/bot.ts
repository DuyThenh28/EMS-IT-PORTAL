import { Router } from "express";
import { AppError } from "../lib/app-error";
import { handleError } from "../lib/handle-error";
import { verifyTeamsRequest, verifyZaloRequest, verifyN8nRequest } from "../lib/bot-security";
import { processBotPayload } from "../services/bot.service";

const router = Router();

function parseRawJson(body: unknown): any {
  if (Buffer.isBuffer(body)) {
    try {
      return JSON.parse(body.toString("utf8"));
    } catch {
      throw new AppError("JSON không hợp lệ", 400);
    }
  }
  if (typeof body === "object" && body !== null) return body;
  throw new AppError("raw body required", 400);
}

router.post("/teams", async (req, res) => {
  try {
    verifyTeamsRequest(req);
    const payload = parseRawJson(req.body);
    const result = await processBotPayload(payload, "TEAMS");
    res.status(result.status === "created" ? 201 : 202).json(result);
  } catch (err) {
    handleError(err, res, req);
  }
});

router.post("/zalo", async (req, res) => {
  try {
    const payload = parseRawJson(req.body);
    verifyZaloRequest(req, payload as { oaId?: unknown; oa_id?: unknown; timestamp?: unknown });
    const result = await processBotPayload(payload, "ZALO");
    res.status(result.status === "created" ? 201 : 202).json(result);
  } catch (err) {
    handleError(err, res, req);
  }
});

/**
 * POST /api/bot/n8n
 *
 * Inbound webhook from n8n. n8n must sign the request body with
 * BOT_N8N_INBOUND_WEBHOOK_SECRET using the same timestamp-HMAC scheme
 * used for Teams:
 *   X-Bot-Timestamp: <unix-ms>
 *   X-Bot-Signature: sha256=<hmac(secret, timestamp.body)>
 *
 * Expected JSON body:
 *   { channel: "N8N", senderId: string, text: string,
 *     externalEventId: string, conversationId?: string,
 *     email?: string, displayName?: string }
 */
router.post("/n8n", async (req, res) => {
  try {
    verifyN8nRequest(req);
    const payload = parseRawJson(req.body);
    const result = await processBotPayload(payload, "N8N");
    res.status(result.status === "created" ? 201 : 202).json(result);
  } catch (err) {
    handleError(err, res, req);
  }
});

/**
 * POST /api/bot/chat
 * Web client chat endpoint for authenticated portal users.
 */
router.post("/chat", async (req, res) => {
  try {
    const payload = parseRawJson(req.body);
    const userId = (req.headers["x-user-id"] as string)?.trim();
    const userEmail = (req.headers["x-user-email"] as string)?.trim();
    const userNameHeader = req.headers["x-user-name"] as string | undefined;
    const userName = userNameHeader ? decodeURIComponent(userNameHeader) : undefined;
    const text = typeof payload.text === "string" ? payload.text.trim() : "";
    if (!text) throw new AppError("Nội dung tin nhắn không được để trống", 400);

    const senderId = userId || userEmail || "web-user";
    const externalEventId = payload.externalEventId || `evt_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const conversationId = payload.conversationId || `conv_web_${senderId}`;

    const botPayload = {
      channel: "N8N",
      senderId,
      email: userEmail,
      displayName: userName,
      text,
      externalEventId,
      conversationId,
    };

    const result = await processBotPayload(botPayload, "N8N");
    res.status(200).json({
      success: true,
      eventId: result.eventId,
      requestId: result.requestId,
      status: result.status,
    });
  } catch (err) {
    handleError(err, res, req);
  }
});

/**
 * GET /api/bot/config-status
 * Check configuration status for n8n/Teams/Zalo integrations
 */
router.get("/config-status", async (_req, res) => {
  try {
    const n8nSecret = !!process.env.BOT_N8N_INBOUND_WEBHOOK_SECRET?.trim();
    const n8nReplyUrl = process.env.BOT_N8N_REPLY_WEBHOOK_URL?.trim() || "";
    const teamsSecret = !!process.env.BOT_TEAMS_INBOUND_WEBHOOK_SECRET?.trim();
    const zaloApp = !!process.env.BOT_ZALO_APP_ID?.trim();

    res.json({
      n8n: {
        enabled: n8nSecret,
        replyUrlConfigured: !!n8nReplyUrl,
        replyUrlMasked: n8nReplyUrl ? `${n8nReplyUrl.slice(0, 30)}...` : null,
      },
      teams: { enabled: teamsSecret },
      zalo: { enabled: zaloApp },
    });
  } catch (err) {
    handleError(err, res, _req);
  }
});

export { router as botRouter };

