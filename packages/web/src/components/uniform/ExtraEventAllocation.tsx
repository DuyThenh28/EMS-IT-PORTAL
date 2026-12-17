"use client";
/**
 * CẤP SỰ KIỆN THEO NGƯỜI (Thy 22/10/2026): người nhận lẫn nam và nữ ⇒ không bắt HC thêm từng dòng món.
 * HC chọn món cho MỖI người một lần (vd "Thun · theo giới tính" × 1); hệ thống tự ra Thun nam / Thun nữ theo
 * giới tính Workday, mỗi người một ô size — điền sẵn size lần nhận gần nhất. Kho trừ = tổng món của mọi người
 * (server cộng lại, kiểm size từng người).
 */
import { Plus, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";
import type { Gender, UniformItem } from "@/types/uniform";

/** Món chọn cho mỗi người: món có cặp nam / nữ gộp thành một, còn lại giữ nguyên. */
export type Garment = {
  id: string;
  label: string;
  hasSize: boolean;
  byGender: Record<Gender, UniformItem> | null;
  item: UniformItem | null;
};

export function garmentsOf(items: UniformItem[]): Garment[] {
  const out: Garment[] = [];
  const seen = new Set<string>();
  for (const it of items) {
    const base = it.code.replace(/_(NAM|NU)$/, "");
    const nam = items.find((i) => i.code === `${base}_NAM`);
    const nu = items.find((i) => i.code === `${base}_NU`);
    if (nam && nu) {
      if (seen.has(base)) continue;
      seen.add(base);
      out.push({
        id: `g:${base}`,
        label: `${nam.name.replace(/\s+nam$/i, "")} · theo giới tính`,
        hasSize: nam.hasSize || nu.hasSize,
        byGender: { NAM: nam, NU: nu },
        item: null,
      });
    } else {
      out.push({ id: it.id, label: it.name, hasSize: it.hasSize, byGender: null, item: it });
    }
  }
  return out;
}

/** `quantity` = số lượng MẶC ĐỊNH mỗi người; từng người sửa riêng được (`Allocation.qtys`). */
export type AllocRow = { key: number; garmentId: string; quantity: number };
export type Allocation = {
  rows: AllocRow[];
  /** Size HC chọn: employeeKey → rowKey → sizeId. Chưa chọn ⇒ dùng size lần nhận gần nhất. */
  sizes: Record<string, Record<number, string>>;
  /** Số lượng sửa riêng từng người (Thy 22/10/2026 — vd một người 1 áo, còn lại 2): employeeKey → rowKey → số. 0 = không nhận. */
  qtys: Record<string, Record<number, number>>;
  /** Giới tính HC chọn cho người mà Workday thiếu giới tính. */
  genders: Record<string, Gender>;
};
export const emptyAllocation = (): Allocation => ({ rows: [], sizes: {}, qtys: {}, genders: {} });

export type Recipient = { employeeKey: string; fullName: string; code: string | null; gender: Gender | null };
export type LastSizes = Record<string, Record<string, { sizeId: string; sizeCode: string }>>;
export type RecipientLine = { itemId: string; sizeId: string | null; quantity: number };

const genderOf = (r: Recipient, alloc: Allocation) => r.gender ?? alloc.genders[r.employeeKey] ?? null;
const resolveItem = (g: Garment, gender: Gender | null) => (g.byGender ? (gender ? g.byGender[gender] : null) : g.item);
/** Món chỉ một giới (Sơ mi nam) thì người khác giới không nhận — bỏ qua, không phải lỗi. */
const skips = (g: Garment, gender: Gender | null) => !g.byGender && !!g.item?.gender && !!gender && g.item.gender !== gender;
/** Cần biết giới tính mới ra được món: món cặp nam / nữ, hoặc món chỉ một giới. */
const needsGender = (g: Garment) => !!g.byGender || !!g.item?.gender;

/** Số lượng của một ô: số sửa riêng của người đó, không có ⇒ số mặc định của món. */
const cellQty = (r: Recipient, row: AllocRow, alloc: Allocation) => alloc.qtys[r.employeeKey]?.[row.key] ?? row.quantity;

/** Size đang dùng của một ô: HC chọn (nếu còn hợp với món) → size lần trước → chưa có. */
function cellSize(r: Recipient, row: AllocRow, item: UniformItem, alloc: Allocation, last: LastSizes) {
  const picked = alloc.sizes[r.employeeKey]?.[row.key];
  if (picked && item.sizes.some((s) => s.id === picked)) return { sizeId: picked, fromLast: false };
  const prev = last[r.employeeKey]?.[item.id];
  if (prev && item.sizes.some((s) => s.id === prev.sizeId)) return { sizeId: prev.sizeId, fromLast: true };
  return { sizeId: "", fromLast: false };
}

/**
 * Món · size của từng người (chỉ các ô đã đủ thông tin) + lỗi đầu tiên cần HC sửa + số ô còn thiếu
 * (thiếu giới tính / thiếu size).
 */
export function allocate(recipients: Recipient[], alloc: Allocation, garments: Garment[], last: LastSizes) {
  const items: Record<string, RecipientLine[]> = {};
  let error: string | null = null;
  let missing = 0;
  for (const r of recipients) {
    const list: RecipientLine[] = [];
    const gender = genderOf(r, alloc);
    for (const row of alloc.rows) {
      const g = garments.find((x) => x.id === row.garmentId);
      const qty = cellQty(r, row, alloc);
      // Số lượng 0 ⇒ người này không nhận món này (không phải lỗi).
      if (!g || !(qty >= 1) || skips(g, gender)) continue;
      const item = needsGender(g) && !gender ? null : resolveItem(g, gender);
      if (!item) {
        error ??= `${r.fullName}: Workday chưa có giới tính — chọn Nam / Nữ để cấp ${g.label.split(" · ")[0]}`;
        missing++;
        continue;
      }
      const sizeId = item.hasSize ? cellSize(r, row, item, alloc, last).sizeId : null;
      if (item.hasSize && !sizeId) {
        error ??= `${r.fullName}: chưa chọn size ${item.name}`;
        missing++;
        continue;
      }
      list.push({ itemId: item.id, sizeId: sizeId || null, quantity: qty });
    }
    items[r.employeeKey] = list;
  }
  return { items, error, missing };
}

const fieldCls = "rounded-lg border border-border bg-app px-2 py-1.5 text-sm text-main focus:outline-none focus:ring-2 focus:ring-turquoise/40";

export function EventAllocation({ recipients, garments, value, onChange, lastSizes }: {
  recipients: Recipient[];
  garments: Garment[];
  value: Allocation;
  onChange: (v: Allocation) => void;
  lastSizes: LastSizes;
}) {
  // Mỗi món một cột: món có size ⇒ ô size + ô số lượng; không size (sổ tay) ⇒ chỉ ô số lượng.
  const cols = value.rows
    .map((row) => ({ row, g: garments.find((x) => x.id === row.garmentId) }))
    .filter((x): x is { row: AllocRow; g: Garment } => !!x.g);
  const setRow = (key: number, patch: Partial<AllocRow>) => onChange({ ...value, rows: value.rows.map((r) => (r.key === key ? { ...r, ...patch } : r)) });
  const setSize = (empKey: string, rowKey: number, sizeId: string) =>
    onChange({ ...value, sizes: { ...value.sizes, [empKey]: { ...value.sizes[empKey], [rowKey]: sizeId } } });
  /** Ô trống ⇒ bỏ số sửa riêng, quay về số mặc định. */
  const setQty = (empKey: string, rowKey: number, raw: string) => {
    const mine = { ...value.qtys[empKey] };
    if (raw === "") delete mine[rowKey];
    else mine[rowKey] = Math.max(0, Math.min(99, Math.floor(Number(raw)) || 0));
    onChange({ ...value, qtys: { ...value.qtys, [empKey]: mine } });
  };

  /** "Đặt cả cột": cùng mã size cho mọi người (Thun nam M / Thun nữ M) — người không có mã đó giữ nguyên. */
  function setColumn(row: AllocRow, g: Garment, code: string) {
    const sizes = { ...value.sizes };
    for (const r of recipients) {
      const gender = genderOf(r, value);
      if (skips(g, gender)) continue;
      const s = resolveItem(g, gender)?.sizes.find((z) => z.code === code);
      if (s) sizes[r.employeeKey] = { ...sizes[r.employeeKey], [row.key]: s.id };
    }
    onChange({ ...value, sizes });
  }

  /** Mã size của một món (gộp nam / nữ) — cho ô "Đặt cả cột". */
  const codesOf = (g: Garment) =>
    [...new Set((g.byGender ? [g.byGender.NAM, g.byGender.NU] : [g.item!]).flatMap((i) => i.sizes.map((s) => s.code)))];

  // Các ô dưới đây là HÀM trả JSX (không phải component, tránh mất focus khi gõ) — dùng chung bảng (máy tính)
  // và thẻ (điện thoại, Thy 05/11/2026).
  const columnSetter = (row: AllocRow, g: Garment, codes: string[], cls: string) => (
    <select
      value=""
      onChange={(e) => e.target.value && setColumn(row, g, e.target.value)}
      className={cn(fieldCls, cls)}
      aria-label={`Đặt size ${g.label} cho tất cả`}
    >
      <option value="">Đặt cả cột…</option>
      {codes.map((c) => <option key={c} value={c}>{c}</option>)}
    </select>
  );

  const genderControl = (r: Recipient, gender: Gender | null) =>
    r.gender ? (
      <span className="text-main">{r.gender === "NAM" ? "Nam" : "Nữ"}</span>
    ) : (
      <select
        value={gender ?? ""}
        onChange={(e) => onChange({ ...value, genders: { ...value.genders, [r.employeeKey]: e.target.value as Gender } })}
        className={cn(fieldCls, "py-1 text-xs", !gender && "border-amber-500")}
        aria-label={`Giới tính ${r.fullName}`}
        title="Workday chưa có giới tính"
      >
        <option value="">Chọn…</option>
        <option value="NAM">Nam</option>
        <option value="NU">Nữ</option>
      </select>
    );

  /** Ô size + số lượng của một người × một món; `skip` = món không cấp được (khác giới / chưa chọn giới tính). */
  function cellControls(r: Recipient, row: AllocRow, g: Garment, gender: Gender | null): { skip: true; title: string } | { skip: false; node: React.ReactNode } {
    const item = skips(g, gender) ? null : resolveItem(g, gender);
    if (!item) return { skip: true, title: skips(g, gender) ? "Món này không cấp cho giới tính này" : "Chọn giới tính trước" };
    const cell = item.hasSize ? cellSize(r, row, item, value, lastSizes) : null;
    const own = value.qtys[r.employeeKey]?.[row.key];
    const none = cellQty(r, row, value) < 1;
    return {
      skip: false,
      node: (
        <div className="flex items-center gap-1.5">
          {cell && (
            <select
              value={cell.sizeId}
              onChange={(e) => setSize(r.employeeKey, row.key, e.target.value)}
              disabled={none}
              className={cn(fieldCls, "py-1 disabled:opacity-40", !cell.sizeId && !none && "border-amber-500")}
              aria-label={`Size ${item.name} của ${r.fullName}`}
            >
              <option value="">Size</option>
              {item.sizes.map((s) => <option key={s.id} value={s.id}>{s.code}</option>)}
            </select>
          )}
          <input
            type="number"
            min={0}
            max={99}
            value={own ?? ""}
            placeholder={String(row.quantity)}
            onChange={(e) => setQty(r.employeeKey, row.key, e.target.value)}
            className={cn(fieldCls, "w-12 py-1 text-center", own !== undefined && "border-turquoise-dark font-medium")}
            aria-label={`Số lượng ${item.name} của ${r.fullName}`}
            title="Trống = số mặc định · 0 = không nhận"
          />
          <span className="whitespace-nowrap text-[11px] text-muted max-md:truncate">
            {none ? "không nhận" : (
              <>
                {g.byGender ? item.name.replace(g.label.split(" · ")[0], "").trim() : ""}
                {cell?.fromLast ? `${g.byGender ? " · " : ""}lần trước` : ""}
              </>
            )}
          </span>
        </div>
      ),
    };
  }

  return (
    <div className="space-y-3 rounded-xl border border-border bg-surface/60 p-3">
      <div>
        <p className="mb-1.5 text-sm font-medium text-main">
          Món cho mỗi người <span className="text-red-600">*</span>
        </p>
        <div className="space-y-2">
          {value.rows.map((row) => (
            <div key={row.key} className="flex items-center gap-2">
              <select value={row.garmentId} onChange={(e) => setRow(row.key, { garmentId: e.target.value })} className={cn(fieldCls, "min-w-0 flex-1")} aria-label="Món cho mỗi người">
                {garments.map((g) => <option key={g.id} value={g.id}>{g.label}</option>)}
              </select>
              <span className="text-xs text-muted">×</span>
              <input
                type="number"
                min={1}
                max={99}
                value={row.quantity}
                onChange={(e) => setRow(row.key, { quantity: Number(e.target.value) })}
                className={cn(fieldCls, "w-16 text-center")}
                aria-label="Số lượng mặc định mỗi người"
              />
              <span className="whitespace-nowrap text-xs text-muted">/ người</span>
              <button
                type="button"
                onClick={() => onChange({ ...value, rows: value.rows.filter((r) => r.key !== row.key) })}
                disabled={value.rows.length === 1}
                aria-label="Bỏ món"
                className="rounded-lg p-1.5 text-muted hover:text-red-700 disabled:opacity-30"
              >
                <Trash2 size={15} />
              </button>
            </div>
          ))}
        </div>
        {garments.length > 0 && (
          <button
            type="button"
            onClick={() => {
              const used = new Set(value.rows.map((r) => r.garmentId));
              const next = garments.find((g) => !used.has(g.id)) ?? garments[0];
              onChange({ ...value, rows: [...value.rows, { key: Math.max(0, ...value.rows.map((r) => r.key)) + 1, garmentId: next.id, quantity: 1 }] });
            }}
            className="mt-1.5 inline-flex items-center gap-1 text-xs font-medium text-turquoise-dark hover:underline"
          >
            <Plus size={12} /> Thêm món
          </button>
        )}
      </div>

      {/*
        Điện thoại (Thy 05/11/2026): bảng người × món phải vuốt ngang ⇒ mỗi người một thẻ (tên · MSNV, giới tính bên
        phải), dưới là từng món: nhãn + ô size + ô số lượng. "Đặt cả cột" thành các ô "Size … cho tất cả" ở trên.
      */}
      <div className="space-y-2 text-sm md:hidden">
        <p className="text-xs font-medium text-muted">Người nhận ({recipients.length})</p>
        {cols.some(({ g }) => g.hasSize) && (
          <div className="grid grid-cols-2 gap-2">
            {cols.filter(({ g }) => g.hasSize).map(({ row, g }) => (
              <label key={row.key} className="flex min-w-0 flex-col gap-1">
                <span className="truncate text-[11px] text-muted">Size {g.label.split(" · ")[0].toLowerCase()} cho tất cả</span>
                {columnSetter(row, g, codesOf(g), "h-[34px] w-full min-w-0 py-1 text-xs")}
              </label>
            ))}
          </div>
        )}
        <ul className="max-h-[50vh] space-y-2 overflow-y-auto">
          {recipients.map((r) => {
            const gender = genderOf(r, value);
            return (
              <li key={r.employeeKey} className="space-y-1.5 rounded-lg border border-border bg-app p-2">
                <div className="flex items-start justify-between gap-2">
                  <span className="min-w-0">
                    <span className="block font-medium leading-snug text-main">{r.fullName}</span>
                    <span className="block text-[11px] text-muted">{r.code ?? "Chưa có MSNV"}</span>
                  </span>
                  <span className="shrink-0 text-sm">{genderControl(r, gender)}</span>
                </div>
                {cols.map(({ row, g }) => {
                  const ctl = cellControls(r, row, g, gender);
                  return (
                    <div key={row.key} className="grid grid-cols-[5.5rem_minmax(0,1fr)] items-center gap-2">
                      <span className="truncate text-xs text-muted">{g.label.split(" · ")[0]}</span>
                      {ctl.skip ? <span className="text-xs text-muted">{ctl.title}</span> : ctl.node}
                    </div>
                  );
                })}
              </li>
            );
          })}
        </ul>
      </div>

      <div className="max-h-80 overflow-auto rounded-lg border border-border bg-app max-md:hidden">
        <table className="w-full text-sm">
          <thead className="sticky top-0 z-[1] bg-surface">
            <tr className="border-b border-border text-xs text-muted">
              <th className="px-2.5 py-2 text-left font-medium">Người nhận ({recipients.length})</th>
              <th className="px-2.5 py-2 text-left font-medium">Giới tính</th>
              {cols.map(({ row, g }) => {
                const codes = codesOf(g);
                return (
                  <th key={row.key} className="px-2.5 py-2 text-left align-top font-medium">
                    <span className="block">{g.label.split(" · ")[0]} <span className="font-normal">{g.hasSize ? "· size · SL" : "· SL"}</span></span>
                    {g.hasSize && columnSetter(row, g, codes, "mt-1 w-full py-1 text-xs font-normal")}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {recipients.map((r) => {
              const gender = genderOf(r, value);
              return (
                <tr key={r.employeeKey} className="border-b border-border/60 last:border-0">
                  <td className="px-2.5 py-1.5">
                    <span className="block font-medium text-main">{r.fullName}</span>
                    <span className="block text-[11px] text-muted">{r.code ?? "Chưa có MSNV"}</span>
                  </td>
                  <td className="px-2.5 py-1.5">{genderControl(r, gender)}</td>
                  {cols.map(({ row, g }) => {
                    const ctl = cellControls(r, row, g, gender);
                    // Ô không cấp (khác giới / thiếu giới tính) giữ đúng kiểu ô cũ: chữ nhỏ, có chú thích.
                    return ctl.skip
                      ? <td key={row.key} className="px-2.5 py-1.5 text-xs text-muted" title={ctl.title}>—</td>
                      : <td key={row.key} className="px-2.5 py-1.5">{ctl.node}</td>;
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
