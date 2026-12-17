"use client";
/**
 * Nội dung hộp xác nhận "Gửi cho HC" — dùng chung cho trang tạo yêu cầu và nút gửi bản nháp
 * (Thy 27/10/2026: bản cũ dồn món của mỗi người thành một dòng chữ, khó soát).
 *
 * Cùng kiểu bảng CBNV / Loại áo / Size / SL với hộp "Xác nhận đã nhận" — thư ký soát lúc gửi và lúc
 * nhận trên cùng một mẫu. Tên người chỉ ghi ở dòng đầu nhóm của họ.
 */
import { Info } from "lucide-react";

export interface SubmitSummaryLine {
  employeeKey: string;
  employeeName: string;
  employeeCode?: string | null;
  itemName: string;
  sizeCode: string | null;
  qty: number;
  /** Dòng cấp phát sinh của bản nháp cũ (trước 26/10/2026). */
  extra?: boolean;
}

export function SubmitRequestSummary({
  lines,
  secretaryName,
  secretaryEmail,
  preparedBy,
  note,
  extraNote,
  draft = false,
}: {
  lines: SubmitSummaryLine[];
  secretaryName: string | null;
  secretaryEmail: string | null;
  /** Người khác soạn giùm — thư ký gửi là người chịu trách nhiệm số lượng. */
  preparedBy?: string | null;
  note?: string | null;
  /** Bản nháp cũ có dòng phát sinh — lý do + số ảnh. */
  extraNote?: string | null;
  /** Lưu nháp (chưa gửi HC) — đổi phần "sau khi gửi". */
  draft?: boolean;
}) {
  const people = new Set(lines.map((l) => l.employeeKey)).size;
  const qty = lines.reduce((n, l) => n + l.qty, 0);
  // Gom theo người, giữ thứ tự thêm vào danh sách.
  const order = [...new Set(lines.map((l) => l.employeeKey))];
  const rows = order.flatMap((k) => lines.filter((l) => l.employeeKey === k));

  return (
    <div className="space-y-4 text-sm">
      <div className="max-h-[40vh] overflow-y-auto rounded-lg border border-border">
        <table className="w-full">
          <thead className="sticky top-0 bg-app">
            <tr className="text-xs text-muted">
              <th className="px-3 py-2 text-left font-medium">CBNV</th>
              <th className="px-3 py-2 text-left font-medium">Loại áo</th>
              <th className="px-3 py-2 text-left font-medium">Size</th>
              <th className="px-3 py-2 text-center font-medium">SL</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((l, i) => {
              const first = i === 0 || rows[i - 1].employeeKey !== l.employeeKey;
              return (
                <tr key={`${l.employeeKey}-${i}`} className={first ? "border-t border-border" : ""}>
                  <td className="px-3 py-1.5 align-top">
                    {first && (
                      <>
                        <span className="block font-medium text-main">{l.employeeName}</span>
                        {l.employeeCode && <span className="block text-[11px] text-muted">{l.employeeCode}</span>}
                      </>
                    )}
                  </td>
                  <td className="px-3 py-1.5 text-main">
                    {l.itemName}
                    {l.extra && <span className="ml-1.5 rounded bg-amber-100 px-1 py-0.5 text-[10px] font-medium text-amber-700">phát sinh</span>}
                  </td>
                  <td className="px-3 py-1.5 text-muted">{l.sizeCode ?? "—"}</td>
                  <td className="px-3 py-1.5 text-center font-medium tabular-nums text-main">{l.qty}</td>
                </tr>
              );
            })}
          </tbody>
          {/* Tổng ở cuối bảng thay cho các ô đếm phía trên (Thy 27/10/2026). */}
          <tfoot className="sticky bottom-0 bg-app">
            <tr className="border-t border-border text-main">
              <td colSpan={3} className="px-3 py-2 font-medium">Tổng cộng · {people} nhân viên</td>
              <td className="px-3 py-2 text-center font-semibold tabular-nums">{qty}</td>
            </tr>
          </tfoot>
        </table>
      </div>

      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5">
        <dt className="text-muted">Thư ký phụ trách</dt>
        <dd className="text-main">
          {secretaryName ?? secretaryEmail ?? "—"}
          {secretaryName && secretaryEmail && <span className="block text-xs text-muted">{secretaryEmail}</span>}
        </dd>
        {preparedBy && (
          <>
            <dt className="text-muted">Soạn giùm</dt>
            <dd className="text-main">
              {preparedBy}
              <span className="block text-xs text-muted">Bạn kiểm tra và chịu trách nhiệm số lượng khi gửi</span>
            </dd>
          </>
        )}
        <dt className="text-muted">Ghi chú cho P.HC</dt>
        <dd className={note ? "text-main" : "text-muted"}>{note || "Không có"}</dd>
      </dl>

      {extraNote && (
        <p className="rounded-lg bg-amber-50 px-3 py-2 text-amber-900">
          <strong>Cấp phát sinh</strong> (bản nháp cũ): {extraNote}
        </p>
      )}

      <div className="flex gap-2.5 rounded-lg border border-sky-200 bg-sky-50 p-3 text-sky-900">
        <Info size={16} className="mt-0.5 shrink-0 text-sky-600" />
        {draft ? (
          <p>Lưu nháp: chưa gửi cho Hành chính — bạn mở lại sửa và gửi sau.</p>
        ) : (
          <div className="space-y-1">
            <p className="font-medium">Sau khi gửi</p>
            <ol className="list-decimal space-y-0.5 pl-4">
              <li>Hành chính kiểm tra và chốt số lượng (có thể giảm).</li>
              <li>Hành chính gửi hàng — bạn sẽ nhận được email từ hệ thống báo Hành chính đã gửi hàng, có ngày gửi và mã OM.</li>
              <li>Hàng tới: bấm <strong>Xác nhận đã nhận</strong> trong 12 ngày.</li>
            </ol>
            <p className="pt-1 text-xs">Gửi rồi không sửa được — chỉ huỷ được khi P.HC chưa chốt.</p>
          </div>
        )}
      </div>
    </div>
  );
}
