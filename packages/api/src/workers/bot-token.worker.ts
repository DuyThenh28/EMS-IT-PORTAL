import { Worker } from "bullmq";
import { logger } from "../lib/logger";
import { botTokenQueue } from "../lib/queue";
import { refreshZaloAccessTokenIfNeeded } from "../lib/zalo";

const redisConnection = {
  url: process.env.REDIS_URL || "redis://localhost:6379",
  maxRetriesPerRequest: null,
  enableReadyCheck: false,
  lazyConnect: true,
};

async function refreshZaloToken() {
  await refreshZaloAccessTokenIfNeeded();
}

export async function scheduleBotTokenRefresh() {
  await botTokenQueue.upsertJobScheduler(
    "bot-token-5m",
    { every: 5 * 60_000 },
    { name: "zalo_token_refresh", data: {} }
  );
}

export function startBotTokenWorker() {
  const worker = new Worker(
    "bot-token",
    async (job) => {
      if (job.name !== "zalo_token_refresh") throw new Error(`[BotToken] Unknown job ${job.name}`);
      await refreshZaloToken();
    },
    { connection: redisConnection, concurrency: 1 }
  );
  worker.on("failed", (job, err) => logger.error({ jobId: job?.id, err: err.message }, "[BotToken] Job failed"));
  logger.info("[BotToken] Worker started");
  return worker;
}
