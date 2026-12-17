"use client";
/**
 * Bộ chọn NHIỀU năm tài chính cho trang Kho và trang Báo cáo
 * (03/10/2026: bộ lọc năm tài chính cho chọn nhiều năm).
 *
 * Chọn nhiều năm = MỘT kỳ liền từ đầu năm sớm nhất đến cuối năm muộn nhất — tồn
 * kho là chuỗi liên tục nên chọn cách quãng (2025 & 2027) vẫn tính cả 2026, và
 * ghi chú nhỏ để người xem không tưởng năm giữa bị bỏ ra.
 */
import { MultiSelectFilter } from "@/components/ui/MultiSelectFilter";

/**
 * Danh sách năm của MỌI bộ chọn năm tài chính (Thy 20/10/2026 — trước đây trang thì có năm sau, trang
 * thì cố định 4 năm): năm hiện tại → lùi về năm sớm nhất có dữ liệu, ít nhất 2 năm trước, KHÔNG có năm
 * tương lai (chưa có số liệu). Năm hiện tại tính theo ngày (mốc 01/07) ⇒ 01/07/2027 tự có FY2028.
 */
export function fiscalYearOptions(currentFy: number | null | undefined, firstWithData?: number | null): number[] {
  if (!currentFy) return [];
  const first = Math.min(firstWithData ?? currentFy, currentFy - 2);
  const list: number[] = [];
  for (let y = currentFy; y >= first; y--) list.push(y);
  return list;
}

/** Năm đang xem: chọn gì thì lấy đó (tăng dần), chưa chọn ⇒ năm hiện tại. */
export function effectiveFiscalYears(selected: number[], currentFy: number | null): number[] {
  if (selected.length) return [...new Set(selected)].sort((a, b) => a - b);
  return currentFy ? [currentFy] : [];
}

/** "FY2027" hoặc "FY2026–FY2027". */
export function fiscalSpanLabel(years: number[]): string {
  if (!years.length) return "";
  const first = Math.min(...years);
  const last = Math.max(...years);
  return first === last ? `FY${first}` : `FY${first}–FY${last}`;
}

/** Khoá so khớp "số đang hiện có đúng năm đang chọn không" (tránh hiện số cũ khi đổi năm). */
export function fiscalYearsKey(years: number[]): string {
  return [...new Set(years)].sort((a, b) => a - b).join(",");
}

export function FiscalYearPicker({
  options,
  currentFy,
  selected,
  onChange,
}: {
  /** Danh sách năm để chọn (mới nhất trước). */
  options: number[];
  currentFy: number | null;
  /** [] = năm hiện tại. */
  selected: number[];
  onChange: (years: number[]) => void;
}) {
  const years = effectiveFiscalYears(selected, currentFy);
  const gap = years.length > 1 && Math.max(...years) - Math.min(...years) + 1 !== years.length;
  return (
    <div className="flex flex-col items-end gap-0.5">
      <MultiSelectFilter
        label="Năm tài chính"
        allLabel={currentFy ? `FY${currentFy} (hiện tại)` : "FY hiện tại"}
        options={options.map((y) => ({ value: String(y), label: y === currentFy ? `FY${y} (hiện tại)` : `FY${y}` }))}
        selectedValues={selected.map(String)}
        onChange={(vals) => onChange(vals.map(Number).filter(Number.isInteger).sort((a, b) => a - b))}
      />
      {gap && (
        <span className="text-[11px] text-muted">
          Tính liền từ FY{Math.min(...years)} đến FY{Math.max(...years)}
        </span>
      )}
    </div>
  );
}
