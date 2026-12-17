import { requestBodyFingerprint } from "./request-idempotency";
import { createHash } from "node:crypto";

export function notificationDedupeKey(jobName: string, email: string, payload: Record<string, unknown>) {
  const hash = requestBodyFingerprint(payload).slice(0, 24);
  return `${jobName}:${email.trim().toLowerCase()}:${hash}`;
}

export function notificationJobId(channel: "email" | "teams", dedupeKey: string) {
  return `${channel}-${createHash("sha256").update(dedupeKey).digest("hex").slice(0, 32)}`;
}
