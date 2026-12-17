"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import useSWR from "swr";
import { TopBar } from "@/components/layout/TopBar";
import { Skeleton, MetricCardSkeleton, TableRowSkeleton } from "@/components/ui/Skeleton";
import { Modal } from "@/components/ui/Modal";
import { cn, timeAgo } from "@/lib/utils";
import type { RequestStep, Status } from "@/types";
import { RequestMilestone } from "@/components/requests/RequestMilestone";
import {
  InboxIcon, Clock, TrendingUp, AlertTriangle, Activity, Users,
  UserX, TimerOff, Pause, ClipboardCheck, PlayCircle, PauseCircle,
  Trophy, Award, Flame, type LucideIcon,
} from "lucide-react";

interface AgentKpi {
  id: string;
  name: string;
  department: string;
  totalResolved: number;
  inProgress: number;
  avgResolutionH: number;
  slaBreachedCount: number;
  completionRate: number;
}

interface DashboardStats {
  open: number;
  inProgress: number;
  onHold: number;
  resolved: number;
  totalActive: number;
  avgResolutionH: number;
  slaCompliancePct: number | null;
  slaBreachedCount: number;
  urgentItems: {
    unassigned: number;
    breachingSoon: number;
    stalled: number;
    pendingApproval: number;
  };
  trend: { day: string; created: number; resolved: number }[];
  deptBreakdown: {
    id: string; slug: string; displayName: string; activeCount: number; resolvedCount: number;
  }[];
  deptKpi: DeptKpi[];
  agentKpi: AgentKpi[];
  recentActivity: {
    id: string; action: string; requestId: string; requestTitle: string;
    actorName: string; fromValue: string | null; toValue: string | null; createdAt: string;
  }[];
}

type DrilldownBucket =
  | "active"
  | "inProgress"
  | "onHold"
  | "resolved"
  | "slaBreached"
  | "unassigned"
  | "breachingSoon"
  | "stalled"
  | "pendingApproval";

interface DrilldownItem {
  id: string;
  title: string;
  status: string;
  priority: string;
  category: string;
  createdAt: string;
  updatedAt: string;
  slaDeadline: string | null;
  slaBreached: boolean;
  requesterName: string;
  assigneeName: string | null;
  departmentName: string | null;
  relationshipCounts: { assets: number; changes: number; problems: number };
  relatedAssets: { id: string; assetTag: string; name: string; status: string }[];
}

interface DrilldownResponse {
  data: DrilldownItem[];
  meta: { bucket: DrilldownBucket; total: number; limit: number };
}


const DRILLDOWN_LABELS: Record<DrilldownBucket, string> = {
  active: "Đang mở",
  inProgress: "Đang xử lý",
  onHold: "Đang tạm dừng",
  resolved: "Đã xử lý",
  slaBreached: "Vi phạm SLA",
  unassigned: "Chưa gán",
  breachingSoon: "Sắp vi phạm SLA",
  stalled: "Tắc quá 48 giờ",
  pendingApproval: "Chờ phê duyệt",
};

const fetcher = (url: string) =>
  fetch(url).then((r) => {
    if (!r.ok) throw new Error(`${r.status}`);
    return r.json();
  });

function MetricCard({
  label, value, sub, icon: Icon, accent, href, onClick,
}: {
  label: string; value: string | number; sub?: string;
  icon: LucideIcon; accent: string; href?: string; onClick?: () => void;
}) {
  const inner = (
    <div className={cn(
      "bg-surface rounded-card border border-border shadow-card p-5 flex items-start gap-4 dark:border-slate-700/80 dark:bg-slate-900/85 dark:shadow-[0_18px_45px_rgba(2,8,23,0.32)]",
      href && "cursor-pointer hover:shadow-md transition-shadow dark:hover:border-cyan-400/30 dark:hover:bg-slate-900"
    )}>
      <div className={cn("w-10 h-10 rounded-lg flex items-center select-none pointer-events-none justify-center flex-shrink-0", accent)}>
        <Icon size={20} className="text-white" />
      </div>
      <div className="min-w-0">
        <p className="text-[11px] select-none pointer-events-none font-semibold text-main uppercase tracking-widest leading-none mb-1 dark:text-muted">{label}</p>
        <p className="text-2xl font-bold select-none pointer-events-none text-main leading-none dark:text-slate-50">{value}</p>
        {sub && <p className="text-xs select-none pointer-events-none text-muted mt-1 dark:text-muted">{sub}</p>}
      </div>
    </div>
  );
  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        aria-label={`Mở chi tiết ${label}`}
        className="block w-full text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-navy focus-visible:ring-offset-2 rounded-card dark:focus-visible:ring-turquoise dark:focus-visible:ring-offset-slate-950"
      >
        {inner}
      </button>
    );
  }
  return href ? <Link href={href} aria-label={`Xem chi tiết ${label}`}>{inner}</Link> : inner;
}

function UrgentBadge({
  count, label, icon: Icon, color, href, onClick,
}: {
  count: number; label: string; icon: LucideIcon; color: string; href?: string; onClick?: () => void;
}) {
  if (count === 0) return null;
  const className = cn(
    "flex items-center gap-2.5 px-4 py-3 rounded-card border text-sm font-medium transition-all hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-navy focus-visible:ring-offset-2 dark:focus-visible:ring-turquoise dark:focus-visible:ring-offset-slate-950",
    color
  );
  const inner = (
    <>
      <Icon size={15} className="flex-shrink-0" />
      <span className="text-xl font-bold tabular-nums leading-none">{count}</span>
      <span className="text-[13px] leading-tight">{label}</span>
    </>
  );
  if (onClick) {
    return (
      <button type="button" onClick={onClick} aria-label={`Xem ${count} ${label}`} className={className}>
        {inner}
      </button>
    );
  }
  return (
    <Link href={href ?? "/it"} aria-label={`Xem ${count} ${label}`} className={className}>
      {inner}
    </Link>
  );
}

function TrendChart({ trend }: { trend: DashboardStats["trend"] }) {
  const maxVal = Math.max(1, ...trend.flatMap((t) => [t.created, t.resolved]));
  const tableId = "dashboard-trend-table";
  const fmtDay = (day: string) => {
    const [, m, d] = day.split("-");
    return m && d ? `${d.padStart(2, "0")}/${m.padStart(2, "0")}` : day || "Không rõ ngày";
  };
  const fmtFullDay = (day: string) => {
    const [y, m, d] = day.split("-");
    return y && m && d ? `ngày ${parseInt(d)} tháng ${parseInt(m)} năm ${y}` : day || "Không rõ ngày";
  };
  const getDayOfWeek = (day: string) => {
    const date = new Date(day);
    if (isNaN(date.getTime())) return "";
    const days = ["Chủ Nhật", "Thứ Hai", "Thứ Ba", "Thứ Tư", "Thứ Năm", "Thứ Sáu", "Thứ Bảy"];
    return days[date.getDay()];
  };
  const totalCreated = trend.reduce((s, t) => s + t.created, 0);
  const totalResolved = trend.reduce((s, t) => s + t.resolved, 0);
  const trendLabel = `Xu hướng ${trend.length} ngày`;

  return (
    <figure className="bg-surface rounded-card border border-border shadow-card p-5 dark:border-slate-700/80 dark:bg-slate-900/85 dark:shadow-[0_18px_45px_rgba(2,8,23,0.32)]" aria-describedby={tableId}>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <h2 className="text-sm font-semibold text-main dark:text-slate-100">{trendLabel}</h2>
        <div className="flex flex-wrap select-none pointer-events-none items-center gap-x-4 gap-y-2">
          <span className="flex items-center gap-1.5 text-[11px] text-muted dark:text-muted">
            <span className="font-bold text-main dark:text-slate-200">T</span>
            <span className="inline-flex h-4 min-w-8 items-center justify-center rounded-sm border border-[#0B8F8B] bg-turquoise px-1 text-[9px] font-bold text-main">{"////"}</span>
            Tạo mới, sọc chéo ({totalCreated})
          </span>
          <span className="flex items-center gap-1.5 text-[11px] text-muted dark:text-muted">
            <span className="font-bold text-main dark:text-slate-200">Đ</span>
            <span className="inline-flex h-4 min-w-8 items-center justify-center rounded-sm border border-[#061226] bg-navy px-1 text-[9px] font-bold text-white">{"||||"}</span>
            Đã đóng, sọc dọc ({totalResolved})
          </span>
        </div>
      </div>
      <ul
        aria-label={`${trendLabel}: ${totalCreated} yêu cầu tạo mới, ${totalResolved} yêu cầu đã đóng`}
        className="flex items-end gap-2 pt-2 pb-2"
      >
        {trend.map((t) => {
          const createdPct = Math.max(t.created ? 8 : 0, Math.round((t.created / maxVal) * 100));
          const resolvedPct = Math.max(t.resolved ? 8 : 0, Math.round((t.resolved / maxVal) * 100));
          return (
            <li
              key={t.day}
              className="flex-1 flex flex-col items-center group"
            >
              <span className="sr-only">{fmtFullDay(t.day)}: {t.created} yêu cầu tạo mới, {t.resolved} yêu cầu đã đóng</span>
              <div aria-hidden="true" className="relative w-full h-32 flex items-end gap-1 pt-10 border-b border-border dark:border-slate-700/80">
                <span className="absolute left-1/4 top-1 -translate-x-1/2 text-[9px] font-bold leading-none text-muted dark:text-muted">T</span>
                <div
                  className="relative flex-1 rounded-t border border-[#0B8F8B] transition-all duration-500 group-hover:brightness-110"
                  style={{
                    height: `${createdPct}%`,
                    backgroundColor: "#10CFC9",
                    backgroundImage: "repeating-linear-gradient(45deg, transparent 0 4px, rgba(255,255,255,0.45) 4px 7px)",
                  }}
                  title={`Tạo mới (${t.created})`}
                >
                  {t.created > 0 && (
                    <span className="absolute -top-5 left-1/2 -translate-x-1/2 text-[11px] font-bold text-[#0B8F8B] dark:text-[#10CFC9] z-10 select-none">
                      {t.created}
                    </span>
                  )}
                </div>
                <span className="absolute left-3/4 top-1 -translate-x-1/2 text-[9px] font-bold leading-none text-muted dark:text-muted">Đ</span>
                <div
                  className="relative flex-1 rounded-t border border-[#061226] transition-all duration-500 group-hover:brightness-110"
                  style={{
                    height: `${resolvedPct}%`,
                    backgroundColor: "#0B1F3B",
                    backgroundImage: "repeating-linear-gradient(90deg, transparent 0 3px, rgba(255,255,255,0.28) 3px 5px)",
                  }}
                  title={`Đã đóng (${t.resolved})`}
                >
                  {t.resolved > 0 && (
                    <span className="absolute -top-5 left-1/2 -translate-x-1/2 text-[11px] font-bold text-slate-800 dark:text-slate-200 z-10 select-none">
                      {t.resolved}
                    </span>
                  )}
                </div>
              </div>
              <div className="flex flex-col items-center pt-1.5">
                <span className="text-xs text-main tabular-nums dark:text-muted">{fmtDay(t.day)}</span>
                <span className="text-[10px] text-muted dark:text-muted/80">{getDayOfWeek(t.day)}</span>
              </div>
            </li>
          );
        })}
      </ul>
      <table id={tableId} className="mt-3 w-full text-left text-[11px] text-muted dark:text-muted">
        <caption className="pb-1 text-left font-semibold text-main dark:text-slate-200">{`Chi tiết xu hướng yêu cầu trong ${trend.length} ngày`}</caption>
        <thead>
          <tr><th scope="col">Ngày</th><th scope="col">Tạo mới</th><th scope="col">Đã đóng</th></tr>
        </thead>
        <tbody>
          {trend.map((t) => (
            <tr key={`${t.day}-sr`}>
              <td>{fmtFullDay(t.day)}</td>
              <td>{t.created}</td>
              <td>{t.resolved}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}

function ActivityItem({ item }: { item: DashboardStats["recentActivity"][0] }) {
  const ACTION_LABELS: Record<string, string> = {
    CREATED: "đã tạo",
    STATUS_CHANGED: "đổi trạng thái",
    ASSIGNED: "đã nhận",
    SLA_BREACHED: "vi phạm SLA",
  };
  const ACTION_COLORS: Record<string, string> = {
    CREATED: "bg-cyan-100 text-cyan-700 dark:bg-cyan-400/15 dark:text-cyan-200",
    STATUS_CHANGED: "bg-app text-muted dark:bg-slate-700 dark:text-slate-200",
    ASSIGNED: "bg-emerald-100 text-emerald-700 dark:bg-emerald-400/15 dark:text-emerald-200",
    SLA_BREACHED: "bg-red-100 text-red-700 dark:bg-red-400/15 dark:text-red-200",
  };

  return (
    <Link
      href={`/it?request=${item.requestId}`}
      aria-label={`Xem yêu cầu ${item.requestTitle} trong hàng đợi IT`}
      className="flex items-start gap-3 py-2.5 border-b border-border last:border-0 hover:bg-app -mx-2 px-2 rounded transition-colors dark:border-slate-700/70 dark:hover:bg-slate-800/70"
    >
      <span className={cn("mt-0.5 text-[10px] font-semibold px-1.5 py-0.5 rounded flex-shrink-0", ACTION_COLORS[item.action] ?? "bg-app text-muted dark:bg-slate-700 dark:text-muted")}>
        {ACTION_LABELS[item.action] ?? item.action}
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm text-main line-clamp-1 dark:text-slate-200">
          <span className="font-medium">{item.actorName}</span>
          {" · "}
          <span className="text-muted dark:text-muted">{item.requestTitle}</span>
        </p>
        {item.action === "STATUS_CHANGED" && item.fromValue && item.toValue && (
          <p className="text-[11px] text-muted mt-0.5 dark:text-muted">
            {item.fromValue} → {item.toValue}
          </p>
        )}
      </div>
      <span className="text-[11px] text-muted flex-shrink-0 tabular-nums dark:text-muted">{timeAgo(item.createdAt)}</span>
    </Link>
  );
}

interface DeptKpi {
  department: string;
  agentCount: number;
  totalResolved: number;
  inProgress: number;
  avgResolutionH: number;
  slaBreachedCount: number;
  completionRate: number;
}

function sanitizeAgent(a: unknown): AgentKpi | null {
  if (!a || typeof a !== "object") return null;
  const o = a as Record<string, unknown>;
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.max(0, v) : 0);
  return {
    id: typeof o.id === "string" && o.id ? o.id : `${o.name ?? ""}|${o.department ?? ""}`,
    name: typeof o.name === "string" ? o.name : "—",
    department: typeof o.department === "string" ? o.department : "—",
    totalResolved: num(o.totalResolved),
    inProgress: num(o.inProgress),
    avgResolutionH: num(o.avgResolutionH),
    slaBreachedCount: num(o.slaBreachedCount),
    completionRate: num(o.completionRate),
  };
}


function DeptKpiRow({ dept, rank }: { dept: DeptKpi; rank: number }) {
  const slaOk = dept.slaBreachedCount === 0;
  const completion = Math.max(0, Math.min(100, dept.completionRate));
  const avgColor =
    dept.avgResolutionH === 0 ? "text-muted dark:text-muted" :
      dept.avgResolutionH <= 8 ? "text-emerald-600 font-semibold" :
        dept.avgResolutionH <= 24 ? "text-amber-600 font-semibold" :
          "text-red-500 font-semibold";

  return (
    <tr className="border-b border-border last:border-0 hover:bg-app transition-colors dark:border-slate-700/70 dark:hover:bg-slate-800/70">
      <td className="py-3 pl-4 pr-2 text-center">
        <span className={cn(
          "inline-flex items-center justify-center w-5 h-5 rounded text-[11px] font-bold",
          rank === 1 ? "bg-amber-100 text-amber-600 dark:bg-amber-400/15 dark:text-amber-200" :
            rank === 2 ? "bg-app text-muted dark:bg-slate-700 dark:text-muted" :
              rank === 3 ? "bg-orange-100 text-orange-500 dark:bg-orange-400/15 dark:text-orange-200" :
                "text-muted dark:text-muted"
        )}>
          {rank}
        </span>
      </td>
      <td className="py-3 pr-4">
        <p className="text-sm font-medium text-main leading-none dark:text-slate-100">{dept.department}</p>
        <p className="text-[11px] text-muted mt-0.5 dark:text-muted">{dept.agentCount} nhân viên</p>
      </td>
      <td className="py-3 pr-4 text-center">
        <span className="text-sm font-semibold text-main tabular-nums dark:text-slate-200">{dept.totalResolved}</span>
      </td>
      <td className="py-3 pr-4 text-center">
        <span className={cn("text-sm tabular-nums", dept.inProgress > 0 ? "text-turquoise font-semibold" : "text-muted dark:text-muted")}>
          {dept.inProgress}
        </span>
      </td>
      <td className="py-3 pr-4 text-center">
        <span className={cn("text-sm tabular-nums", avgColor)}>
          {dept.avgResolutionH > 0 ? `${dept.avgResolutionH}h` : "—"}
        </span>
      </td>
      <td className="py-3 pr-4">
        <div className="flex items-center gap-2">
          <div
            className="flex-1 bg-app rounded-full h-1.5 overflow-hidden min-w-[60px] dark:bg-slate-800"
            aria-hidden="true"
          >
            <div
              className={cn("h-1.5 rounded-full transition-all duration-500",
                completion >= 80 ? "bg-emerald-500" :
                  completion >= 50 ? "bg-amber-400" : "bg-red-400"
              )}
              style={{ width: `${completion}%` }}
            />
          </div>
          <span className="text-[11px] text-muted tabular-nums w-8 text-right dark:text-muted">{completion}%</span>
        </div>
      </td>
      <td className="py-3 pr-4 text-center">
        <span className={cn("text-sm font-semibold tabular-nums", slaOk ? "text-muted dark:text-muted" : "text-red-500 dark:text-red-300")}>
          {dept.slaBreachedCount}
        </span>
      </td>
    </tr>
  );
}

function statusLabel(status: string) {
  const labels: Record<string, string> = {
    OPEN: "Mở",
    IN_PROGRESS: "Đang xử lý",
    ON_HOLD: "Tạm dừng",
    PENDING_APPROVAL: "Chờ duyệt",
    RESOLVED: "Đã xử lý",
    CLOSED: "Đã đóng",
    CANCELLED: "Đã hủy",
  };
  return labels[status] ?? status;
}

function priorityLabel(priority: string) {
  const labels: Record<string, string> = {
    CRITICAL: "Tập đoàn",
    HIGH: "Công ty",
    MEDIUM: "Phòng ban",
    LOW: "Cá nhân",
  };
  return labels[priority] ?? priority;
}

// function statusMarker(status: string) {
//   return status === "PENDING_APPROVAL" ? "D" : status === "ON_HOLD" ? "T" : status === "RESOLVED" || status === "CLOSED" ? "X" : "M";
// }

// function priorityMarker(priority: string) {
//   return priority === "CRITICAL" || priority === "HIGH" ? "!" : priority === "MEDIUM" ? "~" : "-";
// }

function formatDateTime(value: string) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "Không rõ thời gian";
  return new Intl.DateTimeFormat("vi-VN", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: "Asia/Ho_Chi_Minh",
  }).format(date);
}


function DrilldownModal({
  bucket, data, isLoading, error, onClose,
}: {
  bucket: DrilldownBucket;
  data?: DrilldownResponse;
  isLoading: boolean;
  error: unknown;
  onClose: () => void;
}) {
  const title = DRILLDOWN_LABELS[bucket];
  const [stepsRequestId, setStepsRequestId] = useState<string | null>(null);
  const { data: stepsResp, isLoading: stepsLoading } = useSWR<{ data: RequestStep[] }>(
    stepsRequestId ? `/api/requests/${encodeURIComponent(stepsRequestId)}/steps` : null,
    fetcher,
  );
  const stepsData = stepsResp?.data;
  useEffect(() => {
    setStepsRequestId(null);
  }, [bucket]);
  return (
    <Modal open onClose={onClose} title={title}>
      <div aria-live="polite">
        {isLoading ? (
          <div role="status" aria-busy="true" className="space-y-3">
            <span className="sr-only">Đang tải drilldown...</span>
            {[0, 1, 2].map((i) => <Skeleton key={i} className="h-20 w-full rounded-lg" />)}
          </div>
        ) : error ? (
          <p className="text-sm text-red-600 dark:text-red-300">Không thể tải danh sách drilldown.</p>
        ) : !data || data.data.length === 0 ? (
          <p className="text-sm text-muted dark:text-muted">Không có request nào trong nhóm này.</p>
        ) : (
          <div className="space-y-3">
            <p className="text-sm text-muted dark:text-muted">
              Hiển thị {data.data.length} / {data.meta.total} request trong phạm vi quyền hiện tại.
            </p>
            <div className="space-y-2">
              {data.data.map((item) => (
                <div
                  key={item.id}
                  className="rounded-lg border border-border p-3 hover:bg-app dark:border-slate-700/80 dark:bg-slate-900/45 dark:hover:bg-slate-800/70"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <Link
                        href={`/it?request=${encodeURIComponent(item.id)}`}
                        className="text-sm font-semibold text-main line-clamp-1 hover:text-navy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-navy focus-visible:ring-offset-2 dark:text-slate-100 dark:hover:text-turquoise dark:focus-visible:ring-turquoise dark:focus-visible:ring-offset-slate-950"
                      >
                        {item.title}
                      </Link>
                      <p className="mt-1 text-xs text-muted dark:text-muted">
                        {item.departmentName ?? "Không rõ phòng ban"} · {item.assigneeName ? `Gán cho ${item.assigneeName}` : "Chưa gán"} · {timeAgo(item.updatedAt)}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <span className="rounded-md bg-app px-2 py-1 text-xs font-semibold text-main dark:bg-slate-700 dark:text-slate-200">
                        {/* {statusMarker(item.status)} */}
                        {statusLabel(item.status)}
                      </span>
                      <span className={cn(
                        "rounded-md px-2 py-1 text-xs font-semibold",
                        item.priority === "CRITICAL" || item.priority === "HIGH" ? "bg-red-50 text-red-700 dark:bg-red-400/10 dark:text-red-200" : "bg-blue-50 text-blue-700 dark:bg-sky-400/10 dark:text-sky-200"
                      )}>
                        {/* {priorityMarker(item.priority)}  */}
                        {priorityLabel(item.priority)}
                      </span>
                    </div>
                  </div>
                  {item.slaDeadline && (
                    <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted dark:text-muted">
                      <time dateTime={item.slaDeadline}>
                        SLA: {formatDateTime(item.slaDeadline)}
                      </time>
                    </div>
                  )}
                  {item.relatedAssets.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {item.relatedAssets.map((asset) => (
                        <span key={asset.id} className="rounded-md bg-emerald-50 px-2 py-1 text-xs font-medium text-emerald-700 dark:bg-emerald-400/10 dark:text-emerald-200">
                          {asset.assetTag} · {asset.name}
                        </span>
                      ))}
                    </div>
                  )}
                  <div className="mt-3 flex justify-end">
                    <button
                      type="button"
                      onClick={() => setStepsRequestId((current) => current === item.id ? null : item.id)}
                      className="rounded-lg border border-border px-3 py-1.5 text-xs font-semibold text-main hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-navy focus-visible:ring-offset-2 dark:border-slate-700/80 dark:text-slate-200 dark:hover:bg-slate-800 dark:focus-visible:ring-turquoise dark:focus-visible:ring-offset-slate-950"
                      aria-expanded={stepsRequestId === item.id}
                      aria-controls={stepsRequestId === item.id ? `dashboard-request-steps-${item.id}` : undefined}
                    >
                      {stepsRequestId === item.id ? "Ẩn bước" : "Bước xử lý"}
                    </button>
                  </div>
                  {stepsRequestId === item.id && (
                    <div className="mt-2 rounded-lg border border-border bg-app px-2 dark:border-slate-700/80 dark:bg-slate-900/70">
                      {stepsLoading ? (
                        <div className="py-3"><Skeleton className="h-10 w-full rounded" /></div>
                      ) : (
                        <RequestMilestone
                          status={item.status as Status}
                          steps={stepsData ?? []}
                          assignee={item.assigneeName ? { name: item.assigneeName } : null}
                        />
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}

export default function DashboardPage() {
  const { data, isLoading, error, mutate } = useSWR<DashboardStats>("/api/stats", fetcher, { refreshInterval: 60_000 });
  const [drilldownBucket, setDrilldownBucket] = useState<DrilldownBucket | null>(null);
  const { data: drilldownData, isLoading: drilldownLoading, error: drilldownError } = useSWR<DrilldownResponse>(
    drilldownBucket ? `/api/stats/drilldown?bucket=${drilldownBucket}&limit=8` : null,
    fetcher,
  );

  const isValidData =
    data &&
    Array.isArray(data.deptBreakdown) &&
    Array.isArray(data.recentActivity) &&
    Array.isArray(data.agentKpi) &&
    Array.isArray(data.trend);

  const slaCompliance = isValidData && data.slaCompliancePct !== null
    ? Math.max(0, Math.min(100, Number.isFinite(+data.slaCompliancePct!) ? +data.slaCompliancePct! : 0))
    : null;

  const avgResH = isValidData && Number.isFinite(+data!.avgResolutionH) && +data!.avgResolutionH > 0
    ? +data!.avgResolutionH
    : 0;

  const maxDeptCount = Math.max(1, ...(data?.deptBreakdown?.map((d) => {
    const a = Number.isFinite(+d.activeCount) ? Math.max(0, +d.activeCount) : 0;
    const r = Number.isFinite(+d.resolvedCount) ? Math.max(0, +d.resolvedCount) : 0;
    return a + r;
  }) ?? [1]));

  const deptKpiRows = (Array.isArray(data?.deptKpi) && data!.deptKpi.length > 0
    ? data!.deptKpi
    : (data?.deptBreakdown || []).map((d) => {
      const active = Number.isFinite(+d.activeCount) ? Math.max(0, +d.activeCount) : 0;
      const resolved = Number.isFinite(+d.resolvedCount) ? Math.max(0, +d.resolvedCount) : 0;
      const total = active + resolved;
      return {
        department: d.displayName,
        agentCount: 1,
        totalResolved: resolved,
        inProgress: active,
        avgResolutionH: 0,
        completionRate: total > 0 ? Math.round((resolved / total) * 100) : 100,
        slaBreachedCount: 0,
      };
    })).filter((dept) => (dept.totalResolved + dept.inProgress) > 0);

  const urgentItems = isValidData && data.urgentItems && typeof data.urgentItems === "object"
    ? {
      unassigned: Number.isFinite(+data.urgentItems.unassigned) ? Math.max(0, +data.urgentItems.unassigned) : 0,
      breachingSoon: Number.isFinite(+data.urgentItems.breachingSoon) ? Math.max(0, +data.urgentItems.breachingSoon) : 0,
      stalled: Number.isFinite(+data.urgentItems.stalled) ? Math.max(0, +data.urgentItems.stalled) : 0,
      pendingApproval: Number.isFinite(+data.urgentItems.pendingApproval) ? Math.max(0, +data.urgentItems.pendingApproval) : 0,
    }
    : { unassigned: 0, breachingSoon: 0, stalled: 0, pendingApproval: 0 };

  const urgentTotal = isValidData
    ? (urgentItems.unassigned + urgentItems.breachingSoon + urgentItems.stalled + urgentItems.pendingApproval)
    : 0;

  return (
    <div className="flex flex-col h-full">
      <TopBar title="Dashboard" />
      <div className="flex-1 overflow-auto p-6 space-y-4">

        <div className="p-6 pb-10 space-y-5 max-w-7xl mx-auto w-full">
          {isLoading ? (
            <div role="status" aria-busy="true" aria-label="Đang tải dữ liệu...">
              <span className="sr-only">Đang tải...</span>
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                {[0, 1, 2, 3].map(i => <MetricCardSkeleton key={i} />)}
              </div>
              <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
                <div className="lg:col-span-3 bg-surface rounded-card border border-border shadow-card p-5 dark:border-slate-700/80 dark:bg-slate-900/85 dark:shadow-[0_18px_45px_rgba(2,8,23,0.32)]">
                  <Skeleton className="h-4 w-48 mb-4 rounded" />
                  <div className="space-y-4">
                    {[0, 1, 2, 3, 4].map(i => (
                      <div key={i} className="flex items-center gap-3">
                        <Skeleton className="h-3 w-24 rounded flex-shrink-0" />
                        <Skeleton className="flex-1 h-2 rounded-full" />
                        <Skeleton className="h-3 w-6 rounded flex-shrink-0" />
                      </div>
                    ))}
                  </div>
                </div>
                <div className="lg:col-span-2 bg-surface rounded-card border border-border shadow-card p-5 dark:border-slate-700/80 dark:bg-slate-900/85 dark:shadow-[0_18px_45px_rgba(2,8,23,0.32)]">
                  <Skeleton className="h-4 w-32 mb-4 rounded" />
                  <div className="space-y-0">
                    {[0, 1, 2, 3, 4].map(i => (
                      <div key={i} className="flex items-start gap-3 py-2.5 border-b border-border last:border-0 dark:border-slate-700/70">
                        <Skeleton className="h-5 w-12 rounded flex-shrink-0 mt-0.5" />
                        <Skeleton className="flex-1 h-4 rounded" />
                        <Skeleton className="h-3 w-10 rounded flex-shrink-0" />
                      </div>
                    ))}
                  </div>
                </div>
              </div>
              <div className="bg-surface rounded-card border border-border shadow-card overflow-hidden dark:border-slate-700/80 dark:bg-slate-900/85 dark:shadow-[0_18px_45px_rgba(2,8,23,0.32)]">
                <div className="px-5 py-4 border-b border-border dark:border-slate-700/70">
                  <Skeleton className="h-4 w-52 rounded" />
                </div>
                <table className="w-full"><tbody>
                  {[0, 1, 2, 3].map(i => <TableRowSkeleton key={i} cols={7} />)}
                </tbody></table>
              </div>
            </div>
          ) : error || !isValidData ? (
            <div className="flex flex-col items-center justify-center h-48 gap-3">
              <p className="text-sm text-muted dark:text-muted">Không thể tải dữ liệu dashboard.</p>
              <button
                onClick={() => mutate()}
                className="text-sm font-medium text-navy underline underline-offset-2 hover:text-navy-dark dark:text-turquoise dark:hover:text-cyan-200"
              >
                Thử lại
              </button>
            </div>
          ) : (
            <>
              {/* ── Metric cards ──────────────────────────────────────── */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <MetricCard
                  label="Cases đang mở"
                  value={data.open + data.inProgress}
                  sub={data.onHold > 0 ? `${data.onHold} đang tạm dừng` : "Không có tạm dừng"}
                  icon={InboxIcon}
                  accent="bg-navy"
                  onClick={() => setDrilldownBucket("active")}
                />
                <MetricCard
                  label="Đã xử lý"
                  value={data.resolved}
                  sub="Tổng hoàn thành"
                  icon={Activity}
                  accent="bg-violet-500"
                  onClick={() => setDrilldownBucket("resolved")}
                />
                <MetricCard
                  label="Tuân thủ SLA"
                  value={slaCompliance !== null ? `${slaCompliance}%` : "—"}
                  sub={
                    slaCompliance === null
                      ? "Chưa đủ dữ liệu"
                      : data.slaBreachedCount
                        ? `${data.slaBreachedCount} vi phạm (30 ngày)`
                        : "Không vi phạm ✓"
                  }
                  icon={slaCompliance === null || slaCompliance >= 90 ? TrendingUp : AlertTriangle}
                  accent={
                    slaCompliance === null ? "bg-slate-400" :
                      slaCompliance >= 90 ? "bg-emerald-500" :
                        slaCompliance >= 70 ? "bg-amber-500" : "bg-red-500"
                  }
                  onClick={data.slaBreachedCount > 0 ? () => setDrilldownBucket("slaBreached") : undefined}
                />
                <MetricCard
                  label="Thời gian xử lý"
                  value={avgResH ? `${avgResH}h` : "—"}
                  sub="Trung bình trong 30 ngày"
                  icon={Clock}
                  accent="bg-turquoise"
                //onClick={avgResH > 0 ? () => setDrilldownBucket("resolved") : undefined}
                />

              </div>

              {/* ── Trạng thái đang xử lý + tạm dừng ─────────────────── */}
              <div className="grid grid-cols-2 gap-4">
                <button
                  type="button"
                  onClick={() => setDrilldownBucket("inProgress")}
                  aria-label={`Xem ${data.inProgress} yêu cầu đang xử lý`}
                  className="flex items-center gap-4 bg-surface rounded-card border border-border shadow-card p-5 text-left hover:shadow-md transition-shadow dark:border-slate-700/80 dark:bg-slate-900/85 dark:hover:border-turquoise/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-navy focus-visible:ring-offset-2 dark:focus-visible:ring-turquoise dark:focus-visible:ring-offset-slate-950"
                >
                  <div className="w-10 h-10 rounded-lg flex items-center justify-center flex-shrink-0 bg-emerald-500">
                    <PlayCircle size={20} className="text-white" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-[11px] font-semibold text-main uppercase tracking-widest leading-none mb-1 dark:text-muted">Đang xử lý</p>
                    <p className="text-2xl font-bold text-main leading-none dark:text-slate-50">{data.inProgress}</p>
                    <p className="text-xs text-muted mt-1">Yêu cầu đã nhận, chưa xong</p>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setDrilldownBucket("onHold")}
                  aria-label={`Xem ${data.onHold} yêu cầu đang tạm dừng`}
                  className="flex items-center gap-4 bg-surface rounded-card border border-border shadow-card p-5 text-left hover:shadow-md transition-shadow dark:border-slate-700/80 dark:bg-slate-900/85 dark:hover:border-amber-400/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-navy focus-visible:ring-offset-2 dark:focus-visible:ring-turquoise dark:focus-visible:ring-offset-slate-950"
                >
                  <div className={cn("w-10 h-10 rounded-lg flex items-center justify-center flex-shrink-0", data.onHold > 0 ? "bg-amber-500" : "bg-slate-400")}>
                    <PauseCircle size={20} className="text-white" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-[11px] font-semibold text-main uppercase tracking-widest leading-none mb-1 dark:text-muted">Tạm dừng</p>
                    <p className={cn("text-2xl font-bold leading-none", data.onHold > 0 ? "text-amber-600 dark:text-amber-300" : "text-main dark:text-slate-50")}>{data.onHold}</p>
                    <p className="text-xs text-muted mt-1">{data.onHold > 0 ? "Đang tạm dừng — cần chú ý" : "Không có yêu cầu tạm dừng"}</p>
                  </div>
                </button>
              </div>

              {/* ── Cần xử lý ngay ────────────────────────────────────── */}
              {urgentTotal > 0 && (
                <div>
                  <p className="text-[11px] font-semibold text-main uppercase tracking-widest mb-2 dark:text-slate-300">
                    Cần xử lý ngay
                  </p>
                  <div className="flex flex-wrap gap-3">
                    <UrgentBadge
                      count={urgentItems.unassigned}
                      label="Chưa gán"
                      icon={UserX}
                      color="bg-amber-50 border-amber-200 text-amber-700 hover:bg-amber-100 dark:border-amber-400/30 dark:bg-amber-400/10 dark:text-amber-200 dark:hover:bg-amber-400/15"
                      onClick={() => setDrilldownBucket("unassigned")}
                    />
                    <UrgentBadge
                      count={urgentItems.breachingSoon}
                      label="Sắp vi phạm SLA"
                      icon={TimerOff}
                      color="bg-red-50 border-red-200 text-red-700 hover:bg-red-100 dark:border-red-400/30 dark:bg-red-400/10 dark:text-red-200 dark:hover:bg-red-400/15"
                      onClick={() => setDrilldownBucket("breachingSoon")}
                    />
                    <UrgentBadge
                      count={urgentItems.stalled}
                      label="Tắc > 48h"
                      icon={Pause}
                      color="bg-app border-border text-muted hover:bg-app dark:border-slate-600 dark:bg-slate-800/70 dark:text-muted dark:hover:bg-slate-800"
                      onClick={() => setDrilldownBucket("stalled")}
                    />
                    <UrgentBadge
                      count={urgentItems.pendingApproval}
                      label="Chờ phê duyệt"
                      icon={ClipboardCheck}
                      color="bg-violet-50 border-violet-200 text-violet-700 hover:bg-violet-100 dark:border-violet-400/30 dark:bg-violet-400/10 dark:text-violet-200 dark:hover:bg-violet-400/15"
                      onClick={() => setDrilldownBucket("pendingApproval")}
                    />
                  </div>
                </div>
              )}

              {/* ── Dept breakdown + Activity feed ────────────────────── */}
              <section aria-labelledby="dashboard-ops-heading">
                <h2 id="dashboard-ops-heading" className="sr-only">Theo dõi vận hành</h2>
                <div className="grid grid-cols-1 lg:grid-cols-5 gap-5">
                  {data.deptBreakdown.length > 0 && (
                    <div className="lg:col-span-3 bg-surface rounded-card border border-border shadow-card p-5 dark:border-slate-700/80 dark:bg-slate-900/85 dark:shadow-[0_18px_45px_rgba(2,8,23,0.32)]">
                      <div className="flex items-center justify-between mb-5 pb-3 border-b border-slate-100 dark:border-slate-800 gap-3">
                        <div className="flex items-center gap-2">
                          <span className="p-1.5 rounded-lg bg-amber-500/10 text-amber-500 dark:bg-amber-400/20">
                            <Trophy size={18} />
                          </span>
                          <div>
                            <h3 className="text-sm font-bold text-main dark:text-slate-100">Yêu cầu theo phòng ban</h3>
                          </div>
                        </div>
                        <div className="flex items-center gap-3 flex-shrink-0">
                          <span className="flex items-center gap-1.5 text-[11px] text-muted dark:text-muted">
                            <span className="w-2.5 h-2.5 rounded-full inline-block flex-shrink-0" style={{ background: "#16315E" }} />
                            Đang mở
                          </span>
                          <span className="flex items-center gap-1.5 text-[11px] text-muted dark:text-muted">
                            <span className="w-2.5 h-2.5 rounded-full inline-block flex-shrink-0" style={{ background: "#10CFC9" }} />
                            Đã xong
                          </span>
                        </div>
                      </div>

                      <div className="space-y-2.5">
                        {data.deptBreakdown
                          .map((dept) => {
                            const active = Number.isFinite(+dept.activeCount) ? Math.max(0, +dept.activeCount) : 0;
                            const resolved = Number.isFinite(+dept.resolvedCount) ? Math.max(0, +dept.resolvedCount) : 0;
                            return { ...dept, active, resolved, total: active + resolved };
                          })
                          .sort((a, b) => b.total - a.total || b.resolved - a.resolved)
                          .map((dept, index) => {
                            const activePct = dept.total > 0 ? (dept.active / maxDeptCount) * 100 : 0;
                            const resolvedPct = dept.total > 0 ? (dept.resolved / maxDeptCount) * 100 : 0;

                            const rankBadge =
                              index === 0 ? (
                                <span className="w-7 h-7 rounded-lg bg-amber-400/20 text-amber-600 font-black border border-amber-300 flex items-center justify-center text-xs shadow-xs flex-shrink-0" title="Top 1">
                                  🥇
                                </span>
                              ) : index === 1 ? (
                                <span className="w-7 h-7 rounded-lg bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold border border-slate-300 dark:border-slate-600 flex items-center justify-center text-xs flex-shrink-0" title="Top 2">
                                  🥈
                                </span>
                              ) : index === 2 ? (
                                <span className="w-7 h-7 rounded-lg bg-amber-800/15 text-amber-800 dark:text-amber-400 font-bold border border-amber-700/30 flex items-center justify-center text-xs flex-shrink-0" title="Top 3">
                                  🥉
                                </span>
                              ) : (
                                <span className="w-7 h-7 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-500 font-semibold flex items-center justify-center text-xs flex-shrink-0">
                                  #{index + 1}
                                </span>
                              );

                            return (
                              <Link
                                key={dept.id}
                                href={`/it?dept=${encodeURIComponent(dept.slug)}`}
                                aria-label={`${dept.displayName}: ${dept.active} đang mở, ${dept.resolved} đã xong`}
                                className="group flex items-center gap-3 p-2.5 rounded-xl border border-slate-100 dark:border-slate-800/70 hover:border-turquoise/40 dark:hover:border-turquoise/30 hover:bg-teal-50/40 dark:hover:bg-slate-800/50 transition-all duration-200"
                              >
                                {/* Rank */}
                                {rankBadge}

                                {/* Dept info & Bar */}
                                <div className="flex-1 min-w-0">
                                  <div className="flex items-center justify-between gap-2 mb-1.5">
                                    <span className="min-w-0 truncate text-xs font-semibold text-main group-hover:text-navy dark:text-slate-200 dark:group-hover:text-turquoise transition-colors">
                                      {dept.displayName}
                                    </span>
                                    <span className="text-[11px] font-bold text-slate-600 dark:text-slate-400 tabular-nums">
                                      {dept.total} <span className="text-[10px] font-normal text-muted">yêu cầu</span>
                                    </span>
                                  </div>

                                  <div className="w-full bg-slate-100 dark:bg-slate-800 rounded-full h-2 overflow-hidden flex">
                                    {activePct > 0 && (
                                      <div
                                        className="h-full transition-all duration-500 rounded-l-full"
                                        style={{ width: `${Math.max(2, activePct)}%`, background: "#16315E" }}
                                        title={`${dept.active} đang mở`}
                                      />
                                    )}
                                    {resolvedPct > 0 && (
                                      <div
                                        className="h-full transition-all duration-500 rounded-r-full"
                                        style={{ width: `${Math.max(2, resolvedPct)}%`, background: "#10CFC9" }}
                                        title={`${dept.resolved} đã xong`}
                                      />
                                    )}
                                  </div>
                                </div>

                                {/* Count Breakdown */}
                                <div className="flex items-center gap-2 tabular-nums text-[12px] font-semibold flex-shrink-0 sm:justify-end">
                                  <span className="text-navy dark:text-slate-200" title="Đang mở">{dept.active}</span>
                                  <span className="text-slate-300 dark:text-slate-600 font-normal">/</span>
                                  <span className="text-teal-600 dark:text-turquoise font-semibold" title="Đã xong">{dept.resolved}</span>
                                </div>
                              </Link>
                            );
                          })}
                      </div>
                    </div>
                  )}

                  <div className={cn("bg-surface rounded-card border border-border shadow-card p-5 dark:border-slate-700/80 dark:bg-slate-900/85 dark:shadow-[0_18px_45px_rgba(2,8,23,0.32)]", data.deptBreakdown.length > 0 ? "lg:col-span-2" : "lg:col-span-5")}>
                    <h3 className="text-sm font-semibold text-main mb-3 dark:text-slate-100">Hoạt động gần đây</h3>
                    {data.recentActivity.length === 0 ? (
                      <p className="text-sm text-muted py-4 text-center dark:text-muted">Chưa có hoạt động</p>
                    ) : (
                      <ul>
                        {data.recentActivity.map((item, i) => (
                          <li key={`${item.id}-${item.createdAt}-${i}`}>
                            <ActivityItem item={item} />
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              </section>

              {/* ── Trend chart ───────────────────────────────────────── */}
              <TrendChart trend={data.trend} />

              {/* ── Dept KPI table ────────────────────────────────────── */}
              {deptKpiRows.length > 0 && (
                <div className="bg-surface rounded-card border border-border shadow-card overflow-hidden dark:border-slate-700/80 dark:bg-slate-900/85 dark:shadow-[0_18px_45px_rgba(2,8,23,0.32)]">
                  <div className="flex items-center gap-2 px-5 py-4 border-b border-border dark:border-slate-700/70">
                    <Users size={15} className="text-muted dark:text-muted" />
                    <h2 className="text-sm font-semibold text-main dark:text-slate-100">KPI theo phòng ban — 30 ngày gần nhất</h2>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left">
                      <thead>
                        <tr className="bg-app border-b border-border dark:border-slate-700/70 dark:bg-slate-800/70">
                          <th scope="col" className="py-2.5 pl-4 pr-2 text-[11px] font-semibold text-muted uppercase tracking-wider w-8 dark:text-muted">#</th>
                          <th scope="col" className="py-2.5 pr-4 text-[11px] font-semibold text-muted uppercase tracking-wider dark:text-muted">Phòng ban</th>
                          <th scope="col" className="py-2.5 pr-4 text-[11px] font-semibold text-muted uppercase tracking-wider text-center dark:text-muted">Đã xử lý</th>
                          <th scope="col" className="py-2.5 pr-4 text-[11px] font-semibold text-muted uppercase tracking-wider text-center dark:text-muted">Đang làm</th>
                          <th scope="col" className="py-2.5 pr-4 text-[11px] font-semibold text-muted uppercase tracking-wider text-center dark:text-muted">Thời gian TB</th>
                          <th scope="col" className="py-2.5 pr-4 text-[11px] font-semibold text-muted uppercase tracking-wider min-w-[120px] dark:text-muted">Tỉ lệ hoàn thành</th>
                          <th scope="col" className="py-2.5 pr-4 text-[11px] font-semibold text-muted uppercase tracking-wider text-center dark:text-muted">SLA vi phạm</th>
                        </tr>
                      </thead>
                      <tbody>
                        {deptKpiRows.map((dept, i) => (
                          <DeptKpiRow key={dept.department} dept={dept} rank={i + 1} />
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
        {
          drilldownBucket && (
            <DrilldownModal
              bucket={drilldownBucket}
              data={drilldownData}
              isLoading={drilldownLoading}
              error={drilldownError}
              onClose={() => setDrilldownBucket(null)}
            />
          )
        }
      </div>
    </div >
  );
}
