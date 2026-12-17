/**
 * LỊCH SỬ GIAO HÀNG của yêu cầu (Thy 19/11/2026) — mọi lần có NGÀY GỬI + MÃ OM, của cả P.HC lẫn thư ký:
 *   ISSUE         P.HC cấp phát (mỗi đợt cấp)
 *   EXCHANGE_BACK thư ký gửi áo cũ về để đổi size
 *   EXCHANGE_NEW  P.HC gửi size mới
 *   RETURN        thư ký trả hàng về kho
 * Cột "Giao hàng" của danh sách lấy lần MỚI NHẤT (theo lúc ghi nhận), trang chi tiết hiện cả lịch sử.
 * Không lưu bảng riêng — suy từ đợt cấp / đổi size / trả kho đã có.
 */
import { prisma } from "../lib/prisma";

export type ShipmentKind = "ISSUE" | "EXCHANGE_BACK" | "EXCHANGE_NEW" | "RETURN";

export interface Shipment {
  kind: ShipmentKind;
  by: "HC" | "SECRETARY";
  /** Ngày gửi hàng người gửi nhập (không có thì null). */
  shipDate: Date | null;
  omCode: string | null;
  /** Lúc ghi nhận trên hệ thống — dùng để xếp thứ tự. */
  at: Date;
  quantity: number;
  /** "Trần Văn Khải — Thun nam M ×2" */
  items: string[];
}

const BY: Record<ShipmentKind, Shipment["by"]> = { ISSUE: "HC", EXCHANGE_BACK: "SECRETARY", EXCHANGE_NEW: "HC", RETURN: "SECRETARY" };
const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : "");

export async function loadShipments(requestIds: string[]): Promise<Map<string, Shipment[]>> {
  const out = new Map<string, Shipment[]>();
  if (requestIds.length === 0) return out;
  const lineSel = { uniformRequestId: true, employeeName: true, status: true, item: { select: { name: true } }, size: { select: { code: true } }, actualSize: { select: { code: true } } } as const;
  const inReq = { requestLine: { uniformRequestId: { in: requestIds } } };
  const [issues, exchanges, returns] = await Promise.all([
    prisma.uniformIssue.findMany({
      where: { ...inReq, quantity: { gt: 0 } },
      select: { quantity: true, issuedAt: true, omCode: true, deliveryDate: true, requestLine: { select: lineSel } },
    }),
    prisma.uniformSizeExchange.findMany({
      where: inReq,
      select: {
        quantity: true, status: true, fromSizeId: true, toSizeId: true, requestedAt: true, resolvedAt: true,
        omCode: true, deliveryDate: true, returnOmCode: true, returnShipDate: true, requestLine: { select: lineSel },
      },
    }),
    prisma.uniformHandback.findMany({
      where: { ...inReq, kind: "RETURN", status: { in: ["REQUESTED", "DONE"] } },
      select: { quantity: true, requestedAt: true, returnOmCode: true, returnShipDate: true, requestLine: { select: lineSel } },
    }),
  ]);
  const sizeIds = [...new Set(exchanges.flatMap((e) => [e.fromSizeId, e.toSizeId]).filter((x): x is string => !!x))];
  const sizeCode = new Map(
    sizeIds.length ? (await prisma.uniformSize.findMany({ where: { id: { in: sizeIds } }, select: { id: true, code: true } })).map((s) => [s.id, s.code]) : [],
  );

  // Gom theo (yêu cầu, loại, mã OM, ngày gửi): một lần bấm thường gồm nhiều dòng.
  const groups = new Map<string, Shipment & { requestId: string }>();
  const add = (requestId: string, kind: ShipmentKind, shipDate: Date | null, omCode: string | null, at: Date, quantity: number, item: string) => {
    const key = `${requestId}|${kind}|${omCode ?? ""}|${day(shipDate)}`;
    const g = groups.get(key);
    if (g) {
      if (at < g.at) g.at = at;
      g.quantity += quantity;
      g.items.push(item);
      return;
    }
    groups.set(key, { requestId, kind, by: BY[kind], shipDate, omCode, at, quantity, items: [item] });
  };
  type L = (typeof issues)[number]["requestLine"];
  const label = (l: L, size: string | null | undefined, qty: number) => `${l.employeeName} — ${l.item.name}${size ? ` ${size}` : ""} ×${qty}`;

  for (const i of issues) {
    const l = i.requestLine;
    // Dòng sau đó bị huỷ (hàng chưa đi, đã nhập lại kho) ⇒ vẫn ghi trong lịch sử nhưng không tính vào số đã gửi.
    const gone = l.status === "CANCELLED";
    add(l.uniformRequestId, "ISSUE", i.deliveryDate, i.omCode, i.issuedAt, gone ? 0 : i.quantity,
      `${label(l, l.actualSize?.code ?? l.size?.code, i.quantity)}${gone ? " (đã huỷ, nhập lại kho)" : ""}`);
  }
  for (const e of exchanges) {
    const l = e.requestLine;
    const from = e.fromSizeId ? sizeCode.get(e.fromSizeId) : null;
    const to = sizeCode.get(e.toSizeId);
    if (e.returnOmCode || e.returnShipDate) {
      add(l.uniformRequestId, "EXCHANGE_BACK", e.returnShipDate, e.returnOmCode, e.requestedAt, e.quantity,
        `${l.employeeName} — ${l.item.name}${from ? ` ${from}` : ""} ×${e.quantity} (đổi sang ${to ?? "?"})`);
    }
    if (e.status === "DONE") {
      add(l.uniformRequestId, "EXCHANGE_NEW", e.deliveryDate, e.omCode, e.resolvedAt ?? e.requestedAt, e.quantity, label(l, to, e.quantity));
    }
  }
  for (const r of returns) {
    if (!r.returnOmCode && !r.returnShipDate) continue;
    const l = r.requestLine;
    add(l.uniformRequestId, "RETURN", r.returnShipDate, r.returnOmCode, r.requestedAt, r.quantity, label(l, l.actualSize?.code ?? l.size?.code, r.quantity));
  }

  for (const { requestId, ...s } of groups.values()) out.set(requestId, [...(out.get(requestId) ?? []), s]);
  for (const list of out.values()) list.sort((a, b) => a.at.getTime() - b.at.getTime());
  return out;
}
