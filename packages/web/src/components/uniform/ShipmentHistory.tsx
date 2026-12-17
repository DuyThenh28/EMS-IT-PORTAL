"use client";
/**
 * GIAO HÀNG (Thy 19/11/2026): mỗi lần gửi hàng có ngày + mã OM, của P.HC (cấp phát, gửi size mới) hoặc thư ký
 * (gửi áo đổi size, trả kho).
 *   - ShipmentCell: cột "Giao hàng" của danh sách = lần MỚI NHẤT + ai gửi; nhiều lần thì "Lần n" (tooltip đủ lịch sử).
 *   - ShipmentHistory: bảng lịch sử từng lần trên trang chi tiết yêu cầu.
 */
import { Truck } from "lucide-react";
import { cn } from "@/lib/utils";
import { SHIPMENT_BY_LABELS, SHIPMENT_KIND_LABELS, type UniformShipment } from "@/types/uniform";

/** Ngày gửi lưu 00:00 UTC của ngày người gửi chọn ⇒ hiện theo UTC cho khỏi lệch ngày. */
const viDay = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("vi-VN", { timeZone: "UTC" }) : "—");

export function ShipmentTag({ s, className }: { s: UniformShipment; className?: string }) {
  return (
    <span className={cn("whitespace-nowrap text-[11px] text-muted", className)}>
      {SHIPMENT_BY_LABELS[s.by]} · {SHIPMENT_KIND_LABELS[s.kind]}
    </span>
  );
}

export function ShipmentCell({ last, count }: { last: UniformShipment; count: number }) {
  return (
    <span className="block" title={count > 1 ? `${count} lần gửi — mở yêu cầu để xem lịch sử giao hàng` : undefined}>
      <span className="block text-main">{viDay(last.shipDate)}</span>
      <span className="block text-[11px] text-muted">{last.omCode ?? "chưa có mã OM"}</span>
      <span className="mt-1 flex items-center gap-1">
        <ShipmentTag s={last} />
        {count > 1 && <span className="text-[11px] text-muted">lần {count}</span>}
      </span>
    </span>
  );
}

export function ShipmentHistory({ shipments }: { shipments: UniformShipment[] }) {
  if (shipments.length === 0) return null;
  const list = [...shipments].reverse(); // mới nhất trên cùng
  return (
    <details id="giao-hang" className="group rounded-xl border border-border bg-surface" open={shipments.length > 1}>
      <summary className="flex cursor-pointer list-none items-center gap-2 px-5 py-3 text-sm [&::-webkit-details-marker]:hidden max-md:px-4">
        <Truck size={16} className="shrink-0 text-turquoise-dark" />
        <span className="font-semibold text-main">Lịch sử giao hàng</span>
        <span className="text-muted">· {shipments.length} lần</span>
        <span className="ml-auto text-xs text-muted group-open:hidden">Xem</span>
        <span className="ml-auto hidden text-xs text-muted group-open:inline">Thu gọn</span>
      </summary>
      {/* Máy tính: bảng; điện thoại: mỗi lần một khối (không vuốt ngang). */}
      <table className="w-full border-t border-border text-sm max-md:hidden">
        <thead>
          <tr className="text-left text-xs text-muted">
            <th className="px-5 py-2 font-medium">Lần</th>
            <th className="px-3 py-2 font-medium">Bên gửi</th>
            <th className="px-3 py-2 font-medium">Ngày gửi</th>
            <th className="px-3 py-2 font-medium">Mã OM</th>
            <th className="px-3 py-2 font-medium">Hàng gửi</th>
            <th className="px-5 py-2 text-right font-medium">Ghi nhận lúc</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {list.map((s, i) => (
            <tr key={`${s.kind}-${s.at}-${s.omCode}`} className="align-top">
              <td className="px-5 py-2.5 tabular-nums text-muted">{shipments.length - i}</td>
              <td className="px-3 py-2.5"><ShipmentTag s={s} /></td>
              <td className="px-3 py-2.5 whitespace-nowrap text-main">{viDay(s.shipDate)}</td>
              <td className="px-3 py-2.5 text-main">{s.omCode ?? "—"}</td>
              <td className="px-3 py-2.5 text-muted">
                {s.items.map((t) => <span key={t} className="block leading-snug">{t}</span>)}
              </td>
              <td className="px-5 py-2.5 whitespace-nowrap text-right text-xs text-muted">{new Date(s.at).toLocaleString("vi-VN", { dateStyle: "short", timeStyle: "short" })}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <ul className="divide-y divide-border border-t border-border md:hidden">
        {list.map((s, i) => (
          <li key={`${s.kind}-${s.at}-${s.omCode}`} className="space-y-1 px-4 py-3 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs tabular-nums text-muted">Lần {shipments.length - i}</span>
              <ShipmentTag s={s} />
            </div>
            <p className="text-main">{viDay(s.shipDate)} · {s.omCode ?? "chưa có mã OM"}</p>
            <div className="text-xs text-muted">{s.items.map((t) => <span key={t} className="block">{t}</span>)}</div>
          </li>
        ))}
      </ul>
    </details>
  );
}
