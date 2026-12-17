import { Worker, type Job } from "bullmq";
import { logger } from "../lib/logger";

const redisConnection = {
  url: process.env.REDIS_URL || "redis://localhost:6379",
  maxRetriesPerRequest: null,
  enableReadyCheck: false,
  lazyConnect: true,
};
import { triggerWorkflowOnCreate, triggerWorkflowOnStatusChange, resumeWorkflow } from "../services/workflow.service";

interface TriggerCreatePayload {
  requestId:    string;
  departmentId: string;
}

interface TriggerStatusPayload {
  requestId:    string;
  departmentId: string;
  fromStatus:   string;
  toStatus:     string;
}

interface ResumePayload {
  instanceId: string;
  nodeId:     string;
  decision:   "APPROVED" | "REJECTED";
  actorId:    string;
  comment?:   string;
  isAdmin?:   boolean;
}

type WorkflowJobPayload = TriggerCreatePayload | TriggerStatusPayload | ResumePayload;
const KNOWN_JOBS = new Set(["trigger_create", "trigger_status_change", "resume"]);

async function processJob(job: Job<WorkflowJobPayload>) {
  if (!KNOWN_JOBS.has(job.name)) throw new Error(`[Workflow] Unknown job name: ${job.name}`);
  switch (job.name) {
    case "trigger_create": {
      const p = job.data as TriggerCreatePayload;
      await triggerWorkflowOnCreate(p.requestId, p.departmentId);
      break;
    }
    case "trigger_status_change": {
      const p = job.data as TriggerStatusPayload;
      await triggerWorkflowOnStatusChange(p.requestId, p.departmentId, p.fromStatus, p.toStatus);
      break;
    }
    case "resume": {
      const p = job.data as ResumePayload;
      await resumeWorkflow(p.instanceId, p.nodeId, p.decision, p.actorId, p.comment, p.isAdmin);
      break;
    }
  }
}

export function startWorkflowWorker() {
  const worker = new Worker("workflow", processJob, {
    connection: redisConnection,
    concurrency: 5,
  });

  worker.on("completed", job => logger.info({ jobId: job.id, name: job.name }, "Workflow job completed"));
  worker.on("failed",    (job, err) => logger.error({ jobId: job?.id, name: job?.name, err }, "Workflow job failed"));

  logger.info("Workflow worker started");
  return worker;
}
