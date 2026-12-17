"use client";
import { useMemo, useState } from "react";
import useSWR, { mutate } from "swr";
import { TopBar } from "@/components/layout/TopBar";
import { PriorityBadge, DeptBadge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Spinner } from "@/components/ui/Spinner";
import { EmptyState } from "@/components/ui/EmptyState";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { timeAgo } from "@/lib/utils";
import { CheckCircle, CheckCircle2, XCircle, Clock, History, Package, MapPin, Truck } from "lucide-react";

type ApprovalStatus = "PENDING" | "APPROVED" | "REJECTED" | "CANCELLED" | "DELIVERED" | "COMPLETED";

interface ApprovalItem {
  id:        string;
  requestId: string;
  type?:     "REQUEST" | "STATIONERY";
  itemType?: "REQUEST" | "STATIONERY";
  status:    ApprovalStatus;
  createdAt: string;
  updatedAt?: string;
  stationery?: {
    id: string;
    requestCode: string;
    area: string;
    address: string | null;
    floor: string | null;
    purpose: string;
    requestType?: string | null;
    currentStep?: number;
    totalSteps?: number;
    totalAmount: number;
    itemsCount: number;
    items?: Array<{ id?: string; itemName: string; quantity: number; unit: string }>;
  };
  request: {
    id:          string;
    title:       string;
    description: string;
    priority:    string;
    category:    string;
    department:  { id: string; slug?: string; displayName: string } | null;
    requester:   { name: string; email: string };
  };
}

async function fetchApprovals(url: string): Promise<ApprovalItem[]> {
  const res = await fetch(url, { credentials: "include" });
  const body = res.headers.get("content-type")?.includes("application/json")
    ? await res.json().catch(() => null)
    : null;
  const text = body ? "" : await res.text().catch(() => "");
  if (!res.ok) {
    const fallback = text.trim().slice(0, 160) || "Không tải được danh sách phê duyệt";
    throw new Error(typeof body?.error === "string" ? body.error : fallback);
  }
  if (Array.isArray(body)) return body;
  if (Array.isArray(body?.data)) return body.data;
  return [];
}
const APPROVALS_KEY = "/api/approvals/pending";
const APPROVALS_HISTORY_KEY = "/api/approvals/history";
const STATIONERY_HISTORY_KEY = "/api/stationery/approvals/history";

const HISTORY_STATUS_META: Record<
  Exclude<ApprovalStatus, "PENDING">,
  { label: string; className: string; icon: "approved" | "delivered" | "completed" | "rejected" }
> = {
  APPROVED:  { label: "Đã duyệt",   className: "bg-emerald-50 text-emerald-700", icon: "approved" },
  DELIVERED: { label: "Đã giao",    className: "bg-teal-50 text-teal-700",       icon: "delivered" },
  COMPLETED: { label: "Hoàn tất",   className: "bg-sky-50 text-sky-700",         icon: "completed" },
  REJECTED:  { label: "Đã từ chối", className: "bg-red-50 text-red-700",         icon: "rejected" },
  CANCELLED: { label: "Đã hủy",     className: "bg-slate-100 text-slate-600",    icon: "rejected" },
};

function renderHistoryStatusIcon(kind: "approved" | "delivered" | "completed" | "rejected") {
  switch (kind) {
    case "delivered":
      return <Truck size={11} />;
    case "completed":
      return <CheckCircle2 size={11} />;
    case "approved":
      return <CheckCircle size={11} />;
    default:
      return <XCircle size={11} />;
  }
}

function isStationeryApproval(item: ApprovalItem): boolean {
  return item.itemType === "STATIONERY" || item.type === "STATIONERY" || Boolean(item.stationery);
}

function decisionKey() {
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 18)}`;
}

export default function ApprovalsPage() {
  const { data, error, isLoading } = useSWR<ApprovalItem[]>(APPROVALS_KEY, fetchApprovals, { refreshInterval: 30_000 });
  const { data: historyData, isLoading: historyLoading } = useSWR<ApprovalItem[]>(APPROVALS_HISTORY_KEY, fetchApprovals, { refreshInterval: 60_000 });
  const { data: stationeryHistoryData, isLoading: stationeryHistoryLoading } = useSWR<ApprovalItem[]>(
    STATIONERY_HISTORY_KEY,
    fetchApprovals,
    { refreshInterval: 60_000 }
  );
  const { toast } = useToast();

  const [tab, setTab] = useState<"pending" | "history">("pending");
  const [deciding, setDeciding]     = useState<{ approval: ApprovalItem; type: "approve" | "reject"; key: string } | null>(null);
  const [comment, setComment]       = useState("");
  const [submittingId, setSubmittingId] = useState<string | null>(null);

  const pending = useMemo(() => (data ?? []).filter((a) => a.status === "PENDING"), [data]);

  const history = useMemo(() => {
    const byId = new Map<string, ApprovalItem>();
    for (const item of historyData ?? []) {
      if (stationeryHistoryData && isStationeryApproval(item)) continue;
      byId.set(item.id, item);
    }
    for (const item of stationeryHistoryData ?? []) {
      byId.set(item.id, item);
    }
    return Array.from(byId.values()).sort(
      (a, b) => new Date(b.updatedAt || b.createdAt).getTime() - new Date(a.updatedAt || a.createdAt).getTime()
    );
  }, [historyData, stationeryHistoryData]);

  const isHistoryLoading = (historyLoading || stationeryHistoryLoading) && history.length === 0;

  async function handleDecide() {
    if (!deciding || submittingId) return;
    setSubmittingId(deciding.approval.id);
    try {
      const endpoint = deciding.type === "approve"
        ? `/api/approvals/${deciding.approval.id}/approve`
        : `/api/approvals/${deciding.approval.id}/reject`;

      const res = await fetch(endpoint, {
        method:  "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": `${deciding.type}_${deciding.approval.id}_${deciding.key}`,
        },
        body:    JSON.stringify({ comment: comment || undefined }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        const fallback = res.status === 409 ? "Yêu cầu đã được xử lý trước đó." : "Lỗi xử lý";
        throw new Error(err.error ?? fallback);
      }
      toast(deciding.type === "approve" ? "Đã phê duyệt yêu cầu" : "Đã từ chối yêu cầu", "success");
      await Promise.all([
        mutate(APPROVALS_KEY),
        mutate(APPROVALS_HISTORY_KEY),
        mutate(STATIONERY_HISTORY_KEY),
      ]);
      setDeciding(null);
      setComment("");
    } catch (e: unknown) {
      toast(e instanceof Error ? e.message : "Lỗi", "error");
    } finally {
      setSubmittingId(null);
    }
  }

  return (
    <div className="flex flex-col h-full overflow-auto">
      <TopBar title="Phê duyệt yêu cầu">
        {pending.length > 0 && (
          <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-violet-100 text-violet-700">
            {pending.length} chờ duyệt
          </span>
        )}
      </TopBar>

      {/* Tabs */}
      <div className="border-b border-border bg-surface px-6">
        <div className="flex gap-1">
          <button
            onClick={() => setTab("pending")}
            className={`flex items-center gap-1.5 px-4 py-3 text-sm font-medium border-b-2 transition-colors ${tab === "pending" ? "border-turquoise text-turquoise" : "border-transparent text-muted hover:text-main"}`}
          >
            <Clock size={14} />
            Chờ duyệt
            {pending.length > 0 && <span className="ml-1 px-1.5 py-0.5 rounded-full text-xs bg-violet-100 text-violet-700">{pending.length}</span>}
          </button>
          <button
            onClick={() => setTab("history")}
            className={`flex items-center gap-1.5 px-4 py-3 text-sm font-medium border-b-2 transition-colors ${tab === "history" ? "border-turquoise text-turquoise" : "border-transparent text-muted hover:text-main"}`}
          >
            <History size={14} />
            Đã xử lý
          </button>
        </div>
      </div>

      <div className="flex-1 p-6 max-w-4xl mx-auto w-full space-y-3">
        {tab === "pending" ? (
          isLoading ? (
            <div className="flex items-center justify-center h-48"><Spinner /></div>
          ) : error ? (
            <EmptyState title="Không tải được danh sách phê duyệt" description={error instanceof Error ? error.message : "Vui lòng thử lại sau."} />
          ) : pending.length === 0 ? (
            <EmptyState title="Không có yêu cầu chờ duyệt" description="Tất cả yêu cầu đã được xử lý." />
          ) : (
            <ul className="space-y-4">
              {pending.map((approval) => {
                const isStationery = isStationeryApproval(approval);
                return (
                <li key={approval.id} className="bg-surface rounded-card border border-border shadow-card p-5">
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2 mb-1.5">
                        <h3 className="text-sm font-semibold text-main line-clamp-1">{approval.request.title}</h3>
                        {isStationery && approval.stationery ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-emerald-50 text-emerald-700">
                            <Package size={11} />
                            Văn phòng phẩm · {new Intl.NumberFormat("vi-VN").format(Math.round(approval.stationery.totalAmount || 0))} đ
                          </span>
                        ) : (
                          <>
                            <PriorityBadge priority={approval.request.priority} />
                            {approval.request.department && (
                              <DeptBadge slug={approval.request.department.slug || "IT"} displayName={approval.request.department.displayName} />
                            )}
                          </>
                        )}
                      </div>
                      {isStationery && approval.stationery ? (
                        <div className="text-xs text-muted space-y-1.5 mb-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <MapPin size={12} className="text-turquoise flex-shrink-0" />
                            <span>
                              {approval.stationery.area}
                              {approval.stationery.floor ? ` · Tầng ${approval.stationery.floor}` : ""}
                              {approval.stationery.address ? ` · ${approval.stationery.address}` : ""}
                            </span>
                            <span>·</span>
                            <span>{approval.stationery.itemsCount} mặt hàng VPP</span>
                            {approval.stationery.currentStep && (
                              <span className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 font-semibold text-[11px]">
                                Bước {approval.stationery.currentStep}/{approval.stationery.totalSteps || 2}
                              </span>
                            )}
                            {approval.stationery.requestType === "URGENT" && (
                              <span className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 font-bold text-[11px]">
                                Khẩn cấp
                              </span>
                            )}
                            {approval.stationery.requestType === "LATE" && (
                              <span className="px-1.5 py-0.5 rounded bg-orange-100 text-orange-700 font-semibold text-[11px]">
                                Bổ sung / Trễ
                              </span>
                            )}
                          </div>
                          <p className="line-clamp-2">Mục đích: {approval.stationery.purpose}</p>
                          {Array.isArray(approval.stationery.items) && approval.stationery.items.length > 0 && (
                            <div className="flex flex-wrap gap-1.5 pt-0.5">
                              {approval.stationery.items.slice(0, 3).map((it, idx) => (
                                <span
                                  key={it.id || idx}
                                  className="px-2 py-0.5 rounded bg-app border border-border text-[11px] text-main"
                                >
                                  {it.itemName} × <strong>{it.quantity}</strong> {it.unit}
                                </span>
                              ))}
                              {approval.stationery.items.length > 3 && (
                                <span className="px-2 py-0.5 rounded bg-app text-[11px] text-muted">
                                  +{approval.stationery.items.length - 3} món khác
                                </span>
                              )}
                            </div>
                          )}
                          <div>
                            <a
                              href={`/stationery?id=${encodeURIComponent(approval.stationery.id)}`}
                              className="inline-flex items-center gap-1 text-xs font-semibold text-turquoise hover:underline"
                            >
                              Xem chi tiết phiếu VPP →
                            </a>
                          </div>
                        </div>
                      ) : (
                        <p className="text-xs text-muted line-clamp-2 mb-2">{approval.request.description}</p>
                      )}
                      <div className="flex flex-wrap gap-3 text-xs text-muted">
                        <span>Người yêu cầu: <span className="font-medium text-muted">{approval.request.requester.name}</span></span>
                        <span className="text-muted">·</span>
                        <span>{approval.request.requester.email}</span>
                        <span className="text-muted">·</span>
                        <span>{timeAgo(approval.createdAt)}</span>
                      </div>
                    </div>
                    <div className="flex gap-2 flex-shrink-0">
                      <Button variant="ghost" size="sm" disabled={!!submittingId}
                        onClick={() => { setDeciding({ approval, type: "reject", key: decisionKey() }); setComment(""); }}
                        className="text-red-600 hover:bg-red-50 hover:text-red-700 border border-red-200">
                        <XCircle size={14} className="mr-1" />Từ chối
                      </Button>
                      <Button variant="primary" size="sm" disabled={!!submittingId}
                        onClick={() => { setDeciding({ approval, type: "approve", key: decisionKey() }); setComment(""); }}
                        className="bg-emerald-600 hover:bg-emerald-700">
                        <CheckCircle size={14} className="mr-1" />Phê duyệt
                      </Button>
                    </div>
                  </div>
                </li>
                );
              })}
            </ul>
          )
        ) : (
          isHistoryLoading ? (
            <div className="flex items-center justify-center h-48"><Spinner /></div>
          ) : history.length === 0 ? (
            <EmptyState title="Chưa có lịch sử phê duyệt" description="Các yêu cầu bạn đã xử lý sẽ hiện ở đây." />
          ) : (
            <ul className="space-y-3">
              {history.map((approval) => {
                const isStationery = isStationeryApproval(approval);
                const detailUrl = isStationery
                  ? `/stationery?id=${encodeURIComponent(approval.stationery?.id || approval.requestId)}`
                  : `/it?request=${approval.requestId}`;
                const statusMeta =
                  approval.status !== "PENDING"
                    ? HISTORY_STATUS_META[approval.status] ?? HISTORY_STATUS_META.REJECTED
                    : HISTORY_STATUS_META.REJECTED;
                return (
                <li key={approval.id} className="bg-surface rounded-card border border-border shadow-card p-5">
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2 mb-1.5">
                        <h3 className="text-sm font-semibold text-main line-clamp-1">{approval.request.title}</h3>
                        {isStationery ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-emerald-50 text-emerald-700">
                            <Package size={11} />
                            Văn phòng phẩm
                          </span>
                        ) : (
                          <PriorityBadge priority={approval.request.priority} />
                        )}
                        <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium ${statusMeta.className}`}>
                          {renderHistoryStatusIcon(statusMeta.icon)}
                          {statusMeta.label}
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-3 text-xs text-muted">
                        <span>Người yêu cầu: <span className="font-medium text-muted">{approval.request.requester.name}</span></span>
                        <span className="text-muted">·</span>
                        <span>{timeAgo(approval.createdAt)}</span>
                      </div>
                    </div>
                    <a href={detailUrl} className="text-xs text-turquoise hover:underline flex-shrink-0">
                      {isStationery ? "Xem phiếu VPP →" : "Xem yêu cầu →"}
                    </a>
                  </div>
                </li>
                );
              })}
            </ul>
          )
        )}
      </div>

      {/* Decide modal */}
      {deciding && (
        <Modal
          open={deciding !== null}
          title={deciding.type === "approve" ? "Phê duyệt yêu cầu" : "Từ chối yêu cầu"}
          onClose={() => { if (!submittingId) setDeciding(null); }}
        >
          <div className="p-4 space-y-4">
            <p className="text-sm text-muted">
              <span className="font-medium">{deciding.approval.request.title}</span>
              {" — "}yêu cầu của <span className="font-medium">{deciding.approval.request.requester.name}</span>
            </p>

            <div>
              <label htmlFor="approval-comment" className="block text-xs font-semibold text-muted mb-1.5">
                Nhận xét (tuỳ chọn)
              </label>
              <textarea
                id="approval-comment"
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                rows={3}
                placeholder="Thêm nhận xét..."
                aria-describedby="approval-comment-help"
                className="w-full text-sm border border-border rounded-input px-3 py-2 resize-none focus:outline-none focus:ring-2 focus:ring-turquoise/30 focus:border-turquoise"
              />
              <p id="approval-comment-help" className="mt-1 text-xs text-muted">
                {deciding.type === "reject" ? "Khuyến nghị nhập lý do từ chối." : "Có thể bổ sung ghi chú phê duyệt."}
              </p>
            </div>

            <div className="flex gap-2 justify-end">
              <Button variant="ghost" onClick={() => { if (!submittingId) setDeciding(null); }} disabled={!!submittingId}>
                Huỷ
              </Button>
              <Button
                variant="primary"
                onClick={handleDecide}
                disabled={!!submittingId}
                className={deciding.type === "reject" ? "bg-red-600 hover:bg-red-700" : "bg-emerald-600 hover:bg-emerald-700"}
              >
                {submittingId === deciding.approval.id ? <Spinner /> : (deciding.type === "approve" ? "Phê duyệt" : "Từ chối")}
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
