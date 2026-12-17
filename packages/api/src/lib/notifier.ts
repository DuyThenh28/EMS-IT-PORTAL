import { emailQueue, teamsQueue } from "./queue";
import { notificationDedupeKey, notificationJobId } from "./notification-dedupe";

interface NotifyUser {
  email: string;
  notifPref?: string | null; // EMAIL | TEAMS | BOTH
}

/**
 * Route a notification to email and/or Teams based on user's preference.
 * All jobs are fire-and-forget (BullMQ retries on failure).
 */
export async function notify(
  user: NotifyUser,
  jobName: string,
  payload: Record<string, unknown>
): Promise<void> {
  const pref = user.notifPref ?? "BOTH";

  const dedupeKey = notificationDedupeKey(jobName, user.email, payload);
  const emailPayload = { ...payload, recipientEmail: user.email, idempotencyKey: `email:${dedupeKey}` };
  const teamsPayload = { ...payload, recipientEmail: user.email, idempotencyKey: `teams:${dedupeKey}` };

  const jobs: Promise<unknown>[] = [];

  const VALID_PREFS = new Set(["EMAIL", "TEAMS", "BOTH"]);
  const normalizedPref = VALID_PREFS.has((pref ?? "").trim().toUpperCase())
    ? (pref as string).trim().toUpperCase()
    : "BOTH"; // unknown pref → fall back to both channels
  if (normalizedPref === "EMAIL" || normalizedPref === "BOTH") {
    jobs.push(emailQueue.add(jobName, emailPayload, { jobId: notificationJobId("email", dedupeKey) }));
  }
  if (normalizedPref === "TEAMS" || normalizedPref === "BOTH") {
    jobs.push(teamsQueue.add(jobName, teamsPayload, { jobId: notificationJobId("teams", dedupeKey) }));
  }

  // allSettled: a failure on one channel doesn't cancel the other
  const results = await Promise.allSettled(jobs);
  const failed  = results.filter((r) => r.status === "rejected");
  if (failed.length === jobs.length && jobs.length > 0) {
    // All channels failed — propagate so callers can log/retry
    throw (failed[0] as PromiseRejectedResult).reason;
  }
}

/**
 * Notify a list of users — deduplicated by email.
 */
export async function notifyAll(
  users: NotifyUser[],
  jobName: string,
  payload: Record<string, unknown>
): Promise<void> {
  const seen = new Set<string>();
  const unique = users.filter((u) => {
    if (!u.email || typeof u.email !== "string") return false;
    const key = u.email.trim().toLowerCase();
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  await Promise.all(unique.map((u) => notify(u, jobName, payload)));
}
