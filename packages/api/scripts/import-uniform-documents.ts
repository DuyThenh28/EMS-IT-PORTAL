/**
 * NẠP TÀI LIỆU THAM KHẢO ĐỒNG PHỤC (Thy 29/10/2026) — dùng MỘT LẦN khi lên production, để chính sách
 * cấp phát và bảng thông số size có sẵn mà HC chưa phải tự tải. Về sau HC tự "Thay file" ở
 * Thiết lập › Tài liệu (routes/uniform-documents.ts).
 *
 * Chạy (trong container API, cwd = /app):
 *   node dist/scripts/import-uniform-documents.js --file "<đường dẫn>" --title "<tên hiển thị>" [--desc "<mô tả>"]
 * Local:
 *   pnpm --filter @ctd/api exec ts-node --transpile-only scripts/import-uniform-documents.ts --file … --title …
 *
 * Chạy lại an toàn: đã có tài liệu cùng TÊN ⇒ thay file của tài liệu đó, không tạo bản trùng.
 * Đưa file vào container trước:  docker cp "<file>" <api-container>:/tmp/
 */
import "dotenv/config";
import crypto from "crypto";
import fs from "fs";
import path from "path";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
/** Phải trùng DOC_STORAGE ở routes/uniform-documents.ts. */
const DOC_STORAGE = path.join(process.cwd(), "uploads", ".private", "uniform-documents");
const MIME: Record<string, string> = {
  ".pdf": "application/pdf",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
};

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
}

async function main() {
  const file = arg("file");
  const title = arg("title")?.trim();
  const description = arg("desc")?.trim() || null;
  if (!file || !title) throw new Error('Thiếu tham số: --file "<đường dẫn>" --title "<tên hiển thị>" [--desc "<mô tả>"]');
  const ext = path.extname(file).toLowerCase();
  if (!MIME[ext]) throw new Error(`Không nhận đuôi ${ext} — chỉ PDF, ảnh, Word, Excel`);
  const buf = await fs.promises.readFile(file);

  const storedName = crypto.randomBytes(16).toString("hex") + ext;
  await fs.promises.mkdir(DOC_STORAGE, { recursive: true });
  await fs.promises.writeFile(path.join(DOC_STORAGE, storedName), buf);
  const meta = { storedName, fileName: path.basename(file), mimeType: MIME[ext], size: buf.length };

  const existing = await prisma.uniformDocument.findFirst({ where: { title } });
  if (existing) {
    await prisma.uniformDocument.update({ where: { id: existing.id }, data: { ...meta, ...(description ? { description } : {}) } });
    await fs.promises.unlink(path.join(DOC_STORAGE, existing.storedName)).catch(() => {});
    console.log(`Đã thay file: "${title}" ← ${meta.fileName} (${(meta.size / 1024).toFixed(0)} KB)`);
  } else {
    const last = await prisma.uniformDocument.aggregate({ _max: { sortOrder: true } });
    await prisma.uniformDocument.create({ data: { ...meta, title, description, sortOrder: (last._max.sortOrder ?? 0) + 1 } });
    console.log(`Đã thêm: "${title}" ← ${meta.fileName} (${(meta.size / 1024).toFixed(0)} KB)`);
  }
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
