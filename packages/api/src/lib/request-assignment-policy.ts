import { normalizeDepartmentId } from "./request-department";
import { isAdminRole, isAgentRole, normalizeRole } from "./roles";

export function canAssignRequestToUser(
  requestDepartmentId: string | null | undefined,
  user: { role: string; departmentId?: string | null } | null | undefined,
) {
  if (!user) return false;
  const role = normalizeRole(user.role);
  if (isAdminRole(role)) return true;
  if (!isAgentRole(role)) return false;
  const requestDept = normalizeDepartmentId(requestDepartmentId);
  const userDept = normalizeDepartmentId(user.departmentId);
  return !!requestDept && requestDept === userDept;
}
