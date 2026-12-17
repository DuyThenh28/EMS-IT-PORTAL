"use client";
import { Handle, Position, type NodeProps } from "@xyflow/react";
import type { AssignNodeData } from "@/types/workflow";

const ASSIGNEE_LABELS: Record<string, string> = {
  user:    "Người cụ thể",
  role:    "Theo vai trò",
  dynamic: "Manager người YC",
};

export function AssignNode({ data, selected }: NodeProps) {
  const d = data as unknown as AssignNodeData;
  return (
    <div className={`rounded-lg border-2 text-sm bg-teal-50 min-w-[160px] transition-shadow ${selected ? "border-teal-500 shadow-md" : "border-teal-300"}`}>
      <Handle type="target" position={Position.Top} className="!bg-teal-500" />
      <div className="px-3 py-2 font-semibold text-teal-700 border-b border-teal-200">
        👤 {d.label || "Gán assignee"}
      </div>
      <div className="px-3 py-2 text-xs text-teal-600">
        {ASSIGNEE_LABELS[d.assigneeType] ?? d.assigneeType ?? "Chưa cấu hình"}
      </div>
      <Handle type="source" position={Position.Bottom} className="!bg-teal-500" />
    </div>
  );
}
