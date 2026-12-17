import { Router, Response, NextFunction } from "express";
import { z } from "zod";
import { requireAuth, AuthRequest } from "../middleware/auth";
import { handleError } from "../lib/handle-error";
import { AppError } from "../lib/app-error";
import * as service from "../services/stationery.service";
import multer from "multer";

const createItemSchema = z.object({
  code: z.string().trim().max(64).optional(),
  name: z.string().trim().min(1, "Tên văn phòng phẩm là bắt buộc").max(255),
  category: z.string().trim().min(1, "Danh mục là bắt buộc").max(128),
  unit: z.string().trim().min(1, "Đơn vị tính là bắt buộc").max(64),
  unitPrice: z.coerce.number().min(0, "Đơn giá phải lớn hơn hoặc bằng 0").default(0),
  specOrigin: z.string().trim().max(500).optional(),
  totalAvailable: z.union([z.coerce.number().int().min(0), z.literal(""), z.null()]).optional(),
  isAvailable: z.boolean().optional(),
});

const updateItemSchema = z.object({
  code: z.string().trim().max(64).optional(),
  name: z.string().trim().min(1).max(255).optional(),
  category: z.string().trim().min(1).max(128).optional(),
  unit: z.string().trim().min(1).max(64).optional(),
  unitPrice: z.coerce.number().min(0, "Đơn giá phải lớn hơn hoặc bằng 0").optional(),
  specOrigin: z.string().trim().max(500).optional(),
  totalAvailable: z.union([z.coerce.number().int().min(0), z.literal(""), z.null()]).optional(),
  isAvailable: z.boolean().optional(),
  hidden: z.boolean().optional(),
});

const stockTransactionItemSchema = z.object({
  itemId: z.string().trim().min(1, "Mã vật phẩm là bắt buộc"),
  quantity: z.coerce.number().int(),
  reason: z.string().trim().max(500).optional(),
});

const createStockTransactionSchema = z.object({
  type: z.enum(["IN", "OUT", "ADJUST"], {
    message: "Loại giao dịch không hợp lệ (IN, OUT, ADJUST)",
  }),
  reason: z.string().trim().max(500).optional(),
  items: z.array(stockTransactionItemSchema).min(1).optional(),
  itemId: z.string().trim().min(1).optional(),
  quantity: z.coerce.number().int().optional(),
});

const SAFE_ATTACHMENT_URL_RE = /^(\/(?:api\/)?uploads\/[A-Za-z0-9._/-]+|https?:\/\/[^\s"'<>\u0000-\u001f\u007f]+)$/i;

const attachmentItemSchema = z.object({
  name: z.string().trim().min(1, "Tên tệp đính kèm không hợp lệ").max(255),
  url: z
    .string()
    .trim()
    .min(1, "Đường dẫn tệp đính kèm không hợp lệ")
    .max(1000)
    .refine((val) => SAFE_ATTACHMENT_URL_RE.test(val) && !val.includes("..") && !val.startsWith("//"), {
      message: "Đường dẫn tệp đính kèm không hợp lệ",
    }),
  size: z.coerce.number().int().min(0).max(50 * 1024 * 1024).optional(),
});

const createRequestSchema = z.object({
  area: z.enum(["Miền Nam", "Miền Bắc"], {
    message: "Khu vực không hợp lệ (chỉ chấp nhận Miền Nam hoặc Miền Bắc)",
  }),
  requestType: z.enum(["NEW", "LATE", "URGENT"]).optional().default("NEW"),
  address: z.string().trim().max(500).optional(),
  floor: z.string().trim().max(64).optional(),
  purpose: z.string().trim().min(1, "Vui lòng nhập mục đích yêu cầu").max(2000),
  mobilePhone: z.string().trim().max(32).optional(),
  attachments: z.array(attachmentItemSchema).max(10, "Tối đa 10 tệp đính kèm").optional(),
  items: z
    .array(
      z.object({
        itemId: z.string().trim().min(1, "Mã vật phẩm không hợp lệ"),
        quantity: z.coerce.number().int().min(1, "Số lượng phải lớn hơn 0"),
      })
    )
    .min(1, "Vui lòng chọn ít nhất 1 vật phẩm văn phòng phẩm"),
});

const updateConfigSchema = z.object({
  deadlineStockDays: z.coerce.number().int().min(0, "Số ngày phải >= 0").max(60, "Số ngày tối đa 60"),
  deadlineVendorDays: z.coerce.number().int().min(0, "Số ngày phải >= 0").max(60, "Số ngày tối đa 60"),
});

const updateRequestItemsSchema = z.object({
  items: z
    .array(
      z.object({
        id: z.string().trim().min(1, "ID dòng hàng là bắt buộc"),
        reuseQuantity: z.coerce.number().int().min(0).optional(),
        newQuantity: z.coerce.number().int().min(0).optional(),
        itemStatus: z
          .enum(["PENDING", "APPROVED", "DECLINED", "COMPLETE_REUSED", "COMPLETE_NEW", "COMPLETE_ALL"])
          .optional(),
        note: z.string().trim().max(500).nullable().optional(),
      })
    )
    .min(1, "Cần ít nhất 1 dòng vật tư để cập nhật"),
});

const rejectRequestSchema = z.object({
  reason: z.string().trim().max(1000).optional(),
});

const returnRequestSchema = z.object({
  reason: z.string().trim().min(1, "Vui lòng nhập lý do yêu cầu chỉnh sửa").max(1000),
});

const cancelRequestSchema = z.object({
  reason: z.string().trim().max(1000).optional(),
});

function parseBody<T>(schema: z.ZodType<T>, body: unknown): T {
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    const firstMsg = parsed.error.issues[0]?.message || "Dữ liệu không hợp lệ";
    throw new AppError(firstMsg, 400);
  }
  return parsed.data;
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 }, // 15MB
});

const router = Router();
router.use(requireAuth);

async function canActorManageStationery(user: AuthRequest["user"]): Promise<boolean> {
  if (!user) return false;
  return service.isStationeryAdminOrApprover({
    id: user.id,
    role: user.role,
    extraRoles: user.extraRoles || [],
    email: user.email,
  });
}

async function requireStationeryAccess(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!req.user) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }
    const allowed = await canActorManageStationery(req.user);
    if (!allowed) {
      res.status(403).json({ error: "Bạn không có quyền quản trị Văn phòng phẩm" });
      return;
    }
    next();
  } catch (err) {
    handleError(err, res, req);
  }
}

// ── User Profile for Stationery Request ─────────────────────────────────────
// GET /api/stationery/me
router.get("/me", async (req: AuthRequest, res: Response) => {
  try {
    const profile = await service.getStationeryUserProfile(req.user!.id);
    res.json({ data: profile });
  } catch (err) {
    handleError(err, res, req);
  }
});

// ── Stationery Config (deadline_stock, deadline_vendor) ──────────────────────
// GET /api/stationery/config
router.get("/config", async (req: AuthRequest, res: Response) => {
  try {
    const config = await service.getStationeryConfigs();
    res.json({ data: config });
  } catch (err) {
    handleError(err, res, req);
  }
});

// PATCH /api/stationery/config
router.patch("/config", requireStationeryAccess, async (req: AuthRequest, res: Response) => {
  try {
    const parsed = parseBody(updateConfigSchema, req.body);
    const config = await service.updateStationeryConfigs(parsed);
    res.json({ data: config, message: "Đã cập nhật cấu hình hạn giao VPP thành công" });
  } catch (err) {
    handleError(err, res, req);
  }
});

// ── Stationery Items (Catalog & Inventory) ───────────────────────────────────
// GET /api/stationery/items
router.get("/items", async (req: AuthRequest, res: Response) => {
  try {
    const { search, category, isAvailable, page, limit } = req.query;
    const canManage = await canActorManageStationery(req.user);
    // includeHidden chỉ có hiệu lực với người quản lý VPP; user thường vẫn bị lọc món ẩn/NYP.
    const includeHidden = req.query.includeHidden === "true" && canManage;
    let availBool: boolean | undefined = undefined;
    if (isAvailable === "true") availBool = true;
    else if (isAvailable === "false") availBool = false;
    // User thường chỉ được thấy món đang Available, bất kể query truyền gì.
    if (!canManage) availBool = true;

    const result = await service.listStationeryItems({
      search: typeof search === "string" ? search : undefined,
      category: typeof category === "string" ? category : undefined,
      isAvailable: availBool,
      page: page ? Number(page) : 1,
      limit: limit ? Number(limit) : 1000,
      includeHidden,
    });
    res.json({ data: result });
  } catch (err) {
    handleError(err, res, req);
  }
});

// GET /api/stationery/items/export
router.get("/items/export", requireStationeryAccess, async (req: AuthRequest, res: Response) => {
  try {
    const format = req.query.format === "xlsx" ? "xlsx" : "csv";
    const result = await service.exportStationeryItems(format);

    if (format === "csv") {
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader("Content-Disposition", 'attachment; filename="stationery_items.csv"');
      res.send("\uFEFF" + result); // Add BOM for Excel UTF-8 support
    } else {
      res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
      res.setHeader("Content-Disposition", 'attachment; filename="stationery_items.xlsx"');
      res.send(result);
    }
  } catch (err) {
    handleError(err, res, req);
  }
});

// POST /api/stationery/items/import
router.post("/items/import", requireStationeryAccess, upload.single("file"), async (req: AuthRequest, res: Response) => {
  try {
    let buffer: Buffer | null = null;
    if (req.file && req.file.buffer) {
      buffer = req.file.buffer;
    } else if (req.body && typeof req.body.base64 === "string" && req.body.base64) {
      buffer = Buffer.from(req.body.base64, "base64");
    }
    if (!buffer || buffer.length === 0) {
      throw new AppError("Vui lòng chọn file Excel hoặc CSV", 400);
    }
    const result = await service.importStationeryItemsFromBuffer(buffer, {
      id: req.user!.id,
      name: req.user!.name || "Người quản lý",
    });
    res.json({
      data: result,
      message: `Nhập dữ liệu thành công (${result.created} tạo mới, ${result.updated} cập nhật)`,
    });
  } catch (err) {
    handleError(err, res, req);
  }
});

// GET /api/stationery/items/:id
router.get("/items/:id", async (req: AuthRequest, res: Response) => {
  try {
    const item = await service.getStationeryItem(req.params.id, {
      canManage: await canActorManageStationery(req.user),
    });
    res.json({ data: item });
  } catch (err) {
    handleError(err, res, req);
  }
});

// POST /api/stationery/items
router.post("/items", requireStationeryAccess, async (req: AuthRequest, res: Response) => {
  try {
    const parsed = parseBody(createItemSchema, req.body);
    const item = await service.createStationeryItem(
      {
        ...parsed,
        totalAvailable: parsed.totalAvailable === "" ? null : parsed.totalAvailable,
      },
      {
        id: req.user!.id,
        name: req.user!.name || "Người dùng",
      }
    );
    res.status(201).json({ data: item });
  } catch (err) {
    handleError(err, res, req);
  }
});

// PATCH /api/stationery/items/:id
router.patch("/items/:id", requireStationeryAccess, async (req: AuthRequest, res: Response) => {
  try {
    const parsed = parseBody(updateItemSchema, req.body);
    const item = await service.updateStationeryItem(
      req.params.id,
      {
        ...parsed,
        totalAvailable: parsed.totalAvailable === "" ? null : parsed.totalAvailable,
      },
      {
        id: req.user!.id,
        name: req.user!.name || "Người dùng",
      }
    );
    res.json({ data: item });
  } catch (err) {
    handleError(err, res, req);
  }
});

// POST /api/stationery/items/:id/toggle-available
router.post("/items/:id/toggle-available", requireStationeryAccess, async (req: AuthRequest, res: Response) => {
  try {
    const item = await service.toggleStationeryItemAvailability(req.params.id);
    res.json({ data: item });
  } catch (err) {
    handleError(err, res, req);
  }
});

// DELETE /api/stationery/items/:id
router.delete("/items/:id", requireStationeryAccess, async (req: AuthRequest, res: Response) => {
  try {
    const item = await service.deleteStationeryItem(req.params.id);
    res.json({ data: item });
  } catch (err) {
    handleError(err, res, req);
  }
});

// ── Stationery Stock Transactions (Lịch sử Xuất - Nhập kho) ──────────────────
// GET /api/stationery/transactions
router.get("/transactions", requireStationeryAccess, async (req: AuthRequest, res: Response) => {
  try {
    const { type, search, itemId, page, limit } = req.query;
    const result = await service.listStationeryTransactions({
      type: typeof type === "string" ? type : undefined,
      search: typeof search === "string" ? search : undefined,
      itemId: typeof itemId === "string" ? itemId : undefined,
      page: page ? Number(page) : 1,
      limit: limit ? Number(limit) : 25,
    });
    res.json({ data: result });
  } catch (err) {
    handleError(err, res, req);
  }
});

// POST /api/stationery/transactions
router.post("/transactions", requireStationeryAccess, async (req: AuthRequest, res: Response) => {
  try {
    const parsed = parseBody(createStockTransactionSchema, req.body || {});
    const { itemId, items, type, quantity, reason } = parsed;

    // Support multi-item transactions
    if (Array.isArray(items) && items.length > 0) {
      const result = await service.createStationeryStockTransactionsMulti({
        items,
        type,
        reason,
        actorId: req.user!.id,
        actorName: req.user!.name || "Người quản lý",
      });
      return res.status(201).json({
        data: result,
        message: `Đã ghi nhận giao dịch kho cho ${result.count} mặt hàng thành công`,
      });
    }

    // Single item fallback
    if (!itemId) throw new AppError("Vui lòng chọn văn phòng phẩm", 400);
    if (quantity === undefined) throw new AppError("Vui lòng nhập số lượng giao dịch", 400);
    const result = await service.createStationeryStockTransaction({
      itemId,
      type,
      quantity,
      reason,
      actorId: req.user!.id,
      actorName: req.user!.name || "Người quản lý",
    });
    res.status(201).json({ data: result, message: "Ghi nhận giao dịch kho thành công" });
  } catch (err) {
    handleError(err, res, req);
  }
});

// ── Stationery Requests ──────────────────────────────────────────────────────
// GET /api/stationery/requests
router.get("/requests", async (req: AuthRequest, res: Response) => {
  try {
    const { status, search, tab, page, limit } = req.query;
    const safeTab: "my" | "approvals" | "all" =
      tab === "approvals" || tab === "all" ? tab : "my";
    const result = await service.listStationeryRequests({
      userId: req.user!.id,
      role: req.user!.role,
      extraRoles: req.user!.extraRoles || [],
      email: req.user!.email,
      status: typeof status === "string" ? status : undefined,
      search: typeof search === "string" ? search : undefined,
      tab: safeTab,
      page: page ? Number(page) : 1,
      limit: limit ? Number(limit) : 20,
    });
    res.json({ data: result });
  } catch (err) {
    handleError(err, res, req);
  }
});

// POST /api/stationery/requests
router.post("/requests", async (req: AuthRequest, res: Response) => {
  try {
    const parsed = parseBody(createRequestSchema, req.body);
    const request = await service.createStationeryRequest(req.user!.id, parsed);
    res.status(201).json({ data: request });
  } catch (err) {
    handleError(err, res, req);
  }
});

// GET /api/stationery/requests/:id
router.get("/requests/:id", async (req: AuthRequest, res: Response) => {
  try {
    const request = await service.getStationeryRequest(
      req.params.id,
      req.user!.id,
      req.user!.role,
      req.user!.extraRoles || [],
      req.user!.email
    );
    res.json({ data: request });
  } catch (err) {
    handleError(err, res, req);
  }
});

// PATCH /api/stationery/requests/:id/items (Bước 2 / Hành chính phân bổ reuseQuantity / newQuantity / itemStatus)
router.patch("/requests/:id/items", requireStationeryAccess, async (req: AuthRequest, res: Response) => {
  try {
    const parsed = parseBody(updateRequestItemsSchema, req.body);
    const request = await service.updateStationeryRequestItems(
      req.params.id,
      req.user!.id,
      req.user!.role,
      req.user!.extraRoles || [],
      req.user!.email,
      parsed.items
    );
    res.json({ data: request, message: "Đã cập nhật phân bổ & trạng thái từng dòng vật tư" });
  } catch (err) {
    handleError(err, res, req);
  }
});

// POST /api/stationery/requests/:id/approve
router.post("/requests/:id/approve", async (req: AuthRequest, res: Response) => {
  try {
    const request = await service.approveStationeryRequest(
      req.params.id,
      req.user!.id,
      req.user!.name || "Người phê duyệt",
      req.user!.role,
      req.user!.extraRoles || [],
      req.user!.email
    );
    const msg =
      request.status === "APPROVED"
        ? "Phê duyệt hoàn tất (Bước 2) thành công"
        : "Phê duyệt Bước 1 thành công — đã chuyển sang Hành chính duyệt Bước 2";
    res.json({ data: request, message: msg });
  } catch (err) {
    handleError(err, res, req);
  }
});

// POST /api/stationery/requests/:id/reject
router.post("/requests/:id/reject", async (req: AuthRequest, res: Response) => {
  try {
    const { reason } = parseBody(rejectRequestSchema, req.body || {});
    const request = await service.rejectStationeryRequest(
      req.params.id,
      req.user!.id,
      req.user!.name || "Người phê duyệt",
      req.user!.role,
      reason,
      req.user!.extraRoles || [],
      req.user!.email
    );
    res.json({ data: request, message: "Từ chối yêu cầu thành công" });
  } catch (err) {
    handleError(err, res, req);
  }
});

// POST /api/stationery/requests/:id/return
router.post("/requests/:id/return", async (req: AuthRequest, res: Response) => {
  try {
    const { reason } = parseBody(returnRequestSchema, req.body || {});
    const request = await service.returnStationeryRequest(
      req.params.id,
      req.user!.id,
      req.user!.name || "Người phê duyệt",
      req.user!.role,
      reason,
      req.user!.extraRoles || [],
      req.user!.email
    );
    res.json({ data: request, message: "Đã trả yêu cầu về cho người tạo chỉnh sửa" });
  } catch (err) {
    handleError(err, res, req);
  }
});

// POST /api/stationery/requests/:id/resubmit
router.post("/requests/:id/resubmit", async (req: AuthRequest, res: Response) => {
  try {
    const parsed = parseBody(createRequestSchema, req.body);
    const request = await service.resubmitStationeryRequest(req.params.id, req.user!.id, parsed);
    res.json({ data: request, message: "Đã cập nhật và nộp lại yêu cầu thành công" });
  } catch (err) {
    handleError(err, res, req);
  }
});

// POST /api/stationery/requests/:id/cancel
router.post("/requests/:id/cancel", async (req: AuthRequest, res: Response) => {
  try {
    const { reason } = parseBody(cancelRequestSchema, req.body || {});
    const request = await service.cancelStationeryRequest(
      req.params.id,
      req.user!.id,
      req.user!.name || "Người dùng",
      req.user!.role,
      reason,
      req.user!.extraRoles || [],
      req.user!.email
    );
    res.json({ data: request, message: "Đã hủy yêu cầu thành công" });
  } catch (err) {
    handleError(err, res, req);
  }
});

// POST /api/stationery/requests/:id/complete
router.post("/requests/:id/complete", async (req: AuthRequest, res: Response) => {
  try {
    const request = await service.completeStationeryRequest(
      req.params.id,
      req.user!.id,
      req.user!.name || "Hành chính",
      req.user!.role,
      req.user!.extraRoles || [],
      req.user!.email
    );
    res.json({ data: request, message: "Đã xác nhận hoàn tất bàn giao yêu cầu" });
  } catch (err) {
    handleError(err, res, req);
  }
});

export { router as stationeryRouter };
