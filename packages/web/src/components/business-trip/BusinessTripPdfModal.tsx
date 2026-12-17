"use client";
import React, { useRef, useState } from "react";
import {
  CheckCircle2,
  Clock,
  Download,
  FileText,
  Globe,
  Loader2,
  Plane,
  Printer,
  X,
} from "lucide-react";
import { useToast } from "@/components/ui/Toast";
import type {
  BusinessTripRequest,
  BusinessTripAdminAttachment,
} from "@/types/business-trip";
import { formatAirportDisplay } from "@/lib/business-trip-locations";
import { formatTicketDataForDisplay } from "@/lib/business-trip-ticket";
import {
  extractVnDateTimeParts,
  parseAirportDisplayParts,
  parseEstimatedDateTimeParts,
  resolveAirlineFromFlightCode,
} from "@/lib/business-trip-flight-ui";

const STAY_PROVINCE_LABELS: Record<string, string> = {
  HP: "Tp.Hải Phòng",
  HN: "Tp.Hà Nội",
  ĐN: "Tp.Đà Nẵng",
  DN: "Tp.Đà Nẵng",
  VT: "Tp.Vũng Tàu",
  HCM: "Tp.Hồ Chí Minh",
};

function formatStayPlaceForPdf(st: {
  stayType?: string | null;
  province?: string | null;
  confirmedHotelName?: string | null;
  hotelName?: string | null;
  location?: string | null;
  officialHouseBed?: { room?: { house?: { name?: string | null } | null } | null } | null;
}): string {
  const mapCode = (val?: string | null) => {
    const trimmed = (val || "").trim();
    if (!trimmed) return "";
    return STAY_PROVINCE_LABELS[trimmed.toUpperCase()] || STAY_PROVINCE_LABELS[trimmed] || trimmed;
  };
  const confirmed = st.confirmedHotelName?.trim();
  if (confirmed) return mapCode(confirmed);
  const isPublicHouse = st.stayType === "OFFICIAL_HOUSE" || st.stayType === "PUBLIC_HOUSE";
  if (isPublicHouse) {
    const provLabel = mapCode(st.province);
    const houseName = st.officialHouseBed?.room?.house?.name?.trim() || st.hotelName?.trim() || mapCode(st.location);
    if (provLabel && houseName && !houseName.toLowerCase().includes(provLabel.toLowerCase())) {
      return `[${provLabel}] ${houseName}`;
    }
    return houseName || provLabel || "—";
  }
  return st.hotelName?.trim() || mapCode(st.location) || mapCode(st.province) || "—";
}

function getUniqueApproverEmails(
  participants: BusinessTripRequest["participants"] | undefined,
  field: "lineManagerEmail" | "deptHeadEmail"
): string[] {
  return Array.from(
    new Set(
      (participants || [])
        .map((p) => (p[field] || "").trim().toLowerCase())
        .filter(Boolean)
    )
  );
}

function toAuthorizedFileUrlForPdf(tripId: string, rawUrl: string): string {
  const trimmed = (rawUrl || "").trim();
  if (!trimmed) return "";
  if (trimmed.startsWith("/uploads/")) {
    return `/api/business-trips/${encodeURIComponent(tripId)}/files?url=${encodeURIComponent(trimmed)}`;
  }
  return trimmed;
}

export interface FourStepFlowItem {
  stepNumber: number;
  title: string;
  subtitle: string;
  actorName: string;
  actorEmail: string;
  badgeText: "Submitted" | "Approved" | "Completed" | "Pending" | "Rejected" | "Cancelled";
  badgeTone: "blue" | "green" | "amber" | "red" | "slate";
  timestamp: string | null;
  comment?: string | null;
}

export function getTrackingUrl(tripId: string): string {
  const origin =
    typeof window !== "undefined" && window.location?.origin
      ? window.location.origin
      : (process.env.NEXT_PUBLIC_FRONTEND_URL || "http://localhost:3033").replace(/\/$/, "");
  return `${origin}/business-trip/track/${tripId}`;
}

export function getAllTripAttachments(
  trip: BusinessTripRequest
): BusinessTripAdminAttachment[] {
  const list: BusinessTripAdminAttachment[] = [];
  const rawAdmin = Array.isArray(trip.adminAttachments) ? trip.adminAttachments : [];

  for (const item of rawAdmin) {
    if (item && item.fileUrl) {
      list.push({
        id: item.id || `att-${list.length}`,
        fileName: item.fileName || `Ve-cong-tac-${list.length + 1}.pdf`,
        fileUrl: item.fileUrl,
        flightLeg: item.flightLeg || "GENERAL",
        itineraryId: item.itineraryId || null,
        fileSize: item.fileSize ?? null,
        mimeType: item.mimeType ?? null,
        bookingCode: item.bookingCode ?? null,
        flightNumber: item.flightNumber ?? null,
        actualCost: item.actualCost ?? null,
        uploadedAt: item.uploadedAt || trip.adminUploadedAt || trip.updatedAt,
        uploadedBy: item.uploadedBy || "Bộ phận Hành chính",
        uploadedByEmail: item.uploadedByEmail || null,
      });
    }
  }

  // Bổ sung vé từ itinerary nếu chưa nằm trong adminAttachments
  (trip.itineraries || []).forEach((it, idx) => {
    const legFileUrl = it.ticketFileUrl || it.ticketAttachmentUrl;
    if (legFileUrl && !list.some((a) => a.fileUrl === legFileUrl)) {
      list.push({
        id: `it-att-${it.id || idx}`,
        fileName: `Ve-may-bay-${it.fromLocation}-${it.toLocation}.pdf`,
        fileUrl: legFileUrl,
        flightLeg: it.isReturnTrip || idx > 0 ? "RETURN" : "DEPARTURE",
        itineraryId: it.id || null,
        bookingCode: it.pnr || it.bookingCode || null,
        flightNumber: it.flightCode || it.flightNumber || null,
        actualCost:
          it.ticketPrice !== undefined && it.ticketPrice !== null
            ? Number(it.ticketPrice)
            : it.actualCost !== undefined && it.actualCost !== null
            ? Number(it.actualCost)
            : null,
        uploadedAt: trip.adminUploadedAt || trip.updatedAt,
        uploadedBy: "Bộ phận Hành chính",
      });
    }
  });

  return list;
}

export function resolveFourStepFlow(trip: BusinessTripRequest): FourStepFlowItem[] {
  const logs = trip.approvalLogs || [];
  const p0 = trip.participants?.[0];

  // Step 1: Create Request
  const submitLog =
    logs.find((l) => l.action === "SUBMITTED" || l.step === 0) || logs[0];
  const creatorName =
    trip.requester?.name ||
    trip.creator?.name ||
    submitLog?.actorName ||
    p0?.fullName ||
    "Người đề xuất";
  const creatorEmail =
    trip.requester?.email ||
    trip.creator?.email ||
    submitLog?.actorEmail ||
    p0?.businessEmail ||
    "—";

  // Step 2: Approval (Line Manager - Level 1)
  const l1ApprovedLog = [...logs]
    .reverse()
    .find((l) => l.step === 1 && l.action === "APPROVED");
  const l1RejectedLog = [...logs]
    .reverse()
    .find((l) => l.step === 1 && l.action === "REJECTED");

  const isPastL1 =
    Boolean(l1ApprovedLog) ||
    (trip.status === "WAITING_FOR_APPROVAL" && trip.currentStep >= 2) ||
    trip.status === "WAITING_FOR_ADMINISTRATIVE" ||
    trip.status === "CONFIRMED";

  const l1Status: FourStepFlowItem["badgeText"] =
    l1RejectedLog || (trip.status === "REJECTED" && trip.currentStep === 1)
      ? "Rejected"
      : isPastL1
      ? "Approved"
      : trip.status === "CANCELLED"
      ? "Cancelled"
      : "Pending";

  const l1Tone: FourStepFlowItem["badgeTone"] =
    l1Status === "Approved"
      ? "green"
      : l1Status === "Rejected"
      ? "red"
      : l1Status === "Cancelled"
      ? "slate"
      : "amber";

  const isForeignTrip =
    trip.departureRegion === "ABROAD" ||
    trip.administrativeRegion === "ABROAD" ||
    Boolean(trip.foreignTripFormUrl && trip.foreignTripFormUrl.trim()) ||
    Number(trip.totalSteps) >= 3;

  // Step 3: Approval (BOD / Level 2)
  const l2ApprovedLog = [...logs]
    .reverse()
    .find((l) => l.step === 2 && l.action === "APPROVED");
  const l2RejectedLog = [...logs]
    .reverse()
    .find((l) => l.step === 2 && l.action === "REJECTED");

  const isPastL2 =
    Boolean(l2ApprovedLog) ||
    (trip.status === "WAITING_FOR_APPROVAL" && trip.currentStep >= 3) ||
    trip.status === "WAITING_FOR_ADMINISTRATIVE" ||
    trip.status === "CONFIRMED";

  const l2Status: FourStepFlowItem["badgeText"] =
    l2RejectedLog || (trip.status === "REJECTED" && trip.currentStep === 2)
      ? "Rejected"
      : isPastL2
      ? "Approved"
      : trip.status === "CANCELLED"
      ? "Cancelled"
      : "Pending";

  const l2Tone: FourStepFlowItem["badgeTone"] =
    l2Status === "Approved"
      ? "green"
      : l2Status === "Rejected"
      ? "red"
      : l2Status === "Cancelled"
      ? "slate"
      : "amber";

  // Step 3B (Chỉ đơn Nước ngoài): Approval Cấp 3 — Giám Đốc QTNNL
  const l3ApprovedLog = [...logs]
    .reverse()
    .find((l) => l.step === 3 && l.action === "APPROVED");
  const l3RejectedLog = [...logs]
    .reverse()
    .find((l) => l.step === 3 && l.action === "REJECTED");

  const isPastL3 =
    Boolean(l3ApprovedLog) ||
    (isForeignTrip &&
      (trip.status === "WAITING_FOR_ADMINISTRATIVE" ||
        trip.status === "CONFIRMED"));

  const l3Status: FourStepFlowItem["badgeText"] =
    l3RejectedLog || (trip.status === "REJECTED" && trip.currentStep >= 3)
      ? "Rejected"
      : isPastL3
      ? "Approved"
      : trip.status === "CANCELLED"
      ? "Cancelled"
      : "Pending";

  const l3Tone: FourStepFlowItem["badgeTone"] =
    l3Status === "Approved"
      ? "green"
      : l3Status === "Rejected"
      ? "red"
      : l3Status === "Cancelled"
      ? "slate"
      : "amber";

  // Step cuối: Hành Chính
  const adminConfirmedLog = [...logs]
    .reverse()
    .find((l) => l.action === "CONFIRMED" || l.stepName === "Administrative Upload");
  const isStep4Completed =
    Boolean(trip.adminUploadedAt) ||
    trip.status === "CONFIRMED" ||
    Boolean(adminConfirmedLog && adminConfirmedLog.action === "CONFIRMED");

  const step4Status: FourStepFlowItem["badgeText"] =
    trip.status === "CANCELLED"
      ? "Cancelled"
      : isStep4Completed
      ? "Completed"
      : "Pending";

  const step4Tone: FourStepFlowItem["badgeTone"] =
    step4Status === "Completed"
      ? "green"
      : step4Status === "Cancelled"
      ? "slate"
      : "amber";

  const l1ApproverEmails = getUniqueApproverEmails(trip.participants, "lineManagerEmail");
  const l2ApproverEmails = getUniqueApproverEmails(trip.participants, "deptHeadEmail");
  const l1EmailsJoined = l1ApproverEmails.join(", ");
  const l2EmailsJoined = l2ApproverEmails.join(", ");

  const steps: FourStepFlowItem[] = [
    {
      stepNumber: 1,
      title: "Create Request",
      subtitle: "Khởi tạo phiếu đăng ký công tác",
      actorName: creatorName,
      actorEmail: creatorEmail,
      badgeText: "Submitted",
      badgeTone: "blue",
      timestamp: submitLog?.recordTime || trip.createdAt,
      comment: submitLog?.comment || null,
    },
    {
      stepNumber: 2,
      title: "Approval (Line Manager)",
      subtitle: "Phê duyệt Cấp 1 — Quản lý trực tiếp",
      actorName:
        l1ApprovedLog?.actorName ||
        l1RejectedLog?.actorName ||
        (l1ApproverEmails.length > 1
          ? `Quản lý trực tiếp (${l1ApproverEmails.length} người)`
          : l1EmailsJoined || "Quản lý trực tiếp"),
      actorEmail:
        l1ApprovedLog?.actorEmail ||
        l1RejectedLog?.actorEmail ||
        l1EmailsJoined ||
        "—",
      badgeText: l1Status,
      badgeTone: l1Tone,
      timestamp: l1ApprovedLog?.recordTime || l1RejectedLog?.recordTime || null,
      comment: l1ApprovedLog?.comment || l1RejectedLog?.comment || null,
    },
    {
      stepNumber: 3,
      title: "Approval (BOD / Level 2)",
      subtitle: "Phê duyệt Cấp 2 — Trưởng BP / Ban Giám đốc",
      actorName:
        l2ApprovedLog?.actorName ||
        l2RejectedLog?.actorName ||
        (l2ApproverEmails.length > 1
          ? `Trưởng Bộ phận / BOD (${l2ApproverEmails.length} người)`
          : l2EmailsJoined || "Trưởng Bộ phận / BOD"),
      actorEmail:
        l2ApprovedLog?.actorEmail ||
        l2RejectedLog?.actorEmail ||
        l2EmailsJoined ||
        "—",
      badgeText: l2Status,
      badgeTone: l2Tone,
      timestamp: l2ApprovedLog?.recordTime || l2RejectedLog?.recordTime || null,
      comment: l2ApprovedLog?.comment || l2RejectedLog?.comment || null,
    },
  ];

  if (isForeignTrip) {
    steps.push({
      stepNumber: 4,
      title: "Giám Đốc QTNNL (Level 3)",
      subtitle: "Phê duyệt Cấp 3 — Bắt buộc đi Nước ngoài",
      actorName:
        l3ApprovedLog?.actorName ||
        l3RejectedLog?.actorName ||
        "Giám Đốc QTNNL",
      actorEmail:
        l3ApprovedLog?.actorEmail ||
        l3RejectedLog?.actorEmail ||
        "—",
      badgeText: l3Status,
      badgeTone: l3Tone,
      timestamp: l3ApprovedLog?.recordTime || l3RejectedLog?.recordTime || null,
      comment: l3ApprovedLog?.comment || l3RejectedLog?.comment || null,
    });
  }

  steps.push({
    stepNumber: isForeignTrip ? 5 : 4,
    title: "Hành Chính",
    subtitle: "Hành Chính xuất vé & xác nhận dịch vụ",
    actorName:
      adminConfirmedLog?.actorName ||
      (getAllTripAttachments(trip)[0]?.uploadedBy ?? "Hành Chính"),
    actorEmail:
      adminConfirmedLog?.actorEmail ||
      getAllTripAttachments(trip)[0]?.uploadedByEmail ||
      "hanhchinh@coteccons.vn",
    badgeText: step4Status,
    badgeTone: step4Tone,
    timestamp:
      trip.adminUploadedAt || adminConfirmedLog?.recordTime || null,
    comment: adminConfirmedLog?.comment || null,
  });

  return steps;
}

function fmtDateTime(d: string | null | undefined): string {
  if (!d) return "—";
  const dt = new Date(d);
  if (isNaN(dt.getTime())) return "—";
  return dt.toLocaleString("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    hour: "2-digit",
    minute: "2-digit",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

function fmtDateOnly(d: string | null | undefined): string {
  if (!d) return "—";
  const dt = new Date(d);
  if (isNaN(dt.getTime())) return "—";
  return dt.toLocaleDateString("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

function fmtVnd(amount: unknown): string {
  const num = Number(amount);
  if (isNaN(num) || num === 0) return "0 ₫";
  return new Intl.NumberFormat("vi-VN", {
    style: "currency",
    currency: "VND",
  }).format(num);
}

/** "1 giờ 55 phút" -> "~1g 55p" */
function formatCompactDurationForPdf(label: string | null | undefined): string {
  if (!label) return "";
  const trimmed = label.trim();
  if (!trimmed) return "";
  const compact = trimmed
    .replace(/\s*giờ\s*/gi, "g ")
    .replace(/\s*phút\s*/gi, "p")
    .replace(/\s+/g, " ")
    .trim();
  return compact.startsWith("~") ? compact : `~${compact}`;
}

/**
 * Tách giờ & ngày khởi hành chuẩn theo múi giờ Asia/Ho_Chi_Minh.
 * Ưu tiên estimatedTime (kể cả khi lưu ở dạng raw ISO như "2026-12-04T06:00:00.000Z") trước departureTime.
 */
function splitDateTimeForPdf(
  estimatedTime: string | null | undefined,
  departureTime: string | null | undefined
): { time: string; date: string } {
  const fromEst = parseEstimatedDateTimeParts(estimatedTime);
  if (fromEst) return { time: fromEst.time, date: fromEst.date };
  const fromEstIso = extractVnDateTimeParts(estimatedTime);
  if (fromEstIso) return { time: fromEstIso.time, date: fromEstIso.date };
  const fromDep = parseEstimatedDateTimeParts(departureTime);
  if (fromDep) return { time: fromDep.time, date: fromDep.date };
  const fromDepIso = extractVnDateTimeParts(departureTime);
  if (fromDepIso) return { time: fromDepIso.time, date: fromDepIso.date };
  const fallback = fmtDateTime(estimatedTime || departureTime);
  return { time: fallback, date: "" };
}

/** Chuẩn hóa mọi chuỗi thời gian (raw ISO, datetime-local, "HH:mm DD/MM/YYYY") sang "HH:mm · DD/MM/YYYY" (Asia/Ho_Chi_Minh). */
function formatDisplayDateTimeForPdf(
  estimatedTime: string | null | undefined,
  departureTime?: string | null | undefined
): string {
  const parts = splitDateTimeForPdf(estimatedTime, departureTime);
  if (parts.time && parts.date) {
    return `${parts.time} · ${parts.date}`;
  }
  return parts.time || "—";
}

function getStatusBadgeClassesForPdf(status: string): string {
  switch (status) {
    case "CONFIRMED":
      return "bg-emerald-50 text-emerald-700 border border-emerald-200";
    case "WAITING_FOR_ADMINISTRATIVE":
      return "bg-sky-50 text-sky-700 border border-sky-200";
    case "WAITING_FOR_APPROVAL":
    case "REQUEST_UPDATE":
    case "RESCHEDULE_REQUESTED":
      return "bg-amber-50 text-amber-700 border border-amber-200";
    case "REJECTED":
    case "CANCEL_REQUESTED":
      return "bg-rose-50 text-rose-700 border border-rose-200";
    default:
      return "bg-slate-100 text-slate-600 border border-slate-200";
  }
}

function getStepBadgeLabelForPdf(badgeText: FourStepFlowItem["badgeText"]): string {
  switch (badgeText) {
    case "Submitted":
      return "Đã gửi";
    case "Approved":
      return "Đã duyệt";
    case "Completed":
      return "Hoàn tất";
    case "Rejected":
      return "Từ chối";
    case "Cancelled":
      return "Đã hủy";
    default:
      return "Đang chờ";
  }
}

/** Dòng CCCD / Passport của hành khách cho bản PDF (đã che số). */
function formatPassengerIdLine(
  p: { idCardNumber?: string; passportNumber?: string; cccdExpiryDate?: string },
  formatDate: (d: string | null | undefined) => string
): string {
  const idCard = String(p.idCardNumber || "").replace(/\s+/g, "").trim();
  const passport = String(p.passportNumber || "").replace(/\s+/g, "").trim();
  const mask = (value: string) => value.length <= 4 ? value : `••••${value.slice(-4)}`;
  const expiry = p.cccdExpiryDate ? ` (HSD: ${formatDate(p.cccdExpiryDate)})` : "";
  if (!idCard && !passport) return "";
  if (!idCard || !passport || idCard === passport) {
    return `CCCD / Passport: ${mask(idCard || passport)}${expiry}`;
  }
  return `CCCD: ${mask(idCard)} · Passport: ${mask(passport)}${expiry}`;
}

interface BusinessTripPdfModalProps {
  trip: BusinessTripRequest;
  isOpen: boolean;
  onClose: () => void;
}

export function BusinessTripPdfModal({
  trip,
  isOpen,
  onClose,
}: BusinessTripPdfModalProps) {
  const { toast } = useToast();
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const [downloadingPdf, setDownloadingPdf] = useState(false);

  if (!isOpen) return null;

  const flowSteps = resolveFourStepFlow(trip);
  const attachments = getAllTripAttachments(trip);
  const participants = trip.participants || [];
  const itineraries = trip.itineraries || [];
  const stays = trip.stays || [];
  const p0 = participants[0];
  const fileCode = (trip.code || trip.id || "trip").trim();
  const pdfFileName = `Phieu-Cong-Tac-${fileCode}.pdf`;
  const isForeignTrip =
    trip.departureRegion === "ABROAD" ||
    trip.administrativeRegion === "ABROAD" ||
    Boolean(trip.foreignTripFormUrl && trip.foreignTripFormUrl.trim()) ||
    Number(trip.totalSteps) >= 3;
  const previewTotalCost = (() => {
    const flightSum = itineraries.reduce(
      (s, it) => s + (Number(it.ticketPrice ?? it.actualCost ?? 0) || 0),
      0
    );
    const staySum = stays.reduce(
      (s, st) => s + (Number(st.actualCost ?? 0) || 0),
      0
    );
    const liveSum = flightSum + staySum;
    if (liveSum > 0) return liveSum;
    if (Number(trip.actualCost || 0) > 0) return Number(trip.actualCost);
    return Number(trip.totalEstimateCost || 0);
  })();
  const previewStatusText =
    trip.status === "CONFIRMED"
      ? "Đã hoàn tất vé & dịch vụ"
      : trip.status === "WAITING_FOR_ADMINISTRATIVE"
      ? isForeignTrip
        ? "Đã duyệt 3 cấp - Chờ Hành Chính xử lý"
        : "Đã duyệt 2 cấp - Chờ Hành Chính xử lý"
      : trip.status === "WAITING_FOR_APPROVAL"
      ? `Đang chờ phê duyệt (Cấp ${trip.currentStep})`
      : trip.status === "REQUEST_UPDATE"
      ? "Cần bổ sung thông tin"
      : trip.status === "CANCEL_REQUESTED"
      ? "Chờ duyệt hủy chuyến"
      : trip.status === "RESCHEDULE_REQUESTED"
      ? "Chờ duyệt đổi lịch"
      : trip.status === "REJECTED"
      ? "Bị từ chối"
      : trip.status === "CANCELLED"
      ? "Đã hủy chuyến"
      : trip.status === "DRAFT"
      ? "Bản nháp"
      : trip.status;

  function handlePrintSheet() {
    const sheetEl = sheetRef.current;
    if (!sheetEl) return;

    const headStyles = Array.from(
      document.querySelectorAll<HTMLLinkElement | HTMLStyleElement>(
        'link[rel="stylesheet"], style'
      )
    )
      .map((node) => node.outerHTML)
      .join("\n");

    const iframe = document.createElement("iframe");
    iframe.setAttribute("aria-hidden", "true");
    iframe.style.position = "fixed";
    iframe.style.right = "0";
    iframe.style.bottom = "0";
    iframe.style.width = "0";
    iframe.style.height = "0";
    iframe.style.border = "0";
    iframe.style.visibility = "hidden";
    document.body.appendChild(iframe);

    const iframeDoc = iframe.contentDocument || iframe.contentWindow?.document;
    if (!iframeDoc || !iframe.contentWindow) {
      document.body.removeChild(iframe);
      toast("Không thể khởi tạo khung in. Vui lòng dùng nút Tải xuống PDF.", "error");
      return;
    }

    const safeTitle = `Phieu-Cong-Tac-${fileCode}`
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");

    iframeDoc.open();
    iframeDoc.write(`<!DOCTYPE html>
<html lang="vi" style="color-scheme: light;">
<head>
  <meta charset="UTF-8" />
  <title>${safeTitle}</title>
  ${headStyles}
  <style>
    @page { size: A4 portrait; margin: 10mm; }
    html, body {
      background: #ffffff !important;
      color: #0f172a !important;
      margin: 0 !important;
      padding: 0 !important;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    .print-sheet-root {
      max-width: none !important;
      width: 100% !important;
      margin: 0 !important;
      padding: 0 !important;
      border: none !important;
      border-radius: 0 !important;
      box-shadow: none !important;
      background: #ffffff !important;
    }
    .break-inside-avoid {
      break-inside: avoid !important;
      page-break-inside: avoid !important;
    }
  </style>
</head>
<body>
  ${sheetEl.outerHTML}
</body>
</html>`);
    iframeDoc.close();

    const rootDiv = iframeDoc.body.firstElementChild;
    if (rootDiv) {
      rootDiv.classList.add("print-sheet-root");
    }

    const cleanup = () => {
      setTimeout(() => {
        if (iframe.parentNode) {
          iframe.parentNode.removeChild(iframe);
        }
      }, 500);
    };

    let printed = false;
    const triggerPrint = () => {
      if (printed) return;
      printed = true;
      const win = iframe.contentWindow;
      if (!win) {
        cleanup();
        return;
      }
      win.addEventListener("afterprint", cleanup, { once: true });
      win.focus();
      win.print();
      setTimeout(cleanup, 60_000);
    };

    const linkNodes = Array.from(
      iframeDoc.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')
    );
    if (linkNodes.length === 0) {
      setTimeout(triggerPrint, 120);
    } else {
      let remaining = linkNodes.length;
      const onDone = () => {
        remaining -= 1;
        if (remaining <= 0) setTimeout(triggerPrint, 120);
      };
      linkNodes.forEach((lnk) => {
        if (lnk.sheet) {
          onDone();
        } else {
          lnk.addEventListener("load", onDone, { once: true });
          lnk.addEventListener("error", onDone, { once: true });
        }
      });
      setTimeout(triggerPrint, 800);
    }
  }

  async function handleDownloadPdf() {
    const sheetEl = sheetRef.current;
    if (!sheetEl || downloadingPdf) return;
    setDownloadingPdf(true);
    try {
      const [{ default: html2canvas }, { jsPDF }] = await Promise.all([
        import("html2canvas-pro"),
        import("jspdf"),
      ]);

      const canvas = await html2canvas(sheetEl, {
        scale: 2,
        useCORS: true,
        backgroundColor: "#ffffff",
        logging: false,
        windowWidth: Math.max(sheetEl.scrollWidth, 794),
      });

      const pdf = new jsPDF({
        orientation: "portrait",
        unit: "mm",
        format: "a4",
        compress: true,
      });

      const marginMm = 10;
      const usableWidthMm = 210 - marginMm * 2; // 190mm
      const usableHeightMm = 297 - marginMm * 2; // 277mm
      const pxPerMm = canvas.width / usableWidthMm;
      const pageHeightPx = Math.floor(usableHeightMm * pxPerMm);

      if (canvas.height <= pageHeightPx) {
        const imgHeightMm = canvas.height / pxPerMm;
        pdf.addImage(
          canvas.toDataURL("image/png"),
          "PNG",
          marginMm,
          marginMm,
          usableWidthMm,
          imgHeightMm,
          undefined,
          "FAST"
        );
      } else {
        // Tìm các ranh giới khối [data-pdf-section] để chia trang A4 không cắt đôi bảng/chữ ký
        const scaleY = canvas.height / Math.max(sheetEl.offsetHeight, 1);
        const sheetTop = sheetEl.getBoundingClientRect().top;
        const sectionBottoms = Array.from(
          sheetEl.querySelectorAll<HTMLElement>("[data-pdf-section='true']")
        )
          .map((el) => Math.round((el.getBoundingClientRect().bottom - sheetTop) * scaleY))
          .filter((y) => y > 0 && y < canvas.height)
          .sort((a, b) => a - b);

        let cursorY = 0;
        let pageIndex = 0;
        while (cursorY < canvas.height) {
          const maxEndY = Math.min(cursorY + pageHeightPx, canvas.height);
          let sliceEndY = maxEndY;

          if (maxEndY < canvas.height) {
            // Ưu tiên cắt ngay sau khối gần nhất nằm trong giới hạn trang hiện tại
            const safeBreak = [...sectionBottoms]
              .reverse()
              .find((y) => y > cursorY + Math.floor(pageHeightPx * 0.35) && y <= maxEndY);
            if (safeBreak) {
              sliceEndY = safeBreak;
            }
          }

          const sliceHeight = Math.max(1, sliceEndY - cursorY);
          const sliceCanvas = document.createElement("canvas");
          sliceCanvas.width = canvas.width;
          sliceCanvas.height = sliceHeight;
          const ctx = sliceCanvas.getContext("2d");
          if (ctx) {
            ctx.fillStyle = "#ffffff";
            ctx.fillRect(0, 0, sliceCanvas.width, sliceCanvas.height);
            ctx.drawImage(
              canvas,
              0,
              cursorY,
              canvas.width,
              sliceHeight,
              0,
              0,
              canvas.width,
              sliceHeight
            );
          }

          if (pageIndex > 0) pdf.addPage();
          pdf.addImage(
            sliceCanvas.toDataURL("image/png"),
            "PNG",
            marginMm,
            marginMm,
            usableWidthMm,
            sliceHeight / pxPerMm,
            undefined,
            "FAST"
          );

          cursorY = sliceEndY;
          pageIndex += 1;
        }
      }

      pdf.save(pdfFileName);
      toast(`Đã tải xuống ${pdfFileName}`, "success");
    } catch (err: any) {
      console.error("[BusinessTripPdfModal] Lỗi tạo file PDF:", err);
      toast(
        err?.message || "Không thể tạo file PDF. Vui lòng thử lại hoặc dùng nút In.",
        "error"
      );
    } finally {
      setDownloadingPdf(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-4"
      onClick={onClose}
    >
      <div
        className="flex flex-col w-full max-w-5xl h-[88vh] rounded-2xl overflow-hidden shadow-2xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-950"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Modal Action Bar */}
        <div className="px-5 py-3 bg-slate-50/95 border-b border-slate-200/80 text-slate-900 dark:bg-slate-900 dark:border-slate-800 dark:text-slate-100 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="inline-flex items-center justify-center bg-slate-200/70 dark:bg-slate-800 text-slate-700 dark:text-slate-300 rounded-lg p-1.5 shrink-0">
              <FileText className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-2 min-w-0">
                <h3 className="text-sm font-semibold truncate">
                  Xem trước &amp; Xuất PDF Phiếu Công Tác
                </h3>
                <span className="font-mono text-xs px-2 py-0.5 rounded-md bg-slate-200/70 dark:bg-slate-800 text-slate-700 dark:text-slate-300 shrink-0">
                  #{trip.code}
                </span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {pdfFileName} · Khổ A4 (Kèm chữ ký số {flowSteps.length} bước)
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              data-testid="download-pdf-btn"
              disabled={downloadingPdf}
              onClick={handleDownloadPdf}
              className="inline-flex items-center gap-1.5 bg-slate-900 hover:bg-slate-800 text-white dark:bg-teal-600 dark:hover:bg-teal-500 dark:text-white rounded-lg text-xs font-medium px-3 h-8 transition-colors whitespace-nowrap disabled:opacity-60 disabled:cursor-not-allowed"
            >
              {downloadingPdf ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
              ) : (
                <Download className="w-3.5 h-3.5 shrink-0" />
              )}
              <span>{downloadingPdf ? "Đang tạo PDF..." : "Tải xuống PDF"}</span>
            </button>
            <button
              type="button"
              data-testid="print-pdf-btn"
              disabled={downloadingPdf}
              onClick={handlePrintSheet}
              className="inline-flex items-center gap-1.5 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800/80 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 rounded-lg text-xs font-medium px-3 h-8 transition-colors whitespace-nowrap disabled:opacity-60 disabled:cursor-not-allowed"
            >
              <Printer className="w-3.5 h-3.5 shrink-0" />
              <span>In</span>
            </button>
            <span
              className="h-4 w-px bg-slate-200 dark:bg-slate-700"
              aria-hidden="true"
            />
            <button
              type="button"
              onClick={onClose}
              aria-label="Đóng"
              className="inline-flex items-center justify-center rounded-lg p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-200/70 dark:text-slate-400 dark:hover:text-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* A4 Sheet Preview Body */}
        <div className="bg-slate-100 dark:bg-slate-950/90 flex-1 min-h-0 overflow-y-auto p-4 sm:p-6 [scrollbar-width:thin] [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-slate-300 dark:[&::-webkit-scrollbar-thumb]:bg-slate-700 hover:[&::-webkit-scrollbar-thumb]:bg-slate-400 dark:hover:[&::-webkit-scrollbar-thumb]:bg-slate-600">
          <div
            ref={sheetRef}
            className="bg-white text-slate-900 rounded-xl border border-slate-200 p-6 md:p-8 max-w-[794px] mx-auto space-y-5 text-xs"
          >
            {/* 1. Document Header */}
            <div
              data-pdf-section="true"
              className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 border-b-2 border-[#003366] pb-3.5 mb-4 break-inside-avoid"
            >
              <div className="min-w-0">
                <div className="text-[10px] font-bold tracking-[0.14em] uppercase text-[#003366]">
                  COTECCONS EMS · BUSINESS TRIP REQUEST
                </div>
                <h2 className="text-xl font-bold text-slate-900 tracking-tight mt-0.5 uppercase">
                  PHIẾU ĐĂNG KÝ CÔNG TÁC
                </h2>
                <div className="text-[11px] text-slate-500 mt-0.5">
                  Business Trip Request
                </div>
              </div>

              <div className="sm:text-right flex flex-col sm:items-end shrink-0">
                <span className="inline-block font-mono text-xs font-bold px-2.5 py-1 rounded-md bg-slate-100 border border-slate-200 text-[#003366]">
                  #{trip.code}
                </span>
                <div className="text-[11px] text-slate-500 mt-1 tabular-nums">
                  Ngày tạo: <span className="font-medium text-slate-700">{fmtDateTime(trip.createdAt)}</span>
                </div>
                <span
                  className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-semibold mt-1.5 ${getStatusBadgeClassesForPdf(
                    trip.status
                  )}`}
                >
                  {previewStatusText}
                </span>
              </div>
            </div>

            {/* 2. Request Information */}
            <div data-pdf-section="true" className="break-inside-avoid">
              <div className="bg-slate-50 border border-slate-200/90 border-l-[3px] border-l-[#003366] rounded-r-md px-3 py-1.5 mb-2.5 text-[11px] font-bold uppercase tracking-wide text-[#003366]">
                1. Thông tin phiếu công tác (Request Information)
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 border border-slate-200 rounded-lg overflow-hidden bg-white">
                <div className="p-2.5 border-b sm:border-r border-slate-200">
                  <div className="text-[10px] font-medium uppercase tracking-wide text-slate-500">
                    Tiêu đề / Mục đích
                  </div>
                  <div className="text-xs font-semibold text-slate-900 mt-0.5 break-words">
                    {trip.title}
                  </div>
                  {trip.purpose && (
                    <div className="text-[11px] text-slate-600 mt-0.5 break-words">
                      {trip.purpose}
                    </div>
                  )}
                </div>
                <div className="p-2.5 border-b border-slate-200">
                  <div className="text-[10px] font-medium uppercase tracking-wide text-slate-500">
                    Khu vực công tác (Departure Area)
                  </div>
                  <div className="mt-1">
                    {isForeignTrip || trip.departureRegion === "ABROAD" ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-blue-50 text-blue-700 border border-blue-200">
                        <Globe className="w-3 h-3 shrink-0" />
                        Nước ngoài
                      </span>
                    ) : (
                      <span className="text-xs font-semibold text-slate-900">
                        Trong nước
                      </span>
                    )}
                  </div>
                </div>
                <div className="p-2.5 border-b sm:border-r border-slate-200">
                  <div className="text-[10px] font-medium uppercase tracking-wide text-slate-500">
                    Người đề xuất (Request of)
                  </div>
                  <div className="text-xs font-semibold text-slate-900 mt-0.5">
                    {trip.requester?.name || "—"}
                  </div>
                  {trip.requester?.email && (
                    <div className="text-[11px] text-slate-500 break-all">
                      {trip.requester.email}
                    </div>
                  )}
                </div>
                <div className="p-2.5 border-b border-slate-200">
                  <div className="text-[10px] font-medium uppercase tracking-wide text-slate-500">
                    Phòng ban (Department)
                  </div>
                  <div className="text-xs font-semibold text-slate-900 mt-0.5">
                    {trip.department?.displayName ||
                      trip.requester?.department?.displayName ||
                      p0?.departmentName ||
                      "—"}
                  </div>
                </div>
                <div className="p-2.5 border-b sm:border-b-0 sm:border-r border-slate-200">
                  <div className="text-[10px] font-medium uppercase tracking-wide text-slate-500">
                    Quản lý trực tiếp (Line Manager)
                  </div>
                  <div className="text-xs font-semibold text-slate-900 mt-0.5 break-words">
                    {(() => {
                      const allManagers = getUniqueApproverEmails(trip.participants, "lineManagerEmail");
                      if (allManagers.length > 1) return allManagers.join(", ");
                      return trip.requester?.manager?.name
                        ? `${trip.requester.manager.name} (${trip.requester.manager.email})`
                        : allManagers[0] || "—";
                    })()}
                  </div>
                </div>
                <div className="p-2.5">
                  <div className="text-[10px] font-medium uppercase tracking-wide text-slate-500">
                    Tổng Kinh Phí (Vé &amp; Lưu trú)
                  </div>
                  <div className="text-sm font-bold text-emerald-700 mt-0.5 whitespace-nowrap tabular-nums">
                    {fmtVnd(previewTotalCost)}
                  </div>
                  {(() => {
                    const breakdown: Array<{
                      key: string;
                      label: string;
                      amount: number;
                      showZeroAsFree: boolean;
                    }> = [];

                    if (itineraries.length > 0) {
                      const fSum = itineraries.reduce(
                        (s, it) => s + (Number(it.ticketPrice ?? it.actualCost ?? 0) || 0),
                        0
                      );
                      breakdown.push({
                        key: "flight",
                        label: `Vé máy bay (${itineraries.length} chặng)`,
                        amount: fSum,
                        showZeroAsFree: false,
                      });
                    }

                    let hotelCount = 0;
                    let hotelSum = 0;
                    let guesthouseCount = 0;
                    let guesthouseSum = 0;
                    let otherStayCount = 0;
                    let otherStaySum = 0;

                    stays.forEach((st) => {
                      const val = Number(st.actualCost ?? 0) || 0;
                      if (st.stayType === "HOTEL") {
                        hotelCount += 1;
                        hotelSum += val;
                      } else if (
                        st.stayType === "PUBLIC_HOUSE" ||
                        st.stayType === "OFFICIAL_HOUSE"
                      ) {
                        guesthouseCount += 1;
                        guesthouseSum += val;
                      } else {
                        otherStayCount += 1;
                        otherStaySum += val;
                      }
                    });

                    if (hotelCount > 0) {
                      breakdown.push({
                        key: "hotel",
                        label: `Khách sạn (${hotelCount} điểm)`,
                        amount: hotelSum,
                        showZeroAsFree: false,
                      });
                    }
                    if (guesthouseCount > 0) {
                      breakdown.push({
                        key: "guesthouse",
                        label: `Nhà công vụ (${guesthouseCount} điểm)`,
                        amount: guesthouseSum,
                        showZeroAsFree: true,
                      });
                    }
                    if (otherStayCount > 0) {
                      breakdown.push({
                        key: "other_stay",
                        label: `Lưu trú khác (${otherStayCount} điểm)`,
                        amount: otherStaySum,
                        showZeroAsFree: false,
                      });
                    }

                    if (breakdown.length === 0) return null;

                    return (
                      <div className="mt-1 space-y-0.5 text-[10px] leading-tight text-slate-600 tabular-nums">
                        {breakdown.map((item) => (
                          <div key={item.key}>
                            {item.label}:{" "}
                            {item.amount > 0 ? (
                              <span className="font-semibold text-slate-800">
                                {fmtVnd(item.amount)}
                              </span>
                            ) : item.showZeroAsFree ? (
                              <span className="font-semibold text-slate-800">0 ₫</span>
                            ) : (
                              <span className="italic text-slate-400">Chưa nhập</span>
                            )}
                          </div>
                        ))}
                      </div>
                    );
                  })()}
                  {trip.totalCostNote && (
                    <div className="text-[10.5px] text-slate-600 mt-1 pt-1 border-t border-slate-100">
                      {trip.totalCostNote}
                    </div>
                  )}
                </div>
                {trip.foreignTripFormUrl && (
                  <div className="p-2.5 sm:col-span-2 border-t border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[10px] font-medium uppercase tracking-wide text-slate-500">
                      Phiếu công tác (Nước ngoài)
                    </span>
                    <a
                      href={toAuthorizedFileUrlForPdf(trip.id, trip.foreignTripFormUrl)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[#003366] underline hover:text-slate-900"
                    >
                      <FileText className="w-3.5 h-3.5 shrink-0" />
                      Xem Phiếu công tác đã duyệt
                    </a>
                  </div>
                )}
              </div>
            </div>

            {/* 3. Flight Legs & Passengers per Leg (ẩn hẳn khi không đăng ký vé máy bay) */}
            {itineraries.length > 0 && (
              <div>
                <div
                  data-pdf-section="true"
                  className="bg-slate-50 border border-slate-200/90 border-l-[3px] border-l-[#003366] rounded-r-md px-3 py-1.5 mb-2.5 text-[11px] font-bold uppercase tracking-wide text-[#003366]"
                >
                  2. Lịch trình Chuyến bay &amp; Hành khách theo Chặng (Tổng: {participants.length} hành khách)
                </div>

                {formatTicketDataForDisplay(trip).map((ticket, i) => {
                  const legAtt = attachments.find(
                    (a) =>
                      (ticket.itineraryId && a.itineraryId === ticket.itineraryId) ||
                      (i === 0 && a.flightLeg === "DEPARTURE") ||
                      (i > 0 && a.flightLeg === "RETURN")
                  );
                  const officialPnr = ticket.pnr || legAtt?.bookingCode || "";
                  const officialFlightNo = ticket.flightNo || legAtt?.flightNumber || "";
                  const airlineInfo = resolveAirlineFromFlightCode(officialFlightNo);
                  const airlineBadgeLabel = airlineInfo
                    ? `${airlineInfo.code} · ${airlineInfo.name}`
                    : ticket.airlineName || "";
                  const officialTime = formatDisplayDateTimeForPdf(
                    ticket.estimatedTime,
                    ticket.departureTime
                  );
                  const depParts = splitDateTimeForPdf(ticket.estimatedTime, ticket.departureTime);
                  const arrParts = parseEstimatedDateTimeParts(ticket.estimatedArrivalTime);
                  const fromParts = parseAirportDisplayParts(ticket.fromLocation);
                  const toParts = parseAirportDisplayParts(ticket.toLocation);
                  const compactDuration = formatCompactDurationForPdf(ticket.flightDurationLabel);

                  return (
                    <div
                      key={ticket.itineraryId}
                      data-pdf-section="true"
                      className="border border-slate-200 rounded-lg overflow-hidden mb-2.5 bg-white break-inside-avoid"
                    >
                      {/* E-Ticket Header */}
                      <div className="bg-slate-50/90 border-b border-slate-200 px-3 py-1.5 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wide bg-slate-200/80 text-slate-800">
                            CHẶNG {ticket.legIndex}
                          </span>
                          <span className="text-[10.5px] font-medium text-slate-500">
                            {ticket.isReturnTrip ? "Chặng về" : "Chặng đi"}
                          </span>
                          {airlineBadgeLabel && (
                            <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-semibold bg-blue-50 text-[#003366] border border-blue-200">
                              {airlineBadgeLabel}
                            </span>
                          )}
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-semibold ${
                              ticket.ticketClass === "BUSINESS"
                                ? "bg-amber-50 text-amber-800 border border-amber-200"
                                : "bg-white text-slate-700 border border-slate-200"
                            }`}
                          >
                            {ticket.ticketClass === "BUSINESS" ? "Thương gia" : "Phổ thông"}
                          </span>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          {ticket.price != null ? (
                            <span className="text-xs font-semibold text-slate-800 tabular-nums">
                              {fmtVnd(ticket.price)}
                            </span>
                          ) : (
                            <span className="text-[10.5px] font-medium text-slate-500">
                              {ticket.passengers.length} hành khách
                            </span>
                          )}
                        </div>
                      </div>

                      {/* E-Ticket 3-Column Route Body */}
                      <div className="grid grid-cols-[1fr_auto_1fr] items-start gap-3 px-3 py-2.5 bg-white">
                        {/* Departure */}
                        <div className="min-w-0">
                          {fromParts.iata ? (
                            <div className="text-lg font-extrabold font-mono tracking-tight leading-none text-[#003366]">
                              {fromParts.iata}
                            </div>
                          ) : (
                            <div className="text-sm font-extrabold leading-snug text-[#003366] break-words">
                              {formatAirportDisplay(ticket.fromLocation)}
                            </div>
                          )}
                          <div className="mt-1 flex items-baseline gap-1 flex-wrap">
                            <span className="text-xs font-bold tabular-nums text-slate-800">
                              {depParts.time}
                            </span>
                            {depParts.date && (
                              <span className="text-[11px] font-medium tabular-nums text-slate-500">
                                · {depParts.date}
                              </span>
                            )}
                          </div>
                          {fromParts.iata && (
                            <div className="text-[10px] text-slate-500 leading-snug mt-0.5 break-words">
                              {fromParts.subtitle || formatAirportDisplay(ticket.fromLocation)}
                            </div>
                          )}
                        </div>

                        {/* Middle Flight Path */}
                        <div className="flex flex-col items-center justify-center min-w-[96px] sm:min-w-[120px] px-1 pt-0.5">
                          {compactDuration && (
                            <span className="text-[10px] font-semibold text-teal-700 tabular-nums mb-1 whitespace-nowrap">
                              {compactDuration}
                            </span>
                          )}
                          <div className="w-full flex items-center gap-1">
                            <span className="w-1.5 h-1.5 rounded-full bg-slate-300 shrink-0" />
                            <div className="flex-1 border-t border-dashed border-slate-300" />
                            <Plane className="w-3.5 h-3.5 text-[#003366] shrink-0" />
                            <div className="flex-1 border-t border-dashed border-slate-300" />
                            <span className="w-1.5 h-1.5 rounded-full bg-teal-500 shrink-0" />
                          </div>
                          {officialFlightNo && (
                            <span className="text-[10.5px] font-mono font-semibold text-slate-600 mt-1 whitespace-nowrap">
                              {officialFlightNo}
                            </span>
                          )}
                        </div>

                        {/* Arrival */}
                        <div className="min-w-0 text-right">
                          {toParts.iata ? (
                            <div className="text-lg font-extrabold font-mono tracking-tight leading-none text-[#003366]">
                              {toParts.iata}
                            </div>
                          ) : (
                            <div className="text-sm font-extrabold leading-snug text-[#003366] break-words">
                              {formatAirportDisplay(ticket.toLocation)}
                            </div>
                          )}
                          {(arrParts || ticket.arrivalDayOffset > 0) && (
                            <div className="mt-1 flex items-baseline justify-end gap-1 flex-wrap">
                              {arrParts && (
                                <span className="text-xs font-bold tabular-nums text-slate-800">
                                  ~{arrParts.time}
                                </span>
                              )}
                              {arrParts?.date && (
                                <span className="text-[11px] font-medium tabular-nums text-slate-500">
                                  · {arrParts.date}
                                </span>
                              )}
                              {ticket.arrivalDayOffset > 0 && (
                                <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[9.5px] font-semibold bg-amber-50 text-amber-700 border border-amber-200/80 whitespace-nowrap">
                                  +{ticket.arrivalDayOffset} ngày
                                </span>
                              )}
                            </div>
                          )}
                          {toParts.iata && (
                            <div className="text-[10px] text-slate-500 leading-snug mt-0.5 break-words">
                              {toParts.subtitle || formatAirportDisplay(ticket.toLocation)}
                            </div>
                          )}
                          {ticket.localArrivalHint && (
                            <div className="text-[10px] font-medium text-teal-700 tabular-nums mt-0.5">
                              Giờ địa phương: {ticket.localArrivalHint}
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Ticket Stub Footer: PNR / Flight Metadata / Note / Passengers */}
                      <div className="border-t border-dashed border-slate-200 bg-slate-50/40 px-3 py-2 space-y-2">
                        {(officialPnr || officialFlightNo || officialTime || legAtt) && (
                          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[10.5px] text-slate-600">
                            {officialPnr && (
                              <span>
                                PNR:{" "}
                                <strong className="font-mono font-bold text-slate-900">
                                  {officialPnr}
                                </strong>
                              </span>
                            )}
                            {officialFlightNo && (
                              <span>
                                Mã chuyến bay:{" "}
                                <strong className="font-mono font-semibold text-slate-900">
                                  {officialFlightNo}
                                </strong>
                              </span>
                            )}
                            {officialTime && (
                              <span>
                                Giờ bay dự kiến:{" "}
                                <strong className="font-semibold text-slate-800 tabular-nums">
                                  {officialTime}
                                </strong>
                              </span>
                            )}
                            {legAtt && (
                              <span className="text-[#003366] font-medium">
                                Đính kèm: {legAtt.fileName}
                              </span>
                            )}
                          </div>
                        )}

                        {ticket.note && (
                          <div className="px-2.5 py-1.5 rounded bg-amber-50/70 border border-amber-200/80 text-[10.5px] text-amber-900 whitespace-pre-wrap">
                            <span className="font-semibold">Ghi chú vé:</span> {ticket.note}
                          </div>
                        )}

                        <div className="space-y-1">
                          <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                            Hành khách bay chặng này ({ticket.passengers.length})
                          </div>
                          {ticket.passengers.length > 0 ? (
                            <div className="divide-y divide-slate-200/70">
                              {ticket.passengers.map((p, pi) => {
                                const idLine = formatPassengerIdLine(p, fmtDateOnly);
                                return (
                                  <div
                                    key={`${ticket.itineraryId}-pax-${pi}`}
                                    className="py-1 first:pt-0 last:pb-0 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 text-[11px]"
                                  >
                                    <div className="text-slate-900 min-w-0">
                                      <span className="font-semibold">
                                        {pi + 1}. {p.fullName}
                                      </span>
                                      {p.businessEmail && (
                                        <span className="text-slate-500"> · {p.businessEmail}</span>
                                      )}
                                    </div>
                                    {idLine && (
                                      <div className="text-[10.5px] text-slate-600 font-mono tabular-nums shrink-0">
                                        {idLine}
                                      </div>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          ) : (
                            <div className="text-[11px] text-slate-500 italic">
                              Chưa có hành khách
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* 4. Stay Information */}
            {stays.length > 0 && (
              <div data-pdf-section="true" className="break-inside-avoid">
                <div className="bg-slate-50 border border-slate-200/90 border-l-[3px] border-l-[#003366] rounded-r-md px-3 py-1.5 mb-2.5 text-[11px] font-bold uppercase tracking-wide text-[#003366]">
                  3. Thông tin Lưu trú (Stay Information)
                </div>
                <div className="overflow-x-auto border border-slate-200 rounded-lg bg-white">
                  <table className="w-full text-left border-collapse text-[11px]">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-bold uppercase tracking-wide text-slate-600">
                        <th className="py-2 px-2.5">Loại lưu trú</th>
                        <th className="py-2 px-2.5">Khách sạn / NCV chốt &amp; Mã đặt phòng</th>
                        <th className="py-2 px-2.5">Nhận — Trả phòng</th>
                        <th className="py-2 px-2.5 text-right">Chi phí phòng</th>
                        <th className="py-2 px-2.5">Ghi chú</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {trip.stays.map((st, i) => {
                        const stayCostNum = Number(st.actualCost ?? 0);
                        return (
                          <tr key={st.id || i} className="break-inside-avoid">
                            <td className="py-2 px-2.5 font-semibold text-slate-800 whitespace-nowrap align-top">
                              {st.stayType === "OFFICIAL_HOUSE" || st.stayType === "PUBLIC_HOUSE"
                                ? "Nhà công vụ"
                                : "Khách sạn"}
                            </td>
                            <td className="py-2 px-2.5 align-top">
                              <div className="font-semibold text-slate-900">
                                {formatStayPlaceForPdf(st)}
                              </div>
                              {st.bookingCode?.trim() && (
                                <div className="text-[10px] font-semibold text-teal-700 font-mono mt-0.5">
                                  Mã đặt phòng: {st.bookingCode.trim()}
                                </div>
                              )}
                              <div className="text-[10px] text-slate-500 mt-0.5">
                                Khách lưu trú:{" "}
                                {(() => {
                                  const allPax = trip.participants || [];
                                  const emails = Array.isArray(st.passengerEmails)
                                    ? st.passengerEmails
                                        .map((e) => String(e || "").trim().toLowerCase())
                                        .filter(Boolean)
                                    : [];
                                  const names =
                                    emails.length > 0
                                      ? emails.map((em) => {
                                          const found = allPax.find(
                                            (p) => p.businessEmail?.toLowerCase().trim() === em
                                          );
                                          return found?.fullName || em;
                                        })
                                      : allPax.map((p) => p.fullName || p.businessEmail).filter(Boolean);
                                  return names.length > 0 ? names.join(", ") : "—";
                                })()}
                              </div>
                            </td>
                            <td className="py-2 px-2.5 align-top tabular-nums">
                              <div className="text-slate-900 font-medium whitespace-nowrap">
                                {fmtDateOnly(st.checkInDate)} → {fmtDateOnly(st.checkOutDate)}
                              </div>
                              <div className="text-[10px] text-slate-500 mt-0.5">
                                {st.totalNights} đêm
                              </div>
                            </td>
                            <td className="py-2 px-2.5 text-right font-bold text-emerald-700 whitespace-nowrap tabular-nums align-top">
                              {stayCostNum > 0
                                ? fmtVnd(stayCostNum)
                                : st.stayType === "OFFICIAL_HOUSE" || st.stayType === "PUBLIC_HOUSE"
                                  ? "0 ₫ (NCV)"
                                  : "0 ₫"}
                            </td>
                            <td className="py-2 px-2.5 text-slate-600 align-top">
                              {st.adminNotes || st.hotelPreferenceNote || st.note || "—"}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* 5. Approval Flow - Electronic Signatures */}
            <div data-pdf-section="true" className="break-inside-avoid">
              <div className="bg-slate-50 border border-slate-200/90 border-l-[3px] border-l-[#003366] rounded-r-md px-3 py-1.5 mb-2.5 text-[11px] font-bold uppercase tracking-wide text-[#003366]">
                4. Lịch sử Phê duyệt &amp; Chữ ký điện tử ({flowSteps.length} bước)
              </div>
              <div
                className={`grid grid-cols-1 sm:grid-cols-2 ${
                  flowSteps.length >= 5 ? "md:grid-cols-5" : "md:grid-cols-4"
                } gap-2.5`}
              >
                {flowSteps.map((step) => {
                  const isApprovedOrDone = step.badgeTone === "green";
                  const badgeClass =
                    step.badgeTone === "green"
                      ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                      : step.badgeTone === "blue"
                      ? "bg-blue-50 text-blue-700 border border-blue-200"
                      : step.badgeTone === "red"
                      ? "bg-rose-50 text-rose-700 border border-rose-200"
                      : step.badgeTone === "slate"
                      ? "bg-slate-100 text-slate-600 border border-slate-200"
                      : "bg-amber-50 text-amber-700 border border-amber-200";
                  return (
                    <div
                      key={step.stepNumber}
                      className="p-2.5 rounded-lg border border-slate-200 bg-white flex flex-col justify-between gap-2 break-inside-avoid"
                    >
                      <div className="space-y-1.5">
                        <div className="text-[10px] font-bold uppercase tracking-wide text-[#003366] leading-snug">
                          Bước {step.stepNumber} · {step.title}
                        </div>
                        <div>
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold ${badgeClass}`}
                          >
                            {isApprovedOrDone && (
                              <CheckCircle2 className="w-3 h-3 shrink-0" />
                            )}
                            {getStepBadgeLabelForPdf(step.badgeText)}
                          </span>
                        </div>
                        <div className="font-semibold text-slate-900 text-[11px] break-words leading-snug">
                          {step.actorName}
                        </div>
                        <div className="flex flex-col gap-0.5 text-[10px] text-slate-500 min-w-0">
                          {step.actorEmail
                            .split(",")
                            .map((em) => em.trim())
                            .filter(Boolean)
                            .map((em) => (
                              <span key={em} className="break-all leading-snug">
                                {em}
                              </span>
                            ))}
                        </div>
                      </div>

                      <div className="flex items-center gap-1 text-[10px] font-medium text-slate-600 pt-1.5 border-t border-slate-100 tabular-nums">
                        <Clock className="w-3 h-3 text-slate-400 shrink-0" />
                        <span>{step.timestamp ? fmtDateTime(step.timestamp) : "Đang chờ"}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Footer xác thực chứng từ điện tử */}
            <div
              data-pdf-section="true"
              className="pt-3 border-t border-dashed border-slate-300 flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-500 break-inside-avoid"
            >
              <span className="break-all">
                Chứng từ điện tử trích xuất từ Hệ thống Quản lý Công tác Coteccons EMS · Xác thực: {getTrackingUrl(trip.id)}
              </span>
              <span className="tabular-nums shrink-0">
                Xuất lúc: {fmtDateTime(new Date().toISOString())}
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
