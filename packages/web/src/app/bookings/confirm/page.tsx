"use client";

import { useEffect, useState, useRef, useCallback, Suspense } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import {
  CheckCircle2,
  XCircle,
  Clock,
  MapPin,
  Calendar,
  User,
  AlertCircle,
  Building2,
  ShieldCheck,
  QrCode,
  LogIn,
  Loader2,
} from "lucide-react";
import { cn } from "@/lib/utils";

// ─── Types ────────────────────────────────────────────────────────────────────

interface BookingInfo {
  id: string;
  title: string;
  roomName: string;
  startTime: string;
  endTime: string;
  status: string;
  confirmationStatus: string;
  createdByName: string;
}

interface CheckInResult {
  bookingId: string;
  title: string;
  roomName: string;
  startTime: string;
  endTime: string;
  alreadyCheckedIn: boolean;
  checkedInAt: string;
}

// ─── Shared helpers ───────────────────────────────────────────────────────────

function formatDateTime(iso?: string) {
  if (!iso) return "—";
  const d = new Date(iso);
  return isNaN(d.getTime())
    ? "—"
    : d.toLocaleString("vi-VN", {
        timeZone: "Asia/Ho_Chi_Minh",
        hour: "2-digit",
        minute: "2-digit",
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
      });
}

// ─── QR Check-in Flow ─────────────────────────────────────────────────────────

function QRCheckInForm({ roomId, bookingId }: { roomId?: string; bookingId?: string }) {
  const { data: session, status: sessionStatus } = useSession();
  const router = useRouter();

  const [result, setResult] = useState<CheckInResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const hasTriedRef = useRef(false);

  // Redirect unauthenticated users to sign-in, preserving the current URL
  useEffect(() => {
    if (sessionStatus === "unauthenticated") {
      const callbackUrl = encodeURIComponent(window.location.href);
      router.replace(`/login?callbackUrl=${callbackUrl}`);
    }
  }, [sessionStatus, router]);

  // Auto check-in once session is ready
  const doCheckIn = useCallback(async () => {
    if (hasTriedRef.current) return;
    hasTriedRef.current = true;
    setLoading(true);
    setError(null);

    try {
      const res = await fetch("/api/bookings/check-in", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          roomId: roomId || undefined,
          bookingId: bookingId || undefined,
        }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || "Check-in thất bại.");
      setResult(body.data as CheckInResult);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Đã xảy ra lỗi khi check-in.");
    } finally {
      setLoading(false);
    }
  }, [roomId, bookingId]);

  useEffect(() => {
    if (sessionStatus === "authenticated") {
      doCheckIn();
    }
  }, [sessionStatus, doCheckIn]);

  // ── Loading / unauthenticated states ──────────────────────────────────────
  if (sessionStatus === "loading" || (sessionStatus === "authenticated" && loading)) {
    return (
      <div className="text-center py-12 space-y-3">
        <Loader2 className="w-8 h-8 text-emerald-500 mx-auto animate-spin" />
        <p className="text-slate-600 font-medium text-sm">
          {sessionStatus === "loading" ? "Đang kiểm tra đăng nhập..." : "Đang thực hiện check-in..."}
        </p>
      </div>
    );
  }

  if (sessionStatus === "unauthenticated") {
    return (
      <div className="text-center py-8 space-y-4">
        <LogIn className="w-12 h-12 text-blue-500 mx-auto" />
        <h2 className="text-lg font-bold text-slate-800">Cần đăng nhập</h2>
        <p className="text-slate-500 text-sm">Đang chuyển đến trang đăng nhập...</p>
      </div>
    );
  }

  // ── Error state ────────────────────────────────────────────────────────────
  if (error) {
    return (
      <div className="space-y-5">
        <div className="p-4 rounded-xl border border-rose-200 bg-rose-50 flex items-start gap-3">
          <XCircle className="w-5 h-5 text-rose-600 flex-shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold text-sm text-rose-900">Check-in không thành công</p>
            <p className="text-xs text-rose-700 mt-0.5">{error}</p>
          </div>
        </div>

        <div className="bg-slate-50 rounded-xl border border-slate-200 p-4 text-sm text-slate-600 space-y-1">
          {bookingId ? (
            <p className="font-semibold text-slate-700">Mã cuộc họp: {bookingId}</p>
          ) : (
            <p className="font-semibold text-slate-700">Phòng: {roomId}</p>
          )}
          <p>Vui lòng kiểm tra:</p>
          <ul className="list-disc list-inside space-y-0.5 text-xs">
            <li>Bạn có được mời dự cuộc họp này không?</li>
            <li>Cuộc họp đã được phê duyệt chưa?</li>
            <li>Thời gian check-in có nằm trong vòng 15 phút trước khi họp không?</li>
          </ul>
        </div>

        <button
          type="button"
          onClick={() => {
            hasTriedRef.current = false;
            setError(null);
            doCheckIn();
          }}
          className="w-full py-3 px-4 bg-slate-800 hover:bg-slate-700 text-white rounded-xl font-semibold text-sm transition-all"
        >
          Thử lại
        </button>
      </div>
    );
  }

  // ── Success state ──────────────────────────────────────────────────────────
  if (result) {
    const alreadyCheckedIn = result.alreadyCheckedIn;

    return (
      <div className="space-y-5">
        {/* Result banner */}
        <div
          className={cn(
            "p-4 rounded-xl border flex items-start gap-3",
            alreadyCheckedIn
              ? "bg-amber-50 border-amber-200"
              : "bg-emerald-50 border-emerald-200",
          )}
        >
          {alreadyCheckedIn
            ? <Clock className="w-5 h-5 text-amber-600 flex-shrink-0 mt-0.5" />
            : <CheckCircle2 className="w-5 h-5 text-emerald-600 flex-shrink-0 mt-0.5" />}
          <div>
            <p className={cn("font-bold text-sm", alreadyCheckedIn ? "text-amber-900" : "text-emerald-900")}>
              {alreadyCheckedIn ? "Đã check-in trước đó" : "Check-in thành công!"}
            </p>
            <p className={cn("text-xs mt-0.5", alreadyCheckedIn ? "text-amber-700" : "text-emerald-700")}>
              {alreadyCheckedIn
                ? `Đã check-in lúc ${formatDateTime(result.checkedInAt)}`
                : `Check-in lúc ${formatDateTime(result.checkedInAt)}`}
            </p>
          </div>
        </div>

        {/* Meeting details */}
        <div className="bg-slate-50/80 rounded-xl border border-slate-200 p-5 space-y-3">
          <p className="text-xs font-bold uppercase tracking-wider text-slate-400">Chi tiết cuộc họp</p>

          <div className="space-y-3 text-sm">
            <div className="flex items-start gap-3">
              <Building2 className="w-4 h-4 text-slate-400 mt-0.5 flex-shrink-0" />
              <div>
                <span className="text-xs text-slate-400 block">Cuộc họp</span>
                <span className="font-semibold text-slate-800">{result.title}</span>
              </div>
            </div>

            <div className="flex items-start gap-3">
              <MapPin className="w-4 h-4 text-slate-400 mt-0.5 flex-shrink-0" />
              <div>
                <span className="text-xs text-slate-400 block">Phòng họp</span>
                <span className="font-semibold text-slate-800">{result.roomName}</span>
              </div>
            </div>

            <div className="flex items-start gap-3">
              <Calendar className="w-4 h-4 text-slate-400 mt-0.5 flex-shrink-0" />
              <div>
                <span className="text-xs text-slate-400 block">Thời gian</span>
                <span className="font-medium text-slate-700">
                  {formatDateTime(result.startTime)} – {formatDateTime(result.endTime)}
                </span>
              </div>
            </div>

            <div className="flex items-start gap-3">
              <User className="w-4 h-4 text-slate-400 mt-0.5 flex-shrink-0" />
              <div>
                <span className="text-xs text-slate-400 block">Đăng nhập với</span>
                <span className="font-medium text-slate-700">{session?.user?.email}</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return null;
}

// ─── Email Confirmation Flow (token-based, existing logic) ────────────────────

function EmailConfirmForm() {
  const searchParams = useSearchParams();
  const token = searchParams.get("token") ?? "";
  const initialAction = searchParams.get("action") ?? "";

  const [booking, setBooking] = useState<BookingInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ type: "success" | "error" | "info"; text: string } | null>(null);
  const actionExecutedRef = useRef(false);

  const handleAction = useCallback(async (action: "confirm" | "cancel", manual = true) => {
    if (submitting) return;
    setSubmitting(true);
    if (manual) setStatusMsg(null);

    try {
      const res = await fetch("/api/public/bookings/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, action }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Thao tác không thành công.");
      setBooking(data.booking || null);
      if (action === "confirm") {
        setStatusMsg({ type: "success", text: data.message || "Đã xác nhận giữ phòng họp thành công!" });
      } else {
        setStatusMsg({ type: "info", text: data.message || "Đã hủy phòng họp thành công." });
      }
    } catch (err: unknown) {
      setStatusMsg({ type: "error", text: err instanceof Error ? err.message : "Đã xảy ra lỗi khi xử lý." });
    } finally {
      setSubmitting(false);
    }
  }, [token, submitting]);

  useEffect(() => {
    if (!token) {
      setLoading(false);
      setStatusMsg({ type: "error", text: "Link xác nhận không hợp lệ." });
      return;
    }

    async function loadAndProcess() {
      try {
        const infoRes = await fetch(`/api/public/bookings/confirm-info?token=${encodeURIComponent(token)}`);
        const infoData = await infoRes.json();
        if (!infoRes.ok) throw new Error(infoData.error || "Không thể tải thông tin lượt đặt phòng.");
        setBooking(infoData);

        if (initialAction && (initialAction === "confirm" || initialAction === "cancel") && !actionExecutedRef.current) {
          actionExecutedRef.current = true;
          await handleAction(initialAction as "confirm" | "cancel", false);
        }
      } catch (err: unknown) {
        setStatusMsg({ type: "error", text: err instanceof Error ? err.message : "Lỗi tải thông tin." });
      } finally {
        setLoading(false);
      }
    }

    loadAndProcess();
  }, [token, initialAction, handleAction]);

  if (loading) {
    return (
      <div className="text-center py-12 space-y-3">
        <div className="inline-block w-8 h-8 border-3 border-emerald-500 border-t-transparent rounded-full animate-spin" />
        <p className="text-slate-600 font-medium text-sm">Đang tải thông tin cuộc họp...</p>
      </div>
    );
  }

  if (!token) {
    return (
      <div className="text-center py-8 space-y-3">
        <AlertCircle className="w-12 h-12 text-rose-500 mx-auto" />
        <h2 className="text-lg font-bold text-slate-800">Link không hợp lệ</h2>
        <p className="text-slate-500 text-sm">Vui lòng kiểm tra lại liên kết trong email của bạn.</p>
      </div>
    );
  }

  const isConfirmed = booking?.confirmationStatus === "CONFIRMED";
  const isCancelled =
    booking?.status === "CANCELLED" ||
    booking?.confirmationStatus === "USER_CANCELLED" ||
    booking?.confirmationStatus === "AUTO_CANCELLED";

  return (
    <div className="space-y-6">
      {statusMsg && (
        <div
          className={cn(
            "p-4 rounded-xl border flex items-start gap-3 transition-all animate-fadeIn",
            statusMsg.type === "success" && "bg-emerald-50 border-emerald-200 text-emerald-900",
            statusMsg.type === "info"    && "bg-amber-50 border-amber-200 text-amber-900",
            statusMsg.type === "error"   && "bg-rose-50 border-rose-200 text-rose-900",
          )}
        >
          {statusMsg.type === "success" && <CheckCircle2 className="w-5 h-5 text-emerald-600 flex-shrink-0 mt-0.5" />}
          {statusMsg.type === "info"    && <Clock        className="w-5 h-5 text-amber-600 flex-shrink-0 mt-0.5"   />}
          {statusMsg.type === "error"   && <XCircle      className="w-5 h-5 text-rose-600 flex-shrink-0 mt-0.5"    />}
          <div>
            <p className="font-semibold text-sm">{statusMsg.text}</p>
            {statusMsg.type === "success" && (
              <p className="text-xs text-emerald-700 mt-0.5">Phòng họp của bạn được tiếp tục giữ trên Calendar.</p>
            )}
            {statusMsg.type === "info" && (
              <p className="text-xs text-amber-700 mt-0.5">Phòng họp đã được gỡ khỏi Calendar để nhường vị trí cho người khác.</p>
            )}
          </div>
        </div>
      )}

      {booking && (
        <div className="bg-slate-50/80 rounded-xl border border-slate-200 p-5 space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-slate-200">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-400">Chi tiết đặt phòng</span>
            <span className={cn(
              "px-2.5 py-1 rounded-full text-xs font-bold uppercase tracking-wide",
              isConfirmed  && "bg-emerald-100 text-emerald-800",
              isCancelled  && "bg-rose-100 text-rose-800",
              !isConfirmed && !isCancelled && "bg-amber-100 text-amber-800",
            )}>
              {isConfirmed ? "Đã giữ phòng" : isCancelled ? "Đã gỡ phòng" : "Chờ xác nhận"}
            </span>
          </div>

          <div className="space-y-3 text-sm">
            <div className="flex items-start gap-3">
              <Building2 className="w-4 h-4 text-slate-400 mt-0.5 flex-shrink-0" />
              <div>
                <span className="text-xs text-slate-400 block">Cuộc họp</span>
                <span className="font-semibold text-slate-800">{booking.title}</span>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <MapPin className="w-4 h-4 text-slate-400 mt-0.5 flex-shrink-0" />
              <div>
                <span className="text-xs text-slate-400 block">Phòng họp</span>
                <span className="font-semibold text-slate-800">{booking.roomName}</span>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <Calendar className="w-4 h-4 text-slate-400 mt-0.5 flex-shrink-0" />
              <div>
                <span className="text-xs text-slate-400 block">Thời gian</span>
                <span className="font-medium text-slate-700">
                  {formatDateTime(booking.startTime)} - {formatDateTime(booking.endTime)}
                </span>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <User className="w-4 h-4 text-slate-400 mt-0.5 flex-shrink-0" />
              <div>
                <span className="text-xs text-slate-400 block">Người đặt</span>
                <span className="font-medium text-slate-700">{booking.createdByName}</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {!isConfirmed && !isCancelled && booking && (
        <div className="pt-2 space-y-3">
          <button
            type="button"
            onClick={() => handleAction("confirm")}
            disabled={submitting}
            className="w-full py-3.5 px-4 bg-emerald-600 hover:bg-emerald-700 active:scale-[0.99] text-white rounded-xl font-bold text-sm shadow-md shadow-emerald-600/20 transition-all flex items-center justify-center gap-2 disabled:opacity-50"
          >
            <CheckCircle2 className="w-4 h-4" />
            {submitting ? "Đang xử lý..." : "Xác nhận giữ phòng họp"}
          </button>
          <button
            type="button"
            onClick={() => handleAction("cancel")}
            disabled={submitting}
            className="w-full py-3 px-4 bg-white hover:bg-rose-50 text-rose-600 border border-rose-200 hover:border-rose-300 rounded-xl font-semibold text-sm transition-all flex items-center justify-center gap-2 disabled:opacity-50"
          >
            <XCircle className="w-4 h-4" />
            Hủy / Trả phòng họp
          </button>
        </div>
      )}

      <div className="pt-4 border-t border-slate-100 text-center">
        <p className="text-xs text-slate-400 flex items-center justify-center gap-1.5">
          <ShieldCheck className="w-4 h-4 text-emerald-500" />
          Hệ thống Quản lý Đặt phòng họp EMS · Coteccons Group
        </p>
      </div>
    </div>
  );
}

// ─── Router component — decides which flow to render ─────────────────────────

function ConfirmPageRouter() {
  const searchParams = useSearchParams();
  const bookingId = searchParams.get("bookingId") ?? searchParams.get("id") ?? "";
  const roomId    = searchParams.get("roomId") ?? "";
  const token     = searchParams.get("token")  ?? "";

  if (bookingId || roomId) {
    return (
      <>
        {/* Header branding for QR check-in */}
        <div className="flex items-center gap-3 mb-6 pb-5 border-b border-slate-100">
          <div className="w-10 h-10 rounded-xl bg-slate-900 flex items-center justify-center flex-shrink-0 shadow-sm">
            <QrCode className="w-5 h-5 text-teal-400" />
          </div>
          <div>
            <div className="text-xs font-bold text-slate-900 tracking-wider">COTECCONS</div>
            <div className="text-[10px] text-slate-400 tracking-widest font-mono font-semibold">
              EMS PORTAL · CHECK-IN {bookingId ? "CUỘC HỌP" : "PHÒNG HỌP"}
            </div>
          </div>
        </div>
        <QRCheckInForm roomId={roomId} bookingId={bookingId} />
      </>
    );
  }

  // Default: token-based email confirmation flow
  return (
    <>
      <div className="flex items-center gap-3 mb-6 pb-5 border-b border-slate-100">
        <div className="w-10 h-10 rounded-xl bg-slate-900 flex items-center justify-center flex-shrink-0 shadow-sm">
          <span className="font-extrabold text-teal-400 text-base">C</span>
        </div>
        <div>
          <div className="text-xs font-bold text-slate-900 tracking-wider">COTECCONS</div>
          <div className="text-[10px] text-slate-400 tracking-widest font-mono font-semibold">
            EMS PORTAL · BÁO XÁC NHẬN HỌP
          </div>
        </div>
      </div>
      {token ? <EmailConfirmForm /> : (
        <div className="text-center py-8 space-y-3">
          <AlertCircle className="w-12 h-12 text-rose-500 mx-auto" />
          <h2 className="text-lg font-bold text-slate-800">Link không hợp lệ</h2>
          <p className="text-slate-500 text-sm">Vui lòng kiểm tra lại liên kết trong email của bạn.</p>
        </div>
      )}
    </>
  );
}

// ─── Page export ──────────────────────────────────────────────────────────────

export default function BookingConfirmPage() {
  return (
    <div className="min-h-screen bg-slate-100 flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-xl p-8">
        <Suspense fallback={
          <div className="text-center text-slate-400 text-sm py-8 flex flex-col items-center gap-3">
            <Loader2 className="w-6 h-6 animate-spin text-emerald-500" />
            Đang tải...
          </div>
        }>
          <ConfirmPageRouter />
        </Suspense>
      </div>
    </div>
  );
}
