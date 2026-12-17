"use client";
/**
 * CHÍNH SÁCH & QUY ĐỊNH — /uniform/regulations (HC 31/10/2026).
 *
 * Trang riêng cho thư ký / tuyển dụng, tách khỏi trang Hướng dẫn sử dụng (trước là thẻ ở đầu trang đó).
 * Văn bản HC tải lên ở Thiết lập › Chính sách & quy định (/uniform/documents) — trang này chỉ xem / tải về.
 * Lối vào: mục "Chính sách & quy định" ở menu trái, cùng nhóm với Hướng dẫn sử dụng.
 */
import Link from "next/link";
import { Settings2 } from "lucide-react";
import { TopBar } from "@/components/layout/TopBar";
import { EmptyState } from "@/components/ui/EmptyState";
import { Spinner } from "@/components/ui/Spinner";
import { RegulationDocs } from "@/components/uniform/RegulationDocs";
import { useUniformSettingsAccess } from "@/components/uniform/SettingsTabs";
import { useUniformDocuments } from "@/hooks/useUniform";

export default function UniformRegulationsPage() {
  const { hc } = useUniformSettingsAccess();
  const { documents, isLoading, error } = useUniformDocuments();

  return (
    <>
      <TopBar title="Chính sách & quy định">
        {hc && (
          <Link
            href="/uniform/documents"
            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-3 py-1.5 text-xs font-semibold text-main hover:bg-app"
          >
            <Settings2 size={14} /> Quản lý văn bản
          </Link>
        )}
      </TopBar>
      <div className="mx-auto max-w-4xl space-y-5 px-4 py-6 sm:px-6">
        <p className="text-sm leading-relaxed text-muted">
          Văn bản Hành chính ban hành cho việc cấp phát đồng phục: định mức theo loại hợp đồng, bảng thông số size…
          Bấm <strong className="font-medium text-main">Xem</strong> để đọc ngay trên trang, <strong className="font-medium text-main">Tải về</strong> để lưu
          vào máy. Văn bản có bản mới trong 14 ngày gần đây được gắn nhãn <strong className="font-medium text-main">Mới</strong>.
        </p>
        {isLoading ? (
          <div className="flex justify-center py-16"><Spinner /></div>
        ) : error ? (
          <div className="rounded-xl bg-red-50 p-4 text-sm text-red-800">Không tải được danh sách văn bản. Thử tải lại trang.</div>
        ) : documents.length === 0 ? (
          <div className="rounded-xl border border-border bg-surface">
            <EmptyState
              title="Chưa có văn bản nào"
              description={hc ? "Tải chính sách cấp phát, bảng thông số size… ở Thiết lập › Chính sách & quy định." : "Hành chính chưa đăng văn bản nào — cần gấp thì liên hệ Hành chính."}
            />
          </div>
        ) : (
          <RegulationDocs documents={documents} />
        )}
      </div>
    </>
  );
}
