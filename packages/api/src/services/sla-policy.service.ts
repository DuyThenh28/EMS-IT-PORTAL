import { prisma } from "../lib/prisma";
import { AppError } from "../lib/app-error";
import { Prisma } from "@prisma/client";

export type SlaPolicyScope = "company" | "department" | "catalog";
export const COMPANY_SLA_POLICY_ID = "company";

export const SLA_POLICY_FIELDS = [
  "criticalRespondH",
  "criticalResolveH",
  "highRespondH",
  "highResolveH",
  "mediumRespondH",
  "mediumResolveH",
  "lowRespondH",
  "lowResolveH",
] as const;

type SlaPolicyField = typeof SLA_POLICY_FIELDS[number];
export type SlaPolicyValues = Record<SlaPolicyField, number>;

export const DEFAULT_SLA_POLICY: SlaPolicyValues = {
  criticalRespondH: 4,
  criticalResolveH: 8,
  highRespondH: 8,
  highResolveH: 24,
  mediumRespondH: 24,
  mediumResolveH: 72,
  lowRespondH: 72,
  lowResolveH: 120,
};

type PolicyLike = Partial<Record<SlaPolicyField, number>> | null | undefined;

function materializePolicy(policy: PolicyLike): SlaPolicyValues {
  const values = { ...DEFAULT_SLA_POLICY };
  for (const field of SLA_POLICY_FIELDS) {
    const value = policy?.[field];
    if (typeof value === "number") values[field] = value;
  }
  return values;
}

export function validateSlaPolicyValues(input: unknown): SlaPolicyValues {
  if (!input || typeof input !== "object") throw new AppError("SLA policy không hợp lệ", 400);
  const raw = input as Record<string, unknown>;
  const values = {} as SlaPolicyValues;
  for (const field of SLA_POLICY_FIELDS) {
    const value = Number(raw[field]);
    if (!Number.isInteger(value) || value < 1 || value > 8760) {
      throw new AppError(`${field} phải là số nguyên từ 1 đến 8760 giờ`, 400);
    }
    values[field] = value;
  }

  const priorities = ["critical", "high", "medium", "low"] as const;
  for (const priority of priorities) {
    const respond = values[`${priority}RespondH` as SlaPolicyField];
    const resolve = values[`${priority}ResolveH` as SlaPolicyField];
    if (respond > resolve) {
      throw new AppError(`SLA phản hồi của ${priority} không được lớn hơn SLA xử lý`, 400);
    }
  }
  if (
    values.criticalRespondH > values.highRespondH ||
    values.highRespondH > values.mediumRespondH ||
    values.mediumRespondH > values.lowRespondH ||
    values.criticalResolveH > values.highResolveH ||
    values.highResolveH > values.mediumResolveH ||
    values.mediumResolveH > values.lowResolveH
  ) {
    throw new AppError("SLA phải tăng dần từ Critical đến Low", 400);
  }
  return values;
}

export function normalizeSlaPolicyScope(scope: unknown): SlaPolicyScope {
  if (scope === "company" || scope === "department" || scope === "catalog") return scope;
  throw new AppError("scope phải là company, department hoặc catalog", 400);
}

export function slaPolicyStatus(hasPolicy: boolean, inheritedFrom?: string | null) {
  if (hasPolicy) return "OVERRIDE";
  if (inheritedFrom) return "INHERITED";
  return "DEFAULT";
}

function isSerializableConflict(err: unknown) {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2034";
}

async function serializableTransaction<T>(fn: (tx: Prisma.TransactionClient) => Promise<T>) {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      return await prisma.$transaction(fn, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (err) {
      if (attempt === 0 && isSerializableConflict(err)) continue;
      throw err;
    }
  }
  throw new AppError("Không thể lưu SLA do xung đột dữ liệu, vui lòng thử lại", 409);
}

async function getDepartmentSlaPolicyRow(targetId: string) {
  const companyPolicy = await prisma.companySlaPolicy.findUnique({ where: { id: COMPANY_SLA_POLICY_ID } });
  const department = await prisma.department.findUnique({
    where: { id: targetId },
    include: { slaPolicy: true, _count: { select: { requests: true, catalogItems: true } } },
  });
  if (!department) return undefined;
  const inherited = department.slaPolicy ? null : companyPolicy ? "Toàn bộ công ty" : null;
  return {
    scope: "department" as const,
    targetId: department.id,
    targetName: department.displayName,
    targetCode: department.slug,
    hasPolicy: Boolean(department.slaPolicy),
    status: slaPolicyStatus(Boolean(department.slaPolicy), inherited),
    inheritedFrom: inherited,
    policy: materializePolicy(department.slaPolicy ?? companyPolicy),
    counts: {
      requests: department._count.requests,
      catalogItems: department._count.catalogItems,
    },
    updatedAt: department.slaPolicy?.updatedAt ?? null,
  };
}

async function getCatalogSlaPolicyRow(targetId: string) {
  const companyPolicy = await prisma.companySlaPolicy.findUnique({ where: { id: COMPANY_SLA_POLICY_ID } });
  const item = await prisma.serviceCatalogItem.findFirst({
    where: { id: targetId, isActive: true },
    include: {
      department: { include: { slaPolicy: true } },
      catalogSlaPolicy: true,
      _count: { select: { requests: true } },
    },
  });
  if (!item) return undefined;
  const hasPolicy = Boolean(item.catalogSlaPolicy);
  const inherited = item.department.slaPolicy ? item.department.displayName : companyPolicy ? "Toàn bộ công ty" : null;
  return {
    scope: "catalog" as const,
    targetId: item.id,
    targetName: item.name,
    targetCode: item.slug,
    hasPolicy,
    status: slaPolicyStatus(hasPolicy, inherited),
    inheritedFrom: hasPolicy ? null : inherited,
    department: { id: item.department.id, displayName: item.department.displayName },
    policy: materializePolicy(item.catalogSlaPolicy ?? item.department.slaPolicy ?? companyPolicy),
    counts: { requests: item._count.requests },
    updatedAt: item.catalogSlaPolicy?.updatedAt ?? null,
  };
}

export interface ListSlaPoliciesOpts {
  q?: string;
  page?: number;
  limit?: number;
}

export interface PagedSlaPoliciesResult<T> {
  data: T[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export async function listSlaPolicies(scope: SlaPolicyScope, opts: ListSlaPoliciesOpts = {}) {
  if (scope === "company") {
    const [policy, requests, departments] = await prisma.$transaction([
      prisma.companySlaPolicy.findUnique({ where: { id: COMPANY_SLA_POLICY_ID } }),
      prisma.request.count(),
      prisma.department.count(),
    ]);
    const row = {
      scope,
      targetId: COMPANY_SLA_POLICY_ID,
      targetName: "Toàn bộ công ty",
      targetCode: COMPANY_SLA_POLICY_ID,
      hasPolicy: Boolean(policy),
      status: slaPolicyStatus(Boolean(policy)),
      inheritedFrom: null,
      policy: materializePolicy(policy),
      counts: { requests, departments },
      updatedAt: policy?.updatedAt ?? null,
    };
    return { data: [row], total: 1, page: 1, limit: 1, totalPages: 1 };
  }

  const companyPolicy = await prisma.companySlaPolicy.findUnique({ where: { id: COMPANY_SLA_POLICY_ID } });

  if (scope === "department") {
    const { q, page = 1, limit = 50 } = opts;
    const safePage = Math.max(1, page);
    const safeLimit = Math.min(200, Math.max(1, limit));
    const where = q
      ? { displayName: { contains: q, mode: "insensitive" as const } }
      : {};
    const [total, departments] = await prisma.$transaction([
      prisma.department.count({ where }),
      prisma.department.findMany({
        where,
        include: { slaPolicy: true, _count: { select: { requests: true, catalogItems: true } } },
        orderBy: { displayName: "asc" },
        skip: (safePage - 1) * safeLimit,
        take: safeLimit,
      }),
    ]);
    const data = departments.map((department) => {
      const inherited = department.slaPolicy ? null : companyPolicy ? "Toàn bộ công ty" : null;
      return {
        scope,
        targetId: department.id,
        targetName: department.displayName,
        targetCode: department.slug,
        hasPolicy: Boolean(department.slaPolicy),
        status: slaPolicyStatus(Boolean(department.slaPolicy), inherited),
        inheritedFrom: inherited,
        policy: materializePolicy(department.slaPolicy ?? companyPolicy),
        counts: {
          requests: department._count.requests,
          catalogItems: department._count.catalogItems,
        },
        updatedAt: department.slaPolicy?.updatedAt ?? null,
      };
    });
    return { data, total, page: safePage, limit: safeLimit, totalPages: Math.ceil(total / safeLimit) };
  }

  const items = await prisma.serviceCatalogItem.findMany({
    where: { isActive: true },
    include: {
      department: { include: { slaPolicy: true } },
      catalogSlaPolicy: true,
      _count: { select: { requests: true } },
    },
    orderBy: [{ departmentId: "asc" }, { sortOrder: "asc" }, { name: "asc" }],
  });
  const data = items.map((item) => {
    const hasPolicy = Boolean(item.catalogSlaPolicy);
    const inherited = item.department.slaPolicy ? item.department.displayName : companyPolicy ? "Toàn bộ công ty" : null;
    return {
      scope,
      targetId: item.id,
      targetName: item.name,
      targetCode: item.slug,
      hasPolicy,
      status: slaPolicyStatus(hasPolicy, inherited),
      inheritedFrom: hasPolicy ? null : inherited,
      department: { id: item.department.id, displayName: item.department.displayName },
      policy: materializePolicy(item.catalogSlaPolicy ?? item.department.slaPolicy ?? companyPolicy),
      counts: { requests: item._count.requests },
      updatedAt: item.catalogSlaPolicy?.updatedAt ?? null,
    };
  });
  return { data, total: data.length, page: 1, limit: data.length || 1, totalPages: 1 };
}

/**
 * Given a department's assetOrgId, collect all related department IDs:
 * - parent department (one level up via AssetOrg.parentId)
 * - all direct child departments (AssetOrg where parentId = this assetOrgId)
 */
async function getRelatedDeptIds(deptId: string): Promise<{ parentDeptId: string | null; childDeptIds: string[] }> {
  const dept = await prisma.department.findUnique({
    where: { id: deptId },
    select: { assetOrgId: true },
  });
  if (!dept?.assetOrgId) return { parentDeptId: null, childDeptIds: [] };

  const assetOrg = await prisma.assetOrg.findUnique({
    where: { id: dept.assetOrgId },
    select: { parentId: true },
  });

  const [parentDept, childOrgs] = await Promise.all([
    assetOrg?.parentId
      ? prisma.department.findFirst({ where: { assetOrgId: assetOrg.parentId }, select: { id: true } })
      : Promise.resolve(null),
    prisma.assetOrg.findMany({
      where: { parentId: dept.assetOrgId },
      select: { id: true },
    }),
  ]);

  const childDeptIds: string[] = [];
  if (childOrgs.length) {
    const childDepts = await prisma.department.findMany({
      where: { assetOrgId: { in: childOrgs.map((o) => o.id) } },
      select: { id: true },
    });
    childDeptIds.push(...childDepts.map((d) => d.id));
  }

  return { parentDeptId: parentDept?.id ?? null, childDeptIds };
}

export async function upsertSlaPolicy(
  scope: SlaPolicyScope,
  targetId: string,
  values: SlaPolicyValues,
  opts: { propagate?: boolean } = {},
) {
  if (scope === "company") {
    await serializableTransaction(async (tx) => {
      await tx.companySlaPolicy.upsert({
        where: { id: COMPANY_SLA_POLICY_ID },
        create: { id: COMPANY_SLA_POLICY_ID, ...values },
        update: values,
      });
    });
    await recalculateActiveRequestsSla();
    return (await listSlaPolicies("company")).data[0];
  }

  if (scope === "department") {
    // Collect related dept IDs before transaction
    const { parentDeptId, childDeptIds } = opts.propagate !== false
      ? await getRelatedDeptIds(targetId)
      : { parentDeptId: null, childDeptIds: [] };

    await serializableTransaction(async (tx) => {
      const exists = await tx.department.count({ where: { id: targetId } });
      if (!exists) throw new AppError("Không tìm thấy phòng ban", 404);

      // Save the target department
      await tx.slaPolicy.upsert({
        where: { departmentId: targetId },
        create: { departmentId: targetId, ...values },
        update: values,
      });

      // Propagate to parent
      if (parentDeptId) {
        await tx.slaPolicy.upsert({
          where: { departmentId: parentDeptId },
          create: { departmentId: parentDeptId, ...values },
          update: values,
        });
      }

      // Propagate to all children
      for (const childId of childDeptIds) {
        await tx.slaPolicy.upsert({
          where: { departmentId: childId },
          create: { departmentId: childId, ...values },
          update: values,
        });
      }
    });
    await recalculateActiveRequestsSla();
    return getDepartmentSlaPolicyRow(targetId);
  }

  await serializableTransaction(async (tx) => {
    const exists = await tx.serviceCatalogItem.count({ where: { id: targetId, isActive: true } });
    if (!exists) throw new AppError("Không tìm thấy dịch vụ", 404);
    await tx.catalogSlaPolicy.upsert({
      where: { catalogItemId: targetId },
      create: { catalogItemId: targetId, ...values },
      update: values,
    });
  });
  await recalculateActiveRequestsSla();
  return getCatalogSlaPolicyRow(targetId);
}

/** Returns only the dept row + catalog items in that dept — used by DEPT_ADMIN. */
export async function listDeptAdminSlaPolicies(scope: Exclude<SlaPolicyScope, "company">, departmentId: string) {
  const companyPolicy = await prisma.companySlaPolicy.findUnique({ where: { id: COMPANY_SLA_POLICY_ID } });

  if (scope === "department") {
    const department = await prisma.department.findUnique({
      where: { id: departmentId },
      include: { slaPolicy: true, _count: { select: { requests: true, catalogItems: true } } },
    });
    if (!department) return { data: [], total: 0, page: 1, limit: 1, totalPages: 0 };
    const inherited = department.slaPolicy ? null : companyPolicy ? "Toàn bộ công ty" : null;
    const row = {
      scope,
      targetId: department.id,
      targetName: department.displayName,
      targetCode: department.slug,
      hasPolicy: Boolean(department.slaPolicy),
      status: slaPolicyStatus(Boolean(department.slaPolicy), inherited),
      inheritedFrom: inherited,
      policy: materializePolicy(department.slaPolicy ?? companyPolicy),
      counts: { requests: department._count.requests, catalogItems: department._count.catalogItems },
      updatedAt: department.slaPolicy?.updatedAt ?? null,
    };
    return { data: [row], total: 1, page: 1, limit: 1, totalPages: 1 };
  }

  // scope === "catalog": only items belonging to this dept
  const items = await prisma.serviceCatalogItem.findMany({
    where: { isActive: true, departmentId },
    include: {
      department: { include: { slaPolicy: true } },
      catalogSlaPolicy: true,
      _count: { select: { requests: true } },
    },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
  });
  const data = items.map((item) => {
    const hasPolicy = Boolean(item.catalogSlaPolicy);
    const inherited = item.department.slaPolicy ? item.department.displayName : companyPolicy ? "Toàn bộ công ty" : null;
    return {
      scope,
      targetId: item.id,
      targetName: item.name,
      targetCode: item.slug,
      hasPolicy,
      status: slaPolicyStatus(hasPolicy, inherited),
      inheritedFrom: hasPolicy ? null : inherited,
      department: { id: item.department.id, displayName: item.department.displayName },
      policy: materializePolicy(item.catalogSlaPolicy ?? item.department.slaPolicy ?? companyPolicy),
      counts: { requests: item._count.requests },
      updatedAt: item.catalogSlaPolicy?.updatedAt ?? null,
    };
  });
  return { data, total: data.length, page: 1, limit: data.length || 1, totalPages: 1 };
}

/** Throws 403 if the target (dept or catalog item) doesn't belong to this DEPT_ADMIN's department. */
export async function assertDeptAdminCanAccessSlaTarget(
  scope: Exclude<SlaPolicyScope, "company">,
  targetId: string,
  departmentId: string,
): Promise<void> {
  if (scope === "department") {
    if (targetId !== departmentId) throw new AppError("Chỉ được cấu hình SLA cho phòng ban của bạn", 403);
    return;
  }
  // scope === "catalog"
  const item = await prisma.serviceCatalogItem.findFirst({
    where: { id: targetId, departmentId, isActive: true },
    select: { id: true },
  });
  if (!item) throw new AppError("Dịch vụ không thuộc phòng ban của bạn", 403);
}

export function getSlaRespondHours(policy: SlaPolicyValues, priority: string): number {
  const p = priority.toLowerCase();
  if (p === "critical") return policy.criticalRespondH;
  if (p === "high") return policy.highRespondH;
  if (p === "medium") return policy.mediumRespondH;
  return policy.lowRespondH;
}

export function getSlaResolveHours(policy: SlaPolicyValues, priority: string): number {
  const p = priority.toLowerCase();
  if (p === "critical") return policy.criticalResolveH;
  if (p === "high") return policy.highResolveH;
  if (p === "medium") return policy.mediumResolveH;
  return policy.lowResolveH;
}

export async function recalculateActiveRequestsSla() {
  const companyPolicy = await prisma.companySlaPolicy.findUnique({ where: { id: COMPANY_SLA_POLICY_ID } });
  const activeRequests = await prisma.request.findMany({
    where: { status: { in: ["OPEN", "IN_PROGRESS", "PENDING_APPROVAL", "ON_HOLD"] } },
    select: {
      id: true,
      createdAt: true,
      priority: true,
      departmentId: true,
      catalogItemId: true,
      slaAccumulatedHoldMs: true,
    },
  });

  const now = new Date();
  for (const req of activeRequests) {
    let policyValues: SlaPolicyValues = DEFAULT_SLA_POLICY;
    if (req.catalogItemId) {
      const catalogPolicy = await prisma.catalogSlaPolicy.findUnique({ where: { catalogItemId: req.catalogItemId } });
      if (catalogPolicy) policyValues = materializePolicy(catalogPolicy);
    }
    if (policyValues === DEFAULT_SLA_POLICY && req.departmentId) {
      const deptPolicy = await prisma.slaPolicy.findUnique({ where: { departmentId: req.departmentId } });
      if (deptPolicy) policyValues = materializePolicy(deptPolicy);
    }
    if (policyValues === DEFAULT_SLA_POLICY && companyPolicy) {
      policyValues = materializePolicy(companyPolicy);
    }

    const respondHours = getSlaRespondHours(policyValues, req.priority);
    const resolveHours = getSlaResolveHours(policyValues, req.priority);

    const holdMs = req.slaAccumulatedHoldMs || 0;
    const slaRespondDeadline = new Date(req.createdAt.getTime() + respondHours * 3_600_000 + holdMs);
    const slaDeadline = new Date(req.createdAt.getTime() + resolveHours * 3_600_000 + holdMs);

    await prisma.request.update({
      where: { id: req.id },
      data: {
        slaRespondDeadline,
        slaDeadline,
        slaRespondBreached: now > slaRespondDeadline,
        slaBreached: now > slaDeadline,
      },
    });
  }
}

export async function deleteSlaPolicy(scope: SlaPolicyScope, targetId: string) {
  if (scope === "company") {
    await prisma.companySlaPolicy.deleteMany({ where: { id: COMPANY_SLA_POLICY_ID } });
  } else if (scope === "department") {
    await prisma.slaPolicy.deleteMany({ where: { departmentId: targetId } });
  } else {
    await prisma.catalogSlaPolicy.deleteMany({ where: { catalogItemId: targetId } });
  }
  await recalculateActiveRequestsSla();
}
