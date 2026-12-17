"use client";
/**
 * THEO DÕI ĐĂNG KÝ (HC) — Thy 04/11/2026.
 * Mỗi dòng một đơn vị: thư ký, số người, đã chọn size, áo nam / nữ, trạng thái, thao tác
 * (Nhắc · Gán thư ký · Nhập thay · Xem & chốt · Mở lại). Đầu trang: Nhắc N đơn vị, Khoá sổ, Đổi hạn cạnh ngày hạn.
 * Thư ký mở link này ⇒ chuyển thẳng tới đơn vị của mình.
 */
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import useSWR from "swr";
import { CampaignSteps } from "@/components/uniform/campaign/CampaignSteps";
import { TopBar } from "@/components/layout/TopBar";
import { Spinner } from "@/components/ui/Spinner";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { CONFIRMED_IN_DIALOG, confirmTicket } from "@/components/ui/confirm";
import { useUniformMe } from "@/hooks/useUniform";
import { fetcher } from "@/lib/fetcher";
import { cn } from "@/lib/utils";
import { API, CAMPAIGN_STATUS, Pill, UNIT_STATUS, campaignCall, daysLeft, dmy, inputCls, pad2, useCampaign, type CampaignUnit } from "@/components/uniform/campaign/shared";
import { GuideButton } from "@/components/uniform/guide/GuideDock";
import { ReceiptThumbs } from "@/components/uniform/campaign/Receipts";
import { ReviewPanel } from "@/components/uniform/campaign/ReviewPanel";
import { deliveryLine } from "@/components/uniform/campaign/Delivery";

/** "Giao: Nguyễn A · 0901… — 12 Lê Lợi, Phường X, Tỉnh Y" */
/** "⚠ Workday: 2 nghỉ việc · 1 chuyển đi · 1 người mới" — chỉ để biết, chưa đổi số (Thy 10/11/2026). */
const wdNote = (u: CampaignUnit) => {
  const fresh = (u.status === "APPROVED" || u.status === "SENT") && !u.shipStatus ? Math.max(0, u.total - u.done) : 0;
  const parts = [u.wd?.quit ? `${u.wd.quit} nghỉ việc` : "", u.wd?.moved ? `${u.wd.moved} chuyển đi` : "", fresh ? `${fresh} người mới chưa có size` : ""].filter(Boolean);
  return parts.length ? `Workday: ${parts.join(" · ")}` : "";
};
const shipTo = (u: CampaignUnit) => [u.deliveryName && `${u.deliveryName}${u.deliveryPhone ? ` · ${u.deliveryPhone}` : ""}`, deliveryLine(u)].filter(Boolean).join(" — ");

/** Ô "Chứng từ": ảnh ký nhận thư ký chụp khi xác nhận nhận hàng (Thy 09/11/2026). */
function ReceiptCell({ cid, u }: { cid: string; u: CampaignUnit }) {
  const files = u.receipts ?? [];
  if (files.length) return <ReceiptThumbs cid={cid} files={files} size="sm" />;
  if (u.receivedAt) return <span className="text-xs text-muted">Tự xác nhận, chưa có ảnh</span>;
  if (u.shipStatus) return <span className="text-xs text-muted">Chờ thư ký nhận hàng</span>;
  return <span className="text-muted">—</span>;
}

type StatusFilter = "all" | "pending" | "sent" | "ok";
const isPending = (s: string) => ["DRAFT", "NOREP", "RETURNED", "LATE"].includes(s);

export default function CampaignTrackPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const search = useSearchParams();
  const { toast } = useToast();
  const { me } = useUniformMe();
  const { campaign, isLoading, error, mutate } = useCampaign(id);
  const [sf, setSf] = useState<StatusFilter>("all");
  const [kf, setKf] = useState<"all" | "SITE" | "BO">("all");
  const [q, setQ] = useState("");
  const [modal, setModal] = useState<null | { kind: "remind"; unit?: CampaignUnit } | { kind: "deadline" } | { kind: "assign"; unit: CampaignUnit } | { kind: "lock" } | { kind: "reopen"; unit: CampaignUnit }>(null);
  const hc = !!me?.isHc;
  const hcView = hc || !!me?.isHcHead;

  // Thư ký mở link chiến dịch ⇒ về đơn vị của mình; HC mở từ email "Xem & chốt" (?unit=) ⇒ mở đơn vị đó.
  useEffect(() => {
    if (campaign?.status === "DRAFT") { router.replace(`/uniform/campaigns/${id}/edit`); return; }
    if (!campaign || !me) return;
    const u = search.get("unit");
    if (u) router.replace(`/uniform/campaigns/${id}/units/${u}`);
    else if (!hcView && campaign.units.length) router.replace(`/uniform/campaigns/${id}/units/${campaign.units[0].id}`);
  }, [campaign, me, hcView, id, router, search]);

  const units = campaign?.units ?? [];
  const shown = useMemo(() => units.filter((u) =>
    (kf === "all" || u.kind === kf)
    && (sf === "all" || (sf === "pending" && isPending(u.status)) || (sf === "sent" && u.status === "SENT") || (sf === "ok" && u.status === "APPROVED"))
    && (!q || `${u.name} ${u.secretaryName ?? ""}`.toLowerCase().includes(q.toLowerCase()))), [units, kf, sf, q]);

  if (isLoading || !campaign) return <><TopBar title="Theo dõi đăng ký" />{error ? <p className="m-6 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">{error.message}</p> : <div className="flex justify-center py-16"><Spinner /></div>}</>;
  if (campaign.status === "DRAFT") return null;

  const open = campaign.status === "OPEN";
  const closed = !open;
  const sent = units.filter((u) => u.status === "SENT" || u.status === "APPROVED").length;
  const toRemind = units.filter((u) => (u.status === "DRAFT" || u.status === "RETURNED") && u.secretaryEmail);
  const counted = shown.filter((u) => u.status === "SENT" || u.status === "APPROVED");
  const sum = (k: "total" | "nam" | "nu" | "uni") => counted.reduce((a, u) => a + u[k], 0);

  const act = (u: CampaignUnit) => {
    if (!hc) return null;
    if (closed) return u.status === "LATE" && campaign.status === "CLOSED" ? <Button size="sm" variant="secondary" onClick={() => setModal({ kind: "reopen", unit: u })}>Mở lại cho đơn vị</Button> : null;
    if (u.status === "NOREP") return <span className="inline-flex items-center justify-end gap-3"><Button size="sm" variant="secondary" className="whitespace-nowrap" onClick={() => setModal({ kind: "assign", unit: u })}>Gán thư ký</Button><Link href={`/uniform/campaigns/${id}/units/${u.id}`} className="self-center text-xs text-turquoise-dark hover:underline">Nhập thay</Link></span>;
    if (u.status === "SENT") return <Link href={`/uniform/campaigns/${id}/units/${u.id}`} className="rounded-lg bg-navy px-3 py-1.5 text-xs font-medium text-white">Xem & chốt</Link>;
    if (u.status === "DRAFT" && u.proxyById) return <Link href={`/uniform/campaigns/${id}/units/${u.id}`} className="text-xs text-turquoise-dark hover:underline">Tiếp tục nhập thay</Link>;
    if (u.status === "DRAFT" || u.status === "RETURNED") return <button className="text-xs text-turquoise-dark hover:underline" onClick={() => setModal({ kind: "remind", unit: u })}>Nhắc</button>;
    return <Link href={`/uniform/campaigns/${id}/units/${u.id}`} className="text-xs text-muted hover:underline">Xem</Link>;
  };

  return (
    <>
      <TopBar title={campaign.name}>
        <GuideButton topic="chien-dich" />
        {hc && open && <Link href={`/uniform/campaigns/${id}/edit`} className="text-sm text-turquoise-dark hover:underline">Sửa kế hoạch</Link>}
      </TopBar>
      <div className="space-y-3 p-3 sm:space-y-4 sm:p-6">
        {hcView && <CampaignSteps campaign={campaign} current="track" />}
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2"><Pill map={CAMPAIGN_STATUS} k={campaign.status} /><span className="text-xs text-muted">{campaign.items.map((i) => i.name).join(" · ")}</span></div>
            <div className="flex flex-wrap items-center gap-3 text-sm">
              <div className="h-2 w-32 overflow-hidden rounded-full bg-border/70 sm:w-48"><div className="h-full bg-turquoise" style={{ width: `${units.length ? (sent / units.length) * 100 : 0}%` }} /></div>
              <span className="tabular-nums">{sent}/{units.length} đơn vị đã gửi</span>
              <span className="text-muted"><span className="max-md:hidden">· </span>{closed ? `khoá sổ ${dmy(campaign.closedAt)}` : `hạn ${dmy(campaign.deadline)}, ${daysLeft(campaign.deadline)}`}</span>
              {hc && open && <button className="text-xs font-medium text-turquoise-dark hover:underline" title="Dời hạn cho cả kế hoạch hoặc chỉ vài đơn vị" onClick={() => setModal({ kind: "deadline" })}>Đổi hạn</button>}
            </div>
          </div>
          <div className="flex flex-wrap gap-2 max-md:w-full max-md:[&>*]:flex-1 max-md:[&>*]:text-center">
            {hc && open && <><Button variant="secondary" disabled={!toRemind.length} onClick={() => setModal({ kind: "remind" })}>Nhắc {toRemind.length} đơn vị chưa gửi</Button><Button onClick={() => setModal({ kind: "lock" })}>Khoá sổ</Button></>}
            {hcView && closed && <Link href={`/uniform/campaigns/${id}/summary`} className={cn("whitespace-nowrap rounded-lg px-3 py-2 text-sm font-medium md:px-4", campaign.status === "ORDERED" ? "border border-border text-main" : "bg-navy text-white")}>Tổng hợp & xuất Excel</Link>}
            {hcView && campaign.status === "ORDERED" && <><Link href={`/uniform/campaigns/${id}/shipping`} className="whitespace-nowrap rounded-lg bg-navy px-3 py-2 text-sm font-medium text-white md:px-4">Nhận hàng & phân bổ</Link><Link href={`/uniform/campaigns/${id}/stock`} className="whitespace-nowrap rounded-lg border border-border px-3 py-2 text-sm font-medium text-main md:px-4">Tồn kế hoạch</Link><Link href={`/uniform/campaigns/${id}/special`} className="whitespace-nowrap rounded-lg border border-border px-3 py-2 text-sm font-medium text-main md:px-4">Cấp đặc biệt</Link></>}
          </div>
        </div>
        {/* Nhắc khoá sổ (Thy 20/11/2026): chốt từng đơn vị chưa phải khoá sổ — bước 5 chỉ mở sau Khoá sổ, trước chỉ thấy khi rê chuột. */}
        {hc && open && units.length > 0 && units.every((u) => u.status === "APPROVED") && (
          <p className="rounded-lg border-l-4 border-l-emerald-500 bg-emerald-50 p-3 text-sm text-emerald-900 dark:bg-emerald-900/30 dark:text-emerald-100">
            <b>Tất cả đơn vị đã chốt.</b> Bấm <b>Khoá sổ</b> để sang bước Tổng hợp & xuất Excel.
          </p>
        )}
        {hcView && <ReviewPanel campaign={campaign} hc={hc} onChanged={() => mutate()} />}
        {campaign.status === "CLOSED" && units.some((u) => u.status === "LATE") && (
          <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{units.filter((u) => u.status === "LATE").length} đơn vị không gửi kịp nên không có trong số đặt hàng. Bấm Mở lại cho đơn vị nếu vẫn kịp đặt.</p>
        )}

        <section className="overflow-hidden rounded-xl border border-border bg-surface">
          <div className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-2.5 md:gap-3 md:px-4">
            <div className="flex flex-wrap gap-1">
              {([["all", "Tất cả"], ["pending", closed ? "Không gửi kịp" : "Chưa gửi"], ["sent", "Chờ chốt"], ["ok", "Đã chốt"]] as [StatusFilter, string][]).map(([k, t]) => (
                <button key={k} onClick={() => setSf(k)} className={cn("whitespace-nowrap rounded-md px-2.5 py-1 text-xs", sf === k ? "bg-app font-semibold text-main" : "text-muted")}>{t}</button>
              ))}
            </div>
            <span className="inline-flex overflow-hidden rounded-md border border-border text-xs max-md:grid max-md:w-full max-md:grid-cols-3">
              {([["all", `Tất cả đơn vị (${units.length})`], ["SITE", `Công trường (${units.filter((u) => u.kind === "SITE").length})`], ["BO", `Văn phòng (${units.filter((u) => u.kind === "BO").length})`]] as const).map(([k, t]) => (
                <button key={k} onClick={() => setKf(k)} className={cn("whitespace-nowrap px-2.5 py-1 max-md:px-1", kf === k ? "bg-app font-semibold text-main" : "text-muted")}>{t}</button>
              ))}
            </span>
            <input className={cn(inputCls, "w-full text-xs md:ml-auto md:w-60")} placeholder="Tìm đơn vị, thư ký" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          {/* Điện thoại (Thy 05/11/2026): mỗi đơn vị một thẻ — tên + trạng thái, thư ký, tiến độ chọn size + số áo, nút. */}
          <ul className="divide-y divide-border md:hidden">
            {shown.map((u) => (
              <li key={u.id} className="space-y-1.5 px-4 py-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-semibold leading-snug text-main">{u.name}</p>
                    <p className="text-xs text-muted">{u.kind === "SITE" ? "Công trường" : "Văn phòng"} · {u.secretaryName ?? "chưa có thư ký"}</p>
                    {u.deliveryAddress && <p className="text-xs text-muted">Giao: {shipTo(u)}</p>}
                    {wdNote(u) && <p className="text-xs font-medium text-amber-700 dark:text-amber-300">⚠ {wdNote(u)}</p>}
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-0.5">
                    <Pill map={UNIT_STATUS} k={u.status} className="whitespace-nowrap" />
                    {u.reviewStatus && <span className={cn("text-[11px]", u.reviewStatus === "DONE" ? "text-emerald-700" : "text-amber-700")}>{u.reviewStatus === "DONE" ? "Đã rà soát" : "Chờ rà soát"}</span>}
                  </div>
                </div>
                <div className="flex items-center gap-2 text-xs text-muted">
                  <div className="h-1.5 w-20 overflow-hidden rounded-full bg-border/70"><div className="h-full bg-turquoise" style={{ width: `${u.total ? (u.done / u.total) * 100 : 0}%` }} /></div>
                  <span className="tabular-nums">{u.done}/{u.total} đã chọn size</span>
                  <span className="ml-auto tabular-nums">Nam <b className="text-main">{u.nam || 0}</b> · Nữ <b className="text-main">{u.nu || 0}</b></span>
                </div>
                {(u.deadline && open) || (u.lastRemindedAt && open && isPending(u.status)) ? (
                  <p className="text-xs text-muted">{u.deadline && open ? `Hạn riêng ${dmy(u.deadline)}` : ""}{u.lastRemindedAt && open && isPending(u.status) ? ` · Đã nhắc ${new Date(u.lastRemindedAt).toLocaleDateString("vi-VN")}` : ""}</p>
                ) : null}
                {(u.shipStatus || (u.receipts?.length ?? 0) > 0) && <div className="flex items-center gap-2 text-xs text-muted"><span>Chứng từ:</span><ReceiptCell cid={id} u={u} /></div>}
                <div className="flex justify-end">{act(u)}</div>
              </li>
            ))}
            <li className="flex items-center justify-between gap-3 bg-app/60 px-4 py-2.5 text-sm font-semibold">
              <span>Tổng cộng <span className="text-xs font-normal text-muted">(đã gửi)</span></span>
              <span className="whitespace-nowrap tabular-nums">{sum("total")} người · Nam {sum("nam")} · Nữ {sum("nu")}</span>
            </li>
          </ul>
          <div className="overflow-x-auto max-md:hidden">
            <table className="w-full text-sm">
              <thead>
                <tr className="whitespace-nowrap border-b border-border bg-app/50 text-xs text-muted">
                  <th className="px-4 py-2 text-left font-medium">Đơn vị</th>
                  <th className="px-3 py-2 text-left font-medium">Thư ký</th>
                  <th className="px-3 py-2 text-right font-medium">Nhân viên</th>
                  <th className="px-3 py-2 text-left font-medium">Đã chọn size</th>
                  <th className="px-3 py-2 text-right font-medium">Áo nam</th>
                  <th className="px-3 py-2 text-right font-medium">Áo nữ</th>
                  <th className="px-3 py-2 text-left font-medium">Trạng thái</th>
                  <th className="px-3 py-2 text-left font-medium">Chứng từ</th>
                  <th className="px-4 py-2" />
                </tr>
              </thead>
              <tbody>
                {shown.map((u) => (
                  <tr key={u.id} className="border-b border-border/60">
                    <td className="px-4 py-2.5">
                      {u.name} <span className="text-xs text-muted">{u.kind === "SITE" ? "Công trường" : "Văn phòng"}</span>
                      {u.deliveryAddress && <div className="max-w-md truncate text-xs text-muted" title={shipTo(u)}>Giao: {shipTo(u)}</div>}
                      {wdNote(u) && <div className="text-xs font-medium text-amber-700 dark:text-amber-300" title="Theo Workday — chưa đổi số lượng; áp vào khi P.HC mở rà soát">⚠ {wdNote(u)}</div>}
                    </td>
                    <td className="px-3 py-2.5">{u.secretaryName ?? <span className="text-muted">—</span>}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{u.total}</td>
                    <td className="px-3 py-2.5"><div className="flex items-center gap-2 text-xs"><div className="h-1.5 w-16 overflow-hidden rounded-full bg-border/70"><div className="h-full bg-turquoise" style={{ width: `${u.total ? (u.done / u.total) * 100 : 0}%` }} /></div>{u.done}/{u.total}</div></td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{u.nam || "—"}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{u.nu || "—"}</td>
                    <td className="px-3 py-2.5">
                      <Pill map={UNIT_STATUS} k={u.status} className="whitespace-nowrap" />
                      {u.deadline && open && <div className="text-xs text-muted">hạn riêng {dmy(u.deadline)}</div>}
                      {u.lastRemindedAt && open && isPending(u.status) && <div className="text-xs text-muted">Đã nhắc {new Date(u.lastRemindedAt).toLocaleDateString("vi-VN")}</div>}
                      {u.reviewStatus && <div className={cn("text-xs", u.reviewStatus === "DONE" ? "text-emerald-700 dark:text-emerald-300" : "text-amber-700 dark:text-amber-300")}>{u.reviewStatus === "DONE" ? `Đã rà soát ${dmy(u.reviewedAt ?? null)}` : "Chờ rà soát"}</div>}
                    </td>
                    <td className="px-3 py-2.5"><ReceiptCell cid={id} u={u} /></td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-right">{act(u)}</td>
                  </tr>
                ))}
                <tr className="border-t-2 border-border bg-app/60 font-semibold">
                  <td className="px-4 py-2.5" colSpan={2}>Tổng cộng (đơn vị đã gửi)</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{sum("total")}</td>
                  <td />
                  <td className="px-3 py-2.5 text-right tabular-nums">{sum("nam")}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{sum("nu")}</td>
                  <td colSpan={3} />
                </tr>
              </tbody>
            </table>
          </div>
        </section>
      </div>

      {modal?.kind === "remind" && <RemindModal id={id} unit={modal.unit} units={modal.unit ? [modal.unit] : toRemind} noRep={units.filter((u) => u.status === "NOREP")} onClose={() => setModal(null)} onDone={() => { setModal(null); mutate(); }} />}
      {modal?.kind === "deadline" && <DeadlineModal id={id} current={campaign.deadline} units={units.filter((u) => ["DRAFT", "NOREP", "RETURNED"].includes(u.status))} onClose={() => setModal(null)} onDone={() => { setModal(null); mutate(); }} />}
      {modal?.kind === "assign" && <AssignModal id={id} unit={modal.unit} deadline={campaign.deadline} onClose={() => setModal(null)} onDone={() => { setModal(null); mutate(); }} />}
      {modal?.kind === "lock" && <LockModal id={id} onClose={() => setModal(null)} onDone={() => { setModal(null); mutate(); }} />}
      {modal?.kind === "reopen" && <ReopenModal id={id} unit={modal.unit} onClose={() => setModal(null)} onDone={() => { setModal(null); mutate(); }} toast={toast} />}
    </>
  );
}

function useAct(onDone: () => void) {
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<unknown>, okMsg: string) => {
    setBusy(true);
    try { await fn(); toast(okMsg, "success"); onDone(); } catch (e) { toast(e instanceof Error ? e.message : "Lỗi", "error"); } finally { setBusy(false); }
  };
  return { busy, run };
}

function RemindModal({ id, unit, units, noRep, onClose, onDone }: { id: string; unit?: CampaignUnit; units: CampaignUnit[]; noRep: CampaignUnit[]; onClose: () => void; onDone: () => void }) {
  const [msg, setMsg] = useState("");
  const { busy, run } = useAct(onDone);
  return (
    <Modal open onClose={onClose} title={`Gửi email nhắc ${units.length === 1 ? "thư ký" : `${units.length} thư ký`}?`}>
      <div className="space-y-3 text-sm">
        {/* Điện thoại (Thy 05/11/2026): mỗi đơn vị một dòng — tên + lần nhắc trước, thư ký · đang thiếu. */}
        <ul className="divide-y divide-border/60 border-y border-border/60 md:hidden">{units.map((u) => (
          <li key={u.id} className="space-y-0.5 py-2">
            <div className="flex items-start justify-between gap-3"><span className="min-w-0">{u.name}</span><span className="shrink-0 whitespace-nowrap text-xs text-muted">{u.lastRemindedAt ? `Nhắc ${new Date(u.lastRemindedAt).toLocaleDateString("vi-VN")}` : "Chưa nhắc"}</span></div>
            <p className="text-xs text-muted">{u.secretaryName} · <span className="text-main">{u.status === "RETURNED" ? "Sửa theo P.HC, gửi lại" : `${u.total - u.done} người chưa chọn size`}</span></p>
          </li>
        ))}</ul>
        <table className="w-full text-sm max-md:hidden">
          <thead><tr className="text-xs text-muted"><th className="py-1 text-left font-medium">Đơn vị · thư ký</th><th className="py-1 text-left font-medium">Đang thiếu</th><th className="py-1 text-left font-medium">Lần nhắc trước</th></tr></thead>
          <tbody>{units.map((u) => <tr key={u.id} className="border-t border-border/60"><td className="py-1.5">{u.name}<div className="text-xs text-muted">{u.secretaryName}</div></td><td className="py-1.5 text-xs">{u.status === "RETURNED" ? "Sửa theo P.HC, gửi lại" : `${u.total - u.done} người chưa chọn size`}</td><td className="py-1.5 text-xs">{u.lastRemindedAt ? new Date(u.lastRemindedAt).toLocaleDateString("vi-VN") : "—"}</td></tr>)}</tbody>
        </table>
        <label className="block"><span className="mb-1 block text-xs text-muted">Thêm lời nhắn (không bắt buộc)</span><input className={cn(inputCls, "w-full")} value={msg} onChange={(e) => setMsg(e.target.value)} placeholder="Ví dụ: P.HC cần chốt sớm để kịp đặt NCC" /></label>
        {!unit && noRep.length > 0 && <p className="text-xs text-muted">{noRep.length} đơn vị chưa có thư ký nên không gửi được. Gán thư ký trước.</p>}
        <div className="flex justify-end gap-2"><Button variant="secondary" onClick={onClose}>Huỷ</Button>
          <Button disabled={busy} onClick={() => run(() => campaignCall(`${API}/${id}/remind`, { unitIds: units.map((u) => u.id), message: msg || null }, "POST", CONFIRMED_IN_DIALOG), "Đã gửi email nhắc")}>Gửi email nhắc</Button></div>
      </div>
    </Modal>
  );
}

const addDays = (base: string, n: number) => { const d = new Date(base); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
function DeadlineModal({ id, current, units, onClose, onDone }: { id: string; current: string; units: CampaignUnit[]; onClose: () => void; onDone: () => void }) {
  const [date, setDate] = useState(addDays(current, 7));
  const [some, setSome] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [why, setWhy] = useState("");
  const [notify, setNotify] = useState(true);
  const { busy, run } = useAct(onDone);
  return (
    <Modal open onClose={onClose} title="Đổi hạn gửi">
      <div className="space-y-3 text-sm">
        <div className="rounded-lg bg-app p-2.5 text-sm">Hạn hiện tại <b>{dmy(current)}</b> → hạn mới <b>{dmy(`${date}T00:00:00Z`)}</b></div>
        <div className="flex flex-wrap items-center gap-2">
          <input type="date" className={inputCls} value={date} onChange={(e) => setDate(e.target.value)} />
          {[3, 7, 14].map((n) => <button key={n} onClick={() => setDate(addDays(current, n))} className={cn("rounded-md border px-2.5 py-1 text-xs", date === addDays(current, n) ? "border-turquoise bg-turquoise/20" : "border-border")}>+{n} ngày</button>)}
        </div>
        <div className="flex flex-wrap gap-1 text-xs">
          <button onClick={() => setSome(false)} className={cn("rounded-md border px-2.5 py-1", !some ? "bg-app font-semibold" : "border-border text-muted")}>Cả kế hoạch</button>
          <button onClick={() => setSome(true)} className={cn("rounded-md border px-2.5 py-1", some ? "bg-app font-semibold" : "border-border text-muted")}>Chỉ một số đơn vị</button>
        </div>
        {some ? (
          <div className="max-h-56 space-y-1 overflow-y-auto">{units.map((u) => (
            <label key={u.id} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={picked.includes(u.id)} onChange={(e) => setPicked((p) => e.target.checked ? [...p, u.id] : p.filter((x) => x !== u.id))} />{u.name} <Pill map={UNIT_STATUS} k={u.status} /></label>
          ))}</div>
        ) : <p className="text-xs text-muted">Mọi đơn vị chưa gửi được gửi tới hạn mới. Đơn vị đã gửi không bị ảnh hưởng.</p>}
        <label className="block"><span className="mb-1 block text-xs text-muted">Lý do (thư ký đọc trong email, không bắt buộc)</span><input className={cn(inputCls, "w-full")} value={why} onChange={(e) => setWhy(e.target.value)} placeholder="Ví dụ: NCC lùi lịch may, kịp thêm 1 tuần" /></label>
        <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} />Gửi email báo hạn mới cho thư ký bị ảnh hưởng</label>
        <p className="text-xs text-muted">Lịch tự nhắc (mỗi sáng từ 5 ngày trước hạn tới ngày hết hạn; 2 ngày cuối CC Trưởng phòng / Chỉ huy trưởng) chạy lại theo hạn mới.</p>
        <div className="flex justify-end gap-2"><Button variant="secondary" onClick={onClose}>Huỷ</Button>
          <Button disabled={busy || (some && !picked.length)} onClick={() => run(() => campaignCall(`${API}/${id}/deadline`, { date, unitIds: some ? picked : null, reason: why || null, notify }, "POST", CONFIRMED_IN_DIALOG), "Đã đổi hạn")}>Lưu hạn mới</Button></div>
      </div>
    </Modal>
  );
}

function AssignModal({ id, unit, deadline, onClose, onDone }: { id: string; unit: CampaignUnit; deadline: string; onClose: () => void; onDone: () => void }) {
  const { data } = useSWR<{ data: { email: string; name: string; code: string | null; title: string | null; why: string }[] }>(`${API}/${id}/units/${unit.id}/suggest`, fetcher);
  const [email, setEmail] = useState("");
  const [scope, setScope] = useState<"unit" | "camp">("unit");
  const { busy, run } = useAct(onDone);
  const sug = data?.data ?? [];
  useEffect(() => { if (!email && sug[0]) setEmail(sug[0].email); }, [sug, email]);
  return (
    <Modal open onClose={onClose} title={`Gán thư ký cho ${unit.name}`}>
      <div className="space-y-3 text-sm">
        <p className="text-xs text-muted">{unit.kind === "SITE" ? "Công trường" : "Khối văn phòng"} · {unit.total} người · chưa ai đăng ký size</p>
        {sug.length > 0 && <div className="space-y-1.5"><span className="text-xs text-muted">Gợi ý</span>{sug.map((s) => (
          <label key={s.email} className={cn("flex cursor-pointer gap-3 rounded-lg border p-2.5", email === s.email ? "border-turquoise bg-turquoise/10" : "border-border")}>
            <input type="radio" checked={email === s.email} onChange={() => setEmail(s.email)} className="mt-1" />
            <span><b>{s.name}</b> <span className="text-xs text-muted">{s.code}</span><br /><span className="text-xs">{s.title}</span><br /><span className="text-xs text-muted">{s.why}</span></span>
          </label>
        ))}</div>}
        <label className="block"><span className="mb-1 block text-xs text-muted">{sug.length ? "Hoặc nhập email người khác" : "Email người làm thư ký"}</span><input className={cn(inputCls, "w-full")} value={email} onChange={(e) => setEmail(e.target.value)} placeholder="ten@coteccons.vn" /></label>
        <div className="space-y-1"><span className="text-xs text-muted">Phạm vi</span>
          <div className="flex flex-wrap gap-1 text-xs">
            <button onClick={() => setScope("unit")} className={cn("rounded-md border px-2.5 py-1", scope === "unit" ? "bg-app font-semibold" : "border-border text-muted")}>Thư ký của đơn vị</button>
            <button onClick={() => setScope("camp")} className={cn("rounded-md border px-2.5 py-1", scope === "camp" ? "bg-app font-semibold" : "border-border text-muted")}>Chỉ kế hoạch này</button>
          </div>
          <p className="text-xs text-muted">{scope === "unit" ? `Người này thành thư ký đồng phục của ${unit.name}, dùng cho cả yêu cầu đồng phục thường và các kế hoạch sau.` : "Chỉ được đăng ký size cho kế hoạch này. Thư ký đồng phục của đơn vị không đổi."}</p>
        </div>
        <p className="text-xs text-muted">Người được gán nhận email mời đăng ký size, kèm hạn {dmy(unit.deadline ?? deadline)}. Đơn vị chuyển sang “Chưa gửi” và có nút Nhắc.</p>
        <div className="flex justify-end gap-2"><Button variant="secondary" onClick={onClose}>Huỷ</Button>
          <Button disabled={busy || !email} onClick={() => run(() => campaignCall(`${API}/${id}/units/${unit.id}/assign`, { email, scope }, "POST", CONFIRMED_IN_DIALOG), "Đã gán thư ký")}>Gán thư ký</Button></div>
      </div>
    </Modal>
  );
}

function LockModal({ id, onClose, onDone }: { id: string; onClose: () => void; onDone: () => void }) {
  const { data } = useSWR<{ data: { approved: { name: string; nam: number; nu: number; uni: number }[]; waiting: { name: string; nam: number; nu: number; uni: number }[]; late: { name: string }[] } }>(`${API}/${id}/close-preview`, fetcher);
  const [notify, setNotify] = useState(true);
  const { busy, run } = useAct(onDone);
  const d = data?.data;
  const s = (xs: { nam: number; nu: number }[], k: "nam" | "nu") => xs.reduce((a, x) => a + x[k], 0);
  return (
    <Modal open onClose={onClose} title="Khoá sổ đăng ký?" maxWidthClass="max-w-2xl">
      {!d ? <Spinner /> : (
        <div className="space-y-3 text-sm">
          <p className="text-xs text-muted">Sau khi khoá, thư ký không gửi hay sửa được nữa. Số đã gửi được dùng để tổng hợp và đặt NCC.</p>
          {/* Điện thoại (Thy 05/11/2026): mỗi nhóm một khối — nhãn + số nam / nữ, tên đơn vị bên dưới; dòng Tính vào số đặt hàng cuối. */}
          <ul className="divide-y divide-border/60 border-y border-border/60 md:hidden">
            {([["APPROVED", d.approved, true], ["SENT", d.waiting, true], ["LATE", d.late, false]] as const).map(([k, xs, counts]) => (
              <li key={k} className={cn("space-y-1 py-2", !counts && "text-muted")}>
                <div className="flex items-center justify-between gap-3">
                  <Pill map={UNIT_STATUS} k={k} />
                  <span className="whitespace-nowrap text-xs tabular-nums">{counts ? <>Nam <b className="text-main">{pad2(s(xs as { nam: number; nu: number }[], "nam"))}</b> · Nữ <b className="text-main">{pad2(s(xs as { nam: number; nu: number }[], "nu"))}</b></> : "—"}</span>
                </div>
                <p className="text-xs">{xs.map((u) => u.name).join(", ") || "—"}</p>
              </li>
            ))}
            <li className="flex items-center justify-between gap-3 py-2 font-semibold">
              <span className="min-w-0">Tính vào số đặt hàng ({d.approved.length + d.waiting.length} đơn vị)</span>
              <span className="whitespace-nowrap text-xs tabular-nums">Nam {pad2(s(d.approved, "nam") + s(d.waiting, "nam"))} · Nữ {pad2(s(d.approved, "nu") + s(d.waiting, "nu"))}</span>
            </li>
          </ul>
          <table className="w-full text-sm max-md:hidden">
            <thead><tr className="text-xs text-muted"><th className="py-1 text-left font-medium">Nhóm</th><th className="py-1 text-left font-medium">Đơn vị</th><th className="py-1 text-right font-medium">Áo nam</th><th className="py-1 text-right font-medium">Áo nữ</th></tr></thead>
            <tbody>
              <tr className="border-t border-border/60"><td className="py-1.5"><Pill map={UNIT_STATUS} k="APPROVED" /></td><td className="py-1.5 text-xs">{d.approved.map((u) => u.name).join(", ") || "—"}</td><td className="py-1.5 text-right tabular-nums">{pad2(s(d.approved, "nam"))}</td><td className="py-1.5 text-right tabular-nums">{pad2(s(d.approved, "nu"))}</td></tr>
              <tr className="border-t border-border/60"><td className="py-1.5"><Pill map={UNIT_STATUS} k="SENT" /></td><td className="py-1.5 text-xs">{d.waiting.map((u) => u.name).join(", ") || "—"}</td><td className="py-1.5 text-right tabular-nums">{pad2(s(d.waiting, "nam"))}</td><td className="py-1.5 text-right tabular-nums">{pad2(s(d.waiting, "nu"))}</td></tr>
              <tr className="border-t border-border/60 text-muted"><td className="py-1.5"><Pill map={UNIT_STATUS} k="LATE" /></td><td className="py-1.5 text-xs">{d.late.map((u) => u.name).join(", ") || "—"}</td><td className="py-1.5 text-right">—</td><td className="py-1.5 text-right">—</td></tr>
              <tr className="border-t-2 border-border font-semibold"><td className="py-1.5" colSpan={2}>Tính vào số đặt hàng ({d.approved.length + d.waiting.length} đơn vị)</td><td className="py-1.5 text-right tabular-nums">{pad2(s(d.approved, "nam") + s(d.waiting, "nam"))}</td><td className="py-1.5 text-right tabular-nums">{pad2(s(d.approved, "nu") + s(d.waiting, "nu"))}</td></tr>
            </tbody>
          </table>
          {d.waiting.length > 0 && <p className="rounded-lg bg-amber-50 p-2.5 text-xs text-amber-900"><b>{d.waiting.length} đơn vị chờ HC chốt.</b> Khoá sổ vẫn tính số của đơn vị này, bạn chốt sau được. Muốn chốt trước thì bấm Huỷ rồi bấm Xem & chốt ở dòng đó.</p>}
          <p className="rounded-lg bg-app p-2.5 text-xs"><b>{d.late.length} đơn vị chưa gửi</b> chuyển thành “Không gửi kịp”, không có trong số đặt hàng. Còn kịp đặt thì bấm Mở lại cho đơn vị đó sau khi khoá.</p>
          <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} />Gửi email báo đã khoá sổ cho thư ký các đơn vị chưa gửi</label>
          <div className="flex justify-end gap-2"><Button variant="secondary" onClick={onClose}>Huỷ</Button><Button disabled={busy} onClick={() => run(() => campaignCall(`${API}/${id}/close`, { notify }, "POST", CONFIRMED_IN_DIALOG), "Đã khoá sổ")}>Khoá sổ</Button></div>
        </div>
      )}
    </Modal>
  );
}

function ReopenModal({ id, unit, onClose, onDone, toast }: { id: string; unit: CampaignUnit; onClose: () => void; onDone: () => void; toast: (m: string, t: "success" | "error") => void }) {
  const [date, setDate] = useState(addDays(new Date().toISOString().slice(0, 10), 3));
  void toast;
  const { busy, run } = useAct(onDone);
  return (
    <Modal open onClose={onClose} title={`Mở lại cho ${unit.name}?`}>
      <div className="space-y-3 text-sm">
        <p className="text-xs text-muted">Kế hoạch mở lại chỉ cho đơn vị này chọn size, với hạn riêng. Các đơn vị khác giữ nguyên. Nhớ Khoá sổ lại trước khi đặt NCC.</p>
        <label className="block"><span className="mb-1 block text-xs text-muted">Hạn riêng</span><input type="date" className={inputCls} value={date} onChange={(e) => setDate(e.target.value)} /></label>
        <div className="flex justify-end gap-2"><Button variant="secondary" onClick={onClose}>Huỷ</Button><Button disabled={busy} onClick={() => run(() => campaignCall(`${API}/${id}/units/${unit.id}/reopen`, { date }, "POST", CONFIRMED_IN_DIALOG), "Đã mở lại cho đơn vị")}>Mở lại</Button></div>
      </div>
    </Modal>
  );
}

void confirmTicket;
