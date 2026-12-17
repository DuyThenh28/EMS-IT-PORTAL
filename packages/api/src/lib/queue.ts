import { Queue } from "bullmq";

const redisConnection = {
  url: process.env.REDIS_URL || "redis://localhost:6379",
  maxRetriesPerRequest: null,
  enableReadyCheck: false,
  lazyConnect: true,
};

const defaultJobOptions = {
  attempts: 3,
  backoff: { type: "exponential", delay: 5000 },
  removeOnComplete: { count: 100 },
  removeOnFail: { count: 500 },
};

// Email notifications (completion, claim, status_change, csat_invite)
export const emailQueue = new Queue("email", {
  connection: redisConnection,
  defaultJobOptions,
});

// Teams notifications via Power Automate HTTP trigger
export const teamsQueue = new Queue("teams", {
  connection: redisConnection,
  defaultJobOptions,
});

export const botReplyQueue = new Queue("bot-reply", {
  connection: redisConnection,
  defaultJobOptions: {
    attempts: 1,
    removeOnComplete: true,
    removeOnFail: true,
  },
});

export const botReconcilerQueue = new Queue("bot-reconciler", {
  connection: redisConnection,
  defaultJobOptions: {
    attempts: 1,
    removeOnComplete: true,
    removeOnFail: { count: 50 },
  },
});

export const botTokenQueue = new Queue("bot-token", {
  connection: redisConnection,
  defaultJobOptions: {
    attempts: 1,
    removeOnComplete: true,
    removeOnFail: { count: 50 },
  },
});

// Workflow execution (trigger + resume)
export const workflowQueue = new Queue("workflow", {
  connection: redisConnection,
  defaultJobOptions: {
    attempts: 3,
    backoff: { type: "exponential", delay: 5000 },
    // Remove completed jobs immediately so jobId dedup only blocks while a job is in-flight.
    // DB-layer CAS (updateMany status=PENDING) handles idempotency for legitimately repeated calls.
    removeOnComplete: true,
    removeOnFail:     { count: 500 },
  },
});

// SLA deadline monitoring (delayed jobs fire exactly at slaDeadline)
export const slaQueue = new Queue("sla", {
  connection: redisConnection,
  defaultJobOptions: {
    attempts: 2,
    backoff: { type: "fixed", delay: 30_000 },
    removeOnComplete: { count: 200 },
    removeOnFail: { count: 200 },
  },
});

// License notifications queue
// Uniform — nhac thu ky yeu cau dong phuc con treo (BR-36)
export const uniformQueue = new Queue("uniform", {
  connection: redisConnection,
  defaultJobOptions,
});

export const licenseQueue = new Queue("license", {
  connection: redisConnection,
  defaultJobOptions: {
    attempts: 1,
    removeOnComplete: true,
    removeOnFail: { count: 50 },
  },
});

export const bookingReminderQueue = new Queue("booking-reminder", {
  connection: redisConnection,
  defaultJobOptions: {
    attempts: 1,
    removeOnComplete: true,
    removeOnFail: { count: 50 },
  },
});

export const bookingCompleteQueue = new Queue("booking-complete", {
  connection: redisConnection,
  defaultJobOptions: {
    attempts: 2,
    removeOnComplete: true,
    removeOnFail: { count: 50 },
  },
});


