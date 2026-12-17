"use client";
/**
 * HC ĐÓNG yêu cầu (Thy 23/10/2026): đối chiếu file HC thấy yêu cầu không cần theo dõi tiếp thì đóng.
 * Khác Huỷ: món ĐÃ CẤP coi như đã nhận (HC xác nhận thay thư ký), món CHƯA CẤP dừng lại và trả
 * định mức cho nhân viên. Bắt buộc ghi lý do. API: POST /api/uniform/requests/:id/close.
 */
import { useState } from "react";
import { Lock } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";
import { confirmTicket } from "@/components/ui/confirm";
import { refreshUniformRequests, uniformMutate, useUniformMe } from "@/hooks/useUniform";
import type { UniformRequest } from "@/types/uniform";

const CLOSABLE = ["SUBMITTED", "IN_PROGRESS", "PARTIALLY_ISSUED", "COMPLETED"];
const inputCls = "w-full rounded-lg border border-border bg-app px-3 py-1.5 text-sm text-main placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-turquoise/40";

export function CloseRequestButton({ request, onClosed }: { request: UniformRequest; onClosed?: () => void }) {
  const { me } = useUniformMe();
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  if (!me?.isHc || !CLOSABLE.includes(request.status)) return null;

  const open = request.lines.filter((l) => !["RECEIVED", "REJECTED", "CANCELLED"].includes(l.status));
  const issued = open.filter((l) => l.qtyIssued > 0);
  const notIssued = open.filter((l) => l.qtyIssued === 0);
  const exchangePending = open.some((l) => l.status === "EXCHANGE_PENDING");

  async function close() {
    if (exchangePending) {
      toast("Yêu cầu còn món chờ đổi size — xử lý đổi size trước rồi mới đóng", "error");
      return;
    }
    let reason = "";
    const ok = await confirmTicket({
      title: `Đóng yêu cầu ${request.code}?`,
      body: (
        <div className="space-y-2 text-sm">
          {issued.length > 0 && <p>{issued.length} món đã cấp ⇒ ghi nhận <strong>đã nhận</strong> (HC xác nhận thay thư ký).</p>}
          {notIssued.length > 0 && <p>{notIssued.length} món chưa cấp ⇒ <strong>không cấp nữa</strong>, trả lại định mức cho nhân viên.</p>}
          <p className="text-muted">Không đổi tồn kho.</p>
          <textarea
            autoFocus
            rows={2}
            placeholder="Lý do đóng (bắt buộc), vd: đã phát theo file P.HC"
            onChange={(e) => { reason = e.target.value; }}
            className={inputCls}
          />
        </div>
      ),
      confirmLabel: "Đóng yêu cầu",
    });
    if (!ok) return;
    if (!reason.trim()) { toast("Đóng yêu cầu phải ghi lý do", "error"); return; }
    setBusy(true);
    try {
      await uniformMutate(`/api/uniform/requests/${request.id}/close`, { reason }, "POST", ok);
      toast(`Đã đóng yêu cầu ${request.code}`, "success");
      await refreshUniformRequests();
      onClosed?.();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Đóng yêu cầu thất bại", "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Button variant="ghost" size="sm" disabled={busy} onClick={close}>
      <Lock size={14} className="mr-1 inline" />
      Đóng yêu cầu
    </Button>
  );
}
