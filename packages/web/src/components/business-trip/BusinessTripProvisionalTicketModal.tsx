"use client";
import React, { useState, useEffect } from "react";
import { X, Plane, Send, Loader2, Info } from "lucide-react";
import { useToast } from "@/components/ui/Toast";
import type { BusinessTripRequest } from "@/types/business-trip";

interface ProvisionalTicketModalProps {
  trip: BusinessTripRequest;
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

function toDatetimeLocalValue(isoOrDate: string | null | undefined): string {
  if (!isoOrDate) return "";
  const d = new Date(isoOrDate);
  if (isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function BusinessTripProvisionalTicketModal({
  trip,
  isOpen,
  onClose,
  onSuccess,
}: ProvisionalTicketModalProps) {
  const { toast } = useToast();
  const [loading, setLoading] = useState(false);
  const [note, setNote] = useState("");

  const [flightItems, setFlightItems] = useState(
    trip.itineraries && trip.itineraries.length > 0
      ? trip.itineraries.map((it) => ({
          itineraryId: it.id || "",
          fromLocation: it.fromLocation,
          toLocation: it.toLocation,
          ticketClass: it.ticketClass || "ECONOMY",
          provisionalFlightNumber: it.provisionalFlightNumber || it.flightNumber || "",
          provisionalDepartureTime: toDatetimeLocalValue(
            it.provisionalDepartureTime || it.departureTime
          ),
          provisionalNote: it.provisionalNote || "",
        }))
      : [
          {
            itineraryId: "",
            fromLocation: "Hồ Chí Minh (SGN)",
            toLocation: "Hà Nội (HAN)",
            ticketClass: "ECONOMY" as const,
            provisionalFlightNumber: "",
            provisionalDepartureTime: "",
            provisionalNote: "",
          },
        ]
  );

  useEffect(() => {
    if (isOpen) {
      setFlightItems(
        trip.itineraries && trip.itineraries.length > 0
          ? trip.itineraries.map((it) => ({
              itineraryId: it.id || "",
              fromLocation: it.fromLocation,
              toLocation: it.toLocation,
              ticketClass: it.ticketClass || "ECONOMY",
              provisionalFlightNumber: it.provisionalFlightNumber || it.flightNumber || "",
              provisionalDepartureTime: toDatetimeLocalValue(
                it.provisionalDepartureTime || it.departureTime
              ),
              provisionalNote: it.provisionalNote || "",
            }))
          : [
              {
                itineraryId: "",
                fromLocation: "Hồ Chí Minh (SGN)",
                toLocation: "Hà Nội (HAN)",
                ticketClass: "ECONOMY" as const,
                provisionalFlightNumber: "",
                provisionalDepartureTime: "",
                provisionalNote: "",
              },
            ]
      );
    }
  }, [isOpen, trip]);

  if (!isOpen) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();

    for (let i = 0; i < flightItems.length; i++) {
      const f = flightItems[i];
      if (!f.provisionalFlightNumber.trim() || !f.provisionalDepartureTime) {
        toast(
          `Vui lòng nhập mã chuyến bay và giờ khởi hành dự kiến cho Chặng ${i + 1}`,
          "error"
        );
        return;
      }
    }

    setLoading(true);
    try {
      const res = await fetch(`/api/business-trips/${trip.id}/provisional-ticket`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          note: note.trim() || undefined,
          itineraries: flightItems.map((f) => ({
            itineraryId: f.itineraryId || undefined,
            fromLocation: f.fromLocation,
            toLocation: f.toLocation,
            ticketClass: f.ticketClass,
            provisionalFlightNumber: f.provisionalFlightNumber.trim().toUpperCase(),
            provisionalDepartureTime: new Date(f.provisionalDepartureTime).toISOString(),
            provisionalNote: f.provisionalNote.trim() || undefined,
          })),
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Không thể gửi thông tin vé dự kiến");
      }

      toast(
        "Đã gửi email thông tin vé máy bay dự kiến tới Đoàn công tác!",
        "success"
      );
      onSuccess();
      onClose();
    } catch (err: any) {
      toast(err.message || "Có lỗi xảy ra", "error");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-sm animate-fadeIn">
      <div className="bg-surface border border-border w-full max-w-[95vw] sm:max-w-2xl max-h-[85vh] rounded-2xl shadow-2xl flex flex-col overflow-hidden animate-scaleUp">
        {/* Header */}
        <div className="px-4 sm:px-6 py-4 bg-navy text-white flex items-center justify-between gap-2 shrink-0">
          <div className="min-w-0">
            <h3 className="font-bold text-base sm:text-lg flex items-center gap-2">
              <Plane className="w-5 h-5 text-turquoise shrink-0" />
              <span className="truncate">Gửi thông tin vé tham khảo (Send Provisional Ticket)</span>
            </h3>
            <p className="text-xs text-turquoise font-medium mt-0.5 truncate">
              Mã đơn: #{trip.code} — {trip.title}
            </p>
          </div>
          <button
            onClick={onClose}
            disabled={loading}
            className="text-white/70 hover:text-white p-1 rounded-lg transition-colors shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-4 sm:p-6 overflow-y-auto space-y-5 flex-1">
          {/* Info Banner */}
          <div className="p-3.5 rounded-xl bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800/60 flex items-start gap-3 text-xs text-sky-900 dark:text-sky-200">
            <Info className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0 mt-0.5" />
            <div className="leading-relaxed">
              <strong>Nghiệp vụ gửi vé dự kiến trước khi duyệt cuối:</strong> Hệ thống sẽ gửi email{" "}
              <code className="font-bold text-sky-700 dark:text-sky-300">
                [EMS - Công tác] ✈️ Thông tin vé dự kiến: {trip.title}
              </code>{" "}
              tới người đăng ký và đoàn công tác để chủ động sắp xếp công việc trong lúc chờ cấp lãnh đạo phê duyệt cuối cùng.
            </div>
          </div>

          {/* Flight list */}
          <div className="space-y-3">
            {flightItems.map((item, idx) => (
              <div
                key={item.itineraryId || idx}
                className="p-4 rounded-xl bg-app border border-border space-y-3 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold text-sm text-main break-words">
                    Chặng {idx + 1}: {item.fromLocation} → {item.toLocation}
                  </span>
                  <span className="px-2 py-0.5 rounded bg-surface border border-border font-semibold text-muted whitespace-nowrap shrink-0">
                    {item.ticketClass === "BUSINESS"
                      ? "👑 Hạng Thương gia (Business)"
                      : "💺 Hạng Phổ thông (Economy)"}
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-muted font-medium mb-1">
                      Mã chuyến bay dự kiến <span className="text-red-500">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      value={item.provisionalFlightNumber}
                      onChange={(e) => {
                        const val = e.target.value.toUpperCase();
                        setFlightItems((prev) =>
                          prev.map((f, i) =>
                            i === idx ? { ...f, provisionalFlightNumber: val } : f
                          )
                        );
                      }}
                      placeholder="VD: VN248 / VJ152 / QH102"
                      className="w-full px-3 py-2 bg-surface border border-border rounded-lg font-semibold text-main focus:outline-none focus:ring-1 focus:ring-turquoise"
                    />
                  </div>

                  <div>
                    <label className="block text-muted font-medium mb-1">
                      Giờ bay dự kiến <span className="text-red-500">*</span>
                    </label>
                    <input
                      type="datetime-local"
                      required
                      value={item.provisionalDepartureTime}
                      onChange={(e) => {
                        const val = e.target.value;
                        setFlightItems((prev) =>
                          prev.map((f, i) =>
                            i === idx ? { ...f, provisionalDepartureTime: val } : f
                          )
                        );
                      }}
                      className="w-full px-3 py-2 bg-surface border border-border rounded-lg text-main focus:outline-none focus:ring-1 focus:ring-turquoise dark:[color-scheme:dark]"
                    />
                  </div>

                  <div className="md:col-span-2">
                    <label className="block text-muted font-medium mb-1">
                      Ghi chú chặng bay (Hãng bay / Giờ giữ chỗ / Hành lý)
                    </label>
                    <input
                      type="text"
                      value={item.provisionalNote}
                      onChange={(e) => {
                        const val = e.target.value;
                        setFlightItems((prev) =>
                          prev.map((f, i) => (i === idx ? { ...f, provisionalNote: val } : f))
                        );
                      }}
                      placeholder="VD: Vietnam Airlines — Giữ chỗ đến 17:00 hôm nay, kèm 23kg hành lý ký gửi"
                      className="w-full px-3 py-2 bg-surface border border-border rounded-lg text-main focus:outline-none focus:ring-1 focus:ring-turquoise"
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* General Note */}
          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-muted mb-1.5">
              Lời nhắn của Hành chính gửi Đoàn công tác:
            </label>
            <textarea
              rows={2}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Ghi chú thêm về thời hạn xuất vé hoặc phương án chuyến bay thay thế..."
              className="w-full px-3 py-2 bg-app border border-border rounded-xl text-sm text-main placeholder:text-muted/60 focus:outline-none focus:ring-2 focus:ring-turquoise/40 resize-none"
            />
          </div>

          {/* Footer */}
          <div className="flex items-center justify-end gap-3 pt-3 border-t border-border">
            <button
              type="button"
              onClick={onClose}
              disabled={loading}
              className="px-4 py-2 rounded-xl text-sm font-semibold border border-border text-main hover:bg-app transition-colors"
            >
              Đóng
            </button>
            <button
              type="submit"
              disabled={loading}
              className="px-5 py-2.5 rounded-xl text-sm font-bold text-white bg-navy hover:bg-navy-light shadow-md flex items-center gap-2 transition-all"
            >
              {loading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Send className="w-4 h-4 text-turquoise" />
              )}
              Gửi vé dự kiến qua Email
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

