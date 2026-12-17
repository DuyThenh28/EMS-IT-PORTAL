"use client";
import { createContext, useContext, useState, useCallback } from "react";
import { CheckCircle2, XCircle, Info, X } from "lucide-react";
import { cn } from "@/lib/utils";

type ToastType = "success" | "error" | "info";

interface Toast {
  id: string;
  message: string;
  type: ToastType;
}

export interface ToastFunction {
  (message: string, type?: ToastType): void;
  success: (message: string) => void;
  error: (message: string) => void;
  info: (message: string) => void;
}

interface ToastContextValue {
  toast: ToastFunction;
}

const defaultToastFn: any = (message: string, type: ToastType = "info") => {};
defaultToastFn.success = () => {};
defaultToastFn.error = () => {};
defaultToastFn.info = () => {};

const ToastContext = createContext<ToastContextValue>({ toast: defaultToastFn });

const ICONS: Record<ToastType, React.ElementType> = {
  success: CheckCircle2,
  error:   XCircle,
  info:    Info,
};

const BORDER_STYLES: Record<ToastType, string> = {
  success: "border-l-emerald-500",
  error:   "border-l-red-500",
  info:    "border-l-turquoise",
};

const ICON_STYLES: Record<ToastType, string> = {
  success: "text-emerald-500",
  error:   "text-red-500",
  info:    "text-turquoise",
};

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);

  const dismiss = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const toastFn = useCallback((message: string, type: ToastType = "info") => {
    const id = Math.random().toString(36).slice(2);
    setToasts((prev) => [...prev, { id, message, type }]);
    setTimeout(() => dismiss(id), 4000);
  }, [dismiss]);

  const toast: ToastFunction = Object.assign(
    (message: string, type?: ToastType) => toastFn(message, type),
    {
      success: (message: string) => toastFn(message, "success"),
      error: (message: string) => toastFn(message, "error"),
      info: (message: string) => toastFn(message, "info"),
    }
  );

  return (
    <ToastContext.Provider value={{ toast }}>
      {children}
      <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2" role="region" aria-label="Notifications">
        {toasts.map((t) => {
          const Icon = ICONS[t.type];
          return (
            <div
              key={t.id}
              role="alert"
              className={cn(
                "flex items-center gap-3 pl-4 pr-3 py-3 rounded-lg bg-surface border-l-4 min-w-[280px] max-w-sm animate-slide-up",
                "shadow-[0_4px_16px_rgba(22,49,94,0.10),0_1px_3px_rgba(22,49,94,0.06)]",
                BORDER_STYLES[t.type]
              )}
            >
              <Icon size={18} className={cn("flex-shrink-0", ICON_STYLES[t.type])} strokeWidth={2} />
              <span className="text-sm text-main flex-1 leading-snug">{t.message}</span>
              <button
                onClick={() => dismiss(t.id)}
                aria-label="Đóng thông báo"
                className="p-1 rounded text-muted hover:text-muted hover:bg-app transition-colors flex-shrink-0"
              >
                <X size={14} />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  return useContext(ToastContext);
}
