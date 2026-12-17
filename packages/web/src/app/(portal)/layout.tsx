import { SessionProvider } from "@/components/providers/SessionProvider";
import { Sidebar } from "@/components/layout/Sidebar";
import { ToastProvider } from "@/components/ui/Toast";
import { ConfirmHost } from "@/components/ui/confirm";
import { N8nChatWidget } from "@/components/chatbot/N8nChatWidget";

export default function PortalLayout({ children }: { children: React.ReactNode }) {
  return (
    <SessionProvider>
      <ToastProvider>
        <div className="flex flex-col md:flex-row h-screen bg-app overflow-hidden">
          <a
            href="#main-content"
            className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-[100] focus:rounded-md focus:bg-surface focus:px-3 focus:py-2 focus:text-sm focus:font-semibold focus:text-main focus:shadow-lg focus:outline-none focus:ring-2 focus:ring-navy dark:focus:ring-turquoise"
          >
            Bỏ qua điều hướng
          </a>
          <Sidebar />
          <main id="main-content" tabIndex={-1} className="flex-1 overflow-auto min-h-0 focus:outline-none">{children}</main>
          <N8nChatWidget />
        </div>
        {/* Hộp hỏi xác nhận dùng chung cho mọi thao tác ghi (components/ui/confirm.tsx). */}
        <ConfirmHost />
      </ToastProvider>
    </SessionProvider>
  );
}

