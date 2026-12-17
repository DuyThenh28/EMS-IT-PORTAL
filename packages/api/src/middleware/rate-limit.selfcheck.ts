import assert from "assert";
import { publicEmailRateLimitKey, sendRateLimitRedisCommand } from "./rate-limit";

assert.equal(
  publicEmailRateLimitKey({ email: "  USER@COTECcons.vn " }),
  "email:user@coteccons.vn",
);

assert.equal(
  publicEmailRateLimitKey({ email: "not an email" }),
  "invalid-email",
);

assert.equal(
  publicEmailRateLimitKey({}),
  "invalid-email",
);

async function main() {
  const sent = await sendRateLimitRedisCommand({ sendCommand: async (args) => args.join(" ") }, ["GET", "k"]);
  assert.equal(sent, "GET k");

  const called = await sendRateLimitRedisCommand({ call: async (...args) => args.join(" ") }, ["SET", "k", "v"]);
  assert.equal(called, "SET k v");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
