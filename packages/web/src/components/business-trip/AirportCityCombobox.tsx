"use client";
import React, { useState, useRef, useEffect, useMemo } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { ChevronDown, Check, MapPin, Plane, Sparkles, X } from "lucide-react";

export interface ComboboxOption {
  value: string;
  label: string; // e.g. "Sân bay Quốc tế Nội Bài (HAN)"
  subLabel?: string; // e.g. "Hà Nội, Việt Nam"
  isPreferred?: boolean;
  badge?: string; // e.g. "Đúng khu vực"
  iconType?: "airport" | "city" | "location";
}

interface AirportCityComboboxProps {
  value: string;
  onChange: (val: string) => void;
  options: ComboboxOption[];
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
  className?: string;
  id?: string;
  name?: string;
  dataTestId?: string;
}

function normalizeSearchText(str: string): string {
  return str
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase()
    .trim();
}

export function AirportCityCombobox({
  value,
  onChange,
  options,
  placeholder = "Chọn hoặc nhập địa điểm...",
  required = false,
  disabled = false,
  className = "",
  id,
  name,
  dataTestId,
}: AirportCityComboboxProps) {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  // Close on outside click
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setIsOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // Filter options based on user typing
  const filteredOptions = useMemo(() => {
    if (!value || value.trim() === "") {
      // Prioritize preferred items at top
      return [...options].sort((a, b) => {
        if (a.isPreferred && !b.isPreferred) return -1;
        if (!a.isPreferred && b.isPreferred) return 1;
        return 0;
      });
    }

    const query = value.toLowerCase().trim();
    const normQuery = normalizeSearchText(value);
    const matches = options.filter((opt) => {
      const matchVal =
        opt.value.toLowerCase().includes(query) ||
        normalizeSearchText(opt.value).includes(normQuery);
      const matchLabel =
        opt.label.toLowerCase().includes(query) ||
        normalizeSearchText(opt.label).includes(normQuery);
      const matchSub = opt.subLabel
        ? opt.subLabel.toLowerCase().includes(query) ||
          normalizeSearchText(opt.subLabel).includes(normQuery)
        : false;
      return matchVal || matchLabel || matchSub;
    });

    return matches.sort((a, b) => {
      if (a.isPreferred && !b.isPreferred) return -1;
      if (!a.isPreferred && b.isPreferred) return 1;
      return 0;
    });
  }, [options, value]);

  function handleSelect(optValue: string) {
    onChange(optValue);
    setIsOpen(false);
  }

  function handleClear(e: React.MouseEvent) {
    e.stopPropagation();
    onChange("");
    inputRef.current?.focus();
  }

  // ── Virtualization: chỉ render ~12 item khả dụng cho danh sách dài ────────
  const listRef = useRef<HTMLDivElement | null>(null);

  const virtualizer = useVirtualizer({
    count: filteredOptions.length,
    getScrollElement: () => listRef.current,
    estimateSize: () => 44,
    overscan: 6,
  });

  // Reset scroll về đầu khi danh sách thay đổi (đổi filter / vùng)
  useEffect(() => {
    virtualizer.scrollToOffset(0);
  }, [filteredOptions, virtualizer]);

  const virtualItems = virtualizer.getVirtualItems();

  return (
    <div ref={containerRef} className={`relative w-full ${className}`}>
      <div className="relative flex items-center">
        <input
          ref={inputRef}
          id={id}
          name={name}
          data-testid={dataTestId}
          type="text"
          required={required}
          disabled={disabled}
          spellCheck={false}
          autoComplete="off"
          value={value}
          onChange={(e) => {
            onChange(e.target.value);
            if (!isOpen) setIsOpen(true);
          }}
          onFocus={() => setIsOpen(true)}
          placeholder={placeholder}
          className="h-10 w-full pl-3 pr-8 bg-surface border border-border rounded-lg text-sm text-main placeholder:text-muted/60 focus:outline-none focus:ring-1 focus:ring-turquoise transition-colors"
        />

        <div className="absolute right-2 flex items-center gap-1 text-muted">
          {value && !disabled && (
            <button
              type="button"
              onClick={handleClear}
              tabIndex={-1}
              className="p-1 hover:text-main rounded-md hover:bg-app transition-colors"
              title="Xóa trắng"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              if (!disabled) {
                setIsOpen((prev) => !prev);
                inputRef.current?.focus();
              }
            }}
            tabIndex={-1}
            className="p-1 hover:text-main rounded-md transition-colors"
          >
            <ChevronDown
              className={`w-4 h-4 transition-transform duration-200 ${
                isOpen ? "rotate-180 text-turquoise" : ""
              }`}
            />
          </button>
        </div>
      </div>

      {/* DROPDOWN POPOVER */}
      {isOpen && !disabled && (
        <div
          ref={listRef}
          className="absolute z-50 left-0 right-0 mt-1.5 max-h-64 overflow-y-auto rounded-xl border border-border bg-surface shadow-xl divide-y divide-border/60 animate-in fade-in-50 zoom-in-95 duration-150"
        >
          {filteredOptions.length === 0 ? (
            <div className="p-3 text-center text-xs text-muted space-y-1">
              <div>Không tìm thấy địa điểm khớp với từ khóa.</div>
              <div className="text-[11px] text-turquoise font-medium">
                Bạn có thể giữ nguyên giá trị tự nhập ở trên để lưu.
              </div>
            </div>
          ) : (
            <div
              className="relative py-1"
              style={{ height: `${virtualizer.getTotalSize()}px` }}
            >
              {virtualItems.map((virtualRow) => {
                const opt = filteredOptions[virtualRow.index];
                if (!opt) return null;
                const isSelected = opt.value === value;
                return (
                  <div
                    key={`${opt.value}-${virtualRow.index}`}
                    className="absolute left-0 right-0 top-0"
                    style={{
                      height: `${virtualRow.size}px`,
                      transform: `translateY(${virtualRow.start}px)`,
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => handleSelect(opt.value)}
                      className={`w-full h-full px-3.5 py-2 text-left flex items-center justify-between gap-2.5 transition-colors border-b border-border/60 ${
                        isSelected
                          ? "bg-turquoise/10 text-turquoise font-bold"
                          : "hover:bg-app text-main"
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="p-1.5 rounded-lg bg-app shrink-0 text-muted">
                          {opt.iconType === "city" ? (
                            <MapPin className="w-3.5 h-3.5 text-amber-500" />
                          ) : opt.iconType === "location" ? (
                            <MapPin className="w-3.5 h-3.5 text-blue-500" />
                          ) : (
                            <Plane className="w-3.5 h-3.5 text-turquoise" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs font-semibold truncate leading-tight">
                            {opt.label}
                          </div>
                          {opt.subLabel && (
                            <div className="text-[11px] text-muted truncate mt-0.5">
                              {opt.subLabel}
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {opt.badge && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-teal-50 text-teal-800 border border-teal-700/20 dark:bg-teal-500/[0.12] dark:text-teal-300 dark:border-teal-400/25">
                            <Sparkles className="w-2.5 h-2.5" />
                            {opt.badge}
                          </span>
                        )}
                        {isSelected && (
                          <Check className="w-4 h-4 text-turquoise" />
                        )}
                      </div>
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

