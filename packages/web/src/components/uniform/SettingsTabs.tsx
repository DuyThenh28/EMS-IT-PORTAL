"use client";
/**
 * THIẾT LẬP ĐỒNG PHỤC — thanh tab chung cho 4 trang ít dùng (30/09/2026):
 * Phân quyền · Định mức · Danh mục vật phẩm · Nhật ký thay đổi (23/11/2026: Phân quyền lên đầu).
 * 28/10/2026: thêm Hướng dẫn sử dụng — ai thấy Thiết lập thì xem ở đây; người khác có mục riêng ở menu trái.
 * Menu trái chỉ còn MỘT mục "Thiết lập đồng phục"; mỗi trang vẫn giữ đường dẫn
 * riêng (link cũ, email, bookmark không vỡ) và đặt thanh này ngay dưới tiêu đề.
 * Tab nào người xem không có quyền thì ẩn — API và từng trang vẫn tự gác quyền.
 */
import { useEffect, useRef } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useSession } from "next-auth/react";
import { BookOpen, FileText, History, ScrollText, Tags, UserCheck, type LucideIcon } from "lucide-react";
import { useUniformMe } from "@/hooks/useUniform";
import { cn } from "@/lib/utils";

// short: nhãn trên điện thoại (Thy 05/11/2026) — 3 ô một hàng, mỗi ô một dòng.
export const SETTINGS_TABS: { href: string; label: string; short: string; icon: LucideIcon; need: "HC" | "MANAGE" | "ADMIN" }[] = [
  // 23/11/2026: Phân quyền lên ĐẦU — dùng nhiều nhất; menu trái "Thiết lập đồng phục" mở thẳng tab này.
  { href: "/uniform/permissions", label: "Phân quyền", short: "Phân quyền", icon: UserCheck, need: "MANAGE" },
  { href: "/uniform/policies", label: "Định mức", short: "Định mức", icon: ScrollText, need: "HC" },
  { href: "/uniform/catalog", label: "Danh mục vật phẩm", short: "Vật phẩm", icon: Tags, need: "HC" },
  // 29/10/2026: HC tải chính sách cấp phát, bảng size…; 02/11/2026: ai thấy Thiết lập đều xem được ở đây (nút sửa chỉ HC).
  { href: "/uniform/documents", label: "Chính sách & quy định", short: "Quy định", icon: FileText, need: "MANAGE" },
  // 05/10/2026: chỉ Admin — Hành chính không thấy tab này.
  { href: "/uniform/audit", label: "Nhật ký thay đổi", short: "Nhật ký", icon: History, need: "ADMIN" },
  { href: "/uniform/guide", label: "Hướng dẫn sử dụng", short: "Hướng dẫn", icon: BookOpen, need: "MANAGE" },
];

/** Quyền xem từng nhóm tab — cùng quy tắc với UniformAccessGuard. */
export function useUniformSettingsAccess() {
  const { data: session } = useSession();
  const { me, isLoading } = useUniformMe();
  const role = String(session?.user?.role ?? "").trim().toUpperCase();
  const extraRoles: string[] = (session?.user as { extraRoles?: string[] } | undefined)?.extraRoles ?? [];
  const coreAdmin = role === "ADMIN" || role === "IT" || extraRoles.includes("ADMIN") || extraRoles.includes("IT");
  const hc = !!me?.isHc;
  const manage = coreAdmin || hc || !!me?.canManageRoles || !!me?.roles?.includes("ADMIN");
  const admin = coreAdmin || !!me?.roles?.includes("ADMIN");
  return { hc, manage, admin, isLoading };
}

export function SettingsTabs() {
  const pathname = usePathname();
  const { hc, manage, admin } = useUniformSettingsAccess();
  const tabs = SETTINGS_TABS.filter((t) => (t.need === "HC" ? hc : t.need === "ADMIN" ? admin : manage));
  const ref = useRef<HTMLElement>(null);
  const shown = tabs.length > 1;
  // Chiều cao hàng tab ⇒ --subnav-h: phần dính khác của trang (mục lục Hướng dẫn) nằm dưới cả TopBar lẫn hàng tab.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const root = document.documentElement;
    // Điện thoại: hàng tab không dính (lưới 2 hàng) ⇒ không chiếm chỗ của phần dính bên dưới.
    const ro = new ResizeObserver(() =>
      root.style.setProperty("--subnav-h", getComputedStyle(el).position === "sticky" ? `${el.offsetHeight}px` : "0px"),
    );
    ro.observe(el);
    return () => {
      ro.disconnect();
      root.style.removeProperty("--subnav-h");
    };
  }, [shown]);
  if (!shown) return null;

  return (
    // Dính ngay dưới thanh tiêu đề khi cuộn (--topbar-h do TopBar ghi).
    // Điện thoại (Thy 05/11/2026): không cuộn ngang — lưới 3 ô (nhãn ngắn, một dòng), không dính để đầu trang gọn.
    <nav ref={ref} aria-label="Thiết lập đồng phục" className="sticky z-20 border-b border-border bg-surface px-6 max-md:static max-md:px-3 max-md:py-2" style={{ top: "var(--topbar-h, 0px)" }}>
      <div className="flex gap-1 overflow-x-auto max-md:grid max-md:grid-cols-3 max-md:gap-1.5 max-md:overflow-visible">
        {tabs.map((t) => {
          const active = pathname === t.href || pathname.startsWith(t.href + "/");
          const Icon = t.icon;
          return (
            <Link
              key={t.href}
              href={t.href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "inline-flex items-center gap-1.5 whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-medium transition-colors",
                "max-md:h-9 max-md:min-w-0 max-md:justify-center max-md:gap-1 max-md:rounded-lg max-md:border max-md:px-1.5 max-md:py-0 max-md:text-[13px]",
                active
                  ? "border-turquoise text-main max-md:border-navy/40 max-md:bg-navy/5 dark:max-md:border-white/40"
                  : "border-transparent text-muted hover:text-main max-md:border-border",
              )}
            >
              <Icon size={15} className="shrink-0 max-md:h-3.5 max-md:w-3.5 max-[379px]:hidden" />
              <span className="md:hidden min-w-0 truncate">{t.short}</span>
              <span className="max-md:hidden">{t.label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
