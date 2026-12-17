"use client";
import { useCallback, useEffect, useId, useRef } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  closeOnOverlayClick?: boolean;
  maxWidthClass?: string;
  headerContent?: React.ReactNode;
  /**
   * Căn giữa theo chiều dọc — MẶC ĐỊNH cho mọi hộp thoại (Thy 23/11/2026: hộp đề nghị, đổi size… nằm sát mép trên trông
   * lệch). Hộp dài vẫn an toàn: khung có max-h và tự cuộn bên trong. Truyền false nếu cần neo mép trên.
   */
  centered?: boolean;
}

let scrollLockCount = 0;
let previousBodyOverflow = "";
let nextModalId = 1;
let modalStack: number[] = [];

function lockBodyScroll() {
  if (scrollLockCount === 0) {
    previousBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
  }
  scrollLockCount++;
}

function unlockBodyScroll() {
  scrollLockCount = Math.max(0, scrollLockCount - 1);
  if (scrollLockCount === 0) {
    document.body.style.overflow = previousBodyOverflow;
    previousBodyOverflow = "";
  }
}

export function Modal({ open, onClose, title, children, closeOnOverlayClick = true, maxWidthClass, headerContent, centered = true }: ModalProps) {
  const titleId = useId();
  const descriptionId = useId();
  const contentId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLHeadingElement | null>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const scrollLockedRef = useRef(false);
  const modalIdRef = useRef(0);
  if (modalIdRef.current === 0) modalIdRef.current = nextModalId++;

  const focusableItems = useCallback(() => {
    const focusable = panelRef.current?.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'
    );
    return Array.from(focusable ?? []).filter((el) => {
      const style = window.getComputedStyle(el);
      return (
        el.tabIndex >= 0 &&
        !el.hasAttribute("disabled") &&
        el.getAttribute("aria-hidden") !== "true" &&
        style.display !== "none" &&
        style.visibility !== "hidden" &&
        (el.offsetParent !== null || el === closeRef.current)
      );
    });
  }, []);

  const focusFirstItem = useCallback(() => {
    const items = focusableItems();
    (items[0] ?? titleRef.current ?? panelRef.current)?.focus();
  }, [focusableItems]);

  const restorePreviousFocus = useCallback(() => {
    const previous = previousFocusRef.current;
    previousFocusRef.current = null;
    if (
      previous &&
      document.contains(previous) &&
      !previous.hasAttribute("disabled") &&
      previous.getAttribute("aria-hidden") !== "true"
    ) {
      previous.focus();
      return;
    }
    document.getElementById("main-content")?.focus();
  }, []);

  const releaseModal = useCallback(() => {
    const modalId = modalIdRef.current;
    const wasTop = modalStack[modalStack.length - 1] === modalId;
    modalStack = modalStack.filter((id) => id !== modalId);
    if (scrollLockedRef.current) {
      unlockBodyScroll();
      scrollLockedRef.current = false;
    }
    if (wasTop) restorePreviousFocus();
  }, [restorePreviousFocus]);

  useEffect(() => {
    return () => {
      releaseModal();
    };
  }, [releaseModal]);

  useEffect(() => {
    if (open) {
      previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      if (!modalStack.includes(modalIdRef.current)) modalStack.push(modalIdRef.current);
      if (!scrollLockedRef.current) {
        lockBodyScroll();
        scrollLockedRef.current = true;
      }
      requestAnimationFrame(() => {
        focusFirstItem();
      });
    } else {
      releaseModal();
    }
  }, [focusFirstItem, open, releaseModal]);

  useEffect(() => {
    if (!open) return;
    const handler = (e: KeyboardEvent) => {
      if (modalStack[modalStack.length - 1] !== modalIdRef.current) return;
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key === "Tab") {
        const items = focusableItems();
        if (items.length === 0) {
          e.preventDefault();
          focusFirstItem();
          return;
        }
        const active = document.activeElement;
        if (!(active instanceof HTMLElement) || !panelRef.current?.contains(active)) {
          e.preventDefault();
          focusFirstItem();
          return;
        }
        const first = items[0];
        const last = items[items.length - 1];
        const currentIndex = items.indexOf(active);
        if (currentIndex === -1) {
          e.preventDefault();
          (e.shiftKey ? last : first).focus();
        } else if (e.shiftKey && currentIndex === 0) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && currentIndex === items.length - 1) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [focusFirstItem, focusableItems, open, onClose]);

  if (!open || typeof document === "undefined") return null;

  // Portal ra <body>: khối nội dung trang có animation slide-up giữ lại `transform`,
  // mà `transform` biến tổ tiên thành khung chứa của `position: fixed` ⇒ lớp phủ
  // lệch theo nội dung khi trang đang cuộn (hở một dải trên cùng).
  return createPortal(
    <div
      className={`fixed inset-0 z-50 flex ${centered ? "items-center" : "items-start"} justify-center overflow-y-auto px-2 py-4 sm:px-4 sm:py-6`}
    >
      <div
        role="presentation"
        className="absolute inset-0 bg-black/50 dark:bg-black/70"
        onClick={closeOnOverlayClick ? onClose : undefined}
        aria-hidden="true"
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        tabIndex={-1}
        className={`relative z-10 max-h-[calc(100vh-2rem)] max-sm:w-full sm:max-h-[calc(100vh-3rem)] ${maxWidthClass ?? "w-[min(calc(100vw-2rem),48rem)]"} overflow-y-auto break-words rounded-xl border border-border bg-surface text-main shadow-panel focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-turquoise focus-visible:ring-offset-2 focus-visible:ring-offset-app dark:shadow-[0_24px_70px_rgba(0,0,0,0.45)]`}
        onClick={(event) => event.stopPropagation()}
        onFocusCapture={(event) => {
          const panel = panelRef.current;
          if (!(event.target instanceof HTMLElement) || !panel) return;
          const panelRect = panel.getBoundingClientRect();
          const targetRect = event.target.getBoundingClientRect();
          if (targetRect.top < panelRect.top || targetRect.bottom > panelRect.bottom) {
            event.target.scrollIntoView({ block: "nearest", inline: "nearest" });
          }
        }}
      >
        <div className="flex items-center justify-between px-4 py-3 sm:px-6 sm:py-4 border-b border-border">
          <div className="flex items-center gap-3">
            <h2 ref={titleRef} id={titleId} tabIndex={-1} className="font-display text-base font-semibold text-main">{title}</h2>
            {headerContent}
          </div>
          <p id={descriptionId} className="sr-only">Nhấn Escape hoặc nút Đóng để đóng hộp thoại.</p>
          <button
            type="button"
            ref={closeRef}
            onClick={onClose}
            aria-label="Đóng"
            className="p-1.5 rounded-lg text-muted hover:bg-muted/10 hover:text-main transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-turquoise focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
          >
            <X size={16} aria-hidden="true" focusable="false" />
          </button>
        </div>
        <div id={contentId} className="px-4 py-4 sm:px-6">{children}</div>
      </div>
    </div>,
    document.body,
  );
}
