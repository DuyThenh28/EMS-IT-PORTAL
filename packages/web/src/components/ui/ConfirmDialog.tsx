"use client";
/**
 * Hộp thoại xác nhận thay cho window.confirm / window.prompt — cùng giao diện với
 * app, cho hiện tóm tắt rõ ràng trước khi bấm, và (tuỳ chọn) ô nhập lý do.
 */
import { useEffect, useState } from "react";
import { Modal } from "./Modal";
import { Button } from "./Button";

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  children?: React.ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: "primary" | "danger";
  busy?: boolean;
  /** Hộp rộng — cho tóm tắt dạng bảng (vd chốt số lượng từng dòng). */
  wide?: boolean;
  /** Có thì hiện ô nhập lý do (bắt buộc nhập mới bấm được xác nhận). */
  reason?: { label: string; placeholder?: string; maxLength?: number; /** Điền sẵn khi mở (vd địa chỉ lần trước). */ initial?: string; rows?: number };
  onConfirm: (reason?: string) => void;
  onClose: () => void;
}

export function ConfirmDialog({
  open,
  title,
  children,
  confirmLabel = "Xác nhận",
  cancelLabel = "Huỷ",
  tone = "primary",
  busy = false,
  wide = false,
  reason,
  onConfirm,
  onClose,
}: ConfirmDialogProps) {
  const [text, setText] = useState("");
  useEffect(() => {
    if (open) setText(reason?.initial ?? "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const blocked = !!reason && !text.trim();

  return (
    <Modal open={open} onClose={busy ? () => {} : onClose} title={title} maxWidthClass={wide ? "w-[min(calc(100vw-2rem),46rem)]" : "w-[min(calc(100vw-2rem),32rem)]"} centered>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!blocked && !busy) onConfirm(reason ? text.trim() : undefined);
        }}
        className="space-y-4"
      >
        {children && <div className="text-sm text-main">{children}</div>}
        {reason && (
          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-muted">{reason.label}</span>
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={reason.placeholder}
              maxLength={reason.maxLength}
              rows={reason.rows ?? 3}
              className="rounded-lg border border-border bg-app px-3 py-2 text-sm text-main placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-turquoise/40"
            />
          </label>
        )}
        <div className="flex justify-end gap-2 pt-1">
          <Button type="button" variant="ghost" size="sm" onClick={onClose} disabled={busy}>
            {cancelLabel}
          </Button>
          <Button type="submit" variant={tone} size="sm" loading={busy} disabled={blocked}>
            {confirmLabel}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
