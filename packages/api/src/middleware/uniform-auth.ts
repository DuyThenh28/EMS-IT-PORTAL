/**
 * Nạp quyền module đồng phục vào request.
 *
 * Chạy SAU requireAuth (đã có req.user từ header x-user-* do proxy Next.js gắn).
 * Vai trò của module không nằm trong User.extraRoles — xem giải thích ở
 * lib/uniform-authz.ts — nên phải đọc từ bảng uniform_role_assignments.
 *
 * Một truy vấn cho mỗi request HTTP, kết quả gắn vào req.uniformActor để các
 * handler dùng lại, không truy vấn lặp.
 */
import { NextFunction, Request, Response } from "express";
import { prisma } from "../lib/prisma";
import { logger } from "../lib/logger";
import {
  canCreateUniformRequest,
  canViewAsHc,
  canManageUniformRoles,
  hasAnyUniformAccess,
  isUniformHc,
  isUniformSecretary,
  type UniformActor,
} from "../lib/uniform-authz";
import { SCOPE_TYPE, UNIFORM_ROLE, type UniformRole } from "../lib/uniform-constants";
import { projectKeyOf } from "../lib/uniform-project";
import { expandProjectScopes } from "../lib/uniform-scope";
import { GROUP_INHERITED_ROLES } from "../services/uniform-mail-group.service";

export { expandProjectScopes };

declare global {
  namespace Express {
    interface Request {
      uniformActor?: UniformActor;
    }
  }
}

export async function loadUniformActor(userId: string, coreRole: string): Promise<UniformActor> {
  const [roles, scopes, me] = await Promise.all([
    prisma.uniformRoleAssignment.findMany({ where: { userId }, select: { role: true } }),
    prisma.uniformSecretaryScope.findMany({ where: { userId }, select: { scopeType: true, scopeValue: true } }),
    prisma.user.findUnique({ where: { id: userId }, select: { email: true } }),
  ]);
  // Mail nhóm (30/10/2026): thành viên nhận vai trò Thư ký / Tuyển dụng + phạm vi của nhóm — services/uniform-mail-group.service.ts.
  const group = await groupGrants(userId, me?.email ?? null);
  const actor: UniformActor = {
    userId,
    coreRole,
    uniformRoles: [...new Set([...roles.map((r) => r.role as UniformRole), ...group.roles])],
    scopes: await expandProjectScopes([...scopes, ...group.scopes]),
    peerUserIds: group.peerUserIds,
  };
  // Tuyển dụng (HC 12/10/2026): phạm vi tự động = mọi đơn vị khối văn phòng (asset_orgs.dept), không gán tay.
  // Giới hạn "chỉ người đang thử việc" kiểm ở resolveOnBehalf.
  if (actor.uniformRoles.includes(UNIFORM_ROLE.RECRUITER)) {
    actor.secretaryScopes = actor.uniformRoles.includes(UNIFORM_ROLE.SECRETARY) ? actor.scopes : [];
    const offices = await prisma.assetOrg.findMany({ where: { dept: true }, select: { id: true } });
    actor.scopes = [...actor.scopes, ...offices.map((o) => ({ scopeType: SCOPE_TYPE.ORG, scopeValue: o.id }))];
  }
  // HC 12/10/2026: BỎ "nhân viên công trường soạn nháp giùm thư ký" (07/10/2026) — không còn tự cấp quyền
  // cho người không có vai trò. actor.siteHelper không được đặt nữa ⇒ isSiteHelper() luôn false.
  return actor;
}

/** Vai trò + phạm vi nhận từ các mail nhóm người này đang là thành viên; peerUserIds = nhóm + bạn cùng nhóm. */
async function groupGrants(userId: string, email: string | null) {
  const none = { roles: [] as UniformRole[], scopes: [] as { scopeType: string; scopeValue: string }[], peerUserIds: [] as string[] };
  if (!email) return none;
  const groupIds = (await prisma.uniformMailGroupMember.findMany({
    where: { email: email.trim().toLowerCase() },
    select: { groupUserId: true },
  })).map((m) => m.groupUserId);
  if (groupIds.length === 0) return none;
  const [roles, scopes, mates] = await Promise.all([
    prisma.uniformRoleAssignment.findMany({ where: { userId: { in: groupIds }, role: { in: [...GROUP_INHERITED_ROLES] } }, select: { userId: true, role: true } }),
    prisma.uniformSecretaryScope.findMany({ where: { userId: { in: groupIds } }, select: { userId: true, scopeType: true, scopeValue: true } }),
    prisma.uniformMailGroupMember.findMany({ where: { groupUserId: { in: groupIds } }, select: { email: true } }),
  ]);
  const granting = new Set(roles.map((r) => r.userId));
  const mateUsers = await prisma.user.findMany({
    where: { email: { in: [...new Set(mates.map((m) => m.email))], mode: "insensitive" } },
    select: { id: true },
  });
  return {
    roles: roles.map((r) => r.role as UniformRole),
    scopes: scopes.filter((s) => granting.has(s.userId)).map(({ scopeType, scopeValue }) => ({ scopeType, scopeValue })),
    peerUserIds: [...new Set([...groupIds, ...mateUsers.map((u) => u.id)])].filter((id) => id !== userId),
  };
}

/** Gắn req.uniformActor. Không tự từ chối — việc gác để các hàm require* bên dưới làm. */
export async function attachUniformActor(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const user = req.user;
    if (!user) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }
    req.uniformActor = await loadUniformActor(user.id, user.role);
    next();
  } catch (err) {
    logger.error({ err, userId: req.user?.id }, "uniform: không nạp được quyền");
    res.status(500).json({ error: "Internal server error" });
  }
}

function deny(req: Request, res: Response, required: string): void {
  logger.warn(
    {
      userId: req.user?.id,
      coreRole: req.user?.role,
      uniformRoles: req.uniformActor?.uniformRoles,
      required,
      method: req.method,
      path: req.path,
    },
    "uniform authz_denied",
  );
  res.status(403).json({ error: "Bạn không có quyền thực hiện thao tác này" });
}

/** Cổng chung: phải có ít nhất một vai trò trong module. */
export function requireUniformAccess(req: Request, res: Response, next: NextFunction): void {
  if (!req.uniformActor || !hasAnyUniformAccess(req.uniformActor)) return deny(req, res, "ANY_UNIFORM_ROLE");
  next();
}

/** Được tạo yêu cầu: thư ký / HC, hoặc nhân viên công trường (chỉ nháp — route tự kiểm). */
export function requireRequestCreator(req: Request, res: Response, next: NextFunction): void {
  if (!req.uniformActor || !canCreateUniformRequest(req.uniformActor)) return deny(req, res, "REQUEST_CREATOR");
  next();
}

/** Thư ký trở lên (HC và admin cũng qua được). */
export function requireSecretary(req: Request, res: Response, next: NextFunction): void {
  if (!req.uniformActor || !isUniformSecretary(req.uniformActor)) return deny(req, res, "SECRETARY");
  next();
}

/** Hành chính trở lên — chốt số lượng, cấp phát, quản lý kho (BR-32). */
export function requireHc(req: Request, res: Response, next: NextFunction): void {
  if (!req.uniformActor || !isUniformHc(req.uniformActor)) return deny(req, res, "HC");
  next();
}

/** Chỉ XEM những gì HC xem — HC/admin và Trưởng phòng HC (27/10/2026). Không dùng cho route ghi. */
export function requireHcView(req: Request, res: Response, next: NextFunction): void {
  if (!req.uniformActor || !canViewAsHc(req.uniformActor)) return deny(req, res, "HC_VIEW");
  next();
}

/** Quản trị module — chính sách, danh mục, phân quyền. */
export function requireUniformAdmin(req: Request, res: Response, next: NextFunction): void {
  if (!req.uniformActor) return deny(req, res, "ADMIN");
  const actor = req.uniformActor;
  const ok = actor.coreRole === "ADMIN" || actor.coreRole === "IT" || actor.uniformRoles.includes("ADMIN");
  if (!ok) return deny(req, res, "ADMIN");
  next();
}

/** Quản lý phân quyền module Đồng phục (ADMIN/IT hệ thống hoặc ADMIN/HC module). */
export function requireManageUniformRoles(req: Request, res: Response, next: NextFunction): void {
  if (!req.uniformActor || !canManageUniformRoles(req.uniformActor)) return deny(req, res, "MANAGE_UNIFORM_ROLES");
  next();
}
