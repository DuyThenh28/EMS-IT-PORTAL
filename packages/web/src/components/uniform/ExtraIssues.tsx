"use client";
/**
 * CẤP PHÁT SINH — HC nhập thẳng, trừ kho ngay (Thy 20/10/2026). Trang riêng /uniform/extra.
 *
 * MỘT form: HC chọn loại bằng radio (Thy 22/10/2026) — "Cấp sự kiện" bắt tên sự kiện, ẩn người sử dụng;
 * "Cấp yêu cầu khác" bắt người sử dụng, trường hợp tuỳ chọn. Còn lại: ngày yêu cầu, người yêu cầu, đơn vị,
 * món / size / số lượng, ngày cấp, lý do, đính kèm ảnh / PDF.
 * Size: chọn được cả size bên món khác giới (nữ lấy size Thun nam) — phiếu ghi đúng món rời kho.
 *
 * Không tính vào định mức: người đã đủ định mức mà được cấp thêm vẫn hiện "Đủ" ở mọi chỗ khác — phần
 * cấp thêm chỉ thấy ở trang này và sheet "Cấp phát sinh" của báo cáo xuất hàng.
 * Nhập nhầm ⇒ "Huỷ phiếu" (bắt buộc lý do): hàng trả lại kho, phiếu giữ lại với dấu đã huỷ.
 */
import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { Paperclip, Plus, Search, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Spinner } from "@/components/ui/Spinner";
import { EmptyState } from "@/components/ui/EmptyState";
import { useToast } from "@/components/ui/Toast";
import { confirmTicket } from "@/components/ui/confirm";
import { EvidencePhotos, isPdfAttachment, type EvidenceState } from "@/components/uniform/EvidencePhotos";
import { ImageLightbox } from "@/components/uniform/ImageLightbox";
import { EventAllocation, allocate, emptyAllocation, garmentsOf, type Allocation } from "@/components/uniform/ExtraEventAllocation";
import {
  uniformMutate,
  useEmployeeSearch,
  useExtraIssues,
  useLastSizes,
  useUniformItems,
  useUniformMe,
  useUniformOrgs,
  type UniformOrgOption,
} from "@/hooks/useUniform";
import { NO_CODE_LABEL, itemQty, type ExtraIssue, type Gender } from "@/types/uniform";
import { cn } from "@/lib/utils";
import { sizeGroupsOf, sizeIndex } from "@/lib/uniform-substitute";

const today = () => new Date().toLocaleDateString("en-CA"); // yyyy-mm-dd theo giờ máy
const vnDate = (iso: string) => new Date(iso).toLocaleDateString("vi-VN");
const fieldCls = "rounded-lg border border-border bg-app px-3 py-1.5 text-sm text-main placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-turquoise/40";
const inputCls = "w-full rounded-lg border border-border bg-app px-3 py-1.5 text-sm text-main placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-turquoise/40";

/** Danh sách phiếu cấp phát sinh + form nhập — năm tài chính theo bộ chọn của trang. */
export function ExtraIssueList({ fiscalYears }: { fiscalYears: number[] }) {
  const [search, setSearch] = useState("");
  const [q, setQ] = useState("");
  const [showCancelled, setShowCancelled] = useState(false);
  const [creating, setCreating] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setQ(search), 300);
    return () => clearTimeout(t);
  }, [search]);
  const { me } = useUniformMe();
  const { rows, isLoading, error, mutate } = useExtraIssues({ fiscalYears, search: q, cancelled: showCancelled });
  const shown = rows;

  return (
    <>
      <div className="space-y-4">
        <div className="overflow-hidden rounded-xl border border-border bg-surface">
          {/* Điện thoại (Thy 05/11/2026): ô tìm rộng hết lên đầu, rồi ô "Hiện phiếu đã huỷ", nút Tạo mới rộng hết. */}
          <div className="flex flex-wrap items-center gap-3 border-b border-border px-5 py-3 max-md:px-4">
            <label className="flex items-center gap-1.5 text-xs text-muted">
              <input type="checkbox" checked={showCancelled} onChange={(e) => setShowCancelled(e.target.checked)} />
              Hiện phiếu đã huỷ
            </label>
            <div className="relative ml-auto w-72 max-w-full max-md:order-first max-md:ml-0 max-md:w-full">
              <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Mã phiếu, sự kiện, người, đơn vị…"
                className={cn(inputCls, "pl-8")}
              />
            </div>
            {me?.isHc && (
              <Button size="sm" className="max-md:h-10 max-md:w-full max-md:justify-center" onClick={() => setCreating(true)}>
                <Plus size={14} className="mr-1 inline" />
                Tạo mới
              </Button>
            )}
          </div>

          {error ? (
            <p className="p-5 text-sm text-red-700">Không tải được danh sách cấp phát sinh.</p>
          ) : isLoading ? (
            <div className="flex justify-center py-16"><Spinner /></div>
          ) : shown.length === 0 ? (
            <EmptyState title="Chưa có phiếu cấp phát sinh" description={me?.isHc ? "Bấm “Tạo mới” để ghi một lần cấp sự kiện hoặc cấp yêu cầu khác." : undefined} />
          ) : (
            <>
            {/*
              Điện thoại (Thy 05/11/2026): mỗi phiếu một thẻ — sự kiện / người sử dụng + loại (hoặc "Đã huỷ") bên phải,
              dòng phụ mã phiếu · ngày cấp, đơn vị, món · size, người yêu cầu, lý do + tệp; "Huỷ phiếu" cuối thẻ.
            */}
            <ul className="divide-y divide-border/60 md:hidden">
              {shown.map((r) => (
                <ExtraRow key={r.id} as="card" row={r} canCancel={!!me?.isHc} onChanged={() => mutate()} />
              ))}
            </ul>
            <div className="overflow-x-auto max-md:hidden">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border bg-app/50 text-xs text-muted">
                    <th className="w-12 py-2.5 pl-4 pr-1 text-center font-medium">STT</th>
                    <th className="px-2.5 py-2.5 text-left font-medium">Phiếu</th>
                    <th className="px-2.5 py-2.5 text-left font-medium">Sự kiện / người sử dụng</th>
                    <th className="px-2.5 py-2.5 text-left font-medium">Đơn vị</th>
                    <th className="px-2.5 py-2.5 text-left font-medium">Loại áo · size</th>
                    <th className="px-2.5 py-2.5 text-left font-medium">Yêu cầu</th>
                    <th className="px-2.5 py-2.5 text-left font-medium">Ngày cấp</th>
                    <th className="px-2.5 py-2.5 text-left font-medium">Lý do</th>
                    <th className="px-4 py-2.5" />
                  </tr>
                </thead>
                <tbody>
                  {shown.map((r, i) => (
                    <ExtraRow key={r.id} stt={i + 1} row={r} canCancel={!!me?.isHc} onChanged={() => mutate()} />
                  ))}
                </tbody>
              </table>
            </div>
            </>
          )}
        </div>
      </div>

      {creating && <ExtraIssueForm onClose={() => setCreating(false)} onSaved={() => { setCreating(false); mutate(); }} />}
    </>
  );
}

function ExtraRow({ stt, row: r, canCancel, onChanged, as = "tr" }: {
  stt?: number;
  row: ExtraIssue;
  canCancel: boolean;
  onChanged: () => void;
  /** "card" = thẻ điện thoại (05/11/2026), cùng thao tác huỷ / xem tệp với dòng bảng. */
  as?: "tr" | "card";
}) {
  const { toast } = useToast();
  const cancelled = !!r.cancelledAt;
  /** Ảnh đang xem trong hộp thoại (bấm "Ảnh N") — null = đóng. */
  const [viewing, setViewing] = useState<number | null>(null);

  async function cancel() {
    let reason = "";
    const ok = await confirmTicket({
      title: `Huỷ phiếu ${r.code}?`,
      body: (
        <div className="space-y-2 text-sm">
          <p>Hàng trong phiếu được trả lại kho: {r.lines.map((l) => itemQty(`${l.item.name}${l.size ? ` ${l.size.code}` : ""}`, l.quantity)).join(", ")}.</p>
          <textarea
            autoFocus
            rows={2}
            placeholder="Lý do huỷ (bắt buộc), vd: nhập nhầm số lượng"
            onChange={(e) => { reason = e.target.value; }}
            className={inputCls}
          />
        </div>
      ),
      confirmLabel: "Huỷ phiếu",
      tone: "danger",
    });
    if (!ok) return;
    if (!reason.trim()) { toast("Huỷ phiếu phải ghi lý do", "error"); return; }
    try {
      await uniformMutate(`/api/uniform/extra-issues/${r.id}/cancel`, { reason }, "POST", ok);
      toast(`Đã huỷ phiếu ${r.code}, hàng đã trả lại kho`, "success");
      onChanged();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Huỷ phiếu thất bại", "error");
    }
  }

  const itemLabels = r.lines.map((l) => itemQty(`${l.item.name}${l.size ? ` ${l.size.code}` : ""}`, l.quantity));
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
    const title = r.eventName ?? r.employeeName ?? KIND_LABEL[r.kind] ?? r.kind;
    return (
      <li className={cn("space-y-1.5 px-4 py-3 text-sm", cancelled && "opacity-60")}>
        <div className="flex items-start justify-between gap-2">
          <span className="min-w-0 font-semibold leading-snug text-main">{title}</span>
          {cancelled ? (
            <span className="shrink-0 rounded-full bg-red-50 px-2 py-0.5 text-[11px] font-medium text-red-700" title={r.cancelReason ?? ""}>Đã huỷ</span>
          ) : (
            <span className="shrink-0 whitespace-nowrap rounded-full bg-app px-2 py-0.5 text-[11px] font-medium text-muted ring-1 ring-inset ring-border">{KIND_LABEL[r.kind] ?? r.kind}</span>
          )}
        </div>
        <p className="text-xs text-muted">
          {r.code} · cấp {vnDate(r.issuedAt)}
          {r.eventName && r.employeeName && <> · {r.employeeName} ({r.employeeCode ?? NO_CODE_LABEL})</>}
          {!r.eventName && r.employeeName && <> · {r.employeeCode ?? NO_CODE_LABEL}{r.employeeOldCode ? ` · cũ ${r.employeeOldCode}` : ""}</>}
        </p>
        <p className="line-clamp-2 text-xs text-main [overflow-wrap:anywhere]" title={r.place}>{r.place}</p>
        {r.recipients.length > 0 && (
          <p className="text-xs text-main">
            <span className="text-muted">Người sử dụng: </span>
            {r.recipients.slice(0, 3).map((p) => p.employeeName).join(", ")}
            {r.recipients.length > 3 && <span className="text-muted"> và {r.recipients.length - 3} người khác</span>}
          </p>
        )}
        {itemLabels.length > 0 && <p className="font-medium text-main">{itemLabels.join(", ")}</p>}
        <p className="text-xs text-muted">Yêu cầu: <span className="text-main">{r.requesterName}</span> · {vnDate(r.requestDate)}</p>
        <div className="text-xs text-muted">
          <span className="line-clamp-3" title={r.reason}>{r.reason}</span>
          {files}
        </div>
        {canCancel && !cancelled && (
          <div className="flex justify-end">
            <button type="button" onClick={cancel} className="whitespace-nowrap rounded-lg px-2 py-1 text-xs font-medium text-red-700 ring-1 ring-inset ring-red-200 hover:bg-red-50">Huỷ phiếu</button>
          </div>
        )}
        {lightbox}
      </li>
    );
  }

  return (
    <tr className={cn("border-b border-border/60 align-top last:border-0", cancelled && "opacity-60")}>
      <td className="py-3 pl-4 pr-1 text-center tabular-nums text-muted">{stt}</td>
      <td className="px-2.5 py-3">
        <span className="block whitespace-nowrap font-medium text-main">{r.code}</span>
        {cancelled && <span className="mt-1 block text-[11px] font-medium text-red-700" title={r.cancelReason ?? ""}>Đã huỷ</span>}
      </td>
      <td className="px-2.5 py-3">
        <span className="mb-0.5 block text-[11px] font-medium uppercase tracking-wide text-muted">{KIND_LABEL[r.kind] ?? r.kind}</span>
        {r.eventName && <span className="block font-medium text-main">{r.eventName}</span>}
        {r.recipients.length > 0 && (
          <span className="block text-xs text-main" title={r.recipients.map(recipientTitle).join("\n")}>
            {r.recipients.slice(0, 3).map((p) => p.employeeName).join(", ")}
            {r.recipients.length > 3 && <span className="text-muted"> và {r.recipients.length - 3} người khác</span>}
          </span>
        )}
        {r.employeeName && (
          <>
            <span className={cn("block", r.eventName ? "text-xs text-main" : "font-medium text-main")}>{r.employeeName}</span>
            <span className="block text-[11px] text-muted">
              {r.employeeCode ?? NO_CODE_LABEL}
              {r.employeeOldCode ? ` · cũ ${r.employeeOldCode}` : ""}
            </span>
          </>
        )}
      </td>
      <td className="max-w-[220px] px-2.5 py-3 text-main"><span className="line-clamp-2" title={r.place}>{r.place}</span></td>
      <td className="px-2.5 py-3 text-muted">
        {r.lines.map((l) => (
          <span key={l.id} className="block whitespace-nowrap leading-snug">{itemQty(`${l.item.name}${l.size ? ` ${l.size.code}` : ""}`, l.quantity)}</span>
        ))}
      </td>
      <td className="px-2.5 py-3 text-xs">
        <span className="block text-main">{r.requesterName}</span>
        <span className="block text-muted">{vnDate(r.requestDate)}</span>
      </td>
      <td className="whitespace-nowrap px-2.5 py-3 text-xs text-main">{vnDate(r.issuedAt)}</td>
      <td className="max-w-[260px] px-2.5 py-3 text-xs text-muted">
        <span className="line-clamp-3" title={r.reason}>{r.reason}</span>
        {files}
      </td>
      <td className="px-4 py-3 text-right">
        {canCancel && !cancelled && (
          <button type="button" onClick={cancel} className="whitespace-nowrap text-xs text-red-700 hover:underline">Huỷ phiếu</button>
        )}
        {lightbox}
      </td>
    </tr>
  );
}

/** "Nguyễn A (EE1) · CTD|… — Thun nam L, Sổ tay" — rê chuột lên người nhận ở danh sách phiếu. */
function recipientTitle(p: ExtraIssue["recipients"][number]) {
  const items = p.items.map((l) => `${l.itemName}${l.sizeCode ? ` ${l.sizeCode}` : ""}${l.quantity > 1 ? ` ×${l.quantity}` : ""}`).join(", ");
  return `${p.employeeName} (${p.employeeCode ?? NO_CODE_LABEL})${p.employeeDepartment ? ` · ${p.employeeDepartment}` : ""}${items ? ` — ${items}` : ""}`;
}

// ─── Form nhập phiếu ─────────────────────────────────────────────────────────

const KIND_LABEL: Record<string, string> = { EVENT: "Cấp sự kiện", EXTRA: "Cấp yêu cầu khác" };

type Line = { key: number; itemId: string; sizeId: string; quantity: number };
type Picked = { employeeKey: string; fullName: string; code: string | null; department: string | null; gender: Gender | null };

function ExtraIssueForm({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const { toast } = useToast();
  const { items } = useUniformItems();
  const { orgs } = useUniformOrgs();
  const activeItems = useMemo(() => items.filter((i) => i.isActive).sort((a, b) => a.sortOrder - b.sortOrder), [items]);
  const orgNames = useMemo(() => new Set(orgs.map((o) => o.name)), [orgs]);
  /** HC chọn loại bằng radio (Thy 22/10/2026) — trước đây tự suy theo ô người sử dụng, dễ tưởng ô đó bắt buộc. */
  const [kind, setKind] = useState<"EVENT" | "EXTRA">("EVENT");
  const [eventName, setEventName] = useState("");
  const [requestDate, setRequestDate] = useState(today());
  const [requesterName, setRequesterName] = useState("");
  const [place, setPlace] = useState("");
  /** Cấp sự kiện: nhiều đơn vị tổ chức (Thy 22/10/2026). Cấp yêu cầu khác dùng `place` (một đơn vị). */
  const [places, setPlaces] = useState<string[]>([]);
  /** Danh sách đơn vị hệ thống tự điền theo người nhận — khác danh sách này nghĩa là HC đã tự sửa. */
  const [placesAuto, setPlacesAuto] = useState<string[] | null>(null);
  const [employee, setEmployee] = useState<Picked | null>(null);
  /** Sự kiện không gắn người — chuyển radio sang Sự kiện thì bỏ người đã chọn khi lưu. */
  const pickedEmployee = kind === "EXTRA" ? employee : null;
  /** Người nhận của Cấp sự kiện — tuỳ chọn, một hay nhiều người. */
  const [recipients, setRecipients] = useState<Picked[]>([]);
  const pickedRecipients = kind === "EVENT" ? recipients : [];
  const [issuedAt, setIssuedAt] = useState(today());
  const [reason, setReason] = useState("");
  const [lines, setLines] = useState<Line[]>([{ key: 1, itemId: "", sizeId: "", quantity: 1 }]);
  /**
   * Cấp sự kiện có người nhận ⇒ cấp THEO NGƯỜI (Thy 22/10/2026): chọn món cho mỗi người một lần, hệ thống ra
   * Thun nam / Thun nữ theo giới tính, mỗi người một size. Dòng món nhập tay lúc này là món thêm ngoài danh sách.
   */
  const garments = useMemo(() => garmentsOf(activeItems), [activeItems]);
  const [alloc, setAlloc] = useState<Allocation>(emptyAllocation);
  useEffect(() => {
    if (garments.length && alloc.rows.length === 0) setAlloc((a) => ({ ...a, rows: [{ key: 1, garmentId: garments[0].id, quantity: 1 }] }));
  }, [garments, alloc.rows.length]);
  const perPerson = kind === "EVENT" && recipients.length > 0;
  const lastSizes = useLastSizes(perPerson ? recipients.map((r) => r.employeeKey) : []);
  const allocation = allocate(perPerson ? recipients : [], alloc, garments, lastSizes);
  /** Theo người: dòng chưa chọn món coi như không có (món thêm là tuỳ chọn). */
  const activeLines = perPerson ? lines.filter((l) => l.itemId) : lines;
  const [photos, setPhotos] = useState<EvidenceState>({ attachments: [] });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  const itemOf = (id: string) => activeItems.find((i) => i.id === id);
  // Size chọn được cả bên món cùng loại khác giới (nữ lấy size Thun nam — 20/10/2026) ⇒ kho trừ món đó.
  const sizeById = useMemo(() => sizeIndex(activeItems), [activeItems]);
  const setLine = (key: number, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  function validate(): string | null {
    if (kind === "EVENT" && !eventName.trim()) return "Chưa nhập tên sự kiện";
    if (kind === "EXTRA" && !employee) return "Cấp yêu cầu khác phải chọn người sử dụng";
    if (!requesterName.trim()) return "Chưa nhập người yêu cầu";
    if (kind === "EVENT" ? places.length === 0 : !place.trim()) return "Chưa nhập phòng ban / site / đơn vị";
    if (!reason.trim()) return "Chưa nhập lý do";
    if (photos.uploading) return "Tệp đính kèm đang tải lên — chờ tải xong rồi lưu";
    if (requestDate > issuedAt) return "Ngày yêu cầu phải trước hoặc bằng ngày cấp";
    if (perPerson) {
      if (allocation.error) return allocation.error;
      if (!activeLines.length && !Object.values(allocation.items).some((x) => x.length)) return "Chưa có món nào để cấp";
    }
    for (const l of activeLines) {
      const it = itemOf(l.itemId);
      if (!it) return "Có dòng chưa chọn loại áo / món";
      if (it.hasSize && !l.sizeId) return `${it.name}: chưa chọn size`;
      if (!(l.quantity >= 1)) return `${it.name}: số lượng phải từ 1`;
    }
    return null;
  }

  async function save() {
    const err = validate();
    if (err) { toast(err, "error"); return; }
    // Tổng trừ kho = món theo người + món nhập tay, gộp theo món · size.
    const totals = new Map<string, { label: string; qty: number }>();
    const addTotal = (itemId: string, sizeId: string | null, qty: number) => {
      const size = sizeId ? sizeById.get(sizeId) : undefined;
      const name = size?.itemName ?? itemOf(itemId)?.name ?? "?";
      const k = `${size?.itemId ?? itemId}|${sizeId ?? ""}`;
      totals.set(k, { label: `${name}${size ? ` ${size.code}` : ""}`, qty: (totals.get(k)?.qty ?? 0) + qty });
    };
    for (const l of Object.values(allocation.items).flat()) addTotal(l.itemId, l.sizeId, l.quantity);
    for (const l of activeLines) addTotal(l.itemId, l.sizeId || null, l.quantity);
    const summary = [...totals.values()].map((t) => itemQty(t.label, t.qty));
    const ok = await confirmTicket({
      title: "Lưu phiếu cấp phát sinh và trừ kho?",
      body: (
        <div className="space-y-1.5 text-sm">
          <p>
            <span className="text-muted">{KIND_LABEL[kind]}: </span>
            {eventName.trim() && <strong>{eventName.trim()}</strong>}
            {eventName.trim() && pickedEmployee && " — "}
            {pickedEmployee && `${pickedEmployee.fullName} (${pickedEmployee.code ?? NO_CODE_LABEL})`}
          </p>
          {pickedRecipients.length > 0 && (
            <p>Người sử dụng ({pickedRecipients.length}): {pickedRecipients.map((r) => r.fullName).join(", ")}</p>
          )}
          <p>{kind === "EVENT" ? places.join("; ") : place} · cấp ngày {new Date(issuedAt).toLocaleDateString("vi-VN")}</p>
          <p>Trừ kho: {summary.join(", ")}</p>
          <p className="text-muted">Không tính vào định mức của nhân viên.</p>
        </div>
      ),
      confirmLabel: "Lưu và trừ kho",
    });
    if (!ok) return;
    setSaving(true);
    try {
      const r = await uniformMutate<{ code: string }>(
        "/api/uniform/extra-issues",
        {
          kind,
          eventName: eventName.trim() || null,
          requestDate,
          requesterName,
          place: kind === "EVENT" ? "" : place,
          places: kind === "EVENT" ? places : undefined,
          employeeKey: pickedEmployee?.employeeKey ?? null,
          recipients: pickedRecipients.length
            ? pickedRecipients.map((r) => ({ employeeKey: r.employeeKey, items: allocation.items[r.employeeKey] ?? [] }))
            : undefined,
          issuedAt,
          reason,
          lines: activeLines.map((l) => ({ itemId: l.itemId, sizeId: l.sizeId || null, quantity: l.quantity })),
          attachments: photos.attachments.length ? photos.attachments : undefined,
          uploadToken: photos.attachments.length ? photos.uploadToken : undefined,
        },
        "POST",
        ok,
      );
      toast(`Đã lưu phiếu ${r.code} và trừ kho`, "success");
      onSaved();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Lưu phiếu thất bại", "error");
    } finally {
      setSaving(false);
    }
  }

  /**
   * Cấp sự kiện (Thy 22/10/2026): chọn người thì các đơn vị của người nhận tự điền vào ô đơn vị.
   * HC đã tự thêm / bỏ đơn vị thì không ghi đè.
   */
  function changeRecipients(next: Picked[]) {
    setRecipients(next);
    if (places.length && JSON.stringify(places) !== JSON.stringify(placesAuto ?? [])) return;
    const depts = [...new Set(next.map((r) => r.department).filter((d): d is string => !!d))];
    setPlaces(depts);
    setPlacesAuto(depts.length ? depts : null);
  }

  /**
   * Bỏ một đơn vị ⇒ bỏ luôn người nhận thuộc đơn vị đó (Thy 29/10/2026 — trước đây người đã chọn
   * vẫn nằm lại). Người chọn bằng tìm cả công ty, không thuộc đơn vị bị bỏ, thì giữ.
   * "Thuộc" so như API tìm người theo đơn vị: trùng tên, hoặc đơn vị con "<đơn vị>|…" / "<đơn vị>_…".
   */
  function changePlaces(next: string[]) {
    const removed = places.filter((p) => !next.includes(p));
    setPlaces(next);
    if (!removed.length) return;
    const keep = recipients.filter(
      (r) => !r.department || !removed.some((p) => inUnit(r.department!, p)) || next.some((p) => inUnit(r.department!, p)),
    );
    if (keep.length === recipients.length) return;
    setRecipients(keep);
    toast(`Đã bỏ ${recipients.length - keep.length} người thuộc ${removed.join(", ")}`, "info");
  }

  /** Lọc gợi ý đơn vị theo khối (Thy 29/10/2026): Văn phòng = phòng ban (dept), Công trường = còn lại. */
  const [orgKhoi, setOrgKhoi] = useState<OrgKhoi>("");
  const orgChoices = useMemo(
    () =>
      orgs
        .filter((o) => !orgKhoi || (orgKhoi === "VP") === o.dept)
        .sort((a, b) => Number(b.dept) - Number(a.dept) || a.name.localeCompare(b.name, "vi")),
    [orgs, orgKhoi],
  );
  const khoiFilter = <OrgKhoiFilter value={orgKhoi} onChange={setOrgKhoi} orgs={orgs} />;

  const placeField = kind === "EVENT" ? (
    <Field label="Phòng ban / site / đơn vị" required full group>
      {khoiFilter}
      <PlacesInput value={places} onChange={changePlaces} orgNames={orgNames} />
    </Field>
  ) : (
    <Field label="Phòng ban / site / đơn vị" required full group>
      {khoiFilter}
      <input value={place} onChange={(e) => setPlace(e.target.value)} list="extra-orgs" maxLength={300} placeholder="Gõ để chọn đơn vị Workday, hoặc nhập tự do" className={inputCls} />
    </Field>
  );

  // Portal ra <body> như Modal chung (05/11/2026): nằm trong khối nội dung có `transform` thì lớp phủ bị thanh
  // điều hướng dưới đáy (điện thoại) đè lên nút Lưu.
  return createPortal(
    // Hộp thoại giữa màn hình (Thy 20/10/2026 — thay khung trượt từ phải).
    // Điện thoại (Thy 05/11/2026): hộp sát mép (p-2), cao gần hết màn; dòng món xếp 2 hàng; nút Đóng / Lưu chia đôi.
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 max-md:p-2">
      <div className="absolute inset-0 bg-black/40" onClick={onClose} aria-hidden="true" />
      <datalist id="extra-orgs">
        {orgChoices.map((o) => <option key={o.id} value={o.name} label={o.dept ? "Văn phòng" : "Công trường"} />)}
      </datalist>
      <div role="dialog" aria-modal="true" aria-label="Tạo phiếu cấp phát sinh" className="relative flex max-h-[90vh] w-full max-w-[760px] flex-col overflow-hidden rounded-2xl border border-border bg-app shadow-2xl max-md:max-h-[calc(100dvh-1rem)]">
        <header className="flex items-center gap-3 border-b border-border bg-surface px-5 py-3 max-md:px-4">
          <h2 className="font-display text-base font-semibold text-main">Tạo phiếu cấp phát sinh</h2>
          <button type="button" onClick={onClose} aria-label="Đóng" className="ml-auto rounded-lg p-1.5 text-muted hover:bg-muted/10 hover:text-main">
            <X size={16} />
          </button>
        </header>

        <div className="flex-1 space-y-4 overflow-y-auto p-5 max-md:p-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <fieldset className="sm:col-span-2">
              <legend className="mb-1.5 text-sm font-medium text-main">Loại phát sinh <span className="text-red-600">*</span></legend>
              <div className="grid gap-2 sm:grid-cols-2">
                {(["EVENT", "EXTRA"] as const).map((k) => (
                  <label
                    key={k}
                    className={cn(
                      "flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm",
                      kind === k ? "border-turquoise-dark bg-turquoise-dark/5" : "border-border hover:bg-muted/5",
                    )}
                  >
                    <input type="radio" name="extra-kind" checked={kind === k} onChange={() => setKind(k)} className="accent-turquoise-dark" />
                    <span className="font-medium text-main">{KIND_LABEL[k]}</span>
                  </label>
                ))}
              </div>
            </fieldset>
            <Field label={kind === "EVENT" ? "Tên sự kiện" : "Trường hợp"} required={kind === "EVENT"} full>
              <input
                value={eventName}
                onChange={(e) => setEventName(e.target.value)}
                maxLength={200}
                placeholder={kind === "EVENT" ? "vd Team building Q4, Lễ khởi công dự án X" : "Tuỳ chọn — vd áo rách, mất áo"}
                className={inputCls}
              />
            </Field>
            {/* Cấp sự kiện: chọn đơn vị trước ⇒ ô người sử dụng lọc sẵn theo đơn vị đó (22/10/2026). */}
            {kind === "EVENT" && placeField}
            {kind === "EVENT" && (
              <Field label="Người sử dụng" full>
                <MultiEmployeePicker value={recipients} onChange={changeRecipients} places={places} orgNames={orgNames} />
              </Field>
            )}
            {kind === "EXTRA" && <Field label="Người sử dụng" required full>
              <EmployeePicker
                value={employee}
                onChange={(p) => {
                  // Đổi người thì đơn vị đổi theo — trừ khi HC đã tự gõ đơn vị khác (Thy 22/10/2026).
                  if (!place.trim() || place === employee?.department) setPlace(p?.department ?? "");
                  setEmployee(p);
                }}
              />
            </Field>}
            <Field label="Ngày yêu cầu" required>
              <input type="date" value={requestDate} max={today()} onChange={(e) => setRequestDate(e.target.value)} className={inputCls} />
            </Field>
            <Field label="Người yêu cầu" required>
              <RequesterInput value={requesterName} onChange={setRequesterName} />
            </Field>
            {kind === "EXTRA" && placeField}
            <Field label="Ngày cấp" required>
              <input type="date" value={issuedAt} max={today()} onChange={(e) => setIssuedAt(e.target.value)} className={inputCls} />
            </Field>
          </div>

          {perPerson && (
            <EventAllocation
              recipients={recipients.map((r) => ({ employeeKey: r.employeeKey, fullName: r.fullName, code: r.code, gender: r.gender }))}
              garments={garments}
              value={alloc}
              onChange={setAlloc}
              lastSizes={lastSizes}
            />
          )}

          <div>
            {perPerson ? (
              <p className="mb-1.5 text-sm font-medium text-main">
                Món thêm ngoài danh sách <span className="font-normal text-muted">· không bắt buộc, vd áo dự phòng</span>
              </p>
            ) : (
              <p className="mb-1.5 text-sm font-medium text-main">Loại áo · size · số lượng <span className="text-red-600">*</span></p>
            )}
            <div className="space-y-2">
              {lines.map((l) => {
                const it = itemOf(l.itemId);
                return (
                  <div key={l.key} className="flex items-center gap-2 max-md:grid max-md:grid-cols-[minmax(0,1fr)_4.5rem_auto] max-md:rounded-lg max-md:border max-md:border-border max-md:p-2">
                    <select value={l.itemId} onChange={(e) => setLine(l.key, { itemId: e.target.value, sizeId: "" })} className={cn(fieldCls, "min-w-0 flex-1 max-md:col-span-3 max-md:h-[34px]")}>
                      <option value="">— Chọn món —</option>
                      {activeItems.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
                    </select>
                    <select
                      value={l.sizeId}
                      onChange={(e) => setLine(l.key, { sizeId: e.target.value })}
                      disabled={!it?.hasSize}
                      className={cn(fieldCls, "w-44 shrink-0 disabled:opacity-50 max-md:h-[34px] max-md:w-full max-md:min-w-0")}
                      aria-label="Size"
                    >
                      <option value="">{it?.hasSize ? "Size" : "—"}</option>
                      {(() => {
                        const groups = it ? sizeGroupsOf(activeItems, it.id) : [];
                        if (groups.length <= 1) return (it?.sizes ?? []).map((s) => <option key={s.id} value={s.id}>{s.code}</option>);
                        return groups.map((g) => (
                          <optgroup key={g.itemId} label={g.substitute ? `Size ${g.itemName.toLowerCase()} (cấp thay)` : g.itemName}>
                            {g.sizes.map((s) => <option key={s.id} value={s.id}>{g.substitute ? `${s.code} · ${g.itemName.toLowerCase()}` : s.code}</option>)}
                          </optgroup>
                        ));
                      })()}
                    </select>
                    <input
                      type="number"
                      min={1}
                      max={999}
                      value={l.quantity}
                      onChange={(e) => setLine(l.key, { quantity: Number(e.target.value) })}
                      className={cn(fieldCls, "w-20 shrink-0 text-center max-md:h-[34px] max-md:w-full")}
                      aria-label="Số lượng"
                    />
                    <button
                      type="button"
                      // Theo người thì món thêm không bắt buộc ⇒ dòng cuối bấm xoá là làm trống dòng.
                      onClick={() => setLines((ls) => (ls.length > 1 ? ls.filter((x) => x.key !== l.key) : [{ ...l, itemId: "", sizeId: "", quantity: 1 }]))}
                      disabled={lines.length === 1 && !perPerson}
                      aria-label="Bỏ dòng"
                      className="rounded-lg p-1.5 text-muted hover:text-red-700 disabled:opacity-30"
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                );
              })}
            </div>
            <button
              type="button"
              onClick={() => setLines((ls) => [...ls, { key: Math.max(...ls.map((x) => x.key)) + 1, itemId: "", sizeId: "", quantity: 1 }])}
              className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-turquoise-dark hover:underline"
            >
              <Plus size={13} /> Thêm món
            </button>
          </div>

          <Field label="Lý do" required full>
            <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2} maxLength={1000} placeholder="vd Áo rách do công việc, đã thu hồi áo cũ / phát áo cho đội tham gia sự kiện" className={inputCls} />
          </Field>
          <Field label="Đính kèm" full>
            <EvidencePhotos value={photos} onChange={setPhotos} accent="turquoise" allowPdf />
          </Field>
        </div>

        <footer className="flex items-center justify-end gap-2 border-t border-border bg-surface px-5 py-3 max-md:px-4">
          <Button variant="ghost" size="sm" className="max-md:h-10 max-md:flex-1 max-md:justify-center" onClick={onClose}>Đóng</Button>
          <Button size="sm" className="max-md:h-10 max-md:flex-[2] max-md:justify-center max-md:whitespace-nowrap" onClick={save} disabled={saving || !!photos.uploading}>
            {saving ? "Đang lưu…" : photos.uploading ? "Đang tải tệp…" : "Lưu và trừ kho"}
          </Button>
        </footer>
      </div>
    </div>,
    document.body,
  );
}

function Field({ label, required, full, hint, group, children }: {
  label: string;
  required?: boolean;
  full?: boolean;
  hint?: string;
  /** Nhiều nút / ô bên trong ⇒ dùng div, tránh bấm chữ tiêu đề lại kích hoạt nút đầu tiên. */
  group?: boolean;
  children: React.ReactNode;
}) {
  const Tag = group ? "div" : "label";
  return (
    <Tag className={cn("block", full && "sm:col-span-2")}>
      <span className="mb-1 block text-sm font-medium text-main">
        {label} {required && <span className="text-red-600">*</span>}
        {hint && <span className="font-normal text-muted"> · {hint}</span>}
      </span>
      {children}
    </Tag>
  );
}

function EmployeePicker({ value, onChange }: { value: Picked | null; onChange: (p: Picked | null) => void }) {
  if (value) {
    return (
      <div className="flex items-center gap-2 rounded-lg border border-border bg-surface px-3 py-1.5 text-sm">
        <span className="font-medium text-main">{value.fullName}</span>
        <span className="text-xs text-muted">{value.code ?? NO_CODE_LABEL}{value.department ? ` · ${value.department}` : ""}</span>
        <button type="button" onClick={() => onChange(null)} aria-label="Chọn người khác" className="ml-auto text-muted hover:text-main"><X size={14} /></button>
      </div>
    );
  }
  return <EmployeeSearch onPick={onChange} />;
}

/**
 * Người nhận của Cấp sự kiện (Thy 22/10/2026): không bắt buộc, chọn một hay nhiều người.
 * Không có ô lọc riêng (Thy 22/10/2026 — trùng ô đơn vị của phiếu): bấm vào ô mà chưa gõ ⇒ hiện người của
 * đơn vị phiếu (có "Chọn tất cả"); gõ tên / MSNV / email ⇒ tìm cả công ty, mỗi dòng kèm đơn vị của người đó.
 */
function MultiEmployeePicker({ value, onChange, places, orgNames }: {
  value: Picked[];
  onChange: (v: Picked[]) => void;
  places: string[];
  orgNames: Set<string>;
}) {
  const picked = new Set(value.map((p) => p.employeeKey));
  const deptFilter = places.filter((p) => orgNames.has(p));

  return (
    <div className="space-y-1.5">
      {value.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          {value.map((p) => (
            <span key={p.employeeKey} title={p.department ?? undefined} className="inline-flex items-center gap-1 rounded-full border border-border bg-surface py-0.5 pl-2.5 pr-1 text-xs">
              <span className="font-medium text-main">{p.fullName}</span>
              <span className="text-muted">{p.code ?? NO_CODE_LABEL}</span>
              <button
                type="button"
                onClick={() => onChange(value.filter((x) => x.employeeKey !== p.employeeKey))}
                aria-label={`Bỏ ${p.fullName}`}
                className="rounded-full p-0.5 text-muted hover:bg-muted/10 hover:text-main"
              >
                <X size={12} />
              </button>
            </span>
          ))}
          {value.length > 1 && (
            <button type="button" onClick={() => onChange([])} className="text-xs text-muted hover:text-red-700 hover:underline">
              Bỏ hết ({value.length})
            </button>
          )}
        </div>
      )}
      <EmployeeSearch
        exclude={picked}
        departments={deptFilter}
        clearOnPick
        onPick={(p) => onChange([...value, p])}
        onPickAll={(ps) => onChange([...value, ...ps])}
      />
    </div>
  );
}

/** Phòng ban của nhân viên nằm trong đơn vị `unit` — cùng luật lọc của API tìm nhân viên theo đơn vị. */
const inUnit = (dept: string, unit: string) => {
  const d = dept.trim();
  const u = unit.trim();
  return d === u || d.startsWith(`${u}|`) || d.startsWith(`${u}_`);
};

type OrgKhoi = "" | "VP" | "SITE";

/** Nút lọc gợi ý đơn vị theo khối — kèm số đơn vị mỗi khối. */
function OrgKhoiFilter({ value, onChange, orgs }: { value: OrgKhoi; onChange: (v: OrgKhoi) => void; orgs: UniformOrgOption[] }) {
  const vp = orgs.filter((o) => o.dept).length;
  const opts: { v: OrgKhoi; label: string; n: number }[] = [
    { v: "", label: "Tất cả", n: orgs.length },
    { v: "VP", label: "Khối văn phòng", n: vp },
    { v: "SITE", label: "Công trường", n: orgs.length - vp },
  ];
  return (
    // Điện thoại (Thy 05/11/2026): ba nút chia đều bề ngang, "Khối văn phòng" ghi gọn "Văn phòng".
    <div role="radiogroup" aria-label="Lọc đơn vị theo khối" className="mb-1.5 inline-flex rounded-lg border border-border bg-app p-0.5 text-xs max-md:grid max-md:w-full max-md:grid-cols-3">
      {opts.map((o) => (
        <button
          key={o.v}
          type="button"
          role="radio"
          aria-checked={value === o.v}
          onClick={() => onChange(o.v)}
          className={cn(
            "rounded-md px-2.5 py-1 font-medium transition-colors max-md:whitespace-nowrap max-md:px-1 max-md:text-[11px]",
            value === o.v ? "bg-surface text-main shadow-sm" : "text-muted hover:text-main",
          )}
        >
          {o.v === "VP" ? <><span className="max-md:hidden">{o.label}</span><span className="md:hidden">Văn phòng</span></> : o.label}{" "}
          <span className="tabular-nums text-muted">{o.n}</span>
        </button>
      ))}
    </div>
  );
}

/** Đơn vị tổ chức của Cấp sự kiện — chọn nhiều (Thy 22/10/2026): chọn từ danh sách Workday hoặc gõ tự do rồi Enter. */
function PlacesInput({ value, onChange, orgNames }: { value: string[]; onChange: (v: string[]) => void; orgNames: Set<string> }) {
  const [text, setText] = useState("");
  const add = (raw: string) => {
    const v = raw.trim();
    if (v && !value.includes(v)) onChange([...value, v]);
    setText("");
  };
  return (
    <div className="space-y-1.5">
      {value.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          {value.map((p) => (
            <span key={p} className="inline-flex max-w-full items-center gap-1 rounded-full border border-border bg-surface py-0.5 pl-2.5 pr-1 text-xs">
              <span className="truncate font-medium text-main" title={p}>{p}</span>
              <button
                type="button"
                onClick={() => onChange(value.filter((x) => x !== p))}
                aria-label={`Bỏ đơn vị ${p}`}
                className="shrink-0 rounded-full p-0.5 text-muted hover:bg-muted/10 hover:text-main"
              >
                <X size={12} />
              </button>
            </span>
          ))}
        </div>
      )}
      <input
        value={text}
        list="extra-orgs"
        maxLength={300}
        // Chọn một dòng trong danh sách Workday ⇒ thêm ngay; gõ tự do ⇒ Enter (hoặc rời ô) để thêm.
        onChange={(e) => (orgNames.has(e.target.value) ? add(e.target.value) : setText(e.target.value))}
        onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(text); } }}
        onBlur={() => add(text)}
        placeholder={value.length ? "Thêm đơn vị khác…" : "Gõ để chọn đơn vị Workday, hoặc nhập tự do rồi Enter"}
        className={inputCls}
      />
    </div>
  );
}

const toPicked = (e: { employeeKey: string; fullName: string; code: string | null; department: string | null; gender?: Gender | null }): Picked =>
  ({ employeeKey: e.employeeKey, fullName: e.fullName, code: e.code, department: e.department, gender: e.gender ?? null });

/**
 * Ô gõ tìm nhân viên Workday (tên · MSNV · email) — dùng chung cho chọn một người và chọn nhiều người.
 * Có `departments` ⇒ bấm vào là hiện người của các đơn vị đó (tối đa 100); gõ từ 2 ký tự ⇒ tìm cả công ty.
 */
function EmployeeSearch({ onPick, onPickAll, exclude, clearOnPick, departments }: {
  onPick: (p: Picked) => void;
  onPickAll?: (ps: Picked[]) => void;
  exclude?: Set<string>;
  clearOnPick?: boolean;
  departments?: string[];
}) {
  const [input, setInput] = useState("");
  const [term, setTerm] = useState("");
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setTerm(input), 250);
    return () => clearTimeout(t);
  }, [input]);
  const searching = term.trim().length >= 2;
  // Đang gõ ⇒ tìm cả công ty (chọn được người phòng khác); chưa gõ ⇒ liệt kê người của đơn vị phiếu.
  const listDept = !searching && !!departments?.length;
  const { results, isLoading } = useEmployeeSearch(searching ? term : "", { departments: listDept ? departments : [], enabled: open });
  const shown = exclude?.size ? results.filter((e) => !exclude.has(e.employeeKey)) : results;
  const listing = open && (searching || listDept);

  return (
    <div className="relative">
      <input
        value={input}
        onChange={(e) => { setInput(e.target.value); setOpen(true); }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        placeholder={departments?.length ? "Bấm để chọn người của đơn vị trên, hoặc gõ tên / MSNV / email" : "Gõ tên, MSNV hoặc email"}
        className={inputCls}
      />
      {listing && (
        <ul className="absolute left-0 right-0 top-full z-10 mt-1 max-h-72 overflow-y-auto rounded-lg border border-border bg-surface py-1 shadow-lg">
          {isLoading ? (
            <li className="px-3 py-2 text-xs text-muted">Đang tìm…</li>
          ) : shown.length === 0 ? (
            <li className="px-3 py-2 text-xs text-muted">
              {term.trim() ? `Không tìm thấy nhân viên khớp “${term.trim()}”` : "Không còn ai trong đơn vị này để chọn"}
            </li>
          ) : (
            <>
              {onPickAll && listDept && shown.length > 1 && (
                <li
                  onMouseDown={(ev) => { ev.preventDefault(); onPickAll(shown.map(toPicked)); setInput(""); setTerm(""); }}
                  className="cursor-pointer border-b border-border/60 px-3 py-2 text-xs font-medium text-turquoise-dark hover:bg-turquoise/10"
                >
                  Chọn tất cả {shown.length} người{results.length >= 100 ? " đang hiện" : ""}
                </li>
              )}
              {shown.slice(0, listDept ? 100 : 12).map((e) => (
                <li
                  key={e.employeeKey}
                  onMouseDown={(ev) => {
                    ev.preventDefault();
                    onPick(toPicked(e));
                    if (clearOnPick) { setInput(""); setTerm(""); } else setOpen(false);
                  }}
                  className="cursor-pointer px-3 py-2 hover:bg-turquoise/10"
                >
                  <span className="text-sm font-medium text-main">{e.fullName}</span>{" "}
                  <span className="text-xs text-muted">{e.code ?? NO_CODE_LABEL}</span>
                  {e.department && <span className="block truncate text-[11px] text-muted">{e.department}</span>}
                </li>
              ))}
              {results.length >= 100 && <li className="px-3 py-2 text-[11px] text-muted">Hiện tối đa 100 người — gõ tên để lọc thêm.</li>}
            </>
          )}
        </ul>
      )}
    </div>
  );
}

/**
 * Người yêu cầu (Thy 22/10/2026): gõ ⇒ danh sách gợi ý NHƯ ô Người sử dụng (tên · MSNV · đơn vị). Chọn thì điền
 * họ tên; vẫn gõ tự do được (người ngoài Workday, vd đối tác / ban tổ chức sự kiện).
 */
function RequesterInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [term, setTerm] = useState("");
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setTerm(value), 250);
    return () => clearTimeout(t);
  }, [value]);
  const { results, isLoading } = useEmployeeSearch(open ? term : "");
  return (
    <div className="relative">
      <input
        value={value}
        onChange={(e) => { onChange(e.target.value); setOpen(true); }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        maxLength={200}
        placeholder="Gõ tên, MSNV hoặc email"
        className={inputCls}
      />
      {open && term.trim().length >= 2 && (
        <ul className="absolute left-0 right-0 top-full z-10 mt-1 max-h-72 overflow-y-auto rounded-lg border border-border bg-surface py-1 shadow-lg">
          {isLoading ? (
            <li className="px-3 py-2 text-xs text-muted">Đang tìm…</li>
          ) : results.length === 0 ? (
            <li className="px-3 py-2 text-xs text-muted">Không có trên Workday — giữ tên đã gõ</li>
          ) : (
            results.slice(0, 12).map((e) => (
              <li
                key={e.employeeKey}
                onMouseDown={(ev) => {
                  ev.preventDefault();
                  onChange(e.fullName);
                  setOpen(false);
                }}
                className="cursor-pointer px-3 py-2 hover:bg-turquoise/10"
              >
                <span className="text-sm font-medium text-main">{e.fullName}</span>{" "}
                <span className="text-xs text-muted">{e.code ?? NO_CODE_LABEL}</span>
                {e.department && <span className="block truncate text-[11px] text-muted">{e.department}</span>}
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  );
}
