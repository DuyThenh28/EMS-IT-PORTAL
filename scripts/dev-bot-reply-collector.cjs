const crypto = require("crypto");
const http = require("http");
const fs = require("fs");
const path = require("path");

const port = Number(process.env.BOT_REPLY_COLLECTOR_PORT || "3999");
const secret = process.env.BOT_TEAMS_REPLY_WEBHOOK_SECRET || "";
const logPath = process.env.BOT_REPLY_COLLECTOR_LOG || path.join("test-results", "bot-reply-collector.jsonl");
const MAX_BODY_BYTES = 256 * 1024;

if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error("BOT_REPLY_COLLECTOR_PORT must be an integer from 1 to 65535");
}
if (!secret && process.env.BOT_REPLY_COLLECTOR_ALLOW_UNSIGNED !== "true") {
  throw new Error("BOT_TEAMS_REPLY_WEBHOOK_SECRET is required unless BOT_REPLY_COLLECTOR_ALLOW_UNSIGNED=true");
}

fs.mkdirSync(path.dirname(logPath), { recursive: true });

function sign(timestamp, rawBody) {
  return `sha256=${crypto.createHmac("sha256", secret).update(`${timestamp}.${rawBody}`).digest("hex")}`;
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    let settled = false;
    req.on("data", (chunk) => {
      if (settled) return;
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        settled = true;
        chunks.length = 0;
        reject(new Error("request body too large"));
        req.resume();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (!settled) {
        settled = true;
        resolve(Buffer.concat(chunks).toString("utf8"));
      }
    });
    req.on("error", (err) => {
      if (!settled) {
        settled = true;
        reject(err);
      }
    });
  });
}

function append(record) {
  fs.appendFileSync(logPath, `${JSON.stringify({ at: new Date().toISOString(), ...record })}\n`);
}

const server = http.createServer(async (req, res) => {
  try {
    const rawBody = await readBody(req);
    const timestamp = req.headers["x-bot-reply-timestamp"];
    const signature = req.headers["x-bot-reply-signature"];
    const validSignature = !secret || (typeof timestamp === "string" && signature === sign(timestamp, rawBody));

    append({
      method: req.method,
      url: req.url,
      validSignature,
      headers: {
        "content-type": req.headers["content-type"],
        "x-bot-reply-timestamp": timestamp,
        "x-bot-reply-signature-present": Boolean(signature),
      },
      body: rawBody,
    });

    res.writeHead(validSignature ? 200 : 401, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ ok: validSignature }));
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    append({ method: req.method, url: req.url, error: message });
    if (!res.headersSent && !res.destroyed) {
      res.writeHead(message === "request body too large" ? 413 : 400, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: false }));
    }
  }
});

server.listen(port, "127.0.0.1", () => {
  console.log(`Bot reply collector listening on http://127.0.0.1:${port}`);
  console.log(`Writing JSONL to ${logPath}`);
});
