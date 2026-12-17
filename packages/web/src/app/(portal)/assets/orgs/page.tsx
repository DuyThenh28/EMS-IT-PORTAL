"use client";
import { useId, useState, useRef, useEffect, type ReactNode } from "react";
import useSWR from "swr";
import { TopBar } from "@/components/layout/TopBar";
import { Spinner } from "@/components/ui/Spinner";
import { EmptyState } from "@/components/ui/EmptyState";
import { cn } from "@/lib/utils";
import { Search, X, Building2, MapPin, ChevronDown, ChevronRight } from "lucide-react";

interface Org {
  id: string;
  name: string;
  parentId: string | null;
  businessUnit: string | null;
  address: string | null;
  dept: boolean;
  costCenterCode: string | null;
  dateStart: string | null;
  dateEnd: string | null;
  manualOverride: boolean;
}

interface OrgsData {
  departments: Org[];
  sitesByRegion: Record<string, Org[]>;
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

function OrgRow({ org, onSelect, isSelected }: { org: Org; onSelect: (o: Org) => void; isSelected: boolean }) {
  const isActive = !org.dateEnd;
  return (
    <tr
      className={cn(
        "transition-colors hover:bg-app/60",
        isSelected && "bg-[#16315E]/[0.03]"
      )}
    >
      <td className="px-4 py-2.5">
        <button
          type="button"
          aria-pressed={isSelected}
          onClick={() => onSelect(org)}
          className="w-full rounded text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#16315E] focus-visible:ring-offset-2"
        >
          <span className="flex items-center gap-1.5 min-w-0">
            {org.dept
              ? <span className="inline-flex items-center text-[9px] font-bold px-1.5 py-0.5 rounded uppercase tracking-wide bg-sky-100 text-sky-700 whitespace-nowrap flex-shrink-0">Phòng ban</span>
              : <span className="inline-flex items-center text-[9px] font-bold px-1.5 py-0.5 rounded uppercase tracking-wide bg-orange-100 text-orange-600 whitespace-nowrap flex-shrink-0">Dự án</span>
            }
            <span className="text-[13px] font-medium text-main truncate">{org.name}</span>
          </span>
          {org.businessUnit && <span className="block text-[11px] text-muted mt-0.5">{org.businessUnit}</span>}
        </button>
      </td>
      <td className="px-4 py-2.5 text-[12px] text-muted font-mono w-28 min-w-[112px] whitespace-nowrap">
        {org.costCenterCode ?? <span className="text-muted">—</span>}
      </td>
      <td className="px-4 py-2.5 text-[12px] text-muted truncate w-44 min-w-[176px] max-w-[200px]">
        {org.address ?? <span className="text-muted">—</span>}
      </td>
      <td className="px-4 py-2.5 text-center w-28 min-w-[112px] whitespace-nowrap">
        {isActive
          ? <span className="inline-flex items-center text-[11px] font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded whitespace-nowrap flex-shrink-0">Hoạt động</span>
          : <span className="inline-flex items-center text-[11px] font-semibold text-muted bg-app px-2 py-0.5 rounded whitespace-nowrap flex-shrink-0">Ngưng</span>
        }
      </td>
    </tr>
  );
}

function CollapsibleTableSection({
  title, orgs, selectedId, onSelect,
}: {
  title: string;
  orgs: Org[];
  selectedId: string | null;
  onSelect: (o: Org) => void;
}) {
  const [open, setOpen] = useState(true);
  return (
    <>
      <tr className="bg-app/40 dark:bg-slate-800/40 border-y border-border select-none">
        <td colSpan={4} className="p-0">
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            className="w-full flex items-center gap-2 px-4 py-2 hover:bg-muted/5 transition-colors text-left focus-visible:outline-none"
          >
            <MapPin size={13} className="text-orange-500 flex-shrink-0" />
            <span className="text-[12px] font-semibold text-muted flex-1">{title}</span>
            <span className="text-[11px] text-muted mr-2">{orgs.length}</span>
            {open ? <ChevronDown size={13} className="text-muted" /> : <ChevronRight size={13} className="text-muted" />}
          </button>
        </td>
      </tr>
      {open && orgs.map((org) => (
        <OrgRow key={org.id} org={org} onSelect={onSelect} isSelected={selectedId === org.id} />
      ))}
    </>
  );
}

export default function OrgsPage() {
  const [search, setSearch] = useState("");
  const [tab, setTab] = useState<"dept" | "sites">("dept");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [page, setPage] = useState(1);

  const listContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (listContainerRef.current) {
      listContainerRef.current.scrollTop = 0;
    }
  }, [page]);

  const { data, isLoading, error } = useSWR<OrgsData>("/api/assets/orgs", fetcher);

  const departments = data?.departments ?? [];
  const sitesByRegion = data?.sitesByRegion ?? {};
  const allOrgs: Org[] = [
    ...departments,
    ...Object.values(sitesByRegion).flat(),
  ];
  const selected = allOrgs.find((o) => o.id === selectedId) ?? null;

  const q = search.trim().toLowerCase();

  const matchOrg = (o: Org) =>
    !q ||
    String(o.name ?? "").toLowerCase().includes(q) ||
    String(o.costCenterCode ?? "").toLowerCase().includes(q);

  const filteredDepts = departments.filter(matchOrg);

  const PAGE_SIZE = 50;
  const totalDepts = filteredDepts.length;
  const totalPages = Math.max(1, Math.ceil(totalDepts / PAGE_SIZE));
  const paginatedDepts = filteredDepts.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const start = totalDepts > 0 ? (page - 1) * PAGE_SIZE + 1 : 0;
  const end = Math.min(page * PAGE_SIZE, totalDepts);

  function resetPage() { setPage(1); }

  const filteredSitesByRegion: Record<string, Org[]> = {};
  for (const [region, orgs] of Object.entries(sitesByRegion)) {
    const filtered = orgs.filter(matchOrg);
    if (filtered.length > 0) filteredSitesByRegion[region] = filtered;
  }

  const deptCount = departments.length;
  const siteCount = Object.values(sitesByRegion).reduce((s, a) => s + a.length, 0);

  return (
    <div className="flex flex-col h-full">
      <TopBar title="Cơ cấu tổ chức" />

      <div className="flex flex-1 overflow-hidden">
        {/* List */}
        <div className={cn(
          "flex flex-col overflow-hidden flex-shrink-0",
          selected ? "hidden md:flex md:w-[60%]" : "flex-1"
        )}>
          {/* Filters */}
          <div className="px-4 py-2.5 border-b border-border bg-surface flex flex-wrap gap-2 items-center">
            <div className="relative">
              <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted pointer-events-none" />
              <input
                type="text"
                placeholder="Tìm tên, mã..."
                value={search}
                onChange={(e) => { setSearch(e.target.value); setSelectedId(null); resetPage(); }}
                className="pl-8 pr-7 py-1.5 text-[13px] border border-border rounded-md bg-app focus:bg-surface focus:ring-2 focus:ring-[#16315E]/30 focus:border-[#16315E] outline-none w-48 transition-all"
              />
              {search && (
                <button
                  type="button"
                  aria-label="Xóa từ khóa tìm kiếm"
                  onClick={() => { setSearch(""); setSelectedId(null); resetPage(); }}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-muted hover:text-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#16315E] focus-visible:ring-offset-2"
                >
                  <X size={12} />
                </button>
              )}
            </div>
            {/* Type tabs */}
            <div className="flex rounded-md border border-border overflow-hidden">
              <button
                type="button"
                onClick={() => { setTab("dept"); resetPage(); }}
                className={cn("px-3 py-1.5 text-[12px] font-medium transition-colors flex items-center gap-1.5", tab === "dept" ? "bg-[#16315E] text-white" : "bg-surface text-muted hover:bg-app")}
              >
                <Building2 size={12} /> Phòng ban ({deptCount})
              </button>
              <button
                type="button"
                onClick={() => { setTab("sites"); resetPage(); }}
                className={cn("px-3 py-1.5 text-[12px] font-medium transition-colors flex items-center gap-1.5 border-l border-border", tab === "sites" ? "bg-[#16315E] text-white" : "bg-surface text-muted hover:bg-app")}
              >
                <MapPin size={12} /> Công trường ({siteCount})
              </button>
            </div>
            {tab === "dept" && totalDepts > 0 && (
              <span className="ml-auto text-[12px] text-muted tabular-nums">
                {start}-{end}/{totalDepts.toLocaleString("vi-VN")} bản ghi
              </span>
            )}
          </div>

          {/* Content */}
          <div ref={listContainerRef} className="flex-1 overflow-auto bg-surface">
            {isLoading ? (
              <div className="flex justify-center py-16"><Spinner /></div>
            ) : error ? (
              <EmptyState
                title="Không tải được dữ liệu"
                description={error?.message ?? "Lỗi kết nối đến server. Vui lòng thử lại."}
              />
            ) : tab === "dept" ? (
              totalDepts === 0 ? (
                <EmptyState
                  title="Không có phòng ban nào"
                  description='Chạy "Đồng bộ PA" để nạp dữ liệu tổ chức.'
                />
              ) : (
                <table className="w-full text-left table-fixed">
                  <caption className="sr-only">Danh sách phòng ban</caption>
                  <thead className="sticky top-0 z-10">
                    <tr className="border-b border-border bg-app/90 backdrop-blur-sm">
                      <th scope="col" className="px-4 py-3 text-[11px] font-semibold text-muted uppercase tracking-wider w-88 min-w-[352px] max-w-[352px]">Phòng ban</th>
                      <th scope="col" className="px-4 py-3 text-[11px] font-semibold text-muted uppercase tracking-wider w-28 min-w-[112px] max-w-[112px]">Mã CC</th>
                      <th scope="col" className="px-4 py-3 text-[11px] font-semibold text-muted uppercase tracking-wider w-44 min-w-[176px] max-w-[176px]">Địa chỉ</th>
                      <th scope="col" className="px-4 py-3 text-[11px] font-semibold text-muted uppercase tracking-wider w-28 min-w-[112px] max-w-[112px] text-center">TT</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {paginatedDepts.map((org) => (
                      <OrgRow key={org.id} org={org} onSelect={(o) => setSelectedId(selectedId === o.id ? null : o.id)} isSelected={selectedId === org.id} />
                    ))}
                  </tbody>
                </table>
              )
            ) : Object.keys(filteredSitesByRegion).length === 0 ? (
              <EmptyState
                title="Không có công trường nào"
                description='Chạy "Đồng bộ PA" để nạp dữ liệu tổ chức.'
              />
            ) : (
              <table className="w-full text-left table-fixed">
                <caption className="sr-only">Danh sách công trường</caption>
                <thead className="sticky top-0 z-10">
                  <tr className="border-b border-border bg-app/90 backdrop-blur-sm">
                    <th scope="col" className="px-4 py-3 text-[11px] font-semibold text-muted uppercase tracking-wider w-88 min-w-[352px] max-w-[352px]">Công trường</th>
                    <th scope="col" className="px-4 py-3 text-[11px] font-semibold text-muted uppercase tracking-wider w-28 min-w-[112px] max-w-[112px]">Mã CC</th>
                    <th scope="col" className="px-4 py-3 text-[11px] font-semibold text-muted uppercase tracking-wider w-44 min-w-[176px] max-w-[176px]">Địa chỉ</th>
                    <th scope="col" className="px-4 py-3 text-[11px] font-semibold text-muted uppercase tracking-wider w-28 min-w-[112px] max-w-[112px] text-center">TT</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {Object.entries(filteredSitesByRegion).map(([region, orgs]) => (
                    <CollapsibleTableSection
                      key={region}
                      title={region}
                      orgs={orgs}
                      selectedId={selectedId}
                      onSelect={(o) => setSelectedId(selectedId === o.id ? null : o.id)}
                    />
                  ))}
                </tbody>
              </table>
            )}
          </div>

          {/* Pagination */}
          {tab === "dept" && totalPages > 1 && (
            <div className="border-t border-border bg-surface px-4 py-2.5 flex items-center justify-between flex-shrink-0">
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
          <div className="flex-1 border-l border-border bg-surface overflow-y-auto">
            <div className="px-5 py-4 border-b border-border flex items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2 mb-0.5">
                  {selected.dept
                    ? <Building2 size={14} className="text-muted" />
                    : <MapPin size={14} className="text-orange-400" />
                  }
                  <h2 className="text-base font-semibold text-main">{selected.name}</h2>
                </div>
                {selected.businessUnit && <p className="text-[12px] text-muted">{selected.businessUnit}</p>}
              </div>
              <button
                type="button"
                aria-label="Đóng chi tiết tổ chức"
                onClick={() => setSelectedId(null)}
                className="p-1.5 rounded hover:bg-app text-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#16315E] focus-visible:ring-offset-2"
              >
                <X size={14} />
              </button>
            </div>
            <div className="px-5 py-4">
              <div className="grid grid-cols-2 gap-x-6 gap-y-3">
                {([
                  { label: "Loại", value: selected.dept ? "Phòng ban" : "Công trường" },
                  { label: "Mã Cost Center", value: selected.costCenterCode },
                  { label: "Business Unit", value: selected.businessUnit },
                  { label: "Địa chỉ", value: selected.address },
                  { label: "Parent ID", value: selected.parentId },
                  { label: "Ngày bắt đầu", value: selected.dateStart ? String(selected.dateStart).slice(0, 10) : null },
                  { label: "Ngày kết thúc", value: selected.dateEnd ? String(selected.dateEnd).slice(0, 10) : null },
                  { label: "Manual Override", value: selected.manualOverride ? "Có" : null },
                ] as { label: string; value: string | null | undefined }[]).map(({ label, value }) => (
                  <div key={label}>
                    <p className="text-[11px] font-semibold text-muted uppercase tracking-wider mb-0.5">{label}</p>
                    <p className="text-[13px] text-main">{value ?? <span className="text-muted italic">—</span>}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <div className="hidden md:flex flex-1 items-center justify-center bg-app/50 border-l border-border">
            <p className="text-sm text-muted">Chọn mục để xem chi tiết</p>
          </div>
        )}
      </div>
    </div>
  );
}
