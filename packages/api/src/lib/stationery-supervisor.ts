// Logic xác định người duyệt riêng cho module Văn phòng phẩm (tách từ employee-supervisor.ts, commit 5532300).
// KHÔNG import file này từ assets / requests / workflow — các luồng đó dùng lib/employee-supervisor.ts.
import { prisma } from "./prisma";

export const DYNAMIC_SUPERVISOR_TARGETS = ["directSupervisor", "seniorManager", "userManager", "orgManager"] as const;
export type DynamicSupervisorTarget = (typeof DYNAMIC_SUPERVISOR_TARGETS)[number];

type SupervisorClient = {
  user: {
    findUnique: typeof prisma.user.findUnique;
    findFirst: typeof prisma.user.findFirst;
    upsert?: typeof prisma.user.upsert;
  };
  assetEmployee: {
    findFirst: typeof prisma.assetEmployee.findFirst;
    findUnique: typeof prisma.assetEmployee.findUnique;
  };
  department?: {
    findFirst: typeof prisma.department.findFirst;
  };
};

export interface ResolvedSupervisorUser {
  id: string;
  name: string | null;
  email: string;
  departmentId: string | null;
}

export interface RequesterEmployeeChain {
  requesterUser: { id: string; email: string; departmentId: string | null; managerId: string | null } | null;
  requesterEmployee: {
    id: string;
    code: string | null;
    name: string | null;
    jobTitle: string | null;
    department: string | null;
    orgStructureId: string | null;
    directSupervisorId: string | null;
    seniorManagerId: string | null;
    orgManagerId: string | null;
    businessEmail: string | null;
    mobilePhone: string | null;
  } | null;
  directSupervisor: {
    employeeId: string;
    name: string | null;
    jobTitle: string | null;
    department: string | null;
    orgStructureId: string | null;
    businessEmail: string | null;
    mobilePhone: string | null;
    user: ResolvedSupervisorUser | null;
  } | null;
  seniorManager: {
    employeeId: string;
    name: string | null;
    jobTitle: string | null;
    department: string | null;
    orgStructureId: string | null;
    businessEmail: string | null;
    mobilePhone: string | null;
    user: ResolvedSupervisorUser | null;
  } | null;
  orgManager: {
    employeeId: string;
    name: string | null;
    jobTitle: string | null;
    department: string | null;
    orgStructureId: string | null;
    businessEmail: string | null;
    mobilePhone: string | null;
    user: ResolvedSupervisorUser | null;
  } | null;
}

export function normalizeDynamicSupervisorTarget(value: unknown): DynamicSupervisorTarget {
  return DYNAMIC_SUPERVISOR_TARGETS.includes(value as DynamicSupervisorTarget)
    ? value as DynamicSupervisorTarget
    : "directSupervisor";
}

export function isSupervisorSelfOrDuplicate(
  sup: { id: string; code?: string | null; name?: string | null; businessEmail?: string | null } | null | undefined,
  emp: { id: string; code?: string | null; name?: string | null; businessEmail?: string | null },
  others: Array<{ id: string; code?: string | null; name?: string | null; businessEmail?: string | null } | null | undefined> = []
): boolean {
  if (!sup) return true;
  if (sup.id === emp.id) return true;
  if (sup.code && emp.code && sup.code.trim().toLowerCase() === emp.code.trim().toLowerCase()) return true;
  if (sup.name && emp.name && sup.name.trim().toLowerCase() === emp.name.trim().toLowerCase()) return true;
  if (sup.businessEmail && emp.businessEmail && sup.businessEmail.trim().toLowerCase() === emp.businessEmail.trim().toLowerCase()) return true;

  for (const other of others) {
    if (!other) continue;
    if (other.id === sup.id) return true;
    if (other.code && sup.code && other.code.trim().toLowerCase() === sup.code.trim().toLowerCase()) return true;
    if (other.name && sup.name && other.name.trim().toLowerCase() === sup.name.trim().toLowerCase()) return true;
    if (other.businessEmail && sup.businessEmail && other.businessEmail.trim().toLowerCase() === sup.businessEmail.trim().toLowerCase()) return true;
  }
  return false;
}

export async function resolveRequesterEmployeeChain(
  requesterId: string,
  client: SupervisorClient = prisma,
  opts?: { allowUserUpsert?: boolean },
): Promise<RequesterEmployeeChain> {
  const allowUserUpsert = opts?.allowUserUpsert ?? false;
  const requesterUser = await client.user.findUnique({
    where: { id: requesterId },
    select: { id: true, email: true, departmentId: true, managerId: true },
  });
  if (!requesterUser?.email) {
    return { requesterUser: requesterUser ?? null, requesterEmployee: null, directSupervisor: null, seniorManager: null, orgManager: null };
  }

  const requesterEmployee = await client.assetEmployee.findFirst({
    where: { businessEmail: { equals: requesterUser.email, mode: "insensitive" } },
    select: {
      id: true,
      code: true,
      name: true,
      jobTitle: true,
      department: true,
      orgStructureId: true,
      directSupervisorId: true,
      seniorManagerId: true,
      orgManagerId: true,
      businessEmail: true,
      mobilePhone: true,
    },
  });

  if (!requesterEmployee) {
    return { requesterUser, requesterEmployee: null, directSupervisor: null, seniorManager: null, orgManager: null };
  }

  const directSupervisor = await resolveSupervisorEmployee(
    requesterEmployee.directSupervisorId ?? null,
    requesterEmployee,
    client,
    [],
    allowUserUpsert
  );
  const seniorManager = await resolveSupervisorEmployee(
    requesterEmployee.seniorManagerId ?? null,
    requesterEmployee,
    client,
    [directSupervisor ? { id: directSupervisor.employeeId, name: directSupervisor.name, businessEmail: directSupervisor.businessEmail } : null],
    allowUserUpsert
  );
  const orgManager = await resolveSupervisorEmployee(
    requesterEmployee.orgManagerId ?? null,
    requesterEmployee,
    client,
    [
      directSupervisor ? { id: directSupervisor.employeeId, name: directSupervisor.name, businessEmail: directSupervisor.businessEmail } : null,
      seniorManager ? { id: seniorManager.employeeId, name: seniorManager.name, businessEmail: seniorManager.businessEmail } : null,
    ],
    allowUserUpsert
  );

  return { requesterUser, requesterEmployee, directSupervisor, seniorManager, orgManager };
}

export async function resolveSupervisorUserForRequester(
  requesterId: string,
  target: DynamicSupervisorTarget = "directSupervisor",
  client: SupervisorClient = prisma,
): Promise<ResolvedSupervisorUser | null> {
  const normalizedTarget = normalizeDynamicSupervisorTarget(target);

  if (normalizedTarget === "userManager") {
    const requester = await client.user.findUnique({
      where: { id: requesterId },
      select: {
        id: true,
        email: true,
        manager: { select: { id: true, name: true, email: true, departmentId: true } },
      },
    });
    if (requester?.manager && requester.manager.id !== requester.id && requester.manager.email.toLowerCase() !== requester.email.toLowerCase()) {
      return requester.manager;
    }
  }

  const chain = await resolveRequesterEmployeeChain(requesterId, client);
  if (normalizedTarget === "orgManager") return chain.orgManager?.user ?? null;
  if (normalizedTarget === "seniorManager") return chain.seniorManager?.user ?? null;

  if (normalizedTarget === "directSupervisor") {
    const directTier = chain.directSupervisor ? evaluateApprovalAuthority(chain.directSupervisor.jobTitle).tier : 3;
    const seniorTier = chain.seniorManager ? evaluateApprovalAuthority(chain.seniorManager.jobTitle).tier : 3;

    // Nếu Direct Supervisor chỉ là cấp phó/chuyên môn (Tier 2/3) nhưng Senior Manager là Chỉ huy trưởng / Trưởng phòng (Tier 1):
    // Ưu tiên cấp có thẩm quyền phê duyệt chuẩn
    if (directTier > 1 && seniorTier === 1 && chain.seniorManager?.user) {
      return chain.seniorManager.user;
    }
    return chain.directSupervisor?.user ?? chain.seniorManager?.user ?? chain.orgManager?.user ?? null;
  }

  // Mặc định cấp quản lý gần nhất: Direct (C1) -> Senior (C2) -> Org (C3)
  return chain.directSupervisor?.user ?? chain.seniorManager?.user ?? chain.orgManager?.user ?? null;
}

async function resolveSupervisorEmployee(
  employeeId: string | null,
  requesterEmp: { id: string; code?: string | null; name?: string | null; businessEmail?: string | null } | null,
  client: SupervisorClient,
  others: Array<{ id: string; code?: string | null; name?: string | null; businessEmail?: string | null } | null | undefined> = [],
  allowUserUpsert = false
): Promise<RequesterEmployeeChain["directSupervisor"]> {
  if (!employeeId) return null;
  const employee = await client.assetEmployee.findUnique({
    where: { id: employeeId },
    select: {
      id: true,
      code: true,
      name: true,
      jobTitle: true,
      department: true,
      orgStructureId: true,
      businessEmail: true,
      mobilePhone: true,
      dateQuit: true,
    },
  });
  if (!employee) return null;
  if (employee.dateQuit && new Date(employee.dateQuit) <= new Date()) return null;
  if (requesterEmp && isSupervisorSelfOrDuplicate(employee, requesterEmp, others)) return null;

  let user = employee.businessEmail
    ? await client.user.findFirst({
      where: { email: { equals: employee.businessEmail, mode: "insensitive" } },
      select: { id: true, name: true, email: true, departmentId: true },
    })
    : null;

  if (!user && allowUserUpsert && employee.businessEmail && client.user.upsert) {
    try {
      const userDept = employee.orgStructureId && client.department
        ? await client.department.findFirst({ where: { assetOrgId: employee.orgStructureId } })
        : null;
      user = await client.user.upsert({
        where: { email: employee.businessEmail.trim().toLowerCase() },
        update: { ...(userDept?.id ? { departmentId: userDept.id } : {}) },
        create: {
          email: employee.businessEmail.trim().toLowerCase(),
          name: employee.name,
          role: "USER",
          departmentId: userDept?.id ?? null,
        },
        select: { id: true, name: true, email: true, departmentId: true },
      });
    } catch {
      // ignore upsert errors
    }
  }

  return {
    employeeId: employee.id,
    name: employee.name,
    jobTitle: employee.jobTitle,
    department: employee.department,
    orgStructureId: employee.orgStructureId,
    businessEmail: employee.businessEmail,
    mobilePhone: employee.mobilePhone,
    user,
  };
}

export interface SupervisorResult {
  userId?: string | null;
  name: string;
  email: string;
  jobTitle?: string | null;
  department?: string | null;
  mobilePhone?: string | null;
  source:
    | "manager"
    | "directSupervisor"
    | "seniorManager"
    | "orgManager"
    | "supervisorChain"
    | "projectManager"
    | "projectDirector"
    | "deptManager"
    | "deputyManager";
  sourceLabel: string;
}

export type ApprovalAuthorityTier = 1 | 2 | 3;

export interface ApprovalAuthorityInfo {
  tier: ApprovalAuthorityTier;
  roleCategory: "PM" | "PD" | "DEPT_HEAD" | "DEPUTY" | "SUPERVISOR";
}

/**
 * Đánh giá thẩm quyền phê duyệt dựa trên chức danh (jobTitle) và cấp bậc (employeeLevel) từ Workday:
 * - Tier 1 (Thẩm quyền chuẩn): Chỉ huy trưởng (PM / Acting PM / MEP PM / Site Manager),
 *   Giám đốc dự án (PD / Acting PD), Trưởng bộ phận / Quản lý (Manager / Head of / Director / L5+).
 * - Tier 2 (Cấp phó phụ trách): Chỉ huy phó (Deputy PM / Acting Deputy PM), Cấp phó phòng ban (Deputy Manager, L4).
 * - Tier 3 (Giám sát / Chuyên môn trực tiếp): Trưởng nhóm kỹ thuật (Lead), Kỹ sư / Chuyên viên (L1 - L3).
 */
export function evaluateApprovalAuthority(
  jobTitle: string | null | undefined,
  employeeLevel?: string | null | undefined
): ApprovalAuthorityInfo {
  const title = (jobTitle || "").toLowerCase().trim();
  const level = (employeeLevel || "").toUpperCase().trim();

  // 1. Nhận diện cấp phó (Deputy) trước để tránh match nhầm từ "manager" / "director"
  const isDeputy = title.includes("deputy") || title.includes("phó ") || title.startsWith("phó");

  // 2. Nhận diện Giám đốc dự án / Project Director (PD)
  const isProjectDirector =
    !isDeputy &&
    (title.includes("project director") ||
      title.includes("giám đốc dự án") ||
      title.includes("mep project director") ||
      title.includes("acting project director") ||
      title.includes("acting mep project director"));

  // 3. Nhận diện Chỉ huy trưởng / Project Manager (PM)
  const isProjectManager =
    !isDeputy &&
    (title.includes("project manager") ||
      title.includes("site manager") ||
      title.includes("chỉ huy trưởng") ||
      title.includes("mep project manager") ||
      title.includes("seinor project manager") ||
      title.includes("senior project manager") ||
      title.includes("acting project manager") ||
      title.includes("acting mep project manager"));

  // 4. Nhận diện Trưởng phòng / Trưởng bộ phận / Giám đốc khối (Khối Văn phòng)
  const isHighLevel = /([5-8]_L[5-8]|L[5-8])/i.test(level);
  const isDeptHead =
    !isDeputy &&
    !isProjectDirector &&
    !isProjectManager &&
    (title.includes("head of") ||
      title.includes("director") ||
      title.includes("chief") ||
      title.includes("trưởng phòng") ||
      title.includes("giám đốc") ||
      title.includes("general manager") ||
      title.includes("managing director") ||
      title.includes("ceo") ||
      title.includes("manager") ||
      isHighLevel);

  if (isProjectDirector) {
    return {
      tier: 1,
      roleCategory: "PD",
    };
  }

  if (isProjectManager) {
    return {
      tier: 1,
      roleCategory: "PM",
    };
  }

  if (isDeptHead) {
    return {
      tier: 1,
      roleCategory: "DEPT_HEAD",
    };
  }

  if (isDeputy || /([4]_L4|L4)/i.test(level)) {
    return {
      tier: 2,
      roleCategory: "DEPUTY",
    };
  }

  return {
    tier: 3,
    roleCategory: "SUPERVISOR",
  };
}

/**
 * Tra cứu cấp quản lý gần nhất của User theo thứ tự ưu tiên:
 * 1. Ưu tiên hàng đầu: Quản lý trực tiếp của User (managerId trong bảng User nếu khác chính mình).
 * 2. Nếu chưa có: Kiểm tra chuỗi quản lý Workday theo thứ tự GẦN NHẤT:
 *    - Cấp 1 (Direct Supervisor)
 *    - Cấp 2 (Senior Manager)
 *    - Cấp 3 (Org Manager)
 *    (Đã lọc bỏ các trường hợp trùng chính nhân viên hoặc trùng cấp đã xét).
 * 3. Nếu cả 3 cấp trên chưa có: Leo tiếp chuỗi quản lý cấp trên (phòng trường hợp chuỗi tổ chức dài).
 * 4. Nếu không có bất kỳ cấp nào: Trả về null.
 *
 * @param opts.userId - ID của User (nếu có)
 * @param opts.email - Email của User (nếu có)
 * @param requireUserAccount - Nếu true, đảm bảo có tài khoản User (tự động upsert nếu chưa có để nhận phê duyệt).
 */
export async function resolveManagerOrSupervisorChain(
  opts: { userId?: string | null; email?: string | null },
  requireUserAccount = false,
  client: SupervisorClient = prisma,
): Promise<SupervisorResult | null> {
  const { userId, email } = opts;
  if (!userId && !email) return null;

  // Tìm thông tin User nếu có userId
  let user: {
    id: string;
    email: string;
    managerId: string | null;
    manager: {
      id: string;
      name: string | null;
      email: string;
      departmentId: string | null;
      department: { displayName: string } | null;
    } | null;
  } | null = null;

  if (userId && userId !== "public-intake") {
    user = await client.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        managerId: true,
        manager: {
          select: {
            id: true,
            name: true,
            email: true,
            departmentId: true,
            department: { select: { displayName: true } },
          },
        },
      },
    });
    if (user?.email?.toLowerCase() === "public-intake@system.local") {
      user = null;
    }
  }
  if (!user && email) {
    user = await client.user.findFirst({
      where: { email: { equals: email.trim(), mode: "insensitive" } },
      select: {
        id: true,
        email: true,
        managerId: true,
        manager: {
          select: {
            id: true,
            name: true,
            email: true,
            departmentId: true,
            department: { select: { displayName: true } },
          },
        },
      },
    });
  }

  const lookupEmail = email?.trim() || user?.email;
  if (!lookupEmail || lookupEmail.toLowerCase() === "public-intake@system.local") return null;

  // 1. ƯU TIÊN HÀNG ĐẦU: Tra cứu cấp quản lý phê duyệt từ dữ liệu WorkDay (AssetEmployee)
  // Khi có dữ liệu từ WD thì REPLACE hoàn toàn cho data gốc (user.managerId)
  let requesterEmp = await client.assetEmployee.findFirst({
    where: { businessEmail: { equals: lookupEmail.trim(), mode: "insensitive" } },
    select: {
      id: true,
      code: true,
      name: true,
      businessEmail: true,
      jobTitle: true,
      department: true,
      directSupervisorId: true,
      seniorManagerId: true,
      orgManagerId: true,
    },
  });

  // Fallback: Tìm theo tiền tố email nếu email trong User khác một chút so với Workday (vd minhnn -> minhnn01@coteccons.vn)
  if (!requesterEmp && lookupEmail.includes("@")) {
    const userPrefix = lookupEmail.split("@")[0].trim().toLowerCase();
    requesterEmp = await client.assetEmployee.findFirst({
      where: {
        OR: [
          { businessEmail: { startsWith: `${userPrefix}@`, mode: "insensitive" } },
          { code: { equals: userPrefix, mode: "insensitive" } },
        ],
        dateQuit: null,
      },
      select: {
        id: true,
        code: true,
        name: true,
        businessEmail: true,
        jobTitle: true,
        department: true,
        directSupervisorId: true,
        seniorManagerId: true,
        orgManagerId: true,
      },
    });
  }

  if (requesterEmp) {
    interface ValidCandidate {
      emp: {
        id: string;
        code: string | null;
        name: string;
        jobTitle: string | null;
        department: string | null;
        orgStructureId: string | null;
        businessEmail: string;
        mobilePhone: string | null;
      };
      source: SupervisorResult["source"];
      tier: ApprovalAuthorityTier;
      roleCategory: "PM" | "PD" | "DEPT_HEAD" | "DEPUTY" | "SUPERVISOR";
      levelOrder: number;
    }

    const validCandidates: ValidCandidate[] = [];
    const visitedEmpIds = new Set<string>();
    if (requesterEmp.id) visitedEmpIds.add(requesterEmp.id);

    // Danh sách các cấp quản lý trực tiếp theo sơ đồ: Direct (C1) -> Senior (C2) -> Org (C3)
    const directCandidateLevels: Array<{
      id: string | null;
      source: SupervisorResult["source"];
      levelOrder: number;
    }> = [
      { id: requesterEmp.directSupervisorId, source: "directSupervisor", levelOrder: 1 },
      { id: requesterEmp.seniorManagerId, source: "seniorManager", levelOrder: 2 },
      { id: requesterEmp.orgManagerId, source: "orgManager", levelOrder: 3 },
    ];

    for (const cand of directCandidateLevels) {
      if (!cand.id || visitedEmpIds.has(cand.id)) continue;
      visitedEmpIds.add(cand.id);

      const supEmp = await client.assetEmployee.findUnique({
        where: { id: cand.id },
        select: {
          id: true,
          code: true,
          name: true,
          jobTitle: true,
          employeeLevel: true,
          department: true,
          orgStructureId: true,
          businessEmail: true,
          mobilePhone: true,
          dateQuit: true,
        },
      });

      if (!supEmp) continue;
      if (supEmp.dateQuit && new Date(supEmp.dateQuit) <= new Date()) continue;
      if (isSupervisorSelfOrDuplicate(supEmp, requesterEmp)) continue;
      if (!supEmp.businessEmail || !supEmp.businessEmail.includes("@")) continue;

      const authInfo = evaluateApprovalAuthority(supEmp.jobTitle, (supEmp as any).employeeLevel);
      validCandidates.push({
        emp: {
          id: supEmp.id,
          code: supEmp.code,
          name: supEmp.name,
          jobTitle: supEmp.jobTitle,
          department: supEmp.department,
          orgStructureId: supEmp.orgStructureId,
          businessEmail: supEmp.businessEmail,
          mobilePhone: supEmp.mobilePhone,
        },
        source: cand.source,
        tier: authInfo.tier,
        roleCategory: authInfo.roleCategory,
        levelOrder: cand.levelOrder,
      });
    }

    // Nếu cả 3 cấp trực tiếp chưa có ai thuộc Tier 1 (PM / PD / Trưởng phòng), leo tiếp chuỗi quản lý cấp trên
    const hasTier1 = validCandidates.some((c) => c.tier === 1);
    if (!hasTier1) {
      let currentSupId = requesterEmp.directSupervisorId || requesterEmp.seniorManagerId || requesterEmp.orgManagerId;
      let depth = 0;
      while (currentSupId && depth < 8) {
        const parentSup = await client.assetEmployee.findUnique({
          where: { id: currentSupId },
          select: {
            id: true,
            directSupervisorId: true,
            seniorManagerId: true,
            orgManagerId: true,
          },
        });
        if (!parentSup) break;

        const nextCandidates = [parentSup.directSupervisorId, parentSup.seniorManagerId, parentSup.orgManagerId].filter(
          (id): id is string => Boolean(id && !visitedEmpIds.has(id))
        );
        if (nextCandidates.length === 0) break;

        let foundTier1 = false;
        for (const nextId of nextCandidates) {
          visitedEmpIds.add(nextId);
          const nextEmp = await client.assetEmployee.findUnique({
            where: { id: nextId },
            select: {
              id: true,
              code: true,
              name: true,
              jobTitle: true,
              employeeLevel: true,
              department: true,
              orgStructureId: true,
              businessEmail: true,
              mobilePhone: true,
              dateQuit: true,
            },
          });

          if (!nextEmp) continue;
          if (nextEmp.dateQuit && new Date(nextEmp.dateQuit) <= new Date()) continue;
          if (isSupervisorSelfOrDuplicate(nextEmp, requesterEmp)) continue;
          if (!nextEmp.businessEmail || !nextEmp.businessEmail.includes("@")) continue;

          const authInfo = evaluateApprovalAuthority(nextEmp.jobTitle, (nextEmp as any).employeeLevel);
          validCandidates.push({
            emp: {
              id: nextEmp.id,
              code: nextEmp.code,
              name: nextEmp.name,
              jobTitle: nextEmp.jobTitle,
              department: nextEmp.department,
              orgStructureId: nextEmp.orgStructureId,
              businessEmail: nextEmp.businessEmail,
              mobilePhone: nextEmp.mobilePhone,
            },
            source: "supervisorChain",
            tier: authInfo.tier,
            roleCategory: authInfo.roleCategory,
            levelOrder: 4 + depth,
          });

          if (authInfo.tier === 1) {
            foundTier1 = true;
            break;
          }
        }

        if (foundTier1) break;
        currentSupId = nextCandidates[0] ?? null;
        depth++;
      }
    }

    if (validCandidates.length > 0) {
      // Lựa chọn người phê duyệt tối ưu theo thứ bậc thẩm quyền từ WorkDay:
      // 1. Ưu tiên hàng đầu: Người thuộc Tier 1 (Chỉ huy trưởng PM / Giám đốc PD / Trưởng phòng) gần nhất
      // 2. Nếu không có Tier 1: Cấp phó phụ trách (Deputy PM / Phó phòng - Tier 2) gần nhất
      // 3. Fallback: Direct Supervisor (Tier 3)
      const bestCandidate =
        validCandidates.find((c) => c.tier === 1) ||
        validCandidates.find((c) => c.tier === 2) ||
        validCandidates[0];

      let supUser = await client.user.findFirst({
        where: { email: { equals: bestCandidate.emp.businessEmail, mode: "insensitive" } },
        select: { id: true, name: true, email: true, departmentId: true },
      });

      if (!supUser && requireUserAccount && client.user.upsert) {
        try {
          const userDept = bestCandidate.emp.orgStructureId && client.department
            ? await client.department.findFirst({ where: { assetOrgId: bestCandidate.emp.orgStructureId } })
            : null;
          supUser = await client.user.upsert({
            where: { email: bestCandidate.emp.businessEmail.trim().toLowerCase() },
            update: { ...(userDept?.id ? { departmentId: userDept.id } : {}) },
            create: {
              email: bestCandidate.emp.businessEmail.trim().toLowerCase(),
              name: bestCandidate.emp.name,
              role: "USER",
              departmentId: userDept?.id ?? null,
            },
            select: { id: true, name: true, email: true, departmentId: true },
          });
        } catch {
          // ignore upsert errors
        }
      }

      if (!requireUserAccount || supUser) {
        let finalSource: SupervisorResult["source"] = bestCandidate.source;
        if (bestCandidate.roleCategory === "PM") finalSource = "projectManager";
        else if (bestCandidate.roleCategory === "PD") finalSource = "projectDirector";
        else if (bestCandidate.roleCategory === "DEPT_HEAD") finalSource = "deptManager";
        else if (bestCandidate.roleCategory === "DEPUTY") finalSource = "deputyManager";

        const actualWorkdayTitle = bestCandidate.emp.jobTitle?.trim() || null;

        return {
          userId: supUser?.id || null,
          name: supUser?.name || bestCandidate.emp.name,
          email: supUser?.email || bestCandidate.emp.businessEmail,
          jobTitle: actualWorkdayTitle,
          department: bestCandidate.emp.department || null,
          mobilePhone: bestCandidate.emp.mobilePhone || null,
          source: finalSource,
          sourceLabel: actualWorkdayTitle || "Quản lý trực tiếp",
        };
      }
    }
  }

  // 2. FALLBACK: Nếu hồ sơ WorkDay không có hoặc chuỗi WorkDay không có người quản lý hợp lệ,
  // mới fallback về dữ liệu Quản lý trực tiếp trong bảng User (managerId)
  if (user?.manager && user.manager.id !== user.id && user.manager.email.toLowerCase() !== user.email.toLowerCase()) {
    const mgrEmp = await client.assetEmployee.findFirst({
      where: { businessEmail: { equals: user.manager.email, mode: "insensitive" } },
      select: { jobTitle: true, mobilePhone: true, department: true },
    });

    return {
      userId: user.manager.id,
      name: user.manager.name || "Quản lý trực tiếp",
      email: user.manager.email,
      jobTitle: mgrEmp?.jobTitle || null,
      department: mgrEmp?.department || user.manager.department?.displayName || null,
      mobilePhone: mgrEmp?.mobilePhone || null,
      source: "manager",
      sourceLabel: mgrEmp?.jobTitle || "Quản lý trực tiếp",
    };
  }

  // 3. Nếu tất cả đều không có -> trả về null
  return null;
}

