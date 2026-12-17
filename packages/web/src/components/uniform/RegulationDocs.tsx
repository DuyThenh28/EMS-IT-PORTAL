"use client";
/**
 * Danh sách "Chính sách & quy định" — trang riêng /uniform/regulations (HC 31/10/2026: tách khỏi trang Hướng dẫn
 * sử dụng, trước là thẻ ở đầu trang đó). Văn bản do HC tải lên ở Thiết lập › Chính sách & quy định: chính sách
 * cấp phát, bảng thông số size… Mỗi văn bản một dòng: loại file, tên, mô tả, ngày cập nhật, Xem / Tải về.
 * "Xem" mở hộp thoại ngay trên trang (DocumentViewer — PDF vẽ bằng pdf.js, không nhảy sang tab khác).
 */
import { useState } from "react";
import { Download, Eye } from "lucide-react";
import { DocumentViewer, viewerKind } from "@/components/uniform/DocumentViewer";
import type { UniformDocument } from "@/hooks/useUniform";
import { cn } from "@/lib/utils";

export const fileSizeText = (n: number) =>
  n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;

/** Văn bản cập nhật trong 14 ngày gần đây ⇒ nhãn "Mới" để thư ký biết có bản mới. */
const NEW_DAYS = 14;

const KIND: Record<string, { label: string; cls: string }> = {
  pdf: { label: "PDF", cls: "bg-red-50 text-red-700 ring-red-200 dark:bg-red-950/40 dark:text-red-300 dark:ring-red-800" },
  xlsx: { label: "XLSX", cls: "bg-emerald-50 text-emerald-700 ring-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:ring-emerald-800" },
  docx: { label: "DOCX", cls: "bg-sky-50 text-sky-700 ring-sky-200 dark:bg-sky-950/40 dark:text-sky-300 dark:ring-sky-800" },
  img: { label: "ẢNH", cls: "bg-violet-50 text-violet-700 ring-violet-200 dark:bg-violet-950/40 dark:text-violet-300 dark:ring-violet-800" },
};

function kindOf(d: UniformDocument) {
  const ext = d.fileName.split(".").pop()?.toLowerCase() ?? "";
  if (ext === "pdf" || d.mimeType === "application/pdf") return KIND.pdf;
  if (ext === "xlsx") return KIND.xlsx;
  if (ext === "docx") return KIND.docx;
  if (d.mimeType.startsWith("image/")) return KIND.img;
  return { label: ext.toUpperCase() || "FILE", cls: "bg-app text-muted ring-border" };
}

export function RegulationDocs({ documents }: { documents: UniformDocument[] }) {
  const [viewing, setViewing] = useState<UniformDocument | null>(null);
  return (
    <>
    <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-surface shadow-sm">
      {documents.map((d) => {
        const url = `/api/uniform/documents/${d.id}/file`;
        const kind = kindOf(d);
        const canView = viewerKind(d) !== null;
        const fresh = Date.now() - new Date(d.updatedAt).getTime() < NEW_DAYS * 86_400_000;
        return (
          // Điện thoại (Thy 05/11/2026): nhãn loại file nhỏ đứng cạnh tên (không chiếm một hàng), hai nút chia đôi cả hàng.
          <li key={d.id} className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center max-sm:flex-row max-sm:flex-wrap max-sm:items-start max-sm:gap-x-3 max-sm:gap-y-3 max-sm:p-4">
            <span
              className={cn(
                "flex h-12 w-11 shrink-0 items-center justify-center rounded-lg text-[10px] font-bold tracking-wide ring-1 ring-inset max-sm:h-10 max-sm:w-9 max-sm:text-[9px]",
                kind.cls,
              )}
              aria-hidden
            >
              {kind.label}
            </span>
            <div className="min-w-0 flex-1 max-sm:basis-[calc(100%-3rem)]">
              <div className="flex flex-wrap items-center gap-2">
                {canView ? (
                  <button type="button" onClick={() => setViewing(d)} className="text-left text-[15px] font-semibold text-main hover:underline">
                    {d.title}
                  </button>
                ) : (
                  <span className="text-[15px] font-semibold text-main">{d.title}</span>
                )}
                {fresh && (
                  <span className="rounded-full bg-turquoise/15 px-2 py-0.5 text-[11px] font-semibold text-navy dark:text-turquoise">Mới</span>
                )}
              </div>
              {d.description && <p className="mt-1 text-sm leading-relaxed text-muted">{d.description}</p>}
              <p className="mt-1.5 text-xs text-muted">
                {kind.label} · {fileSizeText(d.size)} · cập nhật {new Date(d.updatedAt).toLocaleDateString("vi-VN")}
              </p>
            </div>
            <div className="flex shrink-0 gap-2 max-sm:w-full max-sm:[&>*]:h-10 max-sm:[&>*]:flex-1 max-sm:[&>*]:justify-center max-sm:[&>*]:text-sm">
              {canView && (
                <button
                  type="button"
                  onClick={() => setViewing(d)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-turquoise px-3 py-1.5 text-xs font-semibold text-navy hover:bg-turquoise-dark"
                >
                  <Eye size={13} /> Xem
                </button>
              )}
              <a
                href={`${url}?download=1`}
                className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-3 py-1.5 text-xs font-semibold text-main hover:bg-app"
              >
                Tải về <Download size={13} />
              </a>
            </div>
          </li>
        );
      })}
    </ul>
    {viewing && <DocumentViewer doc={viewing} onClose={() => setViewing(null)} />}
    </>
  );
}
