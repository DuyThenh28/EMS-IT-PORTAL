"use client";
import { useState, useEffect } from "react";
import { X } from "lucide-react";
import type { WorkflowNodeData, WorkflowNodeType, ApprovalNodeData, ConditionNodeData, NotifyNodeData, AssignNodeData, DynamicSupervisorTarget } from "@/types/workflow";

interface ConfigPanelProps {
  nodeId:   string;
  nodeType: WorkflowNodeType;
  data:     WorkflowNodeData;
  onUpdate: (nodeId: string, data: WorkflowNodeData) => void;
  onClose:  () => void;
}

const inp = "w-full px-3 py-2 text-sm border border-border rounded-lg bg-surface outline-none focus:border-[#10CFC9] focus:ring-2 focus:ring-[#10CFC9]/15";
const lbl = "block text-[11px] font-semibold text-muted mb-1";
const dynamicSupervisorOptions: { value: DynamicSupervisorTarget; label: string }[] = [
  { value: "directSupervisor", label: "Quản lý cấp 1 (directSupervisorId)" },
  { value: "seniorManager", label: "Quản lý cấp 2 (seniorManagerId)" },
  { value: "userManager", label: "Manager legacy của tài khoản" },
];

export function ConfigPanel({ nodeId, nodeType, data, onUpdate, onClose }: ConfigPanelProps) {
  const [form, setForm] = useState<WorkflowNodeData>(data);
  const idPrefix = `workflow-node-${nodeId}`;

  useEffect(() => { setForm(data); }, [nodeId, data]);

  function set(patch: Partial<WorkflowNodeData>) {
    const next = { ...form, ...patch } as WorkflowNodeData;
    setForm(next);
    onUpdate(nodeId, next);
  }

  return (
    <div className="w-64 flex-shrink-0 bg-surface border-l border-border flex flex-col overflow-hidden">
      <div className="px-4 py-3 border-b border-border flex items-center justify-between">
        <p className="text-sm font-semibold text-main capitalize">{nodeType}</p>
        <button onClick={onClose} aria-label="Đóng panel cấu hình" className="p-1 rounded hover:bg-app text-muted">
          <X size={14} />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-3">
        {/* Common label */}
        <div>
          <label htmlFor={`${idPrefix}-label`} className={lbl}>Nhãn hiển thị</label>
          <input id={`${idPrefix}-label`} className={inp} value={(form as any).label ?? ""} onChange={e => set({ label: e.target.value } as any)} placeholder="Nhãn tùy chọn" />
        </div>

        {nodeType === "approval" && <ApprovalConfig idPrefix={idPrefix} data={form as ApprovalNodeData} set={set} />}
        {nodeType === "condition" && <ConditionConfig idPrefix={idPrefix} data={form as ConditionNodeData} set={set} />}
        {nodeType === "notify"    && <NotifyConfig idPrefix={idPrefix} data={form as NotifyNodeData} set={set} />}
        {nodeType === "assign"    && <AssignConfig idPrefix={idPrefix} data={form as AssignNodeData} set={set} />}
      </div>
    </div>
  );
}

function ApprovalConfig({ idPrefix, data, set }: { idPrefix: string; data: ApprovalNodeData; set: (p: Partial<ApprovalNodeData>) => void }) {
  return <>
    <div>
      <label htmlFor={`${idPrefix}-approver-type`} className={lbl}>Người phê duyệt</label>
      <select id={`${idPrefix}-approver-type`} className={inp} value={data.approverType ?? "role"} onChange={e => set({ approverType: e.target.value as any })}>
        <option value="user">Người cụ thể (userId)</option>
        <option value="role">Theo vai trò</option>
        <option value="dynamic">Theo chuỗi quản lý PA</option>
      </select>
    </div>
    {data.approverType === "dynamic" && (
      <DynamicSupervisorSelect
        id={`${idPrefix}-approver-dynamic-path`}
        label="Cấp duyệt"
        value={data.dynamicPath}
        onChange={(dynamicPath) => set({ dynamicPath })}
      />
    )}
    {data.approverType === "user" && (
      <div>
        <label htmlFor={`${idPrefix}-approver-id`} className={lbl}>User ID</label>
        <input id={`${idPrefix}-approver-id`} className={inp} value={data.approverId ?? ""} onChange={e => set({ approverId: e.target.value })} placeholder="cuid..." />
      </div>
    )}
    {data.approverType === "role" && (
      <div>
        <label htmlFor={`${idPrefix}-approver-role`} className={lbl}>Vai trò</label>
        <select id={`${idPrefix}-approver-role`} className={inp} value={data.approverRole ?? "AGENT"} onChange={e => set({ approverRole: e.target.value })}>
          <option value="AGENT">Agent</option>
          <option value="IT">IT</option>
          <option value="ADMIN">Admin</option>
          <option value="DEPT_ADMIN">Quản trị phòng ban</option>
        </select>
      </div>
    )}
    <div>
      <label htmlFor={`${idPrefix}-deadline-hours`} className={lbl}>Deadline (giờ, tuỳ chọn)</label>
      <input id={`${idPrefix}-deadline-hours`} type="number" min={1} className={inp} value={data.deadlineHours ?? ""} onChange={e => set({ deadlineHours: e.target.value ? Number(e.target.value) : undefined })} placeholder="Không giới hạn" />
    </div>
  </>;
}

function ConditionConfig({ idPrefix, data, set }: { idPrefix: string; data: ConditionNodeData; set: (p: Partial<ConditionNodeData>) => void }) {
  return <>
    <div>
      <label htmlFor={`${idPrefix}-condition-field`} className={lbl}>Trường kiểm tra</label>
      <select id={`${idPrefix}-condition-field`} className={inp} value={data.field ?? "priority"} onChange={e => set({ field: e.target.value as any })}>
        <option value="priority">Độ ưu tiên</option>
        <option value="category">Loại yêu cầu</option>
        <option value="departmentId">Phòng ban (ID)</option>
      </select>
    </div>
    <div>
      <label htmlFor={`${idPrefix}-condition-operator`} className={lbl}>Toán tử</label>
      <select id={`${idPrefix}-condition-operator`} className={inp} value={data.operator ?? "eq"} onChange={e => set({ operator: e.target.value as any })}>
        <option value="eq">Bằng (=)</option>
        <option value="neq">Khác (≠)</option>
        <option value="in">Trong danh sách (in)</option>
      </select>
    </div>
    <div>
      <label htmlFor={`${idPrefix}-condition-value`} className={lbl}>Giá trị {data.operator === "in" ? "(phân cách bằng dấu phẩy)" : ""}</label>
      <input id={`${idPrefix}-condition-value`} className={inp} value={data.value ?? ""} onChange={e => set({ value: e.target.value })} placeholder={data.operator === "in" ? "HIGH,CRITICAL" : "HIGH"} />
    </div>
  </>;
}

function NotifyConfig({ idPrefix, data, set }: { idPrefix: string; data: NotifyNodeData; set: (p: Partial<NotifyNodeData>) => void }) {
  const channels = data.channels ?? ["email"];
  function toggleChannel(ch: "email" | "teams") {
    const next = channels.includes(ch) ? channels.filter(c => c !== ch) : [...channels, ch];
    set({ channels: next.length ? next : ["email"] });
  }
  return <>
    <div>
      <label htmlFor={`${idPrefix}-recipient-type`} className={lbl}>Người nhận</label>
      <select id={`${idPrefix}-recipient-type`} className={inp} value={data.recipientType ?? "role"} onChange={e => set({ recipientType: e.target.value as any })}>
        <option value="role">Theo vai trò</option>
        <option value="user">Người cụ thể</option>
        <option value="dynamic">Theo chuỗi quản lý PA</option>
      </select>
    </div>
    {data.recipientType === "dynamic" && (
      <DynamicSupervisorSelect
        id={`${idPrefix}-recipient-dynamic-path`}
        label="Người nhận động"
        value={data.dynamicPath}
        onChange={(dynamicPath) => set({ dynamicPath })}
      />
    )}
    {data.recipientType === "user" && (
      <div>
        <label htmlFor={`${idPrefix}-recipient-id`} className={lbl}>User ID</label>
        <input id={`${idPrefix}-recipient-id`} className={inp} value={data.recipientId ?? ""} onChange={e => set({ recipientId: e.target.value })} placeholder="cuid..." />
      </div>
    )}
    {data.recipientType === "role" && (
      <div>
        <label htmlFor={`${idPrefix}-recipient-role`} className={lbl}>Vai trò</label>
        <select id={`${idPrefix}-recipient-role`} className={inp} value={data.recipientRole ?? "AGENT"} onChange={e => set({ recipientRole: e.target.value })}>
          <option value="AGENT">Agent</option>
          <option value="IT">IT</option>
          <option value="ADMIN">Admin</option>
          <option value="DEPT_ADMIN">Quản trị phòng ban</option>
        </select>
      </div>
    )}
    <fieldset>
      <legend className="block text-xs font-semibold text-main mb-1">Kênh thông báo</legend>
      <div className="flex gap-3">
        {(["email", "teams"] as const).map(ch => (
          <label key={ch} className="flex items-center gap-1.5 text-sm cursor-pointer">
            <input type="checkbox" checked={channels.includes(ch)} onChange={() => toggleChannel(ch)} className="accent-[#10CFC9]" />
            {ch}
          </label>
        ))}
      </div>
    </fieldset>
    <div>
      <label htmlFor={`${idPrefix}-message-template`} className={lbl}>Nội dung (tuỳ chọn)</label>
      <textarea id={`${idPrefix}-message-template`} className={inp} rows={3} value={data.messageTemplate ?? ""} onChange={e => set({ messageTemplate: e.target.value })} placeholder="Để trống dùng template mặc định" />
    </div>
  </>;
}

function AssignConfig({ idPrefix, data, set }: { idPrefix: string; data: AssignNodeData; set: (p: Partial<AssignNodeData>) => void }) {
  return <>
    <div>
      <label htmlFor={`${idPrefix}-assignee-type`} className={lbl}>Gán cho</label>
      <select id={`${idPrefix}-assignee-type`} className={inp} value={data.assigneeType ?? "role"} onChange={e => set({ assigneeType: e.target.value as any })}>
        <option value="user">Người cụ thể</option>
        <option value="role">Theo vai trò (ngẫu nhiên)</option>
        <option value="dynamic">Theo chuỗi quản lý PA</option>
      </select>
    </div>
    {data.assigneeType === "dynamic" && (
      <DynamicSupervisorSelect
        id={`${idPrefix}-assignee-dynamic-path`}
        label="Người được gán động"
        value={data.dynamicPath}
        onChange={(dynamicPath) => set({ dynamicPath })}
      />
    )}
    {data.assigneeType === "user" && (
      <div>
        <label htmlFor={`${idPrefix}-assignee-id`} className={lbl}>User ID</label>
        <input id={`${idPrefix}-assignee-id`} className={inp} value={data.assigneeId ?? ""} onChange={e => set({ assigneeId: e.target.value })} placeholder="cuid..." />
      </div>
    )}
    {data.assigneeType === "role" && (
      <div>
        <label htmlFor={`${idPrefix}-assignee-role`} className={lbl}>Vai trò</label>
        <select id={`${idPrefix}-assignee-role`} className={inp} value={data.assigneeRole ?? "AGENT"} onChange={e => set({ assigneeRole: e.target.value })}>
          <option value="AGENT">Agent</option>
          <option value="IT">IT</option>
          <option value="ADMIN">Admin</option>
        </select>
      </div>
    )}
  </>;
}

function DynamicSupervisorSelect({
  id,
  label,
  value,
  onChange,
}: {
  id: string;
  label: string;
  value?: DynamicSupervisorTarget;
  onChange: (value: DynamicSupervisorTarget) => void;
}) {
  return (
    <div>
      <label htmlFor={id} className={lbl}>{label}</label>
      <select
        id={id}
        className={inp}
        value={value ?? "directSupervisor"}
        onChange={(event) => onChange(event.target.value as DynamicSupervisorTarget)}
      >
        {dynamicSupervisorOptions.map((option) => (
          <option key={option.value} value={option.value}>{option.label}</option>
        ))}
      </select>
    </div>
  );
}
