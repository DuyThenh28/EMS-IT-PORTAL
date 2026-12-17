"use client";
/**
 * "Còn thiếu so với đề xuất" — hiện cho thư ký (và HC) khi yêu cầu đã được xử lý
 * mà nhân viên chưa nhận đủ số đã xin. Cùng quy tắc với mail (uniform-notify.ts
 * → shortagesOf):
 *  · HC CHỐT BỚT ⇒ phần chênh trả về định mức, nhân viên hiện lại ở "Nhân viên cần
 *    cấp đồng phục" ⇒ thư ký tạo yêu cầu mới.
 *  · CẤP CHƯA ĐỦ số đã chốt ⇒ HC gửi tiếp trên chính yêu cầu này ⇒ không cần làm gì.
 */
import { TriangleAlert } from "lucide-react";
import type { UniformRequest } from "@/types/uniform";

export function RequestShortageNotice({ request }: { request: UniformRequest }) {
  if (request.status === "DRAFT" || request.status === "SUBMITTED" || request.status === "CANCELLED") return null;

  const cut: string[] = [];
  const later: string[] = [];
  for (const l of request.lines) {
    if (l.status === "PENDING" || l.status === "CANCELLED") continue;
    const who = `${l.employeeName} — ${l.item?.name ?? "—"}`;
    if (l.qtyRequested > l.qtyApproved) {
      cut.push(`${who}: còn thiếu ${l.qtyRequested - l.qtyApproved} (P.HC chốt ${l.qtyApproved}/${l.qtyRequested})`);
    }
    if (l.status !== "REJECTED" && l.qtyIssued > 0 && l.qtyApproved > l.qtyIssued) {
      later.push(`${who}: còn ${l.qtyApproved - l.qtyIssued}`);
    }
  }
  if (cut.length === 0 && later.length === 0) return null;

  return (
    <div className="flex gap-3 rounded-xl border border-amber-200 bg-amber-50/70 px-5 py-3 text-sm text-amber-900">
      <TriangleAlert size={16} className="mt-0.5 shrink-0 text-amber-600" />
      <div className="space-y-2">
        {cut.length > 0 && (
          <div>
            <p className="font-semibold">Hành chính chưa cấp đủ số đề xuất</p>
            <ul className="mt-0.5 list-disc pl-5">
              {cut.map((t) => <li key={t}>{t}</li>)}
            </ul>
            <p className="mt-1 text-xs text-amber-800">
              Phần thiếu không nằm trên yêu cầu này — nhân viên sẽ hiện lại ở mục “Nhân viên cần cấp đồng phục”
              để tạo yêu cầu mới khi cần.
            </p>
          </div>
        )}
        {later.length > 0 && (
          <div>
            <p className="font-semibold">Hành chính sẽ gửi tiếp ở đợt sau</p>
            <ul className="mt-0.5 list-disc pl-5">
              {later.map((t) => <li key={t}>{t}</li>)}
            </ul>
            <p className="mt-1 text-xs text-amber-800">Vẫn trên yêu cầu này — không cần tạo yêu cầu mới.</p>
          </div>
        )}
      </div>
    </div>
  );
}
