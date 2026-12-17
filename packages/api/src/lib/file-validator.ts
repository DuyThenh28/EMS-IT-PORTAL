import path from "path";
import { AppError } from "./app-error";

// Allowed MIME types and their magic bytes
const ALLOWED_MIME: Record<string, Buffer> = {
  "image/jpeg":                                                            Buffer.from([0xFF, 0xD8, 0xFF]),
  "image/png":                                                             Buffer.from([0x89, 0x50, 0x4E, 0x47]),
  "image/gif":                                                             Buffer.from([0x47, 0x49, 0x46]),
  "image/webp":                                                            Buffer.from([0x52, 0x49, 0x46, 0x46]),
  "application/pdf":                                                       Buffer.from([0x25, 0x50, 0x44, 0x46]),
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": Buffer.from([0x50, 0x4B, 0x03, 0x04]),
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet":      Buffer.from([0x50, 0x4B, 0x03, 0x04]),
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": Buffer.from([0x50, 0x4B, 0x03, 0x04]),
  "application/zip":                                                        Buffer.from([0x50, 0x4B, 0x03, 0x04]),
};

// Dangerous extensions — always blocked regardless of MIME type
const BLOCKED_EXTENSIONS = new Set([
  ".exe", ".bat", ".cmd", ".com", ".scr", ".msi", ".msp",
  ".ps1", ".psm1", ".psd1", ".vbs", ".vbe", ".js", ".jse",
  ".wsf", ".wsh", ".hta", ".jar", ".class", ".sh", ".bash",
  ".zsh", ".fish", ".py", ".rb", ".php", ".pl", ".asp", ".aspx",
  ".cgi", ".ts",  ".tsx", ".go",  ".rs",  ".c",  ".cpp",
]);

const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10 MB

export function validateFileExtension(filename: string): void {
  const ext = path.extname(filename).toLowerCase();
  if (BLOCKED_EXTENSIONS.has(ext)) {
    throw new AppError(`Loại file không được hỗ trợ: ${ext}`, 422);
  }
}

export function validateFileMime(mimeType: string): void {
  if (!ALLOWED_MIME[mimeType]) {
    throw new AppError(`MIME type không được phép: ${mimeType}`, 422);
  }
}

export function validateMagicBytes(buffer: Buffer, mimeType: string): void {
  const magic = ALLOWED_MIME[mimeType];
  if (!magic) throw new AppError(`MIME type không được phép: ${mimeType}`, 422);
  if (!buffer.slice(0, magic.length).equals(magic)) {
    throw new AppError("Nội dung file không khớp với định dạng khai báo", 422);
  }
}

export function validateFileSize(sizeBytes: number): void {
  if (sizeBytes > MAX_FILE_SIZE) {
    throw new AppError(`File quá lớn. Tối đa ${MAX_FILE_SIZE / 1024 / 1024}MB`, 422);
  }
}

export function validateFile(opts: { filename: string; mimeType?: string; sizeBytes?: number; buffer?: Buffer }): void {
  validateFileExtension(opts.filename);
  if (opts.mimeType) validateFileMime(opts.mimeType);
  if (opts.sizeBytes !== undefined) validateFileSize(opts.sizeBytes);
  if (opts.buffer && opts.mimeType) validateMagicBytes(opts.buffer, opts.mimeType);
}
