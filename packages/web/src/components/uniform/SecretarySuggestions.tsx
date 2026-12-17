"use client";
/**
 * ĐỀ XUẤT THƯ KÝ — trang Phân quyền (Thy 03/10/2026).
 *
 * HC không biết ai là thư ký để "Thêm người dùng". Hệ thống đề xuất từ hai nguồn:
 * chức danh "Project Administrator" trên Workday và người đứng tên thư ký trong file
 * Excel HC — phạm vi đề xuất là cả dự án của người đó. HC tick rồi bấm Duyệt.
 * Kèm: dự án chưa có thư ký (để HC gán tay người kiêm nhiệm) và thư ký đã nghỉ.
 */
import { useUniformCompany } from "@/hooks/useUniformCompany";
import { Fragment, useEffect, useMemo, useState } from "react";
import { ChevronDown, Search, Sparkles, UserX, X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { confirmTicket } from "@/components/ui/confirm";
import { Spinner } from "@/components/ui/Spinner";
import { useToast } from "@/components/ui/Toast";
import {
  nodeScopeLabel,
  uniformMutate,
  useSecretarySuggestions,
  type SecretarySuggestion,
  type SecretarySuggestionReport,
  type UniformOrgOption,
} from "@/hooks/useUniform";
import { fetcher } from "@/lib/fetcher";
import useSWR from "swr";
import { cn, formatDate } from "@/lib/utils";

type Tab = "suggest" | "uncovered" | "departed";
type SecretarySuggestionReportProject = SecretarySuggestionReport["uncoveredProjects"][number];
type Office = NonNullable<SecretarySuggestionReport["uncoveredOffices"]>[number];

function fold(text: string): string {
  return text.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/gi, "d").toLowerCase();
}

export function SecretarySuggestions({
  orgMap,
  orgs,
  onChanged,
}: {
  orgMap: Map<string, UniformOrgOption>;
  orgs: UniformOrgOption[];
  onChanged: () => Promise<unknown>;
}) {
  const { toast } = useToast();
  const { report: fullReport, isLoading, mutate } = useSecretarySuggestions();
  // Bộ lọc công ty (CTD | UNC) ở đầu trang Phân quyền — 13/10/2026. Dự án / đơn vị có tiền tố
  // "CTD|" / "UNC|" ⇒ lọc ngay trên báo cáo đã tải (khung này không phân trang).
  const { company } = useUniformCompany();
  const report = useMemo(() => {
    if (!fullReport || !company) return fullReport;
    const of = (name: string | null | undefined) => (name ?? "").split("|")[0].trim().toUpperCase();
    return {
      ...fullReport,
      suggestions: fullReport.suggestions.filter((s) => of(s.scopeType === "PROJECT" ? s.scopeValue : s.orgName) === company),
      uncoveredProjects: fullReport.uncoveredProjects.filter((p) => of(p.key) === company),
      uncoveredOffices: (fullReport.uncoveredOffices ?? []).filter((o) => (o.company ?? "").toUpperCase() === company),
    };
  }, [fullReport, company]);
  const [open, setOpen] = useState(true);
  const [tab, setTab] = useState<Tab>("suggest");
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  // Dự án đang gán tay thư ký — mở hộp chọn người (kèm các đơn vị còn trống để chọn phạm vi).
  const [assignFor, setAssignFor] = useState<{ project: SecretarySuggestionReportProject; unitId?: string } | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  // Tab "Đơn vị chưa có thư ký" (Thy 23/11/2026): công trường (gom theo dự án) | văn phòng (gom theo phòng gốc).
  const [uncKind, setUncKind] = useState<"SITE" | "OFFICE">("SITE");
  const [officeFor, setOfficeFor] = useState<{ office: Office; unitId?: string } | null>(null);
  const [autoBusy, setAutoBusy] = useState(false);
  // Thy 08/10/2026: công trường đã có thư ký thì đề xuất thêm người là nhiễu ⇒ ẩn mặc định.
  const [hideCovered, setHideCovered] = useState(true);
  // "Xem đề xuất" của một dự án ở tab Đơn vị chưa có thư ký ⇒ lọc theo dự án bằng nhãn riêng,
  // KHÔNG ghi vào ô tìm (ô tìm dùng chung 3 tab nên trước đây chữ dự án dính sang tab khác — 08/10/2026).
  const [focusProject, setFocusProject] = useState<string | null>(null);

  const suggestions = useMemo(() => report?.suggestions ?? [], [report?.suggestions]);
  const visible = useMemo(() => {
    const q = fold(query.trim());
    const f = focusProject ? fold(focusProject) : null;
    return suggestions.filter(
      (s) =>
        (!hideCovered || s.coveredBy.length === 0)
        && (!f || fold(s.scopeValue ?? "") === f || fold(s.scopeValue ?? "").startsWith(`${f}|`))
        && (!q || fold(`${s.name} ${s.email} ${s.orgName ?? ""} ${s.scopeValue ?? ""}`).includes(q)),
    );
  }, [suggestions, query, hideCovered, focusProject]);
  const coveredCount = suggestions.filter((s) => s.coveredBy.length > 0).length;
  // Tab "Đơn vị chưa có thư ký": khớp tên dự án ⇒ cả dự án; khớp tên đơn vị ⇒ chỉ đơn vị đó (tự mở).
  const qFold = fold(query.trim());
  const uncovered = useMemo(() => {
    const all = report?.uncoveredProjects ?? [];
    if (!qFold) return all;
    return all
      .map((p) => {
        if (fold(p.key).includes(qFold)) return p;
        const units = p.uncoveredUnits.filter((u) => fold(u.name).includes(qFold));
        return { ...p, uncoveredUnits: units, employees: units.reduce((n, u) => n + u.employees, 0) };
      })
      .filter((p) => p.uncoveredUnits.length > 0);
  }, [report, qFold]);
  const uncoveredOff = useMemo(() => {
    const all = report?.uncoveredOffices ?? [];
    if (!qFold) return all;
    return all
      .map((o) => {
        if (fold(o.name).includes(qFold)) return o;
        const units = o.uncoveredUnits.filter((u) => fold(u.name).includes(qFold));
        return { ...o, uncoveredUnits: units, employees: units.reduce((n, u) => n + u.employees, 0) };
      })
      .filter((o) => o.uncoveredUnits.length > 0);
  }, [report, qFold]);
  const departed = (report?.departed ?? []).filter((d) => !qFold || fold(`${d.name} ${d.email}`).includes(qFold));
  const approvable = (s: SecretarySuggestion) => !s.blocked && !s.otherRole && !!s.scopeValue;
  const visibleApprovable = visible.filter(approvable);
  const allPicked = visibleApprovable.length > 0 && visibleApprovable.every((s) => picked.has(s.email));

  const scopeText = (s: SecretarySuggestion) => {
    if (!s.scopeValue) return "—";
    if (s.scopeType === "PROJECT") return nodeScopeLabel(orgs, s.scopeValue);
    const org = orgMap.get(s.scopeValue);
    return `Đơn vị ${org?.name ?? s.orgName ?? s.scopeValue}`;
  };

  async function approve() {
    const chosen = suggestions.filter((x) => picked.has(x.email));
    const ok = await confirmTicket({
      title: `Gán ${chosen.length} người làm thư ký?`,
      body: (
        <ul className="max-h-60 list-disc space-y-0.5 overflow-y-auto pl-5 text-xs">
          {chosen.map((x) => <li key={x.email}><strong>{x.name}</strong> — {scopeText(x)}</li>)}
        </ul>
      ),
      confirmLabel: "Gán thư ký",
    });
    if (!ok) return;
    setBusy(true);
    try {
      const r = await uniformMutate<{ approved: string[]; skipped: { email: string; reason: string }[] }>(
        "/api/uniform-permissions/secretary-suggestions/approve",
        { emails: [...picked] },
        "POST",
        ok,
      );
      const { approved, skipped } = r;
      toast(
        `Đã gán ${approved.length} thư ký` + (skipped.length ? ` · bỏ qua ${skipped.length}: ${skipped.map((x) => `${x.email} (${x.reason})`).join("; ")}` : ""),
        skipped.length ? "info" : "success",
      );
      setPicked(new Set());
      await Promise.all([mutate(), onChanged()]);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Không duyệt được", "error");
    } finally {
      setBusy(false);
    }
  }

  async function autoAssign() {
    const ok = await confirmTicket({
      title: "Gán tự động thư ký ngay?",
      body: "Mọi Project Administrator đang làm trên Workday được gán thư ký cho cụm / dự án của họ; người chuyển cụm được đổi phạm vi, người đã nghỉ bị gỡ phần tự gán. Quyền P.HC gán tay giữ nguyên.",
      confirmLabel: "Gán tự động",
    });
    if (!ok) return;
    setAutoBusy(true);
    try {
      const r = await uniformMutate<{ added: number; moved: number; removed: number; skipped: { email: string; reason: string }[] }>(
        "/api/uniform-permissions/secretary-suggestions/auto-assign",
        {},
        "POST",
        ok,
      );
      const d = r;
      toast(
        `Tự gán: thêm ${d.added} · đổi cụm ${d.moved} · gỡ ${d.removed}` + (d.skipped.length ? ` · bỏ qua ${d.skipped.length}` : ""),
        "success",
      );
      await Promise.all([mutate(), onChanged()]);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Không tự gán được", "error");
    } finally {
      setAutoBusy(false);
    }
  }

  // Gán một chạm theo gợi ý file HC: đúng ĐƠN VỊ đó (thư ký đang lo cụm bên cạnh thì thêm đơn vị).
  const [quickBusy, setQuickBusy] = useState<string | null>(null);
  async function quickAssign(unitId: string, unitName: string, sec: { email: string; name: string | null }) {
    const ok = await confirmTicket({
      title: `Gán ${sec.name ?? sec.email} làm thư ký?`,
      body: <>Phạm vi: đơn vị <strong>{unitName}</strong> (thêm vào phạm vi hiện có của người này).</>,
      confirmLabel: "Gán",
    });
    if (!ok) return;
    setQuickBusy(unitId);
    try {
      await uniformMutate("/api/uniform-permissions/assign-secretary", { email: sec.email, scopeType: "ORG", scopeValue: unitId }, "POST", ok);
      toast(`Đã gán ${sec.name ?? sec.email} cho ${unitName}`, "success");
      await Promise.all([mutate(), onChanged()]);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Không gán được", "error");
    } finally {
      setQuickBusy(null);
    }
  }

  // Gán hàng loạt mọi đơn vị còn trống có gợi ý từ file HC (người đó còn làm).
  const excelItems = [...(report?.uncoveredProjects ?? []), ...(report?.uncoveredOffices ?? [])].flatMap((p) =>
    p.uncoveredUnits.filter((u) => u.excelSecretary?.active).map((u) => ({ unitId: u.id, unitName: u.name, email: u.excelSecretary!.email, name: u.excelSecretary!.name ?? u.excelSecretary!.email })),
  );
  const [excelBusy, setExcelBusy] = useState(false);
  async function assignAllExcel() {
    const people = new Set(excelItems.map((x) => x.email)).size;
    const ok = await confirmTicket({
      title: `Gán thư ký theo file P.HC cho ${excelItems.length} đơn vị?`,
      body: (
        <>
          <p className="mb-2 text-xs">{people} người · mỗi đơn vị gán người đã đăng ký đồng phục cho nhiều nhân viên của đơn vị đó nhất trong file Excel HC. Phạm vi hiện có của họ giữ nguyên.</p>
          <ul className="max-h-60 list-disc space-y-0.5 overflow-y-auto pl-5 text-xs">
            {excelItems.map((x) => <li key={x.unitId}><strong>{x.name}</strong> — {x.unitName}</li>)}
          </ul>
        </>
      ),
      confirmLabel: "Gán tất cả",
    });
    if (!ok) return;
    setExcelBusy(true);
    try {
      const r = await uniformMutate<{ assigned: number; skipped: { email: string; reason: string }[] }>(
        "/api/uniform-permissions/secretary-suggestions/assign-excel",
        { items: excelItems.map((x) => ({ email: x.email, unitId: x.unitId })) },
        "POST",
        ok,
      );
      const { assigned, skipped } = r;
      toast(
        `Đã gán ${assigned} đơn vị` + (skipped.length ? ` · bỏ qua ${skipped.length}: ${skipped.map((x) => `${x.email} (${x.reason})`).join("; ")}` : ""),
        skipped.length ? "info" : "success",
      );
      await Promise.all([mutate(), onChanged()]);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Không gán được", "error");
    } finally {
      setExcelBusy(false);
    }
  }

  async function removeDeparted(userId: string, name: string) {
    const ok = await confirmTicket({
      title: `Gỡ quyền thư ký của ${name}?`,
      body: "Người này đã nghỉ trên Workday. Gỡ xong, người này không còn xem / tạo yêu cầu đồng phục.",
      confirmLabel: "Gỡ quyền",
      tone: "danger",
    });
    if (!ok) return;
    try {
      await uniformMutate("/api/uniform-permissions/roles", { userId, role: null }, "POST", ok);
      toast(`Đã gỡ quyền của ${name}`, "success");
      await Promise.all([mutate(), onChanged()]);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Không gỡ được", "error");
    }
  }

  // short: nhãn trên điện thoại (Thy 05/11/2026) — 3 ô một hàng, mỗi ô một dòng.
  const tabs: { key: Tab; label: string; short: string; n: number; warn?: boolean }[] = [
    { key: "suggest", label: "Từng làm thư ký (file P.HC)", short: "File P.HC", n: suggestions.filter((s) => approvable(s) && s.coveredBy.length === 0).length },
    { key: "uncovered", label: "Đơn vị chưa có thư ký", short: "Đơn vị trống", n: [...(report?.uncoveredProjects ?? []), ...(report?.uncoveredOffices ?? [])].reduce((n, p) => n + p.uncoveredUnits.length, 0), warn: true },
    { key: "departed", label: "Thư ký đã nghỉ", short: "Đã nghỉ", n: report?.departed.length ?? 0, warn: true },
  ];

  const selectAll = (
    <input
      type="checkbox"
      checked={allPicked}
      onChange={(e) =>
        setPicked((prev) => {
          const next = new Set(prev);
          for (const s of visibleApprovable) e.target.checked ? next.add(s.email) : next.delete(s.email);
          return next;
        })
      }
      aria-label="Chọn tất cả người đang hiện"
    />
  );

  // Mỗi người đề xuất tính một lần ⇒ hàng bảng (máy tính) + thẻ (điện thoại, Thy 05/11/2026).
  const suggestRows = visible.map((s) => {
    const ok = approvable(s);
    const rowCls = cn((!ok || s.coveredBy.length > 0) && "opacity-60", picked.has(s.email) && "bg-turquoise/5");
    const checkbox = (
      <input
        type="checkbox"
        disabled={!ok}
        checked={picked.has(s.email)}
        onChange={(e) =>
          setPicked((prev) => {
            const next = new Set(prev);
            e.target.checked ? next.add(s.email) : next.delete(s.email);
            return next;
          })
        }
        aria-label={`Chọn ${s.name}`}
      />
    );
    const badges = (
      <span className="flex flex-wrap gap-1">
        {s.fromWorkday && (
          <span className="rounded-badge bg-sky-50 px-1.5 py-0.5 text-[11px] font-semibold text-sky-700 ring-1 ring-sky-200">Workday</span>
        )}
        {s.excelRequests > 0 && (
          <span className="rounded-badge bg-emerald-50 px-1.5 py-0.5 text-[11px] font-semibold text-emerald-700 ring-1 ring-emerald-200" title="Số đợt cấp đứng tên thư ký trong file Excel P.HC">
            Excel P.HC · {s.excelRequests} đợt
          </span>
        )}
        {/* Nhãn "Đã tạo giùm được" (canDraft) bỏ 17/10/2026 — HC đã bỏ quyền soạn nháp giùm từ 12/10. */}
      </span>
    );
    const scope = (
      <>
        {s.blocked ? (
          <span className="text-amber-700">{s.blocked} — gán tay nếu vẫn làm thư ký</span>
        ) : s.otherRole ? (
          <span className="text-amber-700">Đang là {s.otherRole} — không gán thêm</span>
        ) : (
          <span className="text-main">{scopeText(s)}</span>
        )}
        {s.coveredBy.length > 0 && (
          <span className="mt-0.5 block text-muted">Đã có thư ký: {s.coveredBy.join(", ")}</span>
        )}
      </>
    );
    const tr = (
      <tr key={s.email} className={cn("border-b border-border/60 last:border-0", rowCls)}>
        <td className="py-2 pl-4 pr-1 align-top">{checkbox}</td>
        <td className="px-3 py-2 align-top">
          <span className="block font-medium text-main">{s.name}</span>
          <span className="block text-xs text-muted">{s.email}</span>
        </td>
        <td className="px-3 py-2 align-top text-xs text-muted">
          <span className="block text-main">{s.title ?? "—"}</span>
          <span className="block">{s.orgName ?? "—"}</span>
        </td>
        <td className="px-3 py-2 align-top">{badges}</td>
        <td className="px-4 py-2 align-top text-xs">{scope}</td>
      </tr>
    );
    const card = (
      <li key={s.email} className={cn("px-4 py-2.5", rowCls)}>
        <label className="flex items-start gap-2.5">
          <span className="pt-0.5">{checkbox}</span>
          <span className="min-w-0 flex-1">
            <span className="flex items-start justify-between gap-2">
              <span className="min-w-0 font-medium text-main">{s.name}</span>
              <span className="shrink-0">{badges}</span>
            </span>
            <span className="block truncate text-xs text-muted">{s.email}</span>
            <span className="block text-xs text-muted">{[s.title, s.orgName].filter(Boolean).join(" · ") || "—"}</span>
            <span className="mt-1 block text-xs">→ {scope}</span>
          </span>
        </label>
      </li>
    );
    return { tr, card };
  });

  // Dự án còn đơn vị trống — hàng bảng + thẻ dùng chung số liệu.
  const uncoveredRows = uncovered.map((p) => {
    // Đang tìm theo tên ĐƠN VỊ ⇒ mở sẵn để thấy đơn vị khớp.
    const isOpen = expanded.has(p.key) || (!!qFold && !fold(p.key).includes(qFold));
    const toggle = () => setExpanded((prev) => { const n = new Set(prev); if (n.has(p.key)) n.delete(p.key); else n.add(p.key); return n; });
    const hint = p.suggested > 0 ? (
      <button type="button" className="text-turquoise-dark hover:underline" onClick={() => { setTab("suggest"); setFocusProject(p.key); }}>
        Có {p.suggested} người được đề xuất — xem
      </button>
    ) : (
      <span className="text-amber-700">Chọn người kiêm nhiệm</span>
    );
    const unitHint = (u: (typeof p.uncoveredUnits)[number]) =>
      u.excelSecretary ? (
        <span className={u.excelSecretary.active ? "text-main" : "text-muted line-through"}>
          Theo file P.HC: {u.excelSecretary.name ?? u.excelSecretary.email} ({u.excelSecretary.people} người)
          {!u.excelSecretary.active && " — đã nghỉ / không có trên Workday"}
        </span>
      ) : (
        <span className="text-muted">File P.HC không ghi thư ký</span>
      );
    const unitAction = (u: (typeof p.uncoveredUnits)[number]) =>
      u.excelSecretary?.active ? (
        <button
          type="button"
          disabled={quickBusy === u.id}
          onClick={() => quickAssign(u.id, u.name, u.excelSecretary!)}
          className="font-medium text-turquoise-dark hover:underline disabled:opacity-50"
        >
          Gán người này
        </button>
      ) : (
        // File HC không có người (hoặc người đó đã nghỉ) ⇒ HC tự chọn người cho riêng đơn vị này.
        <button
          type="button"
          onClick={() => setAssignFor({ project: p, unitId: u.id })}
          className="font-medium text-amber-700 hover:underline"
        >
          Chọn người
        </button>
      );
    const tr = (
      <Fragment key={p.key}>
        <tr className="border-b border-border/60">
          <td className="px-4 py-2">
            <button type="button" className="inline-flex items-center gap-1.5 text-left text-main hover:underline" onClick={toggle}>
              <ChevronDown size={13} className={cn("shrink-0 text-muted transition-transform", !isOpen && "-rotate-90")} />
              {p.key}
            </button>
          </td>
          <td className="px-3 py-2 text-right tabular-nums text-main">
            {p.uncoveredUnits.length}<span className="text-muted">/{p.units}</span>
          </td>
          <td className="px-3 py-2 text-right tabular-nums text-main">{p.employees}</td>
          <td className="px-3 py-2 text-xs">{hint}</td>
          <td className="px-4 py-2 text-right">
            <Button size="sm" variant="ghost" onClick={() => setAssignFor({ project: p })}>
              Gán thư ký
            </Button>
          </td>
        </tr>
        {isOpen && p.uncoveredUnits.map((u) => (
          <tr key={u.id} className="border-b border-border/40 bg-app/30 text-xs">
            <td className="py-1.5 pl-10 pr-4 text-muted">{u.name}</td>
            <td />
            <td className="px-3 py-1.5 text-right tabular-nums text-muted">{u.employees}</td>
            <td className="px-3 py-1.5" title="Người đã đăng ký đồng phục cho nhiều nhân viên của đơn vị này nhất trong file Excel P.HC">{unitHint(u)}</td>
            <td className="px-4 py-1.5 text-right">{unitAction(u)}</td>
          </tr>
        ))}
      </Fragment>
    );
    const card = (
      <li key={p.key} className="px-4 py-2.5">
        <div className="flex items-start justify-between gap-2">
          <button type="button" className="inline-flex min-w-0 items-start gap-1.5 text-left font-medium text-main" onClick={toggle}>
            <ChevronDown size={14} className={cn("mt-0.5 shrink-0 text-muted transition-transform", !isOpen && "-rotate-90")} />
            <span className="min-w-0 break-words">{p.key}</span>
          </button>
          <Button size="sm" variant="ghost" onClick={() => setAssignFor({ project: p })} className="shrink-0 whitespace-nowrap">
            Gán thư ký
          </Button>
        </div>
        <p className="ml-5 text-xs text-muted">
          Trống <b className="tabular-nums text-main">{p.uncoveredUnits.length}</b>/{p.units} đơn vị · <b className="tabular-nums text-main">{p.employees}</b> nhân viên
        </p>
        <p className="ml-5 text-xs">{hint}</p>
        {isOpen && (
          <ul className="ml-5 mt-1.5 divide-y divide-border/40 rounded-lg bg-app/50 text-xs">
            {p.uncoveredUnits.map((u) => (
              <li key={u.id} className="px-2.5 py-1.5" title="Người đã đăng ký đồng phục cho nhiều nhân viên của đơn vị này nhất trong file Excel P.HC">
                <div className="flex items-start justify-between gap-2">
                  <span className="min-w-0 text-main">{u.name}</span>
                  <span className="shrink-0 tabular-nums text-muted">{u.employees} NV</span>
                </div>
                <div className="flex items-start justify-between gap-2">
                  <span className="min-w-0">{unitHint(u)}</span>
                  <span className="shrink-0">{unitAction(u)}</span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </li>
    );
    return { tr, card };
  });

  // Phòng ban khối văn phòng còn tổ chưa có admin (Thy 23/11/2026) — cùng bố cục với dự án.
  const officeRows = uncoveredOff.map((o) => {
    const isOpen = expanded.has(o.key) || (!!qFold && !fold(o.name).includes(qFold));
    const toggle = () => setExpanded((prev) => { const n = new Set(prev); if (n.has(o.key)) n.delete(o.key); else n.add(o.key); return n; });
    const whole = o.uncoveredUnits.length === o.units;
    const hint = <span className="text-amber-700">{whole ? "Cả phòng chưa có admin" : `${o.units - o.uncoveredUnits.length} tổ đã có admin — còn tổ chưa có`}</span>;
    const unitHint = (u: Office["uncoveredUnits"][number]) =>
      u.excelSecretary ? (
        <span className={u.excelSecretary.active ? "text-main" : "text-muted line-through"}>
          Theo file P.HC: {u.excelSecretary.name ?? u.excelSecretary.email} ({u.excelSecretary.people} người)
          {!u.excelSecretary.active && " — đã nghỉ / không có trên Workday"}
        </span>
      ) : <span className="text-muted">File P.HC không ghi thư ký</span>;
    const unitAction = (u: Office["uncoveredUnits"][number]) =>
      u.excelSecretary?.active ? (
        <button type="button" disabled={quickBusy === u.id} onClick={() => quickAssign(u.id, u.name, u.excelSecretary!)} className="font-medium text-turquoise-dark hover:underline disabled:opacity-50">Gán người này</button>
      ) : (
        <button type="button" onClick={() => setOfficeFor({ office: o, unitId: u.id })} className="font-medium text-amber-700 hover:underline">Chọn người</button>
      );
    const tr = (
      <Fragment key={o.key}>
        <tr className="border-b border-border/60">
          <td className="px-4 py-2">
            <button type="button" className="inline-flex items-center gap-1.5 text-left text-main hover:underline" onClick={toggle}>
              <ChevronDown size={13} className={cn("shrink-0 text-muted transition-transform", !isOpen && "-rotate-90")} />
              {o.name}
            </button>
          </td>
          <td className="px-3 py-2 text-right tabular-nums text-main">{o.uncoveredUnits.length}<span className="text-muted">/{o.units}</span></td>
          <td className="px-3 py-2 text-right tabular-nums text-main">{o.employees}</td>
          <td className="px-3 py-2 text-xs">{hint}</td>
          <td className="px-4 py-2 text-right"><Button size="sm" variant="ghost" onClick={() => setOfficeFor({ office: o })}>Gán admin</Button></td>
        </tr>
        {isOpen && o.uncoveredUnits.map((u) => (
          <tr key={u.id} className="border-b border-border/40 bg-app/30 text-xs">
            <td className="py-1.5 pl-10 pr-4 text-muted">{u.name}</td>
            <td />
            <td className="px-3 py-1.5 text-right tabular-nums text-muted">{u.employees}</td>
            <td className="px-3 py-1.5">{unitHint(u)}</td>
            <td className="px-4 py-1.5 text-right">{unitAction(u)}</td>
          </tr>
        ))}
      </Fragment>
    );
    const card = (
      <li key={o.key} className="px-4 py-2.5">
        <div className="flex items-start justify-between gap-2">
          <button type="button" className="inline-flex min-w-0 items-start gap-1.5 text-left font-medium text-main" onClick={toggle}>
            <ChevronDown size={14} className={cn("mt-0.5 shrink-0 text-muted transition-transform", !isOpen && "-rotate-90")} />
            <span className="min-w-0 break-words">{o.name}</span>
          </button>
          <Button size="sm" variant="ghost" onClick={() => setOfficeFor({ office: o })} className="shrink-0 whitespace-nowrap">Gán admin</Button>
        </div>
        <p className="ml-5 text-xs text-muted">Trống <b className="tabular-nums text-main">{o.uncoveredUnits.length}</b>/{o.units} tổ · <b className="tabular-nums text-main">{o.employees}</b> nhân viên</p>
        <p className="ml-5 text-xs">{hint}</p>
        {isOpen && (
          <ul className="ml-5 mt-1.5 divide-y divide-border/40 rounded-lg bg-app/50 text-xs">
            {o.uncoveredUnits.map((u) => (
              <li key={u.id} className="px-2.5 py-1.5">
                <div className="flex items-start justify-between gap-2"><span className="min-w-0 text-main">{u.name}</span><span className="shrink-0 tabular-nums text-muted">{u.employees} NV</span></div>
                <div className="flex items-start justify-between gap-2"><span className="min-w-0">{unitHint(u)}</span><span className="shrink-0">{unitAction(u)}</span></div>
              </li>
            ))}
          </ul>
        )}
      </li>
    );
    return { tr, card };
  });
  const isOffice = uncKind === "OFFICE";
  const uncList = isOffice ? officeRows : uncoveredRows;
  const uncEmpty = (isOffice ? uncoveredOff.length : uncovered.length) === 0;
  const uncEmptyText = qFold ? "Không có đơn vị nào khớp." : isOffice ? "Phòng ban nào cũng đã có admin." : "Đơn vị nào cũng đã có thư ký.";

  return (
    <section className="overflow-hidden rounded-xl border border-border bg-surface">
      <header className="flex flex-wrap items-center gap-3 px-4 py-3">
        {/* Điện thoại: biểu tượng + tiêu đề + nút thu gọn một hàng, nút Gán tự động cả hàng bên dưới. */}
        <Sparkles size={16} className="shrink-0 text-turquoise-dark max-md:self-start max-md:mt-0.5" />
        <div className="min-w-0 max-md:flex-1">
          <h2 className="text-sm font-semibold text-main">Thư ký theo Workday</h2>
          <p className="text-xs text-muted">
            Project Administrator tự thành thư ký dự án mình lúc 05:00 hằng ngày. Người trong file Excel P.HC chờ P.HC duyệt.
          </p>
        </div>
        <Button
          size="sm"
          variant="ghost"
          className="ml-auto max-md:order-last max-md:ml-0 max-md:w-full max-md:justify-center"
          loading={autoBusy}
          onClick={autoAssign}
          title="Chạy ngay việc tự gán của 05:00 — dùng khi vừa có Project Administrator mới, không muốn chờ sáng mai"
        >
          Gán tự động ngay
        </Button>
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="rounded-lg p-1.5 text-muted hover:bg-app max-md:self-start"
          aria-label={open ? "Thu gọn" : "Mở"}
        >
          <ChevronDown size={16} className={cn("transition-transform", !open && "-rotate-90")} />
        </button>
      </header>

      {open && (
        <div className="border-t border-border">
          {/* Điện thoại (Thy 05/11/2026): 3 tab chia đều một hàng; ô tìm + nút Duyệt chung một hàng; bảng thành thẻ. */}
          <div className="flex flex-wrap items-center gap-2 px-4 py-2.5">
            <div className="flex rounded-lg border border-border bg-app p-0.5 text-xs max-md:grid max-md:w-full max-md:grid-cols-3" role="tablist">
              {tabs.map((t) => (
                <button
                  key={t.key}
                  type="button"
                  role="tab"
                  aria-selected={tab === t.key}
                  onClick={() => { setTab(t.key); setFocusProject(null); }}
                  className={cn(
                    "whitespace-nowrap rounded-md px-2.5 py-1 font-medium transition-colors max-md:px-1 max-md:py-1.5",
                    tab === t.key ? "bg-surface text-main shadow-sm" : "text-muted hover:text-main",
                  )}
                >
                  <span className="md:hidden">{t.short}</span>
                  <span className="max-md:hidden">{t.label}</span>{" "}
                  <span className={cn("tabular-nums", t.warn && t.n > 0 ? "text-amber-700" : "opacity-70")}>{t.n}</span>
                </button>
              ))}
            </div>
            {tab === "suggest" && focusProject && (
              <span className="inline-flex items-center gap-1 rounded-badge bg-turquoise/10 px-2 py-0.5 text-xs font-medium text-main ring-1 ring-turquoise/40">
                Dự án {focusProject}
                <button type="button" aria-label="Bỏ lọc dự án" onClick={() => setFocusProject(null)} className="text-muted hover:text-main">
                  <X size={12} />
                </button>
              </span>
            )}
            {tab === "suggest" && coveredCount > 0 && (
              <label className="flex items-center gap-1.5 text-xs text-muted max-md:basis-full">
                <input type="checkbox" checked={hideCovered} onChange={(e) => setHideCovered(e.target.checked)} />
                Ẩn công trường đã có thư ký ({coveredCount})
              </label>
            )}
            {/* Ô tìm dùng chung cả 3 tab (05/10/2026) — không dấu. */}
            <div className="relative ml-auto max-md:ml-0 max-md:min-w-0 max-md:flex-1">
              <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={tab === "uncovered" ? "Tìm dự án, đơn vị…" : "Tìm tên, email, dự án…"}
                aria-label="Tìm trong tab đang mở"
                className="w-56 rounded-lg border border-border bg-app py-1.5 pl-8 pr-2 text-sm text-main placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-turquoise/40 max-md:h-[34px] max-md:w-full"
              />
            </div>
            {tab === "suggest" && (
              <Button size="sm" disabled={picked.size === 0} loading={busy} onClick={approve} className="max-md:h-[34px] max-md:shrink-0 max-md:whitespace-nowrap">
                Duyệt {picked.size > 0 ? `${picked.size} người` : ""}
              </Button>
            )}
          </div>

          {isLoading && !report ? (
            <div className="flex justify-center py-8"><Spinner /></div>
          ) : (
            <div className="max-h-96 overflow-y-auto border-t border-border">
              {tab === "suggest" && (
                <>
                <ul className="divide-y divide-border/60 md:hidden">
                  {visible.length === 0 ? (
                    <li className="px-4 py-6 text-center text-sm text-muted">Không còn ai để đề xuất{hideCovered && coveredCount > 0 ? " cho công trường chưa có thư ký" : ""}.</li>
                  ) : (
                    <li className="px-4 py-2">
                      <label className="flex items-center gap-2 text-xs text-muted">{selectAll} Chọn tất cả người đang hiện</label>
                    </li>
                  )}
                  {suggestRows.map((r) => r.card)}
                </ul>
                <table className="w-full text-sm max-md:hidden">
                  <thead className="sticky top-0 z-10 bg-app text-xs text-muted">
                    <tr>
                      <th className="w-10 py-2 pl-4 pr-1">
                        {selectAll}
                      </th>
                      <th className="px-3 py-2 text-left font-medium">Người</th>
                      <th className="px-3 py-2 text-left font-medium">Chức danh · đơn vị</th>
                      <th className="px-3 py-2 text-left font-medium">Nguồn</th>
                      <th className="px-4 py-2 text-left font-medium">Phạm vi sẽ gán</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visible.length === 0 && (
                      <tr><td colSpan={5} className="px-4 py-6 text-center text-sm text-muted">Không còn ai để đề xuất{hideCovered && coveredCount > 0 ? " cho công trường chưa có thư ký" : ""}.</td></tr>
                    )}
                    {suggestRows.map((r) => r.tr)}
                  </tbody>
                </table>
                </>
              )}

              {tab === "suggest" && report && report.notSuggested.quit + report.notSuggested.notOnWorkday > 0 && (
                <p className="border-t border-border px-4 py-2 text-xs text-muted">
                  Không đề xuất {report.notSuggested.quit + report.notSuggested.notOnWorkday} người đứng tên thư ký trong file Excel HC:{" "}
                  {report.notSuggested.quit} đã nghỉ trên Workday, {report.notSuggested.notOnWorkday} không có trên Workday. Nếu họ vẫn làm
                  thư ký thì gán tay ở tab “Đơn vị chưa có thư ký”.
                </p>
              )}

              {tab === "uncovered" && excelItems.length > 0 && (
                <div className="flex items-center justify-between gap-3 border-b border-border bg-turquoise/5 px-4 py-2 text-xs max-md:flex-wrap max-md:gap-2 max-md:[&>button]:w-full max-md:[&>button]:justify-center">
                  <span className="text-main">
                    {excelItems.length} đơn vị có người từng làm thư ký trong file HC (còn làm trên Workday).
                  </span>
                  <Button size="sm" loading={excelBusy} onClick={assignAllExcel}>Gán tất cả theo file P.HC</Button>
                </div>
              )}

              {tab === "uncovered" && (
                <>
                {/* Công trường | Khối văn phòng (Thy 23/11/2026) — nút tự xuống dòng trên điện thoại. */}
                <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-2 text-xs">
                  <span className="inline-flex overflow-hidden rounded-lg border border-border" role="tablist" aria-label="Khối">
                    {([["SITE", "Công trường", uncovered.reduce((n, p) => n + p.uncoveredUnits.length, 0)], ["OFFICE", "Khối văn phòng", uncoveredOff.reduce((n, o) => n + o.uncoveredUnits.length, 0)]] as const).map(([k, t, n]) => (
                      <button key={k} type="button" role="tab" aria-selected={uncKind === k} onClick={() => setUncKind(k)}
                        className={cn("px-3 py-1.5", uncKind === k ? "bg-navy font-semibold text-white dark:bg-turquoise dark:text-navy" : "text-muted hover:bg-app")}>{t} ({n})</button>
                    ))}
                  </span>
                  <span className="text-muted">{isOffice ? "Gom theo phòng gốc trên Workday; đếm từng tổ (đơn vị) chưa có admin phụ trách." : "Gom theo dự án; đếm từng đơn vị chưa có thư ký phụ trách."}</span>
                </div>
                <ul className="divide-y divide-border/60 md:hidden">
                  {uncEmpty && <li className="px-4 py-6 text-center text-sm text-muted">{uncEmptyText}</li>}
                  {uncList.map((r) => r.card)}
                </ul>
                <table className="w-full text-sm max-md:hidden">
                  <thead className="sticky top-0 z-10 bg-app text-xs text-muted">
                    <tr>
                      <th className="px-4 py-2 text-left font-medium">{isOffice ? "Phòng ban · tổ còn trống" : "Dự án · đơn vị còn trống"}</th>
                      <th className="px-3 py-2 text-right font-medium">{isOffice ? "Tổ trống" : "Đơn vị trống"}</th>
                      <th className="px-3 py-2 text-right font-medium">Nhân viên</th>
                      <th className="px-3 py-2 text-left font-medium">Gợi ý</th>
                      <th className="px-4 py-2" />
                    </tr>
                  </thead>
                  <tbody>
                    {uncEmpty && <tr><td colSpan={5} className="px-4 py-6 text-center text-sm text-muted">{uncEmptyText}</td></tr>}
                    {uncList.map((r) => r.tr)}
                  </tbody>
                </table>
                </>
              )}

              {tab === "departed" && (
                <ul className="divide-y divide-border/60">
                  {departed.length === 0 && <li className="px-4 py-6 text-center text-sm text-muted">{qFold ? "Không có ai khớp." : "Không có thư ký nào đã nghỉ."}</li>}
                  {departed.map((d) => (
                    <li key={d.userId} className="flex items-center gap-3 px-4 py-2.5">
                      <UserX size={16} className="shrink-0 text-amber-600" />
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium text-main">{d.name}</p>
                        <p className="text-xs text-muted">{d.email} · nghỉ trên Workday từ {formatDate(d.quitDate)}</p>
                      </div>
                      <Button size="sm" variant="ghost" onClick={() => removeDeparted(d.userId, d.name)}>
                        Gỡ quyền
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      )}

      {officeFor && (
        <OfficeAdminModal
          office={officeFor.office}
          initialUnitId={officeFor.unitId}
          onClose={() => setOfficeFor(null)}
          onDone={async (name, label) => {
            setOfficeFor(null);
            toast(`Đã gán ${name} làm admin — ${label}`, "success");
            await Promise.all([mutate(), onChanged()]);
          }}
        />
      )}
      {assignFor && (
        <AssignSecretaryModal
          project={assignFor.project}
          initialUnitId={assignFor.unitId}
          orgs={orgs}
          onClose={() => setAssignFor(null)}
          onDone={async (name, label) => {
            setAssignFor(null);
            toast(`Đã gán ${name} làm thư ký — ${label}`, "success");
            await Promise.all([mutate(), onChanged()]);
          }}
        />
      )}
    </section>
  );
}

interface ProjectPerson {
  email: string;
  name: string;
  code: string | null;
  title: string | null;
  orgName: string | null;
  siteOffice: boolean;
  currentRole: string | null;
}

/**
 * Gán tay thư ký cho một dự án không có Project Administrator: mặc định liệt kê nhân viên của
 * chính dự án (văn phòng công trường + chức danh hành chính / QS lên trước); gõ tìm thì tìm toàn
 * công ty — một người có thể lo nhiều công trường nhỏ. Người chưa đăng nhập EMS vẫn gán được.
 */
function AssignSecretaryModal({
  project,
  initialUnitId,
  orgs,
  onClose,
  onDone,
}: {
  project: SecretarySuggestionReportProject;
  /** Mở từ một dòng đơn vị ⇒ chọn sẵn phạm vi = đúng đơn vị đó. */
  initialUnitId?: string;
  orgs: UniformOrgOption[];
  onClose: () => void;
  onDone: (name: string, scopeLabel: string) => Promise<void>;
}) {
  const projectKey = project.key;
  const { toast } = useToast();
  // Phạm vi gán: một CỤM có đơn vị còn trống, một đơn vị, hoặc cả dự án. Mặc định: chỉ trống
  // 1 đơn vị ⇒ đơn vị đó; mọi đơn vị trống chung một cụm ⇒ cụm đó; còn lại ⇒ cả dự án.
  const nodeOf = new Map(orgs.map((o) => [o.id, o.nodeKey ?? null]));
  const clusters = new Map<string, number>();
  for (const u of project.uncoveredUnits) {
    const parts = nodeOf.get(u.id)?.split("|");
    if (parts && parts.length >= 3) {
      const c = parts.slice(0, 3).join("|");
      clusters.set(c, (clusters.get(c) ?? 0) + 1);
    }
  }
  const onlyCluster = clusters.size === 1 && [...clusters.values()][0] === project.uncoveredUnits.length ? [...clusters.keys()][0] : null;
  const [scope, setScope] = useState<string>(
    initialUnitId ? `ORG:${initialUnitId}` : project.uncoveredUnits.length === 1 ? `ORG:${project.uncoveredUnits[0].id}` : onlyCluster ? `NODE:${onlyCluster}` : `NODE:${projectKey}`,
  );
  const [scopeKind, scopeValue] = [scope.slice(0, scope.indexOf(":")), scope.slice(scope.indexOf(":") + 1)];
  const scopeText = scopeKind === "NODE"
    ? nodeScopeLabel(orgs, scopeValue)
    : `Đơn vị ${project.uncoveredUnits.find((u) => u.id === scopeValue)?.name ?? scopeValue}`;
  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const [picked, setPicked] = useState<ProjectPerson | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(query.trim()), 300);
    return () => clearTimeout(t);
  }, [query]);
  const q = debounced.length >= 2 ? debounced : "";
  const { data, isLoading } = useSWR<{ data: ProjectPerson[] }>(
    `/api/uniform-permissions/project-people?project=${encodeURIComponent(projectKey)}${q ? `&q=${encodeURIComponent(q)}` : ""}`,
    fetcher,
  );
  const people = data?.data ?? [];

  async function save() {
    if (!picked) return;
    const ok = await confirmTicket({
      title: `Gán ${picked.name} làm thư ký?`,
      body: <>Phạm vi: <strong>{scopeText}</strong>.</>,
      confirmLabel: "Gán",
    });
    if (!ok) return;
    setSaving(true);
    try {
      await uniformMutate(
        "/api/uniform-permissions/assign-secretary",
        scopeKind === "NODE"
          ? { email: picked.email, scopeType: "PROJECT", scopeValue }
          : { email: picked.email, scopeType: "ORG", scopeValue },
        "POST",
        ok,
      );
      await onDone(picked.name, scopeText);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Không gán được", "error");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal open onClose={onClose} title={`Gán thư ký — ${projectKey}`} maxWidthClass="w-[min(calc(100vw-2rem),44rem)]" centered>
      <div className="space-y-3">
        <label className="block text-xs font-medium text-muted">
          Phạm vi phụ trách
          <select
            value={scope}
            onChange={(e) => setScope(e.target.value)}
            className="mt-1 w-full rounded-lg border border-border bg-app px-3 py-2 text-sm text-main focus:outline-none focus:ring-2 focus:ring-turquoise/40"
          >
            {[...clusters].sort((a, b) => b[1] - a[1]).map(([c, n]) => (
              <option key={c} value={`NODE:${c}`}>{nodeScopeLabel(orgs, c)} — {n} đơn vị còn trống</option>
            ))}
            {project.uncoveredUnits.map((u) => (
              <option key={u.id} value={`ORG:${u.id}`}>Đơn vị còn trống: {u.name} · {u.employees} người</option>
            ))}
            <option value={`NODE:${projectKey}`}>{nodeScopeLabel(orgs, projectKey)}</option>
          </select>
        </label>
        <p className="text-xs text-muted">
          Danh sách là nhân viên của dự án — người ở văn phòng công trường và chức danh hành chính / QS lên trước. Gõ tên để tìm
          người ở nơi khác (vd một người lo nhiều công trường nhỏ).
        </p>
        <div className="relative">
          <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Tìm toàn công ty: tên, email, mã nhân viên…"
            className="w-full rounded-lg border border-border bg-app py-2 pl-8 pr-2 text-sm text-main placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-turquoise/40"
          />
        </div>
        <div className="max-h-80 overflow-y-auto rounded-lg border border-border">
          {isLoading && !data ? (
            <div className="flex justify-center py-6"><Spinner /></div>
          ) : people.length === 0 ? (
            <p className="px-4 py-6 text-center text-sm text-muted">
              {q ? "Không tìm thấy ai đang làm có email khớp." : "Dự án chưa có nhân viên nào có email — gõ tên để tìm người ở nơi khác."}
            </p>
          ) : (
            <ul className="divide-y divide-border/60">
              {people.map((p) => {
                // Tuyển dụng được kiêm thư ký (30/10/2026).
                const blocked = !!p.currentRole && p.currentRole !== "SECRETARY" && p.currentRole !== "RECRUITER";
                return (
                  <li key={p.email}>
                    <label className={cn("flex cursor-pointer items-start gap-3 px-3 py-2 hover:bg-app", blocked && "cursor-not-allowed opacity-50", picked?.email === p.email && "bg-turquoise/5")}>
                      <input type="radio" name="secretary" className="mt-1" disabled={blocked} checked={picked?.email === p.email} onChange={() => setPicked(p)} />
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-medium text-main">
                          {p.name}
                          {p.currentRole === "SECRETARY" && <span className="ml-2 text-[11px] font-normal text-muted">đang là thư ký nơi khác — thêm dự án này</span>}
                          {p.currentRole === "RECRUITER" && <span className="ml-2 text-[11px] font-normal text-muted">đang là Tuyển dụng — kiêm thư ký dự án này</span>}
                          {blocked && <span className="ml-2 text-[11px] font-normal text-amber-700">đang là {p.currentRole}</span>}
                        </span>
                        <span className="block text-xs text-muted">
                          {[p.code, p.email, p.title, p.orgName].filter(Boolean).join(" · ")}
                        </span>
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
        <div className="flex justify-end gap-2 pt-1">
          <Button variant="ghost" size="sm" onClick={onClose}>Huỷ</Button>
          <Button size="sm" disabled={!picked} loading={saving} onClick={save}>
            {picked ? `Gán ${picked.name}` : "Chọn một người"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

/**
 * Gán ADMIN PHÒNG BAN khối văn phòng (Thy 23/11/2026) từ tab "Đơn vị chưa có thư ký › Khối văn phòng".
 * Phạm vi: cả phòng (phòng gốc + mọi tổ con — /assign-dept-secretary) hoặc chỉ một tổ còn trống (/assign-secretary ORG).
 * Danh sách người = nhân viên của phòng (cả tổ con), chức danh hành chính lên trước; gõ tên để tìm toàn công ty.
 */
function OfficeAdminModal({ office, initialUnitId, onClose, onDone }: {
  office: Office; initialUnitId?: string; onClose: () => void; onDone: (name: string, scopeLabel: string) => Promise<void>;
}) {
  const { toast } = useToast();
  const [scope, setScope] = useState<string>(initialUnitId ? `ORG:${initialUnitId}` : "DEPT");
  const scopeText = scope === "DEPT" ? `Cả phòng ${office.name} (gồm mọi tổ con)` : `Tổ ${office.uncoveredUnits.find((u) => `ORG:${u.id}` === scope)?.name ?? ""}`;
  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const [picked, setPicked] = useState<ProjectPerson | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => { const t = setTimeout(() => setDebounced(query.trim()), 300); return () => clearTimeout(t); }, [query]);
  const q = debounced.length >= 2 ? debounced : "";
  const { data: own, isLoading } = useSWR<{ data: ProjectPerson[] }>(`/api/uniform-permissions/org-people?org=${encodeURIComponent(office.key)}`, fetcher);
  const { data: found } = useSWR<{ data: { name: string; email: string; department: string | null; isSecretary: boolean }[] }>(
    q ? `/api/uniform/employees/secretary-lookup?q=${encodeURIComponent(q)}` : null, fetcher);
  const people: ProjectPerson[] = q
    ? (found?.data ?? []).map((p) => ({ email: p.email, name: p.name, code: null, title: null, orgName: p.department, siteOffice: false, currentRole: p.isSecretary ? "SECRETARY" : null }))
    : own?.data ?? [];

  async function save() {
    if (!picked) return;
    const ok = await confirmTicket({ title: `Gán ${picked.name} làm admin phòng ban?`, body: <>Phạm vi: <strong>{scopeText}</strong>.</>, confirmLabel: "Gán" });
    if (!ok) return;
    setSaving(true);
    try {
      if (scope === "DEPT") await uniformMutate("/api/uniform-permissions/assign-dept-secretary", { email: picked.email, orgId: office.key }, "POST", ok);
      else await uniformMutate("/api/uniform-permissions/assign-secretary", { email: picked.email, scopeType: "ORG", scopeValue: scope.slice(4) }, "POST", ok);
      await onDone(picked.name, scopeText);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Không gán được", "error");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal open onClose={onClose} title={`Gán admin — ${office.name}`} maxWidthClass="w-[min(calc(100vw-2rem),44rem)]">
      <div className="space-y-3">
        <label className="block text-xs font-medium text-muted">
          Phạm vi phụ trách
          <select value={scope} onChange={(e) => setScope(e.target.value)} className="mt-1 w-full rounded-lg border border-border bg-app px-3 py-2 text-sm text-main focus:outline-none focus:ring-2 focus:ring-turquoise/40">
            <option value="DEPT">Cả phòng {office.name} — {office.units} tổ (gồm tổ đã có admin)</option>
            {office.uncoveredUnits.map((u) => <option key={u.id} value={`ORG:${u.id}`}>Tổ còn trống: {u.name} · {u.employees} người</option>)}
          </select>
        </label>
        <p className="text-xs text-muted">Danh sách là nhân viên của phòng (cả tổ con) — chức danh hành chính lên trước. Gõ tên để tìm người ở phòng khác.</p>
        <div className="relative">
          <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted" />
          <input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Tìm toàn công ty: tên, email…"
            className="w-full rounded-lg border border-border bg-app py-2 pl-8 pr-2 text-sm text-main placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-turquoise/40" />
        </div>
        <div className="max-h-80 overflow-y-auto rounded-lg border border-border">
          {isLoading && !own ? <div className="flex justify-center py-6"><Spinner /></div>
            : people.length === 0 ? <p className="px-3 py-6 text-center text-sm text-muted">Không có ai.</p>
            : <ul className="divide-y divide-border/60">{people.map((p) => (
              <li key={p.email}>
                <button type="button" onClick={() => setPicked(p)} className={cn("flex w-full items-start justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-app", picked?.email === p.email && "bg-turquoise/10")}>
                  <span className="min-w-0"><span className="block font-medium text-main">{p.name}</span><span className="block text-xs text-muted">{[p.title, p.orgName, p.email].filter(Boolean).join(" · ")}</span></span>
                  {p.currentRole && <span className="shrink-0 rounded-badge bg-slate-100 px-1.5 py-0.5 text-[11px] text-slate-600">{p.currentRole === "SECRETARY" ? "Đang là thư ký" : p.currentRole}</span>}
                </button>
              </li>
            ))}</ul>}
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2">
          {picked && <span className="mr-auto text-xs text-muted">Chọn: <b className="text-main">{picked.name}</b></span>}
          <Button variant="ghost" size="sm" onClick={onClose}>Huỷ</Button>
          <Button size="sm" onClick={save} loading={saving} disabled={!picked}>Gán admin</Button>
        </div>
      </div>
    </Modal>
  );
}
