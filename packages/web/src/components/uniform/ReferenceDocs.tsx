"use client";
/**
 * Thẻ "Chính sách & quy định" (trước tên "Tài liệu tham khảo") ở đầu trang Hướng dẫn sử dụng (Thy 29/10/2026) — chính sách cấp phát,
 * bảng thông số size… do HC tải lên ở Thiết lập › Chính sách & quy định. Thư ký mới vào không nhớ định mức
 * hay phân vân size thì mở ở đây. Chưa có tài liệu: người thường không thấy thẻ; HC thấy lời nhắc.
 */
import Link from "next/link";
import { Download, ExternalLink, FileText, Settings2 } from "lucide-react";
import { useUniformDocuments } from "@/hooks/useUniform";

export const fileSizeText = (n: number) =>
  n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;

export function ReferenceDocs({ canManage }: { canManage: boolean }) {
  const { documents, isLoading } = useUniformDocuments();
  if (isLoading || (documents.length === 0 && !canManage)) return null;

  return (
    <section aria-labelledby="tai-lieu" className="rounded-xl border border-border bg-surface p-5 shadow-sm sm:p-6">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 id="tai-lieu" className="text-base font-semibold text-main">Chính sách &amp; quy định</h2>
        {canManage && (
          <Link href="/uniform/documents" className="inline-flex items-center gap-1 text-xs font-medium text-muted hover:text-main hover:underline">
            <Settings2 size={13} /> Quản lý
          </Link>
        )}
      </div>
      {documents.length === 0 ? (
        <p className="text-sm text-muted">
          Chưa có file nào. Tải chính sách cấp phát, bảng thông số size… ở <Link href="/uniform/documents" className="font-medium text-turquoise-dark hover:underline">Thiết lập › Chính sách &amp; quy định</Link> để thư ký và tuyển dụng xem được.
        </p>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {documents.map((d) => {
            const url = `/api/uniform/documents/${d.id}/file`;
            return (
              <li key={d.id} className="flex gap-3 rounded-lg border border-border bg-app p-3.5">
                <FileText size={20} className="mt-0.5 shrink-0 text-turquoise-dark" />
                <div className="min-w-0 flex-1">
                  <a href={url} target="_blank" rel="noopener noreferrer" className="font-medium text-main hover:underline">{d.title}</a>
                  {d.description && <p className="mt-0.5 text-sm text-muted">{d.description}</p>}
                  <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                    <a href={url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-medium text-turquoise-dark hover:underline">
                      Xem <ExternalLink size={12} />
                    </a>
                    <a href={`${url}?download=1`} className="inline-flex items-center gap-1 font-medium text-turquoise-dark hover:underline">
                      Tải về <Download size={12} />
                    </a>
                    <span className="text-muted">{fileSizeText(d.size)}</span>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
