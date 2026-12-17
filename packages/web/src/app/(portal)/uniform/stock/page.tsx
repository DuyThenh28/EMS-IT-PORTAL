"use client";
/**
 * KHO & BÁO CÁO (Thy 20/10/2026) — gộp trang Kho đồng phục và Báo cáo đồng phục.
 *
 * Trước đây số tồn nằm ở HAI trang (Kho + tab "Tồn kho" của Báo cáo). Giờ một trang, một bộ chọn năm
 * tài chính cho cả 2 tab. Cấp phát sinh là trang riêng (/uniform/extra) — Thy 20/10/2026.
 *   Tồn kho        HC: nhập kho / nhận lại + tồn theo size · Quản lý: bảng tồn chỉ xem. Tải Excel tồn kho.
 *   Xuất hàng      báo cáo cấp phát theo đơn vị, lọc CTD/UNC, tải Excel xuất hàng.
 * Đường dẫn cũ /uniform/reports tự chuyển sang tab Xuất hàng (?tab=issuance).
 */
import { Suspense, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Boxes, Truck, type LucideIcon } from "lucide-react";
import { TopBar } from "@/components/layout/TopBar";
import { Spinner } from "@/components/ui/Spinner";
import { UniformAccessGuard } from "@/components/uniform/UniformAccessGuard";
import { CompanySwitcher } from "@/components/uniform/CompanySwitcher";
import { FiscalYearPicker, effectiveFiscalYears, fiscalYearOptions } from "@/components/uniform/FiscalYearPicker";
import { StockTab } from "@/components/uniform/warehouse/StockTab";
import { IssuanceReport, StockReport } from "@/components/uniform/warehouse/ReportTabs";
import { useFiscalStock, useUniformMe } from "@/hooks/useUniform";
import { cn } from "@/lib/utils";

type Tab = "stock" | "issuance";
const TABS: { key: Tab; label: string; icon: LucideIcon }[] = [
  { key: "stock", label: "Tồn kho", icon: Boxes },
  { key: "issuance", label: "Xuất hàng", icon: Truck },
];

export default function UniformWarehousePage() {
  return (
    <UniformAccessGuard need="REPORTS" title="Kho & báo cáo">
      <Suspense fallback={<div className="flex justify-center p-16"><Spinner /></div>}>
        <WarehouseContent />
      </Suspense>
    </UniformAccessGuard>
  );
}

function WarehouseContent() {
  const router = useRouter();
  const params = useSearchParams();
  const raw = params.get("tab");
  const tab: Tab = raw === "issuance" ? raw : "stock";
  const setTab = (t: Tab) => router.replace(t === "stock" ? "/uniform/stock" : `/uniform/stock?tab=${t}`, { scroll: false });
  const { me } = useUniformMe();
  const isHc = !!me?.isHc;

  // [] = năm tài chính hiện tại (API tự chọn). Nhiều năm = một kỳ liền (03/10/2026). Chung cho 3 tab.
  const [fyYears, setFyYears] = useState<number[]>([]);
  const [currentFy, setCurrentFy] = useState<number | null>(null);
  const { report: stock, isLoading: loadingStock } = useFiscalStock(fyYears.length ? fyYears : undefined);
  useEffect(() => {
    if (fyYears.length === 0 && stock) setCurrentFy(stock.fiscalYear);
  }, [fyYears, stock]);
  const selectedYears = useMemo(() => effectiveFiscalYears(fyYears, currentFy), [fyYears, currentFy]);
  const fyOptions = useMemo(() => fiscalYearOptions(currentFy, stock?.firstFiscalYear), [currentFy, stock?.firstFiscalYear]);
  const stockFresh = stock && (stock.fiscalYears ?? [stock.fiscalYear]).join(",") === selectedYears.join(",") ? stock : undefined;

  return (
    <>
      <TopBar title="Kho & báo cáo" subtitle={stockFresh ? `Năm tài chính ${stockFresh.label}` : undefined}>
        {tab === "issuance" && <CompanySwitcher counts={false} />}
        <FiscalYearPicker options={fyOptions} currentFy={currentFy} selected={fyYears} onChange={setFyYears} />
      </TopBar>

      {/*
        Hàng tab cùng kiểu thanh tab Thiết lập (Thy 17/11/2026 — bản gạch chân lơ lửng trên nền xám trông rời rạc):
        thanh trắng liền dưới tiêu đề, dính khi cuộn, có biểu tượng. Điện thoại: hai ô chia đôi, không dính.
      */}
      <nav aria-label="Kho & báo cáo" role="tablist" className="sticky z-20 border-b border-border bg-surface px-6 max-md:static max-md:px-3 max-md:py-2" style={{ top: "var(--topbar-h, 0px)" }}>
        <div className="flex gap-1 max-md:grid max-md:grid-cols-2 max-md:gap-1.5">
          {TABS.map((t) => {
            const active = tab === t.key;
            const Icon = t.icon;
            return (
              <button
                key={t.key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setTab(t.key)}
                className={cn(
                  "inline-flex items-center gap-1.5 whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-medium transition-colors",
                  "max-md:h-9 max-md:justify-center max-md:rounded-lg max-md:border max-md:py-0",
                  active
                    ? "border-turquoise text-main max-md:border-navy/40 max-md:bg-navy/5 dark:max-md:border-white/40"
                    : "border-transparent text-muted hover:text-main max-md:border-border",
                )}
              >
                <Icon size={15} className="shrink-0" />
                {t.label}
              </button>
            );
          })}
        </div>
      </nav>

      <div className="space-y-5 p-6 max-md:space-y-4 max-md:p-3">
        {tab === "stock" ? (
          isHc ? <StockTab fyYears={fyYears} /> : <StockReport fiscalYears={selectedYears} stock={stockFresh} loading={loadingStock} />
        ) : (
          <IssuanceReport fiscalYears={selectedYears} />
        )}
      </div>
    </>
  );
}
