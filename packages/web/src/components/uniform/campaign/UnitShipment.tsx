"use client";
/**
 * Phần NHẬN HÀNG trên màn đơn vị (thư ký) — Thy 03–04/11/2026.
 * HC gửi hàng ⇒ thư ký đối chiếu, bấm Xác nhận đã nhận hàng. CHỈ SAU KHI xác nhận (Thy 05/11) mới
 * Báo vấn đề (sai size / thiếu / lỗi may) hoặc Trả hàng về HC (người nghỉ việc, không nhận, chuyển đơn vị) ⇒ phiếu trả CDT-… chờ HC nhận lại.
 */
import { useState } from "react";
import { ChevronRight } from "lucide-react";
import useSWR from "swr";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { CONFIRMED_IN_DIALOG, confirmTicket } from "@/components/ui/confirm";
import { fetcher } from "@/lib/fetcher";
import { cn } from "@/lib/utils";
import { API, FORM_LABEL, SizeChip, campaignCall, dmy, inputCls, type CampaignItem, type SheetPerson } from "./shared";
import { ReceiptModal, ReceiptThumbs, type ReceiptFile } from "./Receipts";

interface Shipment {
  campaignStatus: string; eta: string | null; supplierName: string | null; orderedAt: string | null;
  shipStatus: string | null; omCode: string | null; shippedAt: string | null; receivedAt: string | null;
  shipIssues: { name: string; kind: string; size?: string | null; form: string; oldSize: string | null; doc?: string; state: "OPEN" | "WAIT_BACK" | "DONE" }[] | null;
  docs: { id: string; code: string; type: string; reasonLabel: string | null; status: string; recipient: string | null; at: string; doneAt: string | null; lines: { itemId: string; form: string; size: string; qty: number; pending: boolean; employeeName: string | null; reason: string | null }[] }[];
  timeline: TlItem[];
  deliveryAddress?: string | null;
  receipts?: ReceiptFile[];
}
interface TlItem {
  at: string; side: "HC" | "UNIT" | "SYSTEM"; by: string | null; email?: string | null; title: string; code?: string | null;
  lines?: { name: string | null; form: string; size: string; qty?: number; note?: string | null; state?: string }[];
  status?: { text: string; tone: "wait" | "you" | "done" | "bad" } | null;
}
const KIND: Record<string, string> = { SIZE: "Không vừa, cần đổi sang", SHORT: "Thiếu hàng", DEFECT: "Lỗi may" };
const REASONS = ["Nghỉ việc trước khi phát", "Không nhận", "Chuyển đơn vị khác", "Lý do khác (tự ghi)"];

export function UnitShipment({ cid, uid, items, people, canAct, onChanged, onShowList }: { cid: string; uid: string; items: CampaignItem[]; people: SheetPerson[]; canAct: boolean; onChanged?: () => void; onShowList?: () => void }) {
  const { toast } = useToast();
  const { data, mutate } = useSWR<{ data: Shipment }>(`${API}/${cid}/units/${uid}/shipment`, fetcher);
  const [issueMode, setIssueMode] = useState(false);
  const [issues, setIssues] = useState<Record<string, { kind: string; size: string }>>({});
  const [returning, setReturning] = useState(false);
  const [receipt, setReceipt] = useState<"confirm" | "add" | null>(null);
  const s = data?.data;
  if (!s || !["ORDERED"].includes(s.campaignStatus)) return null;
  const sized = items.filter((i) => i.sizeKind !== "NONE");
  const receivers = people.filter((p) => !p.lockedBy && !p.declined);
  const total = receivers.reduce((a, p) => a + items.reduce((b, it) => b + (it.sizeKind === "NONE" || p.choices[it.id]?.size ? (p.choices[it.id]?.extraQty && p.choices[it.id]?.extraDecision === "APPROVED" ? p.choices[it.id]!.extraQty! : 1) : 0), 0), 0);

  const openIssues = (s?.shipIssues ?? []).filter((i) => i.state === "OPEN");
  const received = !!s.receivedAt; // đã xác nhận nhận hàng ⇒ mới được báo vấn đề / trả hàng
  const legacyIssue = s.shipStatus === "ISSUE" && !received; // báo vấn đề trước khi xác nhận (luồng cũ, trước 05/11)
  async function confirmAll() {
    const list = Object.entries(issues).map(([k, v]) => { const [employeeKey, itemId] = k.split("§"); return { employeeKey, itemId, kind: v.kind, size: v.size || null }; });
    const noSize = list.filter((x) => x.kind === "SIZE" && !x.size).length;
    if (noSize) return toast(`Còn ${noSize} người báo không vừa chưa chọn size cần đổi sang`, "error");
    // Xác nhận nhận hàng ⇒ hộp chụp / chọn ảnh chứng từ ký nhận, bắt buộc ≥ 1 ảnh (Thy 09/11/2026).
    if (!list.length) return setReceipt("confirm");
    const ok = await confirmTicket(list.length ? {
      title: `Gửi báo P.HC ${list.length} vấn đề?`,
      body: "P.HC nhận email và xử lý (đổi size từ tồn, thay áo lỗi, xuất bù). Tiến độ từng vấn đề hiện trong khung Nhận hàng.",
      confirmLabel: "Gửi báo P.HC",
    } : {
      // Thiết kế lại (Thy 05/11): không doạ "không sửa được" — nói rõ lô hàng nào và sau khi xác nhận còn làm được gì.
      title: "Xác nhận đơn vị đã nhận hàng?",
      body: (
        <div className="space-y-3">
          <div className="rounded-lg bg-app px-3 py-2">
            <div className="font-medium">{legacyIssue ? "Lô hàng P.HC gửi, kể cả áo đổi size / áo thay" : `Lô hàng P.HC gửi · ${total} cái`}</div>
            <div className="text-xs text-muted">Ngày gửi {dmy(s?.shippedAt ?? null)}{s?.omCode ? ` · mã OM ${s.omCode}` : ""}</div>
          </div>
          <div>
            <div className="mb-1">Sau khi xác nhận, nếu cần bạn vẫn làm được:</div>
            <ul className="list-disc space-y-0.5 pl-5">
              <li><b>Báo vấn đề</b>: áo không vừa, thiếu hoặc lỗi may. P.HC đổi size hoặc gửi bù.</li>
              <li><b>Trả hàng về P.HC</b>: người nghỉ việc, không nhận hoặc chuyển đơn vị.</li>
            </ul>
          </div>
        </div>
      ),
      confirmLabel: "Xác nhận đã nhận hàng",
    });
    if (!ok) return;
    try {
      await campaignCall(`${API}/${cid}/units/${uid}/confirm`, { issues: list }, "POST", ok);
      toast(list.length ? "Đã gửi báo P.HC" : "Đã xác nhận nhận hàng", "success");
      setIssueMode(false); setIssues({}); mutate(); onChanged?.(); // thanh bước trên đầu trang đổi ngay, không cần F5 (Thy 05/11)
    } catch (e) { toast(e instanceof Error ? e.message : "Lỗi", "error"); }
  }

  const fs = (form: string, size: string) => `${FORM_LABEL[form] ?? ""} ${size}`.trim();
  // VIỆC CỦA ĐƠN VỊ (Thy 05/11): gom mọi việc thư ký còn phải làm vào một chỗ, thay vì rải trong từng phiếu.
  // "Bạn cần" CHỈ là việc phải bấm trên app; phiếu đã gửi thì là "Đang chờ HC" (Thy 05/11 — thư ký đã lập phiếu trả rồi).
  const todos: React.ReactNode[] = [];
  const waits: string[] = [];
  // Chỉ rõ danh sách nào để đối chiếu (Thy 23/11/2026): bảng "Danh sách nhận hàng" bên dưới = file Excel kèm email.
  if (s.shipStatus === "SENT") todos.push(<>Đối chiếu <b>{total} cái</b> theo{" "}
    {onShowList ? <button type="button" onClick={onShowList} className="font-medium text-turquoise-dark underline">Danh sách nhận hàng</button> : "Danh sách nhận hàng"}{" "}
    bên dưới (cùng nội dung với file Excel đính kèm email P.HC phân bổ hàng) rồi bấm Xác nhận đã nhận hàng. Áo không vừa, thiếu hoặc lỗi may thì xác nhận trước, sau đó bấm Báo vấn đề. Quá 7 ngày không bấm, hệ thống tự xác nhận.</>);
  if (legacyIssue && openIssues.length === 0) todos.push("P.HC đã xử lý hết vấn đề. Khi đã cầm đủ áo (kể cả áo đổi / áo thay), bấm Xác nhận đã nhận hàng.");
  for (const i of s.shipIssues ?? []) if (i.state === "WAIT_BACK") waits.push(`Đổi size cho ${i.name} (${i.doc}): P.HC chờ nhận lại áo cũ ${fs(i.form, i.oldSize ?? "")}.`);
  for (const d of s.docs) {
    if (d.type !== "RETURN") continue;
    const n = d.lines.filter((l) => l.pending).reduce((a, l) => a + l.qty, 0);
    if (d.status === "SENT") waits.push(`Phiếu trả ${d.code} (${n} áo) đã gửi P.HC, chờ P.HC nhận lại áo.`);
    if (d.status === "SHORT") todos.push(`P.HC báo chưa nhận đủ áo của phiếu ${d.code}: kiểm lại và gửi bổ sung.`);
  }
  if (s.shipStatus === "ISSUE" && openIssues.length > 0) waits.unshift(`P.HC đang xử lý ${openIssues.length} vấn đề đã báo (đổi size, gửi áo thay, xuất bù).`);

  const head = !s.shipStatus
    ? { tone: "sky", text: <><b>Hàng đang vận chuyển.</b> P.HC đã gửi đơn đặt hàng cho nhà cung cấp{s.orderedAt ? ` ngày ${dmy(s.orderedAt)}` : ""}{s.eta ? `, NCC hẹn giao ${dmy(s.eta)}` : ""}. Khi HC gửi hàng về đơn vị, bạn nhận email.</> }
    : s.shipStatus === "SENT" ? { tone: "sky", text: <><b>P.HC đã gửi {total} cái về đơn vị ngày {dmy(s.shippedAt)}</b>{s.omCode ? ` · mã OM ${s.omCode}` : ""}. Chờ đơn vị xác nhận đã nhận.</> }
    : legacyIssue ? { tone: "amber", text: <><b>Đã báo P.HC vấn đề, chưa xác nhận nhận hàng.</b> Lô P.HC gửi ngày {dmy(s.shippedAt)}{s.omCode ? ` · mã OM ${s.omCode}` : ""}.</> }
    : s.shipStatus === "ISSUE" ? { tone: "amber", text: <><b>Đã nhận hàng ngày {dmy(s.receivedAt)}, đang báo HC vấn đề.</b> Lô P.HC gửi ngày {dmy(s.shippedAt)}{s.omCode ? ` · mã OM ${s.omCode}` : ""}.</> }
    : { tone: "green", text: <><b>Đã nhận hàng ngày {dmy(s.receivedAt)}.</b> Lô P.HC gửi ngày {dmy(s.shippedAt)}{s.omCode ? ` · mã OM ${s.omCode}` : ""}.{todos.length === 0 && waits.length === 0 ? " Không còn việc gì cần làm." : ""}</> };
  const toneCls: Record<string, string> = { sky: "border-l-sky-500", amber: "border-l-amber-500", green: "border-l-emerald-500" };

  return (
    <section className="space-y-3 rounded-xl border border-border bg-surface p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">Nhận hàng</h3>
        {/* Sau khi xác nhận nhận hàng mới báo vấn đề / trả hàng (Thy 05/11). */}
        {canAct && received && !issueMode && (
          <div className="flex gap-2">
            <Button size="sm" variant="secondary" onClick={() => setIssueMode(true)}>{s.shipStatus === "ISSUE" ? "Báo thêm vấn đề" : "Báo vấn đề"}</Button>
            <Button size="sm" variant="secondary" onClick={() => setReturning(true)}>Trả hàng về P.HC</Button>
          </div>
        )}
      </div>
      {/* Gọn (Thy 05/11): MỘT khung = trạng thái + việc còn phải làm; lịch sử thu gọn ở cuối. */}
      <div className={cn("space-y-1.5 rounded-lg border border-border border-l-4 bg-app/40 px-3 py-2.5 text-sm", toneCls[head.tone])}>
        <p>{head.text}</p>
        {waits.length > 0 && (
          <div>
            <span className="font-semibold">Đang chờ P.HC:</span>
            <ul className="mt-0.5 list-disc space-y-0.5 pl-5 text-muted">{waits.map((t, k) => <li key={k}>{t}</li>)}</ul>
          </div>
        )}
        {todos.length > 0 && (
          <div className="text-sm">
            <span className="font-semibold">{canAct ? "Bạn cần:" : "Đơn vị cần:"}</span>
            <ul className="mt-0.5 list-disc space-y-0.5 pl-5">{todos.map((t, k) => <li key={k}>{t}</li>)}</ul>
          </div>
        )}
      </div>
      {issueMode && (
        <div className="space-y-2">
            <div className="space-y-1 rounded-lg border border-border p-3">
              <p className="text-xs text-muted">Chọn người có vấn đề, loại vấn đề và size cần đổi.</p>
              <div className="max-h-72 space-y-1 overflow-y-auto">
                {receivers.flatMap((p) => sized.map((it) => {
                  const c = p.choices[it.id];
                  if (!c?.size) return null;
                  const k = `${p.employeeKey}§${it.id}`;
                  const v = issues[k];
                  return (
                    <div key={k} className={cn("flex flex-wrap items-center gap-2 rounded px-2 py-1 text-sm", v && "bg-red-50")}>
                      <label className="flex min-w-[220px] items-center gap-2"><input type="checkbox" checked={!!v} onChange={(e) => setIssues((m) => { const n = { ...m }; if (e.target.checked) n[k] = { kind: "SIZE", size: "" }; else delete n[k]; return n; })} />{p.name} <span className="text-xs text-muted">{FORM_LABEL[c.form ?? ""]} {c.size}{sized.length > 1 ? ` · ${it.name}` : ""}</span></label>
                      {v && <>
                        <select className={cn(inputCls, "text-xs")} value={v.kind} onChange={(e) => setIssues((m) => ({ ...m, [k]: { ...v, kind: e.target.value } }))}>{Object.entries(KIND).map(([a, b]) => <option key={a} value={a}>{b}</option>)}</select>
                        {v.kind === "SIZE" && <select className={cn(inputCls, "text-xs")} value={v.size} onChange={(e) => setIssues((m) => ({ ...m, [k]: { ...v, size: e.target.value } }))}><option value="">Size đổi</option>{(c.form === "NU" ? it.sizesNu : c.form === "UNI" ? it.sizesUni : it.sizesNam).filter((z) => z !== c.size).map((z) => <option key={z} value={z}>{z}</option>)}</select>}
                      </>}
                    </div>
                  );
                }))}
              </div>
            </div>
            <div className="flex justify-end gap-2"><Button variant="secondary" onClick={() => { setIssueMode(false); setIssues({}); }}>Huỷ</Button><Button onClick={confirmAll} disabled={!Object.keys(issues).length}>Gửi báo P.HC</Button></div>
        </div>
      )}
      {s.shipStatus && (
        <div className="flex flex-wrap items-center justify-end gap-2">
          {/* File danh sách nhận hàng của đơn vị — cũng đính kèm email "P.HC đã phân bổ hàng" (Thy 23/11/2026). */}
          <a href={`${API}/${cid}/units/${uid}/receive-list.xlsx`} className="inline-flex items-center gap-2 rounded-lg border border-border px-3 py-1.5 text-sm font-medium text-main hover:bg-app max-md:w-full max-md:justify-center">
            <span className="rounded bg-emerald-700 px-1.5 py-0.5 text-[10px] font-bold text-white">XLSX</span> Tải danh sách nhận hàng
          </a>
          {canAct && (s.shipStatus === "SENT" || legacyIssue) && (
            <Button className="max-md:w-full" onClick={confirmAll} disabled={openIssues.length > 0} title={openIssues.length ? `Còn ${openIssues.length} vấn đề P.HC chưa xử lý` : undefined}>Xác nhận đã nhận hàng</Button>
          )}
        </div>
      )}
      {/* Ảnh chứng từ ký nhận (Thy 09/11/2026). Chụp trong hộp Xác nhận; CÓ ẢNH RỒI LÀ KHOÁ — chỉ xem.
          Đơn vị hệ thống tự xác nhận (chưa có ảnh) mới có nút "Bổ sung chứng từ", lưu một lần là khoá. */}
      {s.shipStatus && ((s.receipts?.length ?? 0) > 0 || (canAct && received)) && (
        <div className="space-y-2 rounded-lg border border-border p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-sm font-semibold">Chứng từ ký nhận</h4>
            {canAct && received && !(s.receipts?.length) && <Button size="sm" variant="secondary" onClick={() => setReceipt("add")}>Bổ sung chứng từ</Button>}
          </div>
          {(s.receipts?.length ?? 0) > 0
            ? <ReceiptThumbs cid={cid} files={s.receipts!} />
            : <p className="text-xs text-muted">Hệ thống tự xác nhận nhận hàng nên chưa có ảnh. Chụp giấy ký nhận và bấm Bổ sung chứng từ (bổ sung một lần).</p>}
        </div>
      )}
      {s.timeline.length > 0 && <History items={s.timeline} />}
      {receipt && (
        <ReceiptModal cid={cid} uid={uid} mode={receipt} existing={s.receipts ?? []}
          summary={receipt === "confirm" ? (
            <div className="space-y-2">
              <div className="rounded-lg bg-app px-3 py-2">
                <div className="font-medium">{legacyIssue ? "Lô hàng P.HC gửi, kể cả áo đổi size / áo thay" : `Lô hàng P.HC gửi · ${total} cái`}</div>
                <div className="text-xs text-muted">Ngày gửi {dmy(s.shippedAt ?? null)}{s.omCode ? ` · mã OM ${s.omCode}` : ""}</div>
              </div>
              <p className="text-xs text-muted">Sau khi xác nhận vẫn Báo vấn đề (không vừa, thiếu, lỗi may) hoặc Trả hàng về HC được.</p>
            </div>
          ) : undefined}
          onClose={() => setReceipt(null)} onDone={() => { setReceipt(null); mutate(); onChanged?.(); }} />
      )}
      {returning && <ReturnModal cid={cid} uid={uid} items={sized.length ? sized : items} people={receivers} onClose={() => setReturning(false)} onDone={() => { setReturning(false); mutate(); onChanged?.(); }} />}
    </section>
  );
}

const SIDE: Record<TlItem["side"], string> = { HC: "P.HC", UNIT: "Thư ký", SYSTEM: "Hệ thống" };
const DOT: Record<string, string> = { wait: "bg-amber-500", you: "bg-amber-500", done: "bg-emerald-500", bad: "bg-red-500" };

/** Lịch sử nhận hàng — thu gọn mặc định, mở ra là bảng gọn: ngày · ai làm · việc · trạng thái (mới nhất ở trên). */
function History({ items }: { items: TlItem[] }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="border-t border-border pt-2">
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="flex items-center gap-1 text-sm text-muted hover:text-main">
        <ChevronRight size={15} className={cn("transition-transform", open && "rotate-90")} /> Lịch sử nhận hàng
      </button>
      {open && (
        <div className="mt-2 overflow-x-auto">
          <table className="m-cards w-full text-sm">
            <thead><tr className="border-b border-border text-left text-xs text-muted">
              <th className="py-1.5 pr-4 font-medium">Ngày</th><th className="py-1.5 pr-4 font-medium">Người làm</th><th className="py-1.5 pr-4 font-medium">Nội dung</th><th className="py-1.5 font-medium">Trạng thái</th>
            </tr></thead>
            <tbody>{items.map((t, k) => (
              <tr key={k} className="border-b border-border/60 align-top last:border-0">
                <td className="m-full whitespace-nowrap py-2 pr-4 tabular-nums">{new Date(t.at).toLocaleDateString("vi-VN")}<span className="ml-1.5 text-xs text-muted">{new Date(t.at).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })}</span></td>
                <td className="m-full whitespace-nowrap py-2 pr-4" title={SIDE[t.side]}><span className="font-medium">{t.side !== "SYSTEM" && t.by ? t.by : SIDE[t.side]}</span>{t.side !== "SYSTEM" && t.email && <div className="text-xs text-muted">{t.email}</div>}</td>
                <td className="m-full py-2 pr-4">
                  {t.title}{t.code && <span className="ml-1.5 tabular-nums text-muted">{t.code}</span>}
                  {t.lines?.map((l, i) => (
                    <div key={i} className="text-xs text-muted">{[l.name, `${FORM_LABEL[l.form] ?? ""} ${l.size}`.trim(), l.note, l.state].filter(Boolean).join(" · ")}</div>
                  ))}
                </td>
                <td className="whitespace-nowrap py-2 text-xs">{t.status && <span className="inline-flex items-center gap-1.5"><span className={cn("h-1.5 w-1.5 rounded-full", DOT[t.status.tone])} />{t.status.text}</span>}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function ReturnModal({ cid, uid, items, people, onClose, onDone }: { cid: string; uid: string; items: CampaignItem[]; people: SheetPerson[]; onClose: () => void; onDone: () => void }) {
  const { toast } = useToast();
  const [pick, setPick] = useState<Record<string, { why: string; other: string }>>({});
  const [busy, setBusy] = useState(false);
  const it = items[0];
  const rows = Object.entries(pick);
  async function send() {
    const bad = rows.find(([, v]) => v.why === REASONS[3] && !v.other.trim());
    if (bad) return toast("Cần ghi lý do để P.HC biết", "error");
    setBusy(true);
    try {
      const r = await campaignCall<{ code: string }>(`${API}/${cid}/units/${uid}/return-slip`, { rows: rows.map(([k, v]) => ({ employeeKey: k, itemId: it.id, reason: v.why === REASONS[3] ? v.other : v.why })) }, "POST", CONFIRMED_IN_DIALOG);
      toast(`Đã gửi phiếu trả ${r.code}. Gửi áo về P.HC kèm mã phiếu.`, "success");
      onDone();
    } catch (e) { toast(e instanceof Error ? e.message : "Lỗi", "error"); } finally { setBusy(false); }
  }
  return (
    <Modal open onClose={onClose} title="Trả hàng về P.HC" maxWidthClass="max-w-3xl">
      <div className="space-y-3 text-sm">
        <p className="text-xs text-muted">Chọn người không dùng tới áo. Áo trả về vào tồn kế hoạch để P.HC cấp cho người khác.</p>
        <div className="max-h-80 overflow-y-auto">
          <table className="w-full text-sm"><tbody>{people.filter((p) => p.choices[it.id]?.size || it.sizeKind === "NONE").map((p) => {
            const v = pick[p.employeeKey];
            const c = p.choices[it.id];
            return (
              <tr key={p.employeeKey} className={cn("border-b border-border/60", v && "bg-amber-50 dark:bg-amber-900/20")}>
                <td className="w-8 py-1.5"><input type="checkbox" aria-label={`Trả áo của ${p.name}`} checked={!!v} onChange={(e) => setPick((m) => { const n = { ...m }; if (e.target.checked) n[p.employeeKey] = { why: REASONS[0], other: "" }; else delete n[p.employeeKey]; return n; })} /></td>
                <td className="py-1.5">{p.name}<div className="text-xs text-muted">{p.code ?? "Ngoài Workday"}</div></td>
                <td className="py-1.5 text-xs">{c?.size ? `${FORM_LABEL[c.form ?? ""]} ${c.size}` : "1 cái"}</td>
                <td className="py-1.5">{v && <div className="flex flex-wrap gap-1"><select className={cn(inputCls, "text-xs")} value={v.why} onChange={(e) => setPick((m) => ({ ...m, [p.employeeKey]: { ...v, why: e.target.value } }))}>{REASONS.map((r) => <option key={r}>{r}</option>)}</select>{v.why === REASONS[3] && <input className={cn(inputCls, "w-48 text-xs")} autoFocus placeholder="Ghi lý do" value={v.other} onChange={(e) => setPick((m) => ({ ...m, [p.employeeKey]: { ...v, other: e.target.value } }))} />}</div>}</td>
              </tr>
            );
          })}</tbody></table>
        </div>
        <p className="rounded-lg bg-app p-2 text-xs">Chỉ trả áo còn mới, chưa giặt, còn nhãn. Gửi áo về P.HC kèm mã phiếu. Tồn kế hoạch chỉ cộng khi P.HC nhận lại hàng. Áo sai size thì không dùng phiếu này — báo P.HC để đổi size.</p>
        <div className="flex justify-end gap-2"><Button variant="secondary" onClick={onClose}>Huỷ</Button><Button disabled={busy || !rows.length} onClick={send}>Gửi phiếu trả ({rows.length})</Button></div>
      </div>
    </Modal>
  );
}
