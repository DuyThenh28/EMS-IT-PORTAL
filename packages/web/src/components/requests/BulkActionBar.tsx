"use client";
import { useState } from "react";
import { X, UserCheck, CheckCircle, Download } from "lucide-react";
import { cn } from "@/lib/utils";
import { Spinner } from "@/components/ui/Spinner";
import { useToast } from "@/components/ui/Toast";

interface BulkActionBarProps {
  selectedIds:  string[];
  onClear:      () => void;
  onDone:       () => void;
}

export function BulkActionBar({ selectedIds, onClear, onDone }: BulkActionBarProps) {
  const { toast } = useToast();
  const [loading, setLoading] = useState<string | null>(null);

  const count = selectedIds.length;

  async function handleClose() {
    setLoading("close");
    try {
      const res = await fetch("/api/requests/bulk", {
        method:  "POST",
        headers: { "Content-Type": "application/json" },
        body:    JSON.stringify({ action: "close", ids: selectedIds }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body?.error ?? "Lỗi");
      toast(`Đã đóng ${count} yêu cầu.`, "success");
      onDone();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Lỗi khi đóng", "error");
    } finally {
      setLoading(null);
    }
  }

  function handleExport() {
    // Build CSV from selected IDs — just triggers the reports API
    const params = new URLSearchParams({ ids: selectedIds.join(",") });
    window.open(`/api/admin/reports/cases?${params}`, "_blank");
  }

  return (
    <div
      className={cn(
        "fixed bottom-6 left-1/2 -translate-x-1/2 z-50 transition-all duration-300",
        count > 0 ? "opacity-100 translate-y-0" : "opacity-0 translate-y-4 pointer-events-none"
      )}
    >
      <div className="flex items-center gap-2 px-4 py-3 rounded-xl bg-navy shadow-[0_8px_32px_rgba(22,49,94,0.35)] border border-white/10">
        {/* Count */}
        <span className="text-sm font-semibold text-white/90 pr-2 border-r border-white/20">
          {count} đã chọn
        </span>

        {/* Actions */}
        <button
          onClick={handleClose}
          disabled={!!loading}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-surface/10 text-white hover:bg-surface/20 transition-colors disabled:opacity-50"
        >
          {loading === "close" ? <Spinner className="w-3 h-3" /> : <CheckCircle size={13} />}
          Đóng
        </button>

        <button
          onClick={handleExport}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-surface/10 text-white hover:bg-surface/20 transition-colors"
        >
          <Download size={13} />
          Xuất CSV
        </button>

        {/* Clear */}
        <button
          onClick={onClear}
          className="p-1.5 rounded-lg text-white/60 hover:text-white hover:bg-surface/10 transition-colors ml-1"
          title="Bỏ chọn tất cả"
        >
          <X size={14} />
        </button>
      </div>
    </div>
  );
}
