import { prisma } from "../lib/prisma";
import { logger } from "../lib/logger";
import { emailLayout, sendGenericNotification } from "../lib/mailer";
import { formatTicketDataForDisplay } from "../lib/business-trip-ticket.helper";
import { parseEstimatedDateTimeParts } from "../lib/business-trip-flight";
import {
  getBtMailConfigIssues,
  hasBtMailConfigErrors,
  isBtEmailTestMode,
  resolveAdminOfficerEmail,
  resolveAdminRegionalEmail,
  resolveBtTestRecipient,
  resolveLevel3ApproverEmail,
  resolvePublicHousePicEmails,
} from "../lib/business-trip-mail-config";

export { isBtEmailTestMode };

const FRONTEND_URL = (
  process.env.FRONTEND_URL ||
  process.env.NEXT_PUBLIC_FRONTEND_URL ||
  process.env.NEXTAUTH_URL ||
  "http://localhost:3033"
).replace(/\/$/, "");

if (process.env.NODE_ENV === "production" && FRONTEND_URL.includes("localhost")) {
  logger.warn("[BT Email] CẢNH BÁO: Đang ở môi trường Production nhưng FRONTEND_URL chưa được cấu hình (đang trỏ về localhost)!");
}

function esc(str: unknown): string {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#x27;");
}

function formatVND(amount: unknown): string {
  const num = Number(amount);
  if (isNaN(num) || num === 0) return "0 VNĐ";
  return new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND" }).format(num);
}

const VN_TIME_ZONE = "Asia/Ho_Chi_Minh";

function formatDate(date: Date | string | null | undefined): string {
  if (!date) return "—";
  const d = new Date(date);
  if (isNaN(d.getTime())) return "—";
  return d.toLocaleString("vi-VN", {
    timeZone: VN_TIME_ZONE,
    hour: "2-digit",
    minute: "2-digit",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

function formatDateOnly(date: Date | string | null | undefined): string {
  if (!date) return "—";
  const d = new Date(date);
  if (isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("vi-VN", {
    timeZone: VN_TIME_ZONE,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

const STAY_PROVINCE_LABELS: Record<string, string> = {
  HN: "Tp.Hà Nội",
  HP: "Tp.Hải Phòng",
  ĐN: "Tp.Đà Nẵng",
  VT: "Tp.Vũng Tàu",
  HCM: "Tp.Hồ Chí Minh",
};

const COMMON_AIRPORT_MAP: Record<string, string> = {
  SGN: "Sân bay Quốc tế Tân Sơn Nhất (SGN) - TP. Hồ Chí Minh, Việt Nam",
  HAN: "Sân bay Quốc tế Nội Bài (HAN) - Hà Nội, Việt Nam",
  DAD: "Sân bay Quốc tế Đà Nẵng (DAD) - Đà Nẵng, Việt Nam",
  CXR: "Sân bay Quốc tế Cam Ranh (CXR) - Nha Trang, Việt Nam",
  PQC: "Sân bay Quốc tế Phú Quốc (PQC) - Kiên Giang, Việt Nam",
  HPH: "Sân bay Quốc tế Cát Bi (HPH) - Hải Phòng, Việt Nam",
  VCA: "Sân bay Quốc tế Cần Thơ (VCA) - Cần Thơ, Việt Nam",
  VCS: "Sân bay Côn Đảo (VCS) - Bà Rịa - Vũng Tàu, Việt Nam",
  VKG: "Sân bay Rạch Giá (VKG) - Kiên Giang, Việt Nam",
  CAH: "Sân bay Cà Mau (CAH) - Cà Mau, Việt Nam",
  VDO: "Sân bay Quốc tế Vân Đồn (VDO) - Quảng Ninh, Việt Nam",
  DIN: "Sân bay Điện Biên Phủ (DIN) - Điện Biên, Việt Nam",
  THD: "Sân bay Thọ Xuân (THD) - Thanh Hóa, Việt Nam",
  HUI: "Sân bay Quốc tế Phú Bài (HUI) - Thừa Thiên Huế, Việt Nam",
  UIH: "Sân bay Phù Cát (UIH) - Quy Nhơn, Bình Định, Việt Nam",
  VII: "Sân bay Quốc tế Vinh (VII) - Nghệ An, Việt Nam",
  VCL: "Sân bay Chu Lai (VCL) - Quảng Nam, Việt Nam",
  TBB: "Sân bay Tuy Hòa (TBB) - Phú Yên, Việt Nam",
  VDH: "Sân bay Đồng Hới (VDH) - Quảng Bình, Việt Nam",
  DLI: "Sân bay Liên Khương (DLI) - Đà Lạt, Lâm Đồng, Việt Nam",
  BMV: "Sân bay Buôn Ma Thuột (BMV) - Đắk Lắk, Việt Nam",
  PXU: "Sân bay Pleiku (PXU) - Gia Lai, Việt Nam",
  SIN: "Sân bay Quốc tế Changi (SIN) - Singapore, Singapore",
  BKK: "Sân bay Quốc tế Suvarnabhumi (BKK) - Bangkok, Thái Lan",
  DMK: "Sân bay Quốc tế Don Mueang (DMK) - Bangkok, Thái Lan",
  KUL: "Sân bay Quốc tế Kuala Lumpur (KUL) - Kuala Lumpur, Malaysia",
  ICN: "Sân bay Quốc tế Incheon (ICN) - Seoul, Hàn Quốc",
  NRT: "Sân bay Quốc tế Narita (NRT) - Tokyo, Nhật Bản",
  HND: "Sân bay Quốc tế Haneda (HND) - Tokyo, Nhật Bản",
  PVG: "Sân bay Quốc tế Pudong (PVG) - Thượng Hải, Trung Quốc",
  PEK: "Sân bay Quốc tế Thủ Đô (PEK) - Bắc Kinh, Trung Quốc",
  TPE: "Sân bay Quốc tế Đào Viên (TPE) - Đài Bắc, Đài Loan",
  HKG: "Sân bay Quốc tế Hồng Kông (HKG) - Hồng Kông",
  DXB: "Sân bay Quốc tế Dubai (DXB) - Dubai, UAE",
  SYD: "Sân bay Quốc tế Sydney (SYD) - Sydney, Úc",
  MEL: "Sân bay Quốc tế Melbourne (MEL) - Melbourne, Úc",
  CDG: "Sân bay Quốc tế Charles de Gaulle (CDG) - Paris, Pháp",
  FRA: "Sân bay Quốc tế Frankfurt (FRA) - Frankfurt, Đức",
  LHR: "Sân bay Quốc tế Heathrow (LHR) - London, Anh",
  LAX: "Sân bay Quốc tế Los Angeles (LAX) - Los Angeles, Mỹ",
  JFK: "Sân bay Quốc tế John F. Kennedy (JFK) - New York, Mỹ",
};

export function formatAirportName(input: unknown): string {
  if (!input) return "—";
  const str = String(input).trim();
  if (str.length > 25) return str;
  const m = str.match(/\b([A-Z]{3})\b/i);
  if (m && m[1]) {
    const code = m[1].toUpperCase();
    if (COMMON_AIRPORT_MAP[code]) return COMMON_AIRPORT_MAP[code];
  }
  return str;
}

/** Rút mã IATA 3 chữ cái (SGN/SIN/CXR...) từ chuỗi sân bay; không match thì trả chuỗi gốc đầy đủ. */
export function airportCode(input: unknown): string {
  if (!input) return "—";
  const str = String(input).trim();
  if (str.length <= 6) return str;
  const m = str.match(/\b([A-Za-z]{3})\b/);
  if (m && m[1]) {
    const code = m[1].toUpperCase();
    if (COMMON_AIRPORT_MAP[code]) return code;
  }
  return str;
}

/** Giờ khởi hành dạng "HH:mm · DD/MM/YYYY" cho khối chặng bay. */
function formatDepartureShort(date: Date | string | null | undefined): string {
  if (!date) return "—";
  const d = new Date(date);
  if (isNaN(d.getTime())) return "—";
  const time = d.toLocaleTimeString("vi-VN", {
    timeZone: VN_TIME_ZONE,
    hour: "2-digit",
    minute: "2-digit",
  });
  const day = d.toLocaleDateString("vi-VN", {
    timeZone: VN_TIME_ZONE,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
  return `${time} · ${day}`;
}

/**
 * Map email hành khách của một chặng -> tên hiển thị (ngăn phẩy 1 dòng).
 * Chặng không khai báo passengerEmails => mặc định cả đoàn.
 * Dùng chung cho khối "Lịch trình + Hành khách" và khối "Vé đã xuất".
 */
function passengersOfLegInline(it: any, participants: any[]): string {
  const emails = cleanEmailList(Array.isArray(it?.passengerEmails) ? it.passengerEmails : []);
  const list = emails.length
    ? emails.map((e) => {
      const p = participants.find((x) => String(x.businessEmail || "").toLowerCase() === e);
      return p?.fullName ? p.fullName : e;
    })
    : participants.map((p) => p.fullName || p.businessEmail).filter(Boolean);
  return list.length ? list.join(", ") : "—";
}

/**
 * CHẾ ĐỘ TEST AN TOÀN riêng cho Business Trip (logic gốc: lib/business-trip-mail-config.ts):
 * BT_EMAIL_TEST_MODE ≠ "false" ⇒ BẮT BUỘC ép To = BT_EMAIL_TEST_RECIPIENT
 * (mặc định thanhdnd@coteccons.vn) và CC = []. Người nhận gốc chỉ hiện ở footer để kiểm tra.
 * `isBtEmailTestMode` được re-export ở đầu file để không phá call-site cũ.
 */

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Lọc email rỗng/không hợp lệ + loại trùng (không phân biệt hoa thường). */
export function cleanEmailList(list: unknown[]): string[] {
  return Array.from(
    new Set(
      (list ?? [])
        .map((e) => String(e ?? "").trim().toLowerCase())
        .filter((e) => e && EMAIL_RE.test(e))
    )
  );
}

export interface ResolvedBtRecipients {
  to: string;
  cc: string[];
  testMode: boolean;
  originalTo: string;
  originalCc: string[];
}

/**
 * Gộp + lọc trùng người nhận của MỘT sự kiện thành đúng 1 email:
 * người chính (to) = phần tử đầu của toList (hoặc ccList nếu toList rỗng); phần còn lại vào cc.
 * Sau đó áp dụng override an toàn ở local/dev.
 */
export function resolveBtRecipients(toList: unknown[], ccList: unknown[] = []): ResolvedBtRecipients | null {
  const cleanTo = cleanEmailList(toList);
  const cleanCc = cleanEmailList(ccList);
  const primary = cleanTo[0] ?? cleanCc[0];
  if (!primary) return null;

  const originalCc = cleanEmailList([...cleanTo, ...cleanCc]).filter((e) => e !== primary);
  if (!isBtEmailTestMode()) {
    return { to: primary, cc: originalCc, testMode: false, originalTo: primary, originalCc };
  }
  return { to: resolveBtTestRecipient(), cc: [], testMode: true, originalTo: primary, originalCc };
}

/** Giữ lại API cũ: override đơn giản (to + cc) theo chế độ test. */
export function applyBtTestOverride<T extends string | string[]>(
  to: string,
  cc?: T
): { to: string; cc: string[] } {
  const rawCc = Array.isArray(cc) ? (cc as string[]) : cc ? [cc as string] : [];
  const r = resolveBtRecipients([to], rawCc);
  return r ? { to: r.to, cc: r.cc } : { to, cc: [] };
}

/** Email Hành chính theo vùng (dev: luôn về hộp test). */
export function getAdminRegionalEmail(region?: string | null): string {
  return resolveAdminRegionalEmail(region);
}

/**
 * Email Cấp 3 (Giám Đốc QTNNL - bắt buộc với đơn đi Nước ngoài / phê duyệt cấp 3).
 * Dev: hộp test. Live: chỉ lấy từ BT_LEVEL3_APPROVER_EMAIL — thiếu env trả "" (tuyệt đối
 * không fallback về email cá nhân); chốt gửi ở sendBtMail sẽ chặn mail.
 */
export function getLevel3ApproverEmail(): string {
  return resolveLevel3ApproverEmail();
}

/**
 * Email Hành Chính phụ trách.
 * Dev: hộp test. Live: BT_ADMIN_THY_EMAIL → hộp thư Hành chính theo vùng.
 */
export function getAdminThyEmail(region?: string | null): string {
  return resolveAdminOfficerEmail(region);
}

/**
 * Danh sách 2 người phụ trách Nhà công vụ (PUBLIC_HOUSE).
 * Dev: cả 2 về hộp test. Live: thiếu env ⇒ phần tử tương ứng là "" (không fallback cá nhân).
 */
export function getPublicHousePicEmails(): [string, string] {
  return resolvePublicHousePicEmails();
}

/**
 * Trích xuất toàn bộ email hành khách trong đơn (participants, itineraries, stays) và loại bỏ trùng lặp bằng Set.
 */
export function extractUniquePassengerEmails(trip: any): string[] {
  const rawEmails: unknown[] = [];
  for (const p of trip?.participants ?? []) {
    if (p?.businessEmail) rawEmails.push(p.businessEmail);
  }
  for (const it of trip?.itineraries ?? []) {
    if (Array.isArray(it?.passengerEmails)) {
      rawEmails.push(...it.passengerEmails);
    }
  }
  for (const st of trip?.stays ?? []) {
    if (Array.isArray(st?.passengerEmails)) {
      rawEmails.push(...st.passengerEmails);
    }
  }
  if (trip?.requester?.email) {
    rawEmails.push(trip.requester.email);
  }
  return cleanEmailList(rawEmails);
}

// ─────────────────────────────────────────────────────────────────────────────
// BADGE TRẠNG THÁI (inline CSS cho Outlook/Gmail)
// ─────────────────────────────────────────────────────────────────────────────
export type BtMailStatus =
  | "PENDING"
  | "PENDING_MANAGER"
  | "PENDING_BOD"
  | "PENDING_L3"
  | "PENDING_HC"
  | "WAITING_FOR_APPROVAL"
  | "WAITING_FOR_ADMINISTRATIVE"
  | "APPROVED"
  | "REJECTED"
  | "CANCELLED"
  | "CANCEL_REQUESTED"
  | "RESCHEDULE_REQUESTED"
  | "CANCEL_APPROVED"
  | "CANCEL_REJECTED"
  | "RESCHEDULE_APPROVED"
  | "RESCHEDULE_REJECTED"
  | "REQUEST_UPDATE"
  | "RESUBMITTED"
  | "CONFIRMED"
  | "PROVISIONAL_TICKET"
  | "EXPENSE_PENDING"
  | "EXPENSE_APPROVED"
  | "EXPENSE_PAID"
  | "EXPENSE_REJECTED";

/**
 * Helper chuẩn hóa tên trạng thái phê duyệt chuyến công tác (Duyệt 3 cấp: Manager -> BOD -> Giám Đốc QTNNL -> Hành Chính)
 * Đồng bộ 100% giữa Database Enum (`BtStatus` + `currentStep`), Email Notification và Web UI:
 * - Kịch bản 1 (Tạo đơn mới): "Chờ Cấp 1 Manager duyệt"
 * - Kịch bản 2 (Cấp 1 vừa duyệt): "Chờ Cấp 2 BOD duyệt"
 * - Kịch bản 3A (Cấp 2 vừa duyệt - Nước ngoài): "Chờ Cấp 3 Giám Đốc QTNNL duyệt"
 * - Kịch bản 3B & 4 (Chốt chặn cuối - Hành chính): "Chờ Hành chính xử lý / xuất vé"
 */
export function getBusinessTripStatusText(
  status: string | null | undefined,
  currentStep?: number | null
): string {
  const norm = String(status || "").trim().toUpperCase();
  const step = Number(currentStep) > 0 ? Number(currentStep) : 1;

  switch (norm) {
    case "WAITING_FOR_APPROVAL":
    case "PENDING":
      if (step === 1) return "Chờ Cấp 1 Manager duyệt";
      if (step === 2) return "Chờ Cấp 2 BOD duyệt";
      return "Chờ Cấp 3 Giám Đốc QTNNL duyệt";
    case "PENDING_MANAGER":
    case "PENDING_L1":
      return "Chờ Cấp 1 Manager duyệt";
    case "PENDING_BOD":
    case "PENDING_L2":
      return "Chờ Cấp 2 BOD duyệt";
    case "PENDING_L3":
    case "PENDING_HUONG":
      return "Chờ Cấp 3 Giám Đốc QTNNL duyệt";
    case "WAITING_FOR_ADMINISTRATIVE":
    case "PENDING_HC":
    case "APPROVED":
      return "Chờ Hành chính xử lý / xuất vé";
    case "CONFIRMED":
    case "COMPLETED":
      return "Đã hoàn tất vé & dịch vụ";
    case "REQUEST_UPDATE":
      return "Cần bổ sung thông tin";
    case "RESUBMITTED":
      return "Đã bổ sung & gửi lại";
    case "REJECTED":
      return "Bị từ chối";
    case "CANCEL_REQUESTED":
      return "Chờ duyệt hủy chuyến";
    case "RESCHEDULE_REQUESTED":
      return "Chờ duyệt đổi lịch";
    case "CANCELLED":
    case "CANCEL_APPROVED":
      return "Đã hủy chuyến";
    case "CANCEL_REJECTED":
      return "Từ chối hủy chuyến";
    case "RESCHEDULE_APPROVED":
      return "Đã duyệt đổi vé / lịch trình";
    case "RESCHEDULE_REJECTED":
      return "Từ chối đổi vé / lịch trình";
    case "PROVISIONAL_TICKET":
      return "Vé máy bay dự kiến";
    case "EXPENSE_PENDING":
    case "PENDING_APPROVAL":
      return "Chờ duyệt quyết toán";
    case "EXPENSE_APPROVED":
      return "Đã duyệt quyết toán";
    case "EXPENSE_PAID":
    case "PAID":
      return "Đã chi trả / hoàn ứng";
    case "EXPENSE_REJECTED":
      return "Từ chối quyết toán";
    case "DRAFT":
      return "Bản nháp";
    default:
      return norm || "Chờ phê duyệt";
  }
}

export interface BtStatusVisualStyle {
  text: string;
  badgeText: string;
  textColor: string;
  inlineStyle: string;
}

/**
 * Trả về text Tiếng Việt kèm mã màu CSS inline cho Email HTML (Cam/Vàng #f59e0b cho Chờ duyệt,
 * Xanh lá #10b981 cho Đã duyệt/Hoàn tất, Đỏ #ef4444 cho Từ chối).
 */
export function getBusinessTripStatusStyle(
  status: string | null | undefined,
  currentStep?: number | null,
  customStatusText?: string | null
): BtStatusVisualStyle {
  const norm = String(status || "").trim().toUpperCase();
  const baseText = (customStatusText && customStatusText.trim()) || getBusinessTripStatusText(norm, currentStep);
  const stripIcon = (s: string) => s.replace(/^[⏳✅❌🚫✏️🔄✈️💰🎉📝]+\s*/u, "").trim();
  const cleanText = stripIcon(baseText);

  // Nhóm 1: Chờ phê duyệt / Cần bổ sung (Cam/Vàng #f59e0b)
  if (
    [
      "WAITING_FOR_APPROVAL",
      "PENDING",
      "PENDING_MANAGER",
      "PENDING_L1",
      "PENDING_BOD",
      "PENDING_L2",
      "PENDING_L3",
      "PENDING_HUONG",
      "CANCEL_REQUESTED",
      "RESCHEDULE_REQUESTED",
      "EXPENSE_PENDING",
      "PENDING_APPROVAL",
    ].includes(norm)
  ) {
    const icon = norm === "EXPENSE_PENDING" || norm === "PENDING_APPROVAL" ? "💰" : "⏳";
    return {
      text: cleanText,
      badgeText: `${icon} ${cleanText}`,
      textColor: "#f59e0b",
      inlineStyle: "background-color:#FEF3C7;color:#D97706;border:1px solid #f59e0b;",
    };
  }

  if (norm === "REQUEST_UPDATE") {
    return {
      text: cleanText,
      badgeText: `✏️ ${cleanText}`,
      textColor: "#f59e0b",
      inlineStyle: "background-color:#FFEDD5;color:#C2410C;border:1px solid #f59e0b;",
    };
  }

  // Nhóm 2: Đã duyệt chuyển Hành chính / Hoàn tất vé & dịch vụ (Xanh lá #10b981)
  if (
    [
      "WAITING_FOR_ADMINISTRATIVE",
      "PENDING_HC",
      "APPROVED",
      "CONFIRMED",
      "COMPLETED",
      "RESCHEDULE_APPROVED",
      "EXPENSE_APPROVED",
    ].includes(norm)
  ) {
    return {
      text: cleanText,
      badgeText: `✅ ${cleanText}`,
      textColor: "#10b981",
      inlineStyle: "background-color:#D1FAE5;color:#059669;border:1px solid #10b981;",
    };
  }

  // Nhóm 3: Bị từ chối (Đỏ #ef4444)
  if (["REJECTED", "CANCEL_REJECTED", "RESCHEDULE_REJECTED", "EXPENSE_REJECTED"].includes(norm)) {
    return {
      text: cleanText,
      badgeText: `❌ ${cleanText}`,
      textColor: "#ef4444",
      inlineStyle: "background-color:#FEE2E2;color:#DC2626;border:1px solid #ef4444;",
    };
  }

  // Nhóm 4: Đã bổ sung & gửi lại / Vé dự kiến / Đã chi trả (Xanh dương)
  if (["RESUBMITTED", "PROVISIONAL_TICKET", "EXPENSE_PAID", "PAID"].includes(norm)) {
    const icon = norm === "PROVISIONAL_TICKET" ? "✈️" : norm === "RESUBMITTED" ? "🔄" : "🎉";
    return {
      text: cleanText,
      badgeText: `${icon} ${cleanText}`,
      textColor: "#0284c7",
      inlineStyle: "background-color:#E0F2FE;color:#0369A1;border:1px solid #38BDF8;",
    };
  }

  // Nhóm 5: Đã hủy / Bản nháp (Xám)
  return {
    text: cleanText,
    badgeText: norm === "DRAFT" ? `📝 ${cleanText}` : `🚫 ${cleanText}`,
    textColor: "#64748b",
    inlineStyle: "background-color:#F3F4F6;color:#4B5563;border:1px solid #9CA3AF;",
  };
}

const BT_BADGES: Record<string, { text: string; style: string }> = {
  PENDING: { text: "⏳ Chờ Cấp 1 Manager duyệt", style: "background-color:#FEF3C7;color:#D97706;border:1px solid #f59e0b;" },
  PENDING_MANAGER: { text: "⏳ Chờ Cấp 1 Manager duyệt", style: "background-color:#FEF3C7;color:#D97706;border:1px solid #f59e0b;" },
  PENDING_BOD: { text: "⏳ Chờ Cấp 2 BOD duyệt", style: "background-color:#FEF3C7;color:#D97706;border:1px solid #f59e0b;" },
  PENDING_L3: { text: "⏳ Chờ Cấp 3 Giám Đốc QTNNL duyệt", style: "background-color:#FEF3C7;color:#D97706;border:1px solid #f59e0b;" },
  WAITING_FOR_APPROVAL: { text: "⏳ Chờ Cấp 1 Manager duyệt", style: "background-color:#FEF3C7;color:#D97706;border:1px solid #f59e0b;" },
  WAITING_FOR_ADMINISTRATIVE: { text: "✅ Chờ Hành chính xử lý / xuất vé", style: "background-color:#D1FAE5;color:#059669;border:1px solid #10b981;" },
  PENDING_HC: { text: "✅ Chờ Hành chính xử lý / xuất vé", style: "background-color:#D1FAE5;color:#059669;border:1px solid #10b981;" },
  APPROVED: { text: "✅ Chờ Hành chính xử lý / xuất vé", style: "background-color:#D1FAE5;color:#059669;border:1px solid #10b981;" },
  REJECTED: { text: "❌ Bị từ chối", style: "background-color:#FEE2E2;color:#DC2626;border:1px solid #ef4444;" },
  CANCELLED: { text: "🚫 Đã hủy chuyến", style: "background-color:#F3F4F6;color:#4B5563;border:1px solid #9CA3AF;" },
  CANCEL_REQUESTED: { text: "⏳ Chờ duyệt hủy chuyến", style: "background-color:#FEF3C7;color:#D97706;border:1px solid #f59e0b;" },
  RESCHEDULE_REQUESTED: { text: "⏳ Chờ duyệt đổi lịch", style: "background-color:#FEF3C7;color:#D97706;border:1px solid #f59e0b;" },
  CANCEL_APPROVED: { text: "🚫 Đã hủy chuyến", style: "background-color:#F3F4F6;color:#4B5563;border:1px solid #9CA3AF;" },
  CANCEL_REJECTED: { text: "❌ Từ chối hủy chuyến", style: "background-color:#FEE2E2;color:#DC2626;border:1px solid #ef4444;" },
  RESCHEDULE_APPROVED: { text: "✅ Đã duyệt đổi vé / lịch trình", style: "background-color:#D1FAE5;color:#059669;border:1px solid #10b981;" },
  RESCHEDULE_REJECTED: { text: "❌ Từ chối đổi vé / lịch trình", style: "background-color:#FEE2E2;color:#DC2626;border:1px solid #ef4444;" },
  REQUEST_UPDATE: { text: "✏️ Cần bổ sung thông tin", style: "background-color:#FFEDD5;color:#C2410C;border:1px solid #f59e0b;" },
  RESUBMITTED: { text: "🔄 Đã bổ sung & gửi lại", style: "background-color:#E0F2FE;color:#0369A1;border:1px solid #38BDF8;" },
  CONFIRMED: { text: "✅ Đã hoàn tất vé & dịch vụ", style: "background-color:#D1FAE5;color:#059669;border:1px solid #10b981;" },
  PROVISIONAL_TICKET: {
    text: "✈️ Vé máy bay dự kiến",
    style: "background-color:#E0F2FE;color:#0369A1;border:1px solid #38BDF8;",
  },
  EXPENSE_PENDING: {
    text: "💰 Chờ duyệt quyết toán",
    style: "background-color:#FEF3C7;color:#D97706;border:1px solid #f59e0b;",
  },
  EXPENSE_APPROVED: {
    text: "✅ Đã duyệt quyết toán",
    style: "background-color:#D1FAE5;color:#065F46;border:1px solid #10b981;",
  },
  EXPENSE_PAID: {
    text: "🎉 Đã chi trả / hoàn ứng",
    style: "background-color:#E0F2FE;color:#0369A1;border:1px solid #38BDF8;",
  },
  EXPENSE_REJECTED: {
    text: "❌ Từ chối quyết toán",
    style: "background-color:#FEE2E2;color:#DC2626;border:1px solid #ef4444;",
  },
};

const TICKET_CLASS_LABEL: Record<string, string> = {
  ECONOMY: "Phổ thông (Economy)",
  BUSINESS: "Thương gia (Business)",
};

function tripLabel(trip: any, max = 90): string {
  const text = String(trip.purpose || trip.title || trip.code || "").replace(/\s+/g, " ").trim();
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

function getTripDates(trip: any): { from: string; to: string } {
  const toTime = (v: any) => (v ? new Date(v).getTime() : NaN);
  const starts = [
    ...(trip.itineraries ?? []).map((i: any) => toTime(i.departureTime)),
    ...(trip.stays ?? []).map((s: any) => toTime(s.checkInDate)),
  ].filter((n) => !isNaN(n));
  const ends = [
    ...(trip.stays ?? []).map((s: any) => toTime(s.checkOutDate)),
    ...(trip.itineraries ?? []).map((i: any) => toTime(i.departureTime)),
  ].filter((n) => !isNaN(n));
  return {
    from: starts.length ? formatDateOnly(new Date(Math.min(...starts))) : "—",
    to: ends.length ? formatDateOnly(new Date(Math.max(...ends))) : "—",
  };
}

function latestLog(trip: any, action: string): any | undefined {
  return [...(trip.approvalLogs ?? [])].reverse().find((l: any) => l.action === action);
}

export async function resolveApprovers(
  trip: any,
  step: number
): Promise<{ emails: string[]; label: string; approverName: string; approverEmail: string }> {
  const ps: any[] = trip?.participants ?? [];
  const testRecipient = resolveBtTestRecipient().toLowerCase();

  if (step <= 1) {
    // Cấp 1: Manager (Quản lý trực tiếp)
    const displayEmails = cleanEmailList(ps.map((p) => p.lineManagerEmail));
    const effectiveDisplayEmails = displayEmails.length ? displayEmails : ["manager@coteccons.vn"];
    const recipientEmails = displayEmails.length
      ? displayEmails
      : isBtEmailTestMode()
        ? cleanEmailList([trip?.requester?.email, testRecipient])
        : cleanEmailList([trip?.requester?.email]);

    let names = new Map<string, string>();
    try {
      const users = await prisma.user.findMany({
        where: { email: { in: effectiveDisplayEmails } },
        select: { email: true, name: true },
      });
      names = new Map(users.map((u) => [String(u.email).toLowerCase(), u.name || u.email]));
    } catch {
      /* fallback email */
    }

    const primaryEmail = effectiveDisplayEmails[0] || "manager@coteccons.vn";
    const primaryName =
      (primaryEmail !== testRecipient ? names.get(primaryEmail) : undefined) ||
      "Quản lý trực tiếp (Manager)";
    const labelText = effectiveDisplayEmails
      .map((e) => {
        const uName = e !== testRecipient ? names.get(e) : undefined;
        return uName ? `${uName} (${e})` : `Quản lý trực tiếp (${e})`;
      })
      .join(", ");

    return {
      emails: recipientEmails,
      label: `Cấp 1 (Manager): ${labelText}`,
      approverName: primaryName,
      approverEmail: primaryEmail,
    };
  }

  if (step === 2) {
    // Cấp 2: BOD (Trưởng bộ phận / Ban Giám đốc)
    const displayEmails = cleanEmailList(ps.map((p) => p.deptHeadEmail));
    const effectiveDisplayEmails = displayEmails.length ? displayEmails : ["bod@coteccons.vn"];
    const recipientEmails = displayEmails.length
      ? displayEmails
      : cleanEmailList([getAdminRegionalEmail(trip?.administrativeRegion)]);

    let names = new Map<string, string>();
    try {
      const users = await prisma.user.findMany({
        where: { email: { in: effectiveDisplayEmails } },
        select: { email: true, name: true },
      });
      names = new Map(users.map((u) => [String(u.email).toLowerCase(), u.name || u.email]));
    } catch {
      /* fallback email */
    }

    const primaryEmail = effectiveDisplayEmails[0] || "bod@coteccons.vn";
    const primaryName =
      (primaryEmail !== testRecipient ? names.get(primaryEmail) : undefined) ||
      "Trưởng bộ phận / BOD";
    const labelText = effectiveDisplayEmails
      .map((e) => {
        const uName = e !== testRecipient ? names.get(e) : undefined;
        return uName ? `${uName} (${e})` : `Trưởng bộ phận / BOD (${e})`;
      })
      .join(", ");

    return {
      emails: recipientEmails,
      label: `Cấp 2 (BOD): ${labelText}`,
      approverName: primaryName,
      approverEmail: primaryEmail,
    };
  }

  // Cấp 3: Giám Đốc QTNNL (Phê duyệt cấp 3 / đơn đi Nước ngoài)
  // Dev: định tuyến về hộp test. Live: đúng email Cấp 3 từ env; thiếu env ⇒ "" và
  // sendBtMail sẽ chặn gửi (không còn fallback về email cá nhân).
  const configuredL3Email = process.env.BT_LEVEL3_APPROVER_EMAIL?.trim().toLowerCase() || "";
  const displayL3Email = configuredL3Email || getLevel3ApproverEmail();
  const recipientEmails = cleanEmailList([getLevel3ApproverEmail()]);

  return {
    emails: recipientEmails,
    label: configuredL3Email
      ? `Cấp 3 (Giám Đốc QTNNL): ${configuredL3Email}`
      : "Cấp 3 (Giám Đốc QTNNL)",
    approverName: "Giám Đốc QTNNL",
    approverEmail: displayL3Email,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// CÁC KHỐI HTML (inline CSS, bám khung Room Booking: Navy #16315E / Turquoise #10CFC9)
// ─────────────────────────────────────────────────────────────────────────────
const TH = `style="padding:8px 12px;font-size:12px;color:#475569;text-transform:uppercase;"`;
const SECTION_TITLE = `margin:22px 0 8px;font-weight:700;color:#16315E;font-size:14px;`;
const TABLE_BOX = `border:1px solid #E2E8F0;border-radius:8px;overflow:hidden;border-collapse:collapse;margin-bottom:8px;`;

function infoRow(label: string, value: string, i: number, valueStyle = "color:#1E293B;font-size:14px;"): string {
  return `<tr style="background:${i % 2 === 0 ? "#fff" : "#F8FAFC"};">
    <td width="32%" style="padding:10px 14px;font-size:13px;color:#64748B;font-weight:600;border-bottom:1px solid #E2E8F0;vertical-align:top;">${label}</td>
    <td style="padding:10px 14px;${valueStyle}border-bottom:1px solid #E2E8F0;vertical-align:top;">${value}</td>
  </tr>`;
}

/** URL tuyệt đối cho file đính kèm; tệp nội bộ /uploads/ đi qua endpoint có xác thực phân quyền của đơn. */
function absoluteFileUrl(raw: string, tripId: string): string {
  if (raw.startsWith("data:")) return `${FRONTEND_URL}/business-trip/${encodeURIComponent(tripId)}`;
  if (raw.startsWith("/uploads/")) {
    return `${FRONTEND_URL}/api/business-trips/${encodeURIComponent(tripId)}/files?url=${encodeURIComponent(raw)}`;
  }
  if (raw.startsWith("http")) return raw;
  return `${FRONTEND_URL}${raw.startsWith("/") ? "" : "/"}${raw}`;
}

function isForeignTripRecord(trip: any): boolean {
  return (
    trip?.departureRegion === "ABROAD" ||
    trip?.administrativeRegion === "ABROAD" ||
    Boolean(trip?.foreignTripFormUrl && String(trip.foreignTripFormUrl).trim())
  );
}

/** Chuẩn hóa mọi giá trị vùng miền cũ/mới (NORTH/CENTRAL/SOUTHERN/ABROAD) -> Trong nước / Nước ngoài. */
function formatBtRegionLabel(trip: any): string {
  return isForeignTripRecord(trip) ? "🌏 Nước ngoài" : "🇻🇳 Trong nước";
}

/** Danh sách dịch vụ đã đăng ký: Vé máy bay / Lưu trú / Vé máy bay, Lưu trú. */
function formatRegisteredServices(trip: any): string {
  const list: string[] = [];
  if ((trip?.itineraries ?? []).length > 0) list.push("Vé máy bay");
  if ((trip?.stays ?? []).length > 0) list.push("Lưu trú");
  return list.join(", ") || "—";
}

function renderGeneralInfo(
  trip: any,
  approverLabel: string,
  statusOpts?: {
    status?: string | null;
    currentStep?: number | null;
    statusText?: string | null;
    previousActionText?: string | null;
  }
): string {
  const dates = getTripDates(trip);
  const r = trip.requester;
  const dept = trip.department?.displayName || trip.department?.slug || "—";
  const stStyle = getBusinessTripStatusStyle(
    statusOpts?.status || trip.status,
    statusOpts?.currentStep ?? trip.currentStep,
    statusOpts?.statusText
  );
  const statusPillHtml = `<span style="display:inline-block;padding:4px 12px;border-radius:9999px;font-size:12px;font-weight:700;${stStyle.inlineStyle}">${esc(stStyle.badgeText)}</span>`;

  const rows: string[] = [
    infoRow("🔖 Mã yêu cầu", `<strong style="color:#16315E;">${esc(trip.code)}</strong>`, 0),
    infoRow("📊 Trạng thái phê duyệt", statusPillHtml, 1),
  ];

  rows.push(
    infoRow(
      "👤 Người đề xuất",
      `<strong>${esc(r?.name || r?.email || "—")}</strong><br/><span style="color:#64748B;font-size:13px;">Phòng ban: ${esc(dept)}<br/>Email: ${esc(r?.email || "—")}</span>`,
      rows.length
    ),
    infoRow("🎯 Mục đích", esc(trip.purpose || trip.title || "Công tác theo kế hoạch"), rows.length + 1),
    infoRow("📍 Khu vực công tác", `<strong>${formatBtRegionLabel(trip)}</strong>`, rows.length + 2),
    infoRow("🧾 Dịch vụ đăng ký", `<strong style="color:#0F766E;">${esc(formatRegisteredServices(trip))}</strong>`, rows.length + 3),
    infoRow("🗓️ Ngày đi - Ngày về", `${esc(dates.from)} → ${esc(dates.to)}`, rows.length + 4, "color:#0F172A;font-size:14px;font-weight:600;"),
    infoRow("✍️ Người phê duyệt / Xử lý", esc(approverLabel || "—"), rows.length + 5)
  );
  // Đơn đi Nước ngoài: hiển thị link Phiếu ĐK Công Tác (hoặc trạng thái chưa tải lên khi gửi Hành Chính)
  const formUrl = String(trip.foreignTripFormUrl || "").trim();
  const isPendingHc =
    statusOpts?.status === "PENDING_HC" ||
    statusOpts?.status === "WAITING_FOR_ADMINISTRATIVE" ||
    trip.status === "WAITING_FOR_ADMINISTRATIVE";
  if (formUrl) {
    const href = absoluteFileUrl(formUrl, trip.id);
    rows.push(
      infoRow(
        "🌏 Phiếu công tác",
        `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer" style="color:#0284C7;font-weight:700;text-decoration:underline;">📄 Xem Phiếu công tác đã duyệt (mở trực tiếp)</a>`,
        rows.length
      )
    );
  } else if (isForeignTripRecord(trip) && isPendingHc) {
    rows.push(
      infoRow(
        "🌏 Phiếu công tác",
        `<span style="color:#DC2626;font-weight:700;">⚠️ Chưa có Phiếu công tác (Bắt buộc đính kèm trên trang chi tiết trước khi hoàn tất đơn Nước ngoài)</span>`,
        rows.length
      )
    );
  }
  return `<table width="100%" cellpadding="0" cellspacing="0" border="0" style="${TABLE_BOX}">${rows.join("")}</table>`;
}

/** Che bớt số giấy tờ trong email (To/CC nhiều người): chỉ giữ 4 ký tự cuối. */
function maskDocumentNumber(value: unknown): string {
  const v = String(value ?? "").replace(/\s+/g, "");
  if (!v) return "";
  if (v.length <= 4) return v;
  return `••••${v.slice(-4)}`;
}

/** Dòng CCCD / Passport (đã che số) của một hành khách trong email. */
export function formatIdentitySummary(p: any): string {
  const idCard = String(p?.idCardNumber ?? "").trim();
  const passport = String(p?.passportNumber ?? "").trim();
  const expiry = p?.cccdExpiryDate ? ` (HSD: ${formatDateOnly(p.cccdExpiryDate)})` : "";
  if (!idCard && !passport) return "";
  if (!idCard || !passport || idCard === passport) {
    return `CCCD / Passport: ${maskDocumentNumber(idCard || passport)}${expiry}`;
  }
  return `CCCD: ${maskDocumentNumber(idCard)} · Passport: ${maskDocumentNumber(passport)}${expiry}`;
}

function formatPassengerIdLineForEmail(p: any): string {
  return formatIdentitySummary(p);
}

/**
 * Khối Lịch trình chuyến bay & Hành khách.
 * Dùng chung `formatTicketDataForDisplay` với trang chi tiết/PDF nên sân bay, hãng bay,
 * PNR, hạng vé, giá vé, thời lượng bay, giờ đến (+N ngày), ghi chú và hành khách luôn khớp.
 */
function renderItineraryTable(trip: any): string {
  const tickets = formatTicketDataForDisplay(trip);
  if (!tickets.length) return "";

  const legCard = (ticket: any) => {
    const departure = ticket.estimatedTime || formatDepartureShort(ticket.departureTime);
    const arrivalParts = parseEstimatedDateTimeParts(ticket.estimatedArrivalTime);
    const arrivalFull = arrivalParts ? arrivalParts.full : "";
    const dayOffset =
      ticket.arrivalDayOffset > 0 ? ` (+${ticket.arrivalDayOffset} ngày)` : "";
    const ticketClassLabel =
      TICKET_CLASS_LABEL[ticket.ticketClass] || ticket.ticketClass || "Economy";
    const flightMeta = [
      ticket.flightNo
        ? `Chuyến: <strong>${esc(ticket.flightNo)}${ticket.airlineName ? ` (${esc(ticket.airlineName)})` : ""}</strong>`
        : ticket.airlineName
          ? `Hãng: <strong>${esc(ticket.airlineName)}</strong>`
          : "",
      ticket.pnr ? `PNR: <strong style="color:#0F766E;">${esc(ticket.pnr)}</strong>` : "",
    ]
      .filter(Boolean)
      .join(" &nbsp;|&nbsp; ");

    const paxHtml = ticket.passengers.length
      ? ticket.passengers
          .map((p: any) => {
            const idLine = formatPassengerIdLineForEmail(p);
            const name = p.businessEmail
              ? `${p.fullName} (${p.businessEmail})`
              : p.fullName;
            return `<div style="margin-top:2px;">👤 ${esc(name)}${
              idLine ? ` <span style="color:#64748B;">— ${esc(idLine)}</span>` : ""
            }</div>`;
          })
          .join("")
      : `<div style="margin-top:2px;color:#64748B;">Chưa có hành khách</div>`;

    const ticketLink = ticket.ticketUrl
      ? `<div style="margin-top:4px;"><a href="${esc(
          absoluteFileUrl(ticket.ticketUrl, trip.id)
        )}" target="_blank" rel="noopener noreferrer" style="color:#0284C7;font-weight:700;text-decoration:underline;">📥 Xem / tải vé máy bay</a></div>`
      : "";

    return `
    <table width="100%" cellpadding="0" cellspacing="0" border="0" style="border:1px solid #E2E8F0;border-radius:8px;border-collapse:separate;overflow:hidden;margin-bottom:10px;">
      <tr>
        <td style="padding:0;border-left:4px solid #10CFC9;">
          <table width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#FFFFFF;">
            <tr>
              <td style="padding:12px 16px 2px;font-size:14px;font-weight:700;color:#16315E;">
                ✈ Chặng ${ticket.legIndex}: ${esc(formatAirportName(ticket.fromLocation))} ➔ ${esc(formatAirportName(ticket.toLocation))}${ticket.isReturnTrip ? ' <span style="color:#64748B;font-weight:400;">(chiều về)</span>' : ""}
              </td>
              <td align="right" style="padding:12px 16px 2px;font-size:13px;font-weight:600;color:#475569;white-space:nowrap;">
                ${esc(departure)}
              </td>
            </tr>
            ${
              flightMeta
                ? `<tr><td colspan="2" style="padding:2px 16px 0;font-size:12.5px;color:#334155;">🛫 ${flightMeta}</td></tr>`
                : ""
            }
            <tr>
              <td colspan="2" style="padding:4px 16px 0;font-size:12.5px;color:#1E293B;line-height:1.6;">
                <strong>Hạng vé:</strong> ${esc(ticketClassLabel)}
                ${
                  ticket.flightDurationLabel
                    ? ` &nbsp;|&nbsp; <strong>Thời gian bay:</strong> ~${esc(ticket.flightDurationLabel)}`
                    : ""
                }
                ${
                  arrivalFull
                    ? ` &nbsp;|&nbsp; <strong>Đến dự kiến:</strong> ${esc(arrivalFull)}${dayOffset}`
                    : ""
                }
                ${
                  ticket.localArrivalHint
                    ? `<br/><strong>Giờ địa phương:</strong> ${esc(ticket.localArrivalHint)}`
                    : ""
                }
                ${
                  ticket.price != null
                    ? `<br/><strong>Giá vé:</strong> <span style="color:#0F766E;font-weight:700;">${formatVND(ticket.price)}</span>`
                    : ""
                }
              </td>
            </tr>
            <tr>
              <td colspan="2" style="padding:8px 16px 4px;font-size:12.5px;color:#1E293B;line-height:1.55;border-top:1px dashed #E2E8F0;">
                <strong style="color:#64748B;">Hành khách bay chặng này (${ticket.passengers.length}):</strong>${paxHtml}
              </td>
            </tr>
            ${
              ticket.note
                ? `<tr><td colspan="2" style="padding:0 16px 4px;font-size:12px;color:#64748B;white-space:pre-wrap;">📝 Ghi chú: ${esc(ticket.note)}</td></tr>`
                : ""
            }
            ${
              ticketLink
                ? `<tr><td colspan="2" style="padding:0 16px 10px;">${ticketLink}</td></tr>`
                : `<tr><td colspan="2" style="padding:0 0 8px;"></td></tr>`
            }
          </table>
        </td>
      </tr>
    </table>`;
  };

  const cards = tickets.map(legCard).join("");
  return `<div style="margin:0 0 10px;font-weight:700;color:#16315E;font-size:14px;">🧭 Lịch trình chuyến bay &amp; Hành khách</div>${cards}`;
}

function renderServicesCosts(trip: any): string {
  const nIt = (trip.itineraries ?? []).length;
  const nStay = (trip.stays ?? []).length;
  const yes = (label: string) => `<strong style="color:#059669;">✔ ${label}</strong>`;
  const rows: string[] = [];
  if (nIt > 0) {
    rows.push(infoRow("✈️ Vé máy bay", yes(`${nIt} chặng bay`), rows.length));
  }
  if (nStay > 0) {
    rows.push(infoRow("🏨 Lưu trú", yes(`${nStay} điểm lưu trú`), rows.length));
  }
  if (rows.length === 0) return "";
  return `<div style="${SECTION_TITLE}">🧾 Dịch vụ đã đăng ký</div>
  <table width="100%" cellpadding="0" cellspacing="0" border="0" style="${TABLE_BOX}">${rows.join("")}</table>`;
}

/** Khối Tổng Kinh Phí nổi bật cuối email (font to, màu xanh lá) kèm bóc tách chi phí tự động. */
function renderTotalCostFooter(trip: any): string {
  const itineraries: any[] = trip.itineraries ?? [];
  const stays: any[] = trip.stays ?? [];

  const itinerarySum = itineraries.reduce(
    (s: number, it: any) => s + (Number(it.ticketPrice ?? it.actualCost ?? 0) || 0),
    0
  );
  const staySum = stays.reduce(
    (s: number, st: any) => s + (Number(st.actualCost ?? 0) || 0),
    0
  );
  const actualSum =
    Number(trip.actualCost ?? 0) > 0 ? Number(trip.actualCost) : itinerarySum + staySum;
  const totalCost = actualSum > 0 ? actualSum : Number(trip.totalEstimateCost ?? 0);
  const costNote = String(trip.totalCostNote || "").trim();
  if (totalCost <= 0 && !costNote) return "";

  const breakdownParts: string[] = [];

  if (itineraries.length > 0) {
    const valHtml =
      itinerarySum > 0
        ? `<strong style="color:#0F172A;">${esc(formatVND(itinerarySum))}</strong>`
        : `<span style="color:#94A3B8;font-style:italic;">Chưa nhập</span>`;
    breakdownParts.push(`Vé máy bay (${itineraries.length} chặng): ${valHtml}`);
  }

  let hotelCount = 0;
  let hotelSum = 0;
  let guesthouseCount = 0;
  let guesthouseSum = 0;
  let otherStayCount = 0;
  let otherStaySum = 0;

  for (const st of stays) {
    const val = Number(st.actualCost ?? 0) || 0;
    if (st.stayType === "HOTEL") {
      hotelCount += 1;
      hotelSum += val;
    } else if (st.stayType === "PUBLIC_HOUSE" || st.stayType === "OFFICIAL_HOUSE") {
      guesthouseCount += 1;
      guesthouseSum += val;
    } else {
      otherStayCount += 1;
      otherStaySum += val;
    }
  }

  if (hotelCount > 0) {
    const valHtml =
      hotelSum > 0
        ? `<strong style="color:#0F172A;">${esc(formatVND(hotelSum))}</strong>`
        : `<span style="color:#94A3B8;font-style:italic;">Chưa nhập</span>`;
    breakdownParts.push(`Khách sạn (${hotelCount} điểm): ${valHtml}`);
  }
  if (guesthouseCount > 0) {
    const valHtml =
      guesthouseSum > 0
        ? `<strong style="color:#0F172A;">${esc(formatVND(guesthouseSum))}</strong>`
        : `<strong style="color:#0F172A;">0 ₫</strong>`;
    breakdownParts.push(`Nhà công vụ (${guesthouseCount} điểm): ${valHtml}`);
  }
  if (otherStayCount > 0) {
    const valHtml =
      otherStaySum > 0
        ? `<strong style="color:#0F172A;">${esc(formatVND(otherStaySum))}</strong>`
        : `<span style="color:#94A3B8;font-style:italic;">Chưa nhập</span>`;
    breakdownParts.push(`Lưu trú khác (${otherStayCount} điểm): ${valHtml}`);
  }

  const breakdownHtml = breakdownParts.length
    ? `<div style="margin-top:10px;padding-top:10px;border-top:1px solid #A7F3D0;font-size:12.5px;color:#334155;line-height:1.6;">${breakdownParts.join(" &nbsp;·&nbsp; ")}</div>`
    : "";

  return `
  <div style="margin:28px 0 0;padding:20px;background:#F0FDF4;border:2px solid #10b981;border-radius:10px;text-align:center;">
    <div style="font-size:13px;font-weight:700;color:#065F46;text-transform:uppercase;letter-spacing:0.5px;margin-bottom:6px;">💰 Tổng Kinh Phí</div>
    <div style="font-size:24px;font-weight:800;color:#059669;line-height:1.3;">${totalCost > 0 ? formatVND(totalCost) : "—"}</div>
    ${breakdownHtml}
    ${
      costNote
        ? `<div style="margin-top:8px;font-size:13px;color:#334155;line-height:1.5;"><strong>Ghi chú (Hành Chính):</strong> ${esc(costNote)}</div>`
        : ""
    }
  </div>`;
}

/**
 * Khối Lưu trú cho mọi email (kể cả email duyệt): địa điểm chốt, mã đặt phòng,
 * thời gian, số đêm, chi phí, hành khách và ghi chú. Ẩn hoàn toàn khi không đăng ký lưu trú.
 */
function renderStayTable(trip: any): string {
  const stays: any[] = trip.stays ?? [];
  if (!stays.length) return "";
  const participants: any[] = trip.participants ?? [];

  const rows = stays
    .map((st: any, idx: number) => {
      const confirmedName = st.confirmedHotelName?.trim();
      const isPublicHouse =
        st.stayType === "PUBLIC_HOUSE" || st.stayType === "OFFICIAL_HOUSE";
      const provLabel = st.province ? STAY_PROVINCE_LABELS[st.province] || st.province : "";
      const basePlace = isPublicHouse
        ? confirmedName || st.officialHouseBed?.room?.house?.name || st.hotelName || st.location
        : confirmedName || st.hotelName || st.location;
      const provinceTag =
        isPublicHouse &&
        provLabel &&
        !String(basePlace || "").toLowerCase().includes(provLabel.toLowerCase())
          ? `[${provLabel}] `
          : "";
      const baseDisplay = basePlace || provLabel || "—";
      const placeName = isPublicHouse
        ? `Nhà công vụ: ${provinceTag}${baseDisplay}${st.officialHouseBed ? ` (Phòng: ${st.officialHouseBed?.room?.roomName || "—"}, Giường: ${st.officialHouseBed?.bedName || "—"})` : ""}`
        : `Khách sạn: ${baseDisplay}`;
      const bookingCodeHtml = st.bookingCode?.trim()
        ? `<div style="margin-top:4px;font-size:12px;color:#0F766E;font-weight:700;">Mã đặt phòng: ${esc(st.bookingCode.trim())}</div>`
        : "";
      const noteText = String(st.adminNotes || st.hotelPreferenceNote || st.note || "").trim();
      const noteHtml = noteText
        ? `<div style="margin-top:4px;font-size:12px;color:#64748B;white-space:pre-wrap;">📝 ${esc(noteText)}</div>`
        : "";
      const stayPaxInline = passengersOfLegInline(st, participants);
      const stayPaxHtml = `<div style="margin-top:4px;font-size:12px;color:#64748B;">👤 Hành khách: <strong style="color:#1E293B;">${esc(stayPaxInline)}</strong></div>`;
      const stayCostNum = Number(st.actualCost ?? 0);
      const costText =
        stayCostNum > 0
          ? formatVND(stayCostNum)
          : isPublicHouse
            ? "0đ (Nhà công vụ)"
            : "0đ";
      const borderBottom =
        idx < stays.length - 1 ? "border-bottom:1px dashed #CBD5E1;" : "";

      return `
      <tr>
        <td style="padding:10px 14px;font-size:13px;color:#1E293B;vertical-align:top;${borderBottom}">
          <strong style="color:#16315E;">${esc(placeName)}</strong>
          ${bookingCodeHtml}${noteHtml}${stayPaxHtml}
        </td>
        <td style="padding:10px 14px;font-size:13px;color:#1E293B;vertical-align:top;white-space:nowrap;${borderBottom}">
          ${formatDateOnly(st.checkInDate)} → ${formatDateOnly(st.checkOutDate)}<br/>
          <span style="color:#64748B;">(${Number(st.totalNights) || 0} đêm)</span>
        </td>
        <td align="right" style="padding:10px 14px;font-size:13px;color:#059669;font-weight:700;vertical-align:top;white-space:nowrap;${borderBottom}">
          ${costText}
        </td>
      </tr>`;
    })
    .join("");

  return `<div style="${SECTION_TITLE}">🏨 Thông tin lưu trú</div>
  <table width="100%" cellpadding="0" cellspacing="0" border="0" style="${TABLE_BOX}">
    <tr style="background:#F1F5F9;">
      <th align="left" style="padding:8px 14px;font-size:12px;color:#475569;">Địa điểm / Mã đặt phòng / Hành khách</th>
      <th align="left" style="padding:8px 14px;font-size:12px;color:#475569;">Nhận — Trả phòng</th>
      <th align="right" style="padding:8px 14px;font-size:12px;color:#475569;">Chi phí</th>
    </tr>
    ${rows}
  </table>`;
}

const APPROVAL_ACTION_LABEL: Record<string, string> = {
  SUBMITTED: "Gửi yêu cầu",
  SUBMIT: "Gửi yêu cầu",
  APPROVED: "Phê duyệt",
  APPROVE: "Phê duyệt",
  REJECTED: "Từ chối",
  REJECT: "Từ chối",
  RETURNED: "Yêu cầu bổ sung",
  REQUEST_CHANGE: "Yêu cầu bổ sung",
  CONFIRMED: "Xác nhận hoàn tất",
  CANCELLED: "Hủy đơn",
  CANCELED: "Hủy đơn",
  UPDATED: "Cập nhật",
};

/** Timeline phê duyệt rút gọn: bước, người xử lý, hành động, thời điểm, ý kiến. */
function renderApprovalTimeline(trip: any): string {
  const logs: any[] = Array.isArray(trip.approvalLogs) ? trip.approvalLogs : [];
  if (!logs.length) return "";
  const rows = logs
    .map((log: any, idx: number) => {
      const actionLabel =
        APPROVAL_ACTION_LABEL[String(log.action || "").toUpperCase()] ||
        String(log.action || "—");
      const comment = String(log.comment || "").trim();
      const borderBottom = idx < logs.length - 1 ? "border-bottom:1px solid #E2E8F0;" : "";
      return `<tr>
        <td style="padding:8px 12px;font-size:12.5px;color:#334155;vertical-align:top;${borderBottom}">
          <strong style="color:#16315E;">Bước ${esc(log.step ?? "—")}${log.stepName ? ` · ${esc(log.stepName)}` : ""}</strong><br/>
          <span style="color:#64748B;">${esc(log.actorName || log.actorEmail || "—")}${log.actorEmail ? ` (${esc(log.actorEmail)})` : ""}</span>
        </td>
        <td style="padding:8px 12px;font-size:12.5px;color:#1E293B;vertical-align:top;${borderBottom}">
          <strong>${esc(actionLabel)}</strong>
          ${comment ? `<div style="margin-top:2px;color:#64748B;white-space:pre-wrap;">${esc(comment)}</div>` : ""}
        </td>
        <td align="right" style="padding:8px 12px;font-size:12px;color:#475569;vertical-align:top;white-space:nowrap;${borderBottom}">
          ${esc(formatDate(log.recordTime))}
        </td>
      </tr>`;
    })
    .join("");

  return `<div style="${SECTION_TITLE}">🖋️ Lịch sử phê duyệt</div>
  <table width="100%" cellpadding="0" cellspacing="0" border="0" style="${TABLE_BOX}">
    ${rows}
  </table>`;
}

  function renderHighlightBox(opts: {
    title: string;
    reason: string;
    actorName: string;
    actorEmail?: string | null;
    time?: Date | string | null;
    tone: "red" | "orange" | "green" | "blue";
  }): string {
    const c =
      opts.tone === "red"
        ? { bg: "#FEF2F2", border: "#EF4444", bar: "#DC2626", text: "#991B1B" }
        : opts.tone === "orange"
          ? { bg: "#FFF7ED", border: "#FB923C", bar: "#EA580C", text: "#9A3412" }
          : opts.tone === "blue"
            ? { bg: "#F0F9FF", border: "#38BDF8", bar: "#0284C7", text: "#075985" }
            : { bg: "#F0FDF4", border: "#4ADE80", bar: "#16A34A", text: "#166534" };
    return `<table width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 22px;border-collapse:separate;">
    <tr><td style="background:${c.bg};border:1px solid ${c.border};border-left:6px solid ${c.bar};border-radius:8px;padding:14px 18px;">
      <div style="font-size:13px;font-weight:800;color:${c.bar};text-transform:uppercase;letter-spacing:0.4px;margin-bottom:6px;">📌 ${esc(opts.title)}</div>
      <div style="font-size:15px;font-weight:700;color:${c.text};line-height:1.5;white-space:pre-wrap;">${esc(opts.reason)}</div>
      <div style="margin-top:10px;font-size:13px;color:${c.text};">
        <strong>Người thực hiện:</strong> ${esc(opts.actorName)}${opts.actorEmail ? ` (${esc(opts.actorEmail)})` : ""}${opts.time ? ` · ${formatDate(opts.time)}` : ""}
      </div>
    </td></tr></table>`;
  }

  function renderCta(tripId: string, label = "Xem chi tiết trên EMS Portal"): string {
    return `<div style="text-align:center;margin:26px 0 6px;">
    <a href="${FRONTEND_URL}/business-trip/${esc(tripId)}" style="display:inline-block;background-color:#16315E;color:#FFFFFF;text-decoration:none;padding:13px 30px;border-radius:6px;border-bottom:3px solid #10CFC9;font-weight:700;font-size:14px;">${esc(label)}</a>
  </div>`;
  }

  function renderDevNote(r: ResolvedBtRecipients): string {
    if (!r.testMode) return "";
    return `<div style="margin-top:22px;padding:10px 14px;background:#F8FAFC;border:1px dashed #CBD5E1;border-radius:6px;font-size:11px;color:#94A3B8;line-height:1.6;">
    <em>(Email test local - Người nhận gốc: To: [${esc(r.originalTo)}], CC: [${esc(r.originalCc.join(", "))}])</em>
  </div>`;
  }

  interface BodyOpts {
    greeting: string;
    headline: string;
    approverLabel: string;
    status?: string | null;
    currentStep?: number | null;
    statusText?: string | null;
    previousActionText?: string | null;
    highlight?: { title: string; reason: string; actorName: string; actorEmail?: string | null; time?: Date | string | null; tone: "red" | "orange" | "green" | "blue" };
    extraHtml?: string;
    showItinerary?: boolean;
    /** Ẩn khối lưu trú khi email đã có bảng lưu trú riêng (VD: mail cho PIC Nhà công vụ). */
    showStays?: boolean;
    /** Ẩn timeline phê duyệt cho các email không cần (mặc định hiển thị khi có log). */
    showTimeline?: boolean;
    ctaLabel?: string;
  }

  function renderBody(trip: any, o: BodyOpts): string {
    return `
    <p style="margin:0 0 6px;font-size:18px;font-weight:700;color:#16315E;">${esc(o.greeting)}</p>
    <p style="margin:0 0 20px;font-size:14px;color:#475569;line-height:1.6;">${o.headline}</p>
    ${o.highlight ? renderHighlightBox(o.highlight) : ""}
    ${renderGeneralInfo(trip, o.approverLabel, {
      status: o.status,
      currentStep: o.currentStep,
      statusText: o.statusText,
      previousActionText: o.previousActionText,
    })}
    ${o.showItinerary === false ? "" : renderItineraryTable(trip)}
    ${o.showStays === false ? "" : renderStayTable(trip)}
    ${renderServicesCosts(trip)}
    ${o.extraHtml ?? ""}
    ${renderTotalCostFooter(trip)}
    ${o.showTimeline === false ? "" : renderApprovalTimeline(trip)}
    ${renderCta(trip.id, o.ctaLabel)}
  `;
  }

  // ─────────────────────────────────────────────────────────────────────────────
  // CÁC HÀM XỬ LÝ GỬI EMAIL CỤ THỂ (HANDLERS)
  // Mỗi sự kiện = đúng 1 email (người chính ở To, người liên quan ở CC, đã lọc trùng).
  // ─────────────────────────────────────────────────────────────────────────────
  export interface BtMailMeta {
    jobId?: string | number;
    attempt?: number;
  }

  const SUBJECT_PREFIX = "[EMS - Công tác]";

  function loadTrip(tripId: string) {
    return prisma.businessTripRequest.findUnique({
      where: { id: tripId },
      include: {
        requester: true,
        department: true,
        participants: true,
        itineraries: true,
        stays: {
          include: {
            officialHouseBed: { include: { room: { include: { house: true } } } },
          },
        },
        approvalLogs: { orderBy: { recordTime: "asc" } },
      },
    });
  }

  async function sendBtMail(opts: {
    trip: any;
    status: BtMailStatus;
    step?: number | null;
    statusText?: string | null;
    subject: string;
    bodyHtml: string;
    toList: unknown[];
    ccList?: unknown[];
    keyBase: string;
    meta?: BtMailMeta;
  }): Promise<void> {
    const { trip, status, step, statusText, subject, bodyHtml, toList, ccList, keyBase, meta } = opts;

    // CHỐT FAIL-FAST: production live mode mà thiếu/sai env email người duyệt ⇒ chặn gửi.
    // Không đoán người nhận, không fallback về email cá nhân (xem lib/business-trip-mail-config.ts).
    if (hasBtMailConfigErrors()) {
      logger.error(
        {
          tripId: trip.id,
          status,
          envVars: getBtMailConfigIssues().filter((i) => i.severity === "error").map((i) => i.envVar),
        },
        "[BT Email] CHẶN GỬI — cấu hình email người duyệt chưa đầy đủ ở live mode. Bổ sung env rồi gửi lại."
      );
      return;
    }

    const recipients = resolveBtRecipients(toList, ccList ?? []);
    if (!recipients) {
      logger.warn({ tripId: trip.id, status }, "[BT Email] Không có người nhận hợp lệ, bỏ qua gửi mail");
      return;
    }

    const effectiveStep = step ?? trip?.currentStep ?? 1;
    const resolvedStyle = getBusinessTripStatusStyle(status, effectiveStep, statusText);
    const fallbackBadge = BT_BADGES[status];
    const badgeText = resolvedStyle.badgeText || fallbackBadge?.text || "⏳ Chờ phê duyệt";
    const badgeStyle = resolvedStyle.inlineStyle || fallbackBadge?.style || "background-color:#FEF3C7;color:#D97706;border:1px solid #f59e0b;";

    const html = emailLayout({
      badge: esc(badgeText),
      badgeStyle,
      bodyHtml: bodyHtml + renderDevNote(recipients),
    });

    // Key ổn định theo job (chống gửi trùng) + hậu tố attempt để retry sau lỗi không bị chặn bởi PREVIOUS_FAILURE.
    const idempotencyKey = `bt-mail-${meta?.jobId ?? keyBase}-a${meta?.attempt ?? 0}`;

    await sendGenericNotification({
      to: recipients.to,
      cc: recipients.cc,
      subject,
      html,
      idempotencyKey,
      entityType: "BUSINESS_TRIP",
      entityId: trip.id,
    });
  }

  /**
   * 1. Email yêu cầu phê duyệt (To: Approver, CC: Người tạo)
   * Subject: [EMS - Công tác] ⏳ Yêu cầu phê duyệt ({statusText}): {Mục đích} ({Người tạo})
   */
  export async function handleBusinessTripApprovalRequest(
    jobData: {
      tripId: string;
      tripCode?: string;
      step?: number;
      totalSteps?: number;
      status?: string;
      statusText?: string;
      statusVi?: string;
      previousActionText?: string | null;
      previousApproverName?: string | null;
      previousApproverEmail?: string | null;
      approverName?: string;
      approverEmail?: string;
    },
    meta?: BtMailMeta
  ): Promise<void> {
    const trip = await loadTrip(jobData.tripId);
    if (!trip) {
      logger.warn({ tripId: jobData.tripId }, "[BT Email] Không tìm thấy chuyến công tác để gửi mail phê duyệt");
      return;
    }
    if (trip.status !== "WAITING_FOR_APPROVAL") {
      logger.info({ tripId: trip.id, status: trip.status }, "[BT Email] Bỏ qua mail phê duyệt: phiếu không còn chờ duyệt");
      return;
    }

    // Luôn ưu tiên step được đóng gói trong jobData để không bị nhảy cóc nếu DB đã tăng currentStep
    const step = Number(jobData.step) > 0 ? Number(jobData.step) : Number(trip.currentStep) > 0 ? Number(trip.currentStep) : 1;
    const totalSteps = Number(jobData.totalSteps) > 0 ? Number(jobData.totalSteps) : Number(trip.totalSteps) > 0 ? Number(trip.totalSteps) : 2;
    const stepStatus: BtMailStatus = step === 1 ? "PENDING_MANAGER" : step === 2 ? "PENDING_BOD" : "PENDING_L3";
    const statusText = getBusinessTripStatusText(stepStatus, step);
    const previousActionText =
      jobData.previousActionText !== undefined
        ? jobData.previousActionText
        : step === 2
          ? "Cấp 1 Manager đã duyệt"
          : step === 3
            ? "Cấp 2 BOD đã duyệt"
            : null;
    const approvers = await resolveApprovers(trip, step);
    const stepRolePrefix =
      step <= 1 ? "Cấp 1 (Manager)" : step === 2 ? "Cấp 2 (BOD)" : "Cấp 3 (Giám Đốc QTNNL)";
    const approverLabel = jobData.approverName
      ? `${stepRolePrefix}: ${jobData.approverName}${jobData.approverEmail ? ` (${jobData.approverEmail})` : ""}`
      : approvers.label;
    const requesterName = trip.requester?.name || trip.requester?.email || "";
    const subject = `${SUBJECT_PREFIX} ⏳ Yêu cầu phê duyệt (${statusText}): ${tripLabel(trip)} (${requesterName})`;
    const previousNoteHtml = previousActionText
      ? ` — <strong style="color:#059669;">✔ ${esc(previousActionText)}</strong>`
      : "";

    const bodyHtml = renderBody(trip, {
      greeting: "Kính gửi Anh/Chị,",
      headline: `Hệ thống EMS ghi nhận yêu cầu phê duyệt chuyến công tác từ <strong>${esc(requesterName)}</strong> (Cấp duyệt ${step}/${totalSteps} — <strong style="color:#f59e0b;">${esc(statusText)}</strong>${previousNoteHtml}). Vui lòng xem thông tin tóm tắt và thực hiện phê duyệt trên hệ thống.`,
      approverLabel,
      status: stepStatus,
      currentStep: step,
      statusText,
      previousActionText,
    });

    await sendBtMail({
      trip,
      status: stepStatus,
      step,
      statusText,
      subject,
      bodyHtml,
      toList: approvers.emails,
      ccList: [trip.requester?.email],
      keyBase: `approval-${trip.id}-s${step}`,
      meta,
    });
  }

  /**
   * 2. Email ĐÃ PHÊ DUYỆT hoàn tất cấp quản lý -> Chờ Hành chính xử lý / xuất vé
   * (To: Hành Chính, CC: Người tạo + Đoàn công tác + Người duyệt)
   * Subject: [EMS - Công tác] ✅ Đã phê duyệt (Chờ Hành chính xử lý / xuất vé): {Mục đích} ({Từ ngày} - {Đến ngày})
   */
  export async function handleBusinessTripAdminQueue(
    jobData: {
      tripId: string;
      adminOfficerEmail?: string;
      status?: string;
      statusText?: string;
      statusVi?: string;
      previousActionText?: string | null;
      previousApproverName?: string | null;
      previousApproverEmail?: string | null;
    },
    meta?: BtMailMeta
  ): Promise<void> {
    const trip = await loadTrip(jobData.tripId);
    if (!trip) return;
    if (trip.status === "CANCELLED" || trip.status === "REJECTED") {
      logger.info({ tripId: trip.id, status: trip.status }, "[BT Email] Bỏ qua mail đã duyệt: phiếu đã hủy/từ chối");
      return;
    }

    const statusText =
      jobData.statusText ||
      jobData.statusVi ||
      getBusinessTripStatusText("PENDING_HC");
    const dates = getTripDates(trip);
    const approveLog = latestLog(trip, "APPROVED");
    const isForeignTrip =
      trip.departureRegion === "ABROAD" ||
      trip.administrativeRegion === "ABROAD" ||
      Boolean(trip.foreignTripFormUrl && String(trip.foreignTripFormUrl).trim()) ||
      Number(trip.totalSteps) >= 3 ||
      approveLog?.step === 3;
    const previousActionText =
      jobData.previousActionText ||
      (isForeignTrip ? "Cấp 3 Giám Đốc QTNNL đã duyệt" : "Cấp 2 BOD đã duyệt");

    const adminEmail = getAdminThyEmail(trip.administrativeRegion || trip.departureRegion);
    const approverLabel = approveLog
      ? `Hành Chính (${adminEmail}) — Người vừa duyệt: ${approveLog.actorName} (${approveLog.actorEmail})`
      : `Hành Chính (${adminEmail})`;
    const subject = `${SUBJECT_PREFIX} ✅ Đã phê duyệt (${statusText}): ${tripLabel(trip)} (${dates.from} - ${dates.to})`;

    const servicesDesc = formatRegisteredServices(trip);
    const bodyHtml = renderBody(trip, {
      greeting: "Kính gửi Bộ phận Hành Chính,",
      headline: `Chuyến công tác <strong>#${esc(trip.code)}</strong> của <strong>${esc(trip.requester?.name || trip.requester?.email || "Nhân viên")}</strong> đã được phê duyệt hoàn tất (<strong style="color:#10b981;">${esc(statusText)}</strong> — <strong style="color:#059669;">✔ ${esc(previousActionText)}</strong>). Vui lòng tiến hành xử lý dịch vụ (<strong>${esc(servicesDesc)}</strong>) theo yêu cầu.`,
      approverLabel,
      status: "PENDING_HC",
      statusText,
      previousActionText,
    });

    await sendBtMail({
      trip,
      status: "PENDING_HC",
      statusText,
      subject,
      bodyHtml,
      toList: [jobData.adminOfficerEmail || adminEmail],
      ccList: [
        trip.requester?.email,
        ...trip.participants.map((p) => p.businessEmail),
        approveLog?.actorEmail,
      ],
      keyBase: `approved-${trip.id}`,
      meta,
    });
  }

  /**
   * 3. Email xác nhận hoàn tất cấp dịch vụ (CONFIRMED)
   */
  export async function handleBusinessTripConfirmed(
    jobData: { tripId: string; statusText?: string; statusVi?: string },
    meta?: BtMailMeta
  ): Promise<void> {
    const trip = await loadTrip(jobData.tripId);
    if (!trip) return;

    const statusText = jobData.statusText || jobData.statusVi || getBusinessTripStatusText("CONFIRMED");
    const dates = getTripDates(trip);
    const hasFlights = (trip.itineraries ?? []).length > 0;
    const servicesDesc = formatRegisteredServices(trip);
    const subject = hasFlights
      ? `${SUBJECT_PREFIX} ✅ Đã hoàn tất vé & dịch vụ: ${tripLabel(trip)} (${dates.from} - ${dates.to})`
      : `${SUBJECT_PREFIX} ✅ Đã xác nhận lưu trú công tác: ${tripLabel(trip)} (${dates.from} - ${dates.to})`;
    const confirmLog = latestLog(trip, "CONFIRMED");

    const bodyHtml = renderBody(trip, {
      greeting: "Kính gửi Đoàn công tác,",
      headline: `Bộ phận Hành Chính đã hoàn tất xác nhận dịch vụ (${esc(servicesDesc)}) cho chuyến công tác <strong>#${esc(trip.code)}</strong> (<strong style="color:#10b981;">${esc(statusText)}</strong>).`,
      approverLabel: confirmLog ? `${confirmLog.actorName} (${confirmLog.actorEmail})` : "Hành Chính",
      status: "CONFIRMED",
      statusText,
      showItinerary: true,
      extraHtml: `
      <div style="margin-top:12px;padding:12px 16px;background:#F8FAFC;border-left:4px solid #16315E;font-size:13px;color:#475569;line-height:1.6;">
        ${
          hasFlights
            ? "<strong>Lưu ý:</strong> Vui lòng có mặt tại sân bay trước giờ khởi hành ít nhất 90 phút (nội địa) / 180 phút (quốc tế). Chúc Quý Anh/Chị có một chuyến công tác thành công!"
            : "<strong>Lưu ý:</strong> Vui lòng kiểm tra thông tin nhận/trả phòng và mã đặt phòng (nếu có) trước khi di chuyển. Chúc Quý Anh/Chị có một chuyến công tác thành công!"
        }
      </div>`,
    });

    await sendBtMail({
      trip,
      status: "CONFIRMED",
      statusText,
      subject,
      bodyHtml,
      toList: extractUniquePassengerEmails(trip),
      ccList: [],
      keyBase: `confirmed-${trip.id}`,
      meta,
    });
  }

  /**
   * 4. Email từ chối (To: Người tạo, CC: Đoàn công tác)
   * Subject: [EMS - Công tác] ❌ Từ chối yêu cầu: {Mục đích}
   */
  export async function handleBusinessTripRejected(
    jobData: { tripId: string; reason?: string; statusText?: string; statusVi?: string },
    meta?: BtMailMeta
  ): Promise<void> {
    const trip = await loadTrip(jobData.tripId);
    if (!trip?.requester?.email) return;

    const statusText = jobData.statusText || jobData.statusVi || getBusinessTripStatusText("REJECTED");
    const log = latestLog(trip, "REJECTED");
    const reason = jobData.reason || log?.comment || "Không đạt điều kiện phê duyệt";
    const subject = `${SUBJECT_PREFIX} ❌ Từ chối yêu cầu: ${tripLabel(trip)}`;

    const bodyHtml = renderBody(trip, {
      greeting: `Kính gửi ${trip.requester.name || trip.requester.email},`,
      headline: `Yêu cầu chuyến công tác <strong>#${esc(trip.code)}</strong> đã chuyển sang trạng thái <strong style="color:#ef4444;">${esc(statusText)}</strong>.`,
      approverLabel: log ? `${log.actorName} (${log.actorEmail})` : "—",
      status: "REJECTED",
      statusText,
      highlight: {
        title: "Lý do từ chối",
        reason,
        actorName: log?.actorName || "—",
        actorEmail: log?.actorEmail,
        time: log?.recordTime,
        tone: "red",
      },
    });

    await sendBtMail({
      trip,
      status: "REJECTED",
      statusText,
      subject,
      bodyHtml,
      toList: [trip.requester.email],
      ccList: trip.participants.map((p) => p.businessEmail),
      keyBase: `rejected-${trip.id}`,
      meta,
    });
  }

  /**
   * 5. Email yêu cầu bổ sung / chỉnh sửa (REQUEST_UPDATE)
   */
  export async function handleBusinessTripRequestUpdate(
    jobData: { tripId: string; reason?: string; statusText?: string; statusVi?: string },
    meta?: BtMailMeta
  ): Promise<void> {
    const trip = await loadTrip(jobData.tripId);
    if (!trip?.requester?.email) return;

    const statusText = jobData.statusText || jobData.statusVi || getBusinessTripStatusText("REQUEST_UPDATE");
    const log = latestLog(trip, "REQUEST_UPDATE");
    const reason = jobData.reason || log?.comment || "Vui lòng xem chi tiết trên hệ thống";
    const subject = `${SUBJECT_PREFIX} ✏️ Yêu cầu bổ sung thông tin: ${tripLabel(trip)}`;

    const bodyHtml = renderBody(trip, {
      greeting: `Kính gửi ${trip.requester.name || trip.requester.email},`,
      headline: `Người phê duyệt yêu cầu Quý Anh/Chị giải trình hoặc cập nhật thêm thông tin cho chuyến công tác <strong>#${esc(trip.code)}</strong> (<strong style="color:#f59e0b;">${esc(statusText)}</strong>).`,
      approverLabel: log ? `${log.actorName} (${log.actorEmail})` : "—",
      status: "REQUEST_UPDATE",
      statusText,
      highlight: {
        title: "Nội dung cần bổ sung",
        reason,
        actorName: log?.actorName || "—",
        actorEmail: log?.actorEmail,
        time: log?.recordTime,
        tone: "orange",
      },
    });

    await sendBtMail({
      trip,
      status: "REQUEST_UPDATE",
      statusText,
      subject,
      bodyHtml,
      toList: [trip.requester.email],
      ccList: [],
      keyBase: `request-update-${trip.id}`,
      meta,
    });
  }

  /**
   * 5B. Email đã chỉnh sửa & gửi lại phê duyệt (RESUBMITTED)
   * To: Người phê duyệt cấp hiện tại + Hành chính vùng, CC: Người tạo
   */
  export async function handleBusinessTripResubmitted(
    jobData: {
      tripId: string;
      tripCode?: string;
      changesSummary?: string | string[];
      revisionReason?: string | null;
      previousStatus?: string | null;
      statusText?: string;
      statusVi?: string;
    },
    meta?: BtMailMeta
  ): Promise<void> {
    const trip = await loadTrip(jobData.tripId);
    if (!trip) return;
    if (trip.status === "CANCELLED") {
      logger.info({ tripId: trip.id, status: trip.status }, "[BT Email] Bỏ qua mail gửi lại: phiếu đã hủy");
      return;
    }

    const currentStatusText = getBusinessTripStatusText(trip.status, trip.currentStep);
    const statusText = jobData.statusText || jobData.statusVi || currentStatusText;
    const approvers = await resolveApprovers(trip, trip.currentStep || 1);
    const adminEmail = getAdminRegionalEmail(trip.administrativeRegion || trip.departureRegion);
    const requestUpdateLog = latestLog(trip, "REQUEST_UPDATE");
    const rejectedLog = latestLog(trip, "REJECTED");
    const resubmitLog = latestLog(trip, "RESUBMITTED") || latestLog(trip, "UPDATED");
    const requesterName = trip.requester?.name || trip.requester?.email || "Người đề xuất";
    const rawChangesSummary = Array.isArray(jobData.changesSummary)
      ? jobData.changesSummary.map((s) => String(s || "").trim()).filter(Boolean).join(" | ")
      : typeof jobData.changesSummary === "string"
        ? jobData.changesSummary.trim()
        : "";
    const changesText =
      rawChangesSummary ||
      resubmitLog?.comment ||
      "Người đề xuất đã cập nhật và gửi lại thông tin theo yêu cầu.";
    const previousActionLog = jobData.previousStatus === "REJECTED" ? rejectedLog : requestUpdateLog;
    const prevReason = jobData.revisionReason ?? previousActionLog?.comment ?? null;

    const subject = `${SUBJECT_PREFIX} 🔄 Đã bổ sung & gửi lại (${currentStatusText}): ${tripLabel(trip)} (${requesterName})`;

    const extraReasonHtml = prevReason
      ? `<div style="margin-bottom:14px;padding:12px 16px;background:#FFF7ED;border:1px solid #FDBA74;border-left:4px solid #EA580C;border-radius:6px;font-size:13px;color:#9A3412;">
        <strong>📌 Yêu cầu bổ sung trước đó:</strong> ${esc(prevReason)}
      </div>`
      : "";

    const bodyHtml = renderBody(trip, {
      greeting: "Kính gửi Anh/Chị Phê duyệt & Bộ phận Hành chính,",
      headline: `Người đề xuất <strong>${esc(requesterName)}</strong> đã hoàn tất chỉnh sửa/bổ sung thông tin cho chuyến công tác <strong>#${esc(trip.code)}</strong> và gửi lại phê duyệt (<strong style="color:#f59e0b;">${esc(currentStatusText)}</strong>).`,
      approverLabel: approvers.label,
      status: trip.status,
      currentStep: trip.currentStep,
      statusText: currentStatusText,
      highlight: {
        title: "Tóm tắt nội dung đã chỉnh sửa / bổ sung",
        reason: changesText,
        actorName: requesterName,
        actorEmail: trip.requester?.email,
        time: trip.resubmittedAt || resubmitLog?.recordTime || new Date(),
        tone: "blue",
      },
      extraHtml: extraReasonHtml,
      ctaLabel: "Đối chiếu thay đổi & Phê duyệt ngay",
    });

    const toEmails =
      trip.status === "WAITING_FOR_ADMINISTRATIVE"
        ? [adminEmail, ...(previousActionLog?.actorEmail ? [previousActionLog.actorEmail] : [])]
        : [...approvers.emails, ...(previousActionLog?.actorEmail ? [previousActionLog.actorEmail] : [])];

    await sendBtMail({
      trip,
      status: "RESUBMITTED",
      statusText,
      subject,
      bodyHtml,
      toList: toEmails,
      ccList: [trip.requester?.email, adminEmail],
      keyBase: `resubmitted-${trip.id}`,
      meta,
    });
  }

  /**
   * 6. Email hủy chuyến (To: Người tạo, CC: Đoàn công tác + Hành chính)
   * Subject: [EMS - Công tác] 🚫 Đã hủy chuyến công tác: {Mục đích}
   */
  export async function handleBusinessTripCancelled(
    jobData: { tripId: string; reason?: string; statusText?: string; statusVi?: string },
    meta?: BtMailMeta
  ): Promise<void> {
    const trip = await loadTrip(jobData.tripId);
    if (!trip?.requester?.email) return;

    const statusText = jobData.statusText || jobData.statusVi || getBusinessTripStatusText("CANCELLED");
    const log = latestLog(trip, "CANCELLED");
    const reason = jobData.reason || log?.comment || "Người yêu cầu chủ động hủy chuyến";
    const subject = `${SUBJECT_PREFIX} 🚫 Đã hủy chuyến công tác: ${tripLabel(trip)}`;
    const adminEmail = getAdminRegionalEmail(trip.administrativeRegion || trip.departureRegion);

    const hasIssuedTicketsOrStays =
      trip.status === "CONFIRMED" ||
      (trip.itineraries ?? []).some((i: any) => i.bookingCode || i.ticketAttachmentUrl) ||
      (trip.stays ?? []).length > 0;

    const extraAlert = hasIssuedTicketsOrStays
      ? `
      <div style="margin:20px 0 10px;padding:14px 18px;background:#FEF2F2;border:2px solid #DC2626;border-radius:8px;color:#991B1B;">
        <strong style="font-size:14px;color:#DC2626;">⚠️ CẢNH BÁO BỘ PHẬN HÀNH CHÍNH (THU HỒI / HOÀN HỦY VÉ &amp; PHÒNG):</strong>
        <p style="margin:6px 0 0;font-size:13px;line-height:1.6;color:#7F1D1D;">
          Chuyến công tác này đã được đặt vé máy bay / phòng khách sạn trước đó. Vui lòng tiến hành liên hệ đại lý máy bay, khách sạn / nhà công vụ và đội xe để hoàn hủy dịch vụ và thu hồi chi phí theo quy định công ty!
        </p>
      </div>
    `
      : "";

    const bodyHtml = renderBody(trip, {
      greeting: "Kính gửi Đoàn công tác & Bộ phận Hành chính,",
      headline: `Chuyến công tác <strong>#${esc(trip.code)}</strong> đã được ghi nhận hủy bỏ trên hệ thống EMS (<strong style="color:#64748b;">${esc(statusText)}</strong>).`,
      approverLabel: "—",
      status: "CANCELLED",
      statusText,
      highlight: {
        title: "Lý do hủy",
        reason,
        actorName: log?.actorName || trip.requester.name || "—",
        actorEmail: log?.actorEmail || trip.requester.email,
        time: log?.recordTime,
        tone: "red",
      },
      extraHtml: extraAlert,
    });

    await sendBtMail({
      trip,
      status: "CANCELLED",
      statusText,
      subject,
      bodyHtml,
      toList: [trip.requester.email],
      ccList: [...trip.participants.map((p) => p.businessEmail), adminEmail],
      keyBase: `cancelled-${trip.id}`,
      meta,
    });
  }

  /**
   * 7. Email yêu cầu Đổi vé / Lịch trình hoặc Hủy chuyến (Change Request)
   * Subject:
   * - Đổi lịch trình: [EMS - Công tác] 🔄 Yêu cầu đổi vé / lịch trình: {Mã đơn} - {Mục đích}
   * - Hủy chuyến: [EMS - Công tác] 🚫 Yêu cầu hủy chuyến: {Mã đơn} - {Mục đích}
   */
  export async function handleBusinessTripChangeRequest(
    jobData: { tripId: string; changeId: string; statusText?: string; statusVi?: string },
    meta?: BtMailMeta
  ): Promise<void> {
    const trip = await loadTrip(jobData.tripId);
    if (!trip) return;

    const changeReq = await prisma.businessTripChangeRequest.findUnique({
      where: { id: jobData.changeId },
      include: { requestedBy: true },
    });
    if (!changeReq) return;

    const isCancel = changeReq.classify === "CANCEL_TRIP";
    const effectiveStatus = isCancel ? "CANCEL_REQUESTED" : "RESCHEDULE_REQUESTED";
    const statusText = jobData.statusText || jobData.statusVi || getBusinessTripStatusText(effectiveStatus);
    const subject = isCancel
      ? `${SUBJECT_PREFIX} 🚫 Yêu cầu hủy chuyến: ${trip.code} - ${tripLabel(trip)}`
      : `${SUBJECT_PREFIX} 🔄 Yêu cầu đổi vé / lịch trình: ${trip.code} - ${tripLabel(trip)}`;

    const adminEmail = getAdminRegionalEmail(trip.administrativeRegion || trip.departureRegion);
    const flows = Array.isArray(changeReq.jsonFlow) ? (changeReq.jsonFlow as any[]) : [];
    const initialFlow = flows[0] || {};
    const newDepartureTime = initialFlow.newDepartureTime;
    const newReturnTime = initialFlow.newReturnTime;

    let scheduleCompareHtml = "";
    if (!isCancel && (newDepartureTime || newReturnTime)) {
      scheduleCompareHtml = `
      <div style="${SECTION_TITLE}">🔄 Chi tiết lịch trình mới đề xuất</div>
      <table width="100%" cellpadding="0" cellspacing="0" border="0" style="${TABLE_BOX}">
        <tr style="background:#fff;">
          <td width="35%" style="padding:10px 14px;font-size:13px;color:#64748B;font-weight:600;border-bottom:1px solid #E2E8F0;">🛫 Ngày/Giờ khởi hành mới</td>
          <td style="padding:10px 14px;font-size:14px;color:#0284C7;font-weight:700;border-bottom:1px solid #E2E8F0;">${formatDate(newDepartureTime)}</td>
        </tr>
        ${newReturnTime ? `
        <tr style="background:#F8FAFC;">
          <td style="padding:10px 14px;font-size:13px;color:#64748B;font-weight:600;border-bottom:1px solid #E2E8F0;">🛬 Ngày/Giờ về mới</td>
          <td style="padding:10px 14px;font-size:14px;color:#0284C7;font-weight:700;border-bottom:1px solid #E2E8F0;">${formatDate(newReturnTime)}</td>
        </tr>
        ` : ""}
      </table>
    `;
    }

    const extraAlert = isCancel
      ? `
      <div style="margin:20px 0 10px;padding:14px 18px;background:#FEF2F2;border:2px solid #DC2626;border-radius:8px;color:#991B1B;">
        <strong style="font-size:14px;color:#DC2626;">⚠️ LƯU Ý BỘ PHẬN HÀNH CHÍNH:</strong>
        <p style="margin:4px 0 0;font-size:13px;line-height:1.5;">
          Đơn công tác đã có yêu cầu hủy chuyến. Vui lòng kiểm tra và xử lý hoàn/hủy các dịch vụ vé máy bay hoặc lưu trú đã bố trí!
        </p>
      </div>
    `
      : "";

    const bodyHtml = renderBody(trip, {
      greeting: "Kính gửi Bộ phận Hành chính,",
      headline: isCancel
        ? `Hệ thống EMS ghi nhận yêu cầu <strong>hủy chuyến công tác #${esc(trip.code)}</strong> (<strong style="color:#f59e0b;">${esc(statusText)}</strong>). Vui lòng xem xét và phê duyệt (Xác nhận Hủy hoặc Từ chối) trên hệ thống:`
        : `Hệ thống EMS ghi nhận yêu cầu <strong>thay đổi lịch trình / đổi vé</strong> cho chuyến công tác <strong>#${esc(trip.code)}</strong> (<strong style="color:#f59e0b;">${esc(statusText)}</strong>). Vui lòng xem xét và phê duyệt trên hệ thống:`,
      approverLabel: "Đang chờ Bộ phận Hành chính xử lý",
      status: effectiveStatus,
      statusText,
      highlight: {
        title: isCancel ? "Lý do yêu cầu hủy chuyến" : "Lý do thay đổi lịch trình / đổi vé",
        reason: changeReq.reason,
        actorName: changeReq.requestedBy?.name || trip.requester?.name || "—",
        actorEmail: changeReq.requestedBy?.email || trip.requester?.email,
        time: changeReq.createdAt,
        tone: isCancel ? "red" : "orange",
      },
      extraHtml: scheduleCompareHtml + extraAlert,
      ctaLabel: "👉 Nhấn vào đây để Xem & Phê duyệt yêu cầu trên EMS Portal",
    });

    const ccRecipients = [
      trip.requester?.email,
      changeReq.requestedBy?.email,
      ...trip.participants.map((p: any) => p.businessEmail),
    ].filter(Boolean);

    await sendBtMail({
      trip,
      status: effectiveStatus,
      statusText,
      subject,
      bodyHtml,
      toList: [adminEmail],
      ccList: ccRecipients,
      keyBase: `change-req-${changeReq.id}`,
      meta,
    });
  }

    /**
     * 8. Email gửi thông tin vé máy bay dự kiến / tham khảo (Provisional Ticket)
     * Subject: [EMS - Công tác] ✈️ Thông tin vé dự kiến: {Tên chuyến đi}
     */
    export async function handleBusinessTripProvisionalTicket(
      jobData: {
        tripId: string;
        tripCode?: string;
        title?: string;
        senderName?: string;
        senderEmail?: string;
        note?: string | null;
        provisionalFlights?: Array<{
          itineraryId?: string | null;
          fromLocation?: string | null;
          toLocation?: string | null;
          ticketClass?: string | null;
          provisionalFlightNumber: string;
          provisionalDepartureTime: string;
          provisionalNote?: string | null;
        }>;
      },
      meta?: BtMailMeta
    ): Promise<void> {
      const trip = await loadTrip(jobData.tripId);
      if (!trip) {
        logger.warn({ tripId: jobData.tripId }, "[BT Email] Không tìm thấy chuyến công tác để gửi vé dự kiến");
        return;
      }

      const tripName = (trip.title || tripLabel(trip)).trim();
      const subject = `${SUBJECT_PREFIX} ✈️ Thông tin vé dự kiến: ${tripName}`;
      const adminEmail = getAdminRegionalEmail(trip.administrativeRegion || trip.departureRegion);

      const flights =
        trip.itineraries && trip.itineraries.length > 0
          ? trip.itineraries.map((it: any) => ({
            fromLocation: it.fromLocation,
            toLocation: it.toLocation,
            ticketClass: it.ticketClass || "ECONOMY",
            flightNumber: it.provisionalFlightNumber || it.flightNumber || "Đang cập nhật",
            departureTime: it.provisionalDepartureTime || it.departureTime,
            note: it.provisionalNote || it.note || "",
          }))
          : (jobData.provisionalFlights ?? []).map((f) => ({
            fromLocation: f.fromLocation || "—",
            toLocation: f.toLocation || "—",
            ticketClass: f.ticketClass || "ECONOMY",
            flightNumber: f.provisionalFlightNumber,
            departureTime: f.provisionalDepartureTime,
            note: f.provisionalNote || "",
          }));

      const flightRows = flights
        .map(
          (f, idx) => `
      <tr style="background:${idx % 2 === 0 ? "#fff" : "#F8FAFC"};border-bottom:1px solid #E2E8F0;">
        <td style="padding:10px 12px;font-size:13px;color:#1E293B;font-weight:700;">${esc(formatAirportName(f.fromLocation))} → ${esc(formatAirportName(f.toLocation))}</td>
        <td style="padding:10px 12px;font-size:13px;color:#0284C7;font-weight:700;">✈️ ${esc(f.flightNumber)}</td>
        <td style="padding:10px 12px;font-size:13px;color:#1E293B;font-weight:600;">${formatDate(f.departureTime)}</td>
        <td style="padding:10px 12px;font-size:13px;color:#475569;">${esc(TICKET_CLASS_LABEL[f.ticketClass] || f.ticketClass)}</td>
        <td style="padding:10px 12px;font-size:13px;color:#64748B;">${esc(f.note || "—")}</td>
      </tr>`
        )
        .join("");

      const provisionalSectionHtml = `
    <div style="margin:0 0 20px;padding:16px 18px;background:#F0F9FF;border:1px solid #38BDF8;border-left:6px solid #0284C7;border-radius:8px;">
      <div style="font-size:13px;font-weight:800;color:#0369A1;text-transform:uppercase;letter-spacing:0.4px;margin-bottom:6px;">
        ✈️ THÔNG BÁO VÉ MÁY BAY DỰ KIẾN (THAM KHẢO)
      </div>
      <div style="font-size:14px;color:#0F172A;line-height:1.6;font-weight:600;">
        Hành chính gửi thông tin vé máy bay dự kiến để anh/chị sắp xếp công việc. Vé sẽ được xuất chính thức sau khi yêu cầu công tác được phê duyệt cuối cùng.
      </div>
      ${jobData.note
          ? `<div style="margin-top:10px;padding-top:10px;border-top:1px dashed #BAE6FD;font-size:13px;color:#0369A1;">
              <strong>Ghi chú từ Hành chính:</strong> ${esc(jobData.note)}
            </div>`
          : ""
        }
    </div>

    <div style="${SECTION_TITLE}">🛫 Chi tiết chuyến bay dự kiến</div>
    <table width="100%" cellpadding="0" cellspacing="0" border="0" style="${TABLE_BOX}">
      <tr style="background:#F1F5F9;border-bottom:1px solid #CBD5E1;">
        <th align="left" ${TH}>Chặng bay</th>
        <th align="left" ${TH}>Mã chuyến bay dự kiến</th>
        <th align="left" ${TH}>Giờ khởi hành dự kiến</th>
        <th align="left" ${TH}>Hạng vé</th>
        <th align="left" ${TH}>Ghi chú</th>
      </tr>
      ${flightRows}
    </table>
  `;

      const senderLabel = jobData.senderName
        ? `${jobData.senderName}${jobData.senderEmail ? ` (${jobData.senderEmail})` : ""}`
        : adminEmail;

      const bodyHtml = `
    <p style="margin:0 0 6px;font-size:18px;font-weight:700;color:#16315E;">Kính gửi ${esc(trip.requester?.name || "Anh/Chị")},</p>
    <p style="margin:0 0 18px;font-size:14px;color:#475569;line-height:1.6;">
      Bộ phận Hành chính (${esc(senderLabel)}) vừa gửi thông tin <strong>vé máy bay dự kiến</strong> cho chuyến công tác <strong>#${esc(trip.code)} — ${esc(trip.title)}</strong>:
    </p>
    ${provisionalSectionHtml}
    ${renderGeneralInfo(trip, `Đang chờ duyệt (Cấp ${trip.currentStep}/${trip.totalSteps})`)}
    ${renderItineraryTable(trip)}
    ${renderTotalCostFooter(trip)}
    ${renderCta(trip.id)}
  `;

      const toList = [
        trip.requester?.email,
        ...trip.participants.map((p: any) => p.businessEmail),
      ].filter(Boolean);

      const ccList = [adminEmail, jobData.senderEmail].filter(Boolean);

      await sendBtMail({
        trip,
        status: "PROVISIONAL_TICKET",
        subject,
        bodyHtml,
        toList,
        ccList,
        keyBase: `provisional-${trip.id}`,
        meta,
      });
    }

    /**
     * 9. Email nộp bảng kê quyết toán chi phí công tác (To: Approver / Kế toán / Quản lý, CC: Người nộp & Requester)
     */
    export async function handleBusinessTripExpenseClaimSubmitted(
      jobData: {
        tripId: string;
        claimId: string;
        advanceAmount: number;
        totalActualAmount: number;
        netSettlementAmount: number;
      },
      meta?: BtMailMeta
    ): Promise<void> {
      const trip = await loadTrip(jobData.tripId);
      if (!trip) {
        logger.warn({ tripId: jobData.tripId }, "[BT Email] Không tìm thấy chuyến công tác để gửi mail quyết toán");
        return;
      }

      const claim = await prisma.businessTripExpenseClaim.findUnique({
        where: { id: jobData.claimId },
        include: { items: true, submittedBy: true },
      });

      if (!claim) {
        logger.warn({ claimId: jobData.claimId }, "[BT Email] Không tìm thấy bảng kê quyết toán");
        return;
      }

      const submitterName = claim.submittedBy?.name || trip.requester?.name || "Nhân viên";
      const tripName = (trip.title || trip.purpose || trip.code).trim();
      const subject = `${SUBJECT_PREFIX} 💰 Đề nghị duyệt quyết toán công tác phí: #${trip.code} - ${tripName} (${submitterName})`;

      const netDiff = Number(claim.netSettlementAmount);
      const diffLabel = netDiff > 0 ? "Công ty chi thêm" : netDiff < 0 ? "Nhân viên hoàn ứng" : "Khớp 100%";
      const diffColor = netDiff > 0 ? "#DC2626" : netDiff < 0 ? "#2563EB" : "#16A34A";

      const itemsRows = claim.items
        .map(
          (item, idx) => `
      <tr style="border-bottom:1px solid #E2E8F0;">
        <td style="padding:8px;font-size:13px;color:#334155;">${idx + 1}</td>
        <td style="padding:8px;font-size:13px;font-weight:600;color:#1E293B;">${esc(item.category)}</td>
        <td style="padding:8px;font-size:13px;text-align:right;font-weight:700;color:#0F172A;">${formatVND(item.amount)}</td>
        <td style="padding:8px;font-size:13px;color:#64748B;">${esc(item.invoiceNumber || "—")}</td>
        <td style="padding:8px;font-size:13px;color:#64748B;">${esc(item.note || "—")}</td>
      </tr>`
        )
        .join("");

      const bodyHtml = `
    <p style="margin:0 0 6px;font-size:18px;font-weight:700;color:#16315E;">Kính gửi Anh/Chị Quản lý & Kế toán,</p>
    <p style="margin:0 0 16px;font-size:14px;color:#475569;line-height:1.6;">
      Nhân viên <strong>${esc(submitterName)}</strong> vừa gửi bảng kê <strong>Quyết toán công tác phí</strong> cho chuyến công tác <strong>#${esc(trip.code)} — ${esc(trip.title)}</strong>.
    </p>

    <div style="background:#F8FAFC;border:1px solid #E2E8F0;border-radius:8px;padding:16px;margin-bottom:20px;">
      <table style="width:100%;border-collapse:collapse;font-size:14px;">
        <tr>
          <td style="padding:4px 0;color:#64748B;width:40%;">Tiền đã tạm ứng:</td>
          <td style="padding:4px 0;font-weight:700;color:#334155;">${formatVND(claim.advanceAmount)}</td>
        </tr>
        <tr>
          <td style="padding:4px 0;color:#64748B;">Tổng chi thực tế:</td>
          <td style="padding:4px 0;font-weight:700;color:#0F172A;">${formatVND(claim.totalActualAmount)}</td>
        </tr>
        <tr style="border-top:1px dashed #CBD5E1;">
          <td style="padding:8px 0 4px;font-weight:700;color:#1E293B;">Chênh lệch quyết toán:</td>
          <td style="padding:8px 0 4px;font-weight:800;font-size:15px;color:${diffColor};">
            ${formatVND(Math.abs(netDiff))} (${diffLabel})
          </td>
        </tr>
      </table>
    </div>

    <p style="margin:0 0 8px;font-size:14px;font-weight:700;color:#1E293B;">Chi tiết các khoản chi hóa đơn:</p>
    <table style="width:100%;border-collapse:collapse;margin-bottom:20px;">
      <thead>
        <tr style="background:#F1F5F9;border-bottom:1px solid #CBD5E1;">
          <th style="padding:8px;text-align:left;font-size:12px;color:#475569;">#</th>
          <th style="padding:8px;text-align:left;font-size:12px;color:#475569;">Khoản chi</th>
          <th style="padding:8px;text-align:right;font-size:12px;color:#475569;">Số tiền</th>
          <th style="padding:8px;text-align:left;font-size:12px;color:#475569;">Số HĐ</th>
          <th style="padding:8px;text-align:left;font-size:12px;color:#475569;">Ghi chú</th>
        </tr>
      </thead>
      <tbody>
        ${itemsRows || '<tr><td colspan="5" style="padding:8px;text-align:center;color:#94A3B8;">Chưa có chi tiết</td></tr>'}
      </tbody>
    </table>

    ${renderCta(trip.id)}
  `;

      const approvers = await resolveApprovers(trip, 1);
      const toList = approvers.emails.length > 0 ? approvers.emails : [trip.requester?.email];
      const ccList = [claim.submittedBy?.email, trip.requester?.email].filter(Boolean);

      await sendBtMail({
        trip,
        status: "EXPENSE_PENDING",
        subject,
        bodyHtml,
        toList,
        ccList,
        keyBase: `expense-submit-${claim.id}`,
        meta,
      });
    }

    /**
     * 10. Email thông báo kết quả duyệt quyết toán (To: Người nộp & Requester, CC: Approver)
     */
    export async function handleBusinessTripExpenseClaimReviewed(
      jobData: {
        tripId: string;
        claimId: string;
        action: string;
        rejectionReason?: string;
        totalActualAmount: number;
        netSettlementAmount: number;
      },
      meta?: BtMailMeta
    ): Promise<void> {
      const trip = await loadTrip(jobData.tripId);
      if (!trip) return;

      const claim = await prisma.businessTripExpenseClaim.findUnique({
        where: { id: jobData.claimId },
        include: { submittedBy: true, reviewedBy: true },
      });
      if (!claim) return;

      const reviewStatus: "APPROVED" | "PAID" | "REJECTED" =
        jobData.action === "PAY" || claim.status === "PAID"
          ? "PAID"
          : jobData.action === "APPROVE" || claim.status === "APPROVED"
            ? "APPROVED"
            : "REJECTED";

      const tripName = (trip.title || trip.purpose || trip.code).trim();
      const reviewerName = claim.reviewedBy?.name || "Người phụ trách";

      let statusBadge: BtMailStatus;
      let subject: string;
      let summaryHtml: string;

      switch (reviewStatus) {
        case "APPROVED":
          statusBadge = "EXPENSE_APPROVED";
          subject = `${SUBJECT_PREFIX} ✅ Đã duyệt quyết toán: #${trip.code} - ${tripName}`;
          summaryHtml = `Bảng kê quyết toán công tác phí cho chuyến đi <strong>#${esc(trip.code)} — ${esc(tripName)}</strong> đã được <strong>PHÊ DUYỆT</strong> bởi <strong>${esc(reviewerName)}</strong>. Hồ sơ đã chuyển sang bước chờ hoàn ứng / chi trả.`;
          break;

        case "PAID":
          statusBadge = "EXPENSE_PAID";
          subject = `${SUBJECT_PREFIX} 🎉 Đã hoàn tất chi trả / hoàn ứng: #${trip.code} - ${tripName}`;
          summaryHtml = `Bảng kê quyết toán công tác phí cho chuyến đi <strong>#${esc(trip.code)} — ${esc(tripName)}</strong> đã được <strong>XÁC NHẬN CHI TRẢ / HOÀN ỨNG</strong> thành công bởi <strong>${esc(reviewerName)}</strong>.`;
          break;

        case "REJECTED":
        default:
          statusBadge = "EXPENSE_REJECTED";
          subject = `${SUBJECT_PREFIX} ❌ Từ chối quyết toán: #${trip.code} - ${tripName}`;
          summaryHtml = `Bảng kê quyết toán công tác phí cho chuyến đi <strong>#${esc(trip.code)} — ${esc(tripName)}</strong> đã <strong>BỊ TỪ CHỐI</strong> bởi <strong>${esc(reviewerName)}</strong>.`;
          break;
      }

      const effectiveReason = claim.rejectionReason || jobData.rejectionReason;

      const bodyHtml = `
    <p style="margin:0 0 6px;font-size:18px;font-weight:700;color:#16315E;">Kính gửi ${esc(claim.submittedBy?.name || trip.requester?.name || "Anh/Chị")},</p>
    <p style="margin:0 0 16px;font-size:14px;color:#475569;line-height:1.6;">
      ${summaryHtml}
    </p>

    <div style="background:#F8FAFC;border:1px solid #E2E8F0;border-radius:8px;padding:16px;margin-bottom:20px;">
      <table style="width:100%;border-collapse:collapse;font-size:14px;">
        <tr>
          <td style="padding:4px 0;color:#64748B;width:40%;">Tổng chi thực tế:</td>
          <td style="padding:4px 0;font-weight:700;color:#0F172A;">${formatVND(claim.totalActualAmount)}</td>
        </tr>
        <tr>
          <td style="padding:4px 0;color:#64748B;">Chênh lệch thanh toán:</td>
          <td style="padding:4px 0;font-weight:800;color:#1E293B;">${formatVND(claim.netSettlementAmount)}</td>
        </tr>
        ${reviewStatus === "REJECTED" && effectiveReason
          ? `<tr>
                <td style="padding:6px 0;color:#DC2626;font-weight:700;">Lý do từ chối:</td>
                <td style="padding:6px 0;color:#DC2626;">${esc(effectiveReason)}</td>
               </tr>`
          : ""
        }
      </table>
    </div>

    ${renderCta(trip.id)}
  `;

      const toList = [claim.submittedBy?.email, trip.requester?.email].filter(Boolean);
      const ccList = [claim.reviewedBy?.email].filter(Boolean);

      await sendBtMail({
        trip,
        status: statusBadge,
        subject,
        bodyHtml,
        toList,
        ccList,
        keyBase: `expense-review-${claim.id}-${reviewStatus.toLowerCase()}`,
        meta,
      });
    }

    /**
     * 11. Email thông báo Hành chính đã đính kèm vé chính thức & hoàn tất Bước 4 (Phase 10)
     * Subject: [EMS - Công tác] 🎫 Đã có vé máy bay & chứng từ công tác: #{Mã đơn} - {Mục đích}
     */
    export async function handleBusinessTripAdminTicketUploaded(
      jobData: {
        tripId: string;
        tripCode?: string;
        title?: string;
        requesterEmail?: string;
        attachmentsCount?: number;
        comment?: string | null;
      },
      meta?: BtMailMeta
    ): Promise<void> {
      const trip = await loadTrip(jobData.tripId);
      if (!trip) return;

      const tripName = (trip.title || trip.purpose || trip.code).trim();
      const hasFlights = (trip.itineraries ?? []).length > 0;
      const subject = hasFlights
        ? `${SUBJECT_PREFIX} 🎫 Đã có vé máy bay & chứng từ công tác: #${trip.code} - ${tripName}`
        : `${SUBJECT_PREFIX} 🏨 Đã xác nhận lưu trú & dịch vụ công tác: #${trip.code} - ${tripName}`;
      const adminEmail = getAdminRegionalEmail(trip.administrativeRegion || trip.departureRegion);

      const attachments: Array<Record<string, any>> = Array.isArray((trip as any).adminAttachments)
        ? ((trip as any).adminAttachments as Array<Record<string, any>>)
        : [];

      const legLabel: Record<string, string> = {
        DEPARTURE: "🛫 Vé Chặng đi (Departure)",
        RETURN: "🛬 Vé Chặng về (Return)",
        GENERAL: "📎 Phiếu công tác / Chứng từ chung",
      };

      const attRows = attachments
        .map((att, idx) => {
          const rawUrl = String(att.fileUrl || "");
          const fullUrl = absoluteFileUrl(rawUrl, trip.id);
          const isDataUrl = rawUrl.startsWith("data:");
          return `
        <tr style="background:${idx % 2 === 0 ? "#fff" : "#F8FAFC"};border-bottom:1px solid #E2E8F0;">
          <td style="padding:10px 12px;font-size:13px;color:#16315E;font-weight:700;">${esc(legLabel[att.flightLeg] || "📎 Đính kèm")}</td>
          <td style="padding:10px 12px;font-size:13px;color:#1E293B;font-weight:600;">${esc(att.fileName || `Ve-cong-tac-${idx + 1}.pdf`)}</td>
          <td style="padding:10px 12px;font-size:12px;color:#64748B;">${esc(att.uploadedBy || "Hành chính")}</td>
          <td style="padding:10px 12px;font-size:13px;text-align:right;">
            ${isDataUrl
              ? `<a href="${FRONTEND_URL}/business-trip/${esc(trip.id)}" style="color:#0284C7;font-weight:700;text-decoration:underline;">Xem &amp; tải trên EMS Portal →</a>`
              : `<a href="${esc(fullUrl)}" target="_blank" style="color:#0284C7;font-weight:700;text-decoration:underline;">📥 Tải vé / Xem file</a>`
            }
          </td>
        </tr>
      `;
        })
        .join("");

      const attachmentsHtml = `
    ${
      attRows
        ? `<div style="${SECTION_TITLE}">🎫 Danh sách Vé máy bay &amp; Chứng từ đã đính kèm</div>
    <table width="100%" cellpadding="0" cellspacing="0" border="0" style="${TABLE_BOX}">
      <thead>
        <tr style="background:#F1F5F9;border-bottom:1px solid #CBD5E1;">
          <th align="left" ${TH}>Phân loại</th>
          <th align="left" ${TH}>Tên tệp đính kèm</th>
          <th align="left" ${TH}>Người tải lên</th>
          <th align="right" ${TH}>Tải về</th>
        </tr>
      </thead>
      <tbody>
        ${attRows}
      </tbody>
    </table>`
        : ""
    }
  `;

      const log = latestLog(trip, "CONFIRMED");
      const statusText = getBusinessTripStatusText("CONFIRMED");
      const bodyHtml = renderBody(trip, {
        greeting: `Kính gửi ${esc(trip.requester?.name || "Anh/Chị")} & Đoàn công tác,`,
        headline: hasFlights
          ? `Bộ phận Hành Chính đã hoàn tất đính kèm vé máy bay &amp; xác nhận dịch vụ cho chuyến công tác <strong>#${esc(trip.code)} — ${esc(tripName)}</strong> (<strong style="color:#10b981;">${esc(statusText)}</strong>).`
          : `Bộ phận Hành Chính đã hoàn tất xác nhận lưu trú &amp; dịch vụ cho chuyến công tác <strong>#${esc(trip.code)} — ${esc(tripName)}</strong> (<strong style="color:#10b981;">${esc(statusText)}</strong>).`,
        approverLabel: log ? `${log.actorName} (${log.actorEmail})` : "Hành Chính",
        status: "CONFIRMED",
        statusText,
        showItinerary: true,
        highlight: jobData.comment
          ? {
            title: "Ghi chú từ Bộ phận Hành chính",
            reason: jobData.comment,
            actorName: log?.actorName || "Bộ phận Hành chính",
            actorEmail: log?.actorEmail || adminEmail,
            time: log?.recordTime,
            tone: "green",
          }
          : undefined,
        extraHtml: attachmentsHtml,
      });

      const toList = extractUniquePassengerEmails(trip);
      const ccList = [adminEmail].filter(Boolean);

      await sendBtMail({
        trip,
        status: "CONFIRMED",
        statusText,
        subject,
        bodyHtml,
        toList,
        ccList,
        keyBase: `admin-ticket-uploaded-${trip.id}`,
        meta,
      });
    }

    /**
     * 12. Phase 12: Email thông báo yêu cầu Hủy chuyến (CANCEL_REQUESTED) hoặc Đổi lịch (RESCHEDULE_REQUESTED)
     * Gửi đến Quản lý & Hành chính với nút CTA: "👉 Nhấn vào đây để Xem & Phê duyệt yêu cầu trên EMS Portal"
     */
    export async function handleBusinessTripCancelOrRescheduleRequested(
      jobData: {
        tripId: string;
        changeId?: string;
        type: "CANCEL" | "RESCHEDULE";
        reason?: string;
        actorName?: string;
        actorEmail?: string;
        newDepartureTime?: string | null;
        newReturnTime?: string | null;
        statusText?: string;
        statusVi?: string;
      },
      meta?: BtMailMeta
    ): Promise<void> {
      if (jobData.changeId) {
        return handleBusinessTripChangeRequest(
          { tripId: jobData.tripId, changeId: jobData.changeId, statusText: jobData.statusText, statusVi: jobData.statusVi },
          meta
        );
      }

      const trip = await loadTrip(jobData.tripId);
      if (!trip) return;

      const isCancel = jobData.type === "CANCEL";
      const effectiveStatus = isCancel ? "CANCEL_REQUESTED" : "RESCHEDULE_REQUESTED";
      const statusText = jobData.statusText || jobData.statusVi || getBusinessTripStatusText(effectiveStatus);
      const reason =
        jobData.reason ||
        (isCancel ? (trip as any).cancelReason : (trip as any).rescheduleReason) ||
        "Thay đổi kế hoạch công tác";
      const subject = isCancel
        ? `${SUBJECT_PREFIX} 🚫 Yêu cầu hủy chuyến (${statusText}): ${trip.code} - ${tripLabel(trip)}`
        : `${SUBJECT_PREFIX} 🔄 Yêu cầu đổi vé / lịch trình (${statusText}): ${trip.code} - ${tripLabel(trip)}`;

      const adminEmail = getAdminRegionalEmail(trip.administrativeRegion || trip.departureRegion);

      const bodyHtml = renderBody(trip, {
        greeting: "Kính gửi Bộ phận Hành chính,",
        headline: isCancel
          ? `Người dùng vừa gửi yêu cầu <strong>Hủy chuyến công tác #${esc(trip.code)}</strong> (<strong style="color:#f59e0b;">${esc(statusText)}</strong>). Vui lòng xem xét và bấm nút Xác nhận Hủy hoặc Từ chối yêu cầu trên hệ thống:`
          : `Người dùng vừa gửi yêu cầu <strong>Đổi vé / Thay đổi lịch trình</strong> cho chuyến công tác <strong>#${esc(trip.code)}</strong> (<strong style="color:#f59e0b;">${esc(statusText)}</strong>). Vui lòng xem xét và phê duyệt trên hệ thống:`,
        approverLabel: "Đang chờ Bộ phận Hành chính xử lý",
        status: effectiveStatus,
        statusText,
        highlight: {
          title: isCancel ? "Lý do yêu cầu hủy chuyến" : "Lý do yêu cầu đổi vé / lịch trình",
          reason,
          actorName: jobData.actorName || trip.requester?.name || "—",
          actorEmail: jobData.actorEmail || trip.requester?.email,
          time: new Date(),
          tone: isCancel ? "red" : "orange",
        },
        ctaLabel: "👉 Nhấn vào đây để Xem & Phê duyệt yêu cầu trên EMS Portal",
      });

      await sendBtMail({
        trip,
        status: effectiveStatus,
        statusText,
        subject,
        bodyHtml,
        toList: [adminEmail],
        ccList: [trip.requester?.email, ...trip.participants.map((p: any) => p.businessEmail)].filter(Boolean),
        keyBase: `${isCancel ? "cancel" : "reschedule"}-requested-${trip.id}`,
        meta,
      });
    }

  /**
   * 13. Phase 12: Email thông báo kết quả Duyệt / Từ chối yêu cầu Hủy chuyến hoặc Đổi vé
   * Gửi lại cho Người tạo đơn và Đoàn công tác
   */
  export async function handleBusinessTripCancelOrRescheduleReviewed(
    jobData: {
      tripId: string;
      type: "CANCEL" | "RESCHEDULE";
      decision: "APPROVED" | "REJECTED";
      reason?: string | null;
      comment?: string | null;
      approverName?: string;
      approverEmail?: string;
      additionalCost?: number;
      statusText?: string;
      statusVi?: string;
    },
    meta?: BtMailMeta
  ): Promise<void> {
    const trip = await loadTrip(jobData.tripId);
    if (!trip) return;

    const isCancel = jobData.type === "CANCEL";
    const isApproved = jobData.decision === "APPROVED";
    const adminEmail = getAdminRegionalEmail(trip.administrativeRegion || trip.departureRegion);
    const approverLabel = jobData.approverName
      ? `${jobData.approverName}${jobData.approverEmail ? ` (${jobData.approverEmail})` : ""}`
      : (trip as any).actionApprovedBy || "Quản lý / Hành chính";

    let status: BtMailStatus;
    let subject: string;
    let headline: string;
    let highlightTitle: string;
    let tone: "red" | "orange" | "green" | "blue";

    if (isCancel && isApproved) {
      status = "CANCEL_APPROVED";
      subject = `${SUBJECT_PREFIX} 🚫 Đã phê duyệt Hủy chuyến công tác: #${trip.code} - ${tripLabel(trip)}`;
      headline = `Yêu cầu <strong>hủy chuyến công tác #${esc(trip.code)}</strong> đã được <strong>XÁC NHẬN (PHÊ DUYỆT HỦY)</strong> bởi <strong>${esc(approverLabel)}</strong>. Chuyến đi đã chuyển sang trạng thái Đã hủy chuyến.`;
      highlightTitle = "Xác nhận hủy chuyến công tác";
      tone = "red";
    } else if (isCancel && !isApproved) {
      status = "CANCEL_REJECTED";
      subject = `${SUBJECT_PREFIX} ❌ Từ chối yêu cầu Hủy chuyến: #${trip.code} - ${tripLabel(trip)}`;
      headline = `Yêu cầu <strong>hủy chuyến công tác #${esc(trip.code)}</strong> đã bị <strong>TỪ CHỐI</strong> bởi <strong>${esc(approverLabel)}</strong>. Chuyến công tác vẫn giữ nguyên trạng thái hoạt động trước đó.`;
      highlightTitle = "Lý do / Phản hồi từ chối hủy chuyến";
      tone = "orange";
    } else if (!isCancel && isApproved) {
      status = "RESCHEDULE_APPROVED";
      subject = `${SUBJECT_PREFIX} ✅ Đã phê duyệt Đổi vé / Lịch trình: #${trip.code} - ${tripLabel(trip)}`;
      headline = `Yêu cầu <strong>đổi vé / thay đổi lịch trình</strong> cho chuyến công tác <strong>#${esc(trip.code)}</strong> đã được <strong>PHÊ DUYỆT</strong> bởi <strong>${esc(approverLabel)}</strong>.`;
      highlightTitle = "Xác nhận thay đổi lịch trình / đổi vé";
      tone = "green";
    } else {
      status = "RESCHEDULE_REJECTED";
      subject = `${SUBJECT_PREFIX} ❌ Từ chối yêu cầu Đổi vé / Lịch trình: #${trip.code} - ${tripLabel(trip)}`;
      headline = `Yêu cầu <strong>đổi vé / thay đổi lịch trình</strong> cho chuyến công tác <strong>#${esc(trip.code)}</strong> đã bị <strong>TỪ CHỐI</strong> bởi <strong>${esc(approverLabel)}</strong>. Lịch trình cũ vẫn được giữ nguyên.`;
      highlightTitle = "Lý do / Phản hồi từ chối đổi lịch trình";
      tone = "red";
    }

    const statusText = jobData.statusText || jobData.statusVi || getBusinessTripStatusText(trip.status, trip.currentStep);
    const effectiveNote =
      jobData.comment ||
      jobData.reason ||
      (isCancel ? (trip as any).cancelReason : (trip as any).rescheduleReason) ||
      (isApproved ? "Đã phê duyệt theo đề xuất" : "Không phê duyệt thay đổi");

    const extraCostHtml =
      !isCancel && isApproved && Number(jobData.additionalCost) > 0
        ? `<div style="margin:12px 0;padding:12px 16px;background:#F0FDF4;border:1px solid #86EFAC;border-radius:8px;font-size:13px;color:#166534;">
           <strong>💰 Chi phí phát sinh đổi vé được ghi nhận:</strong> ${formatVND(jobData.additionalCost)}
         </div>`
        : "";

    const bodyHtml = renderBody(trip, {
      greeting: `Kính gửi ${esc(trip.requester?.name || "Anh/Chị")} & Đoàn công tác,`,
      headline,
      approverLabel,
      status: trip.status,
      currentStep: trip.currentStep,
      statusText,
      highlight: {
        title: highlightTitle,
        reason: effectiveNote,
        actorName: jobData.approverName || approverLabel,
        actorEmail: jobData.approverEmail,
        time: (trip as any).actionApprovedAt || new Date(),
        tone,
      },
      extraHtml: extraCostHtml,
    });

    const toList = [trip.requester?.email, ...trip.participants.map((p: any) => p.businessEmail)].filter(Boolean);
    const ccList = [adminEmail, jobData.approverEmail].filter(Boolean);

    await sendBtMail({
      trip,
      status,
      statusText: getBusinessTripStatusText(status, trip.currentStep),
      subject,
      bodyHtml,
      toList,
      ccList,
      keyBase: `${isCancel ? "cancel" : "reschedule"}-${isApproved ? "approved" : "rejected"}-${trip.id}`,
      meta,
    });
  }

  /**
   * 14. Post-Demo Part 1: Email thông báo đăng ký Nhà Công Vụ (PUBLIC_HOUSE)
   * Gửi thông báo tới 2 người phụ trách Nhà công vụ (ở local test mode, cả 2 địa chỉ trỏ về thanhdnd@coteccons.vn)
   */
  export async function handleBusinessTripPublicHouseNotify(
    jobData: {
      tripId: string;
      tripCode?: string;
      picEmails?: string[];
    },
    meta?: BtMailMeta
  ): Promise<void> {
    const trip = await loadTrip(jobData.tripId);
    if (!trip) return;

    const publicHouseStays = (trip.stays ?? []).filter(
      (s: any) => s.stayType === "PUBLIC_HOUSE" || s.stayType === "OFFICIAL_HOUSE"
    );
    if (publicHouseStays.length === 0) return;

    const picPair = getPublicHousePicEmails();
    const configuredRecipients = Array.isArray(jobData.picEmails) && jobData.picEmails.length > 0
      ? jobData.picEmails
      : picPair;

    const dates = getTripDates(trip);
    const subject = `${SUBJECT_PREFIX} 🏠 Thông báo đăng ký Nhà công vụ: #${trip.code} - ${tripLabel(trip)} (${dates.from} - ${dates.to})`;

    const participants: any[] = trip.participants ?? [];
    const stayRows = publicHouseStays
      .map(
        (st: any, idx: number) => `
      <tr style="background:${idx % 2 === 0 ? "#fff" : "#F8FAFC"};border-bottom:1px solid #E2E8F0;">
        <td style="padding:10px 12px;font-size:13px;color:#16315E;font-weight:700;">${esc(STAY_PROVINCE_LABELS[st.province] || st.province || "—")}</td>
        <td style="padding:10px 12px;font-size:13px;color:#1E293B;font-weight:600;">${esc(st.location)}<div style="margin-top:4px;font-size:12px;color:#64748B;font-weight:400;">👥 ${esc(passengersOfLegInline(st, participants))}</div></td>
        <td style="padding:10px 12px;font-size:13px;color:#1E293B;">${formatDateOnly(st.checkInDate)} → ${formatDateOnly(st.checkOutDate)} (${st.totalNights} đêm)</td>
        <td style="padding:10px 12px;font-size:13px;color:#64748B;">${esc(st.note || st.hotelPreferenceNote || "—")}</td>
      </tr>`
      )
      .join("");

    const publicHouseTableHtml = `
    <div style="${SECTION_TITLE}">🏠 Chi tiết nhu cầu lưu trú Nhà công vụ</div>
    <table width="100%" cellpadding="0" cellspacing="0" border="0" style="${TABLE_BOX}">
      <tr style="background:#F1F5F9;border-bottom:1px solid #CBD5E1;">
        <th align="left" ${TH}>Tỉnh/Thành</th>
        <th align="left" ${TH}>Địa điểm</th>
        <th align="left" ${TH}>Check-in → Check-out</th>
        <th align="left" ${TH}>Ghi chú</th>
      </tr>
      ${stayRows}
    </table>
  `;

    const bodyHtml = renderBody(trip, {
      greeting: "Kính gửi Bộ phận Phụ trách Nhà Công Vụ,",
      headline: `Hệ thống EMS ghi nhận yêu cầu bố trí <strong>Nhà công vụ</strong> cho đoàn công tác <strong>#${esc(trip.code)}</strong> của <strong>${esc(trip.requester?.name || trip.requester?.email || "Nhân viên")}</strong>.`,
      approverLabel: "Phụ trách Nhà công vụ (2 đầu mối)",
      showStays: false,
      extraHtml: publicHouseTableHtml,
    });

    await sendBtMail({
      trip,
      status: "PENDING",
      subject,
      bodyHtml,
      toList: configuredRecipients,
      ccList: [trip.requester?.email],
      keyBase: `public-house-notify-${trip.id}`,
      meta,
    });
  }

  /**
   * 15. Post-Demo Part 1: Email thông báo Đa hành khách (Multi-passenger notification)
   * Trích xuất toàn bộ email hành khách, loại bỏ trùng lặp bằng Set, và gửi thông báo (ở local gom về thanhdnd@coteccons.vn)
   */
  export async function handleBusinessTripMultiPassengersNotify(
    jobData: {
      tripId: string;
      event: "SUBMITTED" | "TICKET_ISSUED";
      passengerEmails?: string[];
    },
    meta?: BtMailMeta
  ): Promise<void> {
    const trip = await loadTrip(jobData.tripId);
    if (!trip) return;

    const uniqueEmails = Array.from(
      new Set(
        cleanEmailList([
          ...(jobData.passengerEmails ?? []),
          ...extractUniquePassengerEmails(trip),
        ])
      )
    );
    if (uniqueEmails.length === 0) return;

    const dates = getTripDates(trip);
    const isTicketIssued = jobData.event === "TICKET_ISSUED";
    const paxCount = (trip.participants ?? []).length || uniqueEmails.length;
    const currentStep = Number(trip.currentStep) > 0 ? Number(trip.currentStep) : 1;
    const mailStatus: BtMailStatus = isTicketIssued
      ? "CONFIRMED"
      : currentStep === 1
        ? "PENDING_MANAGER"
        : currentStep === 2
          ? "PENDING_BOD"
          : "PENDING_L3";
    const statusText = getBusinessTripStatusText(mailStatus, currentStep);
    const subject = isTicketIssued
      ? `${SUBJECT_PREFIX} 🎫 Thông báo xuất vé đoàn công tác (${paxCount} hành khách): #${trip.code} - ${tripLabel(trip)}`
      : `${SUBJECT_PREFIX} 👥 Thông báo đăng ký đoàn công tác (${paxCount} hành khách): #${trip.code} - ${tripLabel(trip)} (${dates.from} - ${dates.to})`;

    const bodyHtml = renderBody(trip, {
      greeting: "Kính gửi Quý Anh/Chị trong Đoàn công tác,",
      headline: isTicketIssued
        ? `Bộ phận Hành chính đã cập nhật thông tin vé máy bay và lưu trú cho đoàn công tác <strong>#${esc(trip.code)}</strong> (${paxCount} hành khách).`
        : `Anh/Chị vừa được đăng ký trong danh sách đoàn công tác <strong>#${esc(trip.code)}</strong> (${paxCount} hành khách) bởi <strong>${esc(trip.requester?.name || trip.requester?.email || "Người đề xuất")}</strong>.`,
      approverLabel: isTicketIssued ? "Hành Chính" : `Cấp duyệt ${currentStep}/${trip.totalSteps}`,
      status: mailStatus,
      currentStep,
      statusText,
      extraHtml: "",
    });

    await sendBtMail({
      trip,
      status: mailStatus,
      step: currentStep,
      statusText,
      subject,
      bodyHtml,
      toList: uniqueEmails,
      ccList: [trip.requester?.email],
      keyBase: `multi-passengers-${jobData.event.toLowerCase()}-${trip.id}`,
      meta,
    });
  }


