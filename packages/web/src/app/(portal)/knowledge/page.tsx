"use client";
import { useState, useCallback, useEffect, useId, useMemo, useRef } from "react";
import useSWR from "swr";
import { TopBar } from "@/components/layout/TopBar";
import { Spinner } from "@/components/ui/Spinner";
import { EmptyState } from "@/components/ui/EmptyState";
import { useSession } from "next-auth/react";
import { Search, Eye, Tag, BookOpen, X, Globe, EyeOff, Pencil, Trash2, Plus, Upload, FileText } from "lucide-react";
import { cn } from "@/lib/utils";

interface Article {
  id:             string;
  title:          string;
  content:        string;
  tags:           string[];
  views:          number;
  isPublished:    boolean;
  isPendingReview:boolean;
  departmentId:   string | null;
  createdAt:      string;
  updatedAt:      string;
  department:     { slug: string; displayName: string } | null;
  canEdit?:        boolean;
  canSubmitReview?:boolean;
}

const ARTICLE_TAGS = new Set(["p", "br", "strong", "em", "b", "i", "u", "s", "ul", "ol", "li", "a", "code", "pre", "blockquote", "table", "thead", "tbody", "tr", "th", "td"]);
const ARTICLE_ATTRS: Record<string, Set<string>> = {
  a: new Set(["href", "title", "target", "rel"]),
  th: new Set(["scope"]),
};

function isFocusableElement(el: HTMLElement) {
  return !el.hasAttribute("disabled")
    && el.getAttribute("aria-hidden") !== "true"
    && !el.closest("[inert], [aria-hidden='true']")
    && (el.offsetParent !== null || el === document.activeElement);
}

function formatArticleDate(value: string) {
  return new Date(value).toLocaleDateString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function safeArticleHref(value: string) {
  if (value.startsWith("#") || value.startsWith("/")) return value;
  try {
    const url = new URL(value);
    return ["http:", "https:", "mailto:", "tel:"].includes(url.protocol) ? value : "";
  } catch {
    return "";
  }
}

function sanitizeArticleHtml(html: string) {
  if (typeof window === "undefined" || typeof DOMParser === "undefined") return "";
  const doc = new DOMParser().parseFromString(html, "text/html");
  for (const el of Array.from(doc.body.querySelectorAll("*"))) {
    const tag = el.tagName.toLowerCase();
    if (/^h[1-6]$/.test(tag)) {
      const paragraph = doc.createElement("p");
      const strong = doc.createElement("strong");
      strong.replaceChildren(...Array.from(el.childNodes));
      paragraph.replaceChildren(strong);
      el.replaceWith(paragraph);
      continue;
    }
    if (!ARTICLE_TAGS.has(tag)) {
      el.replaceWith(...Array.from(el.childNodes));
      continue;
    }
    const allowedAttrs = ARTICLE_ATTRS[tag] ?? new Set<string>();
    for (const attr of Array.from(el.attributes)) {
      if (!allowedAttrs.has(attr.name)) el.removeAttribute(attr.name);
    }
    if (tag === "a") {
      const href = safeArticleHref(el.getAttribute("href") ?? "");
      if (href) el.setAttribute("href", href);
      else el.removeAttribute("href");
      if (el.getAttribute("target") === "_blank") el.setAttribute("rel", "noopener noreferrer");
    }
    if (tag === "th" && !el.getAttribute("scope")) el.setAttribute("scope", "col");
    if (tag === "table" && !el.querySelector("caption")) {
      const caption = doc.createElement("caption");
      caption.textContent = "Bảng dữ liệu trong bài viết";
      el.prepend(caption);
    }
  }
  return doc.body.innerHTML;
}

const fetcher = async (url: string) => {
  const res = await fetch(url);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
  return data;
};

// ─── Article Form Modal ───────────────────────────────────────────────────────

interface ArticleFormProps {
  initial?: Article | null;
  onClose:  () => void;
  onSaved:  (a: Article) => void;
}

function ArticleForm({ initial, onClose, onSaved }: ArticleFormProps) {
  const [title,        setTitle]       = useState(initial?.title       ?? "");
  const [content,      setContent]     = useState(initial?.content     ?? "");
  const [tagsRaw,      setTagsRaw]     = useState(initial?.tags.join(", ") ?? "");
  const [isPublished,  setIsPublished] = useState(initial?.isPublished ?? false);
  const [deptId,       setDeptId]      = useState(initial?.departmentId ?? "");
  const [saving,       setSaving]      = useState(false);
  const [importing,    setImporting]   = useState(false);
  const [error,        setError]       = useState("");
  const [statusMessage,setStatusMessage] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const titleInputRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  const titleId = useId();
  const descriptionId = useId();
  const statusLabelId = useId();
  const statusDescriptionId = useId();
  const importDescriptionId = useId();
  const titleInputId = useId();
  const contentInputId = useId();
  const departmentInputId = useId();
  const tagsInputId = useId();

  const { data: deptData } = useSWR<{ id: string; slug: string; displayName: string }[]>("/api/departments", fetcher);
  const departments = deptData ?? [];

  async function handleFileImport(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setImporting(true);
    setError("");
    setStatusMessage("Đang import nội dung từ tệp.");
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch("/api/knowledge/import", { method: "POST", body: fd });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error ?? "Import thất bại");
      }
      const data = await res.json();
      if (data.title && !title) setTitle(data.title);
      const importedContent = typeof data.content === "string" ? data.content.trim() : "";
      if (!importedContent) throw new Error("Không đọc được nội dung file import.");
      setContent(importedContent);
      setStatusMessage("Import nội dung thành công.");
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Lỗi import file");
      setStatusMessage("");
    } finally {
      setImporting(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  const isEdit = !!initial;

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    const overlay = dialogRef.current?.parentElement;
    const inertSiblings = overlay?.parentElement
      ? Array.from(overlay.parentElement.children).filter((child) => child !== overlay)
      : [];
    document.body.style.overflow = "hidden";
    for (const sibling of inertSiblings) {
      sibling.setAttribute("aria-hidden", "true");
      sibling.setAttribute("inert", "");
    }
    titleInputRef.current?.focus();
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        onCloseRef.current();
        return;
      }
      if (e.key !== "Tab") return;
      const focusable = Array.from(
        dialogRef.current?.querySelectorAll<HTMLElement>("button,input,select,textarea,a[href],[tabindex]:not([tabindex='-1'])") ?? []
      ).filter(isFocusableElement);
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!first || !last) return;
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previousOverflow;
      for (const sibling of inertSiblings) {
        sibling.removeAttribute("aria-hidden");
        sibling.removeAttribute("inert");
      }
      previous?.focus();
    };
  }, []);

  function togglePublished() {
    setIsPublished(v => !v);
  }

  async function handleSave() {
    if (importing) {
      setError("Vui lòng chờ import file hoàn tất trước khi lưu.");
      setStatusMessage("");
      return;
    }
    if (!title.trim() || !content.trim()) {
      setError("Tiêu đề và nội dung không được để trống.");
      setStatusMessage("");
      return;
    }
    setSaving(true);
    setError("");
    setStatusMessage("Đang lưu bài viết.");
    try {
      const tags = tagsRaw.split(",").map(t => t.trim()).filter(Boolean);
      const body = JSON.stringify({
        title: title.trim(), content: content.trim(), tags, isPublished,
        departmentId: deptId || null,
        ...(isEdit && { updatedAt: initial!.updatedAt }),
      });
      const url    = isEdit ? `/api/knowledge/${initial!.id}` : "/api/knowledge";
      const method = isEdit ? "PATCH" : "POST";
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body,
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error ?? "Lưu thất bại");
      }
      const saved = await res.json();
      setStatusMessage("Lưu bài viết thành công.");
      onSaved(saved);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Lỗi không xác định");
      setStatusMessage("");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-[2px] p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        className="bg-surface text-main rounded-xl shadow-2xl w-full max-w-2xl flex flex-col max-h-[90vh]"
      >
        {/* Hidden file input */}
        <input
          ref={fileRef}
          type="file"
          accept=".docx"
          className="hidden"
          onChange={handleFileImport}
        />

        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-border">
          <h2 id={titleId} className="text-[15px] font-semibold text-main">
            {isEdit ? "Chỉnh sửa bài viết" : "Bài viết mới"}
          </h2>
          <p id={descriptionId} className="sr-only">Tạo hoặc chỉnh sửa bài viết knowledge base.</p>
          <div className="flex items-center gap-2">
            {/* Import file button */}
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              disabled={importing}
              aria-label="Import nội dung từ tệp"
              aria-busy={importing}
              aria-describedby={importDescriptionId}
              className="flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-md border border-border text-main hover:bg-muted/10 transition-colors disabled:opacity-50"
              title="Import từ Word .docx"
            >
              {importing
                ? <><Spinner className="w-3 h-3" /> Đang đọc...</>
                : <><Upload size={12} /> Import file</>
              }
            </button>
            <span id={importDescriptionId} className="sr-only">Hỗ trợ tệp .docx.</span>
            <div className="flex items-center gap-1 text-xs text-muted">
              <FileText size={10} aria-hidden="true" />
              <span>.docx</span>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Đóng form bài viết"
              className="p-1 rounded hover:bg-muted/10 text-muted hover:text-main transition-colors ml-2 focus:outline-none focus:ring-2 focus:ring-turquoise focus:ring-offset-2 focus:ring-offset-surface"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-auto px-6 py-5 space-y-4">
          {error && (
            <div role="alert" className="px-3 py-2 bg-red-50 border border-red-200 rounded text-sm text-red-700">{error}</div>
          )}

          <div>
            <label htmlFor={titleInputId} className="block text-[12px] font-semibold text-muted uppercase tracking-wide mb-1.5">Tiêu đề *</label>
            <input
              id={titleInputId}
              ref={titleInputRef}
              type="text"
              required
              value={title}
              onChange={e => setTitle(e.target.value)}
              placeholder="Nhập tiêu đề bài viết..."
              className="w-full px-3 py-2 text-sm border border-border rounded-md bg-surface text-main placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-turquoise/30 focus:border-turquoise"
              maxLength={300}
            />
          </div>

          <div>
            <label htmlFor={contentInputId} className="block text-[12px] font-semibold text-muted uppercase tracking-wide mb-1.5">Nội dung * <span className="normal-case font-normal text-muted">(hỗ trợ HTML cơ bản)</span></label>
            <textarea
              id={contentInputId}
              required
              value={content}
              onChange={e => setContent(e.target.value)}
              placeholder="Viết nội dung bài viết tại đây..."
              rows={12}
              className="w-full px-3 py-2 text-sm border border-border rounded-md bg-surface text-main placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-turquoise/30 focus:border-turquoise resize-y font-mono"
              maxLength={50000}
            />
          </div>

          <div>
            <label htmlFor={departmentInputId} className="block text-[12px] font-semibold text-muted uppercase tracking-wide mb-1.5">Phòng ban</label>
            <select
              id={departmentInputId}
              value={deptId}
              onChange={e => setDeptId(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-border rounded-md focus:outline-none focus:ring-2 focus:ring-turquoise/30 focus:border-turquoise bg-surface text-main"
            >
              <option value="">— Tất cả phòng ban —</option>
              {departments.map((d) => (
                <option key={d.id} value={d.id}>{d.displayName}</option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor={tagsInputId} className="block text-[12px] font-semibold text-muted uppercase tracking-wide mb-1.5">Tags <span className="normal-case font-normal text-muted">(cách nhau bằng dấu phẩy)</span></label>
            <input
              id={tagsInputId}
              type="text"
              value={tagsRaw}
              onChange={e => setTagsRaw(e.target.value)}
              placeholder="VPN, mật khẩu, email..."
              className="w-full px-3 py-2 text-sm border border-border rounded-md bg-surface text-main placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-turquoise/30 focus:border-turquoise"
            />
          </div>

          {/* Published toggle */}
          <div className="flex items-center gap-3 py-3 px-4 rounded-lg bg-muted/10 border border-border">
            <div className="flex-1">
              <p id={statusLabelId} className="text-sm font-medium text-main">Trạng thái</p>
              <p id={statusDescriptionId} className="text-xs text-muted mt-0.5">
                {isPublished ? "Bài viết công khai — nhân viên có thể tìm kiếm và đọc." : "Bản nháp — chỉ admin thấy, nhân viên chưa thấy."}
              </p>
            </div>
            <label
              className={cn(
                "relative inline-flex h-6 w-11 items-center rounded-full transition-colors focus-within:ring-2 focus-within:ring-offset-2 focus-within:ring-turquoise",
                isPublished ? "bg-turquoise" : "bg-muted/30"
              )}
            >
              <input
                type="checkbox"
                role="switch"
                checked={isPublished}
                onChange={togglePublished}
                aria-label={isPublished ? "Trạng thái bài viết: đã đăng" : "Trạng thái bài viết: bản nháp"}
                aria-labelledby={statusLabelId}
                aria-describedby={statusDescriptionId}
                className="sr-only"
              />
              <span className={cn(
                "inline-block h-4 w-4 transform rounded-full bg-surface shadow transition-transform",
                isPublished ? "translate-x-6" : "translate-x-1"
              )} />
            </label>
            <span className={cn("text-xs font-medium", isPublished ? "text-turquoise" : "text-muted")}>
              {isPublished ? "Đã đăng" : "Nháp"}
            </span>
          </div>
          <div className="sr-only" aria-live="polite">
            {statusMessage}
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-3 px-6 py-4 border-t border-border bg-app/70">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 text-sm font-medium text-muted hover:text-main border border-border rounded-md hover:bg-muted/10 transition-colors"
          >
            Huỷ
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={saving || importing}
            aria-busy={saving || importing}
            aria-describedby={saving || importing ? "article-save-status" : undefined}
            className="px-4 py-1.5 text-sm font-semibold bg-turquoise hover:bg-[#0EA5A0] text-white rounded-md transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
          >
            {saving && <Spinner className="w-3 h-3" />}
            {importing ? "Đang import..." : saving ? "Đang lưu..." : (isEdit ? "Cập nhật" : "Tạo bài viết")}
          </button>
          <span id="article-save-status" className="sr-only">{statusMessage}</span>
        </div>
      </div>
    </div>
  );
}

// ─── Main page ────────────────────────────────────────────────────────────────

export default function KnowledgePage() {
  const { data: session } = useSession();
  const role    = session?.user?.role ?? "";
  const isStaff = ["ADMIN", "AGENT", "IT"].includes(role);
  const isAdmin = role === "ADMIN" || role === "IT";

  const [searchInput, setSearchInput] = useState("");
  const [search,      setSearch]      = useState("");
  const [selected,  setSelected]  = useState<Article | null>(null);
  const [formOpen,  setFormOpen]  = useState(false);
  const [editing,   setEditing]   = useState<Article | null>(null);
  const [deleting,  setDeleting]  = useState(false);
  const [patchingArticleId, setPatchingArticleId] = useState<string | null>(null);
  const [pageError, setPageError] = useState("");
  const selectedTitleRef = useRef<HTMLHeadingElement>(null);
  const selectedBackButtonRef = useRef<HTMLButtonElement>(null);
  const pageErrorRef = useRef<HTMLDivElement>(null);
  const lastArticleButtonRef = useRef<HTMLButtonElement | null>(null);
  const patchingRef = useRef(false);

  // Staff see all articles (including drafts); others only see published
  const qs = search.trim()
    ? `?search=${encodeURIComponent(search)}&all=${isStaff ? "true" : "false"}`
    : `?all=${isStaff ? "true" : "false"}`;

  const { data: articles, isLoading, error: articlesError, mutate } = useSWR<Article[]>(
    `/api/knowledge${qs}`,
    fetcher,
    { keepPreviousData: true }
  );
  const articleList = Array.isArray(articles) ? articles.map((a) => ({ ...a, tags: Array.isArray(a.tags) ? a.tags : [] })) : [];
  const selectedArticle = selected ? { ...selected, tags: Array.isArray(selected.tags) ? selected.tags : [] } : null;
  const selectedContentHtml = useMemo(() => sanitizeArticleHtml(selectedArticle?.content ?? ""), [selectedArticle?.content]);
  const isPatching = patchingArticleId !== null;
  useEffect(() => {
    const id = window.setTimeout(() => setSearch(searchInput), 350);
    return () => window.clearTimeout(id);
  }, [searchInput]);
  useEffect(() => {
    if (pageError) pageErrorRef.current?.focus();
  }, [pageError]);
  useEffect(() => {
    requestAnimationFrame(() => {
      if (selected) selectedBackButtonRef.current?.focus();
      else lastArticleButtonRef.current?.focus();
    });
  }, [selected]);

  const renderHighlightedText = useCallback((text: string, query: string) => {
    if (!query.trim()) return text;
    const re = new RegExp(`(${query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})`, "gi");
    const normalizedQuery = query.trim().toLocaleLowerCase();
    return text.split(re).map((part, index) =>
      part.toLocaleLowerCase() === normalizedQuery
        ? <mark key={`${part}-${index}`} className="bg-yellow-100 text-yellow-900 font-semibold underline decoration-yellow-700 rounded px-0.5">{part}</mark>
        : part
    );
  }, []);

  function handleSaved(saved: Article) {
    mutate();
    setFormOpen(false);
    setEditing(null);
    // If editing, update selected
    setSelected(prev => prev?.id === saved.id ? saved : prev);
  }

  async function patchArticle(id: string, expectedUpdatedAt: string | undefined, data: Partial<Article>) {
    if (patchingRef.current) return;
    if (!expectedUpdatedAt) {
      setPageError("Không xác định được phiên bản bài viết. Vui lòng tải lại trước khi thao tác tiếp.");
      return;
    }
    patchingRef.current = true;
    setPatchingArticleId(id);
    try {
      const res = await fetch(`/api/knowledge/${id}`, {
        method:  "PATCH",
        headers: { "Content-Type": "application/json" },
        body:    JSON.stringify({ ...data, updatedAt: expectedUpdatedAt }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? "Cập nhật thất bại");
      const updated = await res.json();
      setPageError("");
      mutate();
      setSelected(prev => prev?.id === updated.id ? updated : prev);
      requestAnimationFrame(() => selectedTitleRef.current?.focus());
    } catch (err: unknown) {
      setPageError(err instanceof Error ? err.message : "Cập nhật thất bại");
    } finally {
      patchingRef.current = false;
      setPatchingArticleId(null);
    }
  }

  async function handleDelete(id: string, expectedUpdatedAt: string | undefined) {
    if (!expectedUpdatedAt) {
      setPageError("Không xác định được phiên bản bài viết. Vui lòng tải lại trước khi thao tác tiếp.");
      return;
    }
    if (!confirm("Bạn chắc chắn muốn xoá bài viết này?")) return;
    setDeleting(true);
    try {
      const res = await fetch(`/api/knowledge/${id}`, {
        method:  "DELETE",
        headers: { "Content-Type": "application/json" },
        body:    JSON.stringify({ updatedAt: expectedUpdatedAt }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? "Xoá thất bại");
      setPageError("");
      mutate();
      setSelected(null);
    } catch (err: unknown) {
      setPageError(err instanceof Error ? err.message : "Xoá thất bại");
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="flex flex-col h-full">
      <h1 className="sr-only">Knowledge Base</h1>
      <TopBar title="Knowledge Base">
        {isStaff && (
          <button
            type="button"
            onClick={() => { setEditing(null); setFormOpen(true); }}
            className="flex items-center gap-1.5 bg-turquoise hover:bg-[#0EA5A0] text-white text-sm font-semibold px-3 py-1.5 rounded-md transition-colors"
          >
            <Plus size={14} />
            Bài viết mới
          </button>
        )}
      </TopBar>

      {(formOpen || editing) && (
        <ArticleForm
          initial={editing}
          onClose={() => { setFormOpen(false); setEditing(null); }}
          onSaved={handleSaved}
        />
      )}

      {pageError && (
        <div
          ref={pageErrorRef}
          tabIndex={-1}
          role="alert"
          className="mx-4 mt-4 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700 focus:outline-none focus:ring-2 focus:ring-red-600 focus:ring-offset-2"
        >
          {pageError}
        </div>
      )}
      <p role="status" aria-live="polite" aria-atomic="true" className="sr-only">
        {selectedArticle ? `Đang mở bài viết ${selectedArticle.title}` : "Đang hiển thị danh sách bài viết"}
      </p>

      <div className="flex flex-1 overflow-hidden">
        {/* Article list */}
        <aside
          aria-label="Danh sách bài viết knowledge base"
          className={cn(
          "flex-shrink-0 border-r border-border flex flex-col bg-surface md:w-72",
          selected ? "hidden md:flex" : "w-full flex"
        )}>
          {/* Search */}
          <div className="p-3 border-b border-border">
            <div className="relative">
              <label htmlFor="knowledge-search" className="sr-only">Tìm bài viết</label>
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
              <input
                id="knowledge-search"
                type="text"
                value={searchInput}
                onChange={e => setSearchInput(e.target.value)}
                placeholder="Tìm bài viết..."
                className="w-full pl-8 pr-3 py-2 text-sm border border-border rounded-md bg-surface text-main placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-turquoise/30 focus:border-turquoise"
              />
            </div>
          </div>

          <div className="flex-1 overflow-auto">
            {isLoading ? (
              <div className="flex items-center justify-center h-32"><Spinner /></div>
            ) : articlesError ? (
              <EmptyState title="Không thể tải bài viết" description={articlesError.message} />
            ) : !articleList.length ? (
              <EmptyState title="Không tìm thấy bài viết" description="Thử từ khoá khác hoặc tạo bài mới." />
            ) : (
              <ul>
                {articleList.map((a) => (
                    <li key={a.id}>
                      <button
                        id={`knowledge-article-option-${a.id}`}
                        aria-label={`${selected?.id === a.id ? "Đang mở: " : "Mở bài viết: "}${a.title}`}
                      onClick={(event) => {
                        lastArticleButtonRef.current = event.currentTarget;
                        setSelected(a);
                      }}
                      className={cn(
                        "w-full text-left border-b border-border px-4 py-3 transition-colors group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-turquoise focus-visible:ring-offset-2 focus-visible:ring-offset-surface",
                        selected?.id === a.id ? "bg-turquoise/10 border-l-2 border-l-turquoise" : "bg-surface hover:bg-muted/10 border-l-2 border-l-transparent"
                      )}
                    >
                      <div className="flex items-start justify-between gap-2 mb-1">
                        <h3
                          className="text-sm font-medium text-main line-clamp-2 leading-snug"
                        >
                          {renderHighlightedText(a.title, search)}
                        </h3>
                        {isStaff && !a.isPublished && (
                          <span className={cn(
                            "flex-shrink-0 text-[10px] font-semibold px-1.5 py-0.5 rounded",
                            a.isPendingReview ? "bg-blue-100 text-blue-800" : "bg-amber-100 text-amber-800"
                          )}>
                            {a.isPendingReview ? "Chờ duyệt" : "Nháp"}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2 text-xs text-muted">
                        <span className="flex items-center gap-0.5"><Eye size={10} aria-hidden="true" /><span className="sr-only">Lượt xem: </span>{a.views}</span>
                        <span><span className="sr-only">Đăng </span>{formatArticleDate(a.createdAt)}</span>
                      </div>
                      {a.tags.length > 0 && (
                        <div className="flex gap-1 mt-1.5 flex-wrap">
                          {a.tags.slice(0, 3).map((tag, index) => (
                            <span key={`${tag}-${index}`} className="inline-flex items-center gap-0.5 text-[10px] px-1.5 py-0.5 bg-turquoise/10 text-turquoise rounded">
                              <Tag size={8} aria-hidden="true" />{tag}
                            </span>
                          ))}
                        </div>
                      )}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </aside>

        {/* Article detail */}
        <main
          aria-label="Chi tiết bài viết knowledge base"
          className={cn(
          "overflow-auto bg-app md:flex-1",
          selected ? "flex-1" : "hidden md:flex md:items-center md:justify-center"
        )}>
          {selected ? (
            <div className="max-w-2xl mx-auto p-6">
              <button
                ref={selectedBackButtonRef}
                type="button"
                onClick={() => setSelected(null)}
                aria-label="Quay lại danh sách bài viết knowledge base"
                className="text-sm text-muted hover:text-main mb-4 flex items-center gap-1"
              >
                <span aria-hidden="true">←</span>
                <span>Quay lại danh sách bài viết</span>
              </button>

              <div className="bg-surface rounded-xl border border-border shadow-sm p-6">
                {/* Article header */}
                <div className="flex items-start justify-between gap-4 mb-3">
                  <h2 ref={selectedTitleRef} tabIndex={-1} className="text-xl font-bold text-main leading-tight flex-1 focus:outline-none">{selected.title}</h2>
                  <div className="flex items-center gap-1 text-xs text-muted flex-shrink-0">
                    <Eye size={12} aria-hidden="true" />{selected.views}
                  </div>
                </div>

                {/* Status + actions (staff only) */}
                {isStaff && (
                  <div className="flex items-center gap-2 mb-4 pb-4 border-b border-border flex-wrap">

                    {/* ── ADMIN actions ── */}
                    {isAdmin && (
                      <>
                        {/* Approve pending */}
                        {selected.isPendingReview && !selected.isPublished && (
                          <button
                            type="button"
                            onClick={() => patchArticle(selected.id, selected.updatedAt, { isPublished: true, isPendingReview: false })}
                            disabled={isPatching}
                            className="flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-md border bg-emerald-50 border-emerald-200 text-emerald-800 hover:bg-emerald-100 transition-colors disabled:opacity-50"
                          >
                            <Globe size={12} /> Duyệt & Đăng
                          </button>
                        )}
                        {/* Reject pending */}
                        {selected.isPendingReview && !selected.isPublished && (
                          <button
                            type="button"
                            onClick={() => patchArticle(selected.id, selected.updatedAt, { isPendingReview: false })}
                            disabled={isPatching}
                            className="flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-md border bg-red-50 border-red-200 text-red-700 hover:bg-red-100 transition-colors disabled:opacity-50"
                          >
                            <X size={12} /> Từ chối
                          </button>
                        )}
                        {/* Unpublish published article */}
                        {selected.isPublished && (
                          <button
                            type="button"
                            onClick={() => patchArticle(selected.id, selected.updatedAt, { isPublished: false })}
                            disabled={isPatching}
                            className="flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-md border bg-amber-50 border-amber-200 text-amber-800 hover:bg-amber-100 transition-colors disabled:opacity-50"
                          >
                            <EyeOff size={12} /> Thu hồi
                          </button>
                        )}
                        {/* Direct publish draft (admin bypass) */}
                        {!selected.isPublished && !selected.isPendingReview && (
                          <button
                            type="button"
                            onClick={() => patchArticle(selected.id, selected.updatedAt, { isPublished: true })}
                            disabled={isPatching}
                            className="flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-md border bg-emerald-50 border-emerald-200 text-emerald-800 hover:bg-emerald-100 transition-colors disabled:opacity-50"
                          >
                            <Globe size={12} /> Đăng ngay
                          </button>
                        )}
                      </>
                    )}

                    {/* ── Non-admin (AGENT/IT) actions ── */}
                    {!isAdmin && selected.canSubmitReview && (
                      <>
                        {/* Submit for review */}
                        {!selected.isPublished && !selected.isPendingReview && (
                          <button
                            type="button"
                            onClick={() => patchArticle(selected.id, selected.updatedAt, { isPendingReview: true })}
                            disabled={isPatching}
                            className="flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-md border bg-blue-50 border-blue-200 text-blue-800 hover:bg-blue-100 transition-colors disabled:opacity-50"
                          >
                            <Globe size={12} /> Gửi duyệt
                          </button>
                        )}
                        {/* Cancel pending review */}
                        {selected.isPendingReview && (
                          <button
                            type="button"
                            onClick={() => patchArticle(selected.id, selected.updatedAt, { isPendingReview: false })}
                            disabled={isPatching}
                            className="flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-md border border-border bg-muted/10 text-main hover:bg-muted/15 transition-colors disabled:opacity-50"
                          >
                            <X size={12} /> Huỷ gửi duyệt
                          </button>
                        )}
                      </>
                    )}

                    {/* Edit */}
                    {!selected.isPublished && (isAdmin || selected.canEdit) && (
                      <button
                        type="button"
                        onClick={() => { setEditing(selected); setFormOpen(false); }}
                        disabled={isPatching}
                        className="flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-md border border-border text-main hover:bg-muted/10 transition-colors disabled:opacity-50"
                      >
                        <Pencil size={12} /> Chỉnh sửa
                      </button>
                    )}

                    {/* Delete — ADMIN only */}
                    {isAdmin && (
                      <button
                        type="button"
                        onClick={() => handleDelete(selected.id, selected.updatedAt)}
                        disabled={deleting || isPatching}
                        className="flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-md border border-red-200 text-red-700 hover:bg-red-50 transition-colors disabled:opacity-50"
                      >
                        <Trash2 size={12} /> Xoá
                      </button>
                    )}

                    {/* Status badge */}
                    <span className={cn(
                      "ml-auto text-[11px] font-semibold px-2.5 py-0.5 rounded-full",
                      selected.isPublished     ? "bg-emerald-100 text-emerald-900" :
                      selected.isPendingReview ? "bg-blue-100 text-blue-900" :
                                                 "bg-amber-100 text-amber-900"
                    )}>
                      {selected.isPublished ? "Đã đăng" : selected.isPendingReview ? "Chờ duyệt" : "Bản nháp"}
                    </span>
                  </div>
                )}

                {selectedArticle && selectedArticle.tags.length > 0 && (
                  <div className="flex gap-1.5 flex-wrap mb-5">
                    {selectedArticle.tags.map((tag, index) => (
                      <span key={`${tag}-${index}`} className="inline-flex items-center gap-1 text-xs px-2 py-0.5 bg-teal-50 text-teal-800 rounded">
                        <Tag size={10} />{tag}
                      </span>
                    ))}
                  </div>
                )}

                <h3 id="knowledge-article-content-title" className="sr-only">Nội dung bài viết</h3>
                <article
                  aria-labelledby="knowledge-article-content-title"
                  className="prose prose-sm prose-slate max-w-none text-main prose-a:text-sky-700 prose-a:underline prose-strong:text-main"
                  dangerouslySetInnerHTML={{ __html: selectedContentHtml }}
                />

                <div className="mt-6 pt-4 border-t border-border text-xs text-muted flex items-center gap-3">
                  {selected.department && <span>Phòng ban: {selected.department.displayName}</span>}
                  <span>Cập nhật {formatArticleDate(selected.updatedAt ?? selected.createdAt)}</span>
                </div>
              </div>
            </div>
          ) : (
            <div className="flex flex-col items-center text-center p-8">
              <BookOpen size={40} className="text-muted mb-3" />
              <p className="text-sm text-muted">Chọn bài viết để đọc</p>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
