"use client";
/**
 * CHIẾN DỊCH ĐỒNG PHỤC — danh sách (Thy 04/11/2026).
 * HC: mọi chiến dịch + nút Tạo. Thư ký: chiến dịch có đơn vị của mình, nút Đăng ký size / Xem.
 * Không dùng UniformAccessGuard: người được gán "chỉ chiến dịch này" không có vai trò module — API tự gác.
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { Lock, Plus, Search, Trash2 } from "lucide-react";
import { TopBar } from "@/components/layout/TopBar";
import { Spinner } from "@/components/ui/Spinner";
import { EmptyState } from "@/components/ui/EmptyState";
import { useUniformMe } from "@/hooks/useUniform";
import { useToast } from "@/components/ui/Toast";
import { confirmAction, confirmTicket } from "@/components/ui/confirm";
import { fetcher } from "@/lib/fetcher";
import { Shirt } from "lucide-react";
import { API, CAMPAIGN_STATUS, Pill, UNIT_STATUS, campaignCall, daysLeft, dmy, useCampaigns, type CampaignListRow } from "@/components/uniform/campaign/shared";
import { cn } from "@/lib/utils";
import { GuideButton } from "@/components/uniform/guide/GuideDock";
import { FiscalYearPicker, effectiveFiscalYears, fiscalYearOptions } from "@/components/uniform/FiscalYearPicker";

/**
 * Trạng thái ở DANH SÁCH (Thy 09/11/2026: không để "Đã đặt NCC"). Đã đặt hàng ⇒ "Đang cấp phát" cho tới khi
 * MỌI đơn vị có hàng đã xác nhận nhận ⇒ "Hoàn thành". Trang chi tiết vẫn có thanh 7 bước đầy đủ.
 */
const LIST_STATUS: Record<string, [string, string]> = {
  DRAFT: CAMPAIGN_STATUS.DRAFT,
  OPEN: CAMPAIGN_STATUS.OPEN,
  CLOSED: CAMPAIGN_STATUS.CLOSED,
  DELIVERING: ["Đang cấp phát", "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200"],
  DONE: ["Hoàn thành", "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300"],
  CANCELLED: CAMPAIGN_STATUS.CANCELLED,
};
const listStatus = (c: CampaignListRow) =>
  c.status !== "ORDERED" ? c.status : (c.shipUnitCount ?? 0) > 0 && (c.receivedCount ?? 0) >= (c.shipUnitCount ?? 0) ? "DONE" : "DELIVERING";
const LATE_LABEL: Record<string, string> = { DRAFT: "Đang chọn size", NOREP: "Chưa có thư ký", RETURNED: "P.HC trả lại, chưa gửi lại" };

/** Năm tài chính bắt đầu 01/07: tháng 7/2026 – 6/2027 = FY2027 (như các trang đồng phục khác). */
const fyOf = (d: Date) => (d.getMonth() >= 6 ? d.getFullYear() + 1 : d.getFullYear());

export default function CampaignListPage() {
  const { me } = useUniformMe();
  const { rows, isLoading, error, mutate } = useCampaigns();
  const { toast } = useToast();
  const router = useRouter();
  const hc = !!me?.isHc;
  const [q, setQ] = useState("");
  // Năm tài chính (Thy 09/11/2026): theo ngày tạo chiến dịch; chưa chọn = năm hiện tại.
  const currentFy = fyOf(new Date());
  const [fyYears, setFyYears] = useState<number[]>([]);
  const fyOfRow = (c: CampaignListRow) => fyOf(new Date(c.createdAt ?? c.openedAt ?? c.deadline));
  const fyFirst = rows.length ? Math.min(...rows.map(fyOfRow)) : null;
  const fyList = fiscalYearOptions(currentFy, fyFirst);
  /** Ô tìm kiếm (Thy 06/11): lọc ngay trên trang theo mã, tên chiến dịch, tên món, tên đơn vị của thư ký. */
  const shown = useMemo(() => {
    const years = new Set(effectiveFiscalYears(fyYears, currentFy));
    const k = fold(q.trim());
    return rows.filter((c) => years.has(fyOfRow(c)) && (!k || fold([c.code, c.name, ...c.items.map((i) => i.name), ...c.myUnits.map((u) => u.name)].join(" ")).includes(k)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, q, fyYears, currentFy]);
  const fyLabel = effectiveFiscalYears(fyYears, currentFy).map((y) => `FY${y}`).join(", ");

  /**
   * Khoá sổ ngay trên dòng (Thy 06/11): chỉ HC, chỉ khi Đang đăng ký VÀ mọi đơn vị đã gửi — nên không đơn vị nào
   * thành "Không gửi kịp". Còn đơn vị chưa gửi thì nút mờ; muốn khoá sớm thì vào trang chiến dịch.
   */
  async function lock(c: CampaignListRow) {
    type Late = { name: string; status: string; secretaryName: string | null; secretaryEmail: string | null; done: number; total: number };
    let p: { approved: { name: string }[]; waiting: { name: string }[]; late: Late[] };
    try {
      p = ((await fetcher(`${API}/${c.id}/close-preview`)) as { data: typeof p }).data;
    } catch (e) {
      return toast(e instanceof Error ? e.message : "Không kiểm tra được kế hoạch", "error");
    }
    // Còn đơn vị chưa gửi (Thy 09/11/2026): báo trước đơn vị nào, thư ký nào phụ trách — chưa khoá.
    if (p.late.length) {
      const go = await confirmAction({
        title: `Chưa khoá sổ được ${c.code}`,
        wide: true,
        confirmLabel: "Mở Theo dõi đăng ký",
        body: (
          <div className="space-y-2 text-sm">
            <p>Còn <b>{p.late.length}</b>/{c.unitCount} đơn vị chưa gửi danh sách. Nhắc thư ký gửi, hoặc vào Theo dõi đăng ký nếu muốn khoá sớm (đơn vị chưa gửi thành “Không gửi kịp”).</p>
            <div className="max-h-72 overflow-y-auto rounded-lg border border-border">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-app text-xs text-muted"><tr><th className="px-3 py-1.5 text-left font-medium">Đơn vị</th><th className="px-3 py-1.5 text-left font-medium">Thư ký</th><th className="px-3 py-1.5 text-left font-medium">Tình trạng</th></tr></thead>
                <tbody className="divide-y divide-border">
                  {p.late.map((u) => (
                    <tr key={u.name}>
                      <td className="px-3 py-1.5">{u.name}</td>
                      <td className="px-3 py-1.5">{u.secretaryName ? <>{u.secretaryName}{u.secretaryEmail && <div className="text-xs text-muted">{u.secretaryEmail}</div>}</> : <span className="text-amber-700 dark:text-amber-300">Chưa có thư ký</span>}</td>
                      <td className="whitespace-nowrap px-3 py-1.5 text-xs">{LATE_LABEL[u.status] ?? u.status}{u.total ? <div className="text-muted">{u.done}/{u.total} người đã chọn size</div> : null}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ),
      });
      if (go) router.push(`/uniform/campaigns/${c.id}`);
      return;
    }
    const left = daysLeft(c.deadline);
    const ok = await confirmTicket({
      title: `Khoá sổ kế hoạch ${c.code}?`,
      confirmLabel: "Khoá sổ",
      body: (
        <div className="space-y-2 text-sm">
          <p><b>{c.name}</b>: tất cả {c.unitCount} đơn vị đã gửi. Sau khi khoá, thư ký không sửa size được nữa.</p>
          <ul className="list-disc space-y-0.5 pl-5">
            <li><b>{p.approved.length}</b> đơn vị P.HC đã chốt</li>
            {p.waiting.length > 0 && <li><b>{p.waiting.length}</b> đơn vị đang chờ P.HC duyệt — vẫn duyệt được sau khi khoá</li>}
          </ul>
          {left && !/quá hạn/i.test(left) && <p className="text-muted">Hạn đăng ký: {dmy(c.deadline)} ({left}).</p>}
          <p className="text-muted">Hệ thống gửi email báo khoá sổ cho thư ký.</p>
        </div>
      ),
    });
    if (!ok) return;
    try {
      await campaignCall(`${API}/${c.id}/close`, { notify: true }, "POST", ok);
      toast(`Đã khoá sổ ${c.code}`, "success");
      mutate();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Không khoá sổ được", "error");
    }
  }

  /** Xoá chiến dịch: chỉ khi Nháp / Đang đăng ký. Hỏi kèm số đơn vị, số người đã chọn size. */
  async function remove(c: CampaignListRow) {
    let p: { units: number; sent: number; people: number };
    try {
      p = ((await fetcher(`${API}/${c.id}/delete-preview`)) as { data: typeof p }).data;
    } catch (e) {
      return toast(e instanceof Error ? e.message : "Không kiểm tra được kế hoạch", "error");
    }
    const ok = await confirmTicket({
      title: `Xoá kế hoạch ${c.code}?`,
      tone: "danger",
      confirmLabel: "Xoá hẳn",
      body: (
        <div className="space-y-2 text-sm">
          <p><b>{c.name}</b> sẽ bị xoá hẳn, không khôi phục được.</p>
          {c.status === "DRAFT" ? (
            <p className="text-muted">Kế hoạch còn nháp, chưa gửi gì cho thư ký.</p>
          ) : (
            <p className="rounded-lg bg-red-50 p-2.5 text-red-900 dark:bg-red-900/30 dark:text-red-100">
              Đã mở cho <b>{p.units} đơn vị</b>{p.people ? <>, <b>{p.people} người</b> đã được chọn size</> : null}{p.sent ? <>, <b>{p.sent} đơn vị</b> đã gửi P.HC</> : null}. Toàn bộ size đã đăng ký sẽ mất. Hệ thống không gửi email báo thư ký.
            </p>
          )}
        </div>
      ),
    });
    if (!ok) return;
    try {
      await campaignCall(`${API}/${c.id}`, {}, "DELETE", ok);
      toast(`Đã xoá kế hoạch ${c.code}`, "success");
      mutate();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Không xoá được", "error");
    }
  }
  const hcView = hc || !!me?.isHcHead;
  /** Giá trị từng dòng — dùng chung cho bảng (máy tính) và thẻ (điện thoại). */
  const rowOf = (c: CampaignListRow) => ({
    href: c.status === "DRAFT" ? `/uniform/campaigns/${c.id}/edit` : `/uniform/campaigns/${c.id}`,
    open: c.status === "DRAFT" ? "Sửa / mở đăng ký" : "Mở",
    pct: c.status === "DRAFT" || !c.unitCount ? 0 : (c.sentCount / c.unitCount) * 100,
    progress: c.status === "DRAFT" ? "Chưa mở" : `${c.sentCount}/${c.unitCount} đơn vị`,
    started: c.openedAt ? dmy(c.openedAt) : "Chưa mở",
    deadline: dmy(c.myUnits[0]?.deadline ?? c.deadline),
    left: c.status === "OPEN" ? daysLeft(c.myUnits[0]?.deadline ?? c.deadline) : "",
  });
  const delBtn = (c: CampaignListRow, cls = "p-1.5") => (
    <button type="button" onClick={() => remove(c)} disabled={c.status !== "DRAFT" && c.status !== "OPEN"}
      title={c.status === "DRAFT" || c.status === "OPEN" ? "Xoá kế hoạch" : "Đã khoá sổ — không xoá được"} aria-label={`Xoá kế hoạch ${c.code}`}
      className={cn("rounded-lg text-muted hover:bg-red-50 hover:text-red-600 disabled:cursor-not-allowed disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-muted dark:hover:bg-red-900/30", cls)}>
      <Trash2 size={15} />
    </button>
  );
  const lockBtn = (c: CampaignListRow, cls = "px-3 py-1.5 text-xs") => {
    // Đã khoá sổ / đặt NCC (Thy 06/11): vẫn hiện nút mờ "Đã khoá sổ" để nhìn là biết đã khoá, không để trống.
    if (c.status === "CLOSED" || c.status === "ORDERED") {
      return (
        <span title={c.status === "ORDERED" ? "Đã khoá sổ và đặt NCC" : "Đã khoá sổ"}
          className={cn("inline-flex cursor-default items-center justify-center gap-1 whitespace-nowrap rounded-lg border border-border font-medium text-muted opacity-50", cls)}>
          <Lock size={13} /> Đã khoá sổ
        </span>
      );
    }
    if (c.status !== "OPEN") return null;
    const rest = c.unitCount - c.sentCount;
    const ready = c.unitCount > 0 && rest <= 0;
    return (
      <button type="button" onClick={() => lock(c)} aria-disabled={!ready}
        title={ready ? "Mọi đơn vị đã gửi — khoá sổ kế hoạch" : `Còn ${rest} đơn vị chưa gửi — bấm để xem đơn vị nào`}
        className={cn("inline-flex items-center justify-center gap-1 whitespace-nowrap rounded-lg border border-indigo-300 font-medium text-indigo-700 hover:bg-indigo-50 aria-disabled:border-border aria-disabled:text-muted aria-disabled:opacity-50 dark:border-indigo-700 dark:text-indigo-300 dark:hover:bg-indigo-900/30", cls)}>
        <Lock size={13} /> Khoá sổ
      </button>
    );
  };
  return (
    <>
      <TopBar title="Kế hoạch đồng phục khác">
        {/* Ô tìm + năm tài chính nằm cùng hàng nút Hướng dẫn (Thy 09/11/2026). Điện thoại: ô tìm rộng hết hàng. */}
        <label className="relative block w-72 max-md:w-full">
          <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Tìm kế hoạch" placeholder={hcView ? "Tìm mã, tên kế hoạch, món…" : "Tìm kế hoạch, món, đơn vị…"}
            className="h-9 w-full rounded-lg border border-border bg-app pl-9 pr-3 text-sm text-main placeholder:text-muted focus:border-navy focus:outline-none" />
        </label>
        <FiscalYearPicker options={fyList} currentFy={currentFy} selected={fyYears} onChange={setFyYears} />
        <GuideButton topic="chien-dich" />
        {hc && (
          <Link href="/uniform/campaigns/new" className="inline-flex items-center gap-1 rounded-lg bg-navy px-3 py-1.5 text-sm font-medium text-white hover:opacity-90">
            <Plus size={14} /> Tạo kế hoạch
          </Link>
        )}
      </TopBar>
      <div className="space-y-3 p-3 md:p-6">
        {isLoading ? (
          <div className="flex justify-center py-16"><Spinner /></div>
        ) : error ? (
          <p className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">{error.message ?? "Không tải được danh sách kế hoạch."}</p>
        ) : rows.length === 0 ? (
          <EmptyState title={hcView ? "Chưa có kế hoạch nào" : "Chưa có kế hoạch nào mở cho đơn vị của bạn"} description={hcView ? "Bấm Tạo kế hoạch để mở đợt cấp áo một lần (áo kỷ niệm, áo ATLĐ…)." : "Khi Hành chính mở kế hoạch, bạn nhận email và kế hoạch hiện ở đây."} />
        ) : shown.length === 0 ? (
          <p className="rounded-xl border border-border bg-surface px-5 py-8 text-center text-sm text-muted">
            {q.trim() ? <>Không có kế hoạch nào khớp “{q.trim()}” trong {fyLabel}.</> : <>Chưa có kế hoạch nào trong {fyLabel}. Chọn năm khác ở ô Năm tài chính.</>}
          </p>
        ) : !hcView ? (
          <SecretaryCards rows={shown} />
        ) : (
          <section className="overflow-hidden rounded-xl border border-border bg-surface">
            {/* Điện thoại (Thy 05/11/2026): mỗi chiến dịch một thẻ — tên + trạng thái, mã · món · hạn, thanh tiến độ, nút Mở + Xoá. */}
            <ul className="divide-y divide-border md:hidden">
              {shown.map((c) => {
                const r = rowOf(c);
                return (
                  <li key={c.id} className="space-y-2 px-4 py-3">
                    <div className="flex items-start justify-between gap-3">
                      <p className="min-w-0 font-semibold leading-snug text-main">{c.name}</p>
                      <Pill map={LIST_STATUS} k={listStatus(c)} className="shrink-0" />
                    </div>
                    <SpecialTodo c={c} hc={hcView} />
                    <p className="text-xs text-muted"><span className="tabular-nums">{c.code}</span> · {c.items.map((i) => i.name).join(" · ")}</p>
                    <p className="text-xs text-muted">Triển khai {r.started} · hạn {r.deadline}{r.left ? ` (${r.left})` : ""}</p>
                    <div className="flex items-center gap-2 text-xs">
                      <span className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-border/70"><span className="block h-full bg-turquoise" style={{ width: `${r.pct}%` }} /></span>
                      <span className="whitespace-nowrap tabular-nums">{r.progress}{c.status === "DRAFT" ? "" : " đã đăng ký"}</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Link href={r.href} className="flex h-10 flex-1 items-center justify-center rounded-lg border border-border text-sm font-medium text-main hover:bg-app">{r.open}</Link>
                      {/* Đã khoá sổ thì không xoá được — trên điện thoại ẩn nút mờ cho gọn. */}
                      {hc && lockBtn(c, "h-10 px-3 text-sm")}
                      {hc && (c.status === "DRAFT" || c.status === "OPEN") && delBtn(c, "grid h-10 w-10 shrink-0 place-items-center border border-border")}
                    </div>
                  </li>
                );
              })}
            </ul>
            <table className="w-full text-sm max-md:hidden">
              <thead>
                <tr className="border-b border-border bg-app/50 text-xs text-muted">
                  <th className="px-5 py-2 text-left font-medium">Mã</th>
                  <th className="px-3 py-2 text-left font-medium">Tên kế hoạch</th>
                  <th className="px-3 py-2 text-left font-medium">Ngày triển khai</th>
                  <th className="px-3 py-2 text-left font-medium">Hạn đăng ký</th>
                  <th className="px-3 py-2 text-left font-medium">Số lượng đơn vị đăng ký</th>
                  <th className="px-3 py-2 text-left font-medium">Trạng thái</th>
                  <th className="px-5 py-2" />
                </tr>
              </thead>
              <tbody>
                {shown.map((c) => (
                  <tr key={c.id} className="border-b border-border/60 last:border-0">
                    <td className="px-5 py-3 text-xs tabular-nums text-muted">{c.code}</td>
                    <td className="px-3 py-3">
                      <div className="font-medium text-main">{c.name}</div>
                      <div className="text-xs text-muted">{c.items.map((i) => i.name).join(" · ")}</div>
                      <SpecialTodo c={c} hc={hcView} />
                    </td>
                    <td className="px-3 py-3 text-xs">{rowOf(c).started}</td>
                    <td className="px-3 py-3 text-xs">
                      {dmy(c.myUnits[0]?.deadline ?? c.deadline)}
                      {c.status === "OPEN" && <div className="text-muted">{daysLeft(c.myUnits[0]?.deadline ?? c.deadline)}</div>}
                    </td>
                    <td className="px-3 py-3">
                      {hcView ? (
                        <span className="flex items-center gap-2 text-xs">
                          <span className="h-1.5 w-28 overflow-hidden rounded-full bg-border/70"><span className="block h-full bg-turquoise" style={{ width: `${rowOf(c).pct}%` }} /></span>
                          <span className="whitespace-nowrap tabular-nums">{rowOf(c).progress}</span>
                        </span>
                      ) : (
                        <div className="flex flex-col gap-1">
                          {c.myUnits.map((u) => (
                            <span key={u.id} className="flex items-center gap-2 text-xs"><span className="text-main">{u.name}</span><Pill map={UNIT_STATUS} k={u.status} /></span>
                          ))}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-3"><Pill map={LIST_STATUS} k={listStatus(c)} className="whitespace-nowrap" /></td>
                    <td className="whitespace-nowrap px-5 py-3 text-right">
                      {hcView ? (
                        <span className="inline-flex items-center gap-1">
                          <Link href={rowOf(c).href} className="rounded-lg border border-border px-3 py-1.5 text-xs font-medium text-main hover:bg-app">
                            {rowOf(c).open}
                          </Link>
                          {hc && lockBtn(c)}
                          {/* Tách nút Xoá khỏi Khoá sổ cho khỏi bấm nhầm. */}
                          {hc && <span className="ml-2">{delBtn(c)}</span>}
                        </span>
                      ) : (
                        c.myUnits.map((u) => (
                          <Link key={u.id} href={`/uniform/campaigns/${c.id}/units/${u.id}`} className="ml-2 rounded-lg bg-navy px-3 py-1.5 text-xs font-medium text-white hover:opacity-90">
                            {u.status === "DRAFT" || u.status === "RETURNED" ? "Đăng ký size" : "Xem"}
                          </Link>
                        ))
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}
      </div>
    </>
  );
}

const SHIP: Record<string, [string, string]> = {
  SENT: ["P.HC đã gửi hàng", "bg-sky-100 text-sky-800 dark:bg-sky-900/40 dark:text-sky-200"],
  RECEIVED: ["Đã nhận hàng", "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200"],
  ISSUE: ["Đã báo vấn đề", "bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-200"],
};

/** Trang Chiến dịch của thư ký (bản thiết kế "rlist"): mỗi đơn vị một thẻ, việc cần làm tiếp nằm ở nút bên phải. */
function SecretaryCards({ rows }: { rows: CampaignListRow[] }) {
  const cards = rows.flatMap((c) => c.myUnits.map((u) => ({ c, u })));
  return (
    <section className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-surface">
      {cards.map(({ c, u }) => {
        const href = `/uniform/campaigns/${c.id}/units/${u.id}`;
        const open = c.status === "OPEN";
        const editable = open && (u.status === "DRAFT" || u.status === "RETURNED");
        const action = u.shipStatus === "SENT" ? ["Xác nhận nhận hàng", true] : editable ? [u.status === "RETURNED" ? "Sửa và gửi lại" : "Đăng ký size", true] : ["Xem", false];
        let sub: React.ReactNode;
        if (u.shipStatus === "SENT") sub = <>P.HC gửi {dmy(u.shippedAt)}{u.omCode ? ` · ${u.omCode}` : ""} · tự xác nhận sau 7 ngày nếu không bấm</>;
        else if (u.shipStatus === "RECEIVED") sub = <>Đã nhận {dmy(u.receivedAt)}{u.omCode ? ` · ${u.omCode}` : ""}</>;
        else if (u.shipStatus === "ISSUE") sub = <>Đã báo vấn đề, chờ P.HC xử lý</>;
        else sub = <>{c.items.map((i) => i.name).join(" · ")} · hạn gửi <b className="text-main">{dmy(u.deadline)}</b>{open ? ` (${daysLeft(u.deadline)})` : ""}</>;
        return (
          // Điện thoại (Thy 05/11/2026): ô hình nhỏ lại, nút chính (Đăng ký size / Xác nhận nhận hàng) xuống dòng riêng, rộng hết thẻ.
          <div key={u.id} className="flex flex-wrap items-center gap-4 px-5 py-4 max-md:gap-3 max-md:px-4 max-md:py-3">
            <span className="grid h-14 w-14 shrink-0 place-items-center rounded-xl bg-app text-turquoise-dark max-md:h-11 max-md:w-11"><Shirt size={24} /></span>
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold text-main">{c.name}</span>
                {u.shipStatus ? <span className={cn("inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium", SHIP[u.shipStatus]?.[1])}>{SHIP[u.shipStatus]?.[0]}</span>
                  : open ? <Pill map={UNIT_STATUS} k={u.status} /> : <Pill map={CAMPAIGN_STATUS} k={c.status} />}
              </div>
              <div className="text-xs text-muted">{u.name} · {sub}</div>
              {c.myUnits[0]?.id === u.id && <SpecialTodo c={c} hc={false} />}
              {editable && u.total ? (
                <div className="flex items-center gap-2 text-xs">
                  <div className="h-1.5 w-44 overflow-hidden rounded-full bg-border/70 max-md:w-auto max-md:min-w-0 max-md:flex-1"><div className="h-full bg-turquoise" style={{ width: `${((u.done ?? 0) / u.total) * 100}%` }} /></div>
                  <span className="whitespace-nowrap tabular-nums">{u.done}/{u.total} người đã xong</span>
                </div>
              ) : null}
            </div>
            <Link href={href} className={cn("whitespace-nowrap rounded-lg px-4 py-2 text-sm font-medium", action[1] && "max-md:flex max-md:h-10 max-md:w-full max-md:items-center max-md:justify-center", action[1] ? "bg-navy text-white hover:opacity-90" : "border border-border text-main hover:bg-app")}>{action[0]}</Link>
          </div>
        );
      })}
    </section>
  );
}

/** Nhãn "N đề nghị cấp đặc biệt chờ duyệt →" dưới tên kế hoạch (Thy 23/11/2026) — bấm tới trang Cấp đặc biệt. */
function SpecialTodo({ c, hc }: { c: CampaignListRow; hc: boolean }) {
  if (!c.specialTodo) return null;
  return (
    <Link href={`/uniform/campaigns/${c.id}/special`} className="mt-1 inline-flex items-center gap-1.5 rounded-full bg-violet-100 px-2 py-0.5 text-xs font-medium text-violet-800 hover:bg-violet-200 dark:bg-violet-900/40 dark:text-violet-200">
      <span className="h-1.5 w-1.5 rounded-full bg-violet-500" aria-hidden />
      {c.specialTodo} {hc ? "đề nghị cấp đặc biệt chờ duyệt" : "áo cấp đặc biệt chờ bạn xác nhận"} →
    </Link>
  );
}

/** Bỏ dấu + chữ thường để tìm "ao thun" vẫn ra "Áo thun". */
function fold(s: string) {
  return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\u0111/g, "d").replace(/\u0110/g, "D").toLowerCase();
}
