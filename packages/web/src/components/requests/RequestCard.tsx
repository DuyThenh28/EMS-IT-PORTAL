"use client";
import { cn, timeAgo, getInitials } from "@/lib/utils";
import { StatusBadge, DeptBadge } from "@/components/ui/Badge";
import { SlaCountdown, slaRowBorderClass } from "@/components/ui/SlaCountdown";
import { IT_PRIORITY_LABELS, type Request } from "@/types";

const PRIORITY_BORDER: Record<string, string> = {
  CRITICAL: "border-l-red-500",
  HIGH: "border-l-orange-400",
  MEDIUM: "border-l-amber-400",
  LOW: "border-l-slate-200",
};

const PRIORITY_DOT: Record<string, string> = {
  CRITICAL: "bg-red-500",
  HIGH: "bg-orange-400",
  MEDIUM: "bg-amber-400",
  LOW: "bg-border",
};

interface RequestCardProps {
  request: Request;
  selected?: boolean;
  onClick?: () => void;
  showRequester?: boolean;
}

export function RequestCard({ request, selected, onClick, showRequester = false }: RequestCardProps) {
  const slaBorder = slaRowBorderClass(request.slaBreached, request.slaDeadline, request.status);
  // SLA border takes priority over priority border when SLA is near/breached
  const leftBorder = slaBorder !== "border-l-slate-200" && slaBorder !== "border-l-transparent"
    ? slaBorder
    : (PRIORITY_BORDER[request.priority] ?? "border-l-slate-200");

  const requester = request.publicRequesterName || request.publicRequesterEmail
    ? { name: request.publicRequesterName || request.publicRequesterEmail || "Public requester" }
    : request.requester;
  const person = showRequester ? requester : request.assignee;
  const personLabel = showRequester ? "YC:" : "→";

  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "w-full text-left border-l-[3px] border-b border-border transition-all duration-150",
        "px-4 py-3.5 group focus:outline-none",
        leftBorder,
        selected
          ? "bg-navy/[0.03] shadow-[inset_0_0_0_1px_rgba(16,207,201,0.2)]"
          : "bg-surface hover:bg-app/80"
      )}
    >
      {/* Row 1: ID + dept + status */}
      <div className="flex items-center justify-between gap-2 mb-2">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <span className="text-[10px] font-mono text-muted flex-shrink-0">
            #{request.id.slice(-6).toUpperCase()}
          </span>
          {request.department && (
            <DeptBadge slug={request.department.slug} displayName={request.department.displayName} />
          )}
          {/* Priority dot */}
          <span className="flex items-center gap-1 flex-shrink-0">
            <span className={cn("w-1.5 h-1.5 rounded-full", PRIORITY_DOT[request.priority] ?? "bg-border")} />
            <span className="text-[10px] text-muted">{IT_PRIORITY_LABELS[request.priority]}</span>
          </span>
        </div>
        <StatusBadge status={request.status} />
      </div>

      {/* Row 2: Title */}
      <p className={cn(
        "text-[13.5px] font-semibold leading-snug line-clamp-2 mb-2.5",
        selected ? "text-navy" : "text-main group-hover:text-navy transition-colors"
      )}>
        {request.title}
      </p>

      {/* Row 3: Person + SLA + time */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          {person ? (
            <>
              <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-navy/10 text-navy text-[9px] font-bold flex-shrink-0">
                {getInitials(person.name)}
              </span>
              <span className="text-[11px] text-muted truncate">
                {!showRequester && <span className="text-turquoise-dark mr-0.5">{personLabel}</span>}
                {person.name}
              </span>
            </>
          ) : (
            <span className="text-[11px] text-muted italic">Chưa phân công</span>
          )}
        </div>

        <div className="flex items-center gap-2 flex-shrink-0">
          <SlaCountdown deadline={request.slaDeadline} breached={request.slaBreached} status={request.status} />
          <span className="text-[11px] text-muted tabular-nums">{timeAgo(request.createdAt)}</span>
        </div>
      </div>
    </button>
  );
}
