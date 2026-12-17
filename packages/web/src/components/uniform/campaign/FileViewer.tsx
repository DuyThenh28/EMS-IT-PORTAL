"use client";
/**
 * Hộp xem file mẫu áo / bảng size (quyết định 6, 03/11): PDF xem ngay trong hộp, ảnh xem thẳng, có nút Tải về.
 * Không mở tab mới. Dùng cho cả file đã lưu (url) lẫn file vừa chọn chưa lưu (blob).
 */
import { useEffect, useState } from "react";
import { Download, Eye } from "lucide-react";
import { Modal } from "@/components/ui/Modal";
import { cn } from "@/lib/utils";

export interface ViewTarget { name: string; url: string; downloadUrl?: string; mimeType?: string }

const isPdf = (t: ViewTarget) => (t.mimeType ? t.mimeType.includes("pdf") : /\.pdf$/i.test(t.name));

export function FileViewer({ target, onClose }: { target: ViewTarget | null; onClose: () => void }) {
  return (
    <Modal open={!!target} onClose={onClose} title={target?.name ?? ""} maxWidthClass="w-[min(calc(100vw-2rem),64rem)]" centered
      headerContent={target && (
        <a href={target.downloadUrl ?? target.url} download={target.name} className="inline-flex items-center gap-1 rounded-lg border border-border px-3 py-1.5 text-xs font-medium hover:bg-app">
          <Download size={13} /> Tải về
        </a>
      )}>
      {target && (isPdf(target)
        ? <iframe src={target.url} title={target.name} className="h-[75vh] w-full rounded-lg border border-border bg-white" />
        : <div className="flex max-h-[75vh] justify-center overflow-auto rounded-lg bg-app p-2">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={target.url} alt={target.name} className="max-w-full object-contain" />
          </div>)}
    </Modal>
  );
}

/** Ô một file: nhãn loại · tên · nút Xem (mở hộp xem) · Tải về. */
export function FileCard({ label, target, actions, compact }: { label?: string; target: ViewTarget; actions?: React.ReactNode; compact?: boolean }) {
  const [view, setView] = useState<ViewTarget | null>(null);
  const ext = (target.name.split(".").pop() ?? "").toUpperCase().slice(0, 4);
  return (
    <div className={cn("flex items-center gap-3 rounded-lg border border-border bg-surface", compact ? "p-2.5" : "p-3")}>
      <span className={cn("grid h-9 w-9 shrink-0 place-items-center rounded-md text-[10px] font-bold text-white", ext === "PDF" ? "bg-red-600" : "bg-sky-600")}>{ext || "FILE"}</span>
      <div className="min-w-0 flex-1">
        {label && <div className="text-xs text-muted">{label}</div>}
        <div className="truncate text-sm text-main" title={target.name}>{target.name}</div>
      </div>
      <button type="button" onClick={() => setView(target)} className="inline-flex items-center gap-1 rounded-md border border-border px-2.5 py-1 text-xs font-medium hover:bg-app"><Eye size={13} />Xem</button>
      {actions}
      <FileViewer target={view} onClose={() => setView(null)} />
    </div>
  );
}

/** URL tạm cho file vừa chọn (chưa tải lên). */
export function useBlobUrl(file: File | null) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!file) return setUrl(null);
    const u = URL.createObjectURL(file);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [file]);
  return url;
}
