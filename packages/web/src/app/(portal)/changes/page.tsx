"use client";
import { useMemo, useState } from "react";
import useSWR from "swr";
import { useSession } from "next-auth/react";
import { TopBar } from "@/components/layout/TopBar";
import { Spinner } from "@/components/ui/Spinner";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { EmptyState } from "@/components/ui/EmptyState";
import { useToast } from "@/components/ui/Toast";
import { cn, formatDateOnly } from "@/lib/utils";
import { Plus, CheckCircle2, XCircle } from "lucide-react";

interface CabReview {
  reviewerId: string;
  reviewer: { id: string; name: string; email: string };
  decision: "APPROVED" | "REJECTED" | null;
  comment: string | null;
  decidedAt: string | null;
}

interface ChangeRequest {
  id: string;
  title: string;
  riskLevel: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
  status: "DRAFT" | "RFC" | "PENDING_CAB" | "APPROVED" | "IN_PROGRESS" | "DONE" | "REJECTED";
  requestedBy: { id: string; name: string } | null;
  createdAt: string;
  description: string | null;
  impact: string | null;
  rollbackPlan: string | null;
  changeWindowStart: string | null;
  changeWindowEnd: string | null;
  cabReviews?: CabReview[];
}

interface CalendarChange {
  id: string;
  title: string;
  riskLevel: ChangeRequest["riskLevel"];
  status: ChangeRequest["status"];
  changeWindowStart: string;
  changeWindowEnd: string;
  requestedBy: { id: string; name: string } | null;
  assignee: { id: string; name: string } | null;
  _count: { linkedRequests: number };
}

const fetcher = async (url: string) => {
  const r = await fetch(url, { credentials: "include" });
  if (!r.ok) throw new Error((await r.json().catch(() => null))?.error ?? `HTTP ${r.status}`);
  return r.json();
};

const STATUS_BADGE: Record<string, string> = {
  DRAFT:       "bg-muted/10 text-muted",
  RFC:         "bg-blue-100 text-blue-700",
  PENDING_CAB: "bg-amber-100 text-amber-700",
  APPROVED:    "bg-emerald-100 text-emerald-700",
  IN_PROGRESS: "bg-cyan-100 text-[#0EA5A0]",
  DONE:        "bg-[#16315E] text-white",
  REJECTED:    "bg-red-100 text-red-700",
};

const STATUS_LABELS: Record<string, string> = {
  DRAFT:       "Bản nháp",
  RFC:         "RFC",
  PENDING_CAB: "Chờ CAB",
  APPROVED:    "Đã duyệt",
  IN_PROGRESS: "Đang triển khai",
  DONE:        "Hoàn thành",
  REJECTED:    "Từ chối",
};

const RISK_BADGE: Record<string, string> = {
  LOW:      "bg-muted/10 text-muted",
  MEDIUM:   "bg-amber-100 text-amber-700",
  HIGH:     "bg-orange-100 text-orange-700",
  CRITICAL: "bg-red-100 text-red-700",
};

const RISK_LABELS: Record<string, string> = {
  LOW:      "Thấp",
  MEDIUM:   "Trung bình",
  HIGH:     "Cao",
  CRITICAL: "Nghiêm trọng",
};

const STATUS_FILTERS = [
  { label: "Tất cả", value: "" },
  { label: "Bản nháp", value: "DRAFT" },
  { label: "RFC", value: "RFC" },
  { label: "Chờ CAB", value: "PENDING_CAB" },
  { label: "Đã duyệt", value: "APPROVED" },
  { label: "Đang triển khai", value: "IN_PROGRESS" },
  { label: "Hoàn thành", value: "DONE" },
  { label: "Từ chối", value: "REJECTED" },
];
const VIEW_OPTIONS = [
  ["list", "Danh sách"],
  ["calendar", "Lịch"],
] as const;

const defaultForm = {
  title: "",
  description: "",
  riskLevel: "LOW" as const,
  impact: "",
  rollbackPlan: "",
  changeWindowStart: "",
  changeWindowEnd: "",
};

const inputClass = "w-full px-3 py-2 text-sm border border-border rounded-lg bg-surface text-main placeholder:text-muted outline-none focus:border-[#10CFC9] focus:ring-2 focus:ring-[#10CFC9]/15";
const textareaClass = inputClass + " resize-none";
const focusableHiddenInputClass = "absolute h-4 w-4 opacity-0";

function currentMonthValue() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

function monthRange(monthValue: string) {
  const [yearRaw, monthRaw] = monthValue.split("-");
  const year = Number(yearRaw);
  const month = Number(monthRaw);
  const safeYear = Number.isInteger(year) ? year : new Date().getFullYear();
  const safeMonth = Number.isInteger(month) && month >= 1 && month <= 12 ? month : new Date().getMonth() + 1;
  return {
    start: new Date(safeYear, safeMonth - 1, 1),
    end: new Date(safeYear, safeMonth, 1),
  };
}

function dayKey(value: string) {
  const date = new Date(value);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function timeRange(start: string, end: string) {
  return `${new Date(start).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })} - ${new Date(end).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })}`;
}

function errorMessage(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback;
}

export default function ChangesPage() {
  const { data: session } = useSession();
  const currentUserId = (session?.user as any)?.id ?? "";
  const role = (session?.user as any)?.role ?? "";
  const extraRoles: string[] = (session?.user as any)?.extraRoles ?? [];
  const canCreate = ["ADMIN", "AGENT", "IT"].includes(role) ||
    (role === "DEPT_ADMIN" && extraRoles.includes("IT"));

  const [view, setView] = useState<"list" | "calendar">("list");
  const [statusFilter, setStatusFilter] = useState("");
  const [calendarMonth, setCalendarMonth] = useState<string>(() => currentMonthValue());
  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState(defaultForm);
  const [creating, setCreating] = useState(false);
  const { toast } = useToast();

  // Detail modal state
  const [detailOpen, setDetailOpen] = useState(false);
  const [detailChange, setDetailChange] = useState<ChangeRequest | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [cabComment, setCabComment] = useState("");
  const [cabSubmitting, setCabSubmitting] = useState(false);

  const url = `/api/changes${statusFilter ? `?status=${statusFilter}` : ""}`;
  const { data, error, isLoading, mutate } = useSWR<{ data: ChangeRequest[]; total: number }>(url, fetcher);
  const changes = data?.data ?? [];
  const calendarRange = useMemo(() => monthRange(calendarMonth), [calendarMonth]);
  const calendarUrl = `/api/changes/calendar?start=${encodeURIComponent(calendarRange.start.toISOString())}&end=${encodeURIComponent(calendarRange.end.toISOString())}${statusFilter ? `&status=${encodeURIComponent(statusFilter)}` : ""}`;
  const {
    data: calendarData,
    error: calendarError,
    isLoading: calendarLoading,
    mutate: mutateCalendar,
  } = useSWR<{ data: CalendarChange[] }>(view === "calendar" ? calendarUrl : null, fetcher);
  const hasInvalidWindow = !!form.changeWindowStart &&
    !!form.changeWindowEnd &&
    new Date(form.changeWindowEnd) <= new Date(form.changeWindowStart);
  const windowError = hasInvalidWindow ? "Thời điểm kết thúc phải sau thời điểm bắt đầu." : "";
  const calendarGroups = useMemo(() => {
    const map = new Map<string, CalendarChange[]>();
    for (const change of calendarData?.data ?? []) {
      const key = dayKey(change.changeWindowStart);
      map.set(key, [...(map.get(key) ?? []), change]);
    }
    return [...map.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [calendarData?.data]);

  function setField<K extends keyof typeof defaultForm>(k: K, v: (typeof defaultForm)[K]) {
    setForm((f) => ({ ...f, [k]: v }));
  }

  function activateView(next: "list" | "calendar") {
    setView(next);
  }

  async function openDetail(id: string) {
    setDetailLoading(true);
    setDetailOpen(true);
    setCabComment("");
    try {
      const res = await fetch(`/api/changes/${id}`, { credentials: "include" });
      if (!res.ok) throw new Error("Không tải được chi tiết");
      setDetailChange(await res.json());
    } catch (err) {
      toast(err instanceof Error ? err.message : "Lỗi", "error");
      setDetailOpen(false);
    } finally {
      setDetailLoading(false);
    }
  }

  async function handleCabReview(decision: "APPROVED" | "REJECTED") {
    if (!detailChange) return;
    setCabSubmitting(true);
    try {
      const res = await fetch(`/api/changes/${detailChange.id}/cab-review`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ decision, comment: cabComment || undefined }),
      });
      if (!res.ok) throw new Error((await res.json()).error ?? "Lỗi");
      toast(decision === "APPROVED" ? "Đã phê duyệt." : "Đã từ chối.", decision === "APPROVED" ? "success" : "error");
      await mutate();
      // Refresh detail
      const updated = await fetch(`/api/changes/${detailChange.id}`, { credentials: "include" });
      if (updated.ok) setDetailChange(await updated.json());
    } catch (err) {
      toast(err instanceof Error ? err.message : "Lỗi", "error");
    } finally {
      setCabSubmitting(false);
    }
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (hasInvalidWindow) {
      toast("Thời điểm kết thúc phải sau thời điểm bắt đầu.", "error");
      return;
    }
    setCreating(true);
    try {
      const body: Record<string, string> = {
        title:       form.title,
        description: form.description,
        impact:      form.impact,
        riskLevel:   form.riskLevel,
      };
      if (form.rollbackPlan) body.rollbackPlan = form.rollbackPlan;
      if (form.changeWindowStart) body.changeWindowStart = new Date(form.changeWindowStart).toISOString();
      if (form.changeWindowEnd) body.changeWindowEnd = new Date(form.changeWindowEnd).toISOString();

      const res = await fetch("/api/changes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(body),
      });
      if (!res.ok) throw new Error((await res.json()).error ?? "Lỗi khi tạo");
      toast("Đã tạo Change Request.", "success");
      setCreateOpen(false);
      setForm(defaultForm);
      await mutate();
      await mutateCalendar();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Lỗi", "error");
    } finally {
      setCreating(false);
    }
  }

  return (
    <div className="flex flex-col h-full">
      <TopBar title="Change Management">
        {canCreate && (
          <Button variant="primary" size="sm" onClick={() => setCreateOpen(true)}>
            <Plus size={13} className="mr-1" /> Tạo Change Request
          </Button>
        )}
      </TopBar>

      <div className="flex-1 overflow-auto p-5">
        <h1 className="sr-only">Change Management</h1>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <fieldset aria-describedby="change-view-help" className="inline-flex rounded-lg border border-border bg-surface p-1">
            <legend className="sr-only">Chế độ xem change</legend>
            <p id="change-view-help" className="sr-only">Chọn chế độ xem danh sách hoặc lịch.</p>
            {VIEW_OPTIONS.map(([value, label]) => (
              <label
                key={value}
                className={cn(
                  "relative cursor-pointer rounded-md px-3 py-1.5 text-xs font-semibold transition-colors focus-within:outline-none focus-within:ring-4 focus-within:ring-[#10CFC9]/30 focus-within:ring-offset-2 focus-within:ring-offset-surface",
                  view === value ? "bg-[#16315E] text-white" : "text-muted hover:bg-muted/10"
                )}
              >
                <input
                  type="radio"
                  name="changeView"
                  value={value}
                  checked={view === value}
                  onChange={() => activateView(value)}
                  className={focusableHiddenInputClass}
                />
                {label}
              </label>
            ))}
          </fieldset>
          {view === "calendar" && (
            <label htmlFor="change-calendar-month" className="flex items-center gap-2 text-xs font-semibold text-muted">
              Tháng
              <input
                id="change-calendar-month"
                type="month"
                value={calendarMonth}
                onChange={(event) => setCalendarMonth(event.target.value || currentMonthValue())}
                className="rounded-lg border border-border bg-surface px-3 py-1.5 text-sm text-main outline-none focus:border-[#10CFC9] focus:ring-2 focus:ring-[#10CFC9]/15"
              />
            </label>
          )}
        </div>

        {/* Status filter tabs */}
        <fieldset className="mb-4 flex flex-wrap gap-1.5">
          <legend className="mb-1 w-full text-xs font-semibold text-muted">Lọc theo trạng thái</legend>
          {STATUS_FILTERS.map((f) => (
            <label
              key={f.value}
              className={cn(
                "relative cursor-pointer rounded-full px-3 py-1 text-xs font-semibold transition-colors focus-within:ring-4 focus-within:ring-[#10CFC9]/30 focus-within:ring-offset-2 focus-within:ring-offset-surface",
                statusFilter === f.value
                  ? "bg-[#16315E] text-white"
                  : "bg-muted/10 text-muted hover:bg-muted/15"
              )}
            >
              <input
                type="radio"
                name="changeStatusFilter"
                value={f.value}
                checked={statusFilter === f.value}
                onChange={() => setStatusFilter(f.value)}
                className={focusableHiddenInputClass}
              />
              {f.label}
            </label>
          ))}
        </fieldset>

        {view === "calendar" ? (
          <section id="change-calendar-panel" className="rounded-xl border border-border bg-surface p-4 shadow-sm">
            {calendarLoading ? (
              <div className="flex justify-center py-16"><Spinner /></div>
            ) : calendarError ? (
              <EmptyState title="Không tải được lịch thay đổi" description={errorMessage(calendarError, "Vui lòng thử lại.")} />
            ) : calendarGroups.length === 0 ? (
              <EmptyState title="Không có change đã lên lịch" description="Chỉ các change có đủ thời gian bắt đầu và kết thúc mới xuất hiện trong lịch." />
            ) : (
              <div className="space-y-4">
                {calendarGroups.map(([date, items]) => (
                  <section key={date} aria-labelledby={`change-day-${date}`} className="rounded-lg border border-border">
                    <div className="border-b border-border bg-app px-4 py-2">
                      <h2 id={`change-day-${date}`} lang="vi-VN" className="text-sm font-semibold text-main">
                        {new Date(`${date}T00:00:00`).toLocaleDateString("vi-VN", { weekday: "long", day: "2-digit", month: "2-digit", year: "numeric" })}
                      </h2>
                    </div>
                    <div className="divide-y divide-border">
                      {items.map((change) => (
                        <button
                          key={change.id}
                          type="button"
                          onClick={() => openDetail(change.id)}
                          className="flex w-full flex-col gap-2 px-4 py-3 text-left transition-colors hover:bg-muted/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#16315E] focus-visible:ring-inset focus-visible:ring-offset-2"
                        >
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-xs font-semibold tabular-nums text-muted">{timeRange(change.changeWindowStart, change.changeWindowEnd)}</span>
                            <span className={cn("rounded px-2 py-0.5 text-[11px] font-semibold", RISK_BADGE[change.riskLevel])}>
                              <span className="sr-only">Rủi ro: </span>
                              {RISK_LABELS[change.riskLevel] ?? change.riskLevel}
                            </span>
                            <span className={cn("rounded px-2 py-0.5 text-[11px] font-semibold", STATUS_BADGE[change.status])}>
                              <span className="sr-only">Trạng thái: </span>
                              {STATUS_LABELS[change.status] ?? change.status}
                            </span>
                          </div>
                          <div>
                            <p className="text-sm font-semibold text-main">{change.title}</p>
                            <p className="mt-0.5 text-xs text-muted">
                              {change.assignee?.name ? `Phụ trách: ${change.assignee.name}` : `Người tạo: ${change.requestedBy?.name ?? "Không rõ"}`}
                              {change._count.linkedRequests > 0 ? ` · ${change._count.linkedRequests} request liên kết` : ""}
                            </p>
                          </div>
                        </button>
                      ))}
                    </div>
                  </section>
                ))}
              </div>
            )}
          </section>
        ) : (
        <section id="change-list-panel" className="bg-surface rounded-xl border border-border overflow-hidden shadow-sm">
          {isLoading ? (
            <div className="flex justify-center py-16"><Spinner /></div>
          ) : error ? (
            <EmptyState
              title="Không tải được dữ liệu"
              description={errorMessage(error, "Vui lòng thử lại.")}
            />
          ) : changes.length === 0 ? (
            <EmptyState
              title="Chưa có Change Request nào"
              description="Tạo change request đầu tiên để bắt đầu."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <caption className="sr-only">Danh sách Change Request</caption>
                <thead>
                  <tr className="border-b border-border bg-app">
                    <th className="px-4 py-3 text-[11px] font-semibold text-muted uppercase tracking-wider">Tiêu đề</th>
                    <th className="px-4 py-3 text-[11px] font-semibold text-muted uppercase tracking-wider w-28">Rủi ro</th>
                    <th className="px-4 py-3 text-[11px] font-semibold text-muted uppercase tracking-wider w-36">Trạng thái</th>
                    <th className="px-4 py-3 text-[11px] font-semibold text-muted uppercase tracking-wider w-36">Người tạo</th>
                    <th className="px-4 py-3 text-[11px] font-semibold text-muted uppercase tracking-wider w-28">Ngày tạo</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {changes.map((cr) => (
                    <tr
                      key={cr.id}
                      className="transition-colors hover:bg-muted/10"
                    >
                      <td className="px-4 py-3">
                        <button
                          type="button"
                          onClick={() => openDetail(cr.id)}
                          className="rounded text-left text-[13.5px] font-medium text-main hover:text-[#10CFC9] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#16315E] focus-visible:ring-offset-2"
                          aria-label={`Xem chi tiết change ${cr.title}, trạng thái ${STATUS_LABELS[cr.status] ?? cr.status}, tạo ngày ${formatDateOnly(cr.createdAt)}`}
                        >
                          {cr.title}
                        </button>
                      </td>
                      <td className="px-4 py-3">
                        <span className={cn("text-[11px] font-semibold px-2 py-0.5 rounded", RISK_BADGE[cr.riskLevel])}>
                          <span className="sr-only">Rủi ro: </span>
                          {RISK_LABELS[cr.riskLevel] ?? cr.riskLevel}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <span className={cn("text-[11px] font-semibold px-2 py-0.5 rounded", STATUS_BADGE[cr.status])}>
                          <span className="sr-only">Trạng thái: </span>
                          {STATUS_LABELS[cr.status] ?? cr.status}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-[13px] text-muted">
                        {cr.requestedBy?.name ?? "—"}
                      </td>
                      <td className="px-4 py-3 text-[13px] text-muted tabular-nums">
                        {formatDateOnly(cr.createdAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
        )}
      </div>

      {/* Detail modal */}
      <Modal
        open={detailOpen}
        onClose={() => { setDetailOpen(false); setDetailChange(null); }}
        title={detailChange?.title ?? "Chi tiết Change Request"}
      >
        {detailLoading || !detailChange ? (
          <div className="flex justify-center py-10"><Spinner /></div>
        ) : (() => {
          const myReview = detailChange.cabReviews?.find((r) => r.reviewer.id === currentUserId);
          const canVote = detailChange.status === "PENDING_CAB" && !!myReview && !myReview.decidedAt;
          return (
            <div className="flex flex-col gap-4 text-[13px]">
              {/* Status + Risk */}
              <div className="flex items-center gap-2">
                <span className={cn("text-[11px] font-semibold px-2 py-0.5 rounded", STATUS_BADGE[detailChange.status])}>
                  <span className="sr-only">Trạng thái: </span>
                  {STATUS_LABELS[detailChange.status]}
                </span>
                <span className={cn("text-[11px] font-semibold px-2 py-0.5 rounded", RISK_BADGE[detailChange.riskLevel])}>
                  <span className="sr-only">Rủi ro: </span>
                  {RISK_LABELS[detailChange.riskLevel]}
                </span>
                <span className="ml-auto text-muted text-[12px]">
                  {detailChange.requestedBy?.name} · {formatDateOnly(detailChange.createdAt)}
                </span>
              </div>

              {/* Description */}
              <div>
                <p className="text-[11px] font-semibold text-muted mb-1">Mô tả</p>
                <p className="text-main whitespace-pre-wrap">{detailChange.description ?? "—"}</p>
              </div>

              {/* Impact */}
              <div>
                <p className="text-[11px] font-semibold text-muted mb-1">Tác động</p>
                <p className="text-main whitespace-pre-wrap">{detailChange.impact ?? "—"}</p>
              </div>

              {/* Rollback plan */}
              {detailChange.rollbackPlan && (
                <div>
                  <p className="text-[11px] font-semibold text-muted mb-1">Kế hoạch rollback</p>
                  <p className="text-main whitespace-pre-wrap">{detailChange.rollbackPlan}</p>
                </div>
              )}

              {/* Change window */}
              {(detailChange.changeWindowStart || detailChange.changeWindowEnd) && (
                <div>
                  <p className="text-[11px] font-semibold text-muted mb-1">Thời gian thay đổi</p>
                  <p className="text-main tabular-nums">
                    {detailChange.changeWindowStart ? new Date(detailChange.changeWindowStart).toLocaleString("vi-VN") : "—"}
                    {" → "}
                    {detailChange.changeWindowEnd ? new Date(detailChange.changeWindowEnd).toLocaleString("vi-VN") : "—"}
                  </p>
                </div>
              )}

              {/* CAB reviewers */}
              {detailChange.cabReviews && detailChange.cabReviews.length > 0 && (
                <div>
                  <p className="text-[11px] font-semibold text-muted mb-2">CAB Reviewers</p>
                  <ul className="flex flex-col gap-1.5">
                    {detailChange.cabReviews.map((r) => (
                      <li key={r.reviewerId} className="flex items-center gap-2">
                        {r.decidedAt ? (
                          r.decision === "APPROVED"
                            ? <CheckCircle2 size={14} aria-hidden="true" className="text-emerald-500 flex-shrink-0" />
                            : <XCircle size={14} aria-hidden="true" className="text-red-500 flex-shrink-0" />
                        ) : (
                          <span aria-hidden="true" className="w-3.5 h-3.5 rounded-full border-2 border-border flex-shrink-0" />
                        )}
                        <span className="text-main">{r.reviewer.name}</span>
                        {r.comment && <span className="break-words text-muted italic">&quot;{r.comment}&quot;</span>}
                        {r.decidedAt && <span className="text-muted text-[11px]">{r.decision === "APPROVED" ? "Đã phê duyệt" : "Đã từ chối"}</span>}
                        {!r.decidedAt && <span className="text-muted text-[11px]">Chưa quyết định</span>}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* CAB vote form */}
              {canVote && (
                <div className="border-t border-border pt-4 flex flex-col gap-3">
                  <p className="text-[11px] font-semibold text-muted">Quyết định của bạn</p>
                  <label htmlFor="cab-review-comment" className="sr-only">Nhận xét CAB</label>
                  <textarea
                    id="cab-review-comment"
                    rows={2}
                    value={cabComment}
                    onChange={(e) => setCabComment(e.target.value)}
                    placeholder="Nhận xét (không bắt buộc)..."
                    className={textareaClass}
                  />
                  <div className="flex gap-2">
                    <Button
                      variant="primary" size="sm"
                      loading={cabSubmitting}
                      onClick={() => handleCabReview("APPROVED")}
                    >
                      <CheckCircle2 size={13} aria-hidden="true" className="mr-1" /> Phê duyệt
                    </Button>
                    <Button
                      variant="danger" size="sm"
                      loading={cabSubmitting}
                      onClick={() => handleCabReview("REJECTED")}
                    >
                      <XCircle size={13} aria-hidden="true" className="mr-1" /> Từ chối
                    </Button>
                  </div>
                </div>
              )}
            </div>
          );
        })()}
      </Modal>

      {/* Create modal */}
      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Tạo Change Request mới">
        <form onSubmit={handleCreate} className="flex flex-col gap-3.5">
          <div>
            <label htmlFor="change-form-title" className="block text-[11px] font-semibold text-muted mb-1">Tiêu đề *</label>
            <input
              id="change-form-title"
              type="text" required value={form.title}
              onChange={(e) => setField("title", e.target.value)}
              placeholder="Mô tả ngắn gọn thay đổi..." className={inputClass}
            />
          </div>
          <div>
            <label htmlFor="change-form-description" className="block text-[11px] font-semibold text-muted mb-1">Mô tả *</label>
            <textarea
              id="change-form-description"
              rows={3} required value={form.description}
              onChange={(e) => setField("description", e.target.value)}
              placeholder="Chi tiết về thay đổi..." className={textareaClass}
            />
          </div>
          <div>
            <label htmlFor="change-form-risk" className="block text-[11px] font-semibold text-muted mb-1">Mức rủi ro *</label>
            <select id="change-form-risk" value={form.riskLevel} onChange={(e) => setField("riskLevel", e.target.value as typeof form.riskLevel)} className={inputClass}>
              <option value="LOW">Thấp</option>
              <option value="MEDIUM">Trung bình</option>
              <option value="HIGH">Cao</option>
              <option value="CRITICAL">Nghiêm trọng</option>
            </select>
          </div>
          <div>
            <label htmlFor="change-form-impact" className="block text-[11px] font-semibold text-muted mb-1">Tác động *</label>
            <textarea
              id="change-form-impact"
              rows={2} required value={form.impact}
              onChange={(e) => setField("impact", e.target.value)}
              placeholder="Mô tả tác động của thay đổi..." className={textareaClass}
            />
          </div>
          <div>
            <label htmlFor="change-form-rollback" className="block text-[11px] font-semibold text-muted mb-1">Kế hoạch rollback</label>
            <textarea
              id="change-form-rollback"
              rows={2} value={form.rollbackPlan}
              onChange={(e) => setField("rollbackPlan", e.target.value)}
              placeholder="Mô tả cách hoàn tác nếu cần..." className={textareaClass}
            />
          </div>
          <fieldset aria-describedby="change-window-help" className="grid grid-cols-2 gap-3">
            <legend className="mb-1 text-[11px] font-semibold text-muted">Khung thời gian thay đổi</legend>
            <p id="change-window-help" className="col-span-2 -mt-1 text-xs text-muted">Thời điểm kết thúc phải sau thời điểm bắt đầu.</p>
            {windowError && (
              <p id="change-window-error" role="alert" className="col-span-2 text-xs font-semibold text-red-600">{windowError}</p>
            )}
            <div>
              <label htmlFor="change-form-window-start" className="block text-[11px] font-semibold text-muted mb-1">Bắt đầu thay đổi</label>
              <input
                id="change-form-window-start"
                name="changeWindowStart"
                type="datetime-local" value={form.changeWindowStart}
                onChange={(e) => setField("changeWindowStart", e.target.value)}
                aria-invalid={hasInvalidWindow}
                aria-describedby={windowError ? "change-window-help change-window-error" : "change-window-help"}
                className={inputClass}
              />
            </div>
            <div>
              <label htmlFor="change-form-window-end" className="block text-[11px] font-semibold text-muted mb-1">Kết thúc thay đổi</label>
              <input
                id="change-form-window-end"
                name="changeWindowEnd"
                type="datetime-local" value={form.changeWindowEnd}
                onChange={(e) => setField("changeWindowEnd", e.target.value)}
                aria-invalid={hasInvalidWindow}
                aria-describedby={windowError ? "change-window-help change-window-error" : "change-window-help"}
                className={inputClass}
              />
            </div>
          </fieldset>
          <div className="flex justify-end gap-2 pt-1">
            <Button variant="secondary" size="sm" type="button" onClick={() => setCreateOpen(false)}>Huỷ</Button>
            <Button variant="primary" size="sm" type="submit" loading={creating}>Tạo Change Request</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
