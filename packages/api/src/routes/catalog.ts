import { Router } from "express";
import { requireAuth, requireRole, AuthRequest } from "../middleware/auth";
import { handleError } from "../lib/handle-error";
import * as service from "../services/catalog.service";
import { createCatalogItemSchema, updateCatalogItemSchema } from "../schemas";
import { AppError } from "../lib/app-error";
import { z } from "zod";

import { seedGroupMembers } from "../lib/seed-group-members";
import { prisma } from "../lib/prisma";

const router = Router();
const catalogIdSchema = z.string().cuid();
const createMemberSchema = z.object({
  email: z.string().email("Email không hợp lệ").trim().toLowerCase(),
  groupName: z.string().min(1, "Tên nhóm không được để trống").trim(),
  roundBin: z.boolean().default(false),
});
const updateMemberSchema = z.object({
  email: z.string().email("Email không hợp lệ").trim().toLowerCase().optional(),
  groupName: z.string().min(1, "Tên nhóm không được để trống").trim().optional(),
  roundBin: z.boolean().optional(),
});

// GET /api/catalog/members — ADMIN only
router.get("/members", requireAuth, requireRole("ADMIN"), async (req: AuthRequest, res) => {
  try {
    const members = await prisma.serviceCatalogGroupMember.findMany({
      orderBy: [
        { groupName: "asc" },
        { email: "asc" }
      ]
    });
    res.json(members);
  } catch (err) {
    handleError(err, res);
  }
});

// POST /api/catalog/members — ADMIN only
router.post("/members", requireAuth, requireRole("ADMIN"), async (req: AuthRequest, res) => {
  try {
    const parsed = createMemberSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError(parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ", 400);
    }
    const { email, groupName, roundBin } = parsed.data;

    const existing = await prisma.serviceCatalogGroupMember.findUnique({
      where: {
        email_groupName: { email, groupName }
      }
    });
    if (existing) {
      throw new AppError("Thành viên này đã tồn tại trong nhóm này", 400);
    }

    const member = await prisma.serviceCatalogGroupMember.create({
      data: { email, groupName, roundBin }
    });
    res.status(201).json(member);
  } catch (err) {
    handleError(err, res);
  }
});

// PATCH /api/catalog/members/:id — ADMIN only
router.patch("/members/:id", requireAuth, requireRole("ADMIN"), async (req: AuthRequest, res) => {
  try {
    const parsed = updateMemberSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError(parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ", 400);
    }

    if (parsed.data.email || parsed.data.groupName) {
      const current = await prisma.serviceCatalogGroupMember.findUnique({
        where: { id: req.params.id }
      });
      if (!current) {
        throw new AppError("Không tìm thấy thành viên", 404);
      }
      const newEmail = parsed.data.email ?? current.email;
      const newGroup = parsed.data.groupName ?? current.groupName;

      if (newEmail !== current.email || newGroup !== current.groupName) {
        const existing = await prisma.serviceCatalogGroupMember.findUnique({
          where: {
            email_groupName: { email: newEmail, groupName: newGroup }
          }
        });
        if (existing) {
          throw new AppError("Thành viên này đã tồn tại trong nhóm này", 400);
        }
      }
    }

    const member = await prisma.serviceCatalogGroupMember.update({
      where: { id: req.params.id },
      data: parsed.data
    });
    res.json(member);
  } catch (err) {
    handleError(err, res);
  }
});

// DELETE /api/catalog/members/:id — ADMIN only
router.delete("/members/:id", requireAuth, requireRole("ADMIN"), async (req: AuthRequest, res) => {
  try {
    await prisma.serviceCatalogGroupMember.delete({
      where: { id: req.params.id }
    });
    res.json({ ok: true });
  } catch (err) {
    handleError(err, res);
  }
});

// POST /api/catalog/members/reset — ADMIN only
router.post("/members/reset", requireAuth, requireRole("ADMIN"), async (req: AuthRequest, res) => {
  try {
    await prisma.serviceCatalogGroupMember.deleteMany({});
    const result = await seedGroupMembers();
    if (!result.success) {
      throw new AppError(result.error || "Reset thất bại", 500);
    }
    res.json({ ok: true, count: result.count });
  } catch (err) {
    handleError(err, res);
  }
});

// GET /api/catalog — public
router.get("/", async (req, res) => {
  try {
    const { dept } = req.query;
    res.json(await service.listCatalogItems(dept as string | undefined));
  } catch (err) {
    handleError(err, res);
  }
});

// GET /api/catalog/admin-all — ADMIN only, returns all items including inactive
router.get("/admin-all", requireAuth, requireRole("ADMIN"), async (req: AuthRequest, res) => {
  try {
    const { dept } = req.query;
    res.json(await service.listCatalogItems(dept as string | undefined, true));
  } catch (err) {
    handleError(err, res);
  }
});

// GET /api/catalog/:id — public
router.get("/:id", async (req, res) => {
  try {
    const parsed = catalogIdSchema.safeParse(req.params.id);
    if (!parsed.success) throw new AppError("Catalog item không hợp lệ", 400);
    res.json(await service.getCatalogItem(parsed.data));
  } catch (err) {
    handleError(err, res);
  }
});

// POST /api/catalog — ADMIN only
router.post("/", requireAuth, requireRole("ADMIN"), async (req: AuthRequest, res) => {
  try {
    const { departmentId, ...rest } = req.body;
    if (!departmentId) throw new AppError("departmentId required", 400);
    const parsed = createCatalogItemSchema.safeParse(rest);
    if (!parsed.success) throw new AppError(parsed.error.issues[0]?.message ?? "Invalid", 400);
    const item = await service.createCatalogItem(departmentId, parsed.data as any);
    res.status(201).json(item);
  } catch (err) {
    handleError(err, res);
  }
});

// PATCH /api/catalog/:id — ADMIN only
router.patch("/:id", requireAuth, requireRole("ADMIN"), async (req: AuthRequest, res) => {
  try {
    const parsed = updateCatalogItemSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(parsed.error.issues[0]?.message ?? "Invalid", 400);
    res.json(await service.updateCatalogItem(req.params.id, parsed.data as any));
  } catch (err) {
    handleError(err, res);
  }
});

// DELETE /api/catalog/:id — ADMIN only (soft delete)
router.delete("/:id", requireAuth, requireRole("ADMIN"), async (req, res) => {
  try {
    await service.deleteCatalogItem(req.params.id);
    res.json({ ok: true });
  } catch (err) {
    handleError(err, res);
  }
});

export { router as catalogRouter };
