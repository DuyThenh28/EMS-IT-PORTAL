"use client";
import { cn } from "@/lib/utils";

type Variant = "primary" | "ghost" | "danger" | "secondary";
type Size = "sm" | "md" | "lg";

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  loading?: boolean;
}

const variants: Record<Variant, string> = {
  primary:
    "bg-turquoise text-navy font-semibold hover:bg-turquoise-dark hover:-translate-y-0.5 active:translate-y-0 active:scale-[0.98] shadow-[0_2px_8px_rgba(16,207,201,0.25)] hover:shadow-[0_6px_16px_rgba(16,207,201,0.35)]",
  ghost:
    "border border-border text-main hover:bg-muted/10 active:scale-[0.98]",
  danger:
    "bg-red-600 text-white hover:bg-red-700 active:scale-[0.98]",
  secondary:
    "bg-muted/10 text-main hover:bg-muted/20 active:scale-[0.98] border border-border",
};

const sizes: Record<Size, string> = {
  sm: "px-3 py-1.5 text-xs rounded-lg",
  md: "px-4 py-2 text-sm rounded-lg",
  lg: "px-6 py-3 text-base rounded-xl",
};

export function Button({
  variant = "primary",
  size = "md",
  loading,
  className,
  children,
  disabled,
  "aria-label": ariaLabel,
  ...props
}: ButtonProps) {
  const resolvedVariant = variants[variant] ? variant : "primary";
  const resolvedSize = sizes[size] ? size : "md";
  return (
    <button
      {...props}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      aria-label={loading ? "Đang xử lý" : ariaLabel}
      className={cn(
        "inline-flex items-center justify-center gap-2 transition-all duration-200 font-medium tracking-wide disabled:opacity-50 disabled:cursor-not-allowed select-none focus-visible:ring-2 focus-visible:ring-turquoise focus-visible:ring-offset-2 focus-visible:ring-offset-surface",
        variants[resolvedVariant],
        sizes[resolvedSize],
        className
      )}
    >
      {loading && (
        <>
          <span role="status" aria-live="polite" aria-atomic="true" className="sr-only">Đang xử lý</span>
          <svg aria-hidden="true" focusable="false" className="animate-spin h-3.5 w-3.5 flex-shrink-0" fill="none" viewBox="0 0 24 24">
            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
          </svg>
        </>
      )}
      {children}
    </button>
  );
}
