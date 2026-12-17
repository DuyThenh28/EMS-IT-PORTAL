import { cn } from "@/lib/utils";

type TransferStatus =
  | "PENDING_APPROVAL"
  | "PENDING_IT_APPROVAL"
  | "PENDING_EXPORT"
  | "PENDING_IMPORT"
  | "COMPLETED"
  | "CANCELLED";

interface MilestoneStep {
  key: string;
  label: string;
}

const STEPS: MilestoneStep[] = [
  { key: "PENDING_APPROVAL",    label: "Cấp 1 duyệt" },
  { key: "PENDING_IT_APPROVAL", label: "Cấp 2 duyệt" },
  { key: "PENDING_EXPORT",      label: "Xuất kho" },
  { key: "PENDING_IMPORT",      label: "Nhập kho" },
  { key: "COMPLETED",           label: "Hoàn thành" },
];

const STATUS_INDEX: Record<TransferStatus, number> = {
  PENDING_APPROVAL:    0,
  PENDING_IT_APPROVAL: 1,
  PENDING_EXPORT:      2,
  PENDING_IMPORT:      3,
  COMPLETED:           4,
  CANCELLED:           -1,
};

interface Props {
  status: TransferStatus;
  className?: string;
}

export function TransferMilestone({ status, className }: Props) {
  if (STATUS_INDEX[status] === undefined && status !== "CANCELLED") {
    return (
      <div className={cn("px-1 py-2", className)}>
        <div className="flex items-center gap-2 px-3 py-2 bg-app border border-border rounded-lg">
          <p className="text-[12px] text-muted">Trạng thái không hỗ trợ: {status}</p>
        </div>
      </div>
    );
  }

  if (status === "CANCELLED") {
    return (
      <div className={cn("px-1 py-2", className)}>
        <div className="flex items-center gap-2 px-3 py-2.5 bg-app border border-border rounded-lg">
          <span className="w-5 h-5 rounded-full bg-slate-400 flex items-center justify-center flex-shrink-0">
            <svg aria-hidden="true" focusable="false" className="w-2.5 h-2.5 text-white" fill="none" viewBox="0 0 10 10">
              <path d="M2 2l6 6M8 2l-6 6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"/>
            </svg>
          </span>
          <div>
            <p className="text-[12px] font-semibold text-muted">Phiếu đã bị huỷ</p>
          </div>
        </div>
      </div>
    );
  }

  const activeIdx = STATUS_INDEX[status] ?? 0;
  const isTerminal = status === "COMPLETED";
  const activeLabel = isTerminal ? "Hoàn thành" : STEPS[activeIdx]?.label ?? status;

  return (
    <div className={cn("px-1 py-2", className)}>
      <p className="sr-only">Trạng thái phiếu chuyển: {activeLabel}</p>
      <ol className="flex items-start gap-0">
        {STEPS.map((step, idx) => {
          const isDone    = idx < activeIdx || isTerminal;
          const isActive  = idx === activeIdx && !isTerminal;
          const stateLabel = isDone ? "Đã xong" : isActive ? "Đang xử lý" : "Chưa tới";

          return (
            <li key={step.key} aria-current={isActive ? "step" : undefined} className="flex-1 flex flex-col items-center relative">
              {/* Connector line */}
              {idx > 0 && (
                <div
                  className={cn(
                    "absolute top-[10px] right-[50%] w-full h-[2px] translate-x-[10px]",
                    isDone || isActive ? "bg-[#10CFC9]" : "bg-app"
                  )}
                />
              )}

              {/* Dot */}
              <div
                className={cn(
                  "relative z-10 w-5 h-5 rounded-full flex items-center justify-center flex-shrink-0 transition-all",
                  isDone
                    ? "bg-[#10CFC9] ring-2 ring-[#10CFC9]/25"
                    : isActive
                    ? "bg-[#10CFC9] ring-4 ring-[#10CFC9]/20"
                    : "bg-app"
                )}
              >
                {isDone ? (
                  <svg aria-hidden="true" focusable="false" className="w-2.5 h-2.5 text-white" fill="none" viewBox="0 0 10 8">
                    <path d="M1 4l3 3 5-6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/>
                  </svg>
                ) : isActive ? (
                  <span className="w-2 h-2 rounded-full bg-white dark:bg-slate-400 block"/>
                ) : null}
              </div>

              {/* Label */}
              <div className="mt-1.5 text-center px-0.5 w-full">
                <p className={cn(
                  "text-[10px] font-semibold leading-tight",
                  isDone
                    ? "text-[#10CFC9]"
                    : isActive
                    ? "text-main"
                    : "text-muted"
                )}>
                  {step.label}
                  <span className="sr-only"> - {stateLabel}</span>
                </p>
                <p className="mt-0.5 text-[9px] font-medium leading-none text-muted">{stateLabel}</p>
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
