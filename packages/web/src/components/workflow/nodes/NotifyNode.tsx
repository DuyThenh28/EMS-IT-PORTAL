"use client";
import { Handle, Position, type NodeProps } from "@xyflow/react";
import type { NotifyNodeData } from "@/types/workflow";

const RECIPIENT_LABELS: Record<string, string> = {
  role:    "Theo vai trò",
  user:    "Người cụ thể",
  dynamic: "Manager người YC",
};

export function NotifyNode({ data, selected }: NodeProps) {
  const d = data as unknown as NotifyNodeData;
  const channels = Array.isArray(d.channels) ? d.channels.join(", ") : "email";
  return (
    <div className={`rounded-lg border-2 text-sm bg-sky-50 min-w-[160px] transition-shadow ${selected ? "border-sky-500 shadow-md" : "border-sky-300"}`}>
      <Handle type="target" position={Position.Top} className="!bg-sky-500" />
      <div className="px-3 py-2 font-semibold text-sky-700 border-b border-sky-200">
        🔔 {d.label || "Thông báo"}
      </div>
      <div className="px-3 py-2 text-xs text-sky-600">
        {RECIPIENT_LABELS[d.recipientType] ?? d.recipientType ?? "Chưa cấu hình"} · {channels}
      </div>
      <Handle type="source" position={Position.Bottom} className="!bg-sky-500" />
    </div>
  );
}
