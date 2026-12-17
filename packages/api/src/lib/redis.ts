import IORedis from "ioredis";
import { logger } from "./logger";

const REDIS_URL = process.env.REDIS_URL || "redis://localhost:6379";

export const redis = new IORedis(REDIS_URL, {
  maxRetriesPerRequest: null, // required by BullMQ
  enableReadyCheck: false,
  lazyConnect: true,
  connectTimeout: 3000,
});

redis.on("error", (err) => {
  logger.error({ msg: err.message }, "[Redis] Connection error");
});

redis.on("connect", () => {
  logger.info("[Redis] Connected");
});
