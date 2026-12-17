"use client";
import { useState, useEffect, useCallback, useRef } from "react";
import { useSession } from "next-auth/react";
import { useRouter } from "next/navigation";
import { Plus, Pencil, ToggleLeft, ToggleRight, Trash2, Workflow, X } from "lucide-react";
import type { WorkflowDefinition } from "@/types/workflow";

const API = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3002";

const TRIGGER_LABELS: Record<string, string> = {
  ON_CREATE:        "Khi tạo request",
  ON_STATUS_CHANGE: "Khi đổi trạng thái",
};

const INITIAL_WORKFLOW_NODES = [{
  id: "start",
  type: "start",
  position: { x: 120, y: 120 },
  data: { label: "Bắt đầu" },
}];

export default function WorkflowsPage() {
  const { data: session } = useSession();
  const router = useRouter();
  const [workflows, setWorkflows]   = useState<WorkflowDefinition[]>([]);
  const [loading, setLoading]       = useState(true);
  const [creating, setCreating]     = useState(false);
  const [newName, setNewName]       = useState("");
  const [newTrigger, setNewTrigger] = useState<"ON_CREATE" | "ON_STATUS_CHANGE">("ON_CREATE");
  const [fromStatus, setFromStatus] = useState("");
  const [toStatus, setToStatus]     = useState("");
  const [error, setError]           = useState<string | null>(null);
  const createButtonRef = useRef<HTMLButtonElement>(null);
  const createDialogRef = useRef<HTMLDivElement>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const canCreate = Boolean(newName.trim()) && (newTrigger !== "ON_STATUS_CHANGE" || (Boolean(fromStatus.trim()) && Boolean(toStatus.trim())));

  const token = (session?.user as any)?.backendToken;

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`${API}/api/workflow-definitions`, {
        headers: { "x-backend-token": token ?? "" },
      });
      if (!res.ok) throw new Error(await res.text());
      const data = await res.json();
      setWorkflows(data.data ?? data);
    } catch (e: unknown) {
      setError(String(e));
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => { if (token) void load(); }, [token, load]);

  const closeCreateModal = useCallback(() => {
    setCreating(false);
    createButtonRef.current?.focus();
  }, []);

  function openCreateModal() {
    setCreating(true);
  }

  useEffect(() => {
    if (!creating) return;
    nameInputRef.current?.focus();
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        closeCreateModal();
        return;
      }
      if (e.key !== "Tab" || !createDialogRef.current) return;
      const focusable = Array.from(createDialogRef.current.querySelectorAll<HTMLElement>(
        'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
      )).filter(el => !el.hasAttribute("disabled"));
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!first || !last) return;
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [creating, closeCreateModal]);

  async function create() {
    if (!canCreate) return;
    try {
      const body: Record<string, unknown> = { name: newName.trim(), trigger: newTrigger, nodes: INITIAL_WORKFLOW_NODES, edges: [] };
      if (newTrigger === "ON_STATUS_CHANGE") { body.triggerFromStatus = fromStatus; body.triggerToStatus = toStatus; }
      const res = await fetch(`${API}/api/workflow-definitions`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-backend-token": token ?? "" },
        body: JSON.stringify(body),
      });
      if (!res.ok) throw new Error(await res.text());
      const wf = await res.json();
      router.push(`/dept-admin/workflows/${wf.id}/edit`);
    } catch (e: unknown) {
      setError(String(e));
    }
  }

  async function toggleActive(wf: WorkflowDefinition) {
    await fetch(`${API}/api/workflow-definitions/${wf.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", "x-backend-token": token ?? "" },
      body: JSON.stringify({ isActive: !wf.isActive }),
    });
    load();
  }

  async function deleteWf(id: string) {
    if (!confirm("Xóa workflow này?")) return;
    await fetch(`${API}/api/workflow-definitions/${id}`, {
      method: "DELETE",
      headers: { "x-backend-token": token ?? "" },
    });
    load();
  }

  return (
    <div className="p-6 max-w-4xl mx-auto">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-xl font-bold text-main flex items-center gap-2">
            <Workflow size={20} className="text-[#10CFC9]" /> Workflow phòng ban
          </h1>
          <p className="text-sm text-muted mt-1">Cấu hình luồng tự động cho request trong phòng ban của bạn.</p>
        </div>
        <button
          ref={createButtonRef}
          onClick={openCreateModal}
          tabIndex={creating ? -1 : undefined}
          className="flex items-center gap-2 px-4 py-2 bg-[#0B6F6C] hover:bg-[#095B58] text-white text-sm font-semibold rounded-lg transition-colors"
        >
          <Plus size={16} /> Tạo workflow
        </button>
      </div>

      {error && <div role="alert" className="mb-4 p-3 bg-red-50 text-red-700 text-sm rounded-lg border border-red-200">{error}</div>}

      {/* Create modal */}
      {creating && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50" onClick={closeCreateModal}>
          <div
            ref={createDialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="create-workflow-title"
            aria-describedby="create-workflow-desc"
            className="bg-surface rounded-xl p-6 w-[420px] shadow-xl"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 mb-4">
              <h2 id="create-workflow-title" className="text-base font-bold text-main">Tạo workflow mới</h2>
              <button type="button" onClick={closeCreateModal} aria-label="Đóng modal tạo workflow" className="p-1 rounded-lg text-muted hover:bg-app hover:text-muted">
                <X size={16} />
                <span className="sr-only">Đóng modal tạo workflow</span>
              </button>
            </div>
            <p id="create-workflow-desc" className="sr-only">Nhập tên và trigger để tạo workflow phòng ban mới.</p>
            <form onSubmit={(e) => { e.preventDefault(); void create(); }}>
            <label htmlFor="workflow-name" className="block text-xs font-semibold text-muted mb-1">Tên workflow</label>
            <input
              id="workflow-name"
              ref={nameInputRef}
              className="w-full px-3 py-2 text-sm border border-border rounded-lg mb-3 outline-none focus:border-[#10CFC9]"
              value={newName} onChange={e => setNewName(e.target.value)} placeholder="Ví dụ: Phê duyệt laptop mới"
            />
            <label htmlFor="workflow-trigger" className="block text-xs font-semibold text-muted mb-1">Trigger</label>
            <select
              id="workflow-trigger"
              className="w-full px-3 py-2 text-sm border border-border rounded-lg mb-3 outline-none focus:border-[#10CFC9]"
              value={newTrigger} onChange={e => setNewTrigger(e.target.value as any)}
            >
              <option value="ON_CREATE">Khi tạo request mới</option>
              <option value="ON_STATUS_CHANGE">Khi đổi trạng thái</option>
            </select>
            {newTrigger === "ON_STATUS_CHANGE" && (
              <div className="flex gap-2 mb-3">
                <div className="flex-1">
                  <label htmlFor="workflow-from-status" className="block text-xs font-semibold text-muted mb-1">Từ trạng thái</label>
                  <input id="workflow-from-status" className="w-full px-3 py-2 text-sm border border-border rounded-lg outline-none focus:border-[#10CFC9]"
                    value={fromStatus} onChange={e => setFromStatus(e.target.value)} placeholder="OPEN" />
                </div>
                <div className="flex-1">
                  <label htmlFor="workflow-to-status" className="block text-xs font-semibold text-muted mb-1">Đến trạng thái</label>
                  <input id="workflow-to-status" className="w-full px-3 py-2 text-sm border border-border rounded-lg outline-none focus:border-[#10CFC9]"
                    value={toStatus} onChange={e => setToStatus(e.target.value)} placeholder="IN_PROGRESS" />
                </div>
              </div>
            )}
            <div className="flex gap-2 mt-2">
              <button type="button" onClick={closeCreateModal} className="flex-1 px-4 py-2 text-sm border border-border rounded-lg hover:bg-app">Hủy</button>
              <button
                type="submit"
                disabled={!canCreate}
                className="flex-1 px-4 py-2 text-sm bg-[#0B6F6C] hover:bg-[#095B58] text-white font-semibold rounded-lg transition-colors disabled:opacity-50"
              >
                Tạo & chỉnh sửa
              </button>
            </div>
            </form>
          </div>
        </div>
      )}

      {loading ? (
        <div className="text-sm text-muted py-12 text-center">Đang tải...</div>
      ) : workflows.length === 0 ? (
        <div className="text-center py-16 text-muted">
          <Workflow size={40} className="mx-auto mb-3 opacity-30" />
          <p className="text-sm">Chưa có workflow nào. Bấm &quot;Tạo workflow&quot; để bắt đầu.</p>
        </div>
      ) : (
        <div className="space-y-3">
          {workflows.map(wf => (
            <div key={wf.id} className="bg-surface border border-border rounded-xl p-4 flex items-center gap-4">
              <div className="flex-1 min-w-0">
                <p className="font-semibold text-main text-sm truncate">{wf.name}</p>
                <p className="text-xs text-muted mt-0.5">
                  {TRIGGER_LABELS[wf.trigger] ?? wf.trigger}
                  {wf.trigger === "ON_STATUS_CHANGE" && wf.triggerFromStatus && (
                    <span className="ml-1 text-muted">({wf.triggerFromStatus} → {wf.triggerToStatus})</span>
                  )}
                </p>
              </div>
              <span className={`px-2 py-0.5 rounded text-[11px] font-semibold ${wf.isActive ? "bg-emerald-50 text-emerald-700" : "bg-app text-muted"}`}>
                {wf.isActive ? "Hoạt động" : "Tắt"}
              </span>
              <div className="flex items-center gap-1">
                <button onClick={() => router.push(`/dept-admin/workflows/${wf.id}/edit`)}
                  aria-label={`Chỉnh sửa workflow ${wf.name}`}
                  className="p-2 rounded-lg hover:bg-app text-muted" title="Chỉnh sửa">
                  <Pencil size={15} />
                </button>
                <button onClick={() => toggleActive(wf)}
                  aria-label={`${wf.isActive ? "Tắt" : "Bật"} workflow ${wf.name}`}
                  className="p-2 rounded-lg hover:bg-app text-muted" title={wf.isActive ? "Tắt" : "Bật"}>
                  {wf.isActive ? <ToggleRight size={15} className="text-emerald-500" /> : <ToggleLeft size={15} />}
                </button>
                <button onClick={() => deleteWf(wf.id)}
                  aria-label={`Xóa workflow ${wf.name}`}
                  className="p-2 rounded-lg hover:bg-red-50 text-muted hover:text-red-500" title="Xóa">
                  <Trash2 size={15} />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
