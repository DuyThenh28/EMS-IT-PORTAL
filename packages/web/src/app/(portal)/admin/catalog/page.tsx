"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import useSWR, { mutate as globalMutate } from "swr";
import { TopBar } from "@/components/layout/TopBar";
import { Spinner } from "@/components/ui/Spinner";
import { EmptyState } from "@/components/ui/EmptyState";
import { useToast } from "@/components/ui/Toast";
import { fetcher, readResponseBody, responseErrorMessage } from "@/lib/fetcher";
import { Plus, Pencil, ToggleLeft, ToggleRight, X } from "lucide-react";

const CATEGORY_OPTIONS = [
  { value: "Hardware", label: "Phần cứng" },
  { value: "WorkDay", label: "WorkDay" },
  { value: "Application", label: "Ứng dụng" },
  { value: "Connection", label: "Kết nối" },
  { value: "Office Software", label: "Phần mềm văn phòng" },
  { value: "User Account & Group", label: "Tài khoản & Nhóm" },
  { value: "HR", label: "Nhân sự" },
  { value: "Finance", label: "Tài chính" },
  { value: "Facilities", label: "Cơ sở vật chất" },
  { value: "Legal", label: "Pháp lý" },
  { value: "Security", label: "Bảo mật" },
  { value: "License", label: "Giấy phép" },
  { value: "Others", label: "Khác" },
] as const;

const PRIORITY_OPTIONS = [
  { value: "LOW", label: "Thấp" },
  { value: "MEDIUM", label: "Trung bình" },
  { value: "HIGH", label: "Cao" },
  { value: "CRITICAL", label: "Khẩn cấp" },
] as const;

type Category = (typeof CATEGORY_OPTIONS)[number]["value"];
type Priority = (typeof PRIORITY_OPTIONS)[number]["value"];

interface Department {
  id: string;
  displayName: string;
  slug: string;
}

interface CatalogItem {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  icon: string | null;
  category: Category;
  defaultPriority: Priority;
  requiresApproval: boolean;
  isActive: boolean;
  sortOrder: number;
  departmentId: string;
  department?: { id: string; slug: string; displayName: string } | null;
}

interface FormState {
  name: string;
  slug: string;
  description: string;
  icon: string;
  category: Category;
  defaultPriority: Priority;
  requiresApproval: boolean;
  sortOrder: string;
  departmentId: string;
}

const EMPTY_FORM: FormState = {
  name: "",
  slug: "",
  description: "",
  icon: "",
  category: "Others",
  defaultPriority: "MEDIUM",
  requiresApproval: false,
  sortOrder: "0",
  departmentId: "",
};

const inputClass =
  "w-full px-3 py-2 text-sm border border-border rounded-lg bg-surface text-main outline-none focus:border-turquoise focus:ring-2 focus:ring-turquoise/15";

async function readErrorMessage(res: Response, fallback: string) {
  return responseErrorMessage(await readResponseBody(res), res.status, fallback);
}

function slugify(text: string) {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 50);
}

const CATEGORY_LABEL: Record<Category, string> = Object.fromEntries(
  CATEGORY_OPTIONS.map((o) => [o.value, o.label])
) as Record<Category, string>;

const PRIORITY_LABEL: Record<Priority, string> = Object.fromEntries(
  PRIORITY_OPTIONS.map((o) => [o.value, o.label])
) as Record<Priority, string>;

const PRIORITY_COLOR: Record<Priority, string> = {
  LOW: "bg-slate-100 text-slate-700",
  MEDIUM: "bg-blue-100 text-blue-700",
  HIGH: "bg-orange-100 text-orange-700",
  CRITICAL: "bg-red-100 text-red-700",
};

export default function AdminCatalogPage() {
  const CATALOG_KEY = "/api/catalog/admin-all";
  const DEPT_KEY = "/api/departments";

  const { data: items, isLoading, error } = useSWR<CatalogItem[]>(CATALOG_KEY, fetcher);
  const { data: deptData } = useSWR<{ data: Department[] }>(DEPT_KEY, fetcher);
  const departments = useMemo(() => deptData?.data ?? [], [deptData]);

  const { toast } = useToast();
  const [showModal, setShowModal] = useState(false);
  const [editItem, setEditItem] = useState<CatalogItem | null>(null);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [busyToggleId, setBusyToggleId] = useState<string | null>(null);
  const [filterActive, setFilterActive] = useState<"all" | "active" | "inactive">("all");

  const modalRef = useRef<HTMLDivElement>(null);
  const addButtonRef = useRef<HTMLButtonElement>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  const filtered = useMemo(() => {
    const list = items ?? [];
    if (filterActive === "active") return list.filter((i) => i.isActive);
    if (filterActive === "inactive") return list.filter((i) => !i.isActive);
    return list;
  }, [items, filterActive]);

  function openAdd() {
    previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setEditItem(null);
    setForm({ ...EMPTY_FORM, departmentId: departments[0]?.id ?? "" });
    setShowModal(true);
  }

  function openEdit(item: CatalogItem) {
    previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setEditItem(item);
    setForm({
      name: item.name,
      slug: item.slug,
      description: item.description ?? "",
      icon: item.icon ?? "",
      category: item.category,
      defaultPriority: item.defaultPriority,
      requiresApproval: item.requiresApproval,
      sortOrder: String(item.sortOrder),
      departmentId: item.departmentId,
    });
    setShowModal(true);
  }

  const closeModal = useCallback(() => {
    setShowModal(false);
    const target = previousFocusRef.current;
    if (target && document.contains(target)) target.focus();
    else addButtonRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!showModal) return;
    nameInputRef.current?.focus();
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") { closeModal(); return; }
      if (e.key !== "Tab" || !modalRef.current) return;
      const focusable = Array.from(
        modalRef.current.querySelectorAll<HTMLElement>(
          "button, [href], input, select, textarea, [tabindex]:not([tabindex='-1'])"
        )
      ).filter((el) => !el.hasAttribute("disabled") && el.getAttribute("aria-hidden") !== "true");
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!first || !last) return;
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [showModal, closeModal]);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!form.name || !form.slug || !form.departmentId) return;
    setSaving(true);
    try {
      const body = {
        name: form.name,
        slug: form.slug,
        description: form.description || undefined,
        icon: form.icon || undefined,
        category: form.category,
        defaultPriority: form.defaultPriority,
        requiresApproval: form.requiresApproval,
        sortOrder: parseInt(form.sortOrder, 10) || 0,
        departmentId: form.departmentId,
      };

      const res = editItem
        ? await fetch(`/api/catalog/${editItem.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify(body),
        })
        : await fetch("/api/catalog", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify(body),
        });

      if (!res.ok) throw new Error(await readErrorMessage(res, editItem ? "Cập nhật thất bại" : "Thêm thất bại"));
      await globalMutate(CATALOG_KEY);
      toast(editItem ? "Đã cập nhật dịch vụ." : "Đã thêm dịch vụ.", "success");
      closeModal();
    } catch (err: any) {
      toast(err.message || "Lỗi không xác định", "error");
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleActive(item: CatalogItem) {
    setBusyToggleId(item.id);
    try {
      const res = await fetch(`/api/catalog/${item.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ isActive: !item.isActive }),
      });
      if (!res.ok) throw new Error(await readErrorMessage(res, "Thay đổi trạng thái thất bại"));
      await globalMutate(CATALOG_KEY);
      toast(item.isActive ? "Đã vô hiệu hoá dịch vụ." : "Đã kích hoạt dịch vụ.", "success");
    } catch (err: any) {
      toast(err.message || "Lỗi không xác định", "error");
    } finally {
      setBusyToggleId(null);
    }
  }

  return (
    <div className="flex flex-col h-full">
      <TopBar title="Danh mục dịch vụ" />
      <div className="flex-1 overflow-auto p-5 space-y-4">

        {/* Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div role="tablist" className="inline-flex rounded-lg border border-border bg-surface p-1">
            {([
              ["all", "Tất cả"],
              ["active", "Đang hoạt động"],
              ["inactive", "Đã tắt"],
            ] as const).map(([value, label]) => (
              <button
                key={value}
                type="button"
                role="tab"
                aria-selected={filterActive === value}
                onClick={() => setFilterActive(value)}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#16315E] focus-visible:ring-offset-2 ${filterActive === value ? "bg-[#16315E] text-white" : "text-muted hover:bg-app"
                  }`}
              >
                {label}
              </button>
            ))}
          </div>
          <button
            ref={addButtonRef}
            type="button"
            onClick={openAdd}
            disabled={showModal}
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-semibold text-white transition-all active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-turquoise focus-visible:ring-offset-2 disabled:opacity-60"
            style={{ background: "#16315E" }}
          >
            <Plus size={14} /> Thêm dịch vụ
          </button>
        </div>

        {/* Table */}
        <div className="bg-surface rounded-xl border border-border overflow-hidden shadow-sm">
          {isLoading ? (
            <div className="flex justify-center py-16"><Spinner /></div>
          ) : error ? (
            <EmptyState title="Không tải được danh mục" description="Vui lòng thử lại." />
          ) : filtered.length === 0 ? (
            <EmptyState
              title="Chưa có dịch vụ nào"
              description="Nhấn «Thêm dịch vụ» để tạo catalog item đầu tiên."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[700px] text-left">
                <caption className="sr-only">Danh sách dịch vụ trong catalog</caption>
                <thead>
                  <tr className="border-b border-border bg-app">
                    <th scope="col" className="px-4 py-3 text-xs font-semibold text-main">Tên dịch vụ</th>
                    <th scope="col" className="px-4 py-3 text-xs font-semibold text-main">Phòng ban</th>
                    <th scope="col" className="px-4 py-3 text-xs font-semibold text-main">Danh mục</th>
                    <th scope="col" className="px-4 py-3 text-xs font-semibold text-main">Ưu tiên mặc định</th>
                    <th scope="col" className="px-3 py-3 text-center text-xs font-semibold text-main">Cần duyệt</th>
                    <th scope="col" className="px-3 py-3 text-center text-xs font-semibold text-main">Trạng thái</th>
                    <th scope="col" className="px-4 py-3 text-right text-xs font-semibold text-main">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {filtered.map((item) => (
                    <tr key={item.id} className={`hover:bg-app/60 transition-colors ${!item.isActive ? "opacity-60" : ""}`}>
                      <td className="px-4 py-3">
                        <p className="text-sm font-semibold text-main">{item.name}</p>
                        <p className="text-xs text-muted font-mono">{item.slug}</p>
                        {item.description && (
                          <p className="text-xs text-muted mt-0.5 line-clamp-1">{item.description}</p>
                        )}
                      </td>
                      <td className="px-4 py-3 text-sm text-main">
                        {item.department?.displayName ?? "—"}
                      </td>
                      <td className="px-4 py-3 text-sm text-main">
                        {CATEGORY_LABEL[item.category]}
                      </td>
                      <td className="px-4 py-3">
                        <span className={`inline-block rounded px-2 py-0.5 text-xs font-semibold ${PRIORITY_COLOR[item.defaultPriority]}`}>
                          {PRIORITY_LABEL[item.defaultPriority]}
                        </span>
                      </td>
                      <td className="px-3 py-3 text-center text-sm text-main">
                        {item.requiresApproval ? "Có" : "—"}
                      </td>
                      <td className="px-3 py-3 text-center">
                        <span className={`inline-block rounded px-2 py-0.5 text-xs font-semibold ${item.isActive ? "bg-emerald-100 text-emerald-700" : "bg-app text-muted"
                          }`}>
                          {item.isActive ? "Hoạt động" : "Tắt"}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="flex justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEdit(item)}
                            aria-label={`Sửa dịch vụ ${item.name}`}
                            className="p-1.5 rounded-lg text-muted hover:bg-app hover:text-main transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-turquoise"
                          >
                            <Pencil size={14} aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleToggleActive(item)}
                            disabled={busyToggleId === item.id}
                            aria-label={item.isActive ? `Vô hiệu hoá ${item.name}` : `Kích hoạt ${item.name}`}
                            title={item.isActive ? "Vô hiệu hoá" : "Kích hoạt"}
                            className="p-1.5 rounded-lg text-muted hover:bg-app disabled:opacity-40 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-turquoise"
                          >
                            {busyToggleId === item.id ? (
                              <Spinner />
                            ) : item.isActive ? (
                              <ToggleRight size={16} className="text-emerald-600" aria-hidden="true" />
                            ) : (
                              <ToggleLeft size={16} aria-hidden="true" />
                            )}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Add / Edit modal */}
      {showModal && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center bg-black/30 backdrop-blur-sm p-4 overflow-auto"
          onClick={(e) => { if (e.target === e.currentTarget) closeModal(); }}
        >
          <div
            ref={modalRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="catalog-modal-title"
            className="relative my-8 bg-surface rounded-2xl w-full max-w-lg"
            style={{ boxShadow: "0 8px 32px rgba(22,49,94,0.18)" }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-6 py-4 border-b border-border">
              <h2 id="catalog-modal-title" className="text-sm font-semibold text-main">
                {editItem ? "Cập nhật dịch vụ" : "Thêm dịch vụ mới"}
              </h2>
              <button
                type="button"
                onClick={closeModal}
                aria-label="Đóng"
                className="rounded text-muted hover:text-main transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-turquoise"
              >
                <X size={16} aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleSave} className="px-6 py-5 space-y-4">
              {/* Name */}
              <div>
                <label htmlFor="cat-name" className="block text-[11px] font-semibold text-muted mb-1">Tên dịch vụ *</label>
                <input
                  id="cat-name"
                  ref={nameInputRef}
                  type="text"
                  required
                  value={form.name}
                  onChange={(e) => {
                    const name = e.target.value;
                    setForm((f) => ({
                      ...f,
                      name,
                      slug: editItem ? f.slug : slugify(name),
                    }));
                  }}
                  placeholder="Cài đặt phần mềm"
                  className={inputClass}
                />
              </div>

              {/* Slug */}
              <div>
                <label htmlFor="cat-slug" className="block text-[11px] font-semibold text-muted mb-1">Slug *</label>
                <input
                  id="cat-slug"
                  type="text"
                  required
                  value={form.slug}
                  onChange={(e) => setForm((f) => ({ ...f, slug: slugify(e.target.value) }))}
                  placeholder="cai-dat-phan-mem"
                  className={inputClass}
                />
              </div>

              {/* Department */}
              <div>
                <label htmlFor="cat-dept" className="block text-[11px] font-semibold text-muted mb-1">Phòng ban *</label>
                <select
                  id="cat-dept"
                  required
                  value={form.departmentId}
                  onChange={(e) => setForm((f) => ({ ...f, departmentId: e.target.value }))}
                  className={inputClass}
                  disabled={Boolean(editItem)}
                >
                  <option value="">— Chọn phòng ban —</option>
                  {departments.map((d) => (
                    <option key={d.id} value={d.id}>{d.displayName}</option>
                  ))}
                </select>
                {editItem && (
                  <p className="text-[10px] text-muted mt-1">Không thể đổi phòng ban sau khi tạo.</p>
                )}
              </div>

              {/* Category + Priority side by side */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="cat-category" className="block text-[11px] font-semibold text-muted mb-1">Danh mục</label>
                  <select
                    id="cat-category"
                    value={form.category}
                    onChange={(e) => setForm((f) => ({ ...f, category: e.target.value as Category }))}
                    className={inputClass}
                  >
                    {CATEGORY_OPTIONS.map((o) => (
                      <option key={o.value} value={o.value}>{o.label}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="cat-priority" className="block text-[11px] font-semibold text-muted mb-1">Ưu tiên mặc định</label>
                  <select
                    id="cat-priority"
                    value={form.defaultPriority}
                    onChange={(e) => setForm((f) => ({ ...f, defaultPriority: e.target.value as Priority }))}
                    className={inputClass}
                  >
                    {PRIORITY_OPTIONS.map((o) => (
                      <option key={o.value} value={o.value}>{o.label}</option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Description */}
              <div>
                <label htmlFor="cat-desc" className="block text-[11px] font-semibold text-muted mb-1">Mô tả</label>
                <textarea
                  id="cat-desc"
                  rows={2}
                  value={form.description}
                  onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
                  placeholder="Mô tả ngắn về dịch vụ này..."
                  className={`${inputClass} resize-none`}
                />
              </div>

              {/* Icon + SortOrder */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="cat-icon" className="block text-[11px] font-semibold text-muted mb-1">Icon (tên lucide)</label>
                  <input
                    id="cat-icon"
                    type="text"
                    value={form.icon}
                    onChange={(e) => setForm((f) => ({ ...f, icon: e.target.value }))}
                    placeholder="Monitor"
                    className={inputClass}
                  />
                </div>
                <div>
                  <label htmlFor="cat-sortorder" className="block text-[11px] font-semibold text-muted mb-1">Thứ tự sắp xếp</label>
                  <input
                    id="cat-sortorder"
                    type="number"
                    min={0}
                    value={form.sortOrder}
                    onChange={(e) => setForm((f) => ({ ...f, sortOrder: e.target.value }))}
                    className={inputClass}
                  />
                </div>
              </div>

              {/* Requires approval toggle */}
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  role="switch"
                  aria-checked={form.requiresApproval}
                  aria-label="Yêu cầu phê duyệt"
                  disabled={saving}
                  onClick={() => setForm((f) => ({ ...f, requiresApproval: !f.requiresApproval }))}
                  className={`relative inline-flex w-9 h-5 rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-turquoise focus-visible:ring-offset-2 disabled:opacity-60 ${form.requiresApproval ? "border-[#087E7A] bg-[#087E7A]" : "border-slate-400 bg-slate-400"
                    }`}
                >
                  <span
                    aria-hidden="true"
                    className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white shadow transition-transform ${form.requiresApproval ? "translate-x-4" : ""
                      }`}
                  />
                </button>
                <span className="text-sm text-main">Yêu cầu phê duyệt</span>
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={closeModal}
                  className="px-4 py-2 rounded-lg text-sm font-medium text-muted hover:bg-app transition-colors"
                >
                  Huỷ
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-lg text-sm font-semibold text-white disabled:opacity-60 active:scale-[0.98] transition-all"
                  style={{ background: "#16315E" }}
                >
                  {saving ? "Đang lưu..." : editItem ? "Lưu thay đổi" : "Thêm dịch vụ"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
