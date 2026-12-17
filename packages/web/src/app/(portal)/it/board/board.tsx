"use client";
import { useState, useCallback, useMemo } from "react";
import { X, ChevronDown, LayoutGrid, UserCircle2, Clock } from "lucide-react";
import { useRequests, refreshRequests } from "@/hooks/useRequests";
import { BoardColumn } from "./board-column";
import { useToast } from "@/components/ui/Toast";
import { PRIORITY_ORDER, type Request } from "@/types";
import {
  InboxIcon, PlayCircle, PauseCircle, CheckCircle2,
  AlertCircle, Flame, Minus, ArrowDown,
  CalendarX2, CalendarClock, CalendarCheck, Calendar, CalendarDays, CalendarRange, CalendarOff,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { LucideIcon } from "lucide-react";
import { reqCode, isSlaBreached, isAssignedToUser, isRequestUnassigned, type Tab, type GroupBy, getCurrentAssignee } from "../it-utils";

// ─── Types ────────────────────────────────────────────────────────────────────

interface BoardProps {
  searchQuery: string;
  priorityFilter?: string;
  categoryFilter?: string;
  departmentFilter?: string;
  tab?: Tab;
  userId?: string;
  groupBy: GroupBy;
  selected?: Request | null;
  setSelected?: (req: Request | null) => void;
}

interface ColDef {
  id: string;
  label: string;
  icon: LucideIcon;
  accent: string;
  accentText: string;
}

// ─── Static column definitions ───────────────────────────────────────────────

const STATUS_COLUMNS: ColDef[] = [
  { id: "OPEN", label: "Chờ xử lý", icon: InboxIcon, accent: "bg-navy", accentText: "text-navy dark:text-sky-300" },
  { id: "IN_PROGRESS", label: "Đang xử lý", icon: PlayCircle, accent: "bg-turquoise", accentText: "text-[#0B8F8B] dark:text-turquoise" },
  { id: "ON_HOLD", label: "Tạm dừng", icon: PauseCircle, accent: "bg-amber-500", accentText: "text-amber-700 dark:text-amber-300" },
  { id: "RESOLVED", label: "Hoàn thành", icon: CheckCircle2, accent: "bg-emerald-500", accentText: "text-emerald-700 dark:text-emerald-300" },
  { id: "CLOSED", label: "Đóng", icon: X, accent: "bg-gray-500", accentText: "text-gray-700 dark:text-gray-300" },
];

const PRIORITY_COLUMNS: ColDef[] = [
  { id: "CRITICAL", label: "Khẩn cấp", icon: AlertCircle, accent: "bg-red-500", accentText: "text-red-700 dark:text-red-300" },
  { id: "HIGH", label: "Cao", icon: Flame, accent: "bg-orange-500", accentText: "text-orange-700 dark:text-orange-300" },
  { id: "MEDIUM", label: "Trung bình", icon: Minus, accent: "bg-blue-500", accentText: "text-blue-700 dark:text-blue-400" },
  { id: "LOW", label: "Thấp", icon: ArrowDown, accent: "bg-slate-400", accentText: "text-slate-600 dark:text-slate-400" },
];

const DEADLINE_COLUMNS: ColDef[] = [
  { id: "no_deadline", label: "Chưa có deadline", icon: CalendarOff, accent: "bg-slate-300", accentText: "text-slate-500 dark:text-slate-500" },
  { id: "overdue", label: "Quá hạn", icon: CalendarX2, accent: "bg-red-500", accentText: "text-red-700 dark:text-red-300" },
  { id: "today", label: "Hôm nay", icon: CalendarClock, accent: "bg-orange-500", accentText: "text-orange-700 dark:text-orange-300" },
  { id: "tomorrow", label: "Ngày mai", icon: CalendarCheck, accent: "bg-amber-500", accentText: "text-amber-700 dark:text-amber-300" },
  { id: "this_week", label: "Tuần này", icon: CalendarDays, accent: "bg-blue-500", accentText: "text-blue-700 dark:text-blue-400" },
  { id: "next_week", label: "Tuần tới", icon: CalendarRange, accent: "bg-indigo-500", accentText: "text-indigo-700 dark:text-indigo-400" },
  { id: "later", label: "Sau đó", icon: Calendar, accent: "bg-slate-500", accentText: "text-slate-600 dark:text-slate-400" },
  { id: "done", label: "Đã hoàn thành", icon: CheckCircle2, accent: "bg-emerald-500", accentText: "text-emerald-700 dark:text-emerald-300" },
];

export const GROUP_OPTIONS: { value: GroupBy; label: string }[] = [
  { value: "status", label: "Trạng thái" },
  { value: "priority", label: "Độ ưu tiên" },
  { value: "deadline", label: "Đến hạn" },
  { value: "assignee", label: "Người xử lý" },
];

export type { GroupBy };

// ─── Transitions (status-column DnD only) ────────────────────────────────────

const TRANSITIONS: Record<string, Record<string, string>> = {
  OPEN: { IN_PROGRESS: "claim" },
  IN_PROGRESS: { ON_HOLD: "hold", RESOLVED: "complete" },
  ON_HOLD: { IN_PROGRESS: "resume" },
  RESOLVED: { CLOSED: "close" },
};

// ─── Helpers ──────────────────────────────────────────────────────────────────

function deadlineBucket(req: Request): string {
  const dl = req.slaDeadline;
  if (!dl) return "no_deadline";
  const now = new Date();
  const dlDate = new Date(dl);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const tomorrow = new Date(today); tomorrow.setDate(today.getDate() + 1);
  const dayOfWeek = (today.getDay() + 6) % 7;
  const thisWeekStart = new Date(today); thisWeekStart.setDate(today.getDate() - dayOfWeek);
  const thisWeekEnd = new Date(thisWeekStart); thisWeekEnd.setDate(thisWeekStart.getDate() + 7);
  const nextWeekEnd = new Date(thisWeekEnd); nextWeekEnd.setDate(thisWeekEnd.getDate() + 7);
  const dlDay = new Date(dlDate.getFullYear(), dlDate.getMonth(), dlDate.getDate());
  if (req.status === "RESOLVED" || req.status === "CLOSED" || req.status === "REJECTED" || req.status === "CANCELLED") return "done";
  if (dlDay < today) return "overdue";
  if (dlDay.getTime() === today.getTime()) return "today";
  if (dlDay.getTime() === tomorrow.getTime()) return "tomorrow";
  if (dlDay < thisWeekEnd) return "this_week";
  if (dlDay < nextWeekEnd) return "next_week";
  return "later";
}

function sortCards(reqs: Request[]): Request[] {
  return reqs.slice().sort((a, b) => {
    const pa = PRIORITY_ORDER[a.priority] ?? 0;
    const pb = PRIORITY_ORDER[b.priority] ?? 0;
    if (pa !== pb) return pb - pa;
    return (Date.parse(a.createdAt ?? "") || 0) - (Date.parse(b.createdAt ?? "") || 0);
  });
}

// ─── Group-by dropdown (exported so queue/page can render it in the filter bar) ─

export function GroupByDropdown({ value, onChange }: { value: GroupBy; onChange: (v: GroupBy) => void }) {
  const [open, setOpen] = useState(false);
  const current = GROUP_OPTIONS.find((o) => o.value === value)!;
  return (
    <div className="relative">
      <button
        id="board-groupby-btn"
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((p) => !p)}
        className={cn(
          "flex items-center gap-1.5 px-3 h-7 text-[12px] font-medium rounded-lg border border-border bg-app",
          "text-main hover:bg-muted/5 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-navy",
          "dark:border-slate-700/60 dark:text-slate-200 dark:hover:bg-slate-700/40"
        )}
      >
        <LayoutGrid size={13} aria-hidden="true" />
        <span>Nhóm theo: <strong>{current.label}</strong></span>
        <ChevronDown size={12} className={cn("transition-transform", open && "rotate-180")} />
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-10" onClick={() => setOpen(false)} />
          <ul
            role="listbox"
            aria-label="Chọn chế độ nhóm"
            className={cn(
              "absolute right-0 top-full mt-1 z-20 min-w-[160px] rounded-xl border border-border bg-surface shadow-lg py-1",
              "dark:border-slate-700 dark:bg-slate-800"
            )}
          >
            {GROUP_OPTIONS.map((opt) => (
              <li key={opt.value} role="option" aria-selected={opt.value === value}>
                <button
                  type="button"
                  onClick={() => { onChange(opt.value); setOpen(false); }}
                  className={cn(
                    "w-full text-left px-4 py-2 text-[13px] transition-colors flex items-center gap-2",
                    opt.value === value
                      ? "bg-navy/8 text-navy font-semibold dark:bg-turquoise/10 dark:text-turquoise"
                      : "text-main hover:bg-app dark:hover:bg-slate-700/40"
                  )}
                >
                  {opt.value === value && <span className="w-1.5 h-1.5 rounded-full bg-navy dark:bg-turquoise" />}
                  {opt.value !== value && <span className="w-1.5 h-1.5" />}
                  {opt.label}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

// ─── Main Board component ─────────────────────────────────────────────────────

export function Board({
  searchQuery,
  priorityFilter,
  categoryFilter,
  departmentFilter = "",
  tab = "all",
  userId,
  groupBy,
  selected,
  setSelected,
}: BoardProps) {
  const { toast } = useToast();
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [draggingStatus, setDraggingStatus] = useState<string | null>(null);
  // For assignee mode: track which assignee column the card came from
  const [draggingAssigneeId, setDraggingAssigneeId] = useState<string | null>(null);

  function startDrag(id: string, fromStatus: string) {
    setDraggingId(id);
    setDraggingStatus(fromStatus);
    // Resolve the assignee for this card from the active data
    const cardReq = activeReqs.requests.find((r) => r.id === id);
    const currAssignee = cardReq ? getCurrentAssignee(cardReq) : null;
    setDraggingAssigneeId(
      currAssignee?.id ?? null
    );
  }
  function endDrag() {
    setDraggingId(null);
    setDraggingStatus(null);
    setDraggingAssigneeId(null);
  }

  // ── Data fetching ──────────────────────────────────────────────────────────
  const sharedOpts = {
    limit: 100,
    assignedToMe: tab === "mine",
    departmentId: departmentFilter || undefined,
    category: categoryFilter || undefined,
    priority: priorityFilter || undefined,
    search: searchQuery || undefined,
  };

  // Shared pool for status / priority / deadline / assignee groupings
  const activeReqs = useRequests({ ...sharedOpts, limit: 200 });

  // ── Tab / SLA filter ───────────────────────────────────────────────────────
  const applyTabFilter = useCallback(
    (reqs: Request[]) =>
      reqs.filter((r) => {
        if (tab === "mine" && !isAssignedToUser(r, userId)) return false;
        if (tab === "unassigned" && !isRequestUnassigned(r)) return false;
        if (tab === "sla" && !isSlaBreached(r)) return false;
        return true;
      }),
    [tab, userId]
  );

  // ── Grouped data (status / priority / deadline / assignee) ─────────────────
  const groupedData = useMemo(() => {
    const base = sortCards(applyTabFilter(activeReqs.requests));
    const byStatus: Record<string, Request[]> = { OPEN: [], IN_PROGRESS: [], ON_HOLD: [], RESOLVED: [], CLOSED: [] };
    const byPriority: Record<string, Request[]> = { CRITICAL: [], HIGH: [], MEDIUM: [], LOW: [] };
    const byDeadline: Record<string, Request[]> = { today: [] };
    // Assignee grouping: one entry per unique assignee + one for unassigned
    const byAssignee = new Map<string, { requests: Request[]; label: string }>();
    byAssignee.set("__unassigned__", { requests: [], label: "Chưa được gán" });

    for (const req of base) {
      if (byStatus[req.status]) {
        byStatus[req.status].push(req);
      }

      if (!["RESOLVED", "CLOSED", "REJECTED"].includes(req.status)) {
        byPriority[req.priority]?.push(req);
      }
      // Resolved/closed/rejected requests are excluded from priority board

      const bucket = deadlineBucket(req);
      if (!byDeadline[bucket]) {
        byDeadline[bucket] = [];
      }
      byDeadline[bucket].push(req);

      const currentAssignee = getCurrentAssignee(req);
      const key = currentAssignee?.id ?? "__unassigned__";
      if (!byAssignee.has(key)) {
        const name = currentAssignee?.name ?? currentAssignee?.email ?? "Người dùng";
        byAssignee.set(key, { requests: [], label: name });
      }
      byAssignee.get(key)!.requests.push(req);
    }
    return { byStatus, byPriority, byDeadline, byAssignee, isLoading: activeReqs.isLoading };
  }, [activeReqs.requests, activeReqs.isLoading, applyTabFilter]);

  // ── Assignee columns (dynamic, derived from data) ─────────────────────────
  const assigneeColumns = useMemo<ColDef[]>(() => {
    const cols: ColDef[] = [];
    for (const [key, { label }] of groupedData.byAssignee.entries()) {
      const isUnassigned = key === "__unassigned__";
      cols.push({
        id: key,
        label: isUnassigned ? "Chưa được gán" : label,
        icon: UserCircle2,
        accent: isUnassigned ? "bg-slate-400" : "bg-navy",
        accentText: isUnassigned ? "text-slate-500 dark:text-slate-400" : "text-navy dark:text-sky-300",
      });
    }
    // Unassigned first, then alphabetical
    return cols.sort((a, b) => {
      if (a.id === "__unassigned__") return -1;
      if (b.id === "__unassigned__") return 1;
      return a.label.localeCompare(b.label, "vi");
    });
  }, [groupedData.byAssignee]);

  const deadlineColumns = useMemo<ColDef[]>(() => {
    return DEADLINE_COLUMNS.filter((col) => !!groupedData.byDeadline[col.id]);
  }, [groupedData.byDeadline]);


  // ── Status DnD drop handler ────────────────────────────────────────────────
  const handleStatusDrop = useCallback(
    async (newStatus: string) => {
      if (!draggingId || !draggingStatus) return;
      const id = draggingId;
      const fromStatus = draggingStatus;
      endDrag();

      const endpoint = TRANSITIONS[fromStatus]?.[newStatus];
      if (!endpoint) {
        toast(`Không thể chuyển từ "${fromStatus}" sang "${newStatus}" qua bảng này.`, "error");
        return;
      }
      try {
        const res = await fetch(`/api/requests/${encodeURIComponent(id)}/${endpoint}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: "{}",
        });
        if (!res.ok) {
          const body = await res.json().catch(() => ({}));
          throw new Error((body as { error?: string })?.error ?? `HTTP ${res.status}`);
        }
        await refreshRequests();
        toast("Cập nhật trạng thái thành công", "success");
      } catch (err) {
        toast(`Cập nhật thất bại: ${err instanceof Error ? err.message : "Lỗi không xác định"}`, "error");
        await refreshRequests();
      }
    },
    [draggingId, draggingStatus, toast]
  );

  // ── Assignee DnD drop handler ──────────────────────────────────────────────
  const handleAssigneeDrop = useCallback(
    async (toAssigneeId: string) => {
      if (!draggingId) return;
      const id = draggingId;
      endDrag();

      if (toAssigneeId === "__unassigned__") {
        toast("Không thể bỏ gán người xử lý từ bảng này", "error");
        return;
      }
      if (toAssigneeId === (draggingAssigneeId ?? "__unassigned__")) return; // same column

      try {
        const res = await fetch(`/api/requests/${encodeURIComponent(id)}/assign`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ assigneeId: toAssigneeId }),
        });
        const body = await res.json().catch(() => ({})) as Record<string, unknown>;
        if (!res.ok) {
          throw new Error((body as { error?: string })?.error ?? `HTTP ${res.status}`);
        }
        if (selected?.id === id && body?.id && setSelected) {
          setSelected(body as unknown as Request);
        }
        await refreshRequests();
        toast("Phân công người xử lý thành công", "success");
      } catch (err) {
        toast(`Thất bại: ${err instanceof Error ? err.message : "Lỗi không xác định"}`, "error");
        await refreshRequests();
      }
    },
    [draggingId, draggingAssigneeId, selected, setSelected, toast]
  );

  // ── Resolve columns + data ─────────────────────────────────────────────────
  const columns: ColDef[] =
    groupBy === "status" ? STATUS_COLUMNS :
      groupBy === "priority" ? PRIORITY_COLUMNS :
        groupBy === "assignee" ? assigneeColumns :
          deadlineColumns;

  function getColRequests(colId: string): Request[] {
    if (groupBy === "status") return groupedData.byStatus[colId] ?? [];
    if (groupBy === "priority") return groupedData.byPriority[colId] ?? [];
    if (groupBy === "assignee") return groupedData.byAssignee.get(colId)?.requests ?? [];
    return groupedData.byDeadline[colId] ?? [];
  }

  function getColLoading(colId: string): boolean {
    return groupedData.isLoading;
  }

  function getCanDrop(colId: string): boolean {
    if (groupBy === "status") {
      return draggingStatus ? !!TRANSITIONS[draggingStatus]?.[colId] : false;
    }
    if (groupBy === "assignee") {
      if (!draggingId) return false;
      if (colId === "__unassigned__") return false;          // can't un-assign
      const fromAssignee = draggingAssigneeId ?? "__unassigned__";
      return colId !== fromAssignee;                         // different assignee = valid drop
    }
    // priority / deadline — no DnD
    return false;
  }

  function getDropHandler(colId: string) {
    if (groupBy === "status") return handleStatusDrop;
    if (groupBy === "assignee") return handleAssigneeDrop;
    return () => { };
  }

  // ── Render ─────────────────────────────────────────────────────────────────
  return (
    <div className="flex flex-col flex-1 overflow-hidden">
      <div className={cn(
        "flex flex-1 overflow-hidden transition-all duration-200 min-w-0",
        selected ? "hidden lg:flex" : "flex-1"
      )}>
        <div
          role="region"
          aria-label="Bảng yêu cầu IT"
          className="flex-1 overflow-x-auto overflow-y-hidden"
        >
          <div className="flex gap-4 p-5 pb-8 h-full min-w-fit">
            {columns.map((col) => {
              const canDrop = getCanDrop(col.id);
              return (
                <BoardColumn
                  key={col.id}
                  id={col.id}
                  label={col.label}
                  icon={col.icon}
                  accent={col.accent}
                  accentText={col.accentText}
                  requests={getColRequests(col.id)}
                  isLoading={getColLoading(col.id)}
                  draggingId={draggingId}
                  canDrop={canDrop}
                  isDragging={!!draggingId}
                  onDragStart={(id, fromStatus) => startDrag(id, fromStatus)}
                  onDragEnd={endDrag}
                  onDrop={getDropHandler(col.id)}
                  onCardClick={(req) => setSelected?.(req)}
                />
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
