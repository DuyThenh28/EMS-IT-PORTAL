"use client";
import { Fragment, useId, useMemo, useState } from "react";
import { useSession } from "next-auth/react";
import useSWR from "swr";
import { TopBar } from "@/components/layout/TopBar";
import { Spinner } from "@/components/ui/Spinner";
import { EmptyState } from "@/components/ui/EmptyState";
import { useToast } from "@/components/ui/Toast";
import { fetcher, readResponseBody, responseErrorMessage } from "@/lib/fetcher";
import { cn } from "@/lib/utils";
import { Save, RotateCcw } from "lucide-react";

type Scope = "department" | "catalog";
type PolicyField =
  | "criticalRespondH" | "criticalResolveH"
  | "highRespondH" | "highResolveH"
  | "mediumRespondH" | "mediumResolveH"
  | "lowRespondH" | "lowResolveH";
type Policy = Record<PolicyField, number>;
type PolicyDraft = Record<PolicyField, string>;

interface SlaPolicyRow {
  scope: Scope;
  targetId: string;
  targetName: string;
  targetCode: string;
  hasPolicy: boolean;
  status: "OVERRIDE" | "INHERITED" | "DEFAULT";
  inheritedFrom: string | null;
  policy: Policy;
  counts: { requests?: number; catalogItems?: number };
  updatedAt: string | null;
}

const PRIORITIES = [
  ["critical", "Critical"],
  ["high", "High"],
  ["medium", "Medium"],
  ["low", "Low"],
] as const;

const STATUS_LABEL: Record<SlaPolicyRow["status"], string> = {
  OVERRIDE: "Đang cấu hình riêng",
  INHERITED: "Kế thừa từ toàn công ty",
  DEFAULT: "Đang dùng mặc định",
};

const STATUS_CLASS: Record<SlaPolicyRow["status"], string> = {
  OVERRIDE: "bg-emerald-100 text-emerald-700",
  INHERITED: "bg-blue-100 text-blue-700",
  DEFAULT: "bg-app text-main",
};

function field(priority: string, kind: "Respond" | "Resolve"): PolicyField {
  return `${priority}${kind}H` as PolicyField;
}

const POLICY_FIELDS = PRIORITIES.flatMap(([priority]) => [field(priority, "Respond"), field(priority, "Resolve")]);

function safeId(value: string) {
  return value.replace(/[^a-zA-Z0-9_-]/g, "-");
}

async function readError(res: Response, fallback: string) {
  return responseErrorMessage(await readResponseBody(res), res.status, fallback);
}

function validatePolicy(policy: Policy) {
  for (const [priority] of PRIORITIES) {
    const respond = policy[field(priority, "Respond")];
    const resolve = policy[field(priority, "Resolve")];
    if (!Number.isInteger(respond) || !Number.isInteger(resolve) || respond < 1 || resolve < 1) {
      return "Tất cả SLA phải là số nguyên dương.";
    }
    if (respond > resolve) return `SLA phản hồi của ${priority} không được lớn hơn SLA xử lý.`;
  }
  if (
    policy.criticalRespondH > policy.highRespondH ||
    policy.highRespondH > policy.mediumRespondH ||
    policy.mediumRespondH > policy.lowRespondH ||
    policy.criticalResolveH > policy.highResolveH ||
    policy.highResolveH > policy.mediumResolveH ||
    policy.mediumResolveH > policy.lowResolveH
  ) return "SLA phải tăng dần từ Critical đến Low.";
  return "";
}

function toDraftPolicy(policy: Policy): PolicyDraft {
  const draft = {} as PolicyDraft;
  for (const key of POLICY_FIELDS) draft[key] = String(policy[key]);
  return draft;
}

function parseDraftPolicy(draft: PolicyDraft): Policy | string {
  const policy = {} as Policy;
  for (const key of POLICY_FIELDS) {
    const raw = draft[key].trim();
    if (!/^\d+$/.test(raw)) return "Tất cả SLA phải là số nguyên từ 1 đến 8760 giờ.";
    const value = Number(raw);
    if (!Number.isInteger(value) || value < 1 || value > 8760) return "Tất cả SLA phải là số nguyên từ 1 đến 8760 giờ.";
    policy[key] = value;
  }
  return policy;
}

function draftKey(row: SlaPolicyRow) {
  return `${row.scope}:${row.targetId}`;
}

export default function DeptAdminSlaPoliciesPage() {
  const uid = useId();
  const { data: session } = useSession();
  const role = (session?.user as any)?.role;
  const isFullAdmin = role === "ADMIN" || role === "IT";

  const [scope, setScope] = useState<Scope>("department");
  const [drafts, setDrafts] = useState<Record<string, PolicyDraft>>({});
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const { toast } = useToast();

  const url = `/api/admin/sla-policies?scope=${scope}`;
  const { data, error, isLoading, mutate } = useSWR<{ data: SlaPolicyRow[] }>(url, fetcher);
  const rows = useMemo(() => data?.data ?? [], [data?.data]);

  const totals = useMemo(() => ({
    configured: rows.filter((r) => r.hasPolicy).length,
    inherited: rows.filter((r) => r.status === "INHERITED").length,
    defaults: rows.filter((r) => r.status === "DEFAULT").length,
  }), [rows]);

  function draftFor(row: SlaPolicyRow) {
    return drafts[draftKey(row)] ?? toDraftPolicy(row.policy);
  }

  function setDraftValue(row: SlaPolicyRow, key: PolicyField, value: string) {
    setDrafts((current) => ({
      ...current,
      [draftKey(row)]: { ...draftFor(row), [key]: value },
    }));
  }

  async function save(row: SlaPolicyRow) {
    const parsed = parseDraftPolicy(draftFor(row));
    if (typeof parsed === "string") { toast(parsed, "error"); return; }
    const validation = validatePolicy(parsed);
    if (validation) { toast(validation, "error"); return; }
    setBusyKey(draftKey(row));
    try {
      const res = await fetch("/api/admin/sla-policies", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ scope, targetId: row.targetId, policy: parsed }),
      });
      if (!res.ok) throw new Error(await readError(res, "Không lưu được SLA"));
      setDrafts((current) => { const next = { ...current }; delete next[draftKey(row)]; return next; });
      await mutate();
      toast("Đã lưu SLA policy.", "success");
    } catch (err) {
      toast(err instanceof Error ? err.message : "Không lưu được SLA", "error");
    } finally {
      setBusyKey(null);
    }
  }

  async function resetOverride(row: SlaPolicyRow) {
    if (!row.hasPolicy) {
      setDrafts((current) => { const next = { ...current }; delete next[draftKey(row)]; return next; });
      toast("Đã hoàn tác thay đổi chưa lưu.", "success");
      return;
    }
    setBusyKey(draftKey(row));
    try {
      const params = new URLSearchParams({ scope, targetId: row.targetId });
      const res = await fetch(`/api/admin/sla-policies?${params.toString()}`, {
        method: "DELETE",
        credentials: "include",
      });
      if (!res.ok) throw new Error(await readError(res, "Không reset được SLA"));
      setDrafts((current) => { const next = { ...current }; delete next[draftKey(row)]; return next; });
      await mutate();
      toast(
        scope === "catalog"
          ? "Đã reset SLA dịch vụ về SLA phòng ban/toàn công ty."
          : "Đã reset SLA phòng ban về SLA toàn công ty.",
        "success"
      );
    } catch (err) {
      toast(err instanceof Error ? err.message : "Không reset được SLA", "error");
    } finally {
      setBusyKey(null);
    }
  }

  return (
    <div className="flex h-full flex-col">
      <TopBar title="SLA Policy phòng ban" />
      <div className="flex-1 overflow-auto p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div role="tablist" aria-label="Phạm vi SLA" className="inline-flex rounded-lg border border-border bg-surface p-1">
            {([
              ["department", "Phòng ban của tôi"],
              ["catalog", "Theo dịch vụ"],
            ] as const).map(([value, label]) => (
              <button
                key={value}
                type="button"
                id={`${uid}-sla-tab-${value}`}
                role="tab"
                aria-selected={scope === value}
                aria-controls={`${uid}-sla-panel`}
                onClick={() => { setScope(value); setDrafts({}); }}
                className={cn(
                  "rounded-md px-3 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#16315E] focus-visible:ring-offset-2",
                  scope === value ? "bg-[#16315E] text-white" : "text-muted hover:bg-app"
                )}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-2 text-xs font-semibold text-muted">
            <span className="rounded bg-emerald-50 px-2 py-1 text-emerald-700">{totals.configured} cấu hình riêng</span>
            <span className="rounded bg-blue-50 px-2 py-1 text-blue-700">{totals.inherited} kế thừa</span>
            <span className="rounded bg-app px-2 py-1 text-main">{totals.defaults} mặc định</span>
          </div>
        </div>

        <div id={`${uid}-sla-help`} className="mb-3 rounded-lg border border-border bg-surface px-4 py-3 text-sm text-main">
          {scope === "catalog"
            ? "SLA theo dịch vụ ghi đè SLA phòng ban cho request thuộc dịch vụ đó. Dùng để set SLA riêng cho từng loại dịch vụ trong phòng ban bạn."
            : "Cấu hình SLA cho phòng ban của bạn. SLA này áp dụng cho mọi request của phòng ban trừ khi dịch vụ có SLA riêng."
          }
          {" "}Nhập số nguyên giờ từ 1 đến 8760; thời gian phản hồi không được lớn hơn thời gian xử lý.
          {" "}Khi có request quá hạn SLA, bạn sẽ nhận email thông báo.
        </div>

        <section
          id={`${uid}-sla-panel`}
          role="tabpanel"
          aria-labelledby={`${uid}-sla-tab-${scope}`}
          className="overflow-hidden rounded-xl border border-border bg-surface shadow-sm"
        >
          {isLoading ? (
            <div className="flex justify-center py-16"><Spinner /></div>
          ) : error ? (
            <EmptyState title="Không tải được SLA policy" description={error instanceof Error ? error.message : "Vui lòng thử lại."} />
          ) : rows.length === 0 ? (
            <EmptyState
              title="Chưa có dữ liệu"
              description={scope === "catalog" ? "Phòng ban chưa có dịch vụ nào trong catalog." : "Không tìm thấy phòng ban."}
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[1180px] text-left">
                <caption className="sr-only">Danh sách SLA policy</caption>
                <colgroup><col /></colgroup>
                {PRIORITIES.map(([p]) => <colgroup key={p} span={2} />)}
                <colgroup><col /></colgroup>
                <thead>
                  <tr className="border-b border-border bg-app">
                    <th id={`${uid}-sla-target`} scope="col" className="px-4 py-3 text-xs font-semibold text-main">
                      {scope === "catalog" ? "Dịch vụ" : "Phòng ban"}
                    </th>
                    {PRIORITIES.map(([priority, label]) => (
                      <th key={label} id={`${uid}-sla-${priority}-group`} scope="colgroup" className="px-3 py-3 text-center text-xs font-semibold text-main" colSpan={2}>{label}</th>
                    ))}
                    <th id={`${uid}-sla-actions`} scope="col" className="px-4 py-3 text-right text-xs font-semibold text-main">Thao tác</th>
                  </tr>
                  <tr className="border-b border-border bg-app/70">
                    <th scope="col" className="sr-only">Đối tượng</th>
                    {PRIORITIES.map(([priority]) => (
                      <Fragment key={priority}>
                        <th id={`${uid}-sla-${priority}-respond`} scope="col" className="px-3 py-2 text-center text-[11px] font-semibold text-muted">Phản hồi</th>
                        <th id={`${uid}-sla-${priority}-resolve`} scope="col" className="px-3 py-2 text-center text-[11px] font-semibold text-muted">Xử lý</th>
                      </Fragment>
                    ))}
                    <th scope="col" className="sr-only">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {rows.map((row) => {
                    const draft = draftFor(row);
                    const isBusy = busyKey === draftKey(row);
                    return (
                      <tr key={draftKey(row)} className="hover:bg-app/60">
                        <th scope="row" headers={`${uid}-sla-target`} className="px-4 py-3 text-left align-top">
                          <p className="text-sm font-semibold text-main">{row.targetName}</p>
                          <p className="mt-0.5 text-xs text-muted">
                            {row.counts.requests ?? 0} request
                            {scope === "department" && ` · ${row.counts.catalogItems ?? 0} dịch vụ`}
                          </p>
                          <div className="mt-2 flex flex-wrap items-center gap-2">
                            <span className={cn("rounded px-2 py-0.5 text-[11px] font-semibold", STATUS_CLASS[row.status])}>{STATUS_LABEL[row.status]}</span>
                            {row.inheritedFrom && <span className="text-[11px] text-muted">Kế thừa: {row.inheritedFrom}</span>}
                          </div>
                        </th>
                        {PRIORITIES.flatMap(([priority, label]) => (["Respond", "Resolve"] as const).map((kind) => {
                          const key = field(priority, kind);
                          const inputId = `${uid}-sla-${safeId(row.targetId)}-${key}`;
                          return (
                            <td key={key} className="px-2 py-3 align-top">
                              <label htmlFor={inputId} className="sr-only">{`${row.targetName} ${label} ${kind === "Respond" ? "phản hồi" : "xử lý"} giờ`}</label>
                              <input
                                id={inputId}
                                type="number"
                                min={1}
                                max={8760}
                                step={1}
                                aria-describedby={`${uid}-sla-help`}
                                disabled={isBusy}
                                value={draft[key]}
                                onChange={(e) => setDraftValue(row, key, e.target.value)}
                                className="w-20 rounded-lg border border-border bg-surface px-2 py-1.5 text-center text-sm tabular-nums text-main outline-none focus:border-[#10CFC9] focus:ring-2 focus:ring-[#10CFC9]/15"
                              />
                            </td>
                          );
                        }))}
                        <td headers={`${uid}-sla-actions`} className="px-4 py-3 text-right align-top">
                          <div className="flex justify-end gap-2">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => save(row)}
                              className="inline-flex items-center gap-1 rounded-lg bg-[#16315E] px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#0f2447] disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#16315E] focus-visible:ring-offset-2"
                            >
                              <Save size={13} aria-hidden="true" /> Lưu
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => resetOverride(row)}
                              className="inline-flex items-center gap-1 rounded-lg border border-border px-3 py-1.5 text-xs font-semibold text-main transition-colors hover:bg-app disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 focus-visible:ring-offset-2"
                            >
                              <RotateCcw size={13} aria-hidden="true" /> Reset
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
