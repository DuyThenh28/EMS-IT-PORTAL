"use client";
import { Handle, Position, type NodeProps } from "@xyflow/react";
import type { ConditionNodeData } from "@/types/workflow";

const FIELD_LABELS: Record<string, string> = {
  priority:     "Độ ưu tiên",
  category:     "Loại yêu cầu",
  departmentId: "Phòng ban",
};

const OP_LABELS: Record<string, string> = {
  eq:  "=",
  neq: "≠",
  in:  "trong",
};

export function ConditionNode({ data, selected }: NodeProps) {
  const d = data as unknown as ConditionNodeData;
  return (
    <div className={`rounded-lg border-2 text-sm bg-amber-50 min-w-[160px] transition-shadow ${selected ? "border-amber-500 shadow-md" : "border-amber-300"}`}>
      <Handle type="target" position={Position.Top} className="!bg-amber-500" />
      <div className="px-3 py-2 font-semibold text-amber-700 border-b border-amber-200">
        ⑂ {d.label || "Điều kiện"}
      </div>
      <div className="px-3 py-2 text-xs text-amber-700 font-mono">
        {d.field ? `${FIELD_LABELS[d.field] ?? d.field} ${OP_LABELS[d.operator] ?? d.operator} ${d.value}` : "Chưa cấu hình"}
      </div>
      {/* true handle */}
      <Handle type="source" position={Position.Bottom} id="true" style={{ left: "30%" }} className="!bg-emerald-500" />
      {/* false handle */}
      <Handle type="source" position={Position.Bottom} id="false" style={{ left: "70%" }} className="!bg-slate-400" />
    </div>
  );
}
