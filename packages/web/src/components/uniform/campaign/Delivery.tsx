"use client";
/**
 * THÔNG TIN GIAO NHẬN (Thy 10/11/2026) — thay ô địa chỉ gõ tự do.
 * Người nhận + SĐT + Tỉnh/Thành + Phường/Xã (danh mục hành chính mới: 34 tỉnh/thành, 2 cấp, từ 01/07/2025 —
 * /vn-address-2025.json, chỉ tải khi mở hộp) + số nhà/đường. Dùng ở Gửi HC và Xác nhận đã rà soát.
 */
import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { SearchableSelect } from "@/components/ui/SearchableSelect";
import { cn } from "@/lib/utils";
import { inputCls } from "./shared";

export interface Delivery { name: string; phone: string; province: string; ward: string; street: string }
export type DeliverySeed = { name?: string | null; email?: string | null; phone?: string | null; province?: string | null; ward?: string | null; street?: string | null } | null | undefined;

let cache: Promise<[string, string[]][]> | null = null;
/** Danh mục tỉnh → phường/xã (tải một lần, giữ trong bộ nhớ trình duyệt). */
function loadVnAddress() {
  cache ??= fetch("/vn-address-2025.json").then((r) => (r.ok ? r.json() : Promise.reject(new Error("Không tải được danh mục địa chính")))).catch((e) => { cache = null; throw e; });
  return cache;
}

/** Ô SĐT chặn ngay khi gõ/dán (Thy 19/11/2026): chỉ chữ số, tối đa 10 số; dạng +84 thì +84 + 9 số. Dán "0905.123.456" ⇒ "0905123456". */
const onlyPhone = (s: string) => {
  const t = s.replace(/[^\d+]/g, "");
  const digits = t.replace(/\+/g, "");
  return t.startsWith("+") ? "+" + digits.slice(0, 11) : digits.slice(0, 10);
};
const cleanPhone = (s: string) => s.replace(/[\s.()-]/g, "").replace(/^\+84/, "0");
const phoneOk = (s: string) => /^0\d{9}$/.test(cleanPhone(s));
/** Một dòng địa chỉ đầy đủ để xem lại. */
export const deliveryLine = (d: { deliveryStreet?: string | null; deliveryWard?: string | null; deliveryProvince?: string | null; deliveryAddress?: string | null }) =>
  d.deliveryProvince ? [d.deliveryStreet, d.deliveryWard, d.deliveryProvince].filter(Boolean).join(", ") : d.deliveryAddress ?? "";

export function DeliveryDialog({ open, title, confirmLabel, seed, busy, children, onConfirm, onClose }: {
  open: boolean; title: string; confirmLabel: string; seed: DeliverySeed; busy?: boolean; children?: React.ReactNode;
  onConfirm: (d: Delivery) => void; onClose: () => void;
}) {
  const [d, setD] = useState<Delivery>({ name: "", phone: "", province: "", ward: "", street: "" });
  const [touched, setTouched] = useState(false);
  const [data, setData] = useState<[string, string[]][] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (!open) return;
    setTouched(false);
    setD({ name: seed?.name ?? "", phone: seed?.phone ?? "", province: seed?.province ?? "", ward: seed?.ward ?? "", street: seed?.street ?? "" });
    loadVnAddress().then(setData, (e) => setErr(e.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const provinces = useMemo(() => (data ?? []).map(([p]) => p), [data]);
  const wards = useMemo(() => data?.find(([p]) => p === d.province)?.[1] ?? [], [data, d.province]);
  const set = (patch: Partial<Delivery>) => setD((x) => ({ ...x, ...patch }));
  const miss = {
    name: d.name.trim().length < 2,
    phone: !phoneOk(d.phone),
    province: !d.province,
    ward: !d.ward,
    street: d.street.trim().length < 2,
  };
  const bad = Object.values(miss).some(Boolean);
  const label = "text-xs font-medium text-muted";
  const errCls = (k: keyof typeof miss) => touched && miss[k] && "border-red-400 ring-1 ring-red-300";

  return (
    <Modal open={open} onClose={busy ? () => {} : onClose} title={title} maxWidthClass="w-[min(calc(100vw-2rem),40rem)]" centered>
      <form className="space-y-4 text-sm" onSubmit={(e) => { e.preventDefault(); setTouched(true); if (!bad && !busy) onConfirm({ ...d, phone: cleanPhone(d.phone), name: d.name.trim(), street: d.street.trim() }); }}>
        {children}
        <fieldset className="space-y-3 rounded-lg border border-border p-3">
          <legend className="px-1 text-sm font-semibold text-main">Thông tin người nhận</legend>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1"><span className={label}>Người nhận hàng</span>
              <input className={cn(inputCls, "w-full", errCls("name"))} value={d.name} onChange={(e) => set({ name: e.target.value })} placeholder="Họ và tên" autoComplete="name" maxLength={120} />
            </label>
            <label className="space-y-1"><span className={label}>Số điện thoại</span>
              <input className={cn(inputCls, "w-full", errCls("phone"))} value={d.phone} onChange={(e) => set({ phone: onlyPhone(e.target.value) })} placeholder="0901234567" type="tel" inputMode="tel" autoComplete="tel" maxLength={12} />
              {touched && miss.phone && <span className="text-xs text-red-600">10 số, bắt đầu bằng 0</span>}
            </label>
            {seed?.email && (
              <label className="space-y-1 sm:col-span-2"><span className={label}>Email thư ký</span>
                <input className={cn(inputCls, "w-full bg-app text-muted")} value={seed.email} readOnly aria-readonly tabIndex={-1} />
              </label>
            )}
            <div className="space-y-1"><span className={label}>Tỉnh / Thành phố</span>
              <SearchableSelect value={d.province} onChange={(v) => set({ province: v, ward: v === d.province ? d.ward : "" })} options={provinces} allLabel={data ? "Chọn tỉnh / thành…" : "Đang tải danh mục…"} ariaLabel="Tỉnh / Thành phố" className={cn("w-full", errCls("province"))} />
            </div>
            <div className="space-y-1"><span className={label}>Phường / Xã</span>
              <SearchableSelect value={d.ward} onChange={(v) => set({ ward: v })} options={wards} allLabel={d.province ? `Chọn phường / xã (${wards.length})…` : "Chọn tỉnh trước"} ariaLabel="Phường / Xã" className={cn("w-full", errCls("ward"), !d.province && "pointer-events-none opacity-60")} />
            </div>
          </div>
          <label className="block space-y-1"><span className={label}>Số nhà, tên đường / toà nhà, khu</span>
            <input className={cn(inputCls, "w-full", errCls("street"))} value={d.street} onChange={(e) => set({ street: e.target.value })} placeholder="Ví dụ: Lô B2, KĐT Vĩnh Điềm Trung, đường 23/10" autoComplete="street-address" maxLength={200} />
          </label>
          {err && <p className="text-xs text-red-600">{err}. Tải lại trang rồi thử lại.</p>}
          {d.province && d.ward && d.street.trim() && <p className="rounded-md bg-app px-2.5 py-1.5 text-xs text-muted">Địa chỉ: <span className="text-main">{[d.street.trim(), d.ward, d.province].join(", ")}</span></p>}
          <p className="text-[11px] text-muted">Theo danh mục hành chính mới (34 tỉnh/thành, không còn cấp quận/huyện) từ 01/07/2025.</p>
        </fieldset>
        {touched && bad && <p className="text-xs text-red-600">Điền đủ các ô có viền đỏ.</p>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" size="sm" onClick={onClose} disabled={busy}>Huỷ</Button>
          <Button type="submit" size="sm" loading={busy}>{confirmLabel}</Button>
        </div>
      </form>
    </Modal>
  );
}
