"use client";
import { useEffect, useRef, useState } from "react";
import QRCode from "qrcode";
import { PublicForm } from "./PublicForm";
import { PublicRequestList } from "./PublicRequestList";
import { cn } from "@/lib/utils";
import { PlusCircle, Search, Sun, Moon } from "lucide-react";
import { useTheme } from "../providers/ThemeProvider";

type Tab = "create" | "track";
interface SuccessResult { id: string; lookupPhrase?: string; submitterEmail?: string; submitterName?: string; }

export function PublicHomePage() {
  const [tab, setTab] = useState<Tab>("create");
  const [successResult, setSuccessResult] = useState<SuccessResult | null>(null);
  const [copied, setCopied] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const qrGeneratedRef = useRef<string | null>(null);
  const { theme, toggle: toggleTheme } = useTheme();

  const [initialPhrase] = useState<string>(() => {
    if (typeof window === "undefined") return "";
    return new URLSearchParams(window.location.search).get("q") ?? "";
  });

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.has("token") || params.has("q")) setTab("track");
  }, []);

  useEffect(() => {
    const phrase = successResult?.lookupPhrase;
    if (!phrase || qrGeneratedRef.current === phrase) return;
    qrGeneratedRef.current = phrase;
    const url = `${window.location.origin}${window.location.pathname}?q=${encodeURIComponent(phrase)}`;
    QRCode.toDataURL(url, { width: 200, margin: 2, color: { dark: "#0f172a", light: "#ffffff" } })
      .then(setQrDataUrl)
      .catch(() => setQrDataUrl(null));
  }, [successResult?.lookupPhrase]);

  function copyPhrase(phrase: string) {
    navigator.clipboard?.writeText(phrase).catch(() => { });
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <div className="h-screen overflow-y-auto bg-app">
      {/* Header */}
      <header className="bg-navy text-white sticky top-0 z-10">
        <div className="max-w-2xl mx-auto px-4 py-6 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded bg-turquoise flex items-center justify-center flex-shrink-0">
              <span className="text-navy font-bold text-sm">C</span>
            </div>
            <div>
              <p className="text-[11px] text-white/50 uppercase tracking-widest leading-none">Coteccons</p>
              <p className="text-base font-semibold leading-tight">EMS Portal</p>
            </div>
          </div>
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={theme === "dark" ? "Chuyển sang giao diện sáng" : "Chuyển sang giao diện tối"}
            title={theme === "dark" ? "Giao diện sáng" : "Giao diện tối"}
            className="p-2 rounded-full text-turquoise hover:bg-white/10 transition-colors duration-200"
          >
            {theme === "dark" ? <Sun size={20} aria-hidden="true" /> : <Moon size={20} aria-hidden="true" />}
          </button>
        </div>
      </header>

      {/* Tabs */}
      <div className="bg-surface border-b border-border sticky top-[80px]">
        <div className="max-w-2xl mx-auto px-4">
          <div className="flex gap-1">
            {([
              { id: "create" as Tab, label: "Tạo yêu cầu mới", icon: PlusCircle },
              { id: "track" as Tab, label: "Tra cứu yêu cầu", icon: Search },
            ] as const).map(({ id, label, icon: Icon }) => (
              <button
                type="button"
                key={id}
                onClick={() => setTab(id)}
                className={cn(
                  "flex items-center gap-2 px-4 py-3.5 text-sm font-medium border-b-2 transition-colors",
                  tab === id
                    ? "border-turquoise text-navy"
                    : "border-transparent text-muted hover:text-main"
                )}
              >
                <Icon size={15} />
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Content */}
      <main className="max-w-2xl mx-auto px-4 pt-8 pb-4">
        {/* Success banner */}
        {successResult && tab === "create" && (
          <div className="mb-6 rounded-card border border-emerald-200 overflow-hidden" style={{ boxShadow: "0 2px 12px rgba(16,185,129,0.1)" }}>
            {/* Top bar */}
            <div className="bg-emerald-500 px-4 py-2.5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" /><polyline points="22 4 12 14.01 9 11.01" /></svg>
                <p className="text-sm font-semibold text-white">Yêu cầu đã được gửi thành công!</p>
              </div>
              <button type="button" aria-label="Đóng thông báo" onClick={() => setSuccessResult(null)} className="text-white/70 hover:text-white transition-colors flex-shrink-0">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M18 6 6 18M6 6l12 12" /></svg>
              </button>
            </div>

            <div className="bg-emerald-50 px-4 py-4">
              {successResult.lookupPhrase && (
                <>
                  {/* Phrase row */}
                  <p className="text-xs text-emerald-700 mb-2 font-medium">Mã tra cứu của bạn:</p>
                  <div className="flex items-center gap-2 flex-wrap mb-3">
                    <span className="font-mono text-base font-bold text-emerald-900 bg-white border-2 border-emerald-400 rounded-lg px-3 py-1.5 select-all tracking-wide">
                      {successResult.lookupPhrase}
                    </span>
                    <button
                      type="button"
                      onClick={() => copyPhrase(successResult.lookupPhrase!)}
                      className="text-xs font-medium text-emerald-700 hover:text-emerald-900 underline underline-offset-2 transition-colors"
                    >
                      {copied ? "✓ Đã sao chép!" : "Sao chép"}
                    </button>
                  </div>

                  {/* Warning highlight */}
                  <div className="flex items-start gap-2 bg-amber-50 border border-amber-300 rounded-lg px-3 py-2.5 mb-3">
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#d97706" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="flex-shrink-0 mt-0.5" aria-hidden="true"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z" /><line x1="12" y1="9" x2="12" y2="13" /><line x1="12" y1="17" x2="12.01" y2="17" /></svg>
                    <p className="text-xs font-semibold text-amber-800 leading-snug">
                      Hãy lưu lại mã này! Bạn sẽ cần mã để{" "}
                      <button type="button" onClick={() => setTab("track")} className="underline underline-offset-2 hover:text-amber-900">
                        tra cứu trạng thái yêu cầu
                      </button>{" "}
                      sau này.
                    </p>
                  </div>

                  {/* QR code */}
                  {qrDataUrl && (
                    <div className="flex flex-col items-center gap-2">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={qrDataUrl} alt="QR tra cứu yêu cầu" width={160} height={160} className="rounded-lg border border-emerald-200" />
                      <p className="text-[11px] text-emerald-700 text-center leading-snug">Quét QR để tra cứu ngay</p>
                      <a
                        href={qrDataUrl}
                        download={`yeu-cau-EMS-${new Date().toLocaleString("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }).replace(/[/:,\s]+/g, "-").replace(/-+/g, "-")}.png`}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-emerald-300 bg-white text-emerald-700 text-xs font-medium hover:bg-emerald-50 transition-all"
                      >
                        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="7 10 12 15 17 10" /><line x1="12" y1="15" x2="12" y2="3" /></svg>
                        Tải QR (.png)
                      </a>
                    </div>
                  )}
                </>
              )}
              {!successResult.lookupPhrase && (
                <button type="button" onClick={() => setTab("track")} className="text-xs text-emerald-700 underline underline-offset-2">
                  Tra cứu trạng thái
                </button>
              )}
            </div>
          </div>
        )}

        {tab === "create" && (
          <PublicForm onSuccess={(r) => setSuccessResult({ id: r.id, lookupPhrase: r.lookupPhrase, submitterEmail: r.submitterEmail, submitterName: r.submitterName })} />
        )}
        {tab === "track" && (
          <PublicRequestList initialPhrase={initialPhrase || undefined} />
        )}
      </main>

      <footer className="text-center py-4 text-[11px] text-muted">
        CTD EMS Portal · <a href="/login" className="inline-flex items-center gap-1 font-semibold text-turquoise hover:underline transition-colors">Đăng nhập →</a>
      </footer>
    </div>
  );
}
