"use client";
/**
 * Bảng "định mức / đã cấp / còn lại" của một nhân viên.
 *
 * 🔴 BR-23 — hiển thị THEO TỪNG MÓN, tuyệt đối không gộp thành một con số tổng.
 *    Business spec ghi rõ: lấy tổng định mức 5 trừ tổng đã cấp 3 rồi báo "còn 2 áo"
 *    là SAI — người dùng không biết 2 áo đó là thun hay sơ mi và có thể cấp sai loại.
 *    Dòng tổng ở cuối chỉ để tham khảo, được ghi chú rõ như vậy.
 *
 * 🔴 BR-25 — màn hình phải GIẢI THÍCH ĐƯỢC con số: đang áp chính sách nào, khối /
 *    giới tính / giai đoạn nào, công thức ra sao.
 *
 * 🔴 Thiếu dữ liệu ⇒ hiện cảnh báo, KHÔNG hiện "còn 0". "Không tính được" và
 *    "được cấp 0 cái" là hai chuyện hoàn toàn khác nhau về nghiệp vụ.
 */
import { AlertTriangle, Info, TriangleAlert } from "lucide-react";
import { cn } from "@/lib/utils";
import { FulfillmentBadge, FulfillmentSummaryLine } from "./FulfillmentBadge";
import {
  EMPLOYMENT_GROUP_LABELS,
  GENDER_LABELS,
  KHOI_LABELS,
  type EntitlementView,
  missingFieldsNotes,
} from "@/types/uniform";

const FIELD_LABELS: Record<string, string> = {
  gender: "Giới tính",
  khoi: "Khối (Văn phòng / Công trường)",
  employmentGroup: "Nhóm hợp đồng (thử việc / chính thức)",
  email: "Email công việc",
  policyStatus: "Trạng thái chính sách",
  isActive: "Tình trạng làm việc",
};

export function EntitlementCard({
  view,
  compact = false,
}: {
  view: EntitlementView;
  compact?: boolean;
}) {
  const { employee, blocked, perItem, totals, explain } = view;

  return (
    <div className="bg-surface border border-border rounded-xl overflow-hidden">
      {/* Hồ sơ nhân viên */}
      <div className="px-5 py-4 border-b border-border">
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div>
            <p className="font-semibold text-main">{employee.fullName}</p>
            <p className="text-xs text-muted mt-0.5">
              {employee.code ?? "—"}
              {employee.email ? ` · ${employee.email}` : ""}
              {employee.source === "MANUAL" ? " · nhập tay" : ""}
            </p>
          </div>
          <div className="flex items-center gap-1.5 flex-wrap">
            {view.fulfillment && <FulfillmentBadge status={view.fulfillment.status} size="sm" />}
            <Chip label={employee.khoi ? KHOI_LABELS[employee.khoi] : "Chưa rõ khối"} muted={!employee.khoi} />
            <Chip label={employee.gender ? GENDER_LABELS[employee.gender] : "Chưa rõ giới tính"} muted={!employee.gender} />
            <Chip
              label={employee.employmentGroup ? EMPLOYMENT_GROUP_LABELS[employee.employmentGroup] : "Chưa rõ nhóm HĐ"}
              muted={!employee.employmentGroup}
            />
            {!employee.isActive && <Chip label={employee.hireRescinded ? "Huỷ tuyển" : "Đã nghỉ việc"} tone="danger" />}
          </div>
        </div>
      </div>

      {/* Bị chặn: nói rõ thiếu gì, KHÔNG hiện bảng 0 */}
      {blocked ? (
        <div className="px-5 py-5">
          <div className="flex gap-3 rounded-lg border border-amber-200 bg-amber-50 p-4">
            <AlertTriangle size={18} className="text-amber-600 shrink-0 mt-0.5" />
            <div className="min-w-0">
              <p className="text-sm font-semibold text-amber-900">Chưa tính được định mức</p>
              <p className="text-sm text-amber-800 mt-1">{blocked.message}</p>
              {blocked.fields.length > 0 && (
                <p className="text-xs text-amber-700 mt-2">
                  Trường cần bổ sung: {blocked.fields.map((f) => FIELD_LABELS[f] ?? f).join(", ")}
                </p>
              )}
            </div>
          </div>
        </div>
      ) : (
        <>
          {/* Bảng theo TỪNG MÓN (BR-23) */}
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-xs text-muted border-b border-border bg-app/50">
                  <th className="text-left font-medium px-5 py-2">Vật phẩm</th>
                  <th className="text-right font-medium px-3 py-2">Định mức</th>
                  {perItem.some((r) => r.adjustment !== 0) && (
                    <th className="text-right font-medium px-3 py-2">Điều chỉnh</th>
                  )}
                  <th className="text-right font-medium px-3 py-2">Đã cấp</th>
                  <th className="text-right font-medium px-3 py-2">Đang chờ</th>
                  <th className="text-right font-medium px-3 py-2">Còn được nhận</th>
                  <th className="text-left font-medium px-5 py-2">Hiện trạng</th>
                </tr>
              </thead>
              <tbody>
                {perItem.map((row) => (
                  <tr key={row.itemId} className="border-b border-border/60 last:border-0">
                    <td className="px-5 py-2.5">
                      <span className="text-main">{row.itemName}</span>
                      {row.isOverIssued && (
                        <span
                          className="ml-2 inline-flex items-center gap-1 text-[11px] font-medium text-red-700 bg-red-50 px-1.5 py-0.5 rounded"
                          title="Đã cấp vượt định mức. Hệ thống không tự thu hồi — chỉ đánh dấu để Hành chính kiểm tra."
                        >
                          <TriangleAlert size={11} />
                          cấp vượt
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-muted">{row.entitled}</td>
                    {perItem.some((r) => r.adjustment !== 0) && (
                      <td className="px-3 py-2.5 text-right tabular-nums text-muted">
                        {row.adjustment > 0 ? `+${row.adjustment}` : row.adjustment || "—"}
                      </td>
                    )}
                    <td className="px-3 py-2.5 text-right tabular-nums text-muted">{row.issued}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-muted">{row.pending || "—"}</td>
                    <td className="px-3 py-2.5 text-right">
                      <span
                        className={cn(
                          "tabular-nums font-semibold",
                          row.remaining > 0 ? "text-emerald-700" : "text-muted",
                        )}
                      >
                        {row.remaining}
                      </span>
                    </td>
                    <td className="px-5 py-2.5">
                      <FulfillmentBadge status={row.fulfillment} size="sm" />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Tổng — chỉ tham khảo, không phải căn cứ cấp phát */}
          <div className="px-5 py-2.5 bg-app/50 border-t border-border flex items-center justify-between gap-3 flex-wrap">
            {view.fulfillment && <FulfillmentSummaryLine summary={view.fulfillment} />}
            <span className="text-xs text-muted">
              {totals.maxTotal !== null ? (
                <>
                  Trần tổng cả năm: <strong className="text-main">{totals.maxTotal}</strong> · còn lại{" "}
                  <strong className="text-main">{totals.remaining}</strong>
                </>
              ) : (
                <>
                  Tổng: định mức {totals.entitled} · đã cấp {totals.issued} · còn {totals.remaining}
                  <span className="ml-1 text-muted/70">(chỉ để tham khảo — cấp phát luôn tính theo từng món)</span>
                </>
              )}
            </span>
          </div>

          {/* BR-25: giải thích con số */}
          {!compact && (
            <div className="px-5 py-3 border-t border-border">
              <div className="flex gap-2 text-xs text-muted">
                <Info size={14} className="shrink-0 mt-0.5" />
                <div className="space-y-1 min-w-0">
                  <p>
                    Đang áp{" "}
                    <strong className="text-main">{explain.policyName ?? "—"}</strong>
                    {explain.policyStatus === "DRAFT" && (
                      <span className="ml-1 text-amber-700">(chưa được Hành chính ký duyệt)</span>
                    )}{" "}
                    cho{" "}
                    {view.period && view.period.anchor === "HIRE_DATE" ? (
                      <><strong className="text-main">{view.period.label}</strong> (12 tháng tính từ ngày vào làm).</>
                    ) : (
                      <>năm tài chính <strong className="text-main">FY{explain.fiscalYear}</strong>.</>
                    )}
                  </p>
                  <p>
                    Tra theo: khối {explain.khoi ? KHOI_LABELS[explain.khoi] : "—"} ·{" "}
                    {explain.gender ? GENDER_LABELS[explain.gender] : "—"} ·{" "}
                    {explain.employmentGroup ? EMPLOYMENT_GROUP_LABELS[explain.employmentGroup] : "—"}
                    {explain.legalEntity && explain.legalEntity !== "*" ? ` · ${explain.legalEntity}` : ""}
                  </p>
                  <p className="font-mono text-[11px] text-muted/80">{explain.formula}</p>
                </div>
              </div>
            </div>
          )}
        </>
      )}

      {/* Trường thiếu nhưng chưa tới mức chặn */}
      {!blocked && employee.missingFields.length > 0 && (
        <div className="px-5 py-2.5 border-t border-border bg-amber-50/60">
          {missingFieldsNotes(employee.missingFields).map((note) => (
            <p key={note} className="text-xs text-amber-800">{note}</p>
          ))}
        </div>
      )}
    </div>
  );
}

function Chip({ label, muted, tone }: { label: string; muted?: boolean; tone?: "danger" }) {
  return (
    <span
      className={cn(
        "text-[11px] font-medium px-2 py-0.5 rounded-badge ring-1",
        tone === "danger"
          ? "bg-red-50 text-red-700 ring-red-200"
          : muted
            ? "bg-amber-50 text-amber-700 ring-amber-200"
            : "bg-app text-muted ring-slate-200",
      )}
    >
      {label}
    </span>
  );
}
