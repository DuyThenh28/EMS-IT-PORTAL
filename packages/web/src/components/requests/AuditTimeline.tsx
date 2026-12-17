"use client";
import useSWR from "swr";
import { cn, formatDate } from "@/lib/utils";
import { Spinner } from "@/components/ui/Spinner";

interface AuditEntry {
  id:               string;
  action:           string;
  fromValue:        string | null;
  toValue:          string | null;
  assignedFromName: string | null;
  assignedToName:   string | null;
  createdAt:        string;
  actor:            { name: string } | null;
}

async function fetchAudit(url: string): Promise<AuditEntry[]> {
  const res = await fetch(url);
  if (res.status === 204) return [];

  const contentType = res.headers.get("content-type") ?? "";
  const body = contentType.includes("application/json")
    ? await res.json().catch(() => null)
    : null;

  if (!res.ok) {
    throw new Error(typeof body?.error === "string" ? body.error : "Không tải được lịch sử thay đổi");
  }

  return Array.isArray(body) ? body : [];
}

const ACTION_LABEL: Record<string, string> = {
  CREATED:          "Tạo yêu cầu",
  STATUS_CHANGED:   "Đổi trạng thái",
  ASSIGNED:         "Phân công",
  COMMENT_ADDED:    "Bình luận",
  APPROVAL_DECIDED: "Phê duyệt",
  APPROVAL_REQUESTED: "Yêu cầu phê duyệt",
  APPROVAL_FALLBACK_TO_OPEN: "Bỏ qua phê duyệt",
  FIELD_UPDATED:    "Cập nhật thông tin",
  SLA_BREACHED:     "Vi phạm SLA",
  SLA_ESCALATED:    "Escalate SLA",
};

const ACTION_COLOR: Record<string, { dot: string; label: string }> = {
  CREATED:          { dot: "bg-navy",         label: "text-navy" },
  STATUS_CHANGED:   { dot: "bg-slate-400",    label: "text-muted" },
  ASSIGNED:         { dot: "bg-turquoise",    label: "text-cyan-700" },
  COMMENT_ADDED:    { dot: "bg-violet-400",   label: "text-violet-700" },
  APPROVAL_DECIDED: { dot: "bg-emerald-500",  label: "text-emerald-700" },
  APPROVAL_REQUESTED: { dot: "bg-amber-400",  label: "text-amber-700" },
  APPROVAL_FALLBACK_TO_OPEN: { dot: "bg-slate-400", label: "text-muted" },
  FIELD_UPDATED:    { dot: "bg-border",    label: "text-muted" },
  SLA_BREACHED:     { dot: "bg-red-500",      label: "text-red-600" },
  SLA_ESCALATED:    { dot: "bg-orange-500",   label: "text-orange-600" },
};

const STATUS_VN: Record<string, string> = {
  PENDING_APPROVAL: "Chờ duyệt",
  OPEN:             "Chờ xử lý",
  IN_PROGRESS:      "Đang xử lý",
  ON_HOLD:          "Tạm dừng",
  RESOLVED:         "Hoàn thành",
  CLOSED:           "Đã đóng",
  REJECTED:         "Từ chối",
};

function entryDetail(entry: AuditEntry): string | null {
  if (entry.action === "STATUS_CHANGED" && entry.fromValue && entry.toValue) {
    return `${STATUS_VN[entry.fromValue] ?? entry.fromValue} → ${STATUS_VN[entry.toValue] ?? entry.toValue}`;
  }
  if (entry.action === "ASSIGNED") {
    if (entry.assignedToName && entry.assignedFromName) {
      if (entry.assignedFromName === entry.assignedToName) {
        return `Phân công cho ${entry.assignedToName}`;
      }
      return `${entry.assignedFromName} → ${entry.assignedToName}`;
    }
    if (entry.assignedToName) return `Phân công cho ${entry.assignedToName}`;
    return "Đã phân công người phụ trách";
  }
  if (entry.action === "APPROVAL_DECIDED" && entry.toValue) {
    return (entry.toValue === "APPROVED" || entry.toValue === "OPEN") ? "Đã duyệt" : "Từ chối";
  }
  if (entry.action === "FIELD_UPDATED" && entry.fromValue && entry.toValue) {
    return `${entry.fromValue} → ${entry.toValue}`;
  }
  if (entry.action === "APPROVAL_FALLBACK_TO_OPEN") {
    return "Không có người duyệt hợp lệ, yêu cầu được mở để xử lý";
  }
  return null;
}

export function AuditTimeline({ requestId }: { requestId: string }) {
  const { data: entries = [], error, isLoading } = useSWR<AuditEntry[]>(
    `/api/requests/${requestId}/audit`,
    fetchAudit
  );

  const filtered = entries.filter((e) => e.action !== "COMMENT_ADDED");

  if (isLoading) {
    return (
      <div className="px-6 py-6 flex justify-center">
        <Spinner />
      </div>
    );
  }

  if (filtered.length === 0) {
    return (
      <div className="px-6 py-6 text-sm text-muted text-center">
        {error ? "Không tải được lịch sử thay đổi" : "Chưa có hoạt động nào"}
      </div>
    );
  }

  return (
    <div className="px-6 py-3">
      <p className="text-[10px] font-semibold text-muted uppercase tracking-widest mb-2.5">
        Lịch sử thay đổi
      </p>
      <div className="relative">
        <div className="absolute left-[5px] top-1 bottom-1 w-px bg-border" />
        <div className="space-y-2">
          {filtered.map((entry) => {
            const colors = ACTION_COLOR[entry.action] ?? { dot: "bg-border", label: "text-muted" };
            const detail = entryDetail(entry);
            return (
              <div key={entry.id} className="flex gap-2.5 relative">
                <span className={cn("w-2.5 h-2.5 rounded-full flex-shrink-0 mt-[3px] z-10", colors.dot)} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline flex-wrap gap-x-1">
                    <span className={cn("text-[11px] font-semibold leading-snug", colors.label)}>
                      {ACTION_LABEL[entry.action] ?? entry.action}
                    </span>
                    {entry.actor
                      ? <span className="text-[11px] text-muted">bởi <span className="text-main">{entry.actor.name}</span></span>
                      : <span className="text-[11px] text-muted">hệ thống</span>
                    }
                  </div>
                  {detail && <p className="text-[10px] text-muted leading-snug">{detail}</p>}
                  <p className="text-[10px] text-muted/70 leading-snug">{formatDate(entry.createdAt)}</p>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
