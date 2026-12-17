"use client";
/**
 * CHỜ TRẢ KHO / CHUYỂN NGƯỜI — trên trang chi tiết yêu cầu (02/11/2026).
 *
 * Mở từ tab "Trả kho / chuyển" của HC (…#tra-kho). Mỗi lần thư ký gửi (cùng người, cùng cách, cùng
 * người nhận) = một khối: từng món, size, số trả / chuyển, lý do, lúc báo, cam kết chưa giặt còn tag.
 * HC: [Đã nhận lại — nhập kho] / [Duyệt chuyển] cho cả khối, hoặc [Từ chối] kèm lý do.
 * Thư ký: chỉ xem đang chờ HC xử lý gì.
 */
import { useMemo, useState } from "react";
import { PackageOpen } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";
import { confirmTicket } from "@/components/ui/confirm";
import { uniformMutate } from "@/hooks/useUniform";
import { HandbackSummary } from "@/components/uniform/HandbackSummary";
import { NO_CODE_LABEL, type UniformHandback, type UniformRequestLine } from "@/types/uniform";

type Row = { hb: UniformHandback; line: UniformRequestLine };
type Group = { key: string; head: Row; rows: Row[] };

const sizeOf = (l: UniformRequestLine) => l.actualSize?.code ?? l.size?.code ?? null;
const itemNameOf = (l: UniformRequestLine) =>
  l.actualSize?.item && l.actualSize.itemId !== l.itemId ? l.actualSize.item.name : l.item.name;
const fmt = (iso: string) => new Date(iso).toLocaleString("vi-VN", { dateStyle: "short", timeStyle: "short" });

export function HandbackPanel({
  lines,
  isHc,
  onHandOf,
  onChanged,
}: {
  lines: UniformRequestLine[];
  /** HC xử lý được; Trưởng phòng HC / thư ký chỉ xem. */
  isHc: boolean;
  /** Tồn kho hiện tại của món + size — HC thấy trước khi nhập lại. */
  onHandOf: (itemId: string, sizeId: string | null) => number;
  onChanged: () => void;
}) {
  const { toast } = useToast();
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState<string | null>(null);
  const [reason, setReason] = useState("");

  const groups = useMemo(() => {
    const map = new Map<string, Group>();
    for (const line of lines) {
      for (const hb of line.handbacks ?? []) {
        if (hb.status !== "REQUESTED") continue;
        const key = [line.employeeKey, hb.kind, hb.toEmployeeKey ?? "", hb.reason].join("|");
        const row = { hb, line };
        const g = map.get(key);
        if (g) g.rows.push(row);
        else map.set(key, { key, head: row, rows: [row] });
      }
    }
    return [...map.values()];
  }, [lines]);

  if (groups.length === 0) return null;
  const total = groups.reduce((s, g) => s + g.rows.length, 0);

  async function resolve(g: Group, action: "DONE" | "REJECT") {
    const { hb, line } = g.head;
    const transfer = hb.kind === "TRANSFER";
    const summary = (checks: string[] | undefined, effects: string[], rejectReason?: string) => (
      <HandbackSummary
        from={{ name: line.employeeName, code: line.employeeCode ?? null }}
        to={transfer ? { name: hb.toEmployeeName ?? "—", code: hb.toEmployeeCode } : null}
        rows={g.rows.map((r) => ({ itemName: itemNameOf(r.line), size: sizeOf(r.line), quantity: r.hb.quantity }))}
        reason={rejectReason ?? hb.reason}
        checks={checks}
        effects={effects}
      />
    );
    const ok = await confirmTicket(
      action === "REJECT"
        ? {
            title: transfer ? "Từ chối chuyển đồ?" : "Từ chối trả kho?",
            body: summary(undefined, [`Số đã nhận của ${line.employeeName} giữ nguyên.`, "Thư ký thấy lý do từ chối trên yêu cầu."], reason.trim()),
            confirmLabel: "Từ chối",
            tone: "danger",
            wide: true,
          }
        : transfer
          ? {
              title: "Duyệt chuyển đồ?",
              body: summary(
                ["Chuyển cho nhân viên khác cùng phạm vi, còn định mức món này."],
                [
                  `${hb.toEmployeeName} được tính đã nhận các món trên — không bị cấp trùng.`,
                  `Số đã nhận của ${line.employeeName} giảm tương ứng.`,
                  "Kho không đổi — hàng không qua kho.",
                ],
              ),
              confirmLabel: "Duyệt chuyển",
              wide: true,
            }
          : {
              title: "Xác nhận đã nhận lại hàng?",
              body: summary(
                ["Đã cầm hàng trong tay, đủ số lượng.", "Đồ chưa giặt, còn nguyên tag."],
                ["Kho cộng lại các món trên, đúng size — tự lập phiếu Nhận lại (PNL).", `Số đã nhận của ${line.employeeName} giảm tương ứng.`],
              ),
              confirmLabel: "Nhập kho",
              wide: true,
            },
    );
    if (!ok) return;
    setBusyKey(g.key);
    try {
      // Cả bộ một lệnh — server xử lý lần lượt rồi gửi MỘT mail báo thư ký.
      const ids = g.rows.map((r) => r.hb.id);
      const res = await uniformMutate<{ done: string[]; document: { id: string; code: string } | null; notification: { sent: boolean; to: string | null; reason?: string } | null }>(
        "/api/uniform/requests/handbacks/resolve",
        action === "REJECT" ? { action, ids, reason: reason.trim() } : { action, ids },
        "POST",
        ok,
      );
      const msg = action === "REJECT" ? "Đã từ chối" : hb.kind === "RETURN" ? `Đã nhập lại kho ${res.done.length} món${res.document ? ` · phiếu ${res.document.code}` : ""}` : `Đã duyệt chuyển ${res.done.length} món`;
      const mail = res.notification;
      if (mail && !mail.sent) toast(`${msg}. CHƯA gửi được email báo thư ký: ${mail.reason ?? "không rõ lý do"}`, "error");
      else toast(mail?.to ? `${msg} · email đã gửi tới ${mail.to}` : msg, "success");
      setRejecting(null);
      setReason("");
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), "error");
    } finally {
      setBusyKey(null);
      onChanged();
    }
  }

  return (
    <section id="tra-kho" className="scroll-mt-20 overflow-hidden rounded-xl border border-cyan-300 bg-cyan-50/40">
      <div className="flex flex-wrap items-center gap-2 border-b border-cyan-200 px-5 py-3">
        <PackageOpen size={15} className="text-cyan-700" />
        <h2 className="text-sm font-semibold text-cyan-900">Chờ trả kho / chuyển ({total} món)</h2>
        {/* Bỏ hai câu nhắc (Thy 18/11/2026): "Chỉ nhận đồ chưa giặt…" và "Trả kho thì gửi hàng về Hành chính." */}
        {!isHc && <span className="text-xs text-cyan-800">Đang chờ Hành chính xử lý.</span>}
      </div>
      <div className="divide-y divide-cyan-200/70">
        {groups.map((g) => {
          const { hb, line } = g.head;
          const transfer = hb.kind === "TRANSFER";
          return (
            <div key={g.key} className="space-y-3 px-5 py-4">
              <div className="flex flex-wrap items-start gap-x-4 gap-y-1">
                <div className="min-w-[260px] flex-1">
                  <p className="text-sm">
                    <span className="mr-1.5 rounded-md bg-white px-1.5 py-0.5 text-xs font-semibold text-cyan-800 ring-1 ring-cyan-200">
                      {transfer ? "Chuyển người" : "Trả kho"}
                    </span>
                    <span className="font-semibold text-main">{line.employeeName}</span>
                    <span className="text-xs text-muted"> {line.employeeCode ?? NO_CODE_LABEL}</span>
                    {transfer && (
                      <>
                        <span className="text-muted"> → </span>
                        <span className="font-semibold text-main">{hb.toEmployeeName}</span>
                        <span className="text-xs text-muted"> {hb.toEmployeeCode ?? NO_CODE_LABEL}</span>
                      </>
                    )}
                  </p>
                  <p className="mt-1 text-xs text-muted">
                    {/* Bỏ "thư ký xác nhận chưa giặt, còn nguyên tag" (Thy 18/11/2026) — hộp trả kho không còn ô Tình trạng đồ. */}
                    Lý do: <span className="text-main">{hb.reason}</span> · báo lúc {fmt(hb.requestedAt)}
                  </p>
                  {transfer && (
                    <p className="mt-0.5 text-xs text-muted">Hàng không qua kho — thư ký giao thẳng cho người nhận.</p>
                  )}
                  {!transfer && hb.returnOmCode && (
                    <p className="mt-0.5 text-xs">
                      Thư ký gửi hàng về: <strong className="text-main">{hb.returnShipDate ? hb.returnShipDate.slice(0, 10).split("-").reverse().join("/") : "—"}</strong> · OM{" "}
                      <strong className="text-main">{hb.returnOmCode}</strong>
                    </p>
                  )}
                </div>
                {isHc && (
                  <div className="flex gap-1.5">
                    <Button size="sm" loading={busyKey === g.key && rejecting !== g.key} disabled={!!busyKey} onClick={() => resolve(g, "DONE")}>
                      {transfer ? "Duyệt chuyển" : "Đã nhận lại — nhập kho"}
                    </Button>
                    <Button size="sm" variant="ghost" disabled={!!busyKey} onClick={() => { setRejecting(rejecting === g.key ? null : g.key); setReason(""); }}>
                      Từ chối
                    </Button>
                  </div>
                )}
              </div>

              <div className="overflow-hidden rounded-lg border border-cyan-200 bg-surface">
                <table className="w-full text-sm">
                  <thead className="bg-app">
                    <tr className="text-xs text-muted">
                      <th className="px-3 py-2 text-left font-medium">Loại áo / vật phẩm</th>
                      <th className="px-3 py-2 text-left font-medium">Size</th>
                      <th className="px-3 py-2 text-right font-medium">Đã nhận</th>
                      <th className="px-3 py-2 text-right font-medium">{transfer ? "Chuyển" : "Trả kho"}</th>
                      {isHc && !transfer && <th className="px-3 py-2 text-right font-medium">Tồn kho hiện tại</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {g.rows.map(({ hb: h, line: l }) => (
                      <tr key={h.id} className="border-t border-border">
                        <td className="px-3 py-2 text-main">{itemNameOf(l)}</td>
                        <td className="px-3 py-2">{sizeOf(l) ?? "—"}</td>
                        <td className="px-3 py-2 text-right tabular-nums text-muted">{l.qtyIssued}</td>
                        <td className="px-3 py-2 text-right font-semibold tabular-nums text-cyan-800">{h.quantity}</td>
                        {isHc && !transfer && (
                          <td className="px-3 py-2 text-right tabular-nums text-muted">
                            {onHandOf(l.actualSize?.itemId ?? l.itemId, l.actualSize?.id ?? l.size?.id ?? null)}
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {rejecting === g.key && (
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    autoFocus
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    maxLength={500}
                    placeholder="Lý do từ chối — vd. áo đã giặt, mất tag"
                    className="min-w-[16rem] flex-1 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-sm text-main focus:outline-none focus:ring-2 focus:ring-turquoise/40"
                  />
                  <Button size="sm" variant="danger" loading={busyKey === g.key} disabled={!reason.trim()} onClick={() => resolve(g, "REJECT")}>
                    Xác nhận từ chối
                  </Button>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
