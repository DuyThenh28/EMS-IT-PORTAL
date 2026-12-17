"use client";
/**
 * Xem ảnh / PDF đính kèm ngay trên trang (Thy 20/10/2026 — trước đây bấm "Ảnh 1" là trình duyệt tải file về).
 * Hộp thoại có khung giữa màn hình: ảnh vừa khung, nút Tải về, chuyển ảnh ← → khi có nhiều ảnh, Esc / bấm nền để đóng.
 */
import { useEffect } from "react";
import { createPortal } from "react-dom";
import { ChevronLeft, ChevronRight, Download, X } from "lucide-react";
import { cn } from "@/lib/utils";

export interface LightboxImage {
  url: string;
  filename: string;
  mimeType?: string | null;
}

const isPdf = (f: LightboxImage) => f.mimeType === "application/pdf" || /\.pdf$/i.test(f.filename);

export function ImageLightbox({
  images,
  index,
  onIndex,
  onClose,
}: {
  images: LightboxImage[];
  index: number;
  onIndex: (i: number) => void;
  onClose: () => void;
}) {
  const img = images[index];
  const many = images.length > 1;
  const go = (d: number) => onIndex((index + d + images.length) % images.length);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      else if (many && e.key === "ArrowRight") go(1);
      else if (many && e.key === "ArrowLeft") go(-1);
    };
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  });

  if (!img || typeof document === "undefined") return null;
  const pdf = isPdf(img);
  // Portal ra <body>: hộp thoại không bị dòng bảng chứa nó làm mờ (phiếu đã huỷ) hay cắt khung.
  return createPortal(
    // Hộp thoại có khung như form Nhập phiếu (Thy 20/10/2026): tiêu đề = tên file + Tải về + đóng, ảnh ở thân hộp.
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label={`Ảnh ${index + 1}/${images.length}`}>
      <div className="absolute inset-0 bg-black/40" onClick={onClose} aria-hidden="true" />
      <div className={cn("relative flex max-h-[90vh] w-full flex-col overflow-hidden rounded-2xl border border-border bg-surface shadow-2xl", pdf ? "max-w-5xl" : "max-w-3xl")}>
        <header className="flex items-center gap-2 border-b border-border px-5 py-3">
          <h2 className="truncate font-display text-base font-semibold text-main" title={img.filename}>{img.filename}</h2>
          {many && <span className="shrink-0 text-xs text-muted">{index + 1}/{images.length}</span>}
          <a
            href={img.url}
            download={img.filename}
            className="ml-auto inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-turquoise px-3 py-1.5 text-xs font-semibold text-navy hover:bg-turquoise-dark"
          >
            <Download size={14} /> Tải về
          </a>
          <button type="button" onClick={onClose} aria-label="Đóng" className="shrink-0 rounded-lg p-1.5 text-muted hover:bg-muted/10 hover:text-main">
            <X size={16} />
          </button>
        </header>
        <div className="relative flex min-h-0 flex-1 items-center justify-center bg-app p-4">
          {pdf ? (
            // PDF xem ngay trong hộp (API trả Content-Type application/pdf, inline — 22/10/2026).
            <iframe src={img.url} title={img.filename} className="h-[calc(90vh-7rem)] w-full rounded-lg border border-border bg-white" />
          ) : (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={img.url} alt={img.filename} className="max-h-[calc(90vh-7rem)] max-w-full rounded-lg object-contain" />
          )}
          {many && (
            <>
              <button
                type="button"
                onClick={() => go(-1)}
                aria-label="Ảnh trước"
                className="absolute left-3 top-1/2 -translate-y-1/2 rounded-full border border-border bg-surface/90 p-2 text-main shadow hover:bg-surface"
              >
                <ChevronLeft size={18} />
              </button>
              <button
                type="button"
                onClick={() => go(1)}
                aria-label="Ảnh sau"
                className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full border border-border bg-surface/90 p-2 text-main shadow hover:bg-surface"
              >
                <ChevronRight size={18} />
              </button>
            </>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
