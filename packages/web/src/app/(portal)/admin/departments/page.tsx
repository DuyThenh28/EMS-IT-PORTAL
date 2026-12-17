"use client";
import useSWR, { mutate } from "swr";
import { TopBar } from "@/components/layout/TopBar";
import { Spinner } from "@/components/ui/Spinner";
import { EmptyState } from "@/components/ui/EmptyState";
import { useToast } from "@/components/ui/Toast";
import {
  Building2, Eye, EyeOff, Info,
  ChevronLeft, ChevronRight, Search,
  Network, X, ChevronDown, ChevronRight as ChevronRightIcon,
} from "lucide-react";
import React, { useState } from "react";

interface Department {
  id: string;
  slug: string;
  displayName: string;
  icon: string;
  showInPicker: boolean;
  depthOverride: number | null;
  orgDepth: number | null;
  hasChildDepts: boolean;
  _count: { users: number; requests: number };
}

interface PagedResponse {
  data: Department[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

interface TreeNode {
  orgId: string;
  name: string;
  depth: number;
  dept: boolean;
  department: { id: string; displayName: string; slug: string; showInPicker: boolean } | null;
  children: TreeNode[];
}

const PAGE_SIZE = 50;

function depthLabel(depth: number | null, name?: string) {
  if (depth === null) return null;
  if (depth === 0) return { label: "Công ty", cls: "bg-purple-100 text-purple-700" };
  if (depth === 1) return { label: "Khối", cls: "bg-blue-100 text-blue-700" };
  if (depth === 2) {
    if (name && /^Khối\b/i.test(name.trim())) return { label: "Khối", cls: "bg-blue-100 text-blue-700" };
    return { label: "Phòng", cls: "bg-teal-100 text-teal-700" };
  }
  return { label: "Bộ phận", cls: "bg-amber-100 text-amber-700" };
}

function buildUrl(page: number, search: string) {
  const params = new URLSearchParams({ page: String(page), limit: String(PAGE_SIZE) });
  if (search) params.set("search", search);
  return `/api/departments?${params}`;
}

// ─────────────────────────────────────────
// Tree node component
// ─────────────────────────────────────────
function TreeNodeRow({
  node,
  focusedDeptId,
  defaultExpanded,
}: {
  node: TreeNode;
  focusedDeptId: string;
  defaultExpanded: boolean;
}) {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const nodeName = node.department?.displayName ?? node.name;
  const isKhoiNode = node.depth === 2 && /^Khối\b/i.test(nodeName.trim());
  const dl = depthLabel(node.depth, nodeName);
  const isFocused = node.department?.id === focusedDeptId;
  const hasChildren = (node.children ?? []).length > 0;

  return (
    <div>
      <div
        className={`flex items-center gap-2 px-3 py-2 rounded-lg text-sm transition-colors ${isFocused
          ? "bg-teal-50 border border-teal-200"
          : "hover:bg-app"
          }`}
        style={{ paddingLeft: `${node.depth * 20 + 12}px` }}
      >
        {/* expand toggle */}
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className={`shrink-0 w-4 h-4 flex items-center justify-center text-muted ${!hasChildren ? "invisible" : ""}`}
        >
          {expanded ? <ChevronDown size={13} /> : <ChevronRightIcon size={13} />}
        </button>

        {/* icon */}
        <Building2
          size={14}
          className={isFocused ? "text-teal-600" : "text-muted"}
        />

        {/* name */}
        <span className={`flex-1 truncate ${isFocused ? "font-semibold text-teal-700" : "text-main"}`}>
          {node.department?.displayName ?? node.name}
        </span>

        {/* depth badge */}
        {dl && (
          <span className={`shrink-0 text-xs px-1.5 py-0.5 rounded-full font-medium ${dl.cls}`}>
            {dl.label}
          </span>
        )}

        {/* picker status — only for leaf Phòng (depth=2, not a Khối) */}
        {node.depth === 2 && !isKhoiNode && node.department && (
          <span
            className={`shrink-0 text-xs px-1.5 py-0.5 rounded-full font-medium ${node.department.showInPicker
              ? "bg-emerald-100 text-emerald-700"
              : "bg-app text-muted"
              }`}
          >
            {node.department.showInPicker ? "Hiện" : "Ẩn"}
          </span>
        )}
      </div>

      {expanded && hasChildren && (
        <div>
          {node.children.map((child) => (
            <TreeNodeRow
              key={child.orgId}
              node={child}
              focusedDeptId={focusedDeptId}
              defaultExpanded={true}
            />
          ))}
        </div>
      )}
    </div>
  );
}

// ─────────────────────────────────────────
// Tree panel
// ─────────────────────────────────────────
function DeptTreePanel({
  deptId,
  deptName,
  onClose,
}: {
  deptId: string;
  deptName: string;
  onClose: () => void;
}) {
  const { data: tree, isLoading, error } = useSWR<TreeNode>(
    `/api/departments/${deptId}/tree`,
    (url: string) => fetch(url, { credentials: "include" }).then(async (r) => {
      const body = await r.json();
      if (!r.ok) throw new Error(body?.error ?? `HTTP ${r.status}`);
      return body;
    }),
  );

  return (
    <div className="border border-border rounded-xl bg-surface shadow-sm overflow-hidden">
      {/* header */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-border bg-app">
        <div className="flex items-center gap-2">
          <Network size={15} className="text-muted" />
          <span className="text-sm font-semibold text-main">
            Cây phòng ban — <span className="text-teal-700">{deptName}</span>
          </span>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-1 rounded-md text-muted hover:bg-app transition-colors"
        >
          <X size={15} />
        </button>
      </div>

      {/* body */}
      <div className="p-3 max-h-96 overflow-y-auto">
        {isLoading && (
          <div className="flex justify-center py-8">
            <Spinner />
          </div>
        )}
        {error && (
          <p className="text-xs text-red-500 text-center py-4">
            Không tải được cây phòng ban
          </p>
        )}
        {tree && !isLoading && (
          <TreeNodeRow node={tree} focusedDeptId={deptId} defaultExpanded={true} />
        )}
      </div>

      <div className="px-4 py-2 border-t border-border bg-app text-xs text-muted">
        Phòng được highlight teal • badge xanh = hiện trong picker
      </div>
    </div>
  );
}

// ─────────────────────────────────────────
// Main page
// ─────────────────────────────────────────
export default function DepartmentsAdminPage() {
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [toggling, setToggling] = useState<Set<string>>(new Set());
  const [changingDepth, setChangingDepth] = useState<Set<string>>(new Set());
  const [bulkLoading, setBulkLoading] = useState(false);
  const [treeTarget, setTreeTarget] = useState<{ id: string; name: string } | null>(null);
  const { toast: showToast } = useToast();

  const debounceRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  function handleInput(val: string) {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => { setPage(1); setSearch(val.trim()); }, 300);
  }

  const url = buildUrl(page, search);
  const { data, isLoading, error } = useSWR<PagedResponse>(
    url,
    (u: string) => fetch(u, { credentials: "include" }).then((r) => r.json()),
  );

  async function togglePicker(dept: Department) {
    if (toggling.has(dept.id)) return;
    setToggling((prev) => new Set(prev).add(dept.id));
    try {
      const res = await fetch(`/api/departments/${dept.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ showInPicker: !dept.showInPicker }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body?.error ?? `HTTP ${res.status}`);
      }
      await mutate(url);
      showToast(
        !dept.showInPicker
          ? `"${dept.displayName}" đã hiện trong ô chọn phòng ban`
          : `"${dept.displayName}" đã ẩn khỏi ô chọn phòng ban`,
        "success",
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Lỗi cập nhật", "error");
    } finally {
      setToggling((prev) => { const s = new Set(prev); s.delete(dept.id); return s; });
    }
  }

  const depts = data?.data ?? [];
  const pickerDepts = depts.filter((d) => d.orgDepth === 2);


  async function setDepthOverride(dept: Department, newDepth: number | null) {
    setChangingDepth((prev) => new Set(prev).add(dept.id));
    try {
      const res = await fetch(`/api/departments/${dept.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ depthOverride: newDepth }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body?.error ?? `HTTP ${res.status}`);
      }
      await mutate(url);
      showToast(`Đã cập nhật cấp của "${dept.displayName}"`, "success");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Lỗi cập nhật cấp", "error");
    } finally {
      setChangingDepth((prev) => { const s = new Set(prev); s.delete(dept.id); return s; });
    }
  }

  async function bulkSetPicker(show: boolean) {
    setBulkLoading(true);
    try {
      const res = await fetch("/api/departments/bulk-picker", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ showInPicker: show }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      await mutate(url);
      showToast(show ? "Đã hiện tất cả phòng trong picker" : "Đã ẩn tất cả phòng khỏi picker", "success");
    } catch {
      showToast("Lỗi cập nhật hàng loạt", "error");
    } finally {
      setBulkLoading(false);
    }
  }
  const totalPages = data?.totalPages ?? 1;
  const total = data?.total ?? 0;
  const start = total > 0 ? (page - 1) * PAGE_SIZE + 1 : 0;
  const end = Math.min(page * PAGE_SIZE, total);

  return (
    <div className="flex flex-col min-h-screen">
      <TopBar title="Phòng ban" />
      <div className="flex-1 p-6 max-w-4xl mx-auto w-full space-y-4">

        {/* Info banner */}
        <div className="flex items-start gap-2 text-sm text-muted bg-blue-50 border border-blue-100 rounded-lg px-3.5 py-2.5">
          <Info size={15} className="mt-0.5 shrink-0 text-blue-500" />
          <span>
            Ô chọn phòng ban khi tạo yêu cầu chỉ hiển thị các <strong className="text-blue-700">Phòng</strong> (cấp 2).
            Khi người dùng chọn Phòng, hệ thống tự động bao gồm tất cả Bộ phận con bên dưới.
            Toggle chỉ có tác dụng với cấp <strong className="text-teal-700">Phòng</strong>.
            Nhấn <Network size={12} className="inline" /> để xem cây phòng ban.
          </span>
        </div>

        {/* Toolbar */}
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
            <input
              type="text"
              defaultValue=""
              onChange={(e) => handleInput(e.target.value)}
              placeholder="Tìm theo tên phòng ban..."
              className="w-full pl-9 pr-3 py-2 text-sm border border-border rounded-lg outline-none focus:border-turquoise focus:ring-2 focus:ring-turquoise/15"
            />
          </div>
          <button
            type="button"
            disabled={bulkLoading}
            onClick={() => bulkSetPicker(false)}
            className="shrink-0 flex items-center gap-1.5 px-3 py-2 text-sm border border-border rounded-lg text-muted hover:bg-app disabled:opacity-50 transition-colors"
          >
            <EyeOff size={14} /> Ẩn tất cả
          </button>
          <button
            type="button"
            disabled={bulkLoading}
            onClick={() => bulkSetPicker(true)}
            className="shrink-0 flex items-center gap-1.5 px-3 py-2 text-sm border border-border rounded-lg text-muted hover:bg-app disabled:opacity-50 transition-colors"
          >
            <Eye size={14} /> Hiện tất cả
          </button>
        </div>

        {/* Tree panel — only shown when user clicks the tree button */}
        {treeTarget && (
          <DeptTreePanel
            deptId={treeTarget.id}
            deptName={treeTarget.name}
            onClose={() => setTreeTarget(null)}
          />
        )}

        {/* Table */}
        {isLoading && <div className="flex justify-center py-16"><Spinner /></div>}
        {error && <EmptyState title="Không tải được danh sách" description={error.message} />}
        {!isLoading && !error && depts.length === 0 && (
          <EmptyState title="Không có phòng ban nào" description={search ? `Không có kết quả cho "${search}"` : undefined} />
        )}
        {depts.length > 0 && (
          <div className="bg-surface border border-border rounded-xl overflow-hidden shadow-sm">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border bg-app text-left">
                  <th className="px-4 py-3 font-semibold text-muted">Tên</th>
                  <th className="px-4 py-3 font-semibold text-muted">Cấp</th>
                  <th className="px-4 py-3 font-semibold text-muted text-center">Cây</th>
                  <th className="px-4 py-3 font-semibold text-muted text-center">Hiện trong picker</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {depts.map((dept) => {
                  const dl = depthLabel(dept.orgDepth, dept.displayName);
                  const isKhoi = dept.orgDepth === 2 && /^Khối\b/i.test(dept.displayName.trim());
                  const isPickerLevel = dept.orgDepth === 2 && !isKhoi;
                  const isTreeShown = treeTarget?.id === dept.id;
                  const autoDepth = dept.orgDepth;
                  const hasOverride = dept.depthOverride !== null && dept.depthOverride !== undefined;
                  return (
                    <tr key={dept.id} className={`transition-colors ${isPickerLevel ? "hover:bg-app" : "opacity-60"}`}>
                      <td className="px-4 py-3">
                        <div className="font-medium text-main">{dept.displayName}</div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-1.5">
                          {dl && (
                            <span className={`inline-block px-2 py-0.5 rounded-full text-xs font-medium ${dl.cls}`}>
                              {dl.label}
                            </span>
                          )}
                          {/* Only allow override for depth 2/3 (Phòng/Bộ phận) */}
                          {autoDepth !== null && autoDepth >= 2 && autoDepth <= 3 && (
                            <select
                              disabled={changingDepth.has(dept.id)}
                              value={dept.depthOverride ?? autoDepth}
                              onChange={(e) => {
                                const val = Number(e.target.value);
                                setDepthOverride(dept, val === autoDepth ? null : val);
                              }}
                              title={hasOverride ? "Đã ghi đè cấp tự động" : "Ghi đè cấp"}
                              className={`text-xs border rounded-md px-1.5 py-0.5 outline-none cursor-pointer disabled:opacity-50 ${hasOverride
                                ? "border-amber-400 bg-amber-50 text-amber-700"
                                : "border-border bg-app text-muted hover:border-turquoise"
                                }`}
                            >
                              <option value={2}>Phòng</option>
                              <option value={3}>Bộ phận</option>
                            </select>
                          )}
                        </div>
                      </td>

                      {/* Tree toggle button */}
                      <td className="px-4 py-3 text-center">
                        <button
                          type="button"
                          title="Xem cây phòng ban"
                          onClick={() =>
                            setTreeTarget(isTreeShown ? null : { id: dept.id, name: dept.displayName })
                          }
                          className={`inline-flex items-center justify-center w-7 h-7 rounded-md transition-colors ${isTreeShown
                            ? "bg-teal-100 text-teal-700"
                            : "text-muted hover:bg-app hover:text-muted"
                            }`}
                        >
                          <Network size={14} />
                        </button>
                      </td>

                      {/* Picker toggle */}
                      <td className="px-4 py-3 text-center">
                        {isPickerLevel ? (
                          <button
                            type="button"
                            onClick={() => togglePicker(dept)}
                            disabled={toggling.has(dept.id)}
                            title={dept.showInPicker ? "Đang hiện — nhấn để ẩn" : "Đang ẩn — nhấn để hiện"}
                            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium transition-colors disabled:opacity-50 ${dept.showInPicker
                              ? "bg-emerald-100 text-emerald-700 hover:bg-emerald-200"
                              : "bg-app text-muted hover:bg-app"
                              }`}
                          >
                            {toggling.has(dept.id) ? (
                              <svg className="animate-spin w-3.5 h-3.5" fill="none" viewBox="0 0 24 24">
                                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                              </svg>
                            ) : dept.showInPicker ? (
                              <><Eye size={13} />Hiện</>
                            ) : (
                              <><EyeOff size={13} />Ẩn</>
                            )}
                          </button>
                        ) : (
                          <span className="text-xs text-muted">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>

            {/* Pagination footer */}
            <div className="flex items-center justify-between px-4 py-3 border-t border-border bg-app text-sm text-muted">
              <span>{start}-{end}/{total} phòng ban{search ? ` • kết quả cho "${search}"` : ""}</span>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  disabled={page <= 1}
                  className="p-1.5 rounded-md hover:bg-app disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <ChevronLeft size={16} />
                </button>
                <span className="text-xs font-medium">Trang {page} / {totalPages}</span>
                <button
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  disabled={page >= totalPages}
                  className="p-1.5 rounded-md hover:bg-app disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <ChevronRight size={16} />
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
