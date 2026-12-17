/**
 * NGƯỜI CHUYỂN CÔNG TY CTD ↔ UNC (HC 02/11/2026).
 *
 * Workday giữ nguyên mã nhân viên (EE…) ⇒ lịch sử nhận đồ ở công ty cũ vẫn gắn đúng người, nhưng đặt lại
 * Hire_Date (dateEmployment) thành NGÀY CHUYỂN; Original_Hire_Date giữ ngày vào làm đầu tiên, thâm niên liên
 * tục (Continuous_Service_Date) không bị ngắt. HC chốt: đã chuyển công ty ⇒ cấp ngay định mức MỚI của công ty
 * mới, tính CHÍNH THỨC (không thử việc lại), đồ nhận ở công ty cũ không trừ vào định mức mới.
 *
 * Người nghỉ hẳn rồi tuyển lại cũng có Hire_Date mới, nhưng thâm niên liên tục bị đặt lại ⇒ KHÔNG tính là
 * chuyển công ty — thử việc / định mức như người mới.
 */
const DAY = 86_400_000;

export interface TransferDates {
  dateEmployment: Date | null;
  originalHireDate?: Date | null;
  continuousServiceDate?: Date | null;
}

/** Ngày chuyển công ty (= dateEmployment) nếu người này là người chuyển công ty; null nếu không. */
export function transferDateOf(row: TransferDates): Date | null {
  const hire = row.dateEmployment;
  const original = row.originalHireDate;
  if (!hire || !original) return null;
  // Lệch dưới 1 ngày = cùng một lần vào làm (lệch múi giờ khi lưu ngày).
  if (hire.getTime() - original.getTime() < DAY) return null;
  // Thâm niên tính lại từ ngày vào làm mới ⇒ nghỉ hẳn rồi tuyển lại, không phải chuyển công ty.
  const continuous = row.continuousServiceDate;
  if (continuous && continuous.getTime() > hire.getTime() - DAY) return null;
  return hire;
}
