"use client";
import { useState, useEffect, useRef } from "react";
import { X, Plus } from "lucide-react";
import { RequestForm } from "./RequestForm";

const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

// Module-level ref-count so multiple open modals don't fight over body overflow
let scrollLockCount = 0;
let savedBodyOverflow = "";
function lockScroll() {
  if (scrollLockCount === 0) savedBodyOverflow = document.body.style.overflow;
  scrollLockCount++;
  document.body.style.overflow = "hidden";
}
function unlockScroll() {
  scrollLockCount = Math.max(0, scrollLockCount - 1);
  if (scrollLockCount === 0) document.body.style.overflow = savedBodyOverflow;
}

function getVisible(container: HTMLElement) {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
    // getClientRects works for fixed/sticky elements that offsetParent misses
    el => el.getAttribute("aria-hidden") !== "true" && el.getClientRects().length > 0
  );
}

export function CreateRequestModal() {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const rafRef = useRef<number>(0);
  const dismissTokenRef = useRef(0);
  // Tracks an element we temporarily gave tabindex so we can clean it up deterministically
  const injectedElRef = useRef<HTMLElement | null>(null);
  const hasScrollLockRef = useRef(false);

  function cleanInjectedTabIndex() {
    if (injectedElRef.current) {
      injectedElRef.current.removeAttribute("tabindex");
      injectedElRef.current = null;
    }
  }

  // Deterministic cleanup on unmount: release scroll lock if modal was open when navigating away
  useEffect(() => () => {
    cancelAnimationFrame(rafRef.current);
    cleanInjectedTabIndex();
    if (hasScrollLockRef.current) { unlockScroll(); hasScrollLockRef.current = false; }
  }, []);

  useEffect(() => {
    if (!open) return;
    cancelAnimationFrame(rafRef.current);
    cleanInjectedTabIndex();

    lockScroll(); hasScrollLockRef.current = true;

    // Focus first visible+interactive element, fallback to dialog container
    const initial = dialogRef.current ? (getVisible(dialogRef.current)[0] ?? dialogRef.current) : null;
    initial?.focus();

    // Trap focus + close on Escape
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.isComposing) { dismiss(); return; }
      if (e.key !== "Tab" || !dialogRef.current) return;
      const focusable = getVisible(dialogRef.current);
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      // Pull focus back in if it has escaped the dialog
      if (!dialogRef.current.contains(document.activeElement)) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
        return;
      }
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      unlockScroll(); hasScrollLockRef.current = false;
    };
  }, [open]);

  // Dismiss: close and restore focus — trigger first, then nearest landmark as fallback.
  // Token guard prevents stale RAF callbacks from firing if modal is re-opened quickly.
  function dismiss() {
    setOpen(false);
    cancelAnimationFrame(rafRef.current);
    const token = ++dismissTokenRef.current;
    rafRef.current = requestAnimationFrame(() => {
      if (token !== dismissTokenRef.current) return; // stale — modal already re-opened
      const el: HTMLElement = triggerRef.current
        ?? document.querySelector<HTMLElement>('[role="main"], main')
        ?? document.body;
      if (!el.hasAttribute("tabindex")) {
        el.setAttribute("tabindex", "-1");
        injectedElRef.current = el;
      }
      el.focus();
    });
  }

  function onSuccess() {
    dismiss();
  }

  const backdropDownRef = useRef(false);

  return (
    <>
      <button
        ref={triggerRef}
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-turquoise hover:bg-turquoise-dark text-white text-sm font-semibold transition-all duration-150 active:scale-[0.96] shadow-sm shadow-turquoise/20 flex-shrink-0"
      >
        <Plus size={15} strokeWidth={2.5} />
        Tạo yêu cầu
      </button>

      {open && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center">
          {/* Backdrop */}
          <div
            className="absolute inset-0 bg-black/40 backdrop-blur-[2px]"
            onPointerDown={(e) => { backdropDownRef.current = e.target === e.currentTarget; }}
            onPointerCancel={() => { backdropDownRef.current = false; }}
            onClick={(e) => {
              const shouldDismiss = backdropDownRef.current && e.target === e.currentTarget;
              backdropDownRef.current = false;
              if (shouldDismiss) dismiss();
            }}
          />

          {/* Panel */}
          <div
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="create-request-title"
            tabIndex={-1}
            className="relative w-full sm:max-w-lg bg-surface dark:bg-slate-800 rounded-t-2xl sm:rounded-2xl shadow-2xl flex flex-col max-h-[92dvh] sm:max-h-[80dvh] overflow-hidden"
          >
            {/* Header */}
            <div className="flex items-center justify-between px-5 py-4 border-b border-border dark:border-slate-700 flex-shrink-0">
              <h2 id="create-request-title" className="font-display font-semibold text-navy dark:text-white" style={{ fontSize: "0.95rem" }}>
                Tạo yêu cầu mới
              </h2>
              <button
                onClick={dismiss}
                aria-label="Đóng"
                className="w-7 h-7 flex items-center justify-center rounded-lg text-muted hover:bg-app dark:hover:bg-slate-700 hover:text-muted transition-colors"
              >
                <X size={16} />
              </button>
            </div>

            {/* Form */}
            <div className="overflow-y-auto flex-1">
              <RequestForm onSuccess={onSuccess} />
            </div>
          </div>
        </div>
      )}
    </>
  );
}
