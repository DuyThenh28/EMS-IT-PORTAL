"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import useSWR, { mutate } from "swr";
import { TopBar } from "@/components/layout/TopBar";
import { Skeleton } from "@/components/ui/Skeleton";
import { useToast } from "@/components/ui/Toast";
import { Modal } from "@/components/ui/Modal";
import { fetcher, responseErrorMessage, readResponseBody } from "@/lib/fetcher";
import { ChevronLeft, ChevronRight, Plus, Trash2, X, RotateCcw, Building2 } from "lucide-react";
import type { Department } from "@/types";

interface Holiday {
  id: string;
  name: string;
  date: string;
  isRecurring: boolean;
  departmentId: string | null;
  department?: { id: string; displayName: string } | null;
}

const MONTH_NAMES = [
  "Tháng 1", "Tháng 2", "Tháng 3", "Tháng 4",
  "Tháng 5", "Tháng 6", "Tháng 7", "Tháng 8",
  "Tháng 9", "Tháng 10", "Tháng 11", "Tháng 12",
];

const inputClass =
  "w-full px-3 py-2 text-sm border border-border rounded-lg bg-surface text-main outline-none focus:border-turquoise focus:ring-2 focus:ring-turquoise/15";

async function readErrorMessage(res: Response, fallback: string) {
  return responseErrorMessage(await readResponseBody(res), res.status, fallback);
}

export default function AdminHolidaysPage() {
  const currentYear = new Date().getFullYear();
  const [year, setYear] = useState(currentYear);

  const { data: holidays = [], isLoading } = useSWR<Holiday[]>(
    `/api/holidays?year=${year}`,
    fetcher,
  );
  const { data: deptData } = useSWR<{ data: Department[] }>("/api/departments", fetcher);
  const departments = useMemo(() => deptData?.data ?? [], [deptData]);
  const departmentById = useMemo(() => new Map(departments.map((d) => [d.id, d.displayName])), [departments]);
  const { toast } = useToast();

  const [showModal, setShowModal] = useState(false);
  const [form, setForm] = useState({
    name: "",
    date: "",
    isRecurring: false,
    departmentId: "",
  });
  const [saving, setSaving] = useState(false);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const addButtonRef = useRef<HTMLButtonElement>(null);
  const modalRef = useRef<HTMLDivElement>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const deleteConfirmButtonRef = useRef<HTMLButtonElement>(null);

  function resetForm() {
    setForm({ name: "", date: "", isRecurring: false, departmentId: "" });
  }

  const closeModal = useCallback(() => {
    setShowModal(false);
    const target = previousFocusRef.current;
    if (target && document.contains(target)) target.focus();
    else addButtonRef.current?.focus();
  }, []);

  function openModal() {
    previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    resetForm();
    setShowModal(true);
  }

  useEffect(() => {
    if (!showModal) return;
    nameInputRef.current?.focus();
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        closeModal();
        return;
      }
      if (e.key !== "Tab" || !modalRef.current) return;
      const focusable = Array.from(modalRef.current.querySelectorAll<HTMLElement>(
        'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
      )).filter(el => !el.hasAttribute("disabled") && el.getAttribute("aria-hidden") !== "true" && !el.closest("[inert]") && el.getClientRects().length > 0);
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
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [showModal, closeModal]);

  useEffect(() => {
    if (deleteId) deleteConfirmButtonRef.current?.focus();
  }, [deleteId]);

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    if (!form.name || !form.date) return;
    setSaving(true);
    try {
      const body: Record<string, unknown> = {
        name: form.name,
        date: form.date,
        isRecurring: form.isRecurring,
      };
      if (form.departmentId) body.departmentId = form.departmentId;
      const res = await fetch("/api/holidays", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(body),
      });
      if (!res.ok) throw new Error(await readErrorMessage(res, "Thêm thất bại"));
      await mutate(`/api/holidays?year=${year}`);
      toast("Đã thêm ngày lễ.", "success");
      closeModal();
      resetForm();
    } catch (err: any) {
      toast(err.message || "Thêm thất bại.", "error");
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id: string) {
    setDeleting(true);
    try {
      const res = await fetch(`/api/holidays/${id}`, {
        method: "DELETE",
        credentials: "include",
      });
      if (!res.ok) throw new Error(await readErrorMessage(res, "Xóa thất bại"));
      await mutate(`/api/holidays?year=${year}`);
      toast("Đã xóa ngày lễ.", "success");
      setDeleteId(null);
    } catch (err: any) {
      toast(err.message || "Xóa thất bại.", "error");
    } finally {
      setDeleting(false);
    }
  }

  const grouped = MONTH_NAMES.reduce<Record<number, Holiday[]>>((acc, _, i) => {
    acc[i + 1] = holidays.filter((h) => new Date(h.date).getUTCMonth() + 1 === i + 1);
    return acc;
  }, {});

  const formatDay = (dateStr: string) => {
    const d = new Date(dateStr);
    return d.toLocaleDateString("vi-VN", { weekday: "short", day: "2-digit", month: "2-digit", timeZone: "UTC" });
  };

  return (
    <div className="flex flex-col h-full">
      <TopBar title="Lịch ngày lễ" />
      <div className="flex-1 overflow-auto p-6 space-y-4">

        {/* Main card */}
        <div
          className="bg-surface rounded-xl overflow-hidden border border-border shadow-card" style={{ boxShadow: "0 1px 3px rgba(22,49,94,0.06), 0 4px 16px rgba(22,49,94,0.04)" }}
        >
          {/* Header */}
          <div className="px-5 py-3.5 border-b border-border flex items-center justify-between">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setYear((y) => y - 1)}
                aria-label="Xem năm trước"
                className="p-1.5 rounded-lg text-muted hover:bg-app hover:text-muted transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-turquoise focus-visible:ring-offset-2"
              >
                <ChevronLeft size={16} />
              </button>
              <span className="text-sm font-semibold text-main tabular w-14 text-center">{year}</span>
              <button
                type="button"
                onClick={() => setYear((y) => y + 1)}
                aria-label="Xem năm sau"
                className="p-1.5 rounded-lg text-muted hover:bg-app hover:text-muted transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-turquoise focus-visible:ring-offset-2"
              >
                <ChevronRight size={16} />
              </button>
            </div>
            <button
              ref={addButtonRef}
              onClick={openModal}
              tabIndex={showModal ? -1 : undefined}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-semibold text-white transition-all active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-turquoise focus-visible:ring-offset-2"
              style={{ background: "#111827" }}
            >
              <Plus size={13} /> Thêm ngày lễ
            </button>
          </div>

          {isLoading ? (
            <div className="p-5 space-y-3">
              {Array.from({ length: 4 }).map((_, i) => (
                <Skeleton key={i} className="h-10 w-full rounded-lg" />
              ))}
            </div>
          ) : (
            <div className="divide-y divide-border">
              {MONTH_NAMES.map((monthName, idx) => {
                const month = idx + 1;
                const items = grouped[month] ?? [];
                if (items.length === 0) return null;
                return (
                  <div key={month}>
                    <div className="px-5 py-2 bg-app/60">
                      <span className="text-xs font-semibold text-main uppercase tracking-wide">
                        {monthName} {year}
                      </span>
                    </div>
                    <div className="divide-y divide-border/60">
                      {items.map((holiday) => (
                        <div
                          key={holiday.id}
                          className="px-5 py-3 flex items-center justify-between hover:bg-app/60 transition-colors"
                        >
                          <div className="flex items-center gap-3">
                            <span className="text-xs text-muted font-mono tabular min-w-[8rem] sm:min-w-[9rem] flex-shrink-0">
                              {formatDay(holiday.date)}
                            </span>
                            <span className="text-sm font-medium text-main">{holiday.name}</span>
                            {holiday.isRecurring && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold bg-green-100 text-green-800">
                                <RotateCcw size={9} /> Hàng năm
                              </span>
                            )}
                            {holiday.departmentId && departmentById.get(holiday.departmentId) && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium bg-app text-main">
                                <Building2 size={9} /> {departmentById.get(holiday.departmentId)}
                              </span>
                            )}
                          </div>
                          <button
                            onClick={() => setDeleteId(holiday.id)}
                            disabled={Boolean(deleteId) || deleting}
                            aria-label={`Xóa ngày lễ ${holiday.name}`}
                            className="p-1.5 rounded-lg text-muted hover:bg-red-50 hover:text-red-500 disabled:opacity-40 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400 focus-visible:ring-offset-2"
                          >
                            <Trash2 size={14} aria-hidden="true" focusable="false" />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
              {holidays.length === 0 && (
                <div className="px-5 py-12 text-center text-sm text-muted">
                  Chưa có ngày lễ nào trong năm {year}.
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      <Modal
        open={Boolean(deleteId)}
        onClose={() => { if (!deleting) setDeleteId(null); }}
        title="Xác nhận xóa ngày lễ"
      >
        <div className="p-4 space-y-4">
          <p className="text-sm text-red-700">Hành động không thể hoàn tác.</p>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setDeleteId(null)}
              disabled={deleting}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-app text-main hover:bg-app disabled:opacity-60 transition-colors"
            >
              Huỷ
            </button>
            <button
              ref={deleteConfirmButtonRef}
              type="button"
              onClick={() => { if (deleteId) void handleDelete(deleteId); }}
              disabled={deleting}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-red-600 text-white hover:bg-red-700 disabled:opacity-60 transition-colors"
            >
              {deleting ? "Đang xóa..." : "Xóa"}
            </button>
          </div>
        </div>
      </Modal>

      {/* Modal */}
      {showModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 backdrop-blur-sm p-4"
          onClick={(event) => {
            if (event.target === event.currentTarget) closeModal();
          }}
        >
          <div
            ref={modalRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="holiday-modal-title"
            aria-describedby="holiday-modal-desc"
            className="bg-surface rounded-2xl w-full max-w-md"
            style={{ boxShadow: "0 8px 32px rgba(22,49,94,0.18)" }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-6 py-4 border-b border-border">
              <h2 id="holiday-modal-title" className="text-sm font-semibold text-main">Thêm ngày lễ</h2>
              <p id="holiday-modal-desc" className="sr-only">Nhập tên, ngày và phạm vi áp dụng cho ngày lễ.</p>
              <button
                type="button"
                onClick={closeModal}
                className="rounded text-muted hover:text-muted transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-turquoise focus-visible:ring-offset-2"
              >
                <X size={16} aria-hidden="true" focusable="false" />
                <span className="sr-only">Đóng modal thêm ngày lễ</span>
              </button>
            </div>
            <form onSubmit={handleAdd} className="px-6 py-5 space-y-4">
              <div>
                <label htmlFor="holiday-name" className="block text-[11px] font-semibold text-muted mb-1">Tên ngày lễ *</label>
                <input
                  id="holiday-name"
                  ref={nameInputRef}
                  type="text"
                  value={form.name}
                  onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                  placeholder="Tết Nguyên Đán"
                  required
                  className={inputClass}
                />
              </div>
              <div>
                <label htmlFor="holiday-date" className="block text-[11px] font-semibold text-muted mb-1">Ngày *</label>
                <input
                  id="holiday-date"
                  type="date"
                  value={form.date}
                  onChange={(e) => setForm((f) => ({ ...f, date: e.target.value }))}
                  required
                  className={inputClass}
                />
              </div>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  role="switch"
                  aria-checked={form.isRecurring}
                  aria-labelledby="holiday-recurring-label"
                  aria-label="Lặp lại hàng năm"
                  aria-describedby="holiday-recurring-status"
                  aria-disabled={saving}
                  disabled={saving}
                  onClick={() => setForm((f) => ({ ...f, isRecurring: !f.isRecurring }))}
                  className={`relative inline-flex w-9 h-5 rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-turquoise focus-visible:ring-offset-2 disabled:cursor-wait disabled:opacity-60 ${
                    form.isRecurring ? "border-[#087E7A] bg-[#087E7A]" : "border-slate-600 bg-slate-500"
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white shadow transition-transform ${
                      form.isRecurring ? "translate-x-4" : ""
                    }`}
                  />
                </button>
                <span id="holiday-recurring-label" className="text-sm text-main">Lặp lại hàng năm</span>
                <span id="holiday-recurring-status" aria-live="polite" aria-atomic="true" className="sr-only">{form.isRecurring ? "Đang bật" : "Đang tắt"}</span>
              </div>
              <div>
                <label htmlFor="holiday-department" className="block text-[11px] font-semibold text-muted mb-1">Phòng ban (tuỳ chọn)</label>
                <select
                  id="holiday-department"
                  value={form.departmentId}
                  onChange={(e) => setForm((f) => ({ ...f, departmentId: e.target.value }))}
                  className={inputClass}
                >
                  <option value="">— Toàn công ty —</option>
                  {departments.map((d) => (
                    <option key={d.id} value={d.id}>{d.displayName}</option>
                  ))}
                </select>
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
                  style={{ background: "#111827" }}
                >
                  {saving ? "Đang lưu..." : "Thêm ngày lễ"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
