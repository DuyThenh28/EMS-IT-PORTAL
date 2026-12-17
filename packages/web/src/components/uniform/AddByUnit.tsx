"use client";
/**
 * "Thêm người dùng › Chọn theo phòng ban / dự án" ở trang Phân quyền (HC 31/10/2026).
 *
 * Admin phòng ban / thư ký văn phòng / thư ký công trường đều là vai trò THƯ KÝ, chỉ khác phạm vi. HC trước
 * phải nhớ TÊN người rồi mới gõ tìm, gán vai trò, mở thêm hộp phạm vi. Ở đây chọn ngược lại:
 *   Văn phòng   → chọn phòng ban → người trong phòng (cả tổ con) → Thư ký + phạm vi phòng đó và tổ con
 *   Công trường → chọn dự án     → người của dự án (Project Administrator lên đầu) → Thư ký + cả dự án
 * Một lần bấm gán luôn vai trò và phạm vi (/assign-dept-secretary · /assign-secretary).
 * Bỏ đơn vị tạo từ file Excel HC (id LEGACY-…, không có trên Workday) và thực tập sinh (API lọc).
 */
import { useEffect, useMemo, useState } from "react";
import useSWR from "swr";
import { AlertTriangle, Building2, HardHat, Search } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { confirmTicket } from "@/components/ui/confirm";
import { Spinner } from "@/components/ui/Spinner";
import { useToast } from "@/components/ui/Toast";
import { uniformMutate, nodeScopeLabel, type UniformOrgOption, type UniformRoleAssignmentItem } from "@/hooks/useUniform";
import type { UniformCompany } from "@/hooks/useUniformCompany";
import { fetcher } from "@/lib/fetcher";
import { cn } from "@/lib/utils";

interface UnitPerson {
  email: string;
  name: string;
  code: string | null;
  title: string | null;
  orgName: string | null;
  currentRole: string | null;
}

type Block = "OFFICE" | "SITE";
interface Unit {
  key: string;
  name: string;
  employees: number;
  /** Thư ký / admin đang phụ trách — để HC biết phòng đã có admin chưa. */
  admins: { name: string; email: string }[];
}

const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/gi, "d").toLowerCase();

export function AddByUnit({
  orgs,
  loadingOrgs,
  permissions,
  company,
  onCancel,
  onSaved,
}: {
  orgs: UniformOrgOption[];
  loadingOrgs: boolean;
  permissions: UniformRoleAssignmentItem[];
  company: UniformCompany | null;
  onCancel: () => void;
  onSaved: () => Promise<void>;
}) {
  const { toast } = useToast();
  const [block, setBlock] = useState<Block>("OFFICE");
  const [unitQuery, setUnitQuery] = useState("");
  const [unitKey, setUnitKey] = useState<string | null>(null);
  const [personQuery, setPersonQuery] = useState("");
  const [picked, setPicked] = useState<UnitPerson | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => { setUnitKey(null); setUnitQuery(""); }, [block]);
  useEffect(() => { setPicked(null); setPersonQuery(""); }, [unitKey]);

  // Ai đang phụ trách đơn vị / dự án nào (gán tay lẫn tự gán Project Administrator).
  const adminsOf = useMemo(() => {
    // Khoá: id đơn vị (ORG) hoặc nhánh dự án / cụm viết hoa (PROJECT, vd "CTD|GLOBAL CITY|CT5").
    const m = new Map<string, { name: string; email: string }[]>();
    for (const p of permissions) {
      if (p.role !== "SECRETARY" || !p.user) continue;
      const who = { name: p.user.name || p.user.email, email: p.user.email.toLowerCase() };
      for (const s of p.user.uniformScopes ?? []) {
        const k = (s.scopeType as string) === "PROJECT" ? s.scopeValue.toUpperCase() : s.scopeValue;
        const list = m.get(k) ?? [];
        if (!list.some((x) => x.email === who.email)) m.set(k, [...list, who]);
      }
    }
    return m;
  }, [permissions]);

  const units = useMemo<Unit[]>(() => {
    const live = orgs.filter((o) => !o.id.startsWith("LEGACY-") && (!company || o.businessUnit === company));
    if (block === "OFFICE") {
      return live
        .filter((o) => o.dept)
        .map((o) => ({ key: o.id, name: o.name, employees: o.employees ?? 0, admins: adminsOf.get(o.id) ?? [] }))
        .sort((a, b) => a.name.localeCompare(b.name, "vi"));
    }
    const byProject = new Map<string, number>();
    for (const o of live) if (!o.dept && o.projectKey) byProject.set(o.projectKey, (byProject.get(o.projectKey) ?? 0) + (o.employees ?? 0));
    return [...byProject]
      // Thư ký cả dự án hoặc một cụm của dự án (Project Administrator tự gán theo cụm) đều tính.
      .map(([key, employees]) => {
        const k = key.toUpperCase();
        const admins = [...adminsOf].filter(([s]) => s === k || s.startsWith(`${k}|`)).flatMap(([, v]) => v);
        return { key, name: key, employees, admins: admins.filter((a, i) => admins.findIndex((x) => x.email === a.email) === i) };
      })
      .sort((a, b) => a.name.localeCompare(b.name, "vi"));
  }, [orgs, company, block, adminsOf]);

  const shownUnits = useMemo(() => {
    const q = fold(unitQuery.trim());
    return q ? units.filter((u) => fold(u.name).includes(q)) : units;
  }, [units, unitQuery]);
  const unit = units.find((u) => u.key === unitKey) ?? null;

  const peopleUrl = !unitKey
    ? null
    : block === "OFFICE"
      ? `/api/uniform-permissions/org-people?org=${encodeURIComponent(unitKey)}`
      : `/api/uniform-permissions/project-people?project=${encodeURIComponent(unitKey)}`;
  const { data, isLoading } = useSWR<{ data: UnitPerson[] }>(peopleUrl, fetcher);
  const people = useMemo(() => {
    const q = fold(personQuery.trim());
    const all = data?.data ?? [];
    return q ? all.filter((p) => fold(`${p.name} ${p.email} ${p.title ?? ""} ${p.code ?? ""}`).includes(q)) : all;
  }, [data, personQuery]);

  const childCount = unit && block === "OFFICE" ? orgs.filter((o) => o.name.startsWith(`${unit.name}|`)).length : 0;
  const scopeText = !unit
    ? ""
    : block === "OFFICE"
      ? `${unit.name}${childCount ? ` và ${childCount} tổ con` : ""}`
      : nodeScopeLabel(orgs, unit.key);

  async function save() {
    if (!picked || !unit) return;
    const ok = await confirmTicket({
      title: `Gán ${picked.name} làm ${block === "OFFICE" ? "admin phòng ban" : "thư ký công trường"}?`,
      body: (
        <>
          Vai trò <strong>Thư ký</strong> · phạm vi <strong>{scopeText}</strong>.
          {unit.admins.length > 0 && <> Đơn vị này đang có: {unit.admins.map((a) => a.name).join(", ")} — vẫn giữ, thêm người này.</>}
        </>
      ),
      confirmLabel: "Gán",
    });
    if (!ok) return;
    setSaving(true);
    try {
      if (block === "OFFICE") {
        await uniformMutate("/api/uniform-permissions/assign-dept-secretary", { email: picked.email, orgId: unit.key }, "POST", ok);
      } else {
        await uniformMutate("/api/uniform-permissions/assign-secretary", { email: picked.email, scopeType: "PROJECT", scopeValue: unit.key }, "POST", ok);
      }
      toast(`Đã gán ${picked.name} — Thư ký · ${scopeText}`, "success");
      await onSaved();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Không gán được", "error");
    } finally {
      setSaving(false);
    }
  }

  const inputCls = "w-full rounded-lg border border-border bg-app py-2 pl-8 pr-2 text-sm text-main placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-turquoise/40";
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Khối">
        {([
          ["OFFICE", "Khối văn phòng", "Admin phòng ban", Building2],
          ["SITE", "Công trường", "Thư ký dự án", HardHat],
        ] as const).map(([key, label, sub, Icon]) => (
          <button
            key={key}
            type="button"
            role="radio"
            aria-checked={block === key}
            onClick={() => setBlock(key)}
            className={cn(
              "flex items-center gap-2.5 rounded-xl border p-3 text-left transition-colors",
              block === key ? "border-turquoise bg-turquoise/10" : "border-border bg-surface hover:bg-app/60",
            )}
          >
            <Icon size={18} className={block === key ? "text-teal-600 dark:text-turquoise" : "text-muted"} />
            <span>
              <span className="block text-sm font-semibold text-main">{label}</span>
              <span className="block text-xs text-muted">{sub}</span>
            </span>
          </button>
        ))}
      </div>

      {/* Bước chọn đơn vị */}
      {!unit ? (
        <div className="space-y-2">
          <div className="relative">
            <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted" />
            <input
              autoFocus
              value={unitQuery}
              onChange={(e) => setUnitQuery(e.target.value)}
              placeholder={block === "OFFICE" ? "Lọc phòng ban, vd data, hse, tài chính…" : "Lọc dự án, vd champarama…"}
              className={inputCls}
            />
          </div>
          <div className="max-h-64 overflow-y-auto rounded-lg border border-border">
            {loadingOrgs ? (
              <div className="flex justify-center py-6"><Spinner /></div>
            ) : shownUnits.length === 0 ? (
              <p className="px-4 py-6 text-center text-sm text-muted">Không có {block === "OFFICE" ? "phòng ban" : "dự án"} khớp.</p>
            ) : (
              <ul className="divide-y divide-border/60">
                {shownUnits.map((u) => (
                  <li key={u.key}>
                    <button type="button" onClick={() => setUnitKey(u.key)} className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-app">
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium text-main">{u.name}</span>
                        <span className="block truncate text-xs text-muted">
                          {u.employees} người · {u.admins.length ? `${block === "OFFICE" ? "Admin" : "Thư ký"}: ${u.admins.map((a) => a.name).join(", ")}` : `chưa có ${block === "OFFICE" ? "admin" : "thư ký"}`}
                        </span>
                      </span>
                      {!u.admins.length && <span className="shrink-0 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-700 ring-1 ring-inset ring-amber-200">Trống</span>}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2 rounded-xl border border-border bg-app/50 px-3 py-2">
            <span className="min-w-0">
              <span className="block truncate text-sm font-semibold text-main">{unit.name}</span>
              <span className="block text-xs text-muted">
                {unit.employees} người{childCount ? ` · gồm ${childCount} tổ con` : ""}
                {/* Người không có email (không đăng nhập được) và thực tập sinh không chọn được. */}
                {data && data.data.length < unit.employees ? ` · ${data.data.length} người chọn được (có email, không tính thực tập sinh)` : ""}
              </span>
            </span>
            <button type="button" onClick={() => setUnitKey(null)} className="shrink-0 rounded px-2 py-1 text-xs font-medium text-muted hover:bg-muted/10 hover:text-main">
              Đổi {block === "OFFICE" ? "phòng ban" : "dự án"}
            </button>
          </div>
          {unit.admins.length > 0 && (
            <p className="flex items-start gap-1.5 text-xs text-amber-700">
              <AlertTriangle size={13} className="mt-px shrink-0" />
              Đang có {block === "OFFICE" ? "admin" : "thư ký"}: {unit.admins.map((a) => a.name).join(", ")}. Chọn thêm người là có hai người cùng phụ trách.
            </p>
          )}
          <div className="relative">
            <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted" />
            <input value={personQuery} onChange={(e) => setPersonQuery(e.target.value)} placeholder="Lọc theo tên, chức danh, email…" className={inputCls} />
          </div>
          <div className="max-h-72 overflow-y-auto rounded-lg border border-border">
            {isLoading && !data ? (
              <div className="flex justify-center py-6"><Spinner /></div>
            ) : people.length === 0 ? (
              <p className="px-4 py-6 text-center text-sm text-muted">Không có ai đang làm có email trong {block === "OFFICE" ? "phòng" : "dự án"} này.</p>
            ) : (
              <ul className="divide-y divide-border/60">
                {people.map((p) => {
                  const blocked = !!p.currentRole && p.currentRole !== "SECRETARY" && p.currentRole !== "RECRUITER";
                  const already = unit.admins.some((a) => a.email === p.email);
                  return (
                    <li key={p.email}>
                      <label className={cn("flex cursor-pointer items-start gap-3 px-3 py-2 hover:bg-app", (blocked || already) && "cursor-not-allowed opacity-50", picked?.email === p.email && "bg-turquoise/5")}>
                        <input type="radio" name="unit-person" className="mt-1" disabled={blocked || already} checked={picked?.email === p.email} onChange={() => setPicked(p)} />
                        <span className="min-w-0 flex-1">
                          <span className="block text-sm font-medium text-main">
                            {p.name}
                            {already ? (
                              <span className="ml-2 text-[11px] font-normal text-muted">đang phụ trách đơn vị này</span>
                            ) : p.currentRole === "SECRETARY" ? (
                              <span className="ml-2 text-[11px] font-normal text-muted">đang là thư ký nơi khác — thêm đơn vị này</span>
                            ) : p.currentRole === "RECRUITER" ? (
                              <span className="ml-2 text-[11px] font-normal text-muted">đang là Tuyển dụng — kiêm thư ký</span>
                            ) : blocked ? (
                              <span className="ml-2 text-[11px] font-normal text-amber-700">đang là {p.currentRole}</span>
                            ) : null}
                          </span>
                          <span className="block truncate text-xs text-muted">{[p.title, p.email, block === "OFFICE" && p.orgName !== unit.name ? p.orgName : null].filter(Boolean).join(" · ")}</span>
                        </span>
                      </label>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      )}

      {picked && unit && (
        <p className="rounded-lg bg-turquoise/10 px-3 py-2 text-sm text-main">
          Gán <strong>{picked.name}</strong> → <strong>Thư ký</strong>{block === "OFFICE" ? " (admin phòng ban)" : ""} · phạm vi <strong>{scopeText}</strong>
        </p>
      )}

      {/* Điện thoại (Thy 05/11/2026): hai nút chia đôi cả hàng. */}
      <div className="flex items-center justify-end gap-2 border-t border-border pt-3 max-md:[&>*]:flex-1 max-md:[&>*]:justify-center">
        <Button type="button" variant="ghost" size="sm" onClick={onCancel} disabled={saving}>Huỷ</Button>
        <Button type="button" size="sm" loading={saving} disabled={!picked || !unit} onClick={save}>Lưu phân quyền</Button>
      </div>
    </div>
  );
}
