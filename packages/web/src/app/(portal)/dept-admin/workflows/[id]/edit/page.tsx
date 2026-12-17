"use client";
import { useState, useEffect } from "react";
import { useParams, useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import { ArrowLeft } from "lucide-react";
import { WorkflowCanvas } from "@/components/workflow/WorkflowCanvas";
import type { WorkflowDefinition, WorkflowNode, WorkflowEdge } from "@/types/workflow";

const API = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3002";

export default function EditWorkflowPage() {
  const { id } = useParams<{ id: string }>();
  const router  = useRouter();
  const { data: session } = useSession();
  const token   = (session?.user as any)?.backendToken;

  const [wf,      setWf]      = useState<WorkflowDefinition | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving,  setSaving]  = useState(false);
  const [error,   setError]   = useState<string | null>(null);
  const [saved,   setSaved]   = useState(false);

  useEffect(() => {
    if (!token || !id) return;
    fetch(`${API}/api/workflow-definitions/${id}`, {
      headers: { "x-backend-token": token },
    })
      .then(async r => {
        if (!r.ok) throw new Error(`HTTP ${r.status}: ${await r.text()}`);
        return r.json();
      })
      .then(data => { setWf(data); setLoading(false); })
      .catch(e  => { setError(String(e)); setLoading(false); });
  }, [id, token]);

  async function handleSave(nodes: WorkflowNode[], edges: WorkflowEdge[]) {
    if (!token || !wf) return;
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`${API}/api/workflow-definitions/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", "x-backend-token": token },
        body: JSON.stringify({
          name: wf.name,
          description: wf.description ?? undefined,
          trigger: wf.trigger,
          triggerFromStatus: wf.triggerFromStatus ?? undefined,
          triggerToStatus: wf.triggerToStatus ?? undefined,
          nodes,
          edges,
          isActive: wf.isActive,
        }),
      });
      if (!res.ok) throw new Error(await res.text());
      setWf(await res.json());
      setSaved(true);
      setTimeout(() => setSaved(false), 3000);
    } catch (e: unknown) {
      setError(String(e));
    } finally {
      setSaving(false);
    }
  }

  if (loading) return (
    <div className="flex items-center justify-center h-full text-sm text-muted">Đang tải...</div>
  );

  if (error && !wf) return (
    <div className="p-6 text-red-600 text-sm">{error}</div>
  );

  return (
    <div className="flex flex-col h-full">
      {/* Header */}
      <div className="flex items-center gap-3 px-4 py-3 border-b border-border bg-surface flex-shrink-0">
        <button onClick={() => router.push("/dept-admin/workflows")}
          aria-label="Quay lại danh sách workflow"
          className="p-1.5 rounded-lg hover:bg-app text-muted">
          <ArrowLeft size={16} />
        </button>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-bold text-main truncate">{wf?.name ?? "Workflow"}</p>
          <p className="text-[11px] text-muted">
            {wf?.trigger === "ON_CREATE" ? "Khi tạo request" : `${wf?.triggerFromStatus} → ${wf?.triggerToStatus}`}
          </p>
        </div>
        {saved && <span role="status" aria-live="polite" className="text-xs text-emerald-600 font-semibold">Đã lưu ✓</span>}
        {error && <span role="alert" className="text-xs text-red-600 font-semibold truncate max-w-xs">{error}</span>}
      </div>

      {/* Canvas — fills remaining height */}
      <div className="flex-1 overflow-hidden">
        <WorkflowCanvas
          initialNodes={wf?.nodes ?? []}
          initialEdges={wf?.edges ?? []}
          onSave={handleSave}
          saving={saving}
        />
      </div>
    </div>
  );
}
