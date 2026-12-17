"use client";
import { useState } from "react";
import useSWR from "swr";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/utils";
import { X, Search } from "lucide-react";

interface AssetLocation { id: string; name: string; type: string; address: string | null }
interface AvailableAsset { id: string; assetTag: string; name: string; type: string | null; rfidTag: string | null }

const LOCATION_TYPE_LABELS: Record<string, string> = {
  CONSTRUCTION_SITE: "Công trường",
  OFFICE:            "Văn phòng",
  WAREHOUSE:         "Kho",
};
const LOCATION_TYPE_BADGE: Record<string, string> = {
  CONSTRUCTION_SITE: "bg-orange-100 text-orange-700",
  OFFICE:            "bg-blue-100 text-blue-700",
  WAREHOUSE:         "bg-app text-muted",
};

interface Props {
  open: boolean;
  onClose: () => void;
  onCreated: () => void;
}

const fetcher = (url: string) =>
  fetch(url, { credentials: "include" }).then(async (r) => {
    if (!r.ok) {
      const text = await r.text();
      let msg = `HTTP ${r.status}`;
      try { msg = JSON.parse(text).error ?? msg; } catch { /* non-JSON */ }
      return Promise.reject(new Error(msg));
    }
    return r.json();
  });
const inputClass = "w-full px-3 py-2 text-sm border border-border rounded-lg bg-surface text-main outline-none focus:border-[#10CFC9] focus:ring-2 focus:ring-[#10CFC9]/15";

export function CreateTransferModal({ open, onClose, onCreated }: Props) {
  const [originId, setOriginId] = useState("");
  const [destinationId, setDestinationId] = useState("");
  const [selectedAssetIds, setSelectedAssetIds] = useState<string[]>([]);
  const [selectedAssetMap, setSelectedAssetMap] = useState<Map<string, AvailableAsset>>(new Map());
  const [notes, setNotes] = useState("");
  const [contactPerson, setContactPerson] = useState("");
  const [assetSearch, setAssetSearch] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const { data: locationsData } = useSWR<{ data: AssetLocation[] }>(open ? "/api/assets/locations" : null, fetcher);
  const locations = locationsData?.data ?? [];

  const assetParams = new URLSearchParams({ status: "IN_STOCK" });
  if (originId) assetParams.set("locationId", originId);
  if (assetSearch.trim()) assetParams.set("q", assetSearch.trim());
  const { data: assetsData, isLoading: assetsLoading, error: assetsError } = useSWR<{ data: AvailableAsset[] }>(
    open && originId ? `/api/assets?${assetParams}` : null,
    fetcher
  );
  const availableAssets = assetsData?.data ?? [];

  function reset() {
    setOriginId(""); setDestinationId(""); setSelectedAssetIds([]);
    setSelectedAssetMap(new Map());
    setNotes(""); setContactPerson(""); setAssetSearch(""); setError(null);
  }

  function handleClose() { reset(); onClose(); }

  function toggleAsset(id: string, asset?: AvailableAsset) {
    setSelectedAssetIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
    setSelectedAssetMap((prev) => {
      const next = new Map(prev);
      if (next.has(id)) next.delete(id);
      else if (asset) next.set(id, asset);
      return next;
    });
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!originId || !destinationId || selectedAssetIds.length === 0) {
      setError("Vui lòng chọn điểm xuất, điểm nhập và ít nhất 1 thiết bị.");
      return;
    }
    if (originId === destinationId) {
      setError("Điểm xuất và điểm nhập không được trùng nhau.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch("/api/assets/transfers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ originId, destinationId, assetIds: selectedAssetIds, notes, contactPerson }),
      });
      if (!res.ok) {
        let msg = "Lỗi khi tạo phiếu";
        try { const j = await res.json(); msg = j.error ?? msg; } catch { /* non-JSON body */ }
        throw new Error(msg);
      }
      reset();
      onCreated();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Lỗi");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal open={open} onClose={handleClose} title="Tạo phiếu chuyển tài sản">
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        {/* Origin / Destination */}
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-[11px] font-semibold text-muted mb-1">Điểm xuất *</label>
            <select value={originId} onChange={(e) => { const next = e.target.value; setOriginId(next); setDestinationId((prev) => prev === next ? "" : prev); setSelectedAssetIds([]); setSelectedAssetMap(new Map()); setAssetSearch(""); }} className={inputClass} required>
              <option value="">— Chọn đơn vị —</option>
              {locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-muted mb-1">Điểm nhập *</label>
            <select value={destinationId} onChange={(e) => setDestinationId(e.target.value)} className={inputClass} required>
              <option value="">— Chọn đơn vị —</option>
              {locations.filter((l) => l.id !== originId).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </select>
          </div>
        </div>

        {/* Destination info card */}
        {(() => {
          const dest = destinationId ? locations.find((l) => l.id === destinationId) : null;
          if (!dest) return null;
          return (
            <div className="flex items-start gap-2 px-3 py-2.5 bg-blue-50 border border-blue-100 rounded-lg">
              <span className={cn("text-[10px] font-semibold px-1.5 py-0.5 rounded shrink-0 mt-0.5", LOCATION_TYPE_BADGE[dest.type] ?? "bg-app text-muted")}>
                {LOCATION_TYPE_LABELS[dest.type] ?? dest.type}
              </span>
              <div className="min-w-0">
                <p className="text-[12px] font-semibold text-main">{dest.name}</p>
                {dest.address && <p className="text-[11px] text-muted truncate">{dest.address}</p>}
              </div>
            </div>
          );
        })()}

        {/* Asset picker */}
        <div>
          <label className="block text-[11px] font-semibold text-muted mb-1">
            Thiết bị * {selectedAssetIds.length > 0 && <span className="text-[#10CFC9]">({selectedAssetIds.length} đã chọn)</span>}
          </label>
          {!originId ? (
            <p className="text-[12px] text-muted italic px-1">Chọn điểm xuất trước để xem danh sách thiết bị.</p>
          ) : (
            <div className="border border-border rounded-lg overflow-hidden">
              <div className="px-3 py-2 border-b border-border bg-app flex items-center gap-2">
                <Search size={12} className="text-muted flex-shrink-0" />
                <input
                  type="text"
                  placeholder="Tìm tên, tag..."
                  value={assetSearch}
                  onChange={(e) => setAssetSearch(e.target.value)}
                  className="flex-1 text-[12px] bg-transparent outline-none text-main placeholder:text-muted"
                />
              </div>
              <div className="max-h-40 overflow-y-auto divide-y divide-border">
                {assetsLoading ? (
                  <p className="text-[12px] text-muted italic px-3 py-3">Đang tải...</p>
                ) : assetsError ? (
                  <p className="text-[12px] text-red-500 italic px-3 py-3">Không tải được thiết bị. Vui lòng thử lại.</p>
                ) : availableAssets.length === 0 ? (
                  <p className="text-[12px] text-muted italic px-3 py-3">Không có thiết bị khả dụng tại điểm xuất này.</p>
                ) : availableAssets.map((a) => {
                  const checked = selectedAssetIds.includes(a.id);
                  return (
                    <label key={a.id} className={cn("flex items-center gap-3 px-3 py-2 cursor-pointer hover:bg-app transition-colors", checked && "bg-[#10CFC9]/5")}>
                      <input type="checkbox" checked={checked} onChange={() => toggleAsset(a.id, a)} className="rounded border-border text-[#10CFC9] accent-[#10CFC9]" />
                      <div className="flex-1 min-w-0">
                        <p className="text-[13px] font-medium text-main truncate">{a.name}</p>
                        <p className="text-[11px] text-muted font-mono">{a.assetTag}{a.type ? ` · ${a.type}` : ""}</p>
                      </div>
                      {a.rfidTag && <span className="text-[10px] font-mono text-muted bg-app px-1.5 py-0.5 rounded shrink-0">RFID</span>}
                    </label>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Selected chips — use selectedAssetMap so chips persist through search filter changes */}
        {selectedAssetIds.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {selectedAssetIds.map((id) => {
              const a = selectedAssetMap.get(id);
              return (
                <span key={id} className="inline-flex items-center gap-1 text-[11px] bg-[#10CFC9]/10 text-[#10CFC9] px-2 py-0.5 rounded-full">
                  {a?.assetTag ?? id}
                  <button type="button" onClick={() => toggleAsset(id)} className="hover:text-red-500 transition-colors">
                    <X size={10} />
                  </button>
                </span>
              );
            })}
          </div>
        )}

        {/* Meta fields */}
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-[11px] font-semibold text-muted mb-1">Người liên hệ nhận</label>
            <input type="text" value={contactPerson} onChange={(e) => setContactPerson(e.target.value)} placeholder="Họ tên..." className={inputClass} />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-muted mb-1">Ghi chú</label>
            <input type="text" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Lý do, ghi chú..." className={inputClass} />
          </div>
        </div>

        {error && <p className="text-[12px] text-red-500 bg-red-50 px-3 py-2 rounded-lg">{error}</p>}

        <div className="flex justify-end gap-2 pt-1">
          <Button variant="secondary" size="sm" type="button" onClick={handleClose}>Huỷ</Button>
          <Button variant="primary" size="sm" type="submit" loading={submitting} disabled={submitting || assetsLoading}>Tạo phiếu</Button>
        </div>
      </form>
    </Modal>
  );
}
