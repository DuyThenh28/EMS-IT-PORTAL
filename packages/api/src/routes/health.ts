import { Router } from "express";
import { prisma } from "../lib/prisma";
import { redis } from "../lib/redis";

const router = Router();

const withTimeout = <T>(p: Promise<T>, ms: number): Promise<T> =>
  new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("timeout")), ms);
    p.then(
      (v) => { clearTimeout(timer); resolve(v); },
      (e) => { clearTimeout(timer); reject(e); },
    );
  });

router.get("/", async (_req, res) => {
  const [db, cache] = await Promise.allSettled([
    withTimeout(prisma.$queryRaw`SELECT 1` as Promise<unknown>, 3000),
    withTimeout(redis.ping(), 1000),
  ]);

  const status = {
    db: db.status === "fulfilled" ? "ok" : "error",
    redis: cache.status === "fulfilled" ? "ok" : "error",
  };

  const healthy = status.db === "ok";
  res.status(healthy ? 200 : 503).json({ status: healthy ? "ok" : "degraded", ...status });
});

export { router as healthRouter };
