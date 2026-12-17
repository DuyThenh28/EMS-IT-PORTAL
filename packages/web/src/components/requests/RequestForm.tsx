"use client";
import { useEffect, useRef, useState } from "react";
import useSWR from "swr";
import { Button } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";
import { refreshRequests } from "@/hooks/useRequests";
import { CATEGORY_LABELS, PRIORITY_LABELS } from "@/types";
import { Film, Paperclip, Send, X } from "lucide-react";
import type { Department } from "@/types";
import { readResponseBody, responseErrorMessage } from "@/lib/fetcher";
import { safeAttachmentUrl } from "@/lib/attachment-url";
import { useSession } from "next-auth/react";

interface RequestFormProps {
  onSuccess?: () => void;
}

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

interface UploadResult {
  files: UploadedAttachment[];
  uploadToken: string;
}

type RequestFormErrors = Partial<Record<"description" | "department" | "files" | "form", string>>;
type UploadCache = { fingerprint: string; attachments: UploadedAttachment[]; uploadToken: string };
type CurrentDepartment = Pick<Department, "id" | "slug" | "displayName"> & {
  employeeDepartment?: {
    department: string | null;
    orgStructureId: string | null;
  } | null;
};

const MAX_FILES = 5;
const MAX_SIZE_MB = 20;
const MAX_FILE_SIZE_BYTES = MAX_SIZE_MB * 1024 * 1024;
const MAX_DESCRIPTION_LENGTH = 2000;
const ALLOWED_FILE_EXTS = new Set(["jpg", "jpeg", "png", "gif", "webp", "mp4", "webm", "mov"]);
const IMAGE_FILE_EXTS = new Set(["jpg", "jpeg", "png", "gif", "webp"]);
const VIDEO_FILE_EXTS = new Set(["mp4", "webm", "mov"]);
const initialForm = { description: "", priority: "MEDIUM" };
const UPLOAD_SCOPE_KEY = "ctd_upload_scope";
let memoryUploadScope: string | null = null;
const inputClass =
  "w-full px-3.5 py-2.5 text-sm border border-border rounded-lg bg-surface text-main transition-all duration-200 outline-none focus:border-turquoise focus:ring-2 focus:ring-turquoise/15 placeholder:text-muted hover:border-border";

const labelClass = "block text-[11px] font-semibold text-muted mb-1.5";
const fileFingerprint = (file: File) => `${file.name}:${file.size}:${file.lastModified}`;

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

const fetcher = async (url: string) => {
  const res = await fetch(url);
  const body = await readResponseBody(res);
  if (!res.ok) throw new Error(responseErrorMessage(body, res.status, "Không tải được phòng ban"));
  if (body === null) return null;
  if (
    !body ||
    typeof body !== "object" ||
    typeof (body as Partial<Department>).id !== "string" ||
    typeof (body as Partial<Department>).slug !== "string" ||
    typeof (body as Partial<Department>).displayName !== "string"
  ) {
    throw new Error("Dữ liệu phòng ban không hợp lệ");
  }
  return body as CurrentDepartment;
};

const listFetcher = async (url: string) => {
  const res = await fetch(url);
  if (!res.ok) {
    const body = await readResponseBody(res);
    throw new Error(responseErrorMessage(body, res.status, "Không tải được danh sách phòng ban"));
  }
  return res.json() as Promise<{ data: Array<{ id: string; displayName: string; slug: string; groupId: string | null; groupName: string | null }> }>;
};

type DeptItem = { id: string; displayName: string; slug: string; groupId: string | null; groupName: string | null };




export function RequestForm({ onSuccess }: RequestFormProps) {
  const { toast } = useToast();
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [errors, setErrors] = useState<RequestFormErrors>({});
  const [files, setFiles] = useState<FileItem[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);
  const filesRef = useRef<FileItem[]>([]);
  const submittingRef = useRef(false);
  const requestIdempotencyKeyRef = useRef<string | null>(null);
  const uploadCacheRef = useRef<UploadCache | null>(null);
  const mountedRef = useRef(true);
  const submitAbortRef = useRef<AbortController | null>(null);
  const errorRef = useRef<HTMLDivElement>(null);
  const [form, setForm] = useState(initialForm);

  const { data: session } = useSession();
  const isAdmin = session?.user?.role === "ADMIN" || session?.user?.role === "DEPT_ADMIN" || session?.user?.role === "IT";

  const [selectedUsers, setSelectedUsers] = useState<Array<{ id: string; name: string | null; email: string }>>([]);
  const [userQuery, setUserQuery] = useState("");
  const [userSearchResults, setUserSearchResults] = useState<Array<{ id: string; name: string | null; email: string }>>([]);
  const [userSearchLoading, setUserSearchLoading] = useState(false);
  const [userPickerOpen, setUserPickerOpen] = useState(false);
  const userPickerRef = useRef<HTMLDivElement>(null);

  // Search logic
  useEffect(() => {
    if (!userPickerOpen) return;
    setUserSearchLoading(true);
    const delayDebounceFn = setTimeout(async () => {
      try {
        const url = `/api/users/search?roles=AGENT,IT,ADMIN,DEPT_ADMIN&q=${encodeURIComponent(userQuery.trim())}`;
        const res = await fetch(url);
        if (res.ok) {
          const data = await res.json();
          setUserSearchResults(data);
        }
      } catch (err) {
        console.error("Lỗi khi tìm kiếm người dùng:", err);
      } finally {
        setUserSearchLoading(false);
      }
    }, 200);

    return () => clearTimeout(delayDebounceFn);
  }, [userQuery, userPickerOpen]);

  // Click outside listener
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (userPickerRef.current && !userPickerRef.current.contains(event.target as Node)) {
        setUserPickerOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  function handleSelectUser(u: { id: string; name: string | null; email: string }) {
    if (selectedUsers.some((existing) => existing.id === u.id)) {
      setSelectedUsers((prev) => prev.filter((existing) => existing.id !== u.id));
    } else {
      setSelectedUsers((prev) => [...prev, u]);
    }
    setUserQuery("");
  }

  function handleRemoveUser(id: string) {
    setSelectedUsers((prev) => prev.filter((u) => u.id !== id));
  }

  const {
    data: currentDepartment,
    error: departmentError,
    isLoading: isDepartmentLoading,
  } = useSWR<CurrentDepartment | null>("/api/departments/me", fetcher);

  const { data: departmentsData, error: departmentsError, isLoading: isDepartmentsLoading } = useSWR<{ data: DeptItem[] }>("/api/departments/list", listFetcher, {
    revalidateOnFocus: false,
    dedupingInterval: 300_000,
  });
  const allDepartments = departmentsData?.data ?? [];
  const [selectedDepartmentId, setSelectedDepartmentId] = useState<string>("");
  const [selectedCategory, setSelectedCategory] = useState<string>("");

  const itDept = allDepartments.find(
    (dept) =>
      dept.displayName.toLowerCase() === "phòng cntt"
  );

  useEffect(() => {
    if (itDept) {
      setSelectedDepartmentId(itDept.id);
    }
  }, [itDept]);

  const displayedDepartments = itDept ? [itDept] : allDepartments;



  const set = (k: string, v: string) => { requestIdempotencyKeyRef.current = null; setForm((p) => ({ ...p, [k]: v })); setErrors({}); };
  const error = ["description", "files", "form"]
    .map((key) => errors[key as keyof RequestFormErrors])
    .filter(Boolean)
    .join("; ");
  const statusText = isDepartmentLoading ? "Đang xác định phòng ban..." : uploading ? "Đang upload tệp đính kèm..." : loading ? "Đang gửi yêu cầu..." : "";
  const errorLinkClass = "underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700";
  const hasFieldErrors = !!(errors.description || errors.files);
  const departmentBlockMessage = departmentError
    ? "Không thể xác định phòng ban. Vui lòng thử lại sau."
    : !isDepartmentLoading && currentDepartment === null && !selectedDepartmentId
      ? "Tài khoản của bạn và quản lý cấp 1 chưa được gán phòng ban. Vui lòng liên hệ quản trị viên."
      : "";
  const isDepartmentBlocked = isDepartmentLoading || (!selectedDepartmentId && !!departmentBlockMessage);
  const isBusy = loading || uploading || submittingRef.current;

  useEffect(() => { filesRef.current = files; }, [files]);
  useEffect(() => {
    if (!error) return;
    errorRef.current?.focus();
  }, [error]);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      submitAbortRef.current?.abort();
      filesRef.current.forEach((f) => URL.revokeObjectURL(f.preview));
    };
  }, []);

  function focusField(id: string) {
    const el = document.getElementById(id);
    el?.focus();
    el?.scrollIntoView({ block: "center" });
  }

  function parseUploadResult(value: unknown): UploadResult {
    if (!value || typeof value !== "object" || !Array.isArray((value as { files?: unknown }).files)) {
      throw new Error("Upload file trả về dữ liệu không hợp lệ");
    }
    const uploadToken = (value as { uploadToken?: unknown }).uploadToken;
    if (typeof uploadToken !== "string") throw new Error("Upload file trả về dữ liệu không hợp lệ");
    const uploadedFiles = (value as { files: unknown[] }).files.map((f) => {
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
    return { files: uploadedFiles, uploadToken };
  }

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    if (submittingRef.current || loading || uploading) return;
    const selected = Array.from(e.target.files || []);
    const currentFiles = filesRef.current;
    const remaining = MAX_FILES - currentFiles.length;
    if (remaining <= 0) {
      if (fileRef.current) fileRef.current.value = "";
      setErrors({ files: `Tối đa ${MAX_FILES} file` });
      return;
    }

    const toAdd: FileItem[] = [];
    const nextErrors: string[] = [];
    const seen = new Set(currentFiles.map((f) => fileFingerprint(f.file)));
    let capacityWarned = false;
    for (const f of selected) {
      if (toAdd.length >= remaining) {
        if (!capacityWarned) nextErrors.push(`Chỉ có thể thêm ${remaining} file nữa`);
        capacityWarned = true;
        break;
      }
      const fingerprint = fileFingerprint(f);
      if (seen.has(fingerprint)) { nextErrors.push(`File "${f.name}" đã được chọn`); continue; }
      if (f.size > MAX_FILE_SIZE_BYTES) { nextErrors.push(`File "${f.name}" vượt quá ${MAX_SIZE_MB} MB`); continue; }
      const ext = f.name.includes(".") ? f.name.split(".").pop()?.toLowerCase() : "";
      const isVideo = f.type.startsWith("video/") || (!f.type && !!ext && VIDEO_FILE_EXTS.has(ext));
      const isImage = f.type.startsWith("image/") || (!f.type && !!ext && IMAGE_FILE_EXTS.has(ext));
      if (!isImage && !isVideo) { nextErrors.push(`File "${f.name}" không được hỗ trợ`); continue; }
      if (ext && !ALLOWED_FILE_EXTS.has(ext)) { nextErrors.push(`File "${f.name}" không đúng định dạng hỗ trợ`); continue; }
      toAdd.push({ file: f, preview: URL.createObjectURL(f), type: isVideo ? "video" : "image", id: safeRandomId() });
      seen.add(fingerprint);
    }
    if (toAdd.length) {
      requestIdempotencyKeyRef.current = null;
      uploadCacheRef.current = null;
    }
    setFiles((prev) => {
      const next = [...prev, ...toAdd];
      filesRef.current = next;
      return next;
    });
    if (fileRef.current) fileRef.current.value = "";
    setErrors(nextErrors.length ? { files: nextErrors.join("; ") } : {});
  }

  function removeFile(idx: number) {
    if (submittingRef.current || loading || uploading) return;
    setFiles((prev) => {
      const item = prev[idx];
      if (!item) return prev;
      requestIdempotencyKeyRef.current = null;
      uploadCacheRef.current = null;
      URL.revokeObjectURL(item.preview);
      const next = prev.filter((_, i) => i !== idx);
      filesRef.current = next;
      return next;
    });
  }

  const userDeptName = isDepartmentLoading
    ? "Đang xác định phòng ban..."
    : currentDepartment?.employeeDepartment?.department?.trim() || currentDepartment?.displayName || "Chưa xác định được phòng ban";

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submittingRef.current || loading || uploading) return;
    submittingRef.current = true;
    if (isDepartmentBlocked) {
      submittingRef.current = false;
      const message = departmentBlockMessage || "Đang xác định phòng ban, vui lòng thử lại sau.";
      setErrors({ form: message });
      toast(message, "error");
      return;
    }
    const nextErrors: RequestFormErrors = {};
    if (!form.description.trim()) nextErrors.description = "Mô tả vấn đề là bắt buộc";
    else if (form.description.trim().length > MAX_DESCRIPTION_LENGTH) nextErrors.description = `Mô tả không vượt quá ${MAX_DESCRIPTION_LENGTH} ký tự`;
    if (!selectedDepartmentId) nextErrors.department = "Vui lòng chọn phòng ban nhận yêu cầu";
    if (Object.keys(nextErrors).length) {
      submittingRef.current = false;
      setErrors(nextErrors);
      toast("Vui lòng điền đầy đủ thông tin.", "error");
      return;
    }

    const description = form.description.trim();
    const controller = new AbortController();
    submitAbortRef.current = controller;
    setLoading(true);
    setErrors({});
    let submittingFiles: FileItem[] = [];
    try {
      let attachments: UploadedAttachment[] = [];
      let uploadToken: string | undefined;
      submittingFiles = filesRef.current.slice();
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

      const body = {
        description,
        priority: form.priority,
        category: selectedCategory || undefined,
        attachments: attachments.length ? attachments.map(({ url, type, filename, mimeType, sizeBytes }) => ({ url, type, filename, mimeType, sizeBytes })) : undefined,
        uploadToken,
        targetDepartmentId: selectedDepartmentId || undefined,
      };

      const requestKey = requestIdempotencyKeyRef.current ?? safeRandomId();
      requestIdempotencyKeyRef.current = requestKey;
      const res = await fetch("/api/requests", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Idempotency-Key": requestKey },
        signal: controller.signal,
        body: JSON.stringify(body),
      });
      if (!mountedRef.current) return;
      const data = await readResponseBody(res) as { id: string } | null;
      if (!res.ok) throw new Error(responseErrorMessage(data, res.status, "Lỗi khi tạo yêu cầu"));
      if (!data?.id) throw new Error("Phản hồi từ máy chủ không hợp lệ");

      if (isAdmin && selectedUsers.length > 0) {
        const primaryUser = selectedUsers[0];
        const assignRes = await fetch(`/api/requests/${data.id}/assign`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({ assigneeId: primaryUser.id }),
        });
        if (!assignRes.ok) {
          const assignBody = await readResponseBody(assignRes).catch(() => null);
          throw new Error(responseErrorMessage(assignBody, assignRes.status, "Phân công người xử lý thất bại"));
        }

        for (const u of selectedUsers) {
          try {
            await fetch(`/api/requests/${data.id}/watchers`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              signal: controller.signal,
              body: JSON.stringify({ userId: u.id }),
            });
          } catch { }
        }
      }

      submittingFiles.forEach((f) => URL.revokeObjectURL(f.preview));
      uploadCacheRef.current = null;
      setErrors({});
      toast("Yêu cầu đã được tạo.", "success");
      requestIdempotencyKeyRef.current = null;
      setForm(initialForm);

      filesRef.current = [];
      setFiles([]);
      setSelectedUsers([]);
      setSelectedCategory("");
      await refreshRequests();
      onSuccess?.();
    } catch (err) {
      if (!mountedRef.current) return;
      const message = err instanceof Error ? err.message : "Lỗi khi tạo yêu cầu.";
      setErrors({ form: message });
      toast(message, "error");
    } finally {
      if (submitAbortRef.current === controller) submitAbortRef.current = null;
      submittingRef.current = false;
      if (mountedRef.current) { setLoading(false); setUploading(false); }
    }
  }

  return (
    <form onSubmit={handleSubmit} aria-busy={isBusy || isDepartmentLoading} aria-describedby={error ? "request-form-error" : undefined} className="flex flex-col gap-4 p-6">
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

      <div>
        <label className={labelClass}>Danh mục</label>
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
      </div>

      <div>
        <label htmlFor="request-department" className={labelClass}>Phòng ban nhận yêu cầu <span className="text-red-500">*</span></label>
        <select
          value={selectedDepartmentId}
          onChange={(e) => setSelectedDepartmentId(e.target.value)}
          className={inputClass}
        >
          <option value="">-- Chọn phòng ban nhận yêu cầu --</option>
          {(() => {
            const groups = new Map<string, { name: string; items: DeptItem[] }>();
            const standalone: DeptItem[] = [];
            for (const dept of displayedDepartments) {
              if (dept.groupId && dept.groupName) {
                if (!groups.has(dept.groupId)) groups.set(dept.groupId, { name: dept.groupName, items: [] });
                groups.get(dept.groupId)!.items.push(dept);
              } else {
                standalone.push(dept);
              }
            }
            return (
              <>
                {Array.from(groups.values()).map((group) => (
                  <optgroup key={group.name} label={group.name}>
                    {group.items.map((dept) => (
                      <option key={dept.id} value={dept.id}>
                        {dept.displayName}
                      </option>
                    ))}
                  </optgroup>
                ))}
                {standalone.map((dept) => (
                  <option key={dept.id} value={dept.id}>
                    {dept.displayName}
                  </option>
                ))}
              </>
            );
          })()}
        </select>
      </div>

      {isAdmin && (
        <div className="relative">
          <label className={labelClass}>Phân công người xử lý (Admin)</label>
          <div ref={userPickerRef} className="relative">
            <div className="flex flex-wrap items-center gap-1.5 p-1.5 border border-border rounded-lg bg-surface min-h-[42px]">
              {selectedUsers.map((u) => (
                <span key={u.id} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium bg-turquoise/15 text-cyan-800 border border-turquoise/30">
                  {u.name || u.email}
                  <button
                    type="button"
                    onClick={() => handleRemoveUser(u.id)}
                    aria-label={`Xóa ${u.name || u.email}`}
                    className="w-3.5 h-3.5 rounded-full flex items-center justify-center hover:bg-turquoise/35 text-cyan-800 transition-colors"
                  >
                    <X size={10} strokeWidth={2.5} />
                  </button>
                </span>
              ))}
              <input
                type="text"
                value={userQuery}
                onChange={(e) => {
                  setUserQuery(e.target.value);
                  setUserPickerOpen(true);
                }}
                onFocus={() => setUserPickerOpen(true)}
                placeholder={selectedUsers.length === 0 ? "Nhập tên hoặc email người xử lý..." : "Thêm người xử lý..."}
                className="flex-1 min-w-[150px] bg-transparent text-sm text-main outline-none px-2 py-1"
              />
            </div>
            {userPickerOpen && (
              <ul className="absolute z-50 left-0 right-0 mt-1 rounded-lg border border-border bg-surface dark:bg-slate-800 shadow-lg max-h-48 overflow-y-auto divide-y divide-border dark:divide-slate-700">
                {userSearchLoading ? (
                  <li className="px-3.5 py-2.5 text-xs text-muted">Đang tìm...</li>
                ) : userSearchResults.length === 0 ? (
                  <li className="px-3.5 py-2.5 text-xs text-muted">Không tìm thấy người dùng</li>
                ) : (
                  userSearchResults.map((u) => {
                    const isSelected = selectedUsers.some((existing) => existing.id === u.id);
                    return (
                      <li key={u.id}>
                        <button
                          type="button"
                          onClick={() => handleSelectUser(u)}
                          className={`w-full text-left px-3.5 py-2 text-xs flex items-center justify-between transition-colors hover:bg-app cursor-pointer ${isSelected ? "bg-turquoise/10 font-medium" : ""}`}
                        >
                          <div className="flex flex-col gap-0.5">
                            <span className="font-semibold text-main">{u.name || "Không có tên"}</span>
                            <span className="text-muted text-[10px]">{u.email}</span>
                          </div>
                          {isSelected && <span className="text-xs text-teal-600 dark:text-teal-400 font-bold">✓</span>}
                        </button>
                      </li>
                    );
                  })
                )}
              </ul>
            )}
          </div>
        </div>
      )}

      <div>
        <label htmlFor="request-description" className={labelClass}>
          Mô tả vấn đề <span className="text-red-400 font-normal">*</span>
        </label>
        <textarea
          id="request-description"
          value={form.description}
          onChange={(e) => set("description", e.target.value)}
          aria-invalid={!!errors.description}
          aria-describedby={errors.description ? "request-description-error" : undefined}
          placeholder="Mô tả chi tiết vấn đề, bước tái hiện, thiết bị liên quan..."
          rows={5}
          className={`${inputClass} resize-none`}
          maxLength={MAX_DESCRIPTION_LENGTH}
          required
          aria-required="true"
        />
        {errors.description && <p id="request-description-error" className="mt-1 text-sm text-red-700">{errors.description}</p>}
      </div>

      <div>
        <label htmlFor="request-attachments" className={labelClass}>
          <span className="flex items-center gap-1.5">
            <Paperclip size={11} aria-hidden="true" />
            Đính kèm ảnh / video
            <span className="text-muted font-normal">(tuỳ chọn)</span>
          </span>
        </label>

        {files.length > 0 && (
          <div className="mb-2">
            <div className="flex flex-wrap gap-2">
              {files.map((f, i) => (
                <div key={f.id} className="relative">
                  {f.type === "image" ? (
                    // eslint-disable-next-line @next/next/no-img-element -- Blob preview URLs are browser-local; next/image adds config without improving this flow.
                    <img src={f.preview} alt="Ảnh đính kèm đã chọn" className="h-20 w-20 object-cover rounded-lg border border-border" />
                  ) : (
                    <div className="h-20 w-20 rounded-lg border border-border bg-app flex flex-col items-center justify-center gap-1 px-1">
                      <Film size={20} aria-hidden="true" className="text-muted" />
                      <span className="text-sm font-semibold text-slate-950 px-1 text-center w-full">Video</span>
                      <span className="sr-only">Video đính kèm: {f.file.name}</span>
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() => removeFile(i)}
                    disabled={isBusy}
                    aria-label={`Xóa tệp ${f.file.name}`}
                    title={`Xóa tệp ${f.file.name}`}
                    className="absolute -top-2 -right-2 w-6 h-6 rounded-full border-2 border-white bg-slate-950 text-white shadow-md flex items-center justify-center focus-visible:ring-2 focus-visible:ring-red-500 focus-visible:ring-offset-2 focus-visible:ring-offset-white transition-colors hover:bg-black focus-visible:bg-black"
                  >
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

        <p id="request-attachments-note" className="mb-1 text-wrap text-[12px] text-main">Mở tập tin trong máy hoặc kéo thả để chọn tệp. Nếu gửi video, hãy mô tả nội dung quan trọng trong phần mô tả.</p>
        <input
          id="request-attachments"
          ref={fileRef}
          type="file"
          accept=".jpg,.jpeg,.png,.gif,.webp,.mp4,.webm,.mov,image/jpeg,image/png,image/gif,image/webp,video/mp4,video/webm,video/quicktime"
          multiple
          disabled={files.length >= MAX_FILES || isBusy}
          aria-invalid={!!errors.files}
          aria-describedby={[
            "request-attachments-help",
            files.length >= MAX_FILES ? "request-attachments-limit" : "",
            errors.files ? "request-form-error" : "",
            errors.files ? "request-files-error" : "",
          ].filter(Boolean).join(" ")}
          className={`${inputClass} file:mr-3 file:rounded-md file:border-0 file:bg-app file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-main hover:file:bg-slate-200`}
          onChange={handleFileChange}
        />
        <p id="request-attachments-help" className="mb-1 text-wrap text-[12px] text-main">Tối đa {MAX_FILES} file ảnh hoặc video, {MAX_SIZE_MB} MB mỗi file. Hỗ trợ JPG, PNG, GIF, WebP, MP4, WebM, MOV.</p>
        {files.length >= MAX_FILES && <p id="request-attachments-limit" className="mt-1 text-sm text-muted">Đã đạt tối đa {MAX_FILES} tệp đính kèm.</p>}
        {errors.files && <p id="request-files-error" className="mt-1 text-sm text-red-700">{errors.files}</p>}
      </div>


      {error && (
        <>
          <div id="request-form-error" ref={errorRef} tabIndex={-1} role="alert" aria-labelledby="request-form-error-title" aria-atomic="true" className="text-sm text-red-700 bg-red-50 border border-red-100 rounded-lg px-3.5 py-2.5 focus:outline-none focus:ring-2 focus:ring-red-600 focus:ring-offset-2">
            <p id="request-form-error-title" className="font-semibold">{hasFieldErrors ? "Vui lòng kiểm tra lại thông tin." : "Không thể gửi yêu cầu."}</p>
            {errors.form && <p className="mt-1">{errors.form}</p>}
            {hasFieldErrors && (
              <ul aria-label="Danh sách lỗi cần sửa" className="mt-2 list-disc pl-5">
                {errors.description && <li><button type="button" onClick={() => focusField("request-description")} className={errorLinkClass}>{errors.description}</button></li>}
                {errors.files && <li><button type="button" onClick={() => focusField("request-attachments")} className={errorLinkClass}>{errors.files}</button></li>}
              </ul>
            )}
          </div>
        </>
      )}

      <p role="status" aria-live="polite" aria-atomic="true" className="sr-only">{statusText}</p>

      <Button
        type="submit"
        loading={isBusy || isDepartmentLoading}
        disabled={isDepartmentBlocked}
        aria-busy={isBusy || isDepartmentLoading}
        aria-label={isDepartmentLoading ? "Đang xác định phòng ban" : uploading ? "Đang upload tệp đính kèm" : loading ? "Đang gửi yêu cầu" : "Gửi yêu cầu"}
        size="md"
        className="mt-1 gap-2 focus-visible:ring-2 focus-visible:ring-teal-700 focus-visible:ring-offset-2"
      >
        <Send size={14} aria-hidden="true" />
        {isDepartmentLoading ? "Đang xác định..." : uploading ? "Đang upload..." : loading ? "Đang gửi..." : "Gửi yêu cầu"}
      </Button>
    </form>
  );
}
