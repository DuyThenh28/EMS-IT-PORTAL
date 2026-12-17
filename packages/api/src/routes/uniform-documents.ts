/**
 * TÀI LIỆU THAM KHẢO ĐỒNG PHỤC — /api/uniform/documents (Thy 29/10/2026).
 *
 * HC muốn thư ký / tuyển dụng (nhất là người mới) mở được văn bản gốc khi cần: chính sách cấp phát
 * (định mức), bảng thông số size. HC tự tải lên và thay bản mới — không phải nhờ IT.
 *   GET  /                 danh sách — ai vào được module đồng phục
 *   GET  /:id/file         mở file (inline; ?download=1 ⇒ tải về) — ai vào được module
 *   POST /upload           tải lên (multipart: file, title, description?) — HC
 *   POST /:id/replace      thay file / sửa tên (multipart: file?, title?, description?) — HC
 *   POST /:id/remove       gỡ tài liệu — HC
 *   GET/POST /support      SĐT liên hệ hỗ trợ in cuối mail đồng phục — xem: ai vào được module; sửa: HC
 * Tên đường dẫn ghi riêng (upload / replace / remove) để nhật ký thay đổi không trùng nhãn với
 * "POST /:id/delete" của định mức.
 */
import { Router } from "express";
import multer from "multer";
import crypto from "crypto";
import fs from "fs";
import path from "path";
import { prisma } from "../lib/prisma";
import { requireAuth } from "../middleware/auth";
import { attachUniformActor, requireHc, requireUniformAccess } from "../middleware/uniform-auth";
import { auditUniformWrites } from "../lib/uniform-audit";
import { handleError } from "../lib/handle-error";
import { AppError } from "../lib/app-error";
import { getUniformSupport, saveUniformSupport } from "../lib/uniform-support";

const router = Router();
router.use(requireAuth, attachUniformActor, requireUniformAccess);
router.use(auditUniformWrites("CATALOG"));

/** Thư mục chấm trong volume uploads — express.static bỏ qua dotfiles nên /uploads không phục vụ. */
const DOC_STORAGE = path.join(process.cwd(), "uploads", ".private", "uniform-documents");
const DOC_EXT = new Set([".pdf", ".png", ".jpg", ".jpeg", ".docx", ".xlsx"]);
/** Bảng size bản thiết kế ~30MB ⇒ để rộng 50MB. */
const MAX_BYTES = 50 * 1024 * 1024;

const memUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_BYTES },
  fileFilter: (_req, file, cb) => {
    if (!DOC_EXT.has(path.extname(file.originalname).toLowerCase())) return cb(new Error("Chỉ nhận PDF, ảnh, Word hoặc Excel"));
    cb(null, true);
  },
});
/** Đọc multipart; `required` = false cho "thay" chỉ đổi tên. */
const parse = (req: import("express").Request, res: import("express").Response, required: boolean) =>
  new Promise<Express.Multer.File | null>((resolve, reject) =>
    memUpload.single("file")(req, res, (err: unknown) => {
      if (err) {
        const tooBig = err instanceof multer.MulterError && err.code === "LIMIT_FILE_SIZE";
        return reject(new AppError(tooBig ? "File quá 50MB" : err instanceof Error ? err.message : "Không nhận được file", 400));
      }
      if (required && !req.file) return reject(new AppError("Chưa chọn file", 400));
      resolve(req.file ?? null);
    }),
  );
/** Tên file tiếng Việt từ multer bị đọc thành latin1 — trả về UTF-8. */
const fileNameOf = (f: Express.Multer.File) => Buffer.from(f.originalname, "latin1").toString("utf8");
const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

async function store(file: Express.Multer.File) {
  const storedName = crypto.randomBytes(16).toString("hex") + path.extname(file.originalname).toLowerCase();
  await fs.promises.mkdir(DOC_STORAGE, { recursive: true });
  await fs.promises.writeFile(path.join(DOC_STORAGE, storedName), file.buffer);
  return { storedName, fileName: fileNameOf(file), mimeType: file.mimetype, size: file.size };
}

router.get("/", async (req, res) => {
  try {
    const docs = await prisma.uniformDocument.findMany({ orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] });
    res.json({ data: docs });
  } catch (err) {
    handleError(err, res, req);
  }
});

/** Liên hệ hỗ trợ in cuối mail đồng phục (Thy 16/11/2026): IT phụ trách app + Admin phụ trách phát đồng phục. */
router.get("/support", async (req, res) => {
  try {
    res.json({ data: await getUniformSupport() });
  } catch (err) {
    handleError(err, res, req);
  }
});
router.post("/support", requireHc, async (req, res) => {
  try {
    res.json({ data: await saveUniformSupport(req.body, req.user!.id) });
  } catch (err) {
    handleError(err, res, req);
  }
});

router.get("/:id/file", async (req, res) => {
  try {
    const doc = await prisma.uniformDocument.findUnique({ where: { id: req.params.id } });
    if (!doc) throw new AppError("Không tìm thấy tài liệu", 404);
    const file = path.join(DOC_STORAGE, doc.storedName);
    if (!file.startsWith(DOC_STORAGE) || !fs.existsSync(file)) throw new AppError("File không còn trên máy chủ", 404);
    const mode = req.query.download === "1" ? "attachment" : "inline";
    res.setHeader("Content-Type", doc.mimeType || "application/octet-stream");
    res.setHeader("Content-Length", String(doc.size));
    res.setHeader("Content-Disposition", `${mode}; filename*=UTF-8''${encodeURIComponent(doc.fileName)}`);
    res.setHeader("Cache-Control", "private, max-age=300");
    fs.createReadStream(file).pipe(res);
  } catch (err) {
    handleError(err, res, req);
  }
});

router.post("/upload", requireHc, async (req, res) => {
  try {
    const file = (await parse(req, res, true))!;
    const title = text(req.body?.title, 200) || fileNameOf(file).replace(/\.[^.]+$/, "");
    const last = await prisma.uniformDocument.aggregate({ _max: { sortOrder: true } });
    const doc = await prisma.uniformDocument.create({
      data: {
        ...(await store(file)),
        title,
        description: text(req.body?.description, 500) || null,
        sortOrder: (last._max.sortOrder ?? 0) + 1,
        uploadedById: req.user!.id,
      },
    });
    res.status(201).json({ data: doc });
  } catch (err) {
    handleError(err, res, req);
  }
});

router.post("/:id/replace", requireHc, async (req, res) => {
  try {
    const doc = await prisma.uniformDocument.findUnique({ where: { id: req.params.id } });
    if (!doc) throw new AppError("Không tìm thấy tài liệu", 404);
    const file = await parse(req, res, false);
    const title = text(req.body?.title, 200);
    const description = typeof req.body?.description === "string" ? text(req.body.description, 500) || null : undefined;
    const updated = await prisma.uniformDocument.update({
      where: { id: doc.id },
      data: {
        ...(file ? await store(file) : {}),
        ...(title ? { title } : {}),
        ...(description !== undefined ? { description } : {}),
        uploadedById: req.user!.id,
      },
    });
    if (file) fs.promises.unlink(path.join(DOC_STORAGE, doc.storedName)).catch(() => {});
    res.json({ data: updated });
  } catch (err) {
    handleError(err, res, req);
  }
});

router.post("/:id/remove", requireHc, async (req, res) => {
  try {
    const doc = await prisma.uniformDocument.findUnique({ where: { id: req.params.id } });
    if (!doc) throw new AppError("Không tìm thấy tài liệu", 404);
    await prisma.uniformDocument.delete({ where: { id: doc.id } });
    fs.promises.unlink(path.join(DOC_STORAGE, doc.storedName)).catch(() => {});
    res.json({ data: { removed: true } });
  } catch (err) {
    handleError(err, res, req);
  }
});

export { router as uniformDocumentsRouter };
