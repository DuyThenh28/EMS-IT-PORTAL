"use client";

interface NodeType {
  type:        string;
  label:       string;
  description: string;
  color:       string;
  icon:        string;
}

const NODE_TYPES: NodeType[] = [
  { type: "start",     label: "Bắt đầu",       description: "Điểm khởi đầu",          color: "bg-emerald-50 border-emerald-300 text-emerald-700", icon: "▶" },
  { type: "end",       label: "Kết thúc",       description: "Điểm kết thúc",          color: "bg-red-50 border-red-300 text-red-700",             icon: "■" },
  { type: "approval",  label: "Phê duyệt",      description: "Chờ phê duyệt thủ công", color: "bg-violet-50 border-violet-300 text-violet-700",   icon: "✓" },
  { type: "condition", label: "Điều kiện",      description: "Rẽ nhánh theo điều kiện",color: "bg-amber-50 border-amber-300 text-amber-700",       icon: "⑂" },
  { type: "notify",    label: "Thông báo",      description: "Gửi email/Teams",        color: "bg-sky-50 border-sky-300 text-sky-700",             icon: "🔔" },
  { type: "assign",    label: "Gán assignee",   description: "Gán người xử lý",        color: "bg-teal-50 border-teal-300 text-teal-700",          icon: "👤" },
];

export function NodePanel() {
  function onDragStart(e: React.DragEvent, nodeType: string) {
    e.dataTransfer.setData("application/reactflow-type", nodeType);
    e.dataTransfer.effectAllowed = "move";
  }

  return (
    <div className="w-48 flex-shrink-0 bg-surface border-r border-border p-3 overflow-y-auto">
      <p className="text-[10px] font-semibold uppercase tracking-widest text-muted mb-3">Kéo vào canvas</p>
      <div className="space-y-2">
        {NODE_TYPES.map((n) => (
          <div
            key={n.type}
            draggable
            onDragStart={(e) => onDragStart(e, n.type)}
            className={`px-3 py-2 rounded-lg border cursor-grab active:cursor-grabbing select-none transition-shadow hover:shadow-sm ${n.color}`}
          >
            <div className="text-sm font-semibold flex items-center gap-1.5">
              <span>{n.icon}</span> {n.label}
            </div>
            <div className="text-[10px] mt-0.5 opacity-70">{n.description}</div>
          </div>
        ))}
      </div>
    </div>
  );
}
