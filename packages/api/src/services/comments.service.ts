import { prisma } from "../lib/prisma";
import { logger } from "../lib/logger";
import { logAudit } from "../lib/audit";
import { notifyAll } from "../lib/notifier";
import { AppError } from "../lib/app-error";
import { canViewRequest } from "../lib/request-authz";
import { normalizeCommentBody } from "../lib/comment-body";
import { isAdminRole, isAgentRole } from "../lib/roles";
import { getDepartmentFamilyIds } from "../services/users.service";
import { sendBotNotification } from "../lib/bot-notifier";

const COMMENT_EDIT_WINDOW_MS = 15 * 60 * 1000; // 15 minutes

export async function listComments(requestId: string, userId: string, role: string, departmentId?: string | null, userEmail?: string | null) {
  const isAgent = role === "AGENT" || role === "IT" || role === "ADMIN";

  const request = await prisma.request.findUnique({
    where: { id: requestId },
    select: { requesterId: true, assigneeId: true, departmentId: true, publicRequesterEmail: true },
  });
  if (!request) throw new AppError("Request not found", 404);
  const allowedDeptIds = isAgentRole(role) && departmentId ? await getDepartmentFamilyIds(departmentId) : null;
  if (!canViewRequest(role, userId, departmentId, request, userEmail, allowedDeptIds)) throw new AppError("Forbidden", 403);

  const isOwner = request.requesterId === userId;
  const canSeeInternal = isAgent || isOwner;

  return prisma.comment.findMany({
    where: { requestId, ...(canSeeInternal ? {} : { isInternal: false }) },
    include: { author: { select: { id: true, name: true, role: true } } },
    orderBy: { createdAt: "asc" },
  });
}

export async function createComment(
  requestId: string,
  authorId: string,
  role: string,
  departmentId: string | null | undefined,
  body: string,
  isInternal: boolean,
  userEmail?: string | null,
) {
  const normalizedBody = normalizeCommentBody(body);
  const request = await prisma.request.findUnique({
    where: { id: requestId },
    include: {
      requester: { select: { email: true, notifPref: true } },
      watchers: { include: { user: { select: { id: true, email: true, notifPref: true, role: true } } } },
    },
  });
  if (!request) throw new AppError("Request not found", 404);
  const allowedDeptIds = isAgentRole(role) && departmentId ? await getDepartmentFamilyIds(departmentId) : null;
  if (!canViewRequest(role, authorId, departmentId, request, userEmail, allowedDeptIds)) throw new AppError("Forbidden", 403);

  const isStaff = role === "AGENT" || role === "IT" || role === "ADMIN";
  const actualInternal = isStaff ? isInternal : false;

  const comment = await prisma.$transaction(async (tx) => {
    const c = await tx.comment.create({
      data: { requestId, authorId, body: normalizedBody, isInternal: actualInternal },
      include: { author: { select: { id: true, name: true, role: true } } },
    });
    await logAudit(tx, {
      requestId,
      actorId: authorId,
      action: "COMMENT_ADDED",
      meta: { isInternal: actualInternal, preview: normalizedBody.slice(0, 100) },
    });
    return c;
  });

  const STAFF_ROLES = new Set(["AGENT", "IT", "ADMIN"]);
  const allWatchers = (request as any).watchers?.map((w: any) => w.user) ?? [];
  // Internal notes must only go to staff watchers — never leak to non-staff.
  // Also exclude the author from receiving their own notification.
  const notifyWatchers = allWatchers
    .filter((u: any) => u.id !== authorId)
    .filter((u: any) => u.id !== request.requesterId) // requester already notified separately; no duplicate
    .filter((u: any) => !actualInternal || STAFF_ROLES.has(u.role));

  // All notifications are best-effort — a queue/email failure must not undo a committed comment.
  // Skip notify if requester is the author (self-notification).
  const targetRequester = request.requester ?? (request.publicRequesterEmail ? { email: request.publicRequesterEmail, name: request.publicRequesterName, notifPref: "EMAIL" } : null);
  if (!actualInternal && targetRequester && request.requesterId !== authorId) {
    notifyAll([targetRequester], "comment", {
      requestId,
      requestTitle: request.title,
      commentPreview: normalizedBody.slice(0, 200),
      isPublic: !!request.publicRequesterEmail,
      lookupPhrase: request.lookupPhrase,
    }).catch((err) => logger.error({ err }, "[createComment] notify requester error"));
  }
  if (notifyWatchers.length) {
    notifyAll(notifyWatchers, "comment", {
      requestId,
      requestTitle: request.title,
      isInternal: actualInternal,
      commentPreview: normalizedBody.slice(0, 200),
    }).catch((err) => logger.error({ err }, "[createComment] notify watchers error"));
  }

  if (!actualInternal && request.requesterId !== authorId) {
    sendBotNotification(requestId, "comment", `Phản hồi mới cho yêu cầu #${requestId}: "${normalizedBody.slice(0, 150)}"`)
      .catch((err) => logger.error({ err }, "[createComment] bot notify error"));
  }

  return comment;
}

export async function updateComment(commentId: string, authorId: string, body: string) {
  const normalizedBody = normalizeCommentBody(body);
  const comment = await prisma.comment.findUnique({ where: { id: commentId } });
  if (!comment) throw new AppError("Comment not found", 404);
  if (comment.authorId !== authorId) throw new AppError("Forbidden", 403);

  // Atomic edit-window check: include createdAt condition in the UPDATE predicate
  // to prevent a race where the check passes but the actual write happens after the window closes
  const editWindowStart = new Date(Date.now() - COMMENT_EDIT_WINDOW_MS);
  const result = await prisma.comment.updateMany({
    where: { id: commentId, authorId, createdAt: { gte: editWindowStart } },
    data: { body: normalizedBody },
  });
  if (result.count === 0) throw new AppError("Chỉ có thể chỉnh sửa trong 15 phút đầu", 400);

  return prisma.comment.findUnique({
    where: { id: commentId },
    include: { author: { select: { id: true, name: true, role: true } } },
  });
}

export async function deleteComment(commentId: string, actorId: string, role: string, departmentId?: string | null) {
  const comment = await prisma.comment.findUnique({
    where: { id: commentId },
    include: { request: { select: { requesterId: true, assigneeId: true, departmentId: true } } },
  });
  if (!comment) throw new AppError("Comment not found", 404);

  const isAdmin = isAdminRole(role);

  if (!canViewRequest(role, actorId, departmentId, comment.request)) throw new AppError("Forbidden", 403);

  if (!isAdmin && comment.authorId !== actorId) throw new AppError("Forbidden", 403);

  await prisma.$transaction(async (tx) => {
    await tx.comment.delete({ where: { id: commentId } });
    await logAudit(tx, {
      requestId: comment.requestId,
      actorId,
      action: "COMMENT_DELETED",
      meta: {
        commentId,
        authorId: comment.authorId,
        isInternal: comment.isInternal,
        createdAt: comment.createdAt.toISOString(),
        bodyPreview: comment.body.slice(0, 200),
      },
    });
  });
}
