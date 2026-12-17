export const APPROVAL_SCOPES = ["BOOKING", "STATIONERY", "DOCUMENT", "ASSET", "REQUEST"] as const;
export type ApprovalScope = (typeof APPROVAL_SCOPES)[number];

export const APPROVAL_SCOPE_TOKENS = [
  "APPROVER:BOOKING",
  "APPROVER:STATIONERY",
  "APPROVER:DOCUMENT",
  "APPROVER:ASSET",
  "APPROVER:REQUEST",
] as const;

export function normalizeRole(role: unknown): string {
  if (typeof role !== "string") return "";
  const normalized = role.normalize("NFKC").trim().toUpperCase();
  return normalized;
}

export function parseExtraRolesList(extraRoles?: string | string[] | null): string[] {
  if (!extraRoles) return [];
  if (Array.isArray(extraRoles)) {
    return extraRoles.map(normalizeRole).filter(Boolean);
  }
  if (typeof extraRoles === "string") {
    return extraRoles
      .split(",")
      .map((r) => normalizeRole(r))
      .filter(Boolean);
  }
  return [];
}

export function isAdminRole(role?: unknown) {
  const normalized = normalizeRole(role);
  return normalized === "ADMIN" || normalized === "IT";
}

export function isAgentRole(role?: unknown) {
  const normalized = normalizeRole(role);
  return normalized === "AGENT" || normalized === "IT";
}

export function isITRole(role?: unknown) {
  return normalizeRole(role) === "IT";
}

export function hasApprovalScope(
  actor: { role?: unknown; extraRoles?: string | string[] | null } | null | undefined,
  scope: ApprovalScope
): boolean {
  if (!actor) return false;
  const role = normalizeRole(actor.role);
  const extra = parseExtraRolesList(actor.extraRoles);
  if (role === "ADMIN" || role === "SUPER_ADMIN" || extra.includes("ADMIN") || extra.includes("SUPER_ADMIN")) {
    return true;
  }
  const token = `APPROVER:${scope}`;
  if (extra.includes(token)) return true;
  if (scope === "BOOKING" && (role === "ROOM_APPROVER" || extra.includes("ROOM_APPROVER"))) {
    return true;
  }
  // If user has primary role APPROVER (or extraRole APPROVER) without any specific APPROVER:* scope tokens,
  // treat as having BOOKING + STATIONERY scopes by default
  const hasAnySpecificScope = extra.some((r) => r.startsWith("APPROVER:"));
  if ((role === "APPROVER" || extra.includes("APPROVER")) && !hasAnySpecificScope) {
    return scope === "BOOKING" || scope === "STATIONERY";
  }
  return false;
}

export function canManageStationery(
  actor: { role?: unknown; extraRoles?: string | string[] | null } | null | undefined
): boolean {
  if (!actor) return false;
  const role = normalizeRole(actor.role);
  const extra = parseExtraRolesList(actor.extraRoles);
  if (
    role === "ADMIN" ||
    role === "IT" ||
    role === "DEPT_ADMIN" ||
    role === "SUPER_ADMIN" ||
    extra.includes("ADMIN") ||
    extra.includes("IT") ||
    extra.includes("DEPT_ADMIN") ||
    extra.includes("SUPER_ADMIN")
  ) {
    return true;
  }
  return hasApprovalScope(actor, "STATIONERY");
}
