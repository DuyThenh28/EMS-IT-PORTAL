"use client";
/**
 * RÀ SOÁT DANH SÁCH (HC) — Thy + HC 09/11/2026.
 * Sau khoá sổ, trước khi gửi hàng: HC mở rà soát ⇒ app đối chiếu Workday (nghỉ việc ⇒ không cấp; chuyển đơn vị
 * ⇒ size đi theo người), thư ký xem lại + báo thêm + cập nhật địa chỉ, HC chốt. Mỗi lần mở → chốt là một dòng lịch sử.
 */
import { useState } from "react";
import useSWR from "swr";
import { Download, History } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { CONFIRMED_IN_DIALOG, confirmTicket } from "@/components/ui/confirm";
import { fetcher } from "@/lib/fetcher";
import { cn } from "@/lib/utils";
import { API, campaignCall, dmy, inputCls, type Campaign, type CampaignReview } from "./shared";

interface Preview {
  quit: number; moved: number; out: number; restored: number; units: number;
  lines: { kind: "QUIT" | "MOVE" | "OUT" | "RESTORE"; name: string; from: string; to: string | null; date: string | null }[];
}
const KIND: Record<Preview["lines"][number]["kind"], string> = { QUIT: "Nghỉ việc — không cấp", MOVE: "Chuyển đơn vị — size đi theo", OUT: "Chuyển đi — không cấp", RESTORE: "Đi làm lại — cấp lại" };

function ChangeList({ p }: { p: Preview }) {
  if (!p.lines.length) return <p className="rounded-lg bg-app px-3 py-2 text-sm text-muted">Workday không có ai nghỉ việc hay chuyển đơn vị so với danh sách hiện tại.</p>;
  return (
    <div className="max-h-64 overflow-y-auto rounded-lg border border-border">
      <table className="w-full text-sm">
        <thead className="sticky top-0 bg-app text-xs text-muted"><tr><th className="px-3 py-1.5 text-left font-medium">Người</th><th className="px-3 py-1.5 text-left font-medium">Thay đổi</th></tr></thead>
        <tbody className="divide-y divide-border">
          {p.lines.map((l, i) => (
            <tr key={i}>
              <td className="px-3 py-1.5">{l.name}<div className="text-xs text-muted">{l.from}</div></td>
              <td className="px-3 py-1.5 text-xs">
                <span className={cn("font-medium", l.kind === "QUIT" || l.kind === "OUT" ? "text-red-700 dark:text-red-300" : "text-main")}>{KIND[l.kind]}</span>
                {l.kind === "QUIT" && l.date && <div className="text-muted">từ {dmy(l.date)}</div>}
                {l.to && <div className="text-muted">→ {l.to}</div>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const summary = (p: Preview) => [p.quit && `${p.quit} nghỉ việc`, p.moved && `${p.moved} chuyển đơn vị`, p.out && `${p.out} chuyển đi`, p.restored && `${p.restored} đi làm lại`].filter(Boolean).join(" · ") || "không có thay đổi";

export function ReviewPanel({ campaign, hc, onChanged }: { campaign: Campaign; hc: boolean; onChanged: () => void }) {
  const { toast } = useToast();
  const [opening, setOpening] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const reviews = campaign.reviews ?? [];
  const current = reviews.find((r) => !r.closedAt) ?? null;
  // Mở được ngay khi có đơn vị HC đã chốt mà chưa gửi hàng — không chờ khoá sổ (Thy 10/11/2026).
  const reviewable = ["OPEN", "CLOSED", "ORDERED"].includes(campaign.status) && campaign.units.some((u) => !u.shipStatus && u.status === "APPROVED");
  const flagged = campaign.units.filter((u) => (u.wd?.quit ?? 0) + (u.wd?.moved ?? 0) > 0).length;
  if (!reviewable && !reviews.length) return null;
  const pend = campaign.units.filter((u) => u.reviewStatus);
  const done = pend.filter((u) => u.reviewStatus === "DONE").length;
  const excel = `${API}/${campaign.id}/export/review.xlsx`;
  const allowNew = campaign.allowNewHires ?? true;

  /** Bật / tắt cho thư ký bổ sung người mới (Thy 20/11/2026) — đổi được ở mọi giai đoạn, vẫn MỘT kế hoạch. */
  async function toggleNew() {
    const next = !allowNew;
    const ok = await confirmTicket({
      title: next ? "Cho thư ký bổ sung nhân viên mới?" : "Không cho bổ sung nhân viên mới?",
      confirmLabel: next ? "Cho bổ sung" : "Không cho",
      body: next ? (
        <div className="space-y-2 text-sm">
          <p>Khi rà soát, người mới vào đơn vị (chưa có size) sẽ có <b>nút chọn size</b> ngay trong danh sách của đơn vị đó.</p>
          <p className="text-muted">{campaign.status === "ORDERED" ? "Đã đặt NCC: size người mới lấy từ tồn kế hoạch; không đủ thì để chờ đợt sau." : "Chưa đặt NCC: size người mới cộng vào file đặt hàng."} Người mới nằm chung danh sách với người cũ, có nhãn “Mới”.</p>
        </div>
      ) : <p className="text-sm">Ẩn nút chọn size của người mới. Người mới đã chọn size trước đó vẫn giữ.</p>,
    });
    if (!ok) return;
    try { await campaignCall(`${API}/${campaign.id}/new-hires`, { allowNewHires: next }, "POST", ok); toast(next ? "Đã cho bổ sung người mới" : "Đã tắt bổ sung người mới", "success"); onChanged(); }
    catch (e) { toast(e instanceof Error ? e.message : "Lỗi", "error"); }
  }

  async function preview(): Promise<Preview | null> {
    try { return ((await fetcher(`${API}/${campaign.id}/review-preview`)) as { data: Preview }).data; }
    catch (e) { toast(e instanceof Error ? e.message : "Không đối chiếu được Workday", "error"); return null; }
  }
  async function close() {
    const left = pend.filter((u) => u.reviewStatus !== "DONE");
    const ok = await confirmTicket({ title: `Chốt rà soát lần ${current!.round}?`, wide: true, confirmLabel: "Chốt rà soát",
      body: (
        <div className="space-y-2 text-sm">
          <p><b>{done}</b>/{pend.length} đơn vị đã xác nhận rà soát. App đối chiếu Workday lần cuối trước khi chốt.</p>
          {left.length > 0 && <p className="rounded-lg bg-amber-50 p-2.5 text-amber-900 dark:bg-amber-900/30 dark:text-amber-100">Chưa xác nhận: {left.slice(0, 5).map((u) => u.name).join(", ")}{left.length > 5 ? `… (${left.length})` : ""}. Danh sách của họ giữ như hiện tại.</p>}
          <p className="text-muted">Sau khi chốt, thư ký không báo thêm được. Cần thì mở rà soát lần mới.</p>
        </div>
      ) });
    if (!ok) return;
    try { await campaignCall(`${API}/${campaign.id}/review-close`, {}, "POST", ok); toast(`Đã chốt rà soát lần ${current!.round}`, "success"); onChanged(); }
    catch (e) { toast(e instanceof Error ? e.message : "Lỗi", "error"); }
  }

  return (
    <section className="space-y-2 rounded-xl border border-border bg-surface p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold">Rà soát danh sách trước khi gửi hàng</h3>
          {current ? (
            <p className="text-sm">Đang rà soát <b>lần {current.round}</b>{current.deadline ? <> · hạn <b>{dmy(current.deadline)}</b></> : null} · <b className="tabular-nums">{done}/{pend.length}</b> đơn vị đã xác nhận</p>
          ) : (
            <p className="text-xs text-muted" title="Mở rà soát: người nghỉ việc (kể cả sắp nghỉ) không cấp, người chuyển đơn vị mang size theo; thư ký xem lại và cập nhật người nhận. Đơn vị đang đăng ký vẫn tự sửa bình thường.">
              {flagged > 0 && <b className="text-amber-700 dark:text-amber-300">⚠ {flagged} đơn vị có thay đổi trên Workday · </b>}
              Mở rà soát để áp thay đổi cho đơn vị <b>P.HC đã chốt</b>.
            </p>
          )}
        </div>
        <div className="flex flex-wrap gap-2 max-md:w-full max-md:[&>*]:flex-1">
          {/* Không còn nút "Cập nhật từ Workday" (Thy 20/11/2026): hệ thống tự áp sau mỗi lượt đồng bộ Workday. */}
          {hc && current && <Button size="sm" onClick={close}>Chốt rà soát</Button>}
          {hc && !current && reviewable && <Button size="sm" onClick={() => setOpening(true)}>{reviews.length ? `Mở rà soát lần ${reviews.length + 1}` : "Mở rà soát"}</Button>}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg bg-app px-3 py-2 text-xs">
        <span className={cn("rounded-full px-2 py-0.5 font-medium", allowNew ? "bg-emerald-100 text-emerald-800" : "bg-slate-200 text-slate-700")}>
          {allowNew ? "Cho bổ sung nhân viên mới" : "Không bổ sung nhân viên mới"}
        </span>
        {campaign.orderDate && <span className="text-muted">Ngày đặt hàng: <b className="text-main">{dmy(campaign.orderDate)}</b></span>}
        {hc && campaign.status !== "CANCELLED" && <button type="button" onClick={toggleNew} className="font-medium text-turquoise-dark hover:underline">{allowNew ? "Tắt" : "Bật cho bổ sung"}</button>}
      </div>
      {/* Lần mới nhất luôn hiện, kèm nút tải file (file = số liệu hiện tại, nên chỉ gắn vào lần mới nhất). */}
      {reviews.length > 0 && <ReviewHistory reviews={reviews.slice(0, 1)} excel={excel} />}
      {reviews.length > 1 && (
        <div>
          <button type="button" onClick={() => setShowHistory((v) => !v)} className="inline-flex items-center gap-1 text-xs font-medium text-turquoise-dark hover:underline"><History size={13} />{showHistory ? "Ẩn các lần trước" : `Các lần rà soát trước (${reviews.length - 1})`}</button>
          {showHistory && <ReviewHistory reviews={reviews.slice(1)} />}
        </div>
      )}
      {opening && <OpenModal cid={campaign.id} allowNew={allowNew} ordered={campaign.status === "ORDERED"} orderDate={campaign.orderedAt ? null : campaign.orderDate ?? null} onClose={() => setOpening(false)} onDone={() => { setOpening(false); onChanged(); }} />}
    </section>
  );
}

function ReviewHistory({ reviews, excel }: { reviews: CampaignReview[]; excel?: string }) {
  return (
    <ul className="mt-2 divide-y divide-border rounded-lg border border-border text-sm">
      {reviews.map((r) => {
        const o = r.openStats ?? {}; const c = r.closeStats ?? null;
        // Chỉ hiện số khác 0 cho gọn (Thy 16/11/2026).
        const nz = (parts: [number | undefined, string][]) => parts.filter(([n]) => n).map(([n, t]) => `${n} ${t}`).join(" · ");
        const opened = nz([[o.quit, "nghỉ việc"], [o.moved, "chuyển đơn vị"], [o.out, "ra ngoài"]]);
        const closed = c ? nz([[c.quit, "nghỉ việc"], [c.movedIn, "chuyển đến"], [c.out, "ra ngoài"], [c.manual, "thư ký báo"], [c.added, "người mới"], [c.waitNext, "chờ đợt sau"]]) : "";
        return (
          <li key={r.id} className="space-y-0.5 px-3 py-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex min-w-0 flex-wrap items-center gap-x-2"><b>Lần {r.round}</b><span className="text-xs text-muted">{r.closedAt && r.closedByName === r.openedByName
                ? `${dmy(r.openedAt) === dmy(r.closedAt) ? `mở & chốt ${dmy(r.closedAt)}` : `${dmy(r.openedAt)} → chốt ${dmy(r.closedAt)}`}${r.openedByName ? ` · ${r.openedByName}` : ""}`
                : `mở ${dmy(r.openedAt)}${r.openedByName ? ` · ${r.openedByName}` : ""}${r.closedAt ? ` → chốt ${dmy(r.closedAt)}${r.closedByName ? ` · ${r.closedByName}` : ""}` : " · đang mở"}`}</span></div>
              {excel && <a href={excel} className="inline-flex items-center justify-center gap-1 whitespace-nowrap rounded-lg border border-border px-3 py-1.5 text-sm font-medium text-main hover:bg-app max-md:w-full"><Download size={14} /> Danh sách sau rà soát{r.closedAt ? "" : " (đến hiện tại)"}</a>}
            </div>
            <div className="text-xs text-muted">
              {opened ? `Lúc mở: ${opened}` : "Lúc mở: chưa có thay đổi"}
              {c && <> · Lúc chốt: {c.confirmed}/{c.units} đơn vị xác nhận{closed ? ` · ${closed}` : ""}</>}
            </div>
            {r.note && <div className="text-xs text-muted">Ghi chú: {r.note}</div>}
          </li>
        );
      })}
    </ul>
  );
}

function OpenModal({ cid, allowNew, ordered, orderDate, onClose, onDone }: { cid: string; allowNew: boolean; ordered: boolean; orderDate: string | null; onClose: () => void; onDone: () => void }) {
  const { toast } = useToast();
  const { data } = useSWR<{ data: Preview }>(`${API}/${cid}/review-preview`, fetcher, { revalidateOnFocus: false });
  const p = data?.data;
  // Chưa đặt NCC mà có Ngày đặt hàng (Thy 20/11/2026) ⇒ điền sẵn hạn xác nhận = TRƯỚC ngày đặt hàng 1 ngày (sửa được),
  // để số người mới kịp cộng vào file đặt hàng. Ngày đó đã qua thì để trống như cũ.
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Ho_Chi_Minh" });
  const dayBefore = orderDate ? new Date(new Date(`${orderDate.slice(0, 10)}T00:00:00Z`).getTime() - 86_400_000).toISOString().slice(0, 10) : "";
  const [deadline, setDeadline] = useState(dayBefore && dayBefore >= today ? dayBefore : "");
  const [note, setNote] = useState("");
  const [notify, setNotify] = useState(true);
  // Bật / tắt bổ sung người mới ngay khi mở rà soát (Thy 20/11/2026) — sếp duyệt cho người mới thì tick ở đây.
  const [newHires, setNewHires] = useState(allowNew);
  const [busy, setBusy] = useState(false);
  async function submit() {
    setBusy(true);
    try {
      if (newHires !== allowNew) await campaignCall(`${API}/${cid}/new-hires`, { allowNewHires: newHires }, "POST", CONFIRMED_IN_DIALOG);
      await campaignCall(`${API}/${cid}/review-open`, { deadline: deadline || null, note: note || null, notify }, "POST", CONFIRMED_IN_DIALOG);
      toast("Đã mở rà soát", "success");
      onDone();
    } catch (e) { toast(e instanceof Error ? e.message : "Lỗi", "error"); } finally { setBusy(false); }
  }
  return (
    <Modal open onClose={busy ? () => {} : onClose} title="Mở rà soát danh sách" maxWidthClass="w-[min(calc(100vw-2rem),44rem)]" centered>
      <div className="space-y-3 text-sm">
        {/* Gọn (Thy 10/11/2026): một câu nói việc sắp làm; có thay đổi Workday mới hiện thêm câu + bảng tên. */}
        {!p ? <p className="text-muted">Đang kiểm tra Workday…</p> : (
          <>
            <p>Mở lại danh sách cho thư ký <b>{p.units} đơn vị đã chốt</b> kiểm tra.</p>
            {p.lines.length > 0 && (
              <>
                <p>Theo Workday: <b>{summary(p)}</b> — sẽ cập nhật vào danh sách khi mở.</p>
                <ChangeList p={p} />
              </>
            )}
          </>
        )}
        <div className="flex flex-wrap items-end gap-x-4 gap-y-1">
          <label className="block space-y-1 sm:w-64"><span className="text-xs text-muted">Hạn thư ký xác nhận rà soát (không bắt buộc)</span><input type="date" className={cn(inputCls, "w-full")} value={deadline} min={today} onChange={(e) => setDeadline(e.target.value)} /></label>
          {orderDate && <p className="pb-2 text-xs text-muted">Ngày đặt hàng NCC: <b className="text-main">{dmy(orderDate)}</b>{deadline && deadline >= orderDate.slice(0, 10) ? <span className="text-amber-700"> — hạn đang sau ngày đặt hàng</span> : ""}</p>}
        </div>
        <label className="block space-y-1"><span className="text-xs text-muted">Ghi chú cho thư ký (không bắt buộc)</span><textarea rows={2} maxLength={1000} className={cn(inputCls, "w-full")} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ví dụ: NCC giao dự kiến 15/12, kiểm lại người chuyển công trường và địa chỉ nhận hàng." /></label>
        <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-border px-3 py-2.5">
          <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0" checked={newHires} onChange={(e) => setNewHires(e.target.checked)} />
          <span><span className="font-medium text-main">Cho thư ký bổ sung nhân viên mới</span><span className="block text-xs text-muted">Người mới vào đơn vị (chưa có size) có nút chọn size.{ordered ? " Đã đặt NCC: lấy từ tồn kế hoạch, thiếu thì chờ đợt sau." : " Size cộng vào file đặt hàng."}</span></span>
        </label>
        {/* Hàng riêng, căn giữa với chữ (Thy 10/11/2026 — trước nằm chung hàng ô ngày nên lệch). */}
        <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-border px-3 py-2.5">
          <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0" checked={notify} onChange={(e) => setNotify(e.target.checked)} />
          <span><span className="font-medium text-main">Gửi email báo thư ký</span><span className="block text-xs text-muted">Mỗi đơn vị đã chốt nhận một email: mở rà soát, hạn, ghi chú của P.HC và nút mở danh sách. Bỏ tick nếu đã báo qua kênh khác.</span></span>
        </label>
        <div className="flex justify-end gap-2 pt-1">
          <Button variant="ghost" size="sm" onClick={onClose} disabled={busy}>Huỷ</Button>
          <Button size="sm" onClick={submit} loading={busy} disabled={!p}>Mở rà soát</Button>
        </div>
      </div>
    </Modal>
  );
}
