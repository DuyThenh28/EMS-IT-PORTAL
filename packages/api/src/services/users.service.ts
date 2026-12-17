import { Prisma } from "@prisma/client";
import { hash as bcryptHash } from "bcryptjs";
import { prisma } from "../lib/prisma";
import { AppError } from "../lib/app-error";
import { ROLE_VALUES } from "../schemas";
import { isTerminal, STATUS_VALUES } from "../lib/state-machine";
import {
  employeeDepartmentSummary,
  normalizeEmail,
  preferEmployeeDepartment,
  type EmployeeDepartmentRow,
} from "../lib/employee-department";
import { isAdminRole } from "../lib/roles";

const PRIVILEGED_FIELDS = ["role", "departmentId", "managerId", "isDeptHead"] as const;
const DEPARTMENT_REQUIRED_ROLES = new Set(["AGENT", "IT", "DEPT_ADMIN"]);
const USER_WRITE_RETRIES = 5;
const TERMINAL_REQUEST_STATUSES = STATUS_VALUES.filter(isTerminal);

export function assertRoleDepartment(role: string, departmentId?: string | null) {
  if (DEPARTMENT_REQUIRED_ROLES.has(role) && !departmentId) {
    throw new AppError("Role này bắt buộc phải có phòng ban", 400);
  }
}

// Trả về tất cả departmentId thuộc cây con của departmentId gốc (bao gồm chính nó)
export async function getDescendantDepartmentIds(rootDepartmentId: string): Promise<string[]> {
  const allDepts = await prisma.department.findMany({ select: { id: true, parentId: true } });
  const childrenMap = new Map<string, string[]>();
  for (const d of allDepts) {
    if (!d.parentId) continue;
    if (!childrenMap.has(d.parentId)) childrenMap.set(d.parentId, []);
    childrenMap.get(d.parentId)!.push(d.id);
  }

  const ids = new Set<string>([rootDepartmentId]);
  const queue = [rootDepartmentId];
  while (queue.length) {
    const cur = queue.shift()!;
    for (const child of childrenMap.get(cur) ?? []) {
      if (!ids.has(child)) { ids.add(child); queue.push(child); }
    }
  }
  return [...ids];
}

// Lấy tất cả ancestor dept IDs (bộ phận con → phòng cha → BU cha)
export async function getAncestorDepartmentIds(deptId: string): Promise<string[]> {
  const allDepts = await prisma.department.findMany({ select: { id: true, parentId: true } });
  const parentMap = new Map(allDepts.filter(d => d.parentId).map(d => [d.id, d.parentId!]));

  const ids = new Set<string>();
  let cur: string | undefined = deptId;
  while (cur) {
    ids.add(cur);
    cur = parentMap.get(cur);
  }
  return [...ids];
}

// Lấy cả cha lẫn con — dùng cho AGENT ở bộ phận con thấy được request của phòng cha
export async function getDepartmentFamilyIds(deptId: string): Promise<string[]> {
  const allDepts = await prisma.department.findMany({ select: { id: true, parentId: true } });
  const parentMap = new Map(allDepts.filter(d => d.parentId).map(d => [d.id, d.parentId!]));
  const childrenMap = new Map<string, string[]>();
  for (const d of allDepts) {
    if (!d.parentId) continue;
    if (!childrenMap.has(d.parentId)) childrenMap.set(d.parentId, []);
    childrenMap.get(d.parentId)!.push(d.id);
  }

  // Walk up to root
  const ids = new Set<string>();
  let cur: string | undefined = deptId;
  while (cur) {
    ids.add(cur);
    cur = parentMap.get(cur);
  }

  // BFS down from each ancestor
  const bfsQueue = [...ids];
  while (bfsQueue.length) {
    const node = bfsQueue.shift()!;
    for (const child of childrenMap.get(node) ?? []) {
      if (!ids.has(child)) { ids.add(child); bfsQueue.push(child); }
    }
  }
  return [...ids];
}

export async function listUsers(page = 1, limit = 50, actor?: { role: string; departmentId?: string | null }, search?: string, roleFilter?: string, sourceFilter?: string) {
  // Sanitize + clamp pagination to prevent Infinity/negative totalPages or heavy queries
  const safePage  = Math.max(1, Math.floor(page));
  const safeLimit = Math.min(200, Math.max(1, Math.floor(limit)));
  const skip = (safePage - 1) * safeLimit;
  if (!Number.isSafeInteger(safePage) || !Number.isSafeInteger(safeLimit) || !Number.isSafeInteger(skip)) {
    throw new AppError("page hoặc limit vượt quá giới hạn an toàn", 400);
  }
  const where: Prisma.UserWhereInput = { role: { in: [...ROLE_VALUES] } };
  if (actor?.role === "DEPT_ADMIN") {
    if (!actor.departmentId) throw new AppError("DEPT_ADMIN chưa được gán phòng ban", 403);
    const deptIds = await getDescendantDepartmentIds(actor.departmentId);
    where.departmentId = deptIds.length === 1 ? deptIds[0] : { in: deptIds };
  }
  if (search) {
    where.OR = [
      { name:  { contains: search, mode: "insensitive" } },
      { email: { contains: search, mode: "insensitive" } },
    ];
  }
  if (roleFilter && ROLE_VALUES.includes(roleFilter as any)) {
    where.role = roleFilter;
  }
  if (sourceFilter === "sso")    where.passwordHash = null;
  if (sourceFilter === "manual") where.passwordHash = { not: null };
  const [data, total] = await prisma.$transaction([
    prisma.user.findMany({
      where,
      orderBy: { createdAt: "asc" },
      take: safeLimit,
      skip,
      include: { department: { select: { id: true, slug: true, displayName: true } } },
    }),
    prisma.user.count({ where }),
  ]);
  const emails = [...new Set(data.map((user) => normalizeEmail(user.email)).filter(Boolean))] as string[];
  const employeeRows = emails.length
    ? await prisma.assetEmployee.findMany({
      where: { OR: emails.map((email) => ({ businessEmail: { equals: email, mode: "insensitive" } })) },
      select: {
        id: true,
        businessEmail: true,
        department: true,
        orgStructureId: true,
        dateEmployment: true,
        dateQuit: true,
      },
    })
    : [];
  const employeeByEmail = new Map<string, EmployeeDepartmentRow>();
  for (const row of employeeRows) {
    const email = normalizeEmail(row.businessEmail);
    if (!email) continue;
    employeeByEmail.set(email, preferEmployeeDepartment(employeeByEmail.get(email) ?? null, row));
  }
  const enriched = data.map((user) => {
    const { passwordHash, ...rest } = user as typeof user & { passwordHash?: string | null };
    const employee = employeeByEmail.get(normalizeEmail(user.email) ?? "");
    return {
      ...rest,
      hasPassword: !!passwordHash,
      employeeDepartment: employeeDepartmentSummary(employee),
    };
  });
  return { data: enriched, total, page: safePage, limit: safeLimit, totalPages: Math.ceil(total / safeLimit) };
}

export async function createUser({ email, name, role, departmentId, password, extraRoles }: { email: string; name: string; role: string; departmentId?: string | null; password?: string; extraRoles?: string[] }) {
  assertRoleDepartment(role, departmentId);
  const passwordHash = password ? await bcryptHash(password, 12) : undefined;
  const extraRolesStr = extraRoles?.length ? Array.from(new Set(extraRoles)).join(",") : undefined;
  try {
    return await prisma.user.create({
      data: {
        email, name, role,
        ...(departmentId   ? { departmentId }   : {}),
        ...(passwordHash   ? { passwordHash }   : {}),
        ...(extraRolesStr  ? { extraRoles: extraRolesStr } : {}),
      },
      include: { department: { select: { id: true, slug: true, displayName: true } } },
    });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError) {
      if (e.code === "P2002") throw new AppError("Email này đã tồn tại trong hệ thống", 409);
      if (e.code === "P2003") throw new AppError("Phòng ban không tồn tại", 400);
    }
    throw e;
  }
}

export async function updateUser(
  id: string,
  data: { role?: string; name?: string; email?: string; departmentId?: string | null; managerId?: string | null; isDeptHead?: boolean; notifPref?: string },
  currentUserId: string,
  actorRole = "ADMIN",
) {
  // Self role change is always forbidden
  if (data.role && id === currentUserId) throw new AppError("Cannot change your own role", 400);

  // ADMIN/IT may touch privileged fields — defense-in-depth (route middleware also enforces ADMIN-equivalent roles)
  if (!isAdminRole(actorRole)) {
    for (const field of PRIVILEGED_FIELDS) {
      if (data[field] !== undefined) {
        throw new AppError(`Chỉ admin mới được thay đổi trường '${field}'`, 403);
      }
    }
  }

  const update: Record<string, unknown> = {};
  if (data.role         !== undefined) update.role         = data.role;
  if (data.name         !== undefined) update.name         = data.name;
  if (data.email        !== undefined) update.email        = data.email;
  if (data.departmentId !== undefined) update.departmentId = data.departmentId;
  if (data.managerId    !== undefined) update.managerId    = data.managerId;
  if (data.isDeptHead   !== undefined) update.isDeptHead   = data.isDeptHead;
  if (data.notifPref    !== undefined) update.notifPref    = data.notifPref;
  if (!Object.keys(update).length) throw new AppError("Nothing to update", 400);
  if (data.role !== undefined || data.departmentId !== undefined) {
    const current = await prisma.user.findUnique({ where: { id }, select: { role: true, departmentId: true } });
    if (!current) throw new AppError("User không tồn tại", 404);
    assertRoleDepartment(data.role ?? current.role, data.departmentId !== undefined ? data.departmentId : current.departmentId);
  }

  try {
    return await prisma.user.update({
      where: { id },
      data: update,
      include: { department: { select: { id: true, slug: true, displayName: true } } },
    });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError) {
      if (e.code === "P2025") throw new AppError("User không tồn tại", 404);
      if (e.code === "P2002") throw new AppError("Email này đã tồn tại trong hệ thống", 409);
      if (e.code === "P2003") throw new AppError("Phòng ban hoặc manager không tồn tại", 400);
    }
    throw e;
  }
}

export async function deleteUser(id: string, currentUserId: string) {
  if (id === currentUserId) throw new AppError("Cannot delete yourself", 400);

  for (let attempt = 0; attempt < USER_WRITE_RETRIES; attempt += 1) {
    try {
      await prisma.$transaction(async (tx) => {
        const user = await tx.user.findUnique({ where: { id }, select: { role: true } });
        if (!user) throw new AppError("User không tồn tại", 404);

        const hasRequests = await tx.request.count({ where: { requesterId: id } });
        if (hasRequests > 0) throw new AppError("Cannot delete user with submitted requests", 409);
        const activeAssignedRequests = await tx.request.count({
          where: { assigneeId: id, status: { notIn: TERMINAL_REQUEST_STATUSES } },
        });
        if (activeAssignedRequests > 0) throw new AppError("Cannot delete user with active assigned requests", 409);

        if (user.role === "ADMIN") {
          const adminCount = await tx.user.count({ where: { role: "ADMIN" } });
          if (adminCount <= 1) throw new AppError("Cannot delete the last admin", 409);
        }

        await tx.request.updateMany({ where: { assigneeId: id }, data: { assigneeId: null } });
        await tx.user.delete({ where: { id } });
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
      return;
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError) {
        if (e.code === "P2034" && attempt < USER_WRITE_RETRIES - 1) {
          await new Promise((resolve) => setTimeout(resolve, 10 * 2 ** attempt + Math.floor(Math.random() * 10)));
          continue;
        }
        if (e.code === "P2034") throw new AppError("User deletion conflicted with another update. Please retry.", 409);
        if (e.code === "P2025") throw new AppError("User không tồn tại", 404);
        if (e.code === "P2003") throw new AppError("Cannot delete user with submitted requests", 409);
      }
      throw e;
    }
  }
}
