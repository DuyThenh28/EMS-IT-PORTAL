"use client";
/**
 * XEM NHANH MỘT YÊU CẦU trong dialog — dùng ở những màn hình đang soạn dở
 * (tạo yêu cầu), nơi chuyển trang sẽ làm mất dữ liệu người dùng đang nhập.
 *
 * Chỉ để ĐỌC. Muốn thao tác (chốt, cấp, xác nhận) thì mở trang đầy đủ ở TAB MỚI —
 * trang hiện tại vẫn còn nguyên.
 */
import { sizeText } from "@/lib/uniform-substitute";
import { ExternalLink } from "lucide-react";
import { Modal } from "@/components/ui/Modal";
import { Spinner } from "@/components/ui/Spinner";
import { UniformStatusBadge } from "@/components/uniform/UniformStatusBadge";
import { useUniformRequest } from "@/hooks/useUniform";
import { UNIFORM_LINE_STATUS_LABELS, displayNote } from "@/types/uniform";

function formatDate(value: string | null): string {
  return value ? new Date(value).toLocaleDateString("vi-VN") : "—";
}

export function RequestPreviewModal({ requestId, onClose }: { requestId: string | null; onClose: () => void }) {
  const { request, isLoading, error } = useUniformRequest(requestId);
  const receivedAt = request?.receipts[0]?.confirmedAt ?? null;

  return (
    <Modal
      open={!!requestId}
      onClose={onClose}
      title={request?.code ?? "Yêu cầu"}
      headerContent={request ? <UniformStatusBadge status={request.status} /> : null}
    >
      {isLoading || (!request && !error) ? (
        <div className="py-8 flex justify-center"><Spinner /></div>
      ) : error || !request ? (
        <p className="text-sm text-red-700">Không tải được yêu cầu này, hoặc bạn không có quyền xem.</p>
      ) : (
        <div className="space-y-4">
          <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm sm:grid-cols-3">
            <Meta label="Năm tài chính" value={`FY${request.fiscalYear}`} />
            <Meta label="Thư ký phụ trách" value={request.secretaryName ?? "—"} />
            <Meta label="Gửi P.HC" value={formatDate(request.submittedAt)} />
            <Meta label="Đã nhận" value={formatDate(receivedAt)} />
            <Meta label="Ngày giao" value={formatDate(request.deliveryDate)} />
            <Meta label="Mã OM" value={request.omCode ?? "—"} />
          </dl>
          {displayNote(request.note) && (
            <p className="rounded-lg bg-app px-3 py-2 text-sm text-muted">Ghi chú: {displayNote(request.note)}</p>
          )}

          <div className="overflow-x-auto rounded-lg border border-border">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border bg-app/50 text-xs text-muted">
                  <th className="px-3 py-2 text-left font-medium">Nhân viên</th>
                  <th className="px-3 py-2 text-left font-medium">Loại áo</th>
                  <th className="px-3 py-2 text-left font-medium">Size</th>
                  <th className="px-3 py-2 text-right font-medium">Đề xuất</th>
                  <th className="px-3 py-2 text-right font-medium">Chốt</th>
                  <th className="px-3 py-2 text-right font-medium">Đã cấp</th>
                  <th className="px-3 py-2 text-left font-medium">Trạng thái</th>
                </tr>
              </thead>
              <tbody>
                {request.lines.map((line) => (
                  <tr key={line.id} className="border-b border-border/60 last:border-0">
                    <td className="px-3 py-2">
                      <span className="block text-main">{line.employeeName}</span>
                      <span className="block text-[11px] text-muted">{line.employeeCode ?? "—"}</span>
                    </td>
                    <td className="px-3 py-2 text-main">
                      {line.item.name}
                      {line.isExtraRequest && (
                        <span className="ml-1 rounded bg-amber-100 px-1 py-0.5 text-[10px] font-medium text-amber-700">phát sinh</span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-muted">
                      {line.actualSize ? `${sizeText(line.actualSize, line.itemId)} (đăng ký ${line.size?.code ?? "—"})` : line.size?.code ?? "—"}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums text-muted">{line.qtyRequested}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-muted">{line.qtyApproved}</td>
                    <td className="px-3 py-2 text-right tabular-nums font-medium text-main">{line.qtyIssued}</td>
                    <td className="px-3 py-2 text-xs text-muted">{UNIFORM_LINE_STATUS_LABELS[line.status] ?? line.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex justify-end">
            <a
              href={`/uniform/requests/${request.id}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-sm font-medium text-turquoise-dark hover:underline"
            >
              Mở trang đầy đủ ở tab mới <ExternalLink size={13} />
            </a>
          </div>
        </div>
      )}
    </Modal>
  );
}

function Meta({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-[11px] uppercase tracking-wide text-muted">{label}</dt>
      <dd className="text-main">{value}</dd>
    </div>
  );
}
