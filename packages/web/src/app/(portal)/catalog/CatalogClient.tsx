"use client";
import React, { useState, useMemo } from "react";
import Image from "next/image";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { useRouter } from "next/navigation";
import { TopBar } from "@/components/layout/TopBar";
import { Laptop, Briefcase, Cpu, Wifi, FileCode, Users, HelpCircle, Search, X, Clock, ShieldCheck, ShieldAlert, Send, AlertCircle, Home as HomeIcon, ChevronRight, KeyRound } from "lucide-react";
import { ServiceDeskRequestForm } from "@/components/requests/ServiceDeskRequestForm";

export interface CatalogItem {
  id: string;
  name: string;
  description: string | null;
  category: string;
  requiresApproval: boolean;
  serviceCatalog: string;
  approvedBy: string;
  serviceLine: string;
  serviceOwner: string;
  sla: string;
  modified: string;
  departmentId?: string;
  department?: {
    id: string;
    slug: string;
    displayName: string;
    icon?: string;
  };
}

interface CatalogClientProps {
  items: CatalogItem[];
  urlCategory: string | null;
  urlSubcategory: string | null;
}

const CATEGORY_ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  "WorkDay": Briefcase,
  "Hardware": Laptop,
  "Application": Cpu,
  "Connection": Wifi,
  "Office Software": FileCode,
  "User account & Group": Users,
  "License": KeyRound,
  "Others": HelpCircle
};

const CotecconsLogo = () => (
  <div className="flex flex-col items-center justify-center h-16 w-full relative">
    <Image src="/logo-coteccons.png" alt="Coteccons Logo" width={150} height={56} />
  </div>
);

const WorkDayLogo = () => (
  <div className="flex flex-col items-center justify-center h-16 w-full relative">
    <Image src="/logo-coteccons.png" alt="Workday Logo" width={150} height={56} />
  </div>
);

/** Sort strings A-Z, but always put "Others" at the end */
function sortAZ(arr: string[]): string[] {
  return [...arr].sort((a, b) => {
    const aOthers = a.toLowerCase() === "others";
    const bOthers = b.toLowerCase() === "others";
    if (aOthers && bOthers) return 0;
    if (aOthers) return 1;
    if (bOthers) return -1;
    return a.localeCompare(b);
  });
}

export function CatalogClient({ items, urlCategory, urlSubcategory }: CatalogClientProps) {
  const { data: session } = useSession();
  const router = useRouter();

  const activeTitle = urlCategory;
  const activeSubcategory = urlSubcategory;
  const isAdmin = session?.user?.role === "ADMIN";

  const [searchQuery, setSearchQuery] = useState("");
  const [approvalOnly, setApprovalOnly] = useState(false);
  const [selectedItem, setSelectedItem] = useState<CatalogItem | null>(null);

  // Group 1: Extract all unique Category Titles and count items
  const categories = useMemo(() => {
    let titles = sortAZ([...new Set(items.map((i) => i.category))]);
    return titles.map((title) => {
      const subItems = items.filter((i) => i.category === title);
      const uniqueSubs = sortAZ([...new Set(subItems.map((i) => i.serviceCatalog))]);
      const descItem = subItems.find((i) => i.description) || subItems[0];
      return {
        title,
        description: descItem ? (descItem.description || "") : "",
        itemCount: subItems.length,
        subCount: uniqueSubs.length,
        Icon: CATEGORY_ICONS[title] || HelpCircle
      };
    });
  }, [items]);

  // Group 2: Get all subcategories under activeTitle (A-Z, Others last)
  const subcategories = useMemo(() => {
    if (!activeTitle) return [];
    const filtered = items.filter((i) => i.category === activeTitle);
    return sortAZ([...new Set(filtered.map((i) => i.serviceCatalog))]);
  }, [items, activeTitle]);

  // Filtered & sorted list of items (subcategory A-Z then item A-Z, Others last in each level)
  const filteredItems = useMemo(() => {
    const filtered = items.filter((item) => {
      if (activeTitle && item.category !== activeTitle) return false;
      if (activeSubcategory && item.serviceCatalog !== activeSubcategory) return false;
      if (approvalOnly && !item.requiresApproval) return false;
      if (searchQuery.trim()) {
        const query = searchQuery.toLowerCase();
        const matchTitle = item.category.toLowerCase().includes(query);
        const matchSub = item.serviceCatalog.toLowerCase().includes(query);
        const matchItem = item.name.toLowerCase().includes(query);
        const matchDesc = (item.description || "").toLowerCase().includes(query);
        const matchOwner = item.serviceOwner.toLowerCase().includes(query);
        if (!matchTitle && !matchSub && !matchItem && !matchDesc && !matchOwner) return false;
      }
      return true;
    });

    // Sort: subcategory A-Z (Others last), then item name A-Z (Others last)
    return filtered.sort((a, b) => {
      const aSubOthers = a.serviceCatalog.toLowerCase() === "others";
      const bSubOthers = b.serviceCatalog.toLowerCase() === "others";
      if (aSubOthers !== bSubOthers) return aSubOthers ? 1 : -1;
      const subCmp = a.serviceCatalog.localeCompare(b.serviceCatalog);
      if (subCmp !== 0) return subCmp;
      const aNameOthers = a.name.toLowerCase() === "others";
      const bNameOthers = b.name.toLowerCase() === "others";
      if (aNameOthers !== bNameOthers) return aNameOthers ? 1 : -1;
      return a.name.localeCompare(b.name);
    });
  }, [items, activeTitle, activeSubcategory, approvalOnly, searchQuery]);

  // Parse Approval Flow steps
  const approvalSteps = useMemo(() => {
    if (!selectedItem || !selectedItem.requiresApproval || selectedItem.approvedBy.toLowerCase() === "no") {
      return [];
    }
    return selectedItem.approvedBy
      .split(/<br>|\r\n|\n|,/)
      .map((step: string) => step.trim())
      .filter((step: string) => step.length > 0);
  }, [selectedItem]);

  const activeCategoryDetail = useMemo(() => {
    if (!activeTitle) return null;
    return categories.find((c) => c.title === activeTitle) || null;
  }, [categories, activeTitle]);

  const handleClearAll = () => {
    setSearchQuery("");
    setApprovalOnly(false);
    router.push("/catalog");
  };

  return (
    <div className="flex flex-col h-full overflow-hidden bg-app">
      <TopBar title="Service Desk Catalog" />
      {/* Search & Global Controls */}
      <div className="bg-surface border border-border shadow-navy-sm rounded-xl p-4 sm:p-5 flex flex-col md:flex-row gap-4 items-center justify-between">
        <div className="relative w-full md:max-w-xl">
          <span className="absolute inset-y-0 left-3 flex items-center text-muted">
            <Search size={18} />
          </span>
          <input
            type="text"
            placeholder="Tìm kiếm danh mục, dịch vụ, mô tả..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-10 pr-10 py-2 border border-border rounded-lg bg-app text-main text-sm outline-none transition-all focus:border-turquoise focus:ring-2 focus:ring-turquoise/15"
          />
          {searchQuery && (
            <button
              onClick={() => setSearchQuery("")}
              className="absolute inset-y-0 right-3 flex items-center text-muted hover:text-main"
            >
              <X size={16} />
            </button>
          )}
        </div>

        {isAdmin && (
          <Link
            href="/catalog/members"
            className="flex items-center gap-2 px-4 py-2 border border-border rounded-lg hover:border-turquoise hover:text-turquoise text-sm font-semibold transition-colors bg-app shadow-sm cursor-pointer"
          >
            <Users size={16} />
            <span>Quản lý</span>
          </Link>
        )}
      </div>

      <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-6">
        {/* Breadcrumbs Navigation */}
        <div className="flex items-center gap-2 text-xs text-muted font-medium pb-2 border-b border-border/40 mb-4">
          <Link href="/catalog" className="hover:text-turquoise transition-colors flex items-center gap-1">
            <HomeIcon size={12} />
            <span>Danh mục chính</span>
          </Link>
          {activeTitle && (
            <>
              <ChevronRight size={12} className="text-muted/60" />
              <Link href={`/catalog/${encodeURIComponent(activeTitle)}`} className="hover:text-turquoise transition-colors">
                {activeTitle}
              </Link>
            </>
          )}
          {activeSubcategory && (
            <>
              <ChevronRight size={12} className="text-muted/60" />
              <span className="text-main font-semibold">{activeSubcategory}</span>
            </>
          )}
        </div>

        {/* MAIN VIEWS GRID */}
        {activeTitle === null && !searchQuery ? (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-main">Danh mục hỗ trợ chính</h2>
              <span className="text-xs text-muted font-medium">Chọn một danh mục để bắt đầu yêu cầu</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 min-h-[200px]">
              {categories.map((cat) => {
                const IconComp = cat.Icon;
                const isWorkday = cat.title.toLowerCase() === "workday";

                return (
                  <Link
                    key={cat.title}
                    href={`/catalog/${encodeURIComponent(cat.title)}`}
                    className="group bg-surface dark:bg-turquoise/50 hover:bg-surface border border-border hover:border-turquoise shadow-navy-sm hover:shadow-navy-md rounded-xl p-4 sm:p-5 flex flex-col justify-between items-center text-center cursor-pointer transition-all duration-200"
                  >
                    {/* Top Logo Container */}
                    <div className="w-full flex items-center justify-center min-h-[70px] border-b border-border/60 pb-3 mb-3 group-hover:border-turquoise/30 transition-colors">
                      {isWorkday ? <WorkDayLogo /> : <CotecconsLogo />}
                    </div>

                    {/* Middle Text Details */}
                    <div className="flex-1 flex flex-col items-center">
                      <div className="flex items-center gap-2 mb-1.5">
                        <div className="p-1 rounded text-turquoise">
                          <IconComp className="w-4 h-4" />
                        </div>
                        <h3 className="font-semibold text-main text-sm sm:text-base group-hover:text-turquoise transition-colors">
                          {cat.title}
                        </h3>
                      </div>
                      <p className="text-xs text-muted line-clamp-2 max-w-[250px] mb-3">
                        {cat.description || "Danh mục hỗ trợ kỹ thuật và dịch vụ công ty."}
                      </p>
                    </div>

                    {/* Footer Counts */}
                    <div className="w-full flex justify-between items-center border-t border-border/40 pt-2.5 mt-1 text-[11px] text-muted font-medium">
                      <span>{cat.subCount} Dịch vụ</span>
                      <span>{cat.itemCount} Loại yêu cầu</span>
                    </div>
                  </Link>
                );
              })}
            </div>
          </div>
        ) :

          /* SUBCATEGORY DETAIL VIEW - Grid of Subcategories & Single-Item Direct Cards under activeTitle */
          activeTitle !== null && activeSubcategory === null && !searchQuery ? (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-semibold text-main">Dịch vụ thuộc {activeTitle}</h2>
                <Link href="/catalog" className="text-xs text-turquoise hover:underline flex items-center gap-1">
                  &larr; Quay lại danh mục chính
                </Link>
              </div>
              {subcategories.length === 0 ? (
                <div className="bg-surface border border-border shadow-navy-sm rounded-xl p-12 text-center max-w-lg mx-auto space-y-3">
                  <p className="text-sm text-muted">Không tìm thấy phân mục dịch vụ nào dưới danh mục này.</p>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
                  {subcategories.map((sub) => {
                    const Icon = CATEGORY_ICONS[activeTitle];
                    const subItems = items.filter((i) => i.category === activeTitle && i.serviceCatalog === sub);
                    const isSingleSameTitle = subItems.length === 1 && (
                      subItems[0].name.trim().toLowerCase() === sub.trim().toLowerCase()
                    );

                    if (isSingleSameTitle) {
                      const item = subItems[0];
                      return (
                        <div
                          key={item.id}
                          onClick={() => setSelectedItem(item)}
                          className="group bg-surface hover:bg-surface border border-border hover:border-turquoise shadow-navy-sm hover:shadow-navy-md rounded-xl p-4 sm:p-5 flex flex-col justify-between cursor-pointer transition-all duration-200"
                        >
                          <div className="space-y-2.5">
                            <div className="flex items-start justify-between gap-2">
                              <span className="text-[10px] text-muted font-semibold tracking-wide truncate max-w-[180px]">
                                {item.category}
                              </span>
                              {item.requiresApproval ? (
                                <span className="flex-shrink-0 flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full font-semibold bg-amber-500/10 text-amber-600 dark:text-amber-400">
                                  <ShieldAlert size={10} />
                                  <span>Cần phê duyệt</span>
                                </span>
                              ) : (
                                <span className="flex-shrink-0 flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full font-semibold bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                                  <ShieldCheck size={10} />
                                  <span>Tự động duyệt</span>
                                </span>
                              )}
                            </div>

                            <h3 className="font-semibold text-main text-sm sm:text-base line-clamp-1 group-hover:text-turquoise transition-colors" title={item.name}>
                              {item.name}
                            </h3>

                            <p className="text-xs text-muted line-clamp-2 min-h-[32px]">
                              {item.description || `Yêu cầu dịch vụ ${item.name}.`}
                            </p>

                            <div className="border-t border-border/40 pt-2.5 mt-2.5 grid grid-cols-2 gap-2 text-[11px]">
                              <div>
                                <span className="text-muted block">Hỗ trợ bởi</span>
                                <span className="font-medium text-main truncate block" title={item.serviceLine}>
                                  {item.serviceLine}
                                </span>
                              </div>
                              <div>
                                <span className="text-muted block">SLA Giải quyết</span>
                                <span className="font-medium text-main flex items-center gap-1">
                                  <Clock size={12} className="text-turquoise" />
                                  <span>{item.sla} Giờ</span>
                                </span>
                              </div>
                            </div>
                          </div>

                          <div className="mt-3 pt-2.5 border-t border-border/40 flex justify-between items-center text-xs">
                            <span className="text-[10px] text-muted">
                              Cập nhật: {item.modified.split(" ")[0]}
                            </span>
                            <span className="font-semibold text-turquoise group-hover:translate-x-1 transition-transform flex items-center gap-1">
                              Yêu cầu ngay &rarr;
                            </span>
                          </div>
                        </div>
                      );
                    }

                    const count = subItems.length;
                    return (
                      <Link
                        key={sub}
                        href={`/catalog/${encodeURIComponent(activeTitle)}/${encodeURIComponent(sub)}`}
                        className="group bg-surface border border-border hover:border-turquoise shadow-navy-sm hover:shadow-navy-md rounded-xl p-4 sm:p-5 flex flex-col justify-between cursor-pointer transition-all duration-200"
                      >
                        <div className="space-y-2.5">
                          <div className="flex items-start justify-between gap-2">
                            <span className="text-[10px] text-muted font-semibold tracking-wide truncate max-w-[180px]">
                              {activeTitle}
                            </span>
                            <span className="flex-shrink-0 flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full font-semibold bg-turquoise/10 text-turquoise dark:text-turquoise">
                              <span>{count} loại yêu cầu</span>
                            </span>
                          </div>

                          <div className="flex">
                            <div className="p-1 rounded text-turquoise">
                              <Icon className="w-4 h-4" />
                            </div>
                            <h3 className="font-semibold text-main text-sm sm:text-base line-clamp-1 group-hover:text-turquoise transition-colors" title={sub}>
                              {sub}
                            </h3>
                          </div>

                          <p className="text-xs text-muted line-clamp-2 min-h-[32px]">
                            Bao gồm {count} loại dịch vụ và yêu cầu hỗ trợ liên quan.
                          </p>

                          <div className="border-t border-border/40 pt-2.5 mt-2.5 grid grid-cols-2 gap-2 text-[11px]">
                            <div>
                              <span className="text-muted block">Phân loại</span>
                              <span className="font-medium text-main truncate block">
                                Dịch vụ nhóm
                              </span>
                            </div>
                            {/* <div>
                              <span className="text-muted block">Số lượng</span>
                              <span className="font-medium text-main flex items-center gap-1">
                                <span>{count} loại yêu cầu</span>
                              </span>
                            </div> */}
                          </div>
                        </div>

                        <div className="mt-3 pt-2.5 border-t border-border/40 flex justify-between items-center text-xs">
                          <span className="font-semibold text-turquoise group-hover:translate-x-1 transition-transform flex items-center gap-1">
                            Xem chi tiết &rarr;
                          </span>
                        </div>
                      </Link>
                    );
                  })}
                </div>
              )}
            </div>
          ) : (
            /* FILTERED LIST VIEW - Grid of Level 3 Items */
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-semibold text-main flex items-center gap-2">
                    <span>
                      {searchQuery ? "Kết quả tìm kiếm" : activeSubcategory || activeTitle}
                    </span>
                  </h2>
                  <p className="text-xs text-muted mt-0.5">
                    {searchQuery
                      ? `Tìm thấy ${filteredItems.length} yêu cầu khớp với từ khóa "${searchQuery}"`
                      : activeCategoryDetail?.description || `Hiển thị ${filteredItems.length} yêu cầu.`
                    }
                  </p>
                </div>
              </div>

              {filteredItems.length === 0 ? (
                <div className="bg-surface border border-border shadow-navy-sm rounded-xl p-12 text-center max-w-lg mx-auto space-y-3">
                  <div className="w-12 h-12 bg-rose-500/10 text-rose-500 rounded-full flex items-center justify-center mx-auto">
                    <AlertCircle size={24} />
                  </div>
                  <h3 className="text-base font-semibold text-main">Không tìm thấy dịch vụ nào</h3>
                  <p className="text-sm text-muted">
                    Không tìm thấy dịch vụ nào khớp với bộ lọc hiện tại. Vui lòng thử tìm kiếm lại hoặc chọn danh mục khác.
                  </p>
                  <button
                    onClick={handleClearAll}
                    className="px-4 py-2 bg-turquoise text-white font-semibold text-xs rounded-lg hover:bg-turquoise/90 transition-colors inline-block"
                  >
                    Xóa tất cả bộ lọc
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
                  {filteredItems.map((item) => (
                    <div
                      key={item.id}
                      onClick={() => setSelectedItem(item)}
                      className="group bg-surface hover:bg-surface border border-border hover:border-turquoise shadow-navy-sm hover:shadow-navy-md rounded-xl p-4 sm:p-5 flex flex-col justify-between cursor-pointer transition-all duration-200"
                    >
                      <div className="space-y-2.5">
                        {/* Breadcrumbs & Badge header */}
                        <div className="flex items-start justify-between gap-2">
                          <div className="text-[10px] text-muted font-semibold tracking-wide truncate max-w-[180px]">
                            {item.category} &gt; {item.serviceCatalog}
                          </div>
                          {item.requiresApproval ? (
                            <span className="flex-shrink-0 flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full font-semibold bg-amber-500/10 text-amber-600 dark:text-amber-400">
                              <ShieldAlert size={10} />
                              <span>Cần phê duyệt</span>
                            </span>
                          ) : (
                            <span className="flex-shrink-0 flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full font-semibold bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                              <ShieldCheck size={10} />
                              <span>Tự động duyệt</span>
                            </span>
                          )}
                        </div>

                        {/* Item title */}
                        <h3 className="font-semibold text-main text-sm sm:text-base line-clamp-1 group-hover:text-turquoise transition-colors" title={item.name}>
                          {item.name}
                        </h3>

                        {/* Description */}
                        <p className="text-xs text-muted line-clamp-2 min-h-[32px]">
                          {item.description || `Yêu cầu dịch vụ liên quan đến ${item.serviceCatalog}.`}
                        </p>

                        {/* Technical Info */}
                        <div className="border-t border-border/40 pt-2.5 mt-2.5 grid grid-cols-2 gap-2 text-[11px]">
                          <div>
                            <span className="text-muted block">Hỗ trợ bởi</span>
                            <span className="font-medium text-main truncate block" title={item.serviceLine}>
                              {item.serviceLine}
                            </span>
                          </div>
                          <div>
                            <span className="text-muted block">SLA Giải quyết</span>
                            <span className="font-medium text-main flex items-center gap-1">
                              <Clock size={12} className="text-turquoise" />
                              <span>{item.sla} Giờ</span>
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="mt-3 pt-2.5 border-t border-border/40 flex justify-between items-center text-xs">
                        <span className="text-[10px] text-muted">
                          Cập nhật: {item.modified.split(" ")[0]}
                        </span>
                        <span className="font-semibold text-turquoise group-hover:translate-x-1 transition-transform flex items-center gap-1">
                          Yêu cầu ngay &rarr;
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
      </div>
      <ServiceDeskRequestForm
        selectedItem={selectedItem}
        setSelectedItem={setSelectedItem}
      />
    </div>
  );
}
