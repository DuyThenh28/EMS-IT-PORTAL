"use client";
/**
 * THANH CẤP THEO ĐỢT — dính đáy trang Yêu cầu đồng phục khi HC tick chọn yêu cầu.
 *
 * Thực tế HC gửi hàng theo CHUYẾN cho từng đơn vị: cả công trường chung một phiếu
 * OM, một ngày gửi (Excel "Tổng hợp đồng phục": APEC CASINO — 9 người — cùng
 * UNCHCM0011431). Lọc theo đơn vị → tick → nhập MỘT mã OM + MỘT ngày → cấp một lần
 * (một transaction phía API, POST /api/uniform/requests/issue-batch).
 *   - Yêu cầu chưa chốt: chọn cấp nghĩa là đồng ý — chốt theo đúng số đề xuất.
 *   - Kho trừ theo size THỰC CẤP; thiếu hàng thì khoá nút, API chặn lần nữa.
 */
import { useMemo, useState } from "react";
import { Package, Truck, X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { CONFIRMED_IN_DIALOG, confirmTicket } from "@/components/ui/confirm";
import { useToast } from "@/components/ui/Toast";
import { uniformMutate, useStockBalance } from "@/hooks/useUniform";
import { OmCodeInput } from "./OmCodeInput";
import { SiteCommanderList } from "./SiteCommanderList";
import type { IssueQueueRequest } from "@/types/uniform";

const todayIso = () => new Date().toISOString().slice(0, 10);

export function BatchIssueBar({
  selected,
  onClear,
  onDone,
}: {
  selected: IssueQueueRequest[];
  onClear: () => void;
  onDone: () => Promise<unknown> | void;
}) {
  const { toast } = useToast();
  const { balance, mutate: mutateBalance } = useStockBalance(selected.length > 0);
  const [omCode, setOmCode] = useState("");
  const [deliveryDate, setDeliveryDate] = useState(todayIso());
  const [busy, setBusy] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const places = [...new Set(selected.map((r) => r.place))];
  const qty = selected.reduce((s, r) => s + r.lines.reduce((x, l) => x + l.toIssue, 0), 0);

  // Kiểm tồn cho CẢ đợt theo size thực — cộng dồn nhiều người cùng món/size.
  const shortages = useMemo(() => {
    const onHand = new Map(balance.map((row) => [`${row.itemId}::${row.sizeId ?? "_"}`, row.quantity]));
    const need = new Map<string, { label: string; qty: number }>();
    for (const r of selected) {
      for (const l of r.lines) {
        const key = `${l.itemId}::${l.sizeId ?? "_"}`;
        const cur = need.get(key) ?? { label: `${l.itemName}${l.sizeCode ? ` ${l.sizeCode}` : ""}`, qty: 0 };
        cur.qty += l.toIssue;
        need.set(key, cur);
      }
    }
    return [...need.entries()]
      .map(([key, v]) => ({ ...v, onHand: onHand.get(key) ?? 0 }))
      .filter((v) => v.qty > v.onHand);
  }, [selected, balance]);

  if (selected.length === 0) return null;

  const pending = selected.filter((r) => r.needsApproval).length;
  const secretaries = [...new Set(selected.map((r) => r.secretaryName ?? "—"))];
  const commanders = [
    ...new Map(selected.filter((r) => r.placeOrgId).map((r) => [r.placeOrgId!, { place: r.place, c: r.commander }])).values(),
  ];

  function askConfirm() {
    if (!omCode.trim()) return toast("Nhập mã OM của chuyến hàng", "error");
    setConfirmOpen(true);
  }

  /** Gọi từ nút "Cấp" trong ConfirmDialog tóm tắt ⇒ đã xác nhận. */
  async function submit() {
    setBusy(true);
    try {
      const res = (await uniformMutate("/api/uniform/requests/issue-batch", {
        requestIds: selected.map((r) => r.id),
        omCode: omCode.trim(),
        deliveryDate,
      }, "POST", CONFIRMED_IN_DIALOG)) as unknown as { data?: { requestCount: number }; notified?: number };
      toast(
        `Đã cấp ${res?.data?.requestCount ?? selected.length} yêu cầu · OM ${omCode.trim()} · đã báo ${res?.notified ?? 0} thư ký`,
        "success",
      );
      setOmCode("");
      setConfirmOpen(false);
      onClear();
      await Promise.all([onDone(), mutateBalance()]);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Không cấp được đợt này", "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="sticky bottom-0 z-30 -mx-6 border-t border-border bg-surface/95 px-6 py-3 shadow-panel backdrop-blur">
        <div className="flex flex-wrap items-end gap-4">
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-1.5 text-sm font-medium text-main">
              <Package size={15} /> Cấp theo đợt: {selected.length} yêu cầu · {qty} món
              <button type="button" onClick={onClear} className="ml-1 text-muted hover:text-main" aria-label="Bỏ chọn">
                <X size={14} />
              </button>
            </p>
            <p className="text-xs text-muted">
              Đơn vị: {places.join(", ")}
              {places.length > 1 && <span className="text-amber-700"> · đang gộp {places.length} đơn vị vào một phiếu OM</span>}
            </p>
            {shortages.length > 0 && (
              <p className="mt-1 text-xs text-red-700">
                Thiếu hàng: {shortages.map((s) => `${s.label} cần ${s.qty}, tồn ${s.onHand}`).join(" · ")}
              </p>
            )}
            <SiteCommanderList selected={selected} onSaved={onDone} />
          </div>
          <label className="flex flex-col gap-1">
            <span className="text-[11px] font-medium uppercase tracking-wide text-muted">Ngày gửi hàng</span>
            <input
              type="date"
              value={deliveryDate}
              onChange={(e) => setDeliveryDate(e.target.value)}
              className="rounded-lg border border-border bg-app px-2 py-1.5 text-sm text-main focus:outline-none focus:ring-2 focus:ring-turquoise/40"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-[11px] font-medium uppercase tracking-wide text-muted">Mã OM</span>
            <OmCodeInput value={omCode} onChange={setOmCode} className="w-44" />
          </label>
          <Button loading={busy} disabled={busy || shortages.length > 0 || !omCode.trim() || !deliveryDate} onClick={askConfirm}>
            <Truck size={15} className="mr-1.5 inline" />
            {selected.some((r) => r.needsApproval) ? "Chốt & cấp phát đợt này" : "Cấp phát đợt này"}
          </Button>
        </div>

      </div>
      <ConfirmDialog
        open={confirmOpen}
        title="Xác nhận cấp phát đợt này"
        confirmLabel={pending ? "Chốt & cấp phát" : "Cấp phát"}
        busy={busy}
        onConfirm={submit}
        onClose={() => setConfirmOpen(false)}
      >
        <dl className="grid grid-cols-[8.5rem_1fr] gap-x-3 gap-y-2 text-sm">
          <dt className="text-muted">Mã OM</dt>
          <dd className="font-semibold">{omCode.trim()}</dd>
          <dt className="text-muted">Ngày gửi hàng</dt>
          <dd>{deliveryDate ? new Date(deliveryDate).toLocaleDateString("vi-VN") : "—"}</dd>
          <dt className="text-muted">Số lượng</dt>
          <dd>{selected.length} yêu cầu · {qty} món</dd>
          <dt className="text-muted">Đơn vị</dt>
          <dd>{places.join(", ")}</dd>
          <dt className="text-muted">Gửi mail cho</dt>
          <dd>{secretaries.join(", ")}</dd>
          <dt className="text-muted">CC</dt>
          <dd className="space-y-0.5">
            <p>Người nhận áo trong đợt</p>
            {commanders.map(({ place, c }) => (
              <p key={place}>
                {c?.email
                  ? <>{c.name ?? c.email} <span className="text-muted">· CHT {place}</span></>
                  : <span className="text-amber-700">Chưa có chỉ huy trưởng {place}</span>}
              </p>
            ))}
          </dd>
        </dl>
        <p className="mt-3 text-xs text-muted">
          Kho sẽ trừ ngay theo size thực cấp. Thư ký nhận một mail liệt kê mọi nhân viên của mình trong phiếu này.
        </p>
        {pending > 0 && (
          <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
            {pending} yêu cầu chưa chốt sẽ được chốt theo đúng số thư ký đề xuất.
          </p>
        )}
      </ConfirmDialog>
    </>
  );
}
