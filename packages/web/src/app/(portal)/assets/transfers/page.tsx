"use client";
import { useRef, useState } from "react";
import useSWR from "swr";
import { useSession } from "next-auth/react";
import { TopBar } from "@/components/layout/TopBar";
import { Spinner } from "@/components/ui/Spinner";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { useToast } from "@/components/ui/Toast";
import { RFIDScanModal } from "@/components/assets/RFIDScanModal";
import { CreateTransferModal } from "@/components/assets/CreateTransferModal";
import { TransferMilestone } from "@/components/assets/TransferMilestone";
import { cn, formatDateOnly } from "@/lib/utils";
import { Plus, Truck, PackageCheck, X } from "lucide-react";

interface TransferItem {
  id: string;
  assetId: string;
  status: string;
  asset: { id: string; assetTag: string; name: string; rfidTag: string | null };
}

interface Transfer {
  id: string;
  requestNumber: string;
  status: "PENDING_APPROVAL" | "PENDING_IT_APPROVAL" | "PENDING_EXPORT" | "PENDING_IMPORT" | "COMPLETED" | "CANCELLED";
  origin: { id: string; name: string };
  destination: { id: string; name: string };
  createdBy: { id: string; name: string };
  exportGuard: { id: string; name: string } | null;
  importGuard: { id: string; name: string } | null;
  notes: string | null;
  contactPerson: string | null;
  exportConfirmedAt: string | null;
  importConfirmedAt: string | null;
  managerName: string | null;
  approvedBy: string | null;
  approvedAt: string | null;
  itApprovedAt: string | null;
  itApprovedBy: string | null;
  items: TransferItem[];
  createdAt: string;
}

const fetcher = (url: string) =>
  fetch(url, { credentials: "include" }).then((r) => {
    if (!r.ok) return r.json().then((e) => Promise.reject(e));
    return r.json();
  });

const STATUS_TABS = [
  { label: "Tất cả",             value: "" },
  { label: "Chờ cấp 1 duyệt",    value: "PENDING_APPROVAL" },
  { label: "Chờ cấp 2 duyệt",    value: "PENDING_IT_APPROVAL" },
  { label: "Chờ xuất kho",       value: "PENDING_EXPORT" },
  { label: "Đang vận chuyển",    value: "PENDING_IMPORT" },
  { label: "Hoàn thành",         value: "COMPLETED" },
  { label: "Đã huỷ",             value: "CANCELLED" },
];

const STATUS_BADGE: Record<string, string> = {
  PENDING_APPROVAL:    "bg-violet-100 text-violet-700",
  PENDING_IT_APPROVAL: "bg-indigo-100 text-indigo-700",
  PENDING_EXPORT:      "bg-app text-muted",
  PENDING_IMPORT:      "bg-amber-100 text-amber-700",
  COMPLETED:           "bg-emerald-100 text-emerald-700",
  CANCELLED:           "bg-red-100 text-red-600",
};

const STATUS_LABELS: Record<string, string> = {
  PENDING_APPROVAL:    "Chờ cấp 1 duyệt",
  PENDING_IT_APPROVAL: "Chờ cấp 2 duyệt",
  PENDING_EXPORT:      "Chờ xuất kho",
  PENDING_IMPORT:      "Đang vận chuyển",
  COMPLETED:           "Hoàn thành",
  CANCELLED:           "Đã huỷ",
};

const STATUS_SYMBOLS: Record<string, string> = {
  PENDING_APPROVAL:    "1",
  PENDING_IT_APPROVAL: "2",
  PENDING_EXPORT:      "→",
  PENDING_IMPORT:      "↘",
  COMPLETED:           "✓",
  CANCELLED:           "×",
};

function statusTabId(value: string) {
  return `asset-transfer-tab-${value || "all"}`;
}

export default function TransfersPage() {
  const { data: session } = useSession();
  const userRole = (session?.user as any)?.role as string | undefined;
  const isAdmin = userRole === "ADMIN" || userRole === "IT";
  const isSecurity = userRole === "SECURITY";

  const [statusFilter, setStatusFilter] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [rfidModal, setRfidModal] = useState<{ mode: "export" | "import"; transfer: Transfer } | null>(null);
  const statusTabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const { toast } = useToast();

  const params = new URLSearchParams();
  if (statusFilter) params.set("status", statusFilter);
  const url = `/api/assets/transfers${params.toString() ? `?${params}` : ""}`;
  const activeStatusTabId = statusTabId(statusFilter);

  const { data, isLoading, error: fetchError, mutate } = useSWR<{ data: Transfer[] }>(url, fetcher);
  const transfers = data?.data ?? [];
  const selected = transfers.find((t) => t.id === selectedId) ?? null;

  async function handleRFIDConfirm(scannedAssetIds: string[]) {
    if (!rfidModal) return;
    const { mode, transfer } = rfidModal;
    const endpoint = mode === "export"
      ? `/api/assets/transfers/${transfer.id}/export`
      : `/api/assets/transfers/${transfer.id}/import`;

    // Convert scanned assetIds → transferItem IDs (what the backend expects)
    const scannedItemIds = transfer.items
      .filter((it) => scannedAssetIds.includes(it.assetId))
      .map((it) => it.id);

    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ scannedItemIds }),
    });
    if (!res.ok) {
      let msg = "Lỗi xác nhận RFID";
      try { const err = await res.json(); msg = err.error ?? msg; } catch { /* non-JSON */ }
      toast(msg, "error");
      throw new Error(msg);
    }
    const label = mode === "export" ? "Xuất kho thành công" : "Nhập kho thành công";
    toast(label, "success");
    setRfidModal(null);
    await mutate();
  }

  async function handleDelete(id: string) {
    const res = await fetch(`/api/assets/transfers/${id}`, { method: "DELETE", credentials: "include" });
    if (!res.ok) { toast("Lỗi khi xoá phiếu", "error"); return; }
    toast("Đã xoá phiếu chuyển", "success");
    if (selectedId === id) setSelectedId(null);
    await mutate();
  }

  function selectStatusTab(index: number) {
    const nextTab = STATUS_TABS[index] ?? STATUS_TABS[0];
    setStatusFilter(nextTab.value);
    setSelectedId(null);
    statusTabRefs.current[index]?.focus();
  }

  function handleStatusTabKeyDown(event: React.KeyboardEvent<HTMLButtonElement>, index: number) {
    if (event.key === "ArrowRight") {
      event.preventDefault();
      selectStatusTab((index + 1) % STATUS_TABS.length);
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      selectStatusTab((index - 1 + STATUS_TABS.length) % STATUS_TABS.length);
    } else if (event.key === "Home") {
      event.preventDefault();
      selectStatusTab(0);
    } else if (event.key === "End") {
      event.preventDefault();
      selectStatusTab(STATUS_TABS.length - 1);
    }
  }

  return (
    <div className="flex flex-col h-full">
      <h1 className="sr-only">Phiếu chuyển tài sản</h1>
      <TopBar title="Phiếu chuyển tài sản">
        {!isSecurity && (
          <Button variant="primary" size="sm" onClick={() => setCreateOpen(true)}>
            <Plus size={13} className="mr-1" /> Tạo phiếu
          </Button>
        )}
      </TopBar>

      {/* Status tabs */}
      <div role="tablist" aria-label="Lọc phiếu chuyển theo trạng thái" className="bg-surface border-b border-border px-5 flex gap-0 overflow-x-auto">
        {STATUS_TABS.map((tab, index) => (
          <button
            key={tab.value}
            id={statusTabId(tab.value)}
            ref={(node) => { statusTabRefs.current[index] = node; }}
            role="tab"
            aria-selected={statusFilter === tab.value}
            aria-controls="asset-transfer-status-panel"
            tabIndex={statusFilter === tab.value ? 0 : -1}
            onClick={() => selectStatusTab(index)}
            onKeyDown={(event) => handleStatusTabKeyDown(event, index)}
            className={cn(
              "px-4 py-2.5 text-[13px] font-medium border-b-2 whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#10CFC9] focus-visible:ring-offset-2",
              statusFilter === tab.value
                ? "border-[#10CFC9] text-[#16315E]"
                : "border-transparent text-muted hover:text-main"
            )}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div id="asset-transfer-status-panel" role="tabpanel" aria-labelledby={activeStatusTabId} className="flex flex-1 overflow-hidden">
        {/* List */}
        <div className={cn(
          "flex flex-col overflow-hidden flex-shrink-0",
          selected ? "hidden md:flex md:w-[55%]" : "flex-1"
        )}>
          <div className="flex-1 overflow-auto bg-surface">
            {isLoading ? (
              <div className="flex justify-center py-16"><Spinner /></div>
            ) : fetchError ? (
              <div role="alert">
                <EmptyState title="Không tải được dữ liệu" description={fetchError?.message ?? "Lỗi kết nối đến server. Vui lòng thử lại."} />
              </div>
            ) : transfers.length === 0 ? (
              <EmptyState
                title="Không có phiếu chuyển nào"
                description={isSecurity ? "Chưa có phiếu nào cần quét RFID." : "Tạo phiếu mới để bắt đầu."}
              />
            ) : (
              <table className="w-full text-left">
                <thead className="sticky top-0 z-10">
                  <tr className="border-b border-border bg-app/90 backdrop-blur-sm">
                    <th className="px-4 py-3 text-[11px] font-semibold text-muted uppercase tracking-wider w-36">Mã phiếu</th>
                    <th className="px-4 py-3 text-[11px] font-semibold text-muted uppercase tracking-wider">Từ → Đến</th>
                    <th className="px-4 py-3 text-[11px] font-semibold text-muted uppercase tracking-wider w-24 text-center">SL</th>
                    <th className="px-4 py-3 text-[11px] font-semibold text-muted uppercase tracking-wider w-32">Trạng thái</th>
                    <th className="px-4 py-3 text-[11px] font-semibold text-muted uppercase tracking-wider w-24">Ngày tạo</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {transfers.map((t) => (
                    <tr
                      key={t.id}
                      className={cn(
                        "transition-colors hover:bg-app/60",
                        selectedId === t.id && "bg-[#16315E]/[0.03]"
                      )}
                    >
                      <td className="px-4 py-3">
                        <div className="flex flex-col items-start gap-1">
                          <span className="text-[12px] font-mono font-semibold text-[#16315E]">{t.requestNumber}</span>
                          <button
                            type="button"
                          onClick={() => setSelectedId(selectedId === t.id ? null : t.id)}
                          aria-expanded={selectedId === t.id}
                          aria-controls="asset-transfer-detail-panel"
                          aria-label={`Xem chi tiết phiếu ${t.requestNumber}`}
                            className="rounded border border-border px-2 py-1 text-[11px] font-semibold text-main transition-colors hover:bg-app focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#10CFC9] focus-visible:ring-offset-2"
                          >
                            Chi tiết
                          </button>
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <p className="text-[13px] text-main truncate max-w-[200px]">
                          {t.origin.name} <span className="text-muted">→</span> {t.destination.name}
                        </p>
                        <p className="text-[11px] text-muted">{t.createdBy.name}</p>
                      </td>
                      <td className="px-4 py-3 text-center">
                        <span className="text-[12px] font-semibold text-muted">{t.items.length}</span>
                      </td>
                      <td className="px-4 py-3">
                        <span className={cn("text-[11px] font-semibold px-2 py-0.5 rounded", STATUS_BADGE[t.status])}>
                          <span aria-hidden="true">{STATUS_SYMBOLS[t.status] ?? "•"} </span>{STATUS_LABELS[t.status] ?? t.status}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-[12px] text-muted tabular-nums">
                        {formatDateOnly(t.createdAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>

        {/* Detail pane */}
        {selected ? (
          <div id="asset-transfer-detail-panel" className="flex-1 border-l border-border bg-surface overflow-y-auto">
            <div className="px-5 py-4 border-b border-border flex items-start justify-between gap-3">
              <div>
                <p className="text-[11px] font-mono font-semibold text-[#16315E] mb-0.5">{selected.requestNumber}</p>
                <span className={cn("text-[11px] font-semibold px-2 py-0.5 rounded", STATUS_BADGE[selected.status])}>
                  <span aria-hidden="true">{STATUS_SYMBOLS[selected.status] ?? "•"} </span>{STATUS_LABELS[selected.status]}
                </span>
              </div>
              <button aria-label="Đóng chi tiết phiếu" onClick={() => setSelectedId(null)} className="p-1 rounded text-muted hover:bg-app focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#10CFC9] focus-visible:ring-offset-2">
                <X size={14} />
              </button>
            </div>

            <div className="px-5 py-4 space-y-4">
              {/* Milestone */}
              <TransferMilestone status={selected.status} />

              {/* Route */}
              <div className="flex items-center gap-2 p-3 bg-app rounded-lg">
                <div className="flex-1 text-center">
                  <p className="text-[11px] text-muted mb-0.5">Xuất từ</p>
                  <p className="text-[13px] font-semibold text-main">{selected.origin.name}</p>
                </div>
                <Truck size={16} className="text-muted flex-shrink-0" />
                <div className="flex-1 text-center">
                  <p className="text-[11px] text-muted mb-0.5">Nhập vào</p>
                  <p className="text-[13px] font-semibold text-main">{selected.destination.name}</p>
                </div>
              </div>

              {/* Meta */}
              <div className="grid grid-cols-2 gap-x-6 gap-y-3">
                {[
                  { label: "Người lập", value: selected.createdBy.name },
                  { label: "Người liên hệ", value: selected.contactPerson },
                  { label: "Cấp 1 duyệt", value: selected.approvedBy ? `${selected.approvedBy}${selected.approvedAt ? ` (${formatDateOnly(selected.approvedAt)})` : ""}` : null },
                  { label: "Cấp 2 duyệt", value: selected.itApprovedBy ? `${selected.itApprovedBy}${selected.itApprovedAt ? ` (${formatDateOnly(selected.itApprovedAt)})` : ""}` : null },
                  { label: "Xuất kho lúc", value: selected.exportConfirmedAt ? formatDateOnly(selected.exportConfirmedAt) : null },
                  { label: "Nhập kho lúc", value: selected.importConfirmedAt ? formatDateOnly(selected.importConfirmedAt) : null },
                  { label: "Ghi chú", value: selected.notes },
                ].map(({ label, value }) => value ? (
                  <div key={label}>
                    <p className="text-[11px] font-semibold text-muted uppercase tracking-wider mb-0.5">{label}</p>
                    <p className="text-[13px] text-main">{value}</p>
                  </div>
                ) : null)}
              </div>

              {/* Items */}
              <div>
                <h3 className="text-[11px] font-semibold text-muted uppercase tracking-wider mb-2">
                  Thiết bị ({selected.items.length})
                </h3>
                <div className="divide-y divide-border border border-border rounded-lg overflow-hidden">
                  {selected.items.map((it) => (
                    <div key={it.id} className="flex items-center gap-3 px-3 py-2.5">
                      <div className="flex-1 min-w-0">
                        <p className="text-[13px] font-medium text-main truncate">{it.asset.name}</p>
                        <p className="text-[11px] text-muted font-mono">{it.asset.assetTag}</p>
                      </div>
                      <span className={cn(
                        "text-[10px] font-semibold px-1.5 py-0.5 rounded shrink-0",
                        it.status === "PENDING" ? "bg-app text-muted" :
                        it.status === "SCANNED_EXPORT" ? "bg-amber-100 text-amber-700" :
                        "bg-emerald-100 text-emerald-700"
                      )}>
                        {it.status === "PENDING" ? "Chờ" : it.status === "SCANNED_EXPORT" ? "Đã xuất" : "Đã nhập"}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* RFID actions */}
              <div className="flex gap-2 pt-1">
                {(isSecurity || isAdmin) && selected.status === "PENDING_EXPORT" && (
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => setRfidModal({ mode: "export", transfer: selected })}
                  >
                    <PackageCheck size={13} className="mr-1" /> Quét Xuất kho
                  </Button>
                )}
                {(isSecurity || isAdmin) && selected.status === "PENDING_IMPORT" && (
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => setRfidModal({ mode: "import", transfer: selected })}
                  >
                    <PackageCheck size={13} className="mr-1" /> Quét Nhập kho
                  </Button>
                )}
                {isAdmin && (
                  selected.status === "PENDING_APPROVAL" ||
                  selected.status === "PENDING_IT_APPROVAL" ||
                  selected.status === "PENDING_EXPORT" ||
                  selected.status === "PENDING_IMPORT"
                ) && (
                  <Button
                    variant="danger"
                    size="sm"
                    onClick={() => handleDelete(selected.id)}
                  >
                    Huỷ phiếu
                  </Button>
                )}
              </div>
            </div>
          </div>
        ) : (
          <div className="hidden md:flex flex-1 items-center justify-center bg-app/50 border-l border-border">
            <p className="text-sm text-muted">Chọn phiếu để xem chi tiết</p>
          </div>
        )}
      </div>

      <CreateTransferModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onCreated={() => { setCreateOpen(false); mutate(); toast("Đã tạo phiếu chuyển.", "success"); }}
      />

      {rfidModal && (
        <RFIDScanModal
          open={!!rfidModal}
          onClose={() => setRfidModal(null)}
          mode={rfidModal.mode}
          transferId={rfidModal.transfer.id}
          items={rfidModal.transfer.items}
          onConfirm={handleRFIDConfirm}
        />
      )}
    </div>
  );
}
