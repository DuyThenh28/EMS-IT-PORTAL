"use client";
import React from "react";
import { CheckCircle2, Clock, AlertCircle, XCircle } from "lucide-react";
import type { BusinessTripApprovalLog, BtStatus } from "@/types/business-trip";

interface BusinessTripTimelineProps {
  status: BtStatus;
  currentStep: number;
  totalSteps: number;
  logs?: BusinessTripApprovalLog[];
}

export function BusinessTripTimeline({
  status,
  currentStep,
  totalSteps,
  logs = [],
}: BusinessTripTimelineProps) {
  // Định nghĩa các bước chính trong quy trình (Luồng 2 cấp duyệt: Quản lý trực tiếp -> Trưởng BP / BOD)
  const steps = [
    { title: "Tạo yêu cầu", stepNumber: 0, roleName: "Người đề xuất" },
    {
      title: "Duyệt Cấp 1",
      stepNumber: 1,
      roleName: "Quản lý trực tiếp",
    },
    ...(totalSteps >= 2
      ? [{ title: "Duyệt Cấp 2 (Cuối)", stepNumber: 2, roleName: "Trưởng BP / BOD" }]
      : []),
    ...(totalSteps >= 3
      ? [{ title: "Duyệt Cấp 3", stepNumber: 3, roleName: "Ban Tổng Giám đốc" }]
      : []),
    { title: "Hành chính đặt dịch vụ", stepNumber: totalSteps + 1, roleName: "Hành chính" },
    { title: "Hoàn tất chuyến đi", stepNumber: totalSteps + 2, roleName: "Hệ thống" },
  ];

  return (
    <div className="bg-surface rounded-xl border border-border p-5 shadow-sm">
      <h3 className="text-base font-bold text-main mb-4 flex items-center gap-2">
        <Clock className="w-5 h-5 text-turquoise" />
        Tiến trình phê duyệt & xử lý
      </h3>

      {/* Stepper bar: dọc trên Mobile (< md), ngang trên Desktop (>= md) */}
      <div className="relative mb-8">
        <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-4 md:gap-2 relative">
          {/* Desktop horizontal connector line */}
          <div className="hidden md:block absolute top-4 left-4 right-4 h-0.5 bg-slate-200 dark:bg-slate-700 z-0" />
          {/* Mobile vertical connector line */}
          <div className="md:hidden absolute top-4 bottom-4 left-4 w-0.5 bg-slate-200 dark:bg-slate-700 z-0" />
          {steps.map((s, idx) => {
            const isPast =
              status === "CONFIRMED" ||
              (status !== "REJECTED" &&
                status !== "CANCELLED" &&
                ((status === "WAITING_FOR_ADMINISTRATIVE" && idx < steps.length - 1) ||
                  (status === "WAITING_FOR_APPROVAL" && idx < currentStep)));

            const isCurrent =
              (status === "WAITING_FOR_APPROVAL" && idx === currentStep) ||
              (status === "WAITING_FOR_ADMINISTRATIVE" && idx === steps.length - 2) ||
              (status === "CONFIRMED" && idx === steps.length - 1);

            return (
              <div
                key={idx}
                className="relative z-10 flex flex-row md:flex-col items-center md:flex-1 gap-3 md:gap-0"
              >
                <div
                  className={`w-9 h-9 rounded-full flex items-center justify-center font-bold text-xs shrink-0 transition-all ${
                    status === "REJECTED" && isCurrent
                      ? "bg-red-500 text-white ring-4 ring-red-100 dark:ring-red-950"
                      : status === "CANCELLED" && isCurrent
                      ? "bg-slate-500 text-white ring-4 ring-slate-100 dark:ring-slate-800"
                      : isPast
                      ? "bg-turquoise text-white ring-4 ring-turquoise/20"
                      : isCurrent
                      ? "bg-navy text-white ring-4 ring-navy/20 animate-pulse"
                      : "bg-surface border-2 border-slate-300 dark:border-slate-600 text-muted"
                  }`}
                >
                  {isPast ? <CheckCircle2 className="w-5 h-5" /> : idx + 1}
                </div>
                <div className="md:mt-2 text-left md:text-center min-w-0">
                  <div className="text-xs font-semibold text-main">{s.title}</div>
                  <div className="text-[11px] text-muted">{s.roleName}</div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Lịch sử phê duyệt chi tiết (Logs) */}
      {logs.length > 0 && (
        <div className="mt-4 border-t border-border pt-4">
          <div className="text-xs font-semibold uppercase tracking-wider text-muted mb-3">
            Lịch sử hành động
          </div>
          <div className="space-y-3">
            {logs.map((log) => {
              const isApproved =
                log.action === "APPROVED" ||
                log.action === "CONFIRMED" ||
                log.action === "RESCHEDULE_APPROVED" ||
                log.action === "CANCEL_APPROVED";
              const isRejected =
                log.action === "REJECTED" ||
                log.action === "CANCEL_REJECTED" ||
                log.action === "RESCHEDULE_REJECTED";
              const isUpdateReq =
                log.action === "REQUEST_UPDATE" ||
                log.action === "CANCEL_REQUESTED" ||
                log.action === "RESCHEDULE_REQUESTED";
              const isResubmitted = log.action === "RESUBMITTED";

              return (
                <div
                  key={log.id}
                  className={`flex items-start gap-3 p-3 rounded-lg border text-xs ${
                    isResubmitted
                      ? "bg-sky-50/70 dark:bg-sky-950/30 border-sky-200 dark:border-sky-800"
                      : "bg-app/50 border-border/60"
                  }`}
                >
                  <div className="mt-0.5">
                    {isApproved ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                    ) : isRejected ? (
                      <XCircle className="w-4 h-4 text-red-500" />
                    ) : isUpdateReq ? (
                      <AlertCircle className="w-4 h-4 text-amber-500" />
                    ) : (
                      <Clock className="w-4 h-4 text-turquoise" />
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-main">
                        {log.actorName}{" "}
                        <span className="font-normal text-muted">({log.actorEmail})</span>
                      </span>
                      <span className="text-[11px] text-muted">
                        {new Date(log.recordTime).toLocaleString("vi-VN")}
                      </span>
                    </div>
                    <div className="text-muted mt-0.5 font-medium">{log.stepName}</div>
                    {log.comment && (
                      <div className="mt-1.5 p-2 bg-surface rounded border border-border/80 text-main italic">
                        &ldquo;{log.comment}&rdquo;
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
