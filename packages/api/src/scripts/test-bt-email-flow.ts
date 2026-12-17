/**
 * AUTOMATED SEED & TEST SCRIPT: TOÀN BỘ LUỒNG EMAIL MODULE `businesstrip`
 * File: packages/api/src/scripts/test-bt-email-flow.ts
 *
 * NGUYÊN TẮC AN TOÀN:
 * - TUYỆT ĐỐI KHÔNG gửi email thật (intercept ở cả emailQueue.add, mailer.sendGenericNotification & assetEmail.sendEmail).
 * - Tắt Graph Calendar sync bằng cách xóa env GRAPH_* trong process.
 * - Chỉ dùng email giả *@test.local và dọn sạch 100% dữ liệu seed trong khối finally.
 * - Xuất file preview HTML vào /tmp/bt-mail-preview/ (hoặc C:\tmp\bt-mail-preview trên Windows).
 */

import dotenv from "dotenv";
import path from "path";
import fs from "fs";

// 1. Nạp biến môi trường DB (ưu tiên .env local 127.0.0.1 trước .env.dev)
dotenv.config({ path: path.resolve(__dirname, "../../.env") });
dotenv.config({ path: path.resolve(__dirname, "../../.env.dev") });
dotenv.config({ path: path.resolve(__dirname, "../../../../.env") });
dotenv.config({ path: path.resolve(__dirname, "../../../../.env.dev") });

// 2. Cấu hình môi trường test an toàn (dùng 100% email *@test.local, tắt test-mode override để bắt đúng To/CC thật)
process.env.BT_EMAIL_TEST_MODE = "false";
process.env.BT_EMAIL_TEST_RECIPIENT = "fallback@test.local";
process.env.BT_LEVEL3_APPROVER_EMAIL = "giamdoc.qtnnl@test.local";
process.env.BT_ADMIN_THY_EMAIL = "hanhchinh@test.local";
process.env.BT_ADMIN_EMAIL_NORTH = "hanhchinh.north@test.local";
process.env.BT_ADMIN_EMAIL_CENTRAL = "hanhchinh.central@test.local";
process.env.BT_ADMIN_EMAIL_SOUTHERN = "hanhchinh.south@test.local";
process.env.BT_PUBLIC_HOUSE_PIC_1 = "nhacongvu1@test.local";
process.env.BT_PUBLIC_HOUSE_PIC_2 = "nhacongvu2@test.local";
process.env.ALLOW_SELF_APPROVAL = "false";
process.env.FRONTEND_URL = "http://localhost:3033";

// Vô hiệu hóa mọi kênh outbound thật (PowerAutomate / Graph Calendar)
process.env.POWERAUTOMATE_EMAIL_URL = "";
process.env.GRAPH_TENANT_ID = "";
process.env.GRAPH_CLIENT_ID = "";
process.env.GRAPH_CLIENT_SECRET = "";
process.env.AZURE_AD_TENANT_ID = "";
process.env.AZURE_AD_CLIENT_ID = "";
process.env.AZURE_AD_CLIENT_SECRET = "";

// 3. Intercept tầng Mail Sender & BullMQ Queue TRƯỚC KHI chạy service
// eslint-disable-next-line @typescript-eslint/no-var-requires
const mailerMod = require("../lib/mailer");
// eslint-disable-next-line @typescript-eslint/no-var-requires
const assetEmailMod = require("../services/assetEmail");
// eslint-disable-next-line @typescript-eslint/no-var-requires
const queueMod = require("../lib/queue");
// eslint-disable-next-line @typescript-eslint/no-var-requires
const btEmailHelper = require("../workers/business-trip-email.helper");

export interface CapturedEmail {
  seq: number;
  caseId: string;
  actionLabel: string;
  event: string;
  jobId: string;
  to: string;
  cc: string[];
  subject: string;
  html: string;
  attachments?: unknown[];
  idempotencyKey?: string;
  previewFile?: string;
}

const capturedEmails: CapturedEmail[] = [];
const seenJobIds = new Set<string>();
let currentCaseId = "INIT";
let currentActionLabel = "INIT";
let currentEventName = "";
let currentJobId = "";
let emailSeq = 0;

const PREVIEW_DIR = path.resolve("/tmp/bt-mail-preview");

// Chặn cứng SMTP thực
assetEmailMod.sendEmail = async () => {
  throw new Error("SAFETY BLOCK: assetEmail.sendEmail MUST NOT be called during automated email test!");
};

// Mock sendGenericNotification để bắt toàn bộ payload email đã render
mailerMod.sendGenericNotification = async (opts: {
  to: string;
  subject: string;
  html: string;
  idempotencyKey?: string;
  cc?: string | string[] | null;
  attachments?: unknown[];
}) => {
  emailSeq += 1;
  const ccArr = Array.isArray(opts.cc)
    ? opts.cc.map((c) => String(c).trim().toLowerCase()).filter(Boolean)
    : typeof opts.cc === "string" && opts.cc.trim()
      ? opts.cc.split(",").map((c) => c.trim().toLowerCase()).filter(Boolean)
      : [];

  const safeAction = currentActionLabel
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9]+/g, "_")
    .replace(/^_|_$/g, "")
    .slice(0, 40);
  const fileName = `${String(emailSeq).padStart(2, "0")}_${currentCaseId}_${safeAction}_${currentEventName}.html`;
  const previewPath = path.join(PREVIEW_DIR, fileName);
  fs.mkdirSync(PREVIEW_DIR, { recursive: true });
  fs.writeFileSync(previewPath, opts.html, "utf8");

  capturedEmails.push({
    seq: emailSeq,
    caseId: currentCaseId,
    actionLabel: currentActionLabel,
    event: currentEventName,
    jobId: currentJobId,
    to: String(opts.to || "").trim().toLowerCase(),
    cc: ccArr,
    subject: opts.subject,
    html: opts.html,
    attachments: opts.attachments,
    idempotencyKey: opts.idempotencyKey,
    previewFile: previewPath,
  });
};

// Mock BullMQ emailQueue.add -> giả lập deduplication theo jobId và chạy trực tiếp handler worker
queueMod.emailQueue.add = async (
  name: string,
  data: any,
  opts?: { jobId?: string }
) => {
  const jobId = opts?.jobId || `${name}-${Date.now()}`;
  if (seenJobIds.has(jobId)) {
    // BullMQ deduplication: bỏ qua job trùng jobId
    return { id: jobId, deduplicated: true };
  }
  seenJobIds.add(jobId);

  const prevEvent = currentEventName;
  const prevJobId = currentJobId;
  currentEventName = name;
  currentJobId = jobId;
  const meta = { jobId, attempt: 0 };

  try {
    switch (name) {
      case "business_trip_approval_request":
      case "bt-approval-request":
        await btEmailHelper.handleBusinessTripApprovalRequest(data, meta);
        break;
      case "business_trip_admin_queue":
      case "bt-admin-queue":
        await btEmailHelper.handleBusinessTripAdminQueue(data, meta);
        break;
      case "business_trip_confirmed":
      case "bt-confirmed":
        await btEmailHelper.handleBusinessTripConfirmed(data, meta);
        break;
      case "business_trip_rejected":
      case "bt-rejected":
        await btEmailHelper.handleBusinessTripRejected(data, meta);
        break;
      case "business_trip_request_update":
      case "bt-request-update":
        await btEmailHelper.handleBusinessTripRequestUpdate(data, meta);
        break;
      case "business_trip_resubmitted":
      case "bt-resubmitted":
        await btEmailHelper.handleBusinessTripResubmitted(data, meta);
        break;
      case "business_trip_admin_ticket_uploaded":
      case "bt-admin-ticket-uploaded":
        await btEmailHelper.handleBusinessTripAdminTicketUploaded(data, meta);
        break;
      case "business_trip_public_house_notify":
      case "bt-public-house-notify":
        await btEmailHelper.handleBusinessTripPublicHouseNotify(data, meta);
        break;
      case "business_trip_multi_passengers_notify":
      case "bt-multi-passengers-notify":
        await btEmailHelper.handleBusinessTripMultiPassengersNotify(data, meta);
        break;
      default:
        throw new Error(`Unhandled BT email job in test harness: ${name}`);
    }
  } finally {
    currentEventName = prevEvent;
    currentJobId = prevJobId;
  }

  return { id: jobId };
};

// Import Prisma & Service SAU KHI đã monkey-patch
import { prisma } from "../lib/prisma";
import {
  createBusinessTrip,
  approveBusinessTrip,
  rejectBusinessTrip,
  requestUpdateBusinessTrip,
  resubmitBusinessTrip,
  updateItineraryFulfillment,
  updateStayFulfillment,
  confirmTripFulfillment,
  adminUploadTickets,
  CurrentUser,
} from "../services/business-trip.service";
import { createBusinessTripSchema, updateBusinessTripSchema } from "../validations/business-trip.validation";

// ─── Assertions & Negative Checks ─────────────────────────────────────────────
const FORBIDDEN_CASE_SENSITIVE = ["undefined", "null", "NaN", "Invalid Date"];
const FORBIDDEN_CASE_INSENSITIVE = [
  "Cost Center",
  "Đề xuất ban đầu",
  "KS mong muốn",
  "Loại phòng",
  "Tiêu chuẩn",
  "Miền Bắc",
  "Miền Trung",
  "Miền Nam",
  "Chị Hương",
  "Chị Thi",
  "Xe đưa đón",
];

function stripDataUris(html: string): string {
  return html.replace(/data:[a-zA-Z0-9/+.-]+;base64,[A-Za-z0-9+/=]+/g, "[DATA_URI]");
}

function htmlToVisibleText(html: string): string {
  return stripDataUris(html)
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#x27;|&#39;/gi, "'")
    .replace(/\s+/g, " ")
    .trim();
}

function checkNegativeTokens(email: CapturedEmail): string[] {
  const hits: string[] = [];
  const cleanedHtml = stripDataUris(email.html);
  const visibleText = htmlToVisibleText(email.html);
  const combinedForExact = `${email.subject}\n${visibleText}`;
  const combinedLower = `${email.subject}\n${cleanedHtml}`.toLowerCase();

  for (const tok of FORBIDDEN_CASE_SENSITIVE) {
    const re = new RegExp(`\\b${tok.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`);
    if (re.test(combinedForExact)) {
      hits.push(`Chứa "${tok}"`);
    }
  }
  for (const tok of FORBIDDEN_CASE_INSENSITIVE) {
    if (combinedLower.includes(tok.toLowerCase())) {
      hits.push(`Chứa "${tok}"`);
    }
  }
  return hits;
}

interface StepReport {
  caseId: string;
  action: string;
  emails: CapturedEmail[];
  recipientChecks: string[];
  contentChecks: string[];
  negativeChecks: string[];
  passed: boolean;
}

const stepReports: StepReport[] = [];

async function runStep(
  caseId: string,
  action: string,
  fn: () => Promise<void>,
  verify: (emails: CapturedEmail[]) => {
    recipientErrors: string[];
    contentErrors: string[];
  }
) {
  currentCaseId = caseId;
  currentActionLabel = action;
  const startIdx = capturedEmails.length;
  await fn();
  const stepEmails = capturedEmails.slice(startIdx);

  const { recipientErrors, contentErrors } = verify(stepEmails);
  const negativeErrors: string[] = [];
  for (const em of stepEmails) {
    const hits = checkNegativeTokens(em);
    if (hits.length > 0) {
      negativeErrors.push(`[${em.event}] ${hits.join(", ")}`);
    }
  }

  const passed =
    recipientErrors.length === 0 &&
    contentErrors.length === 0 &&
    negativeErrors.length === 0;

  stepReports.push({
    caseId,
    action,
    emails: stepEmails,
    recipientChecks: recipientErrors,
    contentChecks: contentErrors,
    negativeChecks: negativeErrors,
    passed,
  });
}

function setEquals(actual: string[], expected: string[]): boolean {
  const a = Array.from(new Set(actual.map((x) => x.toLowerCase().trim()))).sort();
  const b = Array.from(new Set(expected.map((x) => x.toLowerCase().trim()))).sort();
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

function formatRecipientsSummary(emails: CapturedEmail[]): string {
  if (emails.length === 0) return "0 mail";
  return (
    `${emails.length} mail: ` +
    emails
      .map(
        (e) =>
          `[${e.event}] To=${e.to}${e.cc.length ? ` | CC=${e.cc.join(",")}` : ""}`
      )
      .join(" ; ")
  );
}

// ─── Main Runner ──────────────────────────────────────────────────────────────
async function main() {
  const createdUserIds: string[] = [];
  const createdTripIds: string[] = [];

  // Dọn thư mục preview trước khi chạy
  if (fs.existsSync(PREVIEW_DIR)) {
    for (const f of fs.readdirSync(PREVIEW_DIR)) {
      if (f.endsWith(".html")) fs.unlinkSync(path.join(PREVIEW_DIR, f));
    }
  } else {
    fs.mkdirSync(PREVIEW_DIR, { recursive: true });
  }

  const runTag = Date.now().toString(36);

  async function createTestUser(opts: {
    email: string;
    name: string;
    role: "USER" | "ADMIN" | "AGENT" | "BOD" | "DEPT_ADMIN";
    extraRoles?: string[];
  }): Promise<CurrentUser> {
    // Đảm bảo không trùng email cũ nếu test trước bị gián đoạn
    const existing = await prisma.user.findUnique({ where: { email: opts.email } });
    if (existing) {
      await prisma.user.delete({ where: { id: existing.id } });
    }
    const u = await prisma.user.create({
      data: {
        email: opts.email,
        name: opts.name,
        passwordHash: "test-local-only-hash",
        role: opts.role as any,
        extraRoles: (opts.extraRoles ?? []).join(","),
      },
    });
    createdUserIds.push(u.id);
    return {
      id: u.id,
      email: u.email,
      name: u.name,
      role: u.role,
      extraRoles: opts.extraRoles ?? [],
    };
  }

  try {
    // ─── Tạo các User test (*@test.local) ─────────────────────────────────────
    const reqA = await createTestUser({
      email: `bt.req.a.${runTag}@test.local`,
      name: "Nguyễn Văn An (Chủ đơn A)",
      role: "USER",
    });
    const mgrA = await createTestUser({
      email: `bt.mgr.a.${runTag}@test.local`,
      name: "Trần Quản Lý A",
      role: "USER",
    });
    const bodA = await createTestUser({
      email: `bt.bod.a.${runTag}@test.local`,
      name: "Lê Giám Đốc A",
      role: "USER",
    });

    const reqB = await createTestUser({
      email: `bt.req.b.${runTag}@test.local`,
      name: "Võ Thị Minh (Chủ đơn B)",
      role: "USER",
    });
    const mgrB1 = await createTestUser({
      email: `bt.mgr.b1.${runTag}@test.local`,
      name: "Nguyễn Quản Lý B1",
      role: "USER",
    });
    const mgrB2 = await createTestUser({
      email: `bt.mgr.b2.${runTag}@test.local`,
      name: "Phạm Quản Lý B2",
      role: "USER",
    });
    const bodB1 = await createTestUser({
      email: `bt.bod.b1.${runTag}@test.local`,
      name: "Hoàng Trưởng Bộ Phận B1",
      role: "USER",
    });
    const bodB2 = await createTestUser({
      email: `bt.bod.b2.${runTag}@test.local`,
      name: "Đặng Trưởng Bộ Phận B2",
      role: "USER",
    });
    const l3User = await createTestUser({
      email: "giamdoc.qtnnl@test.local",
      name: "Giám Đốc QTNNL (Cấp 3)",
      role: "USER",
      extraRoles: ["LEVEL3_APPROVER"],
    });
    const hcUser = await createTestUser({
      email: "hanhchinh@test.local",
      name: "Chuyên viên Hành Chính",
      role: "AGENT",
      extraRoles: ["HC"],
    });

    const reqC = await createTestUser({
      email: `bt.req.c.${runTag}@test.local`,
      name: "Phạm Hoàng Nam (Chủ đơn C)",
      role: "USER",
    });
    const mgrC = await createTestUser({
      email: `bt.mgr.c.${runTag}@test.local`,
      name: "Bùi Quản Lý C",
      role: "USER",
    });
    const bodC = await createTestUser({
      email: `bt.bod.c.${runTag}@test.local`,
      name: "Đinh Trưởng Bộ Phận C",
      role: "USER",
    });

    // =========================================================================
    // CASE A — Trong nước, Chỉ Lưu trú (Nhà công vụ 0đ, itineraries = [])
    // =========================================================================
    let tripA: any;
    const caseATitle = "Công tác kiểm tra công trường Hà Nội (Chỉ Lưu trú)";
    const caseAPurpose = "Nghiệm thu kết cấu tầng 12 dự án Bắc Hà Nội";
    const caseAStayNote = "Ưu tiên phòng yên tĩnh gần cổng chính";

    await runStep(
      "CASE_A",
      "1. Tạo & Gửi duyệt",
      async () => {
        const parsed = createBusinessTripSchema.parse({
          title: caseATitle,
          purpose: caseAPurpose,
          departureRegion: "NORTH",
          administrativeRegion: "NORTH",
          isDraft: false,
          hasCarBooking: false,
          participants: [
            {
              fullName: "Nguyễn Văn An",
              businessEmail: reqA.email,
              phoneNumber: "0901112233",
              idCardNumber: "079090001122",
              cccdExpiryDate: "2032-12-31",
              lineManagerEmail: mgrA.email,
              deptHeadEmail: bodA.email,
            },
          ],
          itineraries: [],
          stays: [
            {
              stayType: "PUBLIC_HOUSE",
              province: "HN",
              location: "Tp. Hà Nội",
              checkInDate: "2026-12-10",
              checkOutDate: "2026-12-12",
              totalNights: 2,
              passengerEmails: [reqA.email],
              note: caseAStayNote,
            },
          ],
          carRequests: [],
        });
        tripA = await createBusinessTrip(parsed, reqA);
        createdTripIds.push(tripA.id);
      },
      (emails) => {
        const recipientErrors: string[] = [];
        const contentErrors: string[] = [];

        const approvalMail = emails.find((e) => e.event === "bt-approval-request");
        const pubHouseMail = emails.find((e) => e.event === "bt-public-house-notify");

        if (emails.length !== 2) {
          recipientErrors.push(
            `Kỳ vọng 2 mail (bt-approval-request + bt-public-house-notify), thực tế ${emails.length} (${emails.map((e) => e.event).join(", ")})`
          );
        }
        if (!approvalMail) {
          recipientErrors.push("Thiếu mail bt-approval-request gửi Cấp 1");
        } else {
          if (approvalMail.to !== mgrA.email) {
            recipientErrors.push(`bt-approval-request To sai: ${approvalMail.to} != ${mgrA.email}`);
          }
          if (!setEquals(approvalMail.cc, [reqA.email])) {
            recipientErrors.push(`bt-approval-request CC sai: [${approvalMail.cc.join(",")}] != [${reqA.email}]`);
          }
          const txt = htmlToVisibleText(approvalMail.html);
          if (!txt.includes(tripA.code)) contentErrors.push("Approval mail thiếu mã đơn");
          if (!txt.includes(caseAPurpose)) contentErrors.push("Approval mail thiếu mục đích");
          if (!txt.includes("Trong nước")) contentErrors.push("Approval mail thiếu Khu vực Trong nước");
          if (txt.includes("Lịch trình chuyến bay")) contentErrors.push("Approval mail render khối chặng bay khi itineraries=[]");
        }

        if (!pubHouseMail) {
          recipientErrors.push("Thiếu mail bt-public-house-notify");
        } else {
          const allRec = [pubHouseMail.to, ...pubHouseMail.cc];
          if (!setEquals(allRec, ["nhacongvu1@test.local", "nhacongvu2@test.local", reqA.email])) {
            recipientErrors.push(`bt-public-house-notify người nhận sai: [${allRec.join(",")}]`);
          }
          const txt = htmlToVisibleText(pubHouseMail.html);
          if (!/Tp\.\s?Hà Nội/.test(txt)) contentErrors.push("PublicHouse mail không hiển thị Tp. Hà Nội");
          if (/\bHN\b/.test(txt)) contentErrors.push("PublicHouse mail bị lộ mã tỉnh HN");
          if (!txt.includes(caseAStayNote)) contentErrors.push("PublicHouse mail thiếu ghi chú lưu trú");
          if (txt.includes("Lịch trình chuyến bay")) contentErrors.push("PublicHouse mail render khối chặng bay khi itineraries=[]");
        }

        return { recipientErrors, contentErrors };
      }
    );

    await runStep(
      "CASE_A",
      "2. Cấp 1 duyệt",
      async () => {
        await approveBusinessTrip(tripA.id, "Cấp 1 đồng ý", mgrA);
      },
      (emails) => {
        const recipientErrors: string[] = [];
        const contentErrors: string[] = [];
        if (emails.length !== 1 || emails[0].event !== "bt-approval-request") {
          recipientErrors.push(`Kỳ vọng 1 mail bt-approval-request, thực tế ${emails.length}`);
        } else {
          const em = emails[0];
          if (em.to !== bodA.email) recipientErrors.push(`To sai: ${em.to} != ${bodA.email}`);
          if (!setEquals(em.cc, [reqA.email])) recipientErrors.push(`CC sai: [${em.cc.join(",")}]`);
          const txt = htmlToVisibleText(em.html);
          if (!txt.includes("Chờ Cấp 2 BOD duyệt")) contentErrors.push("Thiếu trạng thái Chờ Cấp 2 BOD duyệt");
          if (txt.includes("Lịch trình chuyến bay")) contentErrors.push("Render khối chặng bay khi itineraries=[]");
        }
        return { recipientErrors, contentErrors };
      }
    );

    await runStep(
      "CASE_A",
      "3. Cấp 2 duyệt (nhảy thẳng PENDING_HC)",
      async () => {
        const updated = await approveBusinessTrip(tripA.id, "Cấp 2 đồng ý", bodA);
        if (updated.status !== "WAITING_FOR_ADMINISTRATIVE") {
          throw new Error(`Case A phải nhảy thẳng WAITING_FOR_ADMINISTRATIVE, thực tế: ${updated.status}`);
        }
      },
      (emails) => {
        const recipientErrors: string[] = [];
        const contentErrors: string[] = [];
        if (emails.length !== 1 || emails[0].event !== "bt-admin-queue") {
          recipientErrors.push(`Kỳ vọng 1 mail bt-admin-queue (bỏ qua Cấp 3), thực tế: ${emails.map((e) => e.event).join(",")}`);
        } else {
          const em = emails[0];
          if (em.to !== "hanhchinh@test.local") recipientErrors.push(`To sai: ${em.to} != hanhchinh@test.local`);
          if (!setEquals(em.cc, [reqA.email, bodA.email])) {
            recipientErrors.push(`CC sai: [${em.cc.join(",")}] != [${reqA.email}, ${bodA.email}]`);
          }
          const txt = htmlToVisibleText(em.html);
          if (!txt.includes("Chờ Hành chính xử lý")) contentErrors.push("Thiếu trạng thái PENDING_HC");
          if (txt.includes("Giám Đốc QTNNL")) contentErrors.push("Đơn nội địa không được nhắc Cấp 3 Giám Đốc QTNNL");
          if (txt.includes("Lịch trình chuyến bay")) contentErrors.push("Render khối chặng bay khi itineraries=[]");
        }
        return { recipientErrors, contentErrors };
      }
    );

    await runStep(
      "CASE_A",
      "4. HC xác nhận lưu trú & Hoàn tất (Nhà công vụ 0đ)",
      async () => {
        const stayId = tripA.stays[0].id;
        await updateStayFulfillment(
          tripA.id,
          stayId,
          {
            stayType: "PUBLIC_HOUSE",
            province: "HN",
            confirmedHotelName: "",
            bookingCode: "",
            actualCost: 0,
            adminNotes: "Đã bố trí Nhà công vụ Hà Nội",
          },
          hcUser
        );
        await confirmTripFulfillment(tripA.id, "Đã xác nhận Nhà công vụ Hà Nội", hcUser);
      },
      (emails) => {
        const recipientErrors: string[] = [];
        const contentErrors: string[] = [];
        if (emails.length !== 1 || emails[0].event !== "bt-confirmed") {
          recipientErrors.push(`Kỳ vọng 1 mail bt-confirmed, thực tế: ${emails.length} (${emails.map((e) => e.event).join(",")})`);
        } else {
          const em = emails[0];
          const allRec = [em.to, ...em.cc];
          if (!setEquals(allRec, [reqA.email])) {
            recipientErrors.push(`Người nhận sai: [${allRec.join(",")}] != [${reqA.email}]`);
          }
          const txt = htmlToVisibleText(em.html);
          if (!txt.includes(tripA.code)) contentErrors.push("Thiếu mã đơn");
          if (!txt.includes("Trong nước")) contentErrors.push("Thiếu Khu vực Trong nước");
          if (!txt.includes("Nguyễn Văn An")) contentErrors.push("Thiếu tên hành khách Nguyễn Văn An");
          if (txt.includes("Lịch trình & Vé máy bay đã xuất") || txt.includes("Lịch trình chuyến bay")) {
            contentErrors.push("Không được render bảng/khối vé máy bay khi itineraries=[]");
          }
          if (!/Tp\.\s?Hà Nội/.test(txt)) {
            contentErrors.push("Địa điểm không hiện Tp. Hà Nội");
          }
          if (/\bHN\b/.test(txt)) {
            contentErrors.push("Địa điểm bị lộ mã ngắn HN");
          }
          if (txt.includes("Mã đặt phòng")) {
            contentErrors.push("Không được hiển thị dòng Mã đặt phòng khi bookingCode rỗng");
          }
          if (!/0\s?đ|0đ|0 VNĐ/.test(txt)) {
            contentErrors.push("Không hiển thị chi phí 0đ cho Nhà công vụ");
          }
        }
        return { recipientErrors, contentErrors };
      }
    );

    // =========================================================================
    // CASE B — Nước ngoài, 2 hành khách đi 2 nơi khác nhau (Vé + KS + Phiếu CT)
    // =========================================================================
    let tripB: any;
    const caseBTitle = "Công tác ký kết đối tác Mỹ & Singapore";
    const caseBPurpose = "Làm việc kỹ thuật với nhà cung cấp tại Los Angeles và Singapore";
    const paxB1Email = `bt.pax.b1.${runTag}@test.local`;
    const paxB2Email = `bt.pax.b2.${runTag}@test.local`;
    const foreignFormRawUrl = "/uploads/bt-foreign-form-case-b.pdf";

    await runStep(
      "CASE_B",
      "1. Tạo & Gửi duyệt (Nước ngoài, 2 pax, 2 mgr)",
      async () => {
        const parsed = createBusinessTripSchema.parse({
          title: caseBTitle,
          purpose: caseBPurpose,
          departureRegion: "ABROAD",
          administrativeRegion: "ABROAD",
          foreignTripFormUrl: foreignFormRawUrl,
          isDraft: false,
          hasCarBooking: false,
          participants: [
            {
              fullName: "Trần Minh Quân",
              businessEmail: paxB1Email,
              phoneNumber: "0902223344",
              passportNumber: "C8881111",
              cccdExpiryDate: "2032-12-31",
              haveVisa: true,
              lineManagerEmail: mgrB1.email,
              deptHeadEmail: bodB1.email,
            },
            {
              fullName: "Lê Thu Hà",
              businessEmail: paxB2Email,
              phoneNumber: "0903334455",
              passportNumber: "C8882222",
              cccdExpiryDate: "2032-12-31",
              haveVisa: true,
              lineManagerEmail: mgrB2.email,
              deptHeadEmail: bodB2.email,
            },
          ],
          itineraries: [
            {
              transport: "FLIGHTS",
              ticketClass: "ECONOMY",
              fromLocation: "SGN",
              toLocation: "LAX",
              departureTime: "2026-12-15T08:30:00+07:00",
              isReturnTrip: false,
              passengerEmails: [paxB1Email],
            },
            {
              transport: "FLIGHTS",
              ticketClass: "ECONOMY",
              fromLocation: "SGN",
              toLocation: "SIN",
              departureTime: "2026-12-16T09:00:00+07:00",
              isReturnTrip: false,
              passengerEmails: [paxB2Email],
            },
          ],
          stays: [
            {
              stayType: "HOTEL",
              province: null,
              location: "Los Angeles, Mỹ",
              checkInDate: "2026-12-15",
              checkOutDate: "2026-12-19",
              totalNights: 4,
              passengerEmails: [paxB1Email],
            },
            {
              stayType: "HOTEL",
              province: null,
              location: "Singapore",
              checkInDate: "2026-12-16",
              checkOutDate: "2026-12-18",
              totalNights: 2,
              passengerEmails: [paxB2Email],
            },
          ],
          carRequests: [],
        });
        tripB = await createBusinessTrip(parsed, reqB);
        createdTripIds.push(tripB.id);
      },
      (emails) => {
        const recipientErrors: string[] = [];
        const contentErrors: string[] = [];

        const approvalMail = emails.find((e) => e.event === "bt-approval-request");
        const multiPaxMail = emails.find((e) => e.event === "bt-multi-passengers-notify");

        if (emails.length !== 2) {
          recipientErrors.push(`Kỳ vọng 2 mail (bt-approval-request + bt-multi-passengers-notify), thực tế ${emails.length}`);
        }
        if (!approvalMail) {
          recipientErrors.push("Thiếu bt-approval-request");
        } else {
          const allRec = [approvalMail.to, ...approvalMail.cc];
          if (!setEquals(allRec, [mgrB1.email, mgrB2.email, reqB.email])) {
            recipientErrors.push(
              `bt-approval-request thiếu unique lineManagerEmail: [${allRec.join(",")}] != [${mgrB1.email}, ${mgrB2.email}, ${reqB.email}]`
            );
          }
          const txt = htmlToVisibleText(approvalMail.html);
          if (!txt.includes("Nước ngoài")) contentErrors.push("Thiếu Khu vực Nước ngoài");
          if (!txt.includes("SGN") || !txt.includes("LAX") || !txt.includes("SIN")) {
            contentErrors.push("Thiếu đủ 2 chặng bay SGN->LAX và SGN->SIN");
          }
          if (!txt.includes("Trần Minh Quân") || !txt.includes("Lê Thu Hà")) {
            contentErrors.push("Thiếu tên 2 hành khách");
          }
          // Kiểm tra link Phiếu công tác KHÔNG trỏ trực tiếp /uploads/bt-*
          if (/href="[^"]*\/uploads\/bt-/i.test(approvalMail.html)) {
            contentErrors.push("Link Phiếu công tác vẫn trỏ thẳng vào /uploads/bt-* cũ!");
          }
          if (!approvalMail.html.includes(`/api/business-trips/${tripB.id}/files?url=`)) {
            contentErrors.push("Link Phiếu công tác không dùng endpoint bảo mật /api/business-trips/:id/files");
          }
        }
        if (!multiPaxMail) {
          recipientErrors.push("Thiếu bt-multi-passengers-notify");
        } else {
          const allRec = [multiPaxMail.to, ...multiPaxMail.cc];
          if (!setEquals(allRec, [paxB1Email, paxB2Email, reqB.email])) {
            recipientErrors.push(`bt-multi-passengers-notify sai người nhận: [${allRec.join(",")}]`);
          }
          if (!multiPaxMail.subject.includes("(2 hành khách)")) {
            contentErrors.push(`bt-multi-passengers-notify đếm sai số hành khách: "${multiPaxMail.subject}"`);
          }
        }
        return { recipientErrors, contentErrors };
      }
    );

    await runStep(
      "CASE_B",
      "2. Cấp 1 duyệt (gửi 2 unique deptHeadEmail)",
      async () => {
        await approveBusinessTrip(tripB.id, "Cấp 1 duyệt đoàn Nước ngoài", mgrB1);
      },
      (emails) => {
        const recipientErrors: string[] = [];
        const contentErrors: string[] = [];
        if (emails.length !== 1 || emails[0].event !== "bt-approval-request") {
          recipientErrors.push(`Kỳ vọng 1 mail bt-approval-request, thực tế ${emails.length}`);
        } else {
          const em = emails[0];
          const allRec = [em.to, ...em.cc];
          if (!setEquals(allRec, [bodB1.email, bodB2.email, reqB.email])) {
            recipientErrors.push(
              `Thiếu unique deptHeadEmail: [${allRec.join(",")}] != [${bodB1.email}, ${bodB2.email}, ${reqB.email}]`
            );
          }
          const txt = htmlToVisibleText(em.html);
          if (!txt.includes("Chờ Cấp 2 BOD duyệt")) contentErrors.push("Thiếu trạng thái Chờ Cấp 2 BOD duyệt");
        }
        return { recipientErrors, contentErrors };
      }
    );

    await runStep(
      "CASE_B",
      "3. Cấp 2 duyệt (chuyển Cấp 3 Giám Đốc QTNNL)",
      async () => {
        const updated = await approveBusinessTrip(tripB.id, "Cấp 2 duyệt đoàn Nước ngoài", bodB1);
        if (updated.status !== "WAITING_FOR_APPROVAL" || updated.currentStep !== 3) {
          throw new Error(`Case B sau Cấp 2 phải ở step 3 WAITING_FOR_APPROVAL, thực tế: ${updated.status} step ${updated.currentStep}`);
        }
      },
      (emails) => {
        const recipientErrors: string[] = [];
        const contentErrors: string[] = [];
        if (emails.length !== 1 || emails[0].event !== "bt-approval-request") {
          recipientErrors.push(`Kỳ vọng 1 mail bt-approval-request (Cấp 3), thực tế ${emails.length}`);
        } else {
          const em = emails[0];
          if (em.to !== "giamdoc.qtnnl@test.local") {
            recipientErrors.push(`Cấp 3 To sai: ${em.to} != giamdoc.qtnnl@test.local`);
          }
          if (!em.cc.includes(reqB.email)) {
            recipientErrors.push(`Cấp 3 CC thiếu requester: [${em.cc.join(",")}]`);
          }
          const txt = htmlToVisibleText(em.html);
          if (!txt.includes("Giám Đốc QTNNL")) contentErrors.push("Thiếu chức danh Giám Đốc QTNNL");
        }
        return { recipientErrors, contentErrors };
      }
    );

    await runStep(
      "CASE_B",
      "4. Cấp 3 (Giám Đốc QTNNL) duyệt (chuyển PENDING_HC)",
      async () => {
        const updated = await approveBusinessTrip(tripB.id, "Giám Đốc QTNNL phê duyệt", l3User);
        if (updated.status !== "WAITING_FOR_ADMINISTRATIVE") {
          throw new Error(`Case B sau Cấp 3 phải ở WAITING_FOR_ADMINISTRATIVE, thực tế: ${updated.status}`);
        }
      },
      (emails) => {
        const recipientErrors: string[] = [];
        const contentErrors: string[] = [];
        if (emails.length !== 1 || emails[0].event !== "bt-admin-queue") {
          recipientErrors.push(`Kỳ vọng 1 mail bt-admin-queue, thực tế ${emails.length}`);
        } else {
          const em = emails[0];
          if (em.to !== "hanhchinh@test.local") recipientErrors.push(`To sai: ${em.to}`);
          if (!setEquals(em.cc, [reqB.email, paxB1Email, paxB2Email, l3User.email])) {
            recipientErrors.push(`CC sai: [${em.cc.join(",")}]`);
          }
          const txt = htmlToVisibleText(em.html);
          if (!txt.includes("Cấp 3 Giám Đốc QTNNL đã duyệt")) {
            contentErrors.push("Thiếu ghi nhận Cấp 3 Giám Đốc QTNNL đã duyệt");
          }
          if (/href="[^"]*\/uploads\/bt-/i.test(em.html)) {
            contentErrors.push("Link Phiếu công tác trỏ trực tiếp /uploads/bt-* cũ");
          }
        }
        return { recipientErrors, contentErrors };
      }
    );

    await runStep(
      "CASE_B",
      "5. HC nhập giá vé + 2 phòng KS & Hoàn tất",
      async () => {
        const leg1 = tripB.itineraries.find((i: any) => i.toLocation === "LAX");
        const leg2 = tripB.itineraries.find((i: any) => i.toLocation === "SIN");
        const stay1 = tripB.stays.find((s: any) => s.location.includes("Los Angeles"));
        const stay2 = tripB.stays.find((s: any) => s.location.includes("Singapore"));

        await updateItineraryFulfillment(
          tripB.id,
          leg1.id,
          {
            bookingCode: "PNRUSA01",
            flightNumber: "VN98",
            ticketPrice: 28500000,
            ticketFileUrl: "/uploads/bt-ticket-usa.pdf",
          },
          hcUser
        );
        await updateItineraryFulfillment(
          tripB.id,
          leg2.id,
          {
            bookingCode: "PNRSIN02",
            flightNumber: "SQ177",
            ticketPrice: 7500000,
            ticketFileUrl: "/uploads/bt-ticket-sin.pdf",
          },
          hcUser
        );
        await updateStayFulfillment(
          tripB.id,
          stay1.id,
          {
            stayType: "HOTEL",
            confirmedHotelName: "Hilton Los Angeles Airport",
            bookingCode: "HTL-LAX-8899",
            actualCost: 12000000,
          },
          hcUser
        );
        await updateStayFulfillment(
          tripB.id,
          stay2.id,
          {
            stayType: "HOTEL",
            confirmedHotelName: "Marina Bay Sands Singapore",
            bookingCode: "HTL-SIN-7766",
            actualCost: 9000000,
          },
          hcUser
        );
        await confirmTripFulfillment(tripB.id, "Đã xuất đủ vé và đặt phòng cho 2 điểm", hcUser);
      },
      (emails) => {
        const recipientErrors: string[] = [];
        const contentErrors: string[] = [];
        if (emails.length !== 1 || emails[0].event !== "bt-confirmed") {
          recipientErrors.push(`Kỳ vọng 1 mail bt-confirmed, thực tế ${emails.length}`);
        } else {
          const em = emails[0];
          const allRec = [em.to, ...em.cc];
          if (!setEquals(allRec, [reqB.email, paxB1Email, paxB2Email])) {
            recipientErrors.push(
              `Người nhận CONFIRMED sai: [${allRec.join(",")}] != [${reqB.email}, ${paxB1Email}, ${paxB2Email}]`
            );
          }
          const html = em.html;
          const txt = htmlToVisibleText(html);

          // 2 chặng bay
          if (!txt.includes("PNRUSA01") || !txt.includes("PNRSIN02")) {
            contentErrors.push("Thiếu PNR của 2 chặng bay");
          }
          if (!txt.includes("Los Angeles") || !txt.includes("Singapore")) {
            contentErrors.push("Thiếu thông tin điểm đến Mỹ / Singapore");
          }

          // 2 điểm lưu trú kèm ĐÚNG tên hành khách ở từng dòng <tr>
          const stayRow1Match = html.match(/Hilton Los Angeles Airport[\s\S]*?<\/tr>/);
          const stayRow2Match = html.match(/Marina Bay Sands Singapore[\s\S]*?<\/tr>/);
          if (!stayRow1Match) {
            contentErrors.push("Thiếu dòng khách sạn Hilton Los Angeles Airport");
          } else {
            const r1 = htmlToVisibleText(stayRow1Match[0]);
            if (!r1.includes("Trần Minh Quân") || r1.includes("Lê Thu Hà")) {
              contentErrors.push(`Stay 1 gán sai hành khách: "${r1}"`);
            }
            if (!r1.includes("HTL-LAX-8899")) {
              contentErrors.push("Stay 1 thiếu bookingCode HTL-LAX-8899");
            }
          }
          if (!stayRow2Match) {
            contentErrors.push("Thiếu dòng khách sạn Marina Bay Sands Singapore");
          } else {
            const r2 = htmlToVisibleText(stayRow2Match[0]);
            if (!r2.includes("Lê Thu Hà") || r2.includes("Trần Minh Quân")) {
              contentErrors.push(`Stay 2 gán sai hành khách: "${r2}"`);
            }
            if (!r2.includes("HTL-SIN-7766")) {
              contentErrors.push("Stay 2 thiếu bookingCode HTL-SIN-7766");
            }
          }

          // Tổng kinh phí = 28.500.000 + 7.500.000 + 12.000.000 + 9.000.000 = 57.000.000
          if (!txt.includes("57.000.000")) {
            contentErrors.push("Tổng Kinh Phí không khớp 57.000.000 (sum vé + sum phòng)");
          }

          // Link Phiếu công tác & Link vé không trỏ /uploads/bt-*
          if (/href="[^"]*\/uploads\/bt-/i.test(html)) {
            contentErrors.push("Email CONFIRMED có link trỏ trực tiếp /uploads/bt-* cũ");
          }
          if (!html.includes(`/api/business-trips/${tripB.id}/files?url=`)) {
            contentErrors.push("Email CONFIRMED thiếu link bảo mật Phiếu công tác / vé");
          }
        }
        return { recipientErrors, contentErrors };
      }
    );

    await runStep(
      "CASE_B",
      "6. Chặn cập nhật lại sau CONFIRMED (0 mail trùng)",
      async () => {
        let blockedConfirm = false;
        let blockedUpload = false;
        let blockedStay = false;
        let blockedItinerary = false;

        try {
          await confirmTripFulfillment(tripB.id, "Thử xác nhận lại", hcUser);
        } catch {
          blockedConfirm = true;
        }
        try {
          await adminUploadTickets(
            tripB.id,
            {
              attachments: [
                {
                  fileName: "dup-ticket.pdf",
                  fileUrl: "/uploads/bt-dup.pdf",
                  flightLeg: "DEPARTURE",
                },
              ],
              submitComplete: true,
            },
            hcUser
          );
        } catch {
          blockedUpload = true;
        }
        try {
          await updateStayFulfillment(tripB.id, tripB.stays[0].id, { actualCost: 99999999 }, hcUser);
        } catch {
          blockedStay = true;
        }
        try {
          await updateItineraryFulfillment(tripB.id, tripB.itineraries[0].id, { ticketPrice: 99999999 }, hcUser);
        } catch {
          blockedItinerary = true;
        }

        if (!blockedConfirm || !blockedUpload || !blockedStay || !blockedItinerary) {
          throw new Error(
            `Không chặn đủ thao tác sau CONFIRMED: confirm=${blockedConfirm}, upload=${blockedUpload}, stay=${blockedStay}, it=${blockedItinerary}`
          );
        }
      },
      (emails) => {
        const recipientErrors: string[] = [];
        const contentErrors: string[] = [];
        if (emails.length !== 0) {
          recipientErrors.push(`Bị bắn trùng ${emails.length} email sau khi đã CONFIRMED!`);
        }
        return { recipientErrors, contentErrors };
      }
    );

    // =========================================================================
    // CASE C — Trong nước, 2 hành khách ở chung 1 Khách sạn + Từ chối & Gửi lại
    // =========================================================================
    let tripC: any;
    const paxC1Email = reqC.email;
    const paxC2Email = `bt.pax.c2.${runTag}@test.local`;
    const caseCTitleInit = "Công tác khảo sát công trường Đà Nẵng (Bản 1)";
    const caseCPurposeInit = "Khảo sát hiện trạng hạ tầng dự án Đà Nẵng";
    const rejectReason = "Lịch trình dự kiến trùng ngày họp giao ban tháng, đề nghị dời sang tuần sau";
    const caseCTitleEdited = "Công tác khảo sát công trường Đà Nẵng (Đã điều chỉnh lịch)";
    const caseCPurposeEdited = "Khảo sát hiện trạng hạ tầng dự án Đà Nẵng - Lịch mới tuần 3";
    const reqUpdateReason = "Vui lòng bổ sung chi tiết mục đích làm việc với Ban QLDA";
    const caseCPurposeFinal = "Khảo sát hạ tầng & họp Ban QLDA Đà Nẵng (Đã bổ sung đầy đủ)";

    await runStep(
      "CASE_C",
      "1. Tạo & Gửi duyệt (2 pax ở chung 1 KS)",
      async () => {
        const parsed = createBusinessTripSchema.parse({
          title: caseCTitleInit,
          purpose: caseCPurposeInit,
          departureRegion: "CENTRAL",
          administrativeRegion: "CENTRAL",
          isDraft: false,
          hasCarBooking: false,
          participants: [
            {
              fullName: "Phạm Hoàng Nam",
              businessEmail: paxC1Email,
              phoneNumber: "0904445566",
              idCardNumber: "079091003344",
              cccdExpiryDate: "2032-12-31",
              lineManagerEmail: mgrC.email,
              deptHeadEmail: bodC.email,
            },
            {
              fullName: "Đỗ Thị Lan",
              businessEmail: paxC2Email,
              phoneNumber: "0905556677",
              idCardNumber: "079092004455",
              cccdExpiryDate: "2032-12-31",
              lineManagerEmail: mgrC.email,
              deptHeadEmail: bodC.email,
            },
          ],
          itineraries: [
            {
              transport: "FLIGHTS",
              ticketClass: "ECONOMY",
              fromLocation: "SGN",
              toLocation: "DAD",
              departureTime: "2026-12-10T07:00:00+07:00",
              isReturnTrip: false,
              passengerEmails: [paxC1Email, paxC2Email],
            },
          ],
          stays: [
            {
              stayType: "HOTEL",
              province: null,
              location: "Tp. Đà Nẵng",
              hotelName: "Novotel Danang Premier",
              checkInDate: "2026-12-10",
              checkOutDate: "2026-12-14",
              totalNights: 4,
              passengerEmails: [paxC1Email, paxC2Email],
            },
          ],
          carRequests: [],
        });
        tripC = await createBusinessTrip(parsed, reqC);
        createdTripIds.push(tripC.id);
      },
      (emails) => {
        const recipientErrors: string[] = [];
        const contentErrors: string[] = [];
        if (emails.length !== 2) {
          recipientErrors.push(`Kỳ vọng 2 mail (bt-approval-request + bt-multi-passengers-notify), thực tế ${emails.length}`);
        }
        const appMail = emails.find((e) => e.event === "bt-approval-request");
        if (!appMail) {
          recipientErrors.push("Thiếu bt-approval-request");
        } else {
          if (appMail.to !== mgrC.email) recipientErrors.push(`To sai: ${appMail.to}`);
          const txt = htmlToVisibleText(appMail.html);
          if (!txt.includes("Phạm Hoàng Nam") || !txt.includes("Đỗ Thị Lan")) {
            contentErrors.push("Thiếu tên 2 hành khách");
          }
          if (!txt.includes("Trong nước")) contentErrors.push("Thiếu Khu vực Trong nước");
        }
        return { recipientErrors, contentErrors };
      }
    );

    await runStep(
      "CASE_C",
      "2. Cấp 1 Từ chối (REJECTED)",
      async () => {
        await rejectBusinessTrip(tripC.id, rejectReason, mgrC);
      },
      (emails) => {
        const recipientErrors: string[] = [];
        const contentErrors: string[] = [];
        if (emails.length !== 1 || emails[0].event !== "bt-rejected") {
          recipientErrors.push(`Kỳ vọng 1 mail bt-rejected, thực tế ${emails.length}`);
        } else {
          const em = emails[0];
          const allRec = [em.to, ...em.cc];
          if (!setEquals(allRec, [paxC1Email, paxC2Email])) {
            recipientErrors.push(`Người nhận bt-rejected sai: [${allRec.join(",")}]`);
          }
          const txt = htmlToVisibleText(em.html);
          if (!txt.includes(rejectReason)) contentErrors.push("Mail Từ chối không hiển thị đúng lý do");
        }
        return { recipientErrors, contentErrors };
      }
    );

    await runStep(
      "CASE_C",
      "3. Chủ đơn Chỉnh sửa & Resubmit từ REJECTED",
      async () => {
        const parsed = updateBusinessTripSchema.parse({
          title: caseCTitleEdited,
          purpose: caseCPurposeEdited,
          departureRegion: "CENTRAL",
          administrativeRegion: "CENTRAL",
          isDraft: false,
          hasCarBooking: false,
          participants: [
            {
              fullName: "Phạm Hoàng Nam",
              businessEmail: paxC1Email,
              phoneNumber: "0904445566",
              idCardNumber: "079091003344",
              cccdExpiryDate: "2032-12-31",
              lineManagerEmail: mgrC.email,
              deptHeadEmail: bodC.email,
            },
            {
              fullName: "Đỗ Thị Lan",
              businessEmail: paxC2Email,
              phoneNumber: "0905556677",
              idCardNumber: "079092004455",
              cccdExpiryDate: "2032-12-31",
              lineManagerEmail: mgrC.email,
              deptHeadEmail: bodC.email,
            },
          ],
          itineraries: [
            {
              transport: "FLIGHTS",
              ticketClass: "ECONOMY",
              fromLocation: "SGN",
              toLocation: "DAD",
              departureTime: "2026-12-17T07:00:00+07:00",
              isReturnTrip: false,
              passengerEmails: [paxC1Email, paxC2Email],
            },
          ],
          stays: [
            {
              stayType: "HOTEL",
              province: null,
              location: "Tp. Đà Nẵng",
              hotelName: "Novotel Danang Premier",
              checkInDate: "2026-12-17",
              checkOutDate: "2026-12-21",
              totalNights: 4,
              passengerEmails: [paxC1Email, paxC2Email],
            },
          ],
          carRequests: [],
        });
        await resubmitBusinessTrip(tripC.id, parsed, reqC);
      },
      (emails) => {
        const recipientErrors: string[] = [];
        const contentErrors: string[] = [];
        const appMail = emails.find((e) => e.event === "bt-approval-request");
        if (!appMail) {
          recipientErrors.push(`Thiếu bt-approval-request gửi lại Cấp 1 (thực tế: ${emails.map((e) => e.event).join(",")})`);
        } else {
          if (appMail.to !== mgrC.email) recipientErrors.push(`Resubmit không gửi đúng Cấp 1: ${appMail.to} != ${mgrC.email}`);
          const txt = htmlToVisibleText(appMail.html);
          if (!txt.includes(caseCPurposeEdited)) contentErrors.push("Mail Resubmit không chứa dữ liệu mới sau khi sửa");
          if (!txt.includes("Chờ Cấp 1 Manager duyệt")) contentErrors.push("Mail Resubmit không ở trạng thái Cấp 1");
        }
        return { recipientErrors, contentErrors };
      }
    );

    await runStep(
      "CASE_C",
      "4. Cấp 1 duyệt lại",
      async () => {
        await approveBusinessTrip(tripC.id, "Cấp 1 duyệt lại sau khi dời lịch", mgrC);
      },
      (emails) => {
        const recipientErrors: string[] = [];
        const contentErrors: string[] = [];
        if (emails.length !== 1 || emails[0].event !== "bt-approval-request") {
          recipientErrors.push(`Kỳ vọng 1 mail bt-approval-request (Cấp 2), thực tế ${emails.length}`);
        } else {
          const em = emails[0];
          if (em.to !== bodC.email) recipientErrors.push(`To sai: ${em.to} != ${bodC.email}`);
          const txt = htmlToVisibleText(em.html);
          if (!txt.includes("Chờ Cấp 2 BOD duyệt")) contentErrors.push("Thiếu trạng thái Chờ Cấp 2 BOD duyệt");
        }
        return { recipientErrors, contentErrors };
      }
    );

    await runStep(
      "CASE_C",
      "5. Cấp 2 Yêu cầu chỉnh sửa (REQUEST_UPDATE)",
      async () => {
        await requestUpdateBusinessTrip(tripC.id, reqUpdateReason, bodC);
      },
      (emails) => {
        const recipientErrors: string[] = [];
        const contentErrors: string[] = [];
        if (emails.length !== 1 || emails[0].event !== "bt-request-update") {
          recipientErrors.push(`Kỳ vọng 1 mail bt-request-update, thực tế ${emails.length}`);
        } else {
          const em = emails[0];
          if (em.to !== reqC.email) recipientErrors.push(`To sai: ${em.to} != ${reqC.email}`);
          const txt = htmlToVisibleText(em.html);
          if (!txt.includes(reqUpdateReason)) contentErrors.push("Mail Yêu cầu sửa không hiện đúng lý do");
        }
        return { recipientErrors, contentErrors };
      }
    );

    await runStep(
      "CASE_C",
      "6. Chủ đơn Gửi lại sau REQUEST_UPDATE",
      async () => {
        const parsed = updateBusinessTripSchema.parse({
          title: caseCTitleEdited,
          purpose: caseCPurposeFinal,
          departureRegion: "CENTRAL",
          administrativeRegion: "CENTRAL",
          isDraft: false,
          hasCarBooking: false,
          note: "Đã bổ sung chi tiết mục đích họp Ban QLDA",
        });
        await resubmitBusinessTrip(tripC.id, parsed, reqC);
      },
      (emails) => {
        const recipientErrors: string[] = [];
        const contentErrors: string[] = [];
        const resubMail = emails.find((e) => e.event === "bt-resubmitted");
        if (!resubMail) {
          recipientErrors.push(`Thiếu bt-resubmitted (thực tế: ${emails.map((e) => e.event).join(",")})`);
        } else {
          if (resubMail.to !== bodC.email) {
            recipientErrors.push(`bt-resubmitted To sai: ${resubMail.to} != ${bodC.email}`);
          }
          const txt = htmlToVisibleText(resubMail.html);
          if (!txt.includes(caseCPurposeFinal)) {
            contentErrors.push("Mail Resubmitted không hiện mục đích mới sau khi bổ sung");
          }
          if (!txt.includes(reqUpdateReason)) {
            contentErrors.push("Mail Resubmitted không nhắc lại lý do yêu cầu sửa trước đó");
          }
        }
        return { recipientErrors, contentErrors };
      }
    );

    // Bonus check cho Case C: duyệt Cấp 2 + HC hoàn tất để kiểm tra hiển thị 2 hành khách ở chung 1 Khách sạn trên mail CONFIRMED!
    await runStep(
      "CASE_C",
      "7. Cấp 2 duyệt + HC hoàn tất (Verify 2 pax chung 1 KS)",
      async () => {
        await approveBusinessTrip(tripC.id, "Cấp 2 đồng ý sau bổ sung", bodC);
        const latestC = await prisma.businessTripRequest.findUnique({
          where: { id: tripC.id },
          include: { stays: true, itineraries: true },
        });
        await updateStayFulfillment(
          tripC.id,
          latestC!.stays[0].id,
          {
            stayType: "HOTEL",
            confirmedHotelName: "Novotel Danang Premier",
            bookingCode: "HTL-DAD-2026",
            actualCost: 8400000,
          },
          hcUser
        );
        await confirmTripFulfillment(tripC.id, "Đã xác nhận phòng chung cho 2 hành khách", hcUser);
      },
      (emails) => {
        const recipientErrors: string[] = [];
        const contentErrors: string[] = [];
        const confMail = emails.find((e) => e.event === "bt-confirmed");
        if (!confMail) {
          recipientErrors.push("Thiếu bt-confirmed");
        } else {
          const stayRowMatch = confMail.html.match(/Novotel Danang Premier[\s\S]*?<\/tr>/);
          if (!stayRowMatch) {
            contentErrors.push("Thiếu dòng khách sạn Novotel Danang Premier");
          } else {
            const rowTxt = htmlToVisibleText(stayRowMatch[0]);
            if (!rowTxt.includes("Phạm Hoàng Nam") || !rowTxt.includes("Đỗ Thị Lan")) {
              contentErrors.push(`Dòng khách sạn chung thiếu tên 2 hành khách: "${rowTxt}"`);
            }
            if (!rowTxt.includes("HTL-DAD-2026")) {
              contentErrors.push("Thiếu bookingCode HTL-DAD-2026");
            }
          }
        }
        return { recipientErrors, contentErrors };
      }
    );

    // ─── In báo cáo chi tiết ──────────────────────────────────────────────────
    console.log("\n================================================================================");
    console.log("KẾT QUẢ KIỂM THỬ TỰ ĐỘNG LUỒNG EMAIL MODULE BUSINESS TRIP");
    console.log("================================================================================\n");

    let failCount = 0;
    for (const r of stepReports) {
      if (!r.passed) failCount += 1;
      console.log(
        `[${r.passed ? "PASS" : "FAIL"}] ${r.caseId} | ${r.action}`
      );
      console.log(`   -> Emails: ${formatRecipientsSummary(r.emails)}`);
      for (const em of r.emails) {
        console.log(`      • (${em.seq}) [${em.event}] jobId=${em.jobId} | Subject: ${em.subject}`);
        console.log(`        Preview: ${em.previewFile}`);
      }
      if (r.recipientChecks.length) {
        console.log(`   ❌ Recipient/Trigger: ${r.recipientChecks.join(" ; ")}`);
      }
      if (r.contentChecks.length) {
        console.log(`   ❌ Content: ${r.contentChecks.join(" ; ")}`);
      }
      if (r.negativeChecks.length) {
        console.log(`   ❌ Negative/Junk: ${r.negativeChecks.join(" ; ")}`);
      }
    }

    console.log("\n--------------------------------------------------------------------------------");
    console.log(`TỔNG KẾT: ${stepReports.length - failCount}/${stepReports.length} bước PASS | ${failCount} bước FAIL`);
    console.log(`Tổng số email đã bắt & xuất preview: ${capturedEmails.length} file tại ${PREVIEW_DIR}`);
    console.log("--------------------------------------------------------------------------------\n");
  } finally {
    // ─── DỌN SẠCH 100% DỮ LIỆU SEED TRONG DB ─────────────────────────────────
    console.log("🧹 Đang dọn sạch 100% dữ liệu seed trong DB...");
    if (createdTripIds.length > 0) {
      await prisma.businessTripApprovalLog.deleteMany({ where: { tripId: { in: createdTripIds } } });
      await prisma.businessTripChangeRequest.deleteMany({ where: { tripId: { in: createdTripIds } } });
      await prisma.businessTripCarRequest.deleteMany({ where: { tripId: { in: createdTripIds } } });
      await prisma.businessTripStay.deleteMany({ where: { tripId: { in: createdTripIds } } });
      await prisma.businessTripItinerary.deleteMany({ where: { tripId: { in: createdTripIds } } });
      await prisma.businessTripParticipant.deleteMany({ where: { tripId: { in: createdTripIds } } });
      await prisma.businessTripRequest.deleteMany({ where: { id: { in: createdTripIds } } });
      await prisma.emailDeliveryLog.deleteMany({ where: { entityId: { in: createdTripIds } } }).catch(() => {});
    }
    if (createdUserIds.length > 0) {
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    }

    const remainTrips = createdTripIds.length
      ? await prisma.businessTripRequest.count({ where: { id: { in: createdTripIds } } })
      : 0;
    const remainUsers = createdUserIds.length
      ? await prisma.user.count({ where: { id: { in: createdUserIds } } })
      : 0;

    console.log(`✅ Xác nhận DB cleanup: remainTrips=${remainTrips}, remainUsers=${remainUsers}`);
    await prisma.$disconnect();
    // Đóng kết nối queue (lazyConnect nên không mở, nhưng gọi close cho sạch)
    await queueMod.emailQueue.close?.().catch(() => {});
  }
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error("💥 LỖI KHI CHẠY TEST SCRIPT:", err);
    process.exit(1);
  });
