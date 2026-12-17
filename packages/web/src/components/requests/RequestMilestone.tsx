"use client";
import { useState } from "react";
import { cn } from "@/lib/utils";
import type { Status, RequestStep } from "@/types";

interface Props {
  status: Status;
  requiresApproval?: boolean;
  assignee?: { name: string; email?: string | null } | { name: string; email?: string | null }[] | null;
  activeStepTitle?: string;
  steps?: RequestStep[];
  className?: string;
  interactive?: boolean; // false = no tooltip, no click, public-safe
}

export function RequestMilestone({ status, requiresApproval, assignee, steps = [], className, interactive = true }: Props) {
  const [activeTooltip, setActiveTooltip] = useState<string | null>(null);

  if (status === "REJECTED") {
    return (
      <div className={cn("px-1 py-2", className)}>
        <div className="flex items-center gap-2 px-3 py-2.5 bg-red-50 border border-red-200 rounded-lg">
          <span className="w-5 h-5 rounded-full bg-red-500 flex items-center justify-center flex-shrink-0">
            <svg className="w-2.5 h-2.5 text-white" fill="none" viewBox="0 0 10 10">
              <path d="M2 2l6 6M8 2l-6 6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
            </svg>
          </span>
          <div>
            <p className="text-[12px] font-semibold text-red-700">Yêu cầu bị từ chối</p>
            <p className="text-[11px] text-red-400">Vui lòng liên hệ IT để biết thêm chi tiết</p>
          </div>
        </div>
      </div>
    );
  }

  const isOnHold = status === "ON_HOLD";
  const isTerminal = status === "RESOLVED" || status === "CLOSED";
  const isApproval = requiresApproval !== undefined ? requiresApproval : status === "PENDING_APPROVAL";

  type NodeKind = "static" | "step";
  interface Node {
    id: string;
    kind: NodeKind;
    label: string;
    state: "done" | "active" | "pending";
    step?: RequestStep;
  }

  const nodes: Node[] = [];

  const approvalSteps = steps.filter(s => s.title.startsWith("Cấp phê duyệt:"));
  const workSteps = steps.filter(s => !s.title.startsWith("Cấp phê duyệt:"));

  if (isApproval) {
    if (approvalSteps.length > 0) {
      for (const step of approvalSteps) {
        const state: Node["state"] =
          step.status === "DONE" || step.status === "SKIPPED" ? "done" :
            step.status === "ACTIVE" ? "active" : "pending";
        nodes.push({ id: step.id, kind: "step", label: step.title, state, step });
      }
    } else {
      nodes.push({
        id: "PENDING_APPROVAL",
        kind: "static",
        label: "Chờ duyệt",
        state: status === "PENDING_APPROVAL" ? "active" : "done",
      });
    }
  }

  const openDone = status !== "PENDING_APPROVAL";
  nodes.push({
    id: "OPEN",
    kind: "static",
    label: "Đã nhận",
    state: openDone ? (status === "OPEN" ? "active" : "done") : "pending",
  });

  const hasAnyActiveOrDoneStep = workSteps.some(s => s.status === "ACTIVE" || s.status === "DONE");
  const inProgressState: Node["state"] =
    isTerminal ? "done" :
      (status === "IN_PROGRESS" || isOnHold)
        ? (hasAnyActiveOrDoneStep ? "done" : "active")
        : "pending";
  nodes.push({
    id: "IN_PROGRESS",
    kind: "static",
    label: "Đang xử lý",
    state: inProgressState,
  });

  for (const step of workSteps) {
    const state: Node["state"] =
      step.status === "DONE" || step.status === "SKIPPED" ? "done" :
        step.status === "ACTIVE" ? "active" : "pending";
    nodes.push({ id: step.id, kind: "step", label: step.title, state, step });
  }

  nodes.push({
    id: "RESOLVED",
    kind: "static",
    label: "Hoàn thành",
    state: isTerminal ? "done" : "pending",
  });

  return (
    <div className={cn("px-1 py-2", className)}>
      {isOnHold && (
        <div className="mb-2.5 flex items-center gap-1.5 px-3 py-1.5 bg-amber-50 border border-amber-200 rounded-lg">
          <span className="text-amber-500 text-[13px]">⏸</span>
          <p className="text-[11px] font-semibold text-amber-700">Yêu cầu đang tạm dừng — IT sẽ tiếp tục sớm</p>
        </div>
      )}

      <div className="flex items-start gap-0">
        {nodes.map((node, idx) => {
          const isDone = node.state === "done";
          const isActive = node.state === "active";
          const isHoldDot = isActive && isOnHold && node.id !== "PENDING_APPROVAL";
          const isOpen = activeTooltip === node.id;
          const hasInfo = interactive && (
            (node.kind === "step" && !!node.step) ||
            (node.id === "IN_PROGRESS" && !!assignee)
          );
          const isLast = idx === nodes.length - 1;

          return (
            <div key={node.id} className="flex-1 min-w-0 flex flex-col items-center relative">
              {/* Connector line — left half */}
              {idx > 0 && (
                <div className={cn(
                  "absolute top-[11px] left-0 w-1/2 h-[2px]",
                  isDone || isActive ? "bg-[#10CFC9]" : "bg-slate-200 dark:bg-slate-700"
                )} />
              )}
              {/* Connector line — right half */}
              {!isLast && (
                <div className={cn(
                  "absolute top-[11px] right-0 w-1/2 h-[2px]",
                  isDone ? "bg-[#10CFC9]" : "bg-slate-200 dark:bg-slate-700"
                )} />
              )}

              {/* Dot */}
              <button
                type="button"
                onClick={() => hasInfo ? setActiveTooltip(isOpen ? null : node.id) : undefined}
                className={cn(
                  "relative z-10 w-[22px] h-[22px] rounded-full flex items-center justify-center flex-shrink-0 transition-all focus:outline-none",
                  isDone ? "bg-[#10CFC9]" :
                    isActive ? isHoldDot
                      ? "bg-amber-400 ring-4 ring-amber-400/20"
                      : "bg-[#10CFC9] ring-4 ring-[#10CFC9]/20"
                      : "bg-white dark:bg-slate-800 border-2 border-slate-200 dark:border-slate-600",
                  hasInfo && "cursor-pointer"
                )}
                aria-label={hasInfo ? `Xem chi tiết: ${node.label}` : undefined}
              >
                {isDone ? (
                  <svg className="w-3 h-3 text-white" fill="none" viewBox="0 0 10 8">
                    <path d="M1 4l3 3 5-6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                ) : isHoldDot ? (
                  <svg className="w-2 h-2 text-white" fill="currentColor" viewBox="0 0 8 8">
                    <rect x="1" y="1" width="2" height="6" rx="0.5" />
                    <rect x="5" y="1" width="2" height="6" rx="0.5" />
                  </svg>
                ) : isActive ? (
                  <span className="w-2 h-2 rounded-full bg-white block" />
                ) : null}
              </button>

              {/* Tooltip for IN_PROGRESS node with assignee */}
              {hasInfo && isOpen && node.id === "IN_PROGRESS" && assignee && (
                <div
                  className="absolute bottom-8 left-1/2 -translate-x-1/2 z-30 w-48 rounded-lg bg-surface border border-border shadow-xl p-3 text-left"
                  onClick={e => e.stopPropagation()}
                >
                  <p className="text-[12px] font-semibold text-main mb-1">Người xử lý</p>
                  {Array.isArray(assignee) ? (
                    <ul className="space-y-0.5">
                      {assignee.map((a, i) => (
                        <li key={i} className="text-[11px] text-muted leading-tight truncate">• {a.name}</li>
                      ))}
                    </ul>
                  ) : (
                    <>
                      <p className="text-[11px] text-muted leading-tight">{assignee.name}</p>
                      {assignee.email && (
                        <p className="text-[11px] text-muted leading-tight">{assignee.email}</p>
                      )}
                    </>
                  )}
                </div>
              )}

              {/* Tooltip for step nodes */}
              {hasInfo && isOpen && node.step && (
                <div
                  className="absolute bottom-8 left-1/2 -translate-x-1/2 z-30 w-56 rounded-lg bg-surface border border-border shadow-xl p-3 text-left"
                  onClick={e => e.stopPropagation()}
                >
                  <p className="text-[12px] font-semibold text-main mb-1 leading-snug">{node.step.title}</p>
                  {((node.step.assignees && node.step.assignees.length > 0) || node.step.assignee) && (
                    <div className="text-[11px] text-muted leading-tight">
                      <p className="font-medium text-main text-[10px] uppercase tracking-wider mb-0.5">Người thực hiện:</p>
                      {node.step.assignees && node.step.assignees.length > 0 ? (
                        <ul className="space-y-0.5">
                          {node.step.assignees.map((a) => (
                            <li key={a.id} className="truncate">• {a.name}</li>
                          ))}
                        </ul>
                      ) : (
                        <p className="truncate">{node.step.assignee?.name}</p>
                      )}
                    </div>
                  )}
                  {node.step.department && (
                    <p className="text-[11px] text-muted leading-tight mt-1">{node.step.department.displayName}</p>
                  )}
                  {node.step.note && (
                    <p className="text-[11px] text-muted mt-1.5 leading-tight border-t border-border pt-1.5">{node.step.note}</p>
                  )}
                  <div className="mt-1.5">
                    <span className={cn(
                      "inline-block px-1.5 py-0.5 rounded text-[10px] font-medium",
                      node.step.status === "DONE" ? "bg-emerald-100 text-emerald-700" :
                        node.step.status === "ACTIVE" ? "bg-teal-100 text-teal-700" :
                          node.step.status === "SKIPPED" ? "bg-gray-100 text-gray-500" :
                            "bg-amber-50 text-amber-600"
                    )}>
                      {node.step.status === "DONE" ? "Đã xong" :
                        node.step.status === "ACTIVE" ? "Đang làm" :
                          node.step.status === "SKIPPED" ? "Bỏ qua" : "Chờ"}
                    </span>
                  </div>
                </div>
              )}

              {/* Label */}
              <div className="mt-2 w-full px-1 text-center">
                <p className={cn(
                  "text-[11px] leading-tight font-medium w-full overflow-hidden",
                  "whitespace-nowrap overflow-ellipsis",
                  isDone ? "text-[#10CFC9]" :
                    isActive ? isHoldDot ? "text-amber-600" : "text-main font-semibold" :
                      "text-muted"
                )}
                  style={{ textOverflow: "ellipsis", overflow: "hidden", whiteSpace: "nowrap" }}
                  title={node.label}
                >
                  {node.label}
                </p>
                {/* Assignee: always for step nodes; for IN_PROGRESS only when active */}
                {node.kind === "step" && node.step && (
                  (() => {
                    const assignees = node.step.assignees && node.step.assignees.length > 0
                      ? node.step.assignees
                      : node.step.assignee ? [node.step.assignee] : [];
                    if (assignees.length === 0) return null;
                    const fullText = assignees.map(a => a.name).join(", ");
                    return (
                      <p className="text-[10px] text-muted leading-[1.2] mt-0.5 line-clamp-2 break-words" title={fullText}>
                        {fullText}
                      </p>
                    );
                  })()
                )}
                {(isActive || isDone) && node.id === "IN_PROGRESS" && assignee && (
                  <p className="text-[10px] text-muted leading-[1.2] mt-0.5 line-clamp-2 break-words" title={Array.isArray(assignee) ? assignee.map(a => a.name).join(", ") : assignee.name}>
                    {Array.isArray(assignee) ? assignee.map(a => a.name).join(", ") : assignee.name}
                  </p>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {activeTooltip && (
        <div className="fixed inset-0 z-20" onClick={() => setActiveTooltip(null)} />
      )}
    </div>
  );
}
