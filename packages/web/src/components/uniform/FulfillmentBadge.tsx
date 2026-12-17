import { cn } from "@/lib/utils";
import {
  FULFILLMENT_LABELS,
  FULFILLMENT_STYLES,
  type FulfillmentStatus,
  type FulfillmentSummary,
} from "@/types/uniform";

/**
 * Huy hiệu hiện trạng cấp phát: Đủ / Cần bổ sung / Cấp dư / Chưa cấp.
 * HC yêu cầu đích danh ba nhóm đầu — đây là thứ họ nhìn trước tiên khi mở hồ sơ.
 */
export function FulfillmentBadge({
  status,
  size = "md",
}: {
  status: FulfillmentStatus;
  size?: "sm" | "md";
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-badge font-semibold ring-1",
        size === "sm" ? "text-[11px] px-1.5 py-0.5" : "text-xs px-2.5 py-1",
        FULFILLMENT_STYLES[status],
      )}
    >
      {FULFILLMENT_LABELS[status]}
    </span>
  );
}

/**
 * Huy hiệu kèm câu tóm tắt "thiếu gì, dư gì".
 *
 * 🔴 BR-23: luôn nêu TÊN MÓN, không chỉ con số tổng. "Còn thiếu 2" là vô dụng nếu
 *    người đọc không biết 2 cái đó là thun hay sơ mi — và sẽ dẫn tới cấp sai loại.
 */
export function FulfillmentSummaryLine({ summary }: { summary: FulfillmentSummary }) {
  const parts: string[] = [];
  if (summary.shortItems.length > 0) {
    parts.push(`còn thiếu ${summary.shortBy} (${summary.shortItems.join(", ")})`);
  }
  if (summary.overItems.length > 0) {
    parts.push(`cấp dư ${summary.overBy} (${summary.overItems.join(", ")})`);
  }

  return (
    <span className="inline-flex items-center gap-2 flex-wrap">
      <FulfillmentBadge status={summary.status} />
      {parts.length > 0 && <span className="text-xs text-muted">{parts.join(" · ")}</span>}
    </span>
  );
}
