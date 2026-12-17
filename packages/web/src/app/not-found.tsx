import Link from "next/link";

export default function NotFound() {
  return (
    <div className="min-h-screen bg-off-white flex flex-col items-center justify-center px-4 text-center">
      <div
        className="w-16 h-16 rounded-2xl flex items-center justify-center mb-6"
        style={{ background: "#16315E" }}
      >
        <span className="font-display font-bold text-turquoise text-2xl">C</span>
      </div>
      <h1
        className="font-display font-bold text-navy mb-2 tabular"
        style={{ fontSize: "clamp(3rem, 10vw, 6rem)", letterSpacing: "-0.04em", lineHeight: 1 }}
      >
        404
      </h1>
      <p className="text-slate-500 mb-8 max-w-sm break-words">
        Trang này không tồn tại hoặc đã bị di chuyển.
      </p>
      <div className="flex gap-3">
        <Link
          href="/"
          className="px-5 py-2.5 rounded-lg text-sm font-medium text-navy transition-all duration-200 active:scale-[0.98]"
          style={{ background: "#10CFC9", boxShadow: "0 2px 8px rgba(16,207,201,0.25)" }}
        >
          Về trang chủ
        </Link>
        <Link
          href="/login"
          className="px-5 py-2.5 rounded-lg text-sm font-medium text-slate-600 bg-white border border-border transition-all duration-200 hover:bg-slate-50 active:scale-[0.98]"
        >
          Đăng nhập IT
        </Link>
      </div>
    </div>
  );
}
