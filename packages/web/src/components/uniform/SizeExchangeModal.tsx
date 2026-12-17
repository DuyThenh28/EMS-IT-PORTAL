"use client";
/**
 * YÊU CẦU ĐỔI SIZE — sau khi thư ký đã xác nhận nhận hàng (HC 03/10/2026).
 *
 * Tick người / món mặc không vừa ⇒ chọn size mới + lý do. Đổi CẢ DÒNG (mọi cái của món
 * đó — áo cùng loại cùng size thường không vừa thì cả mấy cái đều không vừa). Gửi xong:
 * yêu cầu mở lại chờ Hành chính nhận áo cũ và gửi size mới; nhận được size mới thì thư ký
 * xác nhận lại như lần đầu.
 */
import { sizeText, type SizeGroup } from "@/lib/uniform-substitute";
import { SizeOptions } from "@/components/uniform/SizeOptions";
import { useMemo, useState } from "react";
import { Repeat } from "lucide-react";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import type { UniformRequestLine } from "@/types/uniform";
import { cn } from "@/lib/utils";

const inputCls =
  "rounded-lg border border-border bg-app px-2 py-1 text-sm text-main focus:outline-none focus:ring-2 focus:ring-turquoise/40";

/** Lý do đổi size HC chấp nhận (29/10/2026). */
const REASONS = ["Mặc chật", "Mặc rộng", "Lỗi nhà sản xuất"];

export interface ExchangeDraft {
  lineId: string;
  toSizeId: string;
  reason: string;
}

export function SizeExchangeModal({
  open,
  lines,
  sizesOf,
  busy,
  override = false,
  receivedNote,
  onClose,
  onSubmit,
}: {
  open: boolean;
  /** Dòng ĐÃ NHẬN, có size, chưa có yêu cầu đổi đang chờ. */
  lines: UniformRequestLine[];
  /** Size đổi được: món đăng ký + món cùng loại khác giới (cấp thay — 13/10/2026). */
  sizesOf: (itemId: string) => SizeGroup[];
  busy: boolean;
  /** HC ĐỔI NGOÀI HẠN (07/10/2026): dòng đã quá hạn đổi size — bắt buộc lý do cho đổi. */
  override?: boolean;
  /** Ghi chú ngày nhận / quá hạn bao lâu, hiện dưới tên người (chế độ ngoài hạn). */
  receivedNote?: (lineId: string) => string | null;
  onClose: () => void;
  /** ret: thư ký gửi áo cũ về P.HC bằng phiếu OM nào, ngày nào (18/11/2026) — không áp cho P.HC đổi ngoài hạn. */
  onSubmit: (exchanges: ExchangeDraft[], overrideReason?: string, ret?: { returnOmCode: string; returnShipDate: string }) => void;
}) {
  const [overrideReason, setOverrideReason] = useState("");
  const [returnOmCode, setReturnOmCode] = useState("");
  const [returnShipDate, setReturnShipDate] = useState("");
  const returnMissing = !override && (!returnOmCode.trim() || !returnShipDate);
  const overrideMissing = override && overrideReason.trim().length < 5;
  const [swap, setSwap] = useState<Record<string, { toSizeId: string; reason: string }>>({});
  const exchanges = useMemo(
    () => Object.entries(swap).map(([lineId, v]) => ({ lineId, toSizeId: v.toSizeId, reason: v.reason.trim() })),
    [swap],
  );
  const incomplete = exchanges.some((e) => !e.toSizeId || !e.reason);
  // Thư ký cam kết áo chưa giặt, chưa rách (HC 29/10/2026). HC đổi ngoài hạn đã ghi lý do riêng.
  const [pledged, setPledged] = useState(false);
  const pledgeMissing = !override && !pledged;

  function toggle(lineId: string, on: boolean) {
    setSwap((prev) => {
      const next = { ...prev };
      if (on) next[lineId] = { toSizeId: "", reason: "" };
      else delete next[lineId];
      return next;
    });
  }
  function close() {
    setSwap({});
    setOverrideReason("");
    setPledged(false);
    onClose();
  }

  return (
    <Modal open={open} onClose={busy ? () => {} : close} title={override ? "Đổi size ngoài hạn" : "Yêu cầu đổi size"} maxWidthClass="max-w-3xl">
      <div className="space-y-4">
        {override ? (
          <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
            Các dòng dưới đây đã <strong>quá hạn đổi size</strong> — thư ký không tự đổi được nữa. Chỉ cho đổi khi có lý do
            chính đáng (nhân viên đi phép, áo còn tem / chưa mặc…). Áo hỏng, rách hay cần thêm áo thì HC nhập{" "}
            <strong>Cấp phát sinh</strong>, không đổi size.
          </p>
        ) : (
          <>
            <p className="text-sm text-muted">
              Tick người cần đổi, chọn <strong className="text-main">size mới</strong> và ghi lý do. Gửi áo cũ về
              Hành chính — P.HC nhận lại rồi gửi size mới.
            </p>
            {/* Điều kiện đổi của HC (29/10/2026). */}
            <div className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
              <p className="font-medium">Chỉ đổi khi:</p>
              <ul className="mt-0.5 list-disc space-y-0.5 pl-5">
                <li>Áo <strong>chưa giặt, chưa rách</strong>, còn như lúc nhận.</li>
                <li>Lý do là mặc chật, mặc rộng hoặc lỗi nhà sản xuất.</li>
              </ul>
            </div>
          </>
        )}

        <div className="max-h-[50vh] overflow-y-auto rounded-lg border border-border">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-app">
              <tr className="text-xs text-muted">
                <th className="w-10 px-3 py-2" />
                <th className="px-3 py-2 text-left font-medium">CBNV</th>
                <th className="px-3 py-2 text-left font-medium">Loại áo</th>
                <th className="px-3 py-2 text-center font-medium">SL</th>
                <th className="px-3 py-2 text-left font-medium">Size đang mặc</th>
                <th className="px-3 py-2 text-left font-medium">Đổi sang</th>
              </tr>
            </thead>
            <tbody>
              {lines.map((line) => {
                const groups = sizesOf(line.itemId);
                const current = line.actualSize ?? line.size;
                const s = swap[line.id];
                return (
                  <tr key={line.id} className={cn("border-t border-border/60 align-top", s && "bg-amber-50/60")}>
                    <td className="px-3 py-2">
                      <input
                        type="checkbox"
                        checked={!!s}
                        onChange={(e) => toggle(line.id, e.target.checked)}
                        aria-label={`Đổi size ${line.employeeName} — ${line.item.name}`}
                      />
                    </td>
                    <td className="px-3 py-2 text-main">
                      {line.employeeName}
                      {receivedNote?.(line.id) && <span className="block text-[11px] text-amber-700">{receivedNote(line.id)}</span>}
                    </td>
                    <td className="px-3 py-2 text-main">{line.item.name}</td>
                    <td className="px-3 py-2 text-center tabular-nums">{line.qtyIssued}</td>
                    <td className="px-3 py-2">{sizeText(current, line.itemId) ?? "—"}</td>
                    <td className="px-3 py-2">
                      {s ? (
                        <div className="space-y-1.5">
                          <div className="flex items-center gap-2">
                            <Repeat size={13} className="text-amber-700" />
                            <select
                              value={s.toSizeId}
                              onChange={(e) => setSwap((p) => ({ ...p, [line.id]: { ...s, toSizeId: e.target.value } }))}
                              className={cn(inputCls, !s.toSizeId && "border-amber-400")}
                              aria-label={`Size mới cho ${line.employeeName} — ${line.item.name}`}
                            >
                              <option value="">Size mới…</option>
                              <SizeOptions groups={groups} excludeId={current?.id} />
                            </select>
                          </div>
                          <input
                            value={s.reason}
                            onChange={(e) => setSwap((p) => ({ ...p, [line.id]: { ...s, reason: e.target.value } }))}
                            maxLength={300}
                            placeholder="Lý do, vd. chật ngực, lỗi đường may"
                            className={cn(inputCls, "w-full", !s.reason.trim() && "border-amber-400")}
                          />
                          {/* Lý do HC chấp nhận (29/10/2026) — bấm để điền nhanh, sửa thêm chi tiết được. */}
                          <div className="flex flex-wrap gap-1">
                            {REASONS.map((r) => (
                              <button
                                key={r}
                                type="button"
                                onClick={() => setSwap((p) => ({ ...p, [line.id]: { ...s, reason: r } }))}
                                className={cn(
                                  "rounded-full border px-2 py-0.5 text-[11px] transition-colors",
                                  s.reason === r ? "border-turquoise bg-turquoise/10 font-medium text-main" : "border-border text-muted hover:text-main",
                                )}
                              >
                                {r}
                              </button>
                            ))}
                          </div>
                        </div>
                      ) : (
                        <span className="text-xs text-muted">—</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {override && (
          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-muted">Lý do cho đổi ngoài hạn (bắt buộc — ghi vào nhật ký và mail)</span>
            <textarea
              value={overrideReason}
              onChange={(e) => setOverrideReason(e.target.value)}
              maxLength={500}
              rows={2}
              placeholder="vd. Nhân viên đi phép 6 tuần, áo còn nguyên tem"
              className={cn(inputCls, "w-full", overrideMissing && "border-amber-400")}
            />
          </label>
        )}

        {!override && (
          <div className="grid gap-2 rounded-lg border border-border bg-app/40 p-3 sm:grid-cols-2">
            <p className="text-xs font-medium text-muted sm:col-span-2">Gửi áo cũ về P.HC — phiếu nào, ngày nào (bắt buộc)</p>
            <label className="block">
              <span className="mb-1 block text-xs text-muted">Mã OM</span>
              <input value={returnOmCode} onChange={(e) => setReturnOmCode(e.target.value)} maxLength={40} placeholder="VD: OM-12345" className={cn(inputCls, "w-full", !returnOmCode.trim() && "border-amber-400")} />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs text-muted">Ngày gửi hàng về</span>
              <input type="date" value={returnShipDate} onChange={(e) => setReturnShipDate(e.target.value)} className={cn(inputCls, "w-full", !returnShipDate && "border-amber-400")} />
            </label>
          </div>
        )}

        {!override && (
          <label className="flex items-start gap-2 text-sm text-main">
            <input type="checkbox" checked={pledged} onChange={(e) => setPledged(e.target.checked)} className="mt-0.5" />
            Tôi xác nhận áo cần đổi chưa giặt, chưa rách.
          </label>
        )}

        <div className="flex justify-end gap-2">
          <Button variant="ghost" size="sm" disabled={busy} onClick={close}>Huỷ</Button>
          <Button
            size="sm"
            loading={busy}
            disabled={exchanges.length === 0 || incomplete || overrideMissing || pledgeMissing || returnMissing}
            onClick={() => onSubmit(exchanges, override ? overrideReason.trim() : undefined, override ? undefined : { returnOmCode: returnOmCode.trim(), returnShipDate })}
            title={
              exchanges.length === 0 ? "Tick ít nhất một dòng"
                : incomplete ? "Chọn size mới và ghi lý do cho dòng đã tick"
                  : overrideMissing ? "Ghi lý do cho đổi ngoài hạn (ít nhất 5 ký tự)"
                    : returnMissing ? "Nhập mã OM và ngày gửi áo cũ về P.HC"
                    : pledgeMissing ? "Tick xác nhận áo chưa giặt, chưa rách" : undefined
            }
          >
            {override ? "Đổi size ngoài hạn" : "Gửi yêu cầu đổi size"}{exchanges.length > 0 ? ` (${exchanges.length})` : ""}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
