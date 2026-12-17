import React from "react";

export function cn(...classes: (string | undefined | null | false)[]): string {
  return classes.filter(Boolean).join(" ");
}

export function formatRoomDisplayName(room?: { name?: string | null; floor?: number | string | null } | null): string {
  if (!room || !room.name) return "—";
  const name = room.name.trim();
  if (!room.floor) return name;
  const floorStr = String(room.floor).trim();
  if (name.toLowerCase().includes("tầng")) return name;
  return `${name} - Tầng ${floorStr}`;
}

export function formatDate(date: string | Date): string {
  return new Date(date).toLocaleDateString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export interface DurationParts {
  days: number;
  hours: number;
  minutes: number;
}

export function getDurationParts(ms: number, roundMinutes: "floor" | "ceil" = "floor"): DurationParts {
  const absMs = Math.abs(ms);
  const days = Math.floor(absMs / 86_400_000);
  const hours = Math.floor(absMs / 3_600_000);
  const minutes = roundMinutes === "ceil"
    ? Math.ceil(absMs / 60_000)
    : Math.floor(absMs / 60_000);
  return { days, hours, minutes };
}

export function formatDurationVi(ms: number): string {
  const { days, hours, minutes } = getDurationParts(ms, "floor");
  const min = minutes % 60;
  const hour = hours % 24;
  if (days > 0) return `${days}d ${hour}h`;
  if (hour > 0) return `${hour}h ${min}m`;
  return `${min}m`;
}

export function timeAgo(date: string | Date): string {
  const now = Date.now();
  const then = new Date(date).getTime();
  const diff = now - then;
  if (diff < 0) return formatDate(date);
  const { days, hours, minutes } = getDurationParts(diff, "floor");
  if (minutes < 1) return "Vừa xong";
  if (minutes < 60) return `${minutes} phút trước`;
  if (hours < 24) return `${hours} giờ trước`;
  if (days < 7) return `${days} ngày trước`;
  return formatDate(date);
}

export function formatDateOnly(date: string | Date): string {
  return new Date(date).toLocaleDateString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

export function getInitials(name: string): string {
  return name
    .split(" ")
    .map((w) => w[0])
    .slice(-2)
    .join("")
    .toUpperCase();
}

/**
 * Detects HTTP/HTTPS/WWW URLs in text and renders them as clickable links.
 */
export function renderTextWithLinks(text: string | null | undefined): React.ReactNode {
  if (!text) return null;
  const urlRegex = /(https?:\/\/[^\s<]+|www\.[^\s<]+)/gi;
  const parts = text.split(urlRegex);

  return parts.map((part, i) => {
    if (!part) return null;
    if (part.match(/^(https?:\/\/|www\.)/i)) {
      const href = part.match(/^www\./i) ? `https://${part}` : part;
      const cleanHref = href.replace(/[.,;)]+$/, "");
      const cleanDisplay = part.replace(/[.,;)]+$/, "");
      const trailing = part.slice(cleanDisplay.length);

      return React.createElement(
        React.Fragment,
        { key: i },
        React.createElement(
          "a",
          {
            href: cleanHref,
            target: "_blank",
            rel: "noopener noreferrer",
            className: "text-teal-600 dark:text-turquoise hover:underline break-all",
            onClick: (e: React.MouseEvent) => e.stopPropagation(),
          },
          cleanDisplay
        ),
        trailing
      );
    }
    return part;
  });
}

export function removeVietnameseTones(str: string): string {
    return str
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/đ/g, "d")
        .replace(/Đ/g, "D");
}

export function reqCode(req: any): string {
    if (!req) return "";
    if (req.code) return String(req.code).replace(/^#/, "");
    const rawPrefix = req.room?.id
        ? req.room.id.split("-")[0]
        : (req.title ?? "REQ").slice(0, 3);
    const prefix = removeVietnameseTones(rawPrefix).toUpperCase();
    const idPart = String(req.id ?? "").slice(-4).toUpperCase() || "----";
    return `${prefix}-${idPart}`;
}

export function formatDateTimeRange(startStr?: string | null, endStr?: string | null): string {
    if (!startStr || !endStr) return "—";
    try {
        const start = new Date(startStr);
        const end = new Date(endStr);
        const date = start.toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric" });
        const startTime = start.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit", hour12: false });
        const endTime = end.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit", hour12: false });
        return `${date} (${startTime} - ${endTime})`;
    } catch {
        return "—";
    }
}
