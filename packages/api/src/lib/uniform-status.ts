/**
 * Máy trạng thái của yêu cầu đồng phục — business spec Mục 6.
 *
 * Request:
 *   DRAFT → SUBMITTED → IN_PROGRESS → PARTIALLY_ISSUED ⇄ IN_PROGRESS
 *                                   → COMPLETED → CLOSED
 *                                   ↘ CANCELLED
 * RequestLine:
 *   PENDING → APPROVED → PARTIALLY_ISSUED → FULLY_ISSUED → RECEIVED
 *           ↘ REJECTED                                   ↘ CANCELLED
 *
 * Hàm thuần, không import prisma — nhờ vậy selfcheck chạy không cần DB.
 */
import { LINE_STATUS, REQUEST_STATUS, type LineStatus } from "./uniform-constants";

/**
 * DP-YYMMDD-XXXX (DP = Đồng Phục). Dẫn xuất từ id nên không cần bộ đếm, không có race.
 * KHÔNG dùng tiền tố "UNI": trùng viết tắt công ty con Unicons, dễ đọc nhầm là
 * yêu cầu của pháp nhân Unicons.
 */
export function formatUniformCode(now: Date, id: string): string {
  const y = String(now.getFullYear() % 100).padStart(2, "0");
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  const suffix = (id.replace(/[^A-Za-z0-9]/g, "").slice(-4) || "0000").toUpperCase().padStart(4, "0");
  return `DP-${y}${m}${d}-${suffix}`;
}

/** Trạng thái dòng suy từ (số HC đã chốt, số đã cấp). */
export function resolveLineStatus(qtyApproved: number, qtyIssued: number): LineStatus {
  if (qtyApproved === 0) return LINE_STATUS.REJECTED;
  if (qtyIssued === 0) return LINE_STATUS.APPROVED;
  if (qtyIssued < qtyApproved) return LINE_STATUS.PARTIALLY_ISSUED;
  return LINE_STATUS.FULLY_ISSUED;
}

/** Dòng đã kết thúc vòng đời, không còn chờ cấp. */
export function isLineClosed(status: string): boolean {
  return status === LINE_STATUS.RECEIVED
    || status === LINE_STATUS.REJECTED
    || status === LINE_STATUS.CANCELLED;
}

/**
 * Trạng thái yêu cầu suy từ trạng thái các dòng.
 *
 * DRAFT và CANCELLED là hai trạng thái do người quyết định, không tự suy ra —
 * giữ nguyên để việc gửi/huỷ không bị máy trạng thái ghi đè.
 */
export function deriveRequestStatus(lineStatuses: readonly string[], current: string): string {
  if (current === REQUEST_STATUS.DRAFT || current === REQUEST_STATUS.CANCELLED) return current;
  if (lineStatuses.length === 0) return current;

  // BR-35: mọi dòng RECEIVED / REJECTED / CANCELLED ⇒ yêu cầu tự đóng.
  if (lineStatuses.every(isLineClosed)) return REQUEST_STATUS.CLOSED;

  // Có dòng chờ đổi size ⇒ việc đang ở phía HC (nhận lại áo cũ, gửi size mới).
  if (lineStatuses.some((s) => s === LINE_STATUS.EXCHANGE_PENDING)) return REQUEST_STATUS.IN_PROGRESS;

  // Đã cấp đủ hết nhưng thư ký chưa bấm "Đã nhận".
  if (lineStatuses.every((s) => isLineClosed(s) || s === LINE_STATUS.FULLY_ISSUED)) {
    return REQUEST_STATUS.COMPLETED;
  }

  if (lineStatuses.some((s) => s === LINE_STATUS.PARTIALLY_ISSUED || s === LINE_STATUS.FULLY_ISSUED)) {
    return REQUEST_STATUS.PARTIALLY_ISSUED;
  }
  if (lineStatuses.some((s) => s === LINE_STATUS.APPROVED || s === LINE_STATUS.REJECTED)) {
    return REQUEST_STATUS.IN_PROGRESS;
  }
  return REQUEST_STATUS.SUBMITTED;
}

/** Phần còn thiếu của một dòng (BR-32: qty_outstanding = qty_approved − qty_issued). */
export function outstandingOf(line: { qtyApproved: number; qtyIssued: number }): number {
  const remaining = line.qtyApproved - line.qtyIssued;
  return remaining > 0 ? remaining : 0;
}

/** Nút "Bổ sung" có hoạt động không (BR-34). */
export function canIssueMore(line: { qtyApproved: number; qtyIssued: number; status: string }): boolean {
  if (isLineClosed(line.status) || line.status === LINE_STATUS.PENDING) return false;
  return outstandingOf(line) > 0;
}
