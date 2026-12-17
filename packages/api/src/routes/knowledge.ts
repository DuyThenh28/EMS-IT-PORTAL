import { Router } from "express";
import { requireAuth, requireRole, tryAuth, AuthRequest } from "../middleware/auth";
import { handleError } from "../lib/handle-error";
import * as service from "../services/knowledge.service";
import { articlePreconditionSchema, createArticleSchema, updateArticleSchema } from "../schemas";
import { AppError } from "../lib/app-error";
import { logger } from "../lib/logger";
import { isAdminRole } from "../lib/roles";
import multer from "multer";
import mammoth from "mammoth";
import path from "path";
import fs from "fs";
import type { NextFunction, Response } from "express";

const UPLOADS_DIR = path.join(process.cwd(), "uploads");
if (!fs.existsSync(UPLOADS_DIR)) fs.mkdirSync(UPLOADS_DIR, { recursive: true });

const upload = multer({
  dest: UPLOADS_DIR,
  limits: { fileSize: 20 * 1024 * 1024 }, // 20 MB
  fileFilter: (_req, file, cb) => {
    const ALLOWED = [
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "application/msword",
    ];
    cb(null, ALLOWED.includes(file.mimetype));
  },
});

function importUpload(req: AuthRequest, res: Response, next: NextFunction) {
  upload.single("file")(req, res, (err) => {
    if (!err) {
      next();
      return;
    }
    const message = err instanceof multer.MulterError
      ? err.message
      : "Không có file hoặc loại file không hỗ trợ";
    handleError(new AppError(message, 400), res);
  });
}

const router = Router();

export function normalizeArticleWorkflow<T extends { isPublished?: boolean; isPendingReview?: boolean }>(isAdmin: boolean, data: T): T {
  const next = { ...data };
  if (!isAdmin && next.isPublished === true) {
    throw new AppError("Chỉ admin mới có quyền đăng bài. Hãy gửi bài để admin duyệt.", 403);
  }
  if (isAdmin && next.isPublished === true) {
    next.isPendingReview = false;
  }
  if (!isAdmin && next.isPendingReview === true) {
    next.isPublished = false;
  }
  return next;
}

// GET /api/knowledge — public read; ADMIN/AGENT with ?all=true sees drafts too
router.get("/", tryAuth, async (req: AuthRequest, res) => {
  try {
    const { dept, search, all } = req.query;
    const isStaff = req.user && ["ADMIN", "AGENT", "IT"].includes(req.user.role);
    const includeUnpublished = all === "true" && isStaff;
    const articles = await service.listArticles({
      departmentId:  dept   as string | undefined,
      search:        search as string | undefined,
      includeUnpublished,
      currentUserId: req.user?.id,
      currentUserRole: req.user?.role,
    });
    res.json(articles);
  } catch (err) {
    handleError(err, res);
  }
});

// GET /api/knowledge/:id — public read; staff may also read unpublished drafts
router.get("/:id", tryAuth, async (req: AuthRequest, res) => {
  try {
    res.json(await service.getArticle(req.params.id, req.user?.id, req.user?.role));
  } catch (err) {
    handleError(err, res);
  }
});

// POST /api/knowledge/import — convert uploaded file to article content
router.post("/import", requireAuth, requireRole("ADMIN", "AGENT", "IT"), importUpload, async (req: AuthRequest, res) => {
  let tempPath = req.file?.path;
  try {
    if (!req.file) throw new AppError("Không có file hoặc loại file không hỗ trợ", 400);

    const { originalname: rawName, path: filePath, mimetype } = req.file;
    tempPath = filePath;
    // Multer on some platforms delivers UTF-8 filenames as Latin-1 mojibake.
    const originalname = (() => {
      try {
        const decoded = Buffer.from(rawName, "latin1").toString("utf8");
        return /Ã|Â|â/.test(rawName) && !decoded.includes("�") ? decoded : rawName;
      } catch {
        return rawName;
      }
    })();
    const baseName = path.parse(originalname).name;

    const DOCX_TYPES = [
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ];

    if (mimetype === "application/msword") {
      throw new AppError("File .doc cũ chưa được hỗ trợ. Vui lòng chuyển sang .docx rồi import lại.", 400);
    }

    if (DOCX_TYPES.includes(mimetype)) {
      // Convert DOCX → HTML via mammoth
      const result  = await mammoth.convertToHtml({ path: filePath });
      const html    = service.sanitizeHtmlContent(result.value || "<p>(Không đọc được nội dung)</p>");
      res.json({ title: baseName, content: html, type: "docx" });
      return;
    }

    throw new AppError("Chỉ hỗ trợ import nội dung từ file .docx.", 400);

  } catch (err) {
    handleError(err, res);
  } finally {
    if (tempPath) {
      try {
        await fs.promises.unlink(tempPath);
      } catch (cleanupErr) {
        logger.warn({ err: cleanupErr, path: tempPath }, "knowledge_import_cleanup_failed");
      }
    }
  }
});

// POST /api/knowledge — ADMIN/AGENT write
router.post("/", requireAuth, requireRole("ADMIN", "AGENT", "IT"), async (req: AuthRequest, res) => {
  try {
    const parsed = createArticleSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(parsed.error.issues[0]?.message ?? "Invalid", 400);
    const article = await service.createArticle(req.user!.id, normalizeArticleWorkflow(isAdminRole(req.user?.role), parsed.data));
    res.status(201).json(article);
  } catch (err) {
    handleError(err, res);
  }
});

// PATCH /api/knowledge/:id — ADMIN/AGENT write
router.patch("/:id", requireAuth, requireRole("ADMIN", "AGENT", "IT"), async (req: AuthRequest, res) => {
  try {
    const parsed = updateArticleSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(parsed.error.issues[0]?.message ?? "Invalid", 400);

    const isAdmin = isAdminRole(req.user?.role);

    const { updatedAt, ...patch } = parsed.data;
    const data = normalizeArticleWorkflow(isAdmin, patch);

    res.json(await service.updateArticle(req.params.id, req.user!.id, isAdmin, updatedAt, data));
  } catch (err) {
    handleError(err, res);
  }
});

// DELETE /api/knowledge/:id — ADMIN only
router.delete("/:id", requireAuth, requireRole("ADMIN"), async (req, res) => {
  try {
    const parsed = articlePreconditionSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(parsed.error.issues[0]?.message ?? "Invalid", 400);
    await service.deleteArticle(req.params.id, parsed.data.updatedAt);
    res.json({ ok: true });
  } catch (err) {
    handleError(err, res);
  }
});

export { router as knowledgeRouter };
