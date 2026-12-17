"use client";
/**
 * Ô nhập mã OM có gợi ý các mã đã dùng gần đây.
 * Nhiều nhân viên chung một phiếu OM ⇒ HC chọn lại mã cũ thay vì gõ tay,
 * tránh gõ lệch một ký tự làm tách thành hai phiếu.
 */
import { useId } from "react";
import { cn } from "@/lib/utils";
import { useRecentOmCodes } from "@/hooks/useUniform";

interface Props {
  value: string;
  onChange: (value: string) => void;
  className?: string;
  placeholder?: string;
  ariaLabel?: string;
}

export function OmCodeInput({ value, onChange, className, placeholder = "OM-…", ariaLabel = "Mã OM" }: Props) {
  const listId = useId();
  const { omCodes } = useRecentOmCodes();

  return (
    <>
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={ariaLabel}
        list={listId}
        autoComplete="off"
        className={cn(
          "rounded-lg border border-border bg-app px-2 py-1.5 text-sm text-main placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-turquoise/40",
          className,
        )}
      />
      <datalist id={listId}>
        {omCodes.map((o) => (
          <option key={o.omCode} value={o.omCode}>
            {`đã dùng ${o.issueCount} lần`}
            {o.deliveryDate ? ` · gửi ${new Date(o.deliveryDate).toLocaleDateString("vi-VN")}` : ""}
          </option>
        ))}
      </datalist>
    </>
  );
}
