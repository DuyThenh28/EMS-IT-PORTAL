export function normalizeDepartmentId(value: string | null | undefined): string | null {
  try {
    const trimmed = value?.normalize("NFKC").replace(/[\p{Cf}\p{Cc}]/gu, "").trim();
    return trimmed || null;
  } catch {
    return null;
  }
}

export function resolveFirstDepartmentId(...values: Array<string | null | undefined>): string | null {
  for (const value of values) {
    const normalized = normalizeDepartmentId(value);
    if (normalized) return normalized;
  }
  return null;
}

export function resolveRequesterDepartmentId(
  requesterDeptId: string | null | undefined,
  managerDeptId:   string | null | undefined,
): string | null {
  return resolveFirstDepartmentId(requesterDeptId, managerDeptId);
}
