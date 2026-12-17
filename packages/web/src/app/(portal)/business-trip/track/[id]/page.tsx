"use client";
import React, { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import QRCode from "qrcode";
import {
  Plane,
  ArrowLeft,
  CheckCircle2,
  Clock,
  XCircle,
  Download,
  FileText,
  Hotel,
  Users,
  Calendar,
  Building2,
  QrCode,
  Loader2,
  Paperclip,
  ExternalLink,
  Copy,
  Check,
} from "lucide-react";
import { useBusinessTripTrack } from "@/hooks/useBusinessTrips";
import { BusinessTripStatusBadge } from "@/components/business-trip/BusinessTripStatusBadge";
import {
  resolveFourStepFlow,
  getAllTripAttachments,
  getTrackingUrl,
  BusinessTripPdfModal,
} from "@/components/business-trip/BusinessTripPdfModal";
import { BusinessTripBoardingPassLegs } from "@/components/business-trip/BusinessTripBoardingPassLegs";
import { BusinessTripMobileBoardingPass } from "@/components/business-trip/BusinessTripMobileBoardingPass";
import { useSession } from "next-auth/react";
import { useToast } from "@/components/ui/Toast";
import { useBusinessTripPermissions } from "@/hooks/useBusinessTripPermissions";

export default function BusinessTripQuickTrackPage() {
  const params = useParams();
  const id = params?.id as string;
  const { trip, isLoading, error, mutate } = useBusinessTripTrack(id);
  const [qrDataUrl, setQrDataUrl] = useState<string>("");
  const { data: session } = useSession();
  const { hasPermission } = useBusinessTripPermissions();
  const { toast } = useToast();
  const [hcSubmitting, setHcSubmitting] = useState(false);
  const [hcComment, setHcComment] = useState("");
  const [pdfModalOpen, setPdfModalOpen] = useState(false);

  const isHcUser =
    Boolean(session?.user) && hasPermission("BT_FULFILLMENT");

  async function handleHcConfirm() {
    if (!trip) return;
    setHcSubmitting(true);
    try {
      const res = await fetch(`/api/business-trips/${trip.id}/admin-upload`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          attachments: [],
          submitComplete: true,
          comment:
            hcComment.trim() ||
            "Hành Chính xác nhận hoàn tất xuất vé.",
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || "Không thể xác nhận hoàn tất xuất vé");
      }
      toast("Đã xác nhận hoàn tất xuất vé và gửi thông báo hành khách!", "success");
      setHcComment("");
      mutate();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Lỗi hệ thống", "error");
    } finally {
      setHcSubmitting(false);
    }
  }

  useEffect(() => {
    if (!trip?.id) return;
    const url = getTrackingUrl(trip.id);
    QRCode.toDataURL(url, {
      width: 240,
      margin: 2,
      color: { dark: "#16315E", light: "#FFFFFF" },
    })
      .then(setQrDataUrl)
      .catch(() => {});
  }, [trip?.id]);

  function formatDate(d: string | null | undefined) {
    if (!d) return "—";
    return new Date(d).toLocaleString("vi-VN", {
      hour: "2-digit",
      minute: "2-digit",
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    });
  }

  function formatDateOnly(d: string | null | undefined) {
    if (!d) return "—";
    return new Date(d).toLocaleDateString("vi-VN", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    });
  }

  if (isLoading) {
    return (
      <div className="min-h-full p-12 flex flex-col items-center justify-center text-muted gap-3">
        <Loader2 className="w-8 h-8 animate-spin text-turquoise" />
        <p className="text-sm font-medium">Đang tải thẻ tra cứu nhanh chuyến công tác...</p>
      </div>
    );
  }

  if (error || !trip) {
    return (
      <div className="min-h-full p-8 text-center space-y-4">
        <p className="text-base text-red-500 font-bold">
          Không tìm thấy thông tin phiếu công tác.
        </p>
        <Link
          href="/business-trip"
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-navy text-white text-xs font-bold"
        >
          <ArrowLeft className="w-4 h-4" />
          Quay lại danh sách
        </Link>
      </div>
    );
  }

  const flowSteps = resolveFourStepFlow(trip);
  const attachments = getAllTripAttachments(trip);

  return (
    <div className="min-h-full p-3 sm:p-6 bg-app max-w-2xl mx-auto space-y-4">
      {/* Top Quick Nav */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link
          href="/business-trip"
          className="inline-flex items-center gap-1.5 text-xs font-bold text-muted hover:text-main transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          Danh sách công tác
        </Link>
        <Link
          href={`/business-trip/${trip.id}`}
          className="inline-flex items-center gap-1 text-xs font-bold text-turquoise hover:underline"
        >
          Mở View Detail đầy đủ
          <ExternalLink className="w-3.5 h-3.5" />
        </Link>
      </div>

      {/* MOBILE BOARDING PASS (Apple Wallet Style) */}
      <div data-testid="checkin-panel">
        <BusinessTripMobileBoardingPass
          trip={trip}
          qrDataUrl={qrDataUrl}
          isAdminOrHc={isHcUser}
          hasFulfillmentPermission={isHcUser}
        />
      </div>

      {/* DETAILS & APPROVAL FLOW CARD */}
      <div className="bg-surface rounded-3xl border border-border shadow-xl overflow-hidden">
        <div className="px-5 sm:px-6 pt-5 pb-3 border-b border-border flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0 flex-1">
            <h1 className="text-sm sm:text-base font-extrabold text-main leading-snug break-words">
              {trip.title}
            </h1>
            <div className="text-xs text-muted flex flex-wrap items-center gap-2 mt-1">
              <span>👤 {trip.requester?.name || "—"}</span>
              <span>•</span>
              <span className="break-words">🏢 {trip.department?.displayName || trip.department?.slug || "—"}</span>
            </div>
          </div>
          <BusinessTripStatusBadge status={trip.status} currentStep={trip.currentStep} />
        </div>

        <div className="p-5 sm:p-6 space-y-6">

          {/* Primary Action Buttons (Download Tickets & Export PDF) */}
          <div className="space-y-3">
            {attachments.length > 0 ? (
              <div className="p-4 sm:p-5 rounded-2xl bg-teal-50/60 dark:bg-teal-500/[0.08] border border-teal-700/25 dark:border-teal-400/30 space-y-3.5 shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs sm:text-sm font-black uppercase tracking-wider text-teal-800 dark:text-teal-200 flex items-center gap-2">
                    <Paperclip className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
                    🎫 Vé máy bay &amp; Chứng từ điện tử ({attachments.length} file)
                  </span>
                  <span className="px-2.5 py-1 rounded-full bg-teal-50 text-teal-800 border border-teal-700/20 dark:bg-teal-500/[0.12] dark:text-teal-300 dark:border-teal-400/25 text-[10px] font-extrabold uppercase whitespace-nowrap shrink-0">
                    ✓ Đã xuất vé
                  </span>
                </div>

                <div className="space-y-2.5">
                  {attachments.map((att) => (
                    <a
                      key={att.id}
                      href={att.fileUrl}
                      download={att.fileName}
                      target="_blank"
                      rel="noreferrer"
                      className="w-full flex items-center justify-between gap-3 p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-teal-700/20 dark:border-teal-400/25 hover:border-teal-700/40 dark:hover:border-teal-400/50 hover:shadow-md transition-all active:scale-[0.99]"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="p-2.5 rounded-xl bg-teal-50 text-teal-800 border border-teal-700/20 dark:bg-teal-500/[0.12] dark:text-teal-300 dark:border-teal-400/25 shrink-0">
                          <Plane className="w-5 h-5" />
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs sm:text-sm font-extrabold text-main truncate">
                            {att.fileName}
                          </div>
                          <div className="text-[11px] text-muted font-medium mt-0.5">
                            {att.flightLeg === "DEPARTURE"
                              ? "🛫 Vé Chặng đi (Departure)"
                              : att.flightLeg === "RETURN"
                              ? "🛬 Vé Chặng về (Return)"
                              : "📎 Phiếu công tác / Đính kèm chung"}
                          </div>
                        </div>
                      </div>
                      <span className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-teal-700 hover:bg-teal-800 active:bg-teal-900 text-white shadow-sm dark:bg-teal-600 dark:hover:bg-teal-500 dark:active:bg-teal-700 dark:text-white text-xs font-semibold shrink-0 transition-colors">
                        <Download className="w-4 h-4" />
                        📥 Tải vé
                      </span>
                    </a>
                  ))}
                </div>
              </div>
            ) : (
              <div className="p-4 rounded-2xl bg-amber-50/80 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-3">
                <Clock className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                <div className="space-y-0.5">
                  <div className="font-extrabold text-xs">⏳ Chưa có vé máy bay điện tử</div>
                  <div className="text-[11px] text-amber-700 dark:text-amber-300 leading-relaxed">
                    Nút tải vé sẽ hiển thị tại đây ngay khi Bộ phận Hành chính hoàn tất Bước 4 (Administrative Upload).
                  </div>
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={() => setPdfModalOpen(true)}
              className="w-full h-10 px-4 rounded-xl bg-[#003366] hover:bg-[#002244] dark:bg-sky-600/85 dark:hover:bg-sky-500 text-white font-semibold text-xs sm:text-sm flex items-center justify-center gap-2 shadow-xs transition-colors"
            >
              <FileText className="w-4 h-4 shrink-0" />
              Xem trước &amp; Tải PDF A4
            </button>
          </div>

          {/* 1. PROGRESS: 4-STEP APPROVAL FLOW */}
          <div className="space-y-3">
            <h2 className="text-xs font-extrabold uppercase tracking-wider text-main flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-turquoise" />
              Tiến độ 4 Bước Duyệt (APPROVAL FLOW)
            </h2>

            <div className="space-y-2.5">
              {flowSteps.map((step) => (
                <div
                  key={step.stepNumber}
                  className="p-3.5 rounded-2xl border border-border bg-app/70 flex items-start justify-between gap-3 text-xs"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <div
                      className={`w-7 h-7 rounded-full flex items-center justify-center font-black text-xs shrink-0 mt-0.5 ${
                        step.badgeTone === "green"
                          ? "bg-teal-700 text-white dark:bg-teal-500"
                          : step.badgeTone === "blue"
                          ? "bg-sky-600 text-white"
                          : step.badgeTone === "red"
                          ? "bg-red-600 text-white"
                          : "bg-amber-500 text-white"
                      }`}
                    >
                      {step.stepNumber}
                    </div>
                    <div className="min-w-0">
                      <div className="font-extrabold text-main text-xs sm:text-sm">
                        {step.title}
                      </div>
                      <div className="text-[11px] text-muted">{step.subtitle}</div>
                      <div className="font-semibold text-main mt-1 break-words">
                        {step.actorName}{" "}
                        <span className="text-muted font-normal text-[11px] break-words">
                          ({step.actorEmail})
                        </span>
                      </div>
                      {step.timestamp && (
                        <div className="text-[11px] text-muted mt-0.5">
                          🕒 {formatDate(step.timestamp)}
                        </div>
                      )}
                    </div>
                  </div>

                  <span
                    className={`px-2.5 py-1 rounded-full text-[11px] font-extrabold shrink-0 ${
                      step.badgeTone === "green"
                        ? "bg-teal-50 text-teal-800 border border-teal-700/20 dark:bg-teal-500/[0.12] dark:text-teal-300 dark:border-teal-400/25"
                        : step.badgeTone === "blue"
                        ? "bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300 border border-sky-300 dark:border-sky-800"
                        : step.badgeTone === "red"
                        ? "bg-red-100 text-red-800 dark:bg-red-950/60 dark:text-red-300 border border-red-300 dark:border-red-800"
                        : "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border border-amber-300 dark:border-amber-800"
                    }`}
                  >
                    {step.stepNumber === 4
                      ? step.badgeTone === "green"
                        ? "✓ ĐÃ XUẤT VÉ"
                        : "⏳ CHỜ XUẤT VÉ"
                      : step.badgeText}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* 2. FLIGHTS - BOARDING PASS PER LEG */}
          {trip.itineraries.length > 0 && (
            <div className="space-y-3">
              <h2 className="text-xs font-extrabold uppercase tracking-wider text-main flex items-center gap-2">
                <Plane className="w-4 h-4 text-turquoise" />
                Thông tin Check-in Sân bay ({trip.itineraries.length} chặng)
              </h2>
              <BusinessTripBoardingPassLegs trip={trip} />
            </div>
          )}

          {/* 3. STAY SUMMARY */}
          {trip.stays.length > 0 && (
            <div className="space-y-2.5">
              <h2 className="text-xs font-extrabold uppercase tracking-wider text-main flex items-center gap-2">
                <Hotel className="w-4 h-4 text-turquoise" />
                Thông tin Lưu trú ({trip.stays.length})
              </h2>
              <div className="space-y-2">
                {trip.stays.map((st, idx) => (
                  <div
                    key={st.id || idx}
                    className="p-3.5 rounded-2xl bg-app border border-border flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-bold text-main break-words">
                        {st.stayType === "OFFICIAL_HOUSE"
                          ? "🏢 Nhà công vụ"
                          : st.stayType === "PUBLIC_HOUSE"
                          ? "🏘️ Nhà khách (Public House)"
                          : "🏨 Khách sạn (Hotel)"}{" "}
                        — {st.hotelName || st.location}
                      </div>
                      <div className="text-muted text-[11px] mt-0.5">
                        {formatDateOnly(st.checkInDate)} → {formatDateOnly(st.checkOutDate)} ({st.totalNights} đêm)
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 4. PASSENGERS SUMMARY */}
          <div className="space-y-2.5">
            <h2 className="text-xs font-extrabold uppercase tracking-wider text-main flex items-center gap-2">
              <Users className="w-4 h-4 text-turquoise" />
              Hành khách ({trip.participants.length} người)
            </h2>
            <div className="divide-y divide-border rounded-2xl border border-border bg-app overflow-hidden text-xs">
              {trip.participants.map((p, idx) => (
                <div
                  key={p.id || idx}
                  className="p-3 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0 flex-1">
                    <div className="font-bold text-main truncate">{p.fullName}</div>
                    <div className="text-[11px] text-muted truncate">{p.businessEmail}</div>
                  </div>
                  <span className="text-[11px] text-muted font-medium shrink-0">
                    {p.jobTitle || p.employeeRank || "Thành viên"}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
        {/* HC bottom action bar */}
        {isHcUser && trip.status === "WAITING_FOR_ADMINISTRATIVE" && (
          <div
            className="sticky bottom-0 border-t-2 border-teal-700/30 dark:border-teal-400/35 bg-teal-50/70 dark:bg-slate-900 p-4 sm:p-5 space-y-3 shadow-[0_-4px_12px_rgba(11,37,69,0.12)]"
            data-testid="hc-quick-action"
          >
            <p className="text-[11px] text-teal-800 dark:text-teal-200 leading-relaxed font-medium">
              Hành Chính: đơn đã qua đủ cấp duyệt. Xác nhận để hệ thống gửi thông báo tới toàn bộ hành khách.
            </p>
            <textarea
              value={hcComment}
              onChange={(e) => setHcComment(e.target.value)}
              rows={2}
              placeholder="Ghi chú (không bắt buộc)"
              className="w-full px-3 py-2 rounded-lg border border-border bg-surface text-xs text-main focus:outline-none focus:border-teal-700 dark:focus:border-teal-400"
            />
            <div className="flex flex-col sm:flex-row gap-2">
              <button
                type="button"
                onClick={handleHcConfirm}
                disabled={hcSubmitting}
                className="flex-1 inline-flex items-center justify-center gap-2 h-10 px-5 rounded-lg bg-teal-700 hover:bg-teal-800 active:bg-teal-900 text-white shadow-sm dark:bg-teal-600 dark:hover:bg-teal-500 dark:active:bg-teal-700 dark:text-white text-sm font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {hcSubmitting && <Loader2 className="w-4 h-4 animate-spin" />}
                ✓ Duyệt &amp; Xác nhận vé (HC)
              </button>
              <Link
                href={`/business-trip/${trip.id}`}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-3.5 rounded-xl bg-surface border border-border text-main text-xs font-bold hover:bg-app transition-colors"
              >
                Cập nhật mã vé / chi phí
                <ExternalLink className="w-3.5 h-3.5" />
              </Link>
            </div>
          </div>
        )}
      </div>

      <BusinessTripPdfModal
        trip={trip}
        isOpen={pdfModalOpen}
        onClose={() => setPdfModalOpen(false)}
      />
    </div>
  );
}
