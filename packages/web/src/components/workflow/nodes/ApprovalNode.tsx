"use client";
import { Handle, Position, type NodeProps } from "@xyflow/react";
import type { ApprovalNodeData } from "@/types/workflow";

const APPROVER_LABELS: Record<string, string> = {
  user:    "Người cụ thể",
  role:    "Theo vai trò",
  dynamic: "Manager người YC",
};

export function ApprovalNode({ data, selected }: NodeProps) {
  const d = data as unknown as ApprovalNodeData;
  return (
    <div className={`rounded-lg border-2 text-sm bg-violet-50 min-w-[160px] transition-shadow ${selected ? "border-violet-500 shadow-md" : "border-violet-300"}`}>
      <Handle type="target" position={Position.Top} className="!bg-violet-500" />
      <div className="px-3 py-2 font-semibold text-violet-700 border-b border-violet-200">
        ✓ {d.label || "Phê duyệt"}
      </div>
      <div className="px-3 py-2 text-xs text-violet-600">
        {APPROVER_LABELS[d.approverType] ?? d.approverType}
        {d.deadlineHours != null ? ` · ${d.deadlineHours}h` : ""}
      </div>
      {/* approve handle — right */}
      <Handle type="source" position={Position.Bottom} id="approve" style={{ left: "30%" }} className="!bg-emerald-500" />
      {/* reject handle — left */}
      <Handle type="source" position={Position.Bottom} id="reject" style={{ left: "70%" }} className="!bg-red-400" />
    </div>
  );
}
