"use client";
/**
 * BẢNG ĐĂNG KÝ — form chính của màn hình tạo yêu cầu.
 *
 * ┌──────────────────────────────────────────────────────────────────────────┐
 * │ Bảng định mức CHÍNH LÀ form. Thư ký không tự chọn món.                   │
 * └──────────────────────────────────────────────────────────────────────────┘
 *
 * HC vẽ đúng như vậy trong buổi họp 22/09/2026 (ảnh sổ tay #3 và #5) — mỗi cột
 * ghi rõ ai điền:
 *
 * Cột theo ĐÚNG bản HC vẽ (25/09/2026), cùng thứ tự:
 *   Loại áo            → TỰ ĐỘNG theo rule (lọc theo giới tính)
 *   Định mức           → TỰ ĐỘNG theo rule
 *   SL đã cấp          → từ lịch sử cấp
 *   SL được cấp tiếp   → ô nhập, mặc định = định mức − đã cấp, không cho vượt
 *   Size               → THƯ KÝ chọn (điền sẵn size đã lưu lần trước — BR-40)
 *   SL còn được cấp    → = định mức − đã cấp − được cấp tiếp (phần còn lại SAU đợt này)
 *   Hiện trạng cấp phát → chưa cấp / cần bổ sung / đủ / cấp dư, cho từng món
 *   Sổ tay · Văn phòng phẩm → tick sẵn theo khối, thư ký sửa được
 *
 * Áo là định mức BẮT BUỘC: không có ô tick, còn được nhận bao nhiêu thì vào danh
 * sách bấy nhiêu. Cấp vượt định mức không xin ở đây — HC nhập ở trang Cấp phát sinh
 * (Thy 26/10/2026).
 *
 * Bản đầu tách làm hai khối ("bảng định mức" để xem + "chọn vật phẩm" để nhập),
 * bắt thư ký đọc số ở trên rồi gõ lại ở dưới — vừa thừa thao tác vừa dễ gõ lệch.
 * Gộp lại thành một bảng: số liệu và ô nhập nằm cùng một dòng.
 *
 * Không còn danh sách gói dựng sẵn: bảng đã tự sinh đúng bộ món của người này,
 * thêm một danh sách gói nữa chỉ làm thư ký phân vân.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { Lock, Plus, Ruler } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { FulfillmentBadge } from "@/components/uniform/FulfillmentBadge";
import { cn } from "@/lib/utils";
import { useSavedSizes } from "@/hooks/useUniform";
import {
  EMPLOYMENT_GROUP_LABELS,
  GENDER_LABELS,
  isOptionalItem,
  KHOI_LABELS,
  type EntitlementView,
  type UniformItem,
} from "@/types/uniform";

export interface RegistrationRow {
  itemId: string;
  itemName: string;
  sizeId: string | null;
  sizeCode: string | null;
  quantity: number;
}

interface RowState {
  checked: boolean;
  quantity: number;
  sizeId: string;
}

export function RegistrationTable({
  entitlement,
  items,
  drafted,
  onAdd,
}: {
  entitlement: EntitlementView;
  items: UniformItem[];
  /** Số đã nằm trong giỏ của chính người này, theo món — để không xin trùng. */
  drafted: Record<string, number>;
  onAdd: (rows: RegistrationRow[]) => void;
}) {
  const emp = entitlement.employee;
  const itemById = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);

  /** Phần còn xin được của một món = còn được nhận − đã có trong giỏ. */
  function selectableOf(itemId: string): number {
    const row = entitlement.perItem.find((r) => r.itemId === itemId);
    return Math.max((row?.remaining ?? 0) - (drafted[itemId] ?? 0), 0);
  }

  const [state, setState] = useState<Record<string, RowState>>({});

  // Đổi người ⇒ dựng lại trạng thái mặc định: tick sẵn những món còn xin được,
  // số lượng bằng đúng phần còn lại. Sổ tay / văn phòng phẩm cũng vào đây —
  // "tự động theo khối" nghĩa là tick sẵn, không phải tự đẩy thẳng vào giỏ.
  useEffect(() => {
    const next: Record<string, RowState> = {};
    for (const row of entitlement.perItem) {
      const selectable = Math.max(row.remaining - (drafted[row.itemId] ?? 0), 0);
      // Tick sẵn mọi món còn xin được. Sổ tay và văn phòng phẩm tự khớp đúng
      // khối vì bảng định mức đã chỉ cấp VPP cho khối Văn phòng — không cần
      // luật tick riêng ở tầng giao diện.
      next[row.itemId] = { checked: selectable > 0, quantity: Math.max(selectable, 1), sizeId: "" };
    }
    setState(next);
    // Chỉ dựng lại khi ĐỔI NGƯỜI — không phụ thuộc `drafted`, nếu không mỗi lần
    // thêm một dòng vào giỏ là toàn bộ ô người dùng đang gõ bị reset.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [emp.employeeKey, entitlement.perItem.length]);

  // BR-40: size đã lưu lần trước ⇒ điền sẵn vào ô còn trống, MỘT lần mỗi người (thư ký
  // đổi / xoá sau đó thì giữ nguyên ý thư ký). Size đã ngưng dùng (không còn trong danh mục) bỏ qua.
  const { sizes: savedSizes, isLoading: sizesLoading } = useSavedSizes(emp.employeeKey);
  const prefilledFor = useRef<string | null>(null);
  useEffect(() => {
    if (sizesLoading || prefilledFor.current === emp.employeeKey) return;
    if (!entitlement.perItem.every((row) => state[row.itemId])) return; // chờ bảng dựng xong
    prefilledFor.current = emp.employeeKey;
    setState((prev) => {
      const next = { ...prev };
      for (const [itemId, sizeId] of Object.entries(savedSizes)) {
        const row = next[itemId];
        if (row && !row.sizeId && itemById.get(itemId)?.sizes.some((s) => s.id === sizeId)) next[itemId] = { ...row, sizeId };
      }
      return next;
    });
  }, [emp.employeeKey, sizesLoading, savedSizes, state, entitlement.perItem, itemById]);

  function patch(itemId: string, change: Partial<RowState>) {
    setState((prev) => ({ ...prev, [itemId]: { ...prev[itemId], ...change } }));
  }

  /** Áo (món bắt buộc) không cho bỏ tick. */
  function isLocked(itemId: string): boolean {
    const item = itemById.get(itemId);
    return !(item && isOptionalItem(item));
  }

  /** Món bắt buộc thì tự vào danh sách khi còn được nhận; món phụ theo ô tick. */
  function isChecked(itemId: string): boolean {
    return isLocked(itemId) ? selectableOf(itemId) > 0 : !!state[itemId]?.checked;
  }

  const chosen = entitlement.perItem.filter((row) => isChecked(row.itemId));
  const missingSize = chosen.filter((row) => {
    const item = itemById.get(row.itemId);
    return item?.hasSize && !state[row.itemId]?.sizeId;
  });

  /** Trạng thái hiển thị một dòng — dùng chung cho bảng (máy tính) và thẻ (điện thoại). */
  function calc(row: EntitlementView["perItem"][number]) {
    const item = itemById.get(row.itemId);
    const raw = state[row.itemId] ?? { checked: false, quantity: 1, sizeId: "" };
    const locked = isLocked(row.itemId);
    const st = { ...raw, checked: isChecked(row.itemId) };
    const selectable = selectableOf(row.itemId);
    const disabled = selectable === 0;
    const overLimit = !disabled && st.checked && st.quantity > selectable;
    const thisRound = !disabled && st.checked ? st.quantity : 0;
    const leftAfter = Math.max(selectable - thisRound, 0);
    const sizeNote = item?.hasSize ? item.sizes.find((s) => s.id === st.sizeId)?.measurementNote : null;
    return { item, locked, st, selectable, disabled, overLimit, leftAfter, sizeNote };
  }

  function handleAdd() {
    const rows: RegistrationRow[] = [];
    for (const row of chosen) {
      const item = itemById.get(row.itemId);
      const st = state[row.itemId];
      if (!item || !st || st.quantity < 1) continue;
      const size = item.sizes.find((s) => s.id === st.sizeId);
      rows.push({
        itemId: row.itemId,
        itemName: item.name,
        sizeId: item.hasSize ? st.sizeId : null,
        sizeCode: item.hasSize ? size?.code ?? null : null,
        quantity: st.quantity,
      });
    }
    onAdd(rows);
  }

  return (
    <section className="rounded-xl border border-border bg-surface">
      <header className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-3 md:px-5">
        <h3 className="text-sm font-semibold text-main">Bảng đăng ký</h3>
        {entitlement.fulfillment && <FulfillmentBadge status={entitlement.fulfillment.status} size="sm" />}
        <span className="ml-auto text-xs text-muted max-md:ml-0 max-md:w-full">
          {emp.khoi ? KHOI_LABELS[emp.khoi] ?? emp.khoi : "—"}
          {" · "}
          {emp.gender ? GENDER_LABELS[emp.gender] ?? emp.gender : "—"}
          {" · "}
          {emp.employmentGroup ? EMPLOYMENT_GROUP_LABELS[emp.employmentGroup] ?? emp.employmentGroup : "—"}
        </span>
      </header>

      {entitlement.blocked ? (
        <div className="px-5 py-4 text-sm text-amber-800 bg-amber-50">{entitlement.blocked.message}</div>
      ) : (
        <>
          {/* Kỳ thâm niên (tháng 13+): không còn định mức — 26/10/2026 bỏ đợt cấp thâm niên */}
          {entitlement.renewal?.locked && (
            <div className="border-b border-amber-200 bg-amber-50 px-5 py-3 text-sm text-amber-900">{entitlement.renewal.message}</div>
          )}
          {/*
            ĐIỆN THOẠI (Thy 05/11/2026): mỗi món một thẻ — tick/khoá + tên + hiện trạng; thanh số
            Định mức | Đã cấp | Còn lại (sau đợt này); hàng nhập Cấp tiếp + Size; quy đổi size bên dưới.
          */}
          <ul className="divide-y divide-border/60 md:hidden">
            {entitlement.perItem.map((row) => {
              const c = calc(row);
              const off = c.disabled || !c.st.checked;
              return (
                <li key={row.itemId} className={cn("space-y-2 px-4 py-3", c.disabled && "opacity-50", c.st.checked && !c.disabled && "bg-turquoise/5")}>
                  <div className="flex items-center gap-3">
                    <span className="flex w-5 shrink-0 justify-center">
                      {c.locked ? (
                        <Lock size={14} className="text-muted" aria-label="Bắt buộc — tự vào danh sách" />
                      ) : (
                        <input type="checkbox" className="h-5 w-5" checked={c.st.checked} disabled={c.disabled} onChange={(e) => patch(row.itemId, { checked: e.target.checked })} aria-label={`Chọn ${row.itemName}`} />
                      )}
                    </span>
                    <span className="min-w-0 flex-1 font-semibold leading-snug text-main">{row.itemName}</span>
                    <FulfillmentBadge status={row.fulfillment} size="sm" />
                  </div>
                  <div className="space-y-2 pl-8">
                    <dl className="grid grid-cols-3 divide-x divide-border rounded-lg bg-app py-1 text-xs">
                      {([["Định mức", row.entitled, false], ["Đã cấp", row.issued, false], ["Còn lại", c.leftAfter, true]] as [string, number, boolean][]).map(([k, v, warn]) => (
                        <div key={k} className="flex items-baseline justify-center gap-1 px-1" title={warn ? "Còn được cấp sau đợt này" : undefined}>
                          <dt className="whitespace-nowrap text-muted">{k}</dt>
                          <dd className={cn("font-semibold tabular-nums", warn && v > 0 ? "text-amber-700" : "text-main")}>{v}</dd>
                        </div>
                      ))}
                    </dl>
                    {!c.disabled && (
                      <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3 text-xs text-muted">
                        <label className="flex items-center gap-2 whitespace-nowrap">
                          Cấp tiếp
                          <input
                            aria-label={`SL được cấp tiếp ${row.itemName}`}
                            type="number"
                            min={1}
                            max={Math.max(c.selectable, 1)}
                            value={c.st.quantity}
                            disabled={off}
                            onChange={(e) => patch(row.itemId, { quantity: Number(e.target.value) || 1 })}
                            className={cn(
                              "h-9 w-14 rounded-lg border bg-app px-2 text-center text-sm font-medium tabular-nums text-main focus:outline-none focus:ring-2 focus:ring-turquoise/40",
                              c.overLimit ? "border-red-400" : "border-border",
                            )}
                          />
                        </label>
                        {c.item?.hasSize ? (
                          <label className="flex min-w-0 items-center gap-2">
                            Size
                            <select
                              value={c.st.sizeId}
                              disabled={off}
                              onChange={(e) => patch(row.itemId, { sizeId: e.target.value })}
                              aria-label={`Size ${row.itemName}`}
                              className={cn(
                                "h-9 min-w-0 flex-1 rounded-lg border bg-app px-2 text-sm text-main focus:outline-none focus:ring-2 focus:ring-turquoise/40",
                                c.st.checked && !c.st.sizeId ? "border-amber-400" : "border-border",
                              )}
                            >
                              <option value="">Chọn size</option>
                              {c.item.sizes.map((size) => <option key={size.id} value={size.id}>{size.code}</option>)}
                            </select>
                          </label>
                        ) : (
                          <span>không có size</span>
                        )}
                      </div>
                    )}
                    {c.sizeNote && (
                      <p className="flex items-start gap-1 text-[11px] leading-snug text-muted">
                        <Ruler size={11} className="mt-0.5 shrink-0" />
                        <span>{c.sizeNote}</span>
                      </p>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
          <div className="overflow-x-auto max-md:hidden">
            {/*
              Bố cục cột: table-fixed + colgroup để độ rộng không co giãn theo nội dung.
              4 cột số RỘNG BẰNG NHAU, căn giữa, tiêu đề được xuống 2 dòng — mắt đọc
              theo hàng ngang: định mức → đã cấp → cấp tiếp → còn lại.
              Quy đổi size (cân nặng / chiều cao) in ngay DƯỚI ô chọn size: thư ký chọn
              hộ người khác nên cần thấy số đo ngay, không phải rê chuột (BR-41).
            */}
            <table className="w-full min-w-[820px] table-fixed text-sm">
              <colgroup>
                <col className="w-10" />
                <col />
                <col className="w-[88px]" />
                <col className="w-[88px]" />
                <col className="w-[104px]" />
                <col className="w-[230px]" />
                <col className="w-[96px]" />
                <col className="w-[132px]" />
              </colgroup>
              <thead>
                <tr className="border-b border-border bg-app/50 text-xs leading-tight text-muted">
                  <th className="px-3 py-2" />
                  <th className="px-3 py-2 text-left font-medium">Loại áo</th>
                  <th className="px-2 py-2 text-center font-medium">Định mức</th>
                  <th className="px-2 py-2 text-center font-medium">SL đã cấp</th>
                  <th className="px-2 py-2 text-center font-medium" title="Mặc định = định mức − đã cấp. Được giảm, không được vượt">
                    SL được<br />cấp tiếp
                  </th>
                  <th className="px-3 py-2 text-left font-medium">Size</th>
                  <th className="px-2 py-2 text-center font-medium" title="= định mức − đã cấp − được cấp tiếp: phần người này còn được nhận SAU đợt cấp này">
                    SL còn<br />được cấp
                  </th>
                  <th className="px-3 py-2 text-left font-medium">Hiện trạng<br />cấp phát</th>
                </tr>
              </thead>
              <tbody>
                {entitlement.perItem.map((row) => {
                  const item = itemById.get(row.itemId);
                  const raw = state[row.itemId] ?? { checked: false, quantity: 1, sizeId: "" };
                  const locked = isLocked(row.itemId);
                  const st = { ...raw, checked: isChecked(row.itemId) };
                  const selectable = selectableOf(row.itemId);
                  const disabled = selectable === 0;
                  // Dòng đã nhận đủ (bị mờ) thì không báo đỏ — không có gì để xin.
                  const overLimit = !disabled && st.checked && st.quantity > selectable;
                  // Phần còn lại SAU đợt này.
                  const thisRound = !disabled && st.checked ? st.quantity : 0;
                  const leftAfter = Math.max(selectable - thisRound, 0);
                  const sizeNote = item?.hasSize ? item.sizes.find((s) => s.id === st.sizeId)?.measurementNote : null;

                  return (
                    <tr
                      key={row.itemId}
                      className={cn(
                        "border-b border-border/60 align-middle last:border-0",
                        disabled && "opacity-50",
                        st.checked && !disabled && "bg-turquoise/5",
                      )}
                    >
                      <td className="px-3 py-3">
                        {locked ? (
                          <span title="Định mức bắt buộc — tự vào danh sách" className="inline-flex text-muted">
                            <Lock size={13} aria-label="Bắt buộc" />
                          </span>
                        ) : (
                          <input
                            type="checkbox"
                            checked={st.checked}
                            disabled={disabled}
                            onChange={(e) => patch(row.itemId, { checked: e.target.checked })}
                            aria-label={`Chọn ${row.itemName}`}
                          />
                        )}
                      </td>
                      <td className="truncate px-3 py-3 text-main" title={row.itemName}>{row.itemName}</td>
                      <td className="px-2 py-3 text-center tabular-nums text-muted">{row.entitled}</td>
                      <td className="px-2 py-3 text-center tabular-nums text-muted">{row.issued}</td>
                      <td className="px-2 py-3 text-center">
                        <input
                          aria-label={`SL được cấp tiếp ${row.itemName}`}
                          title={selectable > 0 ? `Tối đa ${selectable}` : undefined}
                          type="number"
                          min={1}
                          max={Math.max(selectable, 1)}
                          value={disabled ? 0 : st.quantity}
                          disabled={disabled || !st.checked}
                          onChange={(e) => patch(row.itemId, { quantity: Number(e.target.value) || 1 })}
                          className={cn(
                            "w-16 rounded-lg border bg-app px-2 py-1 text-center text-sm font-medium tabular-nums text-main focus:outline-none focus:ring-2 focus:ring-turquoise/40",
                            overLimit ? "border-red-400" : "border-border",
                          )}
                        />
                      </td>
                      <td className="px-3 py-3">
                        {item?.hasSize ? (
                          <>
                            <select
                              value={st.sizeId}
                              disabled={disabled || !st.checked}
                              onChange={(e) => patch(row.itemId, { sizeId: e.target.value })}
                              aria-label={`Size ${row.itemName}`}
                              className={cn(
                                "w-full rounded-lg border bg-app px-2 py-1 text-sm text-main focus:outline-none focus:ring-2 focus:ring-turquoise/40",
                                st.checked && !st.sizeId ? "border-amber-400" : "border-border",
                              )}
                            >
                              <option value="">— chọn size —</option>
                              {item.sizes.map((size) => (
                                <option key={size.id} value={size.id}>
                                  {size.code}
                                </option>
                              ))}
                            </select>
                            {sizeNote && (
                              <span className="mt-1 flex items-start gap-1 text-[11px] leading-snug text-muted" title={sizeNote}>
                                <Ruler size={11} className="mt-0.5 shrink-0" />
                                <span className="line-clamp-2">{sizeNote}</span>
                              </span>
                            )}
                          </>
                        ) : (
                          <span className="text-xs text-muted">không có size</span>
                        )}
                      </td>
                      <td className="px-2 py-3 text-center tabular-nums">
                        <span className={leftAfter > 0 ? "font-semibold text-amber-700" : "text-muted"}>{leftAfter}</span>
                      </td>
                      <td className="px-3 py-3">
                        <FulfillmentBadge status={row.fulfillment} size="sm" />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap items-center gap-3 border-t border-border px-4 py-3 md:px-5">
            <p className="text-xs text-muted">
              Đang áp <strong className="text-main">{entitlement.explain.policyName ?? "—"}</strong> cho{" "}
              {entitlement.period && entitlement.period.anchor === "HIRE_DATE" ? (
                <>
                  <strong className="text-main">{entitlement.period.label}</strong> (12 tháng tính từ ngày vào làm)
                </>
              ) : (
                <>năm tài chính <strong className="text-main">FY{entitlement.explain.fiscalYear}</strong></>
              )}
              .
              Loại và số lượng do quy tắc quyết định — thư ký chỉ chọn size.
            </p>
            <div className="ml-auto flex items-center gap-2 max-md:w-full max-md:flex-col max-md:items-stretch">
              {missingSize.length > 0 && (
                <span className="text-xs text-amber-700 max-md:text-center">
                  Còn {missingSize.length} dòng chưa chọn size
                </span>
              )}
              <Button size="sm" className="max-md:h-10 max-md:w-full max-md:justify-center" disabled={chosen.length === 0 || missingSize.length > 0} onClick={handleAdd}>
                <Plus size={14} className="mr-1 inline" />
                Thêm {chosen.length > 0 ? `${chosen.length} dòng` : ""} vào danh sách
              </Button>
            </div>
          </div>
        </>
      )}
    </section>
  );
}
