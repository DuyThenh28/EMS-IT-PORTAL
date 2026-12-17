"use client";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useSession } from "next-auth/react";
import {
  Plane,
  ArrowLeft,
  Building2,
  Home,
  Users,
  Hotel,
  Car,
  CheckCircle2,
  FileText,
  Clock,
  Ban,
  Download,
  Loader2,
  Upload,
  Paperclip,
  Trash2,
  XCircle,
  ExternalLink,
  Pencil,
  Edit3,
  Undo2,
  MoreHorizontal,
  ChevronDown,
  AlertTriangle,
  StickyNote,
  DollarSign,
  Save,
  RefreshCw,
  X,
  Ticket,
  Lock,
  Copy,
  Check,
  ShieldCheck,
  Globe,
  Banknote,
  Hash,
  ArrowRight,
} from "lucide-react";
import { useBusinessTrip } from "@/hooks/useBusinessTrips";
import { useBusinessTripPermissions } from "@/hooks/useBusinessTripPermissions";
import { useToast } from "@/components/ui/Toast";
import { BusinessTripStatusBadge } from "@/components/business-trip/BusinessTripStatusBadge";
import { BusinessTripChangesDiff } from "@/components/business-trip/BusinessTripChangesDiff";
import { getAllTripAttachments } from "@/components/business-trip/BusinessTripPdfModal";
import { formatAirportDisplay, estimateFlightSchedule } from "@/lib/business-trip-locations";
import {
  resolveAirlineFromFlightCode,
  parseAirportDisplayParts,
  formatCompactFlightDuration,
  extractVnDateTimeParts,
  parseEstimatedDateTimeParts,
  computeCalendarDayOffset,
  formatLocalArrivalHint,
} from "@/lib/business-trip-flight-ui";

const BusinessTripApprovalModal = dynamic(
  () =>
    import("@/components/business-trip/BusinessTripApprovalModal").then(
      (m) => m.BusinessTripApprovalModal
    ),
  { ssr: false }
);
const BusinessTripFulfillModal = dynamic(
  () =>
    import("@/components/business-trip/BusinessTripFulfillModal").then(
      (m) => m.BusinessTripFulfillModal
    ),
  { ssr: false }
);
const BusinessTripChangeRequestModal = dynamic(
  () =>
    import("@/components/business-trip/BusinessTripChangeRequestModal").then(
      (m) => m.BusinessTripChangeRequestModal
    ),
  { ssr: false }
);
const BusinessTripPdfModal = dynamic(
  () =>
    import("@/components/business-trip/BusinessTripPdfModal").then((m) => m.BusinessTripPdfModal),
  { ssr: false }
);
import type {
  BusinessTripRequest,
  BusinessTripParticipant,
  BusinessTripItinerary,
  BtFlightLeg,
  BtChangeType,
} from "@/types/business-trip";

const PLACEHOLDER_PNR = "CHUA_CAP_PNR";
const PLACEHOLDER_FLIGHT = "CHUA_CO_MA_BAY";

const STAY_PROVINCE_LABELS: Record<string, string> = {
  HP: "Tp.Hải Phòng",
  HN: "Tp.Hà Nội",
  ĐN: "Tp.Đà Nẵng",
  VT: "Tp.Vũng Tàu",
  HCM: "Tp.Hồ Chí Minh",
};

function cleanTicketValue(val: string | null | undefined): string {
  if (!val) return "";
  const trimmed = val.trim();
  if (trimmed === PLACEHOLDER_PNR || trimmed === PLACEHOLDER_FLIGHT) return "";
  return trimmed;
}

function normalizeFileUrlInput(rawUrl: unknown): string {
  try {
    if (!rawUrl) return "";
    if (Array.isArray(rawUrl)) {
      const first = rawUrl.find((item) => typeof item === "string" && item.trim());
      return typeof first === "string" ? first.trim() : "";
    }
    if (typeof rawUrl !== "string") return "";
    const trimmed = rawUrl.trim();
    if (!trimmed) return "";
    if (trimmed.startsWith("[") || trimmed.startsWith("{")) {
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) {
          const first = parsed.find((item) => typeof item === "string" && item.trim());
          return typeof first === "string" ? first.trim() : "";
        }
        if (parsed && typeof parsed === "object" && typeof (parsed as any).url === "string") {
          return (parsed as any).url.trim();
        }
      } catch {
        // Không phải JSON hợp lệ, giữ nguyên chuỗi gốc
      }
    }
    return trimmed;
  } catch {
    return "";
  }
}

function toAuthorizedTripFileUrl(
  tripId: string,
  rawUrl: string | string[] | null | undefined,
  download = false
): string {
  try {
    const trimmed = normalizeFileUrlInput(rawUrl);
    if (!trimmed) return "";
    if (trimmed.startsWith("/uploads/")) {
      return `/api/business-trips/${encodeURIComponent(tripId)}/files?url=${encodeURIComponent(trimmed)}${
        download ? "&download=1" : ""
      }`;
    }
    return trimmed;
  } catch {
    return "";
  }
}

const VN_TIME_ZONE = "Asia/Ho_Chi_Minh";

function toDatetimeLocalValue(isoOrDate: string | null | undefined): string {
  try {
    if (!isoOrDate || typeof isoOrDate !== "string") return "";
    const trimmed = isoOrDate.trim();
    if (!trimmed) return "";
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(trimmed)) return trimmed;
    const d = new Date(trimmed);
    if (isNaN(d.getTime())) {
      // Nếu đã là chuỗi giờ tự do thì giữ nguyên hoặc trả rỗng cho input datetime-local
      return "";
    }
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: VN_TIME_ZONE,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).formatToParts(d);
    const pick = (type: string) => parts.find((p) => p.type === type)?.value || "00";
    const rawHour = pick("hour");
    const hour = rawHour === "24" ? "00" : rawHour;
    return `${pick("year")}-${pick("month")}-${pick("day")}T${hour}:${pick("minute")}`;
  } catch {
    return "";
  }
}

function toVnIsoWithOffset(val: string | null | undefined): string {
  if (!val) return "";
  const trimmed = val.trim();
  if (!trimmed) return "";
  if (/[zZ]$|[+-]\d{2}:\d{2}$/.test(trimmed)) return trimmed;
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(trimmed)) return `${trimmed}:00+07:00`;
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(trimmed)) return `${trimmed}+07:00`;
  return trimmed;
}

interface ApprovalStepViewItem {
  key: string;
  stepOrder: number;
  levelLabel: string;
  title: string;
  roleSubtitle: string;
  actorName: string;
  actorEmail: string;
  badgeText: string;
  badgeTone: "green" | "blue" | "amber" | "red" | "purple" | "slate";
  timestamp: string | null;
  comment?: string | null;
  isForeignMandatory?: boolean;
  isApplicable: boolean;
}

/**
 * Xây dựng dữ liệu Tiến trình phê duyệt 3 cấp:
 * Cấp 1 (Manager) -> Cấp 2 (BOD) -> Cấp 3 (Giám Đốc QTNNL) -> Hành Chính
 */
function resolveThreeLevelApprovalFlow(
  trip: BusinessTripRequest
): {
  isForeignTrip: boolean;
  steps: ApprovalStepViewItem[];
} {
  const logs = trip.approvalLogs || [];
  const p0 = trip.participants?.[0];

  const isForeignTrip =
    trip.departureRegion === "ABROAD" ||
    trip.administrativeRegion === "ABROAD" ||
    Boolean(trip.foreignTripFormUrl) ||
    Number(trip.totalSteps) >= 3;

  // Mỗi lần gửi lại mở một vòng phê duyệt mới. Chỉ dùng log sau lần RESUBMITTED
  // gần nhất để trạng thái reject/approve của vòng cũ không đè lên vòng hiện tại.
  const latestResubmittedAt = [...logs]
    .filter((log) => log.action === "RESUBMITTED")
    .map((log) => new Date(log.recordTime).getTime())
    .filter((time) => Number.isFinite(time))
    .sort((a, b) => b - a)[0];
  const activeLogs = latestResubmittedAt
    ? logs.filter((log) => new Date(log.recordTime).getTime() >= latestResubmittedAt)
    : logs;

  const l1ApprovedLog = [...activeLogs]
    .reverse()
    .find((l) => l.step === 1 && l.action === "APPROVED");
  const l1RejectedLog = [...activeLogs]
    .reverse()
    .find((l) => l.step === 1 && l.action === "REJECTED");

  const isPastL1 =
    Boolean(l1ApprovedLog) ||
    (trip.status === "WAITING_FOR_APPROVAL" && trip.currentStep >= 2) ||
    trip.status === "WAITING_FOR_ADMINISTRATIVE" ||
    trip.status === "CONFIRMED";

  const isCurrentL1 =
    trip.status === "WAITING_FOR_APPROVAL" && trip.currentStep === 1;

  const l1Tone: ApprovalStepViewItem["badgeTone"] = l1RejectedLog
    ? "red"
    : isPastL1
    ? "green"
    : trip.status === "CANCELLED"
    ? "slate"
    : isCurrentL1
    ? "amber"
    : "slate";

  const l1Badge = l1RejectedLog
    ? "Đã từ chối"
    : isPastL1
    ? "Đã duyệt"
    : trip.status === "CANCELLED"
    ? "Đã hủy"
    : isCurrentL1
    ? "Đang chờ duyệt"
    : "Chờ xử lý";

  // 2. Cấp 2 (BOD)
  const l2ApprovedLog = [...activeLogs]
    .reverse()
    .find((l) => l.step === 2 && l.action === "APPROVED");
  const l2RejectedLog = [...activeLogs]
    .reverse()
    .find((l) => l.step === 2 && l.action === "REJECTED");

  const isPastL2 =
    Boolean(l2ApprovedLog) ||
    (trip.status === "WAITING_FOR_APPROVAL" && trip.currentStep >= 3) ||
    trip.status === "WAITING_FOR_ADMINISTRATIVE" ||
    trip.status === "CONFIRMED";

  const isCurrentL2 =
    trip.status === "WAITING_FOR_APPROVAL" && trip.currentStep === 2;

  const l2Tone: ApprovalStepViewItem["badgeTone"] = l2RejectedLog
    ? "red"
    : isPastL2
    ? "green"
    : trip.status === "CANCELLED"
    ? "slate"
    : isCurrentL2
    ? "amber"
    : "slate";

  const l2Badge = l2RejectedLog
    ? "Đã từ chối"
    : isPastL2
    ? "Đã duyệt"
    : trip.status === "CANCELLED"
    ? "Đã hủy"
    : isCurrentL2
    ? "Đang chờ duyệt"
    : "Chờ Cấp 1";

  // 3. Cấp 3 (Giám Đốc QTNNL) — Bắt buộc cho công tác Nước ngoài
  const l3ApprovedLog = [...activeLogs]
    .reverse()
    .find((l) => l.step === 3 && l.action === "APPROVED");
  const l3RejectedLog = [...activeLogs]
    .reverse()
    .find((l) => l.step === 3 && l.action === "REJECTED");

  const isPastL3 =
    Boolean(l3ApprovedLog) ||
    (isForeignTrip &&
      (trip.status === "WAITING_FOR_ADMINISTRATIVE" ||
        trip.status === "CONFIRMED"));

  const isCurrentL3 =
    trip.status === "WAITING_FOR_APPROVAL" && trip.currentStep === 3;

  const l3Tone: ApprovalStepViewItem["badgeTone"] = l3RejectedLog
    ? "red"
    : isPastL3
    ? "green"
    : !isForeignTrip
    ? "purple"
    : isCurrentL3
    ? "amber"
    : "purple";

  const l3Badge = l3RejectedLog
    ? "Đã từ chối"
    : isPastL3
    ? "Đã duyệt (Cấp cuối)"
    : isCurrentL3
    ? "Đang chờ Giám Đốc QTNNL duyệt"
    : isForeignTrip
    ? "Bắt buộc (Nước ngoài)"
    : "Bắt buộc khi đi Nước ngoài";

  // 4. Hành Chính
  const adminConfirmedLog = [...activeLogs]
    .reverse()
    .find((l) => l.action === "CONFIRMED");

  const isAdminCompleted = trip.status === "CONFIRMED";
  const isCurrentAdmin = trip.status === "WAITING_FOR_ADMINISTRATIVE";

  const adminTone: ApprovalStepViewItem["badgeTone"] = isAdminCompleted
    ? "green"
    : isCurrentAdmin
    ? "blue"
    : "slate";

  const adminBadge = isAdminCompleted
    ? "Đã hoàn tất xuất vé"
    : isCurrentAdmin
    ? "Đang xử lý vé & dịch vụ"
    : "Chờ phê duyệt xong";

  const l1ApproverEmails = Array.from(
    new Set(
      (trip.participants || [])
        .map((p) => (p.lineManagerEmail || "").trim().toLowerCase())
        .filter(Boolean)
    )
  );
  const l2ApproverEmails = Array.from(
    new Set(
      (trip.participants || [])
        .map((p) => (p.deptHeadEmail || "").trim().toLowerCase())
        .filter(Boolean)
    )
  );

  const steps: ApprovalStepViewItem[] = [
    {
      key: "LEVEL_1",
      stepOrder: 1,
      levelLabel: "Cấp 1",
      title: "Cấp 1 (Manager)",
      roleSubtitle: "Quản lý trực tiếp phê duyệt",
      actorName:
        l1ApprovedLog?.actorName ||
        l1RejectedLog?.actorName ||
        (l1ApproverEmails.length > 1
          ? `Quản lý trực tiếp (${l1ApproverEmails.length} người)`
          : "Quản lý trực tiếp (Manager)"),
      actorEmail:
        l1ApprovedLog?.actorEmail ||
        l1RejectedLog?.actorEmail ||
        l1ApproverEmails.join(", ") ||
        p0?.lineManagerEmail ||
        "manager@coteccons.vn",
      badgeText: l1Badge,
      badgeTone: l1Tone,
      timestamp: l1ApprovedLog?.recordTime || l1RejectedLog?.recordTime || null,
      comment: l1ApprovedLog?.comment || l1RejectedLog?.comment || null,
      isApplicable: true,
    },
    {
      key: "LEVEL_2",
      stepOrder: 2,
      levelLabel: "Cấp 2",
      title: "Cấp 2 (BOD)",
      roleSubtitle: "Trưởng bộ phận / Ban Giám đốc",
      actorName:
        l2ApprovedLog?.actorName ||
        l2RejectedLog?.actorName ||
        (l2ApproverEmails.length > 1
          ? `Trưởng bộ phận / BOD (${l2ApproverEmails.length} người)`
          : "Trưởng bộ phận / BOD"),
      actorEmail:
        l2ApprovedLog?.actorEmail ||
        l2RejectedLog?.actorEmail ||
        l2ApproverEmails.join(", ") ||
        p0?.deptHeadEmail ||
        "bod@coteccons.vn",
      badgeText: l2Badge,
      badgeTone: l2Tone,
      timestamp: l2ApprovedLog?.recordTime || l2RejectedLog?.recordTime || null,
      comment: l2ApprovedLog?.comment || l2RejectedLog?.comment || null,
      isApplicable: true,
    },
    {
      key: "LEVEL_3",
      stepOrder: 3,
      levelLabel: "Cấp 3",
      title: "Giám Đốc QTNNL",
      roleSubtitle: "Phê duyệt cấp cuối (Bắt buộc đi Nước ngoài)",
      actorName: l3ApprovedLog?.actorName || l3RejectedLog?.actorName || "Giám Đốc QTNNL",
      actorEmail:
        l3ApprovedLog?.actorEmail ||
        l3RejectedLog?.actorEmail ||
        "huongnt@coteccons.vn",
      badgeText: l3Badge,
      badgeTone: l3Tone,
      timestamp: l3ApprovedLog?.recordTime || l3RejectedLog?.recordTime || null,
      comment: l3ApprovedLog?.comment || l3RejectedLog?.comment || null,
      isForeignMandatory: true,
      isApplicable: isForeignTrip,
    },
    {
      key: "ADMIN_THY",
      stepOrder: 4,
      levelLabel: "Hành chính",
      title: "Hành Chính",
      roleSubtitle: "Xuất vé máy bay & Xác nhận dịch vụ",
      actorName: adminConfirmedLog?.actorName || "Hành Chính",
      actorEmail: adminConfirmedLog?.actorEmail || "thyht@coteccons.vn",
      badgeText: adminBadge,
      badgeTone: adminTone,
      timestamp: adminConfirmedLog?.recordTime || trip.adminUploadedAt || null,
      comment: adminConfirmedLog?.comment || null,
      isApplicable: true,
    },
  ];

  return { isForeignTrip, steps };
}

/**
 * Helper gom nhóm hành khách thuộc một chặng bay cụ thể
 */
function getPassengersForItinerary(
  itinerary: BusinessTripItinerary,
  allParticipants: BusinessTripParticipant[]
): BusinessTripParticipant[] {
  const emails = (itinerary.passengerEmails || [])
    .map((e) => e?.toLowerCase().trim())
    .filter(Boolean);

  if (emails.length === 0) {
    return allParticipants;
  }

  const matched: BusinessTripParticipant[] = [];
  const seen = new Set<string>();

  for (const email of emails) {
    if (seen.has(email)) continue;
    seen.add(email);
    const found = allParticipants.find(
      (p) => p.businessEmail?.toLowerCase().trim() === email
    );
    if (found) {
      matched.push(found);
    } else {
      matched.push({
        fullName: email.split("@")[0] || email,
        businessEmail: email,
        haveVisa: false,
      });
    }
  }

  return matched.length > 0 ? matched : allParticipants;
}

export default function BusinessTripDetailPage() {
  const params = useParams();
  const { toast } = useToast();
  const { data: session } = useSession();
  const { hasPermission, isSuperAdmin } = useBusinessTripPermissions();
  const id = params?.id as string;

  const { trip, isLoading, error, mutate } = useBusinessTrip(id);

  useEffect(() => {
    if (error) {
      console.error("[BusinessTripDetailPage] Lỗi tải dữ liệu chuyến công tác:", {
        id,
        status: (error as any)?.status,
        message: (error as any)?.message,
        info: (error as any)?.info,
      });
    }
  }, [error, id]);

  const [approvalModalOpen, setApprovalModalOpen] = useState(false);
  const [fulfillModalOpen, setFulfillModalOpen] = useState(false);
  const [changeTicketModalOpen, setChangeTicketModalOpen] = useState(false);
  const [focusedItineraryId, setFocusedItineraryId] = useState<string | null>(null);
  const [changeRequestModalOpen, setChangeRequestModalOpen] = useState(false);
  const [defaultChangeClassify, setDefaultChangeClassify] =
    useState<BtChangeType>("UPDATE_SCHEDULE");
  const [pdfModalOpen, setPdfModalOpen] = useState(false);
  const [cancelling, setCancelling] = useState(false);

  // State Quản lý "Tổng Kinh Phí", "Ghi chú Tổng Kinh Phí" & Giá tiền / Ghi chú từng chặng bay
  const [legPrices, setLegPrices] = useState<Record<string, string>>({});
  const [legNotes, setLegNotes] = useState<Record<string, string>>({});
  const [openNoteLegs, setOpenNoteLegs] = useState<Record<string, boolean>>({});
  const [editingCostIds, setEditingCostIds] = useState<Record<string, boolean>>({});
  const [totalCostNote, setTotalCostNote] = useState<string>("");
  const [editingCostNote, setEditingCostNote] = useState(false);
  const [savingCost, setSavingCost] = useState(false);
  const [savingLegKey, setSavingLegKey] = useState<string | null>(null);
  const [copiedCodeKey, setCopiedCodeKey] = useState<string | null>(null);
  const copyResetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyResetTimerRef.current) {
        clearTimeout(copyResetTimerRef.current);
      }
    };
  }, []);

  async function handleCopyTicketCode(copyKey: string, value: string) {
    if (!value) return;
    let copied = false;
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(value);
        copied = true;
      }
    } catch {
      // Fallback sang execCommand nếu clipboard API bị hạn chế
    }
    if (!copied && typeof document !== "undefined") {
      try {
        const ta = document.createElement("textarea");
        ta.value = value;
        ta.setAttribute("readonly", "");
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        copied = document.execCommand("copy");
        document.body.removeChild(ta);
      } catch {
        copied = false;
      }
    }
    if (copied) {
      setCopiedCodeKey(copyKey);
      if (copyResetTimerRef.current) {
        clearTimeout(copyResetTimerRef.current);
      }
      copyResetTimerRef.current = setTimeout(() => {
        setCopiedCodeKey((curr) => (curr === copyKey ? null : curr));
      }, 1500);
    } else {
      toast("Không thể sao chép vào clipboard", "error");
    }
  }

  // State cho Modal "Đổi thông tin vé"
  const [ticketFormItems, setTicketFormItems] = useState<
    Array<{
      itineraryId: string;
      fromLocation: string;
      toLocation: string;
      ticketClass: string;
      flightCode: string;
      pnr: string;
      estimatedTime: string;
      ticketPrice: string;
      ticketNote: string;
      initialEstimatedTime: string;
      initialTicketPrice: string;
      initialTicketNote: string;
      passengerEmails: string[];
    }>
  >([]);
  const [savingTicketModal, setSavingTicketModal] = useState(false);

  // Đồng bộ dữ liệu từ trip vào state quản lý chi phí & vé
  useEffect(() => {
    if (!trip) return;
    const nextPrices: Record<string, string> = {};
    const nextNotes: Record<string, string> = {};

    (trip.itineraries || []).forEach((it, idx) => {
      const key = it.id || String(idx);
      const rawPrice =
        it.ticketPrice !== undefined && it.ticketPrice !== null
          ? Number(it.ticketPrice)
          : it.actualCost !== undefined && it.actualCost !== null
          ? Number(it.actualCost)
          : 0;
      nextPrices[key] = rawPrice > 0 ? String(rawPrice) : "";

      const savedNote = it.ticketNote || it.adminNotes || it.provisionalNote || "";
      nextNotes[key] = savedNote;
    });

    setLegPrices(nextPrices);
    setLegNotes(nextNotes);
    setTotalCostNote(trip.totalCostNote || "");
  }, [trip]);

  // Khởi tạo dữ liệu khi mở Modal "Đổi thông tin vé"
  useEffect(() => {
    if (!changeTicketModalOpen || !trip) return;
    const items = (trip.itineraries || []).map((it) => {
      const rawEst = it.estimatedTime || it.provisionalDepartureTime || it.departureTime || "";
      const dtLocal = toDatetimeLocalValue(rawEst);
      const initEst = dtLocal || rawEst;
      const rawPrice =
        it.ticketPrice !== undefined && it.ticketPrice !== null
          ? Number(it.ticketPrice)
          : it.actualCost !== undefined && it.actualCost !== null
          ? Number(it.actualCost)
          : 0;
      const initPrice = rawPrice > 0 ? String(rawPrice) : "";
      const initNote = it.ticketNote || it.adminNotes || it.provisionalNote || "";
      return {
        itineraryId: it.id || "",
        fromLocation: it.fromLocation,
        toLocation: it.toLocation,
        ticketClass: it.ticketClass || "ECONOMY",
        flightCode:
          cleanTicketValue(it.flightCode) ||
          cleanTicketValue(it.flightNumber) ||
          cleanTicketValue(it.provisionalFlightNumber) ||
          "",
        pnr: cleanTicketValue(it.pnr) || cleanTicketValue(it.bookingCode) || "",
        estimatedTime: initEst,
        ticketPrice: initPrice,
        ticketNote: initNote,
        initialEstimatedTime: initEst,
        initialTicketPrice: initPrice,
        initialTicketNote: initNote,
        passengerEmails: it.passengerEmails || [],
      };
    });
    setTicketFormItems(items);
  }, [changeTicketModalOpen, trip]);

  // Dropdown "Thao tác khác" trên Action Bar
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const moreMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!moreMenuOpen) return;
    function handleClickOutside(e: MouseEvent) {
      if (
        moreMenuRef.current &&
        !moreMenuRef.current.contains(e.target as Node)
      ) {
        setMoreMenuOpen(false);
      }
    }
    function handleEsc(e: KeyboardEvent) {
      if (e.key === "Escape") setMoreMenuOpen(false);
    }
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleEsc);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleEsc);
    };
  }, [moreMenuOpen]);

  // Phase 12: State xử lý Phê duyệt / Từ chối yêu cầu Hủy chuyến & Đổi vé
  const [processingAction, setProcessingAction] = useState<string | null>(null);
  const [actionComment, setActionComment] = useState("");
  const [actionAdditionalCost, setActionAdditionalCost] = useState<string>("");

  // State cho Bước 4: Administrative Upload
  const [uploadingLeg, setUploadingLeg] = useState<string | null>(null);
  const [submittingStep4, setSubmittingStep4] = useState(false);
  const [adminComment, setAdminComment] = useState("");
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [pendingUploadTarget, setPendingUploadTarget] = useState<{
    flightLeg: BtFlightLeg;
    itineraryId?: string | null;
  }>({ flightLeg: "GENERAL", itineraryId: null });

  // State cho Phiếu Đăng Ký Công Tác (Nước ngoài)
  const [uploadingForeignForm, setUploadingForeignForm] = useState(false);
  const foreignFormInputRef = useRef<HTMLInputElement | null>(null);
  const [foreignFormPreviewOpen, setForeignFormPreviewOpen] = useState(false);
  const [previewBlobUrl, setPreviewBlobUrl] = useState<string | null>(null);
  const [previewMimeType, setPreviewMimeType] = useState<string>("");
  const [loadingPreview, setLoadingPreview] = useState(false);

  useEffect(() => {
    return () => {
      if (previewBlobUrl) {
        URL.revokeObjectURL(previewBlobUrl);
      }
    };
  }, [previewBlobUrl]);

  function closeForeignFormPreview() {
    setForeignFormPreviewOpen(false);
    if (previewBlobUrl) {
      try {
        URL.revokeObjectURL(previewBlobUrl);
      } catch {
        // Bỏ qua lỗi revoke nếu blob URL đã bị giải phóng
      }
      setPreviewBlobUrl(null);
    }
    setPreviewMimeType("");
  }

  async function openForeignFormPreview(url: string | string[] | null | undefined) {
    if (!trip) return;
    const authUrl = toAuthorizedTripFileUrl(trip.id, url);
    if (!authUrl) {
      toast("Không tìm thấy đường dẫn tệp hợp lệ để xem trước", "error");
      return;
    }
    setForeignFormPreviewOpen(true);
    setLoadingPreview(true);
    if (previewBlobUrl) {
      try {
        URL.revokeObjectURL(previewBlobUrl);
      } catch {
        // Bỏ qua lỗi revoke
      }
      setPreviewBlobUrl(null);
    }
    try {
      const res = await fetch(authUrl);
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        setForeignFormPreviewOpen(false);
        if (res.status === 404) {
          toast("Không tìm thấy tệp trên máy chủ, vui lòng tải lên lại", "error");
        } else {
          toast(errData?.error || "Không thể tải xem trước tệp", "error");
        }
        return;
      }
      const blob = await res.blob();
      const contentType = res.headers.get("content-type") || blob.type || "";
      const objUrl = URL.createObjectURL(blob);
      setPreviewBlobUrl(objUrl);
      setPreviewMimeType(contentType);
    } catch {
      setForeignFormPreviewOpen(false);
      toast("Không thể kết nối máy chủ để xem trước tệp", "error");
    } finally {
      setLoadingPreview(false);
    }
  }

  // State cho Form Xác nhận Lưu trú (Hành Chính)
  const [stayForms, setStayForms] = useState<
    Record<
      string,
      {
        confirmedHotelName: string;
        bookingCode: string;
        actualCost: string;
        adminNotes: string;
      }
    >
  >({});
  const [savingStayId, setSavingStayId] = useState<string | null>(null);
  const [editingStayIds, setEditingStayIds] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (!trip?.stays) return;
    const next: Record<
      string,
      {
        confirmedHotelName: string;
        bookingCode: string;
        actualCost: string;
        adminNotes: string;
      }
    > = {};
    trip.stays.forEach((st, idx) => {
      const key = st.id || String(idx);
      next[key] = {
        confirmedHotelName: st.confirmedHotelName || st.hotelName || "",
        bookingCode: st.bookingCode || "",
        actualCost:
          st.actualCost !== undefined && st.actualCost !== null
            ? String(Number(st.actualCost))
            : "0",
        adminNotes: st.adminNotes || "",
      };
    });
    setStayForms(next);
  }, [trip]);

  function parsePriceInput(raw: string | number | null | undefined): number {
    if (raw === null || raw === undefined || raw === "") return 0;
    if (typeof raw === "number") return isNaN(raw) ? 0 : Math.max(0, raw);
    const cleaned = String(raw).replace(/[^\d]/g, "");
    const num = Number(cleaned);
    return isNaN(num) ? 0 : Math.max(0, num);
  }

  function formatVND(amount: unknown) {
    const num = Number(amount);
    if (isNaN(num) || num === 0) return "0 ₫";
    return new Intl.NumberFormat("vi-VN", {
      style: "currency",
      currency: "VND",
    }).format(num);
  }

  function formatNumberInputDisplay(raw: string | undefined): string {
    if (!raw) return "";
    const num = parsePriceInput(raw);
    if (num === 0 && raw.trim() !== "0") return "";
    return num.toString();
  }

  function formatDate(d: string | null | undefined) {
    if (!d) return "—";
    try {
      const parsed = new Date(d);
      if (isNaN(parsed.getTime())) return String(d);
      return parsed.toLocaleString("vi-VN", {
        timeZone: VN_TIME_ZONE,
        hour: "2-digit",
        minute: "2-digit",
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
      });
    } catch {
      return String(d);
    }
  }

  function formatDateOnly(d: string | null | undefined) {
    if (!d) return "—";
    try {
      const parsed = new Date(d);
      if (isNaN(parsed.getTime())) return String(d);
      return parsed.toLocaleDateString("vi-VN", {
        timeZone: VN_TIME_ZONE,
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
      });
    } catch {
      return String(d);
    }
  }

  function formatPassengerIdentity(p: {
    idCardNumber?: string | null;
    passportNumber?: string | null;
    cccdExpiryDate?: string | null;
  }): string {
    const idCard = String(p.idCardNumber || "").trim();
    const passport = String(p.passportNumber || "").trim();
    if (!idCard && !passport) return "";
    const mask = (value: string) => {
      const normalized = value.replace(/\s+/g, "");
      return normalized.length <= 4 ? normalized : `••••${normalized.slice(-4)}`;
    };
    const identity =
      !idCard || !passport || idCard === passport
        ? `CCCD / Passport: ${mask(idCard || passport)}`
        : `CCCD: ${mask(idCard)} · Passport: ${mask(passport)}`;
    return p.cccdExpiryDate
      ? `${identity} (HSD: ${formatDateOnly(p.cccdExpiryDate)})`
      : identity;
  }

  // Cộng dồn tự động Giá tiền của tất cả các chặng bay lên mục "Tổng Kinh Phí"
  const accumulatedFlightCost = useMemo(() => {
    if (!trip) return 0;
    return (trip.itineraries || []).reduce((sum, it, idx) => {
      const key = it.id || String(idx);
      const val =
        legPrices[key] !== undefined
          ? parsePriceInput(legPrices[key])
          : parsePriceInput(it.ticketPrice ?? it.actualCost);
      return sum + val;
    }, 0);
  }, [trip, legPrices]);

  const stayActualCostSum = useMemo(() => {
    if (!trip) return 0;
    return (trip.stays || []).reduce((sum, st, idx) => {
      const key = st.id || String(idx);
      const val =
        stayForms[key]?.actualCost !== undefined
          ? parsePriceInput(stayForms[key].actualCost)
          : st.actualCost
            ? Number(st.actualCost)
            : 0;
      return sum + val;
    }, 0);
  }, [trip, stayForms]);

  const computedTotalCost = useMemo(() => {
    if (!trip) return 0;
    const liveSum = accumulatedFlightCost + stayActualCostSum;
    if (liveSum > 0) return liveSum;
    if (Number(trip.actualCost) > 0) return Number(trip.actualCost);
    return Number(trip.totalEstimateCost || 0);
  }, [trip, accumulatedFlightCost, stayActualCostSum]);

  // Bóc tách chi phí tự động: Vé máy bay · Khách sạn · Nhà công vụ (· Lưu trú khác)
  const costBreakdown = useMemo(() => {
    if (!trip) return [] as Array<{
      key: "flight" | "hotel" | "guesthouse" | "other_stay";
      label: string;
      amount: number;
      showZeroAsFree: boolean;
    }>;

    const items: Array<{
      key: "flight" | "hotel" | "guesthouse" | "other_stay";
      label: string;
      amount: number;
      showZeroAsFree: boolean;
    }> = [];

    const itineraries = trip.itineraries || [];
    if (itineraries.length > 0) {
      items.push({
        key: "flight",
        label: `Vé máy bay (${itineraries.length} chặng)`,
        amount: accumulatedFlightCost,
        showZeroAsFree: false,
      });
    }

    const stays = trip.stays || [];
    let hotelCount = 0;
    let hotelSum = 0;
    let guesthouseCount = 0;
    let guesthouseSum = 0;
    let otherStayCount = 0;
    let otherStaySum = 0;

    stays.forEach((st, idx) => {
      const key = st.id || String(idx);
      const val =
        stayForms[key]?.actualCost !== undefined
          ? parsePriceInput(stayForms[key].actualCost)
          : Number(st.actualCost || 0) || 0;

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
      items.push({
        key: "hotel",
        label: `Khách sạn (${hotelCount} điểm)`,
        amount: hotelSum,
        showZeroAsFree: false,
      });
    }
    if (guesthouseCount > 0) {
      items.push({
        key: "guesthouse",
        label: `Nhà công vụ (${guesthouseCount} điểm)`,
        amount: guesthouseSum,
        showZeroAsFree: true,
      });
    }
    if (otherStayCount > 0) {
      items.push({
        key: "other_stay",
        label: `Lưu trú khác (${otherStayCount} điểm)`,
        amount: otherStaySum,
        showZeroAsFree: false,
      });
    }

    return items;
  }, [trip, accumulatedFlightCost, stayForms]);

  function triggerFileSelect(
    flightLeg: BtFlightLeg,
    itineraryId?: string | null
  ) {
    setPendingUploadTarget({ flightLeg, itineraryId: itineraryId || null });
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
      fileInputRef.current.click();
    }
  }

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const files = e.target.files;
    if (!files || files.length === 0 || !trip) return;

    const targetKey =
      pendingUploadTarget.itineraryId || pendingUploadTarget.flightLeg;
    setUploadingLeg(targetKey);

    try {
      const formData = new FormData();
      Array.from(files).forEach((file) => {
        formData.append("files", file);
      });
      formData.append("flightLeg", pendingUploadTarget.flightLeg);
      if (pendingUploadTarget.itineraryId) {
        formData.append("itineraryId", pendingUploadTarget.itineraryId);
      }
      formData.append("submitComplete", "false");

      const res = await fetch(`/api/business-trips/${trip.id}/admin-upload`, {
        method: "POST",
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Không thể tải tệp vé lên");
      }

      toast("Đã tải vé lên thành công!", "success");
      mutate();
    } catch (err: any) {
      toast(err.message || "Lỗi khi tải tệp lên", "error");
    } finally {
      setUploadingLeg(null);
    }
  }

  async function handleDeleteAttachment(attachmentId: string) {
    if (!trip) return;
    try {
      const res = await fetch(
        `/api/business-trips/${trip.id}/admin-upload/${encodeURIComponent(
          attachmentId
        )}`,
        { method: "DELETE" }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Không thể xóa tệp");
      toast("Đã xóa tệp đính kèm", "success");
      mutate();
    } catch (err: any) {
      toast(err.message || "Lỗi xóa tệp", "error");
    }
  }

  async function handleUploadForeignForm(file: File) {
    if (!trip) return;
    setUploadingForeignForm(true);
    try {
      const fd = new FormData();
      fd.append("file", file);

      const uploadRes = await fetch("/api/business-trips/upload-foreign-form", {
        method: "POST",
        body: fd,
      });

      const uploadData = await uploadRes.json().catch(() => ({}));
      if (!uploadRes.ok) {
        throw new Error(uploadData?.error || "Không thể tải tệp phiếu công tác lên");
      }

      const uploadedUrl = uploadData?.data?.url || uploadData?.url || "";
      if (!uploadedUrl) {
        throw new Error("Máy chủ không trả về đường dẫn tệp sau khi tải lên");
      }

      const res = await fetch(`/api/business-trips/${trip.id}/foreign-form`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "SET", url: uploadedUrl }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Không thể cập nhật phiếu công tác");

      toast("Đã tải lên Phiếu Đăng Ký Công Tác", "success");
      mutate();
    } catch (err: any) {
      toast(err.message || "Lỗi khi tải phiếu công tác lên", "error");
    } finally {
      setUploadingForeignForm(false);
    }
  }

  async function handleClearForeignForm() {
    if (!trip) return;
    setUploadingForeignForm(true);
    try {
      const res = await fetch(`/api/business-trips/${trip.id}/foreign-form`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "CLEAR" }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Không thể xóa phiếu công tác");

      toast("Đã xóa Phiếu Đăng Ký Công Tác", "success");
      mutate();
    } catch (err: any) {
      toast(err.message || "Lỗi khi xóa phiếu công tác", "error");
    } finally {
      setUploadingForeignForm(false);
    }
  }

  function triggerForeignFormUpload() {
    if (foreignFormInputRef.current) {
      foreignFormInputRef.current.value = "";
      foreignFormInputRef.current.click();
    }
  }

  async function handleForeignFormFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    await handleUploadForeignForm(files[0]);
  }

  async function handleSaveStayConfirmation(
    st: BusinessTripRequest["stays"][number],
    idx: number
  ) {
    if (!trip || !st.id) return;
    const key = st.id || String(idx);
    const form = stayForms[key] || {
      confirmedHotelName: st.confirmedHotelName || st.hotelName || "",
      bookingCode: st.bookingCode || "",
      actualCost: String(Number(st.actualCost ?? 0)),
      adminNotes: st.adminNotes || "",
    };
    const numericCost = parsePriceInput(form.actualCost);
    setSavingStayId(st.id);
    try {
      const res = await fetch(`/api/business-trips/${trip.id}/stays/${st.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          confirmedHotelName: form.confirmedHotelName.trim() || null,
          bookingCode: form.bookingCode.trim() || null,
          actualCost: numericCost,
          adminNotes: form.adminNotes.trim() || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Không thể lưu thông tin xác nhận lưu trú");
      }
      toast(`Đã lưu xác nhận lưu trú điểm ${idx + 1} (${formatVND(numericCost)})`, "success");
      setEditingStayIds((prev) => ({ ...prev, [key]: false }));
      await mutate();
    } catch (err: any) {
      toast(err.message || "Lỗi khi lưu xác nhận lưu trú", "error");
    } finally {
      setSavingStayId(null);
    }
  }

  // Lưu Giá tiền và Ghi chú của 1 chặng bay cụ thể
  async function handleSaveSingleLegCostAndNote(
    it: BusinessTripItinerary,
    idx: number,
    silent = false,
    lockCostOnSuccess = true
  ) {
    if (!trip || !it.id) return;
    const key = it.id || String(idx);
    const priceNum = parsePriceInput(legPrices[key]);
    const noteStr = (legNotes[key] ?? "").trim();

    setSavingLegKey(key);
    try {
      const currentPnr =
        cleanTicketValue(it.pnr) ||
        cleanTicketValue(it.bookingCode) ||
        PLACEHOLDER_PNR;
      const currentFlight =
        cleanTicketValue(it.flightCode) ||
        cleanTicketValue(it.flightNumber) ||
        cleanTicketValue(it.provisionalFlightNumber) ||
        PLACEHOLDER_FLIGHT;

      const res = await fetch(
        `/api/business-trips/${trip.id}/itineraries/${it.id}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            bookingCode: currentPnr,
            pnr: currentPnr,
            flightNumber: currentFlight,
            flightCode: currentFlight,
            estimatedTime: it.estimatedTime || undefined,
            ticketPrice: priceNum,
            cost: priceNum,
            actualCost: priceNum,
            ticketNote: noteStr || null,
            adminNotes: noteStr || null,
            totalCostNote: totalCostNote.trim() || null,
          }),
        }
      );
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Không thể lưu thông tin chi phí chặng bay");
      }
      if (lockCostOnSuccess) {
        setLegPrices((prev) => ({
          ...prev,
          [key]: priceNum > 0 ? String(priceNum) : "",
        }));
        setEditingCostIds((prev) => ({ ...prev, [key]: false }));
      }
      if (!silent) {
        toast(`Đã lưu giá tiền & ghi chú cho Chặng ${idx + 1}!`, "success");
      }
      mutate();
    } catch (err: any) {
      if (!silent) {
        toast(err.message || "Lỗi khi lưu chi phí chặng", "error");
      }
    } finally {
      setSavingLegKey(null);
    }
  }

  // Lưu toàn bộ "Tổng Kinh Phí", "Ghi chú Tổng Kinh Phí" & Giá tiền tất cả các chặng
  async function handleSaveTotalCostAndNotes() {
    if (!trip || !canEditHcInputs) return;
    setSavingCost(true);
    try {
      for (let i = 0; i < (trip.itineraries || []).length; i++) {
        const it = trip.itineraries[i];
        if (!it.id) continue;
        const key = it.id || String(i);
        const priceNum = parsePriceInput(legPrices[key]);
        const noteStr = (legNotes[key] ?? "").trim();
        const currentPnr =
          cleanTicketValue(it.pnr) ||
          cleanTicketValue(it.bookingCode) ||
          PLACEHOLDER_PNR;
        const currentFlight =
          cleanTicketValue(it.flightCode) ||
          cleanTicketValue(it.flightNumber) ||
          cleanTicketValue(it.provisionalFlightNumber) ||
          PLACEHOLDER_FLIGHT;

        const legRes = await fetch(
          `/api/business-trips/${trip.id}/itineraries/${it.id}`,
          {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              bookingCode: currentPnr,
              pnr: currentPnr,
              flightNumber: currentFlight,
              flightCode: currentFlight,
              estimatedTime: it.estimatedTime || undefined,
              ticketPrice: priceNum,
              actualCost: priceNum,
              ticketNote: noteStr || null,
              adminNotes: noteStr || null,
              totalCostNote: totalCostNote.trim() || null,
            }),
          }
        );
        if (!legRes.ok) {
          const errData = await legRes.json().catch(() => ({}));
          throw new Error(
            errData.error || `Không thể lưu chi phí Chặng ${i + 1}`
          );
        }
      }

      // Đồng bộ luôn totalCostNote qua endpoint admin-upload
      await fetch(`/api/business-trips/${trip.id}/admin-upload`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          attachments: [],
          submitComplete: false,
          totalCostNote: totalCostNote.trim() || null,
        }),
      });

      toast("Đã lưu Tổng Kinh Phí và Ghi chú Tổng Kinh Phí thành công!", "success");
      mutate();
    } catch (err: any) {
      toast(err.message || "Không thể lưu Tổng Kinh Phí", "error");
    } finally {
      setSavingCost(false);
    }
  }

  // Lưu thông tin từ Modal "Đổi thông tin vé" (Flight Code, PNR, Giờ dự kiến, Giá vé, Ghi chú vé)
  async function handleSaveChangeTicketModal(e: React.FormEvent) {
    e.preventDefault();
    if (!trip) return;

    // Nếu modal ở chế độ "1 chặng cụ thể" (focusedItineraryId): chỉ validate & lưu chặng đó
    if (focusedItineraryId) {
      const focusedItem = ticketFormItems.find((x) => x.itineraryId === focusedItineraryId);
      if (!focusedItem) {
        toast("Không tìm thấy dữ liệu chặng được chọn", "error");
        return;
      }
      const focusedPriceNum = parsePriceInput(focusedItem.ticketPrice);
      const hasAnyValue = Boolean(
        focusedItem.flightCode.trim() ||
          focusedItem.pnr.trim() ||
          focusedPriceNum > 0 ||
          focusedItem.ticketNote.trim() ||
          focusedItem.estimatedTime !== focusedItem.initialEstimatedTime ||
          focusedItem.ticketPrice !== focusedItem.initialTicketPrice ||
          focusedItem.ticketNote.trim() !== focusedItem.initialTicketNote.trim()
      );
      if (!hasAnyValue) {
        const idx = ticketFormItems.findIndex((x) => x.itineraryId === focusedItineraryId);
        toast(
          `Vui lòng nhập Mã máy bay (Flight Code), PNR hoặc Giá vé cho Chặng ${idx >= 0 ? idx + 1 : ""}`,
          "error"
        );
        return;
      }

      setSavingTicketModal(true);
      try {
        const key = focusedItem.itineraryId || "0";
        const priceNum = focusedPriceNum;
        const effectiveFlightCode = focusedItem.flightCode.trim().toUpperCase() || PLACEHOLDER_FLIGHT;
        const effectivePnr = focusedItem.pnr.trim().toUpperCase() || PLACEHOLDER_PNR;
        const effectiveNote = focusedItem.ticketNote.trim();

        const res = await fetch(
          `/api/business-trips/${trip.id}/itineraries/${focusedItem.itineraryId}`,
          {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              flightCode: effectiveFlightCode,
              flightNumber: effectiveFlightCode,
              pnr: effectivePnr,
              bookingCode: effectivePnr,
              estimatedTime: focusedItem.estimatedTime
                ? (() => {
                    const withOffset = toVnIsoWithOffset(focusedItem.estimatedTime);
                    const parsed = new Date(withOffset);
                    return !isNaN(parsed.getTime()) ? parsed.toISOString() : focusedItem.estimatedTime;
                  })()
                : null,
              ticketNote: effectiveNote || null,
              adminNotes: effectiveNote || null,
              ticketPrice: priceNum,
              cost: priceNum,
              actualCost: priceNum,
            }),
          }
        );

        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || "Không thể cập nhật vé cho chặng này");
        }

        // Đồng bộ 2 chiều state Giá vé & Ghi chú ngoài card + khóa ô Giá vé
        setLegPrices((prev) => ({
          ...prev,
          [key]: priceNum > 0 ? String(priceNum) : "",
        }));
        setLegNotes((prev) => ({
          ...prev,
          [key]: effectiveNote,
        }));
        setEditingCostIds((prev) => ({ ...prev, [key]: false }));

        const idx = ticketFormItems.findIndex((x) => x.itineraryId === focusedItineraryId);
        toast(
          `Đã cập nhật thông tin vé cho Chặng ${idx >= 0 ? idx + 1 : ""}`,
          "success"
        );
        setChangeTicketModalOpen(false);
        setFocusedItineraryId(null);
        mutate();
      } catch (err: any) {
        toast(err.message || "Có lỗi khi lưu thông tin vé", "error");
      } finally {
        setSavingTicketModal(false);
      }
      return;
    }

    // Chế độ "tất cả chặng": lưu các chặng có nhập mã vé / PNR hoặc có chỉnh sửa giá vé / giờ / ghi chú
    const itemsToSave = ticketFormItems.filter(
      (item) =>
        Boolean(item.flightCode.trim() || item.pnr.trim()) ||
        item.ticketPrice !== item.initialTicketPrice ||
        item.ticketNote.trim() !== item.initialTicketNote.trim() ||
        item.estimatedTime !== item.initialEstimatedTime
    );

    if (itemsToSave.length === 0) {
      toast(
        "Vui lòng nhập ít nhất Mã máy bay, PNR hoặc Giá vé cho một chặng",
        "error"
      );
      return;
    }

    setSavingTicketModal(true);
    try {
      const nextLegPrices: Record<string, string> = {};
      const nextLegNotes: Record<string, string> = {};
      const nextLockedCosts: Record<string, boolean> = {};

      for (let i = 0; i < itemsToSave.length; i++) {
        const item = itemsToSave[i];
        if (!item.itineraryId) continue;

        const key = item.itineraryId || String(i);
        const priceNum = parsePriceInput(item.ticketPrice);
        const effectiveFlightCode =
          item.flightCode.trim().toUpperCase() || PLACEHOLDER_FLIGHT;
        const effectivePnr =
          item.pnr.trim().toUpperCase() || PLACEHOLDER_PNR;
        const effectiveNote = item.ticketNote.trim();

        const res = await fetch(
          `/api/business-trips/${trip.id}/itineraries/${item.itineraryId}`,
          {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              flightCode: effectiveFlightCode,
              flightNumber: effectiveFlightCode,
              pnr: effectivePnr,
              bookingCode: effectivePnr,
              estimatedTime: item.estimatedTime
                ? (() => {
                    const withOffset = toVnIsoWithOffset(item.estimatedTime);
                    const parsed = new Date(withOffset);
                    return !isNaN(parsed.getTime()) ? parsed.toISOString() : item.estimatedTime;
                  })()
                : null,
              ticketNote: effectiveNote || null,
              adminNotes: effectiveNote || null,
              ticketPrice: priceNum,
              cost: priceNum,
              actualCost: priceNum,
            }),
          }
        );

        const data = await res.json();
        if (!res.ok) {
          const realIndex = ticketFormItems.findIndex((x) => x.itineraryId === item.itineraryId);
          throw new Error(
            data.error || `Không thể cập nhật vé cho Chặng ${realIndex >= 0 ? realIndex + 1 : ""}`
          );
        }

        nextLegPrices[key] = priceNum > 0 ? String(priceNum) : "";
        nextLegNotes[key] = effectiveNote;
        nextLockedCosts[key] = false;
      }

      setLegPrices((prev) => ({ ...prev, ...nextLegPrices }));
      setLegNotes((prev) => ({ ...prev, ...nextLegNotes }));
      setEditingCostIds((prev) => ({ ...prev, ...nextLockedCosts }));

      toast(
        `Đã cập nhật thông tin vé cho ${itemsToSave.length} chặng thành công!`,
        "success"
      );
      setChangeTicketModalOpen(false);
      setFocusedItineraryId(null);
      mutate();
    } catch (err: any) {
      toast(err.message || "Có lỗi khi lưu thông tin vé", "error");
    } finally {
      setSavingTicketModal(false);
    }
  }

  async function handleSubmitAdministrativeUpload() {
    if (!trip) return;
    const isForeign =
      trip.departureRegion === "ABROAD" ||
      trip.administrativeRegion === "ABROAD" ||
      Number(trip.totalSteps) >= 3;
    if (isForeign && !(trip.foreignTripFormUrl && trip.foreignTripFormUrl.trim())) {
      toast(
        "Vui lòng đính kèm Phiếu công tác đã duyệt trước khi hoàn tất chuyến đi Nước ngoài.",
        "error"
      );
      return;
    }
    setSubmittingStep4(true);
    try {
      // Lưu trước chi phí & ghi chú tổng kinh phí nếu có
      for (let i = 0; i < (trip.itineraries || []).length; i++) {
        const it = trip.itineraries[i];
        if (!it.id) continue;
        const key = it.id || String(i);
        const priceNum = parsePriceInput(legPrices[key]);
        const noteStr = (legNotes[key] ?? "").trim();
        if (priceNum > 0 || noteStr) {
          const currentPnr =
            cleanTicketValue(it.pnr) ||
            cleanTicketValue(it.bookingCode) ||
            PLACEHOLDER_PNR;
          const currentFlight =
            cleanTicketValue(it.flightCode) ||
            cleanTicketValue(it.flightNumber) ||
            cleanTicketValue(it.provisionalFlightNumber) ||
            PLACEHOLDER_FLIGHT;
          await fetch(
            `/api/business-trips/${trip.id}/itineraries/${it.id}`,
            {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                bookingCode: currentPnr,
                pnr: currentPnr,
                flightNumber: currentFlight,
                flightCode: currentFlight,
                estimatedTime: it.estimatedTime || undefined,
                ticketPrice: priceNum,
                actualCost: priceNum,
                ticketNote: noteStr || null,
                adminNotes: noteStr || null,
                totalCostNote: totalCostNote.trim() || null,
              }),
            }
          );
        }
      }

      const res = await fetch(`/api/business-trips/${trip.id}/admin-upload`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          attachments: [],
          submitComplete: true,
          totalCostNote: totalCostNote.trim() || undefined,
          comment:
            adminComment.trim() ||
            "Hành Chính đã hoàn tất đính kèm vé máy bay & phiếu công tác.",
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Không thể xác nhận hoàn tất xuất vé");
      }
      toast(
        "🎉 Đã hoàn tất xuất vé và gửi email thông báo tới toàn bộ hành khách!",
        "success"
      );
      setAdminComment("");
      mutate();
    } catch (err: any) {
      toast(err.message || "Lỗi hệ thống", "error");
    } finally {
      setSubmittingStep4(false);
    }
  }

  async function handleWithdrawTrip() {
    if (
      !window.confirm(
        "Bạn có chắc chắn muốn rút lại đơn công tác này không? Đơn sẽ chuyển sang trạng thái Đã hủy."
      )
    ) {
      return;
    }
    setCancelling(true);
    try {
      const res = await fetch(`/api/business-trips/${trip?.id}/cancel`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          reason: "Người dùng chủ động rút lại đơn khi đang chờ duyệt",
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Không thể rút lại đơn");
      toast("Đã rút lại đơn công tác thành công", "success");
      mutate();
    } catch (err: any) {
      toast(err.message || "Lỗi mạng", "error");
    } finally {
      setCancelling(false);
    }
  }

  async function handleProcessCancelOrReschedule(
    endpoint:
      | "approve-cancel"
      | "reject-cancel"
      | "approve-reschedule"
      | "reject-reschedule"
  ) {
    if (!trip) return;
    setProcessingAction(endpoint);
    try {
      const costNum = Number(actionAdditionalCost);
      const res = await fetch(`/api/business-trips/${trip.id}/${endpoint}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          comment: actionComment.trim() || undefined,
          additionalCost: !isNaN(costNum) && costNum > 0 ? costNum : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Không thể xử lý yêu cầu");
      }
      toast(data.message || "Đã xử lý yêu cầu thành công!", "success");
      setActionComment("");
      setActionAdditionalCost("");
      mutate();
    } catch (err: any) {
      toast(err.message || "Lỗi hệ thống", "error");
    } finally {
      setProcessingAction(null);
    }
  }

  if (isLoading) {
    return (
      <div className="min-h-full p-12 flex flex-col items-center justify-center text-muted gap-3">
        <Loader2 className="w-8 h-8 animate-spin text-turquoise" />
        <p className="text-sm">Đang tải thông tin chuyến công tác...</p>
      </div>
    );
  }

  if (error || !trip) {
    const errorStatus = (error as any)?.status;
    const errorMessage = (error as any)?.message;
    return (
      <div className="min-h-full p-8 text-center space-y-4">
        <p className="text-base text-red-500 font-semibold">
          Không tìm thấy chuyến công tác hoặc bạn không có quyền xem.
          {errorStatus && (
            <span className="ml-2 text-xs font-mono font-bold bg-red-100 text-red-700 px-2 py-0.5 rounded border border-red-200">
              HTTP {errorStatus}
            </span>
          )}
        </p>
        {errorMessage && (
          <p className="text-xs text-muted max-w-lg mx-auto font-mono bg-surface p-2.5 rounded-lg border border-border">
            Chi tiết lỗi: {errorMessage}
          </p>
        )}
        <Link
          href="/business-trip"
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-navy text-white text-xs font-bold"
        >
          <ArrowLeft className="w-4 h-4" />
          Quay lại danh sách
        </Link>
      </div>
    );
  }

  const isPendingApproval = trip.status === "WAITING_FOR_APPROVAL";
  const isDraftOrUpdate =
    trip.status === "DRAFT" || trip.status === "REQUEST_UPDATE";
  const isCompleted = trip.status === "CONFIRMED";
  const isApproved =
    trip.status === "WAITING_FOR_ADMINISTRATIVE" || trip.status === "CONFIRMED";
  const isCancelRequested = trip.status === "CANCEL_REQUESTED";
  const isRescheduleRequested = trip.status === "RESCHEDULE_REQUESTED";
  const currentUserEmail = session?.user?.email?.toLowerCase().trim();
  const currentUserId = (session?.user as any)?.id;
  const canApproveL1 = hasPermission("BT_APPROVER_L1");
  const canApproveL2 = hasPermission("BT_APPROVER_L2");
  const canApproveL3 = hasPermission("BT_APPROVER_L3");
  const canFulfillPermission = hasPermission("BT_FULFILLMENT");
  const canReviewChangePermission = hasPermission("BT_CHANGE_REVIEWER");

  // Trạng thái tải vé / chứng từ HC được suy ra từ canEditHcInputs (khai báo bên dưới).

  const latestPendingChange = trip.changeRequests?.find(
    (c) => c.status === "WAITING_ADMIN"
  );
  const activeRequestReason = isCancelRequested
    ? trip.cancelReason ||
      latestPendingChange?.reason ||
      "Người dùng chủ động yêu cầu hủy chuyến công tác"
    : isRescheduleRequested
    ? trip.rescheduleReason ||
      latestPendingChange?.reason ||
      "Người dùng yêu cầu đổi vé / thay đổi lịch trình công tác"
    : "";

  const { isForeignTrip, steps: threeLevelSteps } =
    resolveThreeLevelApprovalFlow(trip);
  const attachments = getAllTripAttachments(trip);

  // Nguồn sự thật: backend trả viewerCanApprove (policy đầy đủ: email lineManager/deptHead
  // + UserPermission + chặn tự duyệt). Fallback theo permission chỉ dùng khi API chưa trả cờ này.
  const canApprove = isPendingApproval && (
    typeof trip.viewerCanApprove === "boolean"
      ? trip.viewerCanApprove
      : Boolean(
          (trip.currentStep === 1 && canApproveL1) ||
          (trip.currentStep === 2 && canApproveL2) ||
          (trip.currentStep === 3 && canApproveL3)
        )
  );
  const canEditTicketInfo = !isCompleted && trip.status === "WAITING_FOR_ADMINISTRATIVE";
  const canFulfill = canFulfillPermission && canEditTicketInfo;

  const isOwner = Boolean(
    (currentUserId &&
      (trip.requesterId === currentUserId || trip.createdById === currentUserId)) ||
      (currentUserEmail &&
        trip.requester?.email?.toLowerCase().trim() === currentUserEmail)
  );
  const isAdminUser = isSuperAdmin;
  const isAdminOrHC = canFulfillPermission;

  const isApprover = Boolean(
    trip.participants?.some(
      (p) =>
        p.lineManagerEmail?.toLowerCase().trim() === currentUserEmail ||
        p.deptHeadEmail?.toLowerCase().trim() === currentUserEmail
    ) || canApproveL3
  );
  // ── Hiển thị vs. Cho phép nhập khối Hành chính (vé / lưu trú) ──────────────
  // canSeeHcInputs: hiển thị khối nhập để người duyệt / người tạo biết HC sẽ nhập gì.
  // canEditHcInputs: CHỈ HC/Admin được nhập, và chỉ khi đơn đã tới bước Hành chính.
  const hasHcItineraryData = Boolean(
    trip.itineraries?.some(
      (it) =>
        Number(it.actualCost ?? it.ticketPrice ?? 0) > 0 ||
        Boolean(it.ticketNote || it.adminNotes || it.provisionalNote) ||
        Boolean(it.flightCode || it.flightNumber || it.pnr || it.bookingCode)
    )
  );
  const hasHcStayData = Boolean(
    trip.stays?.some(
      (st) =>
        Boolean(st.confirmedHotelName || st.bookingCode) ||
        Number(st.actualCost ?? 0) > 0
    )
  );
  const isHcStage = trip.status === "WAITING_FOR_ADMINISTRATIVE";
  const isApprovalStage = trip.status === "WAITING_FOR_APPROVAL";
  const canSeeHcInputs =
    isAdminOrHC ||
    isApprover ||
    isHcStage ||
    isApprovalStage ||
    hasHcItineraryData ||
    hasHcStayData;
  const canEditHcInputs = isAdminOrHC && isHcStage && !isCompleted;
  // Chỉ hiện badge khóa khi đơn còn đang chờ tới bước Hành chính (không hiện ở đơn đã hoàn tất).
  const hcLockedHint = !canEditHcInputs && !isCompleted;

  // Chỉ nhóm Hành chính/quản trị được xử lý yêu cầu hủy/đổi lịch;
  // Manager/Cấp duyệt của đoàn không được dùng quyền duyệt cấp thông thường để thay HC.
  const canReviewCancelOrReschedule = !isOwner && canReviewChangePermission;
  const isTripClosed =
    trip.status === "CONFIRMED" ||
    trip.status === "CANCELLED" ||
    trip.status === "REJECTED";
  const hasForeignForm = Boolean(
    trip.foreignTripFormUrl && trip.foreignTripFormUrl.trim()
  );
  const canManageForeignForm =
    isForeignTrip && !isTripClosed && (isOwner || isAdminOrHC);
  const missingForeignForm = isForeignTrip && !hasForeignForm;
  const canEditTrip =
    (isOwner || isAdminUser) &&
    (trip.status === "DRAFT" ||
      trip.status === "REQUEST_UPDATE" ||
      trip.status === "REJECTED" ||
      (trip.status === "WAITING_FOR_APPROVAL" && Number(trip.currentStep) === 1));

  return (
    <div className="min-h-full p-3 sm:p-4 md:p-6 lg:p-8 bg-app space-y-6 max-w-7xl mx-auto min-w-0">
      {/* Hidden File Input for Tải vé lên buttons */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept=".pdf,image/*"
        className="hidden"
        onChange={handleFileChange}
      />
      {/* Hidden File Input for Phiếu Đăng Ký Công Tác */}
      <input
        ref={foreignFormInputRef}
        type="file"
        accept=".pdf,.jpg,.jpeg,.png"
        className="hidden"
        onChange={handleForeignFormFileChange}
      />

      {/* ── A. THANH ACTION BAR CỐ ĐỊNH TRÊN CÙNG (TOP HEADER BAR) ──────────── */}
      <div
        data-testid="trip-action-bar"
        className="sticky top-0 z-30 -mx-3 sm:-mx-4 md:-mx-6 lg:-mx-8 px-3 sm:px-4 md:px-6 lg:px-8 py-3 bg-app/95 backdrop-blur border-b border-border flex flex-col md:flex-row md:items-center justify-between gap-3 shadow-xs"
      >
        {/* Bên trái: Nút quay lại + Mã đơn #BT-... + Badge trạng thái */}
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <Link
            href="/business-trip"
            title="Quay lại danh sách"
            aria-label="Quay lại danh sách chuyến công tác"
            className="inline-flex items-center justify-center w-9 h-9 rounded-xl border border-border bg-surface text-muted hover:text-main hover:border-turquoise transition-colors shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
          </Link>
          <span className="font-extrabold text-base sm:text-lg text-navy dark:text-turquoise whitespace-nowrap">
            #{trip.code}
          </span>
          <BusinessTripStatusBadge status={trip.status} currentStep={trip.currentStep} />
          {isForeignTrip && (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold whitespace-nowrap bg-blue-50 text-blue-700 border border-blue-200/80 dark:bg-blue-500/10 dark:text-blue-300 dark:border-blue-500/25">
              <Globe className="w-3.5 h-3.5 shrink-0" />
              Nước ngoài
            </span>
          )}
        </div>

        {/* Bên phải: Gom các nút hành động toàn cục về 1 cụm gọn gàng */}
        <div className="flex flex-wrap items-center justify-start md:justify-end gap-2 shrink-0">
          {/* Nút Outline: Xuất PDF */}
          <button
            type="button"
            onClick={() => setPdfModalOpen(true)}
            className="inline-flex items-center gap-1.5 h-9 px-3 text-xs whitespace-nowrap rounded-md font-medium text-main bg-surface border border-border hover:bg-app transition-colors"
          >
            <FileText className="w-3.5 h-3.5 text-navy dark:text-turquoise" />
            Xuất PDF
          </button>

          {/* Nút chính (Primary CTA): Phê duyệt / Xử lý đơn */}
          {canApprove && (
            <button
              type="button"
              onClick={() => setApprovalModalOpen(true)}
              className="inline-flex items-center gap-1.5 h-9 px-4 text-xs whitespace-nowrap rounded-md font-semibold text-white bg-navy hover:bg-navy-light shadow-sm transition-colors"
            >
              <CheckCircle2 className="w-4 h-4" />
              Phê duyệt Cấp {trip.currentStep}
            </button>
          )}

          {!canApprove && canFulfill && (
            <button
              type="button"
              onClick={() => setFulfillModalOpen(true)}
              className="inline-flex items-center gap-1.5 h-9 px-4 text-xs whitespace-nowrap rounded-md font-semibold text-white bg-navy hover:bg-navy-light shadow-sm transition-colors"
            >
              <Plane className="w-4 h-4" />
              Xử lý đơn (Hành chính)
            </button>
          )}

          {!canApprove &&
            !canFulfill &&
            ((trip.status === "REQUEST_UPDATE" && isOwner) ||
              (trip.status === "REJECTED" && (isOwner || isAdminUser))) &&
            (isOwner || isAdminUser) && (
            <Link
              href={`/business-trip/new?edit=${trip.id}`}
              className="inline-flex items-center gap-1.5 h-9 px-4 text-xs whitespace-nowrap rounded-md font-semibold text-white bg-navy hover:bg-navy-light shadow-sm transition-colors"
            >
              <Edit3 className="w-4 h-4" />
              Chỉnh sửa &amp; Gửi lại
            </Link>
          )}

          {/* Menu thao tác phụ thu gọn (More dropdown) */}
          {!isCompleted &&
            (canEditTicketInfo ||
              canEditTrip ||
              isPendingApproval ||
              isDraftOrUpdate ||
              isApproved) && (
              <div className="relative" ref={moreMenuRef}>
                <button
                  type="button"
                  onClick={() => setMoreMenuOpen((v) => !v)}
                  aria-haspopup="menu"
                  aria-expanded={moreMenuOpen}
                  className="inline-flex items-center gap-1 h-9 px-3 text-xs whitespace-nowrap rounded-md font-medium text-muted hover:text-main bg-surface border border-border hover:bg-app transition-colors"
                >
                  <MoreHorizontal className="w-4 h-4" />
                  <ChevronDown
                    className={`w-3.5 h-3.5 transition-transform ${
                      moreMenuOpen ? "rotate-180" : ""
                    }`}
                  />
                </button>

                {moreMenuOpen && (
                  <div
                    role="menu"
                    className="absolute right-0 top-full mt-1.5 z-40 w-56 max-w-[calc(100vw-2rem)] rounded-xl p-1.5 shadow-lg border border-slate-200/90 dark:border-slate-700/80 bg-white dark:bg-slate-900 animate-fadeIn"
                  >
                    {canEditTicketInfo && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setMoreMenuOpen(false);
                          setFocusedItineraryId(null);
                          setChangeTicketModalOpen(true);
                        }}
                        className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                      >
                        <Ticket className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 shrink-0" />
                        Đổi thông tin vé
                      </button>
                    )}

                    {canEditTrip && (
                      <Link
                        href={`/business-trip/new?edit=${trip.id}`}
                        role="menuitem"
                        onClick={() => setMoreMenuOpen(false)}
                        className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                      >
                        <Edit3 className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" />
                        Chỉnh sửa đơn
                      </Link>
                    )}

                    {isApproved && isOwner && (
                      <>
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setMoreMenuOpen(false);
                            setDefaultChangeClassify("UPDATE_SCHEDULE");
                            setChangeRequestModalOpen(true);
                          }}
                          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-amber-700 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-500/10 transition-colors"
                        >
                          <Clock className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                          Yêu cầu đổi lịch
                        </button>
                        <div className="my-1 border-t border-slate-100 dark:border-slate-800" />
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setMoreMenuOpen(false);
                            setDefaultChangeClassify("CANCEL_TRIP");
                            setChangeRequestModalOpen(true);
                          }}
                          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-500/10 transition-colors"
                        >
                          <Ban className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400 shrink-0" />
                          Yêu cầu hủy chuyến
                        </button>
                      </>
                    )}

                    {(isPendingApproval || isDraftOrUpdate) && (
                      <>
                        <div className="my-1 border-t border-slate-100 dark:border-slate-800" />
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setMoreMenuOpen(false);
                            handleWithdrawTrip();
                          }}
                          disabled={cancelling}
                          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-500/10 transition-colors disabled:opacity-60"
                        >
                          {cancelling ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                          ) : (
                            <Undo2 className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400 shrink-0" />
                          )}
                          Rút lại đơn
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>
            )}
        </div>
      </div>

      {/* Phase 13: Revision Alert Banner when REQUEST_UPDATE */}
      {trip.status === "REQUEST_UPDATE" && (
        <div
          data-testid="request-update-alert-banner"
          className="bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-lg p-4 md:p-5 shadow-card flex flex-col md:flex-row md:items-center justify-between gap-4"
        >
          <div className="flex items-start gap-3.5">
            <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400 mt-0.5 flex-shrink-0" />
            <div className="space-y-1.5">
              <div className="font-semibold text-sm text-amber-900 dark:text-amber-200">
                Đơn công tác cần chỉnh sửa / bổ sung thông tin theo yêu cầu
                của Cấp phê duyệt
              </div>
              <div className="text-xs md:text-sm font-medium text-amber-950 dark:text-amber-100 bg-white/80 dark:bg-amber-900/40 px-3 py-2 rounded-md border border-amber-200 dark:border-amber-700">
                <span className="text-amber-700 dark:text-amber-300 font-semibold">
                  Ý kiến / Lý do yêu cầu sửa:{" "}
                </span>
                &ldquo;
                {trip.revisionReason ||
                  [...(trip.approvalLogs || [])]
                    .reverse()
                    .find((l) => l.action === "REQUEST_UPDATE")?.comment ||
                  "Vui lòng kiểm tra và cập nhật lại thông tin chuyến đi"}
                &rdquo;
              </div>
              <p className="text-xs text-amber-800 dark:text-amber-300">
                Vui lòng bấm nút{" "}
                <strong>&ldquo;Chỉnh sửa &amp; Gửi lại phê duyệt&rdquo;</strong>{" "}
                để cập nhật thông tin và gửi lại đơn cho cấp duyệt.
              </p>
            </div>
          </div>

          <Link
            href={`/business-trip/new?edit=${trip.id}`}
            className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-md bg-navy hover:bg-navy-light text-white font-semibold text-xs md:text-sm shadow-sm shrink-0 transition-colors"
          >
            <Edit3 className="w-4 h-4" />
            Chỉnh sửa &amp; Gửi lại phê duyệt
          </Link>
        </div>
      )}

      {/* Phase 12: Warning Banner for CANCEL_REQUESTED / RESCHEDULE_REQUESTED */}
      {(isCancelRequested || isRescheduleRequested) && (
        <div
          data-testid="cancel-reschedule-alert-banner"
          className={`rounded-xl border p-4 flex items-start gap-3 ${
            isCancelRequested
              ? "bg-rose-50/70 border-rose-200/90 dark:bg-rose-500/10 dark:border-rose-500/25"
              : "bg-amber-50/70 border-amber-200/90 dark:bg-amber-500/10 dark:border-amber-500/25"
          }`}
        >
          <span
            className={`inline-flex items-center justify-center p-1.5 rounded-lg shrink-0 mt-0.5 ${
              isCancelRequested
                ? "bg-rose-500/10 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300"
                : "bg-amber-500/10 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300"
            }`}
          >
            {isCancelRequested ? (
              <Ban className="w-4 h-4" />
            ) : (
              <Clock className="w-4 h-4" />
            )}
          </span>
          <div className="space-y-1 flex-1 min-w-0">
            <div
              className={`text-xs sm:text-sm font-semibold leading-snug ${
                isCancelRequested
                  ? "text-rose-900 dark:text-rose-200"
                  : "text-amber-900 dark:text-amber-200"
              }`}
            >
              Người dùng đang yêu cầu{" "}
              <span className="underline">
                {isCancelRequested ? "Hủy chuyến đi" : "Đổi lịch trình"}
              </span>{" "}
              với lý do: &ldquo;{activeRequestReason}&rdquo;
            </div>
            <p
              className={`text-xs leading-relaxed ${
                isCancelRequested
                  ? "text-rose-800/90 dark:text-rose-300/90"
                  : "text-amber-800/90 dark:text-amber-300/90"
              }`}
            >
              Yêu cầu này đang chờ Bộ phận Hành chính xem xét và bấm nút{" "}
              <strong className="font-semibold">Xác nhận</strong> hoặc{" "}
              <strong className="font-semibold">Từ chối</strong> ở khung điều khiển bên phải.
            </p>
            {(trip.cancelRequestedAt || trip.rescheduleRequestedAt) && (
              <div
                className={`inline-flex items-center gap-1.5 text-[11px] font-medium tabular-nums pt-0.5 ${
                  isCancelRequested
                    ? "text-rose-700 dark:text-rose-300"
                    : "text-amber-700 dark:text-amber-300"
                }`}
              >
                <Clock className="w-3 h-3 shrink-0" />
                <span>
                  Thời điểm gửi yêu cầu:{" "}
                  {formatDate(
                    isCancelRequested
                      ? trip.cancelRequestedAt
                      : trip.rescheduleRequestedAt
                  )}
                </span>
              </div>
            )}
          </div>
        </div>
      )}

      {/* MAIN 2-COLUMN LAYOUT */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
        {/* LEFT COLUMN: NỘI DUNG CHÍNH */}
        <div className="lg:col-span-2 min-w-0 space-y-6">
          {/* ── CARD 1: TÓM TẮT CHUYẾN ĐI & TỔNG KINH PHÍ ───────────────────── */}
              <div className="bg-surface rounded-2xl border border-border shadow-sm">
                <div className="p-4 sm:p-5 md:p-6 flex flex-col lg:flex-row gap-5 xl:gap-6">
                  {/* Trái: thông tin chung */}
                  <div className="flex-1 space-y-4 min-w-0">
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        {!isCompleted && trip.isResubmitted && (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-sky-100 text-sky-800 border border-sky-300 dark:bg-sky-900/50 dark:text-sky-300 dark:border-sky-700">
                            🔄 Đã bổ sung
                          </span>
                        )}
                        {isForeignTrip && (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-blue-50 text-blue-700 border border-blue-200/80 dark:bg-blue-500/10 dark:text-blue-300 dark:border-blue-500/25">
                            <Globe className="w-3.5 h-3.5 shrink-0" />
                            Nước ngoài · Duyệt 3 cấp
                          </span>
                        )}
                        <span className="text-[11px] text-muted font-medium">
                          Tạo ngày {formatDateOnly(trip.createdAt)}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0 flex-1 space-y-1">
                          <h1 className="text-lg md:text-xl font-black text-main tracking-tight leading-snug break-words">
                            {trip.title}
                          </h1>
                          {trip.purpose && (
                            <p className="text-xs text-muted leading-relaxed break-words">
                              {trip.purpose}
                            </p>
                          )}
                        </div>

                        {/* Phiếu công tác (chỉ hiển thị cho đơn Nước ngoài) */}
                        {isForeignTrip && (
                          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                            {hasForeignForm ? (
                              <>
                                <button
                                  type="button"
                                  data-testid="view-foreign-form-btn"
                                  onClick={() => openForeignFormPreview(trip.foreignTripFormUrl!)}
                                  className="inline-flex items-center gap-1.5 h-9 px-3.5 text-xs font-medium whitespace-nowrap rounded-lg bg-[#003366] hover:bg-[#002244] text-white shadow-xs dark:bg-sky-600/85 dark:hover:bg-sky-500 dark:text-white transition-colors"
                                >
                                  <FileText className="w-3.5 h-3.5 shrink-0" />
                                  Xem phiếu công tác
                                </button>
                                {canManageForeignForm && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={triggerForeignFormUpload}
                                      disabled={uploadingForeignForm}
                                      title="Tải lại / thay thế phiếu công tác"
                                      className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-slate-300 bg-white text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100 transition-colors disabled:opacity-50"
                                    >
                                      {uploadingForeignForm ? (
                                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                      ) : (
                                        <Upload className="w-3.5 h-3.5" />
                                      )}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={handleClearForeignForm}
                                      disabled={uploadingForeignForm}
                                      title="Xóa phiếu công tác"
                                      className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-red-200 dark:border-red-900/60 text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-900/20 transition-colors disabled:opacity-50"
                                    >
                                      {uploadingForeignForm ? (
                                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                      ) : (
                                        <Trash2 className="w-3.5 h-3.5" />
                                      )}
                                    </button>
                                  </>
                                )}
                              </>
                            ) : !isTripClosed ? (
                              isAdminOrHC && !isOwner ? (
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap bg-amber-50 text-amber-800 border border-amber-300 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-700">
                                    ⚠️ Chưa có phiếu công tác
                                  </span>
                                  <button
                                    type="button"
                                    onClick={triggerForeignFormUpload}
                                    disabled={uploadingForeignForm}
                                    title="Hành chính tải lên hộ phiếu công tác đã duyệt"
                                    className="inline-flex items-center gap-1 h-9 px-3 text-xs font-medium whitespace-nowrap rounded-lg border border-dashed border-slate-300 bg-white text-slate-700 hover:bg-slate-100 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-200 dark:hover:bg-slate-800 dark:hover:text-slate-100 transition-colors disabled:opacity-50"
                                  >
                                    {uploadingForeignForm ? (
                                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                    ) : (
                                      <Paperclip className="w-3.5 h-3.5" />
                                    )}
                                    Up hộ
                                  </button>
                                </div>
                              ) : canManageForeignForm ? (
                                <button
                                  type="button"
                                  data-testid="upload-foreign-form-btn"
                                  onClick={triggerForeignFormUpload}
                                  disabled={uploadingForeignForm}
                                  className="inline-flex items-center gap-1.5 h-9 px-3.5 text-xs font-medium whitespace-nowrap rounded-lg border border-dashed border-slate-300 bg-white text-slate-700 hover:bg-slate-100 hover:border-slate-400 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-200 dark:hover:bg-slate-800 dark:hover:text-slate-100 transition-colors disabled:opacity-50"
                                >
                                  {uploadingForeignForm ? (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                  ) : (
                                    <Paperclip className="w-3.5 h-3.5" />
                                  )}
                                  📎 Up phiếu công tác
                                </button>
                              ) : (
                                <span className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap bg-amber-50 text-amber-800 border border-amber-200 dark:bg-amber-950/30 dark:text-amber-300 dark:border-amber-800">
                                  ⚠️ Chưa có phiếu công tác
                                </span>
                              )
                            ) : null}
                          </div>
                        )}
                      </div>
                    </div>

                    <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-3 text-xs pt-4 border-t border-border">
                      <div>
                        <dt className="text-[11px] text-muted font-medium">
                          Người đề xuất
                        </dt>
                        <dd className="font-bold text-main mt-0.5">
                          {trip.requester?.name || "—"}
                        </dd>
                        <dd className="text-[11px] text-muted truncate">
                          {trip.requester?.email}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[11px] text-muted font-medium">
                          Phòng ban
                        </dt>
                        <dd className="font-bold text-main mt-0.5 flex items-center gap-1">
                          <Building2 className="w-3.5 h-3.5 text-turquoise" />
                          {trip.department?.displayName ||
                            trip.department?.slug ||
                            "—"}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[11px] text-muted font-medium">
                          Khu vực đến công tác
                        </dt>
                        <dd className="font-bold text-main mt-0.5">
                          {trip.departureRegion === "ABROAD" ? (
                            <span className="inline-flex items-center gap-1.5">
                              <Globe className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                              Nước ngoài
                            </span>
                          ) : (
                            "Trong nước"
                          )}
                        </dd>
                      </div>
                    </dl>

                    {(trip.stays?.length ?? 0) > 0 && (
                      <div className="pt-4 border-t border-border space-y-2">
                        <div className="text-[11px] text-muted font-medium flex items-center gap-1.5">
                          <Hotel className="w-3.5 h-3.5 text-turquoise" />
                          Lưu trú
                        </div>
                        {trip.stays.map((st, i) => (
                          <div
                            key={st.id || i}
                            className="text-xs flex flex-wrap items-center gap-x-2 gap-y-1"
                          >
                            <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 font-bold text-main">
                              {st.stayType === "HOTEL"
                                ? "🏨 Khách sạn"
                                : "🏢 Nhà công vụ"}
                            </span>
                            {(() => {
                              const placeBadge =
                                st.stayType === "HOTEL"
                                  ? st.location ||
                                    (st.province
                                      ? STAY_PROVINCE_LABELS[String(st.province)] || st.province
                                      : "")
                                  : st.province
                                    ? STAY_PROVINCE_LABELS[String(st.province)] || st.province
                                    : st.location || "";
                              if (!placeBadge) return null;
                              return (
                                <span className="px-2 py-0.5 rounded-md bg-teal-50 dark:bg-teal-950/40 text-teal-700 dark:text-teal-300 font-semibold">
                                  {placeBadge}
                                </span>
                              );
                            })()}
                            {st.hotelPreferenceNote && (
                              <span className="text-muted">
                                Ghi chú:{" "}
                                <strong className="text-main">
                                  {st.hotelPreferenceNote}
                                </strong>
                              </span>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Phải: Khung Tổng Kinh Phí (luôn hiển thị trọn vẹn số tiền, không cắt truncate) */}
                  <div className="w-full lg:w-[280px] xl:w-[305px] lg:shrink-0 min-w-fit">
                    <div className="h-full bg-teal-50/45 dark:bg-teal-500/[0.08] border border-teal-700/20 dark:border-teal-400/25 rounded-xl p-4 space-y-3">
                      <div>
                        <div className="text-[11px] font-extrabold uppercase tracking-wider text-teal-800 dark:text-teal-300 flex items-center gap-1.5">
                          <DollarSign className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400 shrink-0" />
                          Tổng Kinh Phí
                        </div>
                        <div
                          data-testid="total-cost-display"
                          title={formatVND(computedTotalCost)}
                          className="text-xl xl:text-2xl font-black text-teal-800 dark:text-teal-300 mt-1 tabular-nums whitespace-nowrap"
                        >
                          {formatVND(computedTotalCost)}
                        </div>

                        {costBreakdown.length > 0 ? (
                          <div className="space-y-1.5 mt-2.5 pt-2.5 border-t border-teal-700/15 dark:border-teal-400/20">
                            {costBreakdown.map((item) => (
                              <div
                                key={item.key}
                                className="flex items-center justify-between gap-2 text-xs"
                              >
                                <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300 min-w-0">
                                  {item.key === "flight" ? (
                                    <Plane className="w-3.5 h-3.5 text-teal-700/80 dark:text-teal-400/80 shrink-0" />
                                  ) : item.key === "guesthouse" ? (
                                    <Home className="w-3.5 h-3.5 text-teal-700/80 dark:text-teal-400/80 shrink-0" />
                                  ) : (
                                    <Building2 className="w-3.5 h-3.5 text-teal-700/80 dark:text-teal-400/80 shrink-0" />
                                  )}
                                  <span className="truncate">{item.label}</span>
                                </span>
                                {item.amount > 0 ? (
                                  <span className="tabular-nums font-semibold text-slate-800 dark:text-slate-100 whitespace-nowrap">
                                    {formatVND(item.amount)}
                                  </span>
                                ) : item.showZeroAsFree ? (
                                  <span className="tabular-nums font-semibold text-slate-800 dark:text-slate-100 whitespace-nowrap">
                                    0 ₫
                                  </span>
                                ) : (
                                  <span className="text-xs italic text-slate-400 dark:text-slate-500 whitespace-nowrap">
                                    Chưa nhập
                                  </span>
                                )}
                              </div>
                            ))}
                          </div>
                        ) : (
                          <div className="text-[11px] text-teal-800/75 dark:text-teal-300/75 mt-1 break-words">
                            Tự động cộng dồn khi nhập chi phí vé &amp; lưu trú
                          </div>
                        )}
                      </div>

                      <div className="pt-3 border-t border-teal-700/15 dark:border-teal-400/20 space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-extrabold uppercase tracking-wider text-teal-800 dark:text-teal-300 flex items-center gap-1.5">
                            <StickyNote className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
                            Ghi chú Tổng Kinh Phí
                          </span>
                          {canEditHcInputs && !editingCostNote && (
                            <button
                              type="button"
                              onClick={() => setEditingCostNote(true)}
                              title="Sửa ghi chú tổng kinh phí"
                              aria-label="Sửa ghi chú tổng kinh phí"
                              className="p-1.5 rounded-lg text-teal-800 dark:text-teal-300 hover:bg-teal-100/80 dark:hover:bg-teal-500/20 transition-colors"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>

                        {editingCostNote && canEditHcInputs ? (
                          <div className="space-y-2">
                            <textarea
                              rows={3}
                              autoFocus
                              disabled={!canEditHcInputs}
                              value={totalCostNote}
                              onChange={(e) => setTotalCostNote(e.target.value)}
                              placeholder="Nhập ghi chú tổng kinh phí (VD: Tổng vé khứ hồi 2 người + hành lý ký gửi)..."
                              className="w-full px-3 py-2 rounded-lg bg-teal-50/40 dark:bg-teal-500/[0.08] border border-teal-700/30 dark:border-teal-400/30 text-xs text-teal-900 dark:text-teal-200 focus:outline-none focus:border-teal-700 dark:focus:border-teal-400 resize-none transition-colors"
                            />
                            <div className="flex justify-end gap-2">
                              <button
                                type="button"
                                onClick={() => setEditingCostNote(false)}
                                className="px-3 h-9 rounded-lg text-xs font-semibold text-main bg-surface border border-border hover:bg-app transition-colors"
                              >
                                Đóng
                              </button>
                              <button
                                type="button"
                                disabled={!canEditHcInputs || savingCost}
                                onClick={async () => {
                                  await handleSaveTotalCostAndNotes();
                                  setEditingCostNote(false);
                                }}
                                className="inline-flex items-center gap-1.5 px-3 h-9 rounded-lg text-xs font-semibold bg-teal-700 hover:bg-teal-800 active:bg-teal-900 text-white shadow-sm dark:bg-teal-600 dark:hover:bg-teal-500 dark:active:bg-teal-700 dark:text-white disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                              >
                                {savingCost ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <Save className="w-3.5 h-3.5" />
                                )}
                                Lưu
                              </button>
                            </div>
                          </div>
                        ) : (
                          <p className="text-xs text-main leading-relaxed whitespace-pre-line break-words">
                            {totalCostNote.trim() || (
                              <span className="text-muted italic">
                                Chưa có ghi chú
                              </span>
                            )}
                          </p>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* ── CARD 2: LỊCH TRÌNH DI CHUYỂN, GIÁ VÉ & GOM NHÓM HÀNH KHÁCH ─────── */}
              {(trip.itineraries?.length ?? 0) > 0 && (
                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 border-t-[3px] border-t-[#003366] dark:border-t-sky-500/80 shadow-sm overflow-hidden">
                  <div className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 border-b bg-gradient-to-r from-[#003366]/[0.06] via-slate-50/90 to-blue-50/40 border-slate-200/90 dark:from-sky-500/[0.12] dark:via-slate-900 dark:to-slate-900 dark:border-slate-800">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 bg-[#003366] text-white shadow-sm dark:bg-sky-500/[0.15] dark:text-sky-300 dark:border dark:border-sky-500/30">
                        <Plane className="w-4 h-4" />
                      </span>
                      <h3 className="text-sm font-bold tracking-tight text-[#003366] dark:text-slate-100">
                        Lịch trình di chuyển &amp; Hành khách
                      </h3>
                      <span className="text-[11px] font-semibold px-2.5 py-1 rounded-md shrink-0 whitespace-nowrap bg-white text-[#003366] border border-[#003366]/25 shadow-sm dark:bg-sky-500/[0.15] dark:text-sky-300 dark:border-sky-500/35">
                        {(trip.itineraries || []).length} chặng
                      </span>
                    </div>
                    <span className="text-xs text-slate-500 dark:text-slate-400">
                      Giá tiền các chặng tự động cộng dồn vào Tổng Kinh Phí
                    </span>
                  </div>

                  <div className="p-4 sm:p-5 space-y-4">
                    {(trip.itineraries || []).map((it, idx) => {
                      const key = it.id || String(idx);
                      const legType: BtFlightLeg =
                        it.isReturnTrip || idx > 0 ? "RETURN" : "DEPARTURE";
                      const legAttachments = attachments.filter(
                        (a) =>
                          (it.id && a.itineraryId === it.id) ||
                          (!a.itineraryId && a.flightLeg === legType)
                      );
                      const isUploadingThis =
                        uploadingLeg === (it.id || legType);
                      const isSavingThisLeg = savingLegKey === key;

                      // Gom nhóm hành khách thuộc chặng bay này
                      const legPassengers = getPassengersForItinerary(
                        it,
                        trip.participants || []
                      );
                      const isSharedByAll =
                        legPassengers.length >=
                        (trip.participants?.length || 1);

                      const displayFlightCode =
                        cleanTicketValue(it.flightCode) ||
                        cleanTicketValue(it.flightNumber) ||
                        cleanTicketValue(it.provisionalFlightNumber);
                      const displayPnr =
                        cleanTicketValue(it.pnr) ||
                        cleanTicketValue(it.bookingCode);
                      const displayEstimatedTime =
                        it.estimatedTime || it.provisionalDepartureTime || null;
                      const displayTicketNote =
                        legNotes[key] ||
                        it.ticketNote ||
                        it.adminNotes ||
                        it.provisionalNote ||
                        "";

                      const isNoteOpen = Boolean(openNoteLegs[key]);
                      const canEditLegNote = canEditHcInputs && Boolean(it.id);
                      const canSeeLegNote = canSeeHcInputs && Boolean(it.id);
                      const scheduleEstimate = estimateFlightSchedule(
                        it.fromLocation,
                        it.toLocation,
                        it.departureTime
                      );
                      const fromAirport = parseAirportDisplayParts(it.fromLocation);
                      const toAirport = parseAirportDisplayParts(it.toLocation);
                      const depParts = extractVnDateTimeParts(it.departureTime);
                      const arrParts = scheduleEstimate
                        ? parseEstimatedDateTimeParts(scheduleEstimate.estimatedArrivalTime)
                        : null;
                      const estTimeParts = displayEstimatedTime
                        ? extractVnDateTimeParts(displayEstimatedTime)
                        : null;
                      const arrivalDayOffset =
                        depParts && arrParts
                          ? computeCalendarDayOffset(depParts.ymd, arrParts.ymd)
                          : 0;
                      const airlineInfo = resolveAirlineFromFlightCode(displayFlightCode);
                      const hasTicketMetadata = Boolean(
                        displayFlightCode || displayPnr || displayEstimatedTime
                      );
                      const pnrCopyKey = `${key}-pnr`;
                      const flightCopyKey = `${key}-flight`;

                      return (
                        <div
                          key={key}
                          data-testid={`flight-leg-card-${idx}`}
                          className="relative rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900/90 shadow-xs text-xs"
                        >
                          {/* ── PHẦN TRÊN E-TICKET: META CHẶNG + LỘ TRÌNH 3 CỘT ── */}
                          <div className="rounded-t-2xl flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 bg-slate-50/90 dark:bg-slate-800/50 border-b border-slate-200/80 dark:border-slate-800">
                            <div className="flex flex-wrap items-center gap-2 min-w-0">
                              <span className="px-2 py-0.5 rounded-md bg-slate-900/10 text-slate-800 dark:bg-slate-700 dark:text-slate-100 text-[10px] font-bold uppercase tracking-wider shrink-0">
                                Chặng {idx + 1}
                              </span>

                              {airlineInfo && (
                                <span
                                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold border shrink-0 ${airlineInfo.badgeClass}`}
                                >
                                  <span className="font-mono text-[10px] font-bold">
                                    {airlineInfo.code}
                                  </span>
                                  <span className="opacity-60">·</span>
                                  <span>{airlineInfo.name}</span>
                                </span>
                              )}

                              <span
                                className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-medium border shrink-0 ${
                                  it.ticketClass === "BUSINESS"
                                    ? "bg-amber-50/80 text-amber-800 border-amber-200/80 dark:bg-amber-950/35 dark:text-amber-300 dark:border-amber-800/60"
                                    : "bg-slate-100/90 text-slate-600 border-slate-200/80 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700"
                                }`}
                              >
                                {it.ticketClass === "BUSINESS" ? "Thương gia" : "Phổ thông"}
                              </span>

                              {!hasTicketMetadata && (
                                <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-slate-100/70 dark:bg-slate-800/70 text-slate-500 dark:text-slate-400 border border-slate-200/70 dark:border-slate-700/70 text-[11px] font-medium">
                                  Chưa có thông tin vé
                                </span>
                              )}
                            </div>

                            <span
                              className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-[11px] font-medium border shrink-0 tabular-nums ${
                                isSharedByAll
                                  ? "bg-teal-50/70 text-teal-700 border-teal-200/70 dark:bg-teal-950/30 dark:text-teal-300 dark:border-teal-800/50"
                                  : "bg-amber-50/70 text-amber-700 border-amber-200/70 dark:bg-amber-950/30 dark:text-amber-300 dark:border-amber-800/50"
                              }`}
                            >
                              <Users className="w-3 h-3 shrink-0" />
                              <span>
                                {legPassengers.length}/{trip.participants.length}{" "}
                                {isSharedByAll ? "cả đoàn" : "nhóm riêng"}
                              </span>
                            </span>
                          </div>

                          {/* Lộ trình 3 cột chuẩn vé điện tử (E-Ticket) */}
                          <div className="px-4 sm:px-5 py-4 bg-white dark:bg-slate-900/80 grid grid-cols-1 md:grid-cols-[1fr_minmax(150px,auto)_1fr] items-start gap-4">
                            {/* Cột trái: Khởi hành */}
                            <div className="min-w-0">
                              {fromAirport.iata ? (
                                <div className="text-2xl sm:text-[26px] font-extrabold tracking-tight leading-none font-mono text-[#003366] dark:text-slate-100">
                                  {fromAirport.iata}
                                </div>
                              ) : (
                                <div className="text-base sm:text-lg font-extrabold tracking-tight leading-snug text-[#003366] dark:text-slate-100 break-words">
                                  {fromAirport.fullText || "—"}
                                </div>
                              )}
                              <div className="mt-1.5 flex items-baseline gap-1.5 flex-wrap">
                                <span className="text-sm sm:text-[15px] font-bold tabular-nums text-slate-800 dark:text-slate-200">
                                  {depParts ? depParts.time : formatDate(it.departureTime)}
                                </span>
                                {depParts && (
                                  <span className="text-xs font-medium tabular-nums text-slate-500 dark:text-slate-400">
                                    · {depParts.date}
                                  </span>
                                )}
                              </div>
                              {fromAirport.iata && (
                                <p
                                  title={fromAirport.fullText}
                                  className="mt-1 text-xs leading-snug text-slate-500 dark:text-slate-400 line-clamp-2 break-words"
                                >
                                  {fromAirport.subtitle || fromAirport.fullText}
                                </p>
                              )}
                            </div>

                            {/* Cột giữa: Đường bay có chấm tròn 2 đầu + Thời lượng + Mã chuyến bay / Dự kiến */}
                            <div className="flex flex-col items-center justify-center px-2 md:min-w-[156px] md:pt-0.5">
                              {scheduleEstimate && (
                                <span className="text-xs font-semibold text-teal-700 dark:text-teal-400 tabular-nums mb-1">
                                  ~{formatCompactFlightDuration(scheduleEstimate.durationMinutes)}
                                </span>
                              )}
                              <div className="flex items-center gap-1.5 w-full">
                                <span className="w-2 h-2 rounded-full border-2 border-teal-600 dark:border-teal-400 bg-white dark:bg-slate-900 shrink-0" />
                                <span className="h-px flex-1 border-t border-dashed border-slate-300 dark:border-slate-700" />
                                <Plane className="w-4 h-4 text-teal-600 dark:text-teal-300 shrink-0 rotate-45" />
                                <span className="h-px flex-1 border-t border-dashed border-slate-300 dark:border-slate-700" />
                                <span className="w-2 h-2 rounded-full bg-teal-600 dark:bg-teal-400 shrink-0" />
                              </div>
                              <span
                                className={`mt-1.5 ${
                                  displayFlightCode
                                    ? "text-xs font-mono font-semibold tracking-wider text-slate-600 dark:text-slate-300"
                                    : "text-[11px] font-medium text-slate-400 dark:text-slate-500"
                                }`}
                              >
                                {displayFlightCode || "Dự kiến"}
                              </span>
                            </div>

                            {/* Cột phải: Điểm đến (căn phải trên desktop, căn trái trên mobile) */}
                            <div className="min-w-0 text-left md:text-right">
                              {toAirport.iata ? (
                                <div className="text-2xl sm:text-[26px] font-extrabold tracking-tight leading-none font-mono text-[#003366] dark:text-slate-100">
                                  {toAirport.iata}
                                </div>
                              ) : (
                                <div className="text-base sm:text-lg font-extrabold tracking-tight leading-snug text-[#003366] dark:text-slate-100 break-words">
                                  {toAirport.fullText || "—"}
                                </div>
                              )}
                              {(arrParts || arrivalDayOffset > 0) && (
                                <div className="mt-1.5 flex items-baseline gap-1.5 flex-wrap md:justify-end">
                                  {arrParts && (
                                    <span className="text-sm sm:text-[15px] font-bold tabular-nums text-slate-800 dark:text-slate-200">
                                      ~{arrParts.time}
                                    </span>
                                  )}
                                  {arrParts && (
                                    <span className="text-xs font-medium tabular-nums text-slate-500 dark:text-slate-400">
                                      · {arrParts.date}
                                    </span>
                                  )}
                                  {arrivalDayOffset > 0 && (
                                    <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200/80 dark:bg-amber-500/[0.15] dark:text-amber-300 dark:border-amber-500/30 tabular-nums whitespace-nowrap">
                                      +{arrivalDayOffset} ngày
                                    </span>
                                  )}
                                </div>
                              )}
                              {toAirport.iata && (
                                <p
                                  title={toAirport.fullText}
                                  className="mt-1 text-xs leading-snug text-slate-500 dark:text-slate-400 line-clamp-2 break-words"
                                >
                                  {toAirport.subtitle || toAirport.fullText}
                                </p>
                              )}
                              {scheduleEstimate?.localArrivalTime && (
                                <p className="mt-1 inline-flex items-center text-[11px] font-medium tabular-nums text-teal-700 dark:text-teal-400">
                                  {formatLocalArrivalHint(
                                    scheduleEstimate.localArrivalTime,
                                    scheduleEstimate.estimatedArrivalTime
                                  )}
                                </p>
                              )}
                            </div>
                          </div>

                          {/* ── ĐƯỜNG XÉ VÉ (PERFORATED TEAR-LINE) VỚI 2 KHUYẾT BÁN NGUYỆT ── */}
                          <div
                            aria-hidden="true"
                            className="relative h-5 flex items-center bg-white dark:bg-slate-900/80"
                          >
                            <span className="absolute -left-[1px] top-1/2 -translate-y-1/2 w-2.5 h-5 rounded-r-full bg-surface border-y border-r border-slate-200/90 dark:border-slate-800" />
                            <div className="w-full border-t border-dashed border-slate-200 dark:border-slate-700/90 mx-4" />
                            <span className="absolute -right-[1px] top-1/2 -translate-y-1/2 w-2.5 h-5 rounded-l-full bg-surface border-y border-l border-slate-200/90 dark:border-slate-800" />
                          </div>

                          {/* ── PHẦN CUỐNG VÉ: PNR / MÃ CHUYẾN BAY COPY 1 CHẠM · HÀNH KHÁCH · GHI CHÚ ── */}
                          <div className="px-4 sm:px-5 pb-3.5 pt-1 bg-white dark:bg-slate-900/80 space-y-3">
                            {/* Ô mã đặt chỗ (PNR) & Mã chuyến bay nổi bật kèm nút Copy 1 chạm */}
                            {hasTicketMetadata && (
                              <div className="flex flex-wrap items-stretch gap-2">
                                {displayPnr && (
                                  <div className="inline-flex items-center gap-2.5 px-3 py-1.5 rounded-xl bg-teal-50/60 dark:bg-teal-950/30 border border-teal-200/80 dark:border-teal-800/60">
                                    <div className="leading-tight">
                                      <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                        Mã đặt chỗ (PNR)
                                      </div>
                                      <div className="font-mono text-sm font-bold tracking-wider text-teal-800 dark:text-teal-300 mt-0.5">
                                        {displayPnr}
                                      </div>
                                    </div>
                                    <button
                                      type="button"
                                      data-testid={`copy-pnr-btn-${idx}`}
                                      onClick={() => handleCopyTicketCode(pnrCopyKey, displayPnr)}
                                      className={`inline-flex items-center gap-1 h-7 px-2 rounded-lg text-[11px] font-semibold border transition-colors ${
                                        copiedCodeKey === pnrCopyKey
                                          ? "bg-teal-50 text-teal-800 border-teal-700/20 dark:bg-teal-500/[0.12] dark:text-teal-300 dark:border-teal-400/25"
                                          : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                                      }`}
                                      title="Sao chép mã đặt chỗ (PNR)"
                                    >
                                      {copiedCodeKey === pnrCopyKey ? (
                                        <>
                                          <Check className="w-3 h-3 text-teal-700 dark:text-teal-400" />
                                          <span>Đã chép</span>
                                        </>
                                      ) : (
                                        <>
                                          <Copy className="w-3 h-3" />
                                          <span>Chép</span>
                                        </>
                                      )}
                                    </button>
                                  </div>
                                )}

                                {displayFlightCode && (
                                  <div className="inline-flex items-center gap-2.5 px-3 py-1.5 rounded-xl bg-slate-50/90 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80">
                                    <div className="leading-tight">
                                      <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                        Mã chuyến bay
                                      </div>
                                      <div className="font-mono text-sm font-bold tracking-wider text-slate-900 dark:text-slate-100 mt-0.5">
                                        {displayFlightCode}
                                      </div>
                                    </div>
                                    <button
                                      type="button"
                                      data-testid={`copy-flight-code-btn-${idx}`}
                                      onClick={() =>
                                        handleCopyTicketCode(flightCopyKey, displayFlightCode)
                                      }
                                      className={`inline-flex items-center gap-1 h-7 px-2 rounded-lg text-[11px] font-semibold border transition-colors ${
                                        copiedCodeKey === flightCopyKey
                                          ? "bg-teal-50 text-teal-800 border-teal-700/20 dark:bg-teal-500/[0.12] dark:text-teal-300 dark:border-teal-400/25"
                                          : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                                      }`}
                                      title="Sao chép mã chuyến bay"
                                    >
                                      {copiedCodeKey === flightCopyKey ? (
                                        <>
                                          <Check className="w-3 h-3 text-teal-700 dark:text-teal-400" />
                                          <span>Đã chép</span>
                                        </>
                                      ) : (
                                        <>
                                          <Copy className="w-3 h-3" />
                                          <span>Chép</span>
                                        </>
                                      )}
                                    </button>
                                  </div>
                                )}

                                {displayEstimatedTime && (
                                  <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-slate-50/90 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80">
                                    <Clock className="w-3.5 h-3.5 text-teal-600 dark:text-teal-300 shrink-0" />
                                    <div className="leading-tight">
                                      <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                        Giờ bay dự kiến
                                      </div>
                                      <div className="text-xs font-semibold text-slate-800 dark:text-slate-200 tabular-nums mt-0.5">
                                        {estTimeParts
                                          ? estTimeParts.full
                                          : formatDate(displayEstimatedTime)}
                                      </div>
                                    </div>
                                  </div>
                                )}
                              </div>
                            )}

                            {/* Danh sách hành khách gọn gàng */}
                            <div className="space-y-1.5">
                              {legPassengers.map((p, pIdx) => (
                                <div
                                  key={p.id || `${p.businessEmail}-${pIdx}`}
                                  className="bg-slate-50/70 dark:bg-slate-800/40 rounded-lg px-3 py-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1"
                                >
                                  <div className="min-w-0 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                                    <span className="font-semibold text-slate-800 dark:text-slate-100 text-xs">
                                      {pIdx + 1}. {p.fullName}
                                    </span>
                                    <span className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                      {p.businessEmail}
                                    </span>
                                  </div>
                                  <div className="text-[11px] text-slate-500 dark:text-slate-400 text-right shrink-0 tabular-nums">
                                    {formatPassengerIdentity(p) || "—"}
                                  </div>
                                </div>
                              ))}
                            </div>

                            {/* Vé đính kèm cho chặng này (nếu có) */}
                            {legAttachments.length > 0 && (
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">
                                  Vé đính kèm:
                                </span>
                                {legAttachments.map((att) => (
                                  <span
                                    key={att.id}
                                    className="inline-flex items-center gap-1.5 pl-2.5 pr-1 py-1 rounded-lg bg-teal-50/70 dark:bg-teal-950/30 border border-teal-200/80 dark:border-teal-800/60 text-teal-800 dark:text-teal-300 text-[11px] font-medium max-w-full"
                                  >
                                    <Paperclip className="w-3 h-3 shrink-0" />
                                    <a
                                      href={toAuthorizedTripFileUrl(trip.id, att.fileUrl)}
                                      download={att.fileName}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="truncate hover:underline max-w-[180px]"
                                      title={att.fileName}
                                    >
                                      {att.fileName}
                                    </a>
                                    <a
                                      href={toAuthorizedTripFileUrl(trip.id, att.fileUrl, true)}
                                      download={att.fileName}
                                      target="_blank"
                                      rel="noreferrer"
                                      aria-label="Tải vé về"
                                      className="p-0.5 rounded hover:bg-teal-100 dark:hover:bg-teal-900/50 transition-colors"
                                    >
                                      <Download className="w-3 h-3" />
                                    </a>
                                    {canEditHcInputs &&
                                      !att.id.startsWith("it-att-") && (
                                        <button
                                          type="button"
                                          onClick={() =>
                                            handleDeleteAttachment(att.id)
                                          }
                                          className="p-0.5 rounded text-rose-500 dark:text-rose-400 hover:bg-rose-100 dark:hover:bg-rose-950/60 transition-colors"
                                          title="Xóa file đính kèm"
                                          aria-label="Xóa file đính kèm"
                                        >
                                          <Trash2 className="w-3 h-3" />
                                        </button>
                                      )}
                                  </span>
                                ))}
                              </div>
                            )}

                            {/* Khung Ghi chú vé của chặng */}
                            {(() => {
                              const savedNoteValue =
                                it.ticketNote || it.adminNotes || it.provisionalNote || "";

                              if (isNoteOpen && canSeeLegNote) {
                                return (
                                  <div
                                    className="flex flex-wrap sm:flex-nowrap items-center gap-2 rounded-lg border border-amber-200/90 dark:border-amber-800/60 bg-amber-50/60 dark:bg-amber-950/25 p-2"
                                    title={!canEditLegNote ? "🔒 Mở nhập khi tới bước Hành chính" : undefined}
                                  >
                                    <StickyNote className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 hidden sm:block" />
                                    <input
                                      type="text"
                                      autoFocus={canEditLegNote}
                                      disabled={!canEditLegNote || isSavingThisLeg}
                                      title={!canEditLegNote ? "🔒 Mở nhập khi tới bước Hành chính" : undefined}
                                      value={legNotes[key] ?? ""}
                                      onChange={(e) =>
                                        setLegNotes((prev) => ({
                                          ...prev,
                                          [key]: e.target.value,
                                        }))
                                      }
                                      onKeyDown={async (e) => {
                                        if (e.key === "Enter") {
                                          e.preventDefault();
                                          await handleSaveSingleLegCostAndNote(it, idx, false, false);
                                          setOpenNoteLegs((prev) => ({ ...prev, [key]: false }));
                                        } else if (e.key === "Escape") {
                                          e.preventDefault();
                                          setLegNotes((prev) => ({
                                            ...prev,
                                            [key]: savedNoteValue,
                                          }));
                                          setOpenNoteLegs((prev) => ({ ...prev, [key]: false }));
                                        }
                                      }}
                                      placeholder="Nhập ghi chú vé (VD: Kèm 23kg ký gửi, 10kg xách tay)..."
                                      className="flex-1 min-w-[200px] h-9 px-3 rounded-lg bg-white dark:bg-slate-950/70 border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-teal-500 dark:focus:border-teal-400"
                                    />
                                    <div className="flex items-center gap-1.5 shrink-0">
                                      <button
                                        type="button"
                                        disabled={!canEditLegNote || isSavingThisLeg}
                                        title={!canEditLegNote ? "🔒 Mở nhập khi tới bước Hành chính" : undefined}
                                        onClick={async () => {
                                          await handleSaveSingleLegCostAndNote(it, idx, false, false);
                                          setOpenNoteLegs((prev) => ({ ...prev, [key]: false }));
                                        }}
                                        className="inline-flex items-center gap-1 h-9 px-3 rounded-lg bg-teal-600 hover:bg-teal-700 text-slate-50 text-xs font-semibold transition-colors disabled:opacity-60 disabled:cursor-not-allowed disabled:hover:bg-teal-600"
                                      >
                                        {isSavingThisLeg ? (
                                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                        ) : (
                                          <Save className="w-3.5 h-3.5" />
                                        )}
                                        Lưu
                                      </button>
                                      <button
                                        type="button"
                                        disabled={!canEditLegNote || isSavingThisLeg}
                                        title={!canEditLegNote ? "🔒 Mở nhập khi tới bước Hành chính" : undefined}
                                        onClick={() => {
                                          setLegNotes((prev) => ({
                                            ...prev,
                                            [key]: savedNoteValue,
                                          }));
                                          setOpenNoteLegs((prev) => ({ ...prev, [key]: false }));
                                        }}
                                        className="inline-flex items-center gap-1 h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 text-xs font-medium transition-colors disabled:opacity-60 disabled:cursor-not-allowed disabled:hover:bg-white dark:disabled:hover:bg-slate-900"
                                      >
                                        <X className="w-3.5 h-3.5" />
                                        Hủy
                                      </button>
                                    </div>
                                  </div>
                                );
                              }

                              if (displayTicketNote) {
                                return (
                                  <div className="flex items-center justify-between gap-2 rounded-lg border border-amber-200/80 dark:border-amber-800/50 bg-amber-50/50 dark:bg-amber-950/20 px-3 py-2 text-xs text-amber-900 dark:text-amber-200">
                                    <div className="flex items-start gap-2 min-w-0">
                                      <StickyNote className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                                      <div className="min-w-0 break-words whitespace-pre-wrap leading-relaxed">
                                        <span className="font-semibold">Ghi chú vé:</span>{" "}
                                        {displayTicketNote}
                                      </div>
                                    </div>
                                    {canSeeLegNote && (
                                      <button
                                        type="button"
                                        disabled={!canEditLegNote}
                                        title={
                                          canEditLegNote
                                            ? "Sửa ghi chú vé"
                                            : "🔒 Mở nhập khi tới bước Hành chính"
                                        }
                                        onClick={() =>
                                          setOpenNoteLegs((prev) => ({ ...prev, [key]: true }))
                                        }
                                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-amber-300/80 dark:border-amber-700/70 bg-white/80 dark:bg-slate-900/60 hover:bg-amber-100/70 dark:hover:bg-amber-900/40 text-amber-800 dark:text-amber-200 text-[11px] font-semibold shrink-0 transition-colors disabled:opacity-60 disabled:cursor-not-allowed disabled:hover:bg-white/80 dark:disabled:hover:bg-slate-900/60"
                                      >
                                        {canEditLegNote ? (
                                          <Pencil className="w-3 h-3" />
                                        ) : (
                                          <Lock className="w-3 h-3" />
                                        )}
                                        Sửa
                                      </button>
                                    )}
                                  </div>
                                );
                              }

                              return null;
                            })()}
                          </div>

                          {/* Thanh thao tác HC dưới cùng (h-9 đồng nhất, bo tròn đáy cuống vé) */}
                          <div className="rounded-b-2xl border-t border-slate-100 dark:border-slate-800/80 px-4 py-2.5 bg-slate-50/50 dark:bg-slate-900/50 flex flex-wrap items-center justify-between gap-2">
                            {/* Cụm Trái: Ô Giá vé (khóa sau khi lưu + nút Sửa) & nút Thêm ghi chú */}
                            <div className="flex flex-wrap items-center gap-2">
                              {(() => {
                                const savedLegPrice =
                                  it.ticketPrice !== undefined && it.ticketPrice !== null
                                    ? Number(it.ticketPrice)
                                    : it.actualCost !== undefined && it.actualCost !== null
                                    ? Number(it.actualCost)
                                    : 0;
                                const hasSavedLegPrice = savedLegPrice > 0;
                                const isEditingLegCost =
                                  canEditHcInputs &&
                                  Boolean(it.id) &&
                                  (editingCostIds[key] !== undefined
                                    ? editingCostIds[key]
                                    : !hasSavedLegPrice);
                                const draftPriceNum = parsePriceInput(legPrices[key]);

                                if (isEditingLegCost) {
                                  return (
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <div className="inline-flex items-center gap-1.5 h-9 px-2.5 rounded-lg bg-teal-50/40 border border-teal-700/30 focus-within:border-teal-700 text-teal-900 dark:bg-teal-500/[0.08] dark:border-teal-400/30 dark:focus-within:border-teal-400 dark:text-teal-200 transition-colors">
                                        <Banknote className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
                                        <span className="text-xs font-medium text-teal-800/80 dark:text-teal-300/80 whitespace-nowrap">
                                          Giá vé
                                        </span>
                                        <input
                                          type="number"
                                          min={0}
                                          step={10000}
                                          disabled={isSavingThisLeg}
                                          aria-label={`Giá tiền chặng ${idx + 1}`}
                                          value={formatNumberInputDisplay(legPrices[key])}
                                          onChange={(e) => {
                                            const val = e.target.value;
                                            setLegPrices((prev) => ({
                                              ...prev,
                                              [key]: val,
                                            }));
                                          }}
                                          onKeyDown={(e) => {
                                            if (e.key === "Enter") {
                                              e.preventDefault();
                                              handleSaveSingleLegCostAndNote(it, idx, false, true);
                                            } else if (e.key === "Escape") {
                                              e.preventDefault();
                                              setLegPrices((prev) => ({
                                                ...prev,
                                                [key]: savedLegPrice > 0 ? String(savedLegPrice) : "",
                                              }));
                                              setEditingCostIds((prev) => ({ ...prev, [key]: false }));
                                            }
                                          }}
                                          placeholder="0"
                                          className="w-24 sm:w-28 bg-transparent text-sm font-bold text-teal-900 dark:text-teal-200 placeholder:text-teal-700/40 dark:placeholder:text-teal-400/40 focus:outline-none text-right tabular-nums disabled:opacity-60"
                                        />
                                        <span className="text-xs font-semibold text-teal-700/80 dark:text-teal-400/80">
                                          ₫
                                        </span>
                                      </div>

                                      {draftPriceNum > 0 && (
                                        <span className="hidden md:inline-flex items-center px-2 py-0.5 rounded-md bg-teal-50 text-teal-800 border border-teal-700/20 dark:bg-teal-500/[0.12] dark:text-teal-300 dark:border-teal-400/25 text-xs font-bold tabular-nums">
                                          {formatVND(draftPriceNum)}
                                        </span>
                                      )}

                                      <button
                                        type="button"
                                        disabled={isSavingThisLeg}
                                        onClick={() =>
                                          handleSaveSingleLegCostAndNote(it, idx, false, true)
                                        }
                                        className="inline-flex items-center gap-1 h-9 px-3 rounded-lg bg-teal-700 hover:bg-teal-800 active:bg-teal-900 text-white shadow-sm dark:bg-teal-600 dark:hover:bg-teal-500 dark:active:bg-teal-700 dark:text-white text-xs font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                                      >
                                        {isSavingThisLeg ? (
                                          <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                                        ) : (
                                          <Save className="w-3.5 h-3.5 shrink-0" />
                                        )}
                                        Lưu
                                      </button>
                                      <button
                                        type="button"
                                        disabled={isSavingThisLeg}
                                        onClick={() => {
                                          setLegPrices((prev) => ({
                                            ...prev,
                                            [key]: savedLegPrice > 0 ? String(savedLegPrice) : "",
                                          }));
                                          setEditingCostIds((prev) => ({ ...prev, [key]: false }));
                                        }}
                                        className="inline-flex items-center h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium transition-colors disabled:opacity-50"
                                      >
                                        Hủy
                                      </button>
                                    </div>
                                  );
                                }

                                return (
                                  <div className="inline-flex items-center gap-2">
                                    <div
                                      className={`inline-flex items-center gap-2 h-9 px-3 rounded-lg border ${
                                        hasSavedLegPrice
                                          ? "bg-teal-50 border-teal-700/20 dark:bg-teal-500/[0.12] dark:border-teal-400/25"
                                          : "bg-amber-50/60 border-amber-200/90 dark:bg-amber-500/10 dark:border-amber-500/25"
                                      }`}
                                      title={
                                        !canEditHcInputs
                                          ? "🔒 Mở nhập khi tới bước Hành chính"
                                          : !hasSavedLegPrice
                                          ? "Chưa nhập giá vé cho chặng này"
                                          : undefined
                                      }
                                    >
                                      <Banknote
                                        className={`w-4 h-4 shrink-0 ${
                                          hasSavedLegPrice
                                            ? "text-teal-700 dark:text-teal-400"
                                            : "text-amber-600 dark:text-amber-400"
                                        }`}
                                      />
                                      <span
                                        className={`text-xs font-medium whitespace-nowrap ${
                                          hasSavedLegPrice
                                            ? "text-teal-800/80 dark:text-teal-300/80"
                                            : "text-amber-800/80 dark:text-amber-300/80"
                                        }`}
                                      >
                                        Giá vé:
                                      </span>
                                      <span
                                        className={`text-sm font-bold tabular-nums whitespace-nowrap ${
                                          hasSavedLegPrice
                                            ? "text-teal-800 dark:text-teal-300"
                                            : "text-amber-700 dark:text-amber-300"
                                        }`}
                                      >
                                        {formatVND(savedLegPrice)}
                                      </span>
                                    </div>
                                    {canEditHcInputs && it.id && (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setLegPrices((prev) => ({
                                            ...prev,
                                            [key]: savedLegPrice > 0 ? String(savedLegPrice) : "",
                                          }));
                                          setEditingCostIds((prev) => ({ ...prev, [key]: true }));
                                        }}
                                        title={`Sửa giá vé chặng ${idx + 1}`}
                                        className={`inline-flex items-center gap-1 h-9 px-3 rounded-lg border text-xs font-medium transition-colors ${
                                          hasSavedLegPrice
                                            ? "bg-teal-50/80 hover:bg-teal-100/80 text-teal-800 border-teal-700/25 dark:bg-teal-500/[0.12] dark:hover:bg-teal-500/20 dark:text-teal-300 dark:border-teal-400/30"
                                            : "border-amber-300/90 bg-white text-amber-700 hover:bg-amber-50 dark:border-amber-500/30 dark:bg-slate-900/80 dark:text-amber-300 dark:hover:bg-amber-500/15"
                                        }`}
                                      >
                                        <Pencil className="w-3.5 h-3.5 shrink-0" />
                                        Sửa
                                      </button>
                                    )}
                                  </div>
                                );
                              })()}

                              {hcLockedHint && (
                                <span
                                  className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap"
                                  title="🔒 Mở nhập khi tới bước Hành chính"
                                >
                                  <Lock className="w-3 h-3" />
                                  Mở nhập khi tới bước Hành chính
                                </span>
                              )}

                              {/* Nút Thêm ghi chú: chỉ hiện khi chưa có ghi chú và chưa mở khung sửa */}
                              {!displayTicketNote &&
                                !isNoteOpen &&
                                canSeeHcInputs &&
                                it.id && (
                                  <button
                                    type="button"
                                    disabled={!canEditLegNote}
                                    onClick={() =>
                                      setOpenNoteLegs((prev) => ({
                                        ...prev,
                                        [key]: true,
                                      }))
                                    }
                                    className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium transition-colors whitespace-nowrap disabled:opacity-60 disabled:cursor-not-allowed disabled:hover:bg-white dark:disabled:hover:bg-slate-900"
                                    title={
                                      canEditLegNote
                                        ? "Thêm ghi chú vé cho chặng này"
                                        : "🔒 Mở nhập khi tới bước Hành chính"
                                    }
                                  >
                                    {canEditLegNote ? (
                                      <StickyNote className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                                    ) : (
                                      <Lock className="w-3.5 h-3.5 text-slate-400" />
                                    )}
                                    <span>Thêm ghi chú</span>
                                  </button>
                                )}
                            </div>

                            {/* Cụm Phải: Đổi thông tin vé (nút phụ) & Tải vé lên (nút chính) */}
                            <div className="flex items-center gap-2 shrink-0">
                              {canSeeHcInputs && (
                                <button
                                  type="button"
                                  disabled={!canEditHcInputs}
                                  onClick={() => {
                                    setFocusedItineraryId(it.id || null);
                                    setChangeTicketModalOpen(true);
                                  }}
                                  className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium transition-colors whitespace-nowrap disabled:opacity-60 disabled:cursor-not-allowed disabled:hover:bg-white dark:disabled:hover:bg-slate-900"
                                  title={
                                    canEditHcInputs
                                      ? "Cập nhật Mã máy bay, PNR, Giờ dự kiến"
                                      : "🔒 Mở nhập khi tới bước Hành chính"
                                  }
                                >
                                  {canEditHcInputs ? (
                                    <Ticket className="w-3.5 h-3.5 text-teal-600 dark:text-teal-300" />
                                  ) : (
                                    <Lock className="w-3.5 h-3.5 text-slate-400" />
                                  )}
                                  <span className="hidden sm:inline">Đổi thông tin vé</span>
                                  <span className="sm:hidden">Đổi vé</span>
                                </button>
                              )}
                              {canSeeHcInputs && (
                                <button
                                  type="button"
                                  disabled={isUploadingThis || !canEditHcInputs}
                                  onClick={() =>
                                    triggerFileSelect(legType, it.id)
                                  }
                                  className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-slate-100 dark:bg-teal-600/90 dark:hover:bg-teal-500 dark:text-slate-50 text-xs font-semibold transition-colors disabled:opacity-60 disabled:cursor-not-allowed disabled:hover:bg-slate-900 dark:disabled:hover:bg-teal-600/90 whitespace-nowrap"
                                  title={
                                    canEditHcInputs
                                      ? "Tải vé điện tử lên"
                                      : "🔒 Mở nhập khi tới bước Hành chính"
                                  }
                                >
                                  {isUploadingThis ? (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                  ) : !canEditHcInputs ? (
                                    <Lock className="w-3.5 h-3.5" />
                                  ) : (
                                    <Upload className="w-3.5 h-3.5" />
                                  )}
                                  <span className="hidden sm:inline">Tải vé lên</span>
                                  <span className="sm:hidden">Tải vé</span>
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* ── CARD: ATTACHMENTS & HOÀN TẤT XUẤT VÉ (HÀNH CHÍNH) ─────────────── */}
              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 border-t-[3px] border-t-[#003366] dark:border-t-sky-500/80 shadow-sm overflow-hidden">
                <div className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 border-b bg-gradient-to-r from-[#003366]/[0.06] via-slate-50/90 to-blue-50/40 border-slate-200/90 dark:from-sky-500/[0.12] dark:via-slate-900 dark:to-slate-900 dark:border-slate-800">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <span className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 bg-[#003366] text-white shadow-sm dark:bg-sky-500/[0.15] dark:text-sky-300 dark:border dark:border-sky-500/30">
                      <Paperclip className="w-4 h-4" />
                    </span>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-sm font-bold tracking-tight text-[#003366] dark:text-slate-100">
                          Tệp đính kèm vé máy bay &amp; Chứng từ (Hành chính)
                        </h3>
                        {attachments.length > 0 && (
                          <span className="text-[11px] font-semibold px-2.5 py-1 rounded-md shrink-0 whitespace-nowrap bg-white text-[#003366] border border-[#003366]/25 shadow-sm dark:bg-sky-500/[0.15] dark:text-sky-300 dark:border-sky-500/35">
                            {attachments.length} tệp
                          </span>
                        )}
                      </div>
                      <p className="text-xs font-normal text-slate-500 dark:text-slate-400 mt-0.5">
                        Hành chính tải vé lên cho từng chặng hoặc đính kèm file
                        chung và bấm Submit hoàn tất xuất vé.
                      </p>
                    </div>
                  </div>

                  {canEditHcInputs && (
                    <div className="flex flex-wrap items-center gap-2">
                      {trip.itineraries.map((it, idx) => {
                        const legType: BtFlightLeg =
                          it.isReturnTrip || idx > 0 ? "RETURN" : "DEPARTURE";
                        return (
                          <button
                            key={it.id || idx}
                            type="button"
                            disabled={uploadingLeg === (it.id || legType)}
                            onClick={() => triggerFileSelect(legType, it.id)}
                            className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800/80 text-slate-700 dark:text-slate-200 hover:bg-slate-100 hover:text-slate-900 dark:hover:bg-slate-800 dark:hover:text-slate-100 text-xs font-medium transition-colors disabled:opacity-50"
                          >
                            <Upload className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" />
                            Tải vé Chặng {idx + 1}
                          </button>
                        );
                      })}
                      <button
                        type="button"
                        disabled={uploadingLeg === "GENERAL"}
                        onClick={() => triggerFileSelect("GENERAL", null)}
                        className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-[#003366] hover:bg-[#002244] text-white dark:bg-sky-600/85 dark:hover:bg-sky-500 dark:text-white text-xs font-medium shadow-xs transition-colors disabled:opacity-50"
                      >
                        {uploadingLeg === "GENERAL" ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                        ) : (
                          <Upload className="w-3.5 h-3.5 shrink-0" />
                        )}
                        Tải vé / Chứng từ chung
                      </button>
                    </div>
                  )}
                </div>

                <div className="p-5 space-y-4">
                  {/* Danh sách các file đã đính kèm */}
                {attachments.length === 0 ? (
                  <div className="p-6 rounded-xl border border-dashed border-border bg-app/50 text-center text-xs text-muted">
                    Chưa có tệp vé máy bay / chứng từ nào được tải lên.
                  </div>
                ) : (
                  <div className="divide-y divide-border rounded-xl border border-border overflow-hidden bg-app/40 text-xs">
                    {attachments.map((att) => (
                      <div
                        key={att.id}
                        className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-app transition-colors"
                      >
                        <div className="flex items-start gap-3 min-w-0">
                          <div className="p-2 rounded-lg bg-turquoise/15 text-navy dark:text-turquoise shrink-0">
                            <FileText className="w-4 h-4" />
                          </div>
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-bold text-main truncate">
                                {att.fileName}
                              </span>
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-surface border border-border text-muted">
                                {att.flightLeg === "DEPARTURE"
                                  ? "🛫 Chặng đi"
                                  : att.flightLeg === "RETURN"
                                  ? "🛬 Chặng về"
                                  : "📎 Đính kèm chung"}
                              </span>
                            </div>
                            <div className="text-[11px] text-muted mt-0.5">
                              Tải lên bởi <strong>{att.uploadedBy}</strong> •{" "}
                              {formatDate(att.uploadedAt)}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                          <a
                            href={toAuthorizedTripFileUrl(trip.id, att.fileUrl)}
                            download={att.fileName}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg bg-teal-700 hover:bg-teal-800 active:bg-teal-900 text-white shadow-sm dark:bg-teal-600 dark:hover:bg-teal-500 dark:active:bg-teal-700 dark:text-white font-semibold text-xs transition-colors"
                          >
                            <Download className="w-3.5 h-3.5" />
                            Xem / Tải về
                          </a>
                          {canEditHcInputs && !att.id.startsWith("it-att-") && (
                            <button
                              type="button"
                              onClick={() => handleDeleteAttachment(att.id)}
                              className="p-1.5 rounded-lg border border-red-200 dark:border-red-900 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors"
                              title="Xóa file"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {/* Khung Submit Hoàn tất Xuất vé cho Hành Chính */}
                {canEditHcInputs && (
                    <div className="pt-3 border-t border-border space-y-2.5">
                      {missingForeignForm && (
                        <div className="p-2.5 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-300 font-semibold">
                          ⚠️ Chuyến đi Nước ngoài bắt buộc phải có <strong>Phiếu công tác đã duyệt</strong> trước khi Hành Chính hoàn tất.
                        </div>
                      )}
                      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                        <input
                          type="text"
                          value={adminComment}
                          onChange={(e) => setAdminComment(e.target.value)}
                          placeholder="Ghi chú của Hành Chính khi hoàn tất xuất vé (tùy chọn)..."
                          className="flex-1 h-10 px-3.5 rounded-lg bg-white dark:bg-slate-900/80 border border-slate-300 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-teal-700 dark:focus:border-teal-400 transition-colors"
                        />
                        <button
                          type="button"
                          disabled={submittingStep4 || missingForeignForm}
                          title={
                            missingForeignForm
                              ? "Vui lòng đính kèm Phiếu công tác đã duyệt trước khi hoàn tất chuyến đi Nước ngoài."
                              : undefined
                          }
                          onClick={handleSubmitAdministrativeUpload}
                          className="inline-flex items-center justify-center gap-2 h-10 px-4 rounded-lg bg-teal-700 hover:bg-teal-800 active:bg-teal-900 text-white shadow-sm dark:bg-teal-600 dark:hover:bg-teal-500 dark:active:bg-teal-700 dark:text-white text-sm font-semibold transition-colors shrink-0 disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                          {submittingStep4 ? (
                            <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                          ) : (
                            <CheckCircle2 className="w-4 h-4 shrink-0" />
                          )}
                          Hoàn tất xuất vé &amp; Gửi Email
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* ── DANH SÁCH HÀNH KHÁCH TỔNG HỢP (thu gọn) ───────────────────────── */}
              <details className="group bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 border-t-[3px] border-t-[#003366] dark:border-t-sky-500/80 shadow-sm overflow-hidden">
                <summary className="cursor-pointer list-none px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 border-b border-transparent group-open:border-slate-200/90 dark:group-open:border-slate-800 bg-gradient-to-r from-[#003366]/[0.06] via-slate-50/90 to-blue-50/40 dark:from-sky-500/[0.12] dark:via-slate-900 dark:to-slate-900">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 bg-[#003366] text-white shadow-sm dark:bg-sky-500/[0.15] dark:text-sky-300 dark:border dark:border-sky-500/30">
                      <Users className="w-4 h-4" />
                    </span>
                    <h3 className="text-sm font-bold tracking-tight text-[#003366] dark:text-slate-100">
                      Bảng hành khách tổng hợp
                    </h3>
                    <span className="text-[11px] font-semibold px-2.5 py-1 rounded-md shrink-0 whitespace-nowrap bg-white text-[#003366] border border-[#003366]/25 shadow-sm dark:bg-sky-500/[0.15] dark:text-sky-300 dark:border-sky-500/35">
                      {trip.participants.length} hành khách
                    </span>
                  </div>
                  <span className="inline-flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400 font-medium">
                    Bấm để xem / thu gọn
                    <ChevronDown className="w-4 h-4 transition-transform group-open:rotate-180" />
                  </span>
                </summary>
                <div className="px-4 sm:px-5 pt-4 pb-5">
                  <div className="w-full overflow-x-auto rounded-md border border-border">
                    <table className="w-full min-w-[640px] text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-slate-50 dark:bg-slate-800/60 border-b border-border text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                          <th className="py-3 px-4 whitespace-nowrap">Hành khách</th>
                          <th className="py-3 px-4 whitespace-nowrap">CCCD / Passport</th>
                          <th className="py-3 px-4 whitespace-nowrap min-w-[180px]">Chức danh / Phòng ban</th>
                          <th className="py-3 px-4 text-center whitespace-nowrap">Ngày sinh</th>
                          <th className="py-3 px-4 text-right whitespace-nowrap">Chặng bay</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100 dark:divide-slate-800">
                        {trip.participants.map((p, idx) => {
                          const pEmail = p.businessEmail?.toLowerCase().trim();
                          const assignedLegs = (trip.itineraries || [])
                            .map((it, legIdx) => {
                              const legEmails = (it.passengerEmails || []).map(
                                (e) => e.toLowerCase().trim()
                              );
                              const isMember =
                                legEmails.length === 0 ||
                                (pEmail && legEmails.includes(pEmail));
                              return isMember ? legIdx + 1 : null;
                            })
                            .filter(Boolean);

                          return (
                            <tr
                              key={p.id || `${p.fullName}-${idx}`}
                              className="hover:bg-app/50 transition-colors"
                            >
                              {/* Cột 1: Hành khách (Tên + Email) */}
                              <td className="py-3 px-4 align-top">
                                <div className="font-semibold text-main">
                                  {p.fullName}
                                </div>
                                <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                                  {p.businessEmail || "—"}
                                </div>
                              </td>

                              {/* Cột 2: CCCD / Passport + HSD */}
                              <td className="py-3 px-4 align-top whitespace-nowrap">
                                <div className="font-medium text-main tabular-nums">
                                  {formatPassengerIdentity(p) || "—"}
                                </div>
                              </td>

                              {/* Cột 3: Chức danh / Phòng ban */}
                              <td className="py-3 px-4 align-top min-w-[180px]">
                                <div className="font-medium text-main">
                                  {p.jobTitle || p.employeeRank || "—"}
                                </div>
                                {p.departmentName && (
                                  <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                                    {p.departmentName}
                                  </div>
                                )}
                              </td>

                              {/* Cột 4: Ngày sinh */}
                              <td className="py-3 px-4 align-top text-center whitespace-nowrap text-slate-600 dark:text-slate-300 tabular-nums">
                                {p.dateOfBirth
                                  ? formatDateOnly(p.dateOfBirth)
                                  : "—"}
                              </td>

                              {/* Cột 5: Chặng bay */}
                              <td className="py-3 px-4 align-top text-right whitespace-nowrap">
                                <div className="inline-flex flex-wrap justify-end gap-1.5">
                                  {assignedLegs.length > 0 ? (
                                    assignedLegs.map((legNum) => (
                                      <span
                                        key={legNum}
                                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium bg-sky-50 text-sky-700 border border-sky-200 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-800 whitespace-nowrap"
                                      >
                                        ✈ Chặng {legNum}
                                      </span>
                                    ))
                                  ) : (
                                    <span className="text-muted">—</span>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              </details>

              {/* ── CARD: STAY INFORMATION (LƯU TRÚ NHÀ CÔNG VỤ / KHÁCH SẠN) ───────── */}
              {(trip.stays?.length ?? 0) > 0 && (
                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 border-t-[3px] border-t-[#003366] dark:border-t-sky-500/80 shadow-sm overflow-hidden">
                  <div className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 border-b bg-gradient-to-r from-[#003366]/[0.06] via-slate-50/90 to-blue-50/40 border-slate-200/90 dark:from-sky-500/[0.12] dark:via-slate-900 dark:to-slate-900 dark:border-slate-800">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 bg-[#003366] text-white shadow-sm dark:bg-sky-500/[0.15] dark:text-sky-300 dark:border dark:border-sky-500/30">
                        <Building2 className="w-4 h-4" />
                      </span>
                      <h3 className="text-sm font-bold tracking-tight text-[#003366] dark:text-slate-100">
                        Nhu cầu lưu trú
                      </h3>
                    </div>
                    <span className="text-[11px] font-semibold px-2.5 py-1 rounded-md shrink-0 whitespace-nowrap bg-white text-[#003366] border border-[#003366]/25 shadow-sm dark:bg-sky-500/[0.15] dark:text-sky-300 dark:border-sky-500/35">
                      {trip.stays.length} điểm
                    </span>
                  </div>

                  <div className="p-4 sm:p-5 grid grid-cols-1 gap-4">
                    {trip.stays.map((st, idx) => (
                      <div
                        key={st.id || idx}
                        className="p-4 rounded-xl bg-app border border-border space-y-3 text-xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            {(() => {
                              const isHotel = st.stayType === "HOTEL";
                              const provLabel = st.province
                                ? STAY_PROVINCE_LABELS[String(st.province)] || st.province
                                : "";
                              const titlePlace = isHotel
                                ? st.location || provLabel
                                : provLabel || st.location;
                              const showSubLocation =
                                !isHotel &&
                                Boolean(provLabel) &&
                                Boolean(st.location) &&
                                st.province !== st.location &&
                                provLabel !== st.location;
                              return (
                                <>
                                  <span className="font-bold text-sm text-main break-words">
                                    {titlePlace}
                                  </span>
                                  {showSubLocation && (
                                    <div className="text-[11px] text-muted break-words">
                                      Địa điểm: {st.location}
                                    </div>
                                  )}
                                </>
                              );
                            })()}
                          </div>
                          <span className="px-2.5 py-1 rounded-lg bg-surface border border-border font-bold text-main shrink-0">
                            {st.stayType === "PUBLIC_HOUSE" ||
                            st.stayType === "OFFICIAL_HOUSE"
                              ? "🏢 Nhà công vụ"
                              : "🏨 Khách sạn"}
                          </span>
                        </div>

                        <div className="grid grid-cols-2 gap-2 text-muted">
                          <div>
                            <span>Check-in:</span>
                            <div className="font-semibold text-main">
                              {formatDateOnly(st.checkInDate)}
                            </div>
                          </div>
                          <div>
                            <span>Check-out:</span>
                            <div className="font-semibold text-main">
                              {formatDateOnly(st.checkOutDate)} ({st.totalNights}{" "}
                              đêm)
                            </div>
                          </div>
                        </div>

                        {/* Danh sách hành khách lưu trú tại địa điểm này (fallback toàn bộ đoàn cho đơn cũ) */}
                        {(() => {
                          const stayPax = getPassengersForItinerary(
                            { passengerEmails: st.passengerEmails } as BusinessTripItinerary,
                            trip.participants || []
                          );
                          return (
                            <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-border/60">
                              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-muted shrink-0">
                                <Users className="w-3.5 h-3.5 text-turquoise" />
                                Hành khách ({stayPax.length}):
                              </span>
                              {stayPax.map((p, pIdx) => (
                                <span
                                  key={p.id || p.businessEmail || pIdx}
                                  className="inline-flex items-center px-2 py-0.5 rounded-md bg-surface border border-border text-[11px] font-semibold text-main"
                                >
                                  {p.fullName}
                                </span>
                              ))}
                            </div>
                          );
                        })()}

                        {st.hotelPreferenceNote && (
                          <div className="p-2.5 bg-amber-50/70 dark:bg-amber-950/30 rounded-lg border border-amber-200 dark:border-amber-800 text-xs break-words">
                            <span className="font-bold text-amber-800 dark:text-amber-300">
                              Ghi chú:{" "}
                            </span>
                            <span className="text-main">
                              {st.hotelPreferenceNote}
                            </span>
                          </div>
                        )}

                        {/* Kết quả Hành chính đã xác nhận Lưu trú */}
                        {(st.confirmedHotelName ||
                          st.bookingCode ||
                          Number(st.actualCost ?? 0) > 0) && (
                          <div className="p-2.5 rounded-lg bg-teal-50 dark:bg-teal-500/[0.12] border border-teal-700/20 dark:border-teal-400/25 space-y-1">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="text-[10px] font-extrabold uppercase tracking-wider text-teal-800 dark:text-teal-300">
                                ✔ Hành chính đã chốt lưu trú
                              </span>
                              <span className="font-black text-teal-800 dark:text-teal-300 tabular-nums whitespace-nowrap shrink-0">
                                Chi phí phòng: {Number(st.actualCost ?? 0) > 0
                                  ? formatVND(st.actualCost)
                                  : "0 ₫ (Nhà công vụ)"}
                              </span>
                            </div>
                            {st.confirmedHotelName && (
                              <div className="font-bold text-main break-words">
                                {st.confirmedHotelName}
                              </div>
                            )}
                            {st.bookingCode && (
                              <div className="text-[11px] text-teal-700 dark:text-teal-300 font-semibold break-words">
                                Mã đặt phòng: {st.bookingCode}
                              </div>
                            )}
                            {st.adminNotes && (
                              <div className="text-[11px] text-muted break-words">
                                Ghi chú HC: {st.adminNotes}
                              </div>
                            )}
                          </div>
                        )}

                        {/* Form nhập kết quả Xác nhận Lưu trú (Hành Chính) — hiển thị nhưng khóa cho tới bước HC */}
                        {canSeeHcInputs &&
                          st.id && (() => {
                            const stayKey = st.id || String(idx);
                            const sf = stayForms[stayKey] || {
                              confirmedHotelName: st.confirmedHotelName || st.hotelName || "",
                              bookingCode: st.bookingCode || "",
                              actualCost: String(Number(st.actualCost ?? 0)),
                              adminNotes: st.adminNotes || "",
                            };
                            const isSavingStay = savingStayId === st.id;
                            const isStaySaved = Boolean(
                              (st.confirmedHotelName && st.confirmedHotelName.trim()) ||
                                (st.bookingCode && st.bookingCode.trim()) ||
                                Number(st.actualCost ?? 0) > 0
                            );
                            const isEditingStay =
                              editingStayIds[stayKey] !== undefined
                                ? editingStayIds[stayKey]
                                : !isStaySaved;
                            const inputDisabled =
                              !canEditHcInputs || !isEditingStay || isSavingStay;
                            return (
                              <div className="pt-3 border-t border-border/80 space-y-2.5">
                                <div className="flex items-center justify-between gap-2">
                                  <div className="text-[11px] font-extrabold uppercase tracking-wider text-teal-700 dark:text-teal-400">
                                    Xác nhận Lưu trú (Hành Chính)
                                  </div>
                                  {hcLockedHint && (
                                    <span
                                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold text-muted border border-border bg-surface"
                                      title="🔒 Mở nhập khi tới bước Hành chính"
                                    >
                                      <Lock className="w-3 h-3" />
                                      Mở nhập khi tới bước Hành chính
                                    </span>
                                  )}
                                  {isStaySaved && !isEditingStay && (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-teal-50 text-teal-800 border border-teal-700/20 dark:bg-teal-500/[0.12] dark:text-teal-300 dark:border-teal-400/25">
                                      <CheckCircle2 className="w-3 h-3" />
                                      Đã lưu
                                    </span>
                                  )}
                                </div>
                                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                                  <div>
                                    <label className="block text-[11px] font-medium text-muted mb-1">
                                      Tên Khách sạn / Nhà công vụ chốt
                                    </label>
                                    <input
                                      type="text"
                                      disabled={inputDisabled}
                                      title={
                                        inputDisabled
                                          ? "🔒 Mở nhập khi tới bước Hành chính"
                                          : undefined
                                      }
                                      value={sf.confirmedHotelName}
                                      onChange={(e) => {
                                        const val = e.target.value;
                                        setStayForms((prev) => ({
                                          ...prev,
                                          [stayKey]: { ...sf, confirmedHotelName: val },
                                        }));
                                      }}
                                      placeholder={
                                        st.stayType === "PUBLIC_HOUSE" ||
                                        st.stayType === "OFFICIAL_HOUSE"
                                          ? "VD: Nhà công vụ Hà Nội — Phòng 201"
                                          : "VD: Mường Thanh Grand Đà Nẵng"
                                      }
                                      className="w-full px-2.5 py-1.5 bg-surface border border-border rounded-lg text-xs text-main focus:outline-none focus:ring-1 focus:ring-turquoise disabled:opacity-75 disabled:bg-app/70 disabled:cursor-not-allowed"
                                    />
                                  </div>
                                  <div>
                                    <label className="block text-[11px] font-medium text-muted mb-1">
                                      Mã đặt phòng (nếu có)
                                    </label>
                                    <input
                                      type="text"
                                      disabled={inputDisabled}
                                      title={
                                        inputDisabled
                                          ? "🔒 Mở nhập khi tới bước Hành chính"
                                          : undefined
                                      }
                                      value={sf.bookingCode}
                                      onChange={(e) => {
                                        const val = e.target.value;
                                        setStayForms((prev) => ({
                                          ...prev,
                                          [stayKey]: { ...sf, bookingCode: val },
                                        }));
                                      }}
                                      placeholder="VD: BK-9021"
                                      className="w-full px-2.5 py-1.5 bg-surface border border-border rounded-lg text-xs text-main font-mono uppercase focus:outline-none focus:ring-1 focus:ring-turquoise disabled:opacity-75 disabled:bg-app/70 disabled:cursor-not-allowed"
                                    />
                                  </div>
                                  <div>
                                    <label className="block text-[11px] font-medium text-muted mb-1">
                                      Chi phí phòng (VNĐ)
                                    </label>
                                    <input
                                      type="number"
                                      min={0}
                                      step={10000}
                                      disabled={inputDisabled}
                                      title={
                                        inputDisabled
                                          ? "🔒 Mở nhập khi tới bước Hành chính"
                                          : undefined
                                      }
                                      value={sf.actualCost}
                                      onChange={(e) => {
                                        const val = e.target.value;
                                        setStayForms((prev) => ({
                                          ...prev,
                                          [stayKey]: { ...sf, actualCost: val },
                                        }));
                                      }}
                                      placeholder="0 (Nhà công vụ)"
                                      className="w-full px-2.5 py-1.5 rounded-lg bg-teal-50/40 border border-teal-700/30 focus:outline-none focus:border-teal-700 text-xs font-bold text-teal-900 dark:bg-teal-500/[0.08] dark:border-teal-400/30 dark:focus:border-teal-400 dark:text-teal-200 text-right tabular-nums disabled:opacity-75 disabled:bg-app/70 disabled:cursor-not-allowed transition-colors"
                                    />
                                  </div>
                                </div>
                                <div className="flex items-center justify-end gap-2">
                                  <button
                                    type="button"
                                    disabled={
                                      !canEditHcInputs || isEditingStay || isSavingStay
                                    }
                                    onClick={() =>
                                      setEditingStayIds((prev) => ({ ...prev, [stayKey]: true }))
                                    }
                                    title={
                                      canEditHcInputs
                                        ? "Sửa thông tin lưu trú"
                                        : "🔒 Mở nhập khi tới bước Hành chính"
                                    }
                                    className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg bg-teal-50/80 hover:bg-teal-100/80 text-teal-800 border border-teal-700/25 dark:bg-teal-500/[0.12] dark:hover:bg-teal-500/20 dark:text-teal-300 dark:border-teal-400/30 text-xs font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                                  >
                                    {canEditHcInputs ? (
                                      <Pencil className="w-3.5 h-3.5" />
                                    ) : (
                                      <Lock className="w-3.5 h-3.5" />
                                    )}
                                    Sửa
                                  </button>
                                  <button
                                    type="button"
                                    disabled={
                                      !canEditHcInputs || !isEditingStay || isSavingStay
                                    }
                                    onClick={() => handleSaveStayConfirmation(st, idx)}
                                    title={
                                      canEditHcInputs
                                        ? "Lưu xác nhận lưu trú"
                                        : "🔒 Mở nhập khi tới bước Hành chính"
                                    }
                                    className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg bg-teal-700 hover:bg-teal-800 active:bg-teal-900 text-white shadow-sm dark:bg-teal-600 dark:hover:bg-teal-500 dark:active:bg-teal-700 dark:text-white text-xs font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                                  >
                                    {isSavingStay ? (
                                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                    ) : (
                                      <Save className="w-3.5 h-3.5" />
                                    )}
                                    Lưu
                                  </button>
                                </div>
                              </div>
                            );
                          })()}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* ── CARD: ĐIỀU XE CÔNG TÁC (Nếu có dữ liệu lịch sử) ──────────────── */}
              {(trip.carRequests?.length ?? 0) > 0 && (
                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 border-t-[3px] border-t-[#003366] dark:border-t-sky-500/80 shadow-sm overflow-hidden">
                  <div className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 border-b bg-gradient-to-r from-[#003366]/[0.06] via-slate-50/90 to-blue-50/40 border-slate-200/90 dark:from-sky-500/[0.12] dark:via-slate-900 dark:to-slate-900 dark:border-slate-800">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 bg-[#003366] text-white shadow-sm dark:bg-sky-500/[0.15] dark:text-sky-300 dark:border dark:border-sky-500/30">
                        <Car className="w-4 h-4" />
                      </span>
                      <h3 className="text-sm font-bold tracking-tight text-[#003366] dark:text-slate-100">
                        Điều xe công tác (Lịch sử)
                      </h3>
                    </div>
                    <span className="text-[11px] font-semibold px-2.5 py-1 rounded-md shrink-0 whitespace-nowrap bg-white text-[#003366] border border-[#003366]/25 shadow-sm dark:bg-sky-500/[0.15] dark:text-sky-300 dark:border-sky-500/35">
                      {trip.carRequests.length} yêu cầu
                    </span>
                  </div>

                  <div className="p-5 space-y-3">
                    {trip.carRequests.map((c, idx) => (
                      <div
                        key={c.id || idx}
                        className="p-4 rounded-xl bg-app border border-border text-xs flex flex-col md:flex-row md:items-center md:justify-between gap-4"
                      >
                        <div>
                          <div className="font-bold text-sm text-main">
                            {c.pickupPoint} → {c.dropoffPoint}
                          </div>
                          <div className="text-muted mt-1">
                            Thời gian: {formatDate(c.startTime)}
                            {c.isRoundTrip && " (Khứ hồi)"}
                          </div>
                        </div>

                        <div className="flex items-center gap-3">
                          {c.assignedCarNumber && (
                            <div className="text-right">
                              <div className="font-bold text-main">
                                {c.assignedCarNumber}
                              </div>
                              <div className="text-[11px] text-muted">
                                Tài xế: {c.driverName || "Chưa có"} (
                                {c.driverPhone || "—"})
                              </div>
                            </div>
                          )}
                          <span className="px-2.5 py-1 rounded-full font-semibold text-[11px] bg-surface border border-border text-main">
                            {c.status}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

          {/* Lịch sử phê duyệt chi tiết (Audit Logs) */}
          {trip.approvalLogs && trip.approvalLogs.length > 0 && (
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 border-t-[3px] border-t-[#003366] dark:border-t-sky-500/80 shadow-sm overflow-hidden">
              <div className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 border-b bg-gradient-to-r from-[#003366]/[0.06] via-slate-50/90 to-blue-50/40 border-slate-200/90 dark:from-sky-500/[0.12] dark:via-slate-900 dark:to-slate-900 dark:border-slate-800">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 bg-[#003366] text-white shadow-sm dark:bg-sky-500/[0.15] dark:text-sky-300 dark:border dark:border-sky-500/30">
                    <Clock className="w-4 h-4" />
                  </span>
                  <h3 className="text-sm font-bold tracking-tight text-[#003366] dark:text-slate-100">
                    Nhật ký phê duyệt &amp; Xử lý đơn (Audit Trail)
                  </h3>
                </div>
                <span className="text-[11px] font-semibold px-2.5 py-1 rounded-md shrink-0 whitespace-nowrap bg-white text-[#003366] border border-[#003366]/25 shadow-sm dark:bg-sky-500/[0.15] dark:text-sky-300 dark:border-sky-500/35">
                  {trip.approvalLogs.length} bản ghi
                </span>
              </div>
              <div className="p-5 space-y-3">
                {trip.approvalLogs.map((log) => {
                  const isApprovedLog =
                    log.action === "APPROVED" ||
                    log.action === "CONFIRMED" ||
                    log.action === "RESCHEDULE_APPROVED" ||
                    log.action === "CANCEL_APPROVED";
                  const isRejectedLog =
                    log.action === "REJECTED" ||
                    log.action === "CANCEL_REJECTED" ||
                    log.action === "RESCHEDULE_REJECTED";

                  return (
                    <div
                      key={log.id}
                      className="flex items-start gap-3 p-3.5 rounded-xl bg-app/60 border border-border text-xs"
                    >
                      <div className="mt-0.5">
                        {isApprovedLog ? (
                          <CheckCircle2 className="w-4 h-4 text-teal-700 dark:text-teal-400" />
                        ) : isRejectedLog ? (
                          <XCircle className="w-4 h-4 text-red-500" />
                        ) : (
                          <Clock className="w-4 h-4 text-turquoise" />
                        )}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-bold text-main">
                            {log.actorName}{" "}
                            <span className="font-normal text-muted">
                              ({log.actorEmail})
                            </span>
                          </span>
                          <span className="text-[11px] text-muted">
                            {formatDate(log.recordTime)}
                          </span>
                        </div>
                        <div className="text-turquoise font-semibold mt-0.5">
                          {log.stepName}
                        </div>
                        {log.comment && (
                          <div className="mt-1.5 p-2 bg-surface rounded-lg border border-border text-main italic">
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

        {/* RIGHT SIDEBAR COLUMN: TIẾN TRÌNH PHÊ DUYỆT 3 CẤP & HÀNH CHÍNH */}
        <div className="lg:col-span-1 min-w-0 space-y-6 lg:sticky lg:top-20">
          {/* Phase 12: Hộp thoại Hành động (Action Box) khi có yêu cầu Hủy / Đổi vé */}
          {(isCancelRequested || isRescheduleRequested) && canReviewCancelOrReschedule && (
            <div
              data-testid="cancel-reschedule-action-box"
              className={`bg-white dark:bg-slate-900 rounded-2xl border shadow-xs overflow-hidden ${
                isCancelRequested
                  ? "border-rose-200/90 dark:border-rose-500/30"
                  : "border-amber-200/90 dark:border-amber-500/30"
              }`}
            >
              <div
                className={`px-4 py-3 border-b flex items-center justify-between gap-2 ${
                  isCancelRequested
                    ? "bg-rose-50/90 border-rose-200/80 dark:bg-rose-500/10 dark:border-rose-500/20"
                    : "bg-amber-50/90 border-amber-200/80 dark:bg-amber-500/10 dark:border-amber-500/20"
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className={`inline-flex items-center justify-center p-1.5 rounded-lg shrink-0 ${
                      isCancelRequested
                        ? "bg-rose-500/10 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300"
                        : "bg-amber-500/10 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300"
                    }`}
                  >
                    {isCancelRequested ? (
                      <Ban className="w-4 h-4" />
                    ) : (
                      <Clock className="w-4 h-4" />
                    )}
                  </span>
                  <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                    {isCancelRequested
                      ? "Phê duyệt yêu cầu hủy chuyến"
                      : "Phê duyệt yêu cầu đổi lịch"}
                  </h3>
                </div>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border whitespace-nowrap shrink-0 ${
                    isCancelRequested
                      ? "bg-rose-100/80 text-rose-700 border-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30"
                      : "bg-amber-100/80 text-amber-800 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30"
                  }`}
                >
                  Chờ xử lý
                </span>
              </div>

              <div className="p-4 space-y-3 text-xs">
                <div className="p-3 rounded-lg bg-slate-50/80 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-800 space-y-1">
                  <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    Lý do người dùng đề xuất
                  </div>
                  <div className="font-medium text-slate-900 dark:text-slate-100 leading-relaxed">
                    &ldquo;{activeRequestReason}&rdquo;
                  </div>
                </div>

                {isRescheduleRequested && (
                  <div className="space-y-1.5">
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                      Chi phí đổi vé phát sinh (VNĐ - Nếu có)
                    </label>
                    <input
                      type="number"
                      min={0}
                      step={50000}
                      value={actionAdditionalCost}
                      onChange={(e) => setActionAdditionalCost(e.target.value)}
                      placeholder="Nhập chi phí phát sinh (VD: 500000)"
                      className="w-full h-9 px-3 rounded-lg bg-white dark:bg-slate-950/70 border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-slate-100 tabular-nums placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-teal-700 dark:focus:border-teal-400 transition-colors"
                    />
                  </div>
                )}

                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                    Ghi chú phê duyệt / Lý do từ chối (Tùy chọn)
                  </label>
                  <input
                    type="text"
                    value={actionComment}
                    onChange={(e) => setActionComment(e.target.value)}
                    placeholder="Nhập ghi chú xử lý cho người yêu cầu..."
                    className="w-full h-9 px-3 rounded-lg bg-white dark:bg-slate-950/70 border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-slate-500 dark:focus:border-slate-400 transition-colors"
                  />
                </div>

                <div className="grid grid-cols-1 gap-2 pt-1">
                  {isCancelRequested ? (
                    <button
                      type="button"
                      disabled={Boolean(processingAction)}
                      onClick={() =>
                        handleProcessCancelOrReschedule("approve-cancel")
                      }
                      className="w-full h-9 px-3.5 rounded-lg bg-rose-600 hover:bg-rose-700 dark:bg-rose-600 dark:hover:bg-rose-500 text-white font-semibold text-xs flex items-center justify-center gap-1.5 shadow-xs transition-colors disabled:opacity-50"
                    >
                      {processingAction === "approve-cancel" ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                      ) : (
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      )}
                      Xác nhận hủy chuyến
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={Boolean(processingAction)}
                      onClick={() =>
                        handleProcessCancelOrReschedule("approve-reschedule")
                      }
                      className="w-full h-9 px-3.5 rounded-lg bg-teal-700 hover:bg-teal-800 active:bg-teal-900 text-white shadow-sm dark:bg-teal-600 dark:hover:bg-teal-500 dark:active:bg-teal-700 dark:text-white font-semibold text-xs flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      {processingAction === "approve-reschedule" ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                      ) : (
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      )}
                      Xác nhận đổi lịch
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={Boolean(processingAction)}
                    onClick={() =>
                      handleProcessCancelOrReschedule(
                        isCancelRequested
                          ? "reject-cancel"
                          : "reject-reschedule"
                      )
                    }
                    className="w-full h-9 px-3.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-medium text-xs flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50"
                  >
                    {processingAction === "reject-cancel" ||
                    processingAction === "reject-reschedule" ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                    ) : (
                      <XCircle className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" />
                    )}
                    Từ chối yêu cầu
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* CỘT PHẢI: TIẾN TRÌNH PHÊ DUYỆT 3 CẤP -> HÀNH CHÍNH */}
          <div
            data-testid="three-level-approval-banner"
            className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 border-t-[3px] border-t-[#003366] dark:border-t-sky-500/80 shadow-sm overflow-hidden"
          >
            <div className="px-4 py-3 bg-gradient-to-r from-[#003366]/[0.06] via-slate-50/90 to-blue-50/40 border-b border-slate-200/90 dark:from-sky-500/[0.12] dark:via-slate-900 dark:to-slate-900 dark:border-b-slate-800 flex items-start justify-between gap-2.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 bg-[#003366] text-white shadow-sm dark:bg-sky-500/15 dark:text-sky-300 dark:border dark:border-sky-500/30">
                  <ShieldCheck className="w-4 h-4" />
                </span>
                <h2 className="text-sm font-bold leading-snug tracking-tight text-[#003366] dark:text-slate-100">
                  Tiến trình duyệt 3 cấp &amp; Hành chính
                </h2>
              </div>
              <span className="font-mono text-[11px] font-bold tracking-tight px-2.5 py-1 rounded-md shrink-0 whitespace-nowrap bg-white text-[#003366] border border-[#003366]/25 shadow-sm dark:bg-sky-500/15 dark:text-sky-300 dark:border-sky-500/35">
                #{trip.code}
              </span>
            </div>

            {/* Callout quy tắc đi Nước ngoài bắt buộc qua Giám Đốc QTNNL */}
            <div className="px-4 pt-3.5">
              <div className="flex items-start gap-2 px-3 py-2 rounded-lg text-xs leading-relaxed bg-blue-50/60 border border-blue-200/70 text-blue-800 dark:bg-blue-500/10 dark:border-blue-500/20 dark:text-blue-300">
                <Globe className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                <span>
                  <strong className="font-semibold">Quy tắc phê duyệt Cấp 3:</strong> Chuyến công tác đi Nước ngoài bắt buộc phải qua bước phê duyệt của Giám Đốc QTNNL trước khi chuyển sang Hành Chính.
                </span>
              </div>
            </div>

            <div className="p-4 space-y-3">
              {threeLevelSteps.map((step, idx) => {
                const isLast = idx === threeLevelSteps.length - 1;
                const isCompletedStep = step.badgeTone === "green";
                const isRejectedStep = step.badgeTone === "red";
                const isCurrentAmber = step.badgeTone === "amber";
                const isCurrentAdminStep = step.badgeTone === "blue";
                const isForeignRuleStep = step.badgeTone === "purple";

                const nodeClass = isCompletedStep
                  ? "bg-teal-700 text-white dark:bg-teal-500"
                  : isRejectedStep
                  ? "bg-rose-600 text-white dark:bg-rose-500"
                  : isCurrentAmber
                  ? "bg-amber-500 text-white dark:bg-amber-500"
                  : isCurrentAdminStep
                  ? "bg-sky-600 text-white dark:bg-sky-500"
                  : isForeignRuleStep
                  ? "bg-blue-100 text-blue-700 border border-blue-200/80 dark:bg-blue-500/15 dark:text-blue-300 dark:border-blue-500/30"
                  : "bg-slate-100 text-slate-500 border border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700";

                const cardClass = isCompletedStep
                  ? "bg-white dark:bg-slate-900/70 border-slate-200/80 dark:border-slate-800"
                  : isRejectedStep
                  ? "border-rose-300/80 bg-rose-50/40 dark:border-rose-500/25 dark:bg-rose-500/10"
                  : isCurrentAmber
                  ? "border-amber-300/80 bg-amber-50/30 dark:border-amber-500/30 dark:bg-amber-500/5"
                  : isCurrentAdminStep
                  ? "border-sky-300/80 bg-sky-50/30 dark:border-sky-500/30 dark:bg-sky-500/5"
                  : isForeignRuleStep
                  ? step.isApplicable
                    ? "bg-slate-50/60 dark:bg-slate-900/40 border-slate-200/80 dark:border-slate-800"
                    : "opacity-70 bg-slate-50/60 dark:bg-slate-900/40 border-slate-200/80 dark:border-slate-800"
                  : "opacity-70 bg-slate-50/60 dark:bg-slate-900/40 border-slate-200/80 dark:border-slate-800";

                const badgeClass = isCompletedStep
                  ? "bg-teal-50 text-teal-800 border-teal-700/20 dark:bg-teal-500/[0.12] dark:text-teal-300 dark:border-teal-400/25"
                  : isRejectedStep
                  ? "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-500/10 dark:border-rose-500/25 dark:text-rose-300"
                  : isCurrentAmber
                  ? "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-500/10 dark:text-amber-300 dark:border-amber-500/25"
                  : isCurrentAdminStep
                  ? "bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-500/10 dark:text-sky-300 dark:border-sky-500/25"
                  : isForeignRuleStep
                  ? "bg-blue-50 text-blue-700 border-blue-200/80 dark:bg-blue-500/10 dark:text-blue-300 dark:border-blue-500/25"
                  : "bg-slate-100 text-slate-600 border-slate-200/80 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700";

                return (
                  <div key={step.key} className="relative pl-8">
                    {/* Vertical connector line */}
                    {!isLast && (
                      <div
                        className={`absolute left-[11px] top-7 bottom-[-14px] w-0.5 ${
                          isCompletedStep
                            ? "bg-teal-600/35 dark:bg-teal-500/30"
                            : "bg-slate-200 dark:bg-slate-700/80"
                        }`}
                      />
                    )}

                    {/* Step Circle */}
                    <div
                      className={`absolute left-0 top-1 w-6 h-6 rounded-full flex items-center justify-center text-[11px] font-semibold ${nodeClass}`}
                    >
                      {isCompletedStep ? (
                        <Check className="w-3.5 h-3.5" strokeWidth={2.5} />
                      ) : isRejectedStep ? (
                        <X className="w-3.5 h-3.5" strokeWidth={2.5} />
                      ) : (
                        idx + 1
                      )}
                    </div>

                    {/* Step Card */}
                    <div className={`p-3 rounded-xl border ${cardClass}`}>
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {step.title}
                        </span>
                        <span
                          className={`text-[11px] font-medium px-2 py-0.5 rounded-full border whitespace-nowrap ${badgeClass}`}
                        >
                          {step.badgeText}
                        </span>
                      </div>

                      {step.roleSubtitle && (
                        <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                          {step.roleSubtitle}
                        </div>
                      )}

                      {step.actorName && step.actorName !== "—" && (
                        <div className="text-xs font-medium text-slate-800 dark:text-slate-200 break-words mt-1.5">
                          {step.actorName}
                        </div>
                      )}
                      {step.actorEmail && step.actorEmail !== "—" && (
                        <div className="flex flex-col gap-0.5 text-xs text-slate-500 dark:text-slate-400 min-w-0 mt-0.5">
                          {step.actorEmail
                            .split(",")
                            .map((email) => email.trim())
                            .filter(Boolean)
                            .map((email) => (
                              <span
                                key={email}
                                className="break-words leading-snug"
                                title={email}
                              >
                                {email}
                              </span>
                            ))}
                        </div>
                      )}

                      {step.timestamp && (
                        <div className="mt-2 pt-2 border-t border-slate-100 dark:border-slate-800/80 flex items-center gap-1.5 tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
                          <Clock className="w-3 h-3 shrink-0" />
                          <span>{formatDate(step.timestamp)}</span>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}

              {/* Quick Submit button inside Approval Flow card for Hành Chính */}
              {canEditHcInputs && (
                <div className="pt-1 space-y-1.5">
                  <button
                    type="button"
                    disabled={submittingStep4 || missingForeignForm}
                    title={
                      missingForeignForm
                        ? "Vui lòng đính kèm Phiếu công tác đã duyệt trước khi hoàn tất chuyến đi Nước ngoài."
                        : undefined
                    }
                    onClick={handleSubmitAdministrativeUpload}
                    className="w-full h-9 px-3.5 rounded-lg text-xs font-semibold flex items-center justify-center gap-2 bg-teal-700 hover:bg-teal-800 active:bg-teal-900 text-white shadow-sm border border-transparent dark:bg-teal-600 dark:hover:bg-teal-500 dark:active:bg-teal-700 dark:text-white transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {submittingStep4 ? (
                      <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                    ) : (
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                    )}
                    Hoàn tất xuất vé (Hành chính)
                  </button>
                  {missingForeignForm && (
                    <p className="text-[11px] text-rose-600 dark:text-rose-400 font-medium text-center">
                      Thiếu Phiếu công tác đã duyệt (Nước ngoài)
                    </p>
                  )}
                </div>
              )}

              {/* Hiển thị người duyệt hành động Hủy/Đổi vé gần nhất */}
              {trip.actionApprovedBy && (
                <div className="p-3 rounded-xl bg-slate-50/80 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-800 space-y-1 text-xs">
                  <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    Xác nhận yêu cầu Đổi vé / Hủy chuyến
                  </div>
                  <div className="font-medium text-slate-800 dark:text-slate-200">
                    {trip.actionApprovedBy}
                  </div>
                  {trip.actionApprovedAt && (
                    <div className="flex items-center gap-1.5 tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
                      <Clock className="w-3 h-3 shrink-0" />
                      <span>{formatDate(trip.actionApprovedAt)}</span>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Thông tin đã chỉnh sửa (Changes Diff) - thu gọn trong sidebar */}
          {!isCompleted && trip.isResubmitted && trip.previousSnapshot && (
            <details
              open
              className="group bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 border-t-[3px] border-t-[#003366] dark:border-t-sky-500/80 shadow-sm overflow-hidden"
            >
              <summary className="cursor-pointer list-none px-4 py-3 flex items-center justify-between gap-2.5 border-b border-transparent group-open:border-slate-200/90 dark:group-open:border-slate-800 bg-gradient-to-r from-[#003366]/[0.06] via-slate-50/90 to-blue-50/40 dark:from-sky-500/[0.12] dark:via-slate-900 dark:to-slate-900">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 bg-[#003366] text-white shadow-sm dark:bg-sky-500/[0.15] dark:text-sky-300 dark:border dark:border-sky-500/30">
                    <RefreshCw className="w-4 h-4" />
                  </span>
                  <span className="text-sm font-bold tracking-tight text-[#003366] dark:text-slate-100">
                    Thông tin đã chỉnh sửa
                  </span>
                </div>
                <ChevronDown className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0 transition-transform group-open:rotate-180" />
              </summary>
              <div className="p-3">
                <BusinessTripChangesDiff trip={trip} />
              </div>
            </details>
          )}

          {/* QUICK TRACKING & PDF CARD */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 border-t-[3px] border-t-[#003366] dark:border-t-sky-500/80 shadow-sm overflow-hidden">
            <div className="px-4 py-3 flex items-center justify-between gap-2.5 border-b bg-gradient-to-r from-[#003366]/[0.06] via-slate-50/90 to-blue-50/40 border-slate-200/90 dark:from-sky-500/[0.12] dark:via-slate-900 dark:to-slate-900 dark:border-slate-800">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 bg-[#003366] text-white shadow-sm dark:bg-sky-500/[0.15] dark:text-sky-300 dark:border dark:border-sky-500/30">
                  <FileText className="w-4 h-4" />
                </span>
                <span className="text-sm font-bold tracking-tight text-[#003366] dark:text-slate-100">
                  Xuất phiếu công tác PDF
                </span>
              </div>
              <Link
                href={`/business-trip/track/${trip.id}`}
                className="text-xs font-medium text-[#003366] hover:underline dark:text-sky-400 inline-flex items-center gap-1 shrink-0"
              >
                Trang Track
                <ExternalLink className="w-3 h-3 shrink-0" />
              </Link>
            </div>

            <div className="p-4 sm:p-5 space-y-3">
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                Tải xuống Phiếu công tác A4 có đầy đủ chữ ký điện tử hoặc mở trang theo dõi hành trình.
              </p>

              <div className="pt-0.5">
                <button
                  type="button"
                  onClick={() => setPdfModalOpen(true)}
                  className="w-full h-9 px-3.5 rounded-lg bg-[#003366] hover:bg-[#002244] dark:bg-sky-600/85 dark:hover:bg-sky-500 text-white font-semibold text-xs shadow-sm flex items-center justify-center gap-1.5 transition-colors"
                >
                  <FileText className="w-3.5 h-3.5 shrink-0" />
                  Tải PDF A4
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* ── HẠNG MỤC 4: MODAL "ĐỔI THÔNG TIN VÉ" (Chuẩn UI EMS Light & Dark Mode) ── */}
      {changeTicketModalOpen && (
        <div
          data-testid="change-ticket-info-modal"
          className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/60 backdrop-blur-[2px] animate-fadeIn"
          onClick={() => {
            if (!savingTicketModal) {
              setChangeTicketModalOpen(false);
              setFocusedItineraryId(null);
            }
          }}
        >
          <div
            className="bg-white dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 w-full max-w-[95vw] sm:max-w-2xl max-h-[88vh] rounded-2xl shadow-2xl flex flex-col overflow-hidden animate-scaleUp"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="px-5 py-3.5 border-b bg-slate-50/95 border-slate-200/80 dark:bg-slate-900 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="inline-flex items-center justify-center bg-[#003366]/10 text-[#003366] dark:bg-sky-500/15 dark:text-sky-300 p-1.5 rounded-lg shrink-0">
                  <Ticket className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 min-w-0">
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                      Cập nhật thông tin vé máy bay
                    </h3>
                    <span className="font-mono text-xs font-semibold px-2 py-0.5 rounded-md bg-blue-50 text-blue-700 border border-blue-200/80 dark:bg-blue-500/10 dark:text-blue-300 dark:border-blue-500/25 shrink-0">
                      #{trip.code}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                    {trip.title}
                  </p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Đóng"
                onClick={() => {
                  setChangeTicketModalOpen(false);
                  setFocusedItineraryId(null);
                }}
                disabled={savingTicketModal}
                className="inline-flex items-center justify-center rounded-lg p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-200/70 dark:text-slate-400 dark:hover:text-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0 disabled:opacity-50"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Modal Form (Body + Footer) */}
            <form
              onSubmit={handleSaveChangeTicketModal}
              className="flex flex-col flex-1 min-h-0"
            >
              <div className="p-5 overflow-y-auto space-y-4 flex-1 bg-white dark:bg-slate-950 [scrollbar-width:thin]">
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  Cập nhật mã máy bay, mã đặt chỗ (PNR), giờ bay dự kiến, giá vé và ghi chú cho từng chặng.
                  {!focusedItineraryId && ticketFormItems.length > 1
                    ? " Các chặng chưa thay đổi sẽ được bỏ qua."
                    : ""}
                </p>

                <div className="space-y-4">
                  {ticketFormItems
                    .filter(
                      (item) =>
                        !focusedItineraryId ||
                        item.itineraryId === focusedItineraryId
                    )
                    .map((item, idx) => {
                      const realIndex = ticketFormItems.findIndex(
                        (x) => x.itineraryId === item.itineraryId
                      );
                      const targetIdx = realIndex >= 0 ? realIndex : idx;
                      const detectedAirline = resolveAirlineFromFlightCode(item.flightCode);
                      const fromParts = parseAirportDisplayParts(item.fromLocation);
                      const toParts = parseAirportDisplayParts(item.toLocation);
                      const routeShort =
                        fromParts.iata && toParts.iata
                          ? `${fromParts.iata} → ${toParts.iata}`
                          : `${formatAirportDisplay(item.fromLocation)} → ${formatAirportDisplay(item.toLocation)}`;
                      const routeFull = `${formatAirportDisplay(item.fromLocation)} → ${formatAirportDisplay(item.toLocation)}`;
                      const parsedItemPrice = parsePriceInput(item.ticketPrice);

                      return (
                        <div
                          key={item.itineraryId || idx}
                          className="rounded-xl border border-slate-200/90 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/50 overflow-hidden"
                        >
                          {/* Leg Header */}
                          <div className="bg-slate-100/70 dark:bg-slate-800/60 border-b border-slate-200/80 dark:border-slate-800 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2 min-w-0">
                              <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wide bg-slate-200/90 text-slate-800 dark:bg-slate-700 dark:text-slate-200 shrink-0">
                                CHẶNG {targetIdx + 1}
                              </span>
                              {fromParts.iata && toParts.iata ? (
                                <div className="flex items-center gap-1.5 shrink-0" title={routeFull}>
                                  <span className="inline-flex items-center px-1.5 py-0.5 rounded text-xs font-bold bg-teal-50 text-teal-800 border border-teal-200/80 dark:bg-teal-500/10 dark:text-teal-300 dark:border-teal-500/25">
                                    {fromParts.iata}
                                  </span>
                                  <ArrowRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                  <span className="inline-flex items-center px-1.5 py-0.5 rounded text-xs font-bold bg-teal-50 text-teal-800 border border-teal-200/80 dark:bg-teal-500/10 dark:text-teal-300 dark:border-teal-500/25">
                                    {toParts.iata}
                                  </span>
                                </div>
                              ) : (
                                <div className="flex items-center gap-1.5 min-w-0">
                                  <Plane className="w-3.5 h-3.5 text-[#003366] dark:text-teal-400 shrink-0" />
                                  <span
                                    className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate"
                                    title={routeFull}
                                  >
                                    {routeShort}
                                  </span>
                                </div>
                              )}
                              {fromParts.iata && toParts.iata && (
                                <span className="hidden sm:inline text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[240px]">
                                  {fromParts.airportName} → {toParts.airportName}
                                </span>
                              )}
                            </div>

                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-medium shrink-0 ${
                                item.ticketClass === "BUSINESS"
                                  ? "bg-amber-50 text-amber-800 border border-amber-200/90 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30"
                                  : "bg-white text-slate-700 border border-slate-200/90 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700"
                              }`}
                            >
                              {item.ticketClass === "BUSINESS"
                                ? "Thương gia"
                                : "Phổ thông"}
                            </span>
                          </div>

                          {/* Leg Fields */}
                          <div className="p-4 space-y-3.5">
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                              {/* 1. Mã máy bay */}
                              <div>
                                <label className="text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5 mb-1.5">
                                  <Plane className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 shrink-0" />
                                  <span>Mã máy bay (Flight Code)</span>
                                </label>
                                <input
                                  type="text"
                                  value={item.flightCode}
                                  onChange={(e) => {
                                    const val = e.target.value.toUpperCase();
                                    setTicketFormItems((prev) =>
                                      prev.map((f, i) =>
                                        i === targetIdx
                                          ? { ...f, flightCode: val }
                                          : f
                                      )
                                    );
                                  }}
                                  placeholder="VD: VN210 / VJ152 / QH102"
                                  className="w-full h-9 px-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs font-mono font-semibold uppercase text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-sky-600 dark:focus:border-sky-500 transition-colors"
                                />
                                {detectedAirline && (
                                  <div className="inline-flex items-center gap-1.5 mt-1.5 px-2 py-0.5 rounded-md bg-sky-50 text-sky-700 border border-sky-200/80 dark:bg-sky-500/10 dark:text-sky-300 dark:border-sky-500/25 text-[11px] font-medium">
                                    <Plane className="w-3 h-3 shrink-0" />
                                    <span>
                                      {detectedAirline.name} ({detectedAirline.code})
                                    </span>
                                  </div>
                                )}
                              </div>

                              {/* 2. Mã đặt chỗ (PNR) */}
                              <div>
                                <label className="text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5 mb-1.5">
                                  <Hash className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400 shrink-0" />
                                  <span>Mã đặt chỗ (PNR)</span>
                                </label>
                                <input
                                  type="text"
                                  value={item.pnr}
                                  onChange={(e) => {
                                    const val = e.target.value.toUpperCase();
                                    setTicketFormItems((prev) =>
                                      prev.map((f, i) =>
                                        i === targetIdx ? { ...f, pnr: val } : f
                                      )
                                    );
                                  }}
                                  placeholder="VD: ABC123 / M8X9KP"
                                  className="w-full h-9 px-3 rounded-lg font-mono font-bold tracking-wider uppercase text-xs text-teal-700 dark:text-teal-300 bg-teal-50/40 dark:bg-teal-500/5 border border-teal-300/80 dark:border-teal-500/30 placeholder:text-teal-700/40 dark:placeholder:text-teal-400/40 focus:outline-none focus:border-teal-600 dark:focus:border-teal-400 transition-colors"
                                />
                              </div>

                              {/* 3. Giờ bay dự kiến */}
                              <div>
                                <label className="text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5 mb-1.5">
                                  <Clock className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" />
                                  <span>Giờ bay dự kiến</span>
                                </label>
                                <input
                                  type="datetime-local"
                                  value={
                                    toDatetimeLocalValue(item.estimatedTime) ||
                                    item.estimatedTime
                                  }
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    setTicketFormItems((prev) =>
                                      prev.map((f, i) =>
                                        i === targetIdx
                                          ? { ...f, estimatedTime: val }
                                          : f
                                      )
                                    );
                                  }}
                                  className="w-full h-9 px-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs font-medium tabular-nums text-slate-900 dark:text-slate-100 focus:outline-none focus:border-teal-600 dark:focus:border-teal-500 transition-colors dark:[color-scheme:dark]"
                                />
                              </div>

                              {/* 4. Giá vé (VNĐ) */}
                              <div>
                                <div className="flex items-center justify-between gap-2 mb-1.5">
                                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                                    <Banknote className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400 shrink-0" />
                                    <span>Giá vé (VNĐ)</span>
                                  </label>
                                  {parsedItemPrice > 0 && (
                                    <span className="px-2 py-0.5 rounded-md bg-teal-50 text-teal-800 border border-teal-700/20 dark:bg-teal-500/[0.12] dark:text-teal-300 dark:border-teal-400/25 text-xs font-bold tabular-nums">
                                      {formatVND(parsedItemPrice)}
                                    </span>
                                  )}
                                </div>
                                <div className="relative">
                                  <input
                                    type="number"
                                    min={0}
                                    step={10000}
                                    value={formatNumberInputDisplay(item.ticketPrice)}
                                    onChange={(e) => {
                                      const val = e.target.value;
                                      setTicketFormItems((prev) =>
                                        prev.map((f, i) =>
                                          i === targetIdx
                                            ? { ...f, ticketPrice: val }
                                            : f
                                        )
                                      );
                                    }}
                                    placeholder="0"
                                    className="w-full h-9 pl-3 pr-8 rounded-lg bg-teal-50/40 border border-teal-700/30 focus:outline-none focus:border-teal-700 text-teal-900 dark:bg-teal-500/[0.08] dark:border-teal-400/30 dark:focus:border-teal-400 dark:text-teal-200 text-xs font-bold tabular-nums placeholder:text-teal-700/40 dark:placeholder:text-teal-400/40 transition-colors"
                                  />
                                  <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs font-semibold text-teal-700/80 dark:text-teal-400/80">
                                    ₫
                                  </span>
                                </div>
                              </div>
                            </div>

                            {/* Ghi chú vé */}
                            <div>
                              <label className="text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5 mb-1.5">
                                <FileText className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                                <span>Ghi chú vé</span>
                              </label>
                              <textarea
                                rows={2}
                                value={item.ticketNote}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setTicketFormItems((prev) =>
                                    prev.map((f, i) =>
                                      i === targetIdx
                                        ? { ...f, ticketNote: val }
                                        : f
                                    )
                                  );
                                }}
                                placeholder="VD: Kèm 23kg hành lý ký gửi, quầy làm thủ tục B..."
                                className="w-full min-h-[68px] resize-y px-3 py-2 rounded-lg bg-amber-50/35 dark:bg-amber-500/5 border border-amber-200/90 dark:border-amber-500/25 focus:outline-none focus:border-amber-500 dark:focus:border-amber-400 text-xs text-slate-800 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 leading-relaxed transition-colors"
                              />
                            </div>
                          </div>
                        </div>
                      );
                    })}
                </div>
              </div>

              {/* Modal Footer */}
              <div className="px-5 py-3 border-t border-slate-200/80 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/60 flex items-center justify-end gap-2.5 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setChangeTicketModalOpen(false);
                    setFocusedItineraryId(null);
                  }}
                  disabled={savingTicketModal}
                  className="h-9 px-4 rounded-lg text-xs font-medium border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors disabled:opacity-50"
                >
                  Đóng
                </button>
                <button
                  type="submit"
                  disabled={savingTicketModal}
                  className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg text-xs font-semibold bg-[#003366] hover:bg-[#002244] text-white dark:bg-teal-600 dark:hover:bg-teal-500 dark:text-white shadow-xs transition-colors disabled:opacity-50"
                >
                  {savingTicketModal ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                  ) : (
                    <Save className="w-3.5 h-3.5 shrink-0" />
                  )}
                  Lưu thông tin vé
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Existing Modals */}
      <BusinessTripApprovalModal
        tripId={trip.id}
        tripCode={trip.code}
        trip={trip}
        isOpen={approvalModalOpen}
        onClose={() => setApprovalModalOpen(false)}
        onSuccess={() => mutate()}
      />

      <BusinessTripFulfillModal
        trip={trip}
        isOpen={fulfillModalOpen}
        onClose={() => setFulfillModalOpen(false)}
        onSuccess={() => mutate()}
      />

      <BusinessTripChangeRequestModal
        tripId={trip.id}
        tripCode={trip.code}
        tripTitle={trip.title}
        itineraries={trip.itineraries}
        defaultClassify={defaultChangeClassify}
        isOpen={changeRequestModalOpen}
        onClose={() => setChangeRequestModalOpen(false)}
        onSuccess={() => mutate()}
      />

      {/* Modal Xem trước Phiếu công tác (PDF / Ảnh inline ngay trên trang) */}
      {foreignFormPreviewOpen && trip.foreignTripFormUrl && (() => {
        const normalizedPreviewUrl = normalizeFileUrlInput(trip.foreignTripFormUrl);
        const isImagePreview =
          previewMimeType.startsWith("image/") ||
          /\.(png|jpe?g|webp|gif)$/i.test(normalizedPreviewUrl);
        const isPdfPreview =
          previewMimeType.toLowerCase().includes("pdf") ||
          /\.pdf($|\?)/i.test(normalizedPreviewUrl);
        const iframeSrc =
          previewBlobUrl && isPdfPreview && !previewBlobUrl.includes("#")
            ? `${previewBlobUrl}#navpanes=0&view=FitH`
            : previewBlobUrl || "";

        return (
          <div
            data-testid="foreign-form-preview-modal"
            className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/60 backdrop-blur-[2px] animate-fadeIn"
            onClick={closeForeignFormPreview}
          >
            <div
              className="flex flex-col w-full max-w-5xl h-[88vh] rounded-2xl overflow-hidden shadow-2xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-950 animate-scaleUp"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-5 py-3 bg-slate-50/95 border-b border-slate-200/80 text-slate-900 dark:bg-slate-900 dark:border-slate-800 dark:text-slate-100 flex flex-wrap items-center justify-between gap-3 shrink-0">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="inline-flex items-center justify-center bg-slate-200/70 dark:bg-slate-800 text-slate-700 dark:text-slate-300 rounded-lg p-1.5 shrink-0">
                    <FileText className="w-4 h-4" />
                  </span>
                  <h3 className="text-sm font-semibold truncate">
                    Phiếu công tác đã duyệt
                  </h3>
                  <span className="font-mono text-xs px-2 py-0.5 rounded-md bg-slate-200/70 dark:bg-slate-800 text-slate-700 dark:text-slate-300 shrink-0">
                    #{trip.code}
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <a
                    href={toAuthorizedTripFileUrl(trip.id, trip.foreignTripFormUrl, true)}
                    download
                    className="inline-flex items-center gap-1.5 bg-slate-900 hover:bg-slate-800 text-white dark:bg-teal-600 dark:hover:bg-teal-500 dark:text-white rounded-lg text-xs font-medium px-3 h-8 transition-colors whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5 shrink-0" />
                    <span>Tải xuống</span>
                  </a>
                  <a
                    href={toAuthorizedTripFileUrl(trip.id, trip.foreignTripFormUrl)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800/80 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 rounded-lg text-xs font-medium px-3 h-8 transition-colors whitespace-nowrap"
                  >
                    <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                    <span>Mở tab mới</span>
                  </a>
                  <span
                    className="h-4 w-px bg-slate-200 dark:bg-slate-700"
                    aria-hidden="true"
                  />
                  <button
                    type="button"
                    onClick={closeForeignFormPreview}
                    className="inline-flex items-center justify-center rounded-lg p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-200/70 dark:text-slate-400 dark:hover:text-slate-100 dark:hover:bg-slate-800 transition-colors"
                    aria-label="Đóng xem trước"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="flex-1 min-h-0 w-full overflow-hidden bg-slate-100 dark:bg-slate-950 flex items-center justify-center">
                {loadingPreview ? (
                  <div className="flex flex-col items-center gap-2 text-slate-500 dark:text-slate-400 text-xs">
                    <Loader2 className="w-6 h-6 animate-spin text-teal-600 dark:text-teal-400" />
                    <span>Đang tải bản xem trước Phiếu công tác...</span>
                  </div>
                ) : previewBlobUrl ? (
                  isImagePreview ? (
                    <div className="w-full h-full overflow-auto p-4 flex items-center justify-center">
                      <img
                        src={previewBlobUrl}
                        alt="Phiếu công tác đã duyệt"
                        className="max-w-full max-h-full object-contain rounded-lg shadow-md bg-white dark:bg-slate-950"
                      />
                    </div>
                  ) : (
                    <iframe
                      src={iframeSrc}
                      title="Xem trước Phiếu công tác"
                      className="w-full h-full border-0 bg-white dark:bg-slate-950"
                    />
                  )
                ) : (
                  <div className="text-center space-y-3 p-6 text-xs text-slate-500 dark:text-slate-400">
                    <p>Không thể hiển thị xem trước trực tiếp định dạng tệp này.</p>
                    <a
                      href={toAuthorizedTripFileUrl(trip.id, trip.foreignTripFormUrl)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 bg-slate-900 hover:bg-slate-800 text-white dark:bg-teal-600 dark:hover:bg-teal-500 rounded-lg text-xs font-medium px-3.5 h-8 transition-colors"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>Mở Phiếu công tác ở tab mới</span>
                    </a>
                  </div>
                )}
              </div>
            </div>
          </div>
        );
      })()}

      <BusinessTripPdfModal
        trip={trip}
        isOpen={pdfModalOpen}
        onClose={() => setPdfModalOpen(false)}
      />
    </div>
  );
}
