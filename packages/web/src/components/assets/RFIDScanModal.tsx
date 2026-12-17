"use client";
import { useState, useEffect, useRef } from "react";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/utils";
import { Wifi, CheckCircle2, XCircle } from "lucide-react";

interface TransferItem {
  id: string;
  assetId: string;
  status: string;
  asset: { id: string; assetTag: string; name: string; rfidTag: string | null };
}

interface Props {
  open: boolean;
  onClose: () => void;
  mode: "export" | "import";
  transferId: string;
  items: TransferItem[];
  onConfirm: (scannedAssetIds: string[]) => Promise<void>;
}

const SCAN_DELAY_MS = 600;

export function RFIDScanModal({ open, onClose, mode, transferId, items, onConfirm }: Props) {
  const [scanned, setScanned] = useState<Set<string>>(new Set());
  const [scanning, setScanning] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [lastScanned, setLastScanned] = useState<string | null>(null);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const pendingItems = items.filter((it) =>
    mode === "export" ? it.status === "PENDING" : it.status === "SCANNED_EXPORT"
  );

  useEffect(() => {
    if (!open) {
      if (intervalRef.current) clearInterval(intervalRef.current);
      setScanned(new Set());
      setScanning(false);
      setLastScanned(null);
    }
    return () => { if (intervalRef.current) clearInterval(intervalRef.current); };
  }, [open]);

  function startScan() {
    if (pendingItems.length === 0) return;
    setScanning(true);

    const unscannedItems = pendingItems.filter((it) => !scanned.has(it.assetId));
    let idx = 0;

    intervalRef.current = setInterval(() => {
      if (idx >= unscannedItems.length) {
        clearInterval(intervalRef.current!);
        setScanning(false);
        return;
      }
      const item = unscannedItems[idx];
      setScanned((prev) => { const s = new Set(prev); s.add(item.assetId); return s; });
      setLastScanned(item.asset.assetTag);
      idx++;
    }, SCAN_DELAY_MS);
  }

  function stopScan() {
    if (intervalRef.current) clearInterval(intervalRef.current);
    setScanning(false);
  }

  async function handleConfirm() {
    setConfirming(true);
    try {
      await onConfirm(Array.from(scanned));
      onClose();
    } finally {
      setConfirming(false);
    }
  }

  const allScanned = pendingItems.length > 0 && pendingItems.every((it) => scanned.has(it.assetId));
  const modeLabel = mode === "export" ? "Xuất kho" : "Nhập kho";

  return (
    <Modal open={open} onClose={onClose} title={`Quét RFID — ${modeLabel}`}>
      <div className="flex flex-col gap-4">
        {/* Scanner visual */}
        <div className="flex flex-col items-center py-4 bg-app rounded-lg border border-dashed border-border">
          <div className={cn(
            "w-16 h-16 rounded-full flex items-center justify-center mb-3 transition-colors",
            scanning ? "bg-[#10CFC9]/20 animate-pulse" : allScanned ? "bg-emerald-100" : "bg-app"
          )}>
            <Wifi size={28} className={cn(
              scanning ? "text-[#10CFC9]" : allScanned ? "text-emerald-600" : "text-muted"
            )} />
          </div>
          {scanning && (
            <p className="text-[13px] text-muted font-medium">
              Đang quét… {lastScanned && <span className="text-[#10CFC9]">{lastScanned}</span>}
            </p>
          )}
          {!scanning && allScanned && (
            <p className="text-[13px] text-emerald-600 font-semibold">Quét xong — {scanned.size} thiết bị</p>
          )}
          {!scanning && !allScanned && (
            <p className="text-[13px] text-muted">{scanned.size}/{pendingItems.length} thiết bị đã quét</p>
          )}
        </div>

        {/* Item list */}
        <div className="max-h-48 overflow-y-auto divide-y divide-border rounded-lg border border-border">
          {pendingItems.map((it) => {
            const done = scanned.has(it.assetId);
            return (
              <div key={it.id} className="flex items-center gap-3 px-3 py-2.5">
                {done
                  ? <CheckCircle2 size={15} className="text-emerald-500 flex-shrink-0" />
                  : <XCircle size={15} className="text-muted flex-shrink-0" />
                }
                <div className="flex-1 min-w-0">
                  <p className="text-[13px] font-medium text-main truncate">{it.asset.name}</p>
                  <p className="text-[11px] text-muted font-mono">{it.asset.assetTag}</p>
                </div>
                {it.asset.rfidTag && (
                  <span className="text-[10px] font-mono text-muted bg-app px-1.5 py-0.5 rounded truncate max-w-[80px]">
                    {it.asset.rfidTag}
                  </span>
                )}
              </div>
            );
          })}
        </div>

        {/* Actions */}
        <div className="flex justify-between gap-2 pt-1">
          <div className="flex gap-2">
            {!scanning ? (
              <Button variant="secondary" size="sm" onClick={startScan} disabled={allScanned || pendingItems.length === 0}>
                {scanned.size === 0 ? "Bắt đầu quét" : "Tiếp tục quét"}
              </Button>
            ) : (
              <Button variant="secondary" size="sm" onClick={stopScan}>Dừng</Button>
            )}
          </div>
          <div className="flex gap-2">
            <Button variant="secondary" size="sm" type="button" onClick={onClose}>Huỷ</Button>
            <Button
              variant="primary"
              size="sm"
              onClick={handleConfirm}
              loading={confirming}
              disabled={!allScanned}
            >
              Xác nhận {modeLabel} ({scanned.size})
            </Button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
