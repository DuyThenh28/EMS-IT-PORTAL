export type EmployeeDepartmentRow = {
  id: string;
  businessEmail?: string | null;
  department: string | null;
  orgStructureId: string | null;
  dateEmployment: Date | null;
  dateQuit: Date | null;
};

export function normalizeEmail(email?: string | null) {
  return email?.trim().toLowerCase() || null;
}

function isActiveEmployee(row: Pick<EmployeeDepartmentRow, "dateQuit">, today = new Date()) {
  return !row.dateQuit || row.dateQuit > today;
}

export function preferEmployeeDepartment(
  current: EmployeeDepartmentRow | null,
  candidate: EmployeeDepartmentRow,
  today = new Date(),
) {
  if (!current) return candidate;
  const currentActive = isActiveEmployee(current, today);
  const candidateActive = isActiveEmployee(candidate, today);
  if (candidateActive !== currentActive) return candidateActive ? candidate : current;

  const currentStarted = current.dateEmployment?.getTime() ?? 0;
  const candidateStarted = candidate.dateEmployment?.getTime() ?? 0;
  if (candidateStarted !== currentStarted) return candidateStarted > currentStarted ? candidate : current;

  return candidate.id > current.id ? candidate : current;
}

export function employeeDepartmentSummary(employee?: EmployeeDepartmentRow | null) {
  return employee
    ? {
      department: employee.department,
      orgStructureId: employee.orgStructureId,
    }
    : null;
}
