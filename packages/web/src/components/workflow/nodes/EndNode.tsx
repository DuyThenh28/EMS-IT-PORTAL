"use client";
import { Handle, Position, type NodeProps } from "@xyflow/react";
import type { EndNodeData } from "@/types/workflow";

export function EndNode({ data, selected }: NodeProps) {
  const d = data as EndNodeData;
  return (
    <div className={`px-4 py-2.5 rounded-lg border-2 text-sm font-semibold bg-red-50 text-red-700 min-w-[120px] text-center transition-shadow ${selected ? "border-red-500 shadow-md" : "border-red-300"}`}>
      <Handle type="target" position={Position.Top} className="!bg-red-500" />
      ■ {d.label || "Kết thúc"}
    </div>
  );
}
