"use client";

import React, { useState, useEffect, useRef } from "react";
import {
  Bot, RefreshCw, Play, Copy, Check, CheckCircle2, XCircle, Clock,
  Terminal, FileCode, Zap, Key, Globe, AlertTriangle, Server,
} from "lucide-react";
import { TopBar } from "@/components/layout/TopBar";
import { Button } from "@/components/ui/Button";
import { Spinner } from "@/components/ui/Spinner";
import { BotConfigStatus, fetchBotConfigStatus } from "@/lib/n8n-chat";

const SAMPLE_PAYLOADS: Record<string, object> = {
  n8n_create: {
    channel: "N8N",
    senderId: "usr_demo_01",
    email: "test.user@coteccons.vn",
    displayName: "Nguyễn Văn Test",
    text: "Máy tính bàn không kết nối được mạng LAN.",
    externalEventId: "",
    conversationId: "conv_test_100",
  },
  n8n_status: {
    channel: "N8N",
    senderId: "usr_demo_01",
    email: "test.user@coteccons.vn",
    displayName: "Nguyễn Văn Test",
    text: "/status",
    externalEventId: "",
    conversationId: "conv_test_100",
  },
  n8n_list: {
    channel: "N8N",
    senderId: "usr_demo_01",
    email: "test.user@coteccons.vn",
    displayName: "Nguyễn Văn Test",
    text: "/list",
    externalEventId: "",
    conversationId: "conv_test_100",
  },
  n8n_help: {
    channel: "N8N",
    senderId: "usr_demo_01",
    email: "test.user@coteccons.vn",
    displayName: "Nguyễn Văn Test",
    text: "/help",
    externalEventId: "",
    conversationId: "conv_test_100",
  },
};

function freshPayload(key: string) {
  const base = { ...(SAMPLE_PAYLOADS[key] ?? SAMPLE_PAYLOADS.n8n_create) } as any;
  base.externalEventId = `evt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  return JSON.stringify(base, null, 2);
}

export function N8nWebhookSimulator() {
  const [config, setConfig] = useState<BotConfigStatus | null>(null);
  const [loadingConfig, setLoadingConfig] = useState(true);
  const [selectedTemplate, setSelectedTemplate] = useState("n8n_create");
  const [payloadText, setPayloadText] = useState(() => freshPayload("n8n_create"));
  const [targetEndpoint, setTargetEndpoint] = useState<"chat" | "n8n">("chat");
  const [isRunning, setIsRunning] = useState(false);
  const [copied, setCopied] = useState(false);
  const [result, setResult] = useState<{
    status?: number;
    timeMs?: number;
    headers?: Record<string, string>;
    body?: unknown;
    error?: string;
  } | null>(null);

  const loadConfig = async () => {
    setLoadingConfig(true);
    setConfig(await fetchBotConfigStatus());
    setLoadingConfig(false);
  };

  useEffect(() => { loadConfig(); }, []);

  const selectTemplate = (key: string) => {
    setSelectedTemplate(key);
    setPayloadText(freshPayload(key));
  };

  const run = async () => {
    setIsRunning(true);
    setResult(null);
    const t0 = performance.now();
    try {
      let parsed: unknown;
      try { parsed = JSON.parse(payloadText); }
      catch (e: any) { throw new Error(`JSON Syntax Error: ${e.message}`); }

      const url = targetEndpoint === "chat" ? "/api/bot/chat" : "/api/bot/n8n";
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed),
      });

      const timeMs = Math.round(performance.now() - t0);
      const text = await res.text();
      let body: unknown;
      try { body = JSON.parse(text); } catch { body = text; }

      const headers: Record<string, string> = {};
      res.headers.forEach((v, k) => { headers[k] = v; });

      setResult({ status: res.status, timeMs, headers, body });
    } catch (err: any) {
      setResult({ timeMs: Math.round(performance.now() - t0), error: err.message });
    } finally {
      setIsRunning(false);
    }
  };

  const copyPayload = () => {
    navigator.clipboard.writeText(payloadText);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const isOk = result?.status !== undefined && result.status >= 200 && result.status < 300;

  return (
    <div className="flex flex-col h-full">
      <TopBar title="n8n Webhook Simulator">
        <button
          onClick={loadConfig}
          disabled={loadingConfig}
          className="flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded-lg border border-border text-muted hover:text-main hover:bg-app transition-colors"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loadingConfig ? "animate-spin" : ""}`} />
          Làm mới
        </button>
      </TopBar>

      <div className="flex-1 overflow-y-auto p-6 space-y-5">
        {/* Config Status Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          {[
            {
              label: "BOT_N8N_INBOUND_WEBHOOK_SECRET",
              icon: Key,
              ok: config?.n8n.enabled,
              desc: "Xác thực HMAC-SHA256 cho webhook inbound.",
            },
            {
              label: "BOT_N8N_REPLY_WEBHOOK_URL",
              icon: Globe,
              ok: config?.n8n.replyUrlConfigured,
              desc: config?.n8n.replyUrlMasked ?? "Địa chỉ nhận phản hồi bất đồng bộ.",
            },
            {
              label: "Kênh bot hoạt động",
              icon: Server,
              ok: config?.n8n.enabled || config?.teams.enabled || config?.zalo.enabled,
              desc: [
                config?.n8n.enabled && "n8n",
                config?.teams.enabled && "Teams",
                config?.zalo.enabled && "Zalo",
              ].filter(Boolean).join(", ") || "Chưa cấu hình",
            },
          ].map((card) => (
            <div key={card.label} className="rounded-card bg-surface border border-border shadow-card p-4 flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-xs font-semibold text-muted">
                  <card.icon className="h-3.5 w-3.5 text-turquoise" />
                  <span className="truncate">{card.label}</span>
                </div>
                {loadingConfig ? (
                  <Spinner />
                ) : card.ok ? (
                  <span className="text-[10px] font-semibold text-green-600 dark:text-green-400 flex items-center gap-1">
                    <CheckCircle2 className="h-3 w-3" /> OK
                  </span>
                ) : (
                  <span className="text-[10px] font-semibold text-amber-600 dark:text-amber-400 flex items-center gap-1">
                    <AlertTriangle className="h-3 w-3" /> Chưa cấu hình
                  </span>
                )}
              </div>
              <p className="text-[11px] text-muted truncate">{card.desc}</p>
            </div>
          ))}
        </div>

        {/* Workspace */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* Request Builder */}
          <div className="rounded-card bg-surface border border-border shadow-card flex flex-col lg:h-[540px]">
            <div className="flex items-center justify-between px-4 py-3 border-b border-border">
              <div className="flex items-center gap-2 text-sm font-semibold text-main">
                <FileCode className="h-4 w-4 text-turquoise" />
                Request Payload
              </div>
              <button
                onClick={copyPayload}
                className="flex items-center gap-1 text-xs text-muted hover:text-main px-2 py-1 rounded-lg border border-border hover:bg-app transition-colors"
              >
                {copied ? <Check className="h-3 w-3 text-green-500" /> : <Copy className="h-3 w-3" />}
                {copied ? "Đã chép" : "Sao chép"}
              </button>
            </div>

            <div className="p-4 space-y-4 flex-1 flex flex-col">
              {/* Template Selector */}
              <div>
                <label className="block text-[11px] font-semibold text-muted uppercase tracking-wider mb-1.5">
                  Mẫu payload
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {[
                    { key: "n8n_create", label: "Tạo Ticket IT" },
                    { key: "n8n_status", label: "Lệnh /status" },
                    { key: "n8n_list", label: "Lệnh /list" },
                    { key: "n8n_help", label: "Lệnh /help" },
                  ].map((t) => (
                    <button
                      key={t.key}
                      onClick={() => selectTemplate(t.key)}
                      className={`rounded-lg px-3 py-2 text-xs text-left font-medium border transition-colors ${selectedTemplate === t.key
                        ? "bg-turquoise/10 text-navy dark:text-turquoise border-turquoise/40"
                        : "bg-app text-muted border-border hover:border-turquoise/30"
                        }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Endpoint */}
              <div>
                <label className="block text-[11px] font-semibold text-muted uppercase tracking-wider mb-1.5">
                  Endpoint
                </label>
                <div className="flex rounded-lg border border-border overflow-hidden text-xs">
                  {(["chat", "n8n"] as const).map((ep) => (
                    <button
                      key={ep}
                      onClick={() => setTargetEndpoint(ep)}
                      className={`flex-1 py-2 font-medium transition-colors ${targetEndpoint === ep
                        ? "bg-turquoise text-navy"
                        : "bg-surface text-muted hover:bg-app"
                        }`}
                    >
                      /api/bot/{ep}
                    </button>
                  ))}
                </div>
              </div>

              {/* JSON Editor */}
              <div className="flex-1 flex flex-col">
                <label className="block text-[11px] font-semibold text-muted uppercase tracking-wider mb-1.5">
                  JSON Body
                </label>
                <textarea
                  value={payloadText}
                  onChange={(e) => setPayloadText(e.target.value)}
                  rows={10}
                  className="flex-1 w-full rounded-lg bg-app border border-border px-3 py-2.5 font-mono text-xs text-main focus:outline-none focus:ring-2 focus:ring-turquoise/40 focus:border-turquoise resize-none"
                />
              </div>

              <Button
                onClick={run}
                loading={isRunning}
                variant="primary"
                size="md"
                className="w-full"
              >
                <Play className="h-4 w-4 fill-current" />
                {isRunning ? "Đang thực thi..." : "Thực thi Request"}
              </Button>
            </div>
          </div>

          {/* Response Panel */}
          <div className="rounded-card bg-surface border border-border shadow-card flex flex-col lg:h-[540px]">
            <div className="flex items-center justify-between px-4 py-3 border-b border-border">
              <div className="flex items-center gap-2 text-sm font-semibold text-main">
                <Terminal className="h-4 w-4 text-turquoise" />
                Response Output
              </div>
              {result && (
                <div className="flex items-center gap-2 text-xs font-mono">
                  <span className={`px-2 py-0.5 rounded-md font-semibold ${isOk
                    ? "bg-green-100 dark:bg-green-950 text-green-700 dark:text-green-400"
                    : "bg-red-100 dark:bg-red-950 text-red-700 dark:text-red-400"
                    }`}>
                    {result.status ? `HTTP ${result.status}` : "ERROR"}
                  </span>
                  <span className="text-muted flex items-center gap-1">
                    <Clock className="h-3 w-3" /> {result.timeMs}ms
                  </span>
                </div>
              )}
            </div>

            <div className="p-4 flex-1 flex flex-col gap-3">
              {!result ? (
                <div className="flex-1 flex flex-col items-center justify-center text-muted gap-2 rounded-lg border border-border bg-app">
                  <Terminal className="h-7 w-7 text-border" />
                  <p className="text-xs">Bấm &quot;Thực thi Request&quot; để xem kết quả</p>
                </div>
              ) : (
                <>
                  {result.error && (
                    <div className="flex items-start gap-2 rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 p-3 text-xs text-red-700 dark:text-red-400">
                      <XCircle className="h-4 w-4 flex-shrink-0 mt-0.5" />
                      {result.error}
                    </div>
                  )}

                  <div className="h-[65%] flex flex-col min-h-0">
                    <p className="text-[11px] font-semibold text-muted uppercase tracking-wider mb-1.5 flex-shrink-0">Response Body</p>
                    <pre className="flex-1 w-full rounded-lg bg-app border border-border px-3 py-2.5 font-mono text-xs text-main overflow-y-auto whitespace-pre-wrap">
                      {JSON.stringify(result.body, null, 2)}
                    </pre>
                  </div>

                  {result.headers && (
                    <div className="h-[29%] flex flex-col min-h-0">
                      <p className="text-[11px] font-semibold text-muted uppercase tracking-wider mb-1.5 flex-shrink-0">Headers</p>
                      <pre className="flex-1 w-full rounded-lg bg-app border border-border px-3 py-2.5 font-mono text-[11px] text-muted overflow-y-auto whitespace-pre-wrap">
                        {Object.entries(result.headers).map(([k, v]) => `${k}: ${v}`).join("\n")}
                      </pre>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
