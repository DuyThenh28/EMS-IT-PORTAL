"use client";
import useSWR from "swr";
import { TopBar } from "@/components/layout/TopBar";
import { Spinner } from "@/components/ui/Spinner";
import { EmptyState } from "@/components/ui/EmptyState";
import { Building2, ChevronRight, Users, X, Mail, Phone, BriefcaseBusiness } from "lucide-react";
import { useState } from "react";

interface OrgNode {
  id:            string;
  name:          string;
  dept:          boolean;
  parentId:      string | null;
  childCount:    number;
  employeeCount: number;
}

interface Employee {
  id:             string;
  code:           string | null;
  name:           string;
  department:     string | null;
  jobTitle:       string | null;
  employeeLevel:  string | null;
  businessEmail:  string | null;
  mobilePhone:    string | null;
  dateEmployment: string | null;
}

interface EmployeeResponse {
  data: Employee[];
  total: number;
  requestedOrgId?: string;
}

const fetchJson = (url: string) =>
  fetch(url, { credentials: "include" }).then(async (r) => {
    const b = await r.json().catch(() => null);
    if (!r.ok) throw new Error((typeof b?.error === "string" ? b.error : null) ?? `HTTP ${r.status}`);
    return b;
  });

const GRAD_POOL = [
  ["#0d9488","#06b6d4"],
  ["#7c3aed","#a855f7"],
  ["#1d4ed8","#3b82f6"],
  ["#065f46","#10b981"],
  ["#9f1239","#f43f5e"],
  ["#92400e","#f59e0b"],
];
function avatarGrad(name: string) {
  return GRAD_POOL[name.charCodeAt(0) % GRAD_POOL.length];
}

function EmployeePanel({
  node,
  onClose,
}: {
  node: OrgNode;
  onClose: () => void;
}) {
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const isValidOrgId = Boolean(node.id && node.id.trim());
  const url = isValidOrgId
    ? `/api/assets/employees?orgStructureId=${encodeURIComponent(node.id.trim())}&status=active&limit=200`
    : null;
  const { data, isLoading, error } = useSWR<EmployeeResponse>(url, async (u: string) => ({
    ...(await fetchJson(u)),
    requestedOrgId: node.id,
  }));

  const employees = data?.data ?? [];

  return (
    <div className="flex flex-col h-full bg-surface border-l border-border">
      {/* Header */}
      <div className="flex items-start justify-between px-4 pt-4 pb-3 border-b border-border bg-app shrink-0">
        <div className="min-w-0">
          <p className="text-[10px] font-medium text-muted uppercase tracking-wider mb-1">Nhân viên</p>
          <h3 className="text-[13px] font-semibold text-main leading-tight truncate">{node.name}</h3>
          <p className="text-xs text-muted mt-0.5">
            <span className="text-turquoise font-semibold">{data?.total ?? node.employeeCount}</span> người
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-1.5 rounded-md text-muted hover:bg-app hover:text-muted transition-colors shrink-0 ml-2"
        >
          <X size={14} />
        </button>
      </div>

      {/* List */}
      <div className="flex-1 overflow-y-auto divide-y divide-border">
        {!isValidOrgId ? (
          <p className="text-sm text-red-500 text-center py-8">Mã phòng ban không hợp lệ.</p>
        ) : isLoading ? (
          <div className="flex justify-center py-12"><Spinner /></div>
        ) : error ? (
          <p className="text-sm text-red-500 text-center py-8">Không tải được nhân viên</p>
        ) : employees.length === 0 ? (
          <p className="text-sm text-muted text-center py-8">Không có nhân viên</p>
        ) : (
          employees.map((emp) => {
            const active = expandedId === emp.id;
            const [c0, c1] = avatarGrad(emp.name);
            return (
              <button
                key={emp.id}
                type="button"
                onClick={() => setExpandedId(active ? null : emp.id)}
                className={`w-full text-left px-4 py-3 transition-colors ${active ? "bg-teal-50" : "hover:bg-app"}`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className="shrink-0 w-8 h-8 rounded-full flex items-center justify-center text-[11px] font-bold text-white"
                    style={{ background: `linear-gradient(135deg, ${c0}, ${c1})` }}
                  >
                    {emp.name.trim().charAt(0).toUpperCase()}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className={`text-[13px] font-medium truncate ${active ? "text-teal-700" : "text-main"}`}>
                      {emp.name}
                    </p>
                    <p className="text-[11px] text-muted truncate">
                      {emp.jobTitle ?? emp.employeeLevel ?? "—"}
                    </p>
                  </div>
                  {emp.code && (
                    <span className="shrink-0 text-[10px] text-muted font-mono bg-app px-1.5 py-px rounded">
                      {emp.code}
                    </span>
                  )}
                </div>

                {active && (
                  <div className="mt-2.5 pt-2.5 border-t border-border space-y-1.5 text-left">
                    {emp.businessEmail && (
                      <div className="flex items-center gap-2 text-[11px] text-muted">
                        <Mail size={11} className="text-muted shrink-0" />
                        <span className="truncate">{emp.businessEmail}</span>
                      </div>
                    )}
                    {emp.mobilePhone && (
                      <div className="flex items-center gap-2 text-[11px] text-muted">
                        <Phone size={11} className="text-muted shrink-0" />
                        <span>{emp.mobilePhone}</span>
                      </div>
                    )}
                    <div className="flex items-center gap-2 text-[11px] text-muted">
                      <BriefcaseBusiness size={11} className="text-muted shrink-0" />
                      <span className="truncate">{emp.department ?? node.name}</span>
                    </div>
                    {emp.dateEmployment && (
                      <p className="text-[10px] text-muted pt-0.5">
                        Vào làm: <span className="font-medium text-muted">{emp.dateEmployment.slice(0, 10)}</span>
                      </p>
                    )}
                  </div>
                )}
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}

export default function WorkspacesPage() {
  const [stack, setStack] = useState<{ id: string; name: string }[]>([]);
  const [selectedEmp, setSelectedEmp] = useState<OrgNode | null>(null);

  const parentId = stack.length > 0 ? stack[stack.length - 1].id : undefined;
  const url = parentId
    ? `/api/departments/orgtree?parentId=${parentId}`
    : "/api/departments/orgtree";

  const { data, isLoading, error } = useSWR<OrgNode[]>(url, fetchJson);

  function goBack(idx: number) {
    setStack((s) => s.slice(0, idx));
    setSelectedEmp(null);
  }

  const breadcrumbs = [{ id: "", name: "Coteccons" }, ...stack];

  return (
    <div className="flex flex-col h-full overflow-hidden">
      <TopBar title="Không gian làm việc" />

      <div className="flex flex-1 overflow-hidden">
        {/* Main content */}
        <div className="flex-1 overflow-y-auto p-6">
          <div className="max-w-5xl mx-auto">
            {/* Breadcrumb */}
            <div className="flex items-center gap-1.5 text-sm mb-5 flex-wrap">
              {breadcrumbs.map((crumb, idx) => {
                const isLast = idx === breadcrumbs.length - 1;
                return (
                  <span key={crumb.id || "root"} className="flex items-center gap-1.5">
                    {idx > 0 && <ChevronRight size={13} className="text-muted shrink-0" />}
                    {isLast ? (
                      <span className="font-semibold text-main">{crumb.name}</span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => goBack(idx)}
                        className="text-turquoise hover:text-turquoise-dark font-medium transition-colors"
                      >
                        {crumb.name}
                      </button>
                    )}
                  </span>
                );
              })}
            </div>

            {isLoading ? (
              <div className="flex items-center justify-center h-48"><Spinner /></div>
            ) : error ? (
              <EmptyState title="Không thể tải dữ liệu" description="Lỗi kết nối đến máy chủ." />
            ) : !data?.length ? (
              <EmptyState title="Không có dữ liệu" description="Không có đơn vị nào bên dưới." />
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {data.map((node) => {
                  const clickable = node.childCount > 0 || node.employeeCount > 0;
                  const isSelected = selectedEmp?.id === node.id;
                  return (
                    <div
                      key={node.id}
                      className={`bg-surface rounded-card border shadow-card overflow-hidden transition-all ${
                        node.childCount > 0 ? "cursor-pointer hover:shadow-card-hover" : ""
                      } ${isSelected ? "border-turquoise ring-1 ring-turquoise/20" : "border-border"}`}
                      onClick={() => { if (node.childCount > 0) { setSelectedEmp(null); setStack((s) => [...s, { id: node.id, name: node.name }]); } else if (node.employeeCount > 0) { setSelectedEmp((prev) => prev?.id === node.id ? null : node); } }}
                    >
                      <div className="p-5">
                        <div className="flex items-start justify-between mb-3">
                          <Building2 size={22} className="text-turquoise" />
                          {node.childCount > 0 && (
                            <ChevronRight size={16} className="text-muted mt-0.5" />
                          )}
                        </div>

                        <p className="font-semibold text-main text-[15px] leading-tight mb-3">
                          {node.name}
                        </p>

                        <div className="flex items-center gap-3 flex-wrap">
                          {node.childCount > 0 && (
                            <span className="flex items-center gap-1 text-xs text-muted">
                              <Building2 size={11} />
                              {node.childCount} đơn vị con
                            </span>
                          )}
                          {node.employeeCount > 0 && (
                            <button
                              type="button"
                              aria-label={`Xem ${node.employeeCount} nhân viên của ${node.name}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedEmp((prev) => prev?.id === node.id ? null : node);
                              }}
                              className={`flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded-full border transition-colors ${
                                isSelected
                                  ? "bg-teal-50 text-teal-700 border-teal-300"
                                  : "text-muted border-border hover:bg-app"
                              }`}
                            >
                              <Users size={11} />
                              {node.employeeCount} NV
                            </button>
                          )}
                          {node.dept ? (
                            <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-teal-50 text-teal-700 border border-teal-200">
                              Phòng ban
                            </span>
                          ) : stack.length === 0 ? (
                            <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200">
                              Khối
                            </span>
                          ) : null}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Employee side panel */}
        <div
          className={`shrink-0 overflow-hidden transition-[width] duration-300 ease-out ${
            selectedEmp ? "w-[320px]" : "w-0"
          }`}
        >
          {selectedEmp && (
            <EmployeePanel node={selectedEmp} onClose={() => setSelectedEmp(null)} />
          )}
        </div>
      </div>
    </div>
  );
}
