"use client";
/**
 * Ô chọn GÕ ĐỂ TÌM — thay <select> khi danh sách dài (vd ~140 đơn vị / công trường).
 *
 * <select> thường chỉ cuộn, không gõ lọc được; <datalist> lọc phân biệt dấu nên gõ
 * "giao thau" không ra "Giao Thầu Cơ Điện". Ô này lọc KHÔNG DẤU, chứa chuỗi ở bất kỳ
 * đâu, chọn bằng chuột hoặc ↑ ↓ Enter, Esc / bấm ra ngoài thì giữ lựa chọn cũ.
 * Giá trị chỉ là một trong `options` hoặc "" (= tất cả) — không nhận chữ gõ tự do,
 * vì bộ lọc phía API so khớp đúng tên.
 */
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { ChevronDown, X } from "lucide-react";
import { cn } from "@/lib/utils";

interface Props {
  value: string;
  onChange: (value: string) => void;
  options: string[];
  /** Nhãn của lựa chọn rỗng, vd "Tất cả đơn vị". */
  allLabel: string;
  placeholder?: string;
  ariaLabel?: string;
  className?: string;
}

const fold = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D").toLowerCase().trim();

export function SearchableSelect({ value, onChange, options, allLabel, placeholder = "Gõ để tìm…", ariaLabel, className }: Props) {
  const id = useId().replace(/:/g, "");
  const listId = `${id}-list`;
  const wrapRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);

  // Mục 0 luôn là "tất cả"; khi đang gõ thì chỉ hiện mục khớp.
  const items = useMemo(() => {
    const q = fold(query);
    const matched = q ? options.filter((o) => fold(o).includes(q)) : options;
    return [{ value: "", label: allLabel }, ...matched.map((o) => ({ value: o, label: o }))];
  }, [options, query, allLabel]);

  useEffect(() => setActive(query ? Math.min(1, items.length - 1) : 0), [query, items.length]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) close();
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  useEffect(() => {
    if (open) listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active, open]);

  function close() {
    setOpen(false);
    setQuery("");
  }
  function pick(v: string) {
    onChange(v);
    close();
    inputRef.current?.blur();
  }

  return (
    <div ref={wrapRef} className={cn("relative", className)}>
      <input
        ref={inputRef}
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open ? `${id}-opt-${active}` : undefined}
        aria-label={ariaLabel}
        autoComplete="off"
        // Đang mở: ô hiện chữ đang gõ (trống = xem hết). Đóng: hiện lựa chọn hiện tại.
        value={open ? query : value || allLabel}
        placeholder={open ? (value || placeholder) : undefined}
        onFocus={() => setOpen(true)}
        onClick={() => setOpen(true)}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setOpen(true);
            setActive((i) => Math.min(i + 1, items.length - 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActive((i) => Math.max(i - 1, 0));
          } else if (e.key === "Enter" && open) {
            e.preventDefault();
            const it = items[active];
            if (it) pick(it.value);
          } else if (e.key === "Escape") {
            close();
            inputRef.current?.blur();
          } else if (e.key === "Tab") {
            close();
          }
        }}
        className={cn(
          "w-full rounded-lg border border-border bg-app py-1.5 pl-2.5 pr-12 text-sm text-main placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-turquoise/40",
          !open && !value && "text-main",
        )}
      />
      {value && !open && (
        <button
          type="button"
          onClick={() => pick("")}
          aria-label={`Bỏ chọn — ${allLabel}`}
          title={allLabel}
          className="absolute right-7 top-1/2 -translate-y-1/2 rounded p-0.5 text-muted hover:bg-border/60 hover:text-main"
        >
          <X size={13} />
        </button>
      )}
      <ChevronDown size={15} className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-muted" />
      {open && (
        <ul
          ref={listRef}
          id={listId}
          role="listbox"
          className="absolute left-0 z-30 mt-1 max-h-72 w-full min-w-[240px] overflow-auto rounded-lg border border-border bg-surface py-1 text-sm shadow-lg"
        >
          {items.map((it, i) => (
            <li
              key={it.value || "__all__"}
              id={`${id}-opt-${i}`}
              data-index={i}
              role="option"
              aria-selected={it.value === value}
              onMouseDown={(e) => e.preventDefault()} // giữ focus ở ô gõ
              onClick={() => pick(it.value)}
              onMouseEnter={() => setActive(i)}
              className={cn(
                "cursor-pointer px-3 py-1.5 text-main",
                i === active && "bg-turquoise/10",
                it.value === value && "font-semibold",
                i === 0 && "text-muted",
              )}
            >
              {it.label}
            </li>
          ))}
          {items.length === 1 && <li className="px-3 py-1.5 text-xs text-muted">Không có đơn vị nào khớp “{query}”</li>}
        </ul>
      )}
    </div>
  );
}
