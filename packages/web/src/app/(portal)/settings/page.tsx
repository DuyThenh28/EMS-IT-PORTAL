"use client";
import { useState } from "react";
import { useSession } from "next-auth/react";
import { TopBar } from "@/components/layout/TopBar";
import { Button } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";
import { Spinner } from "@/components/ui/Spinner";
import { Mail, MessageSquare, BellRing } from "lucide-react";

type NotifPref = "EMAIL" | "TEAMS" | "BOTH";

const PREF_OPTIONS: { value: NotifPref; label: string; description: string; icon: React.ReactNode }[] = [
  {
    value:       "EMAIL",
    label:       "Chỉ Email",
    description: "Nhận thông báo qua email công ty.",
    icon:        <Mail size={18} />,
  },
  {
    value:       "TEAMS",
    label:       "Chỉ Teams",
    description: "Nhận thông báo qua Microsoft Teams chat.",
    icon:        <MessageSquare size={18} />,
  },
  {
    value:       "BOTH",
    label:       "Email + Teams",
    description: "Nhận thông báo ở cả hai kênh.",
    icon:        <BellRing size={18} />,
  },
];

export default function SettingsPage() {
  const { data: session, update: updateSession } = useSession();
  const { toast } = useToast();

  const currentPref = (session?.user as any)?.notifPref as NotifPref ?? "BOTH";
  const [pref, setPref]         = useState<NotifPref>(currentPref);
  const [saving, setSaving]     = useState(false);

  async function save() {
    setSaving(true);
    try {
      const res = await fetch("/api/users/me/preferences", {
        method:  "PATCH",
        headers: { "Content-Type": "application/json" },
        body:    JSON.stringify({ notifPref: pref }),
      });
      if (!res.ok) throw new Error("Lỗi lưu cài đặt");
      await updateSession({ notifPref: pref });
      toast("Đã lưu cài đặt thông báo", "success");
    } catch {
      toast("Không thể lưu cài đặt", "error");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex flex-col h-full overflow-auto">
      <TopBar title="Cài đặt" />

      <div className="flex-1 p-6 max-w-xl mx-auto w-full space-y-6">
        {/* Notification preferences */}
        <div className="bg-surface rounded-card border border-border shadow-card p-6">
          <h2 className="text-base font-semibold text-main mb-1">Thông báo</h2>
          <p className="text-sm text-muted mb-5">Chọn cách nhận thông báo khi có cập nhật yêu cầu.</p>

          <div className="space-y-3">
            {PREF_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                onClick={() => setPref(opt.value)}
                className={`w-full flex items-center gap-4 p-4 rounded-card border-2 text-left transition-all ${
                  pref === opt.value
                    ? "border-turquoise bg-turquoise/5"
                    : "border-border hover:border-border"
                }`}
              >
                <div className={`flex-shrink-0 w-9 h-9 rounded-lg flex items-center justify-center ${
                  pref === opt.value ? "bg-turquoise text-white" : "bg-app text-muted"
                }`}>
                  {opt.icon}
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-main">{opt.label}</p>
                  <p className="text-xs text-muted">{opt.description}</p>
                </div>
                <div className={`ml-auto flex-shrink-0 w-4 h-4 rounded-full border-2 flex items-center justify-center ${
                  pref === opt.value ? "border-turquoise bg-turquoise" : "border-border"
                }`}>
                  {pref === opt.value && <span className="w-1.5 h-1.5 rounded-full bg-white" />}
                </div>
              </button>
            ))}
          </div>

          <div className="mt-5 flex justify-end">
            <Button
              variant="primary"
              onClick={save}
              disabled={saving || pref === currentPref}
            >
              {saving ? <Spinner /> : "Lưu cài đặt"}
            </Button>
          </div>
        </div>

        {/* Account info */}
        <div className="bg-surface rounded-card border border-border shadow-card p-6">
          <h2 className="text-base font-semibold text-main mb-4">Tài khoản</h2>
          <div className="space-y-3 text-sm">
            <div className="flex justify-between">
              <span className="text-muted">Tên</span>
              <span className="font-medium text-main">{session?.user?.name ?? "—"}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted">Email</span>
              <span className="font-medium text-main">{session?.user?.email ?? "—"}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted">Vai trò</span>
              <span className="font-medium text-main">{(session?.user as any)?.role ?? "—"}</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
