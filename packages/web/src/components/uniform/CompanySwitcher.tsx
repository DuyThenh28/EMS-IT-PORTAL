"use client";
import { useEffect, useRef } from "react";
import useSWR from "swr";
import { CalendarDays } from "lucide-react";
import { fetcher } from "@/lib/fetcher";
import { cn } from "@/lib/utils";
import { COMPANY_STORAGE_KEY, UNIFORM_COMPANIES, useUniformCompany, type UniformCompany } from "@/hooks/useUniformCompany";

/** Màu nhận diện từng công ty — dùng chung cho thanh chuyển và nhãn trên từng dòng. */
export const COMPANY_TONE: Record<UniformCompany, string> = {
  CTD: "bg-[#16315E]/10 text-[#16315E] dark:bg-sky-400/15 dark:text-sky-300",
  UNC: "bg-orange-100 text-orange-700 dark:bg-orange-400/15 dark:text-orange-300",
};

export function CompanyBadge({ company, className }: { company: UniformCompany | null | undefined; className?: string }) {
  if (!company) return null;
  return (
    <span className={cn("inline-flex shrink-0 items-center text-[10px] font-semibold tracking-wide text-muted", className)}>
      {company}
    </span>
  );
}

const COMPANY_NAME: Record<UniformCompany, string> = { CTD: "Coteccons", UNC: "Unicons" };

/**
 * Nhãn "đang xem công ty nào" cạnh tiêu đề trang (Thy 17/10/2026) — thay dòng "Năm tài chính hiện tại",
 * đổi theo thanh Tất cả | CTD | UNC. Năm tài chính là nhãn cùng cỡ bên cạnh.
 */
export function CompanyScopeTag({ fiscalYear }: { fiscalYear?: number | string | null }) {
  const { company } = useUniformCompany();
  return (
    <span className="inline-flex items-center gap-2">
      <span
        className={cn(
          "inline-flex items-center rounded-md px-2 py-0.5 text-xs font-semibold",
          company ? COMPANY_TONE[company] : "bg-app text-muted ring-1 ring-border",
        )}
      >
        {company ? `${COMPANY_NAME[company]} · ${company}` : "Cả CTD và UNC"}
      </span>
      {fiscalYear ? <FiscalYearNote fiscalYear={fiscalYear} /> : null}
    </span>
  );
}

/**
 * Năm tài chính cạnh tiêu đề — nhãn cùng cỡ với nhãn công ty (29/10/2026: bản chữ 11px xám quá nhỏ,
 * khó đọc cạnh tiêu đề). Rê chuột xem nghĩa.
 */
export function FiscalYearNote({ fiscalYear }: { fiscalYear: number | string }) {
  return (
    <span
      className="inline-flex items-center gap-1 rounded-md bg-app px-2 py-0.5 text-xs font-semibold tabular-nums text-main ring-1 ring-border"
      title="Năm tài chính hiện tại (01/07 – 30/06)"
    >
      <CalendarDays size={12} className="text-muted" aria-hidden />
      FY{fiscalYear}
    </span>
  );
}

/**
 * Thanh chuyển Tất cả | CTD | UNC ở đầu trang (Thy 13/10/2026). Số bên cạnh = yêu cầu HC còn phải
 * xử lý của công ty đó — đang xem bên này vẫn thấy bên kia còn việc. `counts` = false ⇒ không hiện số.
 */
export function CompanySwitcher({ counts = true, className }: { counts?: boolean; className?: string }) {
  const { company, setCompany } = useUniformCompany();
  const { data } = useSWR<{ data: Record<UniformCompany, number> }>(counts ? "/api/uniform/requests/company-counts" : null, fetcher, {
    revalidateOnFocus: true,
    dedupingInterval: 30_000,
  });

  // Vào module không có ?cty ⇒ lấy lại lựa chọn lần trước (một lần, không giành quyền với URL).
  const restored = useRef(false);
  useEffect(() => {
    if (restored.current) return;
    restored.current = true;
    if (company) return;
    try {
      const saved = localStorage.getItem(COMPANY_STORAGE_KEY);
      if (saved === "CTD" || saved === "UNC") setCompany(saved);
    } catch {
      /* không đọc được lưu trữ — giữ "Tất cả" */
    }
  }, [company, setCompany]);

  const options: { value: UniformCompany | null; label: string }[] = [
    { value: null, label: "Tất cả" },
    ...UNIFORM_COMPANIES.map((c) => ({ value: c, label: c })),
  ];
  return (
    <div role="radiogroup" aria-label="Công ty" className={cn("inline-flex items-center rounded-lg border border-border bg-app p-0.5 text-sm", className)}>
      {options.map((o) => {
        const active = company === o.value;
        const n = o.value && data?.data ? data.data[o.value] : null;
        return (
          <button
            key={o.label}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => !active && setCompany(o.value)}
            className={cn(
              "inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1 font-medium transition-colors max-md:flex-1 max-md:px-2",
              active ? "bg-surface text-main shadow-sm" : "text-muted hover:text-main",
            )}
          >
            {o.label}
            {n ? (
              <span
                title={`${n} yêu cầu ${o.label} đang chờ P.HC kiểm tra số lượng / cấp phát`}
                className={cn("rounded-full px-1.5 text-[11px] font-semibold tabular-nums", o.value ? COMPANY_TONE[o.value] : "")}
              >
                {n}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}
