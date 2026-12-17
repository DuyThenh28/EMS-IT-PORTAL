import { Router } from "express";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { requireAuth, requireRole } from "../middleware/auth";
import { handleError } from "../lib/handle-error";

export const licensesRouter = Router();

const createLicenseSchema = z.object({
  name: z.string().min(1).trim(),
  manufacturer: z.string().min(1).trim(),
  version: z.string().trim().nullable().optional(),
  key: z.string().trim().nullable().optional(),
  type: z.string().min(1).trim(),
  quantity: z.number().int().min(1).default(1),
  purchaseDate: z.string().nullable().optional(),
  expiryDate: z.string().nullable().optional(),
  renewalDate: z.string().nullable().optional(),
  cost: z.number().nullable().optional(),
  vendor: z.string().nullable().optional(),
  poNumber: z.string().nullable().optional(),
  notes: z.string().nullable().optional(),
  status: z.enum(["ACTIVE", "INACTIVE", "EXPIRED"]).default("ACTIVE"),
  paymentStatus: z.enum(["PENDING", "PAID", "NOT_PAID"]).default("PENDING"),
  approvalStatus: z.enum(["PENDING", "APPROVED", "REJECTED", "CANCELLED"]).default("PENDING"),
  assigneeId: z.string().nullable().optional(),
  approverId: z.string().nullable().optional(),
});

function toIsoDate(d: string | null | undefined): Date | null {
  if (!d) return null;
  const iso = d.length === 10 ? `${d}T00:00:00.000Z` : d;
  const parsed = new Date(iso);
  return isNaN(parsed.getTime()) ? null : parsed;
}

// GET /api/licenses
licensesRouter.get("/", requireAuth, async (req, res) => {
  try {
    const { status, mine } = req.query;
    const where: Prisma.LicenseWhereInput = {};

    if (status && typeof status === "string" && status.trim()) {
      where.status = status.trim();
    }

    if (mine === "true" && req.user) {
      where.assigneeId = req.user.id;
    }

    const [data, total] = await Promise.all([
      prisma.license.findMany({
        where,
        include: {
          assignee: {
            select: { id: true, name: true, email: true },
          },
          requester: {
            select: { id: true, name: true, email: true },
          },
          approveAdmin: {
            select: { id: true, name: true, email: true },
          },
        },
        orderBy: { createdAt: "desc" },
      }),
      prisma.license.count({ where }),
    ]);

    res.json({ data, total });
  } catch (err) {
    handleError(err, res, req);
  }
});

// GET /api/licenses/:id/assignable-users
licensesRouter.get("/:id/assignable-users", requireAuth, async (req, res) => {
  try {
    const users = await prisma.user.findMany({
      where: {
        role: { in: ["ADMIN", "IT"] },
      },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
      },
      orderBy: { name: "asc" },
    });
    res.json({ data: users });
  } catch (err) {
    handleError(err, res, req);
  }
});

// GET /api/licenses/:id
licensesRouter.get("/:id", requireAuth, async (req, res) => {
  try {
    const item = await prisma.license.findUnique({
      where: { id: req.params.id },
      include: {
        assignee: {
          select: { id: true, name: true, email: true },
        },
        requester: {
          select: { id: true, name: true, email: true },
        },
        approveAdmin: {
          select: { id: true, name: true, email: true },
        },
      },
    });
    if (!item) return res.status(404).json({ error: "License not found" });
    res.json({ data: item });
  } catch (err) {
    handleError(err, res, req);
  }
});

// POST /api/licenses — ADMIN / IT only
licensesRouter.post("/", requireAuth, async (req, res) => {
  try {
    const role = req.user?.role ?? "";
    if (role !== "ADMIN" && role !== "IT") {
      return res.status(403).json({ error: "Không có quyền tạo yêu cầu License." });
    }

    const parsed = createLicenseSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.flatten() });
    }

    const d = parsed.data;

    let purchaseDate = null;
    let expiryDate = null;
    let renewalDate = null;
    let status = "INACTIVE";
    let approvalStatus = "PENDING";
    let paymentStatus = "PENDING";
    let assigneeId = null;

    if (role === "ADMIN") {
      if (!d.key || !d.key.trim()) {
        return res.status(400).json({ error: "License Key là bắt buộc đối với Admin." });
      }
      purchaseDate = toIsoDate(d.purchaseDate);
      if (!purchaseDate) {
        return res.status(400).json({ error: "Ngày mua là bắt buộc đối với Admin." });
      }
      expiryDate = toIsoDate(d.expiryDate);
      if (!expiryDate) {
        return res.status(400).json({ error: "Ngày hết hạn là bắt buộc đối với Admin." });
      }
      renewalDate = toIsoDate(d.renewalDate);

      approvalStatus = d.approvalStatus ?? "APPROVED";
      paymentStatus = d.paymentStatus ?? "PENDING";
      assigneeId = d.assigneeId || null;

      // Calculate logical status
      if (expiryDate) {
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        if (expiryDate.getTime() < today.getTime()) {
          status = "EXPIRED";
        } else if (paymentStatus === "PAID" && approvalStatus === "APPROVED") {
          status = "ACTIVE";
        }
      } else if (paymentStatus === "PAID" && approvalStatus === "APPROVED") {
        status = "ACTIVE";
      }
    } else {
      // IT role: force pending status and verify approverId is selected
      if (!d.approverId) {
        return res.status(400).json({ error: "Vui lòng chọn Admin để phê duyệt yêu cầu." });
      }
    }

    const license = await prisma.license.create({
      data: {
        name: d.name,
        manufacturer: d.manufacturer,
        version: d.version || null,
        key: role === "ADMIN" ? d.key : null,
        type: d.type,
        quantity: d.quantity,
        purchaseDate,
        expiryDate,
        renewalDate,
        cost: d.cost ?? null,
        vendor: d.vendor || null,
        poNumber: d.poNumber || null,
        notes: d.notes || null,
        status,
        paymentStatus,
        approvalStatus,
        assigneeId,
        requesterId: req.user!.id,
        approveAdminId: role === "IT" ? (d.approverId || null) : null,
      },
      include: {
        assignee: {
          select: { id: true, name: true, email: true },
        },
        requester: {
          select: { id: true, name: true, email: true },
        },
        approveAdmin: {
          select: { id: true, name: true, email: true },
        },
      },
    });

    // If IT role: create Request + ApprovalRequest
    if (role === "IT" && d.approverId) {
      const request = await prisma.request.create({
        data: {
          title: `Yêu cầu phê duyệt License: ${d.name}`,
          description: `Yêu cầu phê duyệt cấp License mới:\n- Tên: ${d.name}\n- Hãng sản xuất: ${d.manufacturer}\n- Phiên bản: ${d.version || "—"}\n- Loại: ${d.type || "—"}\n- Số lượng: ${d.quantity}\n- Chi phí: ${d.cost !== null && d.cost !== undefined ? d.cost.toLocaleString('vi-VN') + ' VND' : "—"}\n- Nhà cung cấp: ${d.vendor || "—"}\n- Số PO: ${d.poNumber || "—"}\n- Ghi chú: ${d.notes || "—"}`,
          category: "License",
          priority: "MEDIUM",
          status: "PENDING_APPROVAL",
          requesterId: req.user!.id,
          formData: { licenseId: license.id } as any,
        },
      });

      await prisma.approvalRequest.create({
        data: {
          requestId: request.id,
          approverId: d.approverId,
          status: "PENDING",
        },
      });
    }

    res.status(201).json({ data: license });
  } catch (err) {
    handleError(err, res, req);
  }
});

// PUT /api/licenses/:id
licensesRouter.put("/:id", requireAuth, async (req, res) => {
  try {
    const parsed = createLicenseSchema.partial().safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.flatten() });
    }

    const d = parsed.data;
    const current = await prisma.license.findUnique({
      where: { id: req.params.id }
    });
    if (!current) {
      return res.status(404).json({ error: "License not found" });
    }

    const role = req.user?.role ?? "";
    const isStaff = req.user && ["ADMIN", "IT"].includes(role);
    if (!isStaff) {
      return res.status(403).json({ error: "Không có quyền chỉnh sửa License." });
    }

    // Role check: Only ADMIN can change approvalStatus
    if (d.approvalStatus !== undefined && d.approvalStatus !== current.approvalStatus && role !== "ADMIN") {
      return res.status(403).json({ error: "Chỉ Admin mới có quyền thay đổi trạng thái phê duyệt." });
    }

    const nextApprovalStatus = d.approvalStatus !== undefined ? d.approvalStatus : current.approvalStatus;

    // Enforce IT role restrictions: if not approved, IT cannot update complete fields
    if (current.approvalStatus !== "APPROVED" && role !== "ADMIN") {
      const containsRestFields = 
        d.key !== undefined || 
        d.purchaseDate !== undefined || 
        d.expiryDate !== undefined || 
        d.renewalDate !== undefined || 
        d.paymentStatus !== undefined || 
        d.assigneeId !== undefined;
      if (containsRestFields) {
        return res.status(403).json({ error: "Không thể nhập thông tin bổ sung trước khi yêu cầu được duyệt." });
      }
    }

    // If approved or transitioning to approved, validate key/purchaseDate/expiryDate if they are provided or missing
    if (nextApprovalStatus === "APPROVED") {
      const finalKey = d.key !== undefined ? d.key : current.key;
      const finalPurchaseDate = d.purchaseDate !== undefined ? toIsoDate(d.purchaseDate) : current.purchaseDate;
      const finalExpiryDate = d.expiryDate !== undefined ? toIsoDate(d.expiryDate) : current.expiryDate;

      if (!finalKey || !finalKey.trim()) {
        return res.status(400).json({ error: "License Key là bắt buộc khi hoàn tất thông tin License." });
      }
      if (!finalPurchaseDate) {
        return res.status(400).json({ error: "Ngày mua là bắt buộc khi hoàn tất thông tin License." });
      }
      if (!finalExpiryDate) {
        return res.status(400).json({ error: "Ngày hết hạn là bắt buộc khi hoàn tất thông tin License." });
      }
    }

    const updateData: Prisma.LicenseUpdateInput = {};

    if (d.name !== undefined) updateData.name = d.name;
    if (d.manufacturer !== undefined) updateData.manufacturer = d.manufacturer;
    if (d.version !== undefined) updateData.version = d.version || null;
    if (d.key !== undefined) updateData.key = d.key || null;
    if (d.type !== undefined) updateData.type = d.type;
    if (d.quantity !== undefined) updateData.quantity = d.quantity;
    if (d.purchaseDate !== undefined) updateData.purchaseDate = toIsoDate(d.purchaseDate);
    if (d.expiryDate !== undefined) {
      updateData.expiryDate = toIsoDate(d.expiryDate);
      updateData.expiryNotified30d = false;
      updateData.expiryNotified7d = false;
      updateData.expiryNotified3d = false;
    }
    if (d.renewalDate !== undefined) {
      updateData.renewalDate = toIsoDate(d.renewalDate);
      updateData.renewalNotified = false;
      updateData.renewalNotified7d = false;
    }
    if (d.cost !== undefined) updateData.cost = d.cost ?? null;
    if (d.vendor !== undefined) updateData.vendor = d.vendor || null;
    if (d.poNumber !== undefined) updateData.poNumber = d.poNumber || null;
    if (d.notes !== undefined) updateData.notes = d.notes || null;
    if (d.approverId !== undefined) {
      updateData.approveAdmin = d.approverId ? { connect: { id: d.approverId } } : { disconnect: true };
    }

    if (d.status !== undefined) updateData.status = d.status;
    if (d.approvalStatus !== undefined) updateData.approvalStatus = d.approvalStatus;

    if (nextApprovalStatus !== "APPROVED") {
      updateData.paymentStatus = "PENDING";
      updateData.assignee = { disconnect: true };
      updateData.expiryNotified30d = false;
      updateData.expiryNotified7d = false;
      updateData.expiryNotified3d = false;
      updateData.renewalNotified = false;
      updateData.renewalNotified7d = false;
    } else {
      if (d.paymentStatus !== undefined) updateData.paymentStatus = d.paymentStatus;
      
      // Handle assignee connect and fallback
      if (d.assigneeId !== undefined || current.assigneeId === null) {
        let finalAssigneeId = d.assigneeId !== undefined ? d.assigneeId : current.assigneeId;
        if (!finalAssigneeId || finalAssigneeId.trim() === "") {
          // fallback to requester or current user if requester is missing
          finalAssigneeId = current.requesterId || req.user!.id;
        }
        updateData.assignee = { connect: { id: finalAssigneeId } };
        updateData.expiryNotified30d = false;
        updateData.expiryNotified7d = false;
        updateData.expiryNotified3d = false;
        updateData.renewalNotified = false;
        updateData.renewalNotified7d = false;
      }
    }

    // Sync with Request & ApprovalRequest if approveAdminId / approverId changed
    if (d.approverId !== undefined && d.approverId !== current.approveAdminId && current.approvalStatus === "PENDING") {
      const requests = await prisma.request.findMany({
        where: { status: "PENDING_APPROVAL" }
      });
      const linkedRequest = requests.find((r: any) => {
        const fd = r.formData as any;
        return fd && fd.licenseId === req.params.id;
      });
      if (linkedRequest) {
        await prisma.approvalRequest.updateMany({
          where: { requestId: linkedRequest.id, status: "PENDING" },
          data: { approverId: d.approverId || "" }
        });
      }
    }

    // Sync with Request & ApprovalRequest if approvalStatus changed
    if (d.approvalStatus !== undefined && d.approvalStatus !== current.approvalStatus) {
      const requests = await prisma.request.findMany({
        where: { status: "PENDING_APPROVAL" }
      });
      const linkedRequest = requests.find((r: any) => {
        const fd = r.formData as any;
        return fd && fd.licenseId === req.params.id;
      });

      if (linkedRequest) {
        if (d.approvalStatus === "APPROVED") {
          await prisma.request.update({
            where: { id: linkedRequest.id },
            data: { status: "OPEN" }
          });
          await prisma.approvalRequest.updateMany({
            where: { requestId: linkedRequest.id, status: "PENDING" },
            data: { status: "APPROVED", decidedAt: new Date(), comment: "Approved via License Detail" }
          });
        } else if (d.approvalStatus === "REJECTED" || d.approvalStatus === "CANCELLED") {
          await prisma.request.update({
            where: { id: linkedRequest.id },
            data: { status: "REJECTED" }
          });
          await prisma.approvalRequest.updateMany({
            where: { requestId: linkedRequest.id, status: "PENDING" },
            data: { status: "REJECTED", decidedAt: new Date(), comment: "Rejected/Cancelled via License Detail" }
          });
        }
      }
    }

    const license = await prisma.license.update({
      where: { id: req.params.id },
      data: updateData,
      include: {
        assignee: {
          select: { id: true, name: true, email: true },
        },
        requester: {
          select: { id: true, name: true, email: true },
        },
        approveAdmin: {
          select: { id: true, name: true, email: true },
        },
      },
    });

    res.json({ data: license });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2025") {
      return res.status(404).json({ error: "License not found" });
    }
    handleError(err, res, req);
  }
});

// DELETE /api/licenses/:id
licensesRouter.delete("/:id", requireAuth, async (req, res) => {
  try {
    await prisma.license.delete({
      where: { id: req.params.id },
    });
    res.status(204).send();
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2025") {
      return res.status(404).json({ error: "License not found" });
    }
    handleError(err, res, req);
  }
});
