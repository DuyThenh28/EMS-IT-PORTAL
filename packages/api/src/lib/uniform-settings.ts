/**
 * KỲ THÂM NIÊN (tháng 13 trở đi) — định mức tính theo kỳ 12 tháng từ ngày vào làm (lib/uniform-period.ts).
 * Kỳ 1 (onboard: thử việc + bù chính thức) luôn được cấp. Từ kỳ 2 KHÔNG còn định mức: cần thì HC nhập
 * "Cấp phát sinh". Người CHƯA nhận lần nào (dù đã làm lâu) vẫn được nhận như kỳ đầu.
 *
 * Thy 26/10/2026: BỎ công tắc "Cấp lại theo thâm niên" (HC bật một đợt cấp thâm niên) — cấp ngoài
 * định mức chỉ còn một đường là Cấp phát sinh. Bảng uniform_settings giữ nguyên, không còn ai đọc.
 */
/** Thông báo khi kỳ thâm niên đang khoá — hiện ở bảng đăng ký và lỗi khi tạo yêu cầu. */
export const RENEWAL_LOCKED_MESSAGE =
  "Đã qua 12 tháng đầu — không còn định mức cấp theo thâm niên. Cần cấp thêm (áo hỏng, mất…) thì gửi Hành chính lý do kèm ảnh để P.HC nhập “Cấp phát sinh”.";

/** Bảng định mức với mọi số lượng = 0 — kỳ thâm niên. */
export function zeroQuotaPolicy<T extends { maxTotal: number | null; lines: { quantity: number; maxPerItem: number | null }[] }>(policy: T): T {
  return {
    ...policy,
    maxTotal: policy.maxTotal === null ? null : 0,
    lines: policy.lines.map((l) => ({ ...l, quantity: 0, maxPerItem: l.maxPerItem === null ? null : 0 })),
  };
}
