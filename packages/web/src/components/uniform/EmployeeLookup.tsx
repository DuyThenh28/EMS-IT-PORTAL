"use client";
/**
 * TRA NHÂN VIÊN — ô tìm trên thanh tiêu đề trang Tiếp nhận (Thy 19/10/2026).
 *
 * Trước đây muốn xem hồ sơ một người phải bấm "Tạo yêu cầu" hoặc mở một yêu cầu có người đó;
 * ô "Người này có quyền gì?" ở trang Phân quyền thì trả lời QUYỀN, không phải hồ sơ. Ô này ghép
 * các khối có sẵn:
 *   · GET /employees/search — tên có/không dấu, MSNV, email; tự giới hạn theo phạm vi người tra
 *     (thư ký: người ngoài phạm vi chỉ có tên · mã · đơn vị · thư ký phụ trách)
 *   · GET /employees/:key/dossier — thẻ Workday + định mức + lịch sử cấp từng năm
 *   · GET /requests/secretaries — thư ký đang phụ trách người này
 * Chỉ đọc; nút "Tạo yêu cầu cho người này" dẫn sang trang tạo với người đã chọn sẵn.
 */
import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeftRight, Plus, Search, X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Spinner } from "@/components/ui/Spinner";
import { EmployeeDossierView } from "@/components/uniform/EmployeeDossierView";
import { EmployeeProfileCard } from "@/components/uniform/EmployeeProfileCard";
import { useEmployeeDossier, useEmployeeSearch, useSecretariesFor, useUniformMe } from "@/hooks/useUniform";
import { periodText, type EmployeeProfile } from "@/types/uniform";
import { cn } from "@/lib/utils";

export function EmployeeLookup({ className = "w-72" }: { className?: string } = {}) {
  const [input, setInput] = useState("");
  const [term, setTerm] = useState("");
  const [showList, setShowList] = useState(false);
  const [active, setActive] = useState(0);
  const [picked, setPicked] = useState<EmployeeProfile | null>(null);
  useEffect(() => {
    const t = setTimeout(() => setTerm(input), 250);
    return () => clearTimeout(t);
  }, [input]);
  // HC cần tra cả người đã nghỉ (đã cấp gì trước khi nghỉ).
  const { results, isLoading } = useEmployeeSearch(showList ? term : "", { includeInactive: true });
  const list = term.trim().length >= 2 ? results.slice(0, 12) : [];
  useEffect(() => setActive(0), [results]);

  function choose(emp: EmployeeProfile) {
    setPicked(emp);
    setShowList(false);
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    const open = showList && list.length > 0;
    if (e.key === "ArrowDown" && open) { e.preventDefault(); setActive((i) => (i + 1) % list.length); }
    else if (e.key === "ArrowUp" && open) { e.preventDefault(); setActive((i) => (i - 1 + list.length) % list.length); }
    else if (e.key === "Escape") setShowList(false);
    else if (e.key === "Enter" && open && list[active]) { e.preventDefault(); choose(list[active]); }
  }

  return (
    <>
      <div className={`relative ${className}`}>
        <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
        <input
          type="text"
          role="combobox"
          aria-label="Tra nhân viên"
          aria-expanded={showList && list.length > 0}
          aria-controls="employee-lookup-list"
          autoComplete="off"
          value={input}
          onChange={(e) => { setInput(e.target.value); setShowList(true); }}
          onFocus={() => setShowList(true)}
          onBlur={() => setTimeout(() => setShowList(false), 150)}
          onKeyDown={onKeyDown}
          placeholder="Tra nhân viên: tên, MSNV, email"
          className="w-full rounded-lg border border-border bg-app py-1.5 pl-9 pr-8 text-sm text-main placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-turquoise/40"
        />
        {isLoading && showList ? (
          <span className="absolute right-2.5 top-1/2 -translate-y-1/2"><Spinner /></span>
        ) : input ? (
          <button
            type="button"
            aria-label="Xoá"
            onClick={() => { setInput(""); setShowList(false); }}
            className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-muted hover:text-main"
          >
            <X size={14} />
          </button>
        ) : null}

        {showList && term.trim().length >= 2 && !isLoading && (
          <ul
            id="employee-lookup-list"
            role="listbox"
            className="absolute right-0 top-full z-30 mt-1 max-h-96 w-[440px] overflow-y-auto rounded-lg border border-border bg-surface py-1 shadow-lg"
          >
            {list.length === 0 ? (
              <li className="px-3 py-2 text-xs text-muted">Không tìm thấy nhân viên khớp “{term.trim()}”</li>
            ) : (
              list.map((emp, i) => (
                <li
                  key={emp.employeeKey}
                  role="option"
                  aria-selected={i === active}
                  onMouseDown={(e) => { e.preventDefault(); choose(emp); }}
                  onMouseEnter={() => setActive(i)}
                  className={cn("cursor-pointer px-3 py-2", i === active && "bg-turquoise/10")}
                >
                  <div className="flex flex-wrap items-baseline gap-x-2">
                    <span className="text-sm font-medium text-main">{emp.fullName}</span>
                    <span className="text-xs text-muted">{emp.code ?? "—"}</span>
                    {!emp.isActive && <Tag tone="red">Đã nghỉ</Tag>}
                    {emp.outOfScope && <Tag tone="muted">Ngoài phạm vi</Tag>}
                  </div>
                  {emp.department && <div className="truncate text-[11px] text-muted">{emp.department}</div>}
                </li>
              ))
            )}
          </ul>
        )}
      </div>
      <EmployeeLookupDrawer employee={picked} onClose={() => setPicked(null)} />
    </>
  );
}

function Tag({ tone, children }: { tone: "red" | "muted"; children: React.ReactNode }) {
  return (
    <span
      className={cn(
        "rounded px-1 text-[10px] font-semibold",
        tone === "red" ? "bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300" : "bg-app text-muted ring-1 ring-border",
      )}
    >
      {children}
    </span>
  );
}

const COMPANY_NAME: Record<string, string> = { CTD: "Coteccons", UNC: "Unicons" };
const viDate = (d: string | null | undefined) => (d ? new Date(d).toLocaleDateString("vi-VN") : "—");

/**
 * Người chuyển công ty CTD ↔ UNC (02/11/2026): nói rõ từ đâu sang đâu, từ ngày nào, và cấp theo định mức nào —
 * trước chỉ có dòng nhỏ dưới "Ngày chính thức", HC phải đoán.
 */
function TransferBanner({ employee }: { employee: EmployeeProfile }) {
  const from = employee.transferredFrom ? COMPANY_NAME[employee.transferredFrom] : "công ty cũ";
  const to = employee.legalEntity ? COMPANY_NAME[employee.legalEntity] ?? employee.legalEntity : "công ty mới";
  return (
    <section className="flex gap-3 rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-950 dark:border-sky-900 dark:bg-sky-950/40 dark:text-sky-100">
      <ArrowLeftRight size={18} className="mt-0.5 shrink-0 text-sky-600 dark:text-sky-400" />
      <div className="min-w-0">
        <p className="font-semibold">
          Chuyển công ty: {from} → {to} · từ {viDate(employee.transferredAt)}
        </p>
        <p className="mt-0.5 text-sky-900/80 dark:text-sky-100/80">
          Vào làm lần đầu {viDate(employee.firstHireDate)}. Từ ngày chuyển, tính <strong>chính thức</strong> và cấp đủ định mức của {to};
          đồ đã nhận ở {from} vẫn ghi trong lịch sử cấp phát nhưng không trừ vào định mức mới.
        </p>
      </div>
    </section>
  );
}

function EmployeeLookupDrawer({ employee, onClose }: { employee: EmployeeProfile | null; onClose: () => void }) {
  const { me } = useUniformMe();
  const inScope = !!employee && !employee.outOfScope;
  const { dossier, isLoading, error, mutate } = useEmployeeDossier(inScope ? employee!.employeeKey : null);
  const { secretaries, isLoading: loadingSec } = useSecretariesFor(inScope ? [employee!.employeeKey] : []);
  const canCreate = !!me && (me.isSecretary || me.isHc) && inScope && employee!.isActive;
  const remaining = dossier?.current?.entitlement.perItem.reduce((s, r) => s + r.remaining, 0) ?? 0;

  // Esc để đóng, khoá cuộn trang nền khi mở — như khung chi tiết yêu cầu.
  useEffect(() => {
    if (!employee) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [employee, onClose]);

  if (!employee) return null;

  const secretaryText = employee.outOfScope
    ? employee.responsibleSecretaries?.length ? employee.responsibleSecretaries.join(", ") : "Chưa có thư ký phụ trách"
    : loadingSec ? "…" : secretaries.length ? secretaries.map((s) => s.name || s.email).join(", ") : "Chưa có thư ký phụ trách";

  return (
    // Hộp thoại GIỮA màn hình (HC 02/11/2026 — trước là ngăn trượt bên phải).
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4">
      <div className="absolute inset-0 bg-black/40" onClick={onClose} aria-hidden="true" />
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={`Hồ sơ ${employee.fullName}`}
        className="relative flex max-h-[94vh] w-[min(1040px,100%)] flex-col overflow-hidden rounded-2xl border border-border bg-app shadow-2xl"
      >
        <header className="flex flex-wrap items-center gap-3 border-b border-border bg-surface px-5 py-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-display text-base font-semibold text-main">{employee.fullName}</h2>
              <span className="text-sm text-muted">{employee.code ?? "—"}</span>
              {!employee.isActive && <Tag tone="red">Đã nghỉ</Tag>}
            </div>
            <p className="text-xs text-muted">
              Thư ký phụ trách: <span className="font-medium text-main">{secretaryText}</span>
            </p>
          </div>
          <div className="ml-auto flex items-center gap-2">
            {canCreate && remaining > 0 && (
              <Link href={`/uniform/new?employee=${encodeURIComponent(employee.employeeKey)}`}>
                <Button size="sm">
                  <Plus size={14} className="mr-1 inline" />
                  Tạo yêu cầu cho người này ({remaining} món)
                </Button>
              </Link>
            )}
            {canCreate && dossier && remaining === 0 && (
              <span className="text-xs text-muted">
                {dossier.current?.entitlement.perItem.some((r) => r.pending > 0)
                  ? "Phần còn thiếu đã nằm trong yêu cầu đang chờ"
                  : dossier.current?.entitlement.renewal?.locked
                    ? `Không có định mức ${periodText(dossier.current.period)}`
                    : `Đã nhận đủ định mức ${periodText(dossier.current?.period)}`}
              </span>
            )}
            <button type="button" onClick={onClose} aria-label="Đóng" className="rounded-lg p-1.5 text-muted hover:bg-muted/10 hover:text-main">
              <X size={16} />
            </button>
          </div>
        </header>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5">

          {employee.outOfScope ? (
            <div className="rounded-xl border border-border bg-surface p-4 text-sm">
              <p className="text-main">{employee.department ?? "—"}</p>
              <p className="mt-2 text-xs text-muted">
                Người này ngoài phạm vi phụ trách của bạn — chỉ xem được tên, mã và đơn vị. Cần cấp đồng phục thì báo thư ký phụ trách
                ở trên.
              </p>
            </div>
          ) : isLoading || (!dossier && !error) ? (
            <div className="flex justify-center py-16"><Spinner /></div>
          ) : error || !dossier ? (
            <p className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">Không tải được hồ sơ của người này.</p>
          ) : (
            <>
              {dossier.employee.transferredAt && <TransferBanner employee={dossier.employee} />}
              <EmployeeProfileCard employee={dossier.employee} />
              <EmployeeDossierView dossier={dossier} hideProfile />
            </>
          )}
        </div>
      </aside>
    </div>
  );
}
