import crypto from "crypto";
import type { Request, Response } from "express";
import { logger } from "./logger";
import { redis } from "./redis";

const IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;
const IN_PROGRESS_IDEMPOTENCY_TTL_MS = 30 * 60 * 1000;
const FAILED_IDEMPOTENCY_TTL_MS = 5 * 60 * 1000;
const IDEMPOTENCY_REDIS_TIMEOUT_MS = 300;
const KEY_RE = /^[A-Za-z0-9_-]{16,80}$/;

type IdempotencyState =
  | { status: "in_progress"; fingerprint: string; owner: string }
  | { status: "succeeded" | "failed"; fingerprint: string; statusCode: number; payload: unknown };

export type RequestIdempotency = { stateKey: string; fingerprint: string; owner: string } | null;

function stable(value: unknown, seen = new WeakSet<object>()): unknown {
  if (typeof value === "string") return value.normalize("NFC");
  if (Array.isArray(value)) return value.map((item) => stable(item, seen));
  if (!value || typeof value !== "object") return value;
  if (seen.has(value)) throw new Error("Circular idempotency payload");
  seen.add(value);
  const out = Object.keys(value as Record<string, unknown>).sort().reduce<Record<string, unknown>>((acc, key) => {
    const v = (value as Record<string, unknown>)[key];
    if (v !== undefined) acc[key] = stable(v, seen);
    return acc;
  }, {});
  seen.delete(value);
  return out;
}

export function requestBodyFingerprint(body: unknown) {
  return crypto.createHash("sha256").update(JSON.stringify(stable(body))).digest("hex");
}

function jsonStringifySafe(value: unknown): string {
  const seen = new WeakSet<object>();
  return JSON.stringify(value, (_key, item) => {
    if (typeof item === "bigint") return item.toString();
    if (item && typeof item === "object") {
      if (seen.has(item)) return "[Circular]";
      seen.add(item);
    }
    return item;
  }) ?? "null";
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Redis timeout")), ms);
    promise.then(
      (value) => { clearTimeout(timer); resolve(value); },
      (err) => { clearTimeout(timer); reject(err); }
    );
  });
}

async function redisCommand<T>(op: () => Promise<T>): Promise<T> {
  try {
    return await withTimeout(op(), IDEMPOTENCY_REDIS_TIMEOUT_MS);
  } catch (err) {
    logger.warn({ err: err instanceof Error ? err.message : String(err) }, "[RequestIdempotency] Redis unavailable");
    throw err;
  }
}

function scopeHash(prefix: string, value: string) {
  return `${prefix}:${crypto.createHash("sha256").update(value).digest("hex").slice(0, 32)}`;
}

export async function prepareRequestIdempotency(
  req: Request,
  res: Response,
  route: string,
  scope: { kind: "user" | "email"; value: string },
  fingerprintBody: unknown = req.body
): Promise<RequestIdempotency | "handled"> {
  const rawKey = req.header("Idempotency-Key")?.trim();
  if (!rawKey) return null;
  if (!KEY_RE.test(rawKey)) {
    res.status(400).json({ error: "Idempotency-Key không hợp lệ" });
    return "handled";
  }

  const scopeValue = scope.value.trim().toLowerCase();
  if (!scopeValue) {
    res.status(400).json({ error: "Thiếu scope idempotency" });
    return "handled";
  }

  let fingerprint: string;
  try {
    fingerprint = requestBodyFingerprint(fingerprintBody);
  } catch {
    res.status(400).json({ error: "Payload idempotency không hợp lệ" });
    return "handled";
  }
  const routeKey = `${req.method.toUpperCase()}:${route}`;
  const stateKey = `request:idm:${routeKey}:${scopeHash(scope.kind, scopeValue)}:${rawKey}`;
  let cached: string | null;
  try {
    cached = await redisCommand(() => redis.get(stateKey));
  } catch {
    res.status(503).json({ error: "Không thể đảm bảo idempotency, vui lòng thử lại" });
    return "handled";
  }

  if (cached) {
    let state: IdempotencyState | null = null;
    try { state = JSON.parse(cached) as IdempotencyState; } catch { state = null; }
    if (!state) {
      redisCommand(() => redis.del(stateKey)).catch(() => undefined);
    } else {
      if (state.fingerprint !== fingerprint) {
        res.status(409).json({ error: "Idempotency-Key đã được dùng cho nội dung khác" });
        return "handled";
      }
      if (state.status === "in_progress") {
        res.status(409).json({ error: "Yêu cầu đang được xử lý, vui lòng thử lại sau" });
        return "handled";
      }
      res.setHeader("X-Idempotent-Replay", "true");
      res.status(state.statusCode).json(state.payload);
      return "handled";
    }
  }

  const owner = crypto.randomUUID();
  let locked: string | null;
  try {
    locked = await redisCommand(() => redis.set(stateKey, JSON.stringify({ status: "in_progress", fingerprint, owner }), "PX", IN_PROGRESS_IDEMPOTENCY_TTL_MS, "NX"));
  } catch {
    res.status(503).json({ error: "Không thể đảm bảo idempotency, vui lòng thử lại" });
    return "handled";
  }
  if (locked !== "OK") {
    res.status(409).json({ error: "Yêu cầu đang được xử lý, vui lòng thử lại sau" });
    return "handled";
  }
  return { stateKey, fingerprint, owner };
}

export async function sendIdempotentJson(res: Response, idempotency: RequestIdempotency, statusCode: number, payload: unknown) {
  if (idempotency) {
    const state: IdempotencyState = { status: statusCode < 400 ? "succeeded" : "failed", fingerprint: idempotency.fingerprint, statusCode, payload };
    const ttl = statusCode < 400 ? IDEMPOTENCY_TTL_MS : FAILED_IDEMPOTENCY_TTL_MS;
    let serializedState: string;
    try {
      serializedState = jsonStringifySafe(state);
    } catch (err) {
      logger.warn({ err }, "[RequestIdempotency] cache response serialization failed");
      await clearRequestIdempotency(idempotency);
      res.status(500).json({ error: "Không thể lưu trạng thái idempotency" });
      return;
    }
    await redisCommand(() => redis.eval(
      "local cur=redis.call('GET', KEYS[1]); if not cur then return 0 end; local ok,obj=pcall(cjson.decode,cur); if not ok then return 0 end; if obj.status == 'in_progress' and obj.fingerprint == ARGV[1] and obj.owner == ARGV[2] then redis.call('SET', KEYS[1], ARGV[3], 'PX', ARGV[4]); return 1 end; return 0",
      1,
      idempotency.stateKey,
      idempotency.fingerprint,
      idempotency.owner,
      serializedState,
      String(ttl)
    )).catch((err) => logger.warn({ err }, "[RequestIdempotency] cache response failed"));
  }
  res.status(statusCode).json(payload);
}

export async function clearRequestIdempotency(idempotency: RequestIdempotency) {
  if (!idempotency) return;
  await redisCommand(() => redis.eval(
    "local cur=redis.call('GET', KEYS[1]); if not cur then return 0 end; local ok,obj=pcall(cjson.decode,cur); if not ok then return 0 end; if obj.status == 'in_progress' and obj.fingerprint == ARGV[1] and obj.owner == ARGV[2] then return redis.call('DEL', KEYS[1]) end; return 0",
    1,
    idempotency.stateKey,
    idempotency.fingerprint,
    idempotency.owner
  )).catch(() => undefined);
}
