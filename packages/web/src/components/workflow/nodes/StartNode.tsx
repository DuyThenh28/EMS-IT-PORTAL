"use client";
import { Handle, Position, type NodeProps } from "@xyflow/react";
import type { StartNodeData } from "@/types/workflow";

export function StartNode({ data, selected }: NodeProps) {
  const d = data as StartNodeData;
  return (
    <div className={`px-4 py-2.5 rounded-lg border-2 text-sm font-semibold bg-emerald-50 text-emerald-700 min-w-[120px] text-center transition-shadow ${selected ? "border-emerald-500 shadow-md" : "border-emerald-300"}`}>
      ▶ {d.label || "Bắt đầu"}
      <Handle type="source" position={Position.Bottom} className="!bg-emerald-500" />
    </div>
  );
}
