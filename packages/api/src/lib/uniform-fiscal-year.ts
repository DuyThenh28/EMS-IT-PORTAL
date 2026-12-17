/**
 * Năm tài chính (BR-10).
 *
 * FY bắt đầu 01/07, kết thúc 30/06 năm sau.
 * Quy ước đặt tên: FY của một ngày = năm dương lịch của ngày 30/06 gần nhất PHÍA SAU.
 *   21/09/2026 → FY2027      (01/07/2026 → 30/06/2027)
 *   15/06/2026 → FY2026      (01/07/2025 → 30/06/2026)
 *
 * Tháng bắt đầu là cấu hình (UNIFORM_FY_START_MONTH), không hardcode — BR-12 cấm
 * chôn con số nghiệp vụ vào code. Mọi tính toán dùng UTC để không lệch theo múi giờ
 * máy chủ: một ngày 30/06 ở VN không được rơi sang FY khác chỉ vì server chạy UTC.
 */
import { fiscalYearStartMonth } from "./uniform-constants";

export interface FiscalYearRange {
  fiscalYear: number;
  /** 00:00:00.000 UTC ngày đầu FY */
  from: Date;
  /** 23:59:59.999 UTC ngày cuối FY */
  to: Date;
}

/**
 * Năm dương lịch mà FY bắt đầu.
 * Ví dụ startMonth=7: ngày 21/09/2026 nằm trong FY bắt đầu 01/07/2026 → 2026.
 */
function fiscalYearStartYear(date: Date, startMonth: number): number {
  const month = date.getUTCMonth() + 1; // 1-12
  return month >= startMonth ? date.getUTCFullYear() : date.getUTCFullYear() - 1;
}

/**
 * Số hiệu FY = năm dương lịch mà FY KẾT THÚC.
 *
 * Khi startMonth > 1, FY trải qua hai năm dương lịch nên số hiệu = năm bắt đầu + 1
 * (FY2027 = 01/07/2026 → 30/06/2027). Khi startMonth = 1 thì FY trùng đúng năm
 * dương lịch, số hiệu = chính năm đó — không cộng thêm.
 */
function labelFromStartYear(startYear: number, startMonth: number): number {
  return startMonth === 1 ? startYear : startYear + 1;
}

/** FY chứa ngày đã cho. */
export function fiscalYearOf(date: Date, startMonth = fiscalYearStartMonth()): number {
  return labelFromStartYear(fiscalYearStartYear(date, startMonth), startMonth);
}

/** FY của hôm nay. */
export function currentFiscalYear(startMonth = fiscalYearStartMonth()): number {
  return fiscalYearOf(new Date(), startMonth);
}

/** Khoảng thời gian của một FY. */
export function fiscalYearRange(fiscalYear: number, startMonth = fiscalYearStartMonth()): FiscalYearRange {
  const startYear = startMonth === 1 ? fiscalYear : fiscalYear - 1;
  const from = new Date(Date.UTC(startYear, startMonth - 1, 1, 0, 0, 0, 0));
  const nextFrom = new Date(Date.UTC(startYear + 1, startMonth - 1, 1, 0, 0, 0, 0));
  return { fiscalYear, from, to: new Date(nextFrom.getTime() - 1) };
}

/** Ngày có nằm trong FY không. */
export function isWithinFiscalYear(date: Date, fiscalYear: number, startMonth = fiscalYearStartMonth()): boolean {
  const { from, to } = fiscalYearRange(fiscalYear, startMonth);
  const t = date.getTime();
  return t >= from.getTime() && t <= to.getTime();
}

const fmtUtcDate = (d: Date) =>
  `${String(d.getUTCDate()).padStart(2, "0")}/${String(d.getUTCMonth() + 1).padStart(2, "0")}/${d.getUTCFullYear()}`;

/** Nhãn hiển thị: "FY2027 (01/07/2026 – 30/06/2027)". */
export function formatFiscalYear(fiscalYear: number, startMonth = fiscalYearStartMonth()): string {
  const { from, to } = fiscalYearRange(fiscalYear, startMonth);
  return `FY${fiscalYear} (${fmtUtcDate(from)} – ${fmtUtcDate(to)})`;
}

export interface FiscalYearsSpan {
  /** Các năm người dùng chọn, đã bỏ trùng, tăng dần. */
  fiscalYears: number[];
  /** Mọi năm từ năm đầu đến năm cuối (kể cả năm không chọn nằm giữa). */
  spanYears: number[];
  first: number;
  last: number;
  /** 00:00 UTC ngày đầu của năm sớm nhất. */
  from: Date;
  /** 23:59:59.999 UTC ngày cuối của năm muộn nhất. */
  to: Date;
  /** false khi chọn cách quãng (VD 2025 & 2027) — vẫn tính liền min..max. */
  contiguous: boolean;
  /** "FY2027" hoặc "FY2026–FY2027". */
  shortLabel: string;
  /** "FY2027 (01/07/2026 – 30/06/2027)" hoặc "FY2026–FY2027 (01/07/2025 – 30/06/2027)". */
  label: string;
}

/**
 * Gộp NHIỀU năm tài chính thành MỘT kỳ liền (03/10/2026: bộ lọc năm tài chính cho
 * chọn nhiều năm). Đầu kỳ = đầu năm sớm nhất, cuối kỳ = cuối năm muộn nhất.
 *
 * Chọn cách quãng (2025 & 2027) vẫn tính liền 2025→2027: tồn kho là chuỗi liên tục,
 * bỏ một năm ở giữa thì "đầu kỳ + nhập − xuất = tồn cuối" không còn khớp nữa.
 */
export function fiscalYearsRange(years: number | readonly number[], startMonth = fiscalYearStartMonth()): FiscalYearsSpan {
  const list = [...new Set(Array.isArray(years) ? years : [years as number])].sort((a, b) => a - b);
  if (list.length === 0) throw new Error("fiscalYearsRange: cần ít nhất một năm tài chính");
  const first = list[0];
  const last = list[list.length - 1];
  const from = fiscalYearRange(first, startMonth).from;
  const to = fiscalYearRange(last, startMonth).to;
  const spanYears: number[] = [];
  for (let y = first; y <= last; y++) spanYears.push(y);
  const shortLabel = first === last ? `FY${first}` : `FY${first}–FY${last}`;
  return {
    fiscalYears: list,
    spanYears,
    first,
    last,
    from,
    to,
    contiguous: spanYears.length === list.length,
    shortLabel,
    label: `${shortLabel} (${fmtUtcDate(from)} – ${fmtUtcDate(to)})`,
  };
}
