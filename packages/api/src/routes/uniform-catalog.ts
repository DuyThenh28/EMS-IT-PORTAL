/**
 *
 * Đọc: mọi người có quyền trong module. Ghi: HC trở lên — HC tự sửa size / bảng
 * số đo trên màn hình Danh mục (08-hc-decisions §4.1).
 */
import { Router } from "express";
import { prisma } from "../lib/prisma";
import { requireAuth } from "../middleware/auth";
import { attachUniformActor, requireHc, requireUniformAccess } from "../middleware/uniform-auth";
import { handleError } from "../lib/handle-error";
import { AppError } from "../lib/app-error";
import {
  createItemSchema,
  createSizeSchema,
  updateItemSchema,
  updateSizeSchema,
} from "../schemas-uniform";
import { auditUniformWrites, CATALOG_SNAPSHOTS } from "../lib/uniform-audit";

const router = Router();
router.use(requireAuth, attachUniformActor, requireUniformAccess);
// BR-02: mọi thao tác ghi thành công ⇒ uniform_audit_logs (lib/uniform-audit.ts).
router.use(auditUniformWrites("CATALOG", CATALOG_SNAPSHOTS));

// ─── Item ────────────────────────────────────────────────────────────────────

// GET /api/uniform/catalog/items
router.get("/items", async (req, res) => {
  try {
    const includeInactive = req.query.includeInactive === "1";
    const items = await prisma.uniformItem.findMany({
      where: includeInactive ? {} : { isActive: true },
      include: { sizes: { orderBy: { sortOrder: "asc" } } },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    });
    res.json({ data: items });
  } catch (err) {
    handleError(err, res, req);
  }
});

// POST /api/uniform/catalog/items
router.post("/items", requireHc, async (req, res) => {
  try {
    const parsed = createItemSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ", 400);
    const existing = await prisma.uniformItem.findUnique({ where: { code: parsed.data.code } });
    if (existing) throw new AppError(`Mã "${parsed.data.code}" đã tồn tại`, 409);
    const item = await prisma.uniformItem.create({ data: parsed.data });
    res.status(201).json({ data: item });
  } catch (err) {
    handleError(err, res, req);
  }
});

// PATCH /api/uniform/catalog/items/:id
router.patch("/items/:id", requireHc, async (req, res) => {
  try {
    const parsed = updateItemSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ", 400);
    const item = await prisma.uniformItem.update({ where: { id: req.params.id }, data: parsed.data });
    res.json({ data: item });
  } catch (err) {
    handleError(err, res, req);
  }
});

// ─── Size ────────────────────────────────────────────────────────────────────

// POST /api/uniform/catalog/sizes
router.post("/sizes", requireHc, async (req, res) => {
  try {
    const parsed = createSizeSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ", 400);
    const size = await prisma.uniformSize.create({ data: parsed.data });
    res.status(201).json({ data: size });
  } catch (err) {
    handleError(err, res, req);
  }
});

// PATCH /api/uniform/catalog/sizes/:id
router.patch("/sizes/:id", requireHc, async (req, res) => {
  try {
    const parsed = updateSizeSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ", 400);
    const size = await prisma.uniformSize.update({ where: { id: req.params.id }, data: parsed.data });
    res.json({ data: size });
  } catch (err) {
    handleError(err, res, req);
  }
});

// DELETE /api/uniform/catalog/sizes/:id
router.delete("/sizes/:id", requireHc, async (req, res) => {
  try {
    // Size đã dùng trong yêu cầu hoặc giao dịch kho thì không xoá — sẽ mất lịch sử.
    const [lineCount, trxCount] = await Promise.all([
      prisma.uniformRequestLine.count({ where: { sizeId: req.params.id } }),
      prisma.uniformStockTransaction.count({ where: { sizeId: req.params.id } }),
    ]);
    if (lineCount > 0 || trxCount > 0) {
      throw new AppError("Size này đã phát sinh dữ liệu, không xoá được. Hãy ngừng sử dụng thay vì xoá.", 409);
    }
    await prisma.uniformSize.delete({ where: { id: req.params.id } });
    res.status(204).end();
  } catch (err) {
    handleError(err, res, req);
  }
});




export { router as uniformCatalogRouter };
