import crypto from "crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { redis } from "../lib/redis";
import { AppError } from "../lib/app-error";
import { logger } from "../lib/logger";
import { canonicalEmail, isAllowedInternalEmail } from "../schemas";
import { createBotRequestCore, scheduleRequestPostCreateHooks } from "./requests.service";
import { createComment } from "./comments.service";
import { botReplyQueue } from "../lib/queue";
import { positiveIntEnv } from "../lib/bot-security";
import { sendEmail } from "./assetEmail";
import { emailLayout } from "../lib/mailer";

const CHANNELS = new Set(["TEAMS", "ZALO", "N8N"]);
const BOT_EVENT_LEASE_MS = positiveIntEnv("BOT_EVENT_LEASE_MS", 300_000);
const MAX_BOT_EVENT_ATTEMPTS = positiveIntEnv("BOT_MAX_ATTEMPTS", 3);
const BOT_RATE_LIMIT_WINDOW_SECONDS = 60;
const BOT_RATE_LIMIT_EVENT_TTL_SECONDS = 24 * 60 * 60;
const BOT_RATE_LIMIT_MAX = 30;
const OTP_TTL_MS = 10 * 60 * 1000;
const OTP_MAX_ATTEMPTS = 5;

type BotChannel = "TEAMS" | "ZALO" | "N8N";

interface NormalizedInbound {
  channel: BotChannel;
  senderId: string;
  email?: string | null;
  displayName?: string | null;
  text: string;
  conversationId?: string | null;
  externalEventId: string;
  oaId?: string | null;
}

interface BotReplyPayload {
  replyText: string;
  conversationId?: string | null;
  replyTo?: string | null;
}

type BotOutcome =
  | { requestInput: Parameters<typeof createBotRequestCore>[1]; replyPayload: BotReplyPayload }
  | { replyOnly: { type: string }; replyPayload: BotReplyPayload };

export interface BotProcessResult {
  eventId: string;
  requestId?: string;
  status: string;
}

function normalizeChannel(value: unknown): BotChannel {
  const channel = typeof value === "string" ? value.trim().toUpperCase() : "";
  if (!CHANNELS.has(channel)) throw new AppError("channel không hợp lệ", 400);
  return channel as BotChannel;
}

function normalizeText(value: unknown): string {
  const text = typeof value === "string" ? value.normalize("NFKC").trim() : "";
  if (!text) throw new AppError("Nội dung tin nhắn không được để trống", 400);
  return text.slice(0, 2000);
}

function eventIdPart(value: unknown): string {
  if (typeof value === "string") return value.trim();
  if (typeof value === "number") {
    if (!Number.isSafeInteger(value)) throw new AppError("externalEventId numeric value must be a safe integer or sent as string", 400);
    return String(value);
  }
  return "";
}

function normalizeInbound(raw: unknown, expectedChannel: BotChannel): NormalizedInbound {
  if (!raw || typeof raw !== "object") throw new AppError("Invalid bot payload", 400);
  const body = raw as Record<string, unknown>;
  const sender = body.sender && typeof body.sender === "object" ? body.sender as Record<string, unknown> : {};
  const message = body.message && typeof body.message === "object" ? body.message as Record<string, unknown> : {};
  const channel = normalizeChannel(body.channel ?? expectedChannel);
  if (channel !== expectedChannel) throw new AppError("channel mismatch", 400);

  const senderId = String(body.senderId ?? body.userId ?? body.fromUserId ?? sender.id ?? "").trim();
  if (!senderId) throw new AppError("senderId required", 400);
  const conversationId = typeof body.conversationId === "string" ? body.conversationId.trim() : "";
  if (channel === "TEAMS" && !conversationId) throw new AppError("conversationId required", 400);
  // N8N uses conversationId optionally (for threading) but doesn't require it
  const oaId = typeof body.oaId === "string" ? body.oaId.trim()
    : typeof body.oa_id === "string" || typeof body.oa_id === "number" ? String(body.oa_id).trim()
      : "";
  if (channel === "ZALO" && !oaId) throw new AppError("oaId required", 400);
  const rawExternalEventId = eventIdPart(body.externalEventId) || eventIdPart(message.msg_id) || eventIdPart(body.event_id);
  if (!rawExternalEventId) throw new AppError("externalEventId required", 400);
  const eventScope = channel === "ZALO" ? `${oaId}:${senderId}` : conversationId;
  const externalEventId = crypto
    .createHash("sha256")
    .update(JSON.stringify([channel, eventScope, rawExternalEventId]))
    .digest("hex");

  return {
    channel,
    senderId,
    email: typeof body.email === "string" ? body.email.trim().toLowerCase() : null,
    displayName: typeof body.displayName === "string" ? body.displayName.trim() : null,
    text: normalizeText(body.text ?? message.text ?? body.message),
    conversationId: conversationId || null,
    externalEventId,
    oaId: oaId || null,
  };
}

function messageHash(msg: NormalizedInbound): string {
  return crypto.createHash("sha256")
    .update(`${msg.channel}\0${msg.senderId}\0${msg.text.trim().toLowerCase()}`)
    .digest("hex");
}

function identityExternalId(msg: NormalizedInbound): string {
  if (msg.channel !== "ZALO") return msg.senderId;
  if (!msg.oaId) throw new AppError("oaId required", 400);
  return crypto
    .createHash("sha256")
    .update(JSON.stringify([msg.channel, msg.oaId, msg.senderId]))
    .digest("hex");
}

function truncateError(err: unknown): string {
  return (err instanceof Error ? err.message : String(err)).slice(0, 500);
}

function otpPepper(): Buffer {
  const raw = process.env.BOT_ZALO_OTP_PEPPER?.trim() ?? "";
  if (!/^[a-f0-9]{64}$/i.test(raw)) throw new Error("BOT_ZALO_OTP_PEPPER must be a 32-byte hex secret");
  return Buffer.from(raw, "hex");
}

function otpHash(channel: string, externalId: string, code: string): string {
  return crypto.createHmac("sha256", otpPepper()).update(`${channel}:${externalId}:${code}`).digest("hex");
}

function makeOtpCode(): string {
  return String(crypto.randomInt(0, 1_000_000)).padStart(6, "0");
}

async function sendOtpEmail(email: string, code: string): Promise<void> {
  const html = emailLayout({
    badge: "MÃ XÁC THỰC",
    badgeStyle: "background:#DCFCE7;color:#166534;",
    bodyHtml: `
      <div style="text-align:center;margin-bottom:24px;">
        <h2 style="margin:0 0 8px;font-size:20px;font-weight:700;color:#1E293B;">Xác thực Chatbot EMS</h2>
        <p style="margin:0;font-size:14px;color:#64748B;">Sử dụng mã OTP bên dưới để hoàn tất xác thực tài khoản của bạn:</p>
      </div>

      <div style="text-align:center;background:#F8FAFC;border:2px dashed #CBD5E1;border-radius:12px;padding:24px 32px;margin-bottom:24px;">
        <div style="font-size:32px;font-weight:800;letter-spacing:6px;color:#16315E;font-family:monospace;">${code}</div>
        <p style="margin:8px 0 0;font-size:12px;color:#94A3B8;">Mã xác thực có hiệu lực trong <strong>10 phút</strong></p>
      </div>

      <p style="margin:0;font-size:12px;color:#94A3B8;text-align:center;line-height:1.6;">
        Nếu bạn không thực hiện yêu cầu này, vui lòng bỏ qua email hoặc liên hệ với bộ phận IT.
      </p>
    `,
  });
  await sendEmail(email, "[EMS] Mã xác thực chatbot", html);
}

async function consumeBotRateLimit(msg: NormalizedInbound, eventId: string): Promise<void> {
  const key = `bot:rl:${msg.channel}:${crypto.createHash("sha256").update(identityExternalId(msg)).digest("hex").slice(0, 24)}`;
  const eventKey = `bot:rl:event:${eventId}`;
  try {
    const count = Number(await redis.eval(
      `
      if redis.call("EXISTS", KEYS[2]) == 1 then
        local decision = redis.call("GET", KEYS[2])
        if decision == "ok" then
          return -1
        end
        return -2
      end
      local c = redis.call("INCR", KEYS[1])
      if c == 1 or redis.call("TTL", KEYS[1]) < 0 then
        redis.call("EXPIRE", KEYS[1], ARGV[1])
      end
      if c <= tonumber(ARGV[2]) then
        redis.call("SET", KEYS[2], "ok", "EX", ARGV[3])
      else
        redis.call("SET", KEYS[2], "limited", "EX", ARGV[3])
      end
      return c
      `,
      2,
      key,
      eventKey,
      String(BOT_RATE_LIMIT_WINDOW_SECONDS),
      String(BOT_RATE_LIMIT_MAX),
      String(BOT_RATE_LIMIT_EVENT_TTL_SECONDS)
    ));
    if (count === -2 || count > BOT_RATE_LIMIT_MAX) throw new AppError("Quá nhiều tin nhắn, vui lòng thử lại sau.", 429);
  } catch (err) {
    if (err instanceof AppError) throw err;
    logger.warn({ err }, "[Bot] Redis rate-limit failed closed");
    throw new AppError("Rate limit temporarily unavailable", 503);
  }
}

async function findMappedUser(msg: NormalizedInbound) {
  const externalId = identityExternalId(msg);
  const mapping = await prisma.botIdentityMapping.findUnique({
    where: { channel_externalId: { channel: msg.channel, externalId } },
    select: { userId: true },
  });
  if (mapping) return mapping.userId;

  if (msg.channel === "TEAMS" && msg.email) {
    try {
      const email = canonicalEmail(msg.email);
      if (!isAllowedInternalEmail(email)) return null;
      const user = await prisma.user.findUnique({ where: { email }, select: { id: true } });
      return user?.id ?? null;
    } catch {
      return null;
    }
  }

  return null;
}

async function startBind(msg: NormalizedInbound): Promise<BotOutcome> {
  const rawEmail = msg.text.replace(/^\/bind\s+/i, "").trim();
  const externalId = identityExternalId(msg);
  let email: string;
  try {
    email = canonicalEmail(rawEmail);
  } catch {
    return { replyOnly: { type: "bind_guidance" }, replyPayload: reply(msg, "Email không hợp lệ. Vui lòng nhập: /bind email@coteccons.vn") };
  }
  if (!isAllowedInternalEmail(email)) {
    return { replyOnly: { type: "bind_guidance" }, replyPayload: reply(msg, "Chỉ chấp nhận email nội bộ Coteccons/Unicons.") };
  }
  const user = await prisma.user.findUnique({ where: { email }, select: { id: true } });
  if (!user) {
    return { replyOnly: { type: "bind_guidance" }, replyPayload: reply(msg, "Không tìm thấy tài khoản nội bộ cho email này. Vui lòng đăng nhập portal trước hoặc liên hệ admin.") };
  }

  const code = makeOtpCode();
  await prisma.botBindPending.upsert({
    where: { channel_externalId: { channel: msg.channel, externalId } },
    update: {
      email,
      userId: user.id,
      codeHash: otpHash(msg.channel, externalId, code),
      attemptCount: 0,
      lastAttemptAt: null,
      expiresAt: new Date(Date.now() + OTP_TTL_MS),
    },
    create: {
      channel: msg.channel,
      externalId,
      email,
      userId: user.id,
      codeHash: otpHash(msg.channel, externalId, code),
      expiresAt: new Date(Date.now() + OTP_TTL_MS),
    },
  });
  await sendOtpEmail(email, code);
  return { replyOnly: { type: "bind_guidance" }, replyPayload: reply(msg, "Mã OTP đã được gửi qua email. Vui lòng nhập /verify 123456 trong 10 phút.") };
}

async function verifyBind(msg: NormalizedInbound): Promise<BotOutcome> {
  const code = msg.text.replace(/^\/verify\s+/i, "").trim();
  const externalId = identityExternalId(msg);
  if (!/^\d{6}$/.test(code)) {
    return { replyOnly: { type: "bind_guidance" }, replyPayload: reply(msg, "Mã OTP phải gồm 6 chữ số. Ví dụ: /verify 123456") };
  }
  const pending = await prisma.botBindPending.findUnique({
    where: { channel_externalId: { channel: msg.channel, externalId } },
  });
  const now = new Date();
  if (!pending || pending.expiresAt.getTime() <= now.getTime()) {
    return { replyOnly: { type: "bind_guidance" }, replyPayload: reply(msg, "Mã OTP không tồn tại hoặc đã hết hạn. Vui lòng nhập lại /bind email@coteccons.vn") };
  }
  const consumed = await prisma.botBindPending.updateMany({
    where: { id: pending.id, attemptCount: { lt: OTP_MAX_ATTEMPTS }, expiresAt: { gt: now } },
    data: { attemptCount: { increment: 1 }, lastAttemptAt: now },
  });
  if (consumed.count === 0) {
    return { replyOnly: { type: "bind_guidance" }, replyPayload: reply(msg, "Bạn đã nhập sai quá số lần cho phép. Vui lòng nhập lại /bind email@coteccons.vn") };
  }
  if (pending.codeHash !== otpHash(msg.channel, externalId, code)) {
    return { replyOnly: { type: "bind_guidance" }, replyPayload: reply(msg, "Mã OTP chưa đúng. Vui lòng kiểm tra lại email.") };
  }

  const bound = await prisma.$transaction(async (tx) => {
    const deleted = await tx.botBindPending.deleteMany({ where: { id: pending.id, expiresAt: { gt: now } } });
    if (deleted.count === 0) return false;
    await tx.botIdentityMapping.upsert({
      where: { channel_externalId: { channel: pending.channel, externalId: pending.externalId } },
      update: { userId: pending.userId, verifiedAt: new Date() },
      create: {
        channel: pending.channel,
        externalId: pending.externalId,
        userId: pending.userId,
        verifiedAt: new Date(),
      },
    });
    return true;
  });
  if (!bound) {
    return { replyOnly: { type: "bind_guidance" }, replyPayload: reply(msg, "Mã OTP không tồn tại hoặc đã hết hạn. Vui lòng nhập lại /bind email@coteccons.vn") };
  }
  return { replyOnly: { type: "bind_success" }, replyPayload: reply(msg, "Đã liên kết thành công. Bây giờ bạn có thể gửi yêu cầu IT.") };
}

function reply(msg: NormalizedInbound, replyText: string): BotReplyPayload {
  return {
    replyText,
    conversationId: msg.conversationId ?? null,
    replyTo: msg.channel === "ZALO" ? msg.senderId : null,
  };
}

const STATUS_LABELS: Record<string, string> = {
  OPEN: "Mới tạo",
  IN_PROGRESS: "Đang xử lý",
  ON_HOLD: "Tạm dừng",
  RESOLVED: "Đã giải quyết",
  CLOSED: "Đã đóng",
  CANCELLED: "Đã hủy",
};

function formatDate(d: Date): string {
  return d.toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
}

function formatSlaRemaining(deadline: Date | null): string {
  if (!deadline) return "N/A";
  const ms = deadline.getTime() - Date.now();
  if (ms <= 0) return "Đã quá hạn";
  const hours = Math.floor(ms / 3_600_000);
  const mins = Math.floor((ms % 3_600_000) / 60_000);
  return hours > 0 ? `còn ${hours}h${mins.toString().padStart(2, "0")}p` : `còn ${mins}p`;
}

async function handleStatusCommand(msg: NormalizedInbound, userId: string): Promise<BotOutcome> {
  const arg = msg.text.replace(/^\/status\s*/i, "").trim();

  if (!arg) {
    const latest = await prisma.request.findFirst({
      where: { requesterId: userId },
      orderBy: { createdAt: "desc" },
      select: { id: true, title: true, status: true, createdAt: true, slaDeadline: true, assignee: { select: { name: true } } },
    });
    if (!latest) return { replyOnly: { type: "status" }, replyPayload: reply(msg, "Bạn chưa có yêu cầu nào.") };
    const text = [
      `📋 Yêu cầu #${latest.id}`,
      `Tiêu đề: ${latest.title}`,
      `Trạng thái: ${STATUS_LABELS[latest.status] ?? latest.status}`,
      `Phụ trách: ${latest.assignee?.name ?? "Chưa phân công"}`,
      `SLA: ${formatSlaRemaining(latest.slaDeadline)}`,
      `Tạo lúc: ${formatDate(latest.createdAt)}`,
    ].join("\n");
    return { replyOnly: { type: "status" }, replyPayload: reply(msg, text) };
  }

  const request = await prisma.request.findUnique({
    where: { id: arg },
    select: { id: true, title: true, status: true, createdAt: true, slaDeadline: true, requesterId: true, publicRequesterEmail: true, assignee: { select: { name: true } }, department: { select: { displayName: true } } },
  });
  if (!request) return { replyOnly: { type: "status" }, replyPayload: reply(msg, `Không tìm thấy yêu cầu #${arg}.`) };
  if (request.requesterId !== userId) return { replyOnly: { type: "status" }, replyPayload: reply(msg, "Bạn không có quyền xem yêu cầu này.") };

  const text = [
    `📋 Yêu cầu #${request.id}`,
    `Tiêu đề: ${request.title}`,
    `Trạng thái: ${STATUS_LABELS[request.status] ?? request.status}`,
    `Phụ trách: ${request.assignee?.name ?? "Chưa phân công"}`,
    `Phòng ban: ${request.department?.displayName ?? "N/A"}`,
    `SLA: ${formatSlaRemaining(request.slaDeadline)}`,
    `Tạo lúc: ${formatDate(request.createdAt)}`,
  ].join("\n");
  return { replyOnly: { type: "status" }, replyPayload: reply(msg, text) };
}

async function handleListCommand(msg: NormalizedInbound, userId: string): Promise<BotOutcome> {
  const requests = await prisma.request.findMany({
    where: { requesterId: userId, status: { notIn: ["CLOSED"] } },
    orderBy: { createdAt: "desc" },
    take: 5,
    select: { id: true, title: true, status: true },
  });
  if (requests.length === 0) {
    return { replyOnly: { type: "list" }, replyPayload: reply(msg, "Bạn không có yêu cầu đang mở.") };
  }
  const lines = requests.map((r, i) => `${i + 1}. #${r.id} — ${r.title.slice(0, 50)} [${STATUS_LABELS[r.status] ?? r.status}]`);
  const text = "Yêu cầu đang mở của bạn:\n" + lines.join("\n");
  return { replyOnly: { type: "list" }, replyPayload: reply(msg, text) };
}

async function handleCancelCommand(msg: NormalizedInbound, userId: string): Promise<BotOutcome> {
  const arg = msg.text.replace(/^\/cancel\s*/i, "").trim();
  if (!arg) return { replyOnly: { type: "cancel" }, replyPayload: reply(msg, "Vui lòng nhập mã yêu cầu: /cancel <mã>") };

  const request = await prisma.request.findUnique({
    where: { id: arg },
    select: { id: true, status: true, requesterId: true, title: true },
  });
  if (!request) return { replyOnly: { type: "cancel" }, replyPayload: reply(msg, `Không tìm thấy yêu cầu #${arg}.`) };
  if (request.requesterId !== userId) return { replyOnly: { type: "cancel" }, replyPayload: reply(msg, "Bạn không có quyền hủy yêu cầu này.") };
  if (request.status !== "OPEN") {
    return { replyOnly: { type: "cancel" }, replyPayload: reply(msg, `Yêu cầu #${arg} đang ở trạng thái "${STATUS_LABELS[request.status] ?? request.status}", chỉ có thể hủy yêu cầu đang Mở.`) };
  }

  await prisma.request.update({ where: { id: arg }, data: { status: "CLOSED" } });
  return { replyOnly: { type: "cancel" }, replyPayload: reply(msg, `Đã hủy yêu cầu #${arg} — "${request.title}".`) };
}

async function handleDetailCommand(msg: NormalizedInbound, userId: string): Promise<BotOutcome> {
  const arg = msg.text.replace(/^\/detail\s*/i, "").trim();
  if (!arg) return { replyOnly: { type: "detail" }, replyPayload: reply(msg, "Vui lòng nhập mã yêu cầu: /detail <mã>") };

  const request = await prisma.request.findUnique({
    where: { id: arg },
    select: {
      id: true, title: true, description: true, status: true, category: true, priority: true,
      createdAt: true, updatedAt: true, completedAt: true, slaDeadline: true,
      requesterId: true, publicRequesterEmail: true,
      assignee: { select: { name: true } },
      department: { select: { displayName: true } },
      steps: { select: { order: true, title: true, status: true, assignee: { select: { name: true } } }, orderBy: { order: "asc" as const }, take: 10 },
    },
  });
  if (!request) return { replyOnly: { type: "detail" }, replyPayload: reply(msg, `Không tìm thấy yêu cầu #${arg}.`) };
  if (request.requesterId !== userId) return { replyOnly: { type: "detail" }, replyPayload: reply(msg, "Bạn không có quyền xem yêu cầu này.") };

  const lines = [
    `📋 Chi tiết yêu cầu #${request.id}`,
    `Tiêu đề: ${request.title}`,
    `Mô tả: ${request.description.slice(0, 200)}`,
    `Trạng thái: ${STATUS_LABELS[request.status] ?? request.status}`,
    `Danh mục: ${request.category} | Ưu tiên: ${request.priority}`,
    `Phụ trách: ${request.assignee?.name ?? "Chưa phân công"}`,
    `Phòng ban: ${request.department?.displayName ?? "N/A"}`,
    `SLA: ${formatSlaRemaining(request.slaDeadline)}`,
    `Tạo: ${formatDate(request.createdAt)} | Cập nhật: ${formatDate(request.updatedAt)}`,
  ];
  if (request.completedAt) lines.push(`Hoàn thành: ${formatDate(request.completedAt)}`);
  if (request.steps.length > 0) {
    lines.push("--- Luồng xử lý ---");
    for (const s of request.steps) {
      const stepStatus = s.status === "COMPLETED" ? "✅" : s.status === "ACTIVE" ? "🔄" : "⏳";
      lines.push(`${stepStatus} Bước ${s.order}: ${s.title} — ${s.assignee?.name ?? "chưa giao"}`);
    }
  }
  return { replyOnly: { type: "detail" }, replyPayload: reply(msg, lines.join("\n")) };
}

async function handleReopenCommand(msg: NormalizedInbound, userId: string): Promise<BotOutcome> {
  const arg = msg.text.replace(/^\/reopen\s*/i, "").trim();
  if (!arg) return { replyOnly: { type: "reopen" }, replyPayload: reply(msg, "Vui lòng nhập mã yêu cầu: /reopen <mã>") };

  const request = await prisma.request.findUnique({
    where: { id: arg },
    select: { id: true, status: true, requesterId: true, title: true, assigneeId: true },
  });
  if (!request) return { replyOnly: { type: "reopen" }, replyPayload: reply(msg, `Không tìm thấy yêu cầu #${arg}.`) };
  if (request.requesterId !== userId) return { replyOnly: { type: "reopen" }, replyPayload: reply(msg, "Bạn không có quyền mở lại yêu cầu này.") };
  if (request.status !== "RESOLVED") {
    return { replyOnly: { type: "reopen" }, replyPayload: reply(msg, `Yêu cầu #${arg} đang ở trạng thái "${STATUS_LABELS[request.status] ?? request.status}", chỉ có thể mở lại yêu cầu đã giải quyết.`) };
  }

  await prisma.request.update({ where: { id: arg }, data: { status: "IN_PROGRESS", completedAt: null } });
  return { replyOnly: { type: "reopen" }, replyPayload: reply(msg, `Đã mở lại yêu cầu #${arg} — "${request.title}". Yêu cầu sẽ được xử lý tiếp.`) };
}

async function handleRateCommand(msg: NormalizedInbound, userId: string): Promise<BotOutcome> {
  const args = msg.text.replace(/^\/rate\s*/i, "").trim().split(/\s+/);
  const requestId = args[0];
  const scoreStr = args[1];
  const comment = args.slice(2).join(" ").trim() || undefined;

  if (!requestId || !scoreStr) {
    return { replyOnly: { type: "rate" }, replyPayload: reply(msg, "Cú pháp: /rate <mã yêu cầu> <1-5> [nhận xét]\nVí dụ: /rate abc123 5 Xử lý nhanh, cảm ơn IT!") };
  }

  const score = parseInt(scoreStr, 10);
  if (!Number.isInteger(score) || score < 1 || score > 5) {
    return { replyOnly: { type: "rate" }, replyPayload: reply(msg, "Điểm đánh giá phải từ 1 đến 5.") };
  }

  const request = await prisma.request.findUnique({
    where: { id: requestId },
    select: { id: true, status: true, requesterId: true },
  });
  if (!request) return { replyOnly: { type: "rate" }, replyPayload: reply(msg, `Không tìm thấy yêu cầu #${requestId}.`) };
  if (request.requesterId !== userId) return { replyOnly: { type: "rate" }, replyPayload: reply(msg, "Bạn không có quyền đánh giá yêu cầu này.") };
  if (request.status !== "RESOLVED" && request.status !== "CLOSED") {
    return { replyOnly: { type: "rate" }, replyPayload: reply(msg, `Yêu cầu #${requestId} chưa được giải quyết, không thể đánh giá.`) };
  }

  await prisma.csatResponse.upsert({
    where: { requestId },
    create: { requestId, score, comment: comment ?? null },
    update: { score, comment: comment ?? null },
  });

  const stars = "⭐".repeat(score);
  return { replyOnly: { type: "rate" }, replyPayload: reply(msg, `Cảm ơn bạn đã đánh giá ${stars} (${score}/5) cho yêu cầu #${requestId}.${comment ? `\nNhận xét: "${comment}"` : ""}`) };
}

async function findLastRequestForConversation(msg: NormalizedInbound, userId: string): Promise<string | null> {
  if (!msg.conversationId) return null;
  const event = await prisma.botInboundEvent.findFirst({
    where: { channel: msg.channel, senderId: msg.senderId, request: { isNot: null } },
    orderBy: { receivedAt: "desc" },
    select: { request: { select: { id: true, requesterId: true, status: true } } },
  });
  if (!event?.request) return null;
  if (event.request.requesterId !== userId) return null;
  if (event.request.status === "CLOSED") return null;
  return event.request.id;
}

const HELP_TEXT_MAPPED = [
  "Lệnh bot IT Portal:",
  "/status [mã] — Xem trạng thái yêu cầu (bỏ mã = yêu cầu mới nhất)",
  "/list — Liệt kê yêu cầu đang mở",
  "/detail <mã> — Xem chi tiết + luồng xử lý",
  "/cancel <mã> — Hủy yêu cầu đang mở",
  "/reopen <mã> — Mở lại yêu cầu đã giải quyết",
  "/rate <mã> <1-5> [nhận xét] — Đánh giá sau khi yêu cầu được giải quyết",
  "Gửi tin nhắn bất kỳ để tạo yêu cầu IT mới.",
  "Reply tin nhắn bot để thêm ghi chú vào yêu cầu gần nhất.",
].join("\n");

const HELP_TEXT_UNMAPPED = "Gửi mô tả sự cố để tạo yêu cầu IT.\nZalo lần đầu dùng: /bind email@coteccons.vn";

function isCommand(text: string): boolean {
  return /^\/(help|status|list|cancel|detail|reopen|rate|bind|verify)\b/i.test(text);
}

async function buildOutcome(msg: NormalizedInbound, eventId: string): Promise<BotOutcome> {
  const lower = msg.text.toLowerCase();
  if (lower === "help" || lower === "/help") {
    const userId = await findMappedUser(msg);
    const helpText = userId ? HELP_TEXT_MAPPED : HELP_TEXT_UNMAPPED;
    return { replyOnly: { type: "ignored" }, replyPayload: reply(msg, helpText) };
  }
  if (/^\/bind\s+/i.test(msg.text)) return startBind(msg);
  if (/^\/verify\s+/i.test(msg.text)) return verifyBind(msg);

  const userId = await findMappedUser(msg);
  if (msg.channel === "ZALO" && !userId) {
    return { replyOnly: { type: "bind_guidance" }, replyPayload: reply(msg, "Vui lòng liên kết email nội bộ trước: /bind email@coteccons.vn") };
  }

  if (userId) {
    if (/^\/status\b/i.test(msg.text)) return handleStatusCommand(msg, userId);
    if (/^\/list\b/i.test(lower)) return handleListCommand(msg, userId);
    if (/^\/cancel\b/i.test(msg.text)) return handleCancelCommand(msg, userId);
    if (/^\/detail\b/i.test(msg.text)) return handleDetailCommand(msg, userId);
    if (/^\/reopen\b/i.test(msg.text)) return handleReopenCommand(msg, userId);
    if (/^\/rate\b/i.test(msg.text)) return handleRateCommand(msg, userId);

    if (!isCommand(msg.text)) {
      const lastRequestId = await findLastRequestForConversation(msg, userId);
      if (lastRequestId) {
        try {
          await createComment(lastRequestId, userId, "USER", null, msg.text, false);
          return { replyOnly: { type: "comment_added" }, replyPayload: reply(msg, `Đã thêm ghi chú vào yêu cầu #${lastRequestId}.`) };
        } catch (err) {
          logger.warn({ err, requestId: lastRequestId }, "[Bot] comment add failed, creating new request");
        }
      }
    }

    return {
      requestInput: {
        source: msg.channel === "TEAMS" ? "TEAMS" : msg.channel === "N8N" ? "N8N" : "ZALO",
        requesterId: userId,
        description: msg.text,
        botInboundEventId: eventId,
      },
      replyPayload: reply(msg, "Đang tạo yêu cầu IT từ tin nhắn của bạn..."),
    };
  }

  const publicEmail = msg.email ? (() => {
    try {
      const email = canonicalEmail(msg.email ?? "");
      return isAllowedInternalEmail(email) ? email : null;
    } catch {
      return null;
    }
  })() : null;

  return {
    requestInput: {
      source: "TEAMS_PUBLIC",
      publicRequesterEmail: publicEmail,
      publicRequesterName: msg.displayName ?? publicEmail ?? "Teams requester",
      description: msg.text,
      botInboundEventId: eventId,
    },
    replyPayload: reply(msg, "Đang tạo yêu cầu IT từ tin nhắn Teams của bạn..."),
  };
}

function isUniqueConflict(err: unknown) {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002";
}

async function findExistingEvent(msg: NormalizedInbound) {
  return prisma.botInboundEvent.findFirst({
    where: { channel: msg.channel, externalEventId: msg.externalEventId },
  });
}

async function consumeRateLimitForEvent(eventId: string, msg: NormalizedInbound): Promise<boolean> {
  const now = new Date();
  const processorId = crypto.randomUUID();
  const claimed = await prisma.botInboundEvent.updateMany({
    where: {
      id: eventId,
      OR: [
        { status: "rate_limit_pending" },
        { status: "rate_limit_checking", leaseUntil: { lt: now } },
      ],
    },
    data: { status: "rate_limit_checking", processorId, leaseUntil: new Date(Date.now() + BOT_EVENT_LEASE_MS) },
  });
  if (claimed.count === 0) return false;
  try {
    await consumeBotRateLimit(msg, eventId);
    const updated = await prisma.botInboundEvent.updateMany({
      where: { id: eventId, status: "rate_limit_checking", processorId },
      data: { status: "received", lastError: null, processorId: null, leaseUntil: null },
    });
    return updated.count > 0;
  } catch (err) {
    const retryable = !(err instanceof AppError) || err.status !== 429;
    await prisma.botInboundEvent.updateMany({
      where: { id: eventId, status: "rate_limit_checking", processorId },
      data: {
        status: retryable ? "rate_limit_pending" : "rate_limited",
        lastError: truncateError(err),
        processorId: null,
        leaseUntil: null,
      },
    });
    throw err;
  }
}

export async function processBotRateLimitGateById(eventId: string): Promise<BotProcessResult> {
  const event = await prisma.botInboundEvent.findUnique({ where: { id: eventId } });
  if (!event) throw new AppError("Bot event not found", 404);
  const msg = normalizeInbound(event.payload, normalizeChannel(event.channel));
  const ready = await consumeRateLimitForEvent(eventId, msg);
  if (!ready) return { eventId, status: "rate_limit_checking" };
  return processBotEventById(eventId);
}

async function handleDuplicateEvent(eventId: string, msg: NormalizedInbound): Promise<BotProcessResult> {
  const event = await prisma.botInboundEvent.findUnique({
    where: { id: eventId },
    select: { status: true, leaseUntil: true, attemptCount: true },
  });
  if (event?.status === "rate_limited") return { eventId, status: "rate_limited" };
  if (event?.status === "rate_limit_pending" || event?.status === "rate_limit_checking") {
    const ready = await consumeRateLimitForEvent(eventId, msg);
    if (!ready) return { eventId, status: "duplicate" };
    return processBotEventById(eventId);
  }
  if (event?.status === "received" || event?.status === "error") {
    return processBotEventById(eventId);
  }
  if (event?.status === "processing" && event.leaseUntil && event.leaseUntil.getTime() < Date.now()) {
    const reclaimed = await prisma.botInboundEvent.updateMany({
      where: { id: eventId, status: "processing", leaseUntil: { lt: new Date() }, attemptCount: { lt: MAX_BOT_EVENT_ATTEMPTS } },
      data: { status: "error", processorId: null, leaseUntil: null },
    });
    if (reclaimed.count > 0) return processBotEventById(eventId);
  }
  const request = await prisma.request.findUnique({ where: { botInboundEventId: eventId }, select: { id: true } });
  const sideEffect = await prisma.botSideEffect.findUnique({ where: { idempotencyKey: `bot_reply:${eventId}` }, select: { id: true, status: true } });
  if (sideEffect?.status === "pending") await safeEnqueue(sideEffect.id);
  return { eventId, requestId: request?.id, status: "duplicate" };
}

async function markProcessingFailure(eventId: string, processorId: string, err: unknown) {
  const event = await prisma.botInboundEvent.findUnique({ where: { id: eventId }, select: { attemptCount: true } });
  const exhausted = (event?.attemptCount ?? MAX_BOT_EVENT_ATTEMPTS) >= MAX_BOT_EVENT_ATTEMPTS;
  await prisma.botInboundEvent.updateMany({
    where: { id: eventId, status: "processing", processorId },
    data: {
      status: exhausted ? "failed" : "error",
      lastError: truncateError(err),
      processorId: null,
      leaseUntil: null,
    },
  });
}

export async function safeEnqueue(sideEffectId: string): Promise<boolean> {
  const effect = await prisma.botSideEffect.findUnique({
    where: { id: sideEffectId },
    select: { id: true, status: true, attempts: true },
  });
  if (!effect || effect.status !== "pending") return true;
  const jobId = `${sideEffectId}:attempt:${effect.attempts + 1}`;
  try {
    await botReplyQueue.add("bot_reply", { sideEffectId }, {
      jobId,
      attempts: 1,
      removeOnComplete: true,
      removeOnFail: true,
    });
    return true;
  } catch (err) {
    if (err instanceof Error && /(?:already exists|duplicat)/i.test(err.message)) return true;
    logger.warn({ err, sideEffectId }, "[Bot] enqueue failed; reconciler will retry");
    return false;
  }
}

export async function processBotEventById(eventId: string): Promise<BotProcessResult> {
  const event = await prisma.botInboundEvent.findUnique({ where: { id: eventId } });
  if (!event) throw new AppError("Bot event not found", 404);
  const msg = normalizeInbound(event.payload, normalizeChannel(event.channel));
  const processorId = crypto.randomUUID();
  const claimed = await prisma.botInboundEvent.updateMany({
    where: {
      id: event.id,
      status: { in: ["received", "error"] },
      attemptCount: { lt: MAX_BOT_EVENT_ATTEMPTS },
    },
    data: {
      status: "processing",
      attemptCount: { increment: 1 },
      processingStartedAt: new Date(),
      processorId,
      leaseUntil: new Date(Date.now() + BOT_EVENT_LEASE_MS),
    },
  });
  if (claimed.count === 0) return { eventId: event.id, status: "processing" };

  try {
    const outcome = await buildOutcome(msg, event.id);
    const outcomeCreatesRequest = "requestInput" in outcome;
    const replyOnlyType = outcomeCreatesRequest ? null : outcome.replyOnly.type;
    const result = await prisma.$transaction(async (tx) => {
      const request = outcomeCreatesRequest
        ? await createBotRequestCore(tx, outcome.requestInput)
        : null;
      const replyText = request
        ? `Đã tạo yêu cầu #${request.id}. Theo dõi tại portal.`
        : outcome.replyPayload.replyText;
      const sideEffect = await tx.botSideEffect.upsert({
        where: { idempotencyKey: `bot_reply:${event.id}` },
        create: {
          idempotencyKey: `bot_reply:${event.id}`,
          requestId: request?.id ?? null,
          channel: msg.channel,
          type: request ? "request_created" : replyOnlyType ?? "ignored",
          payload: { ...outcome.replyPayload, replyText },
          status: "pending",
        },
        update: {},
      });
      const updated = await tx.botInboundEvent.updateMany({
        where: { id: event.id, status: "processing", processorId },
        data: {
          status: request ? "created" : "ignored",
          processorId: null,
          leaseUntil: null,
        },
      });
      if (updated.count === 0) throw new Error("Lost bot event lease");
      return { request, sideEffect };
    });

    if (result.request) {
      try {
        scheduleRequestPostCreateHooks(result.request, "botRequest");
      } catch (err) {
        logger.warn({ err, requestId: result.request.id, eventId: event.id }, "[Bot] post-create hooks failed after commit");
      }
    }
    await safeEnqueue(result.sideEffect.id).catch((err) => {
      logger.warn({ err, sideEffectId: result.sideEffect.id, eventId: event.id }, "[Bot] reply enqueue failed after commit");
      return false;
    });
    return { eventId: event.id, requestId: result.request?.id, status: result.request ? "created" : "ignored" };
  } catch (err) {
    await markProcessingFailure(event.id, processorId, err);
    throw err;
  }
}

export async function processBotPayload(raw: unknown, expectedChannel: BotChannel): Promise<BotProcessResult> {
  const msg = normalizeInbound(raw, expectedChannel);
  const hash = messageHash(msg);

  const existing = await findExistingEvent(msg);
  if (existing) return handleDuplicateEvent(existing.id, msg);

  let event;
  try {
    event = await prisma.botInboundEvent.create({
      data: {
        channel: msg.channel,
        externalEventId: msg.externalEventId,
        messageHash: hash,
        senderId: msg.senderId,
        payload: msg as unknown as Prisma.InputJsonValue,
        status: "rate_limit_pending",
      },
    });
  } catch (err) {
    if (isUniqueConflict(err)) {
      const duplicate = await findExistingEvent(msg);
      if (duplicate) return handleDuplicateEvent(duplicate.id, msg);
    }
    throw err;
  }

  const ready = await consumeRateLimitForEvent(event.id, msg);
  if (!ready) return { eventId: event.id, status: "rate_limit_pending" };

  return processBotEventById(event.id);
}
