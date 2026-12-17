import { Router, Request, Response, NextFunction } from "express";
import multer from "multer";
import path from "path";
import crypto from "crypto";
import fs from "fs";
import { scanFile } from "../lib/clamav";
import { logger } from "../lib/logger";
import { redis } from "../lib/redis";
import { UPLOAD_DIR } from "../lib/upload-dir";
import { createPendingUpload } from "../lib/upload-lifecycle";

const router = Router();

// .pdf (Thy 22/10/2026): HC đính kèm chứng từ PDF cho phiếu cấp phát sinh. Schema từng nơi dùng
// vẫn quyết định nơi đó nhận loại nào (yêu cầu của thư ký chỉ nhận ảnh / video).
const ALLOWED_EXTS = new Set([".jpg", ".jpeg", ".png", ".gif", ".webp", ".mp4", ".webm", ".mov", ".pdf"]);
const ALLOWED_MIMETYPES = [
  "image/jpeg", "image/jpg", "image/pjpeg",  // jpg/pjpeg are common client aliases for JPEG
  "image/png", "image/gif", "image/webp",
  "video/mp4", "video/webm",
  "video/quicktime", "video/x-quicktime",    // x-quicktime is common alias for .mov
  "application/pdf",
];

// Magic byte signatures for each MIME group.
// offset: byte position in file where the signature starts (default 0).
const MAGIC_SIGNATURES: Array<{ mimes: string[]; sig: number[]; offset?: number; searchWindow?: number }> = [
  { mimes: ["image/jpeg", "image/jpg", "image/pjpeg"], sig: [0xFF, 0xD8, 0xFF] },
  { mimes: ["image/png"],  sig: [0x89, 0x50, 0x4E, 0x47] },
  { mimes: ["image/gif"],  sig: [0x47, 0x49, 0x46, 0x38] },                          // GIF8
  { mimes: ["video/webm"], sig: [0x1A, 0x45, 0xDF, 0xA3] },                          // EBML
  { mimes: ["application/pdf"], sig: [0x25, 0x50, 0x44, 0x46, 0x2D] },                 // %PDF-
];
const BMFF_MIMES = new Set(["video/mp4", "video/quicktime", "video/x-quicktime"]);
const BMFF_BRANDS = new Set(["isom", "iso2", "mp41", "mp42", "avc1", "M4V ", "qt  "]);
const BMFF_SCAN_BYTES = 16 * 1024 * 1024;
const BMFF_MAX_BOXES = 100;

async function readHeader(filepath: string, bytes: number): Promise<Buffer> {
  const fh = await fs.promises.open(filepath, "r");
  try {
    const buf = Buffer.allocUnsafe(bytes);
    const { bytesRead } = await fh.read(buf, 0, bytes, 0);
    return buf.subarray(0, bytesRead);
  } finally {
    await fh.close();
  }
}

async function verifyWebp(filepath: string): Promise<boolean> {
  const header = await readHeader(filepath, 12);
  return header.length >= 12
    && header.subarray(0, 4).toString("ascii") === "RIFF"
    && header.subarray(8, 12).toString("ascii") === "WEBP";
}

async function verifyBmff(filepath: string): Promise<boolean> {
  const header = await readHeader(filepath, BMFF_SCAN_BYTES);
  let offset = 0;
  let boxCount = 0;
  while (offset + 16 <= header.length && boxCount++ < BMFF_MAX_BOXES) {
    const size = header.readUInt32BE(offset);
    const type = header.subarray(offset + 4, offset + 8).toString("ascii");
    const boxHeaderSize = size === 1 ? 16 : 8;
    if (size !== 1 && size < 8) return false;
    if (size === 1 && offset + 16 > header.length) return false;
    const boxSize = size === 1 ? Number(header.readBigUInt64BE(offset + 8)) : size;
    if (!Number.isSafeInteger(boxSize) || boxSize < boxHeaderSize) return false;
    if (type === "ftyp") {
      if (offset + boxHeaderSize + 4 > header.length) return false;
      const majorBrand = header.subarray(offset + boxHeaderSize, offset + boxHeaderSize + 4).toString("ascii");
      return BMFF_BRANDS.has(majorBrand);
    }
    offset += boxSize;
  }
  return false;
}

export async function verifyMagicBytes(filepath: string, declaredMime: string): Promise<boolean> {
  if (declaredMime === "image/webp") return verifyWebp(filepath);
  if (BMFF_MIMES.has(declaredMime)) return verifyBmff(filepath);

  const rule = MAGIC_SIGNATURES.find((r) => r.mimes.includes(declaredMime));
  if (!rule) return false;

  const offset  = rule.offset ?? 0;
  const readLen = rule.searchWindow ?? (offset + rule.sig.length);
  const buf     = Buffer.allocUnsafe(readLen);

  const fh = await fs.promises.open(filepath, "r");
  try {
    const { bytesRead } = await fh.read(buf, 0, readLen, 0);
    if (bytesRead < rule.sig.length) return false; // file too short to contain the signature
    if (rule.searchWindow) return buf.subarray(0, bytesRead).indexOf(Buffer.from(rule.sig)) >= 0;
    if (bytesRead < readLen) return false;
    return rule.sig.every((b, i) => buf[offset + i] === b);
  } finally {
    await fh.close();
  }
}

const uploadDir = UPLOAD_DIR;

const IDEMPOTENCY_TTL_MS = 5 * 60 * 1000;
const IDEMPOTENCY_LOCK_MS = 30 * 60 * 1000;
const IDEMPOTENCY_REDIS_TIMEOUT_MS = 300;
const UPLOAD_SCOPE_COOKIE = "ctd_upload_scope";
const UPLOAD_SCOPE_COOKIE_MAX_AGE = 7 * 24 * 60 * 60;

const storage = multer.diskStorage({
  destination: uploadDir,
  filename: (_req, _file, cb) => {
    // Always use random hex name — never trust originalname for filesystem path
    cb(null, crypto.randomBytes(16).toString("hex"));
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 20 * 1024 * 1024 }, // 20 MB per file
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    // Some mobile browsers submit camera files without an extension; MIME + magic bytes are authoritative.
    if (!ALLOWED_MIMETYPES.includes(file.mimetype) || (ext && !ALLOWED_EXTS.has(ext))) {
      cb(new Error("Chỉ chấp nhận file ảnh (jpg/png/gif/webp), video (mp4/webm/mov) hoặc PDF"));
      return;
    }
    cb(null, true);
  },
});

async function cleanupFiles(files: Array<{ path: string }>, tag: string) {
  await Promise.allSettled(files.map((f) =>
    fs.promises.unlink(f.path).catch((e) => {
      if (e.code !== "ENOENT") {
        logger.warn({ path: f.path, err: e.message }, `[Upload] Failed to cleanup file — ${tag}`);
      }
    })
  ));
}

export function isValidIdempotencyKey(value: string): boolean {
  return /^[A-Za-z0-9_-]{16,80}$/.test(value);
}

export function isValidIdempotencyFingerprint(value: string): boolean {
  return /^[a-f0-9]{64}$/.test(value);
}

export function isValidUploadScope(value: string): boolean {
  return /^[A-Za-z0-9_-]{32,96}$/.test(value);
}

type UploadIdempotency = { stateKey: string; fingerprint: string; owner: string };
type UploadIdempotencyState =
  | { status: "in_progress"; fingerprint: string; owner: string }
  | { status: "succeeded" | "failed"; fingerprint: string; statusCode: number; payload: unknown };

function uploadIdempotencyKeyHash(value: string): string {
  return crypto.createHash("sha256").update(value).digest("hex").slice(0, 32);
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Redis timeout")), ms);
    promise.then(
      (value) => { clearTimeout(timer); resolve(value); },
      (err) => { clearTimeout(timer); reject(err); }
    );
  });
}

async function redisCommand<T>(op: () => Promise<T>): Promise<T> {
  try {
    return await withTimeout(op(), IDEMPOTENCY_REDIS_TIMEOUT_MS);
  } catch (err) {
    logger.warn({ err: err instanceof Error ? err.message : String(err) }, "[Upload] Idempotency Redis unavailable");
    throw err;
  }
}

function parseCookie(header: string | undefined, name: string): string | undefined {
  return header?.split(";").map((part) => part.trim()).find((part) => part.startsWith(`${name}=`))?.slice(name.length + 1);
}

function appendSetCookie(res: Response, cookie: string) {
  const current = res.getHeader("Set-Cookie");
  if (!current) {
    res.setHeader("Set-Cookie", cookie);
  } else if (Array.isArray(current)) {
    res.setHeader("Set-Cookie", [...current, cookie]);
  } else {
    res.setHeader("Set-Cookie", [String(current), cookie]);
  }
}

export function uploadScope(req: Request, res: Response, requireExplicitAnonymousScope = false): string | null {
  const userId = (req as Request & { user?: { id?: string } }).user?.id;
  if (userId) return `user:${crypto.createHash("sha256").update(userId).digest("hex").slice(0, 32)}`;

  const headerScope = (req.header("X-Upload-Scope") ?? req.header("Upload-Scope"))?.trim();
  if (headerScope && isValidUploadScope(headerScope)) {
    return `anon:${crypto.createHash("sha256").update(headerScope).digest("hex").slice(0, 32)}`;
  }
  if (headerScope) return null;
  if (requireExplicitAnonymousScope) return null;

  // Anonymous idempotency is intentionally client-scoped; cross-device dedupe needs a signed caller identity.
  let scope = parseCookie(req.header("cookie"), UPLOAD_SCOPE_COOKIE);
  if (!scope || !isValidUploadScope(scope)) {
    scope = crypto.randomBytes(32).toString("base64url");
    const secure = req.secure ? "; Secure" : "";
    appendSetCookie(res, `${UPLOAD_SCOPE_COOKIE}=${scope}; Max-Age=${UPLOAD_SCOPE_COOKIE_MAX_AGE}; Path=/; HttpOnly; SameSite=Lax${secure}`);
  }
  return `anon:${crypto.createHash("sha256").update(scope).digest("hex").slice(0, 32)}`;
}

async function prepareIdempotentUpload(req: Request, res: Response): Promise<UploadIdempotency | null | "handled"> {
  const raw = req.header("Idempotency-Key")?.trim();
  if (!raw) return null;
  if (!isValidIdempotencyKey(raw)) {
    res.status(400).json({ error: "Idempotency-Key không hợp lệ" });
    return "handled";
  }
  const fingerprint = req.header("Idempotency-Fingerprint")?.trim() ?? "";
  if (!isValidIdempotencyFingerprint(fingerprint)) {
    res.status(400).json({ error: "Idempotency-Fingerprint không hợp lệ" });
    return "handled";
  }

  const scope = uploadScope(req, res, true);
  if (!scope) {
    res.status(400).json({ error: "Upload-Scope bắt buộc cho idempotent anonymous upload" });
    return "handled";
  }
  const scopeBindingKey = `upload:idm-scope:${scope.startsWith("user:") ? scope : "anon"}:${uploadIdempotencyKeyHash(raw)}`;
  try {
    const bound = await redisCommand(() => redis.set(scopeBindingKey, scope, "PX", IDEMPOTENCY_TTL_MS, "NX"));
    if (bound !== "OK") {
      const existingScope = await redisCommand(() => redis.get(scopeBindingKey));
      if (existingScope && existingScope !== scope) {
        res.status(409).json({ error: "Idempotency-Key đã được dùng với upload scope khác" });
        return "handled";
      }
    }
  } catch {
    res.status(503).json({ error: "Không thể đảm bảo idempotency upload, vui lòng thử lại" });
    return "handled";
  }
  const stateKey = `upload:idm:${scope}:${raw}`;
  let cached: string | null;
  try {
    cached = await redisCommand(() => redis.get(stateKey));
  } catch {
    res.status(503).json({ error: "Không thể đảm bảo idempotency upload, vui lòng thử lại" });
    return "handled";
  }
  if (cached) {
    let state: UploadIdempotencyState | null = null;
    try { state = JSON.parse(cached) as UploadIdempotencyState; } catch { state = null; }
    if (!state) {
      redisCommand(() => redis.del(stateKey)).catch(() => undefined);
    } else {
      if (state.fingerprint !== fingerprint) {
        res.status(409).json({ error: "Idempotency-Key đã được dùng cho nội dung upload khác" });
        return "handled";
      }
      if (state.status === "in_progress") {
        res.status(409).json({ error: "Upload đang được xử lý, vui lòng thử lại sau" });
        return "handled";
      }
      res.setHeader("X-Idempotent-Replay", "true");
      res.status(state.statusCode).json(state.payload);
      return "handled";
    }
  }

  const owner = crypto.randomUUID();
  let locked: string | null;
  try {
    locked = await redisCommand(() => redis.set(stateKey, JSON.stringify({ status: "in_progress", fingerprint, owner }), "PX", IDEMPOTENCY_LOCK_MS, "NX"));
  } catch {
    res.status(503).json({ error: "Không thể đảm bảo idempotency upload, vui lòng thử lại" });
    return "handled";
  }
  if (locked !== "OK") {
    res.status(409).json({ error: "Upload đang được xử lý, vui lòng thử lại sau" });
    return "handled";
  }
  return { stateKey, fingerprint, owner };
}

async function cacheIdempotentUpload(idempotency: UploadIdempotency | null, statusCode: number, payload: unknown) {
  if (!idempotency) return;
  const state: UploadIdempotencyState = {
    status: statusCode < 400 ? "succeeded" : "failed",
    fingerprint: idempotency.fingerprint,
    statusCode,
    payload,
  };
  await redisCommand(() => redis.eval(
    "local cur=redis.call('GET', KEYS[1]); if not cur then return 0 end; local obj=cjson.decode(cur); if obj.status == 'in_progress' and obj.fingerprint == ARGV[1] and obj.owner == ARGV[2] then redis.call('SET', KEYS[1], ARGV[3], 'PX', ARGV[4]); return 1 end; return 0",
    1,
    idempotency.stateKey,
    idempotency.fingerprint,
    idempotency.owner,
    JSON.stringify(state),
    String(IDEMPOTENCY_TTL_MS)
  ))
    .catch(() => undefined);
}

async function clearIdempotentUpload(idempotency: UploadIdempotency | null) {
  if (!idempotency) return;
  await redisCommand(() => redis.eval(
    "local cur=redis.call('GET', KEYS[1]); if not cur then return 0 end; local obj=cjson.decode(cur); if obj.status == 'in_progress' and obj.fingerprint == ARGV[1] and obj.owner == ARGV[2] then redis.call('DEL', KEYS[1]); return 1 end; return 0",
    1,
    idempotency.stateKey,
    idempotency.fingerprint,
    idempotency.owner
  )).catch(() => undefined);
}

async function sendUploadJson(res: Response, idempotency: UploadIdempotency | null, statusCode: number, payload: unknown) {
  if (statusCode >= 500) await clearIdempotentUpload(idempotency);
  else await cacheIdempotentUpload(idempotency, statusCode, payload);
  res.status(statusCode).json(payload);
}

export function sanitizeDisplayFilename(original: string): string {
  const clean = path.basename(original)
    .normalize("NFC")
    .replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, "")
    .trim()
    .slice(0, 200);
  return clean || "attachment";
}

export function uploadErrorStatus(value: unknown): number {
  const status = typeof value === "number"
    ? value
    : value && typeof value === "object"
      ? ((value as { status?: unknown; statusCode?: unknown }).status ?? (value as { statusCode?: unknown }).statusCode)
      : undefined;
  return Number.isInteger(status) && typeof status === "number" && status >= 400 && status <= 599 ? status : 503;
}

function formValues(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (Array.isArray(value) && value.every((item) => typeof item === "string")) return value;
  return [];
}

export function parseClientFileIds(body: unknown, count: number): string[] | null {
  if (!body || typeof body !== "object") return null;
  const fields = body as { fileIds?: unknown; "fileIds[]"?: unknown };
  const plain = formValues(fields.fileIds);
  const bracketed = formValues(fields["fileIds[]"]);
  if (plain.length > 0 && bracketed.length > 0) return null;
  const items = plain.length > 0 ? plain : bracketed;
  if (items.length !== count) return null;
  return items.every((item) => /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(item))
    ? items
    : null;
}

async function fileSha256(filepath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash("sha256");
    const stream = fs.createReadStream(filepath);
    stream.on("data", (chunk) => hash.update(chunk));
    stream.on("error", reject);
    stream.on("end", () => resolve(hash.digest("hex")));
  });
}

async function uploadFileFingerprints(files: Express.Multer.File[]) {
  return Promise.all(files.map(async (file) => ({
    path: file.path,
    size: file.size,
    sha256: await fileSha256(file.path),
  })));
}

async function verifyFilesUnchanged(files: Express.Multer.File[], fingerprints: Array<{ path: string; size: number; sha256: string }>): Promise<boolean> {
  for (const file of files) {
    const fingerprint = fingerprints.find((item) => item.path === file.path);
    if (!fingerprint) return false;
    const stat = await fs.promises.stat(file.path);
    if (!stat.isFile() || stat.size !== fingerprint.size) return false;
    if (await fileSha256(file.path) !== fingerprint.sha256) return false;
  }
  return true;
}

// POST /api/upload/files — up to 5 files (images + videos)
router.post("/files", async (req: Request, res: Response, next: NextFunction) => {
  const idempotency = await prepareIdempotentUpload(req, res);
  if (idempotency === "handled") return;

  upload.array("files", 5)(req, res, (err: unknown) => {
    // Async IIFE: any unhandled rejection propagates to Express via next()
    // instead of becoming an uncaught process exception.
    (async () => {
        if (err) {
          // Cleanup any partial files multer saved before hitting maxCount or size limit
          const partial = req.files as Express.Multer.File[] | undefined;
          if (partial?.length) await cleanupFiles(partial, "multer error");
          const message = err instanceof Error ? err.message : "Upload failed";
          await sendUploadJson(res, idempotency, 400, { error: message });
          return;
        }

        const files = req.files as Express.Multer.File[];
        if (!files || files.length === 0) {
          await sendUploadJson(res, idempotency, 400, { error: "Không có file được gửi lên" });
          return;
        }
        const clientFileIds = parseClientFileIds(req.body, files.length);
        if (!clientFileIds) {
          await cleanupFiles(files, "missing or invalid file ids");
          await sendUploadJson(res, idempotency, 400, { error: "Metadata file upload không hợp lệ" });
          return;
        }

        // Magic bytes validation — verify actual file content matches declared MIME.
        // Client-provided MIME can be spoofed; reading the file header is authoritative.
        for (const f of files) {
          let valid: boolean;
          try {
            valid = await verifyMagicBytes(f.path, f.mimetype);
          } catch (ioErr: any) {
            // I/O failure reading the saved file — server-side error, not client's fault
            logger.error({ path: f.path, err: ioErr?.message }, "[Upload] Failed to read file for magic bytes check");
            await cleanupFiles(files, "magic bytes I/O error");
            await sendUploadJson(res, idempotency, 500, { error: "Lỗi hệ thống khi kiểm tra file, vui lòng thử lại" });
            return;
          }
          if (!valid) {
            await cleanupFiles(files, "magic bytes mismatch");
            await sendUploadJson(res, idempotency, 400, { error: "Nội dung file không khớp với loại file khai báo" });
            return;
          }
        }

        // Antivirus scan — sequential to avoid overwhelming clamd with concurrent sockets.
        // scanFile() deletes the infected file and throws AppError 422 if infected.
        // If ClamAV is unavailable (dev/CLAMAV_STRICT=false), it skips gracefully.
        try {
          for (const f of files) {
            await scanFile(f.path);
          }
        } catch (scanErr: any) {
          // Suppress ENOENT — scanFile may have already deleted infected files
          await cleanupFiles(files, "scan error");
          // 422 = infected/validation; 503 = scanner infra unavailable
          const statusCode = uploadErrorStatus(scanErr);
          // Only expose error message for client errors (4xx); suppress internals for 5xx
          const message: string = statusCode < 500
            ? (scanErr.message ?? "File bị từ chối")
            : "Lỗi hệ thống khi kiểm tra file, vui lòng thử lại";
          await sendUploadJson(res, idempotency, statusCode, { error: message });
          return;
        }

        let fileFingerprints: Awaited<ReturnType<typeof uploadFileFingerprints>>;
        try {
          fileFingerprints = await uploadFileFingerprints(files);
          if (!await verifyFilesUnchanged(files, fileFingerprints)) {
            await cleanupFiles(files, "file changed after scan");
            await sendUploadJson(res, idempotency, 409, { error: "File upload đã thay đổi, vui lòng thử lại" });
            return;
          }
        } catch (statErr: any) {
          logger.warn({ err: statErr?.message }, "[Upload] Uploaded file disappeared before finalization");
          await cleanupFiles(files, "file missing after scan");
          await sendUploadJson(res, idempotency, 409, { error: "File upload không còn khả dụng, vui lòng thử lại" });
          return;
        }

        const payload = { files: files.map((f, index) => ({
          url:      `/uploads/${f.filename}`,
          type:     f.mimetype.startsWith("video/") ? "video" : f.mimetype === "application/pdf" ? "document" : "image",
          filename: sanitizeDisplayFilename(f.originalname),
          mimeType: f.mimetype,
          sizeBytes: f.size,
          clientId: clientFileIds[index],
        })) };
        let uploadToken: string;
        try {
          uploadToken = await createPendingUpload(payload.files);
        } catch (tokenErr) {
          await cleanupFiles(files, "pending token error");
          logger.error({ err: tokenErr }, "[Upload] Failed to create pending upload token");
          await sendUploadJson(res, idempotency, 503, { error: "Không thể tạo upload token, vui lòng thử lại" });
          return;
        }
        await sendUploadJson(res, idempotency, 200, { ...payload, uploadToken });
    })().catch(next); // route any uncaught async error to Express error handler
  });
});

export { router as uploadRouter };
