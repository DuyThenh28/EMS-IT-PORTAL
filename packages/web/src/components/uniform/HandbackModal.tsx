"use client";
/**
 * CHUYỂN GIAO / TRẢ KHO / GIỮ LẠI — đồ của nhân viên nghỉ việc chưa dùng (Thy 18/11/2026, thay bản 02/11).
 *
 * Người nhận hàng là thư ký, nên món P.HC đã giao tới thư ký là thư ký đang cầm — chưa bấm Đã nhận vẫn chuyển được.
 * Một lần gửi: tick món của MỘT HAY NHIỀU người trong yêu cầu; mỗi món chọn nơi đến:
 *   - Chuyển cho [người nhận]: xong ngay, không chờ P.HC. Người nhận đã có yêu cầu chờ cấp cùng món ⇒ tự giảm.
 *   - Trả kho: gửi hàng về Hành chính, P.HC nhận lại thì nhập kho.
 *   - Giữ lại: chưa có người nhận ⇒ hiện ở "Đồ đang giữ" để chuyển / trả sau.
 * Chỉ đồ CHƯA GIẶT, CÒN NGUYÊN TAG.
 */
import { useMemo, useState } from "react";
import { PackageOpen, Search, X } from "lucide-react";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { useEmployeeSearch, useEntitlement } from "@/hooks/useUniform";
import { cn } from "@/lib/utils";
import { NO_CODE_LABEL, handbackAvailable, type UniformRequestLine } from "@/types/uniform";

const inputCls =
  "rounded-lg border border-border bg-app px-2.5 py-1.5 text-sm text-main focus:outline-none focus:ring-2 focus:ring-turquoise/40";

const REASONS = ["Nghỉ việc, không nhận", "Không đi làm, chưa sử dụng", "Nghỉ việc, chưa sử dụng"];

export type HandoverAction = "TRANSFER" | "RETURN" | "HOLD";

export interface HandbackDraft {
  items: { lineId: string; quantity: number; action: HandoverAction; toEmployeeKey: string | null }[];
  reason: string;
  unwornConfirmed: boolean;
  /** Trả kho: mã OM + ngày gửi hàng về P.HC (bắt buộc khi có món trả kho — 18/11/2026). */
  returnOmCode: string | null;
  returnShipDate: string | null;
}

type Recipient = { employeeKey: string; fullName: string; code: string | null; department: string | null };
/** Nơi đến của một món: "PICK" (chuyển cho người khác, CHƯA chọn ai) | "RETURN" | "HOLD" | khoá nhân viên nhận. */
type Dest = string;
type Pick = { qty: number; dest: Dest };

/** Size THỰC đang ở tay nhân viên (HC đổi lúc chốt) — không phải size đăng ký. */
const sizeOf = (l: UniformRequestLine) => l.actualSize?.code ?? l.size?.code ?? null;
const itemNameOf = (l: UniformRequestLine) => (l.actualSize?.item && l.actualSize.itemId !== l.itemId ? l.actualSize.item.name : l.item.name);
/** Món tính vào định mức người nhận (cấp thay khác giới ⇒ món thực). */
const physicalItemId = (l: UniformRequestLine) => l.actualSize?.itemId ?? l.itemId;
const heldOf = (l: UniformRequestLine) => (l.handbacks ?? []).filter((h) => h.status === "HELD").reduce((s, h) => s + h.quantity, 0);

export function HandbackModal({
  open,
  lines,
  busy,
  initialLineIds,
  onClose,
  onSubmit,
}: {
  open: boolean;
  /** Dòng P.HC đã giao (chưa / đã nhận) còn số chuyển / trả được. */
  lines: UniformRequestLine[];
  busy: boolean;
  /** Tick sẵn các dòng này (vd mở từ "Đồ đang giữ"). */
  initialLineIds?: string[];
  onClose: () => void;
  onSubmit: (draft: HandbackDraft, summary: { title: string; body: React.ReactNode; wide: boolean; confirmLabel: string }) => void;
}) {
  const people = useMemo(() => {
    const map = new Map<string, { name: string; code: string | null; lines: UniformRequestLine[] }>();
    for (const l of lines) {
      const p = map.get(l.employeeKey) ?? { name: l.employeeName, code: l.employeeCode, lines: [] };
      p.lines.push(l);
      map.set(l.employeeKey, p);
    }
    return [...map.entries()].map(([key, v]) => ({ key, ...v }));
  }, [lines]);

  const [pick, setPick] = useState<Record<string, Pick>>(() =>
    Object.fromEntries(
      lines
        .filter((l) => initialLineIds?.includes(l.id) || (!initialLineIds?.length && people.length === 1))
        .map((l) => [l.id, { qty: initialLineIds?.length ? Math.max(heldOf(l), 1) : handbackAvailable(l), dest: "PICK" }]),
    ),
  );
  const [recipients, setRecipients] = useState<Recipient[]>([]);
  const [reason, setReason] = useState(REASONS[0]);
  const [returnOmCode, setReturnOmCode] = useState("");
  const [returnShipDate, setReturnShipDate] = useState("");

  const picked = lines.filter((l) => pick[l.id]);
  const totalQty = picked.reduce((s, l) => s + pick[l.id].qty, 0);
  const destName = (d: Dest) => (d === "RETURN" ? "Trả kho" : d === "HOLD" ? "Giữ lại" : recipients.find((r) => r.employeeKey === d)?.fullName ?? "—");
  const hasReturn = picked.some((l) => pick[l.id].dest === "RETURN");

  function toggle(l: UniformRequestLine, on: boolean) {
    setPick((prev) => {
      const next = { ...prev };
      // Mặc định "Chuyển cho người khác": có người nhận rồi thì chọn sẵn người đầu tiên, chưa có thì hiện ô tìm.
      if (on) next[l.id] = { qty: handbackAvailable(l), dest: recipients.find((r) => r.employeeKey !== l.employeeKey)?.employeeKey ?? "PICK" };
      else delete next[l.id];
      return next;
    });
  }

  /** Chọn người nhận cho một món đang "PICK" — các món khác còn "PICK" (không phải của chính người này) cũng nhận luôn. */
  function pickRecipient(lineId: string, r: Recipient) {
    setRecipients((prev) => (prev.some((x) => x.employeeKey === r.employeeKey) ? prev : [...prev, r]));
    setPick((prev) => Object.fromEntries(Object.entries(prev).map(([id, p]) => {
      const l = lines.find((x) => x.id === id);
      return [id, id === lineId || (p.dest === "PICK" && l?.employeeKey !== r.employeeKey) ? { ...p, dest: r.employeeKey } : p];
    })));
  }

  function removeRecipient(key: string) {
    setRecipients((prev) => prev.filter((r) => r.employeeKey !== key));
    setPick((prev) => Object.fromEntries(Object.entries(prev).map(([id, p]) => [id, p.dest === key ? { ...p, dest: "PICK" } : p])));
  }

  const selfTransfer = picked.find((l) => pick[l.id].dest === l.employeeKey);
  const noRecipient = picked.find((l) => pick[l.id].dest === "PICK");
  const missing =
    picked.length === 0 ? "Tick ít nhất một món"
      : noRecipient ? `Chọn người nhận cho ${itemNameOf(noRecipient)} của ${noRecipient.employeeName}`
      : selfTransfer ? `${selfTransfer.employeeName}: người nhận trùng người trả`
      : hasReturn && (!returnOmCode.trim() || !returnShipDate) ? "Trả kho: nhập mã OM và ngày gửi hàng về P.HC"
        : !reason.trim() ? "Ghi lý do"
          : null;

  function close() {
    onClose();
  }

  function submit() {
    if (missing) return;
    const items = picked.map((l) => {
      const d = pick[l.id].dest;
      const action: HandoverAction = d === "RETURN" ? "RETURN" : d === "HOLD" ? "HOLD" : "TRANSFER";
      return { lineId: l.id, quantity: pick[l.id].qty, action, toEmployeeKey: action === "TRANSFER" ? d : null };
    });
    const groups = new Map<Dest, UniformRequestLine[]>();
    for (const l of picked) groups.set(pick[l.id].dest, [...(groups.get(pick[l.id].dest) ?? []), l]);
    const order = [...groups.keys()].sort((a, b) => (a === "HOLD" ? 1 : a === "RETURN" ? 0.5 : 0) - (b === "HOLD" ? 1 : b === "RETURN" ? 0.5 : 0));
    const hasTransfer = items.some((i) => i.action === "TRANSFER");
    const hasHold = items.some((i) => i.action === "HOLD");
    const body = (
      <div className="space-y-3 text-sm">
        <div className="overflow-hidden rounded-lg border border-border">
          <table className="w-full">
            <thead className="bg-app">
              <tr className="text-xs text-muted">
                <th className="px-3 py-1.5 text-left font-medium">Của</th>
                <th className="px-3 py-1.5 text-left font-medium">Loại áo</th>
                <th className="px-3 py-1.5 text-left font-medium">Size</th>
                <th className="px-3 py-1.5 text-right font-medium">SL</th>
              </tr>
            </thead>
            <tbody>
              {order.map((d) => (
                <FragmentRows key={d} title={d === "RETURN" ? "Trả về kho Hành chính" : d === "HOLD" ? "Giữ lại — chưa có người nhận" : `Chuyển cho ${destName(d)}`} rows={groups.get(d)!} pick={pick} />
              ))}
              <tr className="border-t border-border bg-app/50 font-semibold">
                <td className="px-3 py-1.5 text-main" colSpan={3}>Tổng cộng</td>
                <td className="px-3 py-1.5 text-right tabular-nums text-main">{totalQty}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p className="text-muted">Lý do: <span className="text-main">{reason.trim()}</span></p>
        <ul className="list-disc space-y-1 pl-5 text-muted">
          {hasTransfer && <li><strong className="text-main">Chuyển giao xong ngay</strong>, không chờ P.HC: người nhận được tính đã nhận, người nghỉ giảm tương ứng. Bạn giao thẳng hàng cho người nhận.</li>}
          {hasTransfer && <li>Người nhận đã có yêu cầu <strong className="text-main">chờ cấp cùng món</strong> thì yêu cầu đó tự giảm đúng số vừa nhận.</li>}
          {hasReturn && <li>Trả kho: gửi hàng về Hành chính ngày <strong className="text-main">{returnShipDate.split("-").reverse().join("/")}</strong>, mã OM <strong className="text-main">{returnOmCode.trim()}</strong> — P.HC nhận lại, kiểm còn tag rồi nhập kho. Yêu cầu hiện trạng thái <strong className="text-main">Trả hàng</strong>.</li>}
          {hasHold && <li>Giữ lại: hiện ở khung <strong className="text-main">Đồ đang giữ</strong> trên trang Yêu cầu đồng phục onboard để chuyển / trả sau.</li>}
        </ul>
      </div>
    );
    onSubmit(
      { items, reason: reason.trim(), unwornConfirmed: true, returnOmCode: hasReturn ? returnOmCode.trim() : null, returnShipDate: hasReturn ? returnShipDate : null },
      { title: `Xác nhận chuyển giao / trả kho ${totalQty} món?`, body, wide: true, confirmLabel: hasTransfer ? "Chuyển giao" : hasReturn ? "Báo trả kho" : "Giữ lại" },
    );
  }

  return (
    <Modal open={open} onClose={busy ? () => {} : close} title="Chuyển giao / trả kho" maxWidthClass="max-w-3xl">
      <div className="space-y-4">
        <p className="text-sm text-muted">
          Nhân viên <strong className="text-main">nghỉ việc / không nhận</strong> mà đồ chưa dùng: chuyển cho nhân viên khác (xong ngay), trả về kho
          hoặc giữ lại chờ người nhận. Tick món của một hay nhiều người, rồi chọn cách xử lý từng món.
        </p>

        <div className="max-h-[22rem] overflow-auto rounded-lg border border-border">
          <table className="w-full text-sm">
            <thead className="sticky top-0 z-[1] bg-app">
              <tr className="text-xs text-muted">
                <th className="w-9 px-2 py-2"><span className="sr-only">Chọn</span></th>
                <th className="px-2 py-2 text-left font-medium">Loại áo</th>
                <th className="px-2 py-2 text-left font-medium max-md:hidden">Size</th>
                <th className="px-2 py-2 text-right font-medium">Đang có</th>
                <th className="px-2 py-2 text-center font-medium">SL</th>
                <th className="px-2 py-2 text-left font-medium max-md:hidden">Xử lý</th>
              </tr>
            </thead>
            <tbody>
              {people.map((p) => {
                const all = p.lines.every((l) => pick[l.id]);
                return (
                  <PersonRows key={p.key}>
                    <tr className="border-t border-border bg-app/40">
                      <td className="px-2 py-1.5 text-center">
                        <input type="checkbox" aria-label={`Chọn hết đồ của ${p.name}`} checked={all} onChange={(e) => p.lines.forEach((l) => toggle(l, e.target.checked))} />
                      </td>
                      <td colSpan={5} className="px-2 py-1.5 text-xs max-md:col-span-3">
                        <span className="font-semibold text-main">{p.name}</span> <span className="text-muted">{p.code ?? NO_CODE_LABEL}</span>
                      </td>
                    </tr>
                    {p.lines.map((l) => {
                      const max = handbackAvailable(l);
                      const cur = pick[l.id];
                      const held = heldOf(l);
                      const destSelect = (
                        <select
                                disabled={!cur}
                                value={cur?.dest ?? ""}
                                onChange={(e) => setPick((prev) => ({ ...prev, [l.id]: { ...prev[l.id], dest: e.target.value } }))}
                                aria-label={`Xử lý ${itemNameOf(l)} của ${p.name}`}
                                className={cn(inputCls, "w-full min-w-[11rem] py-1 disabled:opacity-40", cur && (cur.dest === l.employeeKey || cur.dest === "PICK") && "border-amber-400")}
                              >
                                {!cur && <option value="">—</option>}
                                <option value="PICK">Chuyển cho người khác…</option>
                                {recipients.filter((r) => r.employeeKey !== l.employeeKey).map((r) => (
                                  <option key={r.employeeKey} value={r.employeeKey}>→ {r.fullName}</option>
                                ))}
                                <option value="RETURN">Trả về kho P.HC</option>
                                <option value="HOLD">Giữ lại, chưa có người nhận</option>
                              </select>
                      );
                      return (
                        <PersonRows key={l.id}>
                        <tr className={cn("border-t border-border/60", !cur && "text-muted")}>
                          <td className="px-2 py-1.5 text-center">
                            <input type="checkbox" aria-label={`Chọn ${itemNameOf(l)} của ${p.name}`} checked={!!cur} onChange={(e) => toggle(l, e.target.checked)} />
                          </td>
                          <td className="px-2 py-1.5">
                            {itemNameOf(l)}
                            {sizeOf(l) && <span className="md:hidden"> · {sizeOf(l)}</span>}
                            {/* Điện thoại: ô Xử lý xuống dưới tên món — không vuốt ngang. */}
                            {cur && <div className="mt-1 md:hidden">{destSelect}</div>}
                          </td>
                          <td className="px-2 py-1.5 max-md:hidden">{sizeOf(l) ?? "—"}</td>
                          <td className="px-2 py-1.5 text-right tabular-nums">
                            {max}
                            {held > 0 && <span className="block text-[11px] text-amber-700">đang giữ {held}</span>}
                          </td>
                          <td className="px-2 py-1.5 text-center">
                            <input
                              type="number"
                              min={1}
                              max={max}
                              disabled={!cur}
                              value={cur ? cur.qty : ""}
                              onChange={(e) => setPick((prev) => ({ ...prev, [l.id]: { ...prev[l.id], qty: Math.max(1, Math.min(max, Number(e.target.value) || 1)) } }))}
                              aria-label={`Số ${itemNameOf(l)} của ${p.name}`}
                              className={cn(inputCls, "w-14 py-1 text-center disabled:opacity-40")}
                            />
                            {/* Không xử lý hết (Thy 18/11/2026): phần còn lại vẫn tính là nhân viên đã nhận — nói rõ. */}
                            {cur && cur.qty < max && (
                              <span className="mt-0.5 block whitespace-nowrap text-[11px] text-amber-700" title="Phần không tick vẫn tính là nhân viên đã nhận. Muốn đưa vào Đồ đang giữ thì tăng số lượng hoặc xử lý lần sau.">
                                còn {max - cur.qty} ở NV
                              </span>
                            )}
                          </td>
                          <td className="px-2 py-1.5 max-md:hidden">
                            {destSelect}
                          </td>
                        </tr>
                        {cur?.dest === "PICK" && (
                          <tr key={`${l.id}-pick`} className="bg-amber-50/50 dark:bg-amber-950/20">
                            <td className="px-2 pb-2" />
                            <td colSpan={5} className="px-2 pb-2 max-md:col-span-3">
                              <p className="mb-1 text-[11px] font-medium text-amber-800 dark:text-amber-200">Người nhận {itemNameOf(l)} (bắt buộc)</p>
                              <RecipientSearch exclude={[l.employeeKey]} onPick={(r) => pickRecipient(l.id, r)} />
                            </td>
                          </tr>
                        )}
                        </PersonRows>
                      );
                    })}
                  </PersonRows>
                );
              })}
            </tbody>
          </table>
        </div>

        {hasReturn && (
          <div className="grid gap-2 rounded-lg border border-border bg-app/40 p-3 sm:grid-cols-2">
            <p className="text-xs font-medium text-muted sm:col-span-2">Trả về kho P.HC — gửi hàng bằng phiếu nào, ngày nào (bắt buộc)</p>
            <label className="block">
              <span className="mb-1 block text-xs text-muted">Mã OM</span>
              <input value={returnOmCode} onChange={(e) => setReturnOmCode(e.target.value)} maxLength={40} placeholder="VD: OM-12345" className={cn(inputCls, "w-full")} />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs text-muted">Ngày gửi hàng về</span>
              <input type="date" value={returnShipDate} onChange={(e) => setReturnShipDate(e.target.value)} className={cn(inputCls, "w-full")} />
            </label>
          </div>
        )}

        {recipients.length > 0 && (
        <div>
          <span className="mb-1 block text-xs font-medium text-muted">Người nhận — định mức còn được nhận</span>
          {recipients.length > 0 && (
            <div className="mb-2 space-y-1.5">
              {recipients.map((r) => (
                <RecipientCard
                  key={r.employeeKey}
                  recipient={r}
                  wants={picked.filter((l) => pick[l.id].dest === r.employeeKey).map((l) => ({ itemId: physicalItemId(l), itemName: itemNameOf(l), quantity: pick[l.id].qty }))}
                  onRemove={() => removeRecipient(r.employeeKey)}
                />
              ))}
            </div>
          )}
        </div>
        )}

        <label className="block">
          <span className="mb-1 block text-xs font-medium text-muted">Lý do</span>
          <input list="handback-reasons" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} className={cn(inputCls, "w-full")} />
          <datalist id="handback-reasons">
            {REASONS.map((r) => <option key={r} value={r} />)}
          </datalist>
        </label>

        <div className="flex flex-wrap items-center justify-end gap-2">
          {missing && <span className="mr-auto text-xs text-muted">{missing}</span>}
          <Button variant="ghost" size="sm" disabled={busy} onClick={close}>Đóng</Button>
          <Button size="sm" loading={busy} disabled={!!missing} onClick={submit} title={missing ?? undefined}>
            <PackageOpen size={14} className="mr-1 inline" />
            Xác nhận{totalQty > 0 ? ` (${totalQty} món)` : ""}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

function PersonRows({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}

function FragmentRows({ title, rows, pick }: { title: string; rows: UniformRequestLine[]; pick: Record<string, Pick> }) {
  return (
    <>
      <tr className="border-t border-border bg-app/40">
        <td colSpan={4} className="px-3 py-1.5 text-xs font-semibold text-main">{title}</td>
      </tr>
      {rows.map((l) => (
        <tr key={l.id} className="border-t border-border/60">
          <td className="px-3 py-1.5 text-main">{l.employeeName}</td>
          <td className="px-3 py-1.5">{itemNameOf(l)}</td>
          <td className="px-3 py-1.5">{sizeOf(l) ?? "—"}</td>
          <td className="px-3 py-1.5 text-right tabular-nums">{pick[l.id].qty}</td>
        </tr>
      ))}
    </>
  );
}

/** Người nhận + định mức còn được nhận các món đang chuyển cho họ (kể cả phần sẽ tự giảm từ yêu cầu đang chờ). */
function RecipientCard({ recipient, wants, onRemove }: { recipient: Recipient; wants: { itemId: string; itemName: string; quantity: number }[]; onRemove: () => void }) {
  const { entitlement, isLoading } = useEntitlement(recipient.employeeKey);
  const byItem = new Map<string, { itemName: string; quantity: number }>();
  for (const w of wants) byItem.set(w.itemId, { itemName: w.itemName, quantity: (byItem.get(w.itemId)?.quantity ?? 0) + w.quantity });
  return (
    <div className="rounded-lg border border-border bg-surface px-3 py-2 text-sm">
      <div className="flex items-center gap-2">
        <span className="font-medium text-main">{recipient.fullName}</span>
        <span className="text-xs text-muted">{recipient.code ?? NO_CODE_LABEL}{recipient.department ? ` · ${recipient.department}` : ""}</span>
        <button type="button" onClick={onRemove} aria-label={`Bỏ ${recipient.fullName}`} className="ml-auto text-muted hover:text-main"><X size={14} /></button>
      </div>
      <div className="mt-1 text-xs text-muted">
        {isLoading ? "Đang tải định mức…" : entitlement?.blocked ? (
          <span className="text-red-700">{entitlement.blocked.message}</span>
        ) : byItem.size === 0 ? "Chưa chọn món nào cho người này" : (
          [...byItem.entries()].map(([itemId, w]) => {
            const row = entitlement?.perItem.find((r) => r.itemId === itemId);
            if (!row) return <span key={itemId} className="mr-3 text-red-700">{w.itemName}: không có định mức</span>;
            const free = Math.max(row.remaining, 0);
            const ok = w.quantity <= free + row.pending;
            return (
              <span key={itemId} className={cn("mr-3 inline-block", !ok && "font-medium text-red-700")}>
                {w.itemName}: nhận {w.quantity} · còn được {free}
                {row.pending > 0 && w.quantity > free ? ` · yêu cầu đang chờ tự giảm ${Math.min(w.quantity - free, row.pending)}` : ""}
                {!ok && " — vượt định mức"}
              </span>
            );
          })
        )}
      </div>
    </div>
  );
}

function RecipientSearch({ exclude, onPick }: { exclude: string[]; onPick: (r: Recipient) => void }) {
  const [term, setTerm] = useState("");
  const { results, isLoading } = useEmployeeSearch(term);
  const rows = useMemo(() => results.filter((r) => !exclude.includes(r.employeeKey)).slice(0, 8), [results, exclude]);
  return (
    <div className="relative">
      <Search size={14} className="pointer-events-none absolute left-2.5 top-2.5 text-muted" />
      <input
        value={term}
        onChange={(e) => setTerm(e.target.value)}
        placeholder="Gõ tên, MSNV hoặc email người nhận (ít nhất 2 ký tự)"
        className={cn(inputCls, "w-full pl-8")}
      />
      {term.trim().length >= 2 && (
        <ul className="mt-1 max-h-56 overflow-y-auto rounded-lg border border-border bg-surface text-sm">
          {isLoading && rows.length === 0 && <li className="px-3 py-2 text-muted">Đang tìm…</li>}
          {!isLoading && rows.length === 0 && <li className="px-3 py-2 text-muted">Không thấy ai trong phạm vi của bạn</li>}
          {rows.map((r) => (
            <li key={r.employeeKey}>
              <button
                type="button"
                onClick={() => { onPick({ employeeKey: r.employeeKey, fullName: r.fullName, code: r.code, department: r.department ?? null }); setTerm(""); }}
                className="flex w-full items-baseline gap-2 px-3 py-1.5 text-left hover:bg-app"
              >
                <span className="font-medium text-main">{r.fullName}</span>
                <span className="text-xs text-muted">{r.code ?? NO_CODE_LABEL}{r.department ? ` · ${r.department}` : ""}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
