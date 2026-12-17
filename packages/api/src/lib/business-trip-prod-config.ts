import { logger } from "../lib/logger";

let hasLoggedProductionConfig = false;
let hasLoggedDockerDevMode = false;

export function isStrictBusinessTripProd(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.NODE_ENV === "production" && env.APP_ENV !== "dev";
}

export function assertBusinessTripProdConfig(env: NodeJS.ProcessEnv = process.env): boolean {
  if (!isStrictBusinessTripProd(env)) {
    if (env.NODE_ENV === "production" && env.APP_ENV === "dev" && !hasLoggedDockerDevMode) {
      hasLoggedDockerDevMode = true;
      logger.info("[INFO][BusinessTrip] Running in Docker Dev mode (APP_ENV=dev) - test email redirect enabled");
    }
    return true;
  }

  const issues: string[] = [];
  if (env.BT_EMAIL_TEST_MODE !== "false") issues.push('BT_EMAIL_TEST_MODE must be "false"');
  if (!env.BT_LEVEL3_APPROVER_EMAIL?.trim()) issues.push("BT_LEVEL3_APPROVER_EMAIL is missing");
  if (env.ALLOW_SELF_APPROVAL === "true") issues.push('ALLOW_SELF_APPROVAL must not be "true"');

  if (issues.length > 0 && !hasLoggedProductionConfig) {
    hasLoggedProductionConfig = true;
    logger.error({ issues }, "[CRITICAL][BusinessTrip] Invalid production configuration");
  }
  return issues.length === 0;
}

export function businessTripSelfApprovalAllowed(env: NodeJS.ProcessEnv = process.env): boolean {
  // Dev (and Docker Dev with APP_ENV=dev) keeps the existing test switch. Strict production always fails closed.
  return !isStrictBusinessTripProd(env) && env.ALLOW_SELF_APPROVAL === "true";
}

export function businessTripEmailTestModeEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.BT_EMAIL_TEST_MODE !== "false";
}
