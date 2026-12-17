"use client";
import { useEffect, useRef, useState } from "react";
import useSWR, { mutate } from "swr";
import { TopBar } from "@/components/layout/TopBar";
import { Skeleton } from "@/components/ui/Skeleton";
import { useToast } from "@/components/ui/Toast";
import { Modal } from "@/components/ui/Modal";
import { fetcher } from "@/lib/fetcher";
import { Plus, Trash2, X, Play, ChevronDown } from "lucide-react";

type ReportType = "INCIDENT_SUMMARY" | "SLA_PERFORMANCE" | "ASSET_INVENTORY" | "CSAT_SUMMARY";
type Frequency = "DAILY" | "WEEKLY" | "MONTHLY";

const REPORT_TYPE_LABELS: Record<ReportType, string> = {
  INCIDENT_SUMMARY: "Tổng hợp sự cố",
  SLA_PERFORMANCE: "Hiệu suất SLA",
  ASSET_INVENTORY: "Kiểm kê tài sản",
  CSAT_SUMMARY: "Tổng hợp CSAT",
};

const FREQUENCY_LABELS: Record<Frequency, string> = {
  DAILY: "Hàng ngày",
  WEEKLY: "Hàng tuần",
  MONTHLY: "Hàng tháng",
};

const DAY_OF_WEEK_LABELS: Record<number, string> = {
  0: "Chủ nhật",
  1: "Thứ Hai",
  2: "Thứ Ba",
  3: "Thứ Tư",
  4: "Thứ Năm",
  5: "Thứ Sáu",
  6: "Thứ Bảy",
};

interface ReportSchedule {
  id: string;
  name: string;
  reportType: ReportType;
  frequency: Frequency;
  dayOfWeek: number | null;
  dayOfMonth: number | null;
  hour: number;
  recipients: string[];
  isActive: boolean;
  nextRunAt: string | null;
  lastRunAt: string | null;
  createdAt: string;
}

const TH = "text-left px-4 py-2.5 text-[11px] font-semibold text-muted";

const inputClass =
  "w-full px-3 py-2 text-sm border border-border rounded-lg bg-surface text-main outline-none focus:border-turquoise focus:ring-2 focus:ring-turquoise/15";

export default function AdminReportSchedulesPage() {
  const { data: schedules = [], error: schedulesError, isLoading } = useSWR<ReportSchedule[]>(
    "/api/report-schedules",
    fetcher,
  );
  const { toast } = useToast();

  const [showModal, setShowModal] = useState(false);
  const [form, setForm] = useState({
    name: "",
    reportType: "INCIDENT_SUMMARY" as ReportType,
    frequency: "WEEKLY" as Frequency,
    dayOfWeek: 1,
    dayOfMonth: 1,
    hour: 8,
    recipients: "",
    isActive: true,
  });
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ReportSchedule | null>(null);
  const [toggling, setToggling] = useState<string | null>(null);
  const [running, setRunning] = useState<string | null>(null);
  const [toggleAnnouncement, setToggleAnnouncement] = useState("");
  const modalRef = useRef<HTMLDivElement>(null);
  const modalOverlayRef = useRef<HTMLDivElement>(null);
  const pageContentRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const deleteInFlightRef = useRef(false);

  useEffect(() => {
    const pageContent = pageContentRef.current;
    const hiddenSiblings: Array<{ element: HTMLElement; ariaHidden: string | null; inert: boolean }> = [];
    const restoreHiddenSiblings = () => {
      for (const { element, ariaHidden, inert } of hiddenSiblings) {
        if (ariaHidden === null) element.removeAttribute("aria-hidden");
        else element.setAttribute("aria-hidden", ariaHidden);
        if (!inert) element.removeAttribute("inert");
      }
      hiddenSiblings.length = 0;
    };

    if (!showModal) {
      pageContent?.removeAttribute("inert");
      pageContent?.removeAttribute("aria-hidden");
      document.body.style.overflow = "";
      previousFocusRef.current?.focus();
      return;
    }
    const overlay = modalOverlayRef.current;
    if (overlay?.parentElement) {
      for (const child of Array.from(overlay.parentElement.children)) {
        if (child === overlay || !(child instanceof HTMLElement)) continue;
        hiddenSiblings.push({
          element: child,
          ariaHidden: child.getAttribute("aria-hidden"),
          inert: child.hasAttribute("inert"),
        });
        child.setAttribute("aria-hidden", "true");
        child.setAttribute("inert", "");
      }
    }
    pageContent?.setAttribute("inert", "");
    pageContent?.setAttribute("aria-hidden", "true");
    document.body.style.overflow = "hidden";
    closeButtonRef.current?.focus();
    const onEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setShowModal(false);
    };
    const onFocusIn = (event: FocusEvent) => {
      if (modalRef.current && event.target instanceof Node && !modalRef.current.contains(event.target)) {
        event.stopPropagation();
        closeButtonRef.current?.focus();
      }
    };
    document.addEventListener("keydown", onEscape);
    document.addEventListener("focusin", onFocusIn);
    return () => {
      document.removeEventListener("keydown", onEscape);
      document.removeEventListener("focusin", onFocusIn);
      restoreHiddenSiblings();
      pageContent?.removeAttribute("inert");
      pageContent?.removeAttribute("aria-hidden");
      document.body.style.overflow = "";
    };
  }, [showModal]);

  function resetForm() {
    setForm({
      name: "",
      reportType: "INCIDENT_SUMMARY",
      frequency: "WEEKLY",
      dayOfWeek: 1,
      dayOfMonth: 1,
      hour: 8,
      recipients: "",
      isActive: true,
    });
  }

  function openCreateModal(trigger: HTMLElement) {
    previousFocusRef.current = trigger;
    resetForm();
    setShowModal(true);
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    if (!form.name || !form.recipients.trim()) return;
    setSaving(true);
    try {
      const recipients = form.recipients
        .split("\n")
        .map((s) => s.trim())
        .filter(Boolean);
      const body: Record<string, unknown> = {
        name: form.name,
        reportType: form.reportType,
        frequency: form.frequency,
        hour: form.hour,
        recipients,
        isActive: form.isActive,
      };
      if (form.frequency === "WEEKLY") body.dayOfWeek = form.dayOfWeek;
      if (form.frequency === "MONTHLY") body.dayOfMonth = form.dayOfMonth;

      const res = await fetch("/api/report-schedules", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(body),
      });
      if (!res.ok) throw new Error((await res.json()).error || "Tạo thất bại");
      await mutate("/api/report-schedules");
      toast("Đã tạo lịch báo cáo.", "success");
      setShowModal(false);
      resetForm();
    } catch (err: any) {
      toast(err.message || "Tạo thất bại.", "error");
    } finally {
      setSaving(false);
    }
  }

  async function handleToggle(schedule: ReportSchedule) {
    setToggling(schedule.id);
    try {
      const res = await fetch(`/api/report-schedules/${schedule.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ isActive: !schedule.isActive }),
      });
      if (!res.ok) throw new Error((await res.json()).error || "Cập nhật thất bại");
      await mutate("/api/report-schedules");
      setToggleAnnouncement(`Lịch ${schedule.name} đã ${schedule.isActive ? "tắt" : "bật"}.`);
    } catch (err: any) {
      toast(err.message || "Cập nhật thất bại.", "error");
    } finally {
      setToggling(null);
    }
  }

  async function handleDelete(id: string) {
    if (deleteInFlightRef.current) return;
    deleteInFlightRef.current = true;
    setDeleting(id);
    try {
      const res = await fetch(`/api/report-schedules/${id}`, {
        method: "DELETE",
        credentials: "include",
      });
      if (!res.ok) throw new Error((await res.json()).error || "Xóa thất bại");
      await mutate("/api/report-schedules");
      toast("Đã xóa lịch báo cáo.", "success");
    } catch (err: any) {
      toast(err.message || "Xóa thất bại.", "error");
    } finally {
      deleteInFlightRef.current = false;
      setDeleting(null);
    }
  }

  async function handleRunNow(schedule: ReportSchedule) {
    setRunning(schedule.id);
    try {
      const res = await fetch("/api/report-schedules/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ reportType: schedule.reportType }),
      });
      if (!res.ok) {
        const errorBody = await res.json().catch(() => ({}));
        throw new Error(errorBody.error || "Chạy thất bại");
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${schedule.reportType.toLowerCase()}-${Date.now()}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast("Báo cáo đã tải xuống.", "success");
    } catch (err: any) {
      toast(err.message || "Chạy báo cáo thất bại.", "error");
    } finally {
      setRunning(null);
    }
  }

  const formatDate = (s: string | null) =>
    s
      ? new Date(s).toLocaleDateString("vi-VN", {
          day: "2-digit",
          month: "2-digit",
          year: "numeric",
          hour: "2-digit",
          minute: "2-digit",
        })
      : "—";

  const frequencyDisplay = (s: ReportSchedule) => {
    if (s.frequency === "DAILY") return "Hàng ngày";
    if (s.frequency === "WEEKLY" && s.dayOfWeek != null)
      return `Hàng tuần (${DAY_OF_WEEK_LABELS[s.dayOfWeek]})`;
    if (s.frequency === "MONTHLY" && s.dayOfMonth != null)
      return `Hàng tháng (ngày ${s.dayOfMonth})`;
    return FREQUENCY_LABELS[s.frequency];
  };

  function trapModalFocus(event: React.KeyboardEvent<HTMLDivElement>) {
    if (event.key !== "Tab" || !modalRef.current) return;
    const focusable = Array.from(
      modalRef.current.querySelectorAll<HTMLElement>(
        'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
      )
    ).filter((el) => !el.hasAttribute("disabled") && el.getAttribute("aria-hidden") !== "true" && el.getClientRects().length > 0);
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (!first || !last) {
      event.preventDefault();
      modalRef.current.focus();
      return;
    }
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  return (
    <div className="flex flex-col h-full">
      <div ref={pageContentRef} className="flex flex-col h-full min-h-0">
        <TopBar title="Lịch báo cáo" />
        <div className="flex-1 overflow-auto p-6 space-y-4">
        {/* Table card */}
        <div
          className="bg-surface rounded-xl overflow-hidden border border-border shadow-card" style={{ boxShadow: "0 1px 3px rgba(22,49,94,0.06), 0 4px 16px rgba(22,49,94,0.04)" }}
        >
          <span className="sr-only" role="status" aria-live="polite" aria-atomic="true">{toggleAnnouncement}</span>
          <div className="px-5 py-3.5 border-b border-border flex items-center justify-between">
            <p className="text-sm font-medium text-muted">
              Lịch báo cáo <span className="ml-1 text-xs text-muted tabular">({schedules.length})</span>
            </p>
            <button
              type="button"
              onClick={(event) => openCreateModal(event.currentTarget)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-white bg-[#0B1F3B] transition-all active:scale-[0.97] focus:outline-none focus:ring-2 focus:ring-white focus:ring-offset-2 focus:ring-offset-[#0B1F3B] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#0B1F3B] focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#0B1F3B]"
            >
              <Plus size={13} /> Tạo lịch báo cáo
            </button>
          </div>

          {schedulesError ? (
            <div role="alert" className="m-5 rounded-lg border border-red-100 bg-red-50 p-4 text-sm text-red-700">
              <p>Không tải được lịch báo cáo.</p>
              <button
                type="button"
                onClick={() => mutate("/api/report-schedules")}
                className="mt-2 text-xs font-semibold underline"
              >
                Thử lại
              </button>
            </div>
          ) : isLoading ? (
            <div className="p-5 space-y-3">
              {Array.from({ length: 3 }).map((_, i) => (
                <Skeleton key={i} className="h-10 w-full rounded-lg" />
              ))}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <caption className="sr-only">Danh sách lịch báo cáo</caption>
                <thead>
                  <tr className="border-b border-border bg-app/60">
                    <th scope="col" className={TH}>Tên</th>
                    <th scope="col" className={TH}>Loại báo cáo</th>
                    <th scope="col" className={TH}>Tần suất</th>
                    <th scope="col" className={TH}>Người nhận</th>
                    <th scope="col" className={TH}>Lần tiếp theo</th>
                    <th scope="col" className={TH}>Lần cuối</th>
                    <th scope="col" className={TH}>Hoạt động</th>
                    <th scope="col" className="px-4 py-2.5 w-24">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {schedules.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="px-5 py-10 text-center text-sm text-muted">
                        Chưa có lịch báo cáo nào.
                      </td>
                    </tr>
                  ) : (
                    schedules.map((schedule) => (
                      <tr key={schedule.id} className="hover:bg-app/60 transition-colors duration-100">
                        <th id={`schedule-name-${schedule.id}`} scope="row" className="px-4 py-3 text-left font-medium text-main">{schedule.name}</th>
                        <td className="px-4 py-3">
                          <span className="px-2 py-0.5 rounded-md text-xs font-medium bg-app text-main">
                            {REPORT_TYPE_LABELS[schedule.reportType]}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-xs text-muted">{frequencyDisplay(schedule)}</td>
                        <td className="px-4 py-3 text-xs text-muted">
                          {schedule.recipients.length > 0 ? (
                            <span className="block max-w-xs break-all leading-relaxed">
                              {schedule.recipients.join(", ")}
                            </span>
                          ) : (
                            <span className="text-muted">—</span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-xs text-main tabular">{formatDate(schedule.nextRunAt)}</td>
                        <td className="px-4 py-3 text-xs text-main tabular">{formatDate(schedule.lastRunAt)}</td>
                        <td className="px-4 py-3">
                          <div className="inline-flex items-center gap-2">
                            <input
                              id={`schedule-active-${schedule.id}`}
                              type="checkbox"
                              checked={schedule.isActive}
                              disabled={toggling === schedule.id}
                              onChange={() => handleToggle(schedule)}
                              aria-labelledby={`schedule-active-label-${schedule.id} schedule-name-${schedule.id}`}
                              aria-describedby={`schedule-switch-status-${schedule.id}`}
                              className="h-5 w-5 accent-[#087E7A] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0B1F3B] focus-visible:ring-offset-2 disabled:cursor-wait disabled:opacity-60"
                            />
                            <span id={`schedule-active-label-${schedule.id}`} className="sr-only">
                              Kích hoạt lịch {schedule.name}
                            </span>
                            <span id={`schedule-switch-status-${schedule.id}`} className="text-xs font-medium text-main">
                              {schedule.isActive ? "Đang bật" : "Đang tắt"}
                            </span>
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-2 justify-end">
                            <button
                              type="button"
                              onClick={() => handleRunNow(schedule)}
                              disabled={running === schedule.id}
                              aria-label={`Chạy báo cáo ${schedule.name} ngay`}
                              className="h-11 min-w-20 inline-flex items-center justify-center gap-1.5 rounded-lg px-3 text-main hover:bg-turquoise/10 hover:text-[#0B1F3B] transition-colors disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-turquoise focus-visible:ring-offset-2"
                            >
                              <Play size={17} />
                              <span className="text-xs font-semibold">Chạy</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(schedule)}
                              disabled={deleting === schedule.id}
                              aria-label={`Xóa lịch báo cáo ${schedule.name}`}
                              className="h-11 min-w-20 inline-flex items-center justify-center gap-1.5 rounded-lg px-3 text-main hover:bg-red-100 hover:text-red-700 transition-colors disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-600 focus-visible:ring-offset-2"
                            >
                              <Trash2 size={17} />
                              <span className="text-xs font-semibold">Xóa</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>
        </div>
      </div>

      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => { if (!deleting) setDeleteTarget(null); }}
        title="Xóa lịch báo cáo"
      >
        <div className="p-4 space-y-4">
          <p className="text-sm text-main">
            Xóa lịch báo cáo <span className="font-semibold">{deleteTarget?.name}</span>? Hành động không thể hoàn tác.
          </p>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setDeleteTarget(null)}
              disabled={Boolean(deleting)}
              className="px-4 py-2 rounded-lg text-sm font-medium text-muted hover:bg-app disabled:opacity-60 transition-colors"
            >
              Huỷ
            </button>
            <button
              type="button"
              onClick={async () => {
                if (!deleteTarget) return;
                await handleDelete(deleteTarget.id);
                setDeleteTarget(null);
              }}
              disabled={Boolean(deleting)}
              className="px-4 py-2 rounded-lg text-sm font-semibold text-white bg-red-600 hover:bg-red-700 disabled:opacity-60 transition-colors"
            >
              {deleting ? "Đang xóa..." : "Xóa"}
            </button>
          </div>
        </div>
      </Modal>

      {/* Modal */}
      {showModal && (
        <div
          ref={modalOverlayRef}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4"
          onClick={(event) => {
            if (event.target === event.currentTarget) setShowModal(false);
          }}
        >
          <div
            ref={modalRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="report-schedule-modal-title"
            aria-describedby="report-schedule-modal-description"
            tabIndex={-1}
            onKeyDown={trapModalFocus}
            className="bg-surface rounded-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto"
            style={{ boxShadow: "0 8px 32px rgba(22,49,94,0.18)" }}
          >
            <div className="flex items-center justify-between px-6 py-4 border-b border-border sticky top-0 bg-surface z-10">
              <h2 id="report-schedule-modal-title" className="text-sm font-semibold text-main">Tạo lịch báo cáo</h2>
              <button
                ref={closeButtonRef}
                type="button"
                onClick={() => setShowModal(false)}
                aria-label="Đóng hộp thoại tạo lịch báo cáo"
                className="text-muted hover:text-muted transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-turquoise focus-visible:ring-offset-2"
              >
                <X size={16} />
              </button>
            </div>
            <form onSubmit={handleCreate} className="px-6 py-5 space-y-4">
              <p id="report-schedule-modal-description" className="sr-only">Nhấn Escape hoặc nút đóng để thoát hộp thoại.</p>
              <div>
                <label htmlFor="schedule-name" className="block text-[11px] font-semibold text-muted mb-1">Tên *</label>
                <input
                  id="schedule-name"
                  type="text"
                  value={form.name}
                  onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                  placeholder="Báo cáo SLA tuần"
                  required
                  className={inputClass}
                />
              </div>

              <div>
                <label htmlFor="schedule-report-type" className="block text-[11px] font-semibold text-muted mb-1">Loại báo cáo *</label>
                <div className="relative">
                  <select
                    id="schedule-report-type"
                    value={form.reportType}
                    onChange={(e) => setForm((f) => ({ ...f, reportType: e.target.value as ReportType }))}
                    className={inputClass + " appearance-none pr-8"}
                  >
                    {(Object.keys(REPORT_TYPE_LABELS) as ReportType[]).map((t) => (
                      <option key={t} value={t}>{REPORT_TYPE_LABELS[t]}</option>
                    ))}
                  </select>
                  <ChevronDown size={13} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted pointer-events-none" />
                </div>
              </div>

              <div>
                <label htmlFor="schedule-frequency" className="block text-[11px] font-semibold text-muted mb-1">Tần suất *</label>
                <div className="relative">
                  <select
                    id="schedule-frequency"
                    value={form.frequency}
                    onChange={(e) => setForm((f) => ({ ...f, frequency: e.target.value as Frequency }))}
                    className={inputClass + " appearance-none pr-8"}
                  >
                    {(Object.keys(FREQUENCY_LABELS) as Frequency[]).map((f) => (
                      <option key={f} value={f}>{FREQUENCY_LABELS[f]}</option>
                    ))}
                  </select>
                  <ChevronDown size={13} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted pointer-events-none" />
                </div>
              </div>

              {form.frequency === "WEEKLY" && (
                <div>
                  <label htmlFor="schedule-day-of-week" className="block text-[11px] font-semibold text-muted mb-1">Ngày trong tuần</label>
                  <div className="relative">
                    <select
                      id="schedule-day-of-week"
                      value={form.dayOfWeek}
                      onChange={(e) => setForm((f) => ({ ...f, dayOfWeek: Number(e.target.value) }))}
                      className={inputClass + " appearance-none pr-8"}
                    >
                      {Object.entries(DAY_OF_WEEK_LABELS).map(([v, label]) => (
                        <option key={v} value={v}>{label}</option>
                      ))}
                    </select>
                    <ChevronDown size={13} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted pointer-events-none" />
                  </div>
                </div>
              )}

              {form.frequency === "MONTHLY" && (
                <div>
                  <label htmlFor="schedule-day-of-month" className="block text-[11px] font-semibold text-muted mb-1">Ngày trong tháng (1–28)</label>
                  <input
                    id="schedule-day-of-month"
                    type="number"
                    min={1}
                    max={28}
                    value={form.dayOfMonth}
                    onChange={(e) => setForm((f) => ({ ...f, dayOfMonth: Number(e.target.value) }))}
                    className={inputClass}
                  />
                </div>
              )}

              <div>
                <label htmlFor="schedule-hour" className="block text-[11px] font-semibold text-muted mb-1">Giờ gửi (0–23)</label>
                <input
                  id="schedule-hour"
                  type="number"
                  min={0}
                  max={23}
                  value={form.hour}
                  onChange={(e) => setForm((f) => ({ ...f, hour: Number(e.target.value) }))}
                  className={inputClass}
                />
              </div>

              <div>
                <label htmlFor="schedule-recipients" className="block text-[11px] font-semibold text-muted mb-1">Người nhận * (mỗi email một dòng)</label>
                <textarea
                  id="schedule-recipients"
                  rows={3}
                  value={form.recipients}
                  onChange={(e) => setForm((f) => ({ ...f, recipients: e.target.value }))}
                  placeholder={"a@company.vn\nb@company.vn"}
                  required
                  className={inputClass + " resize-none"}
                />
              </div>

              <div className="flex items-center gap-3">
                <div className="inline-flex items-center gap-3">
                  <input
                    id="schedule-active-toggle"
                    type="checkbox"
                    checked={form.isActive}
                    disabled={saving}
                    onChange={() => setForm((f) => ({ ...f, isActive: !f.isActive }))}
                    aria-labelledby="schedule-active-label"
                    aria-describedby="schedule-active-button-label schedule-active-status"
                    className="h-5 w-5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0B1F3B] focus-visible:ring-offset-2 disabled:cursor-wait"
                  />
                  <span id="schedule-active-button-label" className="text-sm text-main">{form.isActive ? "Đang bật" : "Đang tắt"}</span>
                  <label id="schedule-active-label" htmlFor="schedule-active-toggle" className="text-sm text-main">Kích hoạt ngay</label>
                  <span id="schedule-active-status" aria-live="polite" aria-atomic="true" className="sr-only">
                    Lịch báo cáo mới {form.isActive ? "đang bật" : "đang tắt"}
                  </span>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="px-4 py-2 rounded-lg text-sm font-medium text-muted hover:bg-app transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 focus-visible:ring-offset-2"
                >
                  Huỷ
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-lg text-sm font-semibold text-white bg-[#0B1F3B] disabled:opacity-60 active:scale-[0.98] transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-turquoise focus-visible:ring-offset-2"
                >
                  {saving ? "Đang tạo..." : "Tạo lịch"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
