import crypto from "crypto";
import { prisma } from "./prisma";
import { requireHex32Env } from "./bot-security";
import { redis } from "./redis";
import { logger } from "./logger";

const ZALO_API_BASE = "https://openapi.zalo.me/v3.0/oa";
const REFRESH_BEFORE_MS = 10 * 60 * 1000;
const LOCK_KEY = "lock:zalo_token_refresh";

function encryptionKey(): Buffer {
  return Buffer.from(requireHex32Env("BOT_TOKEN_ENCRYPTION_KEY"), "hex");
}

export function encryptBotToken(plain: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, encrypted]).toString("base64");
}

export function decryptBotToken(value: string): string {
  const raw = Buffer.from(value, "base64");
  if (raw.length < 29) throw new Error("Invalid encrypted token");
  const iv = raw.subarray(0, 12);
  const tag = raw.subarray(12, 28);
  const encrypted = raw.subarray(28);
  const decipher = crypto.createDecipheriv("aes-256-gcm", encryptionKey(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString("utf8");
}

export async function getZaloAccessToken(): Promise<string> {
  await refreshZaloAccessTokenIfNeeded();
  const token = await prisma.botChannelToken.findUnique({ where: { channel: "ZALO" } });
  if (!token) throw new Error("Zalo token has not been provisioned");
  return decryptBotToken(token.accessToken);
}

function positiveSeconds(value: unknown, fallback: number): number {
  if (value === undefined || value === null || value === "") return fallback;
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) throw new Error("Zalo expires_in must be a positive number");
  return n;
}

async function withRefreshLock(fn: () => Promise<void>) {
  const owner = crypto.randomUUID();
  const locked = await redis.set(LOCK_KEY, owner, "EX", 300, "NX");
  if (locked !== "OK") return;
  try {
    await fn();
  } finally {
    await redis.eval(
      "if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) end; return 0",
      1,
      LOCK_KEY,
      owner
    ).catch((err) => logger.warn({ err }, "[Zalo] unlock failed"));
  }
}

export async function refreshZaloAccessTokenIfNeeded(force = false): Promise<void> {
  const token = await prisma.botChannelToken.findUnique({ where: { channel: "ZALO" } });
  if (!token) return;
  if (!force && token.expiresAt.getTime() - Date.now() > REFRESH_BEFORE_MS) return;
  if (!token.refreshToken) {
    if (force) throw new Error("Zalo refresh token is missing");
    logger.warn("[Zalo] Access token near expiry but refresh token is missing");
    return;
  }

  await withRefreshLock(async () => {
    const fresh = await prisma.botChannelToken.findUnique({ where: { channel: "ZALO" } });
    if (!fresh || (!force && fresh.expiresAt.getTime() - Date.now() > REFRESH_BEFORE_MS) || !fresh.refreshToken) return;
    const appId = process.env.BOT_ZALO_APP_ID?.trim();
    const secret = process.env.BOT_ZALO_APP_SECRET?.trim();
    if (!appId || !secret) throw new Error("BOT_ZALO_APP_ID and BOT_ZALO_APP_SECRET are required for token refresh");

    const res = await fetch("https://oauth.zaloapp.com/v4/oa/access_token", {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        secret_key: secret,
      },
      body: new URLSearchParams({
        app_id: appId,
        grant_type: "refresh_token",
        refresh_token: decryptBotToken(fresh.refreshToken),
      }),
      signal: AbortSignal.timeout(30_000),
    });
    const data = await res.json().catch(() => ({})) as Record<string, unknown>;
    if (!res.ok || typeof data.access_token !== "string") {
      throw new Error(`Zalo token refresh failed ${res.status}: ${JSON.stringify(data).slice(0, 200)}`);
    }
    const expiresIn = positiveSeconds(data.expires_in, 86_400);
    const refreshToken = typeof data.refresh_token === "string" ? data.refresh_token : decryptBotToken(fresh.refreshToken);
    await prisma.botChannelToken.update({
      where: { channel: "ZALO" },
      data: {
        accessToken: encryptBotToken(data.access_token),
        refreshToken: encryptBotToken(refreshToken),
        expiresAt: new Date(Date.now() + Math.max(60, expiresIn - 60) * 1000),
        keyVersion: "v1",
      },
    });
    logger.info("[Zalo] Token refreshed");
  });
}

export async function sendZaloTextMessage(userId: string, text: string): Promise<void> {
  const accessToken = await getZaloAccessToken();
  let res = await fetch(`${ZALO_API_BASE}/message/cs`, {
    method:  "POST",
    headers: {
      "Content-Type": "application/json",
      access_token: accessToken,
    },
    body: JSON.stringify({
      recipient: { user_id: userId },
      message:   { text },
    }),
    signal: AbortSignal.timeout(30_000),
  });
  if (res.status === 401) {
    await refreshZaloAccessTokenIfNeeded(true);
    const retryToken = await getZaloAccessToken();
    res = await fetch(`${ZALO_API_BASE}/message/cs`, {
      method:  "POST",
      headers: {
        "Content-Type": "application/json",
        access_token: retryToken,
      },
      body: JSON.stringify({
        recipient: { user_id: userId },
        message:   { text },
      }),
      signal: AbortSignal.timeout(30_000),
    });
  }
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`Zalo send failed ${res.status}: ${body.slice(0, 200)}`);
  }
}

export async function upsertInitialZaloToken(input: {
  accessToken: string;
  refreshToken?: string | null;
  expiresAt: Date;
  refreshExpiresAt?: Date | null;
}) {
  await prisma.botChannelToken.upsert({
    where:  { channel: "ZALO" },
    update: {
      accessToken:      encryptBotToken(input.accessToken),
      refreshToken:     input.refreshToken ? encryptBotToken(input.refreshToken) : null,
      expiresAt:        input.expiresAt,
      refreshExpiresAt: input.refreshExpiresAt ?? null,
      keyVersion:       "v1",
    },
    create: {
      channel:          "ZALO",
      accessToken:      encryptBotToken(input.accessToken),
      refreshToken:     input.refreshToken ? encryptBotToken(input.refreshToken) : null,
      expiresAt:        input.expiresAt,
      refreshExpiresAt: input.refreshExpiresAt ?? null,
      keyVersion:       "v1",
    },
  });
}
