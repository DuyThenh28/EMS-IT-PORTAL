import { Router } from "express";
import { Prisma } from "@prisma/client";
import { requireAuth, requireRole, AuthRequest } from "../middleware/auth";
import { handleError } from "../lib/handle-error";
import { prisma } from "../lib/prisma";
import { logAudit } from "../lib/audit";
import { bulkActionSchema } from "../schemas";
import { AppError } from "../lib/app-error";
import { clearRequestIdempotency, prepareRequestIdempotency, sendIdempotentJson, type RequestIdempotency } from "../lib/request-idempotency";
import { canAssignRequestToUser } from "../lib/request-assignment-policy";
import { isAdminRole } from "../lib/roles";

const router = Router();
router.use(requireAuth);
const MAX_BULK_IDS = 100;

type BulkRequestRow = {
  id: string;
  status: string;
  assigneeId: string | null;
  departmentId: string | null;
};

export function nonAdminBulkActionScope(actorId: string, actorDeptId?: string | null) {
  return {
    OR: [
      { assigneeId: actorId },
      ...(actorDeptId ? [{ assigneeId: null, departmentId: actorDeptId }] : []),
    ],
  };
}

export function canBulkAssignToDepartment(isAdmin: boolean, actorDeptId?: string | null, assigneeDeptId?: string | null) {
  return isAdmin || (!!actorDeptId && assigneeDeptId === actorDeptId);
}

type AssignableUser = { id: string; role: string; departmentId: string | null };

export function normalizeBulkIds(ids: string[]) {
  return [...new Set(ids)].sort();
}

export function canBulkAssignRow(row: Pick<BulkRequestRow, "status" | "assigneeId" | "departmentId">, isAdmin: boolean, actorId: string, actorDeptId?: string | null) {
  if (row.status !== "OPEN" && row.status !== "IN_PROGRESS") return false;
  if (isAdmin) return true;
  return row.assigneeId === actorId || (!row.assigneeId && !!actorDeptId && row.departmentId === actorDeptId);
}

export function canBulkCloseRow(row: Pick<BulkRequestRow, "status" | "assigneeId">, isAdmin: boolean, actorId: string) {
  return row.status === "RESOLVED" && (isAdmin || row.assigneeId === actorId);
}

// POST /api/requests/bulk — AGENT/ADMIN
router.post("/bulk", requireRole("AGENT", "ADMIN"), async (req: AuthRequest, res) => {
  let idempotency: RequestIdempotency = null;
  try {
    const parsed = bulkActionSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(parsed.error.issues[0]?.message ?? "Invalid", 400);

    const { action, ids, assigneeId } = parsed.data;
    const uniqueIds = normalizeBulkIds(ids);
    if (uniqueIds.length === 0) throw new AppError("ids không được rỗng", 400);
    if (uniqueIds.length > MAX_BULK_IDS) throw new AppError(`Tối đa ${MAX_BULK_IDS} yêu cầu mỗi lần bulk`, 400);
    const actorId = req.user!.id;
    const isAdmin = isAdminRole(req.user!.role);
    const actorDeptId = req.user!.departmentId;
    const prepared = await prepareRequestIdempotency(req, res, "bulk-request-action", { kind: "user", value: actorId }, { action, ids: uniqueIds, assigneeId });
    if (prepared === "handled") return;
    idempotency = prepared;

    let affected = 0;
    const affectedIds: string[] = [];

    if (action === "assign") {
      if (!assigneeId) throw new AppError("assigneeId required for assign action", 400);
      const assignee = await prisma.user.findUnique({ where: { id: assigneeId }, select: { id: true, role: true, departmentId: true } });
      if (!assignee) throw new AppError("Assignee not found", 404);
      if (assignee.role !== "AGENT" && assignee.role !== "IT" && assignee.role !== "ADMIN") {
        throw new AppError("Assignee phải có role AGENT, IT hoặc ADMIN", 400);
      }
      if (!canBulkAssignToDepartment(isAdmin, actorDeptId, assignee.departmentId)) {
        throw new AppError("Chỉ được assign cho agent/admin cùng phòng ban", 403);
      }
      affected = await prisma.$transaction(async (tx) => {
        const lockedAssignees = await tx.$queryRaw<AssignableUser[]>(Prisma.sql`
          SELECT id, role, "departmentId"
          FROM "User"
          WHERE id = ${assigneeId}
          FOR UPDATE
        `);
        const lockedAssignee = lockedAssignees[0];
        if (!lockedAssignee) throw new AppError("Assignee not found", 404);
        const rows = await tx.$queryRaw<BulkRequestRow[]>(Prisma.sql`
          SELECT id, status, "assigneeId", "departmentId"
          FROM "Request"
          WHERE id IN (${Prisma.join(uniqueIds)})
          ORDER BY id
          FOR UPDATE
        `);
        const byId = new Map(rows.map((row) => [row.id, row]));
        const toUpdate: string[] = [];
        for (const requestId of uniqueIds) {
          const row = byId.get(requestId);
          if (!row) throw new AppError("Một số request không tồn tại", 404);
          if (row.status === "IN_PROGRESS" && row.assigneeId === assigneeId) continue;
          if (!canBulkAssignRow(row, isAdmin, actorId, actorDeptId)) throw new AppError("Một số request không còn đủ điều kiện assign", 409);
          if (!canAssignRequestToUser(row.departmentId, lockedAssignee)) throw new AppError("Assignee không thuộc phòng ban của request", 409);
          toUpdate.push(requestId);
        }
        for (const requestId of toUpdate) {
          await tx.request.update({ where: { id: requestId }, data: { assigneeId, status: "IN_PROGRESS" } });
          affectedIds.push(requestId);
          await logAudit(tx, { requestId, actorId, action: "ASSIGNED", toValue: assigneeId, meta: { bulk: true } });
        }
        return affectedIds.length;
      });
    } else if (action === "close") {
      if (assigneeId) throw new AppError("assigneeId không hợp lệ cho action close", 400);
      affected = await prisma.$transaction(async (tx) => {
        const rows = await tx.$queryRaw<BulkRequestRow[]>(Prisma.sql`
          SELECT id, status, "assigneeId", "departmentId"
          FROM "Request"
          WHERE id IN (${Prisma.join(uniqueIds)})
          ORDER BY id
          FOR UPDATE
        `);
        const byId = new Map(rows.map((row) => [row.id, row]));
        const toUpdate: string[] = [];
        for (const requestId of uniqueIds) {
          const row = byId.get(requestId);
          if (!row) throw new AppError("Một số request không tồn tại", 404);
          if (row.status === "CLOSED") continue;
          if (!canBulkCloseRow(row, isAdmin, actorId)) throw new AppError("Một số request không còn đủ điều kiện close", 409);
          toUpdate.push(requestId);
        }
        for (const requestId of toUpdate) {
          await tx.request.update({ where: { id: requestId }, data: { status: "CLOSED" } });
          affectedIds.push(requestId);
          await logAudit(tx, { requestId, actorId, action: "STATUS_CHANGED", fromValue: "RESOLVED", toValue: "CLOSED", meta: { bulk: true } });
        }
        return affectedIds.length;
      });
    }

    await sendIdempotentJson(res, idempotency, 200, { ok: true, affected, affectedIds });
  } catch (err) {
    await clearRequestIdempotency(idempotency);
    handleError(err, res);
  }
});

export { router as bulkRouter };
