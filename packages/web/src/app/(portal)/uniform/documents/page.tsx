"use client";
/**
 * CHÍNH SÁCH & QUY ĐỊNH — Thiết lập › Chính sách & quy định (Thy 29/10/2026).
 *
 * HC tự tải lên / thay bản mới / gỡ các văn bản thư ký và tuyển dụng cần mở khi làm việc: chính sách
 * cấp phát (định mức), bảng thông số size… Thư ký xem ở trang riêng /uniform/regulations (HC 31/10/2026 —
 * trước là thẻ ở đầu trang Hướng dẫn). Có bản mới (Rev.02…) thì bấm "Thay file" — đường dẫn giữ nguyên.
 */
import { useEffect, useRef, useState } from "react";
import useSWR from "swr";
import { fetcher } from "@/lib/fetcher";
import Link from "next/link";
import { Download, Eye, FileText, Phone, Plus, RefreshCw, Trash2, Upload } from "lucide-react";
import { TopBar } from "@/components/layout/TopBar";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { Spinner } from "@/components/ui/Spinner";
import { useToast } from "@/components/ui/Toast";
import { confirmTicket } from "@/components/ui/confirm";
import { fileSizeText } from "@/components/uniform/RegulationDocs";
import { DocumentViewer, viewerKind } from "@/components/uniform/DocumentViewer";
import { SettingsTabs, useUniformSettingsAccess } from "@/components/uniform/SettingsTabs";
import { UniformAccessGuard } from "@/components/uniform/UniformAccessGuard";
import { uniformMutate, uniformUpload, useUniformDocuments, type UniformDocument } from "@/hooks/useUniform";

const ACCEPT = ".pdf,.png,.jpg,.jpeg,.docx,.xlsx";
const MAX_BYTES = 50 * 1024 * 1024;
const inputCls =
  "w-full rounded-lg border border-border bg-app px-3 py-1.5 text-sm text-main placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-turquoise/40";

const viDate = (d: string) => new Date(d).toLocaleDateString("vi-VN");

export default function UniformDocumentsPage() {
  return (
    // Ai thấy Thiết lập đều xem được (mục ở menu trái chỉ hiện với người không thấy Thiết lập — 02/11/2026);
    // tải lên / thay / gỡ chỉ HC (API cũng gác requireHc).
    <UniformAccessGuard need="MANAGE" title="Chính sách & quy định">
      <DocumentsContent />
    </UniformAccessGuard>
  );
}

function DocumentsContent() {
  const { documents, isLoading, mutate } = useUniformDocuments();
  const { hc } = useUniformSettingsAccess();
  const [adding, setAdding] = useState(false);
  const [viewing, setViewing] = useState<UniformDocument | null>(null);
  return (
    <>
      <TopBar title="Thiết lập đồng phục">
        {hc && !adding && (
          <Button size="sm" onClick={() => setAdding(true)}>
            <Plus size={14} className="mr-1 inline" />
            Tải lên file
          </Button>
        )}
      </TopBar>
      <SettingsTabs />
      {/* Điện thoại (Thy 05/11/2026): lề p-3; mỗi file — tên + mô tả cả bề ngang, các nút xuống một hàng riêng. */}
      <div className="mx-auto max-w-4xl space-y-4 p-6 max-md:p-3">
        <p className="text-sm text-muted">
          Các file ở đây hiện ở trang{" "}
          <Link href="/uniform/regulations" className="font-medium text-turquoise-dark hover:underline">Chính sách &amp; quy định</Link>{" "}
          cho mọi thư ký và tuyển dụng.
          Có bản mới thì bấm <strong className="text-main">Thay file</strong>, không cần gỡ rồi tải lại.
        </p>
        {adding && <UploadForm onDone={() => { setAdding(false); void mutate(); }} onCancel={() => setAdding(false)} />}
        {isLoading ? (
          <div className="flex justify-center py-16"><Spinner /></div>
        ) : documents.length === 0 && !adding ? (
          <EmptyState title="Chưa có chính sách / quy định nào" description="Bấm “Tải lên file” để thêm chính sách cấp phát, bảng thông số size…" />
        ) : (
          <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-surface">
            {documents.map((d) => <DocumentRow key={d.id} doc={d} canEdit={hc} onView={() => setViewing(d)} onChanged={() => void mutate()} />)}
          </ul>
        )}
        {viewing && <DocumentViewer doc={viewing} onClose={() => setViewing(null)} />}
        <SupportCard canEdit={hc} />
      </div>
    </>
  );
}

/** Kiểm tra file trước khi hỏi xác nhận — báo lỗi ngay thay vì chờ tải 30MB lên rồi mới bị chặn. */
function fileProblem(file: File): string | null {
  const ext = file.name.slice(file.name.lastIndexOf(".")).toLowerCase();
  if (!ACCEPT.split(",").includes(ext)) return "Chỉ nhận PDF, ảnh, Word hoặc Excel";
  if (file.size > MAX_BYTES) return `File ${fileSizeText(file.size)} — tối đa 50 MB`;
  return null;
}

function UploadForm({ onDone, onCancel }: { onDone: () => void; onCancel: () => void }) {
  const { toast } = useToast();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit() {
    if (!file) return;
    const problem = fileProblem(file);
    if (problem) { toast(problem, "error"); return; }
    const name = title.trim() || file.name.replace(/\.[^.]+$/, "");
    const ok = await confirmTicket({
      title: "Tải lên file này?",
      body: `“${name}” · ${file.name} (${fileSizeText(file.size)}). Mọi thư ký và tuyển dụng sẽ thấy ở trang Chính sách & quy định.`,
      confirmLabel: "Tải lên",
    });
    if (!ok) return;
    setBusy(true);
    try {
      await uniformUpload("/api/uniform/documents/upload", file, ok, { title: name, description: description.trim() });
      toast(`Đã tải lên “${name}”`, "success");
      onDone();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Tải lên thất bại", "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3 rounded-xl border border-border bg-surface p-5 max-md:p-4">
      <p className="text-sm font-semibold text-main">Tải lên file mới</p>
      <label className="block">
        <span className="mb-1 block text-xs font-medium text-muted">Tên hiển thị</span>
        <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} placeholder="vd Chính sách cấp phát đồng phục (Rev.01)" className={inputCls} />
      </label>
      <label className="block">
        <span className="mb-1 block text-xs font-medium text-muted">Mô tả ngắn (tuỳ chọn)</span>
        <input value={description} onChange={(e) => setDescription(e.target.value)} maxLength={500} placeholder="vd Định mức áo theo Văn phòng / Công trường, thử việc / chính thức" className={inputCls} />
      </label>
      <label className="block">
        <span className="mb-1 block text-xs font-medium text-muted">File (PDF, ảnh, Word, Excel · tối đa 50 MB)</span>
        <input type="file" accept={ACCEPT} onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="block w-full text-sm text-main file:mr-3 file:rounded-lg file:border-0 file:bg-app file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-main" />
      </label>
      <div className="flex justify-end gap-2 max-md:[&>*]:flex-1 max-md:[&>*]:justify-center">
        <Button variant="ghost" size="sm" disabled={busy} onClick={onCancel}>Huỷ</Button>
        <Button size="sm" loading={busy} disabled={!file} onClick={submit}>
          <Upload size={14} className="mr-1 inline" />
          Tải lên
        </Button>
      </div>
    </div>
  );
}

function DocumentRow({ doc, canEdit, onView, onChanged }: { doc: UniformDocument; canEdit: boolean; onView: () => void; onChanged: () => void }) {
  const { toast } = useToast();
  const picker = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  async function replace(file: File) {
    const problem = fileProblem(file);
    if (problem) { toast(problem, "error"); return; }
    const ok = await confirmTicket({
      title: `Thay file của “${doc.title}”?`,
      body: `${doc.fileName} (${fileSizeText(doc.size)}) → ${file.name} (${fileSizeText(file.size)}). Bản cũ bị xoá; mọi người mở lại sẽ thấy bản mới.`,
      confirmLabel: "Thay file",
    });
    if (!ok) return;
    setBusy(true);
    try {
      await uniformUpload(`/api/uniform/documents/${doc.id}/replace`, file, ok);
      toast(`Đã thay file “${doc.title}”`, "success");
      onChanged();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Thay file thất bại", "error");
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    const ok = await confirmTicket({
      title: `Gỡ “${doc.title}”?`,
      body: `${doc.fileName} sẽ bị xoá, thư ký và tuyển dụng không xem được nữa.`,
      confirmLabel: "Gỡ file",
      tone: "danger",
    });
    if (!ok) return;
    setBusy(true);
    try {
      await uniformMutate(`/api/uniform/documents/${doc.id}/remove`, undefined, "POST", ok);
      toast(`Đã gỡ “${doc.title}”`, "success");
      onChanged();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Gỡ file thất bại", "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3.5 max-md:gap-x-2 max-md:px-4 max-md:py-3">
      <FileText size={18} className="shrink-0 text-turquoise-dark max-md:self-start max-md:mt-0.5" />
      <div className="min-w-0 flex-1 max-md:basis-[calc(100%-26px)]">
        <p className="font-medium text-main">{doc.title}</p>
        {doc.description && <p className="text-sm text-muted">{doc.description}</p>}
        <p className="mt-0.5 text-xs text-muted">{doc.fileName} · {fileSizeText(doc.size)} · cập nhật {viDate(doc.updatedAt)}</p>
      </div>
      {/* Xem ngay trên trang (hộp thoại pdf.js — 02/11/2026); Word / Excel trình duyệt không xem được ⇒ Tải về. */}
      {viewerKind(doc) ? (
        <Button variant="ghost" size="sm" onClick={onView} className="max-md:ml-[26px] max-md:flex-1 max-md:justify-center">
          <Eye size={14} className="mr-1 inline" />
          Xem
        </Button>
      ) : (
        <a
          href={`/api/uniform/documents/${doc.id}/file?download=1`}
          className="inline-flex items-center gap-1 text-sm font-medium text-turquoise-dark hover:underline max-md:ml-[26px]"
        >
          <Download size={13} /> Tải về
        </a>
      )}
      {canEdit && (
      <>
      <input
        ref={picker}
        type="file"
        accept={ACCEPT}
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) void replace(f);
        }}
      />
      <Button variant="ghost" size="sm" loading={busy} onClick={() => picker.current?.click()} className="max-md:flex-1 max-md:justify-center max-md:whitespace-nowrap">
        <RefreshCw size={13} className="mr-1 inline" />
        Thay file
      </Button>
      <Button variant="ghost" size="sm" disabled={busy} onClick={remove} aria-label={`Gỡ ${doc.title}`}>
        <Trash2 size={14} className="text-red-600" />
      </Button>
      </>
      )}
    </li>
  );
}

type Contact = { name: string; phone: string };
/** Người liên hệ thêm (18/11/2026) — HC tự ghi phụ trách việc gì. */
type Extra = Contact & { role: string };
type Support = { it: Contact; admin: Contact; extra: Extra[] };
const EMPTY_SUPPORT: Support = { it: { name: "", phone: "" }, admin: { name: "", phone: "" }, extra: [] };
const MAX_EXTRA = 6;

/**
 * Liên hệ hỗ trợ in cuối mail đồng phục (Thy 16/11/2026 — Tuyển dụng đề nghị): IT phụ trách app + Admin phụ trách
 * phát đồng phục. Để trống cả hai ⇒ mail không có khung liên hệ.
 */
function SupportCard({ canEdit }: { canEdit: boolean }) {
  const { toast } = useToast();
  const { data, mutate } = useSWR<{ data: Support }>("/api/uniform/documents/support", fetcher, { revalidateOnFocus: false });
  const saved = data?.data ?? EMPTY_SUPPORT;
  const [form, setForm] = useState<Support>(EMPTY_SUPPORT);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (data?.data) setForm({ ...data.data, extra: data.data.extra ?? [] }); }, [data]);
  const dirty = JSON.stringify(form) !== JSON.stringify({ ...saved, extra: saved.extra ?? [] });
  const setExtra = (i: number, field: keyof Extra) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm((f) => ({ ...f, extra: f.extra.map((x, j) => (j === i ? { ...x, [field]: e.target.value } : x)) }));
  const set = (who: "it" | "admin", field: keyof Contact) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm((f) => ({ ...f, [who]: { ...f[who], [field]: e.target.value } }));
  const show = (c: Contact) => [c.name.trim(), c.phone.trim()].filter(Boolean).join(" · ") || "(để trống)";

  async function save() {
    const ok = await confirmTicket({
      title: "Lưu thông tin liên hệ hỗ trợ?",
      body: `IT (ứng dụng): ${show(form.it)}. Admin (cấp phát): ${show(form.admin)}.${form.extra.filter((x) => x.name.trim() || x.phone.trim()).map((x) => ` ${x.role.trim() || "Liên hệ"}: ${show(x)}.`).join("")} Hiện ở cuối các mail nhắc cấp đồng phục gửi thư ký, tuyển dụng và P.HC.`,
      confirmLabel: "Lưu",
    });
    if (!ok) return;
    setBusy(true);
    try {
      await uniformMutate("/api/uniform/documents/support", form, "POST", ok);
      toast("Đã lưu thông tin liên hệ", "success");
      void mutate();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Lưu thất bại", "error");
    } finally {
      setBusy(false);
    }
  }

  const row = (who: "it" | "admin", label: string, hint: string) => (
    <div className="grid gap-2 md:grid-cols-[200px_minmax(0,1fr)_180px] md:items-center">
      <div><p className="text-sm font-medium text-main">{label}</p><p className="text-xs text-muted">{hint}</p></div>
      {canEdit ? (
        <>
          <input value={form[who].name} onChange={set(who, "name")} maxLength={80} placeholder="Họ tên người phụ trách" aria-label={`${label} — họ tên`} className={inputCls} />
          <input value={form[who].phone} onChange={set(who, "phone")} maxLength={40} inputMode="tel" placeholder="Số điện thoại" aria-label={`${label} — SĐT`} className={inputCls} />
        </>
      ) : (
        <p className="text-sm text-main md:col-span-2">{show(saved[who])}</p>
      )}
    </div>
  );

  return (
    <section className="space-y-3 rounded-xl border border-border bg-surface p-5 max-md:p-4">
      <div className="flex items-center gap-2">
        <Phone size={16} className="text-turquoise-dark" />
        <p className="text-sm font-semibold text-main">Liên hệ hỗ trợ trong mail</p>
      </div>
      <p className="text-xs text-muted">In ở cuối các mail nhắc cấp đồng phục để người nhận gọi khi cần. Để trống hết thì mail không hiện mục này.</p>
      {row("it", "IT", "Hỗ trợ sử dụng ứng dụng")}
      {row("admin", "Admin", "Phụ trách cấp phát đồng phục")}
      {form.extra.map((x, i) =>
        canEdit ? (
          <div key={i} className="grid gap-2 md:grid-cols-[200px_minmax(0,1fr)_180px_auto] md:items-center">
            <input value={x.role} onChange={setExtra(i, "role")} maxLength={60} placeholder="Phụ trách việc gì" aria-label={`Người liên hệ ${i + 3} — phụ trách`} className={inputCls} />
            <input value={x.name} onChange={setExtra(i, "name")} maxLength={80} placeholder="Họ tên" aria-label={`Người liên hệ ${i + 3} — họ tên`} className={inputCls} />
            <input value={x.phone} onChange={setExtra(i, "phone")} maxLength={40} inputMode="tel" placeholder="Số điện thoại" aria-label={`Người liên hệ ${i + 3} — SĐT`} className={inputCls} />
            <Button variant="ghost" size="sm" onClick={() => setForm((f) => ({ ...f, extra: f.extra.filter((_, j) => j !== i) }))} aria-label={`Bỏ người liên hệ ${x.name || i + 3}`}>
              <Trash2 size={14} className="text-red-600" />
            </Button>
          </div>
        ) : (
          (x.name || x.phone) && (
            <div key={i} className="grid gap-2 md:grid-cols-[200px_minmax(0,1fr)] md:items-center">
              <p className="text-sm font-medium text-main">{x.role || "Liên hệ"}</p>
              <p className="text-sm text-main">{show(x)}</p>
            </div>
          )
        ),
      )}
      {canEdit && form.extra.length < MAX_EXTRA && (
        <button
          type="button"
          onClick={() => setForm((f) => ({ ...f, extra: [...f.extra, { role: "", name: "", phone: "" }] }))}
          className="text-sm font-medium text-turquoise-dark hover:underline"
        >
          + Thêm người liên hệ
        </button>
      )}
      {canEdit && (
        <div className="flex justify-end gap-2 max-md:[&>*]:flex-1 max-md:[&>*]:justify-center">
          {dirty && <Button variant="ghost" size="sm" disabled={busy} onClick={() => setForm(saved)}>Huỷ thay đổi</Button>}
          <Button size="sm" loading={busy} disabled={!dirty} onClick={save}>Lưu</Button>
        </div>
      )}
    </section>
  );
}
