"use client";
/**
 * Chi tiết / SOẠN một phiên bản định mức.
 *
 *  · Bản nháp: sửa trên lưới · tải file Excel mẫu về sửa rồi nhập lại · đính kèm
 *    văn bản căn cứ · lưu nháp · kích hoạt · xoá nháp.
 *    Số từ Excel chỉ ĐIỀN SẴN lưới — phải bấm "Lưu nháp" mới ghi.
 *    (Nút "AI đọc văn bản" đã gỡ khỏi UI 29/09/2026 — chờ HC yêu cầu. API
 *    POST /policies/ai-suggest vẫn giữ, bật lại chỉ cần thêm nút.)
 *  · Bản đã kích hoạt / hết hiệu lực: chỉ xem (không sửa lịch sử) + tạo bản mới từ đó.
 * Lưới so với bản đang áp dụng: ô đổi số tô vàng, rê chuột xem số cũ.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { ArrowLeft, FileDown, FilePlus2, FileSpreadsheet, Paperclip, Rocket, Save, Trash2, Upload } from "lucide-react";
import { TopBar } from "@/components/layout/TopBar";
import { UniformAccessGuard } from "@/components/uniform/UniformAccessGuard";
import { PolicyGrid, diffSummary } from "@/components/uniform/PolicyGrid";
import { policyState } from "@/components/uniform/policy-state";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { CONFIRMED_IN_DIALOG, READ_ONLY_CALL, confirmTicket } from "@/components/ui/confirm";
import { Spinner } from "@/components/ui/Spinner";
import { useToast } from "@/components/ui/Toast";
import {
  uniformMutate,
  uniformUpload,
  useUniformItems,
  useUniformMe,
  useUniformPolicies,
  useUniformPolicy,
} from "@/hooks/useUniform";
import type { PolicyGroup, PolicyGroupDraft, UniformPolicy } from "@/types/uniform";
import { cn } from "@/lib/utils";

export default function PolicyDetailPage() {
  return (
    <UniformAccessGuard need="HC" title="Định mức đồng phục">
      <PolicyDetailContent />
    </UniformAccessGuard>
  );
}

const toDraft = (groups: PolicyGroup[]): PolicyGroupDraft[] =>
  groups.map((g) => ({
    khoi: g.khoi,
    gender: g.gender,
    employmentGroup: g.employmentGroup,
    legalEntity: g.legalEntity,
    seniorityTier: g.seniorityTier ?? "*",
    mode: g.mode,
    maxTotal: g.maxTotal,
    sourceNote: g.sourceNote,
    lines: g.lines.map((l) => ({ itemId: l.itemId, quantity: l.quantity, maxPerItem: l.maxPerItem })),
  }));
const utcDate = (d: string) => new Date(d).toLocaleDateString("vi-VN", { timeZone: "UTC" });
const sizeText = (n: number) => (n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

type Notice = { tone: "info" | "warn" | "error"; title: string; lines: string[] } | null;

function PolicyDetailContent() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { toast } = useToast();
  const { me } = useUniformMe();
  const isHc = !!me?.isHc;
  const { policy, isLoading, error, mutate } = useUniformPolicy(id);
  const { policies, currentFiscalYear, mutate: mutateList } = useUniformPolicies();
  const { items } = useUniformItems();
  const activeItems = useMemo(() => items.filter((i) => i.isActive).sort((a, b) => a.sortOrder - b.sortOrder), [items]);

  const isDraft = policy?.status === "DRAFT";
  const editable = isDraft && isHc;

  // Bản so sánh: bản nháp so với bản đang áp dụng (hoặc bản nó sao chép từ).
  const baselinePolicy = useMemo<UniformPolicy | undefined>(() => {
    if (!policy || !isDraft) return undefined;
    const running = policies.filter((p) => p.status === "ACTIVE").sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom))[0];
    return policies.find((p) => p.id === policy.basedOnId) ?? running;
  }, [policy, policies, isDraft]);
  const baseline = useMemo(() => (baselinePolicy ? toDraft(baselinePolicy.groups) : undefined), [baselinePolicy]);

  // Trạng thái soạn
  const [name, setName] = useState("");
  const [fiscalYear, setFiscalYear] = useState<number | null>(null);
  const [sourceDoc, setSourceDoc] = useState("");
  const [note, setNote] = useState("");
  const [groups, setGroups] = useState<PolicyGroupDraft[]>([]);
  const [dirty, setDirty] = useState(false);
  const loadedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!policy || loadedFor.current === policy.id) return;
    loadedFor.current = policy.id;
    setName(policy.name);
    setFiscalYear(policy.effectiveFiscalYear ?? null);
    setSourceDoc(policy.sourceDoc ?? "");
    setNote(policy.note ?? "");
    setGroups(toDraft(policy.groups));
    setDirty(false);
  }, [policy]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const [notice, setNotice] = useState<Notice>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<"activate" | "delete" | "new" | null>(null);
  const excelInput = useRef<HTMLInputElement>(null);
  const attachInput = useRef<HTMLInputElement>(null);

  if (isLoading) return <div className="flex justify-center py-20"><Spinner /></div>;
  if (error || !policy) {
    return <div className="p-6 text-sm text-muted">Không tìm thấy chính sách. <Link href="/uniform/policies" className="text-turquoise-dark hover:underline">Về danh sách</Link></div>;
  }

  const st = policyState(policy);
  const diff = diffSummary(groups, baseline, activeItems);
  const fyOptions = currentFiscalYear ? [currentFiscalYear, currentFiscalYear + 1, currentFiscalYear + 2] : [];
  const change = <T,>(setter: (v: T) => void) => (v: T) => { setter(v); setDirty(true); };

  /** silent = gọi từ "Kích hoạt" (đã qua hộp xác nhận kích hoạt) ⇒ không hỏi lại. */
  async function save(silent = false) {
    if (!fiscalYear) { toast("Chọn năm tài chính áp dụng", "error"); return false; }
    const ok = silent
      ? CONFIRMED_IN_DIALOG
      : await confirmTicket({
          title: "Lưu bản nháp định mức?",
          body: `${name.trim() || "Bản nháp"} · áp dụng từ FY${fiscalYear} · ${groups.length} nhóm. Bản nháp chưa có hiệu lực cho tới khi Kích hoạt.`,
          confirmLabel: "Lưu nháp",
        });
    if (!ok) return false;
    setBusy("save");
    try {
      await uniformMutate(`/api/uniform/policies/${id}/save`, {
        name: name.trim(),
        effectiveFiscalYear: fiscalYear,
        sourceDoc: sourceDoc.trim() || null,
        note: note.trim() || null,
        groups,
      }, "POST", ok);
      setDirty(false);
      loadedFor.current = null;
      await Promise.all([mutate(), mutateList()]);
      if (!silent) toast("Đã lưu bản nháp", "success");
      return true;
    } catch (err) {
      toast(err instanceof Error ? err.message : "Không lưu được", "error");
      return false;
    } finally {
      setBusy(null);
    }
  }

  async function activate() {
    if (dirty && !(await save(true))) return;
    setBusy("activate");
    try {
      const res = await uniformMutate<{ status: string }>(`/api/uniform/policies/${id}/activate`, undefined, "POST", CONFIRMED_IN_DIALOG);
      void res;
      toast("Đã kích hoạt — định mức mới được dùng từ năm tài chính đã chọn", "success");
      setConfirm(null);
      loadedFor.current = null;
      await Promise.all([mutate(), mutateList()]);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Không kích hoạt được", "error");
    } finally {
      setBusy(null);
    }
  }

  async function removeDraft() {
    setBusy("delete");
    try {
      await uniformMutate(`/api/uniform/policies/${id}/delete`, undefined, "POST", CONFIRMED_IN_DIALOG);
      setDirty(false);
      await mutateList();
      router.push("/uniform/policies");
    } catch (err) {
      toast(err instanceof Error ? err.message : "Không xoá được", "error");
      setBusy(null);
    }
  }

  async function newFromThis() {
    setBusy("new");
    try {
      const created = await uniformMutate<{ id: string }>("/api/uniform/policies/drafts", { sourceId: policy!.id }, "POST", CONFIRMED_IN_DIALOG);
      await mutateList();
      router.push(`/uniform/policies/${created.id}`);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Không tạo được bản nháp", "error");
      setBusy(null);
    }
  }

  async function importExcel(file: File) {
    setBusy("excel");
    try {
      // Chỉ đọc file để điền vào lưới — chưa ghi gì cho tới khi bấm Lưu nháp.
      const res = await uniformUpload<{ groups: PolicyGroupDraft[]; errors: string[] }>("/api/uniform/policies/parse-excel", file, READ_ONLY_CALL);
      if (res.errors.length) {
        setNotice({ tone: "error", title: `File "${file.name}" có ${res.errors.length} lỗi — chưa điền vào lưới`, lines: res.errors });
      } else {
        setGroups(res.groups);
        setDirty(true);
        setNotice({ tone: "info", title: `Đã điền ${res.groups.length} nhóm từ "${file.name}"`, lines: ["Kiểm các ô nền vàng (khác bản đang áp dụng) rồi bấm Lưu nháp."] });
      }
    } catch (err) {
      setNotice({ tone: "error", title: "Không đọc được file Excel", lines: [err instanceof Error ? err.message : String(err)] });
    } finally {
      setBusy(null);
    }
  }

  async function attach(file: File) {
    const ok = await confirmTicket({ title: `Đính kèm "${file.name}"?`, body: "File được lưu vào phiên bản định mức này làm chứng từ.", confirmLabel: "Đính kèm" });
    if (!ok) return;
    setBusy("attach");
    try {
      await uniformUpload(`/api/uniform/policies/${id}/attachments`, file, ok);
      await mutate();
      toast(`Đã đính kèm "${file.name}"`, "success");
    } catch (err) {
      toast(err instanceof Error ? err.message : "Không đính kèm được", "error");
    } finally {
      setBusy(null);
    }
  }

  async function detach(attId: string) {
    const name = policy?.attachments?.find((a) => a.id === attId)?.fileName;
    const ok = await confirmTicket({ title: `Gỡ file đính kèm${name ? ` "${name}"` : ""}?`, body: "File bị xoá khỏi phiên bản định mức này.", confirmLabel: "Gỡ file", tone: "danger" });
    if (!ok) return;
    try {
      await uniformMutate(`/api/uniform/policies/${id}/attachments/${attId}/delete`, undefined, "POST", ok);
      await mutate();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Không gỡ được", "error");
    }
  }

  const pick = (ref: React.RefObject<HTMLInputElement | null>) => () => ref.current?.click();
  const onFile = (fn: (f: File) => void) => (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (f) fn(f);
  };
  const input = "rounded-lg border border-border bg-app px-2.5 py-1.5 text-sm text-main focus:outline-none focus:ring-2 focus:ring-turquoise/40 disabled:opacity-60";

  return (
    <>
      <TopBar title={editable ? "Soạn phiên bản định mức" : policy.name} subtitle={st.label}>
        <div className="flex flex-wrap gap-2">
          <Link href="/uniform/policies"><Button variant="ghost" size="sm"><ArrowLeft size={14} className="mr-1 inline" />Quay lại</Button></Link>
          {!isDraft && isHc && (
            <Button size="sm" onClick={() => setConfirm("new")}>
              <FilePlus2 size={14} className="mr-1 inline" />
              <span className="md:hidden">Tạo bản mới từ bản này</span>
              <span className="max-md:hidden">Tạo phiên bản mới từ bản này</span>
            </Button>
          )}
        </div>
      </TopBar>

      {/* Điện thoại (Thy 05/11/2026): lề p-3, khung p-4; lưới định mức thành thẻ theo nhóm (PolicyGrid). */}
      <div className="p-6 space-y-5 pb-24 max-md:space-y-4 max-md:p-3 max-md:pb-24">
        {/* Thông tin phiên bản */}
        <section className="rounded-xl border border-border bg-surface p-5 max-md:p-4">
          <div className="grid gap-4 md:grid-cols-4 max-md:gap-3">
            <label className="flex flex-col gap-1 md:col-span-2">
              <span className="text-xs font-medium text-muted">Tên phiên bản</span>
              <input value={name} onChange={(e) => change(setName)(e.target.value)} disabled={!editable} className={input} />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-xs font-medium text-muted">Áp dụng từ năm tài chính</span>
              {editable ? (
                <select value={fiscalYear ?? ""} onChange={(e) => change(setFiscalYear)(Number(e.target.value))} className={input}>
                  {fyOptions.map((y) => <option key={y} value={y}>FY{y}{y === currentFiscalYear ? " (năm nay)" : ""}</option>)}
                </select>
              ) : (
                <span className="py-1.5 text-sm text-main">{utcDate(policy.effectiveFrom)} → {policy.effectiveTo ? utcDate(policy.effectiveTo) : "nay"}</span>
              )}
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-xs font-medium text-muted">Căn cứ văn bản (số hiệu)</span>
              <input value={sourceDoc} onChange={(e) => change(setSourceDoc)(e.target.value)} disabled={!editable} placeholder="VD: HR-RE.1400 rev 02" className={input} />
            </label>
            <label className="flex flex-col gap-1 md:col-span-4">
              <span className="text-xs font-medium text-muted">Ghi chú</span>
              <input value={note} onChange={(e) => change(setNote)(e.target.value)} disabled={!editable} placeholder="Không bắt buộc" className={input} />
            </label>
          </div>
          {editable && fiscalYear === currentFiscalYear && (
            <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
              Áp dụng từ <strong>năm nay (FY{fiscalYear})</strong>: khi kích hoạt, định mức CẢ năm nay được tính lại theo bản mới — kể cả phần đã cấp trong những tháng đã qua.
            </p>
          )}
          {!isDraft && policy.confirmedAt && (
            <p className="mt-3 text-xs text-muted">Kích hoạt lúc {new Date(policy.confirmedAt).toLocaleString("vi-VN")}</p>
          )}
        </section>

        {/* Công cụ nhập số */}
        {editable && (
          <section className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-surface px-5 py-3 max-md:px-4 max-md:[&>*]:basis-[calc(50%-4px)] max-md:[&>*]:flex-1">
            <span className="mr-1 text-xs font-medium text-muted max-md:basis-full">Điền số nhanh:</span>
            <a href={`/api/uniform/policies/template.xlsx?policyId=${id}`} download="dinh-muc-dong-phuc.xlsx">
              <Button variant="ghost" size="sm" className="max-md:w-full max-md:justify-center max-md:whitespace-nowrap"><FileDown size={14} className="mr-1 inline" />Tải file Excel mẫu</Button>
            </a>
            <Button variant="ghost" size="sm" loading={busy === "excel"} onClick={pick(excelInput)} className="max-md:justify-center max-md:whitespace-nowrap">
              <FileSpreadsheet size={14} className="mr-1 inline" />Nhập từ Excel
            </Button>
            <input ref={excelInput} type="file" accept=".xlsx" hidden onChange={onFile(importExcel)} />
          </section>
        )}

        {notice && (
          <div className={cn("rounded-xl border px-5 py-3 text-sm max-md:px-4", notice.tone === "error" ? "border-red-200 bg-red-50 text-red-800" : notice.tone === "warn" ? "border-amber-200 bg-amber-50 text-amber-900" : "border-sky-200 bg-sky-50 text-sky-900")}>
            <div className="flex items-start justify-between gap-3">
              <p className="font-semibold">{notice.title}</p>
              <button type="button" onClick={() => setNotice(null)} className="text-xs opacity-70 hover:opacity-100">Đóng</button>
            </div>
            {notice.lines.length > 0 && <ul className="mt-1 list-disc space-y-0.5 pl-5 text-xs">{notice.lines.map((l, i) => <li key={i}>{l}</li>)}</ul>}
          </div>
        )}

        {/* Lưới định mức */}
        <section className="rounded-xl border border-border bg-surface p-5 max-md:p-3">
          <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2 max-md:px-1">
            <h2 className="text-sm font-semibold text-main">Bảng định mức cả năm</h2>
            {baselinePolicy && (
              <span className="text-xs text-muted">
                So với <strong>{baselinePolicy.name}</strong>: {diff.changedCells} ô đổi · {diff.added} nhóm mới · {diff.removed} nhóm bỏ
              </span>
            )}
          </div>
          <PolicyGrid groups={groups} items={activeItems} baseline={baseline} editable={!!editable} onChange={change(setGroups)} />
        </section>

        {/* Văn bản căn cứ */}
        <section className="rounded-xl border border-border bg-surface p-5 max-md:p-4">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="flex items-center gap-1.5 text-sm font-semibold text-main"><Paperclip size={14} />Văn bản căn cứ</h2>
            {isHc && (
              <>
                <Button variant="ghost" size="sm" loading={busy === "attach"} onClick={pick(attachInput)}><Upload size={14} className="mr-1 inline" />Đính kèm</Button>
                <input ref={attachInput} type="file" accept=".pdf,.docx,.doc,.xlsx,.xls,.txt,.png,.jpg,.jpeg" hidden onChange={onFile(attach)} />
              </>
            )}
          </div>
          {(policy.attachments ?? []).length === 0 ? (
            <p className="text-xs text-muted">Chưa đính văn bản nào. Nên đính văn bản gốc (PDF / Word) để sau này tra được căn cứ của định mức.</p>
          ) : (
            <ul className="divide-y divide-border">
              {policy.attachments!.map((a) => (
                <li key={a.id} className="flex items-center justify-between gap-3 py-2 text-sm max-md:flex-wrap max-md:gap-y-0.5">
                  <a href={`/api/uniform/policies/${id}/attachments/${a.id}`} download={a.fileName} className="min-w-0 truncate font-medium text-turquoise-dark hover:underline">{a.fileName}</a>
                  <span className="flex shrink-0 items-center gap-3 text-xs text-muted">
                    {sizeText(a.size)} · {new Date(a.createdAt).toLocaleDateString("vi-VN")}
                    {editable && <button type="button" onClick={() => detach(a.id)} className="text-muted hover:text-red-600">Gỡ</button>}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {/* Thanh hành động của bản nháp */}
      {editable && (
        <div className="sticky bottom-0 z-30 border-t border-border bg-surface/95 px-6 py-3 backdrop-blur max-md:px-3 max-md:py-2">
          {/* Điện thoại: trạng thái lưu một dòng, ba nút chia đều một hàng. */}
          <div className="flex flex-wrap items-center justify-between gap-3 max-md:gap-1.5">
            <span className="text-xs text-muted">{dirty ? "Có thay đổi chưa lưu" : "Đã lưu"}</span>
            <div className="flex flex-wrap gap-2 max-md:w-full max-md:flex-nowrap max-md:gap-1.5 max-md:[&>*]:flex-1 max-md:[&>*]:justify-center max-md:[&>*]:whitespace-nowrap max-md:[&>*]:px-2">
              <Button variant="ghost" size="sm" onClick={() => setConfirm("delete")}><Trash2 size={14} className="mr-1 inline" /><span className="md:hidden">Xoá nháp</span><span className="max-md:hidden">Xoá bản nháp</span></Button>
              <Button variant="ghost" size="sm" loading={busy === "save"} disabled={!dirty} onClick={() => save()}><Save size={14} className="mr-1 inline" />Lưu nháp</Button>
              <Button size="sm" onClick={() => setConfirm("activate")}><Rocket size={14} className="mr-1 inline" />Kích hoạt</Button>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={confirm === "activate"}
        title="Kích hoạt phiên bản định mức"
        confirmLabel="Kích hoạt"
        busy={busy === "activate" || busy === "save"}
        onConfirm={activate}
        onClose={() => setConfirm(null)}
      >
        <dl className="grid grid-cols-[9rem_1fr] gap-x-3 gap-y-1.5 text-sm">
          <dt className="text-muted">Phiên bản</dt><dd className="font-semibold">{name}</dd>
          <dt className="text-muted">Áp dụng từ</dt><dd>FY{fiscalYear}</dd>
          <dt className="text-muted">Số nhóm</dt><dd>{groups.length}</dd>
          {baselinePolicy && (<><dt className="text-muted">So với bản cũ</dt><dd>{diff.changedCells} ô đổi · {diff.added} nhóm mới · {diff.removed} nhóm bỏ</dd></>)}
          {baselinePolicy && (<><dt className="text-muted">Bản cũ</dt><dd>“{baselinePolicy.name}” tự hết hiệu lực trước FY{fiscalYear}</dd></>)}
        </dl>
        <p className="mt-3 text-xs text-muted">Các năm trước vẫn tính theo bản cũ. Sau khi kích hoạt không sửa được bản này — muốn đổi thì tạo phiên bản mới.</p>
        {fiscalYear === currentFiscalYear && (
          <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">Áp dụng từ năm nay: định mức cả FY{fiscalYear} được tính lại theo bản mới.</p>
        )}
        {dirty && <p className="mt-2 text-xs text-muted">Thay đổi chưa lưu sẽ được lưu trước khi kích hoạt.</p>}
      </ConfirmDialog>

      <ConfirmDialog open={confirm === "delete"} title="Xoá bản nháp" confirmLabel="Xoá bản nháp" tone="danger" busy={busy === "delete"} onConfirm={removeDraft} onClose={() => setConfirm(null)}>
        Bản nháp và các văn bản đã đính kèm sẽ bị xoá. Chính sách đang áp dụng không bị ảnh hưởng.
      </ConfirmDialog>

      <ConfirmDialog open={confirm === "new"} title="Tạo phiên bản mới" confirmLabel="Tạo bản nháp" busy={busy === "new"} onConfirm={newFromThis} onClose={() => setConfirm(null)}>
        Sao chép <strong>{policy.name}</strong> thành bản nháp để sửa. Bản này giữ nguyên.
      </ConfirmDialog>
    </>
  );
}
