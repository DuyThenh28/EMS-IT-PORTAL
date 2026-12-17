"use client";
/**
 * Gắn nhãn cột cho bảng `m-cards` (Thy 05/11/2026 — đồng phục trên điện thoại).
 * Dưới 768px mỗi dòng bảng thành một thẻ (globals.css); ô cần biết mình là cột nào ⇒ chép chữ của <th>
 * cùng vị trí (tính cả colSpan) vào data-label. Ô đã có data-label, ô `m-full` / `m-hide` thì để nguyên.
 * Một chỗ cho mọi bảng: bảng mới chỉ cần thêm class `m-cards`.
 */
import { useEffect } from "react";

function apply() {
  document.querySelectorAll<HTMLTableElement>("table.m-cards").forEach((t) => {
    const heads: string[] = [];
    t.querySelectorAll<HTMLTableCellElement>(":scope > thead > tr:last-child > th").forEach((th) => {
      const text = (th.textContent ?? "").replace(/\s+/g, " ").trim();
      for (let i = 0; i < (th.colSpan || 1); i++) heads.push(text);
    });
    t.querySelectorAll<HTMLTableRowElement>(":scope > tbody > tr").forEach((tr) => {
      let i = 0;
      for (const cell of Array.from(tr.children) as HTMLTableCellElement[]) {
        const label = heads[i];
        i += cell.colSpan || 1;
        if (!label || cell.hasAttribute("data-label") || cell.classList.contains("m-full") || cell.classList.contains("m-hide") || cell.classList.contains("m-corner")) continue;
        if ((cell.colSpan || 1) > 1) continue; // ô gộp nhiều cột (vd "Không nhận") — không gán nhãn một cột
        cell.setAttribute("data-label", label);
      }
    });
  });
}

export function MobileTableLabels() {
  useEffect(() => {
    let raf = 0;
    apply();
    const mo = new MutationObserver(() => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(apply);
    });
    mo.observe(document.body, { childList: true, subtree: true });
    return () => { mo.disconnect(); cancelAnimationFrame(raf); };
  }, []);
  return null;
}
