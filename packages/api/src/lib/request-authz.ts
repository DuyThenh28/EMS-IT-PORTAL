import { isAdminRole, isAgentRole, normalizeRole } from "./roles";

export type RequestAccessShape = {
  requesterId: unknown;
  assigneeId: unknown;
  departmentId: unknown;
  publicRequesterEmail?: unknown;
};

function normalizeRequiredPrincipal(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const normalized = value.normalize("NFKC").trim();
  return normalized || null;
}

function normalizeNullablePrincipal(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const normalized = value?.normalize("NFKC").trim();
  return normalized || null;
}

function normalizeNullableDepartment(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const normalized = value?.normalize("NFKC").trim();
  return normalized || null;
}

// Principals/departments here are database IDs, not emails or slugs; keep them case-sensitive.
// allowedDeptIds: pre-resolved family (ancestors + descendants) — pass when available to support
// agents in sub-departments viewing requests assigned to a parent department.
export function canViewRequest(
  role: unknown,
  userId: unknown,
  departmentId: unknown,
  request: RequestAccessShape,
  userEmail?: string | null,
  allowedDeptIds?: string[] | null,
): boolean {
  const normalizedRole = normalizeRole(role);
  const normalizedUserId = normalizeRequiredPrincipal(userId);
  const normalizedDepartmentId = normalizeNullableDepartment(departmentId);
  const requesterId = normalizeRequiredPrincipal(request.requesterId);
  const assigneeId = normalizeNullablePrincipal(request.assigneeId);
  const requestDepartmentId = normalizeNullableDepartment(request.departmentId);
  if (!normalizedUserId) return false;
  if (isAdminRole(normalizedRole)) return true;
  if (isAgentRole(normalizedRole)) {
    if (requesterId === normalizedUserId || assigneeId === normalizedUserId) return true;
    if (requestDepartmentId == null) return false;
    // Use pre-resolved family IDs when available (handles sub-dept → parent-dept)
    if (allowedDeptIds) return allowedDeptIds.includes(requestDepartmentId);
    return normalizedDepartmentId != null && requestDepartmentId === normalizedDepartmentId;
  }
  if (normalizedRole === "USER" || normalizedRole === "SECURITY" || normalizedRole === "DEPT_ADMIN") {
    if (requesterId === normalizedUserId) return true;
    // Public requests: requester is the system intake user; match by email instead
    if (userEmail && typeof request.publicRequesterEmail === "string" && request.publicRequesterEmail) {
      return request.publicRequesterEmail.toLowerCase() === userEmail.toLowerCase();
    }
    return false;
  }
  return false;
}

export function canClaimRequest(
  role: unknown,
  departmentId: unknown,
  request: Pick<RequestAccessShape, "assigneeId" | "departmentId">,
): boolean {
  const normalizedRole = normalizeRole(role);
  const normalizedDepartmentId = normalizeNullableDepartment(departmentId);
  const assigneeId = normalizeNullablePrincipal(request.assigneeId);
  const requestDepartmentId = normalizeNullableDepartment(request.departmentId);
  if (isAdminRole(normalizedRole)) return true;
  if (isAgentRole(normalizedRole)) return normalizedDepartmentId != null && assigneeId === null && (requestDepartmentId === normalizedDepartmentId || requestDepartmentId === null);
  return false;
}
