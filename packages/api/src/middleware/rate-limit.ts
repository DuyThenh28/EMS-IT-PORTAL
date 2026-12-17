import rateLimit from "express-rate-limit";
import { RedisStore } from "rate-limit-redis";
import { redis } from "../lib/redis";
import { canonicalEmail } from "../schemas";

const PUBLIC_WINDOW_MS = 15 * 60 * 1000;

type RedisCommandClient = {
  sendCommand?: (args: string[]) => Promise<unknown>;
  call?: (...args: string[]) => Promise<unknown>;
};

export function sendRateLimitRedisCommand(client: RedisCommandClient, args: string[]) {
  if (typeof client.call === "function") return client.call(...args);
  if (typeof client.sendCommand === "function") return client.sendCommand(args);
  throw new Error("Redis client does not support raw commands");
}

function makeRedisStore(prefix: string) {
  return new RedisStore({
    prefix,
    sendCommand: (...args: string[]) => sendRateLimitRedisCommand(redis as unknown as RedisCommandClient, args) as Promise<any>,
  });
}

// Use Redis in deployed envs whenever configured; tests stay memory-only.
const useRedis = process.env.NODE_ENV !== "test" && process.env.DISABLE_REDIS_RATE_LIMIT !== "true" && !!process.env.REDIS_URL;

export function publicEmailRateLimitKey(body: unknown): string {
  const rawEmail = body && typeof body === "object" ? (body as { email?: unknown }).email : undefined;
  if (typeof rawEmail === "string") {
    try {
      return `email:${canonicalEmail(rawEmail)}`;
    } catch {
      // Route validation returns the real error; invalid bodies share a small abuse bucket.
    }
  }
  return "invalid-email";
}

// Public endpoints: 20 requests / 15 min per IP (anti-spam for form submit)
export const publicRateLimit = rateLimit({
  windowMs: PUBLIC_WINDOW_MS,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  store: useRedis ? makeRedisStore("rl:public:") : undefined,
  message: { error: "Quá nhiều yêu cầu, vui lòng thử lại sau." },
});

// Public request creation: tighter than public reads/uploads, still NAT-friendly.
export const publicCreateRateLimit = rateLimit({
  windowMs: PUBLIC_WINDOW_MS,
  max: 12,
  standardHeaders: true,
  legacyHeaders: false,
  store: useRedis ? makeRedisStore("rl:public:create:") : undefined,
  message: { error: "Quá nhiều yêu cầu tạo ticket, vui lòng thử lại sau." },
});

// Public magic-link request (POST body): key by canonical email to reduce mail abuse behind shared IPs.
export const publicTrackLinkRateLimit = rateLimit({
  windowMs: PUBLIC_WINDOW_MS,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => publicEmailRateLimitKey(req.body),
  store: useRedis ? makeRedisStore("rl:public:track:") : undefined,
  message: { error: "Quá nhiều yêu cầu gửi link tra cứu, vui lòng thử lại sau." },
});

// Public by-email lookup (GET query param): separate limiter so GET key reads from query, not body.
export const publicByEmailRateLimit = rateLimit({
  windowMs: PUBLIC_WINDOW_MS,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => publicEmailRateLimitKey({ email: req.query.email }),
  store: useRedis ? makeRedisStore("rl:public:byemail:") : undefined,
  message: { error: "Quá nhiều yêu cầu tra cứu, vui lòng thử lại sau." },
});

// Public by-phrase lookup: key by IP (phrase is opaque, no email to normalize).
export const publicByPhraseRateLimit = rateLimit({
  windowMs: PUBLIC_WINDOW_MS,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  store: useRedis ? makeRedisStore("rl:public:byphrase:") : undefined,
  message: { error: "Quá nhiều yêu cầu tra cứu, vui lòng thử lại sau." },
});

// Authenticated endpoints: 200 requests / min per IP
export const apiRateLimit = rateLimit({
  windowMs: 60 * 1000,
  max: 200,
  standardHeaders: true,
  legacyHeaders: false,
  store: useRedis ? makeRedisStore("rl:api:") : undefined,
  message: { error: "Too many requests" },
});
