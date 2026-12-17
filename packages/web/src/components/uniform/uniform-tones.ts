/**
 * MỘT BẢNG MÀU cho trạng thái đồng phục (Thy 19/11/2026 — màu nhãn trạng thái lệch màu tab Việc cần làm).
 * Nhãn ở cột Trạng thái, số trên tab Việc cần làm và chấm ở trang Đồng phục đều lấy từ đây ⇒ cùng một việc,
 * cùng một màu. Thêm trạng thái mới thì thêm ở đây, đừng viết màu tay ở chỗ khác.
 */
export interface Tone {
  /** Nhãn trạng thái (nền nhạt + chữ + viền). */
  badge: string;
  /** Số đếm trên tab. */
  chip: string;
  /** Chấm tròn. */
  dot: string;
}

const t = (badge: string, chip: string, dot: string): Tone => ({ badge, chip, dot });

export const TONES = {
  slate: t("bg-slate-50 text-slate-600 ring-slate-200", "bg-slate-100 text-slate-700", "bg-slate-400"),
  violet: t("bg-violet-50 text-violet-700 ring-violet-200", "bg-violet-100 text-violet-800", "bg-violet-500"),
  brand: t("bg-turquoise/10 text-turquoise-dark ring-turquoise/30", "bg-turquoise/15 text-turquoise-dark", "bg-turquoise"),
  orange: t("bg-orange-50 text-orange-700 ring-orange-200", "bg-orange-100 text-orange-800", "bg-orange-500"),
  emerald: t("bg-emerald-50 text-emerald-700 ring-emerald-200", "bg-emerald-100 text-emerald-800", "bg-emerald-500"),
  amber: t("bg-amber-50 text-amber-800 ring-amber-300", "bg-amber-100 text-amber-800", "bg-amber-500"),
  pink: t("bg-pink-50 text-pink-700 ring-pink-200", "bg-pink-100 text-pink-800", "bg-pink-500"),
  teal: t("bg-teal-50 text-teal-700 ring-teal-200", "bg-teal-100 text-teal-800", "bg-teal-500"),
  sky: t("bg-sky-50 text-sky-700 ring-sky-200", "bg-sky-100 text-sky-800", "bg-sky-500"),
  red: t("bg-red-50 text-red-700 ring-red-200", "bg-red-100 text-red-800", "bg-red-500"),
  grey: t("bg-app text-muted ring-slate-200", "bg-app text-muted", "bg-slate-300"),
} as const;

/**
 * Trạng thái (phía P.HC) ⇒ màu. Tab Việc cần làm tương ứng:
 *   Kiểm tra số lượng = SUBMITTED · Cập nhật cấp phát = IN_PROGRESS · Cấp bổ sung = PARTIALLY_ISSUED
 *   Đổi size = EXCHANGING · Trả kho / chuyển = RETURNING · Chờ duyệt huỷ = CANCELLED
 */
export const STATUS_TONE: Record<string, Tone> = {
  DRAFT: TONES.slate,
  SUBMITTED: TONES.violet,
  IN_PROGRESS: TONES.brand,
  PARTIALLY_ISSUED: TONES.orange,
  COMPLETED: TONES.emerald,
  EXCHANGING: TONES.amber,
  RETURNING: TONES.pink,
  RETURNED: TONES.teal,
  CLOSED: TONES.grey,
  CANCELLED: TONES.red,
};

/** Phía thư ký: "Chờ xử lý" (SUBMITTED + IN_PROGRESS) một màu, "Đang vận chuyển" (PARTIALLY_ISSUED + COMPLETED) một màu. */
export const SECRETARY_STATUS_TONE: Record<string, Tone> = {
  ...STATUS_TONE,
  IN_PROGRESS: TONES.violet,
  PARTIALLY_ISSUED: TONES.sky,
  COMPLETED: TONES.sky,
};
