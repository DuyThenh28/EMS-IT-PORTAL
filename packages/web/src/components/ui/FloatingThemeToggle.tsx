"use client";
import { Moon, Sun } from "lucide-react";
import { useTheme } from "@/components/providers/ThemeProvider";
import { useEffect, useRef, useState } from "react";

const STORAGE_KEY = "theme-toggle-pos";

function clamp(val: number, min: number, max: number) {
  return Math.max(min, Math.min(max, val));
}

export function FloatingThemeToggle() {
  const { theme, toggle } = useTheme();

  const SIZE = 40;
  const GAP = 12;

  const getInitialPos = () => {
    if (typeof window === "undefined") return { x: GAP, y: GAP };
    const maxX = Math.max(0, window.innerWidth - SIZE - GAP);
    const maxY = Math.max(0, window.innerHeight - SIZE - GAP);
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const { x, y } = JSON.parse(saved);
        return { x: clamp(x, GAP, maxX), y: clamp(y, GAP, maxY) };
      }
    } catch { }
    return { x: maxX, y: maxY };
  };

  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const dragRef = useRef({ startX: 0, startY: 0, origX: 0, origY: 0, moved: false });

  useEffect(() => {
    setPos(getInitialPos());
  }, []);

  useEffect(() => {
    if (!dragging) return;

    function onMove(e: MouseEvent | TouchEvent) {
      const clientX = "touches" in e ? e.touches[0].clientX : e.clientX;
      const clientY = "touches" in e ? e.touches[0].clientY : e.clientY;
      const dx = clientX - dragRef.current.startX;
      const dy = clientY - dragRef.current.startY;
      if (Math.abs(dx) > 3 || Math.abs(dy) > 3) dragRef.current.moved = true;
      const newX = clamp(dragRef.current.origX + dx, GAP, window.innerWidth - SIZE - GAP);
      const newY = clamp(dragRef.current.origY + dy, GAP, window.innerHeight - SIZE - GAP);
      setPos({ x: newX, y: newY });
    }

    function onUp(e: MouseEvent | TouchEvent) {
      setDragging(false);
      setPos(p => {
        if (!p) return p;
        const cx = p.x + SIZE / 2;
        const cy = p.y + SIZE / 2;
        const maxX = Math.max(0, window.innerWidth - SIZE - GAP);
        const maxY = Math.max(0, window.innerHeight - SIZE - GAP);
        const snapX = cx < window.innerWidth / 2 ? GAP : maxX;
        const snapY = cy < window.innerHeight / 2 ? GAP : maxY;
        const snapped = { x: snapX, y: snapY };
        try { localStorage.setItem(STORAGE_KEY, JSON.stringify(snapped)); } catch { }
        return snapped;
      });
      if (!dragRef.current.moved) {
        toggle();
      }
    }

    function onCancel() {
      setDragging(false);
    }

    window.addEventListener("mousemove", onMove);
    window.addEventListener("touchmove", onMove, { passive: false });
    window.addEventListener("mouseup", onUp);
    window.addEventListener("touchend", onUp);
    window.addEventListener("touchcancel", onCancel);
    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("touchmove", onMove);
      window.removeEventListener("mouseup", onUp);
      window.removeEventListener("touchend", onUp);
      window.removeEventListener("touchcancel", onCancel);
    };
  }, [dragging, toggle]);

  if (!pos) return null;

  return (
    <div className="hidden">
      <button
        aria-label={theme === "dark" ? "Chuyển sáng" : "Chuyển tối"}
        onMouseDown={e => {
          e.preventDefault();
          dragRef.current = { startX: e.clientX, startY: e.clientY, origX: pos.x, origY: pos.y, moved: false };
          setDragging(true);
        }}
        onTouchStart={e => {
          dragRef.current = { startX: e.touches[0].clientX, startY: e.touches[0].clientY, origX: pos.x, origY: pos.y, moved: false };
          setDragging(true);
        }}
        style={{
          left: pos.x,
          top: pos.y,
          touchAction: "none",
          transition: dragging ? "box-shadow 0.2s" : "left 0.35s cubic-bezier(0.34,1.56,0.64,1), top 0.35s cubic-bezier(0.34,1.56,0.64,1), box-shadow 0.2s",
        }}
        className={`fixed top-10 z-50 w-10 h-10 rounded-full flex items-center justify-center shadow-lg bg-white dark:bg-slate-600 border border-gray-200 dark:border-slate-400 text-gray-700 dark:text-white select-none ${dragging ? "cursor-grabbing shadow-xl" : "cursor-grab hover:shadow-xl"}`}
      >
        {theme === "dark" ? <Sun size={18} /> : <Moon size={18} />}
      </button>
    </div >
  );
}
