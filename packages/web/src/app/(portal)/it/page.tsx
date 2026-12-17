"use client";
import { useState, useMemo, useEffect, useRef, Suspense, type KeyboardEvent, Fragment } from "react";
import { useSearchParams } from "next/navigation";
import { type Request, VALID_IT_PRIORITIES, IT_PRIORITY_LABELS, VALID_CATEGORIES, CATEGORY_LABELS, STATUS_FILTERS } from "@/types";
import { CreateRequestModal } from "@/components/requests/CreateRequestModal";
import { Search, X, List, LayoutGrid, ChevronLeft, ChevronRight } from "lucide-react";
import { useSession } from "next-auth/react";
import { useRequests, refreshRequests } from "@/hooks/useRequests";
import useSWR from "swr";
import { fetcher } from "@/lib/fetcher";
import { Board, GROUP_OPTIONS } from "./board/board";
import { ITQueuePage } from "./it-queue";
import { cn } from "@/lib/utils";
import { reqCode, isSlaBreached, isAssignedToUser, isRequestUnassigned, type Tab, type GroupBy } from "./it-utils";
import { RequestDetail } from "@/components/requests/RequestDetail";
import { TopBar } from "@/components/layout/TopBar";
import { MultiSelectFilter } from "@/components/ui/MultiSelectFilter";
import { Spinner } from "@/components/ui/Spinner";

type ViewMode = "queue" | "board";
const REQUEST_LIST_LIMIT = 100;

function requestVersion(req: Request): number {
  const value = Date.parse(req.updatedAt ?? "");
  return Number.isFinite(value) ? value : -Infinity;
}

function ItContent() {
  const searchParams = useSearchParams();
  const requestIdParam = searchParams.get("request");

  const { data: session } = useSession();
  const userId = (session?.user as unknown as Record<string, string>)?.id;

  const [viewMode, setViewMode] = useState<ViewMode>("queue");
  const [tab, setTab] = useState<Tab>("all");
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [selected, setSelected] = useState<Request | null>(null);
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(50);

  // Filter states (sent server-side)
  const [priorityFilter, setPriorityFilter] = useState<string[]>([]);
  const [statusFilter, setStatusFilter] = useState<string[]>([]);
  const [categoryFilter, setCategoryFilter] = useState<string[]>([]);
  const [departmentFilter, setDepartmentFilter] = useState<string[]>([]);
  const [groupBy, setGroupBy] = useState<GroupBy>("status");
  const detailCloseRef = useRef<HTMLButtonElement>(null);

  // Debounce search
  useEffect(() => {
    const t = setTimeout(() => { setDebouncedSearch(search.trim()); setPage(1); }, 300);
    return () => clearTimeout(t);
  }, [search]);

  // Fetch departments list
  const { data: deptData } = useSWR<{ data: any[] }>("/api/departments/list", fetcher);
  const departments = useMemo(() => deptData?.data ?? [], [deptData]);

  const priorityOptions = useMemo(() => VALID_IT_PRIORITIES.map((p) => ({ label: IT_PRIORITY_LABELS[p], value: p })), []);
  const statusOptions = useMemo(() => STATUS_FILTERS.filter(f => f.value !== "").map((f) => ({ label: f.label, value: f.value })), []);
  const categoryOptions = useMemo(() => VALID_CATEGORIES.map((c) => ({ label: CATEGORY_LABELS[c], value: c })), []);
  // const departmentOptions = useMemo(() => departments.map((d: any) => ({ label: d.displayName, value: d.id })), [departments]);

  // Fetch server-side filtered + paginated results
  const { requests, total, counts, isLoading, mutate, totalPages } = useRequests({
    limit: limit,
    page: page,
    assignedToMe: tab === "mine" ? true : undefined,
    unassigned: tab === "unassigned" ? true : undefined,
    slaBreached: tab === "sla" ? true : undefined,
    departmentId: departmentFilter.length > 0 ? departmentFilter.join(",") : undefined,
    category: categoryFilter.length > 0 ? categoryFilter.join(",") : undefined,
    priority: viewMode === "queue" && priorityFilter.length > 0 ? priorityFilter.join(",") : undefined,
    status: viewMode === "queue" && statusFilter.length > 0 ? statusFilter.join(",") : undefined,
    search: debouncedSearch || undefined,
  });

  const filtered = useMemo(() => {
    let list = requests;

    // Dedup by id keeping newest
    const idMap = new Map<string, Request>();
    for (const r of list) {
      if (r.id === null || r.id === undefined) continue;
      const key = String(r.id);
      const existing = idMap.get(key);
      const ts = (v: string | undefined) => { const n = Date.parse(v ?? ""); return Number.isFinite(n) ? n : -Infinity; };
      if (!existing || ts(r.updatedAt) > ts(existing.updatedAt)) {
        idMap.set(key, r);
      }
    }
    list = Array.from(idMap.values());

    const q = search.trim().toLowerCase();
    if (q) list = list.filter(r =>
      (r.title ?? "").toLowerCase().includes(q) ||
      (r.requester?.name ?? "").toLowerCase().includes(q) ||
      (r.publicRequesterName ?? "").toLowerCase().includes(q) ||
      (r.publicRequesterEmail ?? "").toLowerCase().includes(q) ||
      (r.department?.displayName ?? "").toLowerCase().includes(q) ||
      reqCode(r).toLowerCase().includes(q)
    );

    // Sort: active requests first, RESOLVED below, CLOSED/CANCELLED/REJECTED at bottom
    const STATUS_RANK: Record<string, number> = {
      PENDING_APPROVAL: 0,
      OPEN: 0,
      IN_PROGRESS: 0,
      ON_HOLD: 1,
      RESOLVED: 1,
      REJECTED: 1,
      CLOSED: 2,
      CANCELLED: 2,
    };
    list = list.slice().sort((a, b) => {
      const ra = STATUS_RANK[a.status] ?? 3;
      const rb = STATUS_RANK[b.status] ?? 3;
      if (ra !== rb) return ra - rb;
      // Same group: sort by updatedAt desc (newest first)
      return Date.parse(b.updatedAt ?? "") - Date.parse(a.updatedAt ?? "");
    });

    return list;
  }, [requests, search]);

  // Auto select request from URL query param `request`
  useEffect(() => {
    if (!requestIdParam) return;
    if (selected && selected.id === requestIdParam) return;
    const found = requests.find(r => r.id === requestIdParam);
    if (found) {
      setSelected(found);
    } else {
      fetch(`/api/requests/${encodeURIComponent(requestIdParam)}`)
        .then(res => res.ok ? res.json() : null)
        .then(data => {
          if (data?.data) setSelected(data.data);
        })
        .catch(() => { });
    }
  }, [requestIdParam, requests, selected]);

  // Sync selected request when updated in list without wiping detail pane
  useEffect(() => {
    if (!selected) return;
    const nextSelected = filtered.find(r => r.id === selected.id);
    if (nextSelected && requestVersion(nextSelected) > requestVersion(selected)) {
      setSelected(nextSelected);
    }
  }, [filtered, selected]);


  const TABS: { key: Tab; label: string; danger?: boolean; disabledWhenAssignee?: boolean }[] = [
    { key: "all", label: "Tất cả" },
    { key: "mine", label: "Của tôi", disabledWhenAssignee: true },
    { key: "unassigned", label: "Chưa gán", disabledWhenAssignee: true },
    { key: "sla", label: "Vượt SLA", danger: true },
  ];

  // Auto-reset tab when switching to assignee grouping
  useEffect(() => {
    if (viewMode === "board" && groupBy === "assignee" && (tab === "mine" || tab === "unassigned")) {
      setTab("all");
    }
  }, [groupBy, viewMode, tab]);

  function selectTabAt(index: number) {
    const next = TABS[(index + TABS.length) % TABS.length];
    setTab(next.key);
    setPage(1);
    requestAnimationFrame(() => document.getElementById(`queue-tab-${next.key}`)?.focus());
  }

  function handleTabKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    if (event.key === "ArrowRight" || event.key === "ArrowDown") { event.preventDefault(); selectTabAt(index + 1); }
    else if (event.key === "ArrowLeft" || event.key === "ArrowUp") { event.preventDefault(); selectTabAt(index - 1); }
    else if (event.key === "Home") { event.preventDefault(); selectTabAt(0); }
    else if (event.key === "End") { event.preventDefault(); selectTabAt(TABS.length - 1); }
    else if (event.key === "Enter" || event.key === " " || event.code === "Space") { event.preventDefault(); selectTabAt(index); }
  }

  return (
    <div className="flex flex-col h-full overflow-hidden bg-app">

      {/* ── Page header ─────────────────────────────────────────────────────── */}
      <span id="queue-search-group-label" className="sr-only">Bộ lọc tìm kiếm yêu cầu đồng bộ</span>
      <TopBar
        title="Yêu cầu hỗ trợ"
        subtitle={
          <span className="flex items-center gap-1.5 px-2 py-0.5 text-[10px] font-semibold dark:text-emerald-400 select-none">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 inline-block animate-pulse" />
            Hệ thống hoạt động
          </span>
        }
      >
        <div className="flex items-center gap-3 whitespace-nowrap">
          {/* View toggle */}
          <div
            role="group"
            aria-label="Chế độ xem"
            className="flex items-center rounded-lg border border-border bg-app overflow-hidden"
          >
            <button
              id="view-toggle-queue"
              type="button"
              role="radio"
              aria-checked={viewMode === "queue"}
              aria-label="Chế độ danh sách"
              onClick={() => setViewMode("queue")}
              className={cn(
                "flex items-center gap-1.5 px-3 h-8 text-[12px] font-medium transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-navy focus-visible:ring-inset",
                viewMode === "queue" ? "bg-navy text-white" : "text-muted hover:text-main hover:bg-muted/5"
              )}
            >
              <List size={13} aria-hidden="true" />
              <span>Danh sách</span>
            </button>
            <button
              id="view-toggle-board"
              type="button"
              role="radio"
              aria-checked={viewMode === "board"}
              aria-label="Chế độ bảng"
              onClick={() => setViewMode("board")}
              className={cn(
                "flex items-center gap-1.5 px-3 h-8 text-[12px] font-medium transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-navy focus-visible:ring-inset",
                viewMode === "board" ? "bg-navy text-white" : "text-muted hover:text-main hover:bg-muted/5"
              )}
            >
              <LayoutGrid size={13} aria-hidden="true" />
              <span>Bảng</span>
            </button>
          </div>

          <div className="relative" role="search" aria-labelledby="queue-search-group-label">
            <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted pointer-events-none" />
            <label htmlFor="queue-global-search" className="sr-only">Tìm kiếm yêu cầu, đồng bộ với bộ lọc bảng</label>
            <span id="queue-search-sync" className="sr-only">Hai ô tìm kiếm trên trang này dùng chung một bộ lọc danh sách yêu cầu.</span>
            <input
              id="queue-global-search"
              type="text"
              aria-describedby="queue-search-sync"
              placeholder="Tìm mã, nhân viên, tiêu đề..."
              value={search}
              onChange={e => setSearch(e.target.value)}
              className="pl-8 pr-12 py-1.5 text-[13px] border border-border rounded-md bg-surface text-main focus:ring-2 focus:ring-[#10CFC9]/30 focus:border-[#10CFC9] outline-none w-72 transition-all placeholder:text-muted"
            />
            {search && (
              <button type="button" aria-label="Xóa nội dung tìm kiếm" onClick={() => setSearch("")} className="absolute right-0 top-1/2 inline-flex min-h-11 min-w-11 -translate-y-1/2 items-center justify-center rounded text-muted hover:text-main focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#10CFC9] focus-visible:ring-offset-2">
                <X size={12} />
              </button>
            )}
          </div>
          <CreateRequestModal />
        </div>
      </TopBar>
      {/* ── Tab & Filter bar ────────────────────────────────────────────────── */}
      <div className="bg-surface border-b border-border px-6 flex items-center justify-between gap-4 flex-shrink-0">
        {/* Left side: Tab list */}
        <div className="flex items-center" role="tablist" aria-label="Lọc trạng thái yêu cầu">
          {TABS.map((t, index) => (
            <button
              key={t.key}
              id={`queue-tab-${t.key}`}
              type="button"
              role="tab"
              aria-selected={tab === t.key}
              aria-controls="queue-tab-panel"
              tabIndex={tab === t.key ? 0 : -1}
              aria-label={t.label}
              disabled={viewMode === "board" && groupBy === "assignee" && !!t.disabledWhenAssignee}
              onClick={() => { setTab(t.key); setPage(1); }}
              onKeyDown={(event) => handleTabKeyDown(event, index)}
              className={cn(
                "px-1 mr-5 py-3 text-[13px] font-medium flex items-center gap-1 border-b-2 transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-navy focus-visible:ring-offset-2",
                viewMode === "board" && groupBy === "assignee" && t.disabledWhenAssignee
                  ? "border-transparent text-muted/30 cursor-not-allowed"
                  : tab === t.key
                    ? "border-navy text-navy font-semibold"
                    : "border-transparent text-muted hover:text-main"
              )}
            >
              {t.label}
              <span className={cn(
                "text-[12px]",
                tab === t.key
                  ? t.danger ? "text-red-500" : "text-main"
                  : t.danger ? "text-red-500" : "text-muted"
              )}>
                {counts && counts[t.key as keyof typeof counts] !== undefined ? (
                  <><span> · </span><span className="sr-only">Số lượng: </span>{counts[t.key as keyof typeof counts]}</>
                ) : tab === t.key ? (
                  <><span> · </span><span className="sr-only">Số lượng: </span>{total}</>
                ) : null}
              </span>
            </button>
          ))}
        </div>

        {/* Right side: Filters group */}
        <div className="flex items-center gap-3.5 text-[12.5px] ml-auto whitespace-nowrap">


          {(priorityFilter.length > 0 || statusFilter.length > 0 || categoryFilter.length > 0 || departmentFilter.length > 0 || search) && (
            <button
              type="button"
              onClick={() => {
                setPriorityFilter([]);
                setStatusFilter([]);
                setCategoryFilter([]);
                setDepartmentFilter([]);
                setSearch("");
              }}
              className="text-[12px] text-muted hover:text-red-500 flex items-center gap-1 transition-colors font-medium mr-1"
            >
              <X size={13} />
              <span>Xóa tất cả bộ lọc</span>
            </button>
          )}

          {/* Priority filter — queue/list view only */}
          {viewMode === "queue" && (
            <MultiSelectFilter
              label="Độ ưu tiên"
              options={priorityOptions}
              selectedValues={priorityFilter}
              onChange={setPriorityFilter}
            />
          )}

          {/* Status filter — queue/list view only */}
          {viewMode === "queue" && (
            <MultiSelectFilter
              label="Trạng thái"
              options={statusOptions}
              selectedValues={statusFilter}
              onChange={setStatusFilter}
            />
          )}

          {/* Group-by selector — board view only */}
          {viewMode === "board" && (
            <div className="flex items-center gap-1.5 text-[12px]">
              <span className="text-muted font-medium">Nhóm theo:</span>
              <select value={groupBy} onChange={(e) => setGroupBy(e.target.value as GroupBy)} className="text-[12px] border border-border rounded-md px-2 py-1 bg-surface text-main focus:outline-none focus:ring-2 focus:ring-[#10CFC9] cursor-pointer dark:bg-slate-800">
                {GROUP_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>{opt.label}</option>
                ))}
              </select>
            </div>
          )}

          {/* Category filter */}
          <MultiSelectFilter
            label="Danh mục"
            options={categoryOptions}
            selectedValues={categoryFilter}
            onChange={setCategoryFilter}
          />

          {/* Department filter */}
          {/* <MultiSelectFilter
            label="Phòng ban"
            options={departmentOptions}
            selectedValues={departmentFilter}
            onChange={setDepartmentFilter}
          /> */}
        </div>
      </div>

      <div className="flex-1 flex overflow-hidden">
        {/* ── Board view ────────────────────────────────────────────────── */}
        {viewMode === "board" && (
          <Board
            searchQuery={search}
            priorityFilter={priorityFilter.join(",")}
            categoryFilter={categoryFilter.join(",")}
            departmentFilter={departmentFilter.join(",")}
            tab={tab}
            userId={userId}
            groupBy={groupBy}
            selected={selected}
            setSelected={setSelected}
          />
        )}

        {/* ── Queue (list) view ─────────────────────────────────────────── */}
        {viewMode === "queue" && (
          <div className="flex-1 flex flex-col overflow-hidden min-w-0">
            <ITQueuePage
              tab={tab}
              filtered={filtered}
              isLoading={isLoading}
              selected={selected}
              setSelected={setSelected}
              onMutate={mutate}
            />
            {total > 0 && (
              <div className="flex-shrink-0 flex items-center justify-between px-5 py-3 border-t border-border bg-surface">
                <div className="flex items-center gap-2">
                  <p className="text-[13px] text-main">Số lượng </p>
                  <select
                    value={limit}
                    onChange={(e) => {
                      setLimit(Number(e.target.value));
                      setPage(1);
                    }}
                    className="text-[12px] w-[70px] border border-border rounded px-1 py-1 bg-surface text-main outline-none focus:border-[#10CFC9] focus:ring-1 focus:ring-[#10CFC9]"
                  >
                    <option value={20}>20</option>
                    <option value={50}>50</option>
                    <option value={100}>100</option>
                  </select>
                  <p className="text-[13px] text-muted  mr-5">
                    Hiển thị <span className="font-medium text-main">{Math.min((page - 1) * limit + 1, total)} - {Math.min(page * limit, total)}</span> / <span className="font-medium text-main">{total}</span> yêu cầu
                  </p>

                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={page <= 1}
                    onClick={() => setPage(p => Math.max(1, p - 1))}
                    className="flex h-8 items-center justify-center rounded px-3 text-[13px] font-medium text-main hover:bg-muted/10 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <ChevronLeft size={16} />
                  </button>
                  <div className="flex items-center">
                    {Array.from({ length: totalPages }, (_, i) => i + 1)
                      .filter(p => p === 1 || p === totalPages || Math.abs(p - page) <= 1)
                      .map((p, i, arr) => {
                        const prev = arr[i - 1];
                        return (
                          <Fragment key={p}>
                            {prev && p - prev > 1 && (
                              <span className="px-2 text-muted">...</span>
                            )}
                            <button
                              type="button"
                              onClick={() => setPage(p)}
                              className={cn(
                                "flex h-8 min-w-8 items-center justify-center rounded px-2 text-[13px] font-medium",
                                p === page ? "bg-navy text-white" : "text-main hover:bg-muted/10"
                              )}
                            >
                              {p}
                            </button>
                          </Fragment>
                        );
                      })}
                  </div>
                  <button
                    type="button"
                    disabled={page >= totalPages}
                    onClick={() => setPage(p => Math.min(totalPages, p + 1))}
                    className="flex h-8 items-center justify-center rounded px-3 text-[13px] font-medium text-main hover:bg-muted/10 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <ChevronRight size={16} />
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
        {/* ── Detail pane ────────────────────────────────────────────────── */}
        {selected && (
          <div id={`request-detail-panel-${selected.id}`} role="region" aria-label={`Chi tiết yêu cầu ${reqCode(selected)}`} className="flex-1 border-l border-border overflow-hidden bg-surface min-w-0 flex flex-col lg:w-[50%] lg:max-w-[50%] lg:flex-shrink-0">
            <h2 className="sr-only">Chi tiết yêu cầu hỗ trợ</h2>
            <div className="flex items-center justify-between px-5 py-2.5 border-b border-border flex-shrink-0 bg-app/70">
              <span className="text-[11px] font-mono text-muted font-medium">{reqCode(selected)}</span>
              <button
                ref={detailCloseRef}
                aria-label="Đóng chi tiết yêu cầu"
                onClick={() => setSelected(null)}
                className="p-1 rounded hover:bg-muted/10 text-muted hover:text-main transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-navy focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
              >
                <X size={14} />
              </button>
            </div>
            <div className="flex-1 overflow-hidden">
              <RequestDetail
                request={selected}
                onUpdate={(u) => { setSelected(u); refreshRequests(); }}
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default function ItIndex() {
  return (
    <Suspense fallback={
      <div className="flex items-center justify-center h-full min-h-[400px] bg-app">
        <Spinner className="w-8 h-8" />
      </div>
    }>
      <ItContent />
    </Suspense>
  );
}