"use client";
import React, { useState } from "react";
import { Check, X, AlertTriangle, Loader2 } from "lucide-react";
import { useToast } from "@/components/ui/Toast";
import { BusinessTripRequest } from "@/types/business-trip";
import { BusinessTripChangesDiff } from "./BusinessTripChangesDiff";

interface ApprovalModalProps {
  tripId: string;
  tripCode: string;
  trip?: BusinessTripRequest;
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

export function BusinessTripApprovalModal({
  tripId,
  tripCode,
  trip,
  isOpen,
  onClose,
  onSuccess,
}: ApprovalModalProps) {
  const { toast } = useToast();
  const [action, setAction] = useState<"APPROVE" | "REJECT" | "REQUEST_UPDATE">("APPROVE");
  const [comment, setComment] = useState("");
  const [loading, setLoading] = useState(false);

  if (!isOpen) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();

    if ((action === "REJECT" || action === "REQUEST_UPDATE") && !comment.trim()) {
      toast("Vui lòng nhập lý do bắt buộc khi Từ chối hoặc Yêu cầu bổ sung", "error");
      return;
    }

    setLoading(true);
    try {
      let endpoint = `/api/business-trips/${tripId}/approve`;
      if (action === "REJECT") endpoint = `/api/business-trips/${tripId}/reject`;
      if (action === "REQUEST_UPDATE") endpoint = `/api/business-trips/${tripId}/request-update`;

      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ comment: comment.trim() || undefined }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Có lỗi xảy ra khi xử lý phê duyệt");
      }

      toast(data.message || "Xử lý phê duyệt thành công", "success");
      onSuccess();
      onClose();
    } catch (err: any) {
      toast(err.message || "Lỗi mạng", "error");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/50 backdrop-blur-xs animate-fadeIn">
      <div className="bg-surface border border-border w-full max-w-[95vw] sm:max-w-xl max-h-[85vh] flex flex-col rounded-lg shadow-xl overflow-hidden animate-scaleUp">
        {/* Header */}
        <div className="px-4 sm:px-6 py-4 bg-navy text-white flex items-center justify-between gap-2 shrink-0">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-bold text-base sm:text-lg">Phê duyệt chuyến công tác</h3>
              {trip?.isResubmitted && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-sky-500 text-white">
                  Đã bổ sung
                </span>
              )}
            </div>
            <p className="text-xs text-slate-300 font-medium mt-0.5">Mã đơn: #{tripCode}</p>
          </div>
          <button
            onClick={onClose}
            disabled={loading}
            className="text-white/70 hover:text-white p-1.5 rounded-md transition-colors shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-4 sm:p-6 space-y-5 overflow-y-auto">
          {trip?.isResubmitted && trip?.previousSnapshot && (
            <BusinessTripChangesDiff trip={trip} compact />
          )}

          {/* Action selection */}
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-muted mb-2.5">
              Hành động của bạn:
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 sm:gap-3">
              <button
                type="button"
                onClick={() => setAction("APPROVE")}
                className={`h-10 px-3 rounded-lg text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition-colors ${
                  action === "APPROVE"
                    ? "bg-teal-700 hover:bg-teal-800 active:bg-teal-900 text-white border border-transparent shadow-sm dark:bg-teal-600 dark:hover:bg-teal-500 dark:active:bg-teal-700 dark:text-white"
                    : "bg-teal-50/80 hover:bg-teal-100/80 text-teal-800 border border-teal-700/25 dark:bg-teal-500/[0.12] dark:hover:bg-teal-500/20 dark:text-teal-300 dark:border-teal-400/30"
                }`}
              >
                <Check className="w-4 h-4 shrink-0" />
                <span>Phê duyệt</span>
              </button>

              <button
                type="button"
                onClick={() => setAction("REQUEST_UPDATE")}
                className={`h-11 px-3 rounded-md text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition-all duration-200 hover:shadow-sm ${
                  action === "REQUEST_UPDATE"
                    ? "bg-amber-500 text-white border border-transparent"
                    : "bg-white dark:bg-slate-900 text-amber-700 dark:text-amber-400 border border-amber-500 hover:bg-amber-50 dark:hover:bg-amber-950/30"
                }`}
              >
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>Yêu cầu sửa</span>
              </button>

              <button
                type="button"
                onClick={() => setAction("REJECT")}
                className={`h-11 px-3 rounded-md text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition-all duration-200 hover:shadow-sm ${
                  action === "REJECT"
                    ? "bg-rose-600 text-white border border-transparent"
                    : "bg-white dark:bg-slate-900 text-rose-700 dark:text-rose-400 border border-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                }`}
              >
                <X className="w-4 h-4 shrink-0" />
                <span>Từ chối</span>
              </button>
            </div>
          </div>

          {/* Comment / Reason text area */}
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-muted mb-1.5">
              Ý kiến / Lý do giải trình:{" "}
              {action !== "APPROVE" && <span className="text-rose-600">* (Bắt buộc)</span>}
            </label>
            <textarea
              rows={4}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder={
                action === "APPROVE"
                  ? "Nhập nhận xét hoặc ghi chú bổ sung (tùy chọn)..."
                  : action === "REQUEST_UPDATE"
                  ? "Nêu rõ thông tin hoặc tài liệu cần nhân viên bổ sung..."
                  : "Nêu rõ lý do từ chối chuyến công tác này..."
              }
              className="w-full px-3.5 py-2.5 bg-white dark:bg-slate-900 border border-gray-300 dark:border-slate-700 rounded-md text-sm text-main placeholder:text-muted/60 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 transition-colors resize-none"
            />
          </div>

          {/* Buttons */}
          <div className="flex items-center justify-end gap-3 pt-4 border-t border-border">
            <button
              type="button"
              onClick={onClose}
              disabled={loading}
              className="px-4 py-2 rounded-md text-sm font-medium border border-border bg-surface text-main hover:bg-app transition-colors"
            >
              Hủy bỏ
            </button>
            <button
              type="submit"
              disabled={loading}
              className={`h-10 px-5 rounded-lg text-sm font-semibold text-white shadow-sm flex items-center gap-2 transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${
                action === "APPROVE"
                  ? "bg-teal-700 hover:bg-teal-800 active:bg-teal-900 dark:bg-teal-600 dark:hover:bg-teal-500 dark:active:bg-teal-700 dark:text-white"
                  : action === "REQUEST_UPDATE"
                  ? "bg-amber-500 hover:bg-amber-600"
                  : "bg-rose-600 hover:bg-rose-700"
              }`}
            >
              {loading && <Loader2 className="w-4 h-4 animate-spin" />}
              {action === "APPROVE"
                ? "Xác nhận duyệt"
                : action === "REQUEST_UPDATE"
                ? "Gửi yêu cầu bổ sung"
                : "Xác nhận từ chối"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
