"use client";
/**
 * DANH SÁCH CẤP TIẾP — người vừa lên chính thức, mỗi người một thẻ.
 *
 * Luồng nghiệp vụ (HC 22/09/2026): thư ký thấy thông báo "Tân, B, C, D… vừa lên
 * chính thức" → bấm "Tạo yêu cầu cấp tiếp" → mọi người hiện ở đây, thư ký:
 *   1. nhìn LỊCH SỬ ĐÃ NHẬN của từng người (áo thử việc: món gì, size gì, ngày nào)
 *   2. chọn SIZE cho phần còn thiếu — gợi ý sẵn theo size đã nhận lúc thử việc
 *   3. bấm thêm một lần cho cả danh sách, rồi gửi HC
 *
 * Số lượng do quy tắc quyết định (bù cho đủ định mức cả năm, BR-22) — áo là định
 * mức BẮT BUỘC, không có ô tick; sổ tay / VPP tick được. Người thiếu size thì
 * KHÔNG được thêm — không đoán size hộ.
 *
 * Hai cách thêm: nút "Thêm vào danh sách" TRÊN TỪNG THẺ (chọn size xong người nào
 * thêm người đó), hoặc nút dính đáy thêm tất cả người đã sẵn sàng. Bỏ một người
 * khỏi giỏ (thùng rác bên phải) thì thẻ của họ mở lại để sửa.
 * "Mở bảng đầy đủ" chỉ để XEM đầy đủ / ca đặc biệt (xin phát sinh…).
 */
import { useEffect, useMemo, useState } from "react";
import { Check, History, Lock, Plus, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { RequestPreviewModal } from "@/components/uniform/RequestPreviewModal";
import { cn } from "@/lib/utils";
import { fmtQty, isOptionalItem, type TopupCandidate, type TopupReceivedRow, type UniformItem } from "@/types/uniform";

export interface BulkLine {
  employeeKey: string;
  employeeName: string;
  itemId: string;
  itemName: string;
  sizeId: string | null;
  sizeCode: string | null;
  qtyRequested: number;
}

interface CellState {
  checked: boolean;
  quantity: number;
  sizeId: string;
}

const cellKey = (employeeKey: string, itemId: string) => `${employeeKey}|${itemId}`;

function formatDate(value: string | null): string {
  return value ? new Date(value).toLocaleDateString("vi-VN") : "—";
}

/**
 * Gom lịch sử theo YÊU CẦU: ngày nhận ghi một lần ở đầu nhóm, các món xếp thẳng
 * cột bên dưới. Mã yêu cầu (DP-…) dài và không mang nghĩa với thư ký nên không
 * in ra — thay bằng nút "Xem yêu cầu" (mã nằm trong tooltip và trong dialog).
 */
interface ReceivedGroup {
  requestId: string;
  requestCode: string;
  /** Ngày giao muộn nhất của yêu cầu (nhiều đợt cấp ⇒ đợt cuối). */
  deliveryDate: string;
  receivedAt: string | null;
  rows: { itemName: string; sizeCode: string | null; quantity: number }[];
}

function groupReceived(received: TopupReceivedRow[], order: Map<string, number>): ReceivedGroup[] {
  const groups = new Map<string, ReceivedGroup>();
  for (const r of received) {
    const g = groups.get(r.requestId) ?? { requestId: r.requestId, requestCode: r.requestCode, deliveryDate: r.deliveryDate, receivedAt: r.receivedAt, rows: [] };
    // Nhiều đợt cấp cùng món + size trong một yêu cầu ⇒ cộng dồn thành một dòng.
    const same = g.rows.find((x) => x.itemName === r.itemName && x.sizeCode === r.sizeCode);
    if (same) same.quantity += r.quantity;
    else g.rows.push({ itemName: r.itemName, sizeCode: r.sizeCode, quantity: r.quantity });
    if (r.deliveryDate > g.deliveryDate) g.deliveryDate = r.deliveryDate;
    groups.set(r.requestId, g);
  }
  // Cùng thứ tự danh mục (áo thun → sơ mi → sổ tay → VPP) cho mọi người, dễ so hàng.
  for (const g of groups.values()) {
    g.rows.sort((a, b) => (order.get(a.itemName) ?? 99) - (order.get(b.itemName) ?? 99));
  }
  return [...groups.values()];
}

export function BulkTopupTable({
  candidates,
  items,
  addedKeys,
  onAdd,
  onEditOne,
}: {
  candidates: TopupCandidate[];
  items: UniformItem[];
  /** Người đã có dòng trong giỏ — không thêm lần nữa. */
  addedKeys: Set<string>;
  onAdd: (lines: BulkLine[], skipped: string[]) => void;
  onEditOne: (employeeKey: string) => void;
}) {
  const itemById = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  const itemOrder = useMemo(() => new Map(items.map((i) => [i.name, i.sortOrder])), [items]);
  const [cells, setCells] = useState<Record<string, CellState>>({});
  const [previewId, setPreviewId] = useState<string | null>(null);

  // Dựng mặc định một lần cho mỗi người mới xuất hiện — không ghi đè ô thư ký
  // đã sửa khi danh sách tải lại.
  useEffect(() => {
    setCells((prev) => {
      const next = { ...prev };
      for (const c of candidates) {
        for (const row of c.items) {
          const k = cellKey(c.employeeKey, row.itemId);
          if (next[k]) continue;
          next[k] = { checked: true, quantity: row.remaining, sizeId: row.suggestedSizeId ?? "" };
        }
      }
      return next;
    });
  }, [candidates]);

  function patch(k: string, change: Partial<CellState>) {
    setCells((prev) => ({ ...prev, [k]: { ...prev[k], ...change } }));
  }

  /** Dòng sẽ được thêm của một người + số dòng còn thiếu size. */
  function planFor(c: TopupCandidate) {
    const lines: BulkLine[] = [];
    let missingSize = 0;
    for (const row of c.items) {
      const item = itemById.get(row.itemId);
      const st = cells[cellKey(c.employeeKey, row.itemId)];
      if (!item || !st) continue;
      if (isOptionalItem(item) && !st.checked) continue;
      if (st.quantity < 1) continue;
      if (item.hasSize && !st.sizeId) {
        missingSize += 1;
        continue;
      }
      lines.push({
        employeeKey: c.employeeKey,
        employeeName: c.fullName,
        itemId: row.itemId,
        itemName: row.itemName,
        sizeId: item.hasSize ? st.sizeId : null,
        sizeCode: item.hasSize ? item.sizes.find((s) => s.id === st.sizeId)?.code ?? null : null,
        qtyRequested: Math.min(st.quantity, row.remaining),
      });
    }
    return { lines, missingSize };
  }

  const pending = candidates.filter((c) => !addedKeys.has(c.employeeKey));
  const plans = pending.map((c) => ({ c, ...planFor(c) }));
  const ready = plans.filter((p) => p.missingSize === 0 && p.lines.length > 0);
  const blocked = plans.filter((p) => p.missingSize > 0);
  const lineCount = ready.reduce((sum, p) => sum + p.lines.length, 0);

  return (
    <section className="space-y-3">
      <header className="flex flex-wrap items-center gap-3 rounded-xl border border-sky-200 bg-sky-50 px-5 py-3">
        <div>
          <h3 className="text-sm font-semibold text-sky-900">
            {candidates.every((c) => c.stage === "PROBATION")
              ? `Cấp đồ thử việc cho ${candidates.length} nhân viên mới vào làm`
              : candidates.some((c) => c.stage === "PROBATION")
                ? `Cấp đồng phục cho ${candidates.length} nhân viên`
                : `Cấp tiếp cho ${candidates.length} nhân viên vừa lên chính thức`}
          </h3>
          <p className="text-xs text-sky-800/80 mt-0.5">
            Xem lịch sử đã nhận, chọn size phần còn thiếu
            (<Sparkles size={11} className="inline -mt-0.5" /> = size đã nhận lần trước), rồi thêm cả danh sách một lần.
          </p>
        </div>
        <span className="ml-auto text-xs font-medium text-sky-900">
          đã thêm {candidates.length - pending.length}/{candidates.length}
        </span>
      </header>

      {candidates.map((c) => {
        const added = addedKeys.has(c.employeeKey);
        const plan = planFor(c);
        const { missingSize } = plan;
        return (
          <article
            key={c.employeeKey}
            className={cn(
              "rounded-xl border bg-surface",
              added ? "border-emerald-200 opacity-70" : missingSize > 0 ? "border-amber-200" : "border-border",
            )}
          >
            {/* Người */}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-border px-5 py-2.5">
              <span className="flex items-center gap-1.5 font-semibold text-main">
                {added && <Check size={14} className="text-emerald-600" />}
                {c.fullName}
              </span>
              <span className="text-xs text-muted">{c.code ?? "—"}</span>
              {c.jobTitle && <span className="text-xs text-muted">· {c.jobTitle}</span>}
              <span className="text-xs text-muted">· {c.department ?? "—"}</span>
              <span className="text-xs text-muted">
                · {c.stage === "PROBATION" ? `vào làm ${formatDate(c.hireDate ?? null)}` : `chính thức ${formatDate(c.officialDate)}`}
                {c.daysSincePassed !== null && ` (${c.daysSincePassed < 0 ? `sắp onboard, còn ${-c.daysSincePassed} ngày` : c.daysSincePassed === 0 ? "hôm nay" : `${c.daysSincePassed} ngày trước`})`}
              </span>
              <span
                className={cn(
                  "rounded-badge px-1.5 py-0.5 text-[11px] font-medium ring-1",
                  c.stage === "PROBATION" ? "bg-emerald-50 text-emerald-700 ring-emerald-200" : "bg-amber-50 text-amber-700 ring-amber-200",
                )}
              >
                {c.stage === "PROBATION" ? "Thử việc" : "Chính thức"}
              </span>
              <span className="ml-auto flex items-center gap-3 text-xs">
                {added ? (
                  <span className="font-medium text-emerald-700">Đã thêm vào danh sách</span>
                ) : (
                  <>
                    {missingSize > 0 && <span className="font-medium text-amber-700">thiếu {missingSize} size</span>}
                    <button
                      type="button"
                      onClick={() => onEditOne(c.employeeKey)}
                      className="font-medium text-turquoise-dark hover:underline"
                    >
                      Mở bảng đầy đủ
                    </button>
                  </>
                )}
              </span>
            </div>

            <div className="grid gap-0 md:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
              {/* Đã nhận */}
              <div className="border-b border-border px-5 py-3 md:border-b-0 md:border-r">
                <p className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted">
                  <History size={12} /> Đã nhận
                </p>
                {c.received.length === 0 && c.stage === "PROBATION" ? (
                  <p className="text-sm text-muted">Mới vào làm — lần đầu cấp, theo định mức thử việc.</p>
                ) : c.received.length === 0 ? (
                  // BR-22: định mức chính thức ĐÃ GỒM phần thử việc. Người bị sót đợt thử
                  // việc nhận một lần đủ cả năm — nói rõ để không tưởng hệ thống cấp nhầm.
                  <div className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
                    <p className="font-medium">Chưa nhận đợt thử việc</p>
                    <p className="mt-0.5 text-xs text-amber-800">
                      Cấp một lần đủ định mức cả năm của nhóm chính thức — đã gồm phần thử việc, không cấp thêm đợt riêng.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {groupReceived(c.received, itemOrder).map((g) => (
                      <div key={g.requestId}>
                        <div className="flex items-center justify-between text-xs text-muted">
                          {/* Ngày giao ≠ ngày nhận (26/10/2026): dùng đúng tên như khung xem nhanh yêu cầu. */}
                          <span>
                            Giao ngày {formatDate(g.deliveryDate)}
                            {g.receivedAt && ` · đã nhận ${formatDate(g.receivedAt)}`}
                          </span>
                          <button
                            type="button"
                            onClick={() => setPreviewId(g.requestId)}
                            className="font-medium text-turquoise-dark hover:underline"
                            title={`${g.requestCode} — xem nhanh, không rời trang`}
                          >
                            Xem yêu cầu
                          </button>
                        </div>
                        <table className="mt-1 w-full text-sm">
                          <tbody>
                            {g.rows.map((row) => (
                              <tr key={`${row.itemName}|${row.sizeCode}`}>
                                <td className="py-0.5 text-main">{row.itemName}</td>
                                <td className="w-16 py-0.5 text-muted">{row.sizeCode ?? "—"}</td>
                                <td className="w-12 py-0.5 text-right tabular-nums text-muted">{fmtQty(row.quantity)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Cấp tiếp */}
              <div className="px-5 py-3">
                <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted">{c.stage === "PROBATION" ? "Cần cấp" : "Cấp bổ sung"}</p>
                <table className="w-full text-sm">
                  <tbody>
                    {c.items.map((row) => {
                      const item = itemById.get(row.itemId);
                      const k = cellKey(c.employeeKey, row.itemId);
                      const st = cells[k] ?? { checked: true, quantity: row.remaining, sizeId: "" };
                      const optional = item ? isOptionalItem(item) : false;
                      const active = !added && (!optional || st.checked);
                      const suggested = !!row.suggestedSizeId && st.sizeId === row.suggestedSizeId;
                      return (
                        <tr key={k}>
                          <td className="w-6 py-1 pr-2">
                            {optional ? (
                              <input
                                type="checkbox"
                                checked={st.checked}
                                disabled={added}
                                onChange={(e) => patch(k, { checked: e.target.checked })}
                                aria-label={`Chọn ${row.itemName} cho ${c.fullName}`}
                              />
                            ) : (
                              <span title="Định mức bắt buộc" className="inline-flex text-muted"><Lock size={12} /></span>
                            )}
                          </td>
                          <td className={cn("py-1 pr-3", active ? "text-main" : "text-muted")}>{row.itemName}</td>
                          <td className="py-1 pr-3 text-right text-xs text-muted whitespace-nowrap">còn {row.remaining}</td>
                          <td className="py-1 pr-3 text-right">
                            <input
                              type="number"
                              min={1}
                              max={row.remaining}
                              value={st.quantity}
                              disabled={!active}
                              onChange={(e) =>
                                patch(k, { quantity: Math.min(Math.max(Number(e.target.value) || 1, 1), row.remaining) })
                              }
                              aria-label={`Số lượng ${row.itemName}`}
                              className="w-14 rounded-lg border border-border bg-app px-2 py-1 text-right text-sm text-main focus:outline-none focus:ring-2 focus:ring-turquoise/40"
                            />
                          </td>
                          <td className="py-1">
                            {item?.hasSize ? (
                              <span className="inline-flex items-center gap-1.5">
                                <select
                                  value={st.sizeId}
                                  disabled={!active}
                                  onChange={(e) => patch(k, { sizeId: e.target.value })}
                                  aria-label={`Size ${row.itemName} cho ${c.fullName}`}
                                  className={cn(
                                    "rounded-lg border bg-app px-2 py-1 text-sm text-main focus:outline-none focus:ring-2 focus:ring-turquoise/40",
                                    active && !st.sizeId ? "border-amber-400" : "border-border",
                                  )}
                                >
                                  <option value="">— chọn size —</option>
                                  {item.sizes.map((size) => (
                                    <option key={size.id} value={size.id}>{size.code}</option>
                                  ))}
                                </select>
                                {suggested && (
                                  <span title="Size đã nhận lần trước" className="text-turquoise-dark"><Sparkles size={12} /></span>
                                )}
                              </span>
                            ) : (
                              <span className="text-xs text-muted">không có size</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>

                {!added && (
                  <div className="mt-2 flex items-center justify-end gap-3">
                    {missingSize > 0 && (
                      <span className="text-xs text-amber-700">Chọn size để thêm</span>
                    )}
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={missingSize > 0 || plan.lines.length === 0}
                      onClick={() => onAdd(plan.lines, [])}
                    >
                      <Plus size={14} className="mr-1 inline" />
                      Thêm vào danh sách
                    </Button>
                  </div>
                )}
              </div>
            </div>
          </article>
        );
      })}

      {/* Nút thêm dính đáy — danh sách dài vẫn bấm được mà không phải cuộn xuống cuối. */}
      <div className="sticky bottom-4 z-10 flex flex-wrap items-center gap-3 rounded-xl border border-border bg-surface/95 px-5 py-3 shadow-panel backdrop-blur">
        <p className="text-xs text-muted">
          {pending.length === 0
            ? "Đã thêm cả danh sách — kiểm tra bên phải rồi bấm Gửi cho P.HC."
            : <>
                <strong className="text-main">{ready.length}</strong> người sẵn sàng ({lineCount} dòng)
                {blocked.length > 0 && <span className="text-amber-700"> · {blocked.length} người còn thiếu size</span>}
              </>}
        </p>
        <Button
          size="sm"
          className="ml-auto"
          disabled={ready.length === 0}
          onClick={() => onAdd(ready.flatMap((p) => p.lines), blocked.map((p) => p.c.fullName))}
        >
          <Plus size={14} className="mr-1 inline" />
          Thêm {ready.length} người vào danh sách
        </Button>
      </div>

      <RequestPreviewModal requestId={previewId} onClose={() => setPreviewId(null)} />
    </section>
  );
}
