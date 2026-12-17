"use client";
import { useState, useEffect } from "react";
import type { Request, User } from "@/types";
import { cn, formatDurationVi } from "@/lib/utils";


// ─── Types ────────────────────────────────────────────────────────────────────

export type Tab = "all" | "mine" | "unassigned" | "sla";
export type GroupBy = "status" | "priority" | "deadline" | "assignee";

// ─── Pure utility functions ───────────────────────────────────────────────────

export function reqCode(req: Request): string {
  const prefix = (req.department?.slug ?? "REQ").slice(0, 3).toUpperCase();
  const idPart = String(req.id ?? "").slice(-4).toUpperCase() || "----";
  return `${prefix}-${idPart}`;
}

export function calcRemaining(deadline: string | null | undefined, req?: Request | null): number | null {
  if (!deadline) return null;
  if (req && ["RESOLVED", "CLOSED", "REJECTED", "CANCELLED"].includes(req.status)) {
    const endPoint = req.completedAt ? new Date(req.completedAt).getTime() : new Date(req.updatedAt).getTime();
    const ms = new Date(deadline).getTime() - endPoint;
    return Number.isFinite(ms) ? ms : null;
  }
  const ms = new Date(deadline).getTime() - Date.now();
  return Number.isFinite(ms) ? ms : null;
}

export function isSlaBreached(req: Request): boolean {
  if (req.slaBreached) return true;
  const isCompleted = ["RESOLVED", "CLOSED", "REJECTED", "CANCELLED"].includes(req.status);
  if (isCompleted) {
    if (req.completedAt && req.slaDeadline) {
      return new Date(req.completedAt).getTime() > new Date(req.slaDeadline).getTime();
    }
    return false;
  }
  if (req.status === "ON_HOLD" || !req.slaDeadline) {
    return false;
  }
  const rem = calcRemaining(req.slaDeadline, req);
  return rem !== null && rem <= 0;
}

export function calcCompleteTime(complete: string | null | undefined): string | null {
  if (!complete) return null;
  const ms = Date.now() - new Date(complete).getTime();
  return formatDurationVi(ms);
}

export function formatSlaShort(ms: number): string {
  const prefix = ms < 0 ? "Vượt " : "Còn ";
  return prefix + formatDurationVi(ms);
}

// export function formatRemaining(ms: number): string {
//   const { days, hours, minutes } = getDurationParts(ms, "ceil");
//   return days > 0 ? `${days}d` : hours >= 1 ? `${hours}h` : `${minutes}m`;
// }

export const STATUS_DISPLAY: Record<string, { label: string; cls: string }> = {
  OPEN: { label: "Mới", cls: "text-muted font-medium" },
  IN_PROGRESS: { label: "Đang xử lý", cls: "text-[#10CFC9] font-semibold" },
  ON_HOLD: { label: "Tạm dừng", cls: "text-amber-600 font-medium" },
  RESOLVED: { label: "Đã xử lý", cls: "text-emerald-600 font-medium" },
  CLOSED: { label: "Đã đóng", cls: "text-muted" },
  PENDING_APPROVAL: { label: "Chờ duyệt", cls: "text-orange-600 font-semibold" },
  REJECTED: { label: "Từ chối", cls: "text-red-500 font-medium" },
  CANCELLED: { label: "Đã hủy", cls: "text-red-500 font-medium" },
};

export function rowBorder(req: Request): string {
  if (req.status === "ON_HOLD") return "border-l-amber-400";
  if (isSlaBreached(req)) return "border-l-red-500";
  if (["RESOLVED", "CLOSED", "REJECTED", "CANCELLED"].includes(req.status)) return "border-l-emerald-500";
  const rem = calcRemaining(req.slaDeadline, req);
  if (rem !== null && rem < 2 * 3_600_000) return "border-l-amber-400";
  return "border-l-border";
}

// ─── SLA cell component ───────────────────────────────────────────────────────

export function SlaCell({ req }: { req: Request }) {
  const [remaining, setRemaining] = useState<number | null>(() => calcRemaining(req.slaDeadline, req));
  const [remainingR, setRemainingR] = useState<number | null>(() => calcRemaining(req.slaRespondDeadline, req));

  useEffect(() => {
    if (!req.slaDeadline) { setRemaining(null); return; }
    const update = () => setRemaining(calcRemaining(req.slaDeadline, req));
    update();
    const t = setInterval(update, 30_000);
    return () => clearInterval(t);
  }, [req.slaDeadline, req]);

  useEffect(() => {
    if (!req.slaRespondDeadline) { setRemainingR(null); return; }
    const update = () => setRemainingR(calcRemaining(req.slaRespondDeadline, req));
    update();
    const t = setInterval(update, 30_000);
    return () => clearInterval(t);
  }, [req.slaRespondDeadline, req]);

  if (req.status === "ON_HOLD") {
    return (
      <span className="text-xs font-semibold text-amber-600 bg-amber-50 dark:bg-amber-950/40 dark:text-amber-400 px-1.5 py-0.5 rounded flex-shrink-0">
        Dừng SLA
      </span>
    );
  }

  const isDone = ["RESOLVED", "CLOSED", "REJECTED", "CANCELLED"].includes(req.status);

  if (isDone) {
    const wasBreached = isSlaBreached(req);
    return (
      <span className={wasBreached ? "text-sm text-red-500 font-semibold" : "text-sm text-emerald-600 font-medium"}>
        {wasBreached ? "Vi phạm" : "Đạt"}
      </span>
    );
  }

  const respondBadge = (() => {
    if (!req.slaRespondDeadline) return null;
    if (req.slaRespondBreached || (remainingR !== null && remainingR <= 0)) {
      return <span className="block text-[10px] font-semibold text-red-400 tabular-nums leading-none">PH vi phạm</span>;
    }
    if (remainingR !== null && remainingR < 2 * 3_600_000) {
      return <span className="block text-[10px] font-medium text-amber-500 tabular-nums leading-none">PH {formatSlaShort(remainingR)}</span>;
    }
    return null;
  })();

  if (!req.slaDeadline) {
    return respondBadge
      ? <div className="flex flex-col items-end gap-0.5">{respondBadge}</div>
      : <span className="text-sm text-muted">—</span>;
  }

  const resolveLabel = (() => {
    if (remaining === null) return <span className="text-sm text-muted">—</span>;
    if (req.slaBreached || (remaining !== null && remaining <= 0)) {
      return (
        <span className={cn("text-sm font-semibold text-red-500 tabular-nums")}>
          {formatSlaShort(remaining)}
        </span>
      );
    }
    const isNear = remaining < 2 * 3_600_000;
    return (
      <span className={cn("text-sm font-medium tabular-nums", isNear ? "text-amber-600" : "text-muted")}>
        {formatSlaShort(remaining)}
      </span>
    );
  })();

  if (!respondBadge) return resolveLabel;

  return (
    <div className="flex flex-col items-end gap-0.5">
      {resolveLabel}
      {respondBadge}
    </div>
  );
}

/**
 * Calculates the unique assignees for a request based on its steps and main assignee.
 */
export function getUniqueAssignees(req: Request): Pick<User, "id" | "name" | "email">[] {
  const seen = new Set<string>();
  const list: Pick<User, "id" | "name" | "email">[] = [];

  if (req.steps && req.steps.length > 0) {
    for (const step of req.steps) {
      if (step.assignees && step.assignees.length > 0) {
        for (const a of step.assignees) {
          if (a?.id && !seen.has(a.id)) {
            seen.add(a.id);
            list.push(a);
          }
        }
      } else if (step.assignee?.id) {
        if (!seen.has(step.assignee.id)) {
          seen.add(step.assignee.id);
          list.push(step.assignee);
        }
      }
    }
  }

  if (req.assignee?.id && !seen.has(req.assignee.id)) {
    seen.add(req.assignee.id);
    list.push(req.assignee);
  }

  return list;
}

/**
 * Calculates assignee and step statistics for a request.
 * Returns the total count of steps and the count of unique assignees who perform those steps.
 */
export function calcRequestStepsAndAssignees(req: Request) {
  const steps = req.steps ?? [];
  const stepCount = steps.length;

  const seenAssignees = new Set<string>();
  for (const step of steps) {
    if (step.assigneeId) {
      seenAssignees.add(step.assigneeId);
    }
  }
  if (req.assigneeId) {
    seenAssignees.add(req.assigneeId);
  }

  return {
    stepCount,
    assigneeCount: seenAssignees.size,
  };
}

/**
 * Gets the current assignee who is doing the task.
 * Returns the assignee of the active step if one exists, otherwise falls back to the main request assignee.
 */
export function getCurrentAssignee(req: Request): Pick<User, "id" | "name" | "email"> | null {
  const activeStep = req.steps?.find(s => s.status === "ACTIVE");
  if (activeStep?.assignee) {
    return activeStep.assignee;
  }
  return req.assignee ?? null;
}

/**
 * Check if request is assigned to user directly or via any step.
 */
export function isAssignedToUser(req: Request, userId?: string | null): boolean {
  if (!userId) return false;
  if (req.assigneeId === userId || req.assignee?.id === userId) return true;
  return req.steps?.some(s => s.assigneeId === userId || s.assignee?.id === userId) ?? false;
}

/**
 * Check if request is unassigned (no main assignee and no step assignees).
 */
export function isRequestUnassigned(req: Request): boolean {
  if (["RESOLVED", "CLOSED", "REJECTED", "CANCELLED"].includes(req.status)) return false;
  const hasStepAssignee = req.steps?.some(s => !!s.assigneeId || !!s.assignee?.id);
  return !req.assigneeId && !hasStepAssignee;
}

