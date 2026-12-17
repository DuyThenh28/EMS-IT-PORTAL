"use client";
import { useState, useRef, useEffect } from "react";
import { ChevronDown, Check, X } from "lucide-react";
import { cn } from "@/lib/utils";

export interface MultiSelectOption {
  label: string;
  value: string;
}

interface MultiSelectFilterProps {
  label: string;
  options: MultiSelectOption[];
  selectedValues: string[];
  onChange: (values: string[]) => void;
  className?: string;
  /** Chữ hiện khi chưa chọn gì (mặc định "Tất cả"). */
  allLabel?: string;
  /** Điện thoại: nhãn nằm trên, nút rộng hết ô — khớp các ô lọc khác trong lưới. */
  stacked?: boolean;
}

export function MultiSelectFilter({
  label,
  options,
  selectedValues,
  onChange,
  className,
  allLabel = "Tất cả",
  stacked = false,
}: MultiSelectFilterProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    if (open) {
      document.addEventListener("mousedown", handleClickOutside);
    }
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, [open]);

  const toggleOption = (val: string) => {
    if (selectedValues.includes(val)) {
      onChange(selectedValues.filter((v) => v !== val));
    } else {
      onChange([...selectedValues, val]);
    }
  };

  const clearAll = (e: React.MouseEvent) => {
    e.stopPropagation();
    onChange([]);
  };

  const getDisplayText = () => {
    if (selectedValues.length === 0) return allLabel;
    if (selectedValues.length === 1) {
      const opt = options.find((o) => o.value === selectedValues[0]);
      return opt ? opt.label : selectedValues[0];
    }
    // Ít lựa chọn ⇒ ghi thẳng tên (vd "FY2026, FY2027") thay vì "Đã chọn 2".
    if (selectedValues.length <= 3) {
      return selectedValues.map((v) => options.find((o) => o.value === v)?.label ?? v).join(", ");
    }
    return `Đã chọn ${selectedValues.length}`;
  };

  return (
    <div ref={containerRef} className={cn("relative inline-block text-[12px]", className)}>
      <div className={cn("flex items-center gap-1.5", stacked && "max-md:flex-col max-md:items-stretch max-md:gap-1")}>
        <span className={cn("text-muted font-medium select-none", stacked && "max-md:font-normal")}>{label}<span className={stacked ? "max-md:hidden" : ""}>:</span></span>
        <button
          type="button"
          onClick={() => setOpen((prev) => !prev)}
          className={cn(
            "flex items-center gap-1.5 border border-border rounded-md px-2.5 py-1 bg-surface text-main",
            stacked && "max-md:h-[34px] max-md:w-full max-md:rounded-lg max-md:bg-app max-md:text-sm max-md:justify-between",
            " focus:outline-none focus:ring-2 focus:ring-[#10CFC9] cursor-pointer transition-colors dark:bg-slate-800",
            selectedValues.length > 0 && "border-[#10CFC9]/60 bg-[#10CFC9]/5 text-teal-700 dark:text-teal-300 font-medium"
          )}
        >
          <span className="truncate max-w-[130px]">{getDisplayText()}</span>
          {selectedValues.length > 0 && (
            <span
              role="button"
              tabIndex={0}
              onClick={clearAll}
              onKeyDown={(e) => e.key === "Enter" && clearAll(e as any)}
              className="p-0.5 rounded-full hover:bg-slate-200 dark:hover:bg-slate-700 text-muted hover:text-red-500 transition-colors"
              title="Bỏ lọc"
            >
              <X size={11} />
            </span>
          )}
          <ChevronDown size={12} className={cn("transition-transform text-muted", open && "rotate-180")} />
        </button>
      </div>

      {open && (
        <div className="absolute right-0 top-full mt-1 z-50 w-48 rounded-lg bg-surface dark:bg-slate-800 border border-border shadow-xl py-1 px-1 text-xs">
          <div className="flex items-center justify-between px-2 py-1.5 border-b border-border/60 mb-1">
            <span className="font-semibold text-muted text-[11px]">Lọc {label.toLowerCase()}</span>
            {selectedValues.length > 0 ? (
              <button
                type="button"
                onClick={() => onChange([])}
                className="text-[11px] text-turquoise hover:underline font-medium"
              >
                Bỏ chọn
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onChange(options.map((o) => o.value))}
                className="text-[11px] text-turquoise hover:underline font-medium"
              >
                Chọn tất cả
              </button>
            )}
          </div>
          <div className="max-h-56 overflow-y-auto space-y-0.5">
            {options.map((opt) => {
              const isChecked = selectedValues.includes(opt.value);
              return (
                <label
                  key={opt.value}
                  className={cn(
                    "flex items-center justify-between px-2.5 py-1.5 rounded-md cursor-pointer transition-colors hover:bg-app/70 dark:hover:bg-slate-700/60",
                    isChecked && "bg-[#10CFC9]/10 text-teal-700 dark:text-teal-300 font-medium"
                  )}
                >
                  <span className="truncate">{opt.label}</span>
                  <input
                    type="checkbox"
                    checked={isChecked}
                    onChange={() => toggleOption(opt.value)}
                    className="sr-only"
                  />
                  <span
                    className={cn(
                      "w-4 h-4 rounded border flex items-center justify-center transition-colors shrink-0 ml-2",
                      isChecked
                        ? "bg-[#10CFC9] border-[#10CFC9] text-navy"
                        : "border-border bg-surface dark:bg-slate-900"
                    )}
                  >
                    {isChecked && <Check size={11} strokeWidth={3} />}
                  </span>
                </label>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
