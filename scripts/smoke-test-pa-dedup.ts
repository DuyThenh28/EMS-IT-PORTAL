import crypto from "crypto";

const url = process.env.BOT_TEAMS_REPLY_WEBHOOK_URL;
const secret = process.env.BOT_TEAMS_REPLY_WEBHOOK_SECRET;

if (!url || !secret) {
  throw new Error("BOT_TEAMS_REPLY_WEBHOOK_URL and BOT_TEAMS_REPLY_WEBHOOK_SECRET are required");
}

function sign(timestamp: string, rawBody: string) {
  return `sha256=${crypto.createHmac("sha256", secret!).update(`${timestamp}.${rawBody}`).digest("hex")}`;
}

async function post(clientTraceId: string) {
  const rawBody = JSON.stringify({
    clientTraceId,
    conversationId: process.env.BOT_TEAMS_SMOKE_CONVERSATION_ID ?? "smoke-test-conversation",
    replyText: `[SMOKE TEST ${clientTraceId}]`,
  });
  const timestamp = String(Date.now());
  const res = await fetch(url!, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Bot-Reply-Timestamp": timestamp,
      "X-Bot-Reply-Signature": sign(timestamp, rawBody),
    },
    body: rawBody,
  });
  const text = await res.text().catch(() => "");
  return { status: res.status, text };
}

async function main() {
  const clientTraceId = `smoke-${crypto.randomUUID()}`;
  const first = await post(clientTraceId);
  const second = await post(clientTraceId);
  console.log(JSON.stringify({ clientTraceId, first, second }, null, 2));
  if (first.status >= 300 || second.status >= 300) process.exitCode = 1;
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
