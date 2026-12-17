"use client";
/**
 * Tạo / sửa chiến dịch (HC) — bám bản thiết kế "hnew" (03–04/11/2026).
 * Món: tên + kiểu size (form riêng nam/nữ · unisex · chỉ nam · chỉ nữ · không size); size chuẩn bật sẵn,
 * bấm để tắt size NCC không may, gõ "Size khác" để thêm. "Cho xin thêm" theo từng món, mặc định tắt.
 * Ai được nhận: Công trường · Khối văn phòng · Cho thêm người ngoài Workday (bỏ Mắt Bão, bỏ người thử việc).
 * Ô "Đơn vị": Tất cả đơn vị (mặc định) hoặc Chọn đơn vị… — tick từng công trường / phòng ban (Thy giao tự quyết 04/11).
 * Tài liệu: chọn file ngay cả khi chưa lưu nháp — file giữ tạm, tải lên cùng lúc bấm Lưu nháp / Mở đăng ký.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import useSWR, { mutate as mutateKey } from "swr";
import { Search, Upload, X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";
import { confirmAction, confirmTicket, type Confirmed } from "@/components/ui/confirm";
import { fetcher, readResponseBody, responseErrorMessage } from "@/lib/fetcher";
import { cn } from "@/lib/utils";
import { API, campaignCall, fileUrl, formsOf, inputCls, type Campaign, type CampaignItem, type Form } from "./shared";
import { FileCard, useBlobUrl } from "./FileViewer";
import { CampaignSteps } from "./CampaignSteps";

const PRESET: Record<Form, string[]> = { NAM: ["S", "M", "L", "XL", "2XL", "3XL"], NU: ["XS", "S", "M", "L", "XL", "2XL"], UNI: ["S", "M", "L", "XL", "2XL", "3XL"] };
const LADDER = ["XS", "S", "M", "L", "XL", "2XL", "3XL", "4XL"];
const KINDS: [string, string][] = [["SPLIT", "Form riêng nam / nữ"], ["UNISEX", "Unisex (một bộ size)"], ["MALE", "Chỉ form nam"], ["FEMALE", "Chỉ form nữ"], ["NONE", "Không có size"]];
const ROW_LABEL: Record<Form, [string, string]> = {
  NAM: ["Form nam", "bg-sky-100 text-sky-800 dark:bg-sky-900/40 dark:text-sky-200"],
  NU: ["Form nữ", "bg-rose-100 text-rose-800 dark:bg-rose-900/40 dark:text-rose-200"],
  UNI: ["Unisex", "bg-navy/10 text-navy dark:bg-white/10 dark:text-white"],
};
const KIND_LABEL: Record<string, string> = { SAMPLE: "Hình mẫu áo", CHART: "Bảng size", CHART_NAM: "Bảng size form nam", CHART_NU: "Bảng size form nữ" };
// Mẫu áo PDF của bên thiết kế thường nặng — 50 MB, khớp giới hạn API (nginx cho 100 MB). Thy 04/11.
const MAX_MB = 50;

type ItemDraft = Pick<CampaignItem, "name" | "sizeKind" | "sizesNam" | "sizesNu" | "sizesUni" | "allowExtra" | "maxExtra">;
const newItem = (name = ""): ItemDraft => ({ name, sizeKind: "SPLIT", sizesNam: [...PRESET.NAM], sizesNu: [...PRESET.NU], sizesUni: [...PRESET.UNI], allowExtra: false, maxExtra: 2 });
const sortSizes = (xs: string[]) => [...xs].sort((a, b) => (LADDER.indexOf(a) + 1 || 99) - (LADDER.indexOf(b) + 1 || 99));
const keyOf = (f: Form) => (f === "NAM" ? "sizesNam" : f === "NU" ? "sizesNu" : "sizesUni") as "sizesNam" | "sizesNu" | "sizesUni";

interface UnitOption { key: string; name: string; kind: "SITE" | "BO"; secretaryName: string | null; people: number; men: number; women: number }
/** Đếm theo khối đã chọn, CHƯA áp tiêu chí — để HC thấy mỗi cấp / loại có bao nhiêu người. */
interface Facets { total: number; levels: Record<string, number>; noLevel: number; types: Record<string, number>; groups?: Record<string, number>; noHire: number; matched?: number }
/** Nhóm nhân viên (Thy 18/11/2026) — lưu ở workerTypes. Không tick nhóm nào = thử việc + chính thức + cố vấn. */
const GROUPS: [string, string][] = [["THU_VIEC", "Thử việc"], ["CHINH_THUC", "Chính thức"], ["INTERN", "Intern"], ["CO_VAN", "Cố vấn"]];
const GROUP_LABEL = Object.fromEntries(GROUPS);
const REGION_LABEL: Record<string, string> = { BAC: "Miền Bắc", TRUNG: "Miền Trung", NAM: "Miền Nam" };
interface Audience { units: number; people: number; men: number; women: number; noRep: string[]; secretaries: number; options?: UnitOption[]; missing?: number; facets?: Facets }
/** Cấp quản lý trên Workday: L1…L8. */
const LEVELS = [1, 2, 3, 4, 5, 6, 7, 8];

export function CampaignForm({ campaign, onSaved }: { campaign?: Campaign | null; onSaved?: () => void }) {
  const router = useRouter();
  const { toast } = useToast();
  const opened = !!campaign && campaign.status !== "DRAFT";
  const [name, setName] = useState(campaign?.name ?? "");
  const [deadline, setDeadline] = useState(campaign?.deadline?.slice(0, 10) ?? "");
  // Hạn đăng ký không chọn được ngày đã qua (Thy 19/11/2026) — "hôm nay" theo giờ VN.
  const todayVN = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
  const deadlinePast = !opened && !!deadline && deadline < todayVN && deadline !== campaign?.deadline?.slice(0, 10);
  const [note, setNote] = useState(campaign?.note ?? "");
  const [items, setItems] = useState<ItemDraft[]>(campaign?.items.map((i) => ({ ...i })) ?? [newItem("Áo thun")]);
  const [includeSite, setSite] = useState(campaign?.includeSite ?? true);
  const [includeOffice, setOffice] = useState(campaign?.includeOffice ?? true);
  const [allowExternal, setExternal] = useState(campaign?.allowExternal ?? false);
  // Ngày đặt hàng + cho bổ sung người mới (Thy 20/11/2026). Kế hoạch mới mặc định KHÔNG cho bổ sung người mới.
  const [orderDate, setOrderDate] = useState(campaign?.orderDate?.slice(0, 10) ?? "");
  const [allowNewHires, setNewHires] = useState(campaign?.allowNewHires ?? false);
  const [chartMode, setChartMode] = useState(campaign?.chartMode ?? "ONE");
  const [pending, setPending] = useState<Record<string, File>>({});
  const [removed, setRemoved] = useState<{ it: ItemDraft; at: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [newSize, setNewSize] = useState<Record<string, string>>({});
  const [pickUnits, setPickUnits] = useState((campaign?.unitKeys?.length ?? 0) > 0);
  const [unitKeys, setUnitKeys] = useState<string[]>(campaign?.unitKeys ?? []);
  const [unitQ, setUnitQ] = useState("");
  // Tiêu chí lọc (Thy 09/11/2026): "" = không giới hạn.
  const [lvMin, setLvMin] = useState(campaign?.levelMin ? String(campaign.levelMin) : "");
  const [lvMax, setLvMax] = useState(campaign?.levelMax ? String(campaign.levelMax) : "");
  // Thâm niên (Thy 19/11/2026): Ngày giới hạn + Số tháng làm việc (cho số lẻ, vd 5.8) — thay "Ngày vào làm từ/đến".
  const [cutoff, setCutoff] = useState(campaign?.tenureCutoff?.slice(0, 10) ?? "");
  const [groups, setGroups] = useState<string[]>((campaign?.workerTypes ?? []).filter((t) => t in GROUP_LABEL));
  const [tenure, setTenure] = useState(campaign?.tenureValue ? String(campaign.tenureValue) : "");

  useEffect(() => {
    if (!campaign) return;
    setName(campaign.name); setDeadline(campaign.deadline.slice(0, 10)); setNote(campaign.note ?? "");
    setItems(campaign.items.map((i) => ({ ...i }))); setSite(campaign.includeSite); setOffice(campaign.includeOffice);
    setExternal(campaign.allowExternal); setChartMode(campaign.chartMode);
    setOrderDate(campaign.orderDate?.slice(0, 10) ?? ""); setNewHires(campaign.allowNewHires ?? false);
    setPickUnits((campaign.unitKeys?.length ?? 0) > 0); setUnitKeys(campaign.unitKeys ?? []);
    setLvMin(campaign.levelMin ? String(campaign.levelMin) : ""); setLvMax(campaign.levelMax ? String(campaign.levelMax) : "");
    setCutoff(campaign.tenureCutoff?.slice(0, 10) ?? "");
    setGroups((campaign.workerTypes ?? []).filter((t) => t in GROUP_LABEL));
    setTenure(campaign.tenureValue ? String(campaign.tenureValue) : "");
  }, [campaign]);

  // Lấy mọi đơn vị thuộc khối một lần; khi "Chọn đơn vị…" thì cộng số ngay trên trình duyệt (tick là đổi tức thì).
  const tenureNum = Number(tenure.replace(",", "."));
  const tenureBad = !!tenure && !(Number.isFinite(tenureNum) && tenureNum > 0 && tenureNum <= 600 && /^\d+([.,]\d{1,2})?$/.test(tenure));
  const critQs = new URLSearchParams({
    lvMin, lvMax, types: JSON.stringify(groups), tenure: tenureBad ? "" : tenure.replace(",", "."), cutoff,
  }).toString();
  // Đợi HC chọn xong (0,5 giây không đổi) mới tính lại — mỗi lần tính lướt toàn bộ nhân sự, gõ ngày từng số không bắn liên tục.
  const [critKey, setCritKey] = useState(critQs);
  useEffect(() => {
    const t = setTimeout(() => setCritKey(critQs), 500);
    return () => clearTimeout(t);
  }, [critQs]);
  const audUrl = `${API}/audience?site=${includeSite ? 1 : 0}&office=${includeOffice ? 1 : 0}&${critKey}`;
  const levelBad = !!lvMin && !!lvMax && Number(lvMin) > Number(lvMax);
  const { data: aud, isValidating: audLoading } = useSWR<{ data: Audience }>(!opened && (includeSite || includeOffice) && !levelBad ? audUrl : null, fetcher, { revalidateOnFocus: false, keepPreviousData: true });
  const audience = useMemo<Audience | undefined>(() => {
    if (!includeSite && !includeOffice) return { units: 0, people: 0, men: 0, women: 0, noRep: [], secretaries: 0 };
    const d = aud?.data;
    if (!d || !pickUnits || !d.options) return d;
    const sel = new Set(unitKeys);
    const xs = d.options.filter((o) => sel.has(o.key));
    const sum = (f: (o: UnitOption) => number) => xs.reduce((n, o) => n + f(o), 0);
    return { units: xs.length, people: sum((o) => o.people), men: sum((o) => o.men), women: sum((o) => o.women), secretaries: xs.filter((o) => o.secretaryName).length, noRep: xs.filter((o) => !o.secretaryName).map((o) => o.name), options: d.options, facets: d.facets };
  }, [aud, includeSite, includeOffice, pickUnits, unitKeys]);

  const sized = items.some((it) => it.sizeKind !== "NONE");
  const needNam = items.some((it) => ["SPLIT", "MALE", "UNISEX"].includes(it.sizeKind));
  const needNu = items.some((it) => ["SPLIT", "FEMALE"].includes(it.sizeKind));
  const has = (kind: string) => !!pending[kind] || !!campaign?.files.some((f) => f.kind === kind);
  const inSample = sized && chartMode === "IN_SAMPLE";
  const bothForms = needNam && needNu;
  const docOptions: [string, string, string][] = [
    ["IN_SAMPLE", "1 file", "Mẫu áo kèm luôn bảng size"],
    ["ONE", "2 file", bothForms ? "Mẫu áo + bảng size chung nam nữ" : "Mẫu áo + bảng size"],
    ...(bothForms ? [["SPLIT", "3 file", "Mẫu áo + bảng size nam + bảng size nữ"] as [string, string, string]] : []),
  ];
  const chartKinds = !sized || inSample ? [] : chartMode === "ONE" ? ["CHART"] : [...(needNam ? ["CHART_NAM"] : []), ...(needNu ? ["CHART_NU"] : [])];
  const docSlots = ["SAMPLE", ...chartKinds];
  // Chỉ còn một form (vd chỉ form nam) mà chế độ cũ là SPLIT ⇒ hiện như "2 file".
  const shownMode = chartMode === "SPLIT" && !(needNam && needNu) ? "ONE" : chartMode;

  const setItem = (i: number, patch: Partial<ItemDraft>) => setItems((xs) => xs.map((x, k) => (k === i ? { ...x, ...patch } : x)));
  const toggleSize = (i: number, f: Form, s: string) => {
    const key = keyOf(f);
    const cur = items[i][key];
    if (opened && cur.includes(s) && campaign?.items[i]?.[key].includes(s)) return toast("Sau khi mở không tắt được size đã có (thư ký có thể đã chọn)", "error");
    if (cur.includes(s) && cur.length === 1) return toast("Mỗi form cần ít nhất một size", "error");
    setItem(i, { [key]: sortSizes(cur.includes(s) ? cur.filter((x) => x !== s) : [...cur, s]) } as Partial<ItemDraft>);
  };
  const addSize = (i: number, f: Form) => {
    const k = `${i}|${f}`;
    const v = (newSize[k] ?? "").trim().toUpperCase();
    if (!v) return;
    const key = keyOf(f);
    if (!items[i][key].includes(v)) setItem(i, { [key]: sortSizes([...items[i][key], v]) } as Partial<ItemDraft>);
    setNewSize((m) => ({ ...m, [k]: "" }));
  };

  const missing = useMemo(() => {
    const m: string[] = [];
    if (!name.trim()) m.push("tên kế hoạch");
    if (!deadline) m.push("hạn đăng ký");
    else if (deadline < todayVN && !opened) m.push("hạn đăng ký phải từ hôm nay trở đi");
    if (items.some((it) => !it.name.trim())) m.push("tên món");
    if (!includeSite && !includeOffice) m.push("chọn Công trường hoặc Khối văn phòng");
    if (pickUnits && unitKeys.length === 0) m.push("chọn ít nhất 1 đơn vị");
    if (levelBad) m.push("cấp quản lý: “từ” lớn hơn “đến”");
    if (tenureBad) m.push("số tháng làm việc (vd 6 hoặc 5.8)");
    return m;
  }, [name, deadline, todayVN, opened, items, includeSite, includeOffice, pickUnits, unitKeys, levelBad, tenureBad]);
  const fileWarn = [
    ...(has("SAMPLE") ? [] : [inSample ? "file mẫu áo và bảng size" : "hình mẫu áo"]),
    ...chartKinds.filter((k) => !has(k)).map((k) => (k === "CHART" ? "bảng size" : k === "CHART_NAM" ? "bảng size form nam" : "bảng size form nữ")),
  ];

  // Bỏ khoá đơn vị không còn thuộc khối đã tick (vd bỏ tick Công trường sau khi đã chọn vài dự án).
  const options = aud?.data?.options;
  const keptKeys = options ? unitKeys.filter((k) => options.some((o) => o.key === k)) : unitKeys;
  // Ô "Loại nhân viên" đã bỏ (Thy 09/11/2026): lọc theo cấp quản lý đã đủ — CTD Partner chỉ tới L4.
  const criteria = {
    levelMin: lvMin ? Number(lvMin) : null, levelMax: lvMax ? Number(lvMax) : null, workerTypes: groups,
    hiredFrom: null, hiredTo: null,
    tenureValue: tenure && !tenureBad ? tenureNum : null, tenureUnit: tenure && !tenureBad ? "MONTH" : null,
    tenureCutoff: cutoff || null,
  };
  const body = () => ({ name, deadline, note, includeSite, includeOffice, allowExternal, orderDate: orderDate || null, allowNewHires, chartMode, items, unitKeys: pickUnits ? keptKeys : [], ...criteria });
  // Bấm Quay lại khi còn thay đổi chưa lưu ⇒ hỏi trước.
  const [baseline, setBaseline] = useState<string | null>(null);
  const snapshot = JSON.stringify({ name, deadline, note, includeSite, includeOffice, allowExternal, orderDate, allowNewHires, chartMode, items, unitKeys: pickUnits ? unitKeys : [], ...criteria });
  useEffect(() => { setBaseline(snapshot); }, [campaign]); // eslint-disable-line react-hooks/exhaustive-deps
  const dirty = (baseline !== null && baseline !== snapshot) || Object.keys(pending).length > 0;
  /** Rời form (bấm một bước khác) khi còn thay đổi chưa lưu ⇒ hỏi trước. */
  const confirmLeave = async () => !dirty || confirmAction({ title: "Bỏ thay đổi chưa lưu?", body: "Bạn có thay đổi chưa lưu. Chuyển sang màn khác sẽ bỏ các thay đổi này.", confirmLabel: "Bỏ và chuyển", tone: "danger" });
  const pendingNames = Object.values(pending).map((f) => f.name);

  async function uploadPending(cid: string) {
    for (const [kind, file] of Object.entries(pending)) {
      const fd = new FormData();
      fd.append("kind", kind);
      fd.append("file", file);
      const res = await fetch(`${API}/${cid}/files`, { method: "POST", body: fd, credentials: "include" });
      const parsed = await readResponseBody(res);
      if (!res.ok) throw new Error(`${file.name}: ${responseErrorMessage(parsed, res.status, "tải file thất bại")}`);
    }
    setPending({});
  }

  /** Lưu (tạo mới hoặc cập nhật) + tải file đang chờ. Trả id chiến dịch. */
  async function persist(ok: Confirmed): Promise<string> {
    let cid = campaign?.id;
    if (!cid) cid = (await campaignCall<{ id: string }>(API, body(), "POST", ok)).id;
    else await campaignCall(`${API}/${cid}`, body(), "PUT", ok);
    await uploadPending(cid);
    return cid;
  }

  // Kế hoạch đã mở: liệt kê đúng những gì sẽ đổi để HC biết bấm Lưu là lưu gì.
  function openedChanges() {
    const vn = (d: string) => (d ? d.split("-").reverse().join("/") : "bỏ trống");
    const ch: string[] = [];
    if (name.trim() !== (campaign?.name ?? "")) ch.push(`Tên: ${name.trim()}`);
    if ((note ?? "") !== (campaign?.note ?? "")) ch.push("Ghi chú cho thư ký");
    const oldOrder = campaign?.orderDate?.slice(0, 10) ?? "";
    if (orderDate !== oldOrder) ch.push(`Ngày đặt hàng: ${vn(oldOrder)} → ${vn(orderDate)}`);
    if (allowNewHires !== (campaign?.allowNewHires ?? false)) ch.push(allowNewHires ? "Cho thư ký bổ sung nhân viên mới" : "Không cho bổ sung nhân viên mới");
    if (baseline && JSON.stringify(items) !== JSON.stringify(JSON.parse(baseline).items)) ch.push("Món / size");
    if (pendingNames.length) ch.push(`Tải lên ${pendingNames.join(", ")}`);
    return ch.length ? `Sẽ lưu: ${ch.join(" · ")}.` : "Không có gì thay đổi.";
  }

  async function save() {
    if (!name.trim()) return toast("Nhập tên kế hoạch trước khi lưu", "error");
    if (!deadline) return toast("Chọn hạn đăng ký trước khi lưu", "error");
    if (deadlinePast) return toast("Hạn đăng ký phải từ hôm nay trở đi", "error");
    const ok = await confirmTicket({
      title: campaign ? "Lưu thay đổi?" : "Lưu nháp kế hoạch?",
      body: opened ? openedChanges() : `${name} · ${items.length} món${pendingNames.length ? ` · tải lên ${pendingNames.join(", ")}` : ""}. Chưa gửi gì cho thư ký.`,
      confirmLabel: campaign ? "Lưu" : "Lưu nháp",
    });
    if (!ok) return;
    setBusy(true);
    try {
      const cid = await persist(ok);
      toast(campaign ? "Đã lưu" : "Đã lưu nháp", "success");
      if (!campaign) router.replace(`/uniform/campaigns/${cid}/edit`);
      else onSaved?.();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Không lưu được", "error");
      onSaved?.();
    } finally {
      setBusy(false);
    }
  }

  async function open() {
    if (missing.length) return toast(`Còn thiếu: ${missing.join(", ")}`, "error");
    const a = audience;
    const ok = await confirmTicket({
      title: "Mở đăng ký kế hoạch?",
      wide: true,
      confirmLabel: "Mở đăng ký",
      body: (
        <div className="space-y-2 text-sm">
          <p>Gửi email tới <b>{a?.secretaries ?? "…"} thư ký / admin phòng ban</b>, kèm hạn <b>{new Date(`${deadline}T00:00:00Z`).toLocaleDateString("vi-VN", { timeZone: "UTC" })}</b>, file mẫu áo và bảng size.</p>
          {a && a.noRep.length > 0 && <p className="rounded-lg bg-amber-50 p-2.5 text-amber-900 dark:bg-amber-900/30 dark:text-amber-100">{a.noRep.length} đơn vị chưa có thư ký: {a.noRep.slice(0, 5).join(", ")}{a.noRep.length > 5 ? "…" : ""}. Các đơn vị này hiện “Chưa có thư ký” ở trang Theo dõi để bạn gán người hoặc nhập thay.</p>}
          {fileWarn.length > 0 && <p className="rounded-lg bg-amber-50 p-2.5 text-amber-900 dark:bg-amber-900/30 dark:text-amber-100">Chưa có {fileWarn.join(", ")}. Vẫn mở được nhưng thư ký sẽ hỏi lại.</p>}
          <p className="text-muted">Sau khi mở không đổi được món và kiểu size. Vẫn thêm được size, đổi hạn và thay file.</p>
        </div>
      ),
    });
    if (!ok) return;
    setBusy(true);
    let cid = campaign?.id;
    try {
      cid = await persist(ok);
      await campaignCall(`${API}/${cid}/open`, {}, "POST", ok);
      await mutateKey(`${API}/${cid}`); // tránh trang Theo dõi đọc bản nháp cũ trong bộ nhớ rồi quay lại trang sửa
      await mutateKey(API);
      toast("Đã mở đăng ký, thư ký nhận email", "success");
      router.push(`/uniform/campaigns/${cid}`);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Không mở được", "error");
      if (cid && !campaign) router.replace(`/uniform/campaigns/${cid}/edit`);
      else onSaved?.();
    } finally {
      setBusy(false);
    }
  }

  const slot = (kind: string) => (
    <FileSlot key={kind} label={kind === "SAMPLE" && inSample ? "Mẫu áo và bảng size" : KIND_LABEL[kind]} campaign={campaign ?? null} kind={kind} file={pending[kind] ?? null}
      onPick={(f) => setPending((m) => ({ ...m, [kind]: f }))} onClear={() => setPending((m) => { const n = { ...m }; delete n[kind]; return n; })} />
  );

  return (
    <div className="space-y-4 p-3 max-lg:pb-28 md:p-6 max-lg:md:pb-28">
      <CampaignSteps campaign={campaign ?? null} current="edit" guard={confirmLeave} />

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 space-y-4">
          <section className="space-y-3 rounded-xl border border-border bg-surface p-4 md:p-5">
            <h2 className="text-sm font-semibold text-main">Thông tin</h2>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-sm"><span className="mb-1 block text-xs text-muted">Tên kế hoạch</span>
                <input className={cn(inputCls, "w-full")} value={name} onChange={(e) => setName(e.target.value)} placeholder="Ví dụ: Áo thun An toàn lao động 2026" /></label>
              <label className="block text-sm"><span className="mb-1 block text-xs text-muted">Hạn đăng ký</span>
                <input type="date" className={cn(inputCls, "w-full")} value={deadline} min={opened ? undefined : todayVN} onChange={(e) => setDeadline(e.target.value)} disabled={opened} title={opened ? "Đổi hạn ở trang Theo dõi đăng ký" : undefined} /></label>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-sm"><span className="mb-1 block text-xs text-muted">Ngày đặt hàng (dự kiến)</span>
                <input type="date" className={cn(inputCls, "w-full")} value={orderDate} min={deadline || undefined} onChange={(e) => setOrderDate(e.target.value)} /></label>
              <label className="flex items-start gap-2 self-end pb-1.5 text-sm">
                <input type="checkbox" className="mt-0.5" checked={allowNewHires} onChange={(e) => setNewHires(e.target.checked)} />
                <span>Cho thư ký bổ sung nhân viên mới vào đặt hàng
                  <span className="block text-xs text-muted">Khi rà soát, người mới vào đơn vị có nút chọn size. Bật / tắt lại được ở bước Rà soát.</span></span>
              </label>
            </div>
            <label className="block text-sm"><span className="mb-1 block text-xs text-muted">Ghi chú cho thư ký (hiện đầu trang đăng ký)</span>
              <textarea className={cn(inputCls, "w-full")} rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ví dụ: Áo mặc trong tuần lễ An toàn lao động 01–07/12. Giữa hai size chọn size lớn hơn." /></label>
          </section>

          <section className="overflow-hidden rounded-xl border border-border bg-surface">
            <h2 className="px-4 pb-2 pt-4 text-sm font-semibold text-main md:px-5 md:pt-5">Món và size</h2>
            {items.map((it, i) => (
              <div key={i} className="space-y-3 border-t border-border px-4 py-4 md:px-5">
                <div className="flex items-center justify-between gap-3">
                  <input className={cn(inputCls, "w-full max-w-xs font-semibold")} value={it.name} onChange={(e) => setItem(i, { name: e.target.value })} placeholder="Tên món, ví dụ Áo khoác gió" aria-label="Tên món" />
                  {!opened && (
                    <button type="button" disabled={items.length === 1} title={items.length === 1 ? "Kế hoạch cần ít nhất 1 món" : undefined}
                      className="whitespace-nowrap text-xs text-muted hover:text-red-600 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:text-muted"
                      onClick={() => { setRemoved({ it, at: i }); setItems((xs) => xs.filter((_, k) => k !== i)); }}>Xoá món</button>
                  )}
                </div>
                <div className="grid grid-cols-[minmax(0,1fr)_96px] gap-3 sm:grid-cols-2">
                  <label className="block text-sm"><span className="mb-1 block text-xs text-muted">Kiểu size</span>
                    <select className={cn(inputCls, "w-full")} value={it.sizeKind} disabled={opened} onChange={(e) => setItem(i, { sizeKind: e.target.value })}>
                      {KINDS.map(([k, t]) => <option key={k} value={k}>{t}</option>)}
                    </select></label>
                  <label className="block text-sm"><span className="mb-1 block text-xs text-muted">Mỗi người nhận</span>
                    <input className={cn(inputCls, "w-full")} value="1" disabled aria-label="Số lượng mỗi người" /></label>
                </div>
                {formsOf(it).length === 0 ? <p className="text-xs text-muted">Không chọn size. Mỗi người nhận 1 cái.</p> : (
                  <>
                    {formsOf(it).map((f) => {
                      const key = keyOf(f);
                      const all = [...LADDER, ...it[key].filter((s) => !LADDER.includes(s))];
                      return (
                        // Điện thoại (Thy 05/11/2026): nhãn form một dòng riêng, size xếp lưới 4 cột đều, ô Size khác rộng hết hàng.
                        <div key={f} className="flex flex-wrap items-center gap-1.5 max-md:grid max-md:grid-cols-4">
                          <span className={cn("mr-1 w-20 shrink-0 max-md:col-span-4 max-md:mr-0 whitespace-nowrap rounded-full px-2 py-0.5 text-center text-xs font-medium", ROW_LABEL[f][1])}>{ROW_LABEL[f][0]}</span>
                          {all.map((s) => {
                            const on = it[key].includes(s);
                            return (
                              <button key={s} type="button" onClick={() => toggleSize(i, f, s)} aria-pressed={on} title={on ? "Bấm để tắt size này" : "Bấm để bật size này"}
                                className={cn("min-w-[44px] rounded-md border px-2 py-1 text-xs font-semibold transition-colors", on ? "border-navy bg-navy text-white" : "border-dashed border-border bg-surface text-muted hover:border-navy/50")}>{s}</button>
                            );
                          })}
                          <span className="ml-1 inline-flex items-center gap-1 max-md:col-span-4 max-md:ml-0 max-md:flex">
                            <input className={cn(inputCls, "w-24 py-1 text-xs max-md:min-w-0 max-md:flex-1")} placeholder="Size khác" aria-label="Thêm size khác" value={newSize[`${i}|${f}`] ?? ""}
                              onChange={(e) => setNewSize((m) => ({ ...m, [`${i}|${f}`]: e.target.value }))} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addSize(i, f); } }} />
                            <button type="button" className="rounded-md px-2 py-1 text-xs font-medium text-turquoise-dark hover:bg-app" onClick={() => addSize(i, f)}>Thêm</button>
                          </span>
                        </div>
                      );
                    })}
                    <p className="text-xs text-muted">Size chuẩn đã bật sẵn theo kiểu size. Bấm vào size để tắt size NCC không may, hoặc gõ size khác (ví dụ 5XL, 38, 40) rồi bấm Thêm.</p>
                  </>
                )}
                <div className="space-y-2 rounded-lg bg-app/60 p-3 text-xs">
                  <label className="flex items-start gap-2">
                    <input type="checkbox" checked={it.allowExtra} disabled={opened} onChange={(e) => setItem(i, { allowExtra: e.target.checked })} className="mt-0.5" />
                    <span><b>Cho xin thêm</b> — thư ký xin được nhiều hơn 1 cái cho một người, phải ghi lý do, P.HC đồng ý từng người khi chốt.</span>
                  </label>
                  {it.allowExtra && (
                    <label className="flex items-center gap-2 pl-6">Tối đa
                      <input type="number" min={2} max={10} value={it.maxExtra} disabled={opened} onChange={(e) => setItem(i, { maxExtra: Number(e.target.value) || 2 })} className={cn(inputCls, "w-16 py-0.5 text-xs")} aria-label="Tối đa mỗi người" /> cái/người
                    </label>
                  )}
                </div>
              </div>
            ))}
            {removed && (
              <div className="mx-4 mb-2 flex flex-wrap items-center gap-2 rounded-lg bg-app p-2.5 text-xs md:mx-5">
                Đã xoá món “{removed.it.name || "chưa đặt tên"}”.
                <button className="font-medium text-turquoise-dark hover:underline" onClick={() => { setItems((xs) => [...xs.slice(0, removed.at), removed.it, ...xs.slice(removed.at)]); setRemoved(null); }}>Hoàn tác</button>
              </div>
            )}
            {!opened && (
              <div className="border-t border-border px-4 py-3 md:px-5">
                <Button size="sm" variant="secondary" onClick={() => { setItems((xs) => [...xs, newItem()]); setRemoved(null); }}>+ Thêm món</Button>
              </div>
            )}
          </section>

          <section className="space-y-3 rounded-xl border border-border bg-surface p-4 md:p-5">
            <h2 className="text-sm font-semibold text-main">Ai được nhận</h2>
            <div className="flex flex-wrap gap-5 text-sm max-md:gap-x-5 max-md:gap-y-2">
              <label className="flex items-center gap-2"><input type="checkbox" checked={includeSite} disabled={opened} onChange={(e) => setSite(e.target.checked)} />Công trường</label>
              <label className="flex items-center gap-2"><input type="checkbox" checked={includeOffice} disabled={opened} onChange={(e) => setOffice(e.target.checked)} />Khối văn phòng</label>
              <label className="flex items-center gap-2"><input type="checkbox" checked={allowExternal} disabled={opened} onChange={(e) => setExternal(e.target.checked)} />Cho thêm người ngoài Workday</label>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-sm">
              <span className="text-xs text-muted">Đơn vị</span>
              <div className="inline-flex rounded-lg border border-border bg-app p-0.5" role="radiogroup" aria-label="Đơn vị được nhận">
                {([[false, "Tất cả đơn vị"], [true, "Chọn đơn vị…"]] as const).map(([v, t]) => (
                  <button key={t} type="button" role="radio" aria-checked={pickUnits === v} disabled={opened} onClick={() => setPickUnits(v)}
                    className={cn("rounded-md px-3 py-1 text-xs font-medium disabled:cursor-not-allowed", pickUnits === v ? "bg-surface text-main shadow-sm" : "text-muted")}>{t}</button>
                ))}
              </div>
              {pickUnits && !opened && <span className="text-xs text-muted">Đã chọn <b className="text-main">{keptKeys.length}</b>{options ? `/${options.length}` : ""} đơn vị</span>}
            </div>
            {pickUnits && !opened && <UnitPicker options={options} selected={unitKeys} onChange={setUnitKeys} q={unitQ} setQ={setUnitQ} />}
            {opened && (campaign?.unitKeys?.length ?? 0) > 0 && <p className="text-xs text-muted">Kế hoạch chỉ mở cho {campaign!.units.length} đơn vị đã chọn.</p>}
            <CriteriaBox
              disabled={opened} facets={audience?.facets}
              lvMin={lvMin} lvMax={lvMax} setLvMin={setLvMin} setLvMax={setLvMax} levelBad={levelBad}
              cutoff={cutoff} setCutoff={setCutoff}
              groups={groups} setGroups={setGroups} tenure={tenure} setTenure={setTenure} tenureBad={tenureBad}
            />
            {/* Danh sách người đã lọc (Thy 18/11/2026): chọn tiêu chí là thấy ngay ai được nhận. */}
            {!opened && (includeSite || includeOffice) && !levelBad && !tenureBad && (
              <AudiencePeople base={`${API}/audience/people?site=${includeSite ? 1 : 0}&office=${includeOffice ? 1 : 0}&${critKey}${pickUnits ? `&units=${encodeURIComponent(JSON.stringify(keptKeys))}` : ""}`} />
            )}
          </section>

          <section className="space-y-4 rounded-xl border border-border bg-surface p-4 md:p-5">
            <h2 className="text-sm font-semibold text-main">Tài liệu cho thư ký</h2>
            {sized ? (
              <>
                {/* Hỏi trước HC có những file nào, rồi mới hiện đúng các ô cần tải (Thy 04/11: thứ tự cũ bị ngược). */}
                <fieldset className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-sm">
                  <legend className="sr-only">Cách sắp xếp file mẫu áo và bảng size</legend>
                  <span className="text-xs text-muted">File của bạn gồm</span>
                  {docOptions.map(([k, t, d]) => (
                    <label key={k} className="flex cursor-pointer items-center gap-1.5">
                      <input type="radio" name="doc-mode" checked={shownMode === k} onChange={() => setChartMode(k)} />
                      <span className="font-medium text-main">{t}</span><span className="text-xs text-muted">· {d.toLowerCase()}</span>
                    </label>
                  ))}
                </fieldset>
                <div className={cn("grid gap-3", docSlots.length === 2 && "md:grid-cols-2", docSlots.length >= 3 && "md:grid-cols-3")}>{docSlots.map(slot)}</div>
              </>
            ) : (
              <>
                {slot("SAMPLE")}
                <p className="text-xs text-muted">Các món đều không có size nên không cần bảng size.</p>
              </>
            )}
          </section>
        </div>

        <aside>
          <section className="sticky top-[calc(var(--topbar-h,0px)+1rem)] space-y-3 rounded-xl border border-border bg-surface p-4 text-sm md:p-5">
            <h2 className="font-semibold text-main">{opened ? "Đã mở đăng ký" : "Sẽ gửi tới"}</h2>
            {!opened && (
              <>
                <table className={cn("w-full text-sm transition-opacity", audLoading && "opacity-50")} aria-busy={audLoading}>
                  <tbody className="divide-y divide-border">
                    {([["Đơn vị", audience?.units], ["Nhân viên", audience?.people], ["Nhân viên nam", audience?.men], ["Nhân viên nữ", audience?.women], ["Thư ký / admin phòng ban nhận email", audience?.secretaries]] as [string, number | undefined][]).map(([t, n]) => (
                      <tr key={t}><td className="py-1.5 pr-2 text-muted">{t}</td><td className="py-1.5 text-right font-semibold tabular-nums">{n ?? "…"}</td></tr>
                    ))}
                  </tbody>
                </table>
                {audience && audience.noRep.length > 0 && (
                  <p className="rounded-lg bg-amber-50 p-2.5 text-xs text-amber-900 dark:bg-amber-900/30 dark:text-amber-100">
                    {audience.noRep.length} đơn vị chưa có thư ký: {audience.noRep.slice(0, 3).join(", ")}{audience.noRep.length > 3 ? "…" : ""}. Sau khi mở, gán thư ký hoặc nhập thay ở trang Theo dõi.
                  </p>
                )}
                {missing.length > 0 && <p className="rounded-lg bg-red-50 p-2.5 text-xs text-red-800 dark:bg-red-900/30 dark:text-red-200">Còn thiếu: {missing.join(", ")}.</p>}
                {missing.length === 0 && fileWarn.length > 0 && <p className="rounded-lg bg-amber-50 p-2.5 text-xs text-amber-900 dark:bg-amber-900/30 dark:text-amber-100">Chưa có {fileWarn.join(", ")}. Vẫn mở được nhưng thư ký sẽ hỏi lại.</p>}
              </>
            )}
            {opened && <p className="text-xs text-muted">Chỉ đổi được tên, ghi chú, ngày đặt hàng, cho bổ sung người mới, thêm size và thay file. Đổi hạn ở trang Theo dõi đăng ký.</p>}
            {/* Máy tính (Thy 10/11/2026): nút nằm cuối khung dính bên phải — nhập tới đâu cũng bấm được, không phải cuộn lên đầu trang. */}
            <div className="space-y-2 border-t border-border pt-3 max-lg:hidden">
              {!opened && <Button className="w-full justify-center" onClick={open} disabled={busy}>Mở đăng ký</Button>}
              <Button variant="secondary" className="w-full justify-center" onClick={save} disabled={busy}>{campaign ? "Lưu thay đổi" : "Lưu nháp"}</Button>
            </div>
          </section>
        </aside>
      </div>

      {/* Màn hẹp / điện thoại: khung "Sẽ gửi tới" nằm cuối trang ⇒ thanh nút dính đáy màn hình (như màn đăng ký size). */}
      <div className="fixed bottom-[var(--mnav-h,0px)] left-0 right-0 z-20 border-t border-border bg-surface/95 px-4 py-3 backdrop-blur sm:px-6 md:left-14 lg:hidden">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          <p className={cn("min-w-0 text-xs", missing.length ? "text-red-700 dark:text-red-300" : "text-muted")}>
            {opened ? "Đã mở đăng ký" : missing.length ? `Còn thiếu: ${missing.join(", ")}` : audience ? `Gửi tới ${audience.units} đơn vị · ${audience.people} người` : "Đang tính…"}
          </p>
          <div className="flex gap-2 max-sm:w-full">
            <Button variant="secondary" className="h-10 justify-center max-sm:flex-1" onClick={save} disabled={busy}>{campaign ? "Lưu thay đổi" : "Lưu nháp"}</Button>
            {!opened && <Button className="h-10 justify-center max-sm:flex-1" onClick={open} disabled={busy}>Mở đăng ký</Button>}
          </div>
        </div>
      </div>
    </div>
  );
}

/** Ô tải file: kéo thả hoặc Chọn file. File mới chọn giữ tạm, tải lên khi bấm Lưu. */
function FileSlot({ label, campaign, kind, file, onPick, onClear }: { label: string; campaign: Campaign | null; kind: string; file: File | null; onPick: (f: File) => void; onClear: () => void }) {
  const { toast } = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const blob = useBlobUrl(file);
  const saved = campaign?.files.find((x) => x.kind === kind);
  const pick = (f?: File | null) => {
    if (!f) return;
    if (!/\.(pdf|png|jpe?g)$/i.test(f.name)) return toast("Chỉ nhận PDF, PNG, JPG", "error");
    if (f.size > MAX_MB * 1024 * 1024) return toast(`File quá ${MAX_MB} MB. Nén PDF (Acrobat: File › Giảm kích thước tệp) hoặc xuất sang JPG rồi tải lại.`, "error");
    onPick(f);
  };
  const chooser = <input ref={input} type="file" accept=".pdf,.png,.jpg,.jpeg" className="hidden" onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ""; }} />;
  return (
    <div className="space-y-1.5">
      <span className="block text-xs text-muted">{label}</span>
      {file && blob ? (
        <FileCard target={{ name: file.name, url: blob, mimeType: file.type }} actions={<>
          <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-800 dark:bg-amber-900/40 dark:text-amber-100">Chưa lưu</span>
          <button type="button" onClick={onClear} className="rounded-md p-1 text-muted hover:bg-app hover:text-red-600" aria-label="Bỏ file vừa chọn"><X size={14} /></button>
        </>} />
      ) : saved && campaign ? (
        <FileCard target={{ name: saved.fileName, url: fileUrl(campaign.id, saved), downloadUrl: fileUrl(campaign.id, saved, true), mimeType: saved.mimeType }} actions={
          <button type="button" onClick={() => input.current?.click()} className="rounded-md px-2.5 py-1 text-xs font-medium text-muted hover:bg-app hover:text-main">Thay</button>
        } />
      ) : (
        <div onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); pick(e.dataTransfer.files?.[0]); }}
          className={cn("flex flex-wrap items-center justify-center gap-x-3 gap-y-1 rounded-lg border-2 border-dashed px-4 py-5 text-sm text-muted transition-colors", over ? "border-turquoise bg-turquoise/5" : "border-border")}>
          <Upload size={16} />
          <span>Kéo file vào đây hoặc</span>
          <Button size="sm" variant="secondary" onClick={() => input.current?.click()}>Chọn file</Button>
          <span className="w-full text-center text-xs">PDF, PNG, JPG · tối đa {MAX_MB} MB</span>
        </div>
      )}
      {chooser}
    </div>
  );
}

/** Danh sách tick đơn vị (công trường / phòng ban) — chỉ hiện khi chọn "Chọn đơn vị…". */
/**
 * Tiêu chí lọc người nhận (Thy 09/11/2026): cấp quản lý (L1…L8), ngày vào làm. Ô loại nhân viên đã bỏ cùng ngày.
 * Để trống = không giới hạn. Số người cạnh mỗi cấp đếm theo khối đã tick, CHƯA áp tiêu chí.
 */
function CriteriaBox(p: {
  disabled: boolean; facets?: Facets;
  lvMin: string; lvMax: string; setLvMin: (v: string) => void; setLvMax: (v: string) => void; levelBad: boolean;
  cutoff: string; setCutoff: (v: string) => void;
  groups: string[]; setGroups: (v: string[]) => void;
  tenure: string; setTenure: (v: string) => void; tenureBad: boolean;
}) {
  const f = p.facets;
  const lvOpt = (n: number) => `L${n}${f ? ` · ${f.levels[`L${n}`] ?? 0} người` : ""}`;
  const sel = "h-9 rounded-lg border border-border bg-app px-2 text-sm text-main disabled:cursor-not-allowed disabled:opacity-60";
  return (
    <div className="space-y-3 rounded-lg border border-border bg-app/40 p-3 text-sm">
      <p className="text-xs font-medium text-muted">Tiêu chí <span className="font-normal">· để trống là không giới hạn</span></p>
      {/* Nhóm nhân viên (Thy 18/11/2026). Không tick = thử việc + chính thức + cố vấn (Intern chỉ khi tick). */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <span className="w-28 shrink-0 text-xs text-muted max-md:w-full">Nhóm nhân viên</span>
        {GROUPS.map(([k, t]) => (
          <label key={k} className={cn("inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1 text-sm", p.groups.includes(k) ? "border-turquoise bg-turquoise/10 text-main" : "border-border text-muted", p.disabled && "cursor-not-allowed opacity-60")}>
            <input type="checkbox" className="accent-turquoise" checked={p.groups.includes(k)} disabled={p.disabled}
              onChange={(e) => p.setGroups(e.target.checked ? [...p.groups, k] : p.groups.filter((x) => x !== k))} />
            {t}{f?.groups ? <span className="text-xs text-muted">· {f.groups[k] ?? 0}</span> : null}
          </label>
        ))}
      </div>
      {p.groups.length === 0 && <p className="-mt-1 text-xs text-muted">Không tick nhóm nào: lấy thử việc, chính thức và cố vấn (không gồm Intern).</p>}
      <div className="flex flex-wrap items-center gap-2">
        <span className="w-28 shrink-0 text-xs text-muted max-md:w-full">Cấp quản lý</span>
        <label className="flex items-center gap-1.5"><span className="text-xs text-muted">từ</span>
          <select aria-label="Cấp quản lý từ" className={sel} value={p.lvMin} disabled={p.disabled} onChange={(e) => p.setLvMin(e.target.value)}>
            <option value="">Không giới hạn</option>
            {/* Không cho chọn cấp "từ" lớn hơn cấp "đến" đã chọn (Thy 09/11) — mờ đi. */}
            {LEVELS.map((n) => <option key={n} value={n} disabled={!!p.lvMax && n > Number(p.lvMax)}>{lvOpt(n)}</option>)}
          </select>
        </label>
        <label className="flex items-center gap-1.5"><span className="text-xs text-muted">đến</span>
          <select aria-label="Cấp quản lý đến" className={sel} value={p.lvMax} disabled={p.disabled} onChange={(e) => p.setLvMax(e.target.value)}>
            <option value="">Không giới hạn</option>
            {/* Đã chọn "từ" L6 thì L1–L5 ở ô "đến" mờ đi. */}
            {LEVELS.map((n) => <option key={n} value={n} disabled={!!p.lvMin && n < Number(p.lvMin)}>{lvOpt(n)}</option>)}
          </select>
        </label>
      </div>
      {p.levelBad && <p className="text-xs text-red-700 dark:text-red-300">Cấp “từ” đang lớn hơn cấp “đến”.</p>}
      {/*
        Thâm niên (Thy 19/11/2026): Ngày giới hạn + Số tháng làm việc. Tính từ ngày vào làm đầu tiên tới HẾT ngày giới hạn
        (trống = hôm nay); đủ số tháng mới được nhận. Số lẻ không làm tròn — 5.8 tháng = 5 tháng 24 ngày.
      */}
      <div className="flex flex-wrap items-center gap-2">
        <span className="w-28 shrink-0 text-xs text-muted max-md:w-full">Thâm niên</span>
        <label className="flex items-center gap-1.5"><span className="text-xs text-muted">Ngày giới hạn</span>
          <input type="date" aria-label="Ngày giới hạn" className={sel} value={p.cutoff} disabled={p.disabled} onChange={(e) => p.setCutoff(e.target.value)} />
        </label>
        <label className="flex items-center gap-1.5"><span className="text-xs text-muted">Số tháng làm việc (tính từ ngày onboard)</span>
          <input type="text" inputMode="decimal" aria-label="Số tháng làm việc" placeholder="vd 6 hoặc 5.8" className={cn(sel, "w-28 text-center")}
            value={p.tenure} disabled={p.disabled} onChange={(e) => p.setTenure(e.target.value.replace(/[^0-9.,]/g, ""))} />
          <span className="text-xs text-muted">tháng</span>
        </label>
      </div>
      {p.tenureBad && <p className="text-xs text-red-700 dark:text-red-300">Số tháng làm việc nhập số lớn hơn 0, tối đa 2 chữ số lẻ (vd 6 hoặc 5.8).</p>}
      {(p.tenure || p.cutoff) && !p.tenureBad && <p className="text-xs text-muted">{tenureHint(p.tenure, p.cutoff)}{f?.noHire ? ` ${f.noHire} người chưa có ngày vào làm sẽ không được nhận.` : ""}</p>}
      {/* Kết quả sau MỌI tiêu chí (Thy 18/11/2026) — số cạnh từng ô chỉ là gợi ý theo các tiêu chí còn lại. */}
      {f?.matched !== undefined && (
        <p className="border-t border-border pt-2 text-sm text-main">
          Khớp tất cả tiêu chí: <b className="tabular-nums">{f.matched.toLocaleString("vi-VN")}</b> người
          <span className="text-xs text-muted"> · số cạnh mỗi ô đã tính theo các tiêu chí còn lại</span>
        </p>
      )}
    </div>
  );
}

/** Câu giải thích tiêu chí thâm niên — có ví dụ ngày vào làm muộn nhất còn đủ (Thy 19/11/2026). */
function tenureHint(tenure: string, cutoff: string): string {
  const vi = (d: Date) => d.toLocaleDateString("vi-VN", { timeZone: "UTC" });
  const end = cutoff ? new Date(`${cutoff}T00:00:00Z`) : null;
  const endText = end ? `hết ngày ${vi(end)}` : "hôm nay";
  if (!tenure) return `Chỉ lấy người vào làm tới ${endText}.`;
  const n = Number(tenure.replace(",", "."));
  const whole = Math.floor(n);
  const days = Math.ceil(Math.round((n - whole) * 100) * 30 / 100);
  const text = days ? `${whole} tháng ${days} ngày` : `${whole} tháng`;
  // Ngày vào làm muộn nhất còn đủ: lùi từ (giới hạn + 1 ngày) đúng N tháng (+ phần lẻ).
  const base = end ? new Date(end.getTime() + 86_400_000) : new Date(Date.UTC(new Date().getFullYear(), new Date().getMonth(), new Date().getDate()));
  const d = new Date(base);
  if (days) d.setUTCDate(d.getUTCDate() - days);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() - whole);
  d.setUTCDate(Math.min(day, new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate()));
  return `Đủ ${text}${n !== whole ? " (không làm tròn)" : ""} tính từ ngày vào làm đầu tiên tới ${endText} — tức vào làm từ ${vi(d)} trở về trước.`;
}

function UnitPicker({ options, selected, onChange, q, setQ }: { options?: UnitOption[]; selected: string[]; onChange: (keys: string[]) => void; q: string; setQ: (v: string) => void }) {
  if (!options) return <p className="text-xs text-muted">Đang tải danh sách đơn vị…</p>;
  const sel = new Set(selected);
  const needle = q.trim().toLowerCase();
  const shown = needle ? options.filter((o) => o.name.toLowerCase().includes(needle) || (o.secretaryName ?? "").toLowerCase().includes(needle)) : options;
  const toggle = (k: string) => onChange(sel.has(k) ? selected.filter((x) => x !== k) : [...selected, k]);
  const setMany = (keys: string[], on: boolean) => onChange(on ? [...new Set([...selected, ...keys])] : selected.filter((k) => !keys.includes(k)));
  const groups = (["SITE", "BO"] as const).map((kind) => [kind, shown.filter((o) => o.kind === kind)] as const).filter(([, xs]) => xs.length);
  return (
    <div className="space-y-2 rounded-lg border border-border p-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="relative min-w-[200px] flex-1">
          <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted" />
          <input className={cn(inputCls, "w-full pl-8")} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Tìm công trường, phòng ban, thư ký" aria-label="Tìm đơn vị" />
        </span>
        <button type="button" className="rounded-md px-2 py-1 text-xs font-medium text-turquoise-dark hover:bg-app" onClick={() => setMany(shown.map((o) => o.key), true)}>Chọn {needle ? "kết quả" : "hết"}</button>
        <button type="button" className="rounded-md px-2 py-1 text-xs font-medium text-muted hover:bg-app" onClick={() => setMany(shown.map((o) => o.key), false)}>Bỏ {needle ? "kết quả" : "hết"}</button>
      </div>
      <div className="max-h-72 space-y-3 overflow-y-auto pr-1">
        {groups.length === 0 && <p className="py-2 text-xs text-muted">Không có đơn vị nào khớp.</p>}
        {groups.map(([kind, xs]) => (
          <div key={kind}>
            <div className="sticky top-0 bg-surface py-1 text-xs font-semibold text-muted">{kind === "SITE" ? "Công trường" : "Khối văn phòng"} · {xs.filter((o) => sel.has(o.key)).length}/{xs.length}</div>
            {xs.map((o) => (
              <label key={o.key} className="flex cursor-pointer items-center gap-2 rounded-md px-1.5 py-1 text-sm hover:bg-app">
                <input type="checkbox" checked={sel.has(o.key)} onChange={() => toggle(o.key)} />
                <span className="min-w-0 flex-1 truncate text-main">{o.name}
                  {/* Điện thoại (Thy 05/11/2026): thư ký · số người xuống dòng dưới tên, tên không bị cắt cụt. */}
                  <span className={cn("block truncate text-xs md:hidden", o.secretaryName ? "text-muted" : "text-amber-700 dark:text-amber-300")}>{o.secretaryName ?? "chưa có thư ký"} <span className="text-muted">· {o.people} người</span></span>
                </span>
                <span className={cn("shrink-0 text-xs max-md:hidden", o.secretaryName ? "text-muted" : "text-amber-700 dark:text-amber-300")}>{o.secretaryName ?? "chưa có thư ký"}</span>
                <span className="w-16 shrink-0 text-right text-xs tabular-nums text-muted max-md:hidden">{o.people} người</span>
              </label>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * DANH SÁCH NGƯỜI ĐÃ LỌC (Thy 18/11/2026) — hiện ngay dưới Tiêu chí, đổi tiêu chí là danh sách đổi theo.
 * 50 người một trang, tìm theo tên / MSNV / đơn vị. Điện thoại: mỗi người một dòng 2 tầng, không vuốt ngang.
 */
function AudiencePeople({ base }: { base: string }) {
  const [q, setQ] = useState("");
  const [qKey, setQKey] = useState("");
  const [offset, setOffset] = useState(0);
  useEffect(() => { const t = setTimeout(() => { setQKey(q.trim()); setOffset(0); }, 300); return () => clearTimeout(t); }, [q]);
  useEffect(() => setOffset(0), [base]);
  // Cột theo HC (Thy 19/11/2026): Họ tên, MSNV, Giới tính, Đơn vị, Location, Nhóm, Cấp, Vào làm, Miền, Thư ký (tên, mail, SĐT).
  type Row = {
    id: string; code: string | null; name: string; gender: string | null; unit: string; location: string | null;
    group: string; level: string | null; hireDate: string | null; region: string | null;
    secretaries: { name: string | null; email: string | null; phone: string | null }[];
  };
  const genderText = (g: string | null) => (g === "nam" ? "Nam" : g === "nu" ? "Nữ" : "—");
  const { data, isValidating } = useSWR<{ data: { total: number; offset: number; rows: Row[] } }>(
    `${base}&offset=${offset}${qKey ? `&q=${encodeURIComponent(qKey)}` : ""}`, fetcher, { revalidateOnFocus: false, keepPreviousData: true },
  );
  const d = data?.data;
  const day = (s: string | null) => (s ? new Date(s).toLocaleDateString("vi-VN") : "—");
  return (
    <div className="space-y-2 rounded-lg border border-border">
      <div className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-2">
        <p className="text-sm font-medium text-main">Danh sách được nhận{d ? <span className="font-normal text-muted"> · {d.total} người</span> : ""}</p>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Tìm tên, MSNV, đơn vị, thư ký…" aria-label="Tìm trong danh sách được nhận"
          className="ml-auto h-8 w-56 rounded-lg border border-border bg-app px-2.5 text-sm max-md:w-full" />
      </div>
      <div className={cn("max-h-[28rem] overflow-auto transition-opacity", isValidating && "opacity-60")}>
        {!d ? <p className="px-3 py-4 text-sm text-muted">Đang tải…</p> : d.rows.length === 0 ? (
          <p className="px-3 py-4 text-sm text-muted">Không có ai khớp tiêu chí.</p>
        ) : (
          <>
            {/* Máy tính: bảng đủ cột, cuộn ngang trong khung nếu màn hẹp. */}
            <table className="w-full min-w-[1100px] text-sm max-md:hidden">
              <thead className="sticky top-0 z-10 bg-app text-xs text-muted">
                <tr>
                  {["Họ tên", "MSNV", "Giới tính", "Đơn vị", "Location", "Nhóm", "Cấp", "Vào làm", "Miền", "Thư ký"].map((h) => (
                    <th key={h} className="whitespace-nowrap px-3 py-1.5 text-left font-medium">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {d.rows.map((r) => (
                  <tr key={r.id} className="align-top">
                    <td className="px-3 py-1.5 font-medium text-main">{r.name}</td>
                    <td className="whitespace-nowrap px-3 py-1.5 tabular-nums text-muted">{r.code ?? "—"}</td>
                    <td className="px-3 py-1.5">{genderText(r.gender)}</td>
                    <td className="max-w-[220px] px-3 py-1.5 text-muted">{r.unit}</td>
                    <td className="px-3 py-1.5 text-muted">{r.location ?? "—"}</td>
                    <td className="whitespace-nowrap px-3 py-1.5">{GROUP_LABEL[r.group] ?? r.group}</td>
                    <td className="px-3 py-1.5 tabular-nums">{r.level ?? "—"}</td>
                    <td className="whitespace-nowrap px-3 py-1.5 tabular-nums">{day(r.hireDate)}</td>
                    <td className="whitespace-nowrap px-3 py-1.5">{r.region ? REGION_LABEL[r.region] ?? r.region : "Chưa rõ"}</td>
                    <td className="px-3 py-1.5">
                      {r.secretaries.length ? r.secretaries.map((x, i) => (
                        <div key={x.email ?? i} className={cn(i > 0 && "mt-1.5 border-t border-border pt-1.5")}>
                          {x.name && <span className="block text-main">{x.name}</span>}
                          {x.email && <a href={`mailto:${x.email}`} className="block text-xs text-turquoise-dark hover:underline">{x.email}</a>}
                          {x.phone && <span className="block text-xs tabular-nums text-muted">{x.phone}</span>}
                        </div>
                      )) : <span className="text-xs text-amber-700 dark:text-amber-300">Chưa có thư ký</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {/* Điện thoại: mỗi người một khối, không vuốt ngang. */}
            <ul className="divide-y divide-border md:hidden">
              {d.rows.map((r) => (
                <li key={r.id} className="space-y-0.5 px-3 py-2 text-xs text-muted">
                  <p className="text-sm"><span className="font-medium text-main">{r.name}</span> · {r.code ?? "—"} · {genderText(r.gender)}</p>
                  <p>{r.unit}{r.location ? ` · ${r.location}` : ""} · {r.region ? REGION_LABEL[r.region] ?? r.region : "Chưa rõ miền"}</p>
                  <p>{GROUP_LABEL[r.group] ?? r.group} · {r.level ?? "—"} · vào làm {day(r.hireDate)}</p>
                  {r.secretaries.length
                    ? r.secretaries.map((x, i) => <p key={x.email ?? i}>Thư ký: {[x.name, x.email, x.phone].filter(Boolean).join(" · ")}</p>)
                    : <p>Thư ký: chưa có</p>}
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
      {d && d.total > 50 && (
        <div className="flex items-center justify-end gap-2 border-t border-border px-3 py-2 text-xs text-muted">
          <span>{d.offset + 1}–{Math.min(d.offset + 50, d.total)} / {d.total}</span>
          <button type="button" className="rounded-md border border-border px-2 py-1 disabled:opacity-40" disabled={d.offset === 0} onClick={() => setOffset(Math.max(0, d.offset - 50))}>Trước</button>
          <button type="button" className="rounded-md border border-border px-2 py-1 disabled:opacity-40" disabled={d.offset + 50 >= d.total} onClick={() => setOffset(d.offset + 50)}>Sau</button>
        </div>
      )}
    </div>
  );
}
