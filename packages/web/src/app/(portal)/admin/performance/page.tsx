"use client";
import { useState } from "react";
import useSWR from "swr";
import { TopBar } from "@/components/layout/TopBar";
import { Button } from "@/components/ui/Button";
import { Skeleton } from "@/components/ui/Skeleton";
import { fetcher } from "@/lib/fetcher";

function toInputDate(d: Date) {
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(d.getUTCDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

const durationFormat = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 1 });
const MAX_RANGE_MS = 2 * 365 * 24 * 60 * 60 * 1000;

function formatDurationHours(hours: number) {
  const safeHours = Number.isFinite(hours) ? Math.max(0, hours) : 0;
  return safeHours < 24
    ? `${durationFormat.format(safeHours)} giờ`
    : `${durationFormat.format(safeHours / 24)} ngày`;
}

const TH = "text-left px-4 py-2.5 text-xs font-semibold text-main dark:text-slate-100";
const THC = "text-center px-4 py-2.5 text-xs font-semibold text-main dark:text-slate-100";

const cardStyle = {
  border: "1px solid rgb(var(--color-border))",
  boxShadow: "0 1px 3px rgba(22,49,94,0.06), 0 4px 12px rgba(22,49,94,0.04)",
};

interface PerformanceStat {
  id: string;
  name?: string | null;
  email?: string | null;
  totalResolved: number;
  totalClaimed?: number;
  totalInProgress?: number;
  avgResolutionHours?: number;
  byCategory?: Partial<Record<"HARDWARE" | "SOFTWARE" | "NETWORK" | "ACCOUNT" | "OTHER", number>>;
}

export default function PerformancePage() {
  const now = new Date();
  const defaultFrom = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

  const [from, setFrom] = useState(toInputDate(defaultFrom));
  const [to, setTo]     = useState(toInputDate(now));
  const [applied, setApplied] = useState({ from: toInputDate(defaultFrom), to: toInputDate(now) });
  const [dateError, setDateError] = useState("");

  const { data, error, isLoading, mutate } = useSWR<{ stats: PerformanceStat[]; totalResolved: number; avgHours: number }>(
    `/api/admin/performance?from=${applied.from}&to=${applied.to}`,
    fetcher
  );

  const stats        = data?.stats ?? [];
  const totalResolved = data?.totalResolved ?? 0;
  const avgHours      = data?.avgHours ?? 0;
  const maxResolved   = Math.max(...stats.map((s) => s.totalResolved), 1);
  const sortedStats = [...stats].sort((a, b) => b.totalResolved - a.totalResolved);

  function dateValue(value: string) {
    const time = new Date(`${value}T00:00:00.000Z`).getTime();
    return Number.isFinite(time) ? time : null;
  }

  function rangeError(nextFrom: string, nextTo: string) {
    const fromTime = dateValue(nextFrom);
    const toTime = dateValue(nextTo);
    if (fromTime === null || toTime === null) return "Ngày không hợp lệ.";
    if (toTime - fromTime > MAX_RANGE_MS) return "Khoảng thời gian tối đa là 2 năm.";
    return fromTime > toTime ? "Từ ngày phải trước hoặc bằng đến ngày." : "";
  }

  function applyDateRange() {
    const nextError = rangeError(from, to);
    if (nextError) {
      setDateError(nextError);
      return;
    }
    setDateError("");
    setApplied({ from, to });
  }

  return (
    <div className="flex flex-col h-full">
      <TopBar title="Hiệu suất IT" />
      <div className="flex-1 overflow-auto p-6 space-y-5">

        {/* Date range filter */}
        <div className="bg-surface dark:bg-slate-800 rounded-xl p-4 flex items-end gap-3 flex-wrap" style={cardStyle}>
          <div>
            <label htmlFor="perf-from" className="block text-xs font-semibold text-main dark:text-slate-100 mb-1.5">
              Từ ngày
            </label>
            <input
              id="perf-from"
              type="date"
              value={from}
              onChange={(e) => {
                setFrom(e.target.value);
                setDateError(rangeError(e.target.value, to));
              }}
              aria-invalid={Boolean(dateError)}
              aria-describedby={dateError ? "perf-date-error" : undefined}
              className="px-3 py-2 text-sm border border-border dark:border-slate-500 rounded-lg focus:outline-none focus:border-turquoise focus:ring-2 focus:ring-turquoise/40 tabular bg-surface dark:bg-slate-700 text-main dark:text-slate-100"
            />
          </div>
          <div>
            <label htmlFor="perf-to" className="block text-xs font-semibold text-main dark:text-slate-100 mb-1.5">
              Đến ngày
            </label>
            <input
              id="perf-to"
              type="date"
              value={to}
              onChange={(e) => {
                setTo(e.target.value);
                setDateError(rangeError(from, e.target.value));
              }}
              aria-invalid={Boolean(dateError)}
              aria-describedby={dateError ? "perf-date-error" : undefined}
              className="px-3 py-2 text-sm border border-border dark:border-slate-500 rounded-lg focus:outline-none focus:border-turquoise focus:ring-2 focus:ring-turquoise/40 tabular bg-surface dark:bg-slate-700 text-main dark:text-slate-100"
            />
          </div>
          <Button
            size="sm"
            onClick={applyDateRange}
            aria-label="Áp dụng bộ lọc ngày cho báo cáo hiệu suất"
            className="focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-turquoise focus-visible:ring-offset-2"
          >
            Áp dụng khoảng ngày
          </Button>
          {dateError && (
            <p id="perf-date-error" role="alert" aria-live="assertive" className="basis-full text-xs font-medium text-red-600">
              {dateError}
            </p>
          )}
        </div>

        {error && (
          <div className="rounded-xl border border-red-100 bg-red-50 p-4 text-sm text-red-700">
            <p>Không tải được dữ liệu hiệu suất.</p>
            <button
              type="button"
              onClick={() => mutate()}
              aria-label="Thử lại tải dữ liệu hiệu suất"
              className="mt-2 text-xs font-semibold underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-turquoise focus-visible:ring-offset-2"
            >
              Thử lại
            </button>
          </div>
        )}

        <section aria-labelledby="perf-summary-title">
          <h2 id="perf-summary-title" className="sr-only">Tóm tắt hiệu suất</h2>
          <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {[
              { label: "Tổng đã xử lý",  value: totalResolved, color: "#10CFC9" },
              { label: "Số IT staff",     value: stats.length,  color: "#16315E" },
              {
                label: "Thời gian TB",
                value: formatDurationHours(avgHours),
                color: "#10B981",
              },
            ].map(({ label, value, color }) => (
              <li
                key={label}
                className="min-h-28 bg-surface dark:bg-slate-800 rounded-xl p-4"
                style={{ ...cardStyle, borderLeft: `3px solid ${color}` }}
              >
                <p className="text-xs font-semibold text-main dark:text-slate-100 mb-1">{label}</p>
                <p
                  className="font-display text-xl sm:text-2xl font-bold tabular leading-tight break-words [overflow-wrap:anywhere] text-main dark:text-slate-50"
                >
                  {value}
                </p>
              </li>
            ))}
          </ul>
        </section>

        {/* Per-person table */}
        <div className="bg-surface dark:bg-slate-800 rounded-xl overflow-hidden" style={cardStyle}>
          <div className="px-5 py-3.5 border-b border-border dark:border-slate-700">
            <p className="text-sm font-medium text-main dark:text-slate-200">Chi tiết theo IT staff</p>
          </div>
          {error ? (
            <p className="text-sm text-red-600 text-center py-10">
              Không tải được dữ liệu trong khoảng thời gian này.
            </p>
          ) : isLoading ? (
            <div className="p-5 space-y-3">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="flex items-center gap-4">
                  <Skeleton className="h-3.5 w-32 rounded" />
                  <Skeleton className="flex-1 h-2 rounded-full" />
                  <Skeleton className="h-3.5 w-8 rounded" />
                </div>
              ))}
            </div>
          ) : stats.length === 0 ? (
            <p className="text-sm text-main dark:text-slate-100 text-center py-10">
              Chưa có dữ liệu trong khoảng thời gian này.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <caption className="sr-only">Bảng hiệu suất IT staff theo khoảng thời gian đã chọn</caption>
                <thead>
                  <tr className="border-b border-border dark:border-slate-700 bg-app/60 dark:bg-slate-900/40">
                    <th scope="col" className={TH}>IT Staff</th>
                    <th scope="col" className={TH}>Tỷ lệ hoàn thành (đã xử lý / đã nhận)</th>
                    <th scope="col" className={THC}>Đã xong</th>
                    <th scope="col" className={THC}>Đang xử lý</th>
                    <th scope="col" className={`${THC} hidden lg:table-cell`}>Phần cứng</th>
                    <th scope="col" className={`${THC} hidden lg:table-cell`}>Phần mềm</th>
                    <th scope="col" className={`${THC} hidden lg:table-cell`}>Mạng</th>
                    <th scope="col" className={`${THC} hidden xl:table-cell`}>Tài khoản</th>
                    <th scope="col" className={`${THC} hidden xl:table-cell`}>Khác</th>
                    <th scope="col" className={THC}>Thời gian TB</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {sortedStats.map((s) => {
                      const totalClaimed = s.totalClaimed ?? s.totalResolved;
                      const completionRate = totalClaimed > 0 ? Math.round((s.totalResolved / totalClaimed) * 100) : 0;
                      const safeRate = Math.max(0, Math.min(100, Number.isFinite(completionRate) ? completionRate : 0));
                      const avgHoursValue = typeof s.avgResolutionHours === "number" && Number.isFinite(s.avgResolutionHours) ? s.avgResolutionHours : 0;
                      const totalInProgress = s.totalInProgress ?? 0;
                      const staffName = s.name || "Không rõ tên";
                      const staffEmail = s.email || "Không có email";
                      return (
                      <tr key={s.id} className="hover:bg-app/60 dark:hover:bg-slate-700/40 transition-colors duration-100">
                        <th scope="row" className="px-4 py-3 text-left">
                          <p className="font-medium text-main dark:text-slate-100">{staffName}</p>
                          <p className="text-xs font-medium text-main dark:text-slate-200 font-mono tabular">{staffEmail}</p>
                        </th>
                        <td
                          className="px-4 py-3 min-w-[180px]"
                          aria-label={`${staffName}: đã xử lý ${s.totalResolved} trên ${totalClaimed}, tỷ lệ ${safeRate}%`}
                        >
                          <span className="text-sm font-medium text-main dark:text-slate-100 tabular">
                            {s.totalResolved}/{totalClaimed} ({safeRate}%)
                          </span>
                        </td>
                        <td className="px-4 py-3 text-center font-semibold text-main dark:text-slate-100 tabular">{s.totalResolved}</td>
                        <td className="px-4 py-3 text-center tabular">
                          <span
                            className="text-sm font-semibold text-main dark:text-slate-100"
                            aria-label={`${staffName}: ${totalInProgress} ticket đang xử lý`}
                          >
                            {totalInProgress}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-center text-main dark:text-slate-100 tabular hidden lg:table-cell">{s.byCategory?.HARDWARE || 0}</td>
                        <td className="px-4 py-3 text-center text-main dark:text-slate-100 tabular hidden lg:table-cell">{s.byCategory?.SOFTWARE || 0}</td>
                        <td className="px-4 py-3 text-center text-main dark:text-slate-100 tabular hidden lg:table-cell">{s.byCategory?.NETWORK || 0}</td>
                        <td className="px-4 py-3 text-center text-main dark:text-slate-100 tabular hidden xl:table-cell">{s.byCategory?.ACCOUNT || 0}</td>
                        <td className="px-4 py-3 text-center text-main dark:text-slate-100 tabular hidden xl:table-cell">{s.byCategory?.OTHER || 0}</td>
                        <td className="px-4 py-3 text-center text-main dark:text-slate-100 tabular" aria-label={formatDurationHours(avgHoursValue)}>
                          {formatDurationHours(avgHoursValue)}
                        </td>
                      </tr>
                      );
                    })}
                </tbody>
              </table>
            </div>
          )}
        </div>

      </div>
    </div>
  );
}
