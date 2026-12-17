"use client";
/**
 * TỒN CHIẾN DỊCH (HC) — Thy 04/11/2026: dải báo việc chờ + 3 tab (Tồn hiện tại · Chờ nhận lại · Lịch sử).
 * Tồn hiện tại = lưới Nam / Nữ × size, ô là số còn; bấm ô mở ngăn phải (dư / nhập / trả / xuất, lịch sử size đó,
 * Xuất size này). Hàng này không vào kho đồng phục thường, không tính định mức.
 */
import { useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import useSWR from "swr";
import { X } from "lucide-react";
import { CampaignSteps } from "@/components/uniform/campaign/CampaignSteps";
import { TopBar } from "@/components/layout/TopBar";
import { Spinner } from "@/components/ui/Spinner";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { CONFIRMED_IN_DIALOG } from "@/components/ui/confirm";
import { UniformAccessGuard } from "@/components/uniform/UniformAccessGuard";
import { useUniformMe } from "@/hooks/useUniform";
import { fetcher } from "@/lib/fetcher";
import { cn } from "@/lib/utils";
import { API, FORM_LABEL, SizeChip, campaignCall, formsOf, inputCls, pad2, sizesOf, type CampaignItem } from "@/components/uniform/campaign/shared";
import { GuideButton } from "@/components/uniform/guide/GuideDock";

interface Line { itemId: string; form: string; size: string; qty: number; pending?: boolean; good?: boolean; employeeName?: string | null; reason?: string | null; id?: string }
interface Stock {
  campaign: { id: string; code: string; name: string; status: string; receivedAt: string | null }; items: CampaignItem[];
  left: Record<string, number>; parts: Record<string, { base: number; in: number; back: number; out: number }>;
  history: { at: string; code: string; docId: string | null; type: string; typeLabel: string; reason: string | null; status: string; unitName: string | null; recipient: string | null; note: string | null; externalNo: string | null; omCode: string | null; lines: Line[]; by: string | null; role: string; changesStock: boolean; doneAt: string | null; doneBy: string | null }[];
  pending: { id: string; code: string; type: string; unitName: string | null; recipient: string | null; at: string; by: string | null; lines: (Line & { id: string })[] }[];
  issues: { unitId: string; unitName: string; secretaryName: string | null; issues: { employeeKey: string; itemId: string; name: string; code: string | null; kind: string; size?: string | null; form: string; oldSize: string | null }[] }[];
  shippedUnits: { id: string; name: string; secretaryName: string | null }[];
}
const lbl = (l: { form: string; size: string }) => (l.form ? `${FORM_LABEL[l.form]} ${l.size}` : "Số cái");
const ISSUE: Record<string, string> = { SIZE: "Không vừa, cần đổi sang", SHORT: "Thiếu hàng", DEFECT: "Lỗi may" };

export default function StockPage() {
  return <UniformAccessGuard need="REPORTS" title="Tồn kế hoạch"><StockContent /></UniformAccessGuard>;
}

function StockContent() {
  const { id } = useParams<{ id: string }>();
  const { me } = useUniformMe();
  const { data, mutate, isLoading } = useSWR<{ data: Stock }>(`${API}/${id}/stock`, fetcher);
  const [tab, setTab] = useState<"now" | "ret" | "log">("now");
  const [cell, setCell] = useState<string | null>(null);
  const [logF, setLogF] = useState<"all" | "chg" | "nochg">("all");
  const [modal, setModal] = useState<null | { kind: "in" } | ({ kind: "out" } & OutInit) | { kind: "back"; docId: string } | { kind: "cancel"; docId: string; code: string }>(null);
  const s = data?.data;
  const hc = !!me?.isHc;
  if (isLoading || !s) return <><TopBar title="Tồn kế hoạch" /><div className="flex justify-center py-16"><Spinner /></div></>;
  if (!s.campaign.receivedAt) return <><TopBar title="Tồn kế hoạch" /><p className="m-6 rounded-lg bg-app p-4 text-sm">Chưa có tồn. Nhập số thực nhận từ NCC ở <Link className="text-turquoise-dark underline" href={`/uniform/campaigns/${id}/shipping`}>Nhận hàng & phân bổ</Link> trước.</p></>;

  const allSizes = [...new Set(s.items.flatMap((it) => formsOf(it).flatMap((f) => sizesOf(it, f))))];
  const LADDER = ["XS", "S", "M", "L", "XL", "2XL", "3XL", "4XL", "5XL"];
  allSizes.sort((a, b) => (LADDER.indexOf(a) + 1 || 99) - (LADDER.indexOf(b) + 1 || 99));
  const done = () => { setModal(null); mutate(); };
  const hist = s.history.filter((h) => logF === "all" || (logF === "chg") === h.changesStock);
  const sel = cell ? { k: cell, part: s.parts[cell] ?? { base: 0, in: 0, back: 0, out: 0 }, left: s.left[cell] ?? 0 } : null;
  const total = Object.values(s.left).reduce((a, b) => a + b, 0);
  const tot = (k: "base" | "in" | "back" | "out") => Object.values(s.parts).reduce((a, p) => a + p[k], 0);
  /** Ô tồn một size (nút mở ngăn chi tiết) — dùng chung cho lưới ngang (máy tính) và lưới dọc (điện thoại). */
  const cellOf = (it: CampaignItem, f: string, z: string) => {
    const k = `${it.id}|${f}|${z}`;
    const exists = !f || sizesOf(it, f as never).includes(z);
    // Size chưa từng có hàng ⇒ "·"; đã có rồi xuất hết ⇒ "Hết".
    if (!exists || !s.parts[k]) return null;
    const v = s.left[k] ?? 0;
    return <button onClick={() => setCell(cell === k ? null : k)} aria-pressed={cell === k}
      className={cn("min-w-[52px] rounded-lg border px-2 py-1.5 font-semibold", v ? "border-border bg-surface" : "border-border bg-app text-xs font-normal text-muted", cell === k && "border-turquoise ring-2 ring-turquoise/30")}>{v ? pad2(v) : "Hết"}</button>;
  };
  const formSum = (it: CampaignItem, f: string) => (f ? allSizes : [""]).reduce((a, z) => a + (s.left[`${it.id}|${f}|${z}`] ?? 0), 0);
  /** Người · form · size của một dòng lịch sử, và ghi chú — dùng chung cho bảng và thẻ. */
  const histLines = (h: Stock["history"][number]) => h.lines.some((l) => l.employeeName)
    ? <table><tbody>{h.lines.map((l, k) => (
        <tr key={k}>
          <td className="whitespace-nowrap py-0.5 pr-2">{l.employeeName ?? ""}</td>
          <td className="whitespace-nowrap py-0.5">{l.pending && h.type !== "RETURN" && <span className="mr-1 text-xs">nhận về</span>}<SizeChip label={lbl(l)} n={Math.abs(l.qty)} /></td>
        </tr>
      ))}</tbody></table>
    : <div className="flex flex-wrap items-center gap-1">{h.lines.filter((l) => !l.pending).map((l, k) => <SizeChip key={k} label={lbl(l)} n={Math.abs(l.qty)} />)}{h.lines.some((l) => l.pending) && <span className="text-xs">nhận về</span>}{h.lines.filter((l) => l.pending).map((l, k) => <SizeChip key={`p${k}`} label={lbl(l)} n={l.qty} />)}</div>;
  const histNote = (h: Stock["history"][number]) => [h.note, h.externalNo && `phiếu NCC ${h.externalNo}`, h.omCode && `OM ${h.omCode}`, h.doneAt && `${h.type === "ALLOCATE" ? "Thư ký nhận" : "P.HC nhận lại"} ${new Date(h.doneAt).toLocaleDateString("vi-VN")}${h.doneBy ? ` · ${h.doneBy}` : ""}`].filter(Boolean).join(" · ");
  const canCancel = (h: Stock["history"][number]) => hc && h.docId && (h.type === "STOCK_IN" || h.type === "STOCK_OUT") && h.status !== "CANCELLED" && h.status !== "RECEIVED" && h.reason !== "Cấp đặc biệt"; // cấp đặc biệt huỷ ở trang riêng

  return (
    <>
      <TopBar title="Tồn kế hoạch">
        <GuideButton topic="chien-dich" />
        <Link href={`/uniform/campaigns/${id}/special`} className="whitespace-nowrap rounded-lg border border-border px-3 py-1.5 text-sm font-medium text-main hover:bg-app">Cấp đặc biệt</Link>
        {hc && <><Button size="sm" variant="secondary" onClick={() => setModal({ kind: "in" })}>Nhập thêm</Button><Button size="sm" onClick={() => setModal({ kind: "out" })}>Xuất từ tồn</Button></>}
      </TopBar>
      <div className="space-y-4 p-3 md:p-6">
        <CampaignSteps campaign={{ ...s.campaign, received: true }} current="stock" />
        {s.pending.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-900/30 dark:text-amber-100">
            <span><b>{s.pending.length} phiếu chờ nhận lại</b> · {s.pending.slice(0, 2).map((p) => `${p.unitName} (${p.code})`).join(", ")}</span>
            <Button size="sm" variant="secondary" onClick={() => setTab("ret")}>Xem</Button>
          </div>
        )}
        {s.issues.map((u) => (
          <div key={u.unitId} className="rounded-lg bg-red-50 p-3 text-sm text-red-900 dark:bg-red-900/30 dark:text-red-100">
            <b>{u.unitName}</b> ({u.secretaryName}) báo vấn đề khi nhận hàng:
            <ul className="ml-5 list-disc">{u.issues.map((i, k) => (
              <li key={k}>{i.name}: {ISSUE[i.kind] ?? i.kind} {i.kind === "SIZE" && i.oldSize ? `${i.oldSize} → ` : ""}{i.size ?? ""} {hc && <button className="ml-2 text-xs text-turquoise-dark underline" onClick={() => setModal({
                kind: "out", unitId: u.unitId, who: i.code ? `${i.code} · ${i.name}` : i.name,
                // Điền sẵn từ báo của thư ký: món · form · size mới (đổi size) hoặc size đang mặc (áo lỗi), size cũ = size đã đăng ký.
                pick: `${i.itemId}|${i.form}|${i.kind === "SIZE" ? i.size ?? "" : i.oldSize ?? ""}`, back: i.kind === "SIZE" ? i.oldSize ?? undefined : undefined,
                why: i.kind === "SIZE" ? "SWAP" : i.kind === "SHORT" ? "LATE" : "BAD", issue: { employeeKey: i.employeeKey, itemId: i.itemId },
                note: i.kind === "SIZE" ? `Theo báo của thư ký ${u.secretaryName ?? ""}: ${i.name} mặc không vừa, đổi ${i.oldSize ?? ""} → ${i.size ?? ""}` : `Theo báo của thư ký ${u.secretaryName ?? ""}: ${i.name} — ${i.kind === "SHORT" ? "thiếu hàng, xuất bù" : "áo lỗi may"}`,
              })}>{i.kind === "SIZE" ? "Đổi size từ tồn" : i.kind === "SHORT" ? "Xuất bù" : "Xuất thay"}</button>}</li>
            ))}</ul>
          </div>
        ))}
        {/* Điện thoại (Thy 05/11/2026): 3 tab chia đều một hàng, chữ một dòng. */}
        <div className="flex gap-1 border-b border-border max-md:grid max-md:grid-cols-3 max-md:gap-0" role="tablist">
          {([["now", "Tồn hiện tại"], ["ret", `Chờ nhận lại (${s.pending.length})`], ["log", `Lịch sử (${s.history.length})`]] as const).map(([k, t]) => (
            <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={cn("px-4 py-2 text-sm max-md:whitespace-nowrap max-md:px-1 max-md:text-[13px] max-[380px]:text-xs", tab === k ? "border-b-2 border-turquoise font-semibold text-main" : "text-muted")}>{t}</button>
          ))}
        </div>

        {tab === "now" && (
          <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_320px]">
            <section className="overflow-x-auto rounded-xl border border-border bg-surface">
              {/* Điện thoại (Thy 05/11/2026): xoay lưới — mỗi size một dòng, cột Nam / Nữ; bấm ô như máy tính. */}
              {s.items.map((it) => {
                const fs = formsOf(it).length ? formsOf(it) : [""];
                const zs = formsOf(it).length ? allSizes.filter((z) => fs.some((f) => cellOf(it, f, z))) : [""];
                return (
                  <table key={`m${it.id}`} className="w-full text-sm tabular-nums md:hidden">
                    <thead><tr className="border-b border-border bg-app/50 text-xs text-muted"><th className="px-4 py-2 text-left font-medium">{it.name}</th>{fs.map((f) => <th key={f} className="px-2 py-2 text-center font-medium">{f ? FORM_LABEL[f] : "Số cái"}</th>)}</tr></thead>
                    <tbody>
                      {zs.map((z) => (
                        <tr key={z} className="border-b border-border/60">
                          <td className="px-4 py-1.5 font-semibold">{z || "—"}</td>
                          {fs.map((f) => <td key={f} className="px-2 py-1.5 text-center">{cellOf(it, f, z) ?? <span className="text-muted">·</span>}</td>)}
                        </tr>
                      ))}
                      <tr className="border-b border-border/60 bg-app/60 font-semibold"><td className="px-4 py-2">Cộng</td>{fs.map((f) => <td key={f} className="px-2 py-2 text-center">{pad2(formSum(it, f))}</td>)}</tr>
                    </tbody>
                  </table>
                );
              })}
              {s.items.map((it) => (
                <table key={it.id} className="w-full text-sm tabular-nums max-md:hidden">
                  <thead><tr className="border-b border-border bg-app/50 text-xs text-muted"><th className="px-4 py-2 text-left font-medium">{it.name}</th>{(formsOf(it).length ? allSizes : ["Số cái"]).map((z) => <th key={z} className="px-2 py-2 text-center font-medium">{z}</th>)}<th className="px-4 py-2 text-center font-medium">Cộng</th></tr></thead>
                  <tbody>
                    {(formsOf(it).length ? formsOf(it) : [""]).map((f) => (
                      <tr key={f} className="border-b border-border/60">
                        <td className="px-4 py-2 font-semibold">{f ? FORM_LABEL[f] : "—"}</td>
                        {(f ? allSizes : [""]).map((z) => {
                          const b = cellOf(it, f, z);
                          return b ? <td key={z} className="px-1.5 py-1.5 text-center">{b}</td> : <td key={z} className="px-2 py-2 text-center text-muted">·</td>;
                        })}
                        <td className="px-4 py-2 text-center font-semibold">{pad2(formSum(it, f))}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ))}
              <p className="px-4 py-3 text-xs text-muted">Số trong ô là số áo còn. Bấm vào một ô để xem chi tiết và xuất size đó.<span className="md:hidden"> Chi tiết hiện ở khung bên dưới.</span></p>
            </section>
            <aside className="space-y-3 rounded-xl border border-border bg-surface p-4">
              {sel ? (() => {
                const [itemId, f, z] = sel.k.split("|");
                const it = s.items.find((i) => i.id === itemId)!;
                const rows = s.history.filter((h) => h.lines.some((l) => l.itemId === itemId && l.form === f && l.size === z));
                return (
                  <>
                    <div className="flex items-center justify-between"><h3 className="font-semibold">{it.name} · {lbl({ form: f, size: z })}</h3><button aria-label="Bỏ chọn" onClick={() => setCell(null)}><X size={16} /></button></div>
                    <div className="flex items-baseline gap-2"><span className="text-3xl font-bold tabular-nums">{pad2(sel.left)}</span><span className="text-xs text-muted">cái còn</span></div>
                    <Flow p={sel.part} />
                    {hc && <Button className="w-full" disabled={!sel.left} title={sel.left ? "" : "Size này đã hết. Nhập thêm trước khi xuất."} onClick={() => setModal({ kind: "out", pick: sel.k })}>Xuất size này</Button>}
                    <div className="space-y-1"><b className="text-xs">Lịch sử size này</b>{rows.length ? rows.map((h, i) => (
                      <div key={i} className={cn("grid grid-cols-[44px_1fr] gap-2 border-t border-border py-1.5 text-xs", !h.changesStock && "opacity-70")}><span className="tabular-nums">{new Date(h.at).toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit" })}</span><span><b>{h.typeLabel}</b>{h.reason ? ` · ${h.reason}` : ""}<br /><span className="text-muted">{h.code} · {h.by}</span></span></div>
                    )) : <p className="text-xs text-muted">Chưa có thao tác.</p>}</div>
                  </>
                );
              })() : (
                <>
                  <h3 className="font-semibold">Tổng tồn</h3>
                  <div className="flex items-baseline gap-2"><span className="text-3xl font-bold tabular-nums">{pad2(total)}</span><span className="text-xs text-muted">cái còn</span></div>
                  <Flow p={{ base: tot("base"), in: tot("in"), back: tot("back"), out: tot("out") }} />
                  <p className="text-xs text-muted"><span className="max-md:hidden">Chọn một ô bên trái để xem riêng từng size.</span><span className="md:hidden">Chọn một ô ở bảng trên để xem riêng từng size.</span></p>
                </>
              )}
            </aside>
          </div>
        )}

        {tab === "ret" && (
          <section className="overflow-x-auto rounded-xl border border-border bg-surface">
            {s.pending.length === 0 ? <p className="p-6 text-sm text-muted">Không có phiếu nào chờ nhận lại.</p> : (
              <>
              {/* Điện thoại (Thy 05/11/2026): mỗi phiếu một thẻ — mã + ngày, loại · đơn vị, từng người + size + lý do, nút Nhận lại hàng. */}
              <ul className="divide-y divide-border md:hidden">
                {s.pending.map((p) => (
                  <li key={p.id} className="space-y-2 px-4 py-3">
                    <div className="flex items-start justify-between gap-3">
                      <p className="min-w-0 font-semibold tabular-nums text-main">{p.code}</p>
                      <span className="shrink-0 text-xs tabular-nums text-muted">{new Date(p.at).toLocaleDateString("vi-VN")}</span>
                    </div>
                    <p className="text-xs text-muted">{p.type === "RETURN" ? "Phiếu trả" : "Áo cũ của phiếu đổi size"} · {p.unitName}{p.type === "RETURN" && p.by ? ` · Gửi: ${p.by}` : ""}</p>
                    <ul className="space-y-1 rounded-lg bg-app px-3 py-2 text-sm">
                      {p.lines.map((l) => (
                        <li key={l.id} className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span className="min-w-0 flex-1 font-medium">{l.employeeName ?? (p.type === "RETURN" ? "—" : p.recipient)}</span>
                          <SizeChip label={lbl(l)} n={l.qty} />
                          {l.reason && <span className="w-full text-xs text-muted">{l.reason}</span>}
                        </li>
                      ))}
                    </ul>
                    {hc && <Button className="h-10 w-full justify-center" onClick={() => setModal({ kind: "back", docId: p.id })}>Nhận lại hàng</Button>}
                  </li>
                ))}
              </ul>
              <table className="w-full text-sm max-md:hidden">
                <thead><tr className="border-b border-border bg-app/50 text-xs text-muted"><th className="px-4 py-2 text-left font-medium">Ngày gửi</th><th className="px-3 py-2 text-left font-medium">Phiếu</th><th className="px-3 py-2 text-left font-medium">Đơn vị</th><th className="px-3 py-2 text-left font-medium">Người trả · size · lý do</th><th className="px-4 py-2" /></tr></thead>
                <tbody>{s.pending.map((p) => (
                  <tr key={p.id} className="border-b border-border/60 align-top">
                    <td className="px-4 py-2.5">{new Date(p.at).toLocaleDateString("vi-VN")}</td>
                    <td className="px-3 py-2.5 font-semibold tabular-nums">{p.code}<div className="text-xs font-normal text-muted">{p.type === "RETURN" ? "Phiếu trả" : "Áo cũ của phiếu đổi size"}</div></td>
                    <td className="px-3 py-2.5">{p.unitName}{p.type === "RETURN" && p.by && <div className="text-xs text-muted">Gửi: {p.by}</div>}</td>
                    <td className="px-3 py-1.5">
                      <table className="w-full"><tbody>{p.lines.map((l) => (
                        <tr key={l.id} className="border-b border-border/40 last:border-0">
                          <td className="py-1 pr-3 font-medium">{l.employeeName ?? (p.type === "RETURN" ? "—" : p.recipient)}</td>
                          <td className="w-px whitespace-nowrap py-1 pr-3"><SizeChip label={lbl(l)} n={l.qty} /></td>
                          <td className="py-1 text-xs text-muted">{l.reason}</td>
                        </tr>
                      ))}</tbody></table>
                    </td>
                    <td className="px-4 py-2.5 text-right">{hc && <Button size="sm" onClick={() => setModal({ kind: "back", docId: p.id })}>Nhận lại hàng</Button>}</td>
                  </tr>
                ))}</tbody>
              </table>
              </>
            )}
            <p className="px-4 py-3 text-xs text-muted">Thư ký tạo phiếu trả ở màn Nhận hàng của họ. Áo size cũ của phiếu Đổi size cũng chờ ở đây.</p>
          </section>
        )}

        {tab === "log" && (
          <section className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-muted">Ghi mọi thao tác trên tồn kế hoạch, kể cả việc không đổi số tồn.</p>
              <div className="flex gap-1 max-md:grid max-md:w-full max-md:grid-cols-3">{([["all", "Tất cả", s.history.length], ["chg", "Nhập / xuất", s.history.filter((h) => h.changesStock).length], ["nochg", "Không đổi tồn", s.history.filter((h) => !h.changesStock).length]] as const).map(([k, t, n]) => (
                <button key={k} onClick={() => setLogF(k)} className={cn("rounded-md px-2.5 py-1 text-xs max-md:whitespace-nowrap max-md:px-1", logF === k ? "bg-app font-semibold" : "text-muted")}>{t} ({n})</button>
              ))}</div>
            </div>
            {/* Điện thoại (Thy 05/11/2026): mỗi thao tác một thẻ — loại + nhãn, ngày giờ · mã phiếu · đơn vị, người + size, ghi chú, người làm, Huỷ. */}
            <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-surface md:hidden">
              {hist.length === 0 && <li className="px-4 py-3 text-sm text-muted">Chưa có thao tác.</li>}
              {hist.map((h, i) => (
                <li key={i} className={cn("space-y-1.5 px-4 py-3", !h.changesStock && "text-muted")}>
                  <div className="flex items-start justify-between gap-3">
                    <p className="min-w-0 font-semibold leading-snug">{h.typeLabel}{h.reason ? <span className="font-normal"> · {h.reason}</span> : null}</p>
                    {h.status === "CANCELLED" ? <span className="shrink-0 whitespace-nowrap rounded-full bg-red-100 px-2 py-0.5 text-xs text-red-700">Đã huỷ</span>
                      : !h.changesStock ? <span className="shrink-0 whitespace-nowrap rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600">Không đổi tồn</span> : null}
                  </div>
                  <p className="text-xs text-muted"><span className="tabular-nums">{new Date(h.at).toLocaleDateString("vi-VN")} {new Date(h.at).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })}</span> · <span className="tabular-nums">{h.code}</span> · {h.unitName ?? "Hành chính"}{h.recipient && !h.lines.some((l) => l.employeeName) ? ` · ${h.recipient}` : ""}</p>
                  <div className="text-sm">{histLines(h)}</div>
                  {histNote(h) && <p className="text-xs">{histNote(h)}</p>}
                  <div className="flex items-center justify-between gap-3 text-xs text-muted">
                    <span>{h.by} · {h.role}</span>
                    {canCancel(h) && <button className="text-xs text-red-600 hover:underline" onClick={() => setModal({ kind: "cancel", docId: h.docId!, code: h.code })}>Huỷ</button>}
                  </div>
                </li>
              ))}
            </ul>
            <div className="overflow-x-auto rounded-xl border border-border bg-surface max-md:hidden">
              <table className="w-full text-sm">
                <thead><tr className="border-b border-border bg-app/50 text-xs text-muted">{["Thời gian", "Mã phiếu", "Loại", "Lý do", "Đơn vị", "Người · form · size", "Ghi chú", "Người làm", ""].map((h) => <th key={h} className="px-3 py-2 text-left font-medium">{h}</th>)}</tr></thead>
                <tbody>{hist.map((h, i) => (
                  <tr key={i} className={cn("border-b border-border/60 align-top", !h.changesStock && "text-muted")}>
                    <td className="whitespace-nowrap px-3 py-2">{new Date(h.at).toLocaleDateString("vi-VN")}<div className="text-xs">{new Date(h.at).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })}</div></td>
                    <td className="whitespace-nowrap px-3 py-2 tabular-nums">{h.code}</td>
                    <td className="px-3 py-2">{h.typeLabel}{!h.changesStock && <div><span className="whitespace-nowrap rounded-full bg-slate-100 px-1.5 text-[11px] text-slate-600">Không đổi tồn</span></div>}{h.status === "CANCELLED" && <div className="text-xs text-red-600">Đã huỷ</div>}</td>
                    <td className="px-3 py-2">{h.reason ?? ""}</td>
                    <td className="px-3 py-2">{h.unitName ?? "Hành chính"}{h.recipient && !h.lines.some((l) => l.employeeName) ? <div className="text-xs">{h.recipient}</div> : null}</td>
                    <td className="px-3 py-2">{histLines(h)}</td>
                    <td className="px-3 py-2 text-xs">{histNote(h)}</td>
                    <td className="whitespace-nowrap px-3 py-2">{h.by}<div className="text-xs text-muted">{h.role}</div></td>
                    <td className="px-3 py-2">{canCancel(h) && <button className="text-xs text-red-600 hover:underline" onClick={() => setModal({ kind: "cancel", docId: h.docId!, code: h.code })}>Huỷ</button>}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          </section>
        )}
      </div>

      {modal?.kind === "in" && <InModal id={id} s={s} onClose={() => setModal(null)} onDone={done} />}
      {modal?.kind === "out" && <OutModal id={id} s={s} init={modal} onClose={() => setModal(null)} onDone={done} />}
      {modal?.kind === "back" && <BackModal id={id} doc={s.pending.find((p) => p.id === modal.docId)!} onClose={() => setModal(null)} onDone={done} />}
      {modal?.kind === "cancel" && <CancelModal id={id} docId={modal.docId} code={modal.code} onClose={() => setModal(null)} onDone={done} />}
    </>
  );
}

/** Tồn = (dư sau phân bổ + nhập thêm + trả về) − đã xuất. Nhóm theo nghĩa thay cho dấu +/− trước số (Thy 04/11). */
function Flow({ p }: { p: { base: number; in: number; back: number; out: number } }) {
  const into = p.base + p.in + p.back;
  const row = (label: string, v: number, muted = false) => (
    <div key={label} className={cn("flex justify-between", muted && "text-muted")}><span>{label}</span><span className="tabular-nums">{v ? pad2(v) : "0"}</span></div>
  );
  return (
    <div className="space-y-2 rounded-lg bg-app p-3 text-sm">
      <div className="space-y-1">
        <div className="text-xs font-semibold uppercase tracking-wide text-muted">Vào tồn</div>
        {row("Dư sau phân bổ", p.base, !p.base)}
        {row("Nhập thêm", p.in, !p.in)}
        {row("Đơn vị trả về", p.back, !p.back)}
        <div className="flex justify-between border-t border-border pt-1 font-semibold"><span>Cộng</span><span className="tabular-nums">{pad2(into)}</span></div>
      </div>
      <div className="space-y-1">
        <div className="text-xs font-semibold uppercase tracking-wide text-muted">Ra khỏi tồn</div>
        {row("Đã xuất (người đến sau, đổi size, thay áo lỗi)", p.out, !p.out)}
      </div>
    </div>
  );
}

function useRun(onDone: () => void) {
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  return { busy, run: async (fn: () => Promise<{ code?: string } | unknown>, msg: string) => { setBusy(true); try { const r = await fn() as { code?: string }; toast(r?.code ? `${msg} · ${r.code}` : msg, "success"); onDone(); } catch (e) { toast(e instanceof Error ? e.message : "Lỗi", "error"); } finally { setBusy(false); } } };
}

function InModal({ id, s, onClose, onDone }: { id: string; s: Stock; onClose: () => void; onDone: () => void }) {
  const [src, setSrc] = useState<"NCC_BU" | "RET_DIRECT">("NCC_BU");
  const [unitId, setUnitId] = useState(s.shippedUnits[0]?.id ?? "");
  const [qty, setQty] = useState<Record<string, number>>({});
  const [docNo, setDocNo] = useState("");
  const [note, setNote] = useState("");
  const { busy, run } = useRun(onDone);
  const keys = useMemo(() => s.items.flatMap((it) => (formsOf(it).length ? formsOf(it).flatMap((f) => sizesOf(it, f).map((z) => ({ it, f, z, k: `${it.id}|${f}|${z}` }))) : [{ it, f: "", z: "", k: `${it.id}||` }])), [s.items]);
  const n = Object.values(qty).reduce((a, b) => a + b, 0);
  return (
    <Modal open onClose={onClose} title="Nhập thêm vào tồn kế hoạch" maxWidthClass="max-w-3xl">
      <div className="space-y-3 text-sm">
        <div className="flex flex-wrap gap-1 text-xs">{([["NCC_BU", "NCC giao bù / giao thêm"], ["RET_DIRECT", "Đơn vị trả trực tiếp (không có phiếu trả)"]] as const).map(([k, t]) => <button key={k} onClick={() => setSrc(k)} className={cn("rounded-md border px-2.5 py-1", src === k ? "bg-app font-semibold" : "border-border text-muted")}>{t}</button>)}</div>
        {src === "NCC_BU" ? <input className={cn(inputCls, "w-full")} placeholder="Số phiếu giao của NCC (nếu có, để đối chiếu)" value={docNo} onChange={(e) => setDocNo(e.target.value)} />
          : <select className={cn(inputCls, "w-full")} value={unitId} onChange={(e) => setUnitId(e.target.value)}>{s.shippedUnits.map((u) => <option key={u.id} value={u.id}>{u.name} · {u.secretaryName}</option>)}</select>}
        {/* Điện thoại (Thy 05/11/2026): ô số lượng xếp lưới 2 cột đều nhau. */}
        <div className="flex flex-wrap gap-2 max-md:grid max-md:grid-cols-2">{keys.map((x) => (
          <label key={x.k} className="flex items-center gap-1 rounded-lg border border-border px-2 py-1 text-xs max-md:justify-between">{s.items.length > 1 && `${x.it.name} · `}{x.f ? `${FORM_LABEL[x.f]} ${x.z}` : "Số cái"}<input type="number" min={0} className={cn(inputCls, "w-14 py-0.5 text-right")} value={qty[x.k] ?? ""} placeholder="0" onChange={(e) => setQty((m) => ({ ...m, [x.k]: Math.max(0, Number(e.target.value) || 0) }))} /></label>
        ))}</div>
        <input className={cn(inputCls, "w-full")} placeholder="Ghi chú" value={note} onChange={(e) => setNote(e.target.value)} />
        <p className="text-xs text-muted">{src === "NCC_BU" ? "Có người đang chờ hàng (NCC giao thiếu) thì sau khi nhập, dùng Xuất từ tồn để cấp cho họ." : "Chỉ dùng khi thư ký mang áo về mà không tạo phiếu trả. Có phiếu trả thì nhận ở tab Chờ nhận lại. Chỉ nhận áo còn mới, chưa giặt."}</p>
        <div className="flex justify-end gap-2"><Button variant="secondary" onClick={onClose}>Huỷ</Button><Button disabled={busy || !n} onClick={() => run(() => campaignCall(`${API}/${id}/stock/in`, { reason: src, unitId: src === "RET_DIRECT" ? unitId : null, externalNo: docNo || null, note: note || null, rows: Object.entries(qty).filter(([, v]) => v > 0).map(([k, v]) => { const [itemId, form, size] = k.split("|"); return { itemId, form, size, qty: v }; }) }, "POST", CONFIRMED_IN_DIALOG), "Đã nhập vào tồn")}>Nhập vào tồn ({n})</Button></div>
      </div>
    </Modal>
  );
}

type OutInit = { pick?: string; unitId?: string; who?: string; back?: string; why?: "LATE" | "SWAP" | "BAD"; issue?: { employeeKey: string; itemId: string }; note?: string };
function OutModal({ id, s, init, onClose, onDone }: { id: string; s: Stock; init: OutInit; onClose: () => void; onDone: () => void }) {
  const firstSized = s.items.find((i) => formsOf(i).length) ?? s.items[0];
  const [why, setWhy] = useState<"LATE" | "SWAP" | "BAD">(init.why ?? (init.unitId ? "SWAP" : "LATE"));
  const [unitId, setUnitId] = useState(init.unitId ?? s.shippedUnits[0]?.id ?? "");
  const [who, setWho] = useState(init.who ?? "");
  const pk = init.pick && init.pick.includes("|") ? init.pick.split("|") : null;
  const [itemId, setItemId] = useState(pk?.[0] ?? firstSized.id);
  const item = s.items.find((i) => i.id === itemId)!;
  const [form, setForm] = useState(pk?.[1] ?? formsOf(item)[0] ?? "");
  const [size, setSize] = useState(pk?.[2] ?? (init.pick && !pk ? init.pick : ""));
  const [back, setBack] = useState(init.back ?? "");
  const [qty, setQty] = useState(1);
  const { busy, run } = useRun(onDone);
  const leftOf = (z: string) => s.left[`${itemId}|${form}|${z}`] ?? 0;
  return (
    <Modal open onClose={onClose} title="Xuất từ tồn kế hoạch">
      <div className="space-y-3 text-sm">
        {init.note && <p className="rounded-lg bg-sky-50 p-2 text-xs text-sky-900 dark:bg-sky-900/30 dark:text-sky-100">{init.note}. Đã điền sẵn — kiểm lại rồi bấm Xuất.</p>}
        <div className="flex flex-wrap gap-1 text-xs">{([["LATE", "Cấp người đến sau"], ["SWAP", "Đổi size"], ["BAD", "Thay áo lỗi"]] as const).map(([k, t]) => <button key={k} onClick={() => setWhy(k)} className={cn("rounded-md border px-2.5 py-1", why === k ? "bg-app font-semibold" : "border-border text-muted")}>{t}</button>)}</div>
        <label className="block"><span className="mb-1 block text-xs text-muted">Đơn vị nhận</span><select className={cn(inputCls, "w-full")} value={unitId} onChange={(e) => setUnitId(e.target.value)}>{s.shippedUnits.map((u) => <option key={u.id} value={u.id}>{u.name} · {u.secretaryName}</option>)}</select></label>
        <label className="block"><span className="mb-1 block text-xs text-muted">Người nhận (MSNV · tên, hoặc tên nếu ngoài Workday)</span><input className={cn(inputCls, "w-full")} value={who} onChange={(e) => setWho(e.target.value)} /></label>
        {s.items.length > 1 && <label className="block"><span className="mb-1 block text-xs text-muted">Món</span><select className={cn(inputCls, "w-full")} value={itemId} onChange={(e) => { setItemId(e.target.value); setSize(""); }}>{s.items.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</select></label>}
        {formsOf(item).length > 0 && (
          <div className="grid grid-cols-2 gap-2">
            <label><span className="mb-1 block text-xs text-muted">Form</span><select className={cn(inputCls, "w-full")} value={form} onChange={(e) => { setForm(e.target.value); setSize(""); }}>{formsOf(item).map((f) => <option key={f} value={f}>{FORM_LABEL[f]}</option>)}</select></label>
            <label><span className="mb-1 block text-xs text-muted">{why === "SWAP" ? "Size mới (xuất đi)" : "Size"}</span><select className={cn(inputCls, "w-full")} value={size} onChange={(e) => setSize(e.target.value)}><option value="">—</option>{sizesOf(item, form as never).map((z) => <option key={z} value={z} disabled={!leftOf(z)}>{z} (còn {leftOf(z)})</option>)}</select></label>
          </div>
        )}
        {why === "SWAP" ? <label className="block"><span className="mb-1 block text-xs text-muted">Size cũ (thư ký gửi trả về)</span><select className={cn(inputCls, "w-full")} value={back} onChange={(e) => setBack(e.target.value)}><option value="">—</option>{sizesOf(item, form as never).map((z) => <option key={z} value={z}>{z}</option>)}</select></label>
          : <label className="block"><span className="mb-1 block text-xs text-muted">Số lượng</span><input type="number" min={1} className={cn(inputCls, "w-24")} value={qty} onChange={(e) => setQty(Math.max(1, Number(e.target.value) || 1))} /></label>}
        <p className="rounded-lg bg-app p-2 text-xs">{why === "LATE" ? "Người đến sau được ghi vào lịch sử với tên đơn vị." : why === "SWAP" ? "Áo size mới xuất đi. Áo size cũ cộng lại vào tồn khi P.HC bấm Nhận lại hàng (áo còn mới, chưa giặt)." : "Áo lỗi không cộng lại vào tồn. Nếu NCC đổi áo lỗi thì dùng Nhập thêm, nguồn NCC giao bù."}</p>
        <p className="text-xs text-muted">Size đã hết thì không chọn được. Thư ký đơn vị nhận email.</p>
        <div className="flex justify-end gap-2"><Button variant="secondary" onClick={onClose}>Huỷ</Button><Button disabled={busy || !who.trim() || (formsOf(item).length > 0 && !size) || (why === "SWAP" && !back)} onClick={() => run(() => campaignCall(`${API}/${id}/stock/out`, { reason: why, unitId, recipient: who, itemId, form, size, qty, backSize: why === "SWAP" ? back : null, issue: init.issue ?? null }, "POST", CONFIRMED_IN_DIALOG), "Đã xuất")}>Xuất</Button></div>
      </div>
    </Modal>
  );
}

function BackModal({ id, doc, onClose, onDone }: { id: string; doc: Stock["pending"][number]; onClose: () => void; onDone: () => void }) {
  const [good, setGood] = useState<Record<string, boolean>>({});
  const { busy, run } = useRun(onDone);
  const goodSel = (lid: string, cls?: string) => <select className={cn(inputCls, "text-xs", cls)} aria-label="Tình trạng áo" value={good[lid] === false ? "bad" : "ok"} onChange={(e) => setGood((m) => ({ ...m, [lid]: e.target.value === "ok" }))}><option value="ok">Còn mới, nhập vào tồn</option><option value="bad">Đã dùng / hỏng, không nhập tồn</option></select>;
  return (
    <Modal open onClose={onClose} title="Nhận lại hàng" maxWidthClass="max-w-2xl">
      <div className="space-y-3 text-sm">
        {/* Điện thoại (Thy 05/11/2026): mỗi người một thẻ — tên + size, lý do, ô Tình trạng áo rộng hết thẻ. */}
        <ul className="divide-y divide-border/60 md:hidden">{doc.lines.map((l) => (
          <li key={l.id} className="space-y-1.5 py-2">
            <div className="flex items-center justify-between gap-2"><span className="min-w-0 font-medium">{l.employeeName}</span><SizeChip label={lbl(l)} n={l.qty} /></div>
            {l.reason && <p className="text-xs text-muted">{l.reason}</p>}
            {goodSel(l.id, "h-10 w-full")}
          </li>
        ))}</ul>
        <table className="w-full text-sm max-md:hidden"><thead><tr className="text-xs text-muted"><th className="py-1 text-left font-medium">Người</th><th className="py-1 text-left font-medium">Form · size</th><th className="py-1 text-left font-medium">Lý do</th><th className="py-1 text-left font-medium">Tình trạng áo</th></tr></thead>
          <tbody>{doc.lines.map((l) => (
            <tr key={l.id} className="border-t border-border/60"><td className="py-1.5">{l.employeeName}</td><td className="py-1.5"><SizeChip label={lbl(l)} n={l.qty} /></td><td className="py-1.5 text-xs">{l.reason}</td>
              <td className="py-1.5">{goodSel(l.id)}</td></tr>
          ))}</tbody></table>
        <p className="text-xs text-muted">Chưa cầm áo trong tay thì đừng bấm. Thư ký gửi thiếu thì bấm Báo thiếu, phiếu quay lại cho thư ký.</p>
        <div className="flex flex-wrap justify-between gap-2">
          <Button variant="danger" disabled={busy} onClick={() => run(() => campaignCall(`${API}/${id}/docs/${doc.id}/receive`, { short: true }, "POST", CONFIRMED_IN_DIALOG), "Đã báo thiếu")}>Báo thiếu</Button>
          <span className="flex gap-2"><Button variant="secondary" onClick={onClose}>Huỷ</Button><Button disabled={busy} onClick={() => run(() => campaignCall(`${API}/${id}/docs/${doc.id}/receive`, { good }, "POST", CONFIRMED_IN_DIALOG), "Đã nhận lại")}>Xác nhận đã nhận lại</Button></span>
        </div>
      </div>
    </Modal>
  );
}

function CancelModal({ id, docId, code, onClose, onDone }: { id: string; docId: string; code: string; onClose: () => void; onDone: () => void }) {
  const [why, setWhy] = useState("");
  const { busy, run } = useRun(onDone);
  return (
    <Modal open onClose={onClose} title={`Huỷ phiếu ${code}?`}>
      <div className="space-y-3 text-sm">
        <p className="text-xs text-muted">Chỉ huỷ phiếu lập nhầm, chưa giao hàng. Tồn trở về như trước khi lập phiếu. Lịch sử vẫn giữ dòng huỷ.</p>
        <input className={cn(inputCls, "w-full")} autoFocus placeholder="Lý do huỷ (bắt buộc)" value={why} onChange={(e) => setWhy(e.target.value)} />
        <div className="flex justify-end gap-2"><Button variant="secondary" onClick={onClose}>Không huỷ</Button><Button variant="danger" disabled={busy || !why.trim()} onClick={() => run(() => campaignCall(`${API}/${id}/docs/${docId}/cancel`, { reason: why }, "POST", CONFIRMED_IN_DIALOG), "Đã huỷ phiếu")}>Huỷ phiếu</Button></div>
      </div>
    </Modal>
  );
}
