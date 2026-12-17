"use client";

import { useMemo, useState } from "react";
import useSWR from "swr";
import { RefreshCw, Search } from "lucide-react";
import { TopBar } from "@/components/layout/TopBar";
import { Skeleton } from "@/components/ui/Skeleton";
import { fetcher } from "@/lib/fetcher";

type EmailDeliveryStatus = "PENDING" | "SENDING" | "SENT" | "FAILED" | "TIMEOUT";

interface EmailDeliveryLog {
  id: string;
  idempotencyKey: string;
  type: string;
  to: string | null;
  subject: string;
  entityType: string | null;
  entityId: string | null;
  status: EmailDeliveryStatus;
  attempt: number;
  statusCode: number | null;
  error: string | null;
  requestBodySize: number | null;
  sentAt: string | null;
  createdAt: string;
  updatedAt: string;
}

interface EmailDeliveryResponse {
  data: EmailDeliveryLog[];
  total: number;
  page: number;
  limit: number;
  summary: Record<EmailDeliveryStatus, number>;
}

const STATUSES: Array<{ value: "" | EmailDeliveryStatus; label: string }> = [
  { value: "", label: "Tất cả trạng thái" },
  { value: "PENDING", label: "Đang chờ" },
  { value: "SENDING", label: "Đang gửi" },
  { value: "SENT", label: "Đã giao cho PA" },
  { value: "FAILED", label: "Lỗi" },
  { value: "TIMEOUT", label: "Timeout" },
];

const TYPES = [
  ["", "Tất cả loại mail"],
  ["REQUEST_COMPLETION", "Request hoàn thành"],
  ["REQUEST_CLAIM", "Request tiếp nhận"],
  ["REQUEST_STATUS_CHANGE", "Request đổi trạng thái"],
  ["GENERIC_NOTIFICATION", "Thông báo chung"],
  ["ASSET_MANAGER_APPROVAL", "Asset manager duyệt"],
  ["ASSET_IT_APPROVAL", "Asset cấp 2 duyệt"],
  ["ASSET_EXPORT_NOTIFICATION", "Asset xuất kho"],
  ["ASSET_IMPORT_NOTIFICATION", "Asset nhập kho"],
] as const;

const STATUS_STYLE: Record<EmailDeliveryStatus, string> = {
  PENDING: "bg-amber-100 text-amber-900 border-amber-300",
  SENDING: "bg-sky-100 text-sky-900 border-sky-300",
  SENT: "bg-emerald-100 text-emerald-900 border-emerald-300",
  FAILED: "bg-red-100 text-red-900 border-red-300",
  TIMEOUT: "bg-orange-100 text-orange-900 border-orange-300",
};

const STATUS_LABEL: Record<EmailDeliveryStatus, string> = {
  PENDING: "Đang chờ",
  SENDING: "Đang gửi",
  SENT: "Đã giao PA",
  FAILED: "Lỗi",
  TIMEOUT: "Timeout",
};

const TH = "px-4 py-2.5 text-left text-xs font-semibold text-main";
const TD = "px-4 py-3 align-top text-xs text-muted";
const cardStyle = {
  border: "1px solid rgb(var(--color-border))",
  boxShadow: "0 1px 3px rgba(22,49,94,0.06), 0 4px 12px rgba(22,49,94,0.04)",
};

export default function EmailDeliveryLogsPage() {
  const [status, setStatus] = useState("");
  const [type, setType] = useState("");
  const [q, setQ] = useState("");
  const [applied, setApplied] = useState({ status: "", type: "", q: "" });

  const url = useMemo(() => {
    const params = new URLSearchParams({ limit: "50" });
    if (applied.status) params.set("status", applied.status);
    if (applied.type) params.set("type", applied.type);
    if (applied.q) params.set("q", applied.q);
    return `/api/admin/email-delivery-logs?${params.toString()}`;
  }, [applied]);

  const { data, error, isLoading, mutate } = useSWR<EmailDeliveryResponse>(url, fetcher);
  const logs = data?.data ?? [];
  const summary = data?.summary ?? { PENDING: 0, SENDING: 0, SENT: 0, FAILED: 0, TIMEOUT: 0 };

  function applyFilters(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setApplied({ status, type, q: q.trim() });
  }

  return (
    <div className="flex h-full flex-col">
      <TopBar title="Power Automate Monitor" />
      <div className="flex-1 space-y-5 overflow-auto p-6">
        <section aria-labelledby="email-summary-title">
          <h2 id="email-summary-title" className="sr-only">Tóm tắt trạng thái mail Power Automate</h2>
          <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
            {STATUSES.slice(1).map(({ value, label }) => (
              <li key={value} className="min-h-24 rounded-xl bg-surface p-4" style={cardStyle}>
                <p className="text-xs font-semibold text-muted">{label}</p>
                <p className="mt-2 font-display text-2xl font-bold tabular text-main">
                  {summary[value as EmailDeliveryStatus] ?? 0}
                </p>
              </li>
            ))}
          </ul>
        </section>

        <form onSubmit={applyFilters} className="flex flex-wrap items-end gap-3 rounded-xl bg-surface p-4" style={cardStyle}>
          <fieldset className="contents">
            <legend className="sr-only">Bộ lọc nhật ký mail Power Automate</legend>
            <label htmlFor="email-log-status" className="block">
              <span className="mb-1.5 block text-xs font-semibold text-main">Trạng thái</span>
              <select
                id="email-log-status"
                value={status}
                onChange={(event) => setStatus(event.target.value)}
                className="h-10 rounded-lg border border-border bg-surface px-3 text-sm text-main focus:border-turquoise focus:outline-none focus:ring-2 focus:ring-turquoise/30"
              >
                {STATUSES.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
              </select>
            </label>
            <label htmlFor="email-log-type" className="block">
              <span className="mb-1.5 block text-xs font-semibold text-main">Loại mail</span>
              <select
                id="email-log-type"
                value={type}
                onChange={(event) => setType(event.target.value)}
                className="h-10 rounded-lg border border-border bg-surface px-3 text-sm text-main focus:border-turquoise focus:outline-none focus:ring-2 focus:ring-turquoise/30"
              >
                {TYPES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
            <label htmlFor="email-log-query" className="block min-w-64 flex-1">
              <span className="mb-1.5 block text-xs font-semibold text-main">Tìm kiếm</span>
              <span className="flex h-10 items-center rounded-lg border border-border bg-surface px-3 focus-within:border-turquoise focus-within:ring-2 focus-within:ring-turquoise/30">
                <Search size={15} className="mr-2 text-muted" aria-hidden="true" />
                <input
                  id="email-log-query"
                  type="search"
                  value={q}
                  onChange={(event) => setQ(event.target.value)}
                  placeholder="Subject, entity, idempotency key, email"
                  className="min-w-0 flex-1 bg-transparent text-sm text-main outline-none placeholder:text-muted"
                />
              </span>
            </label>
            <button
              type="submit"
              className="inline-flex h-10 items-center justify-center rounded-lg bg-[#0B1F3B] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#16315E] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-turquoise focus-visible:ring-offset-2"
            >
              Áp dụng
            </button>
            <button
              type="button"
              onClick={() => mutate()}
              aria-label="Tải lại nhật ký Power Automate"
              className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-border text-main transition-colors hover:bg-app focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-turquoise focus-visible:ring-offset-2"
            >
              <RefreshCw size={16} />
            </button>
          </fieldset>
        </form>

        <div className="overflow-hidden rounded-xl bg-surface" style={cardStyle}>
          <div className="border-b border-border px-5 py-3.5">
            <p className="text-sm font-medium text-main">
              Nhật ký giao mail cho Power Automate <span className="ml-1 text-xs text-muted tabular">({data?.total ?? 0})</span>
            </p>
          </div>

          {error ? (
            <div role="alert" className="m-5 rounded-lg border border-red-100 bg-red-50 p-4 text-sm text-red-700">
              <p>Không tải được nhật ký Power Automate.</p>
              <button type="button" onClick={() => mutate()} className="mt-2 text-xs font-semibold underline" aria-label="Thử tải lại nhật ký Power Automate">
                Thử tải lại nhật ký
              </button>
            </div>
          ) : isLoading ? (
            <div className="space-y-3 p-5">
              {Array.from({ length: 5 }).map((_, index) => <Skeleton key={index} className="h-10 w-full rounded-lg" />)}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <caption className="sr-only">Nhật ký mail được app giao cho Power Automate</caption>
                <thead>
                  <tr className="border-b border-border bg-app/60">
                    <th scope="col" className={TH}>Thời gian</th>
                    <th scope="col" className={TH}>Trạng thái</th>
                    <th scope="col" className={TH}>Loại</th>
                    <th scope="col" className={TH}>Người nhận</th>
                    <th scope="col" className={TH}>Subject</th>
                    <th scope="col" className={TH}>Entity</th>
                    <th scope="col" className={TH}>Lần thử</th>
                    <th scope="col" className={TH}>Lỗi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {logs.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="px-5 py-10 text-center text-sm text-muted">
                        Chưa có log mail nào khớp bộ lọc.
                      </td>
                    </tr>
                  ) : logs.map((log) => (
                    <tr key={log.id} className="transition-colors hover:bg-app/60">
                      <td className={`${TD} whitespace-nowrap tabular`}>{formatDate(log.createdAt)}</td>
                      <td className={TD}>
                        <span className={`inline-flex rounded-md border px-2 py-0.5 font-semibold ${STATUS_STYLE[log.status]}`}>
                          {STATUS_LABEL[log.status]}
                        </span>
                      </td>
                      <td className={TD}>
                        <span className="font-mono text-[11px] text-main">{log.type}</span>
                      </td>
                      <td className={`${TD} whitespace-nowrap`}>{log.to ?? "—"}</td>
                      <td className={`${TD} min-w-64 max-w-md`}>
                        <span className="line-clamp-2 text-main">{log.subject}</span>
                        <span className="mt-1 block font-mono text-[10px] text-muted">{log.idempotencyKey}</span>
                      </td>
                      <td className={TD}>
                        {log.entityType || log.entityId ? (
                          <span className="font-mono text-[11px] text-muted">{log.entityType ?? "ENTITY"}:{log.entityId ?? "—"}</span>
                        ) : "—"}
                      </td>
                      <td className={`${TD} text-center tabular`}>{log.attempt}</td>
                      <td className={`${TD} max-w-xs`}>
                        {log.error ? (
                          <span className="line-clamp-2 text-red-800">Lỗi: {log.statusCode ? `${log.statusCode}: ` : ""}{log.error}</span>
                        ) : (
                          <span className="text-muted">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function formatDate(value: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("vi-VN", {
    dateStyle: "short",
    timeStyle: "short",
  }).format(date);
}
