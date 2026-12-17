import "dotenv/config";
import { randomUUID } from "crypto";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import compression from "compression";
import pinoHttp from "pino-http";
import { UPLOAD_DIR } from "./lib/upload-dir";
import { requireInternalSecret } from "./middleware/auth";
import { apiRateLimit, publicRateLimit } from "./middleware/rate-limit";
import { healthRouter } from "./routes/health";
import { internalRouter } from "./routes/internal";
import { publicRouter } from "./routes/public";
import { uploadRouter } from "./routes/upload";
import { requestsRouter } from "./routes/requests";
import { usersRouter } from "./routes/users";
import { adminRouter } from "./routes/admin";
import { statsRouter } from "./routes/stats";
import { approvalsRouter } from "./routes/approvals";
import { commentsRouter, makeCommentActionsRouter } from "./routes/comments";
import { departmentsRouter } from "./routes/departments";
import { knowledgeRouter } from "./routes/knowledge";
import { journeysRouter } from "./routes/journeys";
import { catalogRouter } from "./routes/catalog";
import { auditRouter } from "./routes/audit";
import { csatRouter } from "./routes/csat";
import { watchersRouter } from "./routes/watchers";
import { bulkRouter } from "./routes/bulk";
import { reportsRouter } from "./routes/reports";
import { holidaysRouter } from "./routes/holidays";
import { changesRouter } from "./routes/changes";
import { problemsRouter } from "./routes/problems";
import { assetsRouter } from "./routes/assets";
import { automationRulesRouter } from "./routes/automation-rules";
import { documentsRouter } from "./routes/documents";
import { reportSchedulesRouter } from "./routes/report-schedules";
import { workflowDefinitionsRouter } from "./routes/workflow-definitions";
import { workflowInstancesRouter } from "./routes/workflow-instances";
import { licensesRouter } from "./routes/licenses";
import { roomsRouter } from "./routes/rooms";
import { bookingsRouter } from "./routes/bookings";
import { botRouter } from "./routes/bot";
import { uniformCatalogRouter } from "./routes/uniform-catalog";
import { uniformPolicyRouter } from "./routes/uniform-policy";
import { uniformDocumentsRouter } from "./routes/uniform-documents";
import { uniformEmployeesRouter } from "./routes/uniform-employees";
import { uniformRequestsRouter } from "./routes/uniform-requests";
import { uniformStockRouter } from "./routes/uniform-stock";
import { uniformExtraIssuesRouter } from "./routes/uniform-extra-issues";
import { uniformAuditRouter } from "./routes/uniform-audit";
import { uniformCampaignsRouter } from "./routes/uniform-campaigns";
import { uniformPermissionsRouter } from "./routes/uniform-permissions.route";
import { businessTripRouter } from "./routes/business-trip.routes";
import { stationeryRouter } from "./routes/stationery";
import { logger } from "./lib/logger";
import { logBtMailConfigStatus } from "./lib/business-trip-mail-config";
import { prisma } from "./lib/prisma";
import { redis } from "./lib/redis";
import { emailQueue, teamsQueue, slaQueue, botReplyQueue, botReconcilerQueue, botTokenQueue, bookingReminderQueue } from "./lib/queue";
import { startEmailWorker } from "./workers/email.worker";
import { startSlaWorker } from "./workers/sla.worker";
import { startTeamsWorker } from "./workers/teams.worker";
import { startReportWorker } from "./workers/report.worker";
import { startWorkflowWorker } from "./workers/workflow.worker";
import { startBotReplyWorker } from "./workers/bot-reply.worker";
import { scheduleBotReconciler, startBotReconcilerWorker } from "./workers/bot-reconciler.worker";
import { scheduleBotTokenRefresh, startBotTokenWorker } from "./workers/bot-token.worker";
import { scheduleLicenseCheck, startLicenseWorker } from "./workers/license.worker";
import { scheduleUniformReminders, startUniformWorker } from "./workers/uniform.worker";
import { scheduleBookingReminderCheck, startBookingReminderWorker } from "./workers/booking-reminder.worker";
import { startBookingCompleteWorker, scheduleBookingCompleteCheck } from "./workers/booking-complete.worker";
import { refreshHolidayCache } from "./lib/business-hours";
import { ALLOWED_DOMAINS, isValidAllowedDomain } from "./schemas";
import { startUploadLifecycleReaper } from "./lib/upload-lifecycle";
import { parseTrustProxy } from "./lib/trust-proxy";
import { validateBotEnv } from "./lib/bot-security";
import { verifySmtp } from "./services/assetEmail";

// Validate required env vars at startup
const required = [
  "DATABASE_URL",
  "INTERNAL_API_SECRET",
  "FRONTEND_URL",
  "REDIS_URL"
];
const missing = required.filter((k) => !process.env[k]);
if (missing.length) {
  logger.fatal({ missing }, "Missing required environment variables");
  process.exit(1);
}
// POWERAUTOMATE_EMAIL_URL is optional at startup; validated at call-time in mailer/assetEmail
if (process.env.POWERAUTOMATE_EMAIL_URL) {
  try {
    const emailFlowUrl = new URL(process.env.POWERAUTOMATE_EMAIL_URL.trim());
    if (emailFlowUrl.protocol !== "https:") {
      logger.fatal({ reason: "invalid_or_non_https" }, "POWERAUTOMATE_EMAIL_URL is invalid");
      process.exit(1);
    }
  } catch {
    logger.fatal({ reason: "invalid_or_non_https" }, "POWERAUTOMATE_EMAIL_URL is invalid");
    process.exit(1);
  }
}
try {
  validateBotEnv();
} catch (err) {
  logger.fatal({ err }, "Bot integration environment is invalid");
  process.exit(1);
}
if (ALLOWED_DOMAINS.length === 0) {
  logger.fatal("ALLOWED_EMAIL_DOMAINS must contain at least one valid domain");
  process.exit(1);
}
const invalidAllowedDomains = ALLOWED_DOMAINS.filter((domain) => !isValidAllowedDomain(domain));
if (invalidAllowedDomains.length) {
  logger.fatal({ invalidAllowedDomains }, "ALLOWED_EMAIL_DOMAINS contains invalid domains");
  process.exit(1);
}

/** Kiểu file theo byte đầu — chỉ các loại upload cho phép hiện ngay (PDF, ảnh). Không nhận ra ⇒ null. */
function sniffUploadType(filePath: string): string | null {
  try {
    const fd = require("fs").openSync(filePath, "r");
    const buf = Buffer.alloc(12);
    require("fs").readSync(fd, buf, 0, 12, 0);
    require("fs").closeSync(fd);
    if (buf.subarray(0, 5).toString("latin1") === "%PDF-") return "application/pdf";
    if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
    if (buf[0] === 0x89 && buf.subarray(1, 4).toString("latin1") === "PNG") return "image/png";
    if (buf.subarray(0, 4).toString("latin1") === "GIF8") return "image/gif";
    if (buf.subarray(0, 4).toString("latin1") === "RIFF" && buf.subarray(8, 12).toString("latin1") === "WEBP") return "image/webp";
    return null;
  } catch {
    return null;
  }
}

const app = express();
const PORT = parseInt(process.env.PORT || "3001");

// ── Security ─────────────────────────────────────────────────────────────────
app.use(helmet({
  contentSecurityPolicy: false, // handled by Nginx
}));
app.set("trust proxy", parseTrustProxy(process.env.TRUST_PROXY));

// ── Observability ─────────────────────────────────────────────────────────────
app.use(
  pinoHttp({
    logger,
    genReqId: () => randomUUID(),
    customSuccessMessage: (req, res) => `${req.method} ${req.url} ${res.statusCode}`,
    customErrorMessage: (_req, res, err) => `${err.message} — ${res.statusCode}`,
    quietReqLogger: true,
  })
);

// ── Performance ───────────────────────────────────────────────────────────────
app.use(compression());

const allowedOrigins = (process.env.ALLOWED_ORIGINS ?? process.env.FRONTEND_URL ?? "")
  .split(",").map((s) => s.trim()).filter(Boolean);

app.use(
  cors({
    origin: (origin, cb) => {
      if (!origin || allowedOrigins.includes(origin)) cb(null, true);
      // Return false (no CORS headers) without throwing — prevents stack trace leakage
      else cb(null, false);
    },
    credentials: true,
  })
);

// Bot webhooks verify HMAC against the exact raw body and stay outside internal-secret auth.
app.use("/api/bot", express.raw({ type: "application/json", limit: "256kb" }), botRouter);
app.use(express.json({ limit: "1mb" }));

// ── Routes ────────────────────────────────────────────────────────────────────
// Health — no auth, no rate limit (load balancer probes)
app.use("/api/health", healthRouter);

// Knowledge Base — public read, no auth
app.use("/api/knowledge", knowledgeRouter);

// Service Catalog — public read, no auth
app.use("/api/catalog", catalogRouter);

// CSAT public submit
app.use("/api/public/csat", csatRouter);

// Public submit/upload — unauthenticated, rate-limited, must stay before requireInternalSecret
app.use("/api/public", publicRateLimit, publicRouter);
app.use("/api/upload", publicRateLimit, uploadRouter);

// Static uploads. File lưu tên ngẫu nhiên KHÔNG đuôi ⇒ express trả application/octet-stream ⇒ trình duyệt
// tải về thay vì hiện. Đọc vài byte đầu để trả đúng kiểu (22/10/2026: xem PDF / ảnh ngay trong hộp thoại).
// Chặn truy cập công khai trực tiếp vào tệp đính kèm chuyến công tác (/uploads/bt-*) — bắt buộc qua API có xác thực.
app.use("/uploads", (req, res, next) => {
  const base = require("path").basename(req.path || "");
  if (base.startsWith("bt-")) {
    return res.status(403).json({
      error: "Tệp đính kèm chuyến công tác yêu cầu đăng nhập và kiểm tra phân quyền.",
    });
  }
  return next();
});
app.use("/uploads", express.static(UPLOAD_DIR, {
  setHeaders: (res, filePath) => {
    const type = sniffUploadType(filePath);
    if (type) {
      res.setHeader("Content-Type", type);
      res.setHeader("Content-Disposition", "inline");
    }
  },
}));

// All other routes require the internal secret
app.use(requireInternalSecret);

// Internal server-to-server (NextAuth callbacks)
app.use("/api/internal", internalRouter);

// Authenticated endpoints
app.use("/api/requests", apiRateLimit, requestsRouter);
app.use("/api/requests", apiRateLimit, bulkRouter);
app.use("/api/requests/:requestId/comments", apiRateLimit, commentsRouter);
app.use("/api/requests/:requestId/audit", apiRateLimit, auditRouter);
app.use("/api/requests/:requestId/watchers", apiRateLimit, watchersRouter);
app.use("/api/comments", apiRateLimit, makeCommentActionsRouter());
app.use("/api/approvals", apiRateLimit, approvalsRouter);
app.use("/api/departments", apiRateLimit, departmentsRouter);
app.use("/api/journeys", apiRateLimit, journeysRouter);
app.use("/api/users", apiRateLimit, usersRouter);
app.use("/api/admin", apiRateLimit, adminRouter);
app.use("/api/admin/csat", apiRateLimit, csatRouter);
app.use("/api/admin/reports", apiRateLimit, reportsRouter);
app.use("/api/stats", apiRateLimit, statsRouter);
app.use("/api/holidays", apiRateLimit, holidaysRouter);
app.use("/api/changes", apiRateLimit, changesRouter);
app.use("/api/problems", apiRateLimit, problemsRouter);
app.use("/api/assets", apiRateLimit, assetsRouter);
app.use("/api/automation-rules", apiRateLimit, automationRulesRouter);
app.use("/api/documents", apiRateLimit, documentsRouter);
app.use("/api/report-schedules", apiRateLimit, reportSchedulesRouter);
app.use("/api/workflow-definitions", apiRateLimit, workflowDefinitionsRouter);
app.use("/api/workflow-instances", apiRateLimit, workflowInstancesRouter);
app.use("/api/licenses", apiRateLimit, licensesRouter);
app.use("/api/rooms", apiRateLimit, roomsRouter);
app.use("/api/bookings", apiRateLimit, bookingsRouter);
// Uniform — quan ly dong phuc (docs/uniform/06-implementation-plan.md)
app.use("/api/uniform/catalog", apiRateLimit, uniformCatalogRouter);
app.use("/api/uniform/policies", apiRateLimit, uniformPolicyRouter);
app.use("/api/uniform/documents", apiRateLimit, uniformDocumentsRouter);
app.use("/api/uniform/employees", apiRateLimit, uniformEmployeesRouter);
app.use("/api/uniform/requests", apiRateLimit, uniformRequestsRouter);
app.use("/api/uniform/stock", apiRateLimit, uniformStockRouter);
app.use("/api/uniform/extra-issues", apiRateLimit, uniformExtraIssuesRouter);
app.use("/api/uniform/audit", apiRateLimit, uniformAuditRouter);
app.use("/api/uniform/campaigns", apiRateLimit, uniformCampaignsRouter);
app.use("/api/uniform/permissions", apiRateLimit, uniformPermissionsRouter);
app.use("/api/uniform-permissions", apiRateLimit, uniformPermissionsRouter);
app.use("/api/business-trips", apiRateLimit, businessTripRouter);
app.use("/api/business-trip", apiRateLimit, businessTripRouter);
app.use("/api/stationery", apiRateLimit, stationeryRouter);

// ── Start ─────────────────────────────────────────────────────────────────────
async function checkRedisVersion(): Promise<boolean> {
  try {
    const info = await redis.info("server");
    const match = info.match(/redis_version:(\S+)/);
    if (!match) return false;
    const [major] = match[1].split(".").map(Number);
    return major >= 5;
  } catch {
    return false;
  }
}

const server = app.listen(PORT, async () => {
  logger.info(`[API] Running on http://localhost:${PORT}`);
  // Kiểm tra cấu hình email cấp duyệt Business Trip ngay khi khởi động (fail-fast).
  logBtMailConfigStatus();
  const isBullmqDisabled =
    process.env.DISABLE_BULLMQ_WORKERS === "true" ||
    process.env.DISABLE_BULLMQ === "true" ||
    process.env.NODE_ENV === "test";
  const redisOk = !isBullmqDisabled && (await checkRedisVersion());
  if (redisOk) {
    const workerStarters = [startEmailWorker, startSlaWorker, startTeamsWorker, startReportWorker, startWorkflowWorker, startBotReplyWorker, startBotReconcilerWorker, startBotTokenWorker, startLicenseWorker, startUniformWorker, startBookingReminderWorker, startBookingCompleteWorker];

    // SMTP verification before workers start if configured
    if (process.env.SMTP_USER && process.env.SMTP_PASS) {
      try {
        await verifySmtp();
      } catch (err) {
        logger.warn({ err }, "[Startup] SMTP verification failed — email delivery may be unavailable");
      }
    }
    for (const start of workerStarters) {
      try { start(); } catch (err) { logger.warn({ err }, `[Startup] Worker ${start.name} failed — continuing`); }
    }
    await scheduleBotReconciler().catch((err) => logger.warn({ err }, "[Startup] Bot reconciler scheduler failed"));
    await scheduleBotTokenRefresh().catch((err) => logger.warn({ err }, "[Startup] Bot token scheduler failed"));
    await scheduleLicenseCheck().catch((err) => logger.warn({ err }, "[Startup] License check scheduler failed"));
    await scheduleUniformReminders().catch((err) => logger.warn({ err }, "[Startup] Uniform reminder scheduler failed"));
    await scheduleBookingReminderCheck().catch((err) => logger.warn({ err }, "[Startup] Booking reminder scheduler failed"));
    await scheduleBookingCompleteCheck().catch((err) => logger.warn({ err }, "[Startup] Booking complete scheduler failed"));
  } else {
    if (isBullmqDisabled) {
      logger.info("[Startup] DISABLE_BULLMQ_WORKERS=true (or test mode) — BullMQ workers and cron schedulers disabled");
    } else {
      logger.warn("[Startup] Redis < 5.0 detected or unavailable — BullMQ workers disabled (email/SLA/Teams/Bot notifications will not work)");
    }
  }
  startUploadLifecycleReaper();
  refreshHolidayCache().catch((err) => logger.warn({ err }, "[Startup] Holiday cache refresh failed"));
  prisma.companySlaPolicy.upsert({
    where: { id: "company" },
    update: {},
    create: { id: "company" },
  }).catch((err) => logger.warn({ err }, "[Startup] Company SLA policy seed failed"));
});

// ── Graceful shutdown ─────────────────────────────────────────────────────────
let isShuttingDown = false;

async function shutdown(signal: string) {
  if (isShuttingDown) return;
  isShuttingDown = true;
  logger.info(`[API] ${signal} received — shutting down gracefully`);

  // Force-exit watchdog — registered before any await so it survives stalled cleanup
  const forceExit = setTimeout(() => {
    logger.warn("[API] Forcing exit after timeout");
    process.exit(1);
  }, 10_000);
  forceExit.unref();

  // Stop accepting new connections, then drain dependencies in parallel.
  // server.close() callback fires once all in-flight requests finish; the
  // 10s watchdog above ensures we never wait forever.
  let serverCloseErr: Error | undefined;
  try {
    await new Promise<void>((resolve, reject) => server.close((err) => err ? reject(err) : resolve()));
  } catch (err) {
    serverCloseErr = err as Error;
    logger.warn({ err: serverCloseErr.message }, "[API] server.close() error — continuing cleanup");
  }

  const results = await Promise.allSettled([
    emailQueue.close(),
    teamsQueue.close(),
    slaQueue.close(),
    botReplyQueue.close(),
    botReconcilerQueue.close(),
    botTokenQueue.close(),
    bookingReminderQueue.close(),
    prisma.$disconnect(),
    redis.quit(),
  ]);
  const failures = results.filter((r) => r.status === "rejected");
  failures.forEach((r) => logger.error((r as PromiseRejectedResult).reason, "[API] Shutdown cleanup error"));

  clearTimeout(forceExit);
  logger.info("[API] Clean shutdown complete");
  process.exit(failures.length || serverCloseErr ? 1 : 0);
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));

// BullMQ checks Redis version on first connect and throws an unhandled rejection when it's < 5.0.
// We swallow that specific error so the API can serve requests even without a compatible Redis.
process.on("unhandledRejection", (reason: unknown) => {
  const msg = reason instanceof Error ? reason.message : String(reason ?? "");
  const str = JSON.stringify(reason ?? "");
  if (/redis version needs to be greater/i.test(msg) || /SCRIPT/i.test(str) || /redis/i.test(str)) {
    logger.warn({ reason }, "[Redis] Redis command issue swallowed — feature falls back safely");
    return;
  }
  logger.error({ reason }, "[API] Unhandled rejection");
  process.exit(1);
});

export default app;
