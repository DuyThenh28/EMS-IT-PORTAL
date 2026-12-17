"use client";
import { useState, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { signIn } from "next-auth/react";
import { ShieldX, AlertTriangle, KeyRound, ArrowRight } from "lucide-react";
import Link from "next/link";

const ERROR_MESSAGES: Record<string, { icon: typeof ShieldX; msg: string; color: string }> = {
  AccessDenied: {
    icon: ShieldX,
    msg: "Tài khoản chưa được phân quyền. Liên hệ Admin để được cấp quyền truy cập.",
    color: "text-amber-700 bg-amber-50 border-amber-200",
  },
  Configuration: {
    icon: AlertTriangle,
    msg: "Lỗi cấu hình xác thực. Liên hệ IT để được hỗ trợ.",
    color: "text-red-700 bg-red-50 border-red-200",
  },
  Default: {
    icon: AlertTriangle,
    msg: "Đăng nhập thất bại. Vui lòng thử lại.",
    color: "text-red-700 bg-red-50 border-red-200",
  },
};

function ErrorBanner() {
  const searchParams = useSearchParams();
  const errorCode = searchParams.get("error");
  const errorInfo = errorCode ? (ERROR_MESSAGES[errorCode] ?? ERROR_MESSAGES.Default) : null;
  if (!errorInfo) return null;
  return (
    <div role="alert" className={`flex items-start gap-2.5 px-4 py-3 rounded-xl border text-sm mb-6 ${errorInfo.color}`}>
      <errorInfo.icon size={16} className="flex-shrink-0 mt-0.5" />
      <p className="leading-snug">{errorInfo.msg}</p>
    </div>
  );
}

export function LoginCard() {
  const [ssoLoading, setSsoLoading] = useState(false);

  // Alternative credentials login state
  const [showAlt, setShowAlt] = useState(false);
  const [altEmail, setAltEmail] = useState("");
  const [altPassword, setAltPassword] = useState("");
  const [altError, setAltError] = useState("");
  const [altLoading, setAltLoading] = useState(false);

  // 1. Microsoft SSO login
  async function handleSsoSignIn() {
    setSsoLoading(true);
    const isLocal = typeof window !== "undefined" && (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1" || window.location.hostname.startsWith("192.168."));
    const callbackUrl = isLocal ? `${window.location.origin}/dashboard` : "/dashboard";
    await signIn("azure-ad", { callbackUrl });
  }

  // 2. Alternative credentials login
  async function handleAltSignIn(e: React.FormEvent) {
    e.preventDefault();
    if (!altEmail.trim() || !altPassword) return;
    setAltError("");
    setAltLoading(true);
    try {
      const result = await signIn("credentials", {
        email: altEmail.trim().toLowerCase(),
        password: altPassword,
        callbackUrl: "/dashboard",
        redirect: false,
      });
      if (result?.error) {
        setAltLoading(false);
        setAltError("Email hoặc mật khẩu không đúng.");
      } else {
        window.location.replace("/dashboard");
      }
    } catch (err) {
      console.error("Alt login error:", err);
      setAltLoading(false);
      setAltError("Đăng nhập thất bại. Vui lòng kiểm tra lại email và mật khẩu.");
    }
  }

  return (
    <div className="animated-border rounded-2xl" style={{ position: "relative", zIndex: 0 }}>
      <div
        className="rounded-2xl p-10"
        style={{
          background: "rgba(255,255,255,0.72)",
          backdropFilter: "blur(24px)",
          WebkitBackdropFilter: "blur(24px)",
          boxShadow: "0 8px 32px rgba(22,49,94,0.08)",
        }}
      >
        {/* Error banner */}
        <Suspense fallback={null}>
          <ErrorBanner />
        </Suspense>

        {/* Card title */}
        <h2
          className="font-display font-semibold text-navy mb-2"
          style={{ fontSize: 30, letterSpacing: "-1px" }}
        >
          {showAlt ? "Alternative Login" : "Đăng nhập"}
        </h2>
        <p className="text-sm text-slate-500 mb-8">
          {showAlt
            ? "Đăng nhập bằng email và mật khẩu do Admin cấp."
            : "Sử dụng tài khoản Microsoft của công ty để đăng nhập."}
        </p>

        {/* Divider */}
        <div className="border-t border-border mb-8" />

        {showAlt ? (
          /* ── Alternative credentials form ── */
          <form onSubmit={handleAltSignIn} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-500 mb-1.5">Email</label>
              <input
                type="email"
                required
                autoFocus
                value={altEmail}
                onChange={(e) => setAltEmail(e.target.value)}
                placeholder="email@coteccons.vn"
                className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg bg-white text-slate-800 outline-none focus:border-turquoise focus:ring-2 focus:ring-turquoise/15 transition-all"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-500 mb-1.5">Mật khẩu</label>
              <input
                type="password"
                required
                value={altPassword}
                onChange={(e) => setAltPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg bg-white text-slate-800 outline-none focus:border-turquoise focus:ring-2 focus:ring-turquoise/15 transition-all"
              />
            </div>
            {altError && (
              <p className="text-xs text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{altError}</p>
            )}
            <button
              type="submit"
              disabled={altLoading}
              className="w-full flex items-center justify-center gap-2 py-3.5 rounded-xl font-semibold text-sm text-navy transition-all active:scale-[0.98] disabled:opacity-60 disabled:cursor-not-allowed"
              style={{ background: "#10CFC9" }}
            >
              {altLoading ? "Đang xác thực..." : "Đăng nhập"}
            </button>
            <button
              type="button"
              onClick={() => { setShowAlt(false); setAltError(""); setAltEmail(""); setAltPassword(""); }}
              className="w-full text-sm text-slate-500 hover:text-navy transition-colors"
            >
              ← Quay lại đăng nhập Microsoft
            </button>
          </form>
        ) : (
          /* ── Main Login options ── */
          <>
            {/* Primary: Microsoft SSO Button */}
            <div className="relative overflow-hidden rounded-xl" style={{ boxShadow: "0 4px 18px rgba(22,49,94,0.22)" }}>
              <button
                type="button"
                onClick={handleSsoSignIn}
                disabled={ssoLoading}
                aria-label="Đăng nhập Microsoft Azure AD"
                className="w-full flex items-center gap-3 px-5 py-4 bg-navy text-white font-semibold text-base transition-all duration-200 hover:bg-[#1a3a6e] focus-visible:outline-none disabled:opacity-60 disabled:cursor-not-allowed active:scale-[0.99]"
              >
                {ssoLoading ? (
                  <>
                    <svg aria-hidden="true" focusable="false" className="animate-spin h-5 w-5 flex-shrink-0" fill="none" viewBox="0 0 24 24">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                    </svg>
                    <span className="flex-1 text-center">Đang kết nối Microsoft...</span>
                  </>
                ) : (
                  <>
                    <svg aria-hidden="true" focusable="false" width="20" height="20" viewBox="0 0 21 21" fill="none" className="flex-shrink-0">
                      <rect x="1" y="1" width="9" height="9" fill="#F25022" />
                      <rect x="11" y="1" width="9" height="9" fill="#7FBA00" />
                      <rect x="1" y="11" width="9" height="9" fill="#00A4EF" />
                      <rect x="11" y="11" width="9" height="9" fill="#FFB900" />
                    </svg>
                    <span className="flex-1 text-left">Sign in with Microsoft</span>
                    <ArrowRight size={18} className="text-[#10CFC9] flex-shrink-0" />
                  </>
                )}
              </button>
              <div className="h-[3px] w-full" style={{ background: "#10CFC9" }} />
            </div>

            {/* Enterprise access divider */}
            <div className="flex items-center gap-3 my-6">
              <div className="flex-1 border-t border-slate-200" />
              <span className="text-[10px] font-semibold tracking-[0.18em] text-slate-400 uppercase">Enterprise Access</span>
              <div className="flex-1 border-t border-slate-200" />
            </div>

            {/* Alternative Admin Login button */}
            <button
              type="button"
              onClick={() => setShowAlt(true)}
              className="w-full flex items-center justify-center gap-2.5 py-3.5 rounded-xl border border-slate-200 bg-white/80 text-slate-500 font-medium text-sm hover:border-slate-300 hover:text-navy hover:bg-white transition-all active:scale-[0.98]"
              style={{ boxShadow: "0 1px 4px rgba(22,49,94,0.06)" }}
            >
              <KeyRound size={15} className="text-slate-400" />
              Alternative Admin Login
            </button>

            <p id="login-action-help" className="text-xs text-slate-600 text-center mt-5 leading-relaxed">
              Chỉ tài khoản nội bộ <span className="font-medium text-navy">@coteccons.vn</span> mới được phép đăng nhập.
              <br />Liên hệ IT nếu gặp sự cố.
            </p>

            <div className="border-t border-slate-100 mt-6 pt-5">
              <Link
                href="/"
                className="group flex items-center justify-between gap-3 px-4 py-3.5 rounded-xl transition-all duration-200 active:scale-[0.99]"
                style={{
                  background: "linear-gradient(135deg, #10CFC9 0%, #0ab5b0 100%)",
                  boxShadow: "0 4px 14px rgba(16,207,201,0.35)",
                }}
              >
                <div className="flex items-center gap-2.5">
                  <div className="flex-shrink-0 w-7 h-7 rounded-lg bg-white/20 flex items-center justify-center">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
                    </svg>
                  </div>
                  <div className="text-left">
                    <p className="text-sm font-semibold text-white leading-tight">Tạo yêu cầu hỗ trợ</p>
                    <p className="text-[11px] text-white/75 leading-tight mt-0.5">Không cần đăng nhập</p>
                  </div>
                </div>
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="flex-shrink-0 opacity-75 group-hover:opacity-100 group-hover:translate-x-0.5 transition-all" aria-hidden="true">
                  <path d="M5 12h14M13 6l6 6-6 6" />
                </svg>
              </Link>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

