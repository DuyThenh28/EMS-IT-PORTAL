export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden="true" className={`animate-pulse bg-muted/25 rounded ${className ?? ""}`} />;
}

export function RequestCardSkeleton() {
  return (
    <div aria-hidden="true" className="border-l-4 border-l-border border-b border-border px-4 py-3.5 bg-surface">
      <div className="flex items-start justify-between gap-2 mb-2">
        <Skeleton className="h-3.5 w-3/5 rounded" />
        <Skeleton className="h-5 w-16 rounded-md flex-shrink-0" />
      </div>
      <div className="flex gap-1 mb-2.5">
        <Skeleton className="h-[18px] w-14 rounded-md" />
        <Skeleton className="h-[18px] w-12 rounded-md" />
      </div>
      <div className="flex justify-between">
        <Skeleton className="h-3 w-24 rounded" />
        <Skeleton className="h-3 w-10 rounded" />
      </div>
    </div>
  );
}

export function MetricCardSkeleton() {
  return (
    <div aria-hidden="true" className="bg-surface rounded-card border border-border shadow-card p-5 flex items-start gap-4 dark:shadow-[0_18px_45px_rgba(2,8,23,0.32)]">
      <Skeleton className="w-10 h-10 rounded-lg flex-shrink-0" />
      <div className="flex-1 min-w-0 space-y-2">
        <Skeleton className="h-2.5 w-20 rounded" />
        <Skeleton className="h-7 w-16 rounded" />
        <Skeleton className="h-2 w-28 rounded" />
      </div>
    </div>
  );
}

const ROW_WIDTHS = ["w-14", "w-2/5", "w-20", "w-20", "w-16", "w-16", "w-10"];

export function TableRowSkeleton({ cols = 6 }: { cols?: number }) {
  return (
    <tr aria-hidden="true" className="border-b border-border border-l-[3px] border-l-border bg-surface">
      {Array.from({ length: cols }).map((_, i) => (
        <td key={i} className={i === 0 ? "py-[11px] pl-4 pr-3" : "py-[11px] pr-4"}>
          <Skeleton className={`h-[13px] ${ROW_WIDTHS[i] ?? "w-16"} rounded`} />
        </td>
      ))}
    </tr>
  );
}
