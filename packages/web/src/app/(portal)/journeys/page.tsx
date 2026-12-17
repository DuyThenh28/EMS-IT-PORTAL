"use client";
import { useState } from "react";
import useSWR, { mutate as swrMutate } from "swr";
import { useSession } from "next-auth/react";
import { TopBar } from "@/components/layout/TopBar";
import { Spinner } from "@/components/ui/Spinner";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { EmptyState } from "@/components/ui/EmptyState";
import { useToast } from "@/components/ui/Toast";
import { cn, formatDate, formatDateOnly } from "@/lib/utils";
import { Route, CheckCircle2, Clock, Circle, ChevronRight, Plus, CheckCheck } from "lucide-react";

interface JourneyStep {
  id:          string;
  title:       string;
  description: string | null;
  status:      "PENDING" | "IN_PROGRESS" | "DONE";
  order:       number;
  dueDate:     string | null;
  completedAt: string | null;
  departmentId: string | null;
  assignee:    { id: string; name: string; email: string } | null;
}

interface Journey {
  id:            string;
  type:          string;
  employeeName:  string;
  employeeEmail: string | null;
  status:        "IN_PROGRESS" | "COMPLETED" | "CANCELLED";
  startDate:     string;
  createdAt:     string;
  steps:         JourneyStep[];
}

const fetcher = (url: string) =>
  fetch(url).then((r) => {
    if (!r.ok) return r.json().then((e) => Promise.reject(e)).catch(() => Promise.reject(new Error(`HTTP ${r.status}`)));
    return r.json();
  });

const JOURNEY_TYPES = ["ONBOARDING", "OFFBOARDING", "TRANSFER"] as const;
const TYPE_LABELS: Record<string, string> = {
  ONBOARDING:  "Onboarding",
  OFFBOARDING: "Offboarding",
  TRANSFER:    "Chuyển phòng ban",
};
const TYPE_COLORS: Record<string, string> = {
  ONBOARDING:  "bg-emerald-100 text-emerald-700",
  OFFBOARDING: "bg-red-100 text-red-700",
  TRANSFER:    "bg-blue-100 text-blue-700",
};

const STATUS_COLORS: Record<string, string> = {
  IN_PROGRESS: "bg-cyan-100 text-cyan-700",
  COMPLETED:   "bg-emerald-100 text-emerald-700",
  CANCELLED:   "bg-muted/10 text-muted",
};

function StepIcon({ status }: { status: JourneyStep["status"] }) {
  if (status === "DONE")        return <CheckCircle2 size={16} className="text-emerald-500 flex-shrink-0" />;
  if (status === "IN_PROGRESS") return <Clock size={16} className="text-cyan-500 flex-shrink-0" />;
  return <Circle size={16} className="text-muted flex-shrink-0" />;
}

export default function JourneysPage() {
  const { data: session } = useSession();
  const role     = session?.user?.role ?? "";
  const isAdmin  = role === "ADMIN" || role === "IT";
  const userId   = (session?.user as any)?.id ?? "";

  const [statusFilter, setStatusFilter] = useState("");
  const [selected, setSelected]         = useState<Journey | null>(null);
  const [createOpen, setCreateOpen]     = useState(false);
  const [completing, setCompleting]     = useState<string | null>(null);
  const { toast } = useToast();

  const { data, isLoading, error: fetchError, mutate } = useSWR<{ data: Journey[]; total: number }>(
    `/api/journeys${statusFilter ? `?status=${statusFilter}` : ""}`,
    fetcher
  );

  const journeys = data?.data ?? [];

  // Create journey form state
  const [form, setForm] = useState({
    type:          "ONBOARDING" as string,
    employeeName:  "",
    employeeEmail: "",
    startDate:     "",
  });
  const [creating, setCreating] = useState(false);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setCreating(true);
    try {
      const res = await fetch("/api/journeys", {
        method:  "POST",
        headers: { "Content-Type": "application/json" },
        body:    JSON.stringify({
          ...form,
          steps: [
            { title: "IT Setup",        departmentId: null, order: 0 },
            { title: "HR Onboarding",   departmentId: null, order: 1 },
            { title: "Manager Meeting", departmentId: null, order: 2 },
          ],
        }),
      });
      if (!res.ok) throw new Error((await res.json()).error ?? "Lỗi");
      toast("Đã tạo journey mới.", "success");
      setCreateOpen(false);
      setForm({ type: "ONBOARDING", employeeName: "", employeeEmail: "", startDate: "" });
      await mutate();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Lỗi khi tạo", "error");
    } finally {
      setCreating(false);
    }
  }

  async function handleCompleteStep(stepId: string) {
    const journeyIdAtAction = selected?.id;
    setCompleting(stepId);
    try {
      const res = await fetch(`/api/journeys/steps/${stepId}/complete`, { method: "POST" });
      if (!res.ok) throw new Error((await res.json()).error ?? "Lỗi");
      toast("Bước đã hoàn thành.", "success");
      await mutate();
      if (journeyIdAtAction && selected?.id === journeyIdAtAction) {
        const freshRes = await fetch(`/api/journeys/${journeyIdAtAction}`);
        if (!freshRes.ok) {
          setSelected(null);
          throw new Error((await freshRes.json().catch(() => ({}))).error ?? "Không thể tải lại journey");
        }
        const fresh = await freshRes.json();
        setSelected(fresh);
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : "Lỗi", "error");
    } finally {
      setCompleting(null);
    }
  }

  const inputClass = "w-full px-3 py-2 text-sm border border-border rounded-lg bg-surface text-main placeholder:text-muted outline-none focus:border-turquoise focus:ring-2 focus:ring-turquoise/15";

  return (
    <div className="flex flex-col h-full">
      <TopBar title="Hành trình nhân sự" />

      <div className="flex flex-1 overflow-hidden">
        {/* List pane */}
        <div className={cn(
          "border-r border-border bg-surface flex flex-col flex-shrink-0",
          selected ? "hidden md:flex md:w-80" : "w-full flex"
        )}>
          {/* Filter tabs */}
          <fieldset className="px-3 pt-3 pb-2.5 border-b border-border flex gap-1 flex-wrap">
            <legend className="sr-only">Lọc journey theo trạng thái</legend>
            {[
              { label: "Tất cả",      value: "" },
              { label: "Đang chạy",   value: "IN_PROGRESS" },
              { label: "Hoàn thành",  value: "COMPLETED" },
            ].map((f) => (
              <label
                key={f.value}
                className={cn(
                  "relative cursor-pointer px-3 py-1 rounded-full text-xs font-semibold transition-colors focus-within:ring-4 focus-within:ring-turquoise/30 focus-within:ring-offset-2 focus-within:ring-offset-surface",
                  statusFilter === f.value
                    ? "bg-navy text-white"
                    : "bg-muted/10 text-muted hover:bg-muted/15"
                )}
              >
                <input
                  type="radio"
                  name="journeyStatusFilter"
                  value={f.value}
                  checked={statusFilter === f.value}
                  onChange={() => setStatusFilter(f.value)}
                  className="absolute h-4 w-4 opacity-0"
                />
                {f.label}
              </label>
            ))}
          </fieldset>

          {/* List */}
          <div className="flex-1 overflow-y-auto">
            {isLoading ? (
              <div className="flex justify-center py-12"><Spinner /></div>
            ) : fetchError ? (
              <EmptyState title="Không tải được dữ liệu" description={fetchError?.message ?? "Lỗi kết nối đến server."} />
            ) : journeys.length === 0 ? (
              <EmptyState
                title="Chưa có hành trình nào"
                description="Tính năng đang được xây dựng — cần họp với các phòng ban để có quy trình cụ thể."
              />
            ) : (
              <ul className="divide-y divide-border">
                {journeys.map((j) => {
                  const done  = j.steps.filter((s) => s.status === "DONE").length;
                  const total = j.steps.length;
                  const pct   = total > 0 ? Math.round((done / total) * 100) : 0;

                  return (
                    <li key={j.id}>
                      <button
                        type="button"
                        aria-pressed={selected?.id === j.id}
                        onClick={() => setSelected(j)}
                        className={cn(
                          "w-full text-left px-4 py-3.5 hover:bg-muted/10 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#10CFC9] focus-visible:ring-inset",
                          selected?.id === j.id && "bg-turquoise/10"
                        )}
                      >
                        <div className="flex items-start justify-between gap-2 mb-1.5">
                          <div className="min-w-0">
                            <span className={cn("text-[10px] font-semibold px-1.5 py-0.5 rounded mr-2", TYPE_COLORS[j.type] ?? "bg-muted/10 text-muted")}>
                              {TYPE_LABELS[j.type] ?? j.type}
                            </span>
                            <span className="text-sm font-semibold text-main">{j.employeeName}</span>
                          </div>
                          <span className={cn("text-[10px] px-1.5 py-0.5 rounded font-semibold flex-shrink-0", STATUS_COLORS[j.status] ?? "")}>
                            {j.status === "IN_PROGRESS" ? "Đang chạy" : j.status === "COMPLETED" ? "Xong" : "Hủy"}
                          </span>
                        </div>
                        {/* Progress bar */}
                        <div className="flex items-center gap-2 mt-2">
                          <div className="flex-1 h-1.5 bg-muted/15 rounded-full overflow-hidden">
                            <div
                              className="h-1.5 rounded-full bg-turquoise transition-all duration-500"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                          <span className="text-[10px] text-muted tabular-nums flex-shrink-0">
                            {done}/{total}
                          </span>
                        </div>
                        <p className="text-[11px] text-muted mt-1">{formatDateOnly(j.startDate)}</p>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>

        {/* Detail pane */}
        {selected ? (
          <div className="flex-1 overflow-y-auto bg-surface">
            <div className="px-6 py-5 border-b border-border flex items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2 mb-1">
                  <span className={cn("text-[10px] font-semibold px-1.5 py-0.5 rounded", TYPE_COLORS[selected.type] ?? "")}>
                    {TYPE_LABELS[selected.type] ?? selected.type}
                  </span>
                  <span className={cn("text-[10px] font-semibold px-1.5 py-0.5 rounded", STATUS_COLORS[selected.status] ?? "")}>
                    {selected.status === "IN_PROGRESS" ? "Đang chạy" : selected.status === "COMPLETED" ? "Hoàn thành" : "Đã hủy"}
                  </span>
                </div>
                <h2 className="font-semibold text-main text-base">{selected.employeeName}</h2>
                {selected.employeeEmail && (
                  <p className="text-xs text-muted mt-0.5">{selected.employeeEmail}</p>
                )}
                <p className="text-xs text-muted mt-0.5">Bắt đầu: {formatDateOnly(selected.startDate)}</p>
              </div>
              <button
                type="button"
                aria-label="Quay lại danh sách journey"
                onClick={() => setSelected(null)}
                className="md:hidden inline-flex min-h-11 items-center gap-1 rounded-lg px-3 text-sm font-medium text-muted hover:bg-muted/10 hover:text-main focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#10CFC9] focus-visible:ring-offset-2"
              >
                <span aria-hidden="true">←</span>
                <span>Quay lại</span>
              </button>
            </div>

            {/* Journey milestone progress bar */}
            {selected.status !== "CANCELLED" && selected.steps.length > 0 && (() => {
              const totalSteps = selected.steps.length;
              const doneCount  = selected.steps.filter((s) => s.status === "DONE").length;
              const pct        = selected.status === "COMPLETED" ? 100 : Math.round((doneCount / totalSteps) * 100);
              return (
                <div className="px-6 pb-4 border-b border-border">
                  <ol className="flex items-start gap-0">
                    {selected.steps.map((step, idx) => {
                      const isDone    = step.status === "DONE";
                      const isActive  = step.status === "IN_PROGRESS";
                      const prevStep  = idx > 0 ? selected.steps[idx - 1] : null;
                      const prevDone  = prevStep?.status === "DONE";
                      const statusText = isDone ? "Hoàn thành" : isActive ? "Đang thực hiện" : "Chờ";
                      return (
                        <li key={step.id} className="flex-1 flex flex-col items-center relative">
                          {idx > 0 && (
                            <div className={cn(
                              "absolute top-[10px] right-[50%] w-full h-[2px] translate-x-[10px]",
                              prevDone ? "bg-[#10CFC9]" : "bg-muted/20"
                            )} aria-hidden="true" />
                          )}
                          <div className={cn(
                            "relative z-10 w-5 h-5 rounded-full flex items-center justify-center flex-shrink-0",
                            isDone   ? "bg-[#10CFC9] ring-2 ring-[#10CFC9]/25"
                            : isActive ? "bg-[#10CFC9] ring-4 ring-[#10CFC9]/20"
                            : "bg-muted/20"
                          )}>
                            {isDone ? (
                              <svg aria-hidden="true" className="w-2.5 h-2.5 text-white" fill="none" viewBox="0 0 10 8">
                                <path d="M1 4l3 3 5-6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/>
                              </svg>
                            ) : isActive ? (
                              <span aria-hidden="true" className="w-2 h-2 rounded-full bg-white dark:bg-slate-400 block"/>
                            ) : null}
                          </div>
                          <span className="sr-only">Bước {idx + 1}/{totalSteps}: {step.title} - {statusText}</span>
                          <p className={cn(
                            "mt-1 text-center text-[10px] font-semibold leading-tight w-full px-0.5 truncate",
                            isDone   ? "text-[#10CFC9]"
                            : isActive ? "text-main"
                            : "text-muted"
                          )}>
                            {step.title}
                          </p>
                        </li>
                      );
                    })}
                  </ol>
                  <div className="flex items-center gap-2 mt-3">
                    <div className="flex-1 h-1.5 bg-muted/15 rounded-full overflow-hidden">
                      <div className="h-1.5 rounded-full bg-[#10CFC9] transition-all duration-500" style={{ width: `${pct}%` }} />
                    </div>
                    <span className="text-[10px] text-muted tabular-nums flex-shrink-0">{doneCount}/{totalSteps}</span>
                  </div>
                </div>
              );
            })()}

            {/* Steps */}
            <div className="px-6 py-5">
              <h3 className="text-[11px] font-semibold text-muted uppercase tracking-widest mb-4">
                Các bước ({selected.steps.filter((s) => s.status === "DONE").length}/{selected.steps.length})
              </h3>
              <div className="relative">
                <div aria-hidden="true" className="absolute left-[11px] top-3 bottom-3 w-0.5 bg-border" />
                <ol className="space-y-3">
                  {selected.steps.map((step) => (
                    <li key={step.id} className="flex gap-3">
                      <div className="mt-0.5 z-10"><StepIcon status={step.status} /></div>
                      <div className={cn(
                        "flex-1 rounded-lg px-4 py-3 border",
                        step.status === "DONE"        && "bg-emerald-50/50 border-emerald-100",
                        step.status === "IN_PROGRESS" && "bg-cyan-50/50 border-cyan-200",
                        step.status === "PENDING"     && "bg-surface border-border"
                      )}>
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className={cn(
                              "text-sm font-semibold",
                              step.status === "DONE"    && "text-muted line-through",
                              step.status === "PENDING" && "text-muted",
                              step.status === "IN_PROGRESS" && "text-main"
                            )}>
                              {step.title}
                            </p>
                            {step.description && (
                              <p className="text-[12px] text-muted mt-0.5">{step.description}</p>
                            )}
                            {step.assignee && (
                              <p className="text-[11px] text-muted mt-1">
                                Phụ trách: <span className="font-medium">{step.assignee.name}</span>
                              </p>
                            )}
                            {step.completedAt && (
                              <p className="text-[11px] text-emerald-600 mt-0.5">
                                Xong lúc: {formatDate(step.completedAt)}
                              </p>
                            )}
                            {step.dueDate && step.status !== "DONE" && (
                              <p className="text-[11px] text-muted mt-0.5">
                                Hạn: {formatDateOnly(step.dueDate)}
                              </p>
                            )}
                          </div>
                          {step.status === "IN_PROGRESS" && (
                            <button
                              type="button"
                              onClick={() => handleCompleteStep(step.id)}
                              disabled={completing === step.id}
                              className="flex-shrink-0 flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-semibold bg-turquoise text-navy disabled:opacity-50 transition-opacity"
                            >
                              {completing === step.id ? <Spinner className="w-3 h-3" /> : <CheckCircle2 size={12} />}
                              Hoàn thành
                            </button>
                          )}
                        </div>
                      </div>
                    </li>
                  ))}
                </ol>
              </div>
            </div>
          </div>
        ) : (
          <div className="hidden md:flex flex-1 items-center justify-center bg-app">
            <div className="text-center text-muted">
              <Route size={32} className="mx-auto mb-2 opacity-40" />
              <p className="text-sm">Chọn một journey để xem chi tiết</p>
            </div>
          </div>
        )}
      </div>

      {/* Create modal */}
      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Tạo Employee Journey mới">
        <form onSubmit={handleCreate} className="flex flex-col gap-4">
          <div>
            <label htmlFor="journey-form-type" className="block text-[11px] font-semibold text-muted mb-1">Loại Journey *</label>
            <select
              id="journey-form-type"
              required
              value={form.type}
              onChange={(e) => setForm((f) => ({ ...f, type: e.target.value }))}
              className={inputClass}
            >
              {JOURNEY_TYPES.map((t) => (
                <option key={t} value={t}>{TYPE_LABELS[t]}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="journey-form-employee-name" className="block text-[11px] font-semibold text-muted mb-1">Tên nhân viên *</label>
            <input
              id="journey-form-employee-name"
              type="text" required value={form.employeeName}
              onChange={(e) => setForm((f) => ({ ...f, employeeName: e.target.value }))}
              placeholder="Nguyễn Văn A" className={inputClass}
            />
          </div>
          <div>
            <label htmlFor="journey-form-employee-email" className="block text-[11px] font-semibold text-muted mb-1">Email nhân viên</label>
            <input
              id="journey-form-employee-email"
              type="email" value={form.employeeEmail}
              onChange={(e) => setForm((f) => ({ ...f, employeeEmail: e.target.value }))}
              placeholder="nva@coteccons.vn" className={inputClass}
            />
          </div>
          <div>
            <label htmlFor="journey-form-start-date" className="block text-[11px] font-semibold text-muted mb-1">Ngày bắt đầu *</label>
            <input
              id="journey-form-start-date"
              type="date" required value={form.startDate}
              onChange={(e) => setForm((f) => ({ ...f, startDate: e.target.value }))}
              className={inputClass}
            />
          </div>
          <p className="text-xs text-muted">Các bước mặc định sẽ được tạo (IT Setup → HR Onboarding → Manager Meeting). Bạn có thể tùy chỉnh sau.</p>
          <div className="flex justify-end gap-2 pt-1">
            <Button variant="secondary" size="sm" type="button" onClick={() => setCreateOpen(false)}>Huỷ</Button>
            <Button variant="primary" size="sm" type="submit" loading={creating}>Tạo Journey</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
