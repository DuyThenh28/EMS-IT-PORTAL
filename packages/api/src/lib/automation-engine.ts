import { prisma } from "./prisma";
import { logger } from "./logger";
import { AppError } from "./app-error";
import { canAssignRequestToUser } from "./request-assignment-policy";
import { canViewRequest } from "./request-authz";
import { PRIORITY_VALUES } from "../schemas";

type Condition = {
  field: string;
  operator: "EQUALS" | "NOT_EQUALS" | "IN" | "NOT_IN" | "IS_NULL" | "IS_NOT_NULL";
  value?: string | string[];
};

type Action = {
  type: string;
  agentId?: string;
  priority?: string;
  departmentId?: string;
  watcherId?: string;
  message?: string;
  tag?: string;
};

type Rule = {
  id: string;
  conditions: unknown;
  actions: unknown;
  trigger: string;
  scope: string;
  departmentId: string | null;
};

type RequestLike = {
  id: string;
  priority: string;
  status: string;
  category: string;
  departmentId: string | null;
  catalogItemId: string | null;
  requesterId: string;
};

const VALID_PRIORITIES = new Set<string>(PRIORITY_VALUES);
const AUTOMATION_RULE_SCAN_LIMIT = 500;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function ruleArrays(rule: Rule): { conditions: Condition[]; actions: Action[] } | null {
  if (!Array.isArray(rule.conditions) || !Array.isArray(rule.actions)) {
    logger.warn({ ruleId: rule.id }, "[AutomationEngine] malformed rule JSON skipped");
    return null;
  }
  if (
    !rule.conditions.every((condition) => isRecord(condition) && typeof condition.field === "string" && typeof condition.operator === "string") ||
    !rule.actions.every((action) => isRecord(action) && typeof action.type === "string")
  ) {
    logger.warn({ ruleId: rule.id }, "[AutomationEngine] malformed rule JSON skipped");
    return null;
  }
  return {
    conditions: rule.conditions as Condition[],
    actions:    rule.actions as Action[],
  };
}

function evaluateCondition(condition: Condition, request: RequestLike): boolean {
  const raw = (request as Record<string, unknown>)[condition.field];
  const fieldVal = raw === undefined ? null : String(raw ?? "");

  switch (condition.operator) {
    case "EQUALS":
      return fieldVal === String(condition.value ?? "");
    case "NOT_EQUALS":
      return fieldVal !== String(condition.value ?? "");
    case "IN": {
      const vals = Array.isArray(condition.value) ? condition.value : [condition.value ?? ""];
      return vals.includes(fieldVal ?? "");
    }
    case "NOT_IN": {
      const vals = Array.isArray(condition.value) ? condition.value : [condition.value ?? ""];
      return !vals.includes(fieldVal ?? "");
    }
    case "IS_NULL":
      return raw === null || raw === undefined;
    case "IS_NOT_NULL":
      return raw !== null && raw !== undefined;
    default:
      return false;
  }
}

export function evaluateRules(
  rules: Rule[],
  request: RequestLike,
  opts: { dryRun?: boolean } = {},
): { matched: boolean; actions: Action[] } {
  const allActions: Action[] = [];
  let matched = false;

  for (const rule of rules) {
    const arrays = ruleArrays(rule);
    if (!arrays) continue;
    const { conditions, actions } = arrays;

    // Scope filter
    if (rule.scope !== "ALL" && rule.scope !== "DEPARTMENT") {
      continue;
    }
    if (rule.scope === "DEPARTMENT" && !rule.departmentId) {
      continue;
    }
    if (rule.scope === "DEPARTMENT" && rule.departmentId && rule.departmentId !== request.departmentId) {
      continue;
    }

    const conditionsMet = conditions.every((c) => evaluateCondition(c, request));
    if (!conditionsMet) continue;

    matched = true;
    allActions.push(...actions);
  }

  return { matched, actions: allActions };
}

export async function runAutomationRules(
  trigger: string,
  requestId: string,
): Promise<void> {
  const request = await prisma.request.findUnique({ where: { id: requestId } });
  if (!request) return;

  const rules = await prisma.automationRule.findMany({
    where: {
      trigger,
      isActive: true,
      OR: [
        { scope: "ALL" },
        { scope: "DEPARTMENT", departmentId: request.departmentId },
      ],
    },
    orderBy: { priority: "asc" },
    // ponytail: supported ceiling is 500 active rules per trigger scope; upgrade with admin-side quotas/cursor execution if tenants need more.
    take: AUTOMATION_RULE_SCAN_LIMIT + 1,
  });

  if (rules.length === 0) return;
  const executableRules = rules.length > AUTOMATION_RULE_SCAN_LIMIT ? rules.slice(0, AUTOMATION_RULE_SCAN_LIMIT) : rules;
  if (rules.length > AUTOMATION_RULE_SCAN_LIMIT) {
    logger.warn({ requestId, trigger, limit: AUTOMATION_RULE_SCAN_LIMIT }, "[AutomationEngine] active rule ceiling exceeded; lower-priority rules skipped");
  }

  const { matched, actions } = evaluateRules(executableRules, request);
  if (!matched || actions.length === 0) return;

  logger.info({ requestId, trigger, actionCount: actions.length }, "[AutomationEngine] executing actions");

  for (const action of actions) {
    try {
      await executeAction(action, requestId);
    } catch (err) {
      logger.error({ err, action, requestId }, "[AutomationEngine] action failed");
    }
  }

  // Update runCount for matched rules
  const matchedRuleIds = executableRules
    .filter((r) => {
      const conditions = (r.conditions as Condition[]) ?? [];
      return conditions.every((c) => evaluateCondition(c, request));
    })
    .map((r) => r.id);

  if (matchedRuleIds.length > 0) {
    await prisma.automationRule.updateMany({
      where: { id: { in: matchedRuleIds } },
      data:  { runCount: { increment: 1 }, lastRunAt: new Date() },
    });
  }
}

async function executeAction(action: Action, requestId: string): Promise<void> {
  switch (action.type) {
    case "ASSIGN_AGENT":
      if (action.agentId) {
        await prisma.$transaction(async (tx) => {
          await tx.$queryRaw`SELECT id FROM "Request" WHERE id = ${requestId} FOR UPDATE`;
          const request = await tx.request.findUnique({
            where: { id: requestId },
            select: { departmentId: true },
          });
          if (!request) throw new AppError("Request not found", 404);
          const assigneeRows = await tx.$queryRaw<Array<{ id: string; role: string; departmentId: string | null }>>`
            SELECT id, role, "departmentId" FROM "User" WHERE id = ${action.agentId} FOR UPDATE
          `;
          const assignee = assigneeRows[0] ?? null;
          if (!canAssignRequestToUser(request.departmentId, assignee)) {
            throw new AppError("Automation assignee không thuộc phòng ban của request", 409);
          }
          await tx.request.update({
            where: { id: requestId },
            data:  { assigneeId: action.agentId },
          });
        });
      }
      break;

    case "SET_PRIORITY":
      if (action.priority) {
        if (!VALID_PRIORITIES.has(action.priority)) throw new AppError("Automation priority không hợp lệ", 400);
        await prisma.request.update({
          where: { id: requestId },
          data:  { priority: action.priority },
        });
      }
      break;

    case "SET_DEPARTMENT":
      if (action.departmentId) {
        await prisma.$transaction(async (tx) => {
          await tx.$queryRaw`SELECT id FROM "Request" WHERE id = ${requestId} FOR UPDATE`;
          const [department, request] = await Promise.all([
            tx.department.findUnique({ where: { id: action.departmentId }, select: { id: true } }),
            tx.request.findUnique({
              where: { id: requestId },
              select: { assignee: { select: { role: true, departmentId: true } } },
            }),
          ]);
          if (!department) throw new AppError("Automation department không tồn tại", 400);
          if (!request) throw new AppError("Request not found", 404);
          if (request.assignee && !canAssignRequestToUser(action.departmentId, request.assignee)) {
            throw new AppError("Không thể đổi phòng ban khi assignee hiện tại không thuộc phòng ban mới", 409);
          }
          await tx.request.update({
            where: { id: requestId },
            data:  { departmentId: action.departmentId },
          });
        });
      }
      break;

    case "ADD_WATCHER":
      if (action.watcherId) {
        const [request, watcher] = await Promise.all([
          prisma.request.findUnique({
            where: { id: requestId },
            select: { requesterId: true, assigneeId: true, departmentId: true },
          }),
          prisma.user.findUnique({
            where: { id: action.watcherId },
            select: { id: true, role: true, departmentId: true },
          }),
        ]);
        if (!request) throw new AppError("Request not found", 404);
        if (!watcher || !canViewRequest(watcher.role, watcher.id, watcher.departmentId, request)) {
          throw new AppError("Automation watcher không có quyền xem request", 409);
        }
        await prisma.requestWatcher.upsert({
          where:  { requestId_userId: { requestId, userId: action.watcherId } },
          create: { requestId, userId: action.watcherId },
          update: {},
        });
      }
      break;

    case "NOTIFY_EMAIL":
    case "NOTIFY_TEAMS":
      // Notification is handled by the notification system via queues
      // Actions are logged here; actual sending is delegated
      logger.info({ action, requestId }, "[AutomationEngine] notification action logged");
      break;

    default:
      logger.warn({ action }, "[AutomationEngine] unknown action type");
  }
}
