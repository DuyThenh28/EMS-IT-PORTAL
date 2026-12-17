"use client";
/**
 * CẤP PHÁT SINH của một nhân viên — khối riêng trong hồ sơ (Thy 26/10/2026).
 *
 * Phiếu HC nhập ở trang Cấp phát sinh không tính vào định mức, nên người đã đủ vẫn hiện "Đủ" —
 * tra một người mà không thấy khối này thì không biết họ đã được cấp thêm. Tách hẳn khỏi bảng
 * lịch sử cấp phát để không ai cộng nhầm vào "Đã cấp".
 */
import { useState } from "react";
import { PackagePlus, Paperclip } from "lucide-react";
import { isPdfAttachment } from "@/components/uniform/EvidencePhotos";
import { ImageLightbox } from "@/components/uniform/ImageLightbox";
import { itemQty, type EmployeeExtraIssue } from "@/types/uniform";

const vnDate = (iso: string) => new Date(iso).toLocaleDateString("vi-VN");
const KIND_LABEL: Record<string, string> = { EVENT: "Cấp sự kiện", EXTRA: "Cấp yêu cầu khác" };

export function ExtraIssueHistory({ issues }: { issues: EmployeeExtraIssue[] | undefined }) {
  if (!issues?.length) return null;
  const total = issues.reduce((n, r) => n + r.items.reduce((m, l) => m + l.quantity, 0), 0);
  return (
    <section className="overflow-hidden rounded-xl border border-amber-200 bg-surface">
      <div className="flex items-center gap-2 border-b border-amber-200 bg-amber-50/60 px-5 py-2.5 max-md:flex-wrap max-md:px-4">
        <PackagePlus size={14} className="text-amber-700" />
        <h3 className="text-xs font-semibold uppercase tracking-wide text-main">Cấp phát sinh (ngoài định mức)</h3>
        <span className="ml-auto text-xs text-amber-800">
          {total} món · không tính vào định mức
        </span>
      </div>
      {/* Điện thoại (Thy 05/11/2026): mỗi phiếu một thẻ — món · size + ngày cấp bên phải, dòng phụ loại · mã phiếu · người yêu cầu, lý do + tệp. */}
      <ul className="divide-y divide-border/60 md:hidden">
        {issues.map((r) => <Row key={r.id} issue={r} as="card" />)}
      </ul>
      <div className="overflow-x-auto max-md:hidden">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border bg-app/50 text-xs text-muted">
              <th className="px-5 py-2 text-left font-medium">Ngày cấp</th>
              <th className="px-3 py-2 text-left font-medium">Loại</th>
              <th className="px-3 py-2 text-left font-medium">Món · size</th>
              <th className="px-3 py-2 text-left font-medium">Người yêu cầu</th>
              <th className="px-5 py-2 text-left font-medium">Lý do</th>
            </tr>
          </thead>
          <tbody>
            {issues.map((r) => <Row key={r.id} issue={r} />)}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function Row({ issue: r, as = "tr" }: { issue: EmployeeExtraIssue; as?: "tr" | "card" }) {
  const [viewing, setViewing] = useState<number | null>(null);
  const files = r.attachments.length > 0 && (
    <span className="mt-1 flex flex-wrap gap-1">
      {r.attachments.map((a, i) => (
        <button key={a.url} type="button" onClick={() => setViewing(i)} className="inline-flex items-center gap-0.5 text-turquoise-dark hover:underline">
          <Paperclip size={11} /> {isPdfAttachment(a) ? "PDF" : "Ảnh"} {i + 1}
        </button>
      ))}
    </span>
  );
  const lightbox = viewing !== null && (
    <ImageLightbox images={r.attachments} index={viewing} onIndex={setViewing} onClose={() => setViewing(null)} />
  );
  if (as === "card") {
    const items = r.items.map((l) => itemQty(`${l.itemName}${l.sizeCode ? ` ${l.sizeCode}` : ""}`, l.quantity)).join(", ");
    return (
      <li className="space-y-1 px-4 py-2.5 text-sm">
        <div className="flex items-baseline justify-between gap-2">
          <span className="min-w-0 font-semibold text-main">{items || "—"}</span>
          <span className="shrink-0 text-xs tabular-nums text-main">{vnDate(r.issuedAt)}</span>
        </div>
        <p className="text-xs text-muted">
          {KIND_LABEL[r.kind] ?? r.kind}{r.eventName && <> · <span className="text-main">{r.eventName}</span></>} · {r.code} · yêu cầu: {r.requesterName}
        </p>
        <div className="text-xs text-muted">
          <span className="line-clamp-3" title={r.reason}>{r.reason}</span>
          {files}
        </div>
        {lightbox}
      </li>
    );
  }
  return (
    <tr className="border-b border-border/60 align-top last:border-0">
      <td className="whitespace-nowrap px-5 py-2 text-main">
        {vnDate(r.issuedAt)}
        <span className="block text-[11px] text-muted">{r.code}</span>
      </td>
      <td className="px-3 py-2 text-xs text-muted">
        {KIND_LABEL[r.kind] ?? r.kind}
        {r.eventName && <span className="block text-main">{r.eventName}</span>}
      </td>
      <td className="px-3 py-2 text-muted">
        {r.items.length === 0
          ? "—"
          : r.items.map((l, i) => (
              <span key={i} className="block whitespace-nowrap">{itemQty(`${l.itemName}${l.sizeCode ? ` ${l.sizeCode}` : ""}`, l.quantity)}</span>
            ))}
      </td>
      <td className="px-3 py-2 text-xs text-main">{r.requesterName}</td>
      <td className="max-w-[260px] px-5 py-2 text-xs text-muted">
        <span className="line-clamp-3" title={r.reason}>{r.reason}</span>
        {files}
        {lightbox}
      </td>
    </tr>
  );
}
