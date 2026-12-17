"use client";
/**
 * XÁC NHẬN ĐÃ NHẬN HÀNG.
 *
 * HC 03/10/2026: thư ký xác nhận nhận hàng cho XONG trước, rồi mới đổi size. Hộp này
 * chỉ còn xác nhận; áo nào không vừa thì sau khi xác nhận bấm "Yêu cầu đổi size"
 * (SizeExchangeModal) trong số ngày cho phép.
 */
import { sizeText } from "@/lib/uniform-substitute";
import { Info, PackageOpen } from "lucide-react";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import type { UniformRequestLine } from "@/types/uniform";

export function ReceiptModal({
  open,
  lines,
  busy,
  exchangeDays,
  leaving = {},
  onClose,
  onConfirm,
}: {
  open: boolean;
  /** Dòng đã cấp đủ, chờ xác nhận. */
  lines: UniformRequestLine[];
  busy: boolean;
  /** Số ngày được yêu cầu đổi size sau khi xác nhận. */
  exchangeDays: number;
  /** Người đã báo nghỉ / hồ sơ tuyển huỷ: employeeKey → ghi chú. Hàng của họ tự vào Đồ đang giữ (18/11/2026). */
  leaving?: Record<string, string>;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const leftNames = [...new Set(lines.filter((l) => leaving[l.employeeKey]).map((l) => `${l.employeeName} (${leaving[l.employeeKey]})`))];
  return (
    <Modal open={open} onClose={busy ? () => {} : onClose} title="Xác nhận đã nhận hàng" maxWidthClass="max-w-2xl">
      <div className="space-y-4">
        <p className="text-sm text-muted">Kiểm tra đủ số lượng từng người rồi xác nhận.</p>

        <div className="max-h-[50vh] overflow-y-auto rounded-lg border border-border">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-app">
              <tr className="text-xs text-muted">
                <th className="px-3 py-2 text-left font-medium">CBNV</th>
                <th className="px-3 py-2 text-left font-medium">Loại áo</th>
                <th className="px-3 py-2 text-left font-medium">Size</th>
                <th className="px-3 py-2 text-center font-medium">SL</th>
              </tr>
            </thead>
            <tbody>
              {lines.map((line) => (
                <tr key={line.id} className="border-t border-border/60">
                  <td className="px-3 py-2 text-main">
                    {line.employeeName}
                    {leaving[line.employeeKey] && <span className="block text-[11px] text-amber-700">→ vào Đồ đang giữ</span>}
                  </td>
                  <td className="px-3 py-2 text-main">{line.item.name}</td>
                  <td className="px-3 py-2">{sizeText(line.actualSize, line.itemId) ?? line.size?.code ?? "—"}</td>
                  <td className="px-3 py-2 text-center tabular-nums">{line.qtyIssued}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {leftNames.length > 0 && (
          <div className="flex gap-2.5 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
            <PackageOpen size={16} className="mt-0.5 shrink-0 text-amber-700" />
            <p>
              <strong>{leftNames.join(", ")}</strong> — đã nghỉ trước khi hàng tới. Xác nhận xong, hàng của người này
              <strong> tự vào “Đồ đang giữ”</strong> để bạn chuyển cho người khác hoặc trả về kho P.HC.
            </p>
          </div>
        )}

        <div className="flex gap-2.5 rounded-lg border border-sky-200 bg-sky-50 p-3 text-sm text-sky-900">
          <Info size={16} className="mt-0.5 shrink-0 text-sky-600" />
          <p>
            Áo nào mặc chật, rộng hoặc lỗi nhà sản xuất: xác nhận trước, sau đó bấm <strong>“Yêu cầu đổi size”</strong> trên
            yêu cầu này <strong>trong {exchangeDays} ngày</strong> kể từ khi xác nhận. Chỉ đổi áo chưa giặt, chưa rách.
          </p>
        </div>

        <div className="flex justify-end gap-2">
          <Button variant="ghost" size="sm" disabled={busy} onClick={onClose}>Huỷ</Button>
          <Button size="sm" loading={busy} onClick={onConfirm}>
            Xác nhận đã nhận {lines.length} dòng
          </Button>
        </div>
      </div>
    </Modal>
  );
}
