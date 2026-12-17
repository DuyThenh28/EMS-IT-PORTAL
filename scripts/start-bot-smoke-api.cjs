const path = require("path");

const repoRoot = path.resolve(__dirname, "..");
const apiDir = path.join(repoRoot, "packages", "api");

require(require.resolve("dotenv", { paths: [apiDir] })).config({ path: path.join(apiDir, ".env") });

const allowLocalDefaults = process.env.BOT_SMOKE_ALLOW_LOCAL_DEFAULTS === "true"
  || process.argv.includes("--allow-local-defaults");
if (!allowLocalDefaults) {
  throw new Error("Refusing to start smoke API without BOT_SMOKE_ALLOW_LOCAL_DEFAULTS=true or --allow-local-defaults");
}

const databaseUrl = process.env.DATABASE_URL || "";
const allowNonLocalDb = process.env.BOT_SMOKE_ALLOW_NONLOCAL_DB === "true";
let databaseHost = "";
try {
  databaseHost = new URL(databaseUrl).hostname.replace(/^\[(.*)\]$/, "$1");
} catch {
  throw new Error("Refusing to start smoke API because DATABASE_URL is invalid");
}
if (!allowNonLocalDb && !["localhost", "127.0.0.1", "::1", "0:0:0:0:0:0:0:1"].includes(databaseHost)) {
  throw new Error(`Refusing to start smoke API because DATABASE_URL host is not local: ${databaseHost}`);
}

const defaults = {
  REDIS_URL: "redis://127.0.0.1:6380",
  BOT_TEAMS_INBOUND_WEBHOOK_SECRET: "dev-teams-inbound-secret-local-only",
  BOT_TEAMS_REPLY_WEBHOOK_URL: "http://127.0.0.1:3999/teams-reply",
  BOT_TEAMS_REPLY_WEBHOOK_SECRET: "dev-teams-reply-secret-local-only",
  BOT_TEAMS_PA_DEDUP_ENABLED: "false",
  BOT_ZALO_OA_ID: "dev-oa",
  BOT_ZALO_APP_ID: "dev-app",
  BOT_ZALO_APP_SECRET: "dev-zalo-app-secret-local-only",
  BOT_ZALO_OA_ALLOWLIST: "dev-oa",
  BOT_ZALO_OTP_PEPPER: "1111111111111111111111111111111111111111111111111111111111111111",
  BOT_TOKEN_ENCRYPTION_KEY: "2222222222222222222222222222222222222222222222222222222222222222",
  BOT_OTP_EMAIL_FLOW_URL: "http://127.0.0.1:3999/otp-email",
};

if (process.env.BOT_SMOKE_ALLOW_EXTERNAL_SIDE_EFFECTS === "true") {
  for (const [key, value] of Object.entries(defaults)) {
    if (!process.env[key]) process.env[key] = value;
  }
} else {
  Object.assign(process.env, defaults);
}
if (process.env.BOT_SMOKE_REDIS_URL) process.env.REDIS_URL = process.env.BOT_SMOKE_REDIS_URL;

process.chdir(apiDir);
require(require.resolve("ts-node/register/transpile-only", { paths: [apiDir] }));
require(path.join(apiDir, "src", "index.ts"));
