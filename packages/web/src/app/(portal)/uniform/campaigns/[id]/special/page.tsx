"use client";
/**
 * CẤP ĐẶC BIỆT TỪ TỒN KẾ HOẠCH (Thy 23/11/2026) — một trang cho cả P.HC lẫn thư ký.
 *   · Thư ký: "Đề nghị cấp đặc biệt" (người · áo · size · lý do) → chờ P.HC duyệt; rút lại được khi chưa xử lý.
 *     Áo về ⇒ "Xác nhận đã nhận" + bắt buộc ảnh chứng từ ký nhận.
 *   · P.HC: Duyệt (được đổi sang size khác còn dư) / Từ chối kèm lý do; tự tạo "Cấp đặc biệt" cho lãnh đạo /
 *     người bất kỳ — gửi qua thư ký đơn vị (app tự tìm) hoặc nhận trực tiếp tại P.HC (người ở trụ sở).
 *   · Size chỉ tính TỒN DƯ (tồn còn − áo đã giữ cho đơn vị chưa gửi hàng). Hết ⇒ chọn size khác hoặc từ chối.
 * Máy tính: bảng. Điện thoại: mỗi lượt một thẻ, nút tự xuống dòng (không vuốt ngang).
 */
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import useSWR from "swr";
import { ArrowLeft, Plus } from "lucide-react";
import { TopBar } from "@/components/layout/TopBar";
import { Spinner } from "@/components/ui/Spinner";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { CONFIRMED_IN_DIALOG, confirmTicket } from "@/components/ui/confirm";
import { useEmployeeSearch, useSecretaryLookup } from "@/hooks/useUniform";
import { fetcher } from "@/lib/fetcher";
import { cn } from "@/lib/utils";
import { ReceiptModal, ReceiptThumbs, type ReceiptFile } from "@/components/uniform/campaign/Receipts";
import { API, FORM_LABEL, campaignCall, dmy, formsOf, inputCls, sizesOf, type CampaignItem, type Form } from "@/components/uniform/campaign/shared";
import { GuideButton } from "@/components/uniform/guide/GuideDock";

interface Row {
  id: string; code: string; status: string; source: "SECRETARY" | "HC"; delivery: "SITE" | "HC";
  employeeKey: string | null; employeeCode: string | null; employeeName: string; employeeDept: string | null;
  itemId: string; itemName: string; form: string; size: string; qty: number; reason: string;
  unitId: string | null; unitName: string | null; secretaryName: string | null; requestedByName: string | null; createdAt: string;
  decidedAt: string | null; decidedByName: string | null; decisionNote: string | null; requestedSize: string | null; docCode: string | null;
  receivedAt: string | null; receivedByName: string | null; receipts: ReceiptFile[]; canConfirm: boolean; canWithdraw: boolean;
}
interface Data {
  campaign: { id: string; code: string; name: string; status: string; receivedAt: string | null };
  items: CampaignItem[]; isHc: boolean; myUnits: { id: string; name: string }[]; units: { id: string; name: string; secretaryName: string | null }[];
  spare: Record<string, number>; rows: Row[];
}

const STATUS: Record<string, [string, string]> = {
  REQUESTED: ["Chờ P.HC duyệt", "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200"],
  SENT: ["Đang gửi — chờ xác nhận nhận", "bg-sky-100 text-sky-800 dark:bg-sky-900/40 dark:text-sky-200"],
  RECEIVED: ["Đã nhận", "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200"],
  REJECTED: ["P.HC từ chối", "bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-200"],
  WITHDRAWN: ["Thư ký đã rút", "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300"],
  CANCELLED: ["Đã huỷ", "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300"],
};
const Pill = ({ s }: { s: string }) => <span className={cn("inline-block rounded-full px-2 py-0.5 text-xs font-medium", STATUS[s]?.[1])}>{STATUS[s]?.[0] ?? s}</span>;
const sizeText = (form: string, size: string) => `${form ? `${FORM_LABEL[form]} ` : ""}${size}`.trim();
const ACTIVE = ["REQUESTED", "SENT"];

export default function SpecialPage() {
  const { id } = useParams<{ id: string }>();
  const unitFromLink = useSearchParams().get("unit");
  const { toast } = useToast();
  const { data, error, isLoading, mutate } = useSWR<{ data: Data }>(`${API}/${id}/special`, fetcher);
  const [tab, setTab] = useState<"todo" | "all">("todo");
  const [creating, setCreating] = useState(false);
  const [approving, setApproving] = useState<Row | null>(null);
  const [noting, setNoting] = useState<{ row: Row; kind: "reject" | "cancel" } | null>(null);
  const [receipt, setReceipt] = useState<Row | null>(null);
  const d = data?.data;
  // Mở từ nút "Đề nghị cấp đặc biệt" ở trang đơn vị ⇒ mở luôn hộp đề nghị, CHỈ MỘT LẦN (Thy 23/11/2026: trước đây gửi
  // xong danh sách tải lại ⇒ hộp tự mở lại, trông như không đóng). Mở xong bỏ ?unit= khỏi đường dẫn.
  const autoOpened = useRef(false);
  useEffect(() => {
    if (autoOpened.current || !unitFromLink || !d) return;
    autoOpened.current = true;
    if (!d.isHc && d.myUnits.length && d.campaign.receivedAt) setCreating(true);
    window.history.replaceState(null, "", window.location.pathname);
  }, [unitFromLink, d]);

  if (isLoading) return <><TopBar title="Cấp đặc biệt" /><div className="flex justify-center py-16"><Spinner /></div></>;
  if (error || !d) return <><TopBar title="Cấp đặc biệt" /><p className="m-6 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">{error?.message ?? "Không mở được trang."}</p></>;

  const hc = d.isHc;
  const canCreate = !!d.campaign.receivedAt && (hc || d.myUnits.length > 0);
  const todo = d.rows.filter((r) => ACTIVE.includes(r.status));
  const rows = tab === "todo" ? todo : d.rows;
  const refresh = () => mutate();

  async function withdraw(r: Row) {
    const ok = await confirmTicket({ title: `Rút đề nghị ${r.code}?`, body: `Đề nghị cấp ${r.itemName} ${sizeText(r.form, r.size)} cho ${r.employeeName} sẽ bị rút, P.HC không cần xử lý nữa.`, confirmLabel: "Rút đề nghị", tone: "danger" });
    if (!ok) return;
    try { await campaignCall(`${API}/${id}/special/${r.id}/withdraw`, {}, "POST", ok); toast("Đã rút đề nghị", "success"); refresh(); }
    catch (e) { toast(e instanceof Error ? e.message : "Lỗi", "error"); }
  }

  /** Nút thao tác của một lượt — dùng chung cho bảng và thẻ. */
  const actions = (r: Row) => (
    <div className="flex flex-wrap gap-1.5">
      {hc && r.status === "REQUESTED" && <><Button size="sm" onClick={() => setApproving(r)}>Duyệt</Button><Button size="sm" variant="secondary" onClick={() => setNoting({ row: r, kind: "reject" })}>Từ chối</Button></>}
      {r.canConfirm && <Button size="sm" onClick={() => setReceipt(r)}>Xác nhận đã nhận</Button>}
      {r.canWithdraw && <Button size="sm" variant="secondary" onClick={() => withdraw(r)}>Rút lại</Button>}
      {hc && r.status === "SENT" && <Button size="sm" variant="ghost" onClick={() => setNoting({ row: r, kind: "cancel" })}>Huỷ</Button>}
    </div>
  );
  const shirt = (r: Row) => (
    <>
      <span className="font-medium text-main">{r.itemName}{r.size ? ` · ${sizeText(r.form, r.size)}` : ""}</span> × {r.qty}
      {r.requestedSize && <div className="text-xs text-amber-700 dark:text-amber-300">Đề nghị {r.requestedSize} đã hết — P.HC cấp size này</div>}
    </>
  );
  const route = (r: Row) => r.delivery === "HC" ? "Nhận trực tiếp tại P.HC" : <>{r.unitName ?? "—"}{r.secretaryName && <div className="text-xs text-muted">Thư ký: {r.secretaryName}</div>}</>;
  const note = (r: Row) => (
    <div className="space-y-0.5 text-xs text-muted">
      <div>{r.source === "SECRETARY" ? `Đề nghị: ${r.requestedByName ?? ""}` : `P.HC tạo: ${r.requestedByName ?? ""}`} · {dmy(r.createdAt)}</div>
      {r.docCode && <div>Phiếu xuất {r.docCode}</div>}
      {r.decisionNote && <div className="text-red-700 dark:text-red-300">{r.status === "CANCELLED" ? "Lý do huỷ" : "Lý do từ chối"}: {r.decisionNote}</div>}
      {r.receivedAt && <div>Xác nhận nhận {dmy(r.receivedAt)}{r.receivedByName ? ` · ${r.receivedByName}` : ""}</div>}
    </div>
  );

  return (
    <>
      <TopBar title="Cấp đặc biệt" subtitle={d.campaign.name}>
        <GuideButton topic="chien-dich" />
        {canCreate && <Button size="sm" onClick={() => setCreating(true)}><Plus size={15} className="mr-1" />{hc ? "Cấp đặc biệt" : "Đề nghị cấp đặc biệt"}</Button>}
      </TopBar>
      <div className="space-y-4 p-3 md:p-6">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
          <Link href={hc ? `/uniform/campaigns/${id}/stock` : `/uniform/campaigns/${id}`} className="inline-flex items-center gap-1 text-turquoise-dark hover:underline"><ArrowLeft size={15} />{hc ? "Tồn kế hoạch" : "Kế hoạch"}</Link>
          <span className="text-muted">Áo cho lãnh đạo hoặc người ngoài danh sách đăng ký, lấy từ tồn dư của kế hoạch. Hết size thì chọn size khác hoặc từ chối.</span>
        </div>
        {!d.campaign.receivedAt && <p className="rounded-lg bg-app p-3 text-sm">Hàng của kế hoạch chưa về nên chưa có tồn để cấp.</p>}

        <div className="flex gap-1 border-b border-border max-md:grid max-md:grid-cols-2 max-md:gap-0" role="tablist">
          {([["todo", `Đang xử lý (${todo.length})`], ["all", `Tất cả (${d.rows.length})`]] as const).map(([k, t]) => (
            <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={cn("px-4 py-2 text-sm", tab === k ? "border-b-2 border-turquoise font-semibold text-main" : "text-muted")}>{t}</button>
          ))}
        </div>

        {rows.length === 0 ? (
          <p className="rounded-lg bg-app p-4 text-sm text-muted">{tab === "todo" ? "Không có lượt nào đang chờ." : "Chưa có lượt cấp đặc biệt nào."}</p>
        ) : (
          <>
            {/* Máy tính: bảng */}
            <div className="overflow-hidden rounded-xl border border-border bg-surface max-md:hidden">
              <table className="w-full text-sm">
                <thead><tr className="border-b border-border bg-app/50 text-left text-xs text-muted">
                  <th className="px-4 py-2 font-medium">Mã · trạng thái</th><th className="px-3 py-2 font-medium">Người nhận</th><th className="px-3 py-2 font-medium">Áo</th>
                  <th className="px-3 py-2 font-medium">Giao nhận</th><th className="px-3 py-2 font-medium">Lý do</th><th className="px-3 py-2 font-medium">Ghi nhận</th><th className="px-4 py-2" />
                </tr></thead>
                <tbody>{rows.map((r) => (
                  <tr key={r.id} className="border-b border-border/60 align-top last:border-0">
                    <td className="px-4 py-3"><div className="font-mono text-xs text-muted">{r.code}</div><Pill s={r.status} /></td>
                    <td className="px-3 py-3"><div className="font-medium text-main">{r.employeeName}</div><div className="text-xs text-muted">{[r.employeeCode, r.employeeDept].filter(Boolean).join(" · ") || "Ngoài Workday"}</div></td>
                    <td className="px-3 py-3">{shirt(r)}</td>
                    <td className="px-3 py-3">{route(r)}</td>
                    <td className="max-w-[220px] px-3 py-3">{r.reason}</td>
                    <td className="px-3 py-3">{note(r)}{r.receipts.length > 0 && <div className="mt-1"><ReceiptThumbs cid={id} files={r.receipts} size="sm" /></div>}</td>
                    <td className="px-4 py-3 text-right">{actions(r)}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
            {/* Điện thoại: thẻ */}
            <ul className="space-y-3 md:hidden">{rows.map((r) => (
              <li key={r.id} className="space-y-2 rounded-xl border border-border bg-surface p-3 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2"><span className="font-mono text-xs text-muted">{r.code}</span><Pill s={r.status} /></div>
                <div><div className="font-medium text-main">{r.employeeName}</div><div className="text-xs text-muted">{[r.employeeCode, r.employeeDept].filter(Boolean).join(" · ") || "Ngoài Workday"}</div></div>
                <div>{shirt(r)}</div>
                <div className="text-sm">{route(r)}</div>
                <div className="rounded-lg bg-app p-2 text-xs">{r.reason}</div>
                {note(r)}
                {r.receipts.length > 0 && <ReceiptThumbs cid={id} files={r.receipts} size="sm" />}
                {actions(r)}
              </li>
            ))}</ul>
          </>
        )}
      </div>

      {creating && <CreateModal id={id} d={d} unitId={unitFromLink} onClose={() => setCreating(false)} onDone={() => { setCreating(false); setTab("todo"); refresh(); }} />}
      {approving && <ApproveModal id={id} d={d} row={approving} onClose={() => setApproving(null)} onDone={() => { setApproving(null); refresh(); }} />}
      {noting && <NoteModal id={id} {...noting} onClose={() => setNoting(null)} onDone={() => { setNoting(null); refresh(); }} />}
      {receipt && (
        <ReceiptModal cid={id} uid={receipt.id} special mode="confirm" existing={receipt.receipts}
          summary={<p className="rounded-lg bg-app p-3"><b>{receipt.employeeName}</b> nhận {receipt.itemName}{receipt.size ? ` ${sizeText(receipt.form, receipt.size)}` : ""} × {receipt.qty} ({receipt.code}). Chụp giấy có chữ ký người nhận.</p>}
          onClose={() => setReceipt(null)} onDone={() => { setReceipt(null); refresh(); }} />
      )}
    </>
  );
}

/** Ô chọn món · form · size theo TỒN DƯ (size hết dư thì khoá, ghi "Hết"). */
function SizePicker({ d, itemId, setItemId, form, setForm, size, setSize, lockItem }: {
  d: Data; itemId: string; setItemId: (v: string) => void; form: string; setForm: (v: string) => void; size: string; setSize: (v: string) => void; lockItem?: boolean;
}) {
  const item = d.items.find((i) => i.id === itemId) ?? d.items[0];
  const forms = formsOf(item);
  const spareOf = (f: string, z: string) => d.spare[`${item.id}|${f}|${z}`] ?? 0;
  return (
    <div className="space-y-2">
      {d.items.length > 1 && !lockItem && (
        <label className="block"><span className="mb-1 block text-xs text-muted">Món</span>
          <select className={cn(inputCls, "w-full")} value={item.id} onChange={(e) => { setItemId(e.target.value); setForm(formsOf(d.items.find((i) => i.id === e.target.value)!)[0] ?? ""); setSize(""); }}>
            {d.items.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
          </select></label>
      )}
      {forms.length > 0 ? (
        <div className="grid grid-cols-2 gap-2">
          <label><span className="mb-1 block text-xs text-muted">Form</span>
            <select className={cn(inputCls, "w-full")} value={form} onChange={(e) => { setForm(e.target.value); setSize(""); }}>{forms.map((f) => <option key={f} value={f}>{FORM_LABEL[f]}</option>)}</select></label>
          <label><span className="mb-1 block text-xs text-muted">Size (còn dư)</span>
            <select className={cn(inputCls, "w-full")} value={size} onChange={(e) => setSize(e.target.value)}>
              <option value="">—</option>
              {sizesOf(item, form as Form).map((z) => <option key={z} value={z} disabled={!spareOf(form, z)}>{z} {spareOf(form, z) ? `(dư ${spareOf(form, z)})` : "— Hết"}</option>)}
            </select></label>
        </div>
      ) : <p className="text-xs text-muted">Món không có size · còn dư {spareOf("", "")}</p>}
    </div>
  );
}

function CreateModal({ id, d, unitId: unitHint, onClose, onDone }: { id: string; d: Data; unitId: string | null; onClose: () => void; onDone: () => void }) {
  const { toast } = useToast();
  const hc = d.isHc;
  const [q, setQ] = useState("");
  const [term, setTerm] = useState("");
  useEffect(() => { const t = setTimeout(() => setTerm(q), 250); return () => clearTimeout(t); }, [q]);
  const { results } = useEmployeeSearch(term);
  const [person, setPerson] = useState<{ key: string; name: string; code: string | null; dept: string | null } | null>(null);
  const [external, setExternal] = useState(false);
  const [extName, setExtName] = useState("");
  const [unitId, setUnitId] = useState(unitHint && d.myUnits.some((u) => u.id === unitHint) ? unitHint : d.myUnits[0]?.id ?? "");
  const [delivery, setDelivery] = useState<"SITE" | "HC">("SITE");
  const [hcUnit, setHcUnit] = useState("");
  const [secQ, setSecQ] = useState("");
  const [sec, setSec] = useState<{ name: string; email: string } | null>(null);
  const { people: secHits } = useSecretaryLookup(sec ? "" : secQ);
  const first = d.items[0];
  const [itemId, setItemId] = useState(first.id);
  const [form, setForm] = useState<string>(formsOf(first)[0] ?? "");
  const [size, setSize] = useState("");
  const [qty, setQty] = useState(1);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  // P.HC chọn người ⇒ app gợi ý đơn vị + thư ký nhận hàng.
  const { data: routeRes } = useSWR<{ data: { inCampaign: boolean; unitId: string | null; unitName: string | null; secretaries: { id: string; name: string; email: string }[] } }>(
    hc && person ? `${API}/${id}/special/route?employeeKey=${encodeURIComponent(person.key)}` : null, fetcher);
  const route = routeRes?.data;
  const autoSec = route?.secretaries[0] ?? null;
  const item = d.items.find((i) => i.id === itemId)!;
  const needSize = formsOf(item).length > 0;
  const who = external ? extName.trim() : person?.name ?? "";
  const secretary = sec ?? (autoSec ? { name: autoSec.name, email: autoSec.email } : null);
  const unitLabel = hc ? (external ? d.units.find((u) => u.id === hcUnit)?.name : route?.unitName) : d.myUnits.find((u) => u.id === unitId)?.name;
  const ready = !!who && (!needSize || !!size) && !!reason.trim() && (hc ? delivery === "HC" || !!secretary || (external && !!hcUnit) : !!unitId);
  const list = useMemo(() => (term.trim().length >= 2 && !person ? results.filter((r) => r.isActive).slice(0, 8) : []), [term, results, person]);

  async function submit() {
    const ok = await confirmTicket({
      title: hc ? "Cấp đặc biệt từ tồn kế hoạch?" : "Gửi đề nghị cấp đặc biệt cho P.HC?",
      body: <div className="space-y-1 text-sm">
        <div><b>{who}</b> nhận {item.name}{size ? ` ${sizeText(form, size)}` : ""} × {qty}</div>
        <div>Lý do: {reason.trim()}</div>
        <div>{hc ? (delivery === "HC" ? "Nhận trực tiếp tại P.HC — P.HC chụp chứng từ ký nhận." : `Gửi qua thư ký ${secretary?.name ?? ""}${unitLabel ? ` (${unitLabel})` : ""} — thư ký nhận email, xác nhận kèm ảnh ký nhận.`) : `Đơn vị: ${unitLabel ?? ""}.`}</div>
        {hc && <div className="text-xs text-muted">Trừ tồn kế hoạch ngay (phiếu xuất CDX).</div>}
      </div>,
      confirmLabel: hc ? "Cấp" : "Gửi đề nghị",
    });
    if (!ok) return;
    setBusy(true);
    try {
      await campaignCall(`${API}/${id}/special`, {
        employeeKey: external ? null : person?.key, employeeName: who, itemId, form: needSize ? form : "", size: needSize ? size : "", qty, reason,
        unitId: hc ? (external ? hcUnit || null : null) : unitId, delivery, secretaryEmail: hc && delivery === "SITE" && sec ? sec.email : null,
      }, "POST", ok);
      toast(hc ? "Đã cấp — đã báo thư ký" : "Đã gửi đề nghị cho P.HC", "success");
      onDone();
    } catch (e) { toast(e instanceof Error ? e.message : "Lỗi", "error"); }
    finally { setBusy(false); }
  }

  return (
    <Modal open onClose={busy ? () => {} : onClose} title={hc ? "Cấp đặc biệt từ tồn kế hoạch" : "Đề nghị cấp đặc biệt"} maxWidthClass="w-[min(calc(100vw-2rem),34rem)]">
      <div className="space-y-3 text-sm">
        {/* Người nhận */}
        <div className="space-y-1">
          <div className="flex flex-wrap items-center justify-between gap-2"><span className="text-xs text-muted">Người nhận</span>
            <button type="button" className="text-xs text-turquoise-dark underline" onClick={() => { setExternal(!external); setPerson(null); }}>{external ? "Tra trên Workday" : "Người ngoài Workday"}</button></div>
          {external ? <input className={cn(inputCls, "w-full")} placeholder="Họ tên người nhận" value={extName} onChange={(e) => setExtName(e.target.value)} />
            : person ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-app px-3 py-2">
                <span><b>{person.name}</b> <span className="text-xs text-muted">{[person.code, person.dept].filter(Boolean).join(" · ")}</span></span>
                <button type="button" className="text-xs text-turquoise-dark underline" onClick={() => { setPerson(null); setSec(null); }}>Đổi</button>
              </div>
            ) : (
              <div className="relative">
                <input className={cn(inputCls, "w-full")} placeholder="Gõ tên, MSNV hoặc email" value={q} onChange={(e) => setQ(e.target.value)} />
                {list.length > 0 && <ul className="absolute z-10 mt-1 max-h-64 w-full overflow-auto rounded-lg border border-border bg-surface shadow-lg">{list.map((r) => (
                  <li key={r.employeeKey}><button type="button" className="w-full px-3 py-2 text-left hover:bg-app" onClick={() => setPerson({ key: r.employeeKey, name: r.fullName, code: r.code, dept: r.department })}>
                    <div className="font-medium">{r.fullName}</div><div className="text-xs text-muted">{[r.code, r.department].filter(Boolean).join(" · ")}</div></button></li>
                ))}</ul>}
                {!hc && <p className="mt-1 text-xs text-muted">Chỉ tra được nhân viên trong phạm vi bạn phụ trách. Người khác chọn &quot;Người ngoài Workday&quot;.</p>}
              </div>
            )}
        </div>

        {/* Thư ký: đơn vị của mình */}
        {!hc && d.myUnits.length > 1 && (
          <label className="block"><span className="mb-1 block text-xs text-muted">Đơn vị nhận hàng</span>
            <select className={cn(inputCls, "w-full")} value={unitId} onChange={(e) => setUnitId(e.target.value)}>{d.myUnits.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></label>
        )}

        {/* P.HC: giao nhận */}
        {hc && (
          <div className="space-y-2 rounded-lg border border-border p-3">
            <div className="flex flex-wrap gap-1 text-xs">{([["SITE", "Gửi qua thư ký đơn vị"], ["HC", "Nhận trực tiếp tại P.HC"]] as const).map(([k, t]) => (
              <button key={k} type="button" onClick={() => setDelivery(k)} className={cn("rounded-md border px-2.5 py-1", delivery === k ? "bg-app font-semibold" : "border-border text-muted")}>{t}</button>
            ))}</div>
            {delivery === "HC" ? <p className="text-xs text-muted">Cho người làm ở trụ sở. P.HC phát áo, cho ký nhận rồi tự chụp chứng từ để xác nhận.</p> : (
              <div className="space-y-2">
                {external && (
                  <label className="block"><span className="mb-1 block text-xs text-muted">Đơn vị trong kế hoạch (tuỳ chọn)</span>
                    <select className={cn(inputCls, "w-full")} value={hcUnit} onChange={(e) => setHcUnit(e.target.value)}>
                      <option value="">— Chọn thư ký bên dưới —</option>{d.units.map((u) => <option key={u.id} value={u.id}>{u.name}{u.secretaryName ? ` · ${u.secretaryName}` : ""}</option>)}
                    </select></label>
                )}
                {!external && person && !route && <p className="text-xs text-muted">Đang tìm thư ký phụ trách…</p>}
                {route && <p className="text-xs">{route.inCampaign ? "Đơn vị trong kế hoạch" : "Đơn vị không tham gia kế hoạch"}: <b>{route.unitName ?? "—"}</b></p>}
                {sec ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-app px-3 py-2 text-xs"><span>Thư ký nhận hàng: <b>{sec.name}</b> · {sec.email}</span><button type="button" className="text-turquoise-dark underline" onClick={() => { setSec(null); setSecQ(""); }}>Đổi</button></div>
                ) : (
                  <>
                    {autoSec && <p className="text-xs">Thư ký nhận hàng: <b>{autoSec.name}</b> · {autoSec.email}</p>}
                    {route && !autoSec && !external && <p className="text-xs text-amber-800 dark:text-amber-200">Chưa tìm được thư ký phụ trách người này — chọn thư ký bên dưới.</p>}
                    <div className="relative">
                      <input className={cn(inputCls, "w-full")} placeholder={autoSec ? "Đổi thư ký khác: gõ tên hoặc email" : "Thư ký nhận hàng: gõ tên hoặc email"} value={secQ} onChange={(e) => setSecQ(e.target.value)} />
                      {secHits.length > 0 && <ul className="absolute z-10 mt-1 max-h-56 w-full overflow-auto rounded-lg border border-border bg-surface shadow-lg">{secHits.map((p) => (
                        <li key={p.email}><button type="button" className="w-full px-3 py-2 text-left text-xs hover:bg-app" onClick={() => setSec({ name: p.name, email: p.email })}>
                          <b>{p.name}</b> · {p.email}{p.isSecretary ? " · thư ký" : ""}<div className="text-muted">{p.department}</div></button></li>
                      ))}</ul>}
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
        )}

        <SizePicker d={d} itemId={itemId} setItemId={setItemId} form={form} setForm={setForm} size={size} setSize={setSize} />
        <label className="block"><span className="mb-1 block text-xs text-muted">Số lượng</span>
          <input type="number" min={1} max={10} className={cn(inputCls, "w-24")} value={qty} onChange={(e) => setQty(Math.max(1, Math.min(10, Number(e.target.value) || 1)))} /></label>
        <label className="block"><span className="mb-1 block text-xs text-muted">Lý do / người duyệt (bắt buộc)</span>
          <textarea className={cn(inputCls, "w-full")} rows={2} placeholder="VD: Theo chỉ đạo TGĐ; Giám đốc dự án mới về công trường" value={reason} onChange={(e) => setReason(e.target.value)} /></label>
        <div className="flex justify-end gap-2"><Button variant="secondary" onClick={onClose} disabled={busy}>Huỷ</Button><Button onClick={submit} loading={busy} disabled={!ready}>{hc ? "Cấp" : "Gửi đề nghị"}</Button></div>
      </div>
    </Modal>
  );
}

function ApproveModal({ id, d, row, onClose, onDone }: { id: string; d: Data; row: Row; onClose: () => void; onDone: () => void }) {
  const { toast } = useToast();
  const [itemId, setItemId] = useState(row.itemId);
  const [form, setForm] = useState(row.form);
  const spareNow = d.spare[`${row.itemId}|${row.form}|${row.size}`] ?? 0;
  const [size, setSize] = useState(spareNow >= row.qty ? row.size : "");
  const [busy, setBusy] = useState(false);
  const needSize = formsOf(d.items.find((i) => i.id === itemId)!).length > 0;
  const changed = form !== row.form || size !== row.size;
  async function submit() {
    setBusy(true);
    try {
      await campaignCall(`${API}/${id}/special/${row.id}/approve`, { form, size, qty: row.qty }, "POST", CONFIRMED_IN_DIALOG);
      toast("Đã duyệt — đã báo thư ký", "success");
      onDone();
    } catch (e) { toast(e instanceof Error ? e.message : "Lỗi", "error"); }
    finally { setBusy(false); }
  }
  return (
    <Modal open onClose={busy ? () => {} : onClose} title={`Duyệt ${row.code}`} maxWidthClass="w-[min(calc(100vw-2rem),30rem)]">
      <div className="space-y-3 text-sm">
        <p className="rounded-lg bg-app p-3"><b>{row.employeeName}</b> · {row.itemName} {sizeText(row.form, row.size)} × {row.qty}<br /><span className="text-xs text-muted">{row.unitName} · {row.requestedByName} · Lý do: {row.reason}</span></p>
        {needSize && spareNow < row.qty && <p className="rounded-lg bg-amber-50 p-2 text-xs text-amber-900 dark:bg-amber-900/30 dark:text-amber-100">Size đề nghị {sizeText(row.form, row.size)} đã hết tồn dư. Chọn size khác (thư ký được báo) hoặc đóng hộp này và bấm Từ chối.</p>}
        <SizePicker d={d} itemId={itemId} setItemId={setItemId} form={form} setForm={setForm} size={size} setSize={setSize} lockItem />
        {changed && size && <p className="text-xs text-amber-800 dark:text-amber-200">Cấp {sizeText(form, size)} thay cho {sizeText(row.form, row.size)} đề nghị.</p>}
        <p className="text-xs text-muted">Bấm Duyệt: trừ tồn kế hoạch ngay (phiếu xuất CDX), thư ký nhận email và xác nhận kèm ảnh ký nhận khi phát áo.</p>
        <div className="flex justify-end gap-2"><Button variant="secondary" onClick={onClose} disabled={busy}>Huỷ</Button><Button onClick={submit} loading={busy} disabled={needSize && !size}>Duyệt{changed && size ? ` size ${size}` : ""}</Button></div>
      </div>
    </Modal>
  );
}

function NoteModal({ id, row, kind, onClose, onDone }: { id: string; row: Row; kind: "reject" | "cancel"; onClose: () => void; onDone: () => void }) {
  const { toast } = useToast();
  const [why, setWhy] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit() {
    setBusy(true);
    try {
      await campaignCall(`${API}/${id}/special/${row.id}/${kind}`, { reason: why }, "POST", CONFIRMED_IN_DIALOG);
      toast(kind === "reject" ? "Đã từ chối — đã báo thư ký" : "Đã huỷ — áo cộng lại vào tồn", "success");
      onDone();
    } catch (e) { toast(e instanceof Error ? e.message : "Lỗi", "error"); }
    finally { setBusy(false); }
  }
  return (
    <Modal open onClose={busy ? () => {} : onClose} title={kind === "reject" ? `Từ chối ${row.code}` : `Huỷ lượt cấp ${row.code}`} maxWidthClass="w-[min(calc(100vw-2rem),28rem)]">
      <div className="space-y-3 text-sm">
        <p className="rounded-lg bg-app p-3"><b>{row.employeeName}</b> · {row.itemName} {sizeText(row.form, row.size)} × {row.qty}</p>
        {kind === "cancel" && <p className="text-xs text-muted">Áo cộng lại vào tồn kế hoạch. {row.delivery === "SITE" ? "Thư ký nhận email báo huỷ." : ""}</p>}
        <label className="block"><span className="mb-1 block text-xs text-muted">{kind === "reject" ? "Lý do từ chối (thư ký nhận email)" : "Lý do huỷ"}</span>
          <textarea className={cn(inputCls, "w-full")} rows={2} placeholder={kind === "reject" ? "VD: Hết size, NCC không giao thêm" : ""} value={why} onChange={(e) => setWhy(e.target.value)} /></label>
        <div className="flex justify-end gap-2"><Button variant="secondary" onClick={onClose} disabled={busy}>Đóng</Button><Button variant={kind === "reject" ? "primary" : "danger"} onClick={submit} loading={busy} disabled={!why.trim()}>{kind === "reject" ? "Từ chối" : "Huỷ lượt cấp"}</Button></div>
      </div>
    </Modal>
  );
}
