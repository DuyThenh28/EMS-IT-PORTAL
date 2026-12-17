/**
 * Mốc nhắc việc (BR-36) — hàm thuần, không import prisma/BullMQ.
 *
 * Tách khỏi workers/uniform.worker.ts để selfcheck chạy được mà không mở kết nối
 * Redis. Worker chỉ việc gọi lại hàm này.
 *
 * ✅ HC chốt 21/09/2026: "nhắc lại mail 3 ngày/lần, trừ 24h giao hàng".
 * ✅ Thy chốt 23/09/2026: đếm từ NGÀY GỬI HÀNG do HC nhập, trừ ~3 ngày vận
 *    chuyển rồi mới bắt đầu đếm chu kỳ nhắc. Với hai tham số mặc định
 *    (vận chuyển 3 ngày + nhắc mỗi 3 ngày) thì lần nhắc đầu rơi vào NGÀY THỨ 6
 *    kể từ ngày HC ghi là gửi hàng.
 */
import { autoConfirmDays, deliveryGraceHours, overdueSecondDays, receiptDueDays } from "./uniform-constants";

const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

/**
 * Mốc nhắc thứ mấy — trả 0 nghĩa là chưa tới hạn nhắc lần nào.
 *
 * Đồng hồ đếm KHÔNG chạy từ lúc gửi yêu cầu mà từ mốc MUỘN HƠN giữa:
 *   • ngày gửi yêu cầu, và
 *   • mốc giao hàng + khoảng đệm vận chuyển (mặc định 72h = 3 ngày)
 *
 * Mốc giao hàng ưu tiên NGÀY GỬI HÀNG do HC tự nhập (`deliveryDate`); không có
 * thì lùi về thời điểm hệ thống ghi nhận đợt cấp (`lastIssuedAt`). HC biết hàng
 * rời kho ngày nào chính xác hơn giờ bấm nút trên phần mềm.
 *
 * Không có khoảng đệm này, HC vừa cấp hàng hôm nay là mai thư ký đã bị nhắc
 * "chưa xác nhận nhận hàng" trong khi hàng còn đang trên đường.
 *
 * Giá trị trả về phải TĂNG ĐƠN ĐIỆU theo thời gian: nó là một phần của
 * idempotencyKey, nhảy lùi sẽ trùng mốc cũ và email im lặng không gửi.
 */
export function reminderMilestone(
  submittedAt: Date,
  now: Date,
  intervalDays: number,
  lastIssuedAt: Date | null = null,
  graceHours = deliveryGraceHours(),
  deliveryDate: Date | null = null,
): number {
  const fromSubmit = submittedAt.getTime();
  const shippedAt = deliveryDate ?? lastIssuedAt;
  const fromDelivery = shippedAt ? shippedAt.getTime() + graceHours * HOUR_MS : 0;
  const clockStart = Math.max(fromSubmit, fromDelivery);

  const elapsedDays = Math.floor((now.getTime() - clockStart) / DAY_MS);
  if (elapsedDays < intervalDays) return 0;
  return Math.floor(elapsedDays / intervalDays);
}

/**
 * Mốc giao hàng GẦN NHẤT của một yêu cầu: ngày gửi HC nhập lúc cấp, hoặc ngày gửi áo ĐỔI SIZE nếu
 * muộn hơn (Thy 07/10/2026 — gửi lần 1 ngày 7/10, đổi size gửi 10/10 thì thư ký chỉ bị nhắc "đã
 * nhận chưa" tính từ 10/10). `exchange` = true khi mốc là lần gửi áo đổi.
 */
export function latestShipment(
  deliveryDate: Date | null,
  exchanges: { deliveryDate: Date | null; resolvedAt: Date | null }[],
): { at: Date | null; exchange: boolean } {
  let at = deliveryDate;
  let exchange = false;
  for (const e of exchanges) {
    const d = e.deliveryDate ?? e.resolvedAt;
    if (d && (!at || d > at)) { at = d; exchange = true; }
  }
  return { at, exchange };
}

// ─── Hạn xác nhận nhận hàng (HC 12/10/2026) ──────────────────────────────────

/** Số ngày lịch theo giờ VN (UTC+7) — để "ngày thứ 7" là ngày lịch, không phải 7×24 giờ. */
const vnDayIndex = (d: Date) => Math.floor((d.getTime() + 7 * HOUR_MS) / DAY_MS);

export interface ReceiptStage {
  /** 0 = còn hạn · 1 = quá hạn lần 1 · 2 = quá hạn lần 2 · 3 = tới lúc tự xác nhận. */
  stage: 0 | 1 | 2 | 3;
  /** Ngày cuối cùng còn trong hạn (00:00 UTC của ngày lịch VN đó). */
  dueDate: Date;
  /** Đã quá hạn bao nhiêu ngày (0 nếu còn hạn). */
  daysOverdue: number;
}

/**
 * Giai đoạn hạn xác nhận của một lần gửi hàng. Ngày gửi D: hạn hết ngày D+12; ngày D+13 là quá hạn lần 1,
 * D+14 lần 2, D+15 tự xác nhận (mặc định 12 / 1 / 1 — HC 20/11/2026). Tăng đơn điệu theo thời gian — là một phần của
 * idempotencyKey nên mỗi mốc chỉ gửi một lần.
 */
export function receiptStage(
  shippedAt: Date,
  now: Date,
  due = receiptDueDays(),
  second = overdueSecondDays(),
  auto = autoConfirmDays(),
): ReceiptStage {
  const dueIdx = vnDayIndex(shippedAt) + due;
  const daysOverdue = Math.max(vnDayIndex(now) - dueIdx, 0);
  const stage = daysOverdue <= 0 ? 0 : daysOverdue < 1 + second ? 1 : daysOverdue < 1 + second + auto ? 2 : 3;
  return { stage, dueDate: new Date(dueIdx * DAY_MS), daysOverdue };
}

// ─── Quá hạn: đang chờ AI, bao nhiêu ngày ────────────────────────────────────

/**
 * Một yêu cầu chưa đóng có thể đang chờ một trong hai người:
 *   SECRETARY — có dòng đã cấp đủ mà thư ký chưa bấm "Đã nhận" (BR-35/36).
 *               Đồng hồ tính y như email nhắc: từ ngày gửi hàng + khoảng vận chuyển.
 *   HC        — còn dòng HC chưa chốt / chưa cấp đủ. Đồng hồ tính từ lúc gửi yêu
 *               cầu, hoặc từ đợt cấp gần nhất nếu HC đang cấp dở.
 *
 * Chỉ SECRETARY mới được nhắc bằng email (BR-36: "chờ THƯ KÝ xử lý"). Nhắc thư
 * ký khi HC chưa làm là bắt người không có việc gì để làm đọc email.
 * HC quá hạn chỉ hiện trên màn hình (tab "Quá hạn") để HC tự rà.
 */
export type OverdueWaitingOn = "SECRETARY" | "HC";

export interface OverdueInfo {
  waitingOn: OverdueWaitingOn;
  /** Số ngày đã chờ tính từ lúc đồng hồ bắt đầu chạy (thư ký: số ngày QUÁ HẠN xác nhận). */
  days: number;
  /** Chỉ phía thư ký: quá hạn lần 1 / lần 2 (HC 12/10/2026). */
  stage?: 1 | 2 | 3;
}

export interface OverdueInput {
  status: string;
  submittedAt: Date | null;
  deliveryDate: Date | null;
  lines: { status: string; lastIssuedAt: Date | null }[];
}

const OPEN_REQUEST_STATUSES = new Set(["SUBMITTED", "IN_PROGRESS", "PARTIALLY_ISSUED", "COMPLETED"]);
const HC_OWES_LINE_STATUSES = new Set(["PENDING", "APPROVED", "PARTIALLY_ISSUED"]);

export function overdueOf(
  req: OverdueInput,
  now: Date,
  intervalDays: number,
): OverdueInfo | null {
  if (!OPEN_REQUEST_STATUSES.has(req.status) || !req.submittedAt) return null;

  let lastIssuedAt: Date | null = null;
  for (const l of req.lines) {
    if (l.lastIssuedAt && (!lastIssuedAt || l.lastIssuedAt > lastIssuedAt)) lastIssuedAt = l.lastIssuedAt;
  }
  const daysSince = (start: number) => Math.floor((now.getTime() - start) / DAY_MS);

  // Ưu tiên phía thư ký: đó là phần có email nhắc, phải khớp với cái HC thấy.
  // Phía thư ký theo hạn xác nhận 7 / 3 / 2 ngày (HC 12/10/2026), cùng hàm với job nhắc.
  if (req.lines.some((l) => l.status === "FULLY_ISSUED")) {
    // deliveryDate: bên gọi truyền lần gửi gần nhất kể cả áo đổi size (latestShipment).
    const shippedAt = req.deliveryDate ?? lastIssuedAt;
    if (shippedAt) {
      const r = receiptStage(shippedAt, now);
      if (r.stage > 0) return { waitingOn: "SECRETARY", days: r.daysOverdue, stage: r.stage as 1 | 2 | 3 };
    }
  }

  if (req.lines.some((l) => HC_OWES_LINE_STATUSES.has(l.status))) {
    const start = Math.max(req.submittedAt.getTime(), lastIssuedAt?.getTime() ?? 0);
    const days = daysSince(start);
    if (days >= intervalDays) return { waitingOn: "HC", days };
  }
  return null;
}
