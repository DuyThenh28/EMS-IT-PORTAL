"use client";
import { useEffect, useRef } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronRight } from "lucide-react";
import { useSession } from "next-auth/react";
import { getInitials } from "@/lib/utils";

const ROLE_LABELS: Record<string, string> = {
  USER:       "Người yêu cầu",
  AGENT:      "Agent xử lý",
  IT:         "IT Admin",
  ADMIN:      "Quản trị viên",
  SECURITY:   "Bảo vệ",
  DEPT_ADMIN: "Quản trị phòng ban",
};

interface TopBarProps {
  title: string;
  children?: React.ReactNode;
  headingLevel?: 1 | 2;
  subtitle?: React.ReactNode;
}

export function TopBar({ title, children, headingLevel = 1, subtitle }: TopBarProps) {
  const { data: session } = useSession();
  const user = session?.user;
  const roleLabel = ROLE_LABELS[(user?.role || "USER").toUpperCase()] ?? "Nhân viên";
  const Heading = headingLevel === 1 ? "h1" : "h2";
  // Đồng phục gom về một mục thanh bên (Thy 17/11/2026) ⇒ trang con có link "Đồng phục ›" quay về trang thẻ.
  const pathname = usePathname() ?? "";
  const uniformCrumb = (pathname === "/uniform" || pathname.startsWith("/uniform/")) && pathname !== "/uniform/hub";
  const ref = useRef<HTMLElement>(null);

  // Thanh tiêu đề dính trên cùng khi cuộn (Thy 02/11/2026, mọi trang). Chiều cao đổi khi xuống dòng ở màn hẹp
  // ⇒ ghi vào --topbar-h để hàng tab ngay dưới (vd SettingsTabs) dính sát bên dưới, không đè nhau.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const root = document.documentElement;
    // Điện thoại: thanh KHÔNG dính (trôi theo trang) ⇒ hàng dính bên dưới bám sát mép trên (0px).
    const ro = new ResizeObserver(() => root.style.setProperty("--topbar-h", window.innerWidth < 768 ? "0px" : `${el.offsetHeight}px`));
    ro.observe(el);
    return () => {
      ro.disconnect();
      root.style.removeProperty("--topbar-h");
    };
  }, []);

  return (
    <header
      ref={ref}
      // Nền đặc, KHÔNG backdrop-blur: backdrop-filter biến header thành khung chứa của mọi phần tử `fixed` bên trong
      // ⇒ ngăn hồ sơ / hộp thoại mở từ ô tra nhân viên trên thanh bị cắt còn đúng chiều cao thanh (02/11/2026).
      className="relative top-0 z-30 flex flex-wrap items-center justify-between gap-x-3 gap-y-2.5 px-4 pt-3.5 pb-3 md:sticky md:px-6 md:py-3.5 border-b border-border bg-surface flex-shrink-0"
    >
      {/*
        Điện thoại (Thy 05/11/2026): tiêu đề phụ (FY, phạm vi…) nằm CÙNG HÀNG nếu đủ chỗ; tiêu đề dài thì
        nhãn phụ tự xuống dòng dưới — không ép luôn luôn xuống dòng.
      */}
      <div className="flex min-w-0 max-w-full flex-wrap items-center gap-x-2.5 gap-y-1 md:flex-nowrap md:gap-x-3">
        {uniformCrumb && (
          <Link href="/uniform/hub" className="inline-flex shrink-0 items-center gap-0.5 text-sm text-muted hover:text-turquoise-dark md:text-[0.95rem]">
            Đồng phục
            <ChevronRight size={15} className="text-muted/70" aria-hidden />
          </Link>
        )}
        <Heading
          className="max-w-full truncate font-display text-lg font-semibold text-main md:text-[1.05rem]"
          style={{ letterSpacing: "-0.015em" }}
        >
          {title}
        </Heading>
        {typeof subtitle === "string" ? <span className="text-sm text-muted md:text-base md:text-main">{subtitle}</span> : subtitle}
      </div>
      {/* Điện thoại: các nút tự xuống dòng, canh trái, đủ chữ (Thy 05/11/2026 — không vuốt ngang, không cắt chữ). */}
      {/* Máy tính (Thy 09/11/2026): nhóm nút GIÃN hết phần còn lại (grow, basis auto ⇒ vẫn xuống dòng nguyên khối khi thiếu chỗ),
          nút dồn phải — hàng thứ hai không còn bị hụt một khoảng trống bên phải. */}
      <div className="flex flex-wrap items-center gap-2 max-md:w-full max-md:empty:hidden md:grow md:justify-end">
        {children}

        {user && (
          <div
            className="flex items-center gap-2.5 max-md:hidden"
            role="group"
            aria-label={`Thông tin người dùng: ${user.name || user.email || "Người dùng"}, ${roleLabel}`}
          >
            <div className="text-right hidden sm:block">
              <p className="text-sm font-medium text-main leading-tight">{user.name || user.email || "Người dùng"}</p>
              <p className="text-xs text-muted">{roleLabel}</p>
            </div>
            <div className="w-8 h-8 rounded-lg bg-navy dark:bg-turquoise flex items-center justify-center text-white dark:text-navy text-xs font-bold flex-shrink-0">
              {getInitials(user.name || user.email || "U")}
            </div>
          </div>
        )}
      </div>
    </header>
  );
}
