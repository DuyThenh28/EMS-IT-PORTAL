/**
 * KỲ ĐỊNH MỨC 12 THÁNG — tính từ NGÀY VÀO LÀM của từng người (Thy 05/10/2026).
 *
 * "Nếu một nhân viên đã nhận đủ định mức cho 12 tháng rồi thì qua tháng 13 họ nhận thường
 * theo định mức của chính sách mới." Trước đây định mức tính theo NĂM TÀI CHÍNH (01/07 →
 * 30/06): người vào làm 01/04/2026 vừa nhận đồ thì 01/07/2026 đã được nhận bộ mới. Giờ mỗi
 * người một kỳ riêng:
 *
 *   Kỳ 1: ngày vào làm → +12 tháng   (đồ thử việc + phần bù khi lên chính thức, chung một kỳ)
 *   Kỳ 2: +12 → +24 tháng            (định mức chính thức đầy đủ)
 *   …
 *
 * Đồ đã nhận được tính vào kỳ theo NGÀY CẤP THỰC TẾ (UniformIssue.issuedAt), không theo năm
 * tài chính của yêu cầu. Thiếu ngày vào làm ⇒ tạm dùng năm tài chính như cũ (kỳ = FY).
 * Năm tài chính vẫn dùng cho báo cáo, bộ lọc và chọn phiên bản chính sách.
 */
import { fiscalYearOf, fiscalYearRange } from "./uniform-fiscal-year";

export interface EntitlementPeriod {
  /** 0 = kỳ 1 (năm đầu tiên kể từ ngày vào làm). -1 khi tính theo năm tài chính. */
  index: number;
  /** Mốc đầu kỳ (bao gồm). */
  start: Date;
  /** Mốc cuối kỳ (KHÔNG bao gồm) = đầu kỳ sau. */
  end: Date;
  /** Năm tài chính dùng để chọn phiên bản chính sách cho kỳ này. */
  fiscalYear: number;
  anchor: "HIRE_DATE" | "FISCAL_YEAR";
  /** "Kỳ 2 · 01/04/2027 – 31/03/2028" */
  label: string;
  /**
   * Kỳ bắt đầu ĐÚNG ngày đầu kỳ — kể cả kỳ 1, không nhận phần cấp trước đó. Người chuyển công ty CTD ↔ UNC
   * (lib/uniform-transfer.ts): đồ nhận ở công ty cũ không trừ vào định mức công ty mới (HC 02/11/2026).
   */
  strictStart?: boolean;
}

const DAY = 86_400_000;

function addMonthsUtc(d: Date, months: number): Date {
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth() + months;
  const day = d.getUTCDate();
  // Ngày 31 sang tháng ngắn ⇒ ngày cuối tháng đó (29/02 năm thường ⇒ 28/02).
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m, Math.min(day, last)));
}

const dmy = (d: Date) =>
  `${String(d.getUTCDate()).padStart(2, "0")}/${String(d.getUTCMonth() + 1).padStart(2, "0")}/${d.getUTCFullYear()}`;

/**
 * NGÀY theo giờ Việt Nam (UTC+7) của một mốc giờ, biểu diễn UTC 00:00 — để so với ngày vào làm
 * (lưu dạng ngày, UTC 00:00). Cấp lúc 00:30 sáng 01/04 giờ VN là ngày 01/04, không phải 31/03.
 */
const VN_OFFSET = 7 * 3_600_000;
const dayOf = (d: Date) => {
  const v = new Date(d.getTime() + VN_OFFSET);
  return new Date(Date.UTC(v.getUTCFullYear(), v.getUTCMonth(), v.getUTCDate()));
};
/** Ngày vào làm đã là dạng ngày (UTC 00:00) — chỉ cắt giờ, không cộng múi giờ. */
const dateOnly = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));

/** Kỳ định mức chứa thời điểm `at` của người vào làm ngày `hireDate`. */
export function periodAt(hireDate: Date | null | undefined, at: Date = new Date()): EntitlementPeriod {
  if (!hireDate) {
    const fy = fiscalYearOf(at);
    const r = fiscalYearRange(fy);
    return { index: -1, start: r.from, end: new Date(r.to.getTime() + 1), fiscalYear: fy, anchor: "FISCAL_YEAR", label: `FY${fy}` };
  }
  const hire = dateOnly(hireDate);
  const t = dayOf(at);
  let index = 0;
  if (t > hire) {
    index = Math.floor(((t.getUTCFullYear() - hire.getUTCFullYear()) * 12 + (t.getUTCMonth() - hire.getUTCMonth())) / 12);
    // Chưa tới ngày kỷ niệm của năm đó ⇒ còn ở kỳ trước.
    if (addMonthsUtc(hire, index * 12) > t) index--;
    if (addMonthsUtc(hire, (index + 1) * 12) <= t) index++;
  }
  const start = addMonthsUtc(hire, index * 12);
  const end = addMonthsUtc(hire, (index + 1) * 12);
  // Chọn phiên bản chính sách theo thời điểm đang xét (kẹp trong kỳ): kỳ đang chạy ⇒ chính
  // sách hiện hành; kỳ đã qua ⇒ chính sách lúc cuối kỳ.
  const ref = t < start ? start : t >= end ? new Date(end.getTime() - DAY) : t;
  return {
    index,
    start,
    end,
    fiscalYear: fiscalYearOf(ref),
    anchor: "HIRE_DATE",
    label: `Kỳ ${index + 1} · ${dmy(start)} – ${dmy(new Date(end.getTime() - DAY))}`,
  };
}

/**
 * Mốc `d` (vd ngày cấp) có thuộc kỳ không — so theo NGÀY giờ VN; đầu kỳ bao gồm, cuối kỳ không.
 * Kỳ 1 nhận cả phần cấp TRƯỚC ngày vào làm (HC phát đồ sớm vài hôm cho người sắp onboard).
 */
export function inPeriod(period: Pick<EntitlementPeriod, "start" | "end" | "index" | "strictStart">, d: Date): boolean {
  const t = period.index === -1 ? d : dayOf(d);
  return ((period.index === 0 && !period.strictStart) || t >= period.start) && t < period.end;
}

/**
 * Kỳ định mức của MỘT NGƯỜI tại thời điểm `at` — như periodAt, cộng quy tắc người chuyển công ty: kỳ 1 tính
 * từ ngày chuyển, không nhận phần cấp trước đó. Mọi chỗ đếm "đã nhận trong kỳ" dùng hàm này.
 */
export function employeePeriodAt(
  profile: { hireDate: Date | null; transferredAt?: Date | null },
  at: Date = new Date(),
): EntitlementPeriod {
  const period = periodAt(profile.hireDate, at);
  return profile.transferredAt && period.index === 0 ? { ...period, strictStart: true } : period;
}
