"use client";
import { useState } from "react";
import useSWR from "swr";
import { Bell, BellOff } from "lucide-react";
import { cn, getInitials } from "@/lib/utils";

interface Watcher {
  userId: string;
  user:   { id: string; name: string; email: string };
}

const fetcher = (url: string) => fetch(url).then((r) => r.json());

export function WatcherButton({
  requestId,
  currentUserId,
}: {
  requestId:     string;
  currentUserId: string;
}) {
  const { data: watchers = [], mutate } = useSWR<Watcher[]>(
    `/api/requests/${requestId}/watchers`,
    fetcher
  );
  const [loading, setLoading] = useState(false);

  const isWatching = watchers.some((w) => w.userId === currentUserId);

  async function toggle() {
    setLoading(true);
    try {
      const method = isWatching ? "DELETE" : "POST";
      const res = await fetch(`/api/requests/${requestId}/watchers`, { method });
      if (res.ok) await mutate();
    } finally {
      setLoading(false);
    }
  }

  const MAX_SHOWN = 3;
  const shown   = watchers.slice(0, MAX_SHOWN);
  const overflow = watchers.length - MAX_SHOWN;

  return (
    <div className="flex items-center gap-2">
      {/* Avatar stack */}
      {watchers.length > 0 && (
        <div className="flex -space-x-1.5">
          {shown.map((w) => (
            <span
              key={w.userId}
              title={w.user.name}
              className="w-6 h-6 rounded-full bg-app border-2 border-white flex items-center justify-center text-[10px] font-bold text-muted flex-shrink-0"
            >
              {getInitials(w.user.name)}
            </span>
          ))}
          {overflow > 0 && (
            <span className="w-6 h-6 rounded-full bg-border border-2 border-white flex items-center justify-center text-[9px] font-bold text-muted flex-shrink-0">
              +{overflow}
            </span>
          )}
        </div>
      )}

      {/* Toggle button */}
      <button
        onClick={toggle}
        disabled={loading}
        className={cn(
          "flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors disabled:opacity-50",
          isWatching
            ? "bg-turquoise/15 text-cyan-700 hover:bg-turquoise/25"
            : "bg-app text-muted hover:bg-app"
        )}
      >
        {isWatching ? <Bell size={12} /> : <BellOff size={12} />}
        {isWatching ? "Đang theo dõi" : "Theo dõi"}
      </button>
    </div>
  );
}
