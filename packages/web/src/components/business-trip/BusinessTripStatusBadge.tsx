"use client";
import React from "react";
import type { BtStatus } from "@/types/business-trip";

interface StatusBadgeProps {
  status: BtStatus | string;
  currentStep?: number | null;
  className?: string;
}

export function getBusinessTripStatusText(
  status: BtStatus | string,
  currentStep?: number | null
): string {
  const norm = String(status || "").trim().toUpperCase();
  const step = Number(currentStep) > 0 ? Number(currentStep) : 1;

  if (norm === "WAITING_FOR_APPROVAL" || norm === "PENDING") {
    if (step === 1) return "Chờ Manager duyệt";
    if (step === 2) return "Chờ BOD duyệt";
    return "Chờ Giám Đốc QTNNL duyệt";
  }
  if (norm === "PENDING_MANAGER" || norm === "PENDING_L1") return "Chờ Manager duyệt";
  if (norm === "PENDING_BOD" || norm === "PENDING_L2") return "Chờ BOD duyệt";
  if (norm === "PENDING_L3" || norm === "PENDING_HUONG") return "Chờ Giám Đốc QTNNL duyệt";
  if (norm === "WAITING_FOR_ADMINISTRATIVE" || norm === "APPROVED") {
    return "Đã duyệt — Chờ xuất vé / phòng";
  }
  if (norm === "CONFIRMED" || norm === "COMPLETED") return "Đã hoàn tất vé & dịch vụ";
  if (norm === "REQUEST_UPDATE") return "Cần bổ sung thông tin";
  if (norm === "REJECTED") return "Bị từ chối";
  if (norm === "CANCEL_REQUESTED") return "Chờ duyệt hủy chuyến";
  if (norm === "RESCHEDULE_REQUESTED") return "Chờ duyệt đổi lịch";
  if (norm === "CANCELLED") return "Đã hủy chuyến";
  if (norm === "DRAFT") return "Bản nháp";

  return STATUS_CONFIG[norm]?.label || "Chờ phê duyệt";
}

const STATUS_CONFIG: Record<
  string,
  { label: string; bg: string; text: string; border: string; dot: string }
> = {
  DRAFT: {
    label: "Bản nháp",
    bg: "bg-slate-50 dark:bg-slate-800/60",
    text: "text-slate-700 dark:text-slate-300",
    border: "border-slate-200 dark:border-slate-700",
    dot: "bg-slate-400",
  },
  WAITING_FOR_APPROVAL: {
    label: "Chờ phê duyệt",
    bg: "bg-amber-50 dark:bg-amber-950/40",
    text: "text-amber-800 dark:text-amber-300",
    border: "border-amber-200 dark:border-amber-800",
    dot: "bg-amber-500",
  },
  REQUEST_UPDATE: {
    label: "Cần bổ sung",
    bg: "bg-orange-50 dark:bg-orange-950/40",
    text: "text-orange-800 dark:text-orange-300",
    border: "border-orange-200 dark:border-orange-800",
    dot: "bg-orange-500",
  },
  WAITING_FOR_ADMINISTRATIVE: {
    label: "Chờ xuất vé / phòng",
    bg: "bg-sky-50 dark:bg-sky-950/40",
    text: "text-sky-800 dark:text-sky-300",
    border: "border-sky-200 dark:border-sky-800",
    dot: "bg-sky-500",
  },
  CONFIRMED: {
    label: "Đã hoàn tất vé & dịch vụ",
    bg: "bg-teal-50 dark:bg-teal-500/[0.12]",
    text: "text-teal-800 dark:text-teal-300",
    border: "border-teal-700/20 dark:border-teal-400/25",
    dot: "bg-teal-700 dark:bg-teal-400",
  },
  REJECTED: {
    label: "Bị từ chối",
    bg: "bg-rose-50 dark:bg-rose-950/40",
    text: "text-rose-800 dark:text-rose-300",
    border: "border-rose-200 dark:border-rose-800",
    dot: "bg-rose-500",
  },
  CANCELLED: {
    label: "Đã hủy",
    bg: "bg-slate-100 dark:bg-slate-800/40",
    text: "text-slate-600 dark:text-slate-400",
    border: "border-slate-200 dark:border-slate-700",
    dot: "bg-slate-400",
  },
  CANCEL_REQUESTED: {
    label: "Chờ duyệt hủy chuyến",
    bg: "bg-amber-50 dark:bg-amber-950/40",
    text: "text-amber-800 dark:text-amber-300",
    border: "border-amber-300 dark:border-amber-800",
    dot: "bg-amber-500 animate-pulse",
  },
  RESCHEDULE_REQUESTED: {
    label: "Chờ duyệt đổi lịch",
    bg: "bg-amber-50 dark:bg-amber-950/40",
    text: "text-amber-800 dark:text-amber-300",
    border: "border-amber-300 dark:border-amber-800",
    dot: "bg-amber-500 animate-pulse",
  },
};

export function BusinessTripStatusBadge({ status, currentStep, className = "" }: StatusBadgeProps) {
  const config = STATUS_CONFIG[status] || STATUS_CONFIG.DRAFT;
  const label =
    status === "WAITING_FOR_APPROVAL" && currentStep
      ? getBusinessTripStatusText(status, currentStep)
      : config.label;

  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-xs font-semibold border ${config.bg} ${config.text} ${config.border} whitespace-nowrap ${className}`}
    >
      <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${config.dot}`} />
      <span>{label}</span>
    </span>
  );
}
