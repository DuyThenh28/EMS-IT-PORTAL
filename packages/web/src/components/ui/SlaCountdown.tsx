"use client";
import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";

interface SlaCountdownProps {
  deadline:  string | null;
  breached:  boolean;
  className?: string;
  showLabel?: boolean;
  status?: string;
}

function formatDuration(ms: number): string {
  if (ms <= 0) return "0m";
  const h = Math.floor(ms / (1000 * 60 * 60));
  const m = Math.floor((ms % (1000 * 60 * 60)) / (1000 * 60));
  if (h > 23) return `${Math.floor(h / 24)}d ${h % 24}h`;
  if (h > 0)  return `${h}h ${m}m`;
  return `${m}m`;
}

export function SlaCountdown({ deadline, breached, className, showLabel = false, status }: SlaCountdownProps) {
  const [remaining, setRemaining] = useState<number | null>(null);

  useEffect(() => {
    if (!deadline) return;

    const update = () => {
      const diff = new Date(deadline).getTime() - Date.now();
      setRemaining(diff);
    };

    update();
    const interval = setInterval(update, 30_000); // update every 30s
    return () => clearInterval(interval);
  }, [deadline]);

  if (status === "ON_HOLD") {
    return (
      <span className={cn("inline-flex items-center gap-1 text-xs font-semibold text-amber-600", className)}>
        <span className="w-1.5 h-1.5 rounded-full bg-amber-500 flex-shrink-0" />
        {showLabel && "SLA "}
        Tạm dừng
      </span>
    );
  }

  if (status === "RESOLVED" || status === "CLOSED" || status === "REJECTED") {
    return (
      <span
        className={cn(
          "inline-flex items-center gap-1 text-xs font-semibold",
          breached ? "text-red-500" : "text-emerald-600",
          className
        )}
      >
        <span className={cn("w-1.5 h-1.5 rounded-full flex-shrink-0", breached ? "bg-red-500 animate-pulse" : "bg-emerald-500")} />
        {showLabel && "SLA "}
        {breached ? "Vi phạm" : "Đạt"}
      </span>
    );
  }

  if (!deadline && !breached) return null;

  if (breached || (remaining !== null && remaining <= 0)) {
    return (
      <span className={cn("inline-flex items-center gap-1 text-xs font-semibold text-red-600", className)}>
        <span className="w-1.5 h-1.5 rounded-full bg-red-500 animate-pulse flex-shrink-0" />
        {showLabel && "SLA "}
        Vi phạm
      </span>
    );
  }

  if (remaining === null) return null;

  // Near SLA: <25% time remaining (approximate: < 2h)
  const isNear = remaining < 2 * 60 * 60 * 1000;

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 text-xs font-medium tabular-nums",
        isNear ? "text-amber-600" : "text-emerald-600",
        className
      )}
    >
      <span className={cn("w-1.5 h-1.5 rounded-full flex-shrink-0", isNear ? "bg-amber-500" : "bg-emerald-500")} />
      {showLabel && "SLA "}
      {formatDuration(remaining)}
    </span>
  );
}

// Left border color for Cases table rows
export function slaRowBorderClass(breached: boolean, deadline: string | null, status?: string): string {
  if (status === "ON_HOLD") return "border-l-amber-400";
  if (status === "RESOLVED" || status === "CLOSED" || status === "REJECTED") {
    return breached ? "border-l-red-500" : "border-l-emerald-400";
  }
  if (breached) return "border-l-red-500";
  if (!deadline) return "border-l-slate-200";
  const remaining = new Date(deadline).getTime() - Date.now();
  if (remaining <= 0)  return "border-l-red-500";
  if (remaining < 2 * 60 * 60 * 1000) return "border-l-amber-400";
  return "border-l-emerald-400";
}
