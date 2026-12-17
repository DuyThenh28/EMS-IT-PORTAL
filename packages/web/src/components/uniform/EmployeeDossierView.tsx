"use client";
/**
 * HỒ SƠ ĐỒNG PHỤC CỦA MỘT NHÂN VIÊN — phần "chi tiết lịch sử" HC yêu cầu.
 *
 * Thiết kế bám đúng thứ tự câu hỏi HC đặt ra khi họp:
 *   1. Người này là ai, thuộc nhóm hợp đồng nào?
 *   2. Năm nay đã đủ chưa — hay cần bổ sung, hay cấp dư?
 *   3. Còn thiếu MÓN GÌ, bao nhiêu?
 *   4. Trước giờ đã nhận những gì, lúc nào, ai cấp?
 *
 * ── Vì sao gom theo NĂM TÀI CHÍNH, không phải một danh sách phẳng ────────────
 * Định mức reset mỗi FY (BR-13) và chính sách đổi theo thời gian (BR-11). Một danh
 * sách phẳng sẽ khiến người xem cộng nhầm số của hai năm khác chính sách vào nhau
 * — ví dụ thấy "đã nhận 11 áo" mà không biết đó là 6 áo của FY2026 theo chính sách
 * cũ cộng 5 áo của FY2027 theo chính sách mới. Mỗi khối năm vì vậy tự mang theo
 * chính sách đang áp, định mức của năm đó, và từng đợt cấp cụ thể.
 */
import { useState } from "react";
import {
  AlertTriangle,
  CalendarDays,
  ChevronDown,
  ChevronRight,
  History,
  Info,
  Package,
  User as UserIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { FulfillmentBadge, FulfillmentSummaryLine } from "./FulfillmentBadge";
import { ReceiptLinesTable, StageChips } from "./ReceiptHistory";
import { ExtraIssueHistory } from "./ExtraIssueHistory";
import { AdjustmentPanel } from "./AdjustmentPanel";
import {
  EMPLOYMENT_GROUP_LABELS,
  GENDER_LABELS,
  KHOI_LABELS,
  type DossierYear,
  type EmployeeDossier,
  missingFieldsNotes,
} from "@/types/uniform";

function formatDate(value: string | null): string {
  if (!value) return "—";
  return new Date(value).toLocaleDateString("vi-VN");
}

export function EmployeeDossierView({
  dossier,
  hideProfile = false,
  focusAt,
  currentRequestId,
}: {
  dossier: EmployeeDossier;
  /**
   * Xem trong ngữ cảnh MỘT yêu cầu ⇒ chỉ mở năm tài chính của yêu cầu đó; năm khác (có cấp
   * phát) thu gọn một dòng bên dưới; bỏ khối "hiện trạng năm nay" và "lịch sử thử việc"
   * riêng — Thy 02/10/2026: nhiều khối, mỗi khối một chính sách, đọc rối.
   */
  /** Ngày tạo yêu cầu đang xem — mở đúng KỲ định mức chứa ngày đó (05/10/2026: kỳ 12 tháng từ ngày vào làm). */
  focusAt?: string;
  /** Yêu cầu đang xem — đánh dấu trong lịch sử, không tính vào đợt "đã cấp trước" ở tiêu đề. */
  currentRequestId?: string;
  /** Nơi gọi đã tự hiện thẻ hồ sơ (EmployeeProfileCard) thì ẩn khối hồ sơ ở đây. */
  hideProfile?: boolean;
}) {
  const { employee, current } = dossier;
  // HC 22/09 §4.2: người đã lên chính thức thì cần xem riêng ĐÃ CẤP LÚC THỬ VIỆC
  // — gom mọi năm, vì thử việc có thể vắt qua hai năm tài chính.
  const probationLines = dossier.years.flatMap((y) =>
    y.lines.filter((l) => l.employmentGroup === "THU_VIEC" && l.qtyIssued > 0),
  );
  const focused = focusAt !== undefined;
  const showProbation = !focused && employee.employmentGroup === "CHINH_THUC" && probationLines.length > 0;
  const keyOf = (y: { period: { start: string } }) => y.period.start;
  // Kỳ chứa ngày tạo yêu cầu: kỳ có đầu kỳ ≤ ngày đó, lấy kỳ muộn nhất (kỳ 1 nhận cả ngày trước khi vào làm).
  const focusYear = focused
    ? [...dossier.years].sort((a, b) => keyOf(b).localeCompare(keyOf(a))).find((y) => y.period.start <= focusAt!) ?? dossier.years.at(-1)
    : undefined;
  const otherYears = focused ? dossier.years.filter((y) => y !== focusYear && y.lines.length > 0) : [];

  return (
    <div className="space-y-5">
      {/* 1. Hồ sơ */}
      {!hideProfile && (
      <section className="bg-surface border border-border rounded-xl p-5">
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-app flex items-center justify-center shrink-0">
              <UserIcon size={18} className="text-muted" />
            </div>
            <div className="min-w-0">
              <p className="font-semibold text-main text-lg">{employee.fullName}</p>
              <p className="text-xs text-muted mt-0.5">
                {employee.code ?? "—"}
                {employee.email ? ` · ${employee.email}` : ""}
                {employee.source === "MANUAL" ? " · hồ sơ nhập tay" : ""}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            <Chip label={employee.khoi ? KHOI_LABELS[employee.khoi] : "Chưa rõ khối"} warn={!employee.khoi} />
            <Chip label={employee.gender ? GENDER_LABELS[employee.gender] : "Chưa rõ giới tính"} warn={!employee.gender} />
            <Chip
              label={employee.employmentGroup ? EMPLOYMENT_GROUP_LABELS[employee.employmentGroup] : "Chưa rõ nhóm HĐ"}
              warn={!employee.employmentGroup}
            />
            {employee.legalEntity && <Chip label={employee.legalEntity} />}
            {!employee.isActive && <Chip label={employee.hireRescinded ? "Huỷ tuyển" : "Đã nghỉ việc"} danger />}
          </div>
        </div>

        <dl className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-4 text-sm border-t border-border pt-4">
          <Field label="Ngày vào làm" value={formatDate(dossier.hireDate)} />
          <Field
            label="Ngày chính thức"
            value={formatDate(dossier.officialDate)}
            hint={!dossier.officialDate ? "Chưa có ngày chính thức — chỉ tính định mức thử việc" : undefined}
          />
          <Field label="Số kỳ định mức có dữ liệu" value={String(dossier.years.filter((y) => y.lines.length > 0).length)} />
          <Field
            label="Tổng đã nhận (mọi năm)"
            value={String(dossier.years.reduce((s, y) => s + y.totalIssued, 0))}
          />
        </dl>

        {missingFieldsNotes(employee.missingFields).map((note) => (
          <p key={note} className="mt-3 text-xs text-amber-800 bg-amber-50 rounded-lg px-3 py-2">{note}</p>
        ))}
      </section>
      )}

      {/* 2. Hiện trạng năm hiện tại — con số HC nhìn đầu tiên */}
      {current && !focused && (
        <section
          className={cn(
            "rounded-xl border p-5",
            current.entitlement.blocked
              ? "bg-amber-50 border-amber-200"
              : current.entitlement.fulfillment?.status === "CAP_DU"
                ? "bg-red-50 border-red-200"
                : "bg-surface border-border",
          )}
        >
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-2">
              <CalendarDays size={16} className="text-muted" />
              <h2 className="font-semibold text-main">Hiện trạng kỳ này — {current.period.label}</h2>
            </div>
            {current.entitlement.fulfillment && (
              <FulfillmentSummaryLine summary={current.entitlement.fulfillment} />
            )}
          </div>

          {current.entitlement.blocked ? (
            <div className="flex gap-2.5 mt-3">
              <AlertTriangle size={16} className="text-amber-600 shrink-0 mt-0.5" />
              <p className="text-sm text-amber-900">{current.entitlement.blocked.message}</p>
            </div>
          ) : (
            <p className="text-sm text-muted mt-2">
              {current.entitlement.renewal?.locked
                ? current.entitlement.renewal.message
                : current.entitlement.fulfillment?.status === "DU"
                ? "Đã nhận đủ định mức kỳ này, không cần cấp thêm."
                : current.entitlement.fulfillment?.status === "CAP_DU"
                  ? "Đã nhận vượt định mức. Hệ thống không tự thu hồi — Hành chính kiểm tra lại."
                  : "Xem chi tiết từng món ở khối kỳ bên dưới."}
            </p>
          )}
        </section>
      )}

      {showProbation && <ProbationHistory lines={probationLines} />}

      {/* Ngữ cảnh một yêu cầu: năm của yêu cầu mở sẵn, năm khác gập một dòng. */}
      {focused && focusYear && (
        <FiscalYearBlock
          year={focusYear}
          defaultOpen
          currentRequestId={currentRequestId}
        />
      )}
      {focused && otherYears.length > 0 && (
        <div className="space-y-2">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-muted">Kỳ khác</p>
          {otherYears.map((year) => (
            <FiscalYearBlock key={keyOf(year)} year={year} defaultOpen={false} />
          ))}
        </div>
      )}

      {/* 3 + 4. Chi tiết theo từng kỳ định mức */}
      {!focused && dossier.years.map((year, index) => (
        <FiscalYearBlock
          key={keyOf(year)}
          year={year}
          defaultOpen={index === 0}
          // Đồ nhận ở công ty cũ hiện chung mục "Lịch sử cấp phát" của kỳ ĐẦU sau khi chuyển — một chỗ, không khối riêng.
          beforeTransfer={index === dossier.years.length - 1 ? dossier.beforeTransfer ?? null : null}
          fromCompany={employee.transferredFrom ?? null}
        />
      ))}

      <ExtraIssueHistory issues={dossier.extraIssues} />
    </div>
  );
}

/** Đã cấp lúc THỬ VIỆC — mở bằng nút, mặc định gọn. */
function ProbationHistory({ lines }: { lines: DossierYear["lines"] }) {
  const [open, setOpen] = useState(false);
  const total = lines.reduce((s, l) => s + l.qtyIssued, 0);
  return (
    <section className="bg-surface border border-border rounded-xl overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full px-5 py-3 flex items-center gap-2.5 hover:bg-app/50 transition-colors text-left"
      >
        {open ? <ChevronDown size={16} className="text-muted shrink-0" /> : <ChevronRight size={16} className="text-muted shrink-0" />}
        <History size={15} className="text-muted shrink-0" />
        <span className="font-semibold text-main">Lịch sử cấp lúc thử việc</span>
        <span className="ml-auto text-xs text-muted">
          đã nhận <strong className="text-main tabular-nums">{total}</strong> món
        </span>
      </button>
      {open && (
        <div className="border-t border-border">
          <ReceiptLinesTable lines={lines} />
        </div>
      )}
    </section>
  );
}

function FiscalYearBlock({
  year,
  defaultOpen,
  currentRequestId,
  beforeTransfer = null,
  fromCompany = null,
}: {
  year: DossierYear;
  defaultOpen: boolean;
  currentRequestId?: string;
  /** Đồ nhận ở công ty cũ trước ngày chuyển — chỉ xem, không trừ định mức (02/11/2026). */
  beforeTransfer?: EmployeeDossier["beforeTransfer"];
  fromCompany?: "CTD" | "UNC" | null;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const { entitlement } = year;
  const hasActivity = year.lines.length > 0;
  // Kỳ 2+ của người đã nhận ở kỳ đầu: không có định mức — bảng toàn số 0 kèm "Đủ" làm người đọc hiểu lầm (02/11/2026).
  const noQuota = !entitlement.blocked && !!entitlement.renewal?.locked;
  const oldLines = beforeTransfer?.lines ?? [];
  // P.HC đã cấp nhưng thư ký CHƯA bấm Xác nhận đã nhận (18/11/2026): định mức vẫn tính là đã cấp (không cấp trùng),
  // nhưng không được hiện là "Đã nhận" — tách riêng "đang giao".
  const transitOf = (itemId: string) =>
    year.lines
      .filter((l) => l.itemId === itemId && ["FULLY_ISSUED", "PARTIALLY_ISSUED", "EXCHANGE_PENDING"].includes(l.status))
      .reduce((n, l) => n + Math.max(l.qtyIssued, 0), 0);
  const transitTotal = entitlement.perItem.reduce((n, r) => n + transitOf(r.itemId), 0);
  const statusBadge = (status: Parameters<typeof FulfillmentBadge>[0]["status"], transit: number) =>
    transit > 0 && (status === "DU" || status === "CAP_DU") ? (
      <span className="inline-flex items-center rounded-badge px-1.5 py-0.5 text-[11px] font-semibold ring-1 bg-sky-50 text-sky-800 ring-sky-200" title="P.HC đã gửi hàng, thư ký chưa bấm Xác nhận đã nhận">
        Đã cấp · chờ xác nhận
      </span>
    ) : (
      <FulfillmentBadge status={status} size="sm" />
    );

  return (
    <section className="bg-surface border border-border rounded-xl overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full px-4 py-3 md:px-5 md:py-3.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 hover:bg-app/50 transition-colors text-left"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          {open ? <ChevronDown size={16} className="text-muted shrink-0" /> : <ChevronRight size={16} className="text-muted shrink-0" />}
          <div className="min-w-0">
            <p className="font-semibold text-main">{year.label}</p>
            <p className="text-xs text-muted">
              {entitlement.explain.policyName ?? "Không tra được chính sách"}
              {entitlement.explain.policyStatus === "DRAFT" && " · chưa ký duyệt"}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0 max-md:w-full max-md:pl-[26px]">
          <span className="text-xs text-muted">
            đã nhận <strong className="text-main tabular-nums">{year.totalIssued - transitTotal}</strong>
            {transitTotal > 0 && <> · đang giao <strong className="text-sky-800 tabular-nums">{transitTotal}</strong></>}
          </span>
          {noQuota ? (
            <span className="inline-flex items-center rounded-badge font-semibold ring-1 text-[11px] px-1.5 py-0.5 bg-slate-50 text-slate-600 ring-slate-200">
              Không có định mức
            </span>
          ) : (
            entitlement.fulfillment && statusBadge(entitlement.fulfillment.status, transitTotal)
          )}
        </div>
      </button>

      {open && (
        <div className="border-t border-border">
          {/* Định mức theo từng món của riêng năm này */}
          {entitlement.blocked ? (
            <div className="px-5 py-4 flex gap-2.5 bg-amber-50">
              <AlertTriangle size={16} className="text-amber-600 shrink-0 mt-0.5" />
              <p className="text-sm text-amber-900">{entitlement.blocked.message}</p>
            </div>
          ) : noQuota ? (
            <div className="px-5 py-4 flex gap-2.5 bg-app/40">
              <Info size={16} className="text-muted shrink-0 mt-0.5" />
              <p className="text-sm text-main">{entitlement.renewal?.message}</p>
            </div>
          ) : (
            <>
            {/* Điện thoại (Thy 05/11/2026): mỗi món một dòng — tên + hiện trạng, 4 số trên một hàng chữ nhỏ. */}
            <ul className="divide-y divide-border/60 md:hidden">
              {entitlement.perItem.map((row) => (
                <li key={row.itemId} className="px-4 py-2.5">
                  <div className="flex items-center justify-between gap-3">
                    <span className="font-medium text-main">{row.itemName}</span>
                    {statusBadge(row.fulfillment, transitOf(row.itemId))}
                  </div>
                  <div className="mt-1.5 grid grid-cols-4 gap-1 text-center">
                    {([["Định mức", `${row.entitled}${row.adjustment ? (row.adjustment > 0 ? ` +${row.adjustment}` : ` ${row.adjustment}`) : ""}`], ["Đã nhận", transitOf(row.itemId) ? `${row.issued - transitOf(row.itemId)} (+${transitOf(row.itemId)} đang giao)` : row.issued], ["Đang chờ", row.pending || "—"], ["Còn được", row.remaining]] as [string, string | number][]).map(([k, v]) => (
                      <div key={k} className="rounded-md bg-app py-1">
                        <div className="text-[10.5px] leading-tight text-muted">{k}</div>
                        <div className={cn("text-sm font-semibold tabular-nums", k === "Còn được" && row.remaining > 0 ? "text-emerald-700" : "text-main")}>{v}</div>
                      </div>
                    ))}
                  </div>
                </li>
              ))}
            </ul>
            <div className="overflow-x-auto max-md:hidden">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-xs text-muted border-b border-border bg-app/50">
                    <th className="text-left font-medium px-5 py-2">Loại áo</th>
                    <th className="text-right font-medium px-3 py-2">Định mức</th>
                    <th className="text-right font-medium px-3 py-2">Đã nhận</th>
                    <th className="text-right font-medium px-3 py-2">Đang chờ</th>
                    <th className="text-right font-medium px-3 py-2">Còn được nhận</th>
                    <th className="text-left font-medium px-5 py-2">Hiện trạng</th>
                  </tr>
                </thead>
                <tbody>
                  {entitlement.perItem.map((row) => (
                    <tr key={row.itemId} className="border-b border-border/60 last:border-0">
                      <td className="px-5 py-2.5 text-main">{row.itemName}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-muted">
                        {row.entitled}
                        {row.adjustment !== 0 && (
                          <span className="text-[11px] ml-1 text-cyan-700">
                            {row.adjustment > 0 ? `+${row.adjustment}` : row.adjustment}
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-main font-medium">
                        {row.issued - transitOf(row.itemId)}
                        {transitOf(row.itemId) > 0 && <span className="block text-[11px] font-normal text-sky-800">+{transitOf(row.itemId)} đang giao</span>}
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-muted">{row.pending || "—"}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">
                        <span className={row.remaining > 0 ? "text-emerald-700 font-semibold" : "text-muted"}>
                          {row.remaining}
                        </span>
                      </td>
                      <td className="px-5 py-2.5">
                        {statusBadge(row.fulfillment, transitOf(row.itemId))}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            </>
          )}

          {/* BR-25: định mức tra theo nhóm nào — câu thường, công thức để ở tooltip (02/10/2026: dòng công thức làm rối). */}
          {!entitlement.blocked && !noQuota && (
            <p className="px-5 py-2 text-[11px] text-muted border-t border-border bg-app/30" title={entitlement.explain.formula}>
              Định mức theo nhóm {entitlement.explain.khoi ? KHOI_LABELS[entitlement.explain.khoi] : "—"} ·{" "}
              {entitlement.explain.gender ? GENDER_LABELS[entitlement.explain.gender] : "—"} ·{" "}
              {entitlement.explain.employmentGroup
                ? EMPLOYMENT_GROUP_LABELS[entitlement.explain.employmentGroup]
                : "—"}
            </p>
          )}

          <AdjustmentPanel adjustments={year.adjustments ?? []} />

          {/* Dòng thời gian cấp phát của kỳ này */}
          <div className="border-t border-border">
            <div className="px-5 py-2.5 flex items-center gap-2">
              <Package size={14} className="text-muted" />
              <h3 className="text-xs font-semibold text-main uppercase tracking-wide">Lịch sử cấp phát</h3>
              <StageChips lines={year.lines} currentRequestId={currentRequestId} />
            </div>

            {!hasActivity ? (
              <p className="px-5 pb-4 text-sm text-muted">Chưa có yêu cầu nào trong kỳ này{oldLines.length ? " (từ ngày chuyển công ty)" : ""}.</p>
            ) : (
              <ReceiptLinesTable lines={year.lines} currentRequestId={currentRequestId} />
            )}
            {oldLines.length > 0 && beforeTransfer && (
              <>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-y border-border bg-app/60 px-5 py-2 text-xs">
                  <span className="font-semibold text-main">
                    Ở {fromCompany === "UNC" ? "Unicons" : fromCompany === "CTD" ? "Coteccons" : "công ty cũ"} — trước khi chuyển{" "}
                    {new Date(beforeTransfer.transferredAt).toLocaleDateString("vi-VN")}
                  </span>
                  <span className="text-muted">đã nhận {beforeTransfer.totalIssued} món · chỉ để xem, không trừ định mức kỳ này</span>
                </div>
                <ReceiptLinesTable lines={oldLines} />
              </>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

function Field({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div>
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="text-main font-medium mt-0.5">{value}</dd>
      {hint && <p className="text-[11px] text-amber-700 mt-0.5">{hint}</p>}
    </div>
  );
}

function Chip({ label, warn, danger }: { label: string; warn?: boolean; danger?: boolean }) {
  return (
    <span
      className={cn(
        "text-[11px] font-medium px-2 py-0.5 rounded-badge ring-1",
        danger
          ? "bg-red-50 text-red-700 ring-red-200"
          : warn
            ? "bg-amber-50 text-amber-700 ring-amber-200"
            : "bg-app text-muted ring-slate-200",
      )}
    >
      {label}
    </span>
  );
}
