"use client";
/**
 * TIẾN TRÌNH của một yêu cầu: thanh 5 bước, dưới mỗi bước ghi NGÀY GIỜ và BỘ PHẬN
 * làm bước đó. Dùng chung cho trang chi tiết và khung chi tiết ở danh sách.
 *
 * Thy 02/10/2026: bỏ phần "Nhật ký" bên dưới — chỉ giữ tiến trình; mỗi bước tự nói
 * xảy ra lúc nào, ai (bộ phận) làm. Thư ký ghi rõ công trường hay văn phòng theo khối
 * của người nhận trong yêu cầu.
 */
import { Check, XCircle } from "lucide-react";
import { cn } from "@/lib/utils";
import type { UniformRequest } from "@/types/uniform";

type StepKey = "SUBMITTED" | "IN_PROGRESS" | "ISSUED" | "COMPLETED" | "CLOSED";
const STEPS: { key: StepKey; label: string }[] = [
  { key: "SUBMITTED", label: "Gửi P.HC" },
  { key: "IN_PROGRESS", label: "P.HC chốt số lượng" },
  { key: "ISSUED", label: "Cấp hàng" },
  { key: "COMPLETED", label: "Xác nhận đã nhận" },
  { key: "CLOSED", label: "Hoàn tất" },
];

/** Bước ĐANG chờ (0-based). Bằng STEPS.length ⇒ xong hết. */
function currentStep(status: string): number {
  switch (status) {
    case "DRAFT": return 0;
    case "SUBMITTED": return 1;
    case "IN_PROGRESS": return 2;
    case "PARTIALLY_ISSUED": return 2;
    case "COMPLETED": return 3;
    case "CLOSED": return STEPS.length;
    default: return 0;
  }
}

/** Thư ký của công trường hay văn phòng — suy từ khối người nhận (Mắt Bão làm ở công trường). */
function secretaryDept(request: UniformRequest): string {
  const khoi = new Set(request.lines.map((l) => l.khoi));
  if (khoi.size === 0) return "Thư ký";
  if ([...khoi].every((k) => k === "VP")) return "Thư ký văn phòng";
  if (!khoi.has("VP")) return "Thư ký công trường";
  return "Thư ký";
}

const minIso = (xs: (string | null | undefined)[]) => xs.filter((x): x is string => !!x).sort()[0] ?? null;

export function RequestProgress({ request }: { request: UniformRequest }) {
  const cancelled = request.status === "CANCELLED";
  const step = currentStep(request.status);
  // File Excel HC chỉ có NGÀY — không bịa giờ (07:00 là 00:00 UTC đổi múi giờ).
  const dateOnly = request.source === "LEGACY_IMPORT";
  const fmt = (v: string) =>
    dateOnly
      ? new Date(v).toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric" })
      : new Date(v).toLocaleString("vi-VN", { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit", year: "numeric" });

  const asc = [...request.history].reverse();
  const reachedAt = (keys: string[], lineLevel = false) =>
    asc.find((h) => (lineLevel ? !!h.lineId : !h.lineId) && keys.includes(h.toStatus))?.createdAt ?? null;
  const firstIssue = minIso(request.lines.flatMap((l) => l.issues.map((i) => i.issuedAt)));
  const firstReceipt = minIso(request.receipts.map((r) => r.confirmedAt));

  // Ngày đạt từng bước. Dữ liệu nhập Excel không có mốc "HC chốt" riêng ⇒ lấy ngày cấp.
  const stepDate: Record<StepKey, string | null> = {
    SUBMITTED: request.submittedAt,
    IN_PROGRESS: reachedAt(["IN_PROGRESS", "PARTIALLY_ISSUED", "COMPLETED"]) ?? reachedAt(["APPROVED", "REJECTED"], true) ?? (step > 1 ? firstIssue : null),
    ISSUED: firstIssue ?? reachedAt(["PARTIALLY_ISSUED", "COMPLETED"]),
    COMPLETED: firstReceipt ?? reachedAt(["CLOSED"]),
    CLOSED: request.closedAt && request.status === "CLOSED" ? request.closedAt : null,
  };
  const sec = secretaryDept(request);
  const dept: Record<StepKey, string> = {
    SUBMITTED: sec,
    IN_PROGRESS: "Hành chính",
    ISSUED: "Hành chính",
    COMPLETED: sec,
    CLOSED: "Hệ thống",
  };

  return (
    <div className="bg-surface border border-border rounded-xl">
      <div className="flex items-center gap-2 px-5 py-3 border-b border-border">
        <h2 className="text-sm font-semibold text-main">Tiến trình</h2>
        {dateOnly && <span className="text-[11px] text-muted">· nhập từ file Excel HC (chỉ có ngày)</span>}
      </div>

      {cancelled ? (
        <div className="px-5 py-4 flex items-center gap-2 text-sm text-red-700 bg-red-50">
          <XCircle size={16} /> Yêu cầu đã bị huỷ.
        </div>
      ) : (
        <ol className="grid grid-cols-5 gap-2 px-5 py-4">
          {STEPS.map((s, i) => {
            const done = i < step || (s.key === "CLOSED" && step === STEPS.length);
            const active = i === step;
            const date = stepDate[s.key];
            return (
              <li key={s.key} className="flex flex-col items-center text-center">
                <div className="flex w-full items-center">
                  <span className={cn("h-0.5 flex-1", i === 0 ? "invisible" : done || active ? "bg-turquoise" : "bg-border")} />
                  <span
                    className={cn(
                      "flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold",
                      done ? "bg-turquoise text-navy" : active ? "border-2 border-turquoise bg-surface text-turquoise-dark" : "border border-border bg-app text-muted",
                    )}
                  >
                    {done ? <Check size={14} /> : i + 1}
                  </span>
                  <span className={cn("h-0.5 flex-1", i === STEPS.length - 1 ? "invisible" : done ? "bg-turquoise" : "bg-border")} />
                </div>
                <span className={cn("mt-2 text-xs font-medium", done || active ? "text-main" : "text-muted")}>{s.label}</span>
                {/* Dòng 1: ngày giờ (xong) / "Đang chờ" (bước hiện tại). Dòng 2: bộ phận. */}
                <span className={cn("text-[11px] tabular-nums", active ? "font-medium text-turquoise-dark" : "text-muted")}>
                  {done ? (date ? fmt(date) : "—") : active ? "Đang chờ" : " "}
                </span>
                <span className="text-[11px] text-muted">{dept[s.key]}</span>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
