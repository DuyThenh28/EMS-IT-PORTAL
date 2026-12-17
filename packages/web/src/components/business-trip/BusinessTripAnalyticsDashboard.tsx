"use client";
import React, { useState, useEffect } from "react";
import {
  BarChart3,
  Download,
  Calendar,
  Building2,
  Plane,
  Hotel,
  DollarSign,
  TrendingUp,
  Filter,
  Loader2,
  Users,
  CheckCircle2,
  Clock,
  AlertCircle,
  FileSpreadsheet,
} from "lucide-react";
import { useToast } from "@/components/ui/Toast";

interface AnalyticsData {
  totalTrips: number;
  statusCounts: Record<string, number>;
  flights: {
    totalPassengers: number;
    totalFlightLegs: number;
    economyCount: number;
    businessCount: number;
  };
  stays: {
    totalNights: number;
    hotelCount: number;
    officialHouseCount: number;
    publicHouseCount: number;
  };
  costs: {
    totalEstimateCost: number;
    totalActualCost: number;
    totalSettlementCost: number;
  };
  byDepartment: Array<{
    name: string;
    count: number;
    estimate: number;
    actual: number;
  }>;
  byMonth: Array<{
    month: string;
    count: number;
    estimate: number;
    actual: number;
  }>;
}

export function BusinessTripAnalyticsDashboard() {
  const { toast } = useToast();
  const [data, setData] = useState<AnalyticsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);

  // Filters
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");

  function formatVND(amount: unknown) {
    const num = Number(amount);
    if (isNaN(num) || num === 0) return "0 ₫";
    return new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND" }).format(num);
  }

  async function fetchAnalytics() {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (from) params.set("from", from);
      if (to) params.set("to", to);

      const res = await fetch(`/api/business-trips/analytics?${params.toString()}`);
      if (!res.ok) throw new Error("Không thể tải dữ liệu thống kê");
      const json = await res.json();
      setData(json.data);
    } catch (err: any) {
      toast(err.message || "Lỗi tải thống kê", "error");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    fetchAnalytics();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleExportExcel() {
    setExporting(true);
    try {
      const params = new URLSearchParams();
      if (from) params.set("from", from);
      if (to) params.set("to", to);

      const res = await fetch(`/api/business-trips/export?${params.toString()}`);
      if (!res.ok) throw new Error("Không thể xuất file đối soát");

      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `doi-soat-cong-tac-${new Date().toISOString().slice(0, 10)}.xlsx`;
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
      a.remove();

      toast("Đã tải xuống file Excel đối soát thành công!", "success");
    } catch (err: any) {
      toast(err.message || "Lỗi khi xuất file", "error");
    } finally {
      setExporting(false);
    }
  }

  if (loading && !data) {
    return (
      <div className="bg-surface rounded-2xl border border-border p-16 text-center text-muted">
        <Loader2 className="w-8 h-8 animate-spin mx-auto mb-3 text-turquoise" />
        <p className="text-sm font-semibold">Đang tổng hợp số liệu báo cáo &amp; đối soát...</p>
      </div>
    );
  }

  const costs = data?.costs || { totalEstimateCost: 0, totalActualCost: 0, totalSettlementCost: 0 };
  const flights = data?.flights || { totalPassengers: 0, totalFlightLegs: 0, economyCount: 0, businessCount: 0 };
  const stays = data?.stays || { totalNights: 0, hotelCount: 0, officialHouseCount: 0, publicHouseCount: 0 };
  const statuses = data?.statusCounts || {};

  return (
    <div className="space-y-6">
      {/* ── BỘ LỌC & NÚT XUẤT EXCEL ────────────────────────────────────── */}
      <div className="bg-surface rounded-2xl border border-border p-4 sm:p-5 shadow-sm flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2 text-xs font-bold text-muted">
            <Filter className="w-4 h-4 text-turquoise" />
            Lọc theo thời gian:
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              type="date"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
              className="px-3 py-1.5 bg-app border border-border rounded-xl text-xs text-main focus:outline-none focus:ring-1 focus:ring-turquoise dark:[color-scheme:dark]"
            />
            <span className="text-xs text-muted">đến</span>
            <input
              type="date"
              value={to}
              onChange={(e) => setTo(e.target.value)}
              className="px-3 py-1.5 bg-app border border-border rounded-xl text-xs text-main focus:outline-none focus:ring-1 focus:ring-turquoise dark:[color-scheme:dark]"
            />
          </div>

          <button
            type="button"
            onClick={fetchAnalytics}
            className="px-4 py-1.5 rounded-xl bg-app hover:bg-surface border border-border text-xs font-bold text-main transition-colors"
          >
            Áp dụng
          </button>
        </div>

        <button
          type="button"
          disabled={exporting}
          onClick={handleExportExcel}
          className="inline-flex items-center justify-center gap-2 h-10 px-5 rounded-lg bg-teal-700 hover:bg-teal-800 active:bg-teal-900 text-white shadow-sm dark:bg-teal-600 dark:hover:bg-teal-500 dark:active:bg-teal-700 dark:text-white font-semibold text-xs whitespace-nowrap transition-colors disabled:opacity-50 disabled:cursor-not-allowed shrink-0"
        >
          {exporting ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <FileSpreadsheet className="w-4 h-4" />
          )}
          Xuất file Excel đối soát
        </button>
      </div>

      {/* ── 4 THẺ KPI TỔNG QUAN ────────────────────────────────────────── */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {/* KPI 1: Chuyến công tác */}
        <div className="bg-surface rounded-2xl border border-border p-5 shadow-sm space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-muted uppercase">Tổng chuyến công tác</span>
            <div className="w-8 h-8 rounded-xl bg-sky-50 dark:bg-sky-500/15 text-sky-600 dark:text-sky-400 flex items-center justify-center">
              <Plane className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-black text-main">{data?.totalTrips || 0}</div>
          <div className="text-[11px] text-muted space-y-1 pt-1 border-t border-border">
            <div className="flex justify-between">
              <span>Đã xác nhận dịch vụ:</span>
              <strong className="text-teal-800 dark:text-teal-300">{statuses.CONFIRMED || 0}</strong>
            </div>
            <div className="flex justify-between">
              <span>Chờ hành chính xử lý:</span>
              <strong className="text-sky-600 dark:text-sky-400">{statuses.WAITING_FOR_ADMINISTRATIVE || 0}</strong>
            </div>
            <div className="flex justify-between">
              <span>Đang chờ duyệt:</span>
              <strong className="text-amber-600 dark:text-amber-400">{statuses.WAITING_FOR_APPROVAL || 0}</strong>
            </div>
          </div>
        </div>

        {/* KPI 2: Vé & Chặng bay */}
        <div className="bg-surface rounded-2xl border border-border p-5 shadow-sm space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-muted uppercase">Vé máy bay &amp; Hành khách</span>
            <div className="w-8 h-8 rounded-xl bg-indigo-50 dark:bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
              <Users className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-black text-main">{flights.totalPassengers} lượt</div>
          <div className="text-[11px] text-muted space-y-1 pt-1 border-t border-border">
            <div className="flex justify-between">
              <span>Tổng số chặng bay:</span>
              <strong className="text-main">{flights.totalFlightLegs}</strong>
            </div>
            <div className="flex justify-between">
              <span>Hạng Phổ thông (Economy):</span>
              <strong className="text-main">{flights.economyCount}</strong>
            </div>
            <div className="flex justify-between">
              <span>Hạng Thương gia (Business):</span>
              <strong className="text-indigo-600 dark:text-indigo-400">{flights.businessCount}</strong>
            </div>
          </div>
        </div>

        {/* KPI 3: Nhu cầu lưu trú */}
        <div className="bg-surface rounded-2xl border border-border p-5 shadow-sm space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-muted uppercase">Lưu trú &amp; Nghỉ ngơi</span>
            <div className="w-8 h-8 rounded-xl bg-amber-50 dark:bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center">
              <Hotel className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-black text-main">{stays.totalNights} đêm</div>
          <div className="text-[11px] text-muted space-y-1 pt-1 border-t border-border">
            <div className="flex justify-between">
              <span>🏨 Khách sạn:</span>
              <strong className="text-main">{stays.hotelCount}</strong>
            </div>
            <div className="flex justify-between">
              <span>🏠 Nhà công vụ Coteccons:</span>
              <strong className="text-teal-800 dark:text-teal-300">{stays.officialHouseCount}</strong>
            </div>
            <div className="flex justify-between">
              <span>🏢 Nhà khách dự án:</span>
              <strong className="text-main">{stays.publicHouseCount}</strong>
            </div>
          </div>
        </div>

        {/* KPI 4: Chi phí thực tế */}
        <div className="bg-surface rounded-2xl border border-border p-5 shadow-sm space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-muted uppercase">Tổng chi phí thực tế</span>
            <div className="w-8 h-8 rounded-lg bg-teal-50 text-teal-800 border border-teal-700/20 dark:bg-teal-500/[0.12] dark:text-teal-300 dark:border-teal-400/25 flex items-center justify-center">
              <DollarSign className="w-4 h-4" />
            </div>
          </div>
          <div
            className="text-xl lg:text-2xl font-black text-teal-800 dark:text-teal-300 tabular-nums truncate"
            title={formatVND(costs.totalActualCost)}
          >
            {formatVND(costs.totalActualCost)}
          </div>
          <div className="text-[11px] text-muted space-y-1 pt-1 border-t border-border">
            <div className="flex justify-between">
              <span>Dự kiến ban đầu:</span>
              <strong className="text-main">{formatVND(costs.totalEstimateCost)}</strong>
            </div>
            <div className="flex justify-between">
              <span>Quyết toán công tác phí:</span>
              <strong className="text-main">{formatVND(costs.totalSettlementCost)}</strong>
            </div>
          </div>
        </div>
      </div>

      {/* ── BẢNG THỐNG KÊ CHI PHÍ THEO PHÒNG BAN ───────────────────────── */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-surface rounded-2xl border border-border p-6 shadow-sm space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-bold text-sm text-main flex items-center gap-2">
              <Building2 className="w-4 h-4 text-turquoise" />
              Chi phí công tác theo Phòng ban / Khối
            </h3>
            <span className="text-xs text-muted">
              {data?.byDepartment?.length || 0} phòng ban phát sinh
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-app border-b border-border text-[11px] font-bold text-muted uppercase">
                  <th className="py-2.5 px-3">Phòng ban</th>
                  <th className="py-2.5 px-3 text-center">Số chuyến</th>
                  <th className="py-2.5 px-3 text-right">Chi phí dự kiến</th>
                  <th className="py-2.5 px-3 text-right">Chi phí thực tế</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {(!data?.byDepartment || data.byDepartment.length === 0) ? (
                  <tr>
                    <td colSpan={4} className="py-6 text-center text-muted">
                      Chưa có số liệu phòng ban nào phát sinh.
                    </td>
                  </tr>
                ) : (
                  data.byDepartment.map((d, idx) => (
                    <tr key={idx} className="hover:bg-app/40 transition-colors">
                      <td className="py-2.5 px-3 font-semibold text-main">{d.name}</td>
                      <td className="py-2.5 px-3 text-center font-bold text-muted">{d.count}</td>
                      <td className="py-2.5 px-3 text-right text-muted">{formatVND(d.estimate)}</td>
                      <td className="py-2.5 px-3 text-right font-bold text-teal-800 dark:text-teal-300">
                        {formatVND(d.actual)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* ── BẢNG THEO THÁNG ───────────────────────────────────────────── */}
        <div className="bg-surface rounded-2xl border border-border p-6 shadow-sm space-y-4">
          <h3 className="font-bold text-sm text-main flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-turquoise" />
            Chi phí theo Tháng
          </h3>

          <div className="divide-y divide-border text-xs">
            {(!data?.byMonth || data.byMonth.length === 0) ? (
              <div className="py-6 text-center text-muted">Chưa có số liệu tháng.</div>
            ) : (
              data.byMonth.map((m, idx) => (
                <div key={idx} className="py-3 flex items-center justify-between first:pt-0 last:pb-0">
                  <div>
                    <div className="font-bold text-main">Tháng {m.month}</div>
                    <div className="text-[11px] text-muted">{m.count} chuyến công tác</div>
                  </div>
                  <div className="text-right">
                    <div className="font-bold text-teal-800 dark:text-teal-300">
                      {formatVND(m.actual)}
                    </div>
                    <div className="text-[11px] text-muted">DK: {formatVND(m.estimate)}</div>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

