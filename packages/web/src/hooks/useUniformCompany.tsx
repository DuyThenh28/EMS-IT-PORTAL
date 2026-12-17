"use client";
/**
 * Bộ lọc CÔNG TY của module đồng phục (Thy 13/10/2026: trang HC lẫn lộn CTD và UNC).
 *
 * Không chia ở menu (menu EMS còn nhiều module) — là NGỮ CẢNH chung của cả module:
 *   · nằm trên URL (?cty=UNC) ⇒ gửi link đúng công ty, Back / F5 không mất
 *   · nhớ lựa chọn cuối trên trình duyệt ⇒ vào lại module là đúng bên đang làm
 *   · các hook dữ liệu tự gửi ?company= lên API (lọc ở server: đếm, phân trang, xuất Excel đều đúng)
 * Kho dùng chung hai công ty ⇒ trang Kho không có bộ lọc này.
 */
import { createContext, useCallback, useContext, useMemo } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

export type UniformCompany = "CTD" | "UNC";
export const UNIFORM_COMPANIES: UniformCompany[] = ["CTD", "UNC"];
export const COMPANY_STORAGE_KEY = "uniform.company";

interface Ctx {
  /** null = cả hai công ty. */
  company: UniformCompany | null;
  setCompany: (c: UniformCompany | null) => void;
}

const CompanyContext = createContext<Ctx>({ company: null, setCompany: () => {} });

export function UniformCompanyProvider({ children }: { children: React.ReactNode }) {
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const raw = (searchParams.get("cty") ?? "").toUpperCase();
  const company: UniformCompany | null = raw === "CTD" || raw === "UNC" ? raw : null;

  const setCompany = useCallback(
    (c: UniformCompany | null) => {
      const p = new URLSearchParams(searchParams.toString());
      if (c) p.set("cty", c);
      else p.delete("cty");
      try {
        localStorage.setItem(COMPANY_STORAGE_KEY, c ?? "ALL");
      } catch {
        /* chế độ ẩn danh / chặn lưu trữ — vẫn chạy theo URL */
      }
      const qs = p.toString();
      router.replace(`${pathname}${qs ? `?${qs}` : ""}`, { scroll: false });
    },
    [searchParams, router, pathname],
  );

  const value = useMemo(() => ({ company, setCompany }), [company, setCompany]);
  return <CompanyContext.Provider value={value}>{children}</CompanyContext.Provider>;
}

export function useUniformCompany() {
  return useContext(CompanyContext);
}

/** Thêm ?company= vào URLSearchParams khi đang lọc một công ty. */
export function withCompany(params: URLSearchParams, company: UniformCompany | null) {
  if (company) params.set("company", company);
  return params;
}
