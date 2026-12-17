"use client";

import React, { useState, useEffect, useRef } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Bot, X, Send, Trash2, Maximize2, ChevronRight, CheckCircle2 } from "lucide-react";
import { Spinner } from "@/components/ui/Spinner";
import { ChatMessage, BOT_COMMANDS, sendWebChatMessage, fetchBotConfigStatus } from "@/lib/n8n-chat";

const STORAGE_KEY = "n8n_widget_v2";

function renderText(text: string) {
  return text.split("\n").map((line, i) => {
    const parts = line.split(/(\*\*.*?\*\*|`.*?`)/g);
    return (
      <p key={i} className={i > 0 ? "mt-0.5" : ""}>
        {parts.map((p, j) => {
          if (p.startsWith("**") && p.endsWith("**"))
            return <strong key={j} className="font-semibold">{p.slice(2, -2)}</strong>;
          if (p.startsWith("`") && p.endsWith("`"))
            return <code key={j} className="rounded bg-navy/10 dark:bg-turquoise/10 px-1 font-mono text-[10px] text-turquoise">{p.slice(1, -1)}</code>;
          return p;
        })}
      </p>
    );
  });
}

export function N8nChatWidget() {
  const pathname = usePathname();
  const [isOpen, setIsOpen] = useState(false);
  const [input, setInput] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [isOnline, setIsOnline] = useState<boolean | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>(() => [{
    id: "welcome",
    sender: "bot",
    text: "Xin chào! Tôi là AI Chatbot IT. Hãy mô tả sự cố hoặc dùng /help để xem lệnh hỗ trợ.",
    timestamp: new Date().toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" }),
  }]);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) setMessages(parsed);
      }
    } catch { /* ignore */ }
  }, []);

  useEffect(() => {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(messages.slice(-30))); }
    catch { /* ignore */ }
  }, [messages]);

  useEffect(() => {
    fetchBotConfigStatus().then((s) => setIsOnline(s?.n8n.enabled ?? false));
  }, []);

  useEffect(() => {
    if (isOpen) {
      messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
      inputRef.current?.focus();
    }
  }, [isOpen, messages.length]);

  const addMsg = (msg: ChatMessage) => setMessages((prev) => [...prev, msg]);

  const handleSend = async () => {
    const msg = input.trim();
    if (!msg || isLoading) return;
    setInput("");

    const userMsgId = `usr_${Date.now()}`;
    addMsg({
      id: userMsgId,
      sender: "user",
      text: msg,
      timestamp: new Date().toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" }),
      status: "sending",
    });

    setIsLoading(true);
    try {
      const res = await sendWebChatMessage(msg);
      setMessages((prev) => prev.map((m) => m.id === userMsgId ? { ...m, status: "sent" as const } : m));

      let replyText = "";
      if (res.success) {
        replyText = res.requestId
          ? `Đã tạo yêu cầu IT.\n\n**Mã ticket:** #${res.requestId}\n**Trạng thái:** ${res.status ?? "NEW"}`
          : `Đã xử lý thành công.\n**Event:** \`${res.eventId ?? "N/A"}\``;
      } else {
        replyText = `Lỗi: ${res.error ?? "Vui lòng thử lại."}`;
      }

      addMsg({
        id: `bot_${Date.now()}`,
        sender: "bot",
        text: replyText,
        timestamp: new Date().toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" }),
        requestId: res.success ? res.requestId : undefined,
      });
    } catch (err: any) {
      setMessages((prev) => prev.map((m) => m.id === userMsgId ? { ...m, status: "error" as const } : m));
      addMsg({
        id: `bot_err_${Date.now()}`,
        sender: "bot",
        text: `Lỗi kết nối: ${err.message ?? "Không rõ"}`,
        timestamp: new Date().toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" }),
      });
    } finally {
      setIsLoading(false);
    }
  };

  const clearHistory = () => {
    setMessages([{
      id: `w_${Date.now()}`,
      sender: "bot",
      text: "Đã xóa lịch sử. Tôi có thể giúp gì cho bạn?",
      timestamp: new Date().toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" }),
    }]);
    localStorage.removeItem(STORAGE_KEY);
  };

  if (pathname === "/chatbot") return null;

  return (
    <div className="fixed bottom-2 right-5 z-50 flex flex-col items-end gap-2 font-sans">
      {/* Drawer */}
      {isOpen && (
        <div className="w-[340px] sm:w-[380px] h-[520px] max-h-[85vh] flex flex-col rounded-card border border-border bg-surface shadow-panel overflow-hidden">
          {/* Header */}
          <div className="flex items-center justify-between px-3.5 py-2.5 border-b border-border bg-navy dark:bg-surface dark:border-b dark:border-border text-white dark:text-main flex-shrink-0">
            <div className="flex items-center gap-2">
              <div className="flex h-7 w-7 items-center justify-center rounded-full bg-turquoise dark:bg-turquoise/10">
                <Bot className="h-3.5 w-3.5 text-navy dark:text-turquoise" />
              </div>
              <div>
                <p className="text-xs font-semibold leading-tight">AI Chatbot IT</p>
                <p className="text-[10px] text-white/60 dark:text-muted flex items-center gap-1">
                  <span className={`h-1.5 w-1.5 rounded-full ${isOnline === null ? "bg-white/40 dark:bg-muted" : isOnline ? "bg-turquoise" : "bg-amber-400"
                    }`} />
                  {isOnline === null ? "Đang kiểm tra..." : isOnline ? "Online" : "Phản hồi mặc định"}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1">
              <Link href="/chatbot" className="p-1.5 rounded-md hover:bg-white/10 dark:hover:bg-app transition-colors" title="Mở toàn màn hình">
                <Maximize2 className="h-3.5 w-3.5" />
              </Link>
              <button onClick={clearHistory} className="p-1.5 rounded-md hover:bg-white/10 dark:hover:bg-app transition-colors" title="Xóa lịch sử">
                <Trash2 className="h-3.5 w-3.5" />
              </button>
              <button onClick={() => setIsOpen(false)} className="p-1.5 rounded-md hover:bg-white/10 dark:hover:bg-app transition-colors" title="Đóng">
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Messages */}
          <div className="flex-1 overflow-y-auto p-3 space-y-3 bg-app">
            {messages.map((msg) => (
              <div key={msg.id} className={`flex ${msg.sender === "user" ? "justify-end" : "justify-start"}`}>
                {msg.sender === "bot" && (
                  <div className="flex h-6 w-6 items-center justify-center rounded-full bg-navy dark:bg-turquoise/10 flex-shrink-0 mr-2 mt-0.5">
                    <Bot className="h-3 w-3 text-turquoise" />
                  </div>
                )}
                <div className={`max-w-[85%] rounded-xl px-3 py-2 text-xs leading-relaxed shadow-card ${msg.sender === "user"
                  ? "bg-navy dark:bg-turquoise/10 dark:text-turquoise dark:border dark:border-turquoise/20 text-white rounded-tr-none"
                  : "bg-surface text-main border border-border rounded-tl-none"
                  }`}>
                  {renderText(msg.text)}
                  {msg.requestId && (
                    <div className="mt-1.5 pt-1.5 border-t border-border/60 flex items-center justify-between">
                      <span className="text-[10px] text-green-600 dark:text-green-400 flex items-center gap-0.5">
                        <CheckCircle2 className="h-2.5 w-2.5" /> #{msg.requestId}
                      </span>
                      <Link href="/it" className="text-[10px] text-turquoise hover:underline flex items-center gap-0.5">
                        Xem <ChevronRight className="h-2.5 w-2.5" />
                      </Link>
                    </div>
                  )}
                  <p className={`text-[10px] mt-0.5 ${msg.sender === "user" ? "text-white/40 dark:text-turquoise/60" : "text-muted"}`}>
                    {msg.timestamp}{msg.status === "error" && " · Lỗi"}
                  </p>
                </div>
              </div>
            ))}
            {isLoading && (
              <div className="flex items-center gap-2">
                <div className="flex h-6 w-6 items-center justify-center rounded-full bg-navy dark:bg-turquoise/10 flex-shrink-0">
                  <Bot className="h-3 w-3 text-turquoise" />
                </div>
                <div className="flex items-center gap-2 bg-surface border border-border rounded-xl px-3 py-2 text-xs text-muted shadow-card">
                  <Spinner /> Đang xử lý...
                </div>
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>

          {/* Quick Commands
          <div className="px-3 py-1.5 border-t border-border bg-surface flex-shrink-0">
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
              {BOT_COMMANDS.slice(0, 4).map((c) => (
                <button
                  key={c.command}
                  onClick={() => {
                    setInput((prev) => (prev ? prev + " " + c.command.trim() : c.command.trim()));
                    inputRef.current?.focus();
                  }}
                  className="rounded-full bg-app border border-border px-2.5 py-0.5 text-[11px] font-mono text-turquoise hover:bg-turquoise/10 transition-colors whitespace-nowrap flex-shrink-0"
                >
                  {c.label}
                </button>
              ))}
            </div>
          </div> */}

          {/* Input */}
          <form
            onSubmit={(e) => { e.preventDefault(); handleSend(); }}
            className="flex items-center gap-2 px-3 py-2.5 border-t border-border bg-surface flex-shrink-0"
          >
            <input
              ref={inputRef}
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Nhập tin nhắn hoặc /help..."
              className="flex-1 rounded-lg bg-app px-3 py-2 text-xs text-main placeholder-muted border border-border focus:outline-none focus:ring-2 focus:ring-turquoise/40 focus:border-turquoise transition-colors"
            />
            <button
              type="submit"
              disabled={!input.trim() || isLoading}
              className="flex h-8 w-8 items-center justify-center rounded-lg bg-turquoise text-navy hover:bg-turquoise-dark disabled:opacity-40 disabled:hover:bg-turquoise transition-colors flex-shrink-0"
            >
              <Send className="h-3.5 w-3.5" />
            </button>
          </form>
        </div>
      )}

      {/* Launcher Button */}
      {/* {!isOpen && (
        <button
          onClick={() => setIsOpen(false)}
          className="flex items-center gap-2 rounded-full bg-navy dark:bg-white dark:text-navy dark:hover:bg-white-dark text-white p-3 shadow-navy-lg dark:shadow-none hover:bg-navy-light active:scale-95 transition-all"
          aria-label="Mở AI Chatbot IT"
        >
          <div className="relative">
            <Bot className="h-5 w-5" />
            <span className={`absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full border-2 border-navy dark:border-white ${isOnline ? "bg-turquoise" : "bg-amber-400"
              }`} />
          </div>
        </button>
      )} */}
    </div>
  );
}
