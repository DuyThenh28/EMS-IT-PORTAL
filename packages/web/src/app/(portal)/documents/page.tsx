"use client";
import { useState, useRef, useEffect, type FormEvent } from "react";
import useSWR from "swr";
import { useSession } from "next-auth/react";
import { TopBar } from "@/components/layout/TopBar";
import { Spinner } from "@/components/ui/Spinner";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { EmptyState } from "@/components/ui/EmptyState";
import { useToast } from "@/components/ui/Toast";
import { cn, formatDateOnly } from "@/lib/utils";
import { Plus, ChevronLeft, ChevronRight } from "lucide-react";

interface TemplateField {
  key: string;
  label: string;
  type: "text" | "textarea" | "date" | "select" | "user";
  required?: boolean;
  options?: string[];
}

interface UserOption { id: string; name: string; email: string; }

function UserPicker({ fieldId, value, onChange }: {
  fieldId: string;
  value: string; // stored as "name <email>" for display in confirm step
  onChange: (val: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<UserOption[]>([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  // selected label shown in the input
  const displayValue = value ? value.split("||")[1] ?? value : "";

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  useEffect(() => {
    if (query.length < 2) { setResults([]); return; }
    setLoading(true);
    const timer = setTimeout(async () => {
      try {
        const r = await fetch(`/api/users/search?q=${encodeURIComponent(query)}`, { credentials: "include" });
        const data = await r.json();
        setResults(Array.isArray(data) ? data : []);
        setOpen(true);
      } finally {
        setLoading(false);
      }
    }, 250);
    return () => clearTimeout(timer);
  }, [query]);

  function select(u: UserOption) {
    onChange(`${u.id}||${u.name} (${u.email})`);
    setQuery("");
    setResults([]);
    setOpen(false);
  }

  function clear() { onChange(""); setQuery(""); }

  return (
    <div ref={ref} className="relative">
      {value ? (
        <div className="flex items-center gap-2 px-3 py-2 text-sm border border-border rounded-lg bg-surface">
          <span className="flex-1 text-main text-[13px]">{displayValue}</span>
          <button type="button" onClick={clear} className="text-muted hover:text-main text-xs">✕</button>
        </div>
      ) : (
        <input
          id={fieldId}
          type="text"
          autoComplete="off"
          placeholder="Tìm tên hoặc email..."
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onFocus={() => results.length > 0 && setOpen(true)}
          className="w-full px-3 py-2 text-sm border border-border rounded-lg bg-surface text-main placeholder:text-muted outline-none focus:border-[#10CFC9] focus:ring-2 focus:ring-[#10CFC9]/15"
        />
      )}
      {loading && <div className="absolute right-3 top-2.5"><Spinner className="w-4 h-4" /></div>}
      {open && results.length > 0 && (
        <ul className="absolute z-50 mt-1 w-full bg-surface border border-border rounded-lg shadow-lg max-h-48 overflow-y-auto">
          {results.map((u) => (
            <li key={u.id}>
              <button
                type="button"
                onClick={() => select(u)}
                className="w-full text-left px-3 py-2 hover:bg-muted/10 transition-colors"
              >
                <span className="text-[13px] font-medium text-main block">{u.name}</span>
                <span className="text-[11px] text-muted">{u.email}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

interface DocumentTemplate {
  id: string;
  name: string;
  type: string;
  fields: TemplateField[];
}

interface DocumentRequest {
  id: string;
  template?: { id: string; name: string; type: string } | null;
  type: string;
  status: "PENDING" | "APPROVED" | "REJECTED" | "ISSUED" | "EXPIRED";
  requester: { id: string; name: string } | null;
  createdAt: string;
  expiryDate: string | null;
}

const fetcher = async (url: string) => {
  const r = await fetch(url, { credentials: "include" });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error ?? `HTTP ${r.status}`);
  return data;
};

const STATUS_BADGE: Record<string, string> = {
  PENDING:  "bg-amber-100 text-amber-700",
  APPROVED: "bg-emerald-100 text-emerald-700",
  REJECTED: "bg-red-100 text-red-700",
  ISSUED:   "bg-cyan-100 text-[#0EA5A0]",
  EXPIRED:  "bg-muted/10 text-muted",
};

const STATUS_LABELS: Record<string, string> = {
  PENDING:  "Chờ duyệt",
  APPROVED: "Đã duyệt",
  REJECTED: "Từ chối",
  ISSUED:   "Đã phát hành",
  EXPIRED:  "Hết hạn",
};

const STATUS_FILTERS = [
  { label: "Tất cả", value: "" },
  { label: "Chờ duyệt", value: "PENDING" },
  { label: "Đã duyệt", value: "APPROVED" },
  { label: "Từ chối", value: "REJECTED" },
  { label: "Đã phát hành", value: "ISSUED" },
  { label: "Hết hạn", value: "EXPIRED" },
];

const inputClass = "w-full px-3 py-2 text-sm border border-border rounded-lg bg-surface text-main placeholder:text-muted outline-none focus:border-[#10CFC9] focus:ring-2 focus:ring-[#10CFC9]/15";
const textareaClass = inputClass + " resize-none";

type WizardStep = 1 | 2 | 3;

export default function DocumentsPage() {
  const { data: session } = useSession();
  const role = (session?.user as any)?.role ?? "";
  const canCreate = Boolean(session?.user);
  const canApprove = ["ADMIN", "AGENT", "IT"].includes(role);

  const [activeTab, setActiveTab] = useState<"mine" | "all">("mine");
  const [statusFilter, setStatusFilter] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [wizardStep, setWizardStep] = useState<WizardStep>(1);
  const [selectedTemplate, setSelectedTemplate] = useState<DocumentTemplate | null>(null);
  const [fieldValues, setFieldValues] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [approving, setApproving] = useState<string | null>(null);
  const [issueTarget, setIssueTarget] = useState<DocumentRequest | null>(null);
  const [issueUrl, setIssueUrl] = useState("");
  const [issueError, setIssueError] = useState("");
  const { toast } = useToast();

  const params = new URLSearchParams();
  if (statusFilter) params.set("status", statusFilter);
  if (activeTab === "mine") params.set("mine", "true");
  const url = `/api/documents${params.toString() ? `?${params}` : ""}`;

  const { data, isLoading, mutate } = useSWR<{ data: DocumentRequest[]; total: number }>(url, fetcher);
  const {
    data: templatesData,
    error: templatesError,
    isLoading: templatesLoading,
    mutate: reloadTemplates,
  } = useSWR<DocumentTemplate[] | { data: DocumentTemplate[] }>(
    createOpen ? "/api/documents/templates" : null,
    fetcher
  );
  const documents = data?.data ?? [];
  const templates = Array.isArray(templatesData) ? templatesData : templatesData?.data ?? [];

  function openCreate() {
    setWizardStep(1);
    setSelectedTemplate(null);
    setFieldValues({});
    setCreateOpen(true);
  }

  function handleSelectTemplate(tpl: DocumentTemplate) {
    setSelectedTemplate(tpl);
    setFieldValues({});
    setWizardStep(2);
  }

  async function handleSubmit() {
    if (!selectedTemplate) return;
    setSubmitting(true);
    try {
      // For user fields, strip the display label — only send the userId
      const cleanFields: Record<string, string> = {};
      for (const f of selectedTemplate.fields) {
        const raw = fieldValues[f.key] ?? "";
        cleanFields[f.key] = f.type === "user" ? (raw.split("||")[0] ?? raw) : raw;
      }
      const res = await fetch("/api/documents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          templateId: selectedTemplate.id,
          fields: cleanFields,
        }),
      });
      if (!res.ok) throw new Error((await res.json()).error ?? "Lỗi khi tạo");
      toast("Đã gửi yêu cầu tài liệu.", "success");
      setCreateOpen(false);
      await mutate();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Lỗi", "error");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleApprove(id: string, decision: "APPROVED" | "REJECTED" | "ISSUED", generatedUrl?: string) {
    setApproving(id);
    try {
      if (decision === "ISSUED" && !generatedUrl) return false;
      const res = await fetch(`/api/documents/${id}/approve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ decision, ...(generatedUrl && { generatedUrl }) }),
      });
      if (!res.ok) throw new Error((await res.json()).error ?? "Lỗi");
      toast("Đã cập nhật trạng thái.", "success");
      await mutate();
      return true;
    } catch (err) {
      toast(err instanceof Error ? err.message : "Lỗi", "error");
      return false;
    } finally {
      setApproving(null);
    }
  }

  async function submitIssue(e: FormEvent) {
    e.preventDefault();
    if (!issueTarget) return;
    const url = issueUrl.trim();
    if (!url) {
      setIssueError("Vui lòng nhập URL tài liệu đã phát hành.");
      return;
    }
    try {
      new URL(url);
    } catch {
      setIssueError("URL không hợp lệ.");
      return;
    }
    setIssueError("");
    const ok = await handleApprove(issueTarget.id, "ISSUED", url);
    if (ok) {
      setIssueTarget(null);
      setIssueUrl("");
    }
  }

  // Validate required fields before advancing to step 3
  function canAdvanceToStep3(): boolean {
    if (!selectedTemplate) return false;
    return selectedTemplate.fields
      .filter((f) => f.required)
      .every((f) => {
        const val = fieldValues[f.key] ?? "";
        // user fields are valid only when a selection was made (contains "||")
        if (f.type === "user") return val.includes("||");
        return val.trim() !== "";
      });
  }

  return (
    <div className="flex flex-col h-full">
      <TopBar title="Quản lý Tài liệu">
        {canCreate && (
          <Button variant="primary" size="sm" onClick={openCreate} aria-describedby="document-create-permission">
            <Plus size={13} className="mr-1" /> Tạo yêu cầu tài liệu
          </Button>
        )}
        <span id="document-create-permission" className="sr-only">
          {canCreate ? "Người dùng đã đăng nhập có thể tạo yêu cầu tài liệu." : "Bạn cần đăng nhập để tạo yêu cầu tài liệu."}
        </span>
      </TopBar>

      <div className="flex-1 overflow-auto p-5">
        {/* Tabs */}
        <fieldset className="flex border-b border-border mb-4">
          <legend className="sr-only">Phạm vi yêu cầu tài liệu</legend>
          {[
            { key: "mine" as const, label: "Yêu cầu của tôi" },
            ...(canApprove ? [{ key: "all" as const, label: "Tất cả" }] : []),
          ].map((tab) => (
            <label
              key={tab.key}
              className={cn(
                "relative cursor-pointer px-4 py-2.5 text-[13px] font-medium border-b-2 transition-colors focus-within:outline-none focus-within:ring-4 focus-within:ring-[#10CFC9]/30 focus-within:ring-offset-2 focus-within:ring-offset-surface",
                activeTab === tab.key
                  ? "border-[#10CFC9] text-[#10CFC9]"
                  : "border-transparent text-muted hover:text-main"
              )}
            >
              <input
                type="radio"
                name="documentScope"
                value={tab.key}
                checked={activeTab === tab.key}
                onChange={() => setActiveTab(tab.key)}
                className="absolute h-4 w-4 opacity-0"
              />
              {tab.label}
            </label>
          ))}
        </fieldset>

        {/* Status filter */}
        <fieldset className="flex gap-1.5 flex-wrap mb-4">
          <legend className="sr-only">Lọc yêu cầu tài liệu theo trạng thái</legend>
          {STATUS_FILTERS.map((f) => (
            <label
              key={f.value}
              className={cn(
                "relative cursor-pointer px-3 py-1 rounded-full text-xs font-semibold transition-colors focus-within:outline-none focus-within:ring-4 focus-within:ring-[#10CFC9]/30 focus-within:ring-offset-2 focus-within:ring-offset-surface",
                statusFilter === f.value
                  ? "bg-[#16315E] text-white"
                  : "bg-muted/10 text-muted hover:bg-muted/15"
              )}
            >
              <input
                type="radio"
                name="documentStatusFilter"
                value={f.value}
                checked={statusFilter === f.value}
                onChange={() => setStatusFilter(f.value)}
                className="absolute h-4 w-4 opacity-0"
              />
              {f.label}
            </label>
          ))}
        </fieldset>

        {/* Table */}
        <div
          className="bg-surface rounded-xl border border-border overflow-hidden shadow-sm"
        >
          {isLoading ? (
            <div className="flex justify-center py-16"><Spinner /></div>
          ) : documents.length === 0 ? (
            <EmptyState title="Không có yêu cầu tài liệu nào" description="Tạo yêu cầu đầu tiên bằng nút bên trên." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <caption className="sr-only">Danh sách yêu cầu tài liệu</caption>
                <thead>
                  <tr className="border-b border-border bg-app">
                    <th scope="col" className="px-4 py-3 text-[11px] font-semibold text-muted uppercase tracking-wider w-28">Loại</th>
                    <th scope="col" className="px-4 py-3 text-[11px] font-semibold text-muted uppercase tracking-wider">Mẫu tài liệu</th>
                    <th scope="col" className="px-4 py-3 text-[11px] font-semibold text-muted uppercase tracking-wider w-32">Trạng thái</th>
                    <th scope="col" className="px-4 py-3 text-[11px] font-semibold text-muted uppercase tracking-wider w-32">Người yêu cầu</th>
                    <th scope="col" className="px-4 py-3 text-[11px] font-semibold text-muted uppercase tracking-wider w-24">Ngày tạo</th>
                    <th scope="col" className="px-4 py-3 text-[11px] font-semibold text-muted uppercase tracking-wider w-24">Hết hạn</th>
                    {canApprove && <th scope="col" className="px-4 py-3 w-40">Thao tác</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {documents.map((doc) => (
                    <tr key={doc.id} className="hover:bg-muted/10 transition-colors">
                      <td className="px-4 py-3">
                        <span className="text-[12px] text-muted">{doc.type}</span>
                      </td>
                      <td className="px-4 py-3">
                        <span className="text-[13.5px] font-medium text-main">{doc.template?.name ?? doc.type}</span>
                      </td>
                      <td className="px-4 py-3">
                        <span className={cn("text-[11px] font-semibold px-2 py-0.5 rounded", STATUS_BADGE[doc.status])}>
                          {STATUS_LABELS[doc.status] ?? doc.status}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-[13px] text-muted">{doc.requester?.name ?? "—"}</td>
                      <td className="px-4 py-3 text-[13px] text-muted tabular-nums">{formatDateOnly(doc.createdAt)}</td>
                      <td className="px-4 py-3 text-[13px] text-muted tabular-nums">
                        {doc.expiryDate ? formatDateOnly(doc.expiryDate) : <span className="text-muted">—</span>}
                      </td>
                      {canApprove && (
                        <td className="px-4 py-3">
                          {doc.status === "PENDING" && (
                            <div className="flex gap-1.5">
                              <button
                                type="button"
                                aria-label={`Duyệt và phát hành tài liệu ${doc.template?.name ?? doc.type}`}
                                onClick={() => { setIssueTarget(doc); setIssueUrl(""); setIssueError(""); }}
                                disabled={approving === doc.id}
                                className="px-2.5 py-1 text-[11px] font-semibold bg-emerald-100 text-emerald-700 rounded hover:bg-emerald-200 transition-colors disabled:opacity-50"
                              >
                                Duyệt
                              </button>
                              <button
                                type="button"
                                aria-label={`Từ chối yêu cầu tài liệu ${doc.template?.name ?? doc.type}`}
                                onClick={() => handleApprove(doc.id, "REJECTED")}
                                disabled={approving === doc.id}
                                className="px-2.5 py-1 text-[11px] font-semibold bg-red-100 text-red-600 rounded hover:bg-red-200 transition-colors disabled:opacity-50"
                              >
                                Từ chối
                              </button>
                            </div>
                          )}
                          {approving === doc.id && <Spinner className="w-4 h-4" />}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Create wizard modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title={
          wizardStep === 1 ? "Bước 1: Chọn mẫu tài liệu"
          : wizardStep === 2 ? "Bước 2: Điền thông tin"
          : "Bước 3: Xác nhận"
        }
      >
        {/* Step 1: Choose template */}
        {wizardStep === 1 && (
          <div className="flex flex-col gap-2">
            {templatesLoading ? (
              <div className="flex justify-center py-8"><Spinner /></div>
            ) : templatesError ? (
              <div className="rounded border border-rose-100 bg-rose-50 p-3 text-[13px] text-rose-700">
                <p>Không tải được danh sách mẫu tài liệu.</p>
                <button
                  type="button"
                  onClick={() => reloadTemplates()}
                  aria-label="Thử lại tải danh sách mẫu tài liệu"
                  className="mt-2 text-[12px] font-semibold text-rose-800 underline"
                >
                  Thử lại
                </button>
              </div>
            ) : templates.length === 0 ? (
              <div className="rounded border border-border bg-muted/10 p-3 text-[13px] text-muted">
                Chưa có mẫu tài liệu đang hoạt động.
              </div>
            ) : (
              <>
                <p className="text-[12px] text-muted mb-1">Chọn loại tài liệu bạn cần:</p>
                {templates.map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => handleSelectTemplate(tpl)}
                    className="text-left px-4 py-3 rounded-lg border border-border bg-surface hover:border-[#10CFC9] hover:bg-muted/10 transition-colors"
                  >
                    <p className="text-[13.5px] font-semibold text-main">{tpl.name}</p>
                    <p className="text-[11px] text-muted mt-0.5">{tpl.type}</p>
                  </button>
                ))}
              </>
            )}
            <div className="flex justify-end pt-2">
              <Button variant="secondary" size="sm" onClick={() => setCreateOpen(false)}>Huỷ</Button>
            </div>
          </div>
        )}

        {/* Step 2: Fill fields */}
        {wizardStep === 2 && selectedTemplate && (
          <div className="flex flex-col gap-3.5">
            {selectedTemplate.fields.length === 0 ? (
              <p className="text-[13px] text-muted">Mẫu này không có trường nào cần điền.</p>
            ) : (
              selectedTemplate.fields.map((field) => {
                const fieldId = `doc-field-${field.key}`;
                return (
                <div key={field.key}>
                  <label htmlFor={fieldId} className="block text-[11px] font-semibold text-muted mb-1">
                    {field.label}{field.required && " *"}
                  </label>
                  {field.type === "user" ? (
                    <UserPicker
                      fieldId={fieldId}
                      value={fieldValues[field.key] ?? ""}
                      onChange={(val) => setFieldValues((v) => ({ ...v, [field.key]: val }))}
                    />
                  ) : field.type === "textarea" ? (
                    <textarea
                      id={fieldId}
                      rows={3}
                      required={field.required}
                      value={fieldValues[field.key] ?? ""}
                      onChange={(e) => setFieldValues((v) => ({ ...v, [field.key]: e.target.value }))}
                      className={textareaClass}
                    />
                  ) : field.type === "select" ? (
                    <select
                      id={fieldId}
                      required={field.required}
                      value={fieldValues[field.key] ?? ""}
                      onChange={(e) => setFieldValues((v) => ({ ...v, [field.key]: e.target.value }))}
                      className={inputClass}
                    >
                      <option value="">-- Chọn --</option>
                      {field.options?.map((opt) => (
                        <option key={opt} value={opt}>{opt}</option>
                      ))}
                    </select>
                  ) : (
                    <input
                      id={fieldId}
                      type={field.type === "date" ? "date" : "text"}
                      required={field.required}
                      value={fieldValues[field.key] ?? ""}
                      onChange={(e) => setFieldValues((v) => ({ ...v, [field.key]: e.target.value }))}
                      className={inputClass}
                    />
                  )}
                </div>
                );
              })
            )}
            <div className="flex justify-between pt-1">
              <Button variant="secondary" size="sm" type="button" onClick={() => setWizardStep(1)}>
                <ChevronLeft size={13} className="mr-1" /> Quay lại
              </Button>
              <Button
                variant="primary" size="sm"
                disabled={!canAdvanceToStep3()}
                onClick={() => setWizardStep(3)}
              >
                Tiếp theo <ChevronRight size={13} className="ml-1" />
              </Button>
            </div>
          </div>
        )}

        {/* Step 3: Confirm */}
        {wizardStep === 3 && selectedTemplate && (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void handleSubmit();
            }}
            className="flex flex-col gap-4"
          >
            <div className="bg-muted/10 rounded-lg px-4 py-3 border border-border">
              <p className="text-[11px] font-semibold text-muted uppercase tracking-wider mb-2">Mẫu tài liệu</p>
              <p className="text-[13.5px] font-semibold text-main">{selectedTemplate.name}</p>
              <p className="text-[11px] text-muted">{selectedTemplate.type}</p>
            </div>
            {Object.keys(fieldValues).length > 0 && (
              <div className="space-y-2">
                <p className="text-[11px] font-semibold text-muted uppercase tracking-wider">Thông tin đã điền</p>
                {selectedTemplate.fields
                  .filter((f) => fieldValues[f.key])
                  .map((f) => {
                    const raw = fieldValues[f.key] ?? "";
                    const display = f.type === "user" ? (raw.split("||")[1] ?? raw) : raw;
                    return (
                      <div key={f.key} className="flex gap-2">
                        <span className="text-[12px] text-muted w-36 flex-shrink-0">{f.label}:</span>
                        <span className="text-[12px] text-main font-medium">{display}</span>
                      </div>
                    );
                  })}
              </div>
            )}
            <div className="flex justify-between pt-1">
              <Button variant="secondary" size="sm" type="button" onClick={() => setWizardStep(2)}>
                <ChevronLeft size={13} className="mr-1" /> Quay lại
              </Button>
              <Button type="submit" variant="primary" size="sm" loading={submitting}>
                Gửi yêu cầu
              </Button>
            </div>
          </form>
        )}
      </Modal>

      <Modal
        open={!!issueTarget}
        onClose={() => { if (!approving) setIssueTarget(null); }}
        title="Phát hành tài liệu"
      >
        <form onSubmit={submitIssue} className="p-4 space-y-4">
          <div>
            <label htmlFor="issued-document-url" className="block text-[12px] font-semibold text-muted uppercase tracking-wide mb-1.5">
              URL tài liệu đã phát hành
            </label>
            <input
              id="issued-document-url"
              type="url"
              required
              value={issueUrl}
              onChange={(event) => setIssueUrl(event.target.value)}
              placeholder="https://..."
              aria-invalid={Boolean(issueError)}
              aria-describedby={issueError ? "issued-document-url-error" : undefined}
              className={inputClass}
              disabled={!!approving}
            />
            {issueError && <p id="issued-document-url-error" role="alert" className="mt-1.5 text-xs text-red-600">{issueError}</p>}
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" size="sm" onClick={() => setIssueTarget(null)} disabled={!!approving}>Huỷ</Button>
            <Button type="submit" size="sm" loading={!!approving}>Phát hành</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
