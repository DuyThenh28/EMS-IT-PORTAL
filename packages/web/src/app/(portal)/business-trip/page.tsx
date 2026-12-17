"use client";
import React, { useEffect, useState } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import {
  Plane,
  Plus,
  Search,
  Calendar,
  Building2,
  Users,
  ChevronRight,
  Filter,
  CheckCircle2,
  Clock,
  Layers,
  ChevronLeft,
  Loader2,
  BarChart3,
  FileText,
  FileSpreadsheet,
  Download,
  Briefcase,
  RotateCcw,
  Hotel,
  Car,
} from "lucide-react";
import { useBusinessTrips } from "@/hooks/useBusinessTrips";
import { useBusinessTripPermissions } from "@/hooks/useBusinessTripPermissions";
import { useToast } from "@/components/ui/Toast";
import { BusinessTripStatusBadge } from "@/components/business-trip/BusinessTripStatusBadge";
import { getAllTripAttachments } from "@/components/business-trip/BusinessTripPdfModal";
import { formatAirportDisplay } from "@/lib/business-trip-locations";
import type { BtStatus, BtRegion, BusinessTripRequest } from "@/types/business-trip";

const BusinessTripAnalyticsDashboard = dynamic(
  () =>
    import("@/components/business-trip/BusinessTripAnalyticsDashboard").then(
      (m) => m.BusinessTripAnalyticsDashboard
    ),
  { ssr: false }
);

const BusinessTripPdfModal = dynamic(
  () =>
    import("@/components/business-trip/BusinessTripPdfModal").then(
      (m) => m.BusinessTripPdfModal
    ),
  { ssr: false }
);

export default function BusinessTripListPage() {
  const { toast } = useToast();
  const { hasPermission } = useBusinessTripPermissions();
  const canUseFulfillment = hasPermission("BT_FULFILLMENT");
  const canViewReports = hasPermission("BT_ANALYTICS_VIEWER") || hasPermission("BT_EXPORTER");
  const [tab, setTab] = useState<"all" | "my_requests" | "pending_approvals" | "admin_queue" | "reports">("all");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<string>("");
  const [departureRegion, setDepartureRegion] = useState<string>("");
  const [service, setService] = useState<"FLIGHT" | "STAY" | "">("");
  const [page, setPage] = useState(1);
  const [exportingExcel, setExportingExcel] = useState(false);
  const [loadingPdfTripId, setLoadingPdfTripId] = useState<string | null>(null);
  const [pdfModalTrip, setPdfModalTrip] = useState<BusinessTripRequest | null>(null);
  const [showExportPopover, setShowExportPopover] = useState(false);
  const [exportMonth, setExportMonth] = useState(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  });
  const [exportAll, setExportAll] = useState(false);
  const [tabCounts, setTabCounts] = useState({
    totalCount: 0,
    myCount: 0,
    managerCount: 0,
    adminCount: 0,
    confirmedCount: 0,
  });

  // Fetch số lượng cố định cho cả 4 tab & KPI đã hoàn tất vé lúc mount và khi đổi tab
  useEffect(() => {
    let cancelled = false;
    fetch("/api/business-trips/count")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled && data && typeof data.totalCount === "number") {
          setTabCounts({
            totalCount: data.totalCount ?? 0,
            myCount: data.myCount ?? 0,
            managerCount: data.managerCount ?? 0,
            adminCount: data.adminCount ?? 0,
            confirmedCount: data.confirmedCount ?? 0,
          });
        }
      })
      .catch(() => {
        // Bỏ qua lỗi mạng tạm thời, giữ giá trị hiện tại
      });
    return () => {
      cancelled = true;
    };
  }, [tab]);

  const { trips, meta, isLoading, mutate } = useBusinessTrips({
    page,
    limit: 15,
    tab: tab === "reports" ? "all" : tab,
    search: search.trim() || undefined,
    status: status || undefined,
    departureRegion: departureRegion || undefined,
    service: service || undefined,
  });

  function formatVND(amount: unknown) {
    const num = Number(amount);
    if (isNaN(num) || num === 0) return "0 ₫";
    return new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND" }).format(num);
  }

  function formatDate(d: string | null | undefined) {
    if (!d) return "—";
    return new Date(d).toLocaleDateString("vi-VN", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    });
  }

  async function handleExportExcel() {
    setExportingExcel(true);
    try {
      const params = new URLSearchParams();
      const isAll = exportAll || !exportMonth;
      if (!isAll) {
        params.set("month", exportMonth);
      }

      const res = await fetch(`/api/business-trips/export?${params.toString()}`);
      if (!res.ok) throw new Error("Không thể xuất file đối soát");

      const totalRows = Number(res.headers.get("X-Total-Rows") || "0");
      if (totalRows === 0) {
        if (isAll) {
          toast("Chưa có chuyến công tác nào để đối soát.", "error");
        } else {
          const [y, m] = exportMonth.split("-");
          toast(`Tháng ${m}/${y} chưa có chuyến công tác nào.`, "error");
        }
        setExportingExcel(false);
        return;
      }

      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;

      // Đọc tên file từ Content-Disposition header
      const disposition = res.headers.get("Content-Disposition");
      let filename = `Doi-Soat-Cong-Tac-${new Date().toISOString().slice(0, 10)}.xlsx`;
      if (disposition) {
        const match = disposition.match(/filename="?([^"]+)"?/);
        if (match?.[1]) filename = match[1];
      }
      a.download = filename;

      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
      a.remove();

      setShowExportPopover(false);
      toast("Đã tải xuống file đối soát Excel thành công!", "success");
    } catch (err: any) {
      toast(err.message || "Lỗi khi xuất file Excel", "error");
    } finally {
      setExportingExcel(false);
    }
  }

  async function handleOpenPdfModal(trip: BusinessTripRequest) {
    if (loadingPdfTripId) return;
    setLoadingPdfTripId(trip.id);
    try {
      const res = await fetch(`/api/business-trips/${encodeURIComponent(trip.id)}`);
      const payload = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(payload?.error || "Không thể tải dữ liệu chi tiết Phiếu công tác");
      }
      const detailTrip: BusinessTripRequest | null = payload?.data ?? payload ?? null;
      if (!detailTrip?.id) {
        throw new Error("Dữ liệu Phiếu công tác không hợp lệ");
      }
      setPdfModalTrip(detailTrip);
    } catch (err: any) {
      toast(err?.message || "Lỗi khi tải dữ liệu xuất PDF", "error");
    } finally {
      setLoadingPdfTripId(null);
    }
  }

  async function handleDownloadTicket(trip: BusinessTripRequest) {
    const attachments = getAllTripAttachments(trip);
    if (attachments.length > 0) {
      attachments.forEach((att, idx) => {
        setTimeout(() => {
          const a = document.createElement("a");
          const rawUrl = att.fileUrl || "";
          a.href = rawUrl.startsWith("/uploads/")
            ? `/api/business-trips/${encodeURIComponent(trip.id)}/files?url=${encodeURIComponent(rawUrl)}&download=1`
            : rawUrl;
          a.download = att.fileName || `Ve-may-bay-${trip.code}-${idx + 1}.pdf`;
          a.target = "_blank";
          a.rel = "noreferrer";
          document.body.appendChild(a);
          a.click();
          a.remove();
        }, idx * 200);
      });
      toast(`Đang tải xuống ${attachments.length} vé đính kèm của đơn #${trip.code}!`, "success");
    } else {
      await handleOpenPdfModal(trip);
    }
  }

  // Quick KPI calculation from tabCounts & loaded list
  const totalCount = tabCounts.totalCount || meta?.total || trips.length;
  const waitingCount = tabCounts.managerCount;
  const confirmedCount = tabCounts.confirmedCount;
  const totalCostSum = trips.reduce((s, t) => {
    if (t.status === "CANCELLED" || t.status === "REJECTED") return s;
    const act = Number(t.actualCost || 0);
    return s + (act > 0 ? act : Number(t.totalEstimateCost || 0));
  }, 0);

  return (
    <div className="min-h-full p-3 sm:p-4 md:p-6 bg-app space-y-5 min-w-0">
      {/* ── 1. HEADER & MAIN ACTION BAR ── */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 bg-surface px-4 sm:px-5 py-4 rounded-lg border border-border shadow-card">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted">
            <Plane className="w-3.5 h-3.5 text-navy dark:text-turquoise shrink-0" />
            <span className="truncate">Coteccons EMS · Quản lý Công tác</span>
          </div>
          <h1 className="text-xl md:text-2xl font-bold text-main mt-0.5 tracking-tight">
            Danh sách chuyến công tác
          </h1>
          <p className="text-xs text-muted mt-0.5 max-w-xl">
            Quản lý kế hoạch di chuyển, đặt vé máy bay và phòng lưu trú.
          </p>
        </div>

        <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 shrink-0 w-full sm:w-auto">
          {/* Nút "Xuất Excel đối soát" với popover chọn tháng */}
          <div className="relative flex-1 sm:flex-none">
            <button
              type="button"
              disabled={exportingExcel}
              onClick={() => setShowExportPopover(!showExportPopover)}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 h-9 px-3 sm:px-3.5 rounded-md font-medium text-xs whitespace-nowrap border border-border bg-surface hover:bg-app text-main transition-colors disabled:opacity-50"
              title="Xuất file Excel đối soát chi phí & vé"
            >
              {exportingExcel ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-navy dark:text-turquoise shrink-0" />
              ) : (
                <FileSpreadsheet className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400 shrink-0" />
              )}
              Xuất Excel đối soát
            </button>

            {showExportPopover && !exportingExcel && (
              <>
                <div
                  className="fixed inset-0 z-40"
                  onClick={() => setShowExportPopover(false)}
                />
                <div className="absolute left-0 sm:left-auto sm:right-0 top-full mt-2 z-50 w-[calc(100vw-2rem)] sm:w-72 max-w-lg max-h-[90vh] overflow-y-auto p-4 rounded-lg bg-surface border border-border shadow-lg space-y-3">
                  <div className="text-xs font-semibold text-main">Chọn tháng đối soát</div>

                  <label className="flex items-center gap-2 text-xs text-main cursor-pointer">
                    <input
                      type="checkbox"
                      checked={exportAll}
                      onChange={(e) => setExportAll(e.target.checked)}
                      className="w-3.5 h-3.5 rounded border-border"
                    />
                    Xuất tất cả (không lọc theo tháng)
                  </label>

                  {!exportAll && (
                    <div className="space-y-1.5">
                      <label className="text-[11px] font-medium text-muted uppercase tracking-wider">
                        Tháng
                      </label>
                      <input
                        type="month"
                        value={exportMonth}
                        onChange={(e) => setExportMonth(e.target.value)}
                        className="w-full h-8 px-2 text-xs rounded border border-border bg-app text-main focus:outline-none focus:ring-2 focus:ring-navy/30"
                      />
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={handleExportExcel}
                    className="w-full h-8 rounded-md bg-navy hover:bg-navy-light text-white text-xs font-semibold transition-colors"
                  >
                    Tải xuống Excel
                  </button>
                </div>
              </>
            )}
          </div>

          <Link
            href="/business-trip/new"
            className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 h-9 px-3.5 sm:px-4 rounded-md font-semibold text-xs whitespace-nowrap text-white bg-navy hover:bg-navy-light shadow-sm transition-colors"
          >
            <Plus className="w-4 h-4 shrink-0" />
            Tạo chuyến công tác mới
          </Link>
        </div>
      </div>

      {/* ── 2. COMPACT STAT CARDS ── */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="p-4 rounded-lg bg-surface border border-border shadow-card flex items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-muted truncate">Tổng chuyến đi</div>
            <div className="text-xl lg:text-2xl font-bold text-main mt-0.5 tabular-nums whitespace-nowrap">{totalCount}</div>
            <div className="text-[11px] text-muted truncate mt-0.5">Toàn bộ hồ sơ</div>
          </div>
          <div className="p-2 rounded-md bg-slate-100 dark:bg-slate-800 text-navy dark:text-slate-200 shrink-0">
            <Layers className="w-4 h-4" />
          </div>
        </div>

        <div className="p-4 rounded-lg bg-surface border border-border shadow-card flex items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-muted truncate">Chờ phê duyệt</div>
            <div className="text-xl lg:text-2xl font-bold text-amber-700 dark:text-amber-400 mt-0.5 tabular-nums whitespace-nowrap">{waitingCount}</div>
            <div className="text-[11px] text-muted truncate mt-0.5">Chờ duyệt Cấp 1 / 2 / 3</div>
          </div>
          <div className="p-2 rounded-md bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400 shrink-0">
            <Clock className="w-4 h-4" />
          </div>
        </div>

        <div className="p-4 rounded-lg bg-surface border border-border shadow-card flex items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-muted truncate">Đã hoàn tất vé</div>
            <div className="text-xl lg:text-2xl font-bold text-teal-800 dark:text-teal-300 mt-0.5 tabular-nums whitespace-nowrap">{confirmedCount}</div>
            <div className="text-[11px] text-muted truncate mt-0.5">Đã xuất vé / Đặt phòng</div>
          </div>
          <div className="p-2 rounded-md bg-teal-50 text-teal-800 border border-teal-700/20 dark:bg-teal-500/[0.12] dark:text-teal-300 dark:border-teal-400/25 shrink-0">
            <CheckCircle2 className="w-4 h-4" />
          </div>
        </div>

        <div className="p-4 rounded-lg bg-surface border border-border shadow-card flex items-center justify-between gap-2.5">
          <div className="min-w-0 flex-1">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-muted truncate">Tổng Kinh Phí trang này</div>
            <div
              className="text-lg sm:text-xl xl:text-[19px] 2xl:text-2xl font-bold text-navy dark:text-turquoise mt-0.5 tabular-nums whitespace-nowrap"
              title={formatVND(totalCostSum)}
            >
              {formatVND(totalCostSum)}
            </div>
            <div className="text-[11px] text-muted truncate mt-0.5">Thực tế / dự kiến (trừ hủy, từ chối)</div>
          </div>
          <div className="p-2 rounded-md bg-sky-50 dark:bg-sky-950/40 text-navy dark:text-turquoise shrink-0">
            <Briefcase className="w-4 h-4" />
          </div>
        </div>
      </div>

      {/* ── 3. TABS (Segmented Pill Layout) ── */}
      <div className="flex flex-wrap items-center gap-1 p-1 bg-surface rounded-lg border border-border w-full sm:w-fit max-w-full shadow-card">
        <button
          type="button"
          onClick={() => {
            setTab("all");
            setPage(1);
          }}
          className={`shrink-0 px-3.5 py-1.5 rounded-md text-xs font-semibold flex items-center gap-2 whitespace-nowrap transition-colors ${
            tab === "all"
              ? "bg-navy text-white"
              : "text-muted hover:text-main hover:bg-app"
          }`}
        >
          <Layers className="w-3.5 h-3.5" />
          <span>Tất cả chuyến đi</span>
          <span
            className={`inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full text-[11px] font-bold ${
              tab === "all"
                ? "bg-white/20 text-white"
                : "bg-slate-100 text-slate-700 border border-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-700"
            }`}
          >
            {tabCounts.totalCount}
          </span>
        </button>

        <button
          type="button"
          onClick={() => {
            setTab("my_requests");
            setPage(1);
          }}
          className={`shrink-0 px-3.5 py-1.5 rounded-md text-xs font-semibold flex items-center gap-2 whitespace-nowrap transition-colors ${
            tab === "my_requests"
              ? "bg-navy text-white"
              : "text-muted hover:text-main hover:bg-app"
          }`}
        >
          <Users className="w-3.5 h-3.5" />
          <span>Đơn của tôi</span>
          <span
            className={`inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full text-[11px] font-bold ${
              tab === "my_requests"
                ? "bg-white/20 text-white"
                : "bg-slate-100 text-slate-700 border border-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-700"
            }`}
          >
            {tabCounts.myCount}
          </span>
        </button>

        <button
          type="button"
          onClick={() => {
            setTab("pending_approvals");
            setStatus("");
            setPage(1);
          }}
          className={`shrink-0 px-3.5 py-1.5 rounded-md text-xs font-semibold flex items-center gap-2 whitespace-nowrap transition-colors ${
            tab === "pending_approvals"
              ? "bg-navy text-white"
              : "text-muted hover:text-main hover:bg-app"
          }`}
        >
          <Clock className="w-3.5 h-3.5" />
          <span>Line Manager cấp 1/2/3 duyệt</span>
          <span className="inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-800 border border-amber-300 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-700">
            {tabCounts.managerCount}
          </span>
        </button>

        {canUseFulfillment && (
        <button
          type="button"
          onClick={() => {
            setTab("admin_queue");
            setStatus("");
            setPage(1);
          }}
          className={`shrink-0 px-3.5 py-1.5 rounded-md text-xs font-semibold flex items-center gap-2 whitespace-nowrap transition-colors ${
            tab === "admin_queue"
              ? "bg-navy text-white"
              : "text-muted hover:text-main hover:bg-app"
          }`}
        >
          <CheckCircle2 className="w-3.5 h-3.5" />
          <span>Hành Chính Duyệt</span>
          <span className="inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full text-[11px] font-bold bg-red-100 text-red-700 border border-red-200 dark:bg-red-950/60 dark:text-red-300 dark:border-red-800">
            {tabCounts.adminCount}
          </span>
        </button>
        )}

        {canViewReports && (
        <button
          type="button"
          onClick={() => {
            setTab("reports");
          }}
          className={`shrink-0 px-3.5 py-1.5 rounded-md text-xs font-semibold flex items-center gap-2 whitespace-nowrap transition-colors ${
            tab === "reports"
              ? "bg-navy text-white"
              : "text-muted hover:text-main hover:bg-app"
          }`}
        >
          <BarChart3 className="w-3.5 h-3.5" />
          Báo cáo &amp; Đối soát KPI
        </button>
        )}
      </div>

      {tab === "reports" ? (
        <BusinessTripAnalyticsDashboard />
      ) : (
        <>
          {/* ── 4. THANH TÌM KIẾM & BỘ LỌC ───────── */}
          <div className="bg-surface p-3 rounded-lg border border-border shadow-card flex flex-wrap items-center gap-2.5">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="w-3.5 h-3.5 text-muted absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Tìm theo mã đơn, tiêu đề, người đi..."
                className="w-full pl-9 pr-3 h-9 bg-surface border border-border rounded-md text-xs text-main placeholder:text-muted/60 focus:outline-none focus:ring-2 focus:ring-navy/20 focus:border-navy"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2 max-w-full">
              <div className="hidden lg:flex items-center gap-1 text-[11px] font-semibold text-muted uppercase tracking-wider px-1 shrink-0">
                <Filter className="w-3 h-3" />
                Bộ lọc:
              </div>

              <select
                value={tab === "pending_approvals" ? "WAITING_FOR_APPROVAL" : status}
                disabled={tab === "pending_approvals"}
                title={
                  tab === "pending_approvals"
                    ? "Tab này cố định trạng thái Chờ phê duyệt"
                    : "Lọc theo trạng thái"
                }
                onChange={(e) => {
                  setStatus(e.target.value);
                  setPage(1);
                }}
                className="flex-1 sm:flex-none min-w-[140px] sm:min-w-0 h-9 px-2.5 bg-surface border border-border rounded-md text-xs font-medium text-main focus:outline-none focus:ring-2 focus:ring-navy/20 dark:focus:ring-turquoise/30 focus:border-navy dark:focus:border-turquoise cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed dark:[color-scheme:dark]"
              >
                {tab === "admin_queue" ? (
                  <>
                    <option value="">Tất cả chờ Hành chính</option>
                    <option value="WAITING_FOR_ADMINISTRATIVE">Chờ Hành chính xử lý</option>
                    <option value="CANCEL_REQUESTED">Chờ duyệt hủy chuyến</option>
                    <option value="RESCHEDULE_REQUESTED">Chờ duyệt đổi lịch</option>
                  </>
                ) : (
                  <>
                    <option value="">Tất cả trạng thái</option>
                    <option value="DRAFT">Bản nháp</option>
                    <option value="WAITING_FOR_APPROVAL">Chờ phê duyệt</option>
                    <option value="REQUEST_UPDATE">Cần bổ sung</option>
                    <option value="WAITING_FOR_ADMINISTRATIVE">Chờ Hành chính xử lý</option>
                    <option value="CONFIRMED">Đã hoàn tất (Vé/Phòng)</option>
                    <option value="CANCEL_REQUESTED">Chờ duyệt hủy chuyến</option>
                    <option value="RESCHEDULE_REQUESTED">Chờ duyệt đổi lịch</option>
                    <option value="REJECTED">Bị từ chối</option>
                    <option value="CANCELLED">Đã hủy</option>
                  </>
                )}
              </select>

              <select
                value={service}
                onChange={(e) => {
                  setService(e.target.value as "FLIGHT" | "STAY" | "");
                  setPage(1);
                }}
                aria-label="Lọc theo dịch vụ"
                className="flex-1 sm:flex-none min-w-[130px] sm:min-w-0 h-9 px-2.5 bg-surface border border-border rounded-md text-xs font-medium text-main focus:outline-none focus:ring-2 focus:ring-navy/20 dark:focus:ring-turquoise/30 focus:border-navy dark:focus:border-turquoise cursor-pointer dark:[color-scheme:dark]"
              >
                <option value="">Tất cả dịch vụ</option>
                <option value="FLIGHT">Vé máy bay</option>
                <option value="STAY">Lưu trú</option>
              </select>

              <select
                value={departureRegion}
                onChange={(e) => {
                  setDepartureRegion(e.target.value);
                  setPage(1);
                }}
                aria-label="Lọc theo khu vực"
                className="flex-1 sm:flex-none min-w-[130px] sm:min-w-0 h-9 px-2.5 bg-surface border border-border rounded-md text-xs font-medium text-main focus:outline-none focus:ring-2 focus:ring-navy/20 dark:focus:ring-turquoise/30 focus:border-navy dark:focus:border-turquoise cursor-pointer dark:[color-scheme:dark]"
              >
                <option value="">Tất cả khu vực</option>
                <option value="DOMESTIC">Trong nước</option>
                <option value="ABROAD">Nước ngoài</option>
              </select>

              {(status || departureRegion || service || search) && (
                <button
                  type="button"
                  onClick={() => {
                    setStatus("");
                    setDepartureRegion("");
                    setService("");
                    setSearch("");
                    setPage(1);
                  }}
                  className="inline-flex items-center justify-center gap-1 h-9 px-2.5 rounded-md border border-border bg-surface text-xs font-medium text-muted hover:text-main hover:bg-app transition-colors whitespace-nowrap shrink-0"
                  title="Đặt lại tất cả bộ lọc"
                >
                  <RotateCcw className="w-3 h-3" />
                  Đặt lại
                </button>
              )}
            </div>
          </div>

          {/* ── 5. COMPACT DATA TABLE ───── */}
          <div className="bg-surface rounded-lg border border-border shadow-card overflow-hidden min-w-0">
            {isLoading ? (
              <div className="p-10 flex flex-col items-center justify-center text-muted gap-2.5">
                <Loader2 className="w-7 h-7 animate-spin text-navy dark:text-turquoise" />
                <p className="text-xs font-medium">Đang tải danh sách chuyến công tác...</p>
              </div>
            ) : trips.length === 0 ? (
              <div className="p-10 text-center text-muted space-y-2.5">
                <Plane className="w-8 h-8 mx-auto text-slate-300 dark:text-slate-600" />
                <p className="text-xs md:text-sm font-semibold text-main">Không tìm thấy chuyến công tác nào</p>
                <p className="text-[11px]">Hãy thử thay đổi điều kiện tìm kiếm hoặc tạo mới chuyến đi.</p>
              </div>
            ) : (
              <div className="w-full overflow-x-auto">
                <table className="w-full min-w-[1080px] xl:min-w-0 table-fixed text-left border-collapse text-xs">
                  <colgroup>
                    <col className="w-[10%]" />
                    <col />
                    <col className="w-[14%]" />
                    <col className="w-[11%]" />
                    <col className="w-[13%]" />
                    <col className="w-[11%]" />
                    <col className="w-[13%]" />
                    <col className="w-[138px]" />
                  </colgroup>
                  <thead>
                    <tr className="bg-slate-50/80 dark:bg-slate-800/40 border-b border-gray-200 dark:border-slate-700 text-[11px] font-semibold uppercase tracking-wider text-muted">
                      <th className="py-3 px-2.5 whitespace-nowrap">Mã đơn</th>
                      <th className="py-3 px-2.5">Tiêu đề / Mục đích</th>
                      <th className="py-3 px-2.5">Người đề xuất / Đơn vị</th>
                      <th className="py-3 px-2.5 whitespace-nowrap">Thành viên</th>
                      <th className="py-3 px-2.5">Lộ trình &amp; Ngày đi</th>
                      <th className="py-3 px-2.5 text-right whitespace-nowrap">Tổng Kinh Phí</th>
                      <th className="py-3 px-2.5 text-center">Trạng thái &amp; Xuất vé</th>
                      <th className="py-3 px-2 text-right whitespace-nowrap">Thao tác nhanh</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100 dark:divide-slate-800">
                    {trips.map((trip) => {
                      const firstItinerary = trip.itineraries?.[0];
                      const firstStay = trip.stays?.[0];
                      const isLoadingThisPdf = loadingPdfTripId === trip.id;
                      const fullTitleTooltip = trip.purpose
                        ? `${trip.title}\n\nMục đích: ${trip.purpose}`
                        : trip.title;
                      const stayLocationLabel = firstStay
                        ? firstStay.location || firstStay.province || "Lưu trú"
                        : "";

                      return (
                        <tr
                          key={trip.id}
                          className="hover:bg-app/50 transition-colors group cursor-pointer"
                        >
                          {/* Cột 1: Mã đơn */}
                          <td className="py-3 px-2.5 font-bold text-navy dark:text-turquoise align-middle">
                            <div className="flex flex-col items-start gap-1 min-w-0">
                              <Link
                                href={`/business-trip/${trip.id}`}
                                className="font-extrabold hover:underline whitespace-nowrap truncate max-w-full"
                                title={`#${trip.code}`}
                              >
                                #{trip.code}
                              </Link>
                              {trip.isResubmitted && trip.status !== "CONFIRMED" && (
                                <span
                                  className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-bold whitespace-nowrap bg-sky-100 text-sky-800 border border-sky-300 dark:bg-sky-900/50 dark:text-sky-300 dark:border-sky-700"
                                  title={
                                    trip.resubmittedAt
                                      ? `Đã bổ sung & gửi lại lúc ${new Date(trip.resubmittedAt).toLocaleString("vi-VN")}`
                                      : "Đơn đã được người đề xuất chỉnh sửa & bổ sung"
                                  }
                                >
                                  🔄 Bổ sung
                                </span>
                              )}
                            </div>
                          </td>

                          {/* Cột 2: Tiêu đề / Mục đích (Truncate với Tooltip khi hover) */}
                          <td className="py-3 px-2.5 align-middle">
                            <Link
                              href={`/business-trip/${trip.id}`}
                              className="block min-w-0"
                              title={fullTitleTooltip}
                            >
                              <div className="text-[13px] font-bold text-main truncate group-hover:text-turquoise transition-colors">
                                {trip.title}
                              </div>
                              {trip.purpose && (
                                <div className="text-[11px] text-muted truncate mt-0.5">
                                  {trip.purpose}
                                </div>
                              )}
                            </Link>
                          </td>

                          {/* Cột 3: Người đề xuất / Đơn vị (Gộp chung gọn gàng) */}
                          <td
                            className="py-3 px-2.5 align-middle"
                            title={`${trip.requester?.name || "—"} — ${trip.department?.displayName || trip.department?.slug || "—"}`}
                          >
                            <div className="text-[13px] font-bold text-main truncate">
                              {trip.requester?.name || "—"}
                            </div>
                            <div className="text-[11px] text-muted flex items-center gap-1 mt-0.5 min-w-0">
                              <Building2 className="w-3 h-3 text-muted/70 shrink-0" />
                              <span className="truncate">
                                {trip.department?.displayName || trip.department?.slug || "—"}
                              </span>
                            </div>
                          </td>

                          {/* Cột 4: Thành viên (Badge gọn gàng) */}
                          <td className="py-3 px-2.5 align-middle">
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-app font-semibold text-main text-[11px] border border-border whitespace-nowrap">
                              <Users className="w-3 h-3 text-turquoise shrink-0" />
                              {trip.participants?.length || 1} người
                            </span>
                            {/* Badge dịch vụ đã đăng ký (tách dịch vụ độc lập) */}
                            <div
                              className="flex flex-wrap items-center gap-1 mt-1"
                              title={[
                                (trip.itineraries?.length ?? 0) > 0 ? `Vé máy bay (${trip.itineraries.length} chặng)` : null,
                                (trip.stays?.length ?? 0) > 0 ? `Lưu trú (${trip.stays.length} lượt)` : null,
                                (trip.carRequests?.length ?? 0) > 0 ? `Điều xe (${trip.carRequests.length} chuyến)` : null,
                              ].filter(Boolean).join(" · ") || "Không đăng ký dịch vụ"}
                            >
                              {(trip.itineraries?.length ?? 0) > 0 && (
                                <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[11px] font-bold whitespace-nowrap bg-sky-50 text-sky-700 border border-sky-200 dark:bg-sky-950/40 dark:text-sky-300 dark:border-sky-800">
                                  <Plane className="w-3 h-3 shrink-0" />
                                  Vé
                                </span>
                              )}
                              {(trip.stays?.length ?? 0) > 0 && (
                                <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[11px] font-bold whitespace-nowrap bg-teal-50 text-teal-700 border border-teal-200 dark:bg-teal-950/40 dark:text-teal-300 dark:border-teal-800">
                                  <Hotel className="w-3 h-3 shrink-0" />
                                  Lưu trú
                                </span>
                              )}
                              {(trip.carRequests?.length ?? 0) > 0 && (
                                <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[11px] font-bold whitespace-nowrap bg-amber-50 text-amber-700 border border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800">
                                  <Car className="w-3 h-3 shrink-0" />
                                  Xe
                                </span>
                              )}
                            </div>
                          </td>

                          {/* Cột 5: Lộ trình & Ngày đi (Tên chặng / Lưu trú trên, Ngày dưới) */}
                          <td className="py-3 px-2.5 align-middle">
                            {firstItinerary ? (
                              <div
                                className="min-w-0"
                                title={`${formatAirportDisplay(firstItinerary.fromLocation)} → ${formatAirportDisplay(firstItinerary.toLocation)}`}
                              >
                                <div className="font-semibold text-main truncate">
                                  {formatAirportDisplay(firstItinerary.fromLocation)} → {formatAirportDisplay(firstItinerary.toLocation)}
                                </div>
                                <div className="text-[11px] text-muted flex items-center gap-1 mt-0.5 whitespace-nowrap">
                                  <Calendar className="w-3 h-3 text-muted/70 shrink-0" />
                                  {formatDate(firstItinerary.departureTime)}
                                </div>
                              </div>
                            ) : firstStay ? (
                              <div className="min-w-0" title={stayLocationLabel}>
                                <div className="font-semibold text-main truncate">
                                  {stayLocationLabel}
                                </div>
                                <div className="text-[11px] text-muted flex items-center gap-1 mt-0.5 whitespace-nowrap">
                                  <Calendar className="w-3 h-3 text-muted/70 shrink-0" />
                                  {formatDate(firstStay.checkInDate)}
                                </div>
                              </div>
                            ) : (
                              <span className="text-muted italic">Chưa khai báo</span>
                            )}
                          </td>

                          {/* Cột 6: Tổng Kinh Phí (Canh phải — ưu tiên actualCost do HC xác nhận) */}
                          <td className="py-3 px-2.5 text-right whitespace-nowrap align-middle">
                            {(() => {
                              const act = Number(trip.actualCost || 0);
                              const est = Number(trip.totalEstimateCost || 0);
                              const primary = act > 0 ? act : est;
                              return (
                                <div title={formatVND(primary)}>
                                  <div
                                    className={`font-bold tabular-nums whitespace-nowrap ${
                                      act > 0
                                        ? "text-teal-800 dark:text-teal-300"
                                        : "text-main"
                                    }`}
                                  >
                                    {formatVND(primary)}
                                  </div>
                                  {act > 0 && est > 0 && est !== act && (
                                    <div
                                      className="text-[11px] text-muted font-medium mt-0.5 tabular-nums truncate"
                                      title={`Dự kiến: ${formatVND(est)}`}
                                    >
                                      DK: {formatVND(est)}
                                    </div>
                                  )}
                                </div>
                              );
                            })()}
                          </td>

                          {/* Cột 7: Trạng thái & Nút "Xuất vé" gọn gàng */}
                          <td className="py-3 px-2.5 text-center align-middle">
                            <div className="flex flex-wrap items-center justify-center gap-1">
                              <BusinessTripStatusBadge
                                status={trip.status}
                                currentStep={trip.currentStep}
                                className="!px-2 !py-0.5 !text-[11px] !whitespace-normal text-center leading-tight max-w-full"
                              />
                              {trip.status === "CONFIRMED" && (
                                <button
                                  type="button"
                                  data-testid={`export-ticket-btn-${trip.id}`}
                                  disabled={isLoadingThisPdf}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleDownloadTicket(trip);
                                  }}
                                  className="inline-flex items-center gap-1 whitespace-nowrap bg-teal-50 text-teal-700 hover:bg-teal-100 dark:bg-teal-950/40 dark:text-teal-300 dark:hover:bg-teal-900/60 px-2 py-0.5 rounded-md text-[11px] font-bold border border-teal-200 dark:border-teal-800 transition-colors disabled:opacity-50"
                                  title="Xuất / Tải vé trực tiếp cho đơn đã hoàn tất"
                                >
                                  <Download className="w-3 h-3 shrink-0" />
                                  Xuất vé
                                </button>
                              )}
                            </div>
                          </td>

                          {/* Cột 8: Thao tác nhanh */}
                          <td className="py-3 px-2 text-right whitespace-nowrap align-middle">
                            <div className="inline-flex items-center justify-end gap-1">
                              {/* Quick PDF Button */}
                              <button
                                type="button"
                                disabled={isLoadingThisPdf}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleOpenPdfModal(trip);
                                }}
                                className="inline-flex items-center gap-1 px-1.5 py-1 rounded-md bg-surface border border-border text-main hover:bg-app text-[11px] font-medium transition-colors disabled:opacity-50 whitespace-nowrap"
                                title="Xem trước & Xuất PDF Phiếu công tác chuẩn A4"
                              >
                                {isLoadingThisPdf ? (
                                  <Loader2 className="w-3 h-3 animate-spin text-navy dark:text-turquoise shrink-0" />
                                ) : (
                                  <FileText className="w-3 h-3 text-slate-600 dark:text-slate-300 shrink-0" />
                                )}
                                PDF
                              </button>

                              {/* View Detail Link */}
                              <Link
                                href={`/business-trip/${trip.id}`}
                                className="inline-flex items-center gap-0.5 px-1.5 py-1 rounded-md bg-navy hover:bg-navy-light text-white text-[11px] font-semibold transition-colors whitespace-nowrap"
                                title="Xem chi tiết phiếu công tác"
                              >
                                Chi tiết
                                <ChevronRight className="w-3 h-3 shrink-0" />
                              </Link>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {/* Pagination (Gọn gàng) */}
            {meta.totalPages > 1 && (
              <div className="px-4 py-2.5 border-t border-border flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-muted">
                <div>
                  Trang {meta.page} / {meta.totalPages} (Tổng {meta.total} chuyến đi)
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={meta.page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="p-1 rounded-md border border-border hover:bg-app disabled:opacity-40 transition-colors"
                    title="Trang trước"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={meta.page >= meta.totalPages}
                    onClick={() => setPage((p) => Math.min(meta.totalPages, p + 1))}
                    className="p-1 rounded-md border border-border hover:bg-app disabled:opacity-40 transition-colors"
                    title="Trang kế tiếp"
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}
          </div>
        </>
      )}

      {pdfModalTrip && (
        <BusinessTripPdfModal
          trip={pdfModalTrip}
          isOpen={Boolean(pdfModalTrip)}
          onClose={() => setPdfModalTrip(null)}
        />
      )}
    </div>
  );
}
