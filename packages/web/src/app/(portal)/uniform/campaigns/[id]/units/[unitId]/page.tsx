"use client";
/**
 * ĐĂNG KÝ SIZE của một đơn vị (Thy 04/11/2026).
 * - Thư ký: chọn form + size từng người (tự lưu), Không nhận / Cho nhận lại, Xin thêm (nếu HC cho), Thêm người, Gửi HC, Rút lại.
 * - HC: Nhập thay (đơn vị chưa có thư ký) → Lưu & chốt; hoặc Xem & chốt đơn vị đã gửi: trả lời xin thêm, Chốt danh sách / Trả lại.
 */
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import useSWR from "swr";
import { fetcher } from "@/lib/fetcher";
import { ArrowLeft, Ban, ChevronDown, ChevronRight, Pencil, Plus, Trash2, Undo2 } from "lucide-react";
import { CampaignSteps, UnitSteps } from "@/components/uniform/campaign/CampaignSteps";
import { TopBar } from "@/components/layout/TopBar";
import { Spinner } from "@/components/ui/Spinner";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { CONFIRMED_IN_DIALOG, confirmTicket } from "@/components/ui/confirm";
import { DeliveryDialog, deliveryLine, type Delivery } from "@/components/uniform/campaign/Delivery";
import { useEmployeeSearch, useUniformMe } from "@/hooks/useUniform";
import { FileCard } from "@/components/uniform/campaign/FileViewer";
import { UnitShipment } from "@/components/uniform/campaign/UnitShipment";
import { cn } from "@/lib/utils";
import {
  API, AUTOSAVE, FILE_KIND, FORM_LABEL, Pill, SizeChip, UNIT_STATUS, campaignCall, daysLeft, defaultForm, dmy, fileUrl,
  formsOf, inputCls, pad2, sizesOf, useUnitSheet, type CampaignItem, type Choice, type Form, type ReviewCompareRow, type SheetPerson,
} from "@/components/uniform/campaign/shared";
import { GuideButton } from "@/components/uniform/guide/GuideDock";

type Filter = "all" | "miss" | "no" | "attn";
const choiceOf = (p: SheetPerson, it: CampaignItem): Choice =>
  p.choices[it.id] ?? { form: defaultForm(it, p.gender), size: null, extraQty: null, extraReason: null, extraDecision: null };
const isDone = (p: SheetPerson, items: CampaignItem[]) => !!p.declined || items.filter((i) => formsOf(i).length).every((i) => !!p.choices[i.id]?.size);
/** Chọn form khác giới tính Workday (Thy 20/11/2026) — cùng câu với cột Ghi chú trong file Excel. */
const mismatch = (p: Pick<SheetPerson, "gender">, form: string | null | undefined) =>
  !p.gender || !form || form === "UNI" || form === p.gender ? "" : p.gender === "NU" ? "Giới tính nữ nhưng chọn size nam" : "Giới tính nam nhưng chọn size nữ";
const qty = (c: Choice) => (c.extraQty && c.extraDecision !== "ONE" ? c.extraQty : 1);

export default function UnitSheetPage() {
  const { id, unitId } = useParams<{ id: string; unitId: string }>();
  const router = useRouter();
  const { toast } = useToast();
  const { me } = useUniformMe();
  const { sheet, isLoading, error, mutate } = useUnitSheet(id, unitId);
  const [people, setPeople] = useState<SheetPerson[]>([]);
  const [filter, setFilter] = useState<Filter>("all");
  const [q, setQ] = useState("");
  // Thư ký quản nhiều công trường (Thy 18/11/2026 → 20/11 gom NHÓM theo công trường ngay trong danh sách, bỏ ô chọn).
  // Lưu các nhóm đang THU GỌN.
  const [folded, setFolded] = useState<Set<string>>(new Set());
  const [site, setSite] = useState("");
  const toggleFold = (name: string) => setFolded((s) => { const n = new Set(s); if (n.has(name)) n.delete(name); else n.add(name); return n; });
  const [savedAt, setSavedAt] = useState<Date | null>(null);
  const [saving, setSaving] = useState(false);
  const [extraEdit, setExtraEdit] = useState<{ key: string; itemId: string; qty: number; reason: string } | null>(null);
  const [adding, setAdding] = useState(false);
  const [decisions, setDecisions] = useState<Record<string, "APPROVED" | "ONE">>({});
  const [returning, setReturning] = useState(false);
  const [returnWhy, setReturnWhy] = useState("");
  const [sending, setSending] = useState<"ask" | "busy" | null>(null);
  // Rà soát danh sách (Thy 09/11/2026): xác nhận + địa chỉ; báo người nghỉ / chuyển đi mà Workday chưa có.
  const [reviewing, setReviewing] = useState<"ask" | "busy" | null>(null);
  const [marking, setMarking] = useState<SheetPerson | null>(null);
  // Bảng rà soát (Thy 20/11/2026): "So sánh rà soát" (lúc đăng ký → hiện tại) hoặc "Danh sách size" như cũ.
  const [view, setView] = useState<"compare" | "size">("compare");
  // Đã gửi hàng (Thy 23/11/2026): mặc định mở DANH SÁCH NHẬN HÀNG (danh sách cuối sau rà soát) để thư ký đối chiếu,
  // không mở "So sánh rà soát" (chỉ hiện người có thay đổi, người không đổi bị gập).
  const shipView = useRef(false);
  useEffect(() => {
    if (sheet?.unit.shipStatus && !shipView.current) { shipView.current = true; setView("size"); }
  }, [sheet?.unit.shipStatus]);
  const showReceiveList = useCallback(() => {
    setView("size"); setFilter("all"); setQ(""); setSite("");
    setTimeout(() => document.getElementById("danh-sach-nhan-hang")?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
  }, []);
  const newPeople = useMemo(() => people.filter((p) => p.reviewNew && !p.declined && !p.reviewFlag), [people]);
  const dirty = useRef(new Map<string, SheetPerson>());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => { if (sheet) setPeople(sheet.people); }, [sheet]);

  const items = useMemo(() => sheet?.campaign.items ?? [], [sheet]);
  const editable = !!sheet && (sheet.canEdit || sheet.canProxy);
  const hcDecide = !!sheet?.canDecide;

  const flush = useCallback(async () => {
    if (dirty.current.size === 0) return;
    const rows = [...dirty.current.values()].map((p) => ({
      employeeKey: p.employeeKey, declined: p.declined, name: p.name, gender: p.gender, code: p.code, external: p.external ?? null,
      choices: Object.fromEntries(items.map((it) => [it.id, choiceOf(p, it)])),
    }));
    dirty.current.clear();
    setSaving(true);
    try {
      await campaignCall(`${API}/${id}/units/${unitId}/entries`, { rows }, "PUT", AUTOSAVE);
      setSavedAt(new Date());
    } catch (e) {
      toast(e instanceof Error ? e.message : "Không lưu được", "error");
      mutate();
    } finally {
      setSaving(false);
    }
  }, [id, unitId, items, toast, mutate]);

  const update = (key: string, fn: (p: SheetPerson) => SheetPerson) => {
    setPeople((ps) => ps.map((p) => {
      if (p.employeeKey !== key) return p;
      const n = fn(p);
      dirty.current.set(key, n);
      return n;
    }));
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(flush, 700);
  };
  const setChoice = (p: SheetPerson, it: CampaignItem, patch: Partial<Choice>) =>
    update(p.employeeKey, (x) => ({ ...x, choices: { ...x.choices, [it.id]: { ...choiceOf(x, it), ...patch } } }));

  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  // HC mở để chốt: mặc định lọc "Cần xem" nếu có người cần để ý (bản thiết kế).
  const pickedDefault = useRef(false);
  useEffect(() => {
    if (pickedDefault.current || !sheet) return;
    pickedDefault.current = true;
    if (sheet.canDecide && sheet.people.some((p) => !p.lockedBy && needsLook(p, sheet.campaign.items))) setFilter("attn");
  }, [sheet]);

  if (isLoading) return <><TopBar title="Đăng ký size" /><div className="flex justify-center py-16"><Spinner /></div></>;
  if (error || !sheet) return <><TopBar title="Đăng ký size" /><p className="m-6 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">{error?.message ?? "Không mở được danh sách."}</p></>;

  const { campaign, unit } = sheet;
  // Người đã chuyển đi (movedTo) vẫn hiện ở danh sách cũ nhưng KHÔNG tính vào số áo của đơn vị này.
  const active = people.filter((p) => !p.lockedBy && !p.movedTo && !p.newBlocked);
  const miss = active.filter((p) => !isDone(p, items)).length;
  const declined = active.filter((p) => p.declined).length;
  const attn = (p: SheetPerson) => needsLook(p, items);
  const attnCount = active.filter(attn).length;
  const siteOf = (p: SheetPerson) => (p.external ? "Người ngoài Workday" : p.dept?.trim() || "(Chưa có đơn vị)");
  const sites = [...people.reduce((m, p) => m.set(siteOf(p), (m.get(siteOf(p)) ?? 0) + 1), new Map<string, number>())]
    .sort((a, b) => a[0].localeCompare(b[0], "vi"));
  const siteMiss = (name: string) => active.filter((p) => siteOf(p) === name && !isDone(p, items)).length;
  const shown = people.filter((p) => {
    if (site && siteOf(p) !== site) return false;
    if (q && !`${p.name} ${p.code ?? ""}`.toLowerCase().includes(q.toLowerCase())) return false;
    if (filter === "miss") return !p.lockedBy && !isDone(p, items);
    if (filter === "no") return !!p.declined;
    if (filter === "attn") return attn(p);
    return true;
  });
  // Rà soát / có nhãn Workday (Thy 10/11/2026): người có thay đổi lên ĐẦU danh sách — người mới, nghỉ việc, chuyển đi/đến.
  const changeRank = (p: SheetPerson) => (p.reviewNew && !p.reviewFlag ? 0 : (p.reviewFlag && p.reviewFlag !== "MOVED_IN" && p.reviewFlag !== "MANUAL_IN") || p.movedTo ? 1 : p.reviewFlag === "MOVED_IN" || p.reviewFlag === "MANUAL_IN" || p.wdLabel ? 2 : 3);
  if (people.some((p) => changeRank(p) < 3)) shown.sort((a, b) => changeRank(a) - changeRank(b));
  const totals = (it: CampaignItem) => {
    const m = new Map<string, number>();
    for (const p of active) {
      if (p.declined) continue;
      const c = p.choices[it.id];
      if (formsOf(it).length === 0) { m.set("", (m.get("") ?? 0) + 1); continue; }
      if (!c?.size) continue;
      const k = `${c.form}|${c.size}`;
      m.set(k, (m.get(k) ?? 0) + qty(c));
    }
    return m;
  };
  const allQty = items.reduce((s, it) => s + [...totals(it).values()].reduce((a, b) => a + b, 0), 0);
  const extras = active.flatMap((p) => items.filter((it) => p.choices[it.id]?.extraQty && !p.declined).map((it) => ({ p, it, c: p.choices[it.id] })));

  /** Gửi HC: hộp xác nhận có ô ĐỊA CHỈ GIAO NHẬN bắt buộc (Thy 09/11/2026), điền sẵn địa chỉ lần trước. */
  async function submit() {
    await flush();
    setSending("ask");
  }
  async function doSubmit(delivery: Delivery) {
    setSending("busy");
    try {
      await campaignCall(`${API}/${id}/units/${unitId}/submit`, { delivery }, "POST", CONFIRMED_IN_DIALOG);
      toast("Đã gửi P.HC", "success");
      setSending(null);
      mutate();
    } catch (e) { toast(e instanceof Error ? e.message : "Không gửi được", "error"); setSending("ask"); }
  }
  async function confirmReview(delivery: Delivery) {
    setReviewing("busy");
    try {
      await campaignCall(`${API}/${id}/units/${unitId}/review-confirm`, { delivery }, "POST", CONFIRMED_IN_DIALOG);
      toast("Đã xác nhận rà soát", "success");
      setReviewing(null);
      mutate();
    } catch (e) { toast(e instanceof Error ? e.message : "Lỗi", "error"); setReviewing("ask"); }
  }
  type MarkInput = { kind: "QUIT" | "MOVE"; toUnitId?: string | null; toName?: string | null; reason?: string };
  async function mark(p: SheetPerson, input: MarkInput | null) {
    try {
      await campaignCall(`${API}/${id}/units/${unitId}/review-mark`, { employeeKey: p.employeeKey, mark: input }, "POST", CONFIRMED_IN_DIALOG);
      toast(!input ? `${p.name} được cấp lại` : input.kind === "QUIT" ? `Đã báo ${p.name} nghỉ việc` : `Đã báo ${p.name} chuyển đơn vị`, "success");
      setMarking(null);
      mutate();
    } catch (e) { toast(e instanceof Error ? e.message : "Lỗi", "error"); }
  }
  async function undoMove(p: SheetPerson) {
    const ok = await confirmTicket({ title: `Hoàn tác chuyển ${p.name}?`, body: `${p.name} (kèm size) về lại ${unit.name}. ${p.movedTo} không còn người này.`, confirmLabel: "Hoàn tác" });
    if (!ok) return;
    try { await campaignCall(`${API}/${id}/units/${unitId}/review-unmove`, { employeeKey: p.employeeKey }, "POST", ok); mutate(); }
    catch (e) { toast(e instanceof Error ? e.message : "Lỗi", "error"); }
  }
  /** HC: người mới thêm sau khi đặt NCC — tồn dư không đủ thì "Chờ đợt sau" (Thy 09/11/2026). */
  async function waitNext(p: SheetPerson, wait: boolean) {
    const ok = await confirmTicket(wait
      ? { title: `${p.name} chờ đợt sau?`, body: "Người này mới vào sau khi đặt NCC. Lần gửi hàng này không cấp (tồn kế hoạch không đủ); size giữ lại để cấp đợt sau.", confirmLabel: "Chờ đợt sau" }
      : { title: `Cấp ${p.name} từ tồn kế hoạch?`, body: "Người này được tính lại vào lần gửi hàng về đơn vị, lấy từ tồn dư của kế hoạch.", confirmLabel: "Cấp từ tồn" });
    if (!ok) return;
    try { await campaignCall(`${API}/${id}/units/${unitId}/review-wait`, { employeeKey: p.employeeKey, wait }, "POST", ok); mutate(); }
    catch (e) { toast(e instanceof Error ? e.message : "Lỗi", "error"); }
  }
  async function unmark(p: SheetPerson) {
    const ok = await confirmTicket({ title: `Cấp lại cho ${p.name}?`, body: `Bỏ báo “${p.reviewNote ?? p.declined}”. Người này lại có trong số áo gửi về đơn vị.`, confirmLabel: "Cấp lại" });
    if (ok) mark(p, null);
  }

  async function withdraw() {
    const ok = await confirmTicket({ title: "Rút lại để sửa?", body: "Danh sách mở lại cho bạn sửa. Sửa xong nhớ bấm Gửi P.HC lại.", confirmLabel: "Rút lại" });
    if (!ok) return;
    try { await campaignCall(`${API}/${id}/units/${unitId}/withdraw`, {}, "POST", ok); mutate(); } catch (e) { toast(e instanceof Error ? e.message : "Lỗi", "error"); }
  }
  async function approve() {
    await flush();
    const ok = await confirmTicket({
      title: "Chốt danh sách đơn vị này?",
      wide: true,
      confirmLabel: "Chốt danh sách",
      body: (
        <div className="space-y-2 text-sm">
          <p>{unit.name} · {active.length - declined} người nhận · {allQty} cái</p>
          <TotalsTable items={items} totals={totals} />
          {sheet!.canDecide && <p className="text-muted">Thư ký nhận email báo đã chốt.</p>}
        </div>
      ),
    });
    if (!ok) return;
    try {
      await campaignCall(`${API}/${id}/units/${unitId}/approve`, { decisions }, "POST", ok);
      toast("Đã chốt danh sách", "success");
      router.push(`/uniform/campaigns/${id}`);
    } catch (e) { toast(e instanceof Error ? e.message : "Không chốt được", "error"); }
  }
  async function sendBack() {
    if (!returnWhy.trim()) return toast("Cần ghi lý do trả lại", "error");
    try {
      await campaignCall(`${API}/${id}/units/${unitId}/return`, { reason: returnWhy }, "POST", await confirmTicket({ title: "Trả lại danh sách?", body: `Thư ký nhận email kèm lý do: “${returnWhy}”`, confirmLabel: "Trả lại", tone: "danger" }));
      toast("Đã trả lại", "success");
      router.push(`/uniform/campaigns/${id}`);
    } catch (e) { if (e instanceof Error && e.message !== "Thao tác chưa được xác nhận") toast(e.message, "error"); }
  }

  const inSample = campaign.chartMode === "IN_SAMPLE";
  // Bảng size chung file mẫu áo ⇒ chỉ hiện file mẫu (bỏ qua file bảng size cũ nếu HC từng tải trước khi đổi).
  const chart = inSample ? [] : campaign.files.filter((f) => f.kind.startsWith("CHART"));
  const sample = campaign.files.find((f) => f.kind === "SAMPLE");
  const isHc = !!me?.isHc;
  const reviewActOf = (p: SheetPerson) => (sheet.isOwner && unit.reviewStatus === "PENDING" && !editable && !p.reviewNew
    ? (p.reviewFlag === "MANUAL" ? () => unmark(p) : !p.reviewFlag || p.reviewFlag === "MOVED_IN" || p.reviewFlag === "MANUAL_IN" ? () => setMarking(p) : null)
    : null);
  const undoOf = (p: SheetPerson) => (sheet.isOwner && unit.reviewStatus === "PENDING" && p.canUndoMove ? () => undoMove(p) : null);
  const waitOf = (p: SheetPerson) => (isHc && !unit.shipStatus && (p.reviewFlag === "NEW_LATE" || p.reviewFlag === "WAIT_NEXT") ? () => waitNext(p, p.reviewFlag === "NEW_LATE") : null);
  const compareOn = !!sheet.compare && view === "compare";
  const pendingExtra = extras.filter(({ p, it }) => !decisions[`${p.employeeKey}|${it.id}`]).length;

  return (
    <>
      <TopBar title={campaign.name} subtitle={unit.region ? `${unit.name} · ${REGION_NAME[unit.region] ?? unit.region}` : unit.name}><GuideButton topic="chien-dich" /></TopBar>
      <div className="space-y-4 p-4 sm:p-6">
        {(isHc || me?.isHcHead) && <CampaignSteps campaign={campaign} current="unit" unitHref={`/uniform/campaigns/${id}/units/${unitId}`} />}
        {/* Thư ký: một nút quay lại duy nhất + trạng thái trên cùng một dòng (Thy 05/11 — bỏ link ‹ Chiến dịch trên TopBar và dòng đường dẫn). */}
        <div className="flex flex-wrap items-center gap-3">
          {!(isHc || me?.isHcHead) && (
            <Link href="/uniform/campaigns" className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-2.5 py-1 text-sm hover:bg-app">
              <ArrowLeft size={14} /> Danh sách kế hoạch
            </Link>
          )}
          {unit.shipStatus
            ? <Pill map={SHIP_PILL} k={unit.shipStatus} />
            : <Pill map={UNIT_STATUS} k={unit.status} />}
          <span className="text-sm text-muted">{unit.kind === "SITE" ? "Công trường" : "Khối văn phòng"}{editable && <> · hạn gửi <b className="text-main">{dmy(unit.effectiveDeadline)}</b> ({daysLeft(unit.effectiveDeadline)})</>}</span>
          {/* Cấp đặc biệt (Thy 23/11/2026): lãnh đạo / người ngoài danh sách cần áo ⇒ thư ký đề nghị P.HC cấp từ tồn.
              Chỉ hiện khi P.HC đã nhập hàng NCC (kế hoạch có tồn) — không phụ thuộc đơn vị đã nhận lô của mình chưa. */}
          {sheet.isOwner && !isHc && campaign.status === "ORDERED" && !!campaign.receivedAt && (
            <Link href={`/uniform/campaigns/${id}/special?unit=${unitId}`} className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-2.5 py-1 text-sm hover:bg-app max-md:ml-0">
              <Plus size={14} /> Đề nghị cấp đặc biệt
            </Link>
          )}
        </div>
        {/* HC đã có thanh 7 bước của chiến dịch ở trên ⇒ thanh 4 bước của đơn vị chỉ cho thư ký (Thy 10/11/2026). */}
        {!(isHc || me?.isHcHead) && <UnitSteps unit={unit} campaign={campaign} />}
        {campaign.note && <div className="rounded-lg border border-border bg-surface p-3 text-sm"><b>Ghi chú của P.HC:</b> {campaign.note}</div>}
        {campaign.orderDate && !campaign.orderedAt && (
          <p className="text-sm text-muted">P.HC dự kiến đặt hàng NCC ngày <b className="text-main">{dmy(campaign.orderDate)}</b>{campaign.allowNewHires ? " — người mới vào đơn vị được bổ sung size khi P.HC mở rà soát." : "."}</p>
        )}
        {unit.status === "RETURNED" && <div className="rounded-lg bg-red-50 p-3 text-sm text-red-800 dark:bg-red-900/30 dark:text-red-200"><b>P.HC trả lại:</b> “{unit.returnReason}”. Sửa xong bấm Gửi HC lại.</div>}
        {unit.status === "SENT" && !hcDecide && <div className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-200"><b>Đã gửi P.HC {unit.sentAt ? new Date(unit.sentAt).toLocaleString("vi-VN") : ""}.</b> Danh sách khoá chờ P.HC chốt.{sheet.canWithdraw && " Cần sửa thì bấm Rút lại để sửa."}</div>}
        {unit.status === "APPROVED" && campaign.status !== "ORDERED" && !unit.reviewStatus && <div className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-200"><b>P.HC đã chốt danh sách.</b></div>}
        {unit.status === "LATE" && <div className="rounded-lg bg-red-50 p-3 text-sm text-red-800"><b>Đã khoá sổ.</b> Danh sách chưa gửi nên không có trong số đặt hàng. Liên hệ P.HC nếu cần mở lại.</div>}
        {sheet.canProxy && <div className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-900/30 dark:text-amber-100"><b>P.HC đang nhập thay cho {unit.name}</b> (đơn vị chưa có thư ký). Chọn size xong bấm <b>Lưu & chốt</b>, không cần gửi.</div>}
        {editable && items.some((i) => i.allowExtra) && <div className="rounded-lg bg-sky-50 p-3 text-sm text-sky-900 dark:bg-sky-900/30 dark:text-sky-100"><b>Mỗi người nhận 1 cái.</b> Ai cần nhiều hơn thì bấm <b>Xin thêm</b> ở dòng người đó và ghi lý do. HC đồng ý khi chốt; bạn vẫn gửi HC bình thường.</div>}
        {/* Khung rà soát cho thư ký (Thy 10/11/2026): tiêu đề + hạn · tóm tắt thay đổi bằng ô số · 4 bước đánh số · ghi chú HC · nút. */}
        {sheet.review && unit.reviewStatus && (() => {
          const quit = people.filter((p) => p.reviewFlag === "QUIT").length;
          const out = people.filter((p) => p.reviewFlag === "MOVED_OUT" || p.movedTo).length;
          // Danh sách gửi ban đầu = người đăng ký ở đơn vị này (kể cả người sau đó nghỉ / chuyển đi), không gồm người chuyển đến / người mới.
          const before = people.filter((p) => !p.lockedBy && Object.keys(p.choices).length > 0 && !["MOVED_IN", "MANUAL_IN", "NEW", "NEW_LATE"].includes(p.reviewFlag ?? "")).length;
          const after = active.filter((p) => !p.declined && isDone(p, items)).length;
          const moveIn = people.filter((p) => p.reviewFlag === "MOVED_IN" || p.reviewFlag === "MANUAL_IN").length;
          const manual = people.filter((p) => p.reviewFlag === "MANUAL").length; // nghỉ / chuyển ngoài chiến dịch do thư ký báo
          const stats: [number, string, string][] = ([
            [quit, "nghỉ việc", "bg-red-100 text-red-800"],
            [out, "chuyển đi", "bg-red-100 text-red-800"],
            [moveIn, "chuyển đến", "bg-violet-100 text-violet-800"],
            [newPeople.length, "người mới chưa có size", "bg-emerald-100 text-emerald-800"],
            [manual, "bạn đã báo", "bg-slate-100 text-slate-700"],
          ] as [number, string, string][]).filter(([n]) => n > 0);
          const done = unit.reviewStatus === "DONE";
          return (
            <section className={cn("space-y-3 rounded-xl border-l-4 p-4 text-sm", done ? "border-l-emerald-500 bg-emerald-50 dark:bg-emerald-900/30" : "border-l-amber-500 bg-amber-50 dark:bg-amber-900/30")}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h3 className="text-base font-semibold text-main">Kiểm tra lại danh sách trước khi P.HC gửi hàng</h3>
                  <p className="text-xs text-muted">Rà soát lần {sheet.review.round}{sheet.review.deadline ? <> · hạn <b className="text-main">{dmy(sheet.review.deadline)}</b></> : null}{done ? ` · bạn đã xác nhận ${unit.reviewedAt ? dmy(unit.reviewedAt) : ""}` : ""}</p>
                </div>
                {sheet.isOwner && !done && <Button onClick={() => setReviewing("ask")}>Xác nhận đã rà soát</Button>}
              </div>
              <p className="rounded-lg bg-surface/70 px-3 py-2 text-main">
                Danh sách gửi ban đầu <b className="tabular-nums">{before}</b> người → sau rà soát <b className="tabular-nums">{after}</b> người được cấp
                {newPeople.length > 0 && <span className="text-muted"> (chưa gồm {newPeople.length} người mới chưa chọn size)</span>}
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-medium text-muted">Thay đổi nhân sự:</span>
                {stats.length
                  ? stats.map(([n, t, c]) => <span key={t} className={cn("rounded-full px-2.5 py-0.5 text-xs font-medium", c)}><b>{n}</b> {t}</span>)
                  : <span className="text-xs text-muted">không có</span>}
              </div>
              {!done && (
                <ol className="list-decimal space-y-1 pl-5 text-main">
                  <li>Xem những người có nhãn ở <b>đầu danh sách</b> — app đã cập nhật theo dữ liệu nhân sự (Workday): nghỉ việc thì không cấp, chuyển đến thì giữ size.</li>
                  <li>Ai đã nghỉ hoặc chuyển đi mà <b>chưa có nhãn</b> ⇒ bấm <b>Báo nghỉ / chuyển đi</b> ở dòng người đó.</li>
                  {newPeople.length > 0 && <li><b>Người mới</b> ⇒ chọn size ngay ở dòng của họ{campaign.status === "ORDERED" ? " (áo lấy từ tồn kế hoạch)" : ""}.</li>}
                  <li>Bấm <b>Xác nhận đã rà soát</b> và kiểm tra thông tin người nhận hàng.</li>
                </ol>
              )}
              {sheet.review.note && <p className="rounded-lg bg-surface/70 px-3 py-2"><b>Ghi chú của P.HC:</b> {sheet.review.note}</p>}
            </section>
          );
        })()}
        {unit.status === "APPROVED" && campaign.status === "ORDERED" && <UnitShipment cid={id} uid={unitId} items={items} people={people} canAct={sheet.isOwner} onChanged={() => mutate()} onShowList={showReceiveList} />}
        {hcDecide && <DecideSummary items={items} active={active} totals={totals} />}
        {hcDecide && extras.length > 0 && (
          <section className="space-y-2 rounded-xl border border-amber-300 bg-amber-50 p-4 dark:bg-amber-900/20">
            <h3 className="text-sm font-semibold">Cần HC trả lời ({extras.length})</h3>
            {extras.map(({ p, it, c }) => {
              const k = `${p.employeeKey}|${it.id}`;
              return (
                <div key={k} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <span><b>{p.name}</b> <span className="text-xs text-muted">{p.code} · {FORM_LABEL[c.form ?? ""] ?? ""} {c.size}</span> — xin <b>{c.extraQty} cái</b> {it.name.toLowerCase()}: “{c.extraReason}”</span>
                  <span className="flex gap-1">
                    {(["APPROVED", "ONE"] as const).map((d) => (
                      <button key={d} onClick={() => setDecisions((m) => ({ ...m, [k]: d }))} className={cn("rounded-md border px-2.5 py-1 text-xs", decisions[k] === d ? "border-navy bg-navy text-white" : "border-border bg-surface")}>{d === "APPROVED" ? `Đồng ý ${c.extraQty} cái` : "Chỉ cấp 1"}</button>
                    ))}
                  </span>
                </div>
              );
            })}
          </section>
        )}

        <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_300px]">
          <section id="danh-sach-nhan-hang" className="min-w-0 scroll-mt-4 self-start overflow-hidden rounded-xl border border-border bg-surface">
            <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-2.5">
              {unit.shipStatus && !sheet.compare && <span className="mr-1 text-sm font-semibold">Danh sách nhận hàng</span>}
              {sheet.compare && (
                <span className="mr-1 inline-flex overflow-hidden rounded-lg border border-border text-xs" role="tablist" aria-label="Cách xem danh sách">
                  {([["compare", "So sánh rà soát"], ["size", unit.shipStatus ? "Danh sách nhận hàng" : "Danh sách size"]] as const).map(([k, t]) => (
                    <button key={k} role="tab" aria-selected={view === k} onClick={() => setView(k)} className={cn("px-3 py-1.5", view === k ? "bg-navy font-semibold text-white dark:bg-turquoise dark:text-navy" : "text-muted hover:bg-app")}>{t}</button>
                  ))}
                </span>
              )}
              {!compareOn && ([["all", `Tất cả (${people.length})`], ["miss", `Chưa chọn size (${miss})`], ["no", `Không nhận (${declined})`], ...(hcDecide || isHc ? [["attn", `Cần xem (${attnCount})`]] : [])] as [Filter, string][]).map(([k, t]) => (
                <button key={k} onClick={() => setFilter(k)} className={cn("rounded-md px-2.5 py-1 text-xs", filter === k ? "bg-app font-semibold text-main" : "text-muted")}>{t}</button>
              ))}
              <div className="flex w-full flex-wrap items-center gap-2 sm:ml-auto sm:w-auto">
                {/* Ô chọn công trường (18/11) GIỮ cùng với gom nhóm (Thy 20/11/2026): chọn một nơi ⇒ chỉ nhóm đó. */}
                {!compareOn && sites.length > 1 && (
                  <select aria-label="Lọc theo công trường" className={cn(inputCls, "min-w-0 max-w-full text-xs max-sm:w-full sm:w-60")} value={site} onChange={(e) => setSite(e.target.value)}>
                    <option value="">Tất cả công trường ({sites.length})</option>
                    {sites.map(([name, n]) => {
                      const m = siteMiss(name);
                      return <option key={name} value={name}>{name} · {n} người{m ? ` · ${m} chưa chọn size` : ""}</option>;
                    })}
                  </select>
                )}
                {!compareOn && sites.length > 1 && !site && (
                  <button type="button" className="text-xs font-medium text-turquoise-dark hover:underline"
                    onClick={() => setFolded(folded.size ? new Set() : new Set(sites.map(([n]) => n)))}>{folded.size ? "Mở hết nhóm" : "Thu gọn hết nhóm"}</button>
                )}
                <input className={cn(inputCls, "min-w-0 flex-1 text-xs sm:w-52 sm:flex-none")} placeholder="Tìm tên, MSNV" value={q} onChange={(e) => setQ(e.target.value)} />
                {editable && <Button size="sm" variant="secondary" onClick={() => setAdding(true)}><Plus size={13} className="mr-1 inline" />Thêm người</Button>}
              </div>
            </div>
            {compareOn ? (
              <ReviewCompare siteOf={siteOf} people={people.filter((p) => !q || `${p.name} ${p.code ?? ""}`.toLowerCase().includes(q.toLowerCase()))} items={items} compare={sheet.compare!} round={sheet.review?.round ?? sheet.lastReview?.round ?? null}
                actions={(p) => <RowActions p={p} reviewAct={reviewActOf(p)} onUndoMove={undoOf(p)} hcWait={waitOf(p)} />}
                onPickSize={() => { setView("size"); setFilter("miss"); }} />
            ) : (
            <div className="overflow-x-auto">
                {/* m-cards: điện thoại mỗi người một thẻ (Thy 05/11/2026). */}
                <table className="m-cards w-full text-sm">
                  <thead>
                    <tr className="whitespace-nowrap border-b border-border bg-app/50 text-xs text-muted">
                      <th className="px-4 py-2 text-left font-medium">Nhân viên</th>
                      <th className="px-3 py-2 text-left font-medium">Bộ phận</th>
                      {items.map((it) => <th key={it.id} className="px-3 py-2 text-left font-medium">{items.length > 1 ? it.name : "Form · size"}</th>)}
                      <th className="px-3 py-2 text-left font-medium">Ghi chú</th>
                      <th className="px-4 py-2" />
                    </tr>
                  </thead>
                  <tbody>
                    {/* Gom theo công trường / phòng ban (Thy 20/11/2026): mỗi nhóm một dòng tiêu đề, bấm để thu gọn. */}
                    {(sites.length > 1 ? sites.map(([name]) => [name, shown.filter((p) => siteOf(p) === name)] as const).filter(([, l]) => l.length) : [["", shown] as const]).map(([name, list]) => (
                      <Fragment key={name || "all"}>
                        {name && (
                          <tr className="border-b border-border bg-app/70">
                            <td colSpan={items.length + 4} className="m-full px-4 py-2">
                              <button type="button" onClick={() => toggleFold(name)} className="flex w-full flex-wrap items-center gap-x-2 gap-y-0.5 text-left text-xs">
                                {folded.has(name) ? <ChevronRight size={14} className="shrink-0 text-muted" /> : <ChevronDown size={14} className="shrink-0 text-muted" />}
                                <b className="text-sm text-main">{name}</b>
                                <span className="text-muted">{sites.find(([n]) => n === name)?.[1] ?? list.length} người</span>
                                {siteMiss(name) > 0 ? <span className="rounded-full bg-amber-100 px-2 py-0.5 font-medium text-amber-800">{siteMiss(name)} chưa chọn size</span>
                                  : <span className="rounded-full bg-emerald-100 px-2 py-0.5 font-medium text-emerald-800">đã chọn đủ</span>}
                              </button>
                            </td>
                          </tr>
                        )}
                    {(!folded.has(name) || !!site) && list.map((p) => (
                      <PersonRow key={p.employeeKey} p={p} items={items} editable={editable || !!p.reviewNew} allowExtra={editable} onChoice={setChoice}
                        reviewAct={reviewActOf(p)}
                        onUndoMove={undoOf(p)}
                        hcWait={waitOf(p)}
                        onDecline={() => update(p.employeeKey, (x) => ({ ...x, declined: x.declined ? null : "Không nhận" }))}
                        onRemove={() => { dirty.current.set(p.employeeKey, p); setPeople((ps) => ps.filter((x) => x.employeeKey !== p.employeeKey)); campaignCall(`${API}/${id}/units/${unitId}/entries`, { rows: [{ employeeKey: p.employeeKey, remove: true }] }, "PUT", AUTOSAVE).catch((e) => toast(e.message, "error")); dirty.current.delete(p.employeeKey); }}
                        onExtra={(it) => { const c = choiceOf(p, it); setExtraEdit({ key: p.employeeKey, itemId: it.id, qty: c.extraQty ?? 2, reason: c.extraReason ?? "" }); }}
                        extraPanel={extraEdit?.key === p.employeeKey ? (
                          <ExtraPanel edit={extraEdit} item={items.find((i) => i.id === extraEdit.itemId)!} name={p.name}
                            onCancel={() => setExtraEdit(null)}
                            onChange={setExtraEdit}
                            onSave={() => { const it = items.find((i) => i.id === extraEdit.itemId)!; if (!extraEdit.reason.trim()) return toast("Cần ghi lý do để P.HC xét", "error"); setChoice(p, it, { extraQty: extraEdit.qty, extraReason: extraEdit.reason, extraDecision: "PENDING" }); setExtraEdit(null); }}
                            onDelete={p.choices[extraEdit.itemId]?.extraQty ? () => { setChoice(p, items.find((i) => i.id === extraEdit.itemId)!, { extraQty: null, extraReason: null, extraDecision: null }); setExtraEdit(null); } : undefined} />
                        ) : null} />
                    ))}
                      </Fragment>
                    ))}
                    <tr className="border-t-2 border-border bg-app/60 align-top">
                      <td className="m-full px-4 py-3 font-semibold" colSpan={2}>
                        Tổng cộng
                        <div className="mt-1 text-xs font-normal text-muted">{active.length - miss - declined} người đã chọn size{miss ? <> · <span className="text-amber-600">{miss} chưa chọn</span></> : ""}{declined ? ` · ${declined} không nhận` : ""}</div>
                      </td>
                      {items.map((it) => {
                        const t = totals(it);
                        return (
                          <td key={it.id} className="m-full px-3 py-3">
                            {formsOf(it).length === 0 ? <b>{pad2(t.get("") ?? 0)} cái</b> : formsOf(it).map((f) => {
                              const xs = sizesOf(it, f).filter((s) => t.get(`${f}|${s}`));
                              const sum = xs.reduce((a, s) => a + (t.get(`${f}|${s}`) ?? 0), 0);
                              return (
                                <div key={f} className="mb-1 flex flex-wrap items-center gap-1">
                                  <span className="w-9 text-xs font-semibold">{FORM_LABEL[f]}</span>
                                  {xs.length ? xs.map((s) => <SizeChip key={s} label={s} n={t.get(`${f}|${s}`)!} />) : <span className="text-xs text-muted">—</span>}
                                  <span className="ml-1 text-xs font-semibold tabular-nums">Cộng: {pad2(sum)}</span>
                                </div>
                              );
                            })}
                          </td>
                        );
                      })}
                      <td className="m-hide" />
                      <td className="m-full px-4 py-3 text-right"><div className="text-2xl font-bold tabular-nums">{allQty} <span className="text-xs font-normal text-muted sm:block">cái</span></div></td>
                    </tr>
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <aside className="space-y-3 xl:sticky xl:top-4 xl:self-start">
            {/* Khối THAO TÁC đầu cột phải (Thy 20/11/2026): thay thanh lơ lửng cuối trang — tiến độ + nút xếp dọc,
                màn rộng dính theo khi cuộn; màn hẹp nằm ngay dưới danh sách. */}
            {(editable || sheet.canEdit || sheet.canWithdraw || sheet.canProxy || hcDecide) && (
              <section className="space-y-3 rounded-xl border border-border bg-surface p-4">
                <div className="space-y-1.5">
                  <div className="flex items-baseline justify-between gap-2 text-sm">
                    <h3 className="font-semibold">Tiến độ</h3>
                    <span className="tabular-nums text-muted">{active.length - miss}/{active.length} người</span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-border/70"><div className="h-full bg-turquoise" style={{ width: `${active.length ? ((active.length - miss) / active.length) * 100 : 0}%` }} /></div>
                  <p className={cn("text-xs", miss ? "text-amber-700 dark:text-amber-300" : "text-muted")}>{miss ? <>Còn <b>{miss}</b> người chưa chọn size</> : "Đã xong cả danh sách"}</p>
                  {editable && <p className="text-xs text-muted">{saving ? "Đang lưu…" : savedAt ? `Tự lưu lúc ${savedAt.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })}` : "Tự lưu khi chọn"}</p>}
                </div>
                <div className="flex flex-col gap-2 [&>button]:w-full">
                  {sheet.canEdit && <Button onClick={submit} disabled={miss > 0 || saving}>{unit.status === "RETURNED" ? "Gửi P.HC lại" : "Gửi P.HC"}</Button>}
                  {sheet.canWithdraw && <Button variant="secondary" onClick={withdraw}>Rút lại để sửa</Button>}
                  {sheet.canProxy && <><Button onClick={approve} disabled={miss > 0 || saving}>Lưu & chốt</Button><Button variant="secondary" onClick={() => router.push(`/uniform/campaigns/${id}`)}>Để sau</Button></>}
                  {hcDecide && (returning ? (
                    <>
                      <textarea className={cn(inputCls, "min-h-20 w-full")} autoFocus placeholder="Lý do trả lại (thư ký nhận qua email)" value={returnWhy} onChange={(e) => setReturnWhy(e.target.value)} />
                      <Button variant="danger" onClick={sendBack}>Xác nhận trả lại</Button>
                      <Button variant="secondary" onClick={() => setReturning(false)}>Huỷ</Button>
                    </>
                  ) : (
                    <>
                      {pendingExtra > 0 && <p className="text-xs text-muted">Trả lời {pendingExtra} người xin thêm trước khi chốt</p>}
                      <Button onClick={approve} disabled={pendingExtra > 0}>Chốt danh sách</Button>
                      <Button variant="secondary" className="text-red-600" onClick={() => setReturning(true)}>Trả lại</Button>
                    </>
                  ))}
                </div>
              </section>
            )}
            <section className="space-y-2 rounded-xl border border-border bg-surface p-4">
              <h3 className="text-sm font-semibold">Mẫu áo và bảng size</h3>
              {[sample, ...chart].filter(Boolean).map((f) => (
                <FileCard key={f!.id} compact label={f!.kind === "SAMPLE" && inSample ? "Mẫu áo & bảng size" : FILE_KIND[f!.kind]} target={{ name: f!.fileName, url: fileUrl(campaign.id, f!), downloadUrl: fileUrl(campaign.id, f!, true), mimeType: f!.mimeType }} />
              ))}
              {!sample && chart.length === 0 && <p className="text-xs text-muted">P.HC chưa tải file.</p>}
              <p className="text-xs text-muted">Giữa hai size thì chọn size lớn hơn.</p>
            </section>
            {unit.deliveryAddress && (
              <section className="space-y-1 rounded-xl border border-border bg-surface p-4">
                <h3 className="text-sm font-semibold">Thông tin người nhận</h3>
                {unit.deliveryName && <p className="text-sm text-main"><b>{unit.deliveryName}</b>{unit.deliveryPhone ? <> · <a href={`tel:${unit.deliveryPhone}`} className="text-turquoise-dark hover:underline">{unit.deliveryPhone}</a></> : null}</p>}
                <p className="text-sm text-main">{deliveryLine(unit)}</p>
              </section>
            )}
          </aside>
        </div>
      </div>

      {/* Gửi HC: tóm tắt size + thông tin giao nhận tách ô (Thy 10/11/2026). */}
      <DeliveryDialog
        open={!!sending} busy={sending === "busy"}
        title={unit.status === "RETURNED" ? "Gửi lại danh sách cho P.HC?" : "Gửi danh sách cho P.HC?"}
        confirmLabel="Gửi P.HC" seed={sheet.suggestedDelivery}
        onConfirm={(d) => doSubmit(d)}
        onClose={() => setSending(null)}
      >
        <div className="space-y-2">
          <p>{unit.name} · {campaign.name}</p>
          <TotalsTable items={items} totals={totals} />
          {declined > 0 && <p>{declined} người không nhận.</p>}
          {extras.length > 0 && <p>{extras.length} người xin thêm — HC trả lời khi chốt.</p>}
        </div>
      </DeliveryDialog>

      <DeliveryDialog
        open={!!reviewing} busy={reviewing === "busy"}
        title={`Xác nhận đã rà soát ${unit.name}?`}
        confirmLabel="Xác nhận đã rà soát" seed={sheet.suggestedDelivery}
        onConfirm={(d) => confirmReview(d)}
        onClose={() => setReviewing(null)}
      >
        <div className="space-y-1">
          <p>{active.length - declined} người nhận · {declined} không cấp (nghỉ việc, chuyển đi, không nhận).</p>
          {newPeople.filter((p) => !isDone(p, items)).length > 0 && <p className="rounded-lg bg-amber-50 p-2 text-amber-900 dark:bg-amber-900/30 dark:text-amber-100">{newPeople.filter((p) => !isDone(p, items)).length} người mới chưa chọn size sẽ <b>không được cấp</b>. Chọn size cho họ trước nếu cần.</p>}
          <p className="text-muted">Kiểm tra lại thông tin giao hàng bên dưới, sửa nếu đổi người nhận / địa chỉ.</p>
        </div>
      </DeliveryDialog>
      {marking && <MarkDialog person={marking} targetsUrl={`${API}/${id}/units/${unitId}/move-targets`} onClose={() => setMarking(null)} onSubmit={(m) => mark(marking, m)} />}

      {adding && <AddPersonModal allowExternal={campaign.allowExternal} existing={new Set(people.map((p) => p.employeeKey))} onClose={() => setAdding(false)}
        onAdd={(p) => { setPeople((ps) => [...ps, p]); dirty.current.set(p.employeeKey, p); flush().then(() => mutate()); setAdding(false); }} />}
    </>
  );
}

function TotalsTable({ items, totals }: { items: CampaignItem[]; totals: (it: CampaignItem) => Map<string, number> }) {
  return (
    <div className="space-y-1">
      {items.map((it) => {
        const t = totals(it);
        return (
          <div key={it.id} className="rounded-lg border border-border p-2">
            <div className="mb-1 text-xs font-semibold">{it.name}</div>
            {formsOf(it).length === 0 ? <span className="text-xs">{t.get("") ?? 0} cái</span> : formsOf(it).map((f) => (
              <div key={f} className="flex flex-wrap items-center gap-1 text-xs"><span className="w-10">{FORM_LABEL[f]}</span>
                {sizesOf(it, f).filter((s) => t.get(`${f}|${s}`)).map((s) => <SizeChip key={s} label={s} n={t.get(`${f}|${s}`)!} />)}</div>
            ))}
          </div>
        );
      })}
    </div>
  );
}

const IconBtn = ({ children, className, ...rest }: React.ButtonHTMLAttributes<HTMLButtonElement>) => (
  <button {...rest} className={cn("inline-flex items-center justify-center gap-1 whitespace-nowrap rounded-lg border border-border bg-surface px-2.5 py-1 text-xs disabled:cursor-not-allowed disabled:opacity-40", className)}>{children}</button>
);

/** Người HC nên xem kỹ khi chốt: không nhận, ngoài Workday, được thêm, xin thêm, chọn form khác giới tính. */
function needsLook(p: SheetPerson, items: CampaignItem[]) {
  return !!p.declined || !!p.external || !!p.added || items.some((it) => { const c = p.choices[it.id]; return !!c?.extraQty || (!!c?.form && c.form !== "UNI" && !!p.gender && c.form !== p.gender); });
}

/**
 * Báo nghỉ / chuyển đi (Thy 10/11/2026): chọn trường hợp; "Chuyển sang" = ô GÕ ĐỂ TÌM trong mọi dự án / phòng ban Workday
 * (đơn vị có trong chiến dịch lên đầu ⇒ size đi theo), không có thì gõ tên tự do (⇒ ngoài chiến dịch, không cấp); lý do.
 */
type MoveTarget = { label: string; kind: "UNIT" | "SITE" | "BO"; unitId: string | null };
const foldVi = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\u0111/g, "d").replace(/\u0110/g, "D").toLowerCase();
function MarkDialog({ person, targetsUrl, onClose, onSubmit }: { person: SheetPerson; targetsUrl: string; onClose: () => void; onSubmit: (m: { kind: "QUIT" | "MOVE"; toUnitId?: string | null; toName?: string | null; reason?: string }) => Promise<void> }) {
  const [kind, setKind] = useState<"QUIT" | "MOVE">("QUIT");
  const [q, setQ] = useState("");
  const [picked, setPicked] = useState<MoveTarget | null>(null);
  const [listOpen, setListOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const { data } = useSWR<{ data: MoveTarget[] }>(kind === "MOVE" ? targetsUrl : null, fetcher, { revalidateOnFocus: false });
  const all = data?.data ?? [];
  const k = foldVi(q.trim());
  const matches = (k ? all.filter((t) => foldVi(t.label).includes(k)) : all).slice(0, 60);
  const typed = q.trim();
  const ok = kind === "QUIT" || !!picked || typed.length >= 2;
  async function submit() {
    if (!ok) return;
    setBusy(true);
    await onSubmit(kind === "QUIT" ? { kind, reason } : picked?.unitId ? { kind, toUnitId: picked.unitId, reason } : { kind, toName: picked?.label ?? typed, reason });
    setBusy(false);
  }
  const opt = (v: "QUIT" | "MOVE", t: string, d: string) => (
    <label className={cn("flex cursor-pointer items-start gap-2.5 rounded-lg border px-3 py-2.5", kind === v ? "border-navy bg-app" : "border-border")}>
      <input type="radio" name="mark-kind" className="mt-0.5 h-4 w-4 shrink-0" checked={kind === v} onChange={() => setKind(v)} />
      <span><span className="font-medium text-main">{t}</span><span className="block text-xs text-muted">{d}</span></span>
    </label>
  );
  const KIND_LABEL: Record<MoveTarget["kind"], string> = { UNIT: "size đi theo", SITE: "công trường", BO: "văn phòng" };
  return (
    <Modal open onClose={busy ? () => {} : onClose} title={`Báo ${person.name} nghỉ / chuyển đi`} maxWidthClass="w-[min(calc(100vw-2rem),34rem)]" centered>
      <div className="space-y-3 text-sm">
        <p className="text-muted">Dùng khi Workday chưa cập nhật. P.HC thấy ngay trong danh sách.</p>
        <div className="grid gap-2 sm:grid-cols-2">
          {opt("QUIT", "Đã nghỉ việc", "Không cấp áo")}
          {opt("MOVE", "Chuyển sang đơn vị khác", "Chọn hoặc gõ tên đơn vị")}
        </div>
        {kind === "MOVE" && (
          <div className="space-y-1.5">
            <span className="text-xs font-medium text-muted">Chuyển sang</span>
            <input className={cn(inputCls, "w-full")} value={picked ? picked.label : q} placeholder={data ? "Gõ tên dự án / phòng ban…" : "Đang tải danh sách đơn vị…"}
              onFocus={() => setListOpen(true)}
              onChange={(e) => { setPicked(null); setQ(e.target.value); setListOpen(true); }} />
            {listOpen && !picked && (
              <ul className="max-h-52 overflow-y-auto rounded-lg border border-border bg-surface py-1" role="listbox">
                {matches.map((t) => (
                  <li key={`${t.kind}|${t.label}`}>
                    <button type="button" onClick={() => { setPicked(t); setListOpen(false); }} className="flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left hover:bg-app">
                      <span className="text-main">{t.label}</span>
                      <span className={cn("shrink-0 rounded-full px-1.5 text-[11px]", t.unitId ? "bg-violet-100 text-violet-800" : "bg-slate-100 text-slate-600")}>{KIND_LABEL[t.kind]}</span>
                    </button>
                  </li>
                ))}
                {typed.length >= 2 && !matches.some((t) => foldVi(t.label) === k) && (
                  <li><button type="button" onClick={() => { setPicked({ label: typed, kind: "SITE", unitId: null }); setListOpen(false); }} className="w-full px-3 py-1.5 text-left text-turquoise-dark hover:bg-app">Dùng tên đã gõ: “{typed}”</button></li>
                )}
                {data && !matches.length && typed.length < 2 && <li className="px-3 py-1.5 text-xs text-muted">Không có đơn vị phù hợp</li>}
              </ul>
            )}
            {picked && (
              <p className="flex items-center gap-2 text-xs">
                <span className={picked.unitId ? "text-violet-800" : "text-muted"}>{picked.unitId ? "Người này cùng size chuyển sang đơn vị đó; bấm nhầm thì Hoàn tác." : "Không cấp áo cho người này ở đợt này."}</span>
                <button type="button" className="text-turquoise-dark hover:underline" onClick={() => { setPicked(null); setQ(""); setListOpen(true); }}>Đổi</button>
              </p>
            )}
          </div>
        )}
        <label className="block space-y-1"><span className="text-xs font-medium text-muted">Lý do / ghi chú (không bắt buộc)</span>
          <textarea rows={2} maxLength={200} className={cn(inputCls, "w-full")} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={kind === "QUIT" ? "Ví dụ: nghỉ từ 10/11, đã bàn giao" : "Ví dụ: điều động từ 15/11 theo quyết định số…"} />
        </label>
        <div className="flex justify-end gap-2 pt-1">
          <Button variant="ghost" size="sm" onClick={onClose} disabled={busy}>Huỷ</Button>
          <Button size="sm" variant={kind === "QUIT" ? "danger" : "primary"} onClick={submit} loading={busy} disabled={!ok}>{kind === "QUIT" ? "Báo nghỉ việc" : "Báo chuyển đơn vị"}</Button>
        </div>
      </div>
    </Modal>
  );
}

const REVIEW_PILL: Record<string, string> = { QUIT: "Nghỉ việc", MOVED_OUT: "Đã chuyển đi", MANUAL: "Thư ký báo không cấp", WAIT_NEXT: "Chờ đợt sau" };
const NEW_BADGE: Record<string, [string, string]> = {
  NEW: ["Mới — cộng vào đơn đặt", "bg-emerald-100 text-emerald-800"],
  NEW_LATE: ["Mới — lấy từ tồn kế hoạch", "bg-amber-100 text-amber-800"],
};

type Note = { title: string; tone: "violet" | "sky" | "emerald" | "amber" | "red"; detail?: string; source?: string };
const TONE_DOT: Record<Note["tone"], string> = { violet: "bg-violet-500", sky: "bg-sky-500", emerald: "bg-emerald-500", amber: "bg-amber-500", red: "bg-red-500" };
const TONE_TEXT: Record<Note["tone"], string> = {
  violet: "text-violet-800 dark:text-violet-300", sky: "text-sky-800 dark:text-sky-300", emerald: "text-emerald-800 dark:text-emerald-300",
  amber: "text-amber-800 dark:text-amber-300", red: "text-red-700 dark:text-red-300",
};
/** Tách "Chuyển đến từ X (Workday 20/11/2026)" ⇒ { detail: "Từ X", source: "Workday · 20/11/2026" }. */
function splitMove(text: string | null | undefined): Pick<Note, "detail" | "source"> {
  if (!text) return {};
  const m = text.match(/^Chuyển đến\s+từ\s+(.+?)(?:\s*\(([^()]*)\))?$/i);
  if (!m) return { detail: text };
  const src = m[2]?.trim().replace(/^(Workday|thư ký báo)\s+/i, "$1 · ");
  return { detail: `Từ ${m[1]}`, source: src ? src.charAt(0).toUpperCase() + src.slice(1) : undefined };
}
function notesOf(p: SheetPerson): Note[] {
  const out: Note[] = [];
  if (p.reviewFlag === "MOVED_IN" || p.reviewFlag === "MANUAL_IN") out.push({ title: "Chuyển đến", tone: "violet", ...splitMove(p.reviewNote), ...(p.reviewFlag === "MANUAL_IN" && !p.reviewNote?.includes("(") ? { source: "Thư ký báo" } : {}) });
  if (NEW_BADGE[p.reviewFlag ?? ""]) out.push({ title: NEW_BADGE[p.reviewFlag!][0], tone: p.reviewFlag === "NEW_LATE" ? "amber" : "emerald" });
  if (p.reviewNew && !p.reviewFlag) out.push({ title: "Mới vào đơn vị", tone: "emerald", detail: "Chọn size để bổ sung vào đơn" });
  if (p.wdLabel && !p.reviewFlag) out.push({ title: p.wdLabel.kind === "QUIT" ? "Nghỉ việc" : "Chuyển đơn vị", tone: p.wdLabel.kind === "QUIT" ? "red" : "violet", detail: p.wdLabel.text, source: "Theo Workday · áp khi P.HC mở rà soát" });
  for (const f of p.flags) {
    const m = f.match(/^(Nghỉ việc|Mới vào)\s+(\d{1,2}\/\d{1,2}\/\d{4})$/);
    if (m) out.push({ title: m[1], tone: m[1] === "Nghỉ việc" ? "red" : "sky", source: `Workday · ${m[2]}` });
    else out.push({ title: f, tone: "sky" });
  }
  return out;
}
function PersonNotes({ notes }: { notes: Note[] }) {
  return (
    <ul className="space-y-1.5">
      {notes.map((n, i) => (
        <li key={i} className="flex gap-2 text-xs leading-snug">
          <span className={cn("mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full", TONE_DOT[n.tone])} aria-hidden />
          <span className="min-w-0">
            <span className={cn("font-semibold", TONE_TEXT[n.tone])}>{n.title}</span>
            {n.detail && <span className="block text-main">{n.detail}</span>}
            {n.source && <span className="block text-[11px] text-muted">{n.source}</span>}
          </span>
        </li>
      ))}
    </ul>
  );
}

function PersonRow({ p, items, editable, onChoice, onDecline, onRemove, onExtra, extraPanel, reviewAct, hcWait, onUndoMove, allowExtra = true }: {
  p: SheetPerson; items: CampaignItem[]; editable: boolean; extraPanel: React.ReactNode; reviewAct?: (() => void) | null; onUndoMove?: (() => void) | null;
  hcWait?: (() => void) | null; allowExtra?: boolean;
  onChoice: (p: SheetPerson, it: CampaignItem, patch: Partial<Choice>) => void; onDecline: () => void; onRemove: () => void; onExtra: (it: CampaignItem) => void;
}) {
  if (p.movedTo) {
    return (
      <tr className="border-b border-border/60 bg-app/40 text-muted">
        <td className="m-full px-4 py-2.5"><span className="line-through decoration-slate-400">{p.name}</span><div className="text-xs">{p.code}</div></td>
        <td className="m-hide px-3 py-2.5 text-xs">{p.dept}</td>
        <td colSpan={items.length + 2} className="px-3 py-2.5 text-xs">
          <span className="rounded-full bg-red-100 px-2 py-0.5 font-medium text-red-700">Đã chuyển đi</span>{" "}
          sang <b className="text-main">{p.movedTo}</b> {p.manualMove ? "(thư ký báo)" : "theo Workday"}
          <RegionMove p={p} /> — size{" "}
          {items.map((it) => { const c = p.choices[it.id]; return c?.size ? <span key={it.id} className="line-through">{FORM_LABEL[c.form ?? ""] ?? ""} {c.size}</span> : null; })}
          {" "}đi theo người, không tính ở đơn vị này
          {onUndoMove && <button type="button" onClick={onUndoMove} className="ml-2 inline-flex items-center gap-1 rounded-md border border-border bg-surface px-2 py-0.5 text-xs text-main hover:bg-app"><Undo2 size={12} />Hoàn tác</button>}
        </td>
      </tr>
    );
  }
  if (p.lockedBy) {
    return (
      <tr className="border-b border-border/60 text-muted">
        <td className="m-full px-4 py-2.5">{p.name}<div className="text-xs">{p.code}</div></td>
        <td className="m-hide px-3 py-2.5 text-xs">{p.dept}</td>
        <td colSpan={items.length + 2} className="px-3 py-2.5 text-xs">Đã có trong danh sách của {p.lockedBy}</td>
      </tr>
    );
  }
  const need = editable && !p.declined && items.some((i) => formsOf(i).length && !p.choices[i.id]?.size);
  const extraItem = allowExtra ? items.find((i) => i.allowExtra) : undefined;
  const ex = extraItem ? p.choices[extraItem.id] : null;
  return (
    <>
      <tr className={cn("border-b border-border/60", need && "shadow-[inset_3px_0_0] shadow-amber-400")}>
        <td className={cn("m-full px-4 py-2.5", !editable && items.length === 1 && "max-md:!pr-24")}>
          <span className="font-medium text-main sm:font-normal">{p.name}</span>
          <div className="text-xs text-muted">{p.external ? <span className="rounded bg-amber-100 px-1.5 text-amber-800">Ngoài Workday</span> : p.code}</div>
        </td>
        <td className="m-full px-3 py-2.5 text-xs text-muted">
          {p.external ? [p.external.type, p.external.company].filter(Boolean).join(" · ") : p.dept}
          {/* Miền (Thy 18/11/2026): luân chuyển khác miền ⇒ "Miền A → Miền B", không thì miền của người đó. */}
          {p.regionMove ? <RegionMove p={p} block /> : p.region && <span className="block text-[11px] text-slate-500">{REGION_NAME[p.region] ?? p.region}</span>}
        </td>
        {p.declined ? (
          <td colSpan={items.length} className="px-3 py-2.5">
            {isMovedAway(p) && sizeText(p, items) && <b className="mr-1.5 whitespace-nowrap text-main">{sizeText(p, items)}</b>}
            <span className={cn("rounded-full px-2 py-0.5 text-xs", p.reviewFlag && p.reviewFlag !== "MOVED_IN" ? "bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-200" : "bg-slate-100 text-slate-600")}>{REVIEW_PILL[p.reviewFlag ?? ""] ?? "Không nhận"}</span>{" "}
            <span className="text-xs text-muted">{p.reviewNote ?? p.declined}</span>
          </td>
        ) : items.map((it) => {
          const c = choiceOf(p, it);
          const forms = formsOf(it);
          if (forms.length === 0) return <td key={it.id} data-label={it.name} className="px-3 py-2.5 text-xs text-muted"><span>1 cái</span></td>;
          if (!editable) return (
            <td key={it.id} data-label={items.length > 1 ? it.name : undefined} className={cn("whitespace-nowrap px-3 py-2.5", items.length === 1 && "m-corner")}>
              {c.size ? <>{forms.length > 1 || c.form !== "UNI" ? `${FORM_LABEL[c.form ?? ""] ?? ""} ` : ""}<b>{c.swappedTo ?? c.size}</b></> : <span className="text-muted">—</span>}
              {c.swappedTo && <div className="text-xs text-sky-700 dark:text-sky-300">Đổi từ {c.size} · {c.swapCode}</div>}
              {mismatch(p, c.form) && <div className="text-xs font-medium text-amber-700">{mismatch(p, c.form)}</div>}
              {c.extraQty && <div className="mt-1 text-xs"><span className="rounded-full bg-amber-100 px-1.5 text-amber-800">Xin {c.extraQty} cái · {c.extraDecision === "APPROVED" ? "P.HC đồng ý" : c.extraDecision === "ONE" ? "P.HC chỉ cấp 1" : "chờ P.HC"}</span> <span className="text-muted">{c.extraReason}</span></div>}
            </td>
          );
          return (
            <td key={it.id} className="m-full px-3 py-2.5">
              {items.length > 1 && <div className="mb-1 text-xs text-muted md:hidden">{it.name}</div>}
              <div className="flex flex-wrap items-start gap-2">
                {forms.length > 1 && (
                  <span className="inline-flex shrink-0 overflow-hidden rounded-md border border-border text-xs">
                    {forms.map((f) => <button key={f} disabled={!editable} onClick={() => onChoice(p, it, { form: f, size: sizesOf(it, f).includes(c.size ?? "") ? c.size : null })} className={cn("px-2 py-1", c.form === f ? "bg-app font-semibold text-main" : "text-muted")}>{FORM_LABEL[f]}</button>)}
                  </span>
                )}
                <span className="flex flex-wrap gap-1.5 md:max-w-[280px] md:gap-1">
                  {sizesOf(it, c.form).map((s) => (
                    <button key={s} disabled={!editable} onClick={() => onChoice(p, it, { size: c.size === s ? null : s })}
                      className={cn("min-h-9 min-w-[44px] rounded-md border px-1.5 py-1 text-sm font-medium md:min-h-0 md:min-w-[38px] md:text-xs", c.size === s ? "border-navy bg-navy text-white" : !c.size && p.hint?.size === s ? "border-dashed border-turquoise text-main" : "border-border text-main", !editable && c.size !== s && "opacity-50")}>{s}</button>
                  ))}
                </span>
              </div>
              {editable && !c.size && p.hint && sizesOf(it, c.form).includes(p.hint.size) && <div className="mt-1 text-xs text-muted">Gợi ý {p.hint.size}: {p.hint.label}</div>}
              {mismatch(p, c.form) && <div className="mt-1 text-xs font-medium text-amber-700">{mismatch(p, c.form)}</div>}
              {c.extraQty && <div className="mt-1 text-xs"><span className="rounded-full bg-amber-100 px-1.5 text-amber-800">Xin {c.extraQty} cái · {c.extraDecision === "APPROVED" ? "P.HC đồng ý" : c.extraDecision === "ONE" ? "P.HC chỉ cấp 1" : "chờ P.HC"}</span> <span className="text-muted">{c.extraReason}</span></div>}
            </td>
          );
        })}
        {/* Cột GHI CHÚ (Thy 23/11/2026): thay các nhãn dính sau tên — loại thay đổi · từ đâu · nguồn và ngày. */}
        <td className="m-full px-3 py-2.5">{notesOf(p).length > 0 && <PersonNotes notes={notesOf(p)} />}</td>
        <td className="m-full px-4 py-2.5 text-right">
          {hcWait && (
            p.reviewFlag === "WAIT_NEXT"
              ? <IconBtn onClick={hcWait} title="Cấp lại từ tồn kế hoạch trong lần gửi hàng này"><Undo2 size={12} />Cấp từ tồn</IconBtn>
              : <IconBtn onClick={hcWait} className="text-muted hover:border-amber-500 hover:text-amber-700" title="Tồn dư không đủ — để đợt sau"><Ban size={12} />Chờ đợt sau</IconBtn>
          )}
          {reviewAct && (
            p.reviewFlag === "MANUAL"
              ? <IconBtn onClick={reviewAct} title="Người này vẫn ở đơn vị — cấp lại"><Undo2 size={12} />Cấp lại</IconBtn>
              : <IconBtn onClick={reviewAct} className="text-muted hover:border-red-500 hover:text-red-600" title="Người đã nghỉ / chuyển đơn vị mà Workday chưa cập nhật — không cấp"><Ban size={12} />Báo nghỉ / chuyển đi</IconBtn>
          )}
          {editable && (
            <div className="inline-grid grid-cols-[96px_112px] justify-end gap-1.5 max-md:mt-1 max-md:flex max-md:flex-wrap max-md:justify-start">
              {p.declined ? (
                <IconBtn className="col-start-2" onClick={onDecline} title="Đưa người này trở lại danh sách nhận áo"><Undo2 size={12} />Cho nhận lại</IconBtn>
              ) : p.external ? (
                <><IconBtn disabled title="Sửa thông tin: xoá rồi thêm lại"><Pencil size={12} />Sửa</IconBtn><IconBtn onClick={onRemove} className="hover:border-red-500 hover:text-red-600"><Trash2 size={12} />Xoá</IconBtn></>
              ) : (
                <>
                  {extraItem ? (
                    <IconBtn onClick={() => onExtra(extraItem)} disabled={!ex?.size} title={ex?.size ? "Mặc định mỗi người 1 cái. Cần nhiều hơn thì bấm để xin thêm và ghi lý do. P.HC đồng ý khi chốt." : "Chọn size cho người này trước, rồi mới xin thêm được."}
                      className={cn("border-turquoise/60 text-turquoise-dark", !!ex?.extraQty && "bg-turquoise/10")}>{ex?.extraQty ? <><Pencil size={12} />Xin {ex.extraQty} cái</> : <><Plus size={12} />Xin thêm</>}</IconBtn>
                  ) : <span />}
                  <IconBtn onClick={onDecline} className="text-muted hover:border-red-500 hover:text-red-600" title="Người này không nhận (nghỉ việc, nghỉ thai sản, không muốn nhận…)"><Ban size={12} />Không nhận</IconBtn>
                </>
              )}
              {p.added && !p.external && !p.declined && <button onClick={onRemove} className="col-span-2 text-right text-xs text-red-600 hover:underline">Bỏ khỏi danh sách</button>}
            </div>
          )}
        </td>
      </tr>
      {extraPanel && <tr><td colSpan={items.length + 4} className="bg-app/60 px-4 py-3">{extraPanel}</td></tr>}
    </>
  );
}

function ExtraPanel({ edit, item, name, onChange, onSave, onCancel, onDelete }: {
  edit: { key: string; itemId: string; qty: number; reason: string }; item: CampaignItem; name: string;
  onChange: (e: { key: string; itemId: string; qty: number; reason: string }) => void; onSave: () => void; onCancel: () => void; onDelete?: () => void;
}) {
  return (
    <div className="space-y-2 border-l-2 border-turquoise pl-3">
      <b className="text-sm">Xin thêm {item.name.toLowerCase()} cho {name}</b>
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <span className="text-xs text-muted">Tổng số cái người này nhận</span>
        <span className="inline-flex items-center overflow-hidden rounded-md border border-border">
          <button className="px-2 py-1" disabled={edit.qty <= 2} onClick={() => onChange({ ...edit, qty: edit.qty - 1 })}>−</button>
          <span className="w-8 text-center tabular-nums">{edit.qty}</span>
          <button className="px-2 py-1" disabled={edit.qty >= item.maxExtra} onClick={() => onChange({ ...edit, qty: edit.qty + 1 })}>+</button>
        </span>
        <span className="text-xs text-muted">= 1 cái theo kế hoạch + {edit.qty - 1} xin thêm · tối đa {item.maxExtra}</span>
      </div>
      <input className={cn(inputCls, "w-full")} placeholder="Lý do (bắt buộc, P.HC đọc khi chốt) — ví dụ: thợ hàn, áo nhanh cháy lỗ" value={edit.reason} onChange={(e) => onChange({ ...edit, reason: e.target.value })} />
      <div className="flex justify-between">
        {onDelete ? <Button size="sm" variant="danger" onClick={onDelete}>Bỏ xin thêm</Button> : <span />}
        <span className="flex gap-2"><Button size="sm" variant="secondary" onClick={onCancel}>Huỷ</Button><Button size="sm" onClick={onSave}>Lưu xin thêm</Button></span>
      </div>
    </div>
  );
}

function AddPersonModal({ allowExternal, existing, onClose, onAdd }: { allowExternal: boolean; existing: Set<string>; onClose: () => void; onAdd: (p: SheetPerson) => void }) {
  const [tab, setTab] = useState<"wd" | "ext">("wd");
  const [q, setQ] = useState("");
  const { results, isLoading } = useEmployeeSearch(q);
  const [ext, setExt] = useState({ name: "", gender: "NAM", type: "CTV", company: "", reason: "" });
  const { toast } = useToast();
  return (
    <Modal open onClose={onClose} title="Thêm người vào danh sách">
      <div className="space-y-3">
        <div className="flex gap-1 text-xs">
          <button onClick={() => setTab("wd")} className={cn("rounded-md px-3 py-1", tab === "wd" ? "bg-app font-semibold" : "text-muted")}>Có trong Workday</button>
          {allowExternal && <button onClick={() => setTab("ext")} className={cn("rounded-md px-3 py-1", tab === "ext" ? "bg-app font-semibold" : "text-muted")}>Người ngoài Workday</button>}
        </div>
        {tab === "wd" ? (
          <>
            <p className="text-xs text-muted">Dùng cho người làm ở đơn vị bạn nhưng Workday ghi đơn vị khác.</p>
            <input className={cn(inputCls, "w-full")} autoFocus placeholder="Gõ MSNV hoặc tên (ít nhất 2 ký tự)" value={q} onChange={(e) => setQ(e.target.value)} />
            <div className="max-h-72 space-y-1 overflow-y-auto">
              {isLoading && <Spinner />}
              {results.filter((r) => r.isActive).map((r) => (
                <button key={r.employeeKey} disabled={existing.has(r.employeeKey)} onClick={() => onAdd({ employeeKey: r.employeeKey, code: r.code, name: r.fullName, gender: (r.gender as "NAM" | "NU" | null) ?? null, dept: r.department, flags: [], added: true, lockedBy: null, declined: null, choices: {} })}
                  className="flex w-full items-center justify-between rounded-lg border border-border px-3 py-2 text-left text-sm hover:bg-app disabled:opacity-40">
                  <span>{r.fullName} <span className="text-xs text-muted">{r.code}</span></span><span className="text-xs text-muted">{existing.has(r.employeeKey) ? "Đã có" : r.department}</span>
                </button>
              ))}
            </div>
          </>
        ) : (
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="text-sm sm:col-span-2"><span className="mb-1 block text-xs text-muted">Họ tên</span><input className={cn(inputCls, "w-full")} value={ext.name} onChange={(e) => setExt({ ...ext, name: e.target.value })} /></label>
            <label className="text-sm"><span className="mb-1 block text-xs text-muted">Giới tính</span><select className={cn(inputCls, "w-full")} value={ext.gender} onChange={(e) => setExt({ ...ext, gender: e.target.value })}><option value="NAM">Nam</option><option value="NU">Nữ</option></select></label>
            <label className="text-sm"><span className="mb-1 block text-xs text-muted">Loại</span><select className={cn(inputCls, "w-full")} value={ext.type} onChange={(e) => setExt({ ...ext, type: e.target.value })}><option value="CTV">Cộng tác viên</option><option value="Nhà thầu phụ">Nhà thầu phụ</option><option value="Khách">Khách</option></select></label>
            <label className="text-sm sm:col-span-2"><span className="mb-1 block text-xs text-muted">Công ty</span><input className={cn(inputCls, "w-full")} value={ext.company} onChange={(e) => setExt({ ...ext, company: e.target.value })} /></label>
            <label className="text-sm sm:col-span-2"><span className="mb-1 block text-xs text-muted">Lý do cho nhận áo</span><input className={cn(inputCls, "w-full")} value={ext.reason} onChange={(e) => setExt({ ...ext, reason: e.target.value })} /></label>
            <div className="flex justify-end gap-2 sm:col-span-2">
              <Button variant="secondary" onClick={onClose}>Huỷ</Button>
              <Button onClick={() => {
                if (!ext.name.trim() || !ext.reason.trim()) return toast("Cần họ tên và lý do", "error");
                onAdd({ employeeKey: "EXT:new", code: null, name: ext.name.trim(), gender: ext.gender as "NAM" | "NU", dept: null, flags: [], added: true, external: { type: ext.type, company: ext.company, reason: ext.reason }, lockedBy: null, declined: null, choices: {} });
              }}>Thêm</Button>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}

/** Ô tóm tắt khi HC chốt (bản thiết kế "Chốt một đơn vị"): bảng form × size + những điểm cần để ý. */
function DecideSummary({ items, active, totals }: { items: CampaignItem[]; active: SheetPerson[]; totals: (it: CampaignItem) => Map<string, number> }) {
  const reasons = new Map<string, number>();
  for (const p of active) if (p.declined) reasons.set(p.declined, (reasons.get(p.declined) ?? 0) + 1);
  const declined = [...reasons.values()].reduce((a, b) => a + b, 0);
  const swapped = active.filter((p) => !p.declined && p.gender && items.some((it) => { const f = p.choices[it.id]?.form; return f && f !== "UNI" && f !== p.gender; }));
  const womenInMen = swapped.filter((p) => p.gender === "NU").length;
  const menInWomen = swapped.length - womenInMen;
  const external = active.filter((p) => p.external).length;
  const notes = [
    declined ? `${declined} người không nhận: ${[...reasons].map(([r, n]) => `${n} ${r.toLowerCase()}`).join(", ")}.` : "",
    womenInMen ? `${womenInMen} nữ chọn form nam.` : "",
    menInWomen ? `${menInWomen} nam chọn form nữ.` : "",
    external ? `${external} người ngoài Workday.` : "",
  ].filter(Boolean);
  return (
    <section className="space-y-3 rounded-xl border border-border bg-surface p-4">
      {items.map((it) => {
        const t = totals(it);
        const forms = formsOf(it);
        if (!forms.length) return <p key={it.id} className="text-sm"><b>{it.name}</b>: {pad2(t.get("") ?? 0)} cái</p>;
        const sizes = [...new Set(forms.flatMap((f) => sizesOf(it, f)))].sort((x, y) => (LADDER.indexOf(x) + 1 || 99) - (LADDER.indexOf(y) + 1 || 99));
        const rowSum = (f: string) => sizesOf(it, f as never).reduce((a, s) => a + (t.get(`${f}|${s}`) ?? 0), 0);
        return (
          <div key={it.id} className="overflow-x-auto">
            <table className="w-full text-sm tabular-nums">
              <thead><tr className="whitespace-nowrap border-b border-border bg-app/50 text-xs text-muted">
                <th className="px-3 py-1.5 text-left font-medium">{it.name}</th>
                {sizes.map((s) => <th key={s} className="px-3 py-1.5 text-right font-medium">{s}</th>)}
                <th className="px-3 py-1.5 text-right font-medium">Tổng</th>
              </tr></thead>
              <tbody>
                {forms.map((f) => (
                  <tr key={f} className="border-b border-border/60">
                    <td className="px-3 py-1.5">{FORM_LABEL[f]}</td>
                    {sizes.map((s) => <td key={s} className="px-3 py-1.5 text-right">{sizesOf(it, f).includes(s) ? (t.get(`${f}|${s}`) ?? 0) : <span className="text-muted">·</span>}</td>)}
                    <td className="px-3 py-1.5 text-right font-semibold">{rowSum(f)}</td>
                  </tr>
                ))}
                {forms.length > 1 && (
                  <tr className="bg-app/60 font-semibold">
                    <td className="px-3 py-1.5">Tổng cộng</td>
                    {sizes.map((s) => <td key={s} className="px-3 py-1.5 text-right">{forms.reduce((a, f) => a + (t.get(`${f}|${s}`) ?? 0), 0)}</td>)}
                    <td className="px-3 py-1.5 text-right">{forms.reduce((a, f) => a + rowSum(f), 0)}</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        );
      })}
      {notes.length > 0 && <p className="rounded-lg bg-sky-50 p-2.5 text-sm text-sky-900 dark:bg-sky-900/30 dark:text-sky-100">{notes.join(" ")}</p>}
    </section>
  );
}

const LADDER = ["XS", "S", "M", "L", "XL", "2XL", "3XL", "4XL", "5XL"];
const SHIP_PILL: Record<string, [string, string]> = {
  SENT: ["P.HC đã gửi hàng", "bg-sky-100 text-sky-800 dark:bg-sky-900/40 dark:text-sky-200"],
  RECEIVED: ["Đã nhận hàng", "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200"],
  ISSUE: ["Đã báo vấn đề", "bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-200"],
};


const REGION_NAME: Record<string, string> = { BAC: "Miền Bắc", TRUNG: "Miền Trung", NAM: "Miền Nam" };

/** "Miền Nam → Miền Bắc" khi người luân chuyển sang đơn vị khác miền (Thy 18/11/2026). */
function RegionMove({ p, block }: { p: SheetPerson; block?: boolean }) {
  if (!p.regionMove) return null;
  return (
    <span className={cn("rounded-full bg-violet-100 px-1.5 py-0.5 text-[11px] font-medium text-violet-800", block ? "mt-0.5 inline-block" : "ml-1")}
      title="Luân chuyển sang đơn vị khác miền">
      {REGION_NAME[p.regionMove.from] ?? p.regionMove.from} → {REGION_NAME[p.regionMove.to] ?? p.regionMove.to}
    </span>
  );
}

/** Nút thao tác rà soát của một dòng — dùng cho bảng So sánh rà soát. */
function RowActions({ p, reviewAct, onUndoMove, hcWait }: { p: SheetPerson; reviewAct: (() => void) | null; onUndoMove: (() => void) | null; hcWait: (() => void) | null }) {
  return (
    <span className="inline-flex flex-wrap justify-end gap-1.5">
      {onUndoMove && <IconBtn onClick={onUndoMove} title="Thư ký báo chuyển nhầm — đưa người này về lại đơn vị"><Undo2 size={12} />Hoàn tác</IconBtn>}
      {hcWait && (p.reviewFlag === "WAIT_NEXT"
        ? <IconBtn onClick={hcWait} title="Cấp lại từ tồn kế hoạch trong lần gửi hàng này"><Undo2 size={12} />Cấp từ tồn</IconBtn>
        : <IconBtn onClick={hcWait} className="text-muted hover:border-amber-500 hover:text-amber-700" title="Tồn dư không đủ — để đợt sau"><Ban size={12} />Chờ đợt sau</IconBtn>)}
      {reviewAct && (p.reviewFlag === "MANUAL"
        ? <IconBtn onClick={reviewAct} title="Người này vẫn ở đơn vị — cấp lại"><Undo2 size={12} />Cấp lại</IconBtn>
        : <IconBtn onClick={reviewAct} className="text-muted hover:border-red-500 hover:text-red-600" title="Người đã nghỉ / chuyển đơn vị mà Workday chưa cập nhật — không cấp"><Ban size={12} />Báo nghỉ / chuyển đi</IconBtn>)}
    </span>
  );
}

/** "Nam M" (một món) hoặc "Áo thun: Nam M · Nón: 1 cái" (nhiều món). */
function sizeText(p: SheetPerson, items: CampaignItem[]) {
  return items.map((it) => {
    const c = p.choices[it.id];
    const forms = formsOf(it);
    const v = forms.length === 0 ? (c ? "1 cái" : "") : c?.size ? `${forms.length > 1 || c.form !== "UNI" ? `${FORM_LABEL[c.form ?? ""] ?? ""} ` : ""}${c.swappedTo ?? c.size}` : "";
    return v && items.length > 1 ? `${it.name}: ${v}` : v;
  }).filter(Boolean).join(" · ");
}

/** Người chuyển sang dự án khác (Workday hoặc thư ký báo) — vẫn hiện size đã đăng ký (Thy 20/11/2026). */
const isMovedAway = (p: SheetPerson) => p.reviewFlag === "MOVED_OUT" || (!p.reviewFlag && (p.wdLabel?.kind === "OUT" || p.wdLabel?.kind === "MOVE")) || (p.reviewFlag === "MANUAL" && /^Chuyển sang/.test(p.reviewNote ?? ""));

type Verdict = { tone: "ok" | "keep" | "stop" | "wait" | "todo"; text: string };
/** KẾT QUẢ một chữ: Vẫn cấp / Không cấp / Không còn phụ trách / Cấp ở đơn vị mới / Chờ đợt sau / Chưa chọn size. */
function verdictOf(p: SheetPerson, size: string): Verdict {
  if (p.movedTo) return { tone: "keep", text: `Cấp ở ${p.movedTo}` };
  if (p.reviewNew && !size) return { tone: "todo", text: "Chưa chọn size" };
  if (p.newBlocked) return { tone: "wait", text: "Không cấp đợt này" };
  if (p.reviewFlag === "WAIT_NEXT") return { tone: "wait", text: "Chờ đợt sau" };
  // Chuyển sang đơn vị khác: thư ký nơi cũ không còn phụ trách người này (Thy 20/11/2026) — nghỉ việc mới là "Không cấp".
  if (isMovedAway(p) && (p.declined || p.reviewFlag || p.wdLabel?.kind === "OUT")) return { tone: "stop", text: "Không còn phụ trách" };
  if (p.declined) return { tone: "stop", text: "Không cấp" };
  if (p.wdLabel && !p.reviewFlag) return p.wdLabel.kind === "MOVE" ? { tone: "keep", text: "Size đi theo người" } : { tone: "stop", text: "Không cấp" };
  if (p.reviewFlag === "MOVED_IN" || p.reviewFlag === "MANUAL_IN") return { tone: "keep", text: "Vẫn cấp — size đi theo người" };
  return { tone: "ok", text: "Vẫn cấp" };
}
const VERDICT_TONE: Record<Verdict["tone"], string> = {
  ok: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200",
  keep: "bg-violet-100 text-violet-800 dark:bg-violet-900/40 dark:text-violet-200",
  stop: "bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-200",
  wait: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200",
  todo: "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200",
};
const stripSource = (t: string) => t.replace(/\s*\((Workday|thư ký báo)\)\s*$/, "").replace(/^Đã chuyển/, "Chuyển");

type Change = { round: number | null; text: string; by: "WD" | "TK" | null };
/** Thay đổi GẦN NHẤT của một người (+ các lần trước) — từ lịch sử rà soát, nhãn Workday hoặc trạng thái người mới. */
function changesOf(p: SheetPerson, cmp: ReviewCompareRow | undefined, round: number | null): { last: Change | null; before: Change[] } {
  const h: Change[] = (cmp?.history ?? []).map((x) => ({ round: x.round || 1, text: x.text, by: x.by }));
  if (p.wdLabel && !p.reviewFlag) h.push({ round, text: stripSource(p.wdLabel.text), by: "WD" });
  else if (p.reviewNew && !p.reviewFlag) h.push({ round, text: "Mới vào đơn vị", by: "WD" });
  else if (p.newBlocked) h.push({ round, text: "Mới vào đơn vị — kế hoạch không bổ sung người mới", by: "WD" });
  else if ((p.reviewFlag === "NEW" || p.reviewFlag === "NEW_LATE") && !h.length) h.push({ round, text: p.reviewNote ?? "Mới vào đơn vị", by: "WD" });
  return { last: h[h.length - 1] ?? null, before: h.slice(0, -1) };
}

/**
 * BẢNG RÀ SOÁT (Thy 20/11/2026, làm lại cho gọn theo HC): nơi đăng ký + thư ký ghi MỘT lần ở đầu bảng (cả đơn vị
 * giống nhau); mỗi người chỉ 4 cột Nhân viên · Size đã đăng ký · Thay đổi · Kết quả. Chia 3 nhóm: thay đổi lần
 * này / thay đổi ở lần trước / không thay đổi (thu gọn). Điện thoại: mỗi người một thẻ.
 */
function ReviewCompare({ people, items, compare, round, actions, onPickSize, siteOf }: {
  siteOf: (p: SheetPerson) => string; people: SheetPerson[]; items: CampaignItem[]; compare: Record<string, ReviewCompareRow>; round: number | null;
  actions: (p: SheetPerson) => React.ReactNode; onPickSize: () => void;
}) {
  const [showSame, setShowSame] = useState(false);
  const rows = people.filter((p) => !p.lockedBy).map((p) => {
    const cmp = compare[p.employeeKey];
    const size = sizeText(p, items);
    const { last, before } = changesOf(p, cmp, round);
    const verdict = verdictOf(p, size);
    const group: "now" | "before" | "same" = last && round != null && last.round === round ? "now" : last || verdict.tone !== "ok" ? "before" : "same";
    return { p, cmp, size, last, before, verdict, group };
  });
  type Row = (typeof rows)[number];
  // Nơi đăng ký + thư ký chung của đơn vị (phổ biến nhất) — dòng khác thì ghi riêng ở dòng đó.
  const common = (() => {
    const m = new Map<string, number>();
    for (const r of rows) if (r.cmp) { const k = `${r.cmp.regSite}|${r.cmp.regSecretary ?? ""}`; m.set(k, (m.get(k) ?? 0) + 1); }
    const k = [...m].sort((a, b) => b[1] - a[1])[0]?.[0];
    return k ? { site: k.split("|").slice(0, -1).join("|"), sec: k.split("|").pop() || null } : null;
  })();
  const groups: { key: Row["group"]; title: string; tone: string }[] = [
    { key: "now", title: round ? `Thay đổi trong lần rà soát ${round}` : "Thay đổi mới", tone: "bg-amber-50 text-amber-900 dark:bg-amber-900/30 dark:text-amber-100" },
    { key: "before", title: "Đã thay đổi ở các lần trước", tone: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200" },
    { key: "same", title: "Không thay đổi", tone: "bg-app text-muted" },
  ];

  const changeCell = (r: Row) => {
    const otherReg = r.cmp && common && r.cmp.regSite !== common.site;
    const moved = r.cmp?.siteChanged && !r.cmp.quit && r.verdict.tone !== "todo";
    // Người chuyển ĐẾN (Thy 20/11/2026): luôn ghi nơi đăng ký + thư ký phụ trách cũ, size giữ nguyên ở cột Size.
    const movedIn = !!r.cmp && (r.p.reviewFlag === "MOVED_IN" || r.p.reviewFlag === "MANUAL_IN");
    // Người chuyển đi / chuyển đến (Thy 21/11/2026): bỏ câu dài "Chuyển từ … sang …", tách thành tiêu đề ngắn +
    // các dòng nhãn–giá trị (Từ / Đến / Thư ký) cho dễ đọc. Đơn vị đang xem không ghi lại.
    const moveOut = moved && !movedIn;
    const facts: [string, React.ReactNode][] = movedIn
      ? [["Từ", r.cmp!.regSite], ["Thư ký cũ", r.cmp!.regSecretary ?? <span className="text-muted">chưa có</span>]]
      : moveOut
        ? [["Đến", r.cmp!.nowSite ?? r.cmp!.nowDept ?? "—"], ["Thư ký mới", r.cmp!.nowSecretary ?? <span className="text-amber-700 dark:text-amber-300">chưa có</span>]]
        : [];
    const title = movedIn ? "Chuyển đến" : moveOut ? "Chuyển đi" : r.last?.text;
    return (
      <div className="space-y-1">
        {r.last ? (
          <p className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-sm">
            {r.last.round != null && <span className={cn("rounded px-1.5 py-0.5 text-[11px] font-semibold", r.group === "now" ? "bg-amber-500 text-white" : "bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-100")}>Lần {r.last.round}</span>}
            <span className={cn("text-main", facts.length > 0 && "font-semibold")}>{title}</span>
            {r.last.by === "TK" && <span className="text-xs text-muted">· thư ký báo</span>}
          </p>
        ) : <p className="text-sm text-muted">—</p>}
        {facts.length > 0 && (
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-xs">
            {facts.map(([k, v]) => (
              <Fragment key={k}>
                <dt className="whitespace-nowrap text-muted">{k}</dt>
                <dd className="text-main">{v}</dd>
              </Fragment>
            ))}
          </dl>
        )}
        {r.before.length > 0 && !movedIn && <p className="text-xs text-muted">Trước đó: {r.before.map((b) => `Lần ${b.round} ${b.text.charAt(0).toLowerCase()}${b.text.slice(1)}`).join(" → ")}</p>}
        {!movedIn && otherReg && <p className="text-xs text-muted">Đăng ký tại {r.cmp!.regSite}{r.cmp!.regSecretary ? ` · ${r.cmp!.regSecretary}` : ""}</p>}
      </div>
    );
  };
  const verdictCell = (r: Row) => (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <span className={cn("rounded-lg px-2 py-0.5 text-xs font-medium leading-snug", VERDICT_TONE[r.verdict.tone])}>{r.verdict.text}</span>
      {r.verdict.tone === "todo" && <button type="button" onClick={onPickSize} className="text-xs font-medium text-turquoise-dark hover:underline">Chọn size</button>}
    </span>
  );
  // Trong mỗi nhóm thay đổi, gom tiếp theo công trường / phòng ban (Thy 20/11/2026) — chỉ khi đơn vị có từ 2 nơi.
  const multiSite = new Set(rows.map((r) => siteOf(r.p))).size > 1;
  const bySite = (list: Row[]) => {
    const m = new Map<string, Row[]>();
    for (const r of list) m.set(siteOf(r.p), [...(m.get(siteOf(r.p)) ?? []), r]);
    return [...m].sort((a, b) => a[0].localeCompare(b[0], "vi"));
  };
  const sizeCell = (r: Row) => {
    const note = items.map((it) => mismatch(r.p, r.p.choices[it.id]?.form)).find(Boolean);
    return r.size ? <><b className="whitespace-nowrap text-main">{r.size}</b>{note && <span className="block text-xs font-medium text-amber-700">{note}</span>}</> : <span className="text-muted">—</span>;
  };
  const who = (r: Row) => (
    <>
      <span className={cn("text-main", r.p.movedTo && "line-through decoration-slate-400")}>{r.p.name}</span>
      <span className="block text-xs text-muted">{r.p.external ? "Ngoài Workday" : r.p.code}</span>
    </>
  );

  return (
    <div>
      {common && (
        <p className="border-b border-border px-4 py-2 text-xs text-muted">
          Đăng ký tại <b className="text-main">{common.site}</b>{common.sec && <> · thư ký <b className="text-main">{common.sec}</b></>}
        </p>
      )}
      {/* Máy tính */}
      <table className="hidden w-full table-fixed text-sm md:table">
        <thead>
          <tr className="border-b border-border bg-app/50 text-left text-xs text-muted">
            <th className="w-[20%] px-4 py-2 font-medium">Nhân viên</th>
            <th className="w-[11%] px-3 py-2 font-medium">Size đã đăng ký</th>
            <th className="px-3 py-2 font-medium">Thay đổi</th>
            <th className="w-[20%] px-3 py-2 font-medium">Kết quả</th>
            <th className="w-[190px] px-4 py-2" />
          </tr>
        </thead>
        {groups.map((g) => {
          const list = rows.filter((r) => r.group === g.key);
          if (!list.length) return null;
          const hidden = g.key === "same" && !showSame && rows.length > list.length;
          return (
            <tbody key={g.key}>
              <tr className={g.tone}>
                <td colSpan={5} className="px-4 py-1.5 text-xs font-semibold">
                  {g.title} · {list.length} người
                  {g.key === "same" && rows.length > list.length && (
                    <button type="button" onClick={() => setShowSame((v) => !v)} className="ml-2 font-medium text-turquoise-dark hover:underline">{showSame ? "Ẩn" : "Xem"}</button>
                  )}
                </td>
              </tr>
              {!hidden && bySite(list).map(([site, sub]) => (
                <Fragment key={site}>
                  {multiSite && <tr className="border-b border-border/60"><td colSpan={5} className="px-4 pb-1 pt-2 text-xs font-semibold text-main">{site} <span className="font-normal text-muted">· {sub.length} người</span></td></tr>}
                  {sub.map((r) => (
                    <tr key={r.p.employeeKey} className="border-b border-border/60 align-top">
                      <td className={cn("px-4 py-2.5", multiSite && "pl-7")}>{who(r)}</td>
                      <td className="px-3 py-2.5">{sizeCell(r)}</td>
                      <td className="px-3 py-2.5">{changeCell(r)}</td>
                      <td className="px-3 py-2.5">{verdictCell(r)}</td>
                      <td className="whitespace-nowrap px-4 py-2.5 text-right">{actions(r.p)}</td>
                    </tr>
                  ))}
                </Fragment>
              ))}
            </tbody>
          );
        })}
      </table>
      {/* Điện thoại: mỗi người một thẻ, không vuốt ngang. */}
      <div className="md:hidden">
        {groups.map((g) => {
          const list = rows.filter((r) => r.group === g.key);
          if (!list.length) return null;
          const hidden = g.key === "same" && !showSame && rows.length > list.length;
          return (
            <section key={g.key}>
              <p className={cn("px-3 py-1.5 text-xs font-semibold", g.tone)}>
                {g.title} · {list.length} người
                {g.key === "same" && rows.length > list.length && <button type="button" onClick={() => setShowSame((v) => !v)} className="ml-2 font-medium text-turquoise-dark">{showSame ? "Ẩn" : "Xem"}</button>}
              </p>
              {!hidden && bySite(list).map(([site, sub]) => (
                <Fragment key={site}>
                {multiSite && <p className="border-b border-border px-3 pb-1 pt-2 text-xs font-semibold text-main">{site} <span className="font-normal text-muted">· {sub.length} người</span></p>}
                <ul className="divide-y divide-border">
                  {sub.map((r) => (
                    <li key={r.p.employeeKey} className="space-y-1.5 px-3 py-3">
                      <div className="flex items-start justify-between gap-2"><div>{who(r)}</div><div className="text-right">{sizeCell(r)}</div></div>
                      {changeCell(r)}
                      <div className="flex flex-wrap items-center justify-between gap-2">{verdictCell(r)}<span className="empty:hidden">{actions(r.p)}</span></div>
                    </li>
                  ))}
                </ul>
                </Fragment>
              ))}
            </section>
          );
        })}
      </div>
    </div>
  );
}
