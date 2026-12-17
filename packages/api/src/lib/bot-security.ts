import crypto from "crypto";
import { Request } from "express";
import { AppError } from "./app-error";

const SIGNATURE_TOLERANCE_MS = 5 * 60 * 1000;

function firstHeader(req: Request, name: string): string | undefined {
  const value = req.headers[name.toLowerCase()];
  return (Array.isArray(value) ? value[0] : value)?.trim() || undefined;
}

function rawBodyFromRequest(req: Request): Buffer {
  if (!Buffer.isBuffer(req.body)) throw new AppError("raw body required", 400);
  return req.body;
}

function hmac(secret: string, value: Buffer | string): string {
  return crypto.createHmac("sha256", secret).update(value).digest("hex");
}

function sha256(value: Buffer | string): string {
  return crypto.createHash("sha256").update(value).digest("hex");
}

function safeCompareHex(expectedHex: string, providedHeader: string): boolean {
  const provided = providedHeader.startsWith("sha256=") ? providedHeader.slice("sha256=".length) : providedHeader;
  if (!/^[a-f0-9]{64}$/i.test(provided)) return false;
  const expected = Buffer.from(expectedHex, "hex");
  const actual = Buffer.from(provided, "hex");
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

function requireFreshTimestamp(raw: string | undefined): string {
  const timestamp = raw?.trim();
  if (!timestamp || !/^\d{10,13}$/.test(timestamp)) throw new AppError("invalid bot timestamp", 401);
  const value = Number(timestamp.length === 10 ? `${timestamp}000` : timestamp);
  if (!Number.isFinite(value) || Math.abs(Date.now() - value) > SIGNATURE_TOLERANCE_MS) {
    throw new AppError("expired bot timestamp", 401);
  }
  return timestamp;
}

export function verifyTimestampedHmac(params: {
  rawBody: Buffer;
  timestamp: string | undefined;
  signature: string | undefined;
  secret: string | undefined;
  prefix?: string;
}) {
  if (!params.secret) throw new AppError("bot webhook disabled", 503);
  const timestamp = requireFreshTimestamp(params.timestamp);
  if (!params.signature) throw new AppError("missing bot signature", 400);
  const body = params.prefix === "timestamp-dot-body"
    ? Buffer.concat([Buffer.from(`${timestamp}.`), params.rawBody])
    : params.rawBody;
  const expected = hmac(params.secret, body);
  if (!safeCompareHex(expected, params.signature)) throw new AppError("invalid bot signature", 401);
}

export function verifyTeamsRequest(req: Request) {
  verifyTimestampedHmac({
    rawBody:   rawBodyFromRequest(req),
    timestamp: firstHeader(req, "x-bot-timestamp"),
    signature: firstHeader(req, "x-bot-signature"),
    secret:    process.env.BOT_TEAMS_INBOUND_WEBHOOK_SECRET,
    prefix:    "timestamp-dot-body",
  });
}

export function verifyZaloRequest(req: Request, body: { oaId?: unknown; oa_id?: unknown; timestamp?: unknown }) {
  const rawBody = rawBodyFromRequest(req);
  const appId = process.env.BOT_ZALO_APP_ID?.trim();
  const secret = process.env.BOT_ZALO_APP_SECRET?.trim();
  if (!appId || !secret) throw new AppError("zalo webhook disabled", 503);
  const rawTimestamp = typeof body.timestamp === "string" || typeof body.timestamp === "number"
    ? String(body.timestamp)
    : firstHeader(req, "x-bot-timestamp");
  const timestamp = requireFreshTimestamp(rawTimestamp);
  const signature = firstHeader(req, "x-zevent-signature");
  if (!signature) throw new AppError("missing zalo signature", 400);
  const expected = sha256(`${appId}${rawBody.toString("utf8")}${timestamp}${secret}`);
  if (!safeCompareHex(expected, signature)) throw new AppError("invalid zalo signature", 401);
  const allowlist = (process.env.BOT_ZALO_OA_ALLOWLIST ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  const rawOaId = body.oaId ?? body.oa_id;
  const oaId = typeof rawOaId === "string" || typeof rawOaId === "number" ? String(rawOaId).trim() : "";
  if (!oaId || !allowlist.includes(oaId)) throw new AppError("zalo oa not allowed", 401);
}

/**
 * Verify an inbound request from n8n using the same timestamped-HMAC scheme
 * used for Teams. n8n must add:
 *   X-Bot-Timestamp: <unix-ms>
 *   X-Bot-Signature: sha256=<hmac(BOT_N8N_INBOUND_WEBHOOK_SECRET, timestamp.body)>
 */
export function verifyN8nRequest(req: Request) {
  verifyTimestampedHmac({
    rawBody:   rawBodyFromRequest(req),
    timestamp: firstHeader(req, "x-bot-timestamp"),
    signature: firstHeader(req, "x-bot-signature"),
    secret:    process.env.BOT_N8N_INBOUND_WEBHOOK_SECRET,
    prefix:    "timestamp-dot-body",
  });
}

export function computeN8nSignature(timestamp: number | string, bodyText: string): string {
  const secret = process.env.BOT_N8N_INBOUND_WEBHOOK_SECRET?.trim();
  if (!secret) throw new AppError("BOT_N8N_INBOUND_WEBHOOK_SECRET is not configured", 503);
  const payload = `${timestamp}.${bodyText}`;
  return `sha256=${hmac(secret, payload)}`;
}


export function parseStrictBoolEnv(name: string, defaultValue = false): boolean {
  const raw = process.env[name];
  if (raw === undefined || raw === "") return defaultValue;
  if (raw === "true") return true;
  if (raw === "false") return false;
  throw new Error(`${name} must be exactly "true" or "false"`);
}

export function positiveIntEnv(name: string, fallback: number): number {
  const raw = process.env[name]?.trim();
  if (raw === undefined || raw === "") return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value <= 0) throw new Error(`${name} must be a positive integer`);
  return value;
}

export function requireHex32Env(name: string): string {
  const raw = process.env[name]?.trim() ?? "";
  if (!/^[a-f0-9]{64}$/i.test(raw)) throw new Error(`${name} must be a 32-byte hex secret`);
  return raw.toLowerCase();
}

export function validateBotEnv() {
  const teamsDedup = parseStrictBoolEnv("BOT_TEAMS_PA_DEDUP_ENABLED", false);
  positiveIntEnv("BOT_MAX_ATTEMPTS", 3);
  positiveIntEnv("BOT_SIDE_EFFECT_MAX_ATTEMPTS", 3);
  positiveIntEnv("BOT_EVENT_LEASE_MS", 300_000);
  positiveIntEnv("BOT_REPLY_LEASE_MS", 600_000);
  const teamsEnabled = !!process.env.BOT_TEAMS_INBOUND_WEBHOOK_SECRET?.trim();
  if (teamsEnabled || teamsDedup) {
    if (!process.env.BOT_TEAMS_REPLY_WEBHOOK_URL?.trim()) throw new Error("BOT_TEAMS_REPLY_WEBHOOK_URL is required when Teams bot is enabled");
    if (!process.env.BOT_TEAMS_REPLY_WEBHOOK_SECRET?.trim()) throw new Error("BOT_TEAMS_REPLY_WEBHOOK_SECRET is required when Teams bot is enabled");
  }

  // n8n integration (optional) — if the inbound secret is set, the reply URL is also required
  const n8nEnabled = !!process.env.BOT_N8N_INBOUND_WEBHOOK_SECRET?.trim();
  if (n8nEnabled) {
    if (!process.env.BOT_N8N_REPLY_WEBHOOK_URL?.trim()) {
      throw new Error("BOT_N8N_REPLY_WEBHOOK_URL is required when n8n bot is enabled (BOT_N8N_INBOUND_WEBHOOK_SECRET is set)");
    }
  }

  const zaloEnabled = [
    "BOT_ZALO_OA_ID",
    "BOT_ZALO_APP_ID",
    "BOT_ZALO_APP_SECRET",
    "BOT_ZALO_OA_ALLOWLIST",
  ].some((name) => !!process.env[name]?.trim());
  if (zaloEnabled) {
    if (!process.env.BOT_ZALO_OA_ID?.trim()) throw new Error("BOT_ZALO_OA_ID is required when Zalo bot is enabled");
    if (!process.env.BOT_ZALO_APP_ID?.trim()) throw new Error("BOT_ZALO_APP_ID is required when Zalo bot is enabled");
    if (!process.env.BOT_ZALO_APP_SECRET?.trim()) throw new Error("BOT_ZALO_APP_SECRET is required when Zalo bot is enabled");
    requireHex32Env("BOT_ZALO_OTP_PEPPER");
    requireHex32Env("BOT_TOKEN_ENCRYPTION_KEY");
    if (!process.env.BOT_OTP_EMAIL_FLOW_URL?.trim()) throw new Error("BOT_OTP_EMAIL_FLOW_URL is required when Zalo bot is enabled");
    if (!process.env.BOT_ZALO_OA_ALLOWLIST?.trim()) throw new Error("BOT_ZALO_OA_ALLOWLIST is required when Zalo bot is enabled");
  }
}

export function signTeamsReplyBody(rawBody: string): { timestamp: string; signature: string } {
  const secret = process.env.BOT_TEAMS_REPLY_WEBHOOK_SECRET?.trim();
  if (!secret) throw new Error("BOT_TEAMS_REPLY_WEBHOOK_SECRET is required");
  const timestamp = String(Date.now());
  const signature = hmac(secret, `${timestamp}.${rawBody}`);
  return { timestamp, signature: `sha256=${signature}` };
}
