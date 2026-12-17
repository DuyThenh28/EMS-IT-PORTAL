const crypto = require("crypto");
const path = require("path");

const repoRoot = path.resolve(__dirname, "..");

function loadEnvFile(file) {
  const fs = require("fs");
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) continue;
    const idx = trimmed.indexOf("=");
    const key = trimmed.slice(0, idx).trim();
    const value = trimmed.slice(idx + 1).trim().replace(/^"(.*)"$/, "$1");
    if (key && process.env[key] === undefined) process.env[key] = value;
  }
}

loadEnvFile(path.join(repoRoot, "packages/api/.env"));
loadEnvFile(path.join(repoRoot, ".env"));

const apiBaseUrl = process.env.BOT_SMOKE_API_BASE_URL || `http://127.0.0.1:${process.env.PORT || "3002"}`;
const normalizedApiBaseUrl = apiBaseUrl.replace(/\/+$/, "");

if (process.env.BOT_SMOKE_ALLOW_LOCAL_DEFAULTS === "true" || process.argv.includes("--allow-local-defaults")) {
  const defaults = {
    BOT_TEAMS_INBOUND_WEBHOOK_SECRET: "dev-teams-inbound-secret-local-only",
    BOT_ZALO_APP_ID: "dev-app",
    BOT_ZALO_APP_SECRET: "dev-zalo-app-secret-local-only",
    BOT_ZALO_OA_ID: "dev-oa",
  };
  for (const [key, value] of Object.entries(defaults)) {
    if (!process.env[key]) process.env[key] = value;
  }
}

const teamsSecret = process.env.BOT_TEAMS_INBOUND_WEBHOOK_SECRET;
const zaloAppId = process.env.BOT_ZALO_APP_ID;
const zaloSecret = process.env.BOT_ZALO_APP_SECRET;
const zaloOaId = process.env.BOT_ZALO_OA_ID || "dev-oa";

if (!teamsSecret) throw new Error("BOT_TEAMS_INBOUND_WEBHOOK_SECRET is required");
if (!zaloAppId || !zaloSecret) throw new Error("BOT_ZALO_APP_ID and BOT_ZALO_APP_SECRET are required");

function sha256(value) {
  return crypto.createHash("sha256").update(value).digest("hex");
}

function eventHash(channel, scope, rawExternalEventId) {
  return sha256(JSON.stringify([channel, scope, rawExternalEventId]));
}

function teamsSignature(timestamp, rawBody) {
  return `sha256=${crypto.createHmac("sha256", teamsSecret).update(`${timestamp}.${rawBody}`).digest("hex")}`;
}

function zaloSignature(timestamp, rawBody) {
  return `sha256=${sha256(`${zaloAppId}${rawBody}${timestamp}${zaloSecret}`)}`;
}

async function postJson(path, rawBody, headers) {
  const res = await fetch(`${normalizedApiBaseUrl}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: rawBody,
  });
  const text = await res.text();
  let body = text;
  try {
    body = JSON.parse(text);
  } catch {
    // Keep raw text for non-JSON failures.
  }
  return { status: res.status, body };
}

async function findEvent(channel, externalEventId) {
  let PrismaClient;
  try {
    ({ PrismaClient } = require("@prisma/client"));
  } catch {
    ({ PrismaClient } = require("../packages/api/node_modules/@prisma/client"));
  }
  const prisma = new PrismaClient();
  try {
    const event = await prisma.botInboundEvent.findUnique({
      where: { channel_externalEventId: { channel, externalEventId } },
      select: {
        id: true,
        channel: true,
        status: true,
        attemptCount: true,
        lastError: true,
        request: { select: { id: true, source: true, title: true } },
      },
    });
    const sideEffect = event ? await prisma.botSideEffect.findUnique({
      where: { idempotencyKey: `bot_reply:${event.id}` },
      select: { id: true, channel: true, type: true, status: true, attempts: true, lastError: true },
    }) : null;
    return { event, sideEffect };
  } finally {
    await prisma.$disconnect();
  }
}

async function waitForEvent(channel, externalEventId, predicate, timeoutMs = 12_000) {
  const started = Date.now();
  let latest = null;
  while (Date.now() - started < timeoutMs) {
    latest = await findEvent(channel, externalEventId);
    if (predicate(latest)) return latest;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  return latest;
}

async function main() {
  const runId = crypto.randomUUID();
  const timestamp = String(Date.now());

  const teamsRawEventId = `smoke-teams-${runId}`;
  const teamsConversationId = `smoke-conversation-${runId}`;
  const teamsPayload = {
    channel: "TEAMS",
    senderId: `smoke-user-${runId}`,
    conversationId: teamsConversationId,
    externalEventId: teamsRawEventId,
    displayName: "Smoke Teams User",
    text: `Smoke Teams request ${runId}: laptop cannot connect VPN`,
  };
  const teamsRawBody = JSON.stringify(teamsPayload);
  const teamsHeaders = {
    "X-Bot-Timestamp": timestamp,
    "X-Bot-Signature": teamsSignature(timestamp, teamsRawBody),
  };

  const zaloRawEventId = `smoke-zalo-${runId}`;
  const zaloSenderId = `zalo-user-${runId}`;
  const zaloPayload = {
    channel: "ZALO",
    oa_id: zaloOaId,
    sender: { id: zaloSenderId },
    message: { text: "help", msg_id: zaloRawEventId },
    timestamp,
  };
  const zaloRawBody = JSON.stringify(zaloPayload);
  const zaloHeaders = {
    "X-ZEvent-Signature": zaloSignature(timestamp, zaloRawBody),
  };

  const firstTeams = await postJson("/api/bot/teams", teamsRawBody, teamsHeaders);
  const duplicateTeams = await postJson("/api/bot/teams", teamsRawBody, teamsHeaders);
  const invalidTeams = await postJson("/api/bot/teams", teamsRawBody, {
    "X-Bot-Timestamp": timestamp,
    "X-Bot-Signature": "sha256=" + "0".repeat(64),
  });

  const firstZalo = await postJson("/api/bot/zalo", zaloRawBody, zaloHeaders);
  const duplicateZalo = await postJson("/api/bot/zalo", zaloRawBody, zaloHeaders);
  const invalidZalo = await postJson("/api/bot/zalo", zaloRawBody, {
    "X-ZEvent-Signature": "sha256=" + "0".repeat(64),
  });

  const concurrentTeamsRawEventId = `smoke-teams-concurrent-${runId}`;
  const concurrentTeamsConversationId = `smoke-concurrent-conversation-${runId}`;
  const concurrentTeamsPayload = {
    ...teamsPayload,
    conversationId: concurrentTeamsConversationId,
    externalEventId: concurrentTeamsRawEventId,
    text: `Concurrent Teams smoke ${runId}`,
  };
  const concurrentTeamsRawBody = JSON.stringify(concurrentTeamsPayload);
  const concurrentTeamsHeaders = {
    "X-Bot-Timestamp": timestamp,
    "X-Bot-Signature": teamsSignature(timestamp, concurrentTeamsRawBody),
  };
  const concurrentTeams = await Promise.all([
    postJson("/api/bot/teams", concurrentTeamsRawBody, concurrentTeamsHeaders),
    postJson("/api/bot/teams", concurrentTeamsRawBody, concurrentTeamsHeaders),
  ]);

  const concurrentZaloRawEventId = `smoke-zalo-concurrent-${runId}`;
  const concurrentZaloPayload = {
    ...zaloPayload,
    event_id: concurrentZaloRawEventId,
    message: { text: "help", msg_id: concurrentZaloRawEventId },
  };
  const concurrentZaloRawBody = JSON.stringify(concurrentZaloPayload);
  const concurrentZaloHeaders = {
    "X-ZEvent-Signature": zaloSignature(timestamp, concurrentZaloRawBody),
  };
  const concurrentZalo = await Promise.all([
    postJson("/api/bot/zalo", concurrentZaloRawBody, concurrentZaloHeaders),
    postJson("/api/bot/zalo", concurrentZaloRawBody, concurrentZaloHeaders),
  ]);

  const teamsExternalEventId = eventHash("TEAMS", teamsConversationId, teamsRawEventId);
  const zaloExternalEventId = eventHash("ZALO", `${zaloOaId}:${zaloSenderId}`, zaloRawEventId);
  const teamsDb = await waitForEvent(
    "TEAMS",
    teamsExternalEventId,
    (db) => db?.event?.request && db?.sideEffect?.status === "sent"
  );
  const zaloDb = await waitForEvent(
    "ZALO",
    zaloExternalEventId,
    (db) => db?.event && db?.sideEffect
  );
  const concurrentTeamsDb = await waitForEvent(
    "TEAMS",
    eventHash("TEAMS", concurrentTeamsConversationId, concurrentTeamsRawEventId),
    (db) => db?.event?.request && db?.sideEffect?.status === "sent"
  );
  const concurrentZaloDb = await waitForEvent(
    "ZALO",
    eventHash("ZALO", `${zaloOaId}:${zaloSenderId}`, concurrentZaloRawEventId),
    (db) => db?.event && db?.sideEffect
  );

  const result = {
    runId,
    apiBaseUrl,
    http: { firstTeams, duplicateTeams, invalidTeams, firstZalo, duplicateZalo, invalidZalo, concurrentTeams, concurrentZalo },
    db: { teams: teamsDb, zalo: zaloDb, concurrentTeams: concurrentTeamsDb, concurrentZalo: concurrentZaloDb },
  };
  console.log(JSON.stringify(result, null, 2));

  if (firstTeams.status >= 300 || duplicateTeams.status >= 300 || invalidTeams.status !== 401) process.exitCode = 1;
  if (firstZalo.status >= 300 || duplicateZalo.status >= 300 || invalidZalo.status !== 401) process.exitCode = 1;
  if (concurrentTeams.some((res) => res.status >= 300) || concurrentZalo.some((res) => res.status >= 300)) process.exitCode = 1;
  if (!teamsDb?.event || !teamsDb.event.request || teamsDb.sideEffect?.status !== "sent") process.exitCode = 1;
  if (!zaloDb?.event || !zaloDb.sideEffect) process.exitCode = 1;
  if (!concurrentTeamsDb?.event || !concurrentTeamsDb.event.request || concurrentTeamsDb.sideEffect?.status !== "sent") process.exitCode = 1;
  if (!concurrentZaloDb?.event || !concurrentZaloDb.sideEffect) process.exitCode = 1;
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
