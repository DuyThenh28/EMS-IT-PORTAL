"use client";
import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { signOut, useSession } from "next-auth/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTheme } from "@/components/providers/ThemeProvider";
import { useUniformMe } from "@/hooks/useUniform";
import { UNIFORM_HOME, isUniformOnlyHost } from "@/lib/uniform-only";
import {
  Sun, Moon, BookMarkedIcon,
  LayoutDashboard,
  InboxIcon,
  Building2,
  BookOpen,
  Route,
  CheckSquare,
  Settings,
  LogOut,
  MessageSquareMore,
  ShieldCheck,
  FileText,
  GitMerge,
  Bug,
  Server,
  CalendarDays,
  DoorOpen,
  Clock,
  Zap,
  BarChart2,
  MailCheck,
  Workflow,
  Users,
  Network,
  MoreHorizontal,
  Bot,
  Sparkles,
  Layers,
  Shirt,
  BarChart3,
  Plane,
  PenLine,
  type LucideIcon,
} from "lucide-react";

interface NavItem {
  href: string;
  icon: LucideIcon;
  label: string;
  short: string;
  roles: string[];
  /** Vai trò trong module đồng phục (uniform_role_assignments) cần có để thấy mục này. */
  uniform?: "HC" | "REPORTS" | "MANAGE" | "SETTINGS" | "GUIDE";
  /** Đường dẫn khác cũng tô sáng mục này (trang con của một mục gom). */
  activeFor?: string[];
  /** Tên riêng khi người xem là HC — HC TIẾP NHẬN yêu cầu, không tạo. */
  hcLabel?: string;
  hcShort?: string;
}

interface NavGroup {
  label: string;
  items: NavItem[];
}

const ALL_PORTAL_ROLES = ["USER", "AGENT", "IT", "ADMIN", "SECURITY", "DEPT_ADMIN", "ROOM_APPROVER", "APPROVER"];

const NAV_GROUPS: NavGroup[] = [
  {
    label: "Tổng quan",
    items: [
      { href: "/dashboard", icon: LayoutDashboard, label: "Bảng điều khiển", short: "Tổng quan", roles: ALL_PORTAL_ROLES },
    ],
  },
  {
    label: "Dịch vụ",
    items: [
      { href: "/it", icon: InboxIcon, label: "Yêu cầu hỗ trợ", short: "Yêu cầu", roles: ALL_PORTAL_ROLES },
      { href: "/booking", icon: DoorOpen, label: "Đặt phòng", short: "Đặt phòng", roles: ALL_PORTAL_ROLES },
      { href: "/stationery", icon: PenLine, label: "Văn phòng phẩm", short: "VPP", roles: ALL_PORTAL_ROLES },
      { href: "/business-trip", icon: Plane, label: "Công tác", short: "Công tác", roles: ALL_PORTAL_ROLES },
      { href: "/uniform/hub", icon: Shirt, label: "Đồng phục", short: "Đồng phục", roles: ALL_PORTAL_ROLES,
        activeFor: ["/uniform"] },
      { href: "/approvals/pending", icon: CheckSquare, label: "Phê duyệt", short: "Duyệt", roles: ALL_PORTAL_ROLES },
      // { href: "/knowledge", icon: BookOpen, label: "Tri thức IT", short: "Tri thức", roles: ALL_PORTAL_ROLES },
      { href: "/documents", icon: FileText, label: "Tài liệu", short: "Tài liệu", roles: ALL_PORTAL_ROLES },
      { href: "/catalog", icon: Layers, label: "Danh mục dịch vụ", short: "Catalog", roles: ALL_PORTAL_ROLES },
      //      { href: "/chatbot", icon: Bot, label: "AI Chatbot", short: "Chatbot", roles: ALL_PORTAL_ROLES },
    ],
  },
  {
    label: "ITSM",
    items: [
      { href: "/changes", icon: GitMerge, label: "Quản lý thay đổi", short: "Thay đổi", roles: ["AGENT", "IT", "ADMIN"] },
      { href: "/assets", icon: Server, label: "CMDB / Tài sản", short: "Tài sản", roles: ["IT", "ADMIN"] },
      { href: "/assets/transfers", icon: Server, label: "Phiếu chuyển tài sản", short: "Chuyển", roles: ["IT", "DEPT_ADMIN", "SECURITY", "ADMIN"] },
      { href: "/assets/employees", icon: Users, label: "Quản lý nhân viên", short: "NV", roles: ["IT", "ADMIN"] },
      // { href: "/assets/orgs", icon: Network, label: "Quản lý tổ chức", short: "Org", roles: ["IT", "ADMIN"] },
    ],
  },
  // {
  //   label: "Phòng ban",
  //   items: [
  //     { href: "/dept-admin/workflows", icon: Workflow, label: "Quy trình tự động", short: "Quy trình", roles: ["DEPT_ADMIN", "IT", "ADMIN"] },
  //     { href: "/dept-admin/sla-policies", icon: Clock, label: "SLA phòng ban", short: "SLA", roles: ["DEPT_ADMIN"] },
  //   ],
  // },
  // {
  //   label: "Vận hành",
  //   items: [
      // { href: "/workspaces", icon: Building2, label: "Không gian làm việc", short: "Phòng ban", roles: ["IT", "ADMIN"] },
  //     { href: "/journeys", icon: Route, label: "Hành trình nhân sự", short: "Hành trình", roles: ["IT", "ADMIN"] },
  //   ],
  // },
  // Đồng phục (Thy 17/11/2026): bỏ nhóm riêng 7 mục — gom thành MỘT mục "Đồng phục" trong nhóm Dịch vụ, mở trang
  // thẻ /uniform/hub (thẻ hiện theo quyền như thanh bên cũ). Mọi trang /uniform/… tô sáng mục này; mỗi trang con có
  // link "Đồng phục ›" trên TopBar để quay về trang thẻ.
  {
    label: "Hệ thống",
    items: [
      { href: "/admin/users", icon: ShieldCheck, label: "Quản trị người dùng", short: "Người dùng", roles: ["IT", "ADMIN"] },
      { href: "/admin/licenses", icon: BookMarkedIcon, label: "Quản lý License", short: "License", roles: ["IT", "ADMIN"] },
      { href: "/admin/sla-policies", icon: Clock, label: "SLA Policy", short: "SLA", roles: ["IT", "ADMIN"] },
      // { href: "/admin/automation-rules", icon: Zap, label: "Luật tự động", short: "Tự động", roles: ["IT", "ADMIN"] },
      // { href: "/admin/report-schedules", icon: BarChart2, label: "Báo cáo định kỳ", short: "Báo cáo", roles: ["IT", "ADMIN"] },
      //      { href: "/admin/chatbot", icon: Bot, label: "Webhook Admin", short: "Admin Chatbot", roles: ["IT", "ADMIN"] },
      // { href: "/admin/email-delivery-logs", icon: MailCheck, label: "Power Automate Monitor", short: "Mail", roles: ["IT", "ADMIN"] },
      { href: "/settings", icon: Settings, label: "Cài đặt", short: "Settings", roles: ALL_PORTAL_ROLES },
    ],
  },
];

const SIDEBAR_BG = "#16315E";
const SIDEBAR_DIVID = "#0f2549";
const EXACT_ONLY = new Set(["/dashboard", "/assets"]);
const ROLE_LABELS: Record<string, string> = {
  USER: "Người yêu cầu",
  AGENT: "Agent xử lý",
  IT: "IT Admin",
  ADMIN: "Quản trị viên",
  SECURITY: "Bảo vệ",
  DEPT_ADMIN: "Quản trị phòng ban",
  ROOM_APPROVER: "Người duyệt phòng",
  APPROVER: "Người phê duyệt",
};

export function Sidebar() {
  const pathnameRaw = usePathname();
  const pathname = pathnameRaw ?? "";
  const { data: session } = useSession();
  const { theme, toggle: toggleTheme } = useTheme();
  const role = String(session?.user?.role ?? "").trim().toUpperCase();
  const extraRoles: string[] = (session?.user as any)?.extraRoles ?? [];
  const name = session?.user?.name ?? "";
  const roleLabel = ROLE_LABELS[role] ?? role;
  const [mobileMoreOpen, setMobileMoreOpen] = useState(false);
  const moreButtonRef = useRef<HTMLButtonElement | null>(null);
  const overflowPanelRef = useRef<HTMLDivElement | null>(null);
  const firstOverflowLinkRef = useRef<HTMLAnchorElement | null>(null);
  const lastOverflowLinkRef = useRef<HTMLAnchorElement | null>(null);

  const initials = name.trim().split(/\s+/).filter(Boolean).map((n) => n[0]).join("").slice(0, 2).toUpperCase() || "?";

  // Chưa biết vai trò đồng phục thì ẩn mục cần vai trò đó — ẩn nhầm một nhịp còn hơn hiện nhầm.
  const { me: uniformMe } = useUniformMe();
  const uniformAllowed = (item: NavItem) => {
    if (!item.uniform) return true;
    if (item.uniform === "HC") return !!uniformMe?.isHc;
    if (item.uniform === "REPORTS") return !!uniformMe?.canViewReports;
    if (item.uniform === "SETTINGS" || item.uniform === "GUIDE") {
      const isCoreAdminOrIt = role === "ADMIN" || role === "IT" || extraRoles.includes("ADMIN") || extraRoles.includes("IT");
      const settings = isCoreAdminOrIt || !!uniformMe?.isHc || !!uniformMe?.canManageRoles || !!uniformMe?.roles?.includes("ADMIN");
      // Hướng dẫn: chỉ hiện khi KHÔNG thấy Thiết lập — người thấy Thiết lập đã có tab Hướng dẫn trong đó.
      return item.uniform === "SETTINGS" ? settings : !!uniformMe && !settings;
    }
    if (item.uniform === "MANAGE") {
      const isCoreAdminOrIt = role === "ADMIN" || role === "IT" || extraRoles.includes("ADMIN") || extraRoles.includes("IT");
      const isUniformAdminOrHc = !!uniformMe?.canManageRoles || !!uniformMe?.isHc || uniformMe?.roles?.includes("ADMIN") || uniformMe?.roles?.includes("HC");
      return isCoreAdminOrIt || isUniformAdminOrHc;
    }
    return true;
  };

  // Chế độ "chỉ Đồng phục" (lib/uniform-only.ts) — xét sau khi lên trình duyệt để HTML server và client khớp nhau.
  const [uniformOnly, setUniformOnly] = useState(false);
  useEffect(() => { setUniformOnly(isUniformOnlyHost(window.location.host)); }, []);

  const visibleGroups = NAV_GROUPS
    .map(g => ({
      ...g,
      items: g.items
        .filter(item =>
          (item.roles.includes(role) || extraRoles.some(er => item.roles.includes(er))) && uniformAllowed(item)
          && (!uniformOnly || item.href === UNIFORM_HOME))
        .map(item =>
          (uniformMe?.isHc || uniformMe?.isHcHead) && item.hcLabel
            ? { ...item, label: item.hcLabel, short: item.hcShort ?? item.short }
            : item),
    }))
    .filter(g => g.items.length > 0);

  // Flat list for mobile bottom nav
  const allVisible = visibleGroups.flatMap(g => g.items);

  // Chỉ tô MỤC KHỚP DÀI NHẤT: "/uniform/stock" khớp cả "/uniform" lẫn "/uniform/stock"
  // ⇒ chỉ "Kho đồng phục" được chọn. "/uniform/requests/…" không có mục riêng nên
  // vẫn rơi về "Yêu cầu đồng phục".
  const matches = (href: string) => pathname === href || (!EXACT_ONLY.has(href) && pathname.startsWith(href + "/"));
  const activeHref = allVisible
    .flatMap(i => [i.href, ...(i.activeFor ?? [])].filter(matches).map(m => ({ href: i.href, len: m.length })))
    .sort((a, b) => b.len - a.len)[0]?.href;
  const mobilePrimary = allVisible.slice(0, 2);
  const mobileOverflow = allVisible.slice(2);
  // Menu "Thêm" trên điện thoại GOM THEO NHÓM như sidebar (Thy 05/11/2026) — trước đây trải phẳng 2 cột nên các mục
  // Đồng phục bị rã ra giữa ITSM / Hệ thống. Trong nhóm Đồng phục bỏ chữ "đồng phục" lặp lại cho vừa một dòng.
  const primaryHrefs = new Set(mobilePrimary.map(i => i.href));
  const mobileOverflowGroups = visibleGroups
    .map(g => ({
      label: g.label,
      items: g.items
        .filter(i => !primaryHrefs.has(i.href))
        .map(i => (g.label === "Đồng phục" ? { ...i, label: i.label.replace(/\s*đồng phục$/i, "") } : i)),
    }))
    .filter(g => g.items.length > 0);
  const visibleMobileSlots = mobilePrimary.length + (mobileOverflow.length > 0 ? 1 : 0) + 1;
  const mobileColumnCount = Math.max(1, visibleMobileSlots);

  function openMobileMore() {
    setMobileMoreOpen(true);
    queueMicrotask(() => (firstOverflowLinkRef.current ?? overflowPanelRef.current)?.focus());
  }

  const closeMobileMore = useCallback((returnFocus = false) => {
    setMobileMoreOpen(false);
    if (returnFocus) queueMicrotask(() => moreButtonRef.current?.focus());
  }, []);

  function handleMobileMoreKeyDown(event: React.KeyboardEvent) {
    if (!mobileMoreOpen) return;
    if (event.key === "Escape") {
      event.preventDefault();
      closeMobileMore(true);
      return;
    }
    if (event.key !== "Tab") return;

    const overflowLinks = Array.from(
      overflowPanelRef.current?.querySelectorAll<HTMLElement>("a[href], button:not([disabled]), [tabindex]:not([tabindex='-1'])") ?? []
    ).filter((item) => item.tabIndex >= 0);
    const items = [moreButtonRef.current, ...overflowLinks].filter((item): item is HTMLElement => Boolean(item));
    const first = items[0];
    const last = items[items.length - 1];
    if (!first || !last) return;

    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    } else if (!items.includes(document.activeElement as HTMLElement)) {
      event.preventDefault();
      first.focus();
    }
  }

  useEffect(() => {
    if (!mobileMoreOpen) return;
    function onPointerDown(event: PointerEvent) {
      const target = event.target as Node;
      if (overflowPanelRef.current?.contains(target) || moreButtonRef.current?.contains(target)) return;
      closeMobileMore();
    }
    function onFocusIn(event: FocusEvent) {
      const target = event.target as Node;
      if (overflowPanelRef.current?.contains(target) || moreButtonRef.current?.contains(target)) return;
      closeMobileMore();
    }
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("focusin", onFocusIn);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("focusin", onFocusIn);
    };
  }, [closeMobileMore, mobileMoreOpen]);

  return (
    <>
      {/* ── Mobile nav ─────────────────────────────────────────────── */}
      <nav
        aria-label="Điều hướng chính"
        className="order-last flex md:hidden flex-row flex-shrink-0 w-full z-50"
        style={{ background: "#FFFFFF", borderTop: "1px solid #94A3B8" }}
      >
        <div
          className="grid w-full items-stretch overflow-hidden"
          style={{ gridTemplateColumns: `repeat(${mobileColumnCount}, minmax(64px, 1fr))` }}
        >
          {mobilePrimary.map((item) => {
            const isActive = item.href === activeHref;
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={isActive ? "page" : undefined}
                className={[
                  "relative flex min-w-[44px] flex-col items-center justify-center gap-0.5 py-2 px-1 min-h-11 transition-colors",
                  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#16315E] focus-visible:ring-offset-2 focus-visible:ring-offset-white",
                  isActive ? "my-1 rounded-lg bg-app text-[#16315E] font-bold" : "text-main",
                ].join(" ")}
              >
                {isActive && (
                  <span className="absolute top-0 left-1/2 -translate-x-1/2 w-8 h-[2px] rounded-b-full bg-[#16315E]" />
                )}
                <item.icon size={18} strokeWidth={isActive ? 2.5 : 1.8} aria-hidden="true" focusable="false" />
                <span className="max-w-20 text-center text-xs font-semibold leading-tight">
                  {item.short}
                  <span className="sr-only"> - {item.label}</span>
                </span>
              </Link>
            );
          })}
          {mobileOverflow.length > 0 && (
            <button
              type="button"
              ref={moreButtonRef}
              onKeyDown={handleMobileMoreKeyDown}
              onClick={() => {
                if (mobileMoreOpen) {
                  closeMobileMore(true);
                } else {
                  openMobileMore();
                }
              }}
              aria-expanded={mobileMoreOpen}
              aria-controls="mobile-more-nav"
              aria-label={mobileMoreOpen ? "Đóng menu điều hướng bổ sung" : "Mở menu điều hướng bổ sung"}
              className={[
                "relative flex min-w-[44px] flex-col items-center justify-center gap-0.5 py-2 px-1 min-h-11 transition-colors",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#16315E] focus-visible:ring-offset-2 focus-visible:ring-offset-white",
                mobileMoreOpen ? "my-1 rounded-lg bg-app text-[#16315E] font-bold" : "text-main",
              ].join(" ")}
            >
              <MoreHorizontal size={18} aria-hidden="true" focusable="false" />
              <span className="max-w-20 text-center text-xs font-semibold leading-tight">Thêm</span>
            </button>
          )}

          {/* User avatar / logout */}
          <button
            type="button"
            onClick={async () => {
              const isLocal = typeof window !== "undefined" && (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1" || window.location.hostname.startsWith("192.168."));
              const data = await signOut({ redirect: false, callbackUrl: "/login" });
              if (isLocal) {
                window.location.href = `${window.location.origin}/login`;
              } else if (data?.url) {
                window.location.href = data.url;
              } else {
                window.location.href = "/login";
              }
            }}
            aria-label={`Thoát tài khoản ${name || "hiện tại"}`}
            className="relative flex min-w-[44px] flex-col items-center justify-center gap-0.5 py-2 px-1 min-h-11 text-main focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#16315E] focus-visible:ring-offset-2 focus-visible:ring-offset-white"
          >
            <div aria-hidden="true" className="w-6 h-6 rounded-md flex items-center justify-center text-[10px] font-bold bg-[#16315E] text-white">
              {initials}
            </div>
            <span className="text-xs font-semibold leading-tight">
              Đăng xuất
            </span>
          </button>
          {mobileMoreOpen && (
            <div
              id="mobile-more-nav"
              ref={overflowPanelRef}
              tabIndex={-1}
              onKeyDown={handleMobileMoreKeyDown}
              className="max-h-[70vh] overflow-y-auto border-t border-border px-2 pb-2 shadow-[0_-12px_24px_rgba(15,23,42,0.08)]"
              style={{ gridColumn: "1 / -1" }}
            >
              {mobileOverflowGroups.map((group, gi) => (
                <section key={group.label} aria-label={group.label} className={gi > 0 ? "mt-1 border-t border-border/70" : ""}>
                  <h3 className="px-3 pb-1 pt-2.5 text-[11px] font-semibold uppercase tracking-wide text-muted">{group.label}</h3>
                  <div className="grid grid-cols-2 gap-1">
                    {group.items.map((item) => {
                      const isActive = item.href === activeHref;
                      const index = mobileOverflow.findIndex(o => o.href === item.href);
                      return (
                        <Link
                          key={item.href}
                          ref={(node) => {
                            if (index === 0) firstOverflowLinkRef.current = node;
                            if (index === mobileOverflow.length - 1) lastOverflowLinkRef.current = node;
                          }}
                          href={item.href}
                          aria-label={item.label}
                          aria-current={isActive ? "page" : undefined}
                          onClick={() => closeMobileMore(true)}
                          className={[
                            "flex min-h-11 min-w-0 items-center gap-2 rounded-lg px-3 text-[13px] font-semibold leading-tight",
                            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#16315E] focus-visible:ring-offset-2 focus-visible:ring-offset-white",
                            isActive ? "bg-[#16315E] text-white" : "text-main hover:bg-app",
                          ].join(" ")}
                        >
                          <item.icon size={16} className="shrink-0" aria-hidden="true" focusable="false" />
                          <span className="min-w-0">{item.label}</span>
                        </Link>
                      );
                    })}
                  </div>
                </section>
              ))}
            </div>
          )}
        </div>
      </nav>

      {/* ── Desktop sidebar ─────────────────────────────────────────── */}
      <aside
        className="relative hidden md:flex flex-col flex-shrink-0 h-full z-50 order-first overflow-hidden group/sidebar
                   w-14 hover:w-56 transition-[width] duration-200 ease-in-out"
        style={{ background: SIDEBAR_BG, borderRight: `1px solid ${SIDEBAR_DIVID}` }}
      >
        {/* Logo mark */}
        <div
          className="flex h-14 items-center flex-shrink-0 border-b"
          style={{ borderColor: SIDEBAR_DIVID }}
        >
          <span className="sr-only">COTECCONS EMS Portal</span>
          <div className="w-14 flex-shrink-0 flex items-center justify-center">
            <div className="w-9 h-9 rounded-lg bg-white flex items-center justify-center flex-shrink-0 p-1">
              <Image src="/logo-coteccons.png" alt="Coteccons" width={32} height={32} className="object-contain" />
            </div>
          </div>
          <div className="min-w-0 flex-1 pr-3 flex items-center justify-between opacity-0 group-hover/sidebar:opacity-100 transition-opacity duration-150">
            <div className="text-[10px] font-semibold tracking-[0.24em] text-muted whitespace-nowrap font-mono">EMS PORTAL</div>
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === "dark" ? "Chuyển sang giao diện sáng" : "Chuyển sang giao diện tối"}
              title={theme === "dark" ? "Giao diện sáng" : "Giao diện tối"}
              className="p-1 rounded text-turquoise hover:bg-white/10 transition-colors duration-100 pointer-events-none group-hover/sidebar:pointer-events-auto"
            >
              {theme === "dark" ? <Sun size={17} aria-hidden="true" /> : <Moon size={17} aria-hidden="true" />}
            </button>
          </div>
        </div>

        {/* Nav groups */}
        <nav aria-label="Điều hướng chính" className="sidebar-scrollbar flex-1 flex flex-col py-2 overflow-y-auto">
          {visibleGroups.map((group) => (
            <div key={group.label} className="mb-1">
              <div className="h-5 flex items-end px-4 pb-1 overflow-hidden">
                <span className="text-[10px] font-semibold uppercase tracking-[0.18em] text-turquoise whitespace-nowrap select-none
                                 opacity-0 group-hover/sidebar:opacity-100 transition-opacity duration-150">
                  {group.label}
                </span>
              </div>

              {group.items.map((item) => {
                const isActive = item.href === activeHref;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={isActive ? "page" : undefined}
                    aria-label={item.label}
                    title={item.label}
                    className={[
                      "relative flex items-center h-10 rounded mx-2 mb-0.5 transition-colors duration-100 overflow-hidden",
                      isActive
                        ? "text-white bg-turquoise/20"
                        : "text-white/70 hover:bg-surface/[0.07] hover:text-white",
                    ].join(" ")}
                  >
                    {isActive && (
                      <span className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-r bg-turquoise" />
                    )}
                    <span className="w-10 flex-shrink-0 flex items-center justify-center">
                      <item.icon size={17} aria-hidden="true" focusable="false" />
                    </span>
                    <span className="text-[13px] font-medium whitespace-nowrap pr-3
                                     opacity-0 group-hover/sidebar:opacity-100 transition-opacity duration-150">
                      {item.label}
                    </span>
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>

        {/* AskCTD widget */}
        <div
          className="flex-shrink-0 border-t"
          style={{ borderColor: SIDEBAR_DIVID }}
        >
          <div className="mx-2 my-2 flex flex-col gap-2">
            <a
              href="https://teams.microsoft.com/l/chat/0/0?users=askctd@coteccons.vn"
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Mở Microsoft Teams chat với askctd@coteccons.vn (mở tab mới)"
              title="Chat AskCTD"
              className="relative flex items-center h-9 rounded transition-colors duration-100 overflow-hidden text-turquoise bg-turquoise/10 hover:bg-turquoise/20"
            >
              <span className="w-10 flex-shrink-0 flex items-center justify-center">
                <MessageSquareMore size={16} aria-hidden="true" focusable="false" />
              </span>
              <span className="text-[12px] font-semibold whitespace-nowrap pr-3
                               opacity-0 group-hover/sidebar:opacity-100 transition-opacity duration-150">
                Chat AskCTD <span className="sr-only">trên Microsoft Teams (mở tab mới)</span>
              </span>
            </a>
          </div>
        </div>

        {/* User + logout */}
        <div
          className="flex-shrink-0 border-t pb-3 pt-3"
          style={{ borderColor: SIDEBAR_DIVID }}
        >
          <div className="flex items-center h-10 mx-2">
            <span className="w-10 flex-shrink-0 flex items-center justify-center">
              <div className="w-7 h-7 rounded-md bg-turquoise flex items-center justify-center text-[11px] font-bold text-black flex-shrink-0">
                {initials}
              </div>
            </span>
            <div
              className="min-w-0 flex-1 flex items-center justify-between pr-1
                         opacity-0 group-hover/sidebar:opacity-100 transition-opacity duration-150"
              aria-label={`${name || "Người dùng hiện tại"} - ${roleLabel}`}
            >
              <div className="min-w-0 max-w-[7rem]" title={`${name || "Người dùng hiện tại"} - ${roleLabel}`}>
                <div className="text-sm font-semibold text-white whitespace-nowrap truncate leading-tight">{name}</div>
                <div className="text-[11px] font-medium text-muted whitespace-nowrap truncate">{roleLabel}</div>
              </div>
              <button
                type="button"
                onClick={async () => {
                  const isLocal = typeof window !== "undefined" && (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1" || window.location.hostname.startsWith("192.168."));
                  const data = await signOut({ redirect: false, callbackUrl: "/login" });
                  if (isLocal) {
                    window.location.href = `${window.location.origin}/login`;
                  } else if (data?.url) {
                    window.location.href = data.url;
                  } else {
                    window.location.href = "/login";
                  }
                }}
                aria-label={`Thoát tài khoản ${name || "hiện tại"}`}
                title="Đăng xuất"
                className="inline-flex items-center gap-1 rounded px-1.5 py-1 text-white transition-colors flex-shrink-0 hover:text-red-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-turquoise focus-visible:ring-offset-2 focus-visible:ring-offset-[#061226]"
              >
                <LogOut size={14} aria-hidden="true" focusable="false" />
                <span className="text-[11px] font-semibold">Thoát</span>
              </button>
            </div>
          </div>
        </div>
      </aside>
    </>
  );
}
