"use client";
/**
 * HƯỚNG DẪN + TRA CỨU QUYỀN — đầu trang Phân quyền (Thy 08/10/2026).
 *
 * Quyền trong module đến từ 4 nguồn, 3 nguồn tự động — trang cũ chỉ hiện danh sách gán nên HC
 * không biết vì sao QS / thư ký công trường có quyền dù không ai gán:
 *   · Thư ký tự gán: chức danh Project Administrator trên Workday (job 05:00)
 *   · (Nhân viên công trường soạn nháp giùm thư ký — HC bỏ 12/10/2026)
 *   · Gán tay trên trang này: HC, Tuyển dụng, thư ký ngoại lệ
 * Ô tra cứu gọi GET /api/uniform-permissions/explain — trả lời "có quyền gì, vì sao" cho một email
 * (hoặc mã NV khi người đó không có email — 19/10/2026).
 */
import { useEffect, useState } from "react";
import { Search, X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Spinner } from "@/components/ui/Spinner";
import {
  useUniformExplainSuggest,
  useUniformPermissionExplain,
  type UniformExplainSuggestion,
  type UniformPermissionExplain,
} from "@/hooks/useUniform";
import { cn, formatDate } from "@/lib/utils";

const ROLE_LABEL: Record<string, string> = {
  ADMIN: "Quản trị viên",
  HC: "Hành chính",
  HC_HEAD: "Trưởng phòng HC",
  MANAGER: "Quản lý",
  SECRETARY: "Thư ký",
};

// Một dòng chú thích nguồn quyền thay cho 3 thẻ (Thy 17/10/2026: "không phải thông tin quan trọng mà
// chiếm nhiều hàng"). Chữ không chứa lời mời bấm (08/10: "Gán tay tại đây" bị tưởng là nút).
export function PermissionGuide({ scopeText }: { scopeText: (s: { scopeType: string; scopeValue: string }) => string }) {
  const [input, setInput] = useState("");
  // Email, hoặc "id:<mã NV>" cho người không có email (19/10/2026).
  const [who, setWho] = useState<string | null>(null);
  const { explain, error, isLoading } = useUniformPermissionExplain(who);
  // Gợi ý khi gõ tên / một phần email (08/10/2026) — chờ 250ms sau lần gõ cuối.
  const [term, setTerm] = useState("");
  const [showList, setShowList] = useState(false);
  const [active, setActive] = useState(0);
  useEffect(() => {
    const t = setTimeout(() => setTerm(input), 250);
    return () => clearTimeout(t);
  }, [input]);
  const { suggestions } = useUniformExplainSuggest(showList ? term : "");
  useEffect(() => setActive(0), [suggestions]);

  function lookup(value: string) {
    const v = value.trim().toLowerCase();
    setInput(v);
    setWho(v.includes("@") ? v : null);
    setShowList(false);
  }

  function pick(s: UniformExplainSuggestion) {
    setInput(s.email ?? `${s.name} (${s.code ?? ""})`);
    setWho(s.key);
    setShowList(false);
  }

  function submit() {
    // Chưa gõ đủ email mà đang có gợi ý ⇒ lấy gợi ý đang chọn.
    if (!input.includes("@") && suggestions[active]) pick(suggestions[active]);
    else lookup(input);
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    const open = showList && suggestions.length > 0;
    if (e.key === "ArrowDown" && open) { e.preventDefault(); setActive((i) => (i + 1) % suggestions.length); }
    else if (e.key === "ArrowUp" && open) { e.preventDefault(); setActive((i) => (i - 1 + suggestions.length) % suggestions.length); }
    else if (e.key === "Escape") setShowList(false);
    else if (e.key === "Enter") {
      e.preventDefault();
      if (open && suggestions[active]) pick(suggestions[active]);
      else submit();
    }
  }

  return (
    // Điện thoại (Thy 05/11/2026): câu hỏi một dòng, ô tìm + nút Tra cứu cả hàng bên dưới.
    <div className="rounded-xl border border-border bg-surface px-4 py-3 shadow-sm">
      {/* Tra cứu một người */}
      <div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <label htmlFor="perm-explain" className="text-sm font-semibold text-main">
            Người này có quyền gì?
          </label>
          <div className="flex min-w-0 flex-1 max-w-xl gap-2 max-md:max-w-none max-md:basis-full">
            <div className="relative flex-1">
              <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
              <input
                id="perm-explain"
                type="text"
                role="combobox"
                aria-expanded={showList && suggestions.length > 0}
                aria-controls="perm-explain-list"
                autoComplete="off"
                value={input}
                onChange={(e) => { setInput(e.target.value); setShowList(true); }}
                onFocus={() => setShowList(true)}
                onBlur={() => setTimeout(() => setShowList(false), 150)}
                onKeyDown={onKeyDown}
                placeholder="Gõ tên (có dấu hoặc không), MSNV hoặc email"
                className="w-full rounded-lg border border-border bg-app py-2 pl-9 pr-8 text-sm text-main placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-turquoise/40"
              />
              {input && (
                <button
                  type="button"
                  aria-label="Xoá"
                  onClick={() => { setInput(""); setWho(null); setShowList(false); }}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-muted hover:text-main"
                >
                  <X size={14} />
                </button>
              )}
              {showList && suggestions.length > 0 && (
                <ul
                  id="perm-explain-list"
                  role="listbox"
                  className="absolute left-0 right-0 top-full z-20 mt-1 max-h-72 overflow-y-auto rounded-lg border border-border bg-surface py-1 shadow-lg"
                >
                  {suggestions.map((s, i) => (
                    <li
                      key={s.key}
                      role="option"
                      aria-selected={i === active}
                      onMouseDown={(e) => { e.preventDefault(); pick(s); }}
                      onMouseEnter={() => setActive(i)}
                      className={cn("cursor-pointer px-3 py-2", i === active && "bg-turquoise/10")}
                    >
                      <div className="flex flex-wrap items-baseline gap-x-2">
                        <span className="text-sm font-medium text-main">{s.name}</span>
                        <span className="text-xs text-muted">{[s.code, s.email ?? "không có email"].filter(Boolean).join(" · ")}</span>
                      </div>
                      {(s.jobTitle || s.department) && (
                        <div className="truncate text-[11px] text-muted">
                          {[s.jobTitle, s.department].filter(Boolean).join(" · ")}
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <Button size="sm" onClick={submit} disabled={!input.includes("@") && suggestions.length === 0} className="shrink-0 whitespace-nowrap">Tra cứu</Button>
          </div>
        </div>

        {who && (
          <div className="mt-3 max-w-3xl">
            {isLoading ? (
              <div className="flex items-center gap-2 text-xs text-muted"><Spinner /> Đang tra cứu…</div>
            ) : error ? (
              <p className="text-xs text-red-600">{error instanceof Error ? error.message : "Không tra cứu được"}</p>
            ) : explain ? (
              <ExplainResult data={explain} scopeText={scopeText} />
            ) : null}
          </div>
        )}
      </div>
    </div>
  );
}

function verdict(d: UniformPermissionExplain): { text: string; tone: "ok" | "warn" | "none" } {
  switch (d.access) {
    case "ADMIN":
      return { text: `Toàn quyền — vai trò ${d.user?.coreRole} của EMS`, tone: "ok" };
    case "ROLE": {
      const roles = d.roles.map((r) => ROLE_LABEL[r.role] ?? r.role).join(", ");
      return { text: `${roles} — ${d.source === "AUTO" ? "tự gán theo Workday" : "gán tay"}`, tone: "ok" };
    }
    case "SITE_HELPER":
      return { text: `Nhân viên công trường — soạn nháp giùm thư ký, dự án ${d.workday?.project}`, tone: "warn" };
    default:
      return { text: "Không có quyền vào module đồng phục", tone: "none" };
  }
}

function ExplainResult({ data, scopeText }: { data: UniformPermissionExplain; scopeText: (s: { scopeType: string; scopeValue: string }) => string }) {
  const v = verdict(data);
  return (
    <div className="rounded-lg border border-border bg-app/40 p-3 text-xs space-y-2">
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <span className="font-semibold text-main">{data.user?.name ?? data.workday?.name ?? data.email}</span>
        <span className="text-muted">{data.email || "Không có email công việc"}</span>
      </div>
      <div
        className={cn(
          "inline-flex rounded-badge px-2.5 py-1 font-semibold ring-1",
          v.tone === "ok" && "bg-emerald-50 text-emerald-700 ring-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:ring-emerald-800",
          v.tone === "warn" && "bg-amber-50 text-amber-800 ring-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:ring-amber-800",
          v.tone === "none" && "bg-app text-muted ring-border",
        )}
      >
        {v.text}
      </div>

      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-muted">
        <dt>Workday</dt>
        <dd className="text-main">
          {data.workday
            ? [data.workday.employeeId, data.workday.jobTitle, data.workday.department].filter(Boolean).join(" · ")
            : "Không có trong danh sách nhân viên đang làm"}
        </dd>
        <dt>Tài khoản EMS</dt>
        <dd className="text-main">
          {data.user ? (data.user.linkedSso ? "Đã đăng nhập bằng Microsoft" : "Đã tạo sẵn, chưa đăng nhập Microsoft") : "Chưa có"}
        </dd>
        {data.roles.map((r) => (
          <FragmentRow
            key={r.role}
            label="Vai trò"
            value={`${ROLE_LABEL[r.role] ?? r.role} — ${r.auto ? "tự gán theo Workday" : r.grantedBy?.startsWith("mail nhóm ") ? `qua ${r.grantedBy}` : `gán tay bởi ${r.grantedBy ?? "hệ thống"}`}, ${formatDate(r.createdAt)}`}
          />
        ))}
        {data.scopes.length > 0 && (
          <>
            <dt>Phạm vi</dt>
            <dd className="text-main">
              {data.scopes.map((s) => `${scopeText(s)}${s.auto ? " (tự gán)" : ""}`).join(" · ")}
            </dd>
          </>
        )}
      </dl>

      {data.notes.length > 0 && (
        <ul className="list-disc space-y-0.5 pl-4 text-muted">
          {data.notes.map((n) => <li key={n}>{n}</li>)}
        </ul>
      )}
    </div>
  );
}

function FragmentRow({ label, value }: { label: string; value: string }) {
  return (
    <>
      <dt>{label}</dt>
      <dd className="text-main">{value}</dd>
    </>
  );
}
