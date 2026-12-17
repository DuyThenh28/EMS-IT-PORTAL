"use client";
import { useEffect, useRef, useState, useCallback } from "react";
import { X } from "lucide-react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { EmptyState } from "@/components/ui/EmptyState";
import { TableRowSkeleton } from "@/components/ui/Skeleton";
import type { Request } from "@/types";
import { cn } from "@/lib/utils";
import { reqCode, type Tab, STATUS_DISPLAY, rowBorder, SlaCell, getUniqueAssignees } from "./it-utils";

// ─── Queue table component ────────────────────────────────────────────────────

const ROW_HEIGHT = 50;
const DEFAULT_COL_WIDTHS = [90, 260, 180, 160, 140, 100, 100];

const COLUMNS: { label: string; align?: "right" }[] = [
  { label: "Mã" },
  { label: "Tiêu đề" },
  { label: "Phòng ban" },
  { label: "Người yêu cầu" },
  { label: "Người phụ trách" },
  { label: "Trạng thái" },
  { label: "SLA", align: "right" },
];

export interface ITQueuePageProps {
  tab: Tab;
  filtered: Request[];
  isLoading: boolean;
  selected: Request | null;
  setSelected: (req: Request | null) => void;
  onMutate: () => void;
}

export function ITQueuePage({ tab, filtered, isLoading, selected, setSelected, onMutate }: ITQueuePageProps) {
  const tableContainerRef = useRef<HTMLDivElement>(null);
  const detailCloseRef = useRef<HTMLButtonElement>(null);
  const lastRequestButtonRef = useRef<HTMLButtonElement | null>(null);
  const focusIntentRef = useRef(0);

  const [colWidths, setColWidths] = useState<number[]>(DEFAULT_COL_WIDTHS);

  const handleResizeStart = useCallback((index: number, startEvent: React.MouseEvent) => {
    startEvent.preventDefault();
    startEvent.stopPropagation();
    const startX = startEvent.clientX;
    const startWidth = colWidths[index];

    const onMouseMove = (moveEvent: MouseEvent) => {
      const deltaX = moveEvent.clientX - startX;
      const newWidth = Math.max(50, startWidth + deltaX);
      setColWidths((prev) => {
        const next = [...prev];
        next[index] = newWidth;
        return next;
      });
    };

    const onMouseUp = () => {
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", onMouseUp);
    };

    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
  }, [colWidths]);

  const rowVirtualizer = useVirtualizer({
    count: filtered.length,
    getScrollElement: () => tableContainerRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 5,
    getItemKey: (index) => filtered[index]?.id != null ? String(filtered[index].id) : `__idx_${index}`,
  });

  useEffect(() => {
    const intent = ++focusIntentRef.current;
    const frame = requestAnimationFrame(() => {
      if (intent !== focusIntentRef.current) return;
      const target = selected ? detailCloseRef.current : lastRequestButtonRef.current;
      if (target && document.contains(target)) {
        target.focus();
        return;
      }
      const fallback = document.getElementById(`queue-tab-${tab}`) ?? document.getElementById("queue-global-search");
      if (fallback instanceof HTMLElement) fallback.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [selected, tab]);

  const totalWidth = colWidths.reduce((a, b) => a + b, 0);

  const renderColGroup = () => (
    <colgroup>
      {colWidths.map((w, i) => (
        <col key={i} style={{ width: `${w}px` }} />
      ))}
    </colgroup>
  );

  const renderHeader = () => (
    <thead className="sticky top-0 z-10">
      <tr className="bg-app border-b border-border">
        {COLUMNS.map((col, i) => (
          <th
            key={i}
            className={cn(
              "relative py-2.5 text-[11px] font-semibold text-muted uppercase tracking-wider select-none whitespace-nowrap",
              i === 0 ? "pl-5 pr-3" : col.align === "right" ? "pr-5 text-right" : "pr-4"
            )}
          >
            {col.label}
            {i < COLUMNS.length - 1 && (
              <div
                onMouseDown={(e) => handleResizeStart(i, e)}
                className="absolute right-0 top-0 bottom-0 w-3 -mr-1.5 cursor-col-resize z-20 group/handle flex items-center justify-center"
                title="Kéo để thay đổi độ rộng cột"
              >
                <div className="w-[2px] h-full bg-transparent group-hover/handle:bg-turquoise group-active/handle:bg-turquoise transition-colors" />
              </div>
            )}
          </th>
        ))}
      </tr>
    </thead>
  );

  return (
    <div className="flex flex-1 overflow-hidden">

      {/* ── Table area ──────────────────────────────────────────────────── */}
      <div className={cn(
        "flex flex-1 overflow-hidden transition-all duration-200 min-w-0",
        selected ? "hidden lg:flex" : "flex-1"
      )}>

        {/* Table */}
        <div
          id="queue-tab-panel"
          role="tabpanel"
          aria-labelledby={`queue-tab-${tab}`}
          className="flex-1 overflow-auto"
          ref={tableContainerRef}
        >
          <h2 className="sr-only">Danh sách yêu cầu hỗ trợ</h2>
          {isLoading ? (
            <div role="status" aria-busy="true" aria-label="Đang tải danh sách yêu cầu">
              <table className="w-full text-left border-collapse table-fixed" style={{ minWidth: `${totalWidth}px` }}>
                <caption className="sr-only">Đang tải danh sách yêu cầu...</caption>
                {renderColGroup()}
                {renderHeader()}
                <tbody>
                  {Array.from({ length: 8 }).map((_, i) => <TableRowSkeleton key={i} cols={7} />)}
                </tbody>
              </table>
            </div>
          ) : filtered.length === 0 ? (
            <EmptyState title="Không có yêu cầu" description="Thay đổi bộ lọc hoặc tạo yêu cầu mới." />
          ) : (
            <table className="w-full text-left border-collapse table-fixed" style={{ minWidth: `${totalWidth}px` }}>
              <caption className="sr-only">Danh sách yêu cầu hỗ trợ IT</caption>
              {renderColGroup()}
              {renderHeader()}
              <tbody>
                {rowVirtualizer.getVirtualItems()[0]?.start > 0 && (
                  <tr aria-hidden="true" role="presentation">
                    <td role="presentation" colSpan={7} style={{ height: rowVirtualizer.getVirtualItems()[0].start }} />
                  </tr>
                )}
                {rowVirtualizer.getVirtualItems().map(virtualRow => {
                  const req = filtered[virtualRow.index];
                  if (!req) return null;
                  const s = STATUS_DISPLAY[req.status] ?? { label: req.status, cls: "text-muted" };
                  const isSelected = selected?.id === req.id;
                  return (
                    <tr
                      key={virtualRow.key}
                      data-index={virtualRow.index}
                      style={{ height: ROW_HEIGHT }}
                      onClick={() => { lastRequestButtonRef.current = null; setSelected(isSelected ? null : req); }}
                      className={cn(
                        "border-b border-border border-l-[3px] group transition-colors cursor-pointer whitespace-nowrap",
                        rowBorder(req),
                        isSelected ? "bg-turquoise/10" : "bg-surface hover:bg-muted/10"
                      )}
                    >
                      <td className="py-[11px] pl-4 pr-3 text-left font-normal whitespace-nowrap">
                        <button
                          type="button"
                          aria-expanded={isSelected}
                          aria-controls={isSelected ? `request-detail-panel-${req.id}` : undefined}
                          aria-label={`${isSelected ? "Đóng" : "Mở"} chi tiết ${reqCode(req)}: ${req.title || "không có tiêu đề"}`}
                          onClick={(event) => {
                            event.stopPropagation();
                            lastRequestButtonRef.current = event.currentTarget;
                            setSelected(isSelected ? null : req);
                          }}
                          className="rounded font-mono text-[12px] font-medium text-muted transition-colors hover:text-main focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-turquoise focus-visible:ring-offset-2 whitespace-nowrap"
                        >
                          {reqCode(req)}
                        </button>
                      </td>
                      <td className="py-[11px] pr-4 whitespace-nowrap overflow-hidden">
                        <p className={cn("text-[13.5px] font-semibold truncate whitespace-nowrap", isSelected ? "text-navy" : "text-main")}>
                          {req.title || "(Không có tiêu đề)"}
                        </p>
                      </td>
                      <td className="py-[11px] pr-4 whitespace-nowrap overflow-hidden">
                        <span className="block truncate text-[13px] text-muted whitespace-nowrap" title={req.department?.displayName ?? "Không có phòng ban"}>
                          {req.department?.displayName ?? "—"}
                        </span>
                      </td>
                      <td className="py-[11px] pr-4 whitespace-nowrap overflow-hidden">
                        <span className="block truncate text-[13px] text-muted whitespace-nowrap" title={req.publicRequesterName || req.publicRequesterEmail || req.requester?.name || "Không có người yêu cầu"}>
                          {req.publicRequesterName || req.publicRequesterEmail || req.requester?.name || "—"}
                        </span>
                      </td>
                      <td className="py-[11px] pr-4 whitespace-nowrap overflow-hidden">
                        {(() => {
                          const uniq = getUniqueAssignees(req);
                          if (uniq.length === 0) return <span className="text-muted">—</span>;
                          const names = uniq.map(u => u.name).join(", ");
                          return (
                            <span className="block truncate text-[13px] text-muted whitespace-nowrap" title={names}>
                              {names}
                            </span>
                          );
                        })()}
                      </td>
                      <td className="py-[11px] pr-4 whitespace-nowrap">
                        {s && <span className={cn("text-[13px] whitespace-nowrap", s.cls)}>{s.label}</span>}
                      </td>
                      <td className="py-[11px] pr-5 text-right whitespace-nowrap">
                        <SlaCell req={req} />
                      </td>
                    </tr>
                  );
                })}
                {(() => {
                  const items = rowVirtualizer.getVirtualItems();
                  const last = items[items.length - 1];
                  const paddingBottom = last ? rowVirtualizer.getTotalSize() - last.end : 0;
                  return paddingBottom > 0
                    ? <tr aria-hidden="true" role="presentation"><td role="presentation" colSpan={7} style={{ height: paddingBottom }} /></tr>
                    : null;
                })()}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}

