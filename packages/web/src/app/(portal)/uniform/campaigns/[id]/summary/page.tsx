"use client";
/**
 * TỔNG HỢP & XUẤT EXCEL (HC) — Thy 04/11/2026.
 * Mỗi món × form một bảng: Đăng ký (cộng các đơn vị đã gửi / đã chốt) · Dự phòng (HC tự nhập từng size, không công thức %) · Đặt NCC.
 * Tải File đặt hàng gửi NCC và File chi tiết (mỗi người một dòng). Ghi nhận đã đặt NCC ⇒ số đặt cố định.
 */
import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import useSWR from "swr";
import { Download } from "lucide-react";
import { CampaignSteps } from "@/components/uniform/campaign/CampaignSteps";
import { TopBar } from "@/components/layout/TopBar";
import { Spinner } from "@/components/ui/Spinner";
import { Button } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";
import { confirmAction, confirmTicket } from "@/components/ui/confirm";
import { UniformAccessGuard } from "@/components/uniform/UniformAccessGuard";
import { useUniformMe } from "@/hooks/useUniform";
import { fetcher } from "@/lib/fetcher";
import { cn } from "@/lib/utils";
import { API, AUTOSAVE, CAMPAIGN_STATUS, FORM_LABEL, Pill, campaignCall, dmy, formsOf, inputCls, sizesOf, type CampaignItem } from "@/components/uniform/campaign/shared";

interface Summary {
  campaign: { id: string; code: string; name: string; status: string; supplierName: string | null; orderCode?: string | null; poNumber: string | null; etaDate: string | null; orderedAt: string | null; closedAt: string | null };
  items: CampaignItem[]; temporary: boolean; registered: Record<string, number>; reserves: Record<string, number>; unitsCounted: number;
}

export default function SummaryPage() {
  return <UniformAccessGuard need="REPORTS" title="Tổng hợp kế hoạch"><SummaryContent /></UniformAccessGuard>;
}

function SummaryContent() {
  const { id } = useParams<{ id: string }>();
  const { toast } = useToast();
  const { me } = useUniformMe();
  const { data, mutate, isLoading } = useSWR<{ data: Summary }>(`${API}/${id}/summary`, fetcher);
  const { data: sup } = useSWR<{ data: string[] }>(`${API}/suppliers`, fetcher);
  const [res, setRes] = useState<Record<string, number>>({});
  const [supplier, setSupplier] = useState("");
  const [po, setPo] = useState("");
  const s = data?.data;
  useEffect(() => { if (s) { setRes(s.reserves); setSupplier(s.campaign.supplierName ?? ""); setPo(s.campaign.poNumber ?? ""); } }, [s]);
  if (isLoading || !s) return <><TopBar title="Tổng hợp" /><div className="flex justify-center py-16"><Spinner /></div></>;

  const hc = !!me?.isHc;
  const ordered = s.campaign.status === "ORDERED";
  const canEditRes = hc && !ordered;
  const k = (it: CampaignItem, f: string, z: string) => `${it.id}|${f}|${z}`;
  async function saveRes(key: string, v: number) {
    setRes((m) => ({ ...m, [key]: v }));
    const [itemId, form, size] = key.split("|");
    try { await campaignCall(`${API}/${id}/reserves`, { rows: [{ itemId, form, size, qty: v }] }, "PUT", AUTOSAVE); } catch (e) { toast(e instanceof Error ? e.message : "Không lưu được", "error"); mutate(); }
  }
  const total = s.items.reduce((a, it) => a + (formsOf(it).length ? formsOf(it) : [""]).reduce((b, f) => b + (f ? sizesOf(it, f as never) : [""]).reduce((c, z) => c + (s.registered[k(it, f, z)] ?? 0) + (res[k(it, f, z)] ?? 0), 0), 0), 0);
  const reserveTotal = s.items.reduce((a, it) => a + (formsOf(it).length ? formsOf(it) : [""]).reduce((b, f) => b + (f ? sizesOf(it, f as never) : [""]).reduce((c, z) => c + (res[k(it, f, z)] ?? 0), 0), 0), 0);
  // Nhắc HC nhập dự phòng trước khi tải file đặt hàng (Thy 21/11/2026) — chỉ là tải file, không ghi dữ liệu.
  const downloadOrder = async (href: string) => {
    const ok = await confirmAction({
      title: "Bạn đã nhập size dự phòng chưa?",
      body: reserveTotal
        ? <>Dự phòng hiện có <b>{reserveTotal} cái</b>. File đặt NCC = Đăng ký + Dự phòng = <b>{total} cái</b>.</>
        : <>Chưa nhập dự phòng size nào — file chỉ có số đăng ký (<b>{total} cái</b>). Cần dự phòng thì bấm Huỷ, nhập ở dòng &ldquo;Dự phòng&rdquo; rồi tải lại.</>,
      confirmLabel: "Tải file",
    });
    if (ok) window.location.href = href;
  };

  async function order() {
    if (!supplier.trim()) return toast("Chưa nhập nhà cung cấp", "error");
    const ok = await confirmTicket({ title: "Đã gửi đơn cho NCC?", body: `${supplier} · ${total} cái. Từ đây số đặt cố định, không sửa dự phòng được. Ngày NCC hẹn giao điền sau ở màn Nhận hàng & phân bổ.`, confirmLabel: "Đã gửi đơn" });
    if (!ok) return;
    try { const r = await campaignCall<{ orderCode?: string }>(`${API}/${id}/order`, { supplierName: supplier, poNumber: po || null }, "POST", ok); toast(`Đã ghi nhận gửi đơn NCC${r?.orderCode ? ` · ${r.orderCode}` : ""}`, "success"); mutate(); } catch (e) { toast(e instanceof Error ? e.message : "Lỗi", "error"); }
  }

  return (
    <>
      <TopBar title="Tổng hợp & xuất Excel" />
      <div className="px-3 pt-3 md:px-6 md:pt-6"><CampaignSteps campaign={s.campaign} current="summary" /></div>
      {/* Dải trạng thái full-width (Thy 16/11/2026): bảng trái và cột phải bắt đầu cùng một mép trên. */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 pt-3 text-sm md:px-6 md:pt-5">
        <Pill map={CAMPAIGN_STATUS} k={s.campaign.status} />
        <span className="text-muted">Cộng từ {s.unitsCounted} đơn vị đã gửi / đã chốt{s.temporary ? " — số tạm, kế hoạch còn đang mở" : ""}.</span>
        {canEditRes && <span className="text-xs text-muted"><b className="text-main">Dự phòng:</b> nhập số cái thêm từng size, để trống là 0 · Đặt NCC = Đăng ký + Dự phòng.</span>}
      </div>
      <div className="grid items-start gap-4 p-3 md:gap-5 md:p-6 md:pt-4 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 space-y-4">
          {s.items.map((it) => (formsOf(it).length ? formsOf(it) : [""]).map((f) => {
            const sizes = f ? sizesOf(it, f as never) : [""];
            const reg = sizes.map((z) => s.registered[k(it, f, z)] ?? 0);
            const rs = sizes.map((z) => res[k(it, f, z)] ?? 0);
            const regSum = reg.reduce((a, b) => a + b, 0);
            const rsSum = rs.reduce((a, b) => a + b, 0);
            /** Ô Dự phòng — dùng chung cho bảng ngang (máy tính) và bảng dọc (điện thoại). */
            const resCell = (z: string, i: number) => canEditRes
              ? <input type="number" min={0} className={cn(inputCls, "mx-auto block w-16 py-1 text-center")} defaultValue={rs[i] || ""} placeholder="0" aria-label={`Dự phòng ${z}`} onBlur={(e) => { const v = Math.max(0, Number(e.target.value) || 0); if (v !== (res[k(it, f, z)] ?? 0)) saveRes(k(it, f, z), v); }} />
              : rs[i] || "·";
            return (
              <section key={`${it.id}${f}`} className="overflow-x-auto rounded-xl border border-border bg-surface">
                <div className="border-b border-border px-4 py-2.5 text-sm font-semibold">{it.name}{f ? ` · ${f === "UNI" ? "unisex" : `form ${FORM_LABEL[f].toLowerCase()}`}` : ""}</div>
                {/* Điện thoại (Thy 05/11/2026): xoay bảng — mỗi size một dòng (Đăng ký · Dự phòng · Đặt NCC), không vuốt ngang. */}
                <table className="w-full text-sm tabular-nums md:hidden">
                  <thead><tr className="border-b border-border bg-app/50 text-xs text-muted"><th className="px-4 py-1.5 text-left font-medium">Size</th><th className="px-2 py-1.5 text-right font-medium">Đăng ký</th><th className="px-2 py-1.5 text-center font-medium">Dự phòng</th><th className="px-4 py-1.5 text-right font-medium">Đặt NCC</th></tr></thead>
                  <tbody>
                    {sizes.map((z, i) => (
                      <tr key={z} className="border-b border-border/60">
                        <td className="px-4 py-1.5 font-medium">{z || "Số cái"}</td>
                        <td className="px-2 py-1.5 text-right">{reg[i] || "·"}</td>
                        <td className="px-2 py-1.5 text-center">{resCell(z, i)}</td>
                        <td className="px-4 py-1.5 text-right font-semibold">{reg[i] + rs[i] || "·"}</td>
                      </tr>
                    ))}
                    <tr className="bg-app/60 font-semibold"><td className="px-4 py-1.5">Cộng</td><td className="px-2 py-1.5 text-right">{regSum}</td><td className="px-2 py-1.5 text-center">{rsSum}</td><td className="px-4 py-1.5 text-right">{regSum + rsSum}</td></tr>
                  </tbody>
                </table>
                <table className="w-full table-fixed text-sm tabular-nums max-md:hidden">
                  <colgroup><col className="w-32" />{sizes.map((z) => <col key={z} />)}<col className="w-24" /></colgroup>
                  <thead><tr className="border-b border-border bg-app/50 text-xs text-muted"><th className="px-4 py-2 text-left font-medium" />{sizes.map((z) => <th key={z} className="px-2 py-2 text-center font-semibold text-main">{z || "Số cái"}</th>)}<th className="px-4 py-2 text-right font-medium">Cộng</th></tr></thead>
                  <tbody>
                    <tr className="border-b border-border/60"><td className="px-4 py-2 text-muted">Đăng ký</td>{reg.map((n, i) => <td key={i} className={cn("px-2 py-2 text-center", !n && "text-muted/60")}>{n || "·"}</td>)}<td className="px-4 py-2 text-right font-semibold">{regSum}</td></tr>
                    <tr className="border-b border-border/60"><td className="px-4 py-2 text-muted">Dự phòng</td>{sizes.map((z, i) => (
                      <td key={z} className="px-2 py-1.5 text-center">{resCell(z, i)}</td>))}<td className="px-4 py-2 text-right font-semibold">{rsSum}</td></tr>
                    <tr className="bg-app/60 font-semibold"><td className="px-4 py-2">Đặt NCC</td>{sizes.map((_, i) => <td key={i} className={cn("px-2 py-2 text-center", !(reg[i] + rs[i]) && "font-normal text-muted/60")}>{reg[i] + rs[i] || "·"}</td>)}<td className="px-4 py-2 text-right">{regSum + rsSum}</td></tr>
                  </tbody>
                </table>
                {f && f === formsOf(it)[formsOf(it).length - 1] && formsOf(it).length > 1 && (
                  <div className="flex justify-between border-t-2 border-border bg-app/60 px-4 py-2 text-sm font-semibold">
                    <span className="min-w-0">Tổng đặt {it.name.toLowerCase()} (các form)</span>
                    <span className="tabular-nums">{formsOf(it).reduce((a, ff) => a + sizesOf(it, ff).reduce((b, z) => b + (s.registered[k(it, ff, z)] ?? 0) + (res[k(it, ff, z)] ?? 0), 0), 0)}</span>
                  </div>
                )}
              </section>
            );
          }))}
          <div className="flex items-center justify-between rounded-xl border border-turquoise/40 bg-turquoise/5 px-4 py-3 text-sm font-semibold">
            <span>Tổng đặt NCC</span><span className="tabular-nums text-base">{total} cái</span>
          </div>
        </div>
        <aside className="space-y-4 xl:sticky xl:top-4">
          <section className="space-y-2 rounded-xl border border-border bg-surface p-4">
            <h3 className="text-sm font-semibold">File đặt hàng</h3>
            <a href={`${API}/${id}/export/order.xlsx`} onClick={(e) => { e.preventDefault(); void downloadOrder(e.currentTarget.href); }}
              className="flex items-center gap-3 rounded-lg border border-border px-3 py-2.5 hover:bg-app">
              <span className="rounded bg-emerald-700 px-1.5 py-0.5 text-[10px] font-bold text-white">XLSX</span>
              <span className="min-w-0 flex-1 text-sm font-medium text-main">File đặt hàng gửi NCC</span>
              <Download size={14} className="shrink-0 text-muted" />
            </a>
            <HcDeliveryBox hc={hc} />
            <p className="text-xs text-muted">File chi tiết từng người (kèm mã OM) xuất ở màn Nhận hàng &amp; phân bổ, sau khi gửi hàng về đơn vị.</p>
          </section>
          <section className="space-y-2 rounded-xl border border-border bg-surface p-4 text-sm">
            <h3 className="font-semibold">Gửi đơn cho NCC</h3>
            {ordered ? (
              <div className="space-y-1 text-sm">
                {s.campaign.orderCode && <p>Mã đơn đặt <b className="tabular-nums">{s.campaign.orderCode}</b></p>}
                <p>Đã đặt <b>{s.campaign.supplierName}</b>{s.campaign.poNumber ? ` · PO ${s.campaign.poNumber}` : ""}{s.campaign.etaDate ? ` · hẹn giao ${dmy(s.campaign.etaDate)}` : ""}.</p>
                <Link href={`/uniform/campaigns/${id}/shipping`} className="inline-block text-xs font-medium text-turquoise-dark hover:underline">Sang Nhận hàng &amp; phân bổ ›</Link>
              </div>
            ) : s.campaign.status !== "CLOSED" ? (
              <p className="text-xs text-muted">Khoá sổ trước khi gửi đơn cho NCC.</p>
            ) : hc ? (
              <>
                <label className="block"><span className="mb-1 block text-xs text-muted">Nhà cung cấp</span><input list="sup-list" className={cn(inputCls, "w-full")} value={supplier} onChange={(e) => setSupplier(e.target.value)} placeholder="Gõ tên hoặc chọn NCC đã dùng" /><datalist id="sup-list">{(sup?.data ?? []).map((x) => <option key={x} value={x} />)}</datalist></label>
                <label className="block"><span className="mb-1 block text-xs text-muted">Số hợp đồng / PO bên mua hàng (nếu có)</span><input className={cn(inputCls, "w-full")} value={po} onChange={(e) => setPo(e.target.value)} placeholder="Ví dụ PO-2611-0457" /></label>
                <p className="text-xs text-muted">Bấm sau khi đã gửi File đặt hàng cho NCC. Số đặt được chốt, mở màn Nhận hàng &amp; phân bổ.</p>
                <Button className="w-full" onClick={order}>Đã gửi đơn cho NCC</Button>
              </>
            ) : null}
          </section>
        </aside>
      </div>
    </>
  );
}

type HcDelivery = { name: string; phone: string; address: string };

/**
 * NƠI NHẬN HÀNG CỦA HC (Thy 16/11/2026): NCC giao thẳng công trường; khối văn phòng + dự phòng giao về HC. Nhập
 * một lần, dùng cho mọi chiến dịch — điền dòng "Phòng Hành chính" của sheet Giao hàng trong File đặt hàng NCC.
 */
function HcDeliveryBox({ hc }: { hc: boolean }) {
  const { toast } = useToast();
  const { data, mutate } = useSWR<{ data: HcDelivery }>(`${API}/hc-delivery`, fetcher);
  const saved = data?.data ?? { name: "", phone: "", address: "" };
  const [form, setForm] = useState<HcDelivery>(saved);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (data?.data) setForm(data.data); }, [data]);
  const dirty = form.name !== saved.name || form.phone !== saved.phone || form.address !== saved.address;
  const empty = !saved.name && !saved.phone && !saved.address;

  async function save() {
    const ok = await confirmTicket({
      title: "Lưu nơi nhận hàng của P.HC?",
      body: `${form.name || "—"} · ${form.phone || "—"} · ${form.address || "—"}. Dùng cho dòng Phòng Hành chính trong File đặt hàng NCC của mọi kế hoạch.`,
      confirmLabel: "Lưu",
    });
    if (!ok) return;
    setBusy(true);
    try {
      await campaignCall(`${API}/hc-delivery`, form, "POST", ok);
      await mutate();
      toast("Đã lưu nơi nhận hàng của P.HC", "success");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Không lưu được", "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-2 rounded-lg border border-border bg-app/40 p-3">
      <p className="text-xs font-semibold text-main">Nơi nhận hàng của P.HC</p>
      <p className="text-xs text-muted">NCC giao thẳng về công trường; khối văn phòng và dự phòng giao về đây.</p>
      {hc ? (
        <>
          <div className="grid grid-cols-2 gap-2">
            <input className={cn(inputCls, "w-full")} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Người nhận" />
            <input className={cn(inputCls, "w-full")} value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="SĐT" inputMode="tel" />
          </div>
          <textarea rows={2} className={cn(inputCls, "w-full resize-none")} value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} placeholder="Địa chỉ nhận hàng" />
          {dirty && <Button size="sm" className="w-full" onClick={save} disabled={busy}>Lưu nơi nhận</Button>}
        </>
      ) : empty ? (
        <p className="text-xs text-muted">P.HC chưa nhập.</p>
      ) : (
        <p className="text-sm text-main">{[saved.name, saved.phone, saved.address].filter(Boolean).join(" · ")}</p>
      )}
    </div>
  );
}
