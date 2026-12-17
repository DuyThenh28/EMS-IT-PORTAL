"use client";
/**
 * HỎI XÁC NHẬN TRƯỚC MỌI THAO TÁC GHI (Thy 05/10/2026: "trước khi bấm gán hay bấm nút bất kỳ thì
 * phải hỏi người ta").
 *
 *   if (!(await confirmAction({ title: "Gán thư ký?", body: "…", confirmLabel: "Gán" }))) return;
 *
 * Gọi được ở BẤT KỲ đâu (kể cả ngoài component, vd trong uniformMutate) — <ConfirmHost /> gắn một
 * lần ở layout (portal) sẽ hiện hộp xác nhận bằng ConfirmDialog sẵn có của app.
 */
import { useEffect, useState } from "react";
import { ConfirmDialog } from "./ConfirmDialog";

export interface ConfirmSpec {
  title: string;
  /** Tóm tắt việc sắp làm — ai, cái gì, bao nhiêu. */
  body?: React.ReactNode;
  confirmLabel?: string;
  /** Nhãn nút bỏ qua — mặc định "Huỷ"; đổi khi nút xác nhận cũng có chữ "huỷ" (vd "Duyệt huỷ"). */
  cancelLabel?: string;
  tone?: "primary" | "danger";
  /** Hộp rộng cho tóm tắt dạng bảng. */
  wide?: boolean;
}

type Pending = ConfirmSpec & { resolve: (ok: boolean) => void };

/**
 * "Vé" chứng minh người dùng ĐÃ xác nhận — uniformMutate / uniformUpload bắt buộc nhận vé này, nên
 * không thể viết một nút ghi dữ liệu mà quên hỏi (kiểm tra kiểu báo lỗi).
 */
export type Confirmed = { readonly __confirmed: true };
const TICKET: Confirmed = Object.freeze({ __confirmed: true as const });
/** Cho chỗ ĐÃ có hộp xác nhận riêng (ConfirmDialog có ô lý do, modal tóm tắt…) — dùng sau khi người dùng bấm xác nhận ở đó. */
export const CONFIRMED_IN_DIALOG: Confirmed = TICKET;

/** Lệnh POST chỉ ĐỌC (vd phân tích file Excel để điền vào lưới), không ghi dữ liệu ⇒ không cần hỏi. */
export const READ_ONLY_CALL: Confirmed = TICKET;

/** Hỏi xác nhận; bấm xác nhận ⇒ trả vé, Huỷ ⇒ null. */
export async function confirmTicket(spec: ConfirmSpec): Promise<Confirmed | null> {
  return (await confirmAction(spec)) ? TICKET : null;
}

let show: ((p: Pending) => void) | null = null;

/** Hiện hộp xác nhận, trả true khi người dùng bấm xác nhận. Chưa gắn ConfirmHost ⇒ hỏi bằng window.confirm. */
export function confirmAction(spec: ConfirmSpec): Promise<boolean> {
  return new Promise((resolve) => {
    if (show) show({ ...spec, resolve });
    else resolve(typeof window !== "undefined" && window.confirm(spec.title));
  });
}

export function ConfirmHost() {
  const [pending, setPending] = useState<Pending | null>(null);
  useEffect(() => {
    show = (p) => setPending(p);
    return () => {
      show = null;
    };
  }, []);
  const close = (ok: boolean) => {
    pending?.resolve(ok);
    setPending(null);
  };
  return (
    <ConfirmDialog
      open={!!pending}
      title={pending?.title ?? ""}
      confirmLabel={pending?.confirmLabel ?? "Xác nhận"}
      cancelLabel={pending?.cancelLabel}
      tone={pending?.tone ?? "primary"}
      wide={pending?.wide}
      onConfirm={() => close(true)}
      onClose={() => close(false)}
    >
      {pending?.body}
    </ConfirmDialog>
  );
}
