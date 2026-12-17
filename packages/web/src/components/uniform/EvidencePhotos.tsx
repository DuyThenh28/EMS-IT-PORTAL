"use client";
/**
 * Ảnh bằng chứng (tối đa 5 ảnh) — phiếu cấp phát sinh HC nhập thẳng (20/10/2026).
 *
 * TỰ NÉN trước khi tải (Thy 20/10/2026: bắt người dùng tự thu ảnh dưới 20MB là khó): ảnh lớn hơn
 * ~1.5MB hoặc cạnh dài hơn 2048px ⇒ vẽ lại cạnh dài 2048px, JPEG chất lượng 0.82 — ảnh điện thoại
 * 10–30MB còn ~0.5–1.5MB, vẫn đọc rõ chữ / vết rách. Trình duyệt không đọc được (HEIC trên Chrome)
 * ⇒ gửi nguyên ảnh, máy chủ vẫn nhận tới 20MB.
 *
 * Luồng upload sẵn có của EMS: file đi trước, lấy uploadToken, gửi kèm khi lưu. Backend giữ chỗ file
 * và chỉ commit khi bản ghi lưu DB thành công — hỏng giữa chừng thì file được dọn, không mồ côi.
 */
import { useRef, useState } from "react";
import { FileText, ImagePlus, Loader2, X } from "lucide-react";
import { readResponseBody, responseErrorMessage } from "@/lib/fetcher";
import { useToast } from "@/components/ui/Toast";
import type { UniformAttachment } from "@/types/uniform";

export const MAX_EVIDENCE_FILES = 5;
const MAX_BYTES = 20 * 1024 * 1024;
const MAX_SIDE = 2048;
const COMPRESS_OVER = 1.5 * 1024 * 1024;

/**
 * Dấu vân tay SHA-256 của bộ ảnh — /api/upload BẮT có khi gửi Idempotency-Key (trước 20/10/2026 module
 * đồng phục không gửi ⇒ mọi lần đính kèm ảnh bị 400). Không có crypto.subtle ⇒ null, bỏ cả hai header.
 */
async function filesFingerprint(files: File[]): Promise<string | null> {
  if (!globalThis.crypto?.subtle) return null;
  const text = files.map((f) => `${f.name}:${f.size}:${f.lastModified}:${f.type}`).sort().join("|");
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Thu ảnh về cạnh dài MAX_SIDE, JPEG 0.82. Không đọc được / không nhỏ hơn ⇒ trả lại ảnh gốc. */
async function compressImage(file: File): Promise<File> {
  if (!file.type.startsWith("image/")) return file;
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    return file; // HEIC trên trình duyệt không hỗ trợ…
  }
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  if (scale === 1 && file.size <= COMPRESS_OVER) {
    bitmap.close();
    return file;
  }
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.82));
  if (!blob || blob.size >= file.size) return file;
  return new File([blob], file.name.replace(/\.[^.]+$/, "") + ".jpg", { type: "image/jpeg", lastModified: file.lastModified });
}
const ACCEPTED = "image/jpeg,image/png,image/webp,image/heic";
const PDF_MIME = "application/pdf";
export const isPdfAttachment = (a: { mimeType?: string | null; filename: string }) =>
  a.mimeType === PDF_MIME || /\.pdf$/i.test(a.filename);

function safeRandomId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export interface EvidenceState {
  attachments: UniformAttachment[];
  uploadToken?: string;
  /** Đang tải tệp lên — form KHÔNG cho lưu lúc này (22/10/2026: lưu sớm ⇒ phiếu mất tệp đính kèm). */
  uploading?: boolean;
}

export function EvidencePhotos({
  value,
  onChange,
  accent = "amber",
  allowPdf = false,
}: {
  value: EvidenceState;
  onChange: (next: EvidenceState) => void;
  accent?: "amber" | "turquoise";
  /** Nhận thêm PDF (chứng từ) — phiếu cấp phát sinh HC nhập (22/10/2026). PDF không nén. */
  allowPdf?: boolean;
}) {
  const { toast } = useToast();
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);

  async function handleFiles(fileList: FileList | null) {
    if (!fileList || fileList.length === 0) return;
    const picked = Array.from(fileList);
    if (value.attachments.length + picked.length > MAX_EVIDENCE_FILES) {
      toast(`Tối đa ${MAX_EVIDENCE_FILES} ảnh`, "error");
      return;
    }
    setUploading(true);
    onChange({ ...value, uploading: true });
    let done: EvidenceState = { ...value, uploading: false };
    try {
      const files = await Promise.all(picked.map(compressImage));
      const tooBig = files.find((f) => f.size > MAX_BYTES);
      if (tooBig) throw new Error(`"${tooBig.name}" quá lớn và trình duyệt không tự thu nhỏ được — chụp màn hình ảnh đó rồi đính kèm ảnh chụp`);
      const fd = new FormData();
      for (const file of files) {
        fd.append("files", file);
        fd.append("fileIds", safeRandomId());
      }
      const fingerprint = await filesFingerprint(files);
      const res = await fetch("/api/upload", {
        method: "POST",
        body: fd,
        headers: fingerprint ? { "Idempotency-Key": safeRandomId(), "Idempotency-Fingerprint": fingerprint } : {},
      });
      const parsed = await readResponseBody(res);
      if (!res.ok) throw new Error(responseErrorMessage(parsed, res.status, "Tải ảnh thất bại"));
      const payload = parsed as { files?: UniformAttachment[]; uploadToken?: string };
      // /api/upload trả thêm clientId — schema đồng phục (strict) không nhận khoá lạ ⇒ chỉ giữ đúng 5 trường.
      const uploaded = (payload.files ?? []).map(({ url, type, filename, mimeType, sizeBytes }) => ({ url, type, filename, mimeType, sizeBytes }));
      if (uploaded.length !== files.length) throw new Error("Máy chủ trả về số ảnh không khớp với số ảnh đã chọn");
      done = { attachments: [...value.attachments, ...uploaded], uploadToken: payload.uploadToken ?? value.uploadToken, uploading: false };
    } catch (err) {
      toast(err instanceof Error ? err.message : "Tải ảnh thất bại", "error");
    } finally {
      setUploading(false);
      onChange(done);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  function removeAt(index: number) {
    const next = value.attachments.filter((_, i) => i !== index);
    // Bỏ hết ảnh thì bỏ luôn token: token cũ gắn với danh sách file cũ, giữ lại sẽ bị backend từ chối.
    onChange({ attachments: next, uploadToken: next.length === 0 ? undefined : value.uploadToken });
  }

  const hover = accent === "amber" ? "hover:border-amber-400 hover:text-amber-700" : "hover:border-turquoise hover:text-turquoise-dark";
  return (
    <>
      <div className="flex flex-wrap gap-2">
        {value.attachments.map((file, index) => (
          <div key={file.url} className="relative group w-20 h-20 rounded-lg overflow-hidden border border-border bg-app" title={file.filename}>
            {isPdfAttachment(file) ? (
              <div className="flex h-full w-full flex-col items-center justify-center gap-1 px-1 text-red-700">
                <FileText size={22} />
                <span className="w-full truncate text-center text-[10px] text-muted">{file.filename}</span>
              </div>
            ) : (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={file.url} alt={file.filename} className="w-full h-full object-cover" />
            )}
            <button
              type="button"
              onClick={() => removeAt(index)}
              className="absolute top-0.5 right-0.5 w-5 h-5 rounded-full bg-black/60 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity"
              aria-label={`Xoá ${file.filename}`}
            >
              <X size={12} />
            </button>
          </div>
        ))}
        {value.attachments.length < MAX_EVIDENCE_FILES && (
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            disabled={uploading}
            className={`w-20 h-20 rounded-lg border border-dashed border-border flex flex-col items-center justify-center gap-1 text-muted transition-colors disabled:opacity-50 ${hover}`}
          >
            {uploading ? <Loader2 size={18} className="animate-spin" /> : <><ImagePlus size={18} /><span className="text-[10px]">{allowPdf ? "Ảnh / PDF" : "Thêm ảnh"}</span></>}
          </button>
        )}
      </div>
      <input ref={inputRef} type="file" accept={allowPdf ? `${ACCEPTED},${PDF_MIME}` : ACCEPTED} multiple onChange={(e) => handleFiles(e.target.files)} className="hidden" />
    </>
  );
}
