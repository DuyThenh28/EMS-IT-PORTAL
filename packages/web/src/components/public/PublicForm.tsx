"use client";
import { useEffect, useRef, useState, useCallback } from "react";
import { PRIORITY_LABELS, CATEGORY_LABELS } from "@/types";
import { Send, Paperclip, X, Film, ChevronUp, RotateCw } from "lucide-react";
import { readResponseBody, responseErrorMessage } from "@/lib/fetcher";
import { safeAttachmentUrl } from "@/lib/attachment-url";

interface SubmitResult { id: string; title: string; lookupPhrase?: string; submitterEmail?: string; submitterName?: string; }
interface Props { onSuccess?: (result: SubmitResult) => void; scrollContainerRef?: React.RefObject<HTMLDivElement | null>; }

interface FileItem {
  file: File;
  preview: string;
  type: "image" | "video";
  id: string;
}
interface UploadedAttachment {
  url: string;
  type: "image" | "video";
  filename: string;
  clientId: string;
  mimeType?: string;
  sizeBytes: number;
}
interface UploadResult { files: UploadedAttachment[]; uploadToken: string; }
type PublicFormErrors = Partial<Record<"email" | "name" | "phone" | "description" | "department" | "files" | "captcha" | "form", string>>;
type UploadCache = { fingerprint: string; attachments: UploadedAttachment[]; uploadToken: string };

const MAX_FILES = 5;
const MAX_SIZE_MB = 20;
const MAX_FILE_SIZE_BYTES = MAX_SIZE_MB * 1024 * 1024;
const MAX_NAME_LENGTH = 100;
const MAX_TITLE_LENGTH = 200;
const MAX_DESCRIPTION_LENGTH = 2000;
const MAX_PHONE_LENGTH = 20;
const PHONE_RE = /^\+?[0-9\s().-]{6,20}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ALLOWED_FILE_EXTS = new Set(["jpg", "jpeg", "png", "gif", "webp", "mp4", "webm", "mov"]);
const IMAGE_FILE_EXTS = new Set(["jpg", "jpeg", "png", "gif", "webp"]);
const VIDEO_FILE_EXTS = new Set(["mp4", "webm", "mov"]);
const ALLOWED_EMAIL_DOMAINS = (process.env.NEXT_PUBLIC_ALLOWED_EMAIL_DOMAINS ?? "coteccons.vn,unicons.vn,vsol.vn,anpr.com.vn")
  .split(",")
  .map((d) => d.trim().toLowerCase().replace(/^@+/, "").replace(/\.+$/, ""))
  .filter(Boolean);

const initialForm = { email: "", name: "", phone: "", description: "", priority: "MEDIUM" };
const inputClass = "w-full px-3.5 py-2.5 text-sm border border-border rounded-lg bg-surface text-main transition-all duration-200 outline-none focus:border-turquoise focus:ring-2 focus:ring-turquoise/15 placeholder:text-muted hover:border-border";
const labelClass = "block text-[11px] font-semibold text-muted mb-1.5";
const fileFingerprint = (file: File) => `${file.name}:${file.size}:${file.lastModified}`;
const allowedDomainLabel = ALLOWED_EMAIL_DOMAINS.map((d) => `@${d}`).join(" hoặc ");
const UPLOAD_SCOPE_KEY = "ctd_upload_scope";
let memoryUploadScope: string | null = null;

function isAllowedEmail(raw: string) {
  const email = raw.trim().toLowerCase();
  return ALLOWED_EMAIL_DOMAINS.some((d) => email.endsWith(`@${d}`));
}

function generateCaptchaCode() {
  const chars = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
  let code = "";
  for (let i = 0; i < 5; i++) {
    code += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return code;
}

function fallbackHashText(value: string) {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < value.length; i++) {
    const c = value.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 16777619);
    h2 = Math.imul(h2 ^ (c + i), 2246822519);
  }
  return Array.from({ length: 8 }, (_, i) => {
    h1 = Math.imul(h1 ^ (h2 + i), 16777619);
    h2 = Math.imul(h2 ^ (h1 >>> 16), 3266489917);
    return ((h1 ^ h2) >>> 0).toString(16).padStart(8, "0");
  }).join("");
}

async function hashText(value: string) {
  const subtle = globalThis.crypto?.subtle;
  if (subtle) {
    try {
      const digest = await subtle.digest("SHA-256", new TextEncoder().encode(value));
      return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("");
    } catch {
      return fallbackHashText(value);
    }
  }
  return fallbackHashText(value);
}
async function uploadFingerprint(files: FileItem[]) {
  return hashText(files.map(({ file }) => fileFingerprint(file)).sort().join("|"));
}

function uploadMetadataSignature(files: Array<{ clientId: string; type: "image" | "video"; sizeBytes: number }>) {
  return files.map((f) => `${f.clientId}:${f.type}:${f.sizeBytes}`).sort().join("|");
}

function selectedMetadataSignature(files: FileItem[]) {
  return files.map((f) => `${f.id}:${f.type}:${f.file.size}`).sort().join("|");
}

function safeRandomId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  if (globalThis.crypto?.getRandomValues) {
    const values = new Uint32Array(4);
    globalThis.crypto.getRandomValues(values);
    return Array.from(values, (v) => v.toString(16).padStart(8, "0")).join("-");
  }
  return `fallback-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

function getUploadScope() {
  try {
    const current = sessionStorage.getItem(UPLOAD_SCOPE_KEY);
    if (current) return current;
    const next = safeRandomId();
    sessionStorage.setItem(UPLOAD_SCOPE_KEY, next);
    return next;
  } catch {
    memoryUploadScope ??= safeRandomId();
    return memoryUploadScope;
  }
}

const RECAPTCHA_SITE_KEY = process.env.NEXT_PUBLIC_RECAPTCHA_SITE_KEY;

declare global {
  interface Window {
    grecaptcha?: {
      render: (container: HTMLElement | string, options: Record<string, unknown>) => number;
      getResponse: (widgetId?: number) => string;
      reset: (widgetId?: number) => void;
      ready?: (cb: () => void) => void;
    };
  }
}

export function PublicForm({ onSuccess, scrollContainerRef }: Props) {
  const [form, setForm] = useState(initialForm);
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [errors, setErrors] = useState<PublicFormErrors>({});
  const [files, setFiles] = useState<FileItem[]>([]);
  const [selectedCategory, setSelectedCategory] = useState<string>("");
  const [selectedDept, setSelectedDept] = useState("");
  const [captchaInput, setCaptchaInput] = useState<string>("");
  const [captchaCode, setCaptchaCode] = useState<string>("");
  const [recaptchaToken, setRecaptchaToken] = useState<string>("");
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const recaptchaWidgetRef = useRef<number | null>(null);
  const recaptchaContainerRef = useRef<HTMLDivElement>(null);
  const honeypotRef = useRef<HTMLInputElement>(null);
  const errorRef = useRef<HTMLDivElement>(null);
  const filesRef = useRef<FileItem[]>([]);
  const submittingRef = useRef(false);
  const requestIdempotencyKeyRef = useRef<string | null>(null);
  const uploadCacheRef = useRef<UploadCache | null>(null);
  const mountedRef = useRef(true);
  const submitAbortRef = useRef<AbortController | null>(null);

  const drawCaptcha = useCallback((canvas: HTMLCanvasElement | null, code: string) => {
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = "#f1f5f9";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    for (let i = 0; i < 10; i++) {
      ctx.strokeStyle = `rgba(110, 130, 150, ${0.3 + Math.random() * 0.3})`;
      ctx.lineWidth = 1 + Math.random() * 1.5;
      ctx.beginPath();
      ctx.moveTo(Math.random() * canvas.width, Math.random() * canvas.height);
      ctx.lineTo(Math.random() * canvas.width, Math.random() * canvas.height);
      ctx.stroke();
    }

    ctx.font = "italic bold 22px 'Courier New', Courier, monospace";
    ctx.textBaseline = "middle";
    for (let i = 0; i < code.length; i++) {
      ctx.save();
      const x = 14 + i * 20;
      const y = 19 + (Math.random() * 6 - 3);
      const angle = (Math.random() * 24 - 12) * (Math.PI / 180);
      ctx.translate(x, y);
      ctx.rotate(angle);
      ctx.fillStyle = `hsl(${Math.floor(Math.random() * 360)}, 70%, 40%)`;
      ctx.fillText(code[i], 0, 0);
      ctx.restore();
    }
  }, []);

  const refreshCaptcha = useCallback(() => {
    const newCode = generateCaptchaCode();
    setCaptchaCode(newCode);
    setCaptchaInput("");
    setErrors((p) => ({ ...p, captcha: undefined }));
  }, []);

  useEffect(() => {
    if (!RECAPTCHA_SITE_KEY) {
      if (!captchaCode) {
        const code = generateCaptchaCode();
        setCaptchaCode(code);
        if (canvasRef.current) drawCaptcha(canvasRef.current, code);
      } else if (canvasRef.current) {
        drawCaptcha(canvasRef.current, captchaCode);
      }
    }
  }, [captchaCode, drawCaptcha]);

  useEffect(() => {
    if (!RECAPTCHA_SITE_KEY) return;
    let alive = true;
    const scriptId = "google-recaptcha-script";

    const initRecaptcha = () => {
      if (!alive || !recaptchaContainerRef.current || !window.grecaptcha?.render) return;
      try {
        if (recaptchaWidgetRef.current !== null) {
          window.grecaptcha.reset(recaptchaWidgetRef.current);
          return;
        }
        recaptchaWidgetRef.current = window.grecaptcha.render(recaptchaContainerRef.current, {
          sitekey: RECAPTCHA_SITE_KEY,
          callback: (token: string) => {
            setRecaptchaToken(token);
            setErrors((p) => ({ ...p, captcha: undefined }));
          },
          "expired-callback": () => setRecaptchaToken(""),
        });
      } catch (e) {
        console.error("reCAPTCHA render error:", e);
      }
    };

    if (window.grecaptcha?.render) {
      initRecaptcha();
    } else {
      if (!document.getElementById(scriptId)) {
        const script = document.createElement("script");
        script.id = scriptId;
        script.src = "https://www.google.com/recaptcha/api.js?hl=vi&render=explicit";
        script.async = true;
        script.defer = true;
        script.onload = () => {
          if (window.grecaptcha) {
            window.grecaptcha.ready ? window.grecaptcha.ready(initRecaptcha) : initRecaptcha();
          }
        };
        document.body.appendChild(script);
      } else {
        const timer = setInterval(() => {
          if (window.grecaptcha?.render) {
            clearInterval(timer);
            initRecaptcha();
          }
        }, 300);
        return () => clearInterval(timer);
      }
    }

    return () => { alive = false; };
  }, []);

  const error = ["email", "name", "phone", "description", "department", "files", "captcha", "form"]
    .map((key) => errors[key as keyof PublicFormErrors])
    .filter(Boolean)
    .join("; ");
  const errorLinkClass = "underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700";
  const hasFieldErrors = !!(errors.email || errors.name || errors.phone || errors.description || errors.department || errors.files || errors.captcha);
  const isBusy = loading || uploading || submittingRef.current;

  function set(field: string, value: string) { requestIdempotencyKeyRef.current = null; setForm((p) => ({ ...p, [field]: value })); setErrors({}); }
  function focusField(id: string) {
    const el = document.getElementById(id);
    el?.focus();
    el?.scrollIntoView({ block: "center", behavior: "smooth" });
  }

  useEffect(() => { filesRef.current = files; }, [files]);
  useEffect(() => { if (error) errorRef.current?.focus(); }, [error]);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      submitAbortRef.current?.abort();
      filesRef.current.forEach((f) => URL.revokeObjectURL(f.preview));
    };
  }, []);

  function parseUploadResult(value: unknown): UploadResult {
    if (!value || typeof value !== "object" || !Array.isArray((value as { files?: unknown }).files)) {
      throw new Error("Upload file trả về dữ liệu không hợp lệ");
    }
    const uploadToken = (value as { uploadToken?: unknown }).uploadToken;
    if (typeof uploadToken !== "string") throw new Error("Upload file trả về dữ liệu không hợp lệ");
    const files = (value as { files: unknown[] }).files.map((f) => {
      if (!f || typeof f !== "object") throw new Error("Upload file trả về dữ liệu không hợp lệ");
      const item = f as Partial<UploadedAttachment>;
      const url = typeof item.url === "string" ? safeAttachmentUrl(item.url) : null;
      if (
        !url ||
        (item.type !== "image" && item.type !== "video") ||
        typeof item.filename !== "string" ||
        typeof item.clientId !== "string" ||
        (item.mimeType !== undefined && typeof item.mimeType !== "string") ||
        typeof item.sizeBytes !== "number" ||
        !Number.isInteger(item.sizeBytes) ||
        item.sizeBytes < 0 ||
        item.sizeBytes > MAX_FILE_SIZE_BYTES
      ) {
        throw new Error("Upload file trả về dữ liệu không hợp lệ");
      }
      const mimeType = item.mimeType || (item.type === "image" ? "image/*" : "video/*");
      return { ...item, url, mimeType } as UploadedAttachment;
    });
    return { files, uploadToken };
  }

  function parseSubmitResult(value: unknown, fallbackTitle: string): SubmitResult {
    if (!value || typeof value !== "object") throw new Error("Phản hồi tạo yêu cầu không hợp lệ");
    const result = value as Partial<SubmitResult>;
    if (typeof result.id !== "string") throw new Error("Phản hồi tạo yêu cầu không hợp lệ");
    const lookupPhrase = typeof result.lookupPhrase === "string" ? result.lookupPhrase : undefined;
    return { id: result.id, title: typeof result.title === "string" ? result.title : fallbackTitle, lookupPhrase };
  }

  // function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
  //   if (submittingRef.current || loading || uploading) return;
  //   const selected = Array.from(e.target.files || []);
  //   const remaining = MAX_FILES - files.length;
  //   if (remaining <= 0) {
  //     if (fileRef.current) fileRef.current.value = "";
  //     setErrors({ files: `Tối đa ${MAX_FILES} file` });
  //     return;
  //   }

  //   const toAdd: FileItem[] = [];
  //   const errors: string[] = [];
  //   const seen = new Set(files.map((f) => fileFingerprint(f.file)));
  //   let capacityWarned = false;
  //   for (const f of selected) {
  //     if (toAdd.length >= remaining) {
  //       if (!capacityWarned) errors.push(`Chỉ có thể thêm ${remaining} file nữa`);
  //       capacityWarned = true;
  //       break;
  //     }
  //     const fingerprint = fileFingerprint(f);
  //     if (seen.has(fingerprint)) { errors.push(`File "${f.name}" đã được chọn`); continue; }
  //     if (f.size > MAX_FILE_SIZE_BYTES) { errors.push(`File "${f.name}" vượt quá ${MAX_SIZE_MB} MB`); continue; }
  //     const ext = f.name.includes(".") ? f.name.split(".").pop()?.toLowerCase() : "";
  //     const isVideo = f.type.startsWith("video/") || (!f.type && !!ext && VIDEO_FILE_EXTS.has(ext));
  //     const isImage = f.type.startsWith("image/") || (!f.type && !!ext && IMAGE_FILE_EXTS.has(ext));
  //     if (!isImage && !isVideo) { errors.push(`File "${f.name}" không được hỗ trợ`); continue; }
  //     if (ext && !ALLOWED_FILE_EXTS.has(ext)) { errors.push(`File "${f.name}" không đúng định dạng hỗ trợ`); continue; }
  //     toAdd.push({ file: f, preview: URL.createObjectURL(f), type: isVideo ? "video" : "image", id: safeRandomId() });
  //     seen.add(fingerprint);
  //   }
  //   if (toAdd.length) {
  //     requestIdempotencyKeyRef.current = null;
  //     uploadCacheRef.current = null;
  //   }
  //   setFiles((prev) => [...prev, ...toAdd]);
  //   if (fileRef.current) fileRef.current.value = "";
  //   setErrors(errors.length ? { files: errors.join("; ") } : {});
  // }

  // function removeFile(idx: number) {
  //   if (submittingRef.current || loading || uploading) return;
  //   setFiles((prev) => {
  //     const item = prev[idx];
  //     if (!item) return prev;
  //     requestIdempotencyKeyRef.current = null;
  //     uploadCacheRef.current = null;
  //     URL.revokeObjectURL(item.preview);
  //     return prev.filter((_, i) => i !== idx);
  //   });
  // }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submittingRef.current || loading || uploading) return;
    submittingRef.current = true;
    const controller = new AbortController();
    submitAbortRef.current = controller;
    setLoading(true); setErrors({});
    let submittingFiles: FileItem[] = [];
    try {
      const description = form.description.trim();
      const email = form.email.trim().toLowerCase();
      const name = form.name.trim();
      const phone = form.phone.trim();
      const nextErrors: PublicFormErrors = {};
      if (!email) nextErrors.email = "Email là bắt buộc";
      else if (!EMAIL_RE.test(email)) nextErrors.email = "Email không hợp lệ";
      else if (!isAllowedEmail(email)) nextErrors.email = `Chỉ chấp nhận email ${allowedDomainLabel}`;
      if (name.length > MAX_NAME_LENGTH) nextErrors.name = `Họ tên không vượt quá ${MAX_NAME_LENGTH} ký tự`;
      if (phone && (phone.length > MAX_PHONE_LENGTH || !PHONE_RE.test(phone))) nextErrors.phone = "Số điện thoại không hợp lệ";
      if (!description) nextErrors.description = "Mô tả vấn đề là bắt buộc";
      else if (description.length > MAX_DESCRIPTION_LENGTH) nextErrors.description = `Mô tả không vượt quá ${MAX_DESCRIPTION_LENGTH} ký tự`;
      if (!selectedDept) nextErrors.department = "Vui lòng chọn phòng ban nhận yêu cầu";
      if (RECAPTCHA_SITE_KEY) {
        if (!recaptchaToken) nextErrors.captcha = "Vui lòng hoàn tất xác thực CAPTCHA";
      } else {
        if (!captchaInput.trim()) {
          nextErrors.captcha = "Vui lòng nhập mã xác thực";
        } else if (captchaInput.trim().toUpperCase() !== captchaCode.toUpperCase()) {
          nextErrors.captcha = "Mã xác thực không chính xác";
          refreshCaptcha();
        }
      }
      if (Object.keys(nextErrors).length) { setErrors(nextErrors); return; }

      let attachments: UploadedAttachment[] = [];
      let uploadToken: string | undefined;
      submittingFiles = files.slice();
      if (submittingFiles.length > 0) {
        const fingerprint = await uploadFingerprint(submittingFiles);
        const cached = uploadCacheRef.current;
        if (cached?.fingerprint === fingerprint) {
          attachments = cached.attachments;
          uploadToken = cached.uploadToken;
        } else {
          setUploading(true);
          const fd = new FormData();
          submittingFiles.forEach((f) => {
            fd.append("files", f.file);
            fd.append("fileIds", f.id);
          });
          const upRes = await fetch("/api/upload", {
            method: "POST",
            body: fd,
            signal: controller.signal,
            headers: {
              "Idempotency-Key": safeRandomId(),
              "Idempotency-Fingerprint": fingerprint,
              "X-Upload-Scope": getUploadScope(),
            },
          });
          if (!mountedRef.current) return;
          setUploading(false);
          const uploadBody = await readResponseBody(upRes);
          if (!upRes.ok) throw new Error(responseErrorMessage(uploadBody, upRes.status, "Upload file thất bại"));
          const uploadResult = parseUploadResult(uploadBody);
          if (uploadResult.files.length !== submittingFiles.length || uploadMetadataSignature(uploadResult.files) !== selectedMetadataSignature(submittingFiles)) {
            throw new Error("Upload file trả về dữ liệu không khớp với tệp đã chọn");
          }
          attachments = uploadResult.files;
          uploadToken = uploadResult.uploadToken;
          uploadCacheRef.current = { fingerprint, attachments, uploadToken };
        }
      }

      const requestBody = {
        email, name: name || undefined,
        phone: phone || undefined,
        description,
        category: selectedCategory || undefined,
        priority: form.priority,
        website: honeypotRef.current?.value ?? "",
        attachments: attachments.length ? attachments.map(({ url, type, filename, mimeType, sizeBytes }) => ({ url, type, filename, mimeType, sizeBytes })) : undefined,
        uploadToken,
        recaptchaToken: recaptchaToken || undefined,
      };
      const requestKey = requestIdempotencyKeyRef.current ?? safeRandomId();
      requestIdempotencyKeyRef.current = requestKey;
      const res = await fetch("/api/public/requests", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Idempotency-Key": requestKey },
        signal: controller.signal,
        body: JSON.stringify(requestBody),
      });
      if (!mountedRef.current) return;
      const body = await readResponseBody(res);
      if (!res.ok) throw new Error(responseErrorMessage(body, res.status, "Lỗi khi gửi yêu cầu"));
      const result = parseSubmitResult(body, description);
      submittingFiles.forEach((f) => URL.revokeObjectURL(f.preview));
      uploadCacheRef.current = null;
      requestIdempotencyKeyRef.current = null;
      setForm(initialForm); setFiles([]); setSelectedCategory(""); setSelectedDept("");
      setCaptchaInput("");
      if (!RECAPTCHA_SITE_KEY) {
        refreshCaptcha();
      } else if (recaptchaWidgetRef.current !== null && window.grecaptcha?.reset) {
        window.grecaptcha.reset(recaptchaWidgetRef.current);
        setRecaptchaToken("");
      }
      const submitterEmail = email;
      const submitterName = name;
      onSuccess?.({ ...result, submitterEmail, submitterName });
    } catch (err) {
      if (!mountedRef.current) return;
      setErrors({ form: err instanceof Error ? err.message : "Lỗi không xác định" });
    } finally {
      if (submitAbortRef.current === controller) submitAbortRef.current = null;
      submittingRef.current = false;
      if (mountedRef.current) { setLoading(false); setUploading(false); }
    }
  }

  return (
    <form onSubmit={handleSubmit} aria-busy={isBusy} aria-describedby={error ? "public-form-error" : undefined} className="flex flex-col gap-5">
      {/* Email + Name */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label htmlFor="public-request-email" className={labelClass}>Email <span className="text-red-400 font-normal">*</span></label>
          <input id="public-request-email" type="email" autoComplete="email" value={form.email} onChange={(e) => set("email", e.target.value)}
            aria-invalid={!!errors.email}
            aria-describedby={errors.email ? "public-email-error" : undefined}
            placeholder="your.name@coteccons.vn / @unicons.vn / @vsol.vn / @anpr.com.vn" required aria-required="true" className={inputClass} />
          {errors.email && <p id="public-email-error" className="mt-1 text-sm text-red-700">{errors.email}</p>}
        </div>
        <div>
          <label htmlFor="public-request-name" className={labelClass}>Họ tên <span className="text-muted font-normal">(tuỳ chọn)</span></label>
          <input id="public-request-name" type="text" autoComplete="name" value={form.name} onChange={(e) => set("name", e.target.value)}
            aria-invalid={!!errors.name}
            aria-describedby={errors.name ? "public-name-error" : undefined}
            placeholder="Nguyễn Văn A" className={inputClass} />
          {errors.name && <p id="public-name-error" className="mt-1 text-sm text-red-700">{errors.name}</p>}
        </div>
      </div>

      {/* Description */}
      <div>
        <label htmlFor="public-request-description" className={labelClass}>Mô tả vấn đề <span className="text-red-400 font-normal">*</span></label>
        <textarea id="public-request-description" value={form.description} onChange={(e) => set("description", e.target.value)}
          aria-invalid={!!errors.description}
          aria-describedby={errors.description ? "public-description-error" : undefined}
          placeholder="Mô tả chi tiết vấn đề, thiết bị, vị trí làm việc..."
          required aria-required="true" rows={4} className={`${inputClass} resize-none`} />
        {errors.description && <p id="public-description-error" className="mt-1 text-sm text-red-700">{errors.description}</p>}
      </div>

      {/* Phone */}
      <div>
        <label htmlFor="public-request-phone" className={labelClass}>Số điện thoại <span className="text-muted font-normal">(tuỳ chọn)</span></label>
        <input id="public-request-phone" type="tel" autoComplete="tel" value={form.phone} onChange={(e) => set("phone", e.target.value)}
          aria-invalid={!!errors.phone}
          aria-describedby={errors.phone ? "public-phone-error" : undefined}
          placeholder="0909 000 000" className={inputClass} />
        {errors.phone && <p id="public-phone-error" className="mt-1 text-sm text-red-700">{errors.phone}</p>}
      </div>

      {/* Priority */}
      <div>
        <label className={labelClass}>Mức độ ảnh hưởng</label>
        <div className="flex gap-2 flex-wrap">
          {(Object.entries(PRIORITY_LABELS) as [string, string][]).map(([v, l]) => (
            <button
              key={v}
              type="button"
              onClick={() => set("priority", v)}
              className={`px-4 py-1.5 rounded-full text-sm border transition-colors ${form.priority === v
                ? "bg-teal-600 border-teal-600 text-white font-medium"
                : "border-gray-300 text-gray-600 hover:border-teal-400 hover:text-teal-600 bg-white"
                }`}
            >
              {l}
            </button>
          ))}
        </div>
      </div>

      {/* Category */}
      {/* <div>
        <label className={labelClass}>Danh mục <span className="text-muted font-normal">(tuỳ chọn)</span></label>
        <select
          value={selectedCategory}
          onChange={(e) => setSelectedCategory(e.target.value)}
          className={inputClass}
        >
          <option value="">-- Chọn danh mục --</option>
          {(Object.entries(CATEGORY_LABELS) as [string, string][]).map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
      </div> */}

      {/* Department — UI required, server resolves via PUBLIC_INTAKE_DEPARTMENT_SLUG */}
      <div>
        <label htmlFor="request-department" className={labelClass}>
          Phòng ban nhận yêu cầu <span className="text-red-400 font-normal">*</span>
        </label>
        <select
          id="request-department"
          value={selectedDept}
          onChange={(e) => { setSelectedDept(e.target.value); setErrors((p) => ({ ...p, department: undefined })); }}
          required
          aria-required="true"
          aria-invalid={!!errors.department}
          aria-describedby={errors.department ? "public-department-error" : undefined}
          className={inputClass}
        >
          <option value="">-- Chọn phòng ban nhận yêu cầu --</option>
          <option value="phong-cntt">Phòng CNTT</option>
        </select>
        {errors.department && <p id="public-department-error" aria-live="polite" className="mt-1 text-sm text-red-700">{errors.department}</p>}
      </div>

      {/* CAPTCHA Protection */}
      <div>
        <label htmlFor="public-request-captcha" className={labelClass}>
          Xác thực bảo vệ (CAPTCHA) <span className="text-red-400 font-normal">*</span>
        </label>
        {RECAPTCHA_SITE_KEY ? (
          <div className="mt-1 min-h-[78px]">
            <div ref={recaptchaContainerRef} id="public-recaptcha-widget" />
          </div>
        ) : (
          <div className="flex flex-col sm:flex-row items-start sm:items-center gap-3 mt-1">
            <div className="flex items-center gap-2">
              <canvas
                ref={canvasRef}
                data-captcha={captchaCode}
                width={120}
                height={38}
                className="border border-border rounded-lg bg-surface select-none cursor-pointer shadow-sm"
                onClick={refreshCaptcha}
                title="Nhấp để đổi mã xác thực khác"
                aria-label="Hình ảnh chứa mã xác thực"
              />
              <button
                type="button"
                onClick={refreshCaptcha}
                className="p-2 text-muted hover:text-main rounded-lg hover:bg-muted/30 transition-colors"
                title="Đổi mã khác"
                aria-label="Đổi mã xác thực"
              >
                <RotateCw size={16} />
              </button>
            </div>
            <input
              id="public-request-captcha"
              type="text"
              value={captchaInput}
              onChange={(e) => {
                setCaptchaInput(e.target.value);
                setErrors((p) => ({ ...p, captcha: undefined }));
              }}
              placeholder="Nhập mã xác thực"
              required
              aria-required="true"
              aria-invalid={!!errors.captcha}
              aria-describedby={errors.captcha ? "public-captcha-error" : undefined}
              maxLength={6}
              className={`${inputClass} max-w-[200px] uppercase text-sm font-mono tracking-wider`}
            />
          </div>
        )}
        {errors.captcha && (
          <p id="public-captcha-error" aria-live="polite" className="mt-1 text-sm text-red-700">
            {errors.captcha}
          </p>
        )}
      </div>

      {/* Attachments */}
      {/* <div>
        <label htmlFor="public-request-attachments" className={labelClass}>
          <span className="flex items-center gap-1.5">
            <Paperclip size={11} />
            Đính kèm ảnh / video
            <span className="text-muted font-normal">(tối đa {MAX_FILES} file, {MAX_SIZE_MB} MB mỗi file)</span>
          </span>
        </label>

        {files.length > 0 && (
          <div className="mb-2">
            <div className="flex flex-wrap gap-2">
              {files.map((f, i) => (
                <div key={f.id} className="relative">
                  {f.type === "image" ? (
                    <img src={f.preview} alt={`Ảnh đính kèm: ${f.file.name}`}
                      className="h-20 w-20 object-cover rounded-lg border border-border" />
                  ) : (
                    <div className="h-20 w-20 rounded-lg border border-border bg-app flex flex-col items-center justify-center gap-1 px-1">
                      <Film size={20} aria-hidden="true" className="text-muted" />
                      <span className="text-sm font-semibold text-slate-950 px-1 text-center w-full">Video</span>
                      <span className="sr-only">Video đính kèm: {f.file.name}</span>
                    </div>
                  )}
                  <button type="button" onClick={() => removeFile(i)} disabled={isBusy}
                    aria-label={`Xóa tệp ${f.file.name}`}
                    title={`Xóa tệp ${f.file.name}`}
                    className="absolute -top-2 -right-2 w-6 h-6 rounded-full border-2 border-white bg-slate-950 text-white shadow-md flex items-center justify-center focus:ring-2 focus:ring-red-500 focus:ring-offset-2 focus:ring-offset-white focus-visible:ring-2 focus-visible:ring-red-500 focus-visible:ring-offset-2 focus-visible:ring-offset-white transition-colors hover:bg-black focus-visible:bg-black">
                    <X size={14} strokeWidth={3} aria-hidden="true" />
                  </button>
                </div>
              ))}
            </div>
            <ul aria-label="Tệp đã chọn" className="mt-2 space-y-1 text-sm text-main">
              {files.map((f) => (
                <li key={`${f.id}-name`} className="break-all">{f.type === "video" ? "Video" : "Ảnh"}: {f.file.name}</li>
              ))}
            </ul>
          </div>
        )}

        <div>
          <p id="public-request-attachments-note" className="mb-1 text-wrap text-sm text-main">Mở tập tin trong máy hoặc kéo thả để chọn tệp. Nếu gửi video, hãy mô tả nội dung quan trọng trong phần mô tả.</p>
          <input
            id="public-request-attachments"
            ref={fileRef}
            type="file"
            accept=".jpg,.jpeg,.png,.gif,.webp,.mp4,.webm,.mov,image/jpeg,image/png,image/gif,image/webp,video/mp4,video/webm,video/quicktime"
            multiple
            disabled={files.length >= MAX_FILES || isBusy}
            aria-invalid={!!errors.files}
            aria-describedby={[
              "public-request-attachments-help",
              files.length >= MAX_FILES ? "public-request-attachments-limit" : "",
              errors.files ? "public-files-error" : "",
              errors.form ? "public-form-error" : "",
            ].filter(Boolean).join(" ")}
            className={`${inputClass} file:mr-3 file:rounded-md file:border-0 file:bg-app file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-main hover:file:bg-slate-200`}
            onChange={handleFileChange}
          />
          <p id="public-request-attachments-help" className="mb-1 text-wrap text-[11px] text-main">Tối đa {MAX_FILES} file ảnh hoặc video, {MAX_SIZE_MB} MB mỗi file. Hỗ trợ JPG, PNG, GIF, WebP, MP4, WebM, MOV.</p>
          {files.length >= MAX_FILES && <p id="public-request-attachments-limit" className="mt-1 text-sm text-muted">Đã đạt tối đa {MAX_FILES} tệp đính kèm.</p>}
          {errors.files && <p id="public-files-error" aria-live="polite" className="mt-1 text-sm text-red-700">{errors.files}</p>}
        </div>
      </div>

      {uploading && <p role="status" aria-live="polite" aria-atomic="true" className="sr-only">Đang upload tệp đính kèm...</p>}
      {loading && !uploading && <p role="status" aria-live="polite" aria-atomic="true" className="sr-only">Đang gửi yêu cầu...</p>} */}

      {error && (
        <>
          <div id="public-form-error" ref={errorRef} tabIndex={-1} role="alert" aria-atomic="true" className="text-sm text-red-700 bg-red-50 border border-red-100 rounded-lg px-3.5 py-2.5 focus:outline-none focus:ring-2 focus:ring-red-600 focus:ring-offset-2">
            <p className="font-semibold">{hasFieldErrors ? "Vui lòng kiểm tra lại thông tin." : "Không thể gửi yêu cầu."}</p>
            {errors.form && <p className="mt-1">{errors.form}</p>}
            {hasFieldErrors && (
              <ul aria-label="Danh sách lỗi cần sửa" className="mt-2 list-disc pl-5">
                {errors.email && <li><button type="button" onClick={() => focusField("public-request-email")} className={errorLinkClass}>{errors.email}</button></li>}
                {errors.name && <li><button type="button" onClick={() => focusField("public-request-name")} className={errorLinkClass}>{errors.name}</button></li>}
                {errors.phone && <li><button type="button" onClick={() => focusField("public-request-phone")} className={errorLinkClass}>{errors.phone}</button></li>}
                {errors.description && <li><button type="button" onClick={() => focusField("public-request-description")} className={errorLinkClass}>{errors.description}</button></li>}
                {errors.department && <li><button type="button" onClick={() => focusField("request-department")} className={errorLinkClass}>{errors.department}</button></li>}
                {errors.files && <li><button type="button" onClick={() => focusField("public-request-attachments")} className={errorLinkClass}>{errors.files}</button></li>}
              </ul>
            )}
          </div>
        </>
      )}

      <div>
        <input
          ref={honeypotRef}
          type="text"
          name="website"
          tabIndex={-1}
          aria-hidden="true"
          autoComplete="off"
          className="absolute left-[-9999px] h-px w-px opacity-0"
        />
        <button type="submit" disabled={isBusy}
          aria-label={uploading ? "Đang upload tệp đính kèm" : loading ? "Đang gửi yêu cầu" : "Gửi yêu cầu"}
          className="inline-flex items-center gap-2 px-6 py-2.5 rounded-lg bg-teal-700 text-sm font-semibold text-white shadow-sm transition-all duration-200 hover:-translate-y-px hover:bg-teal-800 focus:-translate-y-px focus:outline-none focus:ring-2 focus:ring-teal-700 focus:ring-offset-2 focus-visible:-translate-y-px focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 focus-visible:ring-offset-2 disabled:opacity-60 active:scale-[0.98]">
          {loading || uploading
            ? <><svg aria-hidden="true" focusable="false" className="animate-spin w-4 h-4" fill="none" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" /><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" /></svg>{uploading ? "Đang upload..." : "Đang gửi..."}</>
            : <><Send size={15} aria-hidden="true" focusable="false" />Gửi yêu cầu</>}
        </button>
      </div>
    </form>
  );
}
