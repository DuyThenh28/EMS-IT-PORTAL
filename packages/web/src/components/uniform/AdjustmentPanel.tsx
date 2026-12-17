"use client";
/**
 * ĐIỀU CHỈNH ĐỊNH MỨC NGOÀI BẢNG — của một người, một năm tài chính. CHỈ XEM.
 *
 * Dòng "tự sinh" là do HC chốt một dòng CẤP PHÁT SINH trong yêu cầu — hiện ra để
 * người xem hiểu vì sao định mức có số cộng thêm. Không có điều chỉnh nào ⇒ ẩn cả khối.
 *
 * 02/11/2026: bỏ nút "Thêm điều chỉnh" — local 0 lần dùng, cấp thêm đã đi qua luồng
 * Cấp phát sinh. API POST /policies/adjustments vẫn giữ (IT xử lý ca giảm trừ hiếm).
 */
import { SlidersHorizontal } from "lucide-react";
import type { DossierAdjustment } from "@/types/uniform";

export function AdjustmentPanel({ adjustments }: { adjustments: DossierAdjustment[] }) {
  if (adjustments.length === 0) return null;

  return (
    <div className="border-t border-border">
      <div className="px-5 py-2.5 flex items-center gap-2">
        <SlidersHorizontal size={14} className="text-muted" />
        <h3 className="text-xs font-semibold text-main uppercase tracking-wide">Điều chỉnh định mức</h3>
      </div>
      <ul className="px-5 pb-3 space-y-1.5">
        {adjustments.map((a) => (
          <li key={a.id} className="text-sm flex flex-wrap items-baseline gap-x-2">
            <span className={a.quantity > 0 ? "font-semibold tabular-nums text-cyan-700" : "font-semibold tabular-nums text-red-700"}>
              {a.quantity > 0 ? `+${a.quantity}` : a.quantity}
            </span>
            <span className="text-main">{a.itemName}</span>
            <span className="text-muted">— {a.reason}</span>
            <span className="text-[11px] text-muted">
              {a.fromExtraRequest ? "tự sinh khi chốt cấp phát sinh" : a.approvedByName ?? "—"} ·{" "}
              {new Date(a.approvedAt).toLocaleDateString("vi-VN")}
            </span>
            {a.note && <span className="basis-full text-[11px] text-muted">{a.note}</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}
