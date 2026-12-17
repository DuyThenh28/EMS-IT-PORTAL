"use client";
/**
 * NHẬN HÀNG & PHÂN BỔ (HC) — Thy 03–04/11/2026.
 * NCC giao toàn bộ về HC: nhập số thực nhận theo món × form × size (chỗ lệch tô đỏ, NCC giao bù dùng Nhập thêm ở Tồn).
 * Phân bổ: mỗi đơn vị nhận đúng số đã chốt; nhập mã OM rồi Gửi hàng. Phần dư nằm trong Tồn chiến dịch.
 */
import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import useSWR from "swr";
import { CampaignSteps } from "@/components/uniform/campaign/CampaignSteps";
import { TopBar } from "@/components/layout/TopBar";
import { Spinner } from "@/components/ui/Spinner";
import { Button } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";
import { confirmTicket } from "@/components/ui/confirm";
import { UniformAccessGuard } from "@/components/uniform/UniformAccessGuard";
import { useUniformMe } from "@/hooks/useUniform";
import { fetcher } from "@/lib/fetcher";
import { cn } from "@/lib/utils";
import { API, AUTOSAVE, FORM_LABEL, NeedChips, campaignCall, dmy, inputCls, keysOf, type CampaignItem } from "@/components/uniform/campaign/shared";
import { GuideButton } from "@/components/uniform/guide/GuideDock";

interface Shipping {
  campaign: { id: string; code: string; name: string; status: string; supplierName: string | null; etaDate: string | null; receivedAt: string | null };
  items: CampaignItem[]; ordered: Record<string, number>; received: Record<string, number>; left: Record<string, number>;
  units: { id: string; name: string; kind: string; status: string; secretaryName: string | null; shipStatus: string | null; omCode: string | null; shippedAt: string | null; receivedAt: string | null; shipIssues: unknown; need: Record<string, number>; total: number }[];
}
const SHIP: Record<string, [string, string]> = { SENT: ["Chờ thư ký nhận", "bg-sky-100 text-sky-800"], RECEIVED: ["Đã nhận", "bg-emerald-100 text-emerald-800"], ISSUE: ["Báo vấn đề", "bg-red-100 text-red-800"] };

export default function ShippingPage() {
  return <UniformAccessGuard need="REPORTS" title="Nhận hàng & phân bổ"><ShippingContent /></UniformAccessGuard>;
}


function ShippingContent() {
  const { id } = useParams<{ id: string }>();
  const { toast } = useToast();
  const { me } = useUniformMe();
  const { data, mutate, isLoading } = useSWR<{ data: Shipping }>(`${API}/${id}/shipping`, fetcher);
  const [got, setGot] = useState<Record<string, number>>({});
  const [docNo, setDocNo] = useState("");
  const [om, setOm] = useState<Record<string, string>>({});
  const s = data?.data;
  useEffect(() => { if (s && !s.campaign.receivedAt) setGot(s.ordered); }, [s]);
  if (isLoading || !s) return <><TopBar title="Nhận hàng & phân bổ" /><div className="flex justify-center py-16"><Spinner /></div></>;
  const hc = !!me?.isHc;
  const received = !!s.campaign.receivedAt;
  /** Ô Thực nhận + ô OM / nút Gửi hàng — dùng chung cho bảng (máy tính) và thẻ (điện thoại). */
  const gotVal = (k: string) => (received ? s.received[k] ?? 0 : got[k] ?? 0);
  const gotCell = (x: { k: string; f: string; s: string }) => {
    const v = gotVal(x.k);
    const off = v !== (s.ordered[x.k] ?? 0);
    return !received && hc
      ? <input type="number" min={0} aria-label={`Thực nhận ${x.f} ${x.s}`} className={cn(inputCls, "w-14 py-1 text-right", off && "border-red-400 bg-red-50 text-red-700")} value={got[x.k] ?? 0} onChange={(e) => setGot((m) => ({ ...m, [x.k]: Math.max(0, Number(e.target.value) || 0) }))} />
      : <span className={cn(off && "font-semibold text-red-600")}>{v || "·"}</span>;
  };
  const omInput = (u: Shipping["units"][number], cls: string) => <input className={cn(inputCls, "text-xs", cls)} placeholder="Nhập mã OM" aria-label={`Mã OM ${u.name}`} value={om[u.id] ?? ""} onChange={(e) => setOm((m) => ({ ...m, [u.id]: e.target.value }))} />;
  const shipBtn = (u: Shipping["units"][number], cls?: string) => <Button size="sm" className={cls} disabled={!received || u.status !== "APPROVED" || !(om[u.id] ?? "").trim()} title={u.status !== "APPROVED" ? "Chốt danh sách đơn vị trước" : !(om[u.id] ?? "").trim() ? "Nhập mã OM trước" : ""} onClick={() => ship(u)}>Gửi hàng</Button>;

  async function saveReceive() {
    const diff = Object.keys(s!.ordered).filter((k) => (got[k] ?? 0) !== (s!.ordered[k] ?? 0)).length;
    const ok = await confirmTicket({ title: "Lưu số thực nhận?", body: `${Object.values(got).reduce((a, b) => a + b, 0)} cái${diff ? ` · ${diff} size lệch với số đặt` : " · khớp số đặt"}. Phần thiếu thì khi NCC giao bù, dùng Nhập thêm ở Tồn kế hoạch.`, confirmLabel: "Lưu số thực nhận" });
    if (!ok) return;
    try {
      await campaignCall(`${API}/${id}/receive`, { rows: Object.entries(got).map(([k, qty]) => { const [itemId, form, size] = k.split("|"); return { itemId, form, size, qty }; }), externalNo: docNo || null }, "POST", ok);
      toast("Đã lưu số thực nhận", "success"); mutate();
    } catch (e) { toast(e instanceof Error ? e.message : "Lỗi", "error"); }
  }
  async function ship(u: Shipping["units"][number]) {
    const code = (om[u.id] ?? "").trim();
    const ok = await confirmTicket({
      title: `Gửi hàng về ${u.name}?`, wide: true, confirmLabel: "Gửi hàng",
      body: (<div className="space-y-2 text-sm"><p>Mã OM <b>{code}</b> · {u.total} cái</p><NeedChips items={s!.items} need={u.need} /><p className="text-muted">Thư ký {u.secretaryName ?? ""} nhận email kèm mã OM và bấm Xác nhận nhận hàng. Gửi xong không sửa được số.</p></div>),
    });
    if (!ok) return;
    try { await campaignCall(`${API}/${id}/units/${u.id}/ship`, { omCode: code }, "POST", ok); toast("Đã gửi hàng", "success"); mutate(); } catch (e) { toast(e instanceof Error ? e.message : "Lỗi", "error"); }
  }

  /** Ngày NCC hẹn giao — điền khi NCC báo, không bắt buộc. Lưu ngay, không hỏi (chỉ là ngày tham khảo). */
  async function saveEta(date: string | null) {
    if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
    try { await campaignCall(`${API}/${id}/eta`, { date }, "POST", AUTOSAVE); toast(date ? `Đã lưu hẹn giao ${dmy(`${date}T00:00:00Z`)}` : "Đã bỏ ngày hẹn giao", "success"); mutate(); } catch (e) { toast(e instanceof Error ? e.message : "Không lưu được", "error"); }
  }

  return (
    <>
      <TopBar title="Nhận hàng & phân bổ"><GuideButton topic="chien-dich" /></TopBar>
      <div className="space-y-4 p-3 md:space-y-5 md:p-6">
        <CampaignSteps campaign={{ ...s.campaign, received: !!s.campaign.receivedAt }} current="shipping" />
        <section className="overflow-x-auto rounded-xl border border-border bg-surface">
          <div className="flex flex-wrap items-center gap-3 border-b border-border px-4 py-3">
            <h2 className="text-sm font-semibold">1. Nhận hàng từ NCC</h2>
            <span className="text-xs text-muted">{s.campaign.supplierName}{received ? `${s.campaign.etaDate ? ` · hẹn giao ${dmy(s.campaign.etaDate)}` : ""} · đã nhập ${new Date(s.campaign.receivedAt!).toLocaleDateString("vi-VN")}` : ""}</span>
            {!received && (hc ? (
              <label className="ml-auto flex items-center gap-2 text-xs text-muted max-md:ml-0 max-md:w-full">NCC hẹn giao
                <input type="date" className={cn(inputCls, "py-1 text-xs max-md:min-w-0 max-md:flex-1")} defaultValue={s.campaign.etaDate?.slice(0, 10) ?? ""} key={s.campaign.etaDate ?? "none"} aria-label="Ngày NCC hẹn giao"
                  onChange={(e) => saveEta(e.target.value || null)} />
                <span className="text-[11px]">(không bắt buộc)</span>
              </label>
            ) : s.campaign.etaDate ? <span className="ml-auto text-xs text-muted">NCC hẹn giao {dmy(s.campaign.etaDate)}</span> : null)}
          </div>
          {/* Điện thoại (Thy 05/11/2026): xoay bảng — mỗi form · size một dòng (Đặt NCC · Thực nhận · Còn tồn), không vuốt ngang. */}
          {s.items.map((it) => (
            <table key={`m${it.id}`} className="w-full text-sm tabular-nums md:hidden">
              <thead><tr className="border-b border-border bg-app/50 text-xs text-muted"><th className="px-4 py-1.5 text-left font-medium">{it.name}</th><th className="px-2 py-1.5 text-right font-medium">Đặt NCC</th><th className="px-2 py-1.5 text-right font-medium">Thực nhận</th>{received && <th className="px-4 py-1.5 text-right font-medium">Còn tồn</th>}</tr></thead>
              <tbody>
                {keysOf(it).map((x) => (
                  <tr key={x.k} className="border-b border-border/60">
                    <td className="px-4 py-1.5 font-medium">{x.f ? `${FORM_LABEL[x.f]} ${x.s}` : "Số cái"}</td>
                    <td className="px-2 py-1.5 text-right">{s.ordered[x.k] || "·"}</td>
                    <td className="px-2 py-1.5 text-right">{gotCell(x)}</td>
                    {received && <td className="px-4 py-1.5 text-right">{s.left[x.k] || "·"}</td>}
                  </tr>
                ))}
                <tr className="bg-app/60 font-semibold">
                  <td className="px-4 py-1.5">Cộng</td>
                  <td className="px-2 py-1.5 text-right">{keysOf(it).reduce((a, x) => a + (s.ordered[x.k] ?? 0), 0)}</td>
                  <td className="px-2 py-1.5 text-right">{keysOf(it).reduce((a, x) => a + gotVal(x.k), 0)}</td>
                  {received && <td className="px-4 py-1.5 text-right">{keysOf(it).reduce((a, x) => a + (s.left[x.k] ?? 0), 0)}</td>}
                </tr>
              </tbody>
            </table>
          ))}
          {s.items.map((it) => (
            <table key={it.id} className="w-full text-sm tabular-nums max-md:hidden">
              <thead><tr className="border-b border-border bg-app/50 text-xs text-muted"><th className="px-4 py-2 text-left font-medium">{it.name}</th>{keysOf(it).map((x) => <th key={x.k} className="px-2 py-2 text-right font-medium">{x.f ? `${FORM_LABEL[x.f]} ${x.s}` : "Số cái"}</th>)}<th className="px-4 py-2 text-right font-medium">Cộng</th></tr></thead>
              <tbody>
                <tr className="border-b border-border/60"><td className="px-4 py-2">Đặt NCC</td>{keysOf(it).map((x) => <td key={x.k} className="px-2 py-2 text-right">{s.ordered[x.k] || "·"}</td>)}<td className="px-4 py-2 text-right font-semibold">{keysOf(it).reduce((a, x) => a + (s.ordered[x.k] ?? 0), 0)}</td></tr>
                <tr className="border-b border-border/60"><td className="px-4 py-2">Thực nhận</td>{keysOf(it).map((x) => <td key={x.k} className="px-1.5 py-1 text-right">{gotCell(x)}</td>)}<td className="px-4 py-2 text-right font-semibold">{keysOf(it).reduce((a, x) => a + gotVal(x.k), 0)}</td></tr>
                {received && <tr className="bg-app/60"><td className="px-4 py-2">Còn trong tồn</td>{keysOf(it).map((x) => <td key={x.k} className="px-2 py-2 text-right">{s.left[x.k] || "·"}</td>)}<td className="px-4 py-2 text-right font-semibold">{keysOf(it).reduce((a, x) => a + (s.left[x.k] ?? 0), 0)}</td></tr>}
              </tbody>
            </table>
          ))}
          {!received && hc && (
            <div className="flex flex-wrap items-center justify-end gap-3 border-t border-border px-4 py-3">
              <input className={cn(inputCls, "w-64 max-md:w-full")} placeholder="Số phiếu giao của NCC (nếu có, để đối chiếu)" value={docNo} onChange={(e) => setDocNo(e.target.value)} />
              <Button className="max-md:h-10 max-md:w-full max-md:justify-center" onClick={saveReceive}>Lưu số thực nhận</Button>
            </div>
          )}
        </section>

        <section className="overflow-x-auto rounded-xl border border-border bg-surface">
          <div className="flex flex-wrap items-end justify-between gap-3 border-b border-border px-4 py-3">
            <div><h2 className="text-sm font-semibold">2. Phân bổ về đơn vị</h2><p className="text-xs text-muted">Mỗi đơn vị nhận đúng số đã chốt. Nhập mã OM rồi bấm Gửi hàng. Phần dư nằm trong Tồn kế hoạch.</p></div>
            {/* File chi tiết cấp phát: chỉ có sau khi gửi hàng (có mã OM) — Thy 04/11. */}
            {(() => {
              const shipped = s.units.filter((u) => u.shipStatus).length;
              return shipped > 0 ? (
                <a href={`${API}/${id}/export/issuance.xlsx`} className="ml-auto inline-flex items-center gap-2 max-md:ml-0 max-md:w-full max-md:justify-center rounded-lg border border-border px-3 py-1.5 text-xs font-medium text-main hover:bg-app" title="Mỗi dòng một nhân viên, khung giống Chi tiết cấp phát đồng phục">
                  <span className="rounded bg-emerald-700 px-1.5 py-0.5 text-[10px] font-bold text-white">XLSX</span>
                  Chi tiết cấp phát ({shipped}/{s.units.length} đơn vị đã gửi)
                </a>
              ) : (
                <span className="ml-auto text-xs text-muted max-md:ml-0">File chi tiết cấp phát xuất được sau khi gửi hàng (có mã OM).</span>
              );
            })()}
            {received && (() => {
              const done = s.units.filter((u) => u.shipStatus === "RECEIVED").length;
              return (
                <div className="flex items-center gap-2 text-xs max-md:w-full">
                  <div className="h-2 w-40 overflow-hidden rounded-full bg-border/70 max-md:w-auto max-md:min-w-0 max-md:flex-1"><div className="h-full bg-turquoise" style={{ width: `${s.units.length ? (done / s.units.length) * 100 : 0}%` }} /></div>
                  <span className="whitespace-nowrap tabular-nums">{done}/{s.units.length} đơn vị đã nhận</span>
                  <Link href={`/uniform/campaigns/${id}/stock`} className="whitespace-nowrap text-turquoise-dark hover:underline">Xem tồn kế hoạch</Link>
                </div>
              );
            })()}
          </div>
          {/* Điện thoại (Thy 05/11/2026): mỗi đơn vị một thẻ — tên + trạng thái giao, thư ký · số cái · OM, số theo size, ô mã OM + nút Gửi hàng. */}
          <ul className="divide-y divide-border md:hidden">
            {s.units.map((u) => (
              <li key={u.id} className="space-y-2 px-4 py-3">
                <div className="flex items-start justify-between gap-3">
                  <p className="min-w-0 font-semibold leading-snug text-main">{u.name}</p>
                  {u.shipStatus && <span className={cn("shrink-0 whitespace-nowrap rounded-full px-2 py-0.5 text-xs", SHIP[u.shipStatus][1])}>{SHIP[u.shipStatus][0]}</span>}
                </div>
                <p className="text-xs text-muted">{u.secretaryName ?? "—"}{u.status === "SENT" ? " · chờ P.HC chốt" : ""} · <b className="tabular-nums text-main">{u.total}</b> cái{u.shipStatus && u.omCode ? <> · OM <b className="text-main">{u.omCode}</b></> : null}</p>
                <NeedChips items={s.items} need={u.need} />
                {!u.shipStatus && hc && <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">{omInput(u, "h-10 w-full")}{shipBtn(u, "h-10")}</div>}
                {u.shipStatus === "ISSUE" && <Link href={`/uniform/campaigns/${id}/stock`} className="inline-block text-xs text-turquoise-dark hover:underline">Đổi từ tồn</Link>}
              </li>
            ))}
          </ul>
          <table className="w-full text-sm max-md:hidden">
            <thead><tr className="border-b border-border bg-app/50 text-xs text-muted"><th className="px-4 py-2 text-left font-medium">Đơn vị</th><th className="px-3 py-2 text-left font-medium">Form · size</th><th className="px-3 py-2 text-right font-medium">Cộng</th><th className="px-3 py-2 text-left font-medium">Mã OM</th><th className="px-4 py-2" /></tr></thead>
            <tbody>
              {s.units.map((u) => (
                <tr key={u.id} className="border-b border-border/60 align-top">
                  <td className="px-4 py-2.5">{u.name}<div className="text-xs text-muted">{u.secretaryName ?? "—"}{u.status === "SENT" ? " · chờ P.HC chốt" : ""}</div></td>
                  <td className="px-3 py-2.5"><NeedChips items={s.items} need={u.need} /></td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{u.total}</td>
                  <td className="px-3 py-2.5">{u.shipStatus ? <span className="text-xs">{u.omCode}</span> : hc && omInput(u, "w-36")}</td>
                  <td className="px-4 py-2.5 text-right">
                    {u.shipStatus ? <span className={cn("rounded-full px-2 py-0.5 text-xs", SHIP[u.shipStatus][1])}>{SHIP[u.shipStatus][0]}</span>
                      : hc && shipBtn(u)}
                    {u.shipStatus === "ISSUE" && <div className="mt-1"><Link href={`/uniform/campaigns/${id}/stock`} className="text-xs text-turquoise-dark hover:underline">Đổi từ tồn</Link></div>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>
    </>
  );
}
