"use client";

import React, { useState, useEffect, useRef } from "react";
import Link from "next/link";
import { TopBar } from "@/components/layout/TopBar";
import { Button } from "@/components/ui/Button";
import { Spinner } from "@/components/ui/Spinner";
import {
  Bot,
  Send,
  Plus,
  Trash2,
  Download,
  MessageSquare,
  Terminal,
  CheckCircle2,
  ChevronRight,
  Loader2,
} from "lucide-react";
import {
  ChatMessage,
  ChatSession,
  QUICK_PROMPTS,
  BOT_COMMANDS,
  sendWebChatMessage,
  fetchBotConfigStatus,
} from "@/lib/n8n-chat";

const STORAGE_KEY = "n8n_full_chat_v2";

function createWelcomeSession(index = 0): ChatSession {
  return {
    id: `session_${Date.now()}`,
    title: index === 0 ? "Cuộc trò chuyện mới" : `Phiên hội thoại ${index + 1}`,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    messages: [
      {
        id: `w_${Date.now()}`,
        sender: "bot",
        text: "Xin chào! Tôi là AI Chatbot của IT Request Portal.\n\nBạn có thể mô tả sự cố cần hỗ trợ, hoặc dùng các lệnh nhanh: /status, /list, /help.",
        timestamp: new Date().toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" }),
      },
    ],
  };
}

function renderText(text: string) {
  return text.split("\n").map((line, i) => {
    const parts = line.split(/(\*\*.*?\*\*|`.*?`)/g);
    return (
      <p key={i} className={i > 0 ? "mt-1" : ""}>
        {parts.map((p, j) => {
          if (p.startsWith("**") && p.endsWith("**"))
            return <strong key={j} className="font-semibold">{p.slice(2, -2)}</strong>;
          if (p.startsWith("`") && p.endsWith("`"))
            return (
              <code key={j} className="rounded bg-app px-1 py-0.5 font-mono text-[11px] text-turquoise border border-border">
                {p.slice(1, -1)}
              </code>
            );
          return p;
        })}
      </p>
    );
  });
}

export function N8nChatView() {
  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [activeSessionId, setActiveSessionId] = useState("");
  const [input, setInput] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [isOnline, setIsOnline] = useState<boolean | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  // const [botCommands, setBotCommands] = useState<string | null>(null);

  // Init sessions
  useEffect(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed: ChatSession[] = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          setSessions(parsed);
          setActiveSessionId(parsed[0].id);
          return;
        }
      }
    } catch { /* ignore */ }
    const s = createWelcomeSession();
    setSessions([s]);
    setActiveSessionId(s.id);
  }, []);

  // Save sessions
  useEffect(() => {
    if (sessions.length > 0) {
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(sessions)); } catch { /* ignore */ }
    }
  }, [sessions]);

  // Bot status
  useEffect(() => {
    fetchBotConfigStatus().then((s) => setIsOnline(s?.n8n.enabled ?? false));
  }, []);

  const activeSession = sessions.find((s) => s.id === activeSessionId) ?? sessions[0];

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [activeSession?.messages]);

  const newSession = () => {
    const s = createWelcomeSession(sessions.length);
    setSessions((prev) => [s, ...prev]);
    setActiveSessionId(s.id);
  };

  const deleteSession = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (sessions.length <= 1) return;
    const updated = sessions.filter((s) => s.id !== id);
    setSessions(updated);
    if (activeSessionId === id) setActiveSessionId(updated[0].id);
  };

  const handleQuickPrompt = (prompt: string) => {
    // setBotCommands(prompt.substring(1));
    setInput((prev) => (prev ? prev + " " + prompt : prompt));
    document.getElementById("input-text")?.focus();
  };

  const handleSend = async () => {

    const msg = input.trim();
    if (!msg || isLoading || !activeSession) return;

    const userMsgId = `usr_${Date.now()}`;
    const userMsg: ChatMessage = {
      id: userMsgId,
      sender: "user",
      text: msg,
      timestamp: new Date().toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" }),
      status: "sending",
    };

    setSessions((prev) =>
      prev.map((s) => {
        if (s.id !== activeSession.id) return s;
        const isFirst = s.messages.filter((m) => m.sender === "user").length === 0;
        return {
          ...s,
          title: isFirst ? msg.slice(0, 35) : s.title,
          updatedAt: new Date().toISOString(),
          messages: [...s.messages, userMsg],
        };
      })
    );

    setInput("");
    setIsLoading(true);

    const addBotMsg = (botText: string, requestId?: string, eventId?: string) => {
      const botMsg: ChatMessage = {
        id: `bot_${Date.now()}`,
        sender: "bot",
        text: botText,
        timestamp: new Date().toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" }),
        requestId,
        eventId,
      };
      setSessions((prev) =>
        prev.map((s) => {
          if (s.id !== activeSession.id) return s;
          return {
            ...s,
            messages: s.messages
              .map((m) => (m.id === userMsgId ? { ...m, status: "sent" as const } : m))
              .concat(botMsg),
          };
        })
      );
    };

    const markError = (errText: string) => {
      setSessions((prev) =>
        prev.map((s) => {
          if (s.id !== activeSession.id) return s;
          return {
            ...s,
            messages: s.messages.map((m) =>
              m.id === userMsgId ? { ...m, status: "error" as const } : m
            ),
          };
        })
      );
      addBotMsg(errText);
    };

    try {
      const res = await sendWebChatMessage(msg, activeSession.id);
      if (res.success) {
        if (res.requestId) {
          addBotMsg(
            `Đã tạo yêu cầu IT thành công!\n\n**Mã ticket:** #${res.requestId}\n**Trạng thái:** ${res.status ?? "NEW"}\n\nDùng \`/detail ${res.requestId}\` để xem chi tiết.`,
            res.requestId,
            res.eventId
          );
        } else {
          addBotMsg(
            `Đã xử lý thành công.\n\n**Event ID:** \`${res.eventId ?? "N/A"}\`\n**Trạng thái:** \`${res.status ?? "OK"}\``,
            undefined,
            res.eventId
          );
        }
      } else {
        markError(`Không thể kết nối bot: ${res.error ?? "Vui lòng thử lại."}`);
      }
    } catch (err: any) {
      markError(`Lỗi hệ thống: ${err.message ?? "Đã xảy ra lỗi."}`);
    } finally {
      setIsLoading(false);
    }
  };

  const exportChat = () => {
    if (!activeSession) return;
    const content = activeSession.messages
      .map((m) => `[${m.timestamp}] ${m.sender === "user" ? "Bạn" : "Bot"}: ${m.text}`)
      .join("\n\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([content], { type: "text/plain;charset=utf-8" }));
    a.download = `chat-${activeSession.id}.txt`;
    a.click();
  };

  return (
    <div className="flex flex-col h-full">
      <TopBar title="AI Chatbot">
        <div className="flex items-center gap-2">
          <span className={`inline-flex items-center gap-1.5 text-xs px-2 py-1 rounded-md border ${isOnline === null ? "border-border text-muted" :
            isOnline ? "border-green-300 text-green-600 dark:text-green-400" :
              "border-amber-300 text-amber-600 dark:text-amber-400"
            }`}>
            <span className={`h-1.5 w-1.5 rounded-full ${isOnline === null ? "bg-muted" :
              isOnline ? "bg-green-500" : "bg-amber-500"
              }`} />
            {isOnline === null ? "Đang kiểm tra..." : isOnline ? "n8n Online" : "Phản hồi mặc định"}
          </span>
          <Link
            href="/admin/chatbot"
            className="flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded-lg border border-border text-muted hover:text-main hover:bg-app transition-colors"
          >
            <Terminal className="h-3.5 w-3.5" />
            Webhook Simulator
          </Link>
        </div>
      </TopBar>

      <div className="flex flex-1 min-h-0">
        {/* Sidebar: Sessions & Prompts */}
        <aside className="hidden md:flex flex-col w-64 border-r border-border bg-surface flex-shrink-0">
          {/* New Chat */}
          <div className="p-3 border-b border-border">
            <Button variant="primary" size="sm" className="w-full" onClick={newSession}>
              <Plus className="h-3.5 w-3.5" /> Phiên mới
            </Button>
          </div>

          {/* Sessions */}
          <div className="flex-1 overflow-y-auto p-2 space-y-1">
            <p className="px-2 py-1 text-[10px] font-semibold text-muted uppercase tracking-wider">Lịch sử</p>
            {sessions.map((s) => (
              <button
                key={s.id}
                onClick={() => setActiveSessionId(s.id)}
                className={`group w-full flex items-center justify-between text-left rounded-lg px-2.5 py-2 text-xs transition-colors ${s.id === activeSessionId
                  ? "bg-turquoise/10 text-navy dark:text-turquoise border border-turquoise/30"
                  : "text-muted hover:bg-app hover:text-main border border-transparent"
                  }`}
              >
                <div className="flex items-center gap-2 truncate">
                  <MessageSquare className="h-3.5 w-3.5 flex-shrink-0" />
                  <span className="truncate">{s.title}</span>
                </div>
                {sessions.length > 1 && (
                  <span
                    role="button"
                    onClick={(e) => deleteSession(s.id, e)}
                    className="opacity-0 group-hover:opacity-100 p-0.5 rounded hover:text-red-500 transition-opacity"
                  >
                    <Trash2 className="h-3 w-3" />
                  </span>
                )}
              </button>
            ))}

            {/* Quick Prompts */}
            <p className="px-2 pt-3 pb-1 text-[10px] font-semibold text-muted uppercase tracking-wider">Gợi ý</p>
            {QUICK_PROMPTS.slice(0, 4).map((p) => (
              <button
                key={p.id}
                onClick={() => handleQuickPrompt(p.prompt)}
                className="w-full text-left rounded-lg px-2.5 py-2 text-xs text-muted hover:bg-app hover:text-main border border-transparent hover:border-border transition-colors"
              >
                {p.title}
              </button>
            ))}
          </div>

          {/* Commands */}
          {/* <div className="p-2 border-t border-border space-y-1">
            <p className="px-2 py-1 text-[10px] font-semibold text-muted uppercase tracking-wider">Lệnh nhanh</p>
            {BOT_COMMANDS.slice(0, 4).map((c) => (
              <button
                key={c.command}
                onClick={() => handleQuickPrompt(c.command.trim())}
                className="w-full text-left flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-mono text-turquoise hover:bg-turquoise/10 transition-colors"
              >
                {c.label}
              </button>
            ))}
          </div> */}
        </aside>

        {/* Main Chat */}
        <div className="flex flex-col flex-1 min-w-0">
          {/* Chat Header */}
          <div className="flex items-center justify-between px-4 py-2.5 border-b border-border bg-surface flex-shrink-0">
            <div className="flex items-center gap-2">
              <Bot className="h-4 w-4 text-turquoise" />
              <span className="text-sm font-medium text-main">{activeSession?.title ?? "Trò chuyện"}</span>
              <span className="text-xs text-muted">• {activeSession?.messages.length ?? 0} tin</span>
            </div>
            <button
              onClick={exportChat}
              className="flex items-center gap-1.5 text-xs text-muted hover:text-main px-2 py-1.5 rounded-lg border border-border hover:bg-app transition-colors"
            >
              <Download className="h-3.5 w-3.5" /> Xuất
            </button>
          </div>

          {/* Messages */}
          <div className="flex-1 overflow-y-auto p-4 space-y-4 bg-app">
            {activeSession?.messages.map((msg) => (
              <div key={msg.id} className={`flex ${msg.sender === "user" ? "justify-end" : "justify-start"}`}>
                {msg.sender === "bot" && (
                  <div className="flex h-7 w-7 items-center justify-center rounded-full bg-navy dark:bg-turquoise flex-shrink-0 mr-2.5 mt-0.5">
                    <Bot className="h-3.5 w-3.5 text-white dark:text-navy" />
                  </div>
                )}

                <div className={`max-w-[78%] rounded-xl px-3.5 py-2.5 text-xs leading-relaxed shadow-card ${msg.sender === "user"
                  ? "bg-navy text-white rounded-tr-none"
                  : "bg-surface text-main border border-border rounded-tl-none"
                  }`}>
                  {renderText(msg.text)}

                  {msg.requestId && (
                    <div className="mt-2 pt-2 border-t border-border/60 flex items-center justify-between">
                      <span className="text-[10px] text-green-600 dark:text-green-400 flex items-center gap-1">
                        <CheckCircle2 className="h-3 w-3" /> #{msg.requestId}
                      </span>
                      <Link
                        href={`/it`}
                        className="text-[10px] text-turquoise hover:underline flex items-center gap-0.5"
                      >
                        Xem yêu cầu <ChevronRight className="h-3 w-3" />
                      </Link>
                    </div>
                  )}

                  <p className={`text-[10px] mt-1 ${msg.sender === "user" ? "text-white/50" : "text-muted"}`}>
                    {msg.timestamp}
                    {msg.status === "error" && " · Lỗi gửi"}
                  </p>
                </div>
              </div>
            ))}

            {isLoading && (
              <div className="flex items-center gap-2.5">
                <div className="flex h-7 w-7 items-center justify-center rounded-full bg-navy dark:bg-turquoise flex-shrink-0">
                  <Bot className="h-3.5 w-3.5 text-white dark:text-navy" />
                </div>
                <div className="flex items-center gap-2 bg-surface border border-border rounded-xl px-3.5 py-2.5 text-xs text-muted shadow-card">
                  <Spinner /> Đang xử lý...
                </div>
              </div>
            )}

            <div ref={messagesEndRef} />
          </div>

          {/* Input */}
          <form
            onSubmit={(e) => { e.preventDefault(); handleSend(); }}
            className="flex items-center gap-2 p-3 border-t border-border bg-surface flex-shrink-0"
          >
            <input
              id="input-text"
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Nhập mô tả sự cố hoặc lệnh bot (ví dụ: /help, /status)..."
              className="flex-1 rounded-lg bg-app px-3.5 py-2.5 text-sm text-main placeholder-muted border border-border focus:outline-none focus:ring-2 focus:ring-turquoise/40 focus:border-turquoise transition-colors"
            />
            <Button
              type="submit"
              variant="primary"
              size="md"
              disabled={!input.trim() || isLoading}
            >
              <Send className="h-4 w-4" />
            </Button>
          </form>
        </div>
      </div >
    </div >
  );
}
