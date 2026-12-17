/**
 * MAIL NHÓM ĐỒNG PHỤC (Thy 30/10/2026). HC thêm mail nhóm (vd tuyendung@…) ở trang Phân quyền ⇒ hệ thống tạo
 * một tài khoản theo email đó để gán vai trò / phạm vi như một người. Thành viên đọc từ Microsoft Graph lúc thêm,
 * khi HC bấm "Đồng bộ" và mỗi sáng 05:00 (sau đồng bộ Workday). Ai rời nhóm thì lần đồng bộ sau mất quyền.
 *
 * Nhận quyền: middleware/uniform-auth.ts loadUniformActor — thành viên nhận vai trò THƯ KÝ / TUYỂN DỤNG của
 * nhóm (không nhận HC / Admin / Quản lý — quyền cao phải gán đích danh) cùng phạm vi của nhóm, và xem / xác
 * nhận nhận hàng được yêu cầu của nhau (actor.peerUserIds).
 */
import { prisma } from "../lib/prisma";
import { logger } from "../lib/logger";
import { AppError } from "../lib/app-error";
import { getGroupMembersByMail } from "./graph.service";

/** Vai trò thành viên được nhận từ nhóm. */
export const GROUP_INHERITED_ROLES = ["SECRETARY", "RECRUITER"] as const;

export async function listMailGroups() {
  const groups = await prisma.uniformMailGroup.findMany({
    include: { members: { select: { email: true, name: true }, orderBy: { email: "asc" } } },
    orderBy: { createdAt: "asc" },
  });
  const users = await prisma.user.findMany({
    where: { id: { in: groups.map((g) => g.userId) } },
    select: { id: true, name: true, email: true, uniformRoles: { select: { role: true } } },
  });
  const byId = new Map(users.map((u) => [u.id, u]));
  return groups.map((g) => ({
    userId: g.userId,
    email: byId.get(g.userId)?.email ?? "",
    name: byId.get(g.userId)?.name ?? g.displayName ?? "",
    roles: byId.get(g.userId)?.uniformRoles.map((r) => r.role) ?? [],
    displayName: g.displayName,
    lastSyncAt: g.lastSyncAt,
    lastError: g.lastError,
    members: g.members,
  }));
}

/** Đọc lại thành viên từ Graph. Lỗi ⇒ ghi lastError, GIỮ danh sách cũ (Graph chập chờn không làm mất quyền cả team). */
export async function syncMailGroup(userId: string): Promise<{ ok: boolean; members: number; error?: string }> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { email: true } });
  if (!user) throw new AppError("Không tìm thấy mail nhóm", 404);
  try {
    const g = await getGroupMembersByMail(user.email);
    await prisma.$transaction([
      prisma.uniformMailGroupMember.deleteMany({ where: { groupUserId: userId } }),
      prisma.uniformMailGroupMember.createMany({ data: g.members.map((m) => ({ groupUserId: userId, email: m.email, name: m.name })) }),
      prisma.uniformMailGroup.update({ where: { userId }, data: { graphId: g.graphId, displayName: g.displayName, lastSyncAt: new Date(), lastError: null } }),
    ]);
    return { ok: true, members: g.members.length };
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    await prisma.uniformMailGroup.update({ where: { userId }, data: { lastError: error } });
    logger.warn({ userId, error }, "[Uniform] đọc thành viên mail nhóm thất bại");
    return { ok: false, members: await prisma.uniformMailGroupMember.count({ where: { groupUserId: userId } }), error };
  }
}

export async function syncAllMailGroups() {
  const groups = await prisma.uniformMailGroup.findMany({ select: { userId: true } });
  let ok = 0;
  for (const g of groups) if ((await syncMailGroup(g.userId)).ok) ok++;
  return { groups: groups.length, ok };
}

export async function addMailGroup(email: string, name: string | null, actorId: string) {
  const mail = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) throw new AppError("Địa chỉ mail không hợp lệ", 400);
  if (await prisma.assetEmployee.findFirst({ where: { businessEmail: { equals: mail, mode: "insensitive" } }, select: { id: true } })) {
    throw new AppError("Đây là mail của một nhân viên, không phải mail nhóm — gán quyền cho người đó như bình thường", 400);
  }
  const user = await prisma.user.upsert({ where: { email: mail }, update: {}, create: { email: mail, name: name?.trim() || mail } });
  if (await prisma.uniformMailGroup.findUnique({ where: { userId: user.id } })) throw new AppError("Mail nhóm này đã có", 409);
  await prisma.uniformMailGroup.create({ data: { userId: user.id, createdById: actorId } });
  const sync = await syncMailGroup(user.id);
  return { userId: user.id, ...sync };
}

/** Gỡ mail nhóm: bỏ luôn vai trò + phạm vi của tài khoản nhóm (thành viên mất quyền ngay). */
export async function removeMailGroup(userId: string) {
  const group = await prisma.uniformMailGroup.findUnique({ where: { userId } });
  if (!group) throw new AppError("Không tìm thấy mail nhóm", 404);
  await prisma.$transaction([
    prisma.uniformSecretaryScope.deleteMany({ where: { userId } }),
    prisma.uniformRoleAssignment.deleteMany({ where: { userId } }),
    prisma.uniformMailGroup.delete({ where: { userId } }),
  ]);
}
