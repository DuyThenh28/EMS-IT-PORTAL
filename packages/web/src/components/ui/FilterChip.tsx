import { cn } from "@/lib/utils";

interface FilterChipProps {
  label: string;
  active: boolean;
  variant?: "navy" | "turquoise";
  onClick: () => void;
}

export function FilterChip({ label, active, variant = "navy", onClick }: FilterChipProps) {
  const activeClass =
    variant === "turquoise"
      ? "bg-turquoise text-navy shadow-[0_1px_4px_rgba(16,207,201,0.3)]"
      : "bg-navy text-white shadow-[0_1px_4px_rgba(22,49,94,0.25)] dark:bg-turquoise dark:text-navy";

  return (
    <button
      onClick={onClick}
      className={cn(
        "px-2.5 py-1 rounded-md text-xs font-medium transition-all duration-150 active:scale-[0.97]",
        active
          ? activeClass
          : "bg-app dark:bg-slate-700 text-muted dark:text-muted hover:bg-app dark:hover:bg-slate-600"
      )}
    >
      {label}
    </button>
  );
}
