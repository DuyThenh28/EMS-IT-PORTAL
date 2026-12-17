import { Worker, Job } from "bullmq";
import { logger } from "../lib/logger";
import { createHash } from "node:crypto";
import { teamsService } from "../services/teams.service";

const redisConnection = {
  url: process.env.REDIS_URL || "redis://localhost:6379",
  maxRetriesPerRequest: null,
  enableReadyCheck: false,
  lazyConnect: true,
};

const PORTAL_URL = (process.env.FRONTEND_URL || process.env.WEB_URL || "http://localhost:3033").replace(/\/$/, "");
const KNOWN_JOBS = new Set([
  "status_change",
  "sla_breach",
  "sla_respond_breach",
  "sla_escalation",
  "approval_request",
  "comment",
  "journey_step",
  "notify_workflow",
  // Room booking notifications:
  "booking_created",
  "booking_approval_request",
  "booking_approved",
  "booking_rejected",
  "booking_cancelled",
  "booking_15min_confirmation",
  "booking_auto_cancelled",
  "booking_teabreak_notify",
]);

function teamsWebhookUrl() {
  return process.env.PA_TEAMS_WEBHOOK_URL?.trim() || process.env.TEAMS_ROOM_BOOKING_WEBHOOK_URL?.trim() || process.env.TEAMS_WEBHOOK_URL?.trim();
}

function formatTeamsDateTime(dateVal?: unknown): string {
  if (!dateVal) return "";
  try {
    const d = new Date(dateVal as string | number | Date);
    return isNaN(d.getTime()) ? "" : d.toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", hour12: false });
  } catch {
    return String(dateVal);
  }
}

function slaWebhookUrl() {
  return process.env.PA_SLA_WEBHOOK_URL?.trim();
}

function requestUrl(requestId: string) {
  return `${PORTAL_URL}/it?request=${requestId}`;
}

function approvalUrl() {
  return `${PORTAL_URL}/approvals/pending`;
}

function journeyUrl(journeyId: string) {
  return `${PORTAL_URL}/journeys/${journeyId}`;
}

/**
 * Tạo JSON Adaptive Card cho sự kiện nhắc nhở xác nhận giữ phòng T-15 phút (Action booking_15min_confirmation).
 */
export function build15MinConfirmationAdaptiveCard(d: Record<string, unknown>): Record<string, unknown> {
  const room = String(d.roomName || "Phòng họp");
  const title = String(d.title || "Cuộc họp");
  const startStr = d.startTime ? formatTeamsDateTime(d.startTime) : "";
  const endStr = d.endTime ? formatTeamsDateTime(d.endTime) : "";
  const timeStr = startStr && endStr ? `${startStr} - ${endStr}` : startStr || "—";
  const token = String(d.confirmationToken || "");
  const confirmUrl = `${PORTAL_URL}/bookings/confirm?token=${token}&action=confirm`;
  const cancelUrl = `${PORTAL_URL}/bookings/confirm?token=${token}&action=cancel`;
  const recipient = String(d.recipientEmail || d.userEmail || "");
  const userName = String(d.userName || recipient || "Người dùng");

  return {
    $schema: "http://adaptivecards.io/schemas/adaptive-card.json",
    type: "AdaptiveCard",
    version: "1.4",
    body: [
      {
        type: "Container",
        style: "warning",
        bleed: true,
        items: [
          {
            type: "TextBlock",
            text: "⏰ NHẮC NHỞ XÁC NHẬN GIỮ PHÒNG (T-15 PHÚT)",
            weight: "Bolder",
            color: "Warning",
            size: "Medium",
            wrap: true,
          },
        ],
      },
      {
        type: "TextBlock",
        text: `Xin chào **${userName}**, cuộc họp của bạn sẽ bắt đầu trong **15 phút nữa**. Vui lòng bấm xác nhận để tiếp tục giữ phòng:`,
        wrap: true,
        spacing: "Medium",
      },
      {
        type: "FactSet",
        spacing: "Medium",
        facts: [
          { title: "📌 Tiêu đề:", value: title },
          { title: "📍 Phòng họp:", value: room },
          { title: "🗓️ Thời gian:", value: timeStr },
          { title: "🆔 Mã đặt phòng:", value: String(d.bookingId || "—") },
        ],
      },
      {
        type: "TextBlock",
        text: "⚠️ **Lưu ý:** Nếu bạn không xác nhận trước khi cuộc họp bắt đầu, hệ thống sẽ tự động gỡ bỏ phòng họp khỏi Calendar để giải phóng cho người khác.",
        color: "Attention",
        weight: "Bolder",
        wrap: true,
        spacing: "Medium",
      },
    ],
    actions: [
      {
        type: "Action.OpenUrl",
        title: "✅ Xác nhận giữ phòng",
        url: confirmUrl,
        style: "positive",
      },
      {
        type: "Action.OpenUrl",
        title: "❌ Hủy phòng",
        url: cancelUrl,
        style: "destructive",
      },
    ],
  };
}

/**
 * Tạo JSON Adaptive Card chung cho các sự kiện Room Booking khác.
 */
export function buildRoomBookingAdaptiveCard(jobName: string, d: Record<string, unknown>): Record<string, unknown> {
  const room = String(d.roomName || "Phòng họp");
  const title = String(d.title || "Cuộc họp");
  const startStr = d.startTime ? formatTeamsDateTime(d.startTime) : "";
  const endStr = d.endTime ? formatTeamsDateTime(d.endTime) : "";
  const timeStr = startStr && endStr ? `${startStr} - ${endStr}` : startStr || "—";

  switch (jobName) {
    case "booking_created":
    case "booking_approved": {
      const isOnline = Boolean(d.teamsMeetingUrl);
      const isUpdate = Boolean(d.isUpdate);
      const actionUrl = (d.teamsMeetingUrl as string) || `${PORTAL_URL}/booking/requests?id=${d.bookingId || ""}`;
      return {
        $schema: "http://adaptivecards.io/schemas/adaptive-card.json",
        type: "AdaptiveCard",
        version: "1.4",
        body: [
          {
            type: "Container",
            style: "good",
            bleed: true,
            items: [
              {
                type: "TextBlock",
                text: isUpdate ? "🔄 CẬP NHẬT ĐẶT PHÒNG THÀNH CÔNG" : "✅ ĐẶT PHÒNG HỌP THÀNH CÔNG",
                weight: "Bolder",
                color: "Good",
                size: "Medium",
                wrap: true,
              },
            ],
          },
          {
            type: "FactSet",
            spacing: "Medium",
            facts: [
              { title: "📌 Tiêu đề:", value: title },
              { title: "📍 Phòng họp:", value: room },
              { title: "🗓️ Thời gian:", value: timeStr },
              { title: "👤 Người đặt:", value: String(d.organizerName || d.userName || "Người dùng") },
            ],
          },
        ],
        actions: [
          {
            type: "Action.OpenUrl",
            title: isOnline ? "🔗 Tham gia họp Teams" : "Xem chi tiết",
            url: actionUrl,
          },
        ],
      };
    }

    case "booking_approval_request": {
      return {
        $schema: "http://adaptivecards.io/schemas/adaptive-card.json",
        type: "AdaptiveCard",
        version: "1.4",
        body: [
          {
            type: "Container",
            style: "accent",
            bleed: true,
            items: [
              {
                type: "TextBlock",
                text: "📋 YÊU CẦU DUYỆT ĐẶT PHÒNG HỌP",
                weight: "Bolder",
                size: "Medium",
                wrap: true,
              },
            ],
          },
          {
            type: "FactSet",
            spacing: "Medium",
            facts: [
              { title: "📌 Tiêu đề:", value: title },
              { title: "📍 Phòng họp:", value: room },
              { title: "🗓️ Thời gian:", value: timeStr },
              { title: "👤 Người yêu cầu:", value: String(d.requesterName || d.organizerName || "Người dùng") },
            ],
          },
        ],
        actions: [
          {
            type: "Action.OpenUrl",
            title: "Kiểm tra & Phê duyệt",
            url: `${PORTAL_URL}/booking/requests?bookingId=${d.bookingId || ""}`,
          },
        ],
      };
    }

    case "booking_rejected": {
      return {
        $schema: "http://adaptivecards.io/schemas/adaptive-card.json",
        type: "AdaptiveCard",
        version: "1.4",
        body: [
          {
            type: "Container",
            style: "attention",
            bleed: true,
            items: [
              {
                type: "TextBlock",
                text: "❌ YÊU CẦU ĐẶT PHÒNG ĐÃ BỊ TỪ CHỐI",
                weight: "Bolder",
                color: "Attention",
                size: "Medium",
                wrap: true,
              },
            ],
          },
          {
            type: "FactSet",
            spacing: "Medium",
            facts: [
              { title: "📌 Tiêu đề:", value: title },
              { title: "📍 Phòng họp:", value: room },
              { title: "🗓️ Thời gian:", value: timeStr },
              { title: "❌ Lý do từ chối:", value: String(d.reason || "Không có lý do cụ thể.") },
            ],
          },
        ],
        actions: [
          {
            type: "Action.OpenUrl",
            title: "Xem chi tiết",
            url: `${PORTAL_URL}/booking/requests?id=${d.bookingId || ""}`,
          },
        ],
      };
    }

    case "booking_cancelled":
    case "booking_auto_cancelled": {
      const isAuto = jobName === "booking_auto_cancelled";
      return {
        $schema: "http://adaptivecards.io/schemas/adaptive-card.json",
        type: "AdaptiveCard",
        version: "1.4",
        body: [
          {
            type: "Container",
            style: "attention",
            bleed: true,
            items: [
              {
                type: "TextBlock",
                text: isAuto ? "🚨 PHÒNG HỌP TỰ ĐỘNG GỠ BỎ" : "🗑️ ĐÃ HỦY ĐẶT PHÒNG HỌP",
                weight: "Bolder",
                color: "Attention",
                size: "Medium",
                wrap: true,
              },
            ],
          },
          {
            type: "TextBlock",
            text: isAuto
              ? `Lịch đặt phòng "${title}" tại ${room} đã tự động bị gỡ bỏ do quá giờ không nhận được xác nhận.`
              : `Lịch đặt phòng "${title}" tại ${room} đã bị hủy trên hệ thống.`,
            wrap: true,
          },
          {
            type: "FactSet",
            spacing: "Medium",
            facts: [
              { title: "📌 Tiêu đề:", value: title },
              { title: "📍 Phòng họp:", value: room },
              { title: "🗓️ Thời gian:", value: timeStr },
            ],
          },
        ],
        actions: [
          {
            type: "Action.OpenUrl",
            title: "Xem lịch phòng",
            url: `${PORTAL_URL}/booking/calendar`,
          },
        ],
      };
    }

    case "booking_teabreak_notify": {
      return {
        $schema: "http://adaptivecards.io/schemas/adaptive-card.json",
        type: "AdaptiveCard",
        version: "1.4",
        body: [
          {
            type: "Container",
            style: "accent",
            bleed: true,
            items: [
              {
                type: "TextBlock",
                text: "☕ YÊU CẦU PHỤC VỤ TEA BREAK",
                weight: "Bolder",
                size: "Medium",
                wrap: true,
              },
            ],
          },
          {
            type: "FactSet",
            spacing: "Medium",
            facts: [
              { title: "📌 Tiêu đề:", value: title },
              { title: "📍 Phòng họp:", value: room },
              { title: "🗓️ Thời gian:", value: timeStr },
              { title: "👤 Người yêu cầu:", value: String(d.requesterName || "Người dùng") },
              { title: "💰 Định mức:", value: String(d.teabreakBudget || "Tiêu chuẩn") },
            ],
          },
        ],
        actions: [
          {
            type: "Action.OpenUrl",
            title: "Xem chi tiết",
            url: `${PORTAL_URL}/booking/requests?bookingId=${d.bookingId || ""}`,
          },
        ],
      };
    }

    default:
      return {
        $schema: "http://adaptivecards.io/schemas/adaptive-card.json",
        type: "AdaptiveCard",
        version: "1.4",
        body: [{ type: "TextBlock", text: String(d.title || `[EMS] Thông báo: ${jobName}`), wrap: true }],
      };
  }
}

// Build a human-readable summary for webhook payload fallback
function buildTeamsPayload(job: Job): Record<string, unknown> {
  const d = job.data as Record<string, unknown>;
  const idempotencyKey = typeof d.idempotencyKey === "string" && d.idempotencyKey.trim()
    ? d.idempotencyKey.trim()
    : `teams:${job.name}:${createHash("sha256").update(JSON.stringify(d)).digest("hex").slice(0, 24)}`;

  switch (job.name) {
    case "status_change":
      return {
        idempotencyKey,
        jobType:     job.name,
        recipientEmail: d.recipientEmail,
        title:       `[EMS] Yêu cầu "${d.title ?? d.requestTitle}" đã được cập nhật`,
        body:        `Trạng thái mới: ${d.newStatus ?? d.status}`,
        actionLabel: "Xem yêu cầu",
        actionUrl:   requestUrl(d.requestId as string ?? d.id as string),
        ...d,
      };

    case "sla_breach":
      return {
        idempotencyKey,
        jobType:     job.name,
        recipientEmail: d.recipientEmail,
        title:       `⚠️ [EMS] SLA vi phạm: "${d.requestTitle}"`,
        body:        `Yêu cầu đã vượt thời hạn SLA. Phòng ban: ${d.departmentName}`,
        actionLabel: "Xử lý ngay",
        actionUrl:   requestUrl(d.requestId as string),
        ...d,
      };

    case "sla_respond_breach":
      return {
        idempotencyKey,
        jobType:     job.name,
        recipientEmail: d.recipientEmail,
        title:       `⏰ [EMS] SLA phản hồi vi phạm: "${d.requestTitle}"`,
        body:        `Yêu cầu đã vượt thời hạn SLA phản hồi. Phòng ban: ${d.departmentName}`,
        actionLabel: "Xử lý ngay",
        actionUrl:   requestUrl(d.requestId as string),
        ...d,
      };

    case "sla_escalation":
      return {
        idempotencyKey,
        jobType:     job.name,
        recipientEmail: d.recipientEmail,
        title:       `🚨 [EMS] Escalation: "${d.requestTitle}"`,
        body:        `Sau 2 giờ vi phạm SLA vẫn chưa xử lý. Ưu tiên: ${d.priority}`,
        actionLabel: "Xử lý khẩn",
        actionUrl:   requestUrl(d.requestId as string),
        ...d,
      };

    case "approval_request":
      return {
        idempotencyKey,
        jobType:     job.name,
        recipientEmail: d.recipientEmail,
        title:       `[EMS] Yêu cầu chờ phê duyệt: "${d.requestTitle}"`,
        body:        `${d.requesterName} đã tạo yêu cầu cần bạn phê duyệt.`,
        actionLabel: "Phê duyệt / Từ chối",
        actionUrl:   approvalUrl(),
        ...d,
      };

    case "comment":
      return {
        idempotencyKey,
        jobType:     job.name,
        recipientEmail: d.recipientEmail,
        title:       `[EMS] Phản hồi mới: "${d.requestTitle}"`,
        body:        String(d.commentPreview ?? "").slice(0, 300),
        actionLabel: "Xem hội thoại",
        actionUrl:   requestUrl(d.requestId as string),
        ...d,
      };

    case "journey_step":
      return {
        idempotencyKey,
        jobType:     job.name,
        recipientEmail: d.recipientEmail,
        title:       `[EMS] Bước mới: ${d.stepTitle}`,
        body:        `Hành trình ${d.journeyType} — nhân viên: ${d.employeeName}`,
        actionLabel: "Xem hành trình",
        actionUrl:   journeyUrl(d.journeyId as string),
        ...d,
      };

    // ─── Room Booking Cases ──────────────────────────────────────────────────
    case "booking_created":
    case "booking_approved": {
      const room = String(d.roomName || "Phòng họp");
      const title = String(d.title || "Cuộc họp");
      const startStr = d.startTime ? formatTeamsDateTime(d.startTime) : "";
      const endStr = d.endTime ? formatTeamsDateTime(d.endTime) : "";
      const timeStr = startStr && endStr ? `${startStr} - ${endStr}` : startStr || "—";
      const isOnline = Boolean(d.teamsMeetingUrl);
      const isUpdate = Boolean(d.isUpdate);

      return {
        idempotencyKey,
        jobType: job.name,
        recipientEmail: d.recipientEmail,
        title: isUpdate ? `[EMS] Cập nhật đặt phòng: "${title}"` : `[EMS] Đặt phòng thành công: "${title}"`,
        body: `📍 Phòng: ${room}\n🗓️ Thời gian: ${timeStr}\n👤 Người đặt: ${d.organizerName || d.userName || "Người dùng"}${isOnline ? `\n🔗 Link họp Teams: ${d.teamsMeetingUrl}` : ""}`,
        actionLabel: isOnline ? "Tham gia họp Teams" : "Xem chi tiết",
        actionUrl: (d.teamsMeetingUrl as string) || `${PORTAL_URL}/booking/requests?id=${d.bookingId || ""}`,
        bookingId: d.bookingId,
        roomName: room,
        timeDisplay: timeStr,
        ...d,
      };
    }

    case "booking_approval_request": {
      const room = String(d.roomName || "Phòng họp");
      const title = String(d.title || "Cuộc họp");
      const startStr = d.startTime ? formatTeamsDateTime(d.startTime) : "";
      const endStr = d.endTime ? formatTeamsDateTime(d.endTime) : "";
      const timeStr = startStr && endStr ? `${startStr} - ${endStr}` : startStr || "—";
      const requester = d.requesterName || d.organizerName || "Người dùng";

      return {
        idempotencyKey,
        jobType: job.name,
        recipientEmail: d.recipientEmail,
        title: `[EMS] Yêu cầu duyệt phòng: "${title}"`,
        body: `Có yêu cầu đặt phòng cần phê duyệt từ ${requester}.\n📍 Phòng: ${room}\n🗓️ Thời gian: ${timeStr}${d.description ? `\n📝 Nội dung: ${d.description}` : ""}`,
        actionLabel: "Kiểm tra & Phê duyệt",
        actionUrl: `${PORTAL_URL}/booking/requests?bookingId=${d.bookingId || ""}`,
        bookingId: d.bookingId,
        roomName: room,
        timeDisplay: timeStr,
        ...d,
      };
    }

    case "booking_rejected": {
      const room = String(d.roomName || "Phòng họp");
      const title = String(d.title || "Cuộc họp");
      const startStr = d.startTime ? formatTeamsDateTime(d.startTime) : "";
      const endStr = d.endTime ? formatTeamsDateTime(d.endTime) : "";
      const timeStr = startStr && endStr ? `${startStr} - ${endStr}` : startStr || "—";
      const reason = d.reason ? String(d.reason) : "Không có lý do cụ thể.";

      return {
        idempotencyKey,
        jobType: job.name,
        recipientEmail: d.recipientEmail,
        title: `[EMS] Từ chối đặt phòng: "${title}"`,
        body: `Rất tiếc, yêu cầu đặt phòng của bạn đã bị từ chối.\n📍 Phòng: ${room}\n🗓️ Thời gian: ${timeStr}\n❌ Lý do: ${reason}`,
        actionLabel: "Xem chi tiết",
        actionUrl: `${PORTAL_URL}/booking/requests?id=${d.bookingId || ""}`,
        bookingId: d.bookingId,
        roomName: room,
        reason,
        ...d,
      };
    }

    case "booking_cancelled": {
      const room = String(d.roomName || "Phòng họp");
      const title = String(d.title || "Cuộc họp");
      const startStr = d.startTime ? formatTeamsDateTime(d.startTime) : "";
      const endStr = d.endTime ? formatTeamsDateTime(d.endTime) : "";
      const timeStr = startStr && endStr ? `${startStr} - ${endStr}` : startStr || "—";
      const reason = d.reason ? `\nLý do: ${d.reason}` : "";

      return {
        idempotencyKey,
        jobType: job.name,
        recipientEmail: d.recipientEmail,
        title: `[EMS] Đã hủy phòng: "${title}"`,
        body: `Lịch đặt phòng họp đã bị hủy trên hệ thống.\n📍 Phòng: ${room}\n🗓️ Thời gian: ${timeStr}${reason}`,
        actionLabel: "Xem lịch phòng",
        actionUrl: `${PORTAL_URL}/booking/calendar`,
        bookingId: d.bookingId,
        roomName: room,
        ...d,
      };
    }

    case "booking_15min_confirmation": {
      const room = String(d.roomName || "Phòng họp");
      const title = String(d.title || "Cuộc họp");
      const startStr = d.startTime ? formatTeamsDateTime(d.startTime) : "";
      const endStr = d.endTime ? formatTeamsDateTime(d.endTime) : "";
      const timeStr = startStr && endStr ? `${startStr} - ${endStr}` : startStr || "—";
      const token = String(d.confirmationToken || "");
      const confirmUrl = `${PORTAL_URL}/bookings/confirm?token=${token}&action=confirm`;

      return {
        idempotencyKey,
        jobType: job.name,
        recipientEmail: d.recipientEmail,
        title: `⏰ [EMS] Xác nhận giữ phòng trước 15 phút: "${title}"`,
        body: `Cuộc họp của bạn sẽ bắt đầu trong 15 phút nữa.\n📍 Phòng: ${room}\n🗓️ Thời gian: ${timeStr}\n\n⚠️ Vui lòng nhấn nút xác nhận bên dưới để hệ thống tiếp tục giữ phòng cho bạn. Nếu quá giờ họp không xác nhận, phòng sẽ tự động bị gỡ bỏ.`,
        actionLabel: "✓ Xác nhận giữ phòng",
        actionUrl: confirmUrl,
        bookingId: d.bookingId,
        confirmationToken: token,
        ...d,
      };
    }

    case "booking_auto_cancelled": {
      const room = String(d.roomName || "Phòng họp");
      const title = String(d.title || "Cuộc họp");
      const startStr = d.startTime ? formatTeamsDateTime(d.startTime) : "";

      return {
        idempotencyKey,
        jobType: job.name,
        recipientEmail: d.recipientEmail,
        title: `🚨 [EMS] Phòng họp tự động gỡ bỏ: "${title}"`,
        body: `Lượt đặt phòng "${title}" tại ${room} (bắt đầu lúc ${startStr}) đã tự động bị hủy và gỡ bỏ khỏi Calendar do hệ thống không nhận được xác nhận trước giờ họp.`,
        actionLabel: "Xem lịch phòng",
        actionUrl: `${PORTAL_URL}/booking/calendar`,
        bookingId: d.bookingId,
        roomName: room,
        ...d,
      };
    }

    case "booking_teabreak_notify": {
      const room = String(d.roomName || "Phòng họp");
      const title = String(d.title || "Cuộc họp");
      const startStr = d.startTime ? formatTeamsDateTime(d.startTime) : "";
      const endStr = d.endTime ? formatTeamsDateTime(d.endTime) : "";
      const timeStr = startStr && endStr ? `${startStr} - ${endStr}` : startStr || "—";
      const requester = d.requesterName || "Người dùng";
      const budget = d.teabreakBudget ? `\n💰 Định mức: ${d.teabreakBudget}` : "";

      return {
        idempotencyKey,
        jobType: job.name,
        recipientEmail: d.recipientEmail,
        title: `☕ [EMS] Thông báo yêu cầu Tea break: "${title}"`,
        body: `Yêu cầu phục vụ Tea break từ ${requester} (${d.requesterEmail || ""}).\n📍 Phòng: ${room}\n🗓️ Thời gian: ${timeStr}${budget}`,
        actionLabel: "Xem chi tiết",
        actionUrl: `${PORTAL_URL}/booking/requests?bookingId=${d.bookingId || ""}`,
        bookingId: d.bookingId,
        roomName: room,
        ...d,
      };
    }

    default:
      return { idempotencyKey, jobType: job.name, ...d };
  }
}

/**
 * Helper fallback gửi qua Webhook nếu Graph API không khả dụng hoặc thất bại.
 */
async function sendWebhookFallback(paUrl: string, job: Job, adaptiveCard?: Record<string, unknown>, fallbackTitle?: string) {
  const payload = buildTeamsPayload(job);
  const isOfficeTeamsWebhook = paUrl.includes("webhook.office.com") || paUrl.includes(".webhook.office.com");

  let requestBody: any;
  if (isOfficeTeamsWebhook) {
    const cardContent = adaptiveCard || {
      $schema: "http://adaptivecards.io/schemas/adaptive-card.json",
      type: "AdaptiveCard",
      version: "1.4",
      body: [
        {
          type: "TextBlock",
          size: "Medium",
          weight: "Bolder",
          text: String(fallbackTitle || payload.title || "Thông báo Coteccons EMS"),
          wrap: true,
        },
        {
          type: "TextBlock",
          text: String(payload.body || ""),
          wrap: true,
        },
      ],
      actions: payload.actionUrl
        ? [
            {
              type: "Action.OpenUrl",
              title: String(payload.actionLabel || "Xem chi tiết"),
              url: String(payload.actionUrl),
            },
          ]
        : [],
    };

    requestBody = {
      type: "message",
      attachments: [
        {
          contentType: "application/vnd.microsoft.card.adaptive",
          content: cardContent,
        },
      ],
    };
  } else {
    requestBody = payload;
  }

  const res = await fetch(paUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(requestBody),
    signal: AbortSignal.timeout(12_000),
  });

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`PA webhook ${res.status}: ${text.slice(0, 200)}`);
  }

  logger.info({ jobName: job.name, recipientEmail: job.data.recipientEmail }, "[Teams] Sent notification via fallback Webhook");
}

export function startTeamsWorker() {
  const worker = new Worker(
    "teams",
    async (job: Job) => {
      if (!KNOWN_JOBS.has(job.name)) throw new Error(`[Teams] Unknown job name: ${job.name}`);

      const d = job.data as Record<string, unknown>;
      const recipientEmail = (d.recipientEmail || d.userEmail || d.to) as string | undefined;

      // ─── XỬ LÝ CÁC ACTION CỦA ROOM BOOKING ─────────────────────────────────
      switch (job.name) {
        // Switch-case demo cho action booking_15min_confirmation (JSON Adaptive Card)
        case "booking_15min_confirmation": {
          const card = build15MinConfirmationAdaptiveCard(d);
          const summary = `⏰ [EMS] Nhắc nhở xác nhận giữ phòng (T-15p): ${d.title || "Cuộc họp"}`;

          let sentViaGraph = false;
          if (recipientEmail) {
            try {
              logger.info({ bookingId: d.bookingId, recipientEmail }, "[Teams] Đang gửi thông báo Teams 1:1 qua Graph API...");
              await teamsService.sendDirect1On1AdaptiveCard(recipientEmail, card, summary);
              logger.info({ bookingId: d.bookingId, recipientEmail }, "[Teams] Gửi tin nhắn 1:1 xác nhận phòng T-15p thành công qua Graph API");
              sentViaGraph = true;
            } catch (graphErr: any) {
              logger.warn({ err: graphErr.message, recipientEmail, bookingId: d.bookingId }, "[Teams] Không thể gửi qua Graph API 1:1 — thử fallback Webhook");
            }
          }

          if (!sentViaGraph) {
            const paUrl = teamsWebhookUrl();
            if (paUrl) {
              await sendWebhookFallback(paUrl, job, card, summary);
            } else if (!recipientEmail) {
              logger.warn({ jobId: job.id }, "[Teams] Bỏ qua job booking_15min_confirmation: thiếu recipientEmail và không có Webhook URL");
            }
          }
          return;
        }

        // Các action phòng họp khác: Thử gửi trực tiếp Teams 1:1 bằng Adaptive Card
        case "booking_created":
        case "booking_approved":
        case "booking_approval_request":
        case "booking_rejected":
        case "booking_cancelled":
        case "booking_auto_cancelled":
        case "booking_teabreak_notify": {
          const card = buildRoomBookingAdaptiveCard(job.name, d);
          const summary = `[EMS] Thông báo đặt phòng: ${d.title || "Cuộc họp"}`;

          let sentViaGraph = false;
          if (recipientEmail) {
            try {
              logger.info({ bookingId: d.bookingId, jobName: job.name, recipientEmail }, "[Teams] Đang gửi thông báo Room Booking 1:1 qua Graph API...");
              await teamsService.sendDirect1On1AdaptiveCard(recipientEmail, card, summary);
              logger.info({ bookingId: d.bookingId, jobName: job.name, recipientEmail }, "[Teams] Gửi thông báo Room Booking qua Graph API thành công");
              sentViaGraph = true;
            } catch (graphErr: any) {
              logger.warn({ err: graphErr.message, recipientEmail, jobName: job.name }, "[Teams] Lỗi gửi Graph API 1:1 — chuyển sang fallback Webhook");
            }
          }

          if (!sentViaGraph) {
            const paUrl = teamsWebhookUrl();
            if (paUrl) {
              await sendWebhookFallback(paUrl, job, card, summary);
            }
          }
          return;
        }

        default: {
          // Các job ticket IT thông thường (status_change, sla_breach, comment, v.v.)
          const paUrl = teamsWebhookUrl();
          const slaUrl = slaWebhookUrl();

          if (!paUrl) {
            logger.debug({ jobName: job.name }, "[Teams] No webhook URL — skipped non-booking job");
            return;
          }

          const payload = buildTeamsPayload(job);

          // SLA breach/escalation also post to IT channel via Flow 2
          if (slaUrl && (job.name === "sla_breach" || job.name === "sla_respond_breach" || job.name === "sla_escalation")) {
            const channelPayload = {
              title:      payload.title,
              body:       payload.body,
              requestUrl: payload.actionUrl,
              idempotencyKey: payload.idempotencyKey,
            };
            fetch(slaUrl, {
              method:  "POST",
              headers: { "Content-Type": "application/json" },
              body:    JSON.stringify(channelPayload),
              signal:  AbortSignal.timeout(12_000),
            }).catch((err) => logger.warn({ err: err.message }, "[Teams] SLA channel notify failed (non-fatal)"));
          }

          await sendWebhookFallback(paUrl, job);
          return;
        }
      }
    },
    {
      connection: redisConnection,
      concurrency: 3,
      limiter: {
        max: 5,        // Tối đa 5 request
        duration: 1000 // trên mỗi 1 giây để bảo vệ chống rate-limit từ Graph API
      },
    }
  );

  worker.on("failed", (job, err) => {
    logger.error({ jobId: job?.id, jobName: job?.name, err: err.message }, "[Teams] Job failed");
  });

  logger.info("[Teams] Worker started with Graph API 1:1 integration and rate limiter (5 jobs/sec)");
  return worker;
}
