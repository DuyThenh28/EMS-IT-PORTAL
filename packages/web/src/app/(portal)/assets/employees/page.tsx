"use client";
import { useState, useRef, useEffect } from "react";
import useSWR from "swr";
import { TopBar } from "@/components/layout/TopBar";
import { Spinner } from "@/components/ui/Spinner";
import { EmptyState } from "@/components/ui/EmptyState";
import { cn } from "@/lib/utils";
import { Search, X, UserCheck, UserX, Clock, Building2, MapPin, ChevronRight } from "lucide-react";

interface Employee {
  id: string;
  code: string | null;
  name: string;
  department: string | null;
  orgStructureId: string | null;
  jobTitle: string | null;
  employeeLevel: string | null;
  gender: string | null;
  dob: string | null;
  businessEmail: string | null;
  mobilePhone: string | null;
  idNumber: string | null;
  directSupervisorId: string | null;
  dateEmployment: string | null;
  officialDate: string | null;
  dateQuit: string | null;
  businessUnit: string | null;
  manualOverride: boolean;
  workBlock: "van_phong" | "cong_truong" | null;
}

interface Stint extends Employee {
  isDept: boolean | null;
}

interface HistoryResponse {
  idNumber: string;
  stints: Stint[];
}

const fetcher = (url: string) =>
  fetch(url, { credentials: "include" }).then(async (r) => {
    if (!r.ok) {
      const text = await r.text();
      let msg = `HTTP ${r.status}`;
      try { msg = JSON.parse(text).error ?? msg; } catch { /* non-JSON */ }
      return Promise.reject(new Error(msg));
    }
    return r.json();
  });

const PAGE_SIZE = 50;

// Compare date strings (YYYY-MM-DD) in local time — consistent with backend's setHours(0,0,0,0)
function todayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function empStatus(emp: Pick<Employee, "dateQuit" | "officialDate">) {
  const today = todayStr();
  const dq = fmtDate(emp.dateQuit);
  if (dq && dq <= today) return "quit" as const;
  const od = fmtDate(emp.officialDate);
  if (od && od <= today) return "official" as const;
  return "probation" as const;
}

function StatusBadge({ emp }: { emp: Pick<Employee, "dateQuit" | "officialDate"> }) {
  const s = empStatus(emp);
  if (s === "quit") return <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-red-600 bg-red-50 px-2 py-0.5 rounded"><UserX size={11} />Đã nghỉ</span>;
  if (s === "official") return <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded"><UserCheck size={11} />Chính thức</span>;
  return <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-700 bg-amber-50 px-2 py-0.5 rounded"><Clock size={11} />Thử việc</span>;
}

function BizUnitBadge({ unit }: { unit: string | null }) {
  const u = (unit ?? "CTD").trim().toLowerCase();
  const isUni = u.includes("uni") || u.includes("unc");
  return (
    <span className={cn(
      "inline-block text-[10px] font-bold px-1.5 py-px rounded uppercase tracking-wide",
      isUni ? "bg-purple-100 text-purple-700" : "bg-blue-100 text-blue-700"
    )}>
      {isUni ? "UNC" : "CTD"}
    </span>
  );
}

function WorkBlockBadge({ workBlock }: { workBlock: "van_phong" | "cong_truong" | null }) {
  if (!workBlock) return null;
  return workBlock === "cong_truong" ? (
    <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-px rounded bg-orange-100 text-orange-700">
      <MapPin size={9} />Công trường
    </span>
  ) : (
    <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-px rounded bg-sky-100 text-sky-700">
      <Building2 size={9} />Văn phòng
    </span>
  );
}

function fmtDate(d: string | null | undefined) {
  if (!d) return null;
  const s = d.trim();
  if (!s || s === "N/A" || s === "0000-00-00") return null;
  return s.slice(0, 10);
}

function StintCard({ stint, isCurrent }: { stint: Stint; isCurrent: boolean }) {
  const s = empStatus(stint);
  const from = fmtDate(stint.dateEmployment);
  const official = fmtDate(stint.officialDate);
  const to = fmtDate(stint.dateQuit);

  return (
    <div className={cn(
      "relative pl-8 pb-5 last:pb-0",
      "before:absolute before:left-[11px] before:top-6 before:bottom-0 before:w-px before:bg-app last:before:hidden"
    )}>
      {/* dot */}
      <span className={cn(
        "absolute left-0 top-1 w-6 h-6 rounded-full border-2 flex items-center justify-center flex-shrink-0",
        isCurrent && s !== "quit"
          ? "border-emerald-400 bg-emerald-50"
          : s === "quit"
            ? "border-border bg-app"
            : "border-amber-400 bg-amber-50"
      )}>
        {stint.isDept === false
          ? <MapPin size={11} className={isCurrent && s !== "quit" ? "text-emerald-500" : "text-muted"} />
          : <Building2 size={11} className={isCurrent && s !== "quit" ? "text-emerald-500" : "text-muted"} />
        }
      </span>

      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 flex-wrap">
            <BizUnitBadge unit={stint.businessUnit} />
            {stint.isDept !== null && (
              <span className={cn(
                "inline-block text-[9px] font-bold px-1 py-px rounded uppercase tracking-wide",
                stint.isDept === false
                  ? "bg-orange-100 text-orange-600"
                  : "bg-sky-100 text-sky-700"
              )}>
                {stint.isDept === false ? "Dự án" : "Phòng ban"}
              </span>
            )}
            <span className="text-[13px] font-semibold text-main">{stint.businessUnit ?? "—"}</span>
          </div>
          {stint.department && (
            <p className="text-[12px] text-muted mt-0.5">{stint.department}{stint.jobTitle ? ` · ${stint.jobTitle}` : ""}</p>
          )}
          {stint.employeeLevel && (
            <p className="text-[11px] text-muted mt-0.5">{stint.employeeLevel}</p>
          )}
        </div>
        <StatusBadge emp={stint} />
      </div>

      {/* timeline milestones */}
      <div className="mt-2 space-y-1">
        {from && (
          <div className="flex items-center gap-2 text-[12px] text-muted">
            <span className="w-[70px] text-muted">Bắt đầu</span>
            <span className="font-medium text-main">{from}</span>
          </div>
        )}
        {official && (
          <div className="flex items-center gap-2 text-[12px] text-muted">
            <span className="w-[70px] text-muted">Chính thức</span>
            <span className="font-medium text-emerald-700">{official}</span>
          </div>
        )}
        {to && (
          <div className="flex items-center gap-2 text-[12px] text-muted">
            <span className="w-[70px] text-muted">Nghỉ việc</span>
            <span className="font-medium text-red-600">{to}</span>
          </div>
        )}
        {!to && (
          <div className="flex items-center gap-2 text-[12px]">
            <span className="w-[70px] text-muted">Đến nay</span>
            <span className="font-medium text-emerald-600">Hiện tại</span>
          </div>
        )}
      </div>
    </div>
  );
}

function DetailPane({ emp, onClose }: { emp: Employee; onClose: () => void }) {
  const hasIdNumber = emp.idNumber && emp.idNumber.trim();
  const { data: histData, isLoading: histLoading, error: histError } = useSWR<HistoryResponse>(
    hasIdNumber ? `/api/assets/employees/history/${encodeURIComponent(emp.idNumber!)}` : null,
    fetcher
  );

  const stints = histData?.stints ?? [];
  const today = todayStr();
  const isCurrentStint = (s: Stint) => {
    const dq = fmtDate(s.dateQuit);
    return !dq || dq > today;
  };

  return (
    <div className="flex-1 border-l border-border bg-surface overflow-y-auto flex flex-col">
      {/* header */}
      <div className="px-5 py-4 border-b border-border flex items-start justify-between gap-3 sticky top-0 bg-surface z-10">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h2 className="text-[15px] font-semibold text-main">{emp.name}</h2>
            <StatusBadge emp={emp} />
          </div>
          <div className="flex items-center gap-2 mt-1 flex-wrap">
            <BizUnitBadge unit={emp.businessUnit} />
            <WorkBlockBadge workBlock={emp.workBlock ?? null} />
            {emp.code && /^(MB|S)/i.test(emp.code) && (
              <span className="inline-block text-[10px] font-bold px-1.5 py-px rounded uppercase tracking-wide bg-cyan-100 text-cyan-700">Mắt Bão</span>
            )}
            {emp.code && /^IC/i.test(emp.code) && (
              <span className="inline-block text-[10px] font-bold px-1.5 py-px rounded uppercase tracking-wide bg-green-100 text-green-700">Thực tập sinh</span>
            )}
            {emp.jobTitle && <span className="text-[12px] text-muted">{emp.jobTitle}</span>}
            {emp.code && <span className="text-[11px] text-muted font-mono">{emp.code}</span>}
          </div>
        </div>
        <button type="button" aria-label="Đóng chi tiết nhân viên" onClick={onClose} className="p-1.5 rounded hover:bg-app text-muted flex-shrink-0">
          <X size={14} />
        </button>
      </div>

      <div className="px-5 py-4 space-y-6 flex-1">
        {/* contact info */}
        <div>
          <p className="text-[11px] font-semibold text-muted uppercase tracking-wider mb-2">Liên hệ</p>
          <div className="grid grid-cols-2 gap-x-6 gap-y-2.5">
            {([
              { label: "Email", value: emp.businessEmail },
              { label: "Điện thoại", value: emp.mobilePhone },
              { label: "Phòng ban", value: emp.department },
              { label: "CCCD", value: emp.idNumber },
            ] as { label: string; value: string | null | undefined }[]).map(({ label, value }) =>
              value ? (
                <div key={label}>
                  <p className="text-[11px] text-muted mb-0.5">{label}</p>
                  <p className="text-[13px] text-main break-all">{value}</p>
                </div>
              ) : null
            )}
          </div>
        </div>

        {/* work history timeline */}
        <div>
          <p className="text-[11px] font-semibold text-muted uppercase tracking-wider mb-3">
            Lịch sử làm việc
            {hasIdNumber && stints.length > 1 && (
              <span className="ml-1.5 text-muted font-normal normal-case">({stints.length} lần)</span>
            )}
          </p>
          {!hasIdNumber ? (
            <p className="text-[12px] text-muted italic">Không có CCCD — không thể tra lịch sử.</p>
          ) : histLoading ? (
            <div role="status" aria-live="polite" className="flex items-center gap-2 text-[12px] text-muted">
              <Spinner />
              <span className="sr-only">Đang tải lịch sử làm việc</span>
            </div>
          ) : histError ? (
            <p className="text-[12px] text-red-500">Không tải được lịch sử ({histError?.message ?? "lỗi server"}).</p>
          ) : stints.length === 0 ? (
            <p className="text-[12px] text-muted italic">Chưa có dữ liệu.</p>
          ) : (
            <div>
              {stints.map((s) => (
                <StintCard key={s.id} stint={s} isCurrent={isCurrentStint(s)} />
              ))}
            </div>
          )}
        </div>

        {/* extra fields */}
        {(emp.manualOverride || emp.orgStructureId) && (
          <div>
            <p className="text-[11px] font-semibold text-muted uppercase tracking-wider mb-2">Khác</p>
            <div className="grid grid-cols-2 gap-x-6 gap-y-2.5">
              {emp.orgStructureId && (
                <div>
                  <p className="text-[11px] text-muted mb-0.5">Org ID</p>
                  <p className="text-[13px] text-main font-mono">{emp.orgStructureId}</p>
                </div>
              )}
              {emp.manualOverride && (
                <div>
                  <p className="text-[11px] text-muted mb-0.5">Manual Override</p>
                  <p className="text-[13px] text-amber-600 font-medium">Có</p>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default function EmployeesPage() {
  const [search, setSearch] = useState("");
  const [statusFilter, setStatus] = useState<"" | "active" | "quit" | "probation">("");
  const [wbFilter, setWbFilter] = useState<"" | "van_phong" | "cong_truong">("");
  const [companyFilter, setCompany] = useState<"" | "CTD" | "UNC">("");
  const [page, setPage] = useState(1);
  const [selection, setSelection] = useState<{ id: string; snap: Employee } | null>(null);

  const listContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (listContainerRef.current) {
      listContainerRef.current.scrollTop = 0;
    }
  }, [page]);

  const params = new URLSearchParams({ limit: String(PAGE_SIZE), page: String(page) });
  if (search.trim()) params.set("q", search.trim());
  if (statusFilter) params.set("status", statusFilter);
  if (wbFilter) params.set("workBlock", wbFilter);
  if (companyFilter) params.set("company", companyFilter);

  const { data, isLoading, error } = useSWR<{ data: Employee[]; total: number }>(
    `/api/assets/employees?${params}`,
    fetcher
  );

  const employees = data?.data ?? [];

  const total = data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const start = total > 0 ? (page - 1) * PAGE_SIZE + 1 : 0;
  const end = Math.min(page * PAGE_SIZE, total);

  const selectedId = selection?.id ?? null;
  // show live record when in current page; otherwise fall back to last snapshot (pane stays open
  // across page/filter changes — user must explicitly close it)
  const selected = employees.find((e) => e.id === selectedId) ?? selection?.snap ?? null;

  function resetPage() { setPage(1); }

  function selectEmployee(emp: Employee | null) {
    setSelection(emp ? { id: emp.id, snap: emp } : null);
  }

  return (
    <div className="flex flex-col h-full">
      <TopBar title="Quản lý nhân viên" />

      <div className="flex flex-1 overflow-hidden">
        {/* List */}
        <div className={cn(
          "flex flex-col overflow-hidden flex-shrink-0",
          selected ? "hidden md:flex md:w-[55%]" : "flex-1"
        )}>
          {/* Filters */}
          <div className="px-4 py-2.5 border-b border-border bg-surface flex flex-wrap gap-2 items-center">
            <div className="relative">
              <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted pointer-events-none" />
              <input
                type="text"
                placeholder="Tìm tên, email, phòng ban..."
                value={search}
                onChange={(e) => { setSearch(e.target.value); resetPage(); }}
                className="pl-8 pr-7 py-1.5 text-[13px] border border-border rounded-md bg-app focus:bg-surface focus:ring-2 focus:ring-[#10CFC9]/30 focus:border-[#10CFC9] outline-none w-64 transition-all"
              />
              {search && (
                <button type="button" aria-label="Xóa từ khóa tìm kiếm nhân viên" onClick={() => { setSearch(""); resetPage(); }} className="absolute right-2 top-1/2 -translate-y-1/2 text-muted hover:text-muted">
                  <X size={12} />
                </button>
              )}
            </div>
            <select
              value={statusFilter}
              onChange={(e) => { setStatus(e.target.value as "" | "active" | "quit" | "probation"); resetPage(); }}
              className="px-2 py-1.5 text-[13px] border border-border rounded-md bg-surface text-main outline-none focus:border-[#10CFC9]"
            >
              <option value="">Tất cả trạng thái</option>
              <option value="active">Đang làm việc</option>
              <option value="probation">Thử việc</option>
              <option value="quit">Đã nghỉ</option>
            </select>
            <select
              value={wbFilter}
              onChange={(e) => { setWbFilter(e.target.value as "" | "van_phong" | "cong_truong"); resetPage(); }}
              className="px-2 py-1.5 text-[13px] border border-border rounded-md bg-surface text-main outline-none focus:border-[#10CFC9]"
            >
              <option value="">Tất cả phòng ban</option>
              <option value="van_phong">Văn phòng</option>
              <option value="cong_truong">Công trường</option>
            </select>
            <select
              value={companyFilter}
              onChange={(e) => { setCompany(e.target.value as "" | "CTD" | "UNC"); resetPage(); }}
              className="px-2 py-1.5 text-[13px] border border-border rounded-md bg-surface text-main outline-none focus:border-[#10CFC9]"
            >
              <option value="">Tất cả công ty</option>
              <option value="CTD">CTD</option>
              <option value="UNC">UNC</option>
            </select>
            {total > 0 && (
              <span className="ml-auto text-[12px] text-muted tabular-nums">
                {start}-{end}/{total.toLocaleString("vi-VN")} bản ghi
              </span>
            )}
          </div>

          {/* Table */}
          <div ref={listContainerRef} className="flex-1 overflow-auto bg-surface">
            {isLoading ? (
              <div className="flex justify-center py-16"><Spinner /></div>
            ) : error ? (
              <EmptyState
                title="Không tải được dữ liệu"
                description={error?.message ?? "Lỗi kết nối đến server."}
              />
            ) : employees.length === 0 ? (
              <EmptyState
                title="Không có nhân viên nào"
                description='Chạy "Đồng bộ PA" để nạp dữ liệu nhân viên.'
              />
            ) : (
              <table className="w-full text-left">
                <caption className="sr-only">Danh sách nhân viên</caption>
                <thead className="sticky top-0 z-10">
                  <tr className="border-b border-border bg-app/90 backdrop-blur-sm">
                    <th className="px-4 py-3 text-[11px] font-semibold text-muted uppercase tracking-wider">Họ tên</th>
                    <th className="px-4 py-3 text-[11px] font-semibold text-muted uppercase tracking-wider hidden md:table-cell">Phòng ban</th>
                    <th className="px-4 py-3 text-[11px] font-semibold text-muted uppercase tracking-wider hidden lg:table-cell">Email</th>
                    <th className="px-4 py-3 text-[11px] font-semibold text-muted uppercase tracking-wider w-28 text-center">Trạng thái</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {employees.map((emp) => (
                    <tr
                      key={emp.id}
                      aria-selected={selectedId === emp.id}
                      onClick={() => selectEmployee(selectedId === emp.id ? null : emp)}
                      className={cn(
                        "transition-colors hover:bg-app/60 cursor-pointer",
                        selected?.id === emp.id && "bg-[#16315E]/[0.03]"
                      )}
                    >
                      <td className="px-4 py-3">
                        <span className="flex items-center gap-1.5 flex-wrap">
                          <BizUnitBadge unit={emp.businessUnit} />
                          <WorkBlockBadge workBlock={emp.workBlock ?? null} />
                          <span className="text-[13.5px] font-medium text-main">{emp.name}</span>
                        </span>
                        {emp.jobTitle && <p className="text-[11px] text-muted mt-0.5">{emp.jobTitle}</p>}
                      </td>
                      <td className="px-4 py-3 text-[13px] text-muted truncate max-w-[160px] hidden md:table-cell">
                        {emp.department ?? <span className="text-muted">—</span>}
                      </td>
                      <td className="px-4 py-3 text-[12px] text-muted truncate max-w-[190px] hidden lg:table-cell">
                        {emp.businessEmail ?? <span className="text-muted">—</span>}
                      </td>
                      <td className="px-4 py-3 text-center">
                        <div className="flex items-center justify-center gap-1">
                          <StatusBadge emp={emp} />
                          <ChevronRight size={12} className="text-muted" />
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          {/* Pagination */}
          {totalPages > 1 && (
            <div className="border-t border-border bg-surface px-4 py-2.5 flex items-center justify-between">
              <span className="text-[12px] text-muted">Trang {page}/{totalPages}</span>
              <div className="flex gap-1.5">
                <button
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  disabled={page === 1}
                  className="px-3 py-1 text-[12px] rounded border border-border text-muted hover:bg-app disabled:opacity-30 disabled:cursor-not-allowed"
                >
                  Trước
                </button>
                <button
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  disabled={page === totalPages}
                  className="px-3 py-1 text-[12px] rounded border border-border text-muted hover:bg-app disabled:opacity-30 disabled:cursor-not-allowed"
                >
                  Sau
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Detail pane */}
        {selected ? (
          <DetailPane emp={selected} onClose={() => selectEmployee(null)} />
        ) : (
          <div className="hidden md:flex flex-1 items-center justify-center bg-app/50 border-l border-border">
            <p className="text-sm text-muted">Chọn nhân viên để xem lịch sử làm việc</p>
          </div>
        )}
      </div>
    </div>
  );
}
