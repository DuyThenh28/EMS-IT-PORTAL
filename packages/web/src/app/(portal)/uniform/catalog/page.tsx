"use client";
/**
 * DANH MỤC ĐỒNG PHỤC — HC tự quản:
 *   · Vật phẩm & size: tên, giới tính áp dụng, khối tick sẵn, size, bảng số đo
 *   · Nhân sự Mắt Bão: khai tay người thuê ngoài (không có trên Workday)
 */
import { useState } from "react";
import { TopBar } from "@/components/layout/TopBar";
import { SettingsTabs } from "@/components/uniform/SettingsTabs";
import { UniformAccessGuard } from "@/components/uniform/UniformAccessGuard";
import { CatalogItems } from "@/components/uniform/CatalogItems";
import { ExternalEmployees } from "@/components/uniform/ExternalEmployees";
import { cn } from "@/lib/utils";

const TABS = [
  { key: "items", label: "Vật phẩm & size" },
  { key: "matbao", label: "Nhân sự Mắt Bão" },
] as const;

export default function UniformCatalogPage() {
  return (
    <UniformAccessGuard need="HC" title="Danh mục vật phẩm">
      <UniformCatalogContent />
    </UniformAccessGuard>
  );
}

function UniformCatalogContent() {
  const [tab, setTab] = useState<(typeof TABS)[number]["key"]>("items");
  return (
    <>
      <TopBar title="Thiết lập đồng phục" />
      <SettingsTabs />
      {/* Điện thoại (Thy 05/11/2026): lề p-3, hai tab chia đôi bề ngang. */}
      <div className="p-6 space-y-4 max-md:p-3">
        <div className="inline-flex rounded-lg border border-border bg-app p-0.5 text-sm max-md:grid max-md:w-full max-md:grid-cols-2">
          {TABS.map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setTab(t.key)}
              className={cn(
                "whitespace-nowrap rounded-md px-3 py-1.5 font-medium transition-colors",
                tab === t.key ? "bg-surface text-main shadow-sm" : "text-muted hover:text-main",
              )}
            >
              {t.label}
            </button>
          ))}
        </div>
        {tab === "items" ? <CatalogItems /> : <ExternalEmployees />}
      </div>
    </>
  );
}
