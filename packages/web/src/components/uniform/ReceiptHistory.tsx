"use client";
/**
 * LỊCH SỬ ĐÃ NHẬN — đặt ngay trên bảng đăng ký của màn hình tạo yêu cầu.
 *
 * Người vừa lên chính thức chỉ được cấp BÙ phần còn thiếu (BR-22): cột "Đã cấp"
 * của bảng đăng ký là tổng, còn đây là từng lần nhận cụ thể (áo thử việc nhận
 * ngày nào, size gì, ai cấp) để thư ký đối chiếu trước khi xin thêm.
 *
 * Một BẢNG, gom theo yêu cầu: mã yêu cầu / người tạo / ngày nhận chỉ ghi một lần
 * ở dòng đầu nhóm, các món bên dưới chỉ còn phần khác nhau (món · size · SL · đợt cấp).
 *
 * Bấm mã yêu cầu ⇒ mở dialog xem nhanh, KHÔNG rời trang: thư ký đang soạn dở
 * danh sách, chuyển trang là mất hết.
 */
import { useMemo, useState } from "react";
import { ChevronDown, ChevronRight, CircleCheck, History } from "lucide-react";
import { Spinner } from "@/components/ui/Spinner";
import { RequestPreviewModal } from "@/components/uniform/RequestPreviewModal";
import { ExtraIssueHistory } from "@/components/uniform/ExtraIssueHistory";
import { useEmployeeDossier } from "@/hooks/useUniform";
import { UNIFORM_LINE_STATUS_LABELS, displayNote, type DossierLine } from "@/types/uniform";

function formatDate(value: string | null): string {
  return value ? new Date(value).toLocaleDateString("vi-VN") : "—";
}

interface RequestGroup {
  requestId: string;
  requestCode: string;
  createdByName: string | null;
  createdAt: string;
  receivedAt: string | null;
  lines: DossierLine[];
}

/**
 * Đợt của một yêu cầu (HC 12/10/2026): cấp lúc thử việc ⇒ "Đợt thử việc", cấp bổ sung khi lên chính
 * thức ⇒ "Đợt chính thức". Theo nhóm HĐ ghi trên dòng lúc tạo; dòng phát sinh tính riêng.
 */
const STAGE_ORDER = ["Đợt thử việc", "Đợt chính thức", "Đợt phát sinh"];

function stageOf(l: DossierLine): string | null {
  return l.isExtraRequest ? "Đợt phát sinh" : l.employmentGroup === "THU_VIEC" ? "Đợt thử việc" : l.employmentGroup === "CHINH_THUC" ? "Đợt chính thức" : null;
}

function stagesOf(lines: DossierLine[]): string[] {
  const kinds = new Set(lines.map(stageOf));
  return STAGE_ORDER.filter((k) => kinds.has(k));
}

function stageLabel(lines: DossierLine[]): string | null {
  const kinds = stagesOf(lines);
  return kinds.length ? kinds.join(" + ") : null;
}

const STAGE_CHIP = "rounded-badge bg-sky-50 px-1.5 py-0.5 text-[11px] font-semibold normal-case tracking-normal text-sky-800 ring-1 ring-sky-200";

/**
 * Đợt ĐÃ CẤP TRƯỚC ĐÓ, đặt cạnh tiêu đề lịch sử (HC 26/10/2026: nhìn một phát là biết lần trước cấp
 * đợt thử việc, yêu cầu đang xem là đợt chính thức). Bỏ yêu cầu đang xem ra — nó là "hiện tại", không
 * phải lịch sử.
 */
export function StageChips({ lines, currentRequestId }: { lines: DossierLine[]; currentRequestId?: string }) {
  const stages = stagesOf(lines.filter((l) => l.requestId !== currentRequestId));
  if (stages.length === 0) return null;
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <span className="text-muted max-md:hidden">—</span>
      {stages.map((s) => <span key={s} className={STAGE_CHIP}>{s}</span>)}
    </span>
  );
}

function groupByRequest(lines: DossierLine[]): RequestGroup[] {
  const groups = new Map<string, RequestGroup>();
  for (const line of lines) {
    const g = groups.get(line.requestId) ?? {
      requestId: line.requestId,
      requestCode: line.requestCode,
      createdByName: line.createdByName,
      createdAt: line.createdAt,
      receivedAt: line.receivedAt,
      lines: [],
    };
    g.lines.push(line);
    groups.set(line.requestId, g);
  }
  return [...groups.values()];
}

export function ReceiptHistory({ employeeKey }: { employeeKey: string }) {
  const { dossier, isLoading } = useEmployeeDossier(employeeKey);
  const [open, setOpen] = useState(true);
  const [previewId, setPreviewId] = useState<string | null>(null);

  const years = useMemo(
    () =>
      (dossier?.years ?? [])
        .filter((y) => y.lines.length > 0)
        .map((y) => ({ ...y, groups: groupByRequest(y.lines) })),
    [dossier],
  );
  const totalIssued = years.reduce((sum, y) => sum + y.totalIssued, 0);
  const allLines = useMemo(() => years.flatMap((y) => y.lines), [years]);
  const mixedStages = stagesOf(allLines).length > 1;

  return (
    <section className="rounded-xl border border-border bg-surface overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full flex flex-wrap items-center gap-x-2 gap-y-1.5 px-4 py-3 text-left hover:bg-app/50 transition-colors md:flex-nowrap md:px-5"
      >
        {/* Điện thoại (Thy 05/11/2026): tiêu đề một dòng; nhãn đợt + số đã nhận xuống dòng dưới, thụt theo chữ. */}
        {open ? <ChevronDown size={16} className="shrink-0 text-muted" /> : <ChevronRight size={16} className="shrink-0 text-muted" />}
        <History size={15} className="shrink-0 text-muted" />
        <h3 className="whitespace-nowrap text-sm font-semibold text-main max-md:flex-1">Lịch sử đã nhận</h3>
        <span className="max-md:order-last max-md:basis-full max-md:pl-[46px] max-md:flex max-md:items-center max-md:justify-between max-md:gap-2 md:contents">
        <StageChips lines={allLines} />
        <span className="ml-auto whitespace-nowrap text-xs text-muted">
          {isLoading ? "đang tải…" : totalIssued === 0 ? "chưa nhận lần nào" : `đã nhận ${totalIssued} món`}
        </span>
        </span>
      </button>

      {open && (
        <div className="border-t border-border">
          {isLoading ? (
            <div className="py-6 flex justify-center"><Spinner /></div>
          ) : years.length === 0 ? (
            <p className="px-5 py-4 text-sm text-muted">Nhân viên này chưa nhận món nào.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border bg-app/50 text-xs text-muted max-md:hidden">
                    <th className="px-5 py-2 text-left font-medium">Loại áo</th>
                    <th className="px-3 py-2 text-left font-medium">Size</th>
                    <th className="px-3 py-2 text-right font-medium" title="Số P.HC chốt cấp cho đợt này">Định mức</th>
                    <th className="px-3 py-2 text-right font-medium">Đã cấp</th>
                    <th className="px-3 py-2 text-left font-medium">Đợt cấp</th>
                    <th className="px-3 py-2 text-left font-medium">Thư ký đã nhận</th>
                    <th className="px-5 py-2 text-left font-medium">Trạng thái</th>
                  </tr>
                </thead>
                {years.map((year) => (
                  <tbody key={year.fiscalYear}>
                    {years.length > 1 && (
                      <tr>
                        <td colSpan={7} className="px-5 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted bg-app/30 border-b border-border">
                          {year.label} · đã nhận {year.totalIssued}
                        </td>
                      </tr>
                    )}
                    {year.groups.map((g) => (
                      <GroupRows key={g.requestId} group={g} showStage={mixedStages} onPreview={() => setPreviewId(g.requestId)} />
                    ))}
                  </tbody>
                ))}
              </table>
            </div>
          )}
          {!isLoading && !!dossier?.extraIssues?.length && (
            <div className="border-t border-border p-4">
              <ExtraIssueHistory issues={dossier.extraIssues} />
            </div>
          )}
        </div>
      )}

      <RequestPreviewModal requestId={previewId} onClose={() => setPreviewId(null)} />
    </section>
  );
}

/**
 * Bảng lịch sử cấp của MỘT danh sách dòng (thường là một năm tài chính) — dùng lại
 * ở hồ sơ nhân viên để mọi nơi đọc lịch sử cùng một kiểu. Bấm mã yêu cầu ⇒ xem nhanh.
 */
export function ReceiptLinesTable({ lines, currentRequestId }: { lines: DossierLine[]; currentRequestId?: string }) {
  const [previewId, setPreviewId] = useState<string | null>(null);
  const groups = useMemo(() => groupByRequest(lines), [lines]);
  // Chỉ một đợt ⇒ tiêu đề (StageChips) đã nói, khỏi lặp nhãn ở từng nhóm.
  const mixedStages = stagesOf(lines).length > 1;
  if (groups.length === 0) return null;
  return (
    <>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border bg-app/50 text-xs text-muted max-md:hidden">
              <th className="px-5 py-2 text-left font-medium">Loại áo</th>
              <th className="px-3 py-2 text-left font-medium">Size</th>
              <th className="px-3 py-2 text-right font-medium" title="Số P.HC chốt cấp cho đợt này">Định mức</th>
              <th className="px-3 py-2 text-right font-medium">Đã cấp</th>
              <th className="px-3 py-2 text-left font-medium">Đợt cấp</th>
              <th className="px-3 py-2 text-left font-medium">Thư ký đã nhận</th>
              <th className="px-5 py-2 text-left font-medium">Trạng thái</th>
            </tr>
          </thead>
          <tbody>
            {groups.map((g) => (
              <GroupRows
                key={g.requestId}
                group={g}
                showStage={mixedStages || g.requestId === currentRequestId}
                current={g.requestId === currentRequestId}
                onPreview={() => setPreviewId(g.requestId)}
              />
            ))}
          </tbody>
        </table>
      </div>
      <RequestPreviewModal requestId={previewId} onClose={() => setPreviewId(null)} />
    </>
  );
}

function GroupRows({ group, showStage, current, onPreview }: { group: RequestGroup; showStage: boolean; current?: boolean; onPreview: () => void }) {
  const stage = showStage ? stageLabel(group.lines) : null;
  return (
    <>
      <tr className="border-b border-border/60 bg-app/20">
        <td colSpan={7} className="px-4 py-2 text-xs text-muted md:px-5">
          <button
            type="button"
            onClick={onPreview}
            className="font-medium text-turquoise-dark hover:underline"
            title="Xem nhanh yêu cầu — không rời trang"
          >
            {group.requestCode}
          </button>
          {stage && <span className={`ml-1.5 ${STAGE_CHIP}`}>{stage}</span>}
          {current && <span className="ml-1.5 font-medium text-main">(yêu cầu đang xem)</span>}
          {" · tạo "}{formatDate(group.createdAt)}
          {group.createdByName && ` bởi ${group.createdByName}`}
          {group.receivedAt && (
            <span className="ml-2 inline-flex items-center gap-1 text-emerald-700">
              <CircleCheck size={12} /> đã nhận {formatDate(group.receivedAt)}
            </span>
          )}
        </td>
      </tr>
      {group.lines.map((line) => {
        const size = line.substituteItemName ? (
          <span className="text-amber-700">{line.substituteItemName} {line.sizeCode ?? ""}<span className="block text-[10px]">cấp thay</span></span>
        ) : line.sizeCode ?? "—";
        const issued = line.issues.length === 0
          ? "—"
          : line.issues.map((i) => i.quantity < 0 ? (
              <span key={i.issueId} className="block font-medium text-cyan-700" title={displayNote(i.note) ?? undefined}>
                {formatDate(i.issuedAt)} · {i.note?.startsWith("Trả kho") ? "trả kho" : i.note?.startsWith("Chuyển cho ") ? `chuyển cho ${i.note.split(":")[0].slice("Chuyển cho ".length)}` : "chuyển đi"} {-i.quantity} cái
              </span>
            ) : (
              <span key={i.issueId} className="block" title={displayNote(i.note) ?? undefined}>
                {formatDate(i.deliveryDate ?? i.issuedAt)} · {i.quantity} cái
                {i.omCode ? ` · ${i.omCode}` : ""}
                {i.issuedByName ? ` · ${i.issuedByName}` : ""}
                {(i.note?.startsWith("Nhận lại từ") || i.note?.startsWith("Nhận chuyển giao từ")) && <span className="block text-cyan-700">{i.note}</span>}
              </span>
            ));
        const quota = line.qtyApproved || line.qtyRequested;
        const short = line.qtyIssued < quota;
        const status = (
          <>
            <span className={line.outstanding > 0 ? "text-amber-700 font-medium" : "text-muted"}>
              {UNIFORM_LINE_STATUS_LABELS[line.status] ?? line.status}
              {line.outstanding > 0 && ` · thiếu ${line.outstanding}`}
            </span>
            {line.rejectReason && <span className="block text-red-600">Từ chối: {line.rejectReason}</span>}
          </>
        );
        return (
        <tr key={line.lineId} className="border-b border-border/60 last:border-0">
          {/* ĐIỆN THOẠI (Thy 05/11/2026): một ô gộp — món · size · đã cấp/định mức · trạng thái, rồi từng đợt gửi. */}
          <td colSpan={7} className="px-4 py-2.5 md:hidden">
            <div className="flex items-baseline justify-between gap-3">
              <span className="font-medium text-main">{line.itemName} <span className="font-normal text-muted">{size}</span></span>
              <span className={`shrink-0 tabular-nums text-sm font-semibold ${short ? "text-amber-700" : "text-main"}`}>{line.qtyIssued}/{quota} <span className="text-xs font-normal text-muted">đã cấp</span></span>
            </div>
            {line.issues.length > 0 && <div className="mt-1 text-xs text-muted">{issued}</div>}
            <div className="mt-1 flex flex-wrap items-center justify-between gap-x-3 text-xs">
              <span>{status}</span>
              {line.receivedByName && <span className="text-muted">Nhận: {line.receivedByName}{line.receivedAuto ? " (tự xác nhận)" : ""}</span>}
            </div>
          </td>
          <td className="px-5 py-2 text-main max-md:hidden">{line.itemName}</td>
          <td className="px-3 py-2 text-muted max-md:hidden" title={line.actualNote ?? undefined}>{size}</td>
          {/* HC 02/10/2026: tách "2/2" thành hai cột — định mức của đợt và số đã cấp. */}
          <td className="px-3 py-2 text-right tabular-nums text-muted max-md:hidden">{quota}</td>
          <td className={`px-3 py-2 text-right tabular-nums font-medium max-md:hidden ${short ? "text-amber-700" : "text-main"}`}>
            {line.qtyIssued}
          </td>
          <td className="px-3 py-2 text-xs text-muted max-md:hidden">{issued}
          </td>
          <td className="px-3 py-2 text-xs text-muted max-md:hidden">
            {line.receivedByName
              ? <>{line.receivedByName}{line.receivedAuto && <span className="block text-amber-700">tự động xác nhận (quá hạn)</span>}</>
              : "—"}
          </td>
          <td className="px-5 py-2 text-xs max-md:hidden">{status}
          </td>
        </tr>
        );
      })}
    </>
  );
}
