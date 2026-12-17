"use client";
/**
 * LƯỚI ĐỊNH MỨC — mỗi hàng một nhóm nhân viên (Khối × Giới tính × Nhóm HĐ
 * [× Pháp nhân × Thâm niên]), mỗi cột một vật phẩm. Dùng cho cả xem và sửa.
 *
 * Ô vật phẩm:
 *  · Theo từng món: số = định mức cả năm · trống = không cấp món đó.
 *  · Trần tổng: số = trần riêng của món · "x" = được cấp, không giới hạn riêng · trống = không cấp.
 * `baseline` (bản đang chạy) ⇒ ô đổi số tô vàng, rê chuột xem số cũ; nhóm mới /
 * nhóm bị bỏ được chỉ ra — HC thấy đúng mình sắp đổi gì trước khi kích hoạt.
 */
import { useState } from "react";
import { Plus, X } from "lucide-react";
import type { PolicyGroupDraft, UniformItem } from "@/types/uniform";
import { cn } from "@/lib/utils";

export const POLICY_LABELS = {
  khoi: { VP: "Văn phòng", SITE: "Công trường", MAT_BAO: "Mắt Bão" } as Record<string, string>,
  gender: { NAM: "Nam", NU: "Nữ" } as Record<string, string>,
  employmentGroup: { THU_VIEC: "Thử việc", CHINH_THUC: "Chính thức" } as Record<string, string>,
  legalEntity: { "*": "Mọi pháp nhân", CTD: "CTD", UNC: "UNC" } as Record<string, string>,
  seniorityTier: { "*": "Mọi thâm niên", LT_2Y: "Dưới 2 năm", GTE_2Y: "Từ 2 năm" } as Record<string, string>,
  mode: { FIXED_PER_ITEM: "Theo từng món", TOTAL_CAP: "Trần tổng" } as Record<string, string>,
};
const ORDER = { khoi: ["VP", "SITE", "MAT_BAO"], gender: ["NAM", "NU"], employmentGroup: ["THU_VIEC", "CHINH_THUC"], tier: ["*", "LT_2Y", "GTE_2Y"] };

export const groupKey = (g: PolicyGroupDraft) => `${g.khoi}|${g.gender}|${g.employmentGroup}|${g.legalEntity}|${g.seniorityTier}`;
export function groupTitle(g: PolicyGroupDraft) {
  const extra = [g.legalEntity !== "*" ? POLICY_LABELS.legalEntity[g.legalEntity] : null, g.seniorityTier !== "*" ? POLICY_LABELS.seniorityTier[g.seniorityTier] : null].filter(Boolean);
  return { main: `${POLICY_LABELS.khoi[g.khoi]} · ${POLICY_LABELS.gender[g.gender]}`, sub: [POLICY_LABELS.employmentGroup[g.employmentGroup], ...extra].join(" · ") };
}
export function sortGroups(groups: PolicyGroupDraft[]) {
  const rank = (g: PolicyGroupDraft) =>
    ORDER.khoi.indexOf(g.khoi) * 1000 + ORDER.gender.indexOf(g.gender) * 100 + ORDER.employmentGroup.indexOf(g.employmentGroup) * 10 + ORDER.tier.indexOf(g.seniorityTier);
  return [...groups].sort((a, b) => rank(a) - rank(b) || a.legalEntity.localeCompare(b.legalEntity));
}

/** Giá trị hiển thị của một ô. */
export function cellText(g: PolicyGroupDraft, itemId: string): string {
  const l = g.lines.find((x) => x.itemId === itemId);
  if (!l) return "";
  if (g.mode === "TOTAL_CAP") return l.maxPerItem === null ? "x" : String(l.maxPerItem);
  return l.quantity > 0 ? String(l.quantity) : "";
}

/** Đếm số ô / nhóm khác bản gốc — cho hộp xác nhận kích hoạt. */
export function diffSummary(groups: PolicyGroupDraft[], baseline: PolicyGroupDraft[] | undefined, items: UniformItem[]) {
  if (!baseline) return { changedCells: 0, added: 0, removed: 0 };
  const base = new Map(baseline.map((g) => [groupKey(g), g]));
  let changedCells = 0;
  let added = 0;
  for (const g of groups) {
    const b = base.get(groupKey(g));
    if (!b) { added += 1; continue; }
    if (b.mode !== g.mode || (b.maxTotal ?? null) !== (g.maxTotal ?? null)) changedCells += 1;
    for (const it of items) if (cellText(b, it.id) !== cellText(g, it.id)) changedCells += 1;
  }
  const keys = new Set(groups.map(groupKey));
  const removed = baseline.filter((b) => !keys.has(groupKey(b))).length;
  return { changedCells, added, removed };
}

export function PolicyGrid({
  groups,
  items,
  baseline,
  editable,
  onChange,
}: {
  groups: PolicyGroupDraft[];
  items: UniformItem[];
  baseline?: PolicyGroupDraft[];
  editable: boolean;
  onChange?: (groups: PolicyGroupDraft[]) => void;
}) {
  const base = new Map((baseline ?? []).map((g) => [groupKey(g), g]));
  const sorted = sortGroups(groups);
  const keys = new Set(groups.map(groupKey));
  const removed = (baseline ?? []).filter((b) => !keys.has(groupKey(b)));

  function update(key: string, fn: (g: PolicyGroupDraft) => PolicyGroupDraft) {
    onChange?.(groups.map((g) => (groupKey(g) === key ? fn(g) : g)));
  }
  function setCell(g: PolicyGroupDraft, itemId: string, raw: string) {
    const v = raw.trim().toLowerCase();
    update(groupKey(g), (cur) => {
      const others = cur.lines.filter((l) => l.itemId !== itemId);
      if (!v) return { ...cur, lines: others };
      if (cur.mode === "TOTAL_CAP") {
        if (v === "x") return { ...cur, lines: [...others, { itemId, quantity: 0, maxPerItem: null }] };
        if (/^\d{1,2}$/.test(v)) return { ...cur, lines: [...others, { itemId, quantity: 0, maxPerItem: Number(v) }] };
        return cur;
      }
      if (/^\d{1,2}$/.test(v)) return { ...cur, lines: Number(v) > 0 ? [...others, { itemId, quantity: Number(v), maxPerItem: null }] : others };
      return cur;
    });
  }
  function setMode(g: PolicyGroupDraft, mode: PolicyGroupDraft["mode"]) {
    update(groupKey(g), (cur) => ({
      ...cur,
      mode,
      maxTotal: mode === "TOTAL_CAP" ? cur.maxTotal ?? Math.max(1, cur.lines.reduce((s, l) => s + l.quantity, 0)) : null,
      // Đổi chế độ: giữ các món đang cấp; Trần tổng ⇒ "x" (chỉ bị chặn bởi trần tổng).
      lines: cur.lines.map((l) => (mode === "TOTAL_CAP" ? { itemId: l.itemId, quantity: 0, maxPerItem: null } : { itemId: l.itemId, quantity: l.maxPerItem ?? 1, maxPerItem: null })),
    }));
  }

  const cellInput = "w-14 rounded-md border px-1 py-1 text-center text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-turquoise/40";

  // Mỗi nhóm tính một lần ⇒ dùng chung cho hàng bảng (máy tính) và thẻ (điện thoại).
  const rows = sorted.map((g) => {
    const b = base.get(groupKey(g));
    const isNew = !!baseline && !b;
    const t = groupTitle(g);
    const modeChanged = b && b.mode !== g.mode;
    const totalChanged = b && (b.maxTotal ?? null) !== (g.maxTotal ?? null);
    const modeTitle = modeChanged ? `Bản cũ: ${POLICY_LABELS.mode[b!.mode]}` : undefined;
    const totalTitle = totalChanged ? `Bản cũ: ${b!.maxTotal ?? "—"}` : undefined;
    const removeGroup = () => onChange?.(groups.filter((x) => groupKey(x) !== groupKey(g)));
    const newBadge = isNew && <span className="ml-1.5 rounded bg-emerald-50 px-1 text-[10px] font-semibold text-emerald-700">mới</span>;
    const modeNode = (wide = false) =>
      editable ? (
        <select value={g.mode} onChange={(e) => setMode(g, e.target.value as PolicyGroupDraft["mode"])} className={cn("rounded-md border border-border bg-app px-1.5 py-1 text-xs text-main", wide && "h-[34px] max-md:w-full")}>
          <option value="FIXED_PER_ITEM">Theo từng món</option>
          <option value="TOTAL_CAP">Trần tổng</option>
        </select>
      ) : (
        <span className="text-xs text-muted">{POLICY_LABELS.mode[g.mode]}</span>
      );
    const totalNode = (wide = false) =>
      g.mode === "TOTAL_CAP" ? (
        editable ? (
          <input
            value={g.maxTotal ?? ""}
            onChange={(e) => update(groupKey(g), (cur) => ({ ...cur, maxTotal: e.target.value === "" ? null : Math.min(99, Math.max(0, Number(e.target.value.replace(/\D/g, "")) || 0)) }))}
            inputMode="numeric"
            aria-label={`Trần tổng ${t.main} ${t.sub}`}
            className={cn(cellInput, "border-border bg-app font-semibold", wide && "h-[34px] max-md:w-full")}
          />
        ) : (
          <span className="font-semibold tabular-nums text-main">{g.maxTotal}</span>
        )
      ) : (
        <span className="text-muted/50">—</span>
      );
    const cells = items.map((it) => {
      const v = cellText(g, it.id);
      const old = b ? cellText(b, it.id) : null;
      const changed = old !== null && old !== v;
      const node = (wide = false) =>
        editable ? (
          <input
            value={v}
            onChange={(e) => setCell(g, it.id, e.target.value)}
            onFocus={(e) => e.target.select()}
            placeholder={g.mode === "TOTAL_CAP" ? "–" : "0"}
            aria-label={`${it.name} — ${t.main} ${t.sub}`}
            className={cn(cellInput, wide && "h-[34px] max-md:w-full", changed ? "border-amber-400 bg-amber-50 font-semibold" : v ? "border-turquoise/50 bg-turquoise/5 font-semibold" : "border-border bg-app")}
          />
        ) : (
          <span className={cn("tabular-nums", v ? "font-semibold text-main" : "text-muted/50")}>{v || "—"}</span>
        );
      return { it, changed, title: changed ? `Bản cũ: ${old || "không cấp"}` : undefined, node };
    });

    const tr = (
      <tr key={groupKey(g)} className="border-b border-border/60 last:border-0 align-top">
        <td className="px-4 py-2">
          <span className="block font-medium text-main">
            {t.main}
            {newBadge}
          </span>
          <span className="block text-xs text-muted">{t.sub}</span>
          {g.sourceNote && <span className="mt-0.5 block max-w-[16rem] truncate text-[11px] text-muted/80" title={g.sourceNote}>{g.sourceNote}</span>}
        </td>
        <td className={cn("px-3 py-2", modeChanged && "bg-amber-50")} title={modeTitle}>{modeNode()}</td>
        <td className={cn("px-2 py-2 text-center", totalChanged && "bg-amber-50")} title={totalTitle}>{totalNode()}</td>
        {cells.map((c) => (
          <td key={c.it.id} className={cn("px-2 py-2 text-center", c.changed && "bg-amber-50")} title={c.title}>{c.node()}</td>
        ))}
        {editable && (
          <td className="px-1 py-2">
            <button type="button" onClick={removeGroup} aria-label="Bỏ nhóm" className="rounded p-1 text-muted hover:bg-red-50 hover:text-red-600">
              <X size={14} />
            </button>
          </td>
        )}
      </tr>
    );

    const card = (
      <li key={groupKey(g)} className="rounded-xl border border-border p-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="font-semibold text-main">{t.main}{newBadge}</p>
            <p className="text-xs text-muted">
              {t.sub}
              {!editable && (
                <>
                  {" · "}
                  <span className={cn(modeChanged && "text-amber-700")} title={modeTitle}>{POLICY_LABELS.mode[g.mode]}</span>
                  {g.mode === "TOTAL_CAP" && (
                    <> · trần tổng <b className={cn("text-main", totalChanged && "text-amber-700")} title={totalTitle}>{g.maxTotal}</b></>
                  )}
                </>
              )}
            </p>
            {g.sourceNote && <p className="truncate text-[11px] text-muted/80" title={g.sourceNote}>{g.sourceNote}</p>}
          </div>
          {editable && (
            <button type="button" onClick={removeGroup} aria-label="Bỏ nhóm" className="-m-1 shrink-0 rounded p-1.5 text-muted hover:bg-red-50 hover:text-red-600">
              <X size={15} />
            </button>
          )}
        </div>
        {editable && (
          <div className="mt-2 grid grid-cols-2 gap-2">
            <label className={cn("block rounded-md", modeChanged && "bg-amber-50")} title={modeTitle}>
              <span className="mb-0.5 block text-[11px] text-muted">Chế độ</span>
              {modeNode(true)}
            </label>
            <label className={cn("block rounded-md", totalChanged && "bg-amber-50")} title={totalTitle}>
              <span className="mb-0.5 block text-[11px] text-muted">Trần tổng</span>
              {g.mode === "TOTAL_CAP" ? totalNode(true) : <span className="flex h-[34px] items-center text-muted/50">—</span>}
            </label>
          </div>
        )}
        {editable ? (
          <div className="mt-2 grid grid-cols-3 gap-1.5">
            {cells.map((c) => (
              <label key={c.it.id} className={cn("block min-w-0 rounded-md", c.changed && "bg-amber-50")} title={c.title}>
                <span className="mb-0.5 block truncate text-[11px] text-muted">{c.it.name}</span>
                {c.node(true)}
              </label>
            ))}
          </div>
        ) : (
          <div className="mt-2 grid grid-cols-3 gap-y-1 rounded-lg bg-app py-1.5 text-center text-xs">
            {cells.map((c) => (
              <div key={c.it.id} className={cn("min-w-0 border-border px-1.5 [&:not(:nth-child(3n+1))]:border-l", c.changed && "bg-amber-50")} title={c.title}>
                <span className="block truncate text-[11px] text-muted">{c.it.name}</span>
                {c.node()}
              </div>
            ))}
          </div>
        )}
      </li>
    );
    return { tr, card };
  });

  return (
    <div className="space-y-3">
      {/* Điện thoại (Thy 05/11/2026): mỗi nhóm một thẻ — tên nhóm + chế độ, các món thành lưới 3 ô (tên món trên, số dưới). */}
      <ul className="space-y-2 md:hidden">{rows.map((r) => r.card)}</ul>
      <div className="overflow-x-auto rounded-xl border border-border max-md:hidden">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border bg-app/50 text-xs text-muted">
              <th className="px-4 py-2 text-left font-medium">Nhóm nhân viên</th>
              <th className="px-3 py-2 text-left font-medium">Chế độ</th>
              <th className="px-2 py-2 text-center font-medium" title="Chỉ dùng ở chế độ Trần tổng: cả năm tối đa bao nhiêu món">Trần tổng</th>
              {items.map((it) => <th key={it.id} className="px-2 py-2 text-center font-medium">{it.name}</th>)}
              {editable && <th className="w-8" />}
            </tr>
          </thead>
          <tbody>{rows.map((r) => r.tr)}</tbody>
        </table>
      </div>

      <p className="text-[11px] text-muted">
        Theo từng món: số = định mức cả năm, trống = không cấp. Trần tổng: số = trần riêng của món, <strong>x</strong> = được cấp (chỉ bị chặn bởi trần tổng), trống = không cấp.
        {baseline && " Ô nền vàng = khác bản đang áp dụng (rê chuột xem số cũ)."}
      </p>

      {removed.length > 0 && (
        <p className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">
          Nhóm có ở bản đang áp dụng nhưng bị bỏ: {removed.map((g) => { const t = groupTitle(g); return `${t.main} (${t.sub})`; }).join(" · ")}
        </p>
      )}

      {editable && <AddGroupRow existing={keys} onAdd={(g) => onChange?.([...groups, g])} />}
    </div>
  );
}

function AddGroupRow({ existing, onAdd }: { existing: Set<string>; onAdd: (g: PolicyGroupDraft) => void }) {
  const [g, setG] = useState<PolicyGroupDraft>({ khoi: "VP", gender: "NAM", employmentGroup: "CHINH_THUC", legalEntity: "*", seniorityTier: "*", mode: "FIXED_PER_ITEM", maxTotal: null, sourceNote: null, lines: [] });
  const dup = existing.has(groupKey(g));
  const sel = "rounded-md border border-border bg-app px-1.5 py-1 text-xs text-main";
  const opt = (map: Record<string, string>) => Object.entries(map).map(([k, v]) => <option key={k} value={k}>{v}</option>);
  return (
    // Điện thoại (Thy 05/11/2026): các ô chọn thành lưới 2 cột, cao bằng nhau.
    <div className="flex flex-wrap items-center gap-2 rounded-lg border border-dashed border-border px-3 py-2 text-xs text-muted max-md:grid max-md:grid-cols-2 max-md:[&>select]:h-[34px] max-md:[&>select]:w-full">
      <span className="max-md:col-span-2">Thêm nhóm:</span>
      <select value={g.khoi} onChange={(e) => setG({ ...g, khoi: e.target.value })} className={sel}>{opt(POLICY_LABELS.khoi)}</select>
      <select value={g.gender} onChange={(e) => setG({ ...g, gender: e.target.value })} className={sel}>{opt(POLICY_LABELS.gender)}</select>
      <select value={g.employmentGroup} onChange={(e) => setG({ ...g, employmentGroup: e.target.value })} className={sel}>{opt(POLICY_LABELS.employmentGroup)}</select>
      <select value={g.legalEntity} onChange={(e) => setG({ ...g, legalEntity: e.target.value })} className={sel}>{opt(POLICY_LABELS.legalEntity)}</select>
      <select value={g.seniorityTier} onChange={(e) => setG({ ...g, seniorityTier: e.target.value })} className={sel}>{opt(POLICY_LABELS.seniorityTier)}</select>
      <button type="button" disabled={dup} onClick={() => onAdd({ ...g, lines: [] })} className="inline-flex items-center gap-1 font-medium text-turquoise-dark hover:underline disabled:opacity-40 max-md:h-[34px] max-md:justify-center max-md:rounded-md max-md:border max-md:border-turquoise/40" title={dup ? "Nhóm này đã có" : undefined}>
        <Plus size={12} /> Thêm
      </button>
      {dup && <span className="text-amber-700 max-md:col-span-2">Nhóm này đã có trong bảng</span>}
    </div>
  );
}
