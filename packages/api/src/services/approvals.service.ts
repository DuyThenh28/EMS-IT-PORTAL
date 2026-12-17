import { prisma } from "../lib/prisma";
import { logAudit } from "../lib/audit";
import { validateTransition } from "../lib/state-machine";
import { AppError } from "../lib/app-error";
import { parseExtraRolesList } from "../lib/roles";
import {
  approveStationeryRequest,
  rejectStationeryRequest,
  isStationeryAdminOrApprover,
} from "./stationery.service";

async function getStationeryApproverContext(approverId: string) {
  const user = await prisma.user.findUnique({
    where: { id: approverId },
    select: { id: true, name: true, email: true, role: true, extraRoles: true },
  });
  if (!user) return null;
  const extraRoles = parseExtraRolesList(user.extraRoles);
  const canApproveAllStationery = await isStationeryAdminOrApprover({
    id: user.id,
    role: user.role,
    extraRoles,
    email: user.email,
  });
  return { user, extraRoles, canApproveAllStationery };
}

export async function getPendingApprovals(approverId: string) {
  const [requestApprovals, approverCtx] = await Promise.all([
    prisma.approvalRequest.findMany({
      where:   { approverId, status: "PENDING" },
      include: {
        request: {
          include: {
            requester:  { select: { id: true, name: true, email: true } },
            department: { select: { id: true, displayName: true } },
            catalogItem: { select: { name: true } },
          },
        },
      },
      orderBy: { createdAt: "asc" },
    }),
    getStationeryApproverContext(approverId),
  ]);

  // Không hiển thị đơn do chính mình tạo trong hàng chờ duyệt (vẫn giữ đơn legacy requesterId = null).
  // Người duyệt Bước 1 không phải Admin/HC chỉ thấy đơn đang ở Bước 1.
  const notSelfClause = { OR: [{ requesterId: null }, { requesterId: { not: approverId } }] };
  const whereStationery = approverCtx?.canApproveAllStationery
    ? { status: "PENDING_APPROVAL", AND: [notSelfClause] }
    : {
        status: "PENDING_APPROVAL",
        currentStep: 1,
        AND: [
          notSelfClause,
          {
            OR: [
              { approverId },
              { requester: { managerId: approverId } },
              { approvalSteps: { some: { stepNumber: 1, status: "PENDING", assignedUserId: approverId } } },
            ],
          },
        ],
      };

  const pendingStationery = await prisma.stationeryRequest.findMany({
    where: whereStationery,
    include: {
      items: true,
      requester: { select: { id: true, name: true, email: true } },
    },
    orderBy: { createdAt: "asc" },
  });

  const stationeryItems = pendingStationery.map((s) => ({
    id: `stationery:${s.id}`,
    requestId: s.id,
    type: "STATIONERY" as const,
    itemType: "STATIONERY" as const,
    status: "PENDING" as const,
    createdAt: s.createdAt,
    updatedAt: s.updatedAt,
    stationery: {
      id: s.id,
      requestCode: s.requestCode,
      area: s.area,
      address: s.address,
      floor: s.floor,
      purpose: s.purpose,
      requestType: s.requestType || "NEW",
      currentStep: s.currentStep || 1,
      totalSteps: s.totalSteps || 2,
      totalAmount: s.totalAmount,
      itemsCount: s.items.length,
      items: s.items,
    },
    request: {
      id: s.id,
      title: `${s.requestCode} — Yêu cầu VPP (${s.items.length} mặt hàng)`,
      description: s.purpose,
      priority: "MEDIUM",
      category: "Văn phòng phẩm",
      department: s.department ? { id: s.department, displayName: s.department } : null,
      requester: {
        id: s.requester?.id || s.requesterId,
        name: s.userName || s.requester?.name || "Người dùng",
        email: s.userEmail || s.requester?.email || "",
      },
    },
  }));

  const allPending = [...requestApprovals, ...stationeryItems];
  allPending.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
  return allPending;
}

export async function getApprovalHistory(approverId: string) {
  const [requestHistory, approverCtx] = await Promise.all([
    prisma.approvalRequest.findMany({
      where:   { approverId, status: { in: ["APPROVED", "REJECTED", "CANCELLED"] } },
      include: {
        request: {
          include: {
            requester:  { select: { id: true, name: true, email: true } },
            department: { select: { id: true, displayName: true } },
            catalogItem: { select: { name: true } },
          },
        },
      },
      orderBy: { updatedAt: "desc" },
      take: 50,
    }),
    getStationeryApproverContext(approverId),
  ]);

  const whereStationery = approverCtx?.canApproveAllStationery
    ? { status: { in: ["APPROVED", "REJECTED"] } }
    : {
        status: { in: ["APPROVED", "REJECTED"] },
        OR: [{ approverId }, { requester: { managerId: approverId } }],
      };

  const historyStationery = await prisma.stationeryRequest.findMany({
    where: whereStationery,
    include: {
      items: true,
      requester: { select: { id: true, name: true, email: true } },
    },
    orderBy: { updatedAt: "desc" },
    take: 50,
  });

  const stationeryHistory = historyStationery.map((s) => ({
    id: `stationery:${s.id}`,
    requestId: s.id,
    type: "STATIONERY" as const,
    itemType: "STATIONERY" as const,
    status: s.status as "APPROVED" | "REJECTED",
    createdAt: s.createdAt,
    updatedAt: s.updatedAt,
    rejectReason: s.rejectReason,
    comment: s.rejectReason || null,
    stationery: {
      id: s.id,
      requestCode: s.requestCode,
      area: s.area,
      address: s.address,
      floor: s.floor,
      purpose: s.purpose,
      requestType: s.requestType || "NEW",
      currentStep: s.currentStep || 1,
      totalSteps: s.totalSteps || 2,
      totalAmount: s.totalAmount,
      itemsCount: s.items.length,
      items: s.items,
    },
    request: {
      id: s.id,
      title: `${s.requestCode} — Yêu cầu VPP (${s.items.length} mặt hàng)`,
      description: s.purpose,
      priority: "MEDIUM",
      category: "Văn phòng phẩm",
      department: s.department ? { id: s.department, displayName: s.department } : null,
      requester: {
        id: s.requester?.id || s.requesterId,
        name: s.userName || s.requester?.name || "Người dùng",
        email: s.userEmail || s.requester?.email || "",
      },
    },
  }));

  const allHistory = [...requestHistory, ...stationeryHistory];
  allHistory.sort((a, b) => new Date(b.updatedAt || b.createdAt).getTime() - new Date(a.updatedAt || a.createdAt).getTime());
  return allHistory.slice(0, 50);
}

export async function approveRequest(approvalId: string, approverId: string, comment?: string) {
  if (approvalId.startsWith("stationery:")) {
    const cleanId = approvalId.replace(/^stationery:/, "");
    const approverCtx = await getStationeryApproverContext(approverId);
    if (!approverCtx?.user) throw new AppError("Approver not found", 404);
    return approveStationeryRequest(
      cleanId,
      approverCtx.user.id,
      approverCtx.user.name || "Người phê duyệt",
      approverCtx.user.role,
      approverCtx.extraRoles,
      approverCtx.user.email
    );
  }
  await prisma.$transaction(async (tx) => {
    const initial = await tx.approvalRequest.findUnique({ where: { id: approvalId }, select: { requestId: true } });
    if (!initial) throw new AppError("Approval not found", 404);
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${initial.requestId}, 0))`;
    const approval = await tx.approvalRequest.findUnique({
      where: { id: approvalId },
      include: {
        request:  { include: { requester: { select: { email: true, notifPref: true } } } },
        approver: { select: { id: true, name: true } },
      },
    });
    if (!approval) throw new AppError("Approval not found", 404);
    if (approval.approverId !== approverId) throw new AppError("Forbidden", 403);
    if (approval.status === "APPROVED" && approval.request.status === "OPEN") return;
    if (approval.status !== "PENDING") throw new AppError("Approval already decided", 409);
    if (approval.request.status !== "PENDING_APPROVAL") throw new AppError("Request not in approval state", 409);
    validateTransition(approval.request.status, "OPEN");

    const changed = await tx.approvalRequest.updateMany({
      where: { id: approvalId, approverId, status: "PENDING" },
      data:  { status: "APPROVED", comment: comment ?? null, decidedAt: new Date() },
    });
    if (changed.count !== 1) throw new AppError("Approval already decided", 409);

    // Update the active step (Cấp phê duyệt) to DONE and activate the next step
    const activeApprovalStep = await tx.requestStep.findFirst({
      where: { requestId: approval.requestId, status: "ACTIVE", title: { startsWith: "Cấp phê duyệt:" } },
    });

    if (activeApprovalStep) {
      await tx.requestStep.update({
        where: { id: activeApprovalStep.id },
        data: { status: "DONE", completedAt: new Date(), completedBy: approverId },
      });

      // Find the next step
      const nextStep = await tx.requestStep.findFirst({
        where: { requestId: approval.requestId, order: activeApprovalStep.order + 1 },
      });
      if (nextStep) {
        await tx.requestStep.update({
          where: { id: nextStep.id },
          data: { status: "ACTIVE", startedAt: new Date() },
        });

        // If nextStep is an approval step with assigneeId, create ApprovalRequest for next approver
        if (nextStep.title.startsWith("Cấp phê duyệt:") && nextStep.assigneeId) {
          const existingApproval = await tx.approvalRequest.findFirst({
            where: { requestId: approval.requestId, approverId: nextStep.assigneeId, status: "PENDING" },
          });
          if (!existingApproval) {
            await tx.approvalRequest.create({
              data: {
                requestId: approval.requestId,
                approverId: nextStep.assigneeId,
                status: "PENDING",
              },
            });
          }
        }
      }
    }

    // Check if there are other pending approvals for this request
    const pendingCount = await tx.approvalRequest.count({
      where: { requestId: approval.requestId, status: "PENDING" },
    });

    if (pendingCount === 0) {
      const requestChanged = await tx.request.updateMany({
        where: { id: approval.requestId, status: "PENDING_APPROVAL" },
        data:  { status: "OPEN" },
      });
      if (requestChanged.count !== 1) throw new AppError("Request approval state changed", 409);

      // Update linked License status if exists in formData
      const fd = approval.request.formData as any;
      if (fd && typeof fd === "object" && fd.licenseId) {
        await tx.license.update({
          where: { id: fd.licenseId },
          data: { approvalStatus: "APPROVED" }
        });

        const now = new Date();
        // Auto-create step 1: "Điền đủ thông tin và yêu cầu kỹ thuật"
        await tx.requestStep.create({
          data: {
            requestId: approval.requestId,
            order: 1,
            title: "Điền đủ thông tin và yêu cầu kỹ thuật",
            assigneeId: approval.request.requesterId,
            status: "ACTIVE",
            startedAt: now,
            createdBy: approverId,
          }
        });

        // Auto-create step 2: "Thanh toán"
        await tx.requestStep.create({
          data: {
            requestId: approval.requestId,
            order: 2,
            title: "Thanh toán",
            assigneeId: approval.request.requesterId,
            status: "PENDING",
            createdBy: approverId,
          }
        });

        // Set request assignee to the requester and update status to IN_PROGRESS
        await tx.request.update({
          where: { id: approval.requestId },
          data: {
            status: "IN_PROGRESS",
            assigneeId: approval.request.requesterId,
          }
        });

        await logAudit(tx, {
          requestId: approval.requestId,
          actorId:   approverId,
          action:    "STATUS_CHANGED",
          fromValue: "OPEN",
          toValue:   "IN_PROGRESS",
          meta:      { via: "license_approved_auto_steps" }
        });
      }

      await tx.approvalRequest.updateMany({
        where: { requestId: approval.requestId, id: { not: approvalId }, status: "PENDING" },
        data:  { status: "CANCELLED", comment: "Closed by another approval decision", decidedAt: new Date() },
      });
    }
    await logAudit(tx, {
      requestId: approval.requestId,
      actorId:   approverId,
      action:    "APPROVAL_DECIDED",
      fromValue: "PENDING_APPROVAL",
      toValue:   "OPEN",
      meta:      { decision: "APPROVED", comment },
    });
  });
}

export async function rejectRequest(approvalId: string, approverId: string, comment?: string) {
  if (approvalId.startsWith("stationery:")) {
    const cleanId = approvalId.replace(/^stationery:/, "");
    const approverCtx = await getStationeryApproverContext(approverId);
    if (!approverCtx?.user) throw new AppError("Approver not found", 404);
    return rejectStationeryRequest(
      cleanId,
      approverCtx.user.id,
      approverCtx.user.name || "Người phê duyệt",
      approverCtx.user.role,
      comment,
      approverCtx.extraRoles,
      approverCtx.user.email
    );
  }
  await prisma.$transaction(async (tx) => {
    const initial = await tx.approvalRequest.findUnique({ where: { id: approvalId }, select: { requestId: true } });
    if (!initial) throw new AppError("Approval not found", 404);
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${initial.requestId}, 0))`;
    const approval = await tx.approvalRequest.findUnique({
      where: { id: approvalId },
      include: {
        request:  { include: { requester: { select: { email: true, notifPref: true } } } },
        approver: { select: { id: true, name: true } },
      },
    });
    if (!approval) throw new AppError("Approval not found", 404);
    if (approval.approverId !== approverId) throw new AppError("Forbidden", 403);
    if (approval.status === "REJECTED" && approval.request.status === "REJECTED") return;
    if (approval.status !== "PENDING") throw new AppError("Approval already decided", 409);
    if (approval.request.status !== "PENDING_APPROVAL") throw new AppError("Request not in approval state", 409);
    validateTransition(approval.request.status, "REJECTED");

    const changed = await tx.approvalRequest.updateMany({
      where: { id: approvalId, approverId, status: "PENDING" },
      data:  { status: "REJECTED", comment: comment ?? null, decidedAt: new Date() },
    });
    if (changed.count !== 1) throw new AppError("Approval already decided", 409);
    const requestChanged = await tx.request.updateMany({
      where: { id: approval.requestId, status: "PENDING_APPROVAL" },
      data:  { status: "REJECTED" },
    });
    if (requestChanged.count !== 1) throw new AppError("Request approval state changed", 409);

    // Update linked License status if exists in formData
    const fd = approval.request.formData as any;
    if (fd && typeof fd === "object" && fd.licenseId) {
      await tx.license.update({
        where: { id: fd.licenseId },
        data: {
          approvalStatus: "REJECTED",
          status: "INACTIVE",
          paymentStatus: "PENDING",
          assignee: { disconnect: true }
        }
      });
    }
    // Skip active/pending request steps
    await tx.requestStep.updateMany({
      where: { requestId: approval.requestId, status: { in: ["ACTIVE", "PENDING"] } },
      data:  { status: "SKIPPED" },
    });

    await tx.approvalRequest.updateMany({
      where: { requestId: approval.requestId, id: { not: approvalId }, status: "PENDING" },
      data:  { status: "CANCELLED", comment: "Closed by another approval decision", decidedAt: new Date() },
    });
    await logAudit(tx, {
      requestId: approval.requestId,
      actorId:   approverId,
      action:    "APPROVAL_DECIDED",
      fromValue: "PENDING_APPROVAL",
      toValue:   "REJECTED",
      meta:      { decision: "REJECTED", comment },
    });
  });
}
