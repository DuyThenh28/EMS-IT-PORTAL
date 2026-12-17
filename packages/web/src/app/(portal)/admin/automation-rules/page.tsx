"use client";
import { useState, useEffect, useRef, type FormEvent } from "react";
import useSWR, { mutate } from "swr";
import { TopBar } from "@/components/layout/TopBar";
import { Skeleton } from "@/components/ui/Skeleton";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { fetcher } from "@/lib/fetcher";
import { Plus, Trash2, X, ChevronDown } from "lucide-react";

interface UserSearchResult { id: string; name: string | null; email: string }

function UserSearchInput({ value, onChange }: { value: string; onChange: (id: string, label: string) => void }) {
  const [q, setQ] = useState("");
  const [results, setResults] = useState<UserSearchResult[]>([]);
  const [open, setOpen] = useState(false);
  const [label, setLabel] = useState(value ? "ID đã chọn" : "");
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!q || q.length < 2) { setResults([]); return; }
    const t = setTimeout(async () => {
      try {
        const res = await fetch(`/api/users/search?q=${encodeURIComponent(q)}`, { credentials: "include" });
        if (res.ok) setResults(await res.json());
      } catch { /* ignore */ }
    }, 250);
    return () => clearTimeout(t);
  }, [q]);

  useEffect(() => {
    function handler(e: MouseEvent) { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); }
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  return (
    <div ref={ref} className="relative flex-1">
      <input
        type="text"
        value={open ? q : (label || value)}
        onFocus={() => { setOpen(true); setQ(""); }}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Tìm theo tên hoặc email..."
        className="w-full px-3 py-2 text-xs border border-border rounded-lg bg-surface text-main outline-none focus:border-turquoise focus:ring-2 focus:ring-turquoise/15"
      />
      {open && results.length > 0 && (
        <ul className="absolute z-50 mt-1 w-full rounded-lg border border-border bg-surface shadow-lg max-h-48 overflow-y-auto">
          {results.map((u) => (
            <li key={u.id}>
              <button
                type="button"
                onMouseDown={() => {
                  const l = `${u.name ?? u.email} (${u.email})`;
                  setLabel(l); setQ(""); setOpen(false);
                  onChange(u.id, l);
                }}
                className="w-full px-3 py-2 text-left text-xs hover:bg-app text-main"
              >
                <span className="font-medium">{u.name ?? "—"}</span>
                <span className="ml-1 text-muted">{u.email}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

type Trigger =
  | "REQUEST_CREATED"
  | "STATUS_CHANGED"
  | "COMMENT_ADDED"
  | "SLA_BREACHED"
  | "ASSIGNED";

const TRIGGER_LABELS: Record<Trigger, string> = {
  REQUEST_CREATED: "Yêu cầu được tạo",
  STATUS_CHANGED: "Trạng thái thay đổi",
  COMMENT_ADDED: "Bình luận mới",
  SLA_BREACHED: "SLA vi phạm",
  ASSIGNED: "Được giao",
};

const TRIGGERS = Object.keys(TRIGGER_LABELS) as Trigger[];

type ConditionField = "priority" | "status" | "category" | "departmentId" | "catalogItemId" | "requesterId";
type ConditionOperator = "EQUALS" | "NOT_EQUALS" | "IN" | "NOT_IN" | "IS_NULL" | "IS_NOT_NULL";
type RuleScope = "ALL" | "DEPARTMENT";

const CONDITION_FIELDS: { value: ConditionField; label: string }[] = [
  { value: "priority", label: "Độ ưu tiên" },
  { value: "status", label: "Trạng thái" },
  { value: "category", label: "Danh mục" },
  { value: "departmentId", label: "Phòng ban" },
  { value: "catalogItemId", label: "Catalog Item" },
  { value: "requesterId", label: "Người yêu cầu" },
];

const CONDITION_OPERATORS: { value: ConditionOperator; label: string }[] = [
  { value: "EQUALS", label: "Bằng" },
  { value: "NOT_EQUALS", label: "Không bằng" },
  { value: "IN", label: "Trong danh sách" },
  { value: "NOT_IN", label: "Ngoài danh sách" },
  { value: "IS_NULL", label: "Rỗng" },
  { value: "IS_NOT_NULL", label: "Không rỗng" },
];

type ActionType =
  | "ASSIGN_AGENT"
  | "SET_PRIORITY"
  | "SET_DEPARTMENT"
  | "ADD_WATCHER"
  | "NOTIFY_EMAIL"
  | "NOTIFY_TEAMS";

const ACTION_TYPES: { value: ActionType; label: string }[] = [
  { value: "ASSIGN_AGENT", label: "Giao cho agent" },
  { value: "SET_PRIORITY", label: "Đặt độ ưu tiên" },
  { value: "SET_DEPARTMENT", label: "Đặt phòng ban" },
  { value: "ADD_WATCHER", label: "Thêm người theo dõi" },
  { value: "NOTIFY_EMAIL", label: "Gửi email thông báo" },
  { value: "NOTIFY_TEAMS", label: "Gửi Teams thông báo" },
];

const ACTION_PARAM_LABELS: Partial<Record<ActionType, string>> = {
  ASSIGN_AGENT: "Agent ID",
  SET_DEPARTMENT: "Phòng ban ID",
  ADD_WATCHER: "User ID",
  NOTIFY_EMAIL: "Thông điệp",
  NOTIFY_TEAMS: "Thông điệp",
};

const PRIORITY_OPTIONS = [
  { value: "CRITICAL", label: "Khẩn cấp" },
  { value: "HIGH",     label: "Cao" },
  { value: "MEDIUM",   label: "Trung bình" },
  { value: "LOW",      label: "Thấp" },
];

const RULE_PRIORITY_OPTIONS = [
  { value: 10,  label: "Thấp" },
  { value: 50,  label: "Bình thường" },
  { value: 100, label: "Cao" },
];

interface Condition {
  field: ConditionField;
  operator: ConditionOperator;
  value: string;
}

interface Action {
  type: ActionType;
  param: string;
}

type UiCondition = Condition & { rowId: string };
type UiAction = Action & { rowId: string };

type ApiAction =
  | { type: "ASSIGN_AGENT"; agentId: string }
  | { type: "SET_PRIORITY"; priority: string }
  | { type: "SET_DEPARTMENT"; departmentId: string }
  | { type: "ADD_WATCHER"; watcherId: string }
  | { type: "NOTIFY_EMAIL"; message?: string }
  | { type: "NOTIFY_TEAMS"; message?: string };

interface AutomationRule {
  id: string;
  name: string;
  description: string | null;
  trigger: Trigger;
  scope: RuleScope;
  departmentId: string | null;
  conditions: Condition[];
  actions: Action[];
  priority: number;
  isActive: boolean;
  runCount: number;
  lastRunAt: string | null;
  createdAt: string;
}

const TH = "text-left px-4 py-2.5 text-[11px] font-semibold text-muted";

const inputClass =
  "w-full px-3 py-2 text-sm border border-border rounded-lg bg-surface text-main outline-none focus:border-turquoise focus:ring-2 focus:ring-turquoise/15";

const needsValue = (op: ConditionOperator) => op !== "IS_NULL" && op !== "IS_NOT_NULL";
const actionNeedsParam = (type: ActionType) => type !== "NOTIFY_EMAIL" && type !== "NOTIFY_TEAMS";
const newRowId = () => globalThis.crypto?.randomUUID?.() ?? `row-${Date.now()}-${Math.random().toString(36).slice(2)}`;
function toApiAction(action: Action): ApiAction {
  switch (action.type) {
    case "ASSIGN_AGENT": return { type: action.type, agentId: action.param };
    case "SET_PRIORITY": return { type: action.type, priority: action.param };
    case "SET_DEPARTMENT": return { type: action.type, departmentId: action.param };
    case "ADD_WATCHER": return { type: action.type, watcherId: action.param };
    case "NOTIFY_EMAIL":
    case "NOTIFY_TEAMS": return action.param ? { type: action.type, message: action.param } : { type: action.type };
  }
}

async function readErrorMessage(res: Response, fallback: string): Promise<string> {
  try {
    const body = await res.json();
    if (typeof body?.error === "string") return body.error;
    const fieldErrors = body?.error?.fieldErrors;
    if (fieldErrors && typeof fieldErrors === "object") {
      const messages = Object.values(fieldErrors).flat().filter(Boolean);
      if (messages.length) return String(messages[0]);
    }
  } catch {
    // Response body is not JSON.
  }
  return fallback;
}

export default function AdminAutomationRulesPage() {
  const { data: rules = [], isLoading } = useSWR<AutomationRule[]>(
    "/api/automation-rules",
    fetcher,
  );
  const { toast } = useToast();

  const [showModal, setShowModal] = useState(false);
  const [form, setForm] = useState({
    name: "",
    description: "",
    trigger: "REQUEST_CREATED" as Trigger,
    scope: "ALL" as RuleScope,
    departmentId: "",
    priority: 10,
    isActive: true,
  });
  const [conditions, setConditions] = useState<UiCondition[]>([
    { rowId: newRowId(), field: "priority", operator: "EQUALS", value: "" },
  ]);
  const [actions, setActions] = useState<UiAction[]>([
    { rowId: newRowId(), type: "ASSIGN_AGENT", param: "" },
  ]);
  const [saving, setSaving] = useState(false);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [toggling, setToggling] = useState<string | null>(null);

  function resetForm() {
    setForm({ name: "", description: "", trigger: "REQUEST_CREATED", scope: "ALL", departmentId: "", priority: 10, isActive: true });
    setConditions([{ rowId: newRowId(), field: "priority", operator: "EQUALS", value: "" }]);
    setActions([{ rowId: newRowId(), type: "ASSIGN_AGENT", param: "" }]);
  }

  function closeModal() {
    setShowModal(false);
  }

  function openCreateModal() {
    resetForm();
    setShowModal(true);
  }

  function addCondition() {
    setConditions((c) => [...c, { rowId: newRowId(), field: "priority", operator: "EQUALS", value: "" }]);
  }

  function removeCondition(idx: number) {
    setConditions((c) => c.filter((_, i) => i !== idx));
  }

  function updateCondition(idx: number, patch: Partial<Condition>) {
    setConditions((c) => c.map((row, i) => (i === idx ? { ...row, ...patch } : row)));
  }

  function addAction() {
    setActions((a) => [...a, { rowId: newRowId(), type: "ASSIGN_AGENT", param: "" }]);
  }

  function removeAction(idx: number) {
    setActions((a) => a.filter((_, i) => i !== idx));
  }

  function updateAction(idx: number, patch: Partial<Action>) {
    setActions((a) => a.map((row, i) => (i === idx ? { ...row, ...patch } : row)));
  }

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    if (!form.name.trim()) {
      toast("Tên rule là bắt buộc.", "error");
      return;
    }
    if (form.scope === "DEPARTMENT" && !form.departmentId.trim()) {
      toast("Rule theo phòng ban cần có phòng ban ID.", "error");
      return;
    }
    if (conditions.some((condition) => needsValue(condition.operator) && !String(condition.value ?? "").trim())) {
      toast("Điều kiện cần có giá trị.", "error");
      return;
    }
    if (actions.some((action) => actionNeedsParam(action.type) && !action.param.trim())) {
      toast("Hành động cần có tham số.", "error");
      return;
    }
    setSaving(true);
    try {
      const body = {
        name: form.name,
        description: form.description || null,
        trigger: form.trigger,
        scope: form.scope,
        ...(form.scope === "DEPARTMENT" ? { departmentId: form.departmentId.trim() } : {}),
        conditions: conditions.map(({ rowId: _rowId, ...condition }) => condition),
        actions: actions.map(toApiAction),
        priority: form.priority,
        isActive: form.isActive,
      };
      const res = await fetch("/api/automation-rules", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(body),
      });
      if (!res.ok) throw new Error(await readErrorMessage(res, "Tạo thất bại"));
      await mutate("/api/automation-rules");
      toast("Đã tạo rule.", "success");
      closeModal();
      resetForm();
    } catch (err: any) {
      toast(err.message || "Tạo thất bại.", "error");
    } finally {
      setSaving(false);
    }
  }

  async function handleToggle(rule: AutomationRule) {
    setToggling(rule.id);
    try {
      const res = await fetch(`/api/automation-rules/${rule.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ isActive: !rule.isActive }),
      });
      if (!res.ok) throw new Error(await readErrorMessage(res, "Cập nhật thất bại"));
      await mutate("/api/automation-rules");
    } catch (err: any) {
      toast(err.message || "Cập nhật thất bại.", "error");
    } finally {
      setToggling(null);
    }
  }

  async function handleDelete(id: string) {
    setDeleting(true);
    try {
      const res = await fetch(`/api/automation-rules/${id}`, {
        method: "DELETE",
        credentials: "include",
      });
      if (!res.ok) throw new Error(await readErrorMessage(res, "Xóa thất bại"));
      await mutate("/api/automation-rules");
      toast("Đã xóa rule.", "success");
      setDeleteId(null);
    } catch (err: any) {
      toast(err.message || "Xóa thất bại.", "error");
    } finally {
      setDeleting(false);
    }
  }

  const formatDate = (s: string | null) =>
    s ? new Date(s).toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "—";
  const deleteRule = deleteId ? rules.find((rule) => rule.id === deleteId) : null;

  return (
    <div className="flex flex-col h-full">
      <TopBar title="Automation Rules" />
      <div className="flex-1 overflow-auto p-6 space-y-4">

        {/* Delete confirm */}
        {deleteId && (
          <div className="bg-red-50 rounded-xl p-4 border border-red-200">
            <p id="automation-rule-delete-confirm" className="text-sm text-red-700 mb-3">
              Xác nhận xóa rule {deleteRule ? `"${deleteRule.name}"` : "này"}? Hành động không thể hoàn tác.
            </p>
            <div className="flex gap-2">
              <button
                onClick={() => handleDelete(deleteId)}
                disabled={deleting}
                aria-describedby="automation-rule-delete-confirm"
                className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-red-600 text-white hover:bg-red-700 disabled:opacity-60 transition-colors"
              >
                {deleting ? "Đang xóa..." : "Xóa"}
              </button>
              <button
                onClick={() => setDeleteId(null)}
                className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-app text-main hover:bg-app transition-colors"
              >
                Huỷ
              </button>
            </div>
          </div>
        )}

        {/* Table card */}
        <div
          className="bg-surface rounded-xl overflow-hidden border border-border shadow-card" style={{ boxShadow: "0 1px 3px rgba(22,49,94,0.06), 0 4px 16px rgba(22,49,94,0.04)" }}
        >
          <div className="px-5 py-3.5 border-b border-border flex items-center justify-between">
            <p className="text-sm font-medium text-muted">
              Rules <span className="ml-1 text-xs text-main tabular">({rules.length})</span>
            </p>
              <button
              onClick={openCreateModal}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-white transition-all active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-turquoise focus-visible:ring-offset-2"
              style={{ background: "#0B6F6C" }}
            >
              <Plus size={13} /> Tạo Rule
            </button>
          </div>

          {isLoading ? (
            <div className="p-5 space-y-3">
              {Array.from({ length: 3 }).map((_, i) => (
                <Skeleton key={i} className="h-10 w-full rounded-lg" />
              ))}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <caption className="sr-only">Danh sách automation rules</caption>
                <thead>
                  <tr className="border-b border-border bg-app/60">
                    <th className={TH}>Tên</th>
                    <th className={TH}>Trigger</th>
                    <th className={TH}>Phạm vi</th>
                    <th className={TH}>Hoạt động</th>
                    <th className={TH}>Lượt chạy</th>
                    <th className={TH}>Lần cuối</th>
                    <th className={TH}>Ưu tiên</th>
                    <th className="px-4 py-2.5 w-24"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {rules.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="px-5 py-10 text-center text-sm text-main">
                        Chưa có rule nào.
                      </td>
                    </tr>
                  ) : (
                    rules.map((rule) => (
                      <tr key={rule.id} className="hover:bg-app/60 transition-colors duration-100">
                        <td className="px-4 py-3">
                          <div>
                            <p className="font-medium text-main">{rule.name}</p>
                            {rule.description && (
                              <p className="text-xs text-main mt-0.5">{rule.description}</p>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <span className="px-2 py-0.5 rounded-md text-xs font-medium bg-app text-main">
                            {TRIGGER_LABELS[rule.trigger]}
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          <span className="px-2 py-0.5 rounded-md text-xs font-medium bg-blue-50 text-blue-700">
                            {rule.scope === "DEPARTMENT" ? "Theo phòng ban" : "Toàn hệ thống"}
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          <span id={`automation-rule-active-${rule.id}`} className="sr-only">
                            {rule.isActive ? "Đang bật" : "Đang tắt"} automation rule {rule.name}
                          </span>
                          <label
                            aria-busy={toggling === rule.id}
                            className={`relative inline-flex w-9 h-5 rounded-full border transition-colors focus-within:ring-2 focus-within:ring-turquoise focus-within:ring-offset-2 ${
                              rule.isActive ? "border-turquoise bg-turquoise" : "border-slate-800 bg-slate-700"
                            }`}
                          >
                            <input
                              type="checkbox"
                              role="switch"
                              checked={rule.isActive}
                              onChange={() => handleToggle(rule)}
                              disabled={toggling === rule.id}
                              aria-label={`Bật/tắt automation rule ${rule.name}`}
                              aria-describedby={`automation-rule-active-${rule.id}`}
                              className="absolute inset-0 z-10 h-full w-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
                            />
                            <span
                              className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white shadow transition-transform ${
                                rule.isActive ? "translate-x-4" : ""
                              }`}
                            />
                          </label>
                          <span className="ml-2 text-xs font-semibold text-main">{rule.isActive ? "Bật" : "Tắt"}</span>
                        </td>
                        <td className="px-4 py-3 text-main text-xs tabular">{rule.runCount.toLocaleString("vi-VN")}</td>
                        <td className="px-4 py-3 text-main text-xs tabular">{formatDate(rule.lastRunAt)}</td>
                        <td className="px-4 py-3 text-main text-xs tabular">{rule.priority}</td>
                        <td className="px-4 py-3">
                          <button
                            type="button"
                            onClick={() => setDeleteId(rule.id)}
                            aria-label={`Xóa automation rule ${rule.name}`}
                            className="inline-flex h-12 min-h-[44px] min-w-[72px] items-center justify-center gap-2 rounded-lg px-4 text-sm font-semibold text-main hover:bg-red-50 hover:text-red-700 transition-colors focus:outline-none focus:ring-2 focus:ring-red-500 focus:ring-offset-2"
                          >
                            <Trash2 size={18} />
                            Xóa
                          </button>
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

      {/* Modal */}
      <Modal open={showModal} onClose={closeModal} title="Tạo Automation Rule">
            <form onSubmit={handleCreate} className="space-y-5">
              {/* Basic info */}
              <div className="grid grid-cols-2 gap-4">
                <div className="col-span-2">
                  <label htmlFor="automation-rule-name" className="block text-[11px] font-semibold text-muted mb-1">
                    Tên rule * <span className="sr-only">(bắt buộc)</span>
                  </label>
                  <input
                    id="automation-rule-name"
                    type="text"
                    value={form.name}
                    onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                    placeholder="Auto-assign critical tickets"
                    required
                    className={inputClass}
                  />
                </div>
                <div className="col-span-2">
                  <label htmlFor="automation-rule-description" className="block text-[11px] font-semibold text-muted mb-1">Mô tả</label>
                  <input
                    id="automation-rule-description"
                    type="text"
                    value={form.description}
                    onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
                    placeholder="Mô tả ngắn về rule này..."
                    className={inputClass}
                  />
                </div>
                <div>
                  <label htmlFor="automation-rule-trigger" className="block text-[11px] font-semibold text-muted mb-1">
                    Trigger * <span className="sr-only">(bắt buộc)</span>
                  </label>
                  <div className="relative">
                    <select
                      id="automation-rule-trigger"
                      value={form.trigger}
                      onChange={(e) => setForm((f) => ({ ...f, trigger: e.target.value as Trigger }))}
                      className={inputClass + " appearance-none pr-8"}
                    >
                      {TRIGGERS.map((t) => (
                        <option key={t} value={t}>{TRIGGER_LABELS[t]}</option>
                      ))}
                    </select>
                    <ChevronDown size={13} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted pointer-events-none" />
                  </div>
                </div>
                <div>
                  <label htmlFor="automation-rule-priority" className="block text-[11px] font-semibold text-muted mb-1">Độ ưu tiên</label>
                  <div className="relative">
                    <select
                      id="automation-rule-priority"
                      value={form.priority}
                      onChange={(e) => setForm((f) => ({ ...f, priority: Number(e.target.value) }))}
                      className={inputClass + " appearance-none pr-8"}
                    >
                      {RULE_PRIORITY_OPTIONS.map((o) => (
                        <option key={o.value} value={o.value}>{o.label}</option>
                      ))}
                    </select>
                    <ChevronDown size={13} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted pointer-events-none" />
                  </div>
                </div>
                <div>
                  <label htmlFor="automation-rule-scope" className="block text-[11px] font-semibold text-muted mb-1">
                    Phạm vi * <span className="sr-only">(bắt buộc)</span>
                  </label>
                  <div className="relative">
                    <select
                      id="automation-rule-scope"
                      value={form.scope}
                      onChange={(e) => setForm((f) => {
                        const scope = e.target.value as RuleScope;
                        return { ...f, scope, departmentId: scope === "DEPARTMENT" ? f.departmentId : "" };
                      })}
                      className={inputClass + " appearance-none pr-8"}
                    >
                      <option value="ALL">Toàn hệ thống</option>
                      <option value="DEPARTMENT">Theo phòng ban</option>
                    </select>
                    <ChevronDown size={13} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted pointer-events-none" />
                  </div>
                </div>
                <div>
                  <label htmlFor="automation-rule-department" className="block text-[11px] font-semibold text-muted mb-1">
                    Phòng ban ID{form.scope === "DEPARTMENT" ? " *" : ""}{" "}
                    {form.scope === "DEPARTMENT" && <span className="sr-only">(bắt buộc khi phạm vi theo phòng ban)</span>}
                  </label>
                  <input
                    id="automation-rule-department"
                    type="text"
                    value={form.departmentId}
                    onChange={(e) => setForm((f) => ({ ...f, departmentId: e.target.value }))}
                    placeholder={form.scope === "DEPARTMENT" ? "Nhập phòng ban ID" : "Chỉ dùng khi phạm vi theo phòng ban"}
                    disabled={form.scope !== "DEPARTMENT"}
                    required={form.scope === "DEPARTMENT"}
                    className={inputClass}
                  />
                </div>
              </div>

              {/* Conditions */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <span className="text-[11px] font-semibold text-muted uppercase tracking-wide">Điều kiện</span>
                  <button
                    type="button"
                    onClick={addCondition}
                    aria-controls="automation-rule-conditions"
                    className="text-xs text-turquoise-dark hover:underline font-medium"
                  >
                    + Thêm điều kiện
                  </button>
                </div>
                <div id="automation-rule-conditions" className="space-y-2">
                  {conditions.map((cond, idx) => (
                    <fieldset key={cond.rowId} className="flex gap-2 items-center">
                      <legend className="sr-only">Điều kiện {idx + 1}</legend>
                      <div className="relative flex-1">
                        <select
                          aria-label={`Trường điều kiện ${idx + 1}`}
                          value={cond.field}
                          onChange={(e) => updateCondition(idx, { field: e.target.value as ConditionField })}
                          className={inputClass + " appearance-none pr-7 text-xs"}
                        >
                          {CONDITION_FIELDS.map((f) => (
                            <option key={f.value} value={f.value}>{f.label}</option>
                          ))}
                        </select>
                        <ChevronDown size={11} className="absolute right-2 top-1/2 -translate-y-1/2 text-muted pointer-events-none" />
                      </div>
                      <div className="relative flex-1">
                        <select
                          aria-label={`Toán tử điều kiện ${idx + 1}`}
                          value={cond.operator}
                          onChange={(e) => updateCondition(idx, { operator: e.target.value as ConditionOperator })}
                          className={inputClass + " appearance-none pr-7 text-xs"}
                        >
                          {CONDITION_OPERATORS.map((o) => (
                            <option key={o.value} value={o.value}>{o.label}</option>
                          ))}
                        </select>
                        <ChevronDown size={11} className="absolute right-2 top-1/2 -translate-y-1/2 text-muted pointer-events-none" />
                      </div>
                      {needsValue(cond.operator) ? (
                        cond.field === "priority" ? (
                          <div className="relative flex-1">
                            <select
                              aria-label={`Giá trị điều kiện ${idx + 1}`}
                              value={cond.value}
                              onChange={(e) => updateCondition(idx, { value: e.target.value })}
                              className={inputClass + " appearance-none pr-7 text-xs"}
                            >
                              <option value="">-- Chọn --</option>
                              {PRIORITY_OPTIONS.map((o) => (
                                <option key={o.value} value={o.value}>{o.label}</option>
                              ))}
                            </select>
                            <ChevronDown size={11} className="absolute right-2 top-1/2 -translate-y-1/2 text-muted pointer-events-none" />
                          </div>
                        ) : (
                        <input
                          aria-label={`Giá trị điều kiện ${idx + 1}`}
                          type="text"
                          value={cond.value}
                          onChange={(e) => updateCondition(idx, { value: e.target.value })}
                          placeholder="Giá trị"
                          className={inputClass + " flex-1 text-xs"}
                        />
                        )
                      ) : (
                        <div className="flex-1">
                          <span className="sr-only">Toán tử này không cần giá trị.</span>
                        </div>
                      )}
                      <button
                        type="button"
                        onClick={() => removeCondition(idx)}
                        disabled={conditions.length <= 1}
                        aria-label={`Xóa điều kiện ${idx + 1}`}
                        className="inline-flex min-h-10 min-w-10 items-center justify-center rounded-lg text-muted hover:text-red-600 disabled:opacity-40 transition-colors"
                      >
                        <X size={13} />
                      </button>
                    </fieldset>
                  ))}
                </div>
              </div>

              {/* Actions */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <span className="text-[11px] font-semibold text-muted uppercase tracking-wide">Hành động</span>
                  <button
                    type="button"
                    onClick={addAction}
                    aria-controls="automation-rule-actions"
                    className="text-xs text-turquoise-dark hover:underline font-medium"
                  >
                    + Thêm hành động
                  </button>
                </div>
                <div id="automation-rule-actions" className="space-y-2">
                  {actions.map((action, idx) => (
                    <fieldset key={action.rowId} className="flex gap-2 items-center">
                      <legend className="sr-only">Hành động {idx + 1}</legend>
                      <div className="relative flex-1">
                        <select
                          aria-label={`Loại hành động ${idx + 1}`}
                          value={action.type}
                          onChange={(e) => updateAction(idx, { type: e.target.value as ActionType, param: "" })}
                          className={inputClass + " appearance-none pr-7 text-xs"}
                        >
                          {ACTION_TYPES.map((t) => (
                            <option key={t.value} value={t.value}>{t.label}</option>
                          ))}
                        </select>
                        <ChevronDown size={11} className="absolute right-2 top-1/2 -translate-y-1/2 text-muted pointer-events-none" />
                      </div>
                      {action.type === "ASSIGN_AGENT" ? (
                        <UserSearchInput
                          value={action.param}
                          onChange={(id) => updateAction(idx, { param: id })}
                        />
                      ) : action.type === "SET_PRIORITY" ? (
                        <div className="relative flex-1">
                          <select
                            aria-label={`Tham số hành động ${idx + 1}`}
                            value={action.param}
                            onChange={(e) => updateAction(idx, { param: e.target.value })}
                            className={inputClass + " appearance-none pr-7 text-xs"}
                          >
                            <option value="">-- Chọn --</option>
                            {PRIORITY_OPTIONS.map((o) => (
                              <option key={o.value} value={o.value}>{o.label}</option>
                            ))}
                          </select>
                          <ChevronDown size={11} className="absolute right-2 top-1/2 -translate-y-1/2 text-muted pointer-events-none" />
                        </div>
                      ) : ACTION_PARAM_LABELS[action.type] ? (
                        <input
                          aria-label={`Tham số hành động ${idx + 1}`}
                          type="text"
                          value={action.param}
                          onChange={(e) => updateAction(idx, { param: e.target.value })}
                          placeholder={ACTION_PARAM_LABELS[action.type]}
                          className={inputClass + " flex-1 text-xs"}
                        />
                      ) : (
                        <div className="flex-1" />
                      )}
                      <button
                        type="button"
                        onClick={() => removeAction(idx)}
                        disabled={actions.length <= 1}
                        aria-label={`Xóa hành động ${idx + 1}`}
                        className="inline-flex min-h-10 min-w-10 items-center justify-center rounded-lg text-muted hover:text-red-600 disabled:opacity-40 transition-colors"
                      >
                        <X size={13} />
                      </button>
                    </fieldset>
                  ))}
                </div>
              </div>

              {/* isActive toggle */}
              <label className="flex items-center gap-3">
                <span
                  className={`relative inline-flex w-9 h-5 rounded-full border transition-colors ${
                    form.isActive ? "border-turquoise bg-turquoise" : "border-slate-800 bg-slate-700"
                  }`}
                >
                  <input
                    type="checkbox"
                    role="switch"
                    checked={form.isActive}
                    onChange={() => setForm((f) => ({ ...f, isActive: !f.isActive }))}
                    className="absolute inset-0 z-10 h-full w-full cursor-pointer opacity-0"
                  />
                  <span
                    className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white shadow transition-transform ${
                      form.isActive ? "translate-x-4" : ""
                    }`}
                  />
                </span>
                <span className="text-sm text-main">Kích hoạt ngay</span>
              </label>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={closeModal}
                  className="px-4 py-2 rounded-lg text-sm font-medium text-muted hover:bg-app transition-colors"
                >
                  Huỷ
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-lg text-sm font-semibold text-white disabled:opacity-60 active:scale-[0.98] transition-all"
                  style={{ background: "#0B6F6C" }}
                >
                  {saving ? "Đang tạo..." : "Tạo Rule"}
                </button>
              </div>
            </form>
      </Modal>
    </div>
  );
}
