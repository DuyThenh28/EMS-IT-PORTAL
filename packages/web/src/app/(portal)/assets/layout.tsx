"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useSession } from "next-auth/react";
import { cn } from "@/lib/utils";

// Tab bar chỉ dành cho CMDB — employees/orgs có giao diện riêng
const CMDB_TABS = [
  { href: "/assets",           label: "Kho tài sản",  exact: true  },
  { href: "/assets/transfers", label: "Phiếu chuyển", exact: false },
  { href: "/assets/sync",      label: "Đồng bộ PA",   exact: false, adminOnly: true },
];

const CMDB_PATHS = ["/assets", "/assets/transfers", "/assets/sync"];

export default function AssetsLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { data: session } = useSession();
  const role = (session?.user as any)?.role;
  const isAdmin = role === "ADMIN" || role === "IT";
  const isSecurity = role === "SECURITY";

  // Chỉ hiện tab bar khi đang ở CMDB, không hiện khi ở employees/orgs
  const path = pathname ?? "";
  const isCmdb = CMDB_PATHS.some((p) =>
    p === "/assets" ? path === "/assets" : path === p || path.startsWith(p + "/")
  );

  const visibleTabs = CMDB_TABS.filter((t) =>
    isSecurity ? t.href === "/assets/transfers" : !t.adminOnly || isAdmin
  );

  if (!isCmdb) {
    return <div className="flex-1 overflow-hidden h-full">{children}</div>;
  }

  return (
    <div className="flex flex-col h-full">
      <div className="bg-surface border-b border-border px-5 flex gap-0.5">
        {visibleTabs.map((tab) => {
          const active = tab.exact ? path === tab.href : path === tab.href || path.startsWith(tab.href + "/");
          return (
            <Link
              key={tab.href}
              href={tab.href}
              className={cn(
                "px-4 py-3 text-[13px] font-medium border-b-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#10CFC9] focus-visible:ring-offset-2 focus-visible:ring-offset-surface",
                active
                  ? "border-[#10CFC9] text-[#10CFC9]"
                  : "border-transparent text-muted hover:text-main hover:border-border"
              )}
            >
              {tab.label}
            </Link>
          );
        })}
      </div>
      <div className="flex-1 overflow-hidden">
        {children}
      </div>
    </div>
  );
}
