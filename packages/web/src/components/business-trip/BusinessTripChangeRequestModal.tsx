"use client";
import React, { useState, useEffect } from "react";
import {
  X,
  CalendarClock,
  Clock,
  Ban,
  Loader2,
  AlertTriangle,
  Send,
} from "lucide-react";
import { useToast } from "@/components/ui/Toast";
import { formatAirportDisplay } from "@/lib/business-trip-locations";
import type { BtChangeType, BusinessTripItinerary } from "@/types/business-trip";

interface ChangeRequestModalProps {
  tripId: string;
  tripCode: string;
  tripTitle?: string;
  itineraries?: BusinessTripItinerary[];
  defaultClassify?: BtChangeType;
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

export function BusinessTripChangeRequestModal({
  tripId,
  tripCode,
  tripTitle,
  itineraries = [],
  defaultClassify = "UPDATE_SCHEDULE",
  isOpen,
  onClose,
  onSuccess,
}: ChangeRequestModalProps) {
  const { toast } = useToast();
  const [classify, setClassify] = useState<BtChangeType>(defaultClassify);
  const [selectedItineraryId, setSelectedItineraryId] = useState<string>("");
  const [newDepartureTime, setNewDepartureTime] = useState("");
  const [newReturnTime, setNewReturnTime] = useState("");
  const [reason, setReason] = useState("");
  const [loading, setLoading] = useState(false);

  // Reset form when modal opens
  useEffect(() => {
    if (isOpen) {
      setClassify(defaultClassify || "UPDATE_SCHEDULE");
      setSelectedItineraryId(itineraries[0]?.id || "");
      setNewDepartureTime("");
      setNewReturnTime("");
      setReason("");
      setLoading(false);
    }
  }, [isOpen, defaultClassify, itineraries]);

  if (!isOpen) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!reason.trim()) {
      toast.error("Vui lòng nhập lý do thay đổi / hủy chuyến");
      return;
    }

    if (classify === "UPDATE_SCHEDULE" && !newDepartureTime) {
      toast.error("Vui lòng chọn ngày / giờ khởi hành mới");
      return;
    }

    setLoading(true);
    try {
      const endpoint =
        classify === "CANCEL_TRIP"
          ? `/api/business-trips/${tripId}/request-cancel`
          : `/api/business-trips/${tripId}/request-reschedule`;

      const payload =
        classify === "CANCEL_TRIP"
          ? { reason: reason.trim() }
          : {
              reason: reason.trim(),
              itineraryId: selectedItineraryId || undefined,
              newDepartureTime: newDepartureTime ? new Date(newDepartureTime).toISOString() : undefined,
              newReturnTime: newReturnTime ? new Date(newReturnTime).toISOString() : undefined,
              additionalCost: 0,
            };

      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Có lỗi xảy ra khi gửi yêu cầu");
      }

      toast.success(
        classify === "CANCEL_TRIP"
          ? "Đã gửi yêu cầu hủy chuyến thành công, đang chờ Quản lý / Hành chính duyệt"
          : "Đã gửi yêu cầu đổi vé / lịch trình thành công, đang chờ Quản lý / Hành chính duyệt"
      );
      onSuccess();
      onClose();
    } catch (err: any) {
      toast.error(err.message || "Lỗi mạng hoặc kết nối máy chủ");
    } finally {
      setLoading(false);
    }
  }

  function formatDateTime(d: string | null | undefined) {
    if (!d) return "";
    const date = new Date(d);
    if (isNaN(date.getTime())) return "";
    return date.toLocaleString("vi-VN", {
      hour: "2-digit",
      minute: "2-digit",
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    });
  }

  const isCancel = classify === "CANCEL_TRIP";

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/60 backdrop-blur-[2px] animate-fadeIn"
      onClick={() => {
        if (!loading) onClose();
      }}
    >
      <div
        className="bg-white dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 w-full max-w-[95vw] sm:max-w-lg max-h-[88vh] flex flex-col rounded-2xl shadow-2xl overflow-hidden animate-scaleUp"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header thanh thoát chuẩn EMS */}
        <div className="px-5 py-3.5 border-b bg-slate-50/95 border-slate-200/80 dark:bg-slate-900 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <span
              className={`inline-flex items-center justify-center p-1.5 rounded-lg shrink-0 ${
                isCancel
                  ? "bg-rose-500/10 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300"
                  : "bg-amber-500/10 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300"
              }`}
            >
              {isCancel ? (
                <Ban className="w-4 h-4" />
              ) : (
                <CalendarClock className="w-4 h-4" />
              )}
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-2 min-w-0">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                  {isCancel
                    ? "Yêu cầu hủy chuyến công tác"
                    : "Yêu cầu đổi lịch công tác"}
                </h3>
                <span className="font-mono text-xs font-semibold px-2 py-0.5 rounded-md bg-blue-50 text-blue-700 border border-blue-200/80 dark:bg-blue-500/10 dark:text-blue-300 dark:border-blue-500/25 shrink-0">
                  #{tripCode}
                </span>
              </div>
              {tripTitle && (
                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                  {tripTitle}
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            aria-label="Đóng"
            onClick={onClose}
            disabled={loading}
            className="inline-flex items-center justify-center rounded-lg p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-200/70 dark:text-slate-400 dark:hover:text-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0 disabled:opacity-50"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Form Body + Footer */}
        <form onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0">
          <div className="p-5 space-y-4 overflow-y-auto flex-1 bg-white dark:bg-slate-950 [scrollbar-width:thin]">
            {/* Loại yêu cầu */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
                Loại yêu cầu
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setClassify("UPDATE_SCHEDULE")}
                  className={`h-9 px-3 rounded-lg border text-xs font-semibold flex items-center justify-center gap-2 transition-colors ${
                    !isCancel
                      ? "bg-amber-50 border-amber-300 text-amber-800 dark:bg-amber-500/15 dark:border-amber-500/35 dark:text-amber-300"
                      : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/70"
                  }`}
                >
                  <CalendarClock className="w-3.5 h-3.5 shrink-0" />
                  Đổi ngày / giờ bay
                </button>

                <button
                  type="button"
                  onClick={() => setClassify("CANCEL_TRIP")}
                  className={`h-9 px-3 rounded-lg border text-xs font-semibold flex items-center justify-center gap-2 transition-colors ${
                    isCancel
                      ? "bg-rose-50 border-rose-300 text-rose-800 dark:bg-rose-500/15 dark:border-rose-500/35 dark:text-rose-300"
                      : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/70"
                  }`}
                >
                  <Ban className="w-3.5 h-3.5 shrink-0" />
                  Hủy chuyến đi
                </button>
              </div>
            </div>

            {/* Conditional inputs for UPDATE_SCHEDULE vs CANCEL_TRIP */}
            {!isCancel ? (
              <div className="space-y-4">
                <div className="bg-amber-50/60 border border-amber-200/80 text-amber-800 dark:bg-amber-500/10 dark:border-amber-500/20 dark:text-amber-300 rounded-lg px-3.5 py-2.5 text-xs leading-relaxed flex items-start gap-2.5">
                  <Clock className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                  <div>
                    <strong className="font-semibold">Quy trình đổi lịch:</strong> Yêu cầu sẽ được chuyển đến Bộ phận Hành chính kiểm tra vé/phòng và xác nhận (có thể phát sinh phí đổi vé).
                  </div>
                </div>

                {itineraries.length > 0 && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
                      Chặng di chuyển cần đổi
                    </label>
                    <select
                      value={selectedItineraryId}
                      onChange={(e) => setSelectedItineraryId(e.target.value)}
                      className="w-full h-9 px-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-amber-500 dark:focus:border-amber-400 transition-colors dark:[color-scheme:dark]"
                    >
                      <option value="">Tất cả các chặng / Đổi toàn bộ lịch trình</option>
                      {itineraries.map((it) => (
                        <option key={it.id} value={it.id}>
                          {formatAirportDisplay(it.fromLocation)} → {formatAirportDisplay(it.toLocation)} (Khởi hành: {formatDateTime(it.departureTime)})
                          {it.flightNumber ? ` · ${it.flightNumber}` : ""}
                          {it.bookingCode ? ` · PNR: ${it.bookingCode}` : ""}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
                      Ngày / Giờ đi mới <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="datetime-local"
                      required
                      value={newDepartureTime}
                      onChange={(e) => setNewDepartureTime(e.target.value)}
                      className="w-full h-9 px-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-slate-100 tabular-nums focus:outline-none focus:border-amber-500 dark:focus:border-amber-400 transition-colors dark:[color-scheme:dark]"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
                      Ngày / Giờ về mới (nếu có)
                    </label>
                    <input
                      type="datetime-local"
                      value={newReturnTime}
                      onChange={(e) => setNewReturnTime(e.target.value)}
                      className="w-full h-9 px-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-slate-100 tabular-nums focus:outline-none focus:border-amber-500 dark:focus:border-amber-400 transition-colors dark:[color-scheme:dark]"
                    />
                  </div>
                </div>
              </div>
            ) : (
              /* Warning block for CANCEL_TRIP */
              <div className="bg-rose-50/60 border border-rose-200/80 text-rose-800 dark:bg-rose-500/10 dark:border-rose-500/20 dark:text-rose-300 rounded-lg px-3.5 py-2.5 text-xs leading-relaxed flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                <div>
                  <strong className="font-semibold">Lưu ý hủy chuyến:</strong> Vé máy bay hoặc phòng khách sạn đã đặt có thể phát sinh phí hủy. Yêu cầu sẽ được chuyển đến Bộ phận Hành chính xem xét và xác nhận thu hồi / hủy dịch vụ.
                </div>
              </div>
            )}

            {/* Reason Textarea */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
                Lý do {isCancel ? "hủy chuyến" : "đổi lịch trình"}{" "}
                <span className="text-rose-500">*</span>
              </label>
              <textarea
                rows={3}
                required
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder={
                  !isCancel
                    ? "Ví dụ: Đổi giờ bay chuyến VN248 sang 18:00 ngày 25/10/2026 do công trường gia hạn thời gian họp nghiệm thu..."
                    : "Ví dụ: Đối tác dời lịch làm việc sang quý sau do thời tiết xấu..."
                }
                className={`w-full min-h-[84px] resize-y px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none leading-relaxed transition-colors ${
                  isCancel
                    ? "focus:border-rose-500 dark:focus:border-rose-400"
                    : "focus:border-amber-500 dark:focus:border-amber-400"
                }`}
              />
            </div>
          </div>

          {/* Modal Footer */}
          <div className="px-5 py-3 border-t border-slate-200/80 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/60 flex items-center justify-end gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onClose}
              disabled={loading}
              className="h-9 px-4 rounded-lg text-xs font-medium border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors disabled:opacity-50"
            >
              Đóng
            </button>
            <button
              type="submit"
              disabled={loading || !reason.trim() || (!isCancel && !newDepartureTime)}
              className={`inline-flex items-center gap-1.5 h-9 px-4 rounded-lg text-xs font-semibold text-white shadow-xs transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${
                isCancel
                  ? "bg-rose-600 hover:bg-rose-700 dark:bg-rose-600 dark:hover:bg-rose-500"
                  : "bg-amber-600 hover:bg-amber-700 dark:bg-amber-600 dark:hover:bg-amber-500"
              }`}
            >
              {loading ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                  Đang gửi...
                </>
              ) : (
                <>
                  {isCancel ? (
                    <Ban className="w-3.5 h-3.5 shrink-0" />
                  ) : (
                    <Send className="w-3.5 h-3.5 shrink-0" />
                  )}
                  {isCancel ? "Gửi yêu cầu hủy chuyến" : "Gửi yêu cầu đổi lịch"}
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
