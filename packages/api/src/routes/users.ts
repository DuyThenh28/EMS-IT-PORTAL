import { Router } from "express";
import { hash as bcryptHash } from "bcryptjs";
import { requireAuth, requireRole, AuthRequest } from "../middleware/auth";
import { handleError } from "../lib/handle-error";
import { createUserSchema, updateUserSchema, updatePreferencesSchema, updateUserExtraRolesSchema } from "../schemas";
import * as service from "../services/users.service";
import { prisma } from "../lib/prisma";

const router = Router();

// PATCH /api/users/me/preferences — any authenticated user (not ADMIN-only)
router.patch("/me/preferences", requireAuth, async (req: AuthRequest, res) => {
  try {
    const body = updatePreferencesSchema.safeParse(req.body);
    if (!body.success) { res.status(400).json({ error: body.error.issues[0]?.message }); return; }
    const user = await service.updateUser(req.user!.id, { notifPref: body.data.notifPref }, req.user!.id, req.user!.role);
    res.json(user);
  } catch (err) {
    handleError(err, res);
  }
});

router.use(requireAuth);

// GET /api/users/search — any authenticated user, for user-picker fields
router.get("/search", async (req: AuthRequest, res) => {
  try {
    const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
    const roles = typeof req.query.roles === "string" ? req.query.roles.trim() : "";

    if ((!q || q.length < 2) && !roles) {
      res.json([]);
      return;
    }

    const where: any = {};

    if (roles) {
      const rolesList = roles.split(",").map(r => r.trim()).filter(Boolean);
      if (rolesList.length > 0) {
        where.role = { in: rolesList };
      }
    }

    if (q && q.length >= 2) {
      where.OR = [
        { name:  { contains: q, mode: "insensitive" } },
        { email: { contains: q, mode: "insensitive" } },
      ];
    }

    const users = await prisma.user.findMany({
      where,
      select: { id: true, name: true, email: true, role: true },
      take: 20,
      orderBy: { name: "asc" },
    });
    res.json(users);
  } catch (err) {
    handleError(err, res);
  }
});

// GET /api/users
router.get("/", requireRole("ADMIN", "DEPT_ADMIN"), async (req: AuthRequest, res) => {
  try {
    const { page: pageQ, limit: limitQ, search: searchQ, role: roleQ, source: sourceQ } = req.query;
    if (Array.isArray(pageQ) || Array.isArray(limitQ) || Array.isArray(searchQ) || Array.isArray(roleQ) || Array.isArray(sourceQ)) {
      res.status(400).json({ error: "Tham số không hợp lệ" });
      return;
    }
    const pageValue  = typeof pageQ  === "string" ? pageQ.trim()  : pageQ;
    const limitValue = typeof limitQ === "string" ? limitQ.trim() : limitQ;
    const parsePage  = pageValue  ? Number(pageValue)  : 1;
    const parseLimit = limitValue ? Number(limitValue) : 50;
    if (
      !Number.isSafeInteger(parsePage)  || parsePage  <= 0 ||
      !Number.isSafeInteger(parseLimit) || parseLimit <= 0
    ) {
      res.status(400).json({ error: "page và limit phải là số nguyên dương" });
      return;
    }
    const search = typeof searchQ === "string" ? searchQ.trim() : undefined;
    const roleFilter = typeof roleQ === "string" ? roleQ.trim() : undefined;
    const sourceFilter = typeof sourceQ === "string" && ["sso", "manual"].includes(sourceQ.trim()) ? sourceQ.trim() : undefined;
    const result = await service.listUsers(parsePage, parseLimit, {
      role: req.user!.role,
      departmentId: req.user!.departmentId,
    }, search, roleFilter, sourceFilter);
    res.json(result);
  } catch (err) {
    handleError(err, res);
  }
});

// POST /api/users — ADMIN pre-provisions a user with any configured system role
router.post("/", requireRole("ADMIN"), async (_req, res) => {
  try {
    const parsed = createUserSchema.safeParse(_req.body);
    if (!parsed.success) { res.status(400).json({ error: parsed.error.issues[0]?.message }); return; }
    const { email, name, role, departmentId, password, extraRoles } = parsed.data;
    const user = await service.createUser({ email, name: name || email, role, departmentId: departmentId || null, password, extraRoles });
    res.status(201).json(user);
  } catch (err) {
    handleError(err, res);
  }
});

// PATCH /api/users/:id — update name and/or role
router.patch("/:id", requireRole("ADMIN"), async (req: AuthRequest, res) => {
  try {
    const parsed = updateUserSchema.safeParse(req.body);
    if (!parsed.success) { res.status(400).json({ error: parsed.error.issues[0]?.message }); return; }
    const user = await service.updateUser(req.params.id, parsed.data, req.user!.id, req.user!.role);
    res.json(user);
  } catch (err) {
    handleError(err, res);
  }
});

// PUT /api/users/:id/extra-roles — ADMIN only, set extra roles for a user
router.put("/:id/extra-roles", requireRole("ADMIN"), async (req: AuthRequest, res) => {
  try {
    const parsed = updateUserExtraRolesSchema.safeParse(req.body);
    if (!parsed.success) { res.status(400).json({ error: parsed.error.issues[0]?.message }); return; }
    const target = await prisma.user.findUnique({ where: { id: req.params.id }, select: { id: true } });
    if (!target) { res.status(404).json({ error: "User not found" }); return; }
    const extraRoles = Array.from(new Set(parsed.data.extraRoles)).join(",");
    const updated = await prisma.user.update({
      where: { id: req.params.id },
      data: { extraRoles },
      select: { id: true, name: true, email: true, role: true, extraRoles: true },
    });
    res.json(updated);
  } catch (err) {
    handleError(err, res);
  }
});

// PUT /api/users/:id/set-password — ADMIN only, set or clear password for a user
router.put("/:id/set-password", requireRole("ADMIN"), async (req: AuthRequest, res) => {
  try {
    const { password } = req.body ?? {};
    if (password !== null && password !== undefined && (typeof password !== "string" || password.length < 8 || password.length > 128)) {
      res.status(400).json({ error: "Mật khẩu phải từ 8–128 ký tự, hoặc null để xoá" });
      return;
    }
    const target = await prisma.user.findUnique({ where: { id: req.params.id }, select: { id: true } });
    if (!target) { res.status(404).json({ error: "User not found" }); return; }
    const passwordHash = password ? await bcryptHash(password, 12) : null;
    await prisma.user.update({
      where: { id: req.params.id },
      data: { passwordHash },
    });
    res.json({ ok: true, hasPassword: !!password });
  } catch (err) {
    handleError(err, res);
  }
});

// DELETE /api/users/:id
router.delete("/:id", requireRole("ADMIN"), async (req: AuthRequest, res) => {
  try {
    await service.deleteUser(req.params.id, req.user!.id);
    res.status(204).send();
  } catch (err) {
    handleError(err, res);
  }
});

export { router as usersRouter };
