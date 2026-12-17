"use client";
/**
 * Xem văn bản "Chính sách & quy định" ngay trên trang (HC 31/10/2026: bấm Xem không nhảy sang tab khác).
 *
 * PDF vẽ bằng pdf.js lên <canvas> — KHÔNG nhúng <iframe>: app chặn nhúng trang ở cả nginx, Next lẫn API
 * (X-Frame-Options DENY, frame-ancestors 'none'), nới ra là đổi chính sách bảo mật toàn hệ thống. Tải file
 * qua fetch (connect-src 'self') rồi vẽ từng trang, trang nào cuộn tới mới vẽ — bảng size 29 MB không đơ.
 * Ảnh hiện thẳng. Word / Excel trình duyệt không xem được ⇒ chỉ có Tải về.
 * Hộp thoại cùng kiểu ImageLightbox: tiêu đề + Tải về + đóng, Esc / bấm nền để đóng.
 */
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Download, Minus, Plus, X } from "lucide-react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { Spinner } from "@/components/ui/Spinner";
import type { UniformDocument } from "@/hooks/useUniform";

export type ViewerKind = "pdf" | "image" | null;

export function viewerKind(d: UniformDocument): ViewerKind {
  if (d.mimeType === "application/pdf" || /\.pdf$/i.test(d.fileName)) return "pdf";
  if (d.mimeType.startsWith("image/")) return "image";
  return null;
}

const ZOOMS = [0.75, 1, 1.25, 1.5, 2];

export function DocumentViewer({ doc, onClose }: { doc: UniformDocument; onClose: () => void }) {
  const url = `/api/uniform/documents/${doc.id}/file`;
  const kind = viewerKind(doc);
  const [zoom, setZoom] = useState(1);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose]);

  if (typeof document === "undefined") return null;
  const zi = ZOOMS.indexOf(zoom);
  return createPortal(
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-2 sm:p-4" role="dialog" aria-modal="true" aria-label={doc.title}>
      <div className="absolute inset-0 bg-black/50" onClick={onClose} aria-hidden="true" />
      <div className="relative flex h-[94vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-border bg-surface shadow-2xl">
        <header className="flex items-center gap-2 border-b border-border px-4 py-3 sm:px-5">
          <h2 className="min-w-0 flex-1 truncate font-display text-base font-semibold text-main" title={doc.title}>{doc.title}</h2>
          {kind === "pdf" && (
            <div className="hidden items-center rounded-lg border border-border sm:flex" role="group" aria-label="Thu phóng">
              <button type="button" onClick={() => setZoom(ZOOMS[Math.max(zi - 1, 0)])} disabled={zi <= 0} className="p-1.5 text-muted hover:text-main disabled:opacity-40" aria-label="Thu nhỏ">
                <Minus size={15} />
              </button>
              <span className="w-12 text-center text-xs tabular-nums text-main">{Math.round(zoom * 100)}%</span>
              <button type="button" onClick={() => setZoom(ZOOMS[Math.min(zi + 1, ZOOMS.length - 1)])} disabled={zi >= ZOOMS.length - 1} className="p-1.5 text-muted hover:text-main disabled:opacity-40" aria-label="Phóng to">
                <Plus size={15} />
              </button>
            </div>
          )}
          <a
            href={`${url}?download=1`}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-border bg-surface px-3 py-1.5 text-xs font-semibold text-main hover:bg-app"
          >
            <Download size={13} /> Tải về
          </a>
          <button type="button" onClick={onClose} className="shrink-0 rounded-lg p-1.5 text-muted hover:bg-app hover:text-main" aria-label="Đóng">
            <X size={18} />
          </button>
        </header>
        <div className="min-h-0 flex-1 overflow-auto bg-app">
          {kind === "pdf" ? (
            <PdfPages url={url} zoom={zoom} />
          ) : kind === "image" ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={url} alt={doc.title} className="mx-auto max-w-full p-4" />
          ) : (
            <p className="p-8 text-center text-sm text-muted">File này trình duyệt không xem trực tiếp được — bấm Tải về để mở bằng Word / Excel.</p>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** Tải PDF một lần, mỗi trang một canvas; trang vào gần khung nhìn mới vẽ (IntersectionObserver). */
function PdfPages({ url, zoom }: { url: string; zoom: number }) {
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  const [failed, setFailed] = useState(false);
  const [width, setWidth] = useState(0);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    let loaded: PDFDocumentProxy | null = null;
    (async () => {
      try {
        const pdfjs = await import("pdfjs-dist");
        pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
        // no-store: bảng size 29 MB làm trình duyệt lỗi ghi cache (ERR_CACHE_WRITE_FAILURE) ở lần mở thứ hai.
        const res = await fetch(url, { credentials: "same-origin", cache: "no-store" });
        if (!res.ok) throw new Error(String(res.status));
        loaded = await pdfjs.getDocument({ data: new Uint8Array(await res.arrayBuffer()), isEvalSupported: false }).promise;
        if (cancelled) void loaded.destroy();
        else setPdf(loaded);
      } catch {
        if (!cancelled) setFailed(true);
      }
    })();
    return () => {
      cancelled = true;
      if (loaded) void loaded.destroy();
    };
  }, [url]);

  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(e.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  return (
    <div ref={boxRef} className="mx-auto w-full max-w-4xl space-y-4 px-2 py-4 sm:px-6">
      {failed ? (
        <p className="p-8 text-center text-sm text-muted">Không mở được file — bấm Tải về để xem.</p>
      ) : !pdf || width === 0 ? (
        <div className="flex flex-col items-center gap-3 py-24 text-sm text-muted"><Spinner />Đang mở văn bản…</div>
      ) : (
        Array.from({ length: pdf.numPages }, (_, i) => (
          <PdfPage key={i} pdf={pdf} pageNo={i + 1} width={(width - 8) * zoom} />
        ))
      )}
    </div>
  );
}

function PdfPage({ pdf, pageNo, width }: { pdf: PDFDocumentProxy; pageNo: number; width: number }) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [visible, setVisible] = useState(pageNo <= 2);
  const [ratio, setRatio] = useState(1.414); // A4 dọc tới khi biết kích thước thật

  useEffect(() => {
    const el = wrapRef.current;
    if (!el || visible) return;
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) setVisible(true); }, { rootMargin: "600px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, [visible]);

  useEffect(() => {
    if (!visible || width <= 0) return;
    let task: { cancel: () => void; promise: Promise<void> } | null = null;
    let dead = false;
    (async () => {
      const page = await pdf.getPage(pageNo);
      if (dead) return;
      const base = page.getViewport({ scale: 1 });
      setRatio(base.height / base.width);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const viewport = page.getViewport({ scale: (width / base.width) * dpr });
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext("2d");
      if (!canvas || !ctx) return;
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      task = page.render({ canvasContext: ctx, viewport });
      await task.promise.catch(() => {});
    })();
    return () => {
      dead = true;
      task?.cancel();
    };
  }, [pdf, pageNo, width, visible]);

  return (
    <div ref={wrapRef} className="mx-auto overflow-hidden rounded-md bg-white shadow-sm ring-1 ring-border" style={{ width, height: width * ratio }}>
      <canvas ref={canvasRef} className="block h-full w-full" aria-label={`Trang ${pageNo}`} />
    </div>
  );
}
