import { isAdminRole, isAgentRole } from "./roles";

export { isAdminRole } from "./roles";

function normalizePrincipal(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const normalized = value.normalize("NFKC").trim();
  return normalized || null;
}

export function canCloseRequest(request: { assigneeId: unknown }, actorId: unknown, actorRole?: unknown) {
  const normalizedActorId = normalizePrincipal(actorId);
  const normalizedAssigneeId = normalizePrincipal(request.assigneeId);
  return isAdminRole(actorRole) || (isAgentRole(actorRole) && !!normalizedActorId && normalizedAssigneeId === normalizedActorId);
}

export function canAcceptResolvedRequest(request: { requesterId: unknown }, actorId: unknown) {
  const normalizedActorId = normalizePrincipal(actorId);
  const normalizedRequesterId = normalizePrincipal(request.requesterId);
  return !!normalizedActorId && normalizedRequesterId === normalizedActorId;
}
