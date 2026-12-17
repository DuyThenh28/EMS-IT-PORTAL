import { Worker } from "bullmq";
import { teamsQueue } from "../lib/queue";
import {
  sendCompletionEmail,
  sendClaimEmail,
  sendStatusChangeEmail,
  sendGenericNotification,
  sendApprovalRequestEmail,
  emailLayout,
  normalizeCcEmails,
  generateBookingEmailTemplate,
  BookingEmailTemplateData,
} from "../lib/mailer";
import { withEmailDeliveryLog } from "../lib/email-delivery-log";
import { generateCsatToken } from "../services/csat.service";
import { prisma } from "../lib/prisma";
import { logger } from "../lib/logger";
import { createHash } from "node:crypto";
import { bookingApprovedJobSchema, bookingRejectedJobSchema } from "../schemas";
import {
  handleBusinessTripApprovalRequest,
  handleBusinessTripAdminQueue,
  handleBusinessTripConfirmed,
  handleBusinessTripRejected,
  handleBusinessTripRequestUpdate,
  handleBusinessTripResubmitted,
  handleBusinessTripCancelled,
  handleBusinessTripChangeRequest,
  handleBusinessTripProvisionalTicket,
  handleBusinessTripExpenseClaimSubmitted,
  handleBusinessTripExpenseClaimReviewed,
  handleBusinessTripAdminTicketUploaded,
  handleBusinessTripCancelOrRescheduleRequested,
  handleBusinessTripCancelOrRescheduleReviewed,
  handleBusinessTripPublicHouseNotify,
  handleBusinessTripMultiPassengersNotify,
} from "./business-trip-email.helper";

const redisConnection = {
  url: process.env.REDIS_URL || "redis://localhost:6379",
  maxRetriesPerRequest: null,
  enableReadyCheck: false,
  lazyConnect: true,
};

const FRONTEND_URL = (process.env.FRONTEND_URL ?? "http://localhost:3033").replace(/\/$/, "");

function esc(str: unknown): string {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#x27;");
}

function renderMeetingDetails(rawContent: unknown): string {
  if (!rawContent) {
    return `<div style="font-size:13px;color:#94A3B8;font-style:italic;">Không có nội dung chi tiết.</div>`;
  }

  let content = "";
  if (typeof rawContent === "string") {
    content = rawContent;
  } else if (typeof rawContent === "object" && rawContent !== null) {
    const obj = rawContent as any;
    content = obj.html || obj.text || obj.detail || obj.description || obj.content || JSON.stringify(rawContent);
  } else {
    content = String(rawContent);
  }

  if (content.startsWith("{") && content.endsWith("}")) {
    try {
      const parsed = JSON.parse(content);
      if (parsed && typeof parsed === "object") {
        if (typeof parsed.html === "string") content = parsed.html;
        else if (typeof parsed.text === "string") content = parsed.text;
        else if (typeof parsed.detail === "string") content = parsed.detail;
        else if (typeof parsed.description === "string") content = parsed.description;
      }
    } catch {
      // not json, continue
    }
  }

  const trimmed = content.trim();
  if (!trimmed) {
    return `<div style="font-size:13px;color:#94A3B8;font-style:italic;">Không có nội dung chi tiết.</div>`;
  }

  const textOnly = trimmed.replace(/<[^>]*>/g, "").replace(/&nbsp;/gi, " ").trim();
  if (!textOnly && !/<img\b/i.test(trimmed)) {
    return `<div style="font-size:13px;color:#94A3B8;font-style:italic;">Không có nội dung chi tiết.</div>`;
  }

  // Detect HTML tags (from rich text editors like TipTap, Quill, TinyMCE, or manual markup)
  const hasHtml = /<\/?(p|div|br|span|b|strong|i|em|u|s|strike|ul|ol|li|h[1-6]|table|thead|tbody|tr|td|th|blockquote|img|a|hr|pre|code)\b/i.test(trimmed);
  if (hasHtml) {
    return `<div style="font-size:14px;color:#0F172A;line-height:1.6;font-family:'Segoe UI',Arial,sans-serif;word-break:break-word;margin:0;">${trimmed}</div>`;
  }

  return `<div style="font-size:14px;color:#0F172A;line-height:1.6;font-family:'Segoe UI',Arial,sans-serif;white-space:pre-wrap;word-break:break-word;margin:0;">${esc(trimmed)}</div>`;
}

function shortError(err: unknown): string {
  return err instanceof Error ? err.message.slice(0, 1000) : String(err).slice(0, 1000);
}

function hashKey(value: unknown) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex").slice(0, 24);
}

function jobIdempotencyKey(job: { id?: string | number; name: string; data: any }, fallbackParts: unknown[]) {
  if (typeof job.data?.idempotencyKey === "string" && job.data.idempotencyKey.trim()) return job.data.idempotencyKey.trim();
  return `email:${job.name}:${hashKey(fallbackParts.length ? fallbackParts : [job.id, job.data])}`;
}

export function startEmailWorker() {
  const worker = new Worker(
    "email",
    async (job) => {
      console.log('📥 PAYLOAD WORKER NHẬN ĐƯỢC:', { jobName: job.name, description: (job.data as any)?.description, detail: (job.data as any)?.detail });
      switch (job.name) {
        case "completion": {
          const completionRequest = await prisma.request.findUnique({
            where:   { id: job.data.requestId },
            include: {
              requester: { select: { id: true, name: true, email: true, notifPref: true } },
              assignee:  { select: { id: true, name: true, email: true, notifPref: true } },
              department: { select: { id: true, slug: true, displayName: true } },
            },
          });
          if (completionRequest) {
            await sendCompletionEmail(completionRequest as any, jobIdempotencyKey(job, [completionRequest.id, completionRequest.requester.id, "completion"]));
          }
          break;
        }

        case "claim":
          if (job.data?.requester?.email) {
            await sendClaimEmail(job.data, jobIdempotencyKey(job, [job.data?.id, job.data?.requester?.email, "claim"]));
          } else {
            const { requestId, requestTitle, recipientEmail, assigneeName, assigneeEmail } = job.data;
            await sendGenericNotification({
              to: recipientEmail,
              subject: `[IT Portal] Yêu cầu "${esc(requestTitle)}" đã được tiếp nhận`,
              idempotencyKey: jobIdempotencyKey(job, [requestId, recipientEmail, assigneeEmail, "claim"]),
              html: emailLayout({
                badge: "ĐÃ TIẾP NHẬN",
                badgeStyle: "background:#DBEAFE;color:#1E40AF;",
                bodyHtml: `
                  <p style="margin:0 0 6px;font-size:18px;font-weight:700;color:#1E293B;">Yêu cầu đã được tiếp nhận</p>
                  <p style="margin:0 0 24px;font-size:14px;color:#64748B;line-height:1.6;">Yêu cầu <strong>${esc(requestTitle)}</strong> đã được nhân viên IT nhận và đang xử lý.</p>
                  <p style="margin:0 0 8px;font-size:14px;color:#334155;">Nhân viên phụ trách: <strong>${esc(assigneeName)}</strong>${assigneeEmail ? ` · <a href="mailto:${esc(assigneeEmail)}" style="color:#10CFC9;text-decoration:none;">${esc(assigneeEmail)}</a>` : ""}</p>
                  <div style="text-align:center;margin-top:28px;">
                    <a href="${FRONTEND_URL}/requests/${esc(requestId)}" style="display:inline-block;background:#10CFC9;color:#0F172A;font-size:14px;font-weight:700;padding:14px 32px;border-radius:8px;text-decoration:none;">Theo dõi yêu cầu</a>
                  </div>`,
              }),
            });
          }
          break;

        case "status_change": {
          const request = job.data.request ?? job.data;
          const status = job.data.status ?? job.data.newStatus;
          if (request?.requester?.email) {
            await sendStatusChangeEmail(request, status, jobIdempotencyKey(job, [request?.id, request?.requester?.email, status]));
          } else {
            const { requestId, requestTitle, recipientEmail } = job.data;
            await sendGenericNotification({
              to: recipientEmail,
              subject: `[IT Portal] Yêu cầu "${esc(requestTitle)}" cập nhật trạng thái`,
              idempotencyKey: jobIdempotencyKey(job, [requestId, recipientEmail, status, "status_change"]),
              html: emailLayout({
                badge: "CẬP NHẬT",
                badgeStyle: "background:#DBEAFE;color:#1E40AF;",
                bodyHtml: `
                  <p style="margin:0 0 6px;font-size:18px;font-weight:700;color:#1E293B;">Cập nhật trạng thái yêu cầu</p>
                  <p style="margin:0 0 24px;font-size:14px;color:#64748B;line-height:1.6;">Yêu cầu <strong>${esc(requestTitle)}</strong> đã chuyển sang trạng thái <strong>${esc(status)}</strong>.</p>
                  <div style="text-align:center;margin-top:28px;">
                    <a href="${FRONTEND_URL}/requests/${esc(requestId)}" style="display:inline-block;background:#10CFC9;color:#0F172A;font-size:14px;font-weight:700;padding:14px 32px;border-radius:8px;text-decoration:none;">Xem yêu cầu</a>
                  </div>`,
              }),
            });
          }
          break;
        }

        case "csat_invite": {
          const request = await prisma.request.findUnique({
            where:   { id: job.data.requestId },
            include: { requester: { select: { name: true, email: true } }, csat: true },
          });
          if (!request || !request.requester) { logger.warn({ jobId: job.id }, "[Email] csat_invite: request or requester not found"); break; }
          if (request.csat) break; // already responded
          if (request.status !== "RESOLVED" && request.status !== "CLOSED") break;
          const token = generateCsatToken(request.id, request.requesterId);
          const feedbackUrl = `${FRONTEND_URL}/feedback?token=${token}`;
          await sendGenericNotification({
            to:      request.requester.email,
            subject: `[IT Portal] Đánh giá hỗ trợ cho "${esc(request.title)}"`,
            idempotencyKey: jobIdempotencyKey(job, [request.id, request.requesterId, "csat_invite"]),
            html: emailLayout({
              badge: "ĐÁNH GIÁ CHẤT LƯỢNG",
              badgeStyle: "background:#FEF3C7;color:#92400E;",
              bodyHtml: `
                <p style="margin:0 0 6px;font-size:18px;font-weight:700;color:#1E293B;">Yêu cầu đã được xử lý xong!</p>
                <p style="margin:0 0 24px;font-size:14px;color:#64748B;line-height:1.6;">Xin chào <strong>${esc(request.requester.name)}</strong>, yêu cầu <strong>${esc(request.title)}</strong> đã hoàn thành. Bạn có thể dành 1 phút để đánh giá chất lượng hỗ trợ?</p>
                <div style="text-align:center;margin-bottom:28px;">
                  <a href="${feedbackUrl}" style="display:inline-block;background:#10CFC9;color:#0F172A;font-size:14px;font-weight:700;padding:14px 32px;border-radius:8px;text-decoration:none;">Đánh giá ngay</a>
                  <p style="margin:12px 0 0;font-size:11px;color:#94A3B8;">Link có hiệu lực trong 7 ngày.</p>
                </div>`,
            }),
          });
          break;
        }

        case "comment": {
          const { requestId, requestTitle, commentPreview, recipientEmail } = job.data;
          await sendGenericNotification({
            to:      recipientEmail,
            subject: `[IT Portal] Có phản hồi mới cho yêu cầu "${esc(requestTitle)}"`,
            idempotencyKey: jobIdempotencyKey(job, [requestId, recipientEmail, commentPreview]),
            html: emailLayout({
              badge: "PHẢN HỒI MỚI",
              badgeStyle: "background:#E0E7FF;color:#3730A3;",
              bodyHtml: `
                <p style="margin:0 0 6px;font-size:18px;font-weight:700;color:#1E293B;">Có phản hồi mới cho yêu cầu của bạn</p>
                <p style="margin:0 0 20px;font-size:14px;color:#64748B;">Yêu cầu <strong>${esc(requestTitle)}</strong> vừa có bình luận mới.</p>
                <blockquote style="border-left:4px solid #10CFC9;padding:14px 18px;background:#F0FDFA;border-radius:0 8px 8px 0;margin:0 0 28px;font-size:14px;color:#134E4A;line-height:1.7;">${esc(commentPreview)}</blockquote>
                <div style="text-align:center;">
                  <a href="${FRONTEND_URL}/requests/${esc(requestId)}" style="display:inline-block;background:#10CFC9;color:#0F172A;font-size:14px;font-weight:700;padding:14px 32px;border-radius:8px;text-decoration:none;">Xem yêu cầu</a>
                </div>`,
            }),
          });
          break;
        }

        case "public_track_link": {
          const { email, trackUrl } = job.data;
          await sendGenericNotification({
            to:      email,
            subject: "[IT Portal] Link tra cứu yêu cầu hỗ trợ",
            idempotencyKey: jobIdempotencyKey(job, [email, trackUrl]),
            html: emailLayout({
              badge: "TRA CỨU",
              badgeStyle: "background:#F1F5F9;color:#475569;",
              bodyHtml: `
                <p style="margin:0 0 6px;font-size:18px;font-weight:700;color:#1E293B;">Link tra cứu yêu cầu hỗ trợ</p>
                <p style="margin:0 0 28px;font-size:14px;color:#64748B;line-height:1.6;">Bạn vừa yêu cầu link tra cứu các yêu cầu hỗ trợ gắn với email này.</p>
                <div style="text-align:center;margin-bottom:16px;">
                  <a href="${esc(trackUrl)}" style="display:inline-block;background:#10CFC9;color:#0F172A;font-size:14px;font-weight:700;padding:14px 32px;border-radius:8px;text-decoration:none;">Mở danh sách yêu cầu</a>
                </div>
                <p style="margin:12px 0 0;font-size:11px;color:#94A3B8;text-align:center;">Link có hiệu lực trong 7 ngày. Nếu bạn không yêu cầu link này, vui lòng bỏ qua email.</p>`,
            }),
          });
          break;
        }

        case "sla_breach": {
          const { requestId, requestTitle, recipientEmail, departmentName } = job.data;
          await sendGenericNotification({
            to:      recipientEmail,
            subject: `⚠️ [IT Portal] SLA vi phạm: "${esc(requestTitle)}"`,
            idempotencyKey: jobIdempotencyKey(job, [requestId, recipientEmail, "sla_breach"]),
            html: emailLayout({
              badge: "SLA VI PHẠM",
              badgeStyle: "background:#FEE2E2;color:#991B1B;",
              bodyHtml: `
                <p style="margin:0 0 6px;font-size:18px;font-weight:700;color:#EF4444;">Yêu cầu đã vượt quá thời hạn SLA!</p>
                <p style="margin:0 0 28px;font-size:14px;color:#64748B;line-height:1.6;">Yêu cầu sau đây đã quá hạn xử lý và cần được giải quyết ngay.</p>
                <table width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #E2E8F0;border-radius:10px;overflow:hidden;margin-bottom:28px;">
                  <tr><td style="padding:10px 16px;font-size:11px;color:#64748B;text-transform:uppercase;letter-spacing:0.5px;border-bottom:1px solid #F1F5F9;width:38%;font-weight:600;">Tiêu đề</td><td style="padding:10px 16px;font-size:14px;color:#1E293B;border-bottom:1px solid #F1F5F9;"><strong>${esc(requestTitle)}</strong></td></tr>
                  <tr style="background:#F8FAFC;"><td style="padding:10px 16px;font-size:11px;color:#64748B;text-transform:uppercase;letter-spacing:0.5px;width:38%;font-weight:600;">Phòng ban</td><td style="padding:10px 16px;font-size:14px;color:#1E293B;">${esc(departmentName)}</td></tr>
                </table>
                <div style="text-align:center;">
                  <a href="${FRONTEND_URL}/it/queue?request=${esc(requestId)}" style="display:inline-block;background:#EF4444;color:#fff;font-size:14px;font-weight:700;padding:14px 32px;border-radius:8px;text-decoration:none;">Xử lý ngay</a>
                </div>`,
            }),
          });
          break;
        }

        case "sla_respond_breach": {
          const { requestId, requestTitle, recipientEmail, departmentName } = job.data;
          await sendGenericNotification({
            to:      recipientEmail,
            subject: `⏰ [IT Portal] SLA phản hồi vi phạm: "${esc(requestTitle)}"`,
            idempotencyKey: jobIdempotencyKey(job, [requestId, recipientEmail, "sla_respond_breach"]),
            html: emailLayout({
              badge: "SLA PHẢN HỒI",
              badgeStyle: "background:#FEF3C7;color:#92400E;",
              bodyHtml: `
                <p style="margin:0 0 6px;font-size:18px;font-weight:700;color:#F59E0B;">Yêu cầu đã vượt quá thời hạn SLA phản hồi!</p>
                <p style="margin:0 0 28px;font-size:14px;color:#64748B;line-height:1.6;">Yêu cầu sau đây chưa được phản hồi trong thời hạn quy định.</p>
                <table width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #E2E8F0;border-radius:10px;overflow:hidden;margin-bottom:28px;">
                  <tr><td style="padding:10px 16px;font-size:11px;color:#64748B;text-transform:uppercase;letter-spacing:0.5px;border-bottom:1px solid #F1F5F9;width:38%;font-weight:600;">Tiêu đề</td><td style="padding:10px 16px;font-size:14px;color:#1E293B;border-bottom:1px solid #F1F5F9;"><strong>${esc(requestTitle)}</strong></td></tr>
                  <tr style="background:#F8FAFC;"><td style="padding:10px 16px;font-size:11px;color:#64748B;text-transform:uppercase;letter-spacing:0.5px;width:38%;font-weight:600;">Phòng ban</td><td style="padding:10px 16px;font-size:14px;color:#1E293B;">${esc(departmentName)}</td></tr>
                </table>
                <div style="text-align:center;">
                  <a href="${FRONTEND_URL}/it/queue?request=${esc(requestId)}" style="display:inline-block;background:#F59E0B;color:#fff;font-size:14px;font-weight:700;padding:14px 32px;border-radius:8px;text-decoration:none;">Phản hồi ngay</a>
                </div>`,
            }),
          });
          break;
        }

        case "sla_escalation": {
          const { requestId, requestTitle, recipientEmail, departmentName, priority } = job.data;
          await sendGenericNotification({
            to:      recipientEmail,
            subject: `🚨 [IT Portal] URGENT - SLA Escalation: "${esc(requestTitle)}"`,
            idempotencyKey: jobIdempotencyKey(job, [requestId, recipientEmail, "sla_escalation"]),
            html: emailLayout({
              badge: "KHẨN CẤP",
              badgeStyle: "background:#FEE2E2;color:#991B1B;",
              bodyHtml: `
                <p style="margin:0 0 6px;font-size:18px;font-weight:700;color:#EF4444;">Yêu cầu cần được xử lý khẩn cấp!</p>
                <p style="margin:0 0 28px;font-size:14px;color:#64748B;line-height:1.6;">Sau 2 giờ vi phạm SLA vẫn chưa được xử lý.</p>
                <table width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #E2E8F0;border-radius:10px;overflow:hidden;margin-bottom:28px;">
                  <tr><td style="padding:10px 16px;font-size:11px;color:#64748B;text-transform:uppercase;letter-spacing:0.5px;border-bottom:1px solid #F1F5F9;width:38%;font-weight:600;">Tiêu đề</td><td style="padding:10px 16px;font-size:14px;color:#1E293B;border-bottom:1px solid #F1F5F9;"><strong>${esc(requestTitle)}</strong></td></tr>
                  <tr style="background:#F8FAFC;"><td style="padding:10px 16px;font-size:11px;color:#64748B;text-transform:uppercase;letter-spacing:0.5px;border-bottom:1px solid #F1F5F9;width:38%;font-weight:600;">Ưu tiên</td><td style="padding:10px 16px;font-size:14px;color:#EF4444;font-weight:700;border-bottom:1px solid #F1F5F9;">${esc(priority)}</td></tr>
                  <tr><td style="padding:10px 16px;font-size:11px;color:#64748B;text-transform:uppercase;letter-spacing:0.5px;width:38%;font-weight:600;">Phòng ban</td><td style="padding:10px 16px;font-size:14px;color:#1E293B;">${esc(departmentName)}</td></tr>
                </table>
                <div style="text-align:center;">
                  <a href="${FRONTEND_URL}/it/queue?request=${esc(requestId)}" style="display:inline-block;background:#EF4444;color:#fff;font-size:14px;font-weight:700;padding:14px 32px;border-radius:8px;text-decoration:none;">Xử lý ngay</a>
                </div>`,
            }),
          });
          break;
        }

        case "journey_step": {
          const { journeyId, journeyType, employeeName, stepTitle, recipientEmail } = job.data;
          await sendGenericNotification({
            to:      recipientEmail,
            subject: `[IT Portal] Bước mới cần xử lý: ${esc(stepTitle)}`,
            idempotencyKey: jobIdempotencyKey(job, [journeyId, recipientEmail, stepTitle]),
            html: emailLayout({
              badge: "BƯỚC MỚI",
              badgeStyle: "background:#E0E7FF;color:#3730A3;",
              bodyHtml: `
                <p style="margin:0 0 6px;font-size:18px;font-weight:700;color:#1E293B;">Có bước mới cần bạn xử lý</p>
                <p style="margin:0 0 28px;font-size:14px;color:#64748B;line-height:1.6;">Một bước trong hành trình <strong>${esc(journeyType)}</strong> đang chờ bạn thực hiện.</p>
                <table width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #E2E8F0;border-radius:10px;overflow:hidden;margin-bottom:28px;">
                  <tr><td style="padding:10px 16px;font-size:11px;color:#64748B;text-transform:uppercase;letter-spacing:0.5px;border-bottom:1px solid #F1F5F9;width:38%;font-weight:600;">Nhân viên</td><td style="padding:10px 16px;font-size:14px;color:#1E293B;border-bottom:1px solid #F1F5F9;">${esc(employeeName)}</td></tr>
                  <tr style="background:#F8FAFC;"><td style="padding:10px 16px;font-size:11px;color:#64748B;text-transform:uppercase;letter-spacing:0.5px;width:38%;font-weight:600;">Bước cần làm</td><td style="padding:10px 16px;font-size:14px;color:#1E293B;font-weight:700;">${esc(stepTitle)}</td></tr>
                </table>
                <div style="text-align:center;">
                  <a href="${FRONTEND_URL}/journeys/${esc(journeyId)}" style="display:inline-block;background:#10CFC9;color:#0F172A;font-size:14px;font-weight:700;padding:14px 32px;border-radius:8px;text-decoration:none;">Xem chi tiết</a>
                </div>`,
            }),
          });
          break;
        }

        case "approval_request": {
          const { approvalId, approvalToken, requestId, requestTitle, requestDescription, requestCategory, requestPriority, requestFormData, catalogItemName, departmentName, requesterName, requesterEmail, recipientEmail } = job.data;
          await sendApprovalRequestEmail({
            to:                 recipientEmail,
            approvalId:         approvalId ?? "",
            approvalToken:      approvalToken ?? "",
            requestId,
            requestTitle,
            requestDescription:  requestDescription ?? "",
            requestCategory:     requestCategory ?? "",
            requestPriority:     requestPriority ?? "",
            requestFormData:     requestFormData ?? null,
            catalogItemName:     catalogItemName ?? null,
            departmentName:      departmentName ?? null,
            requesterName:       requesterName ?? "",
            requesterEmail:      requesterEmail ?? "",
            idempotencyKey:      jobIdempotencyKey(job, [requestId, recipientEmail, "approval_request"]),
          });
          break;
        }

        case "notify_workflow": {
          const { userId, requestId, message } = job.data;
          const [user, request] = await Promise.all([
            prisma.user.findUnique({ where: { id: userId }, select: { email: true, name: true } }),
            prisma.request.findUnique({ where: { id: requestId }, select: { title: true } }),
          ]);
          if (!user?.email) { logger.warn({ jobId: job.id, userId }, "[Email] notify_workflow: user email not found"); break; }
          await sendGenericNotification({
            to: user.email,
            subject: `[IT Portal] Thông báo workflow: "${esc(request?.title ?? requestId)}"`,
            idempotencyKey: jobIdempotencyKey(job, [userId, requestId, message, "notify_workflow"]),
            html: emailLayout({
              badge: "WORKFLOW",
              badgeStyle: "background:#E0E7FF;color:#3730A3;",
              bodyHtml: `
                <p style="margin:0 0 6px;font-size:18px;font-weight:700;color:#1E293B;">Thông báo từ Workflow</p>
                <p style="margin:0 0 6px;font-size:14px;color:#64748B;">Xin chào <strong>${esc(user.name ?? "")}</strong>,</p>
                <p style="margin:0 0 28px;font-size:14px;color:#334155;line-height:1.7;">${esc(message ?? `Workflow thông báo cho yêu cầu ${requestId}`)}</p>
                <div style="text-align:center;">
                  <a href="${FRONTEND_URL}/requests/${esc(requestId)}" style="display:inline-block;background:#10CFC9;color:#0F172A;font-size:14px;font-weight:700;padding:14px 32px;border-radius:8px;text-decoration:none;">Xem yêu cầu</a>
                </div>`,
            }),
          });
          break;
        }

        case "step_assigned": {
          const { requestId, requestTitle, stepTitle, stepNote, assigneeId } = job.data;
          const assignee = await prisma.user.findUnique({ where: { id: assigneeId }, select: { email: true, name: true } });
          if (!assignee?.email) { logger.warn({ jobId: job.id, assigneeId }, "[Email] step_assigned: assignee email not found"); break; }
          await sendGenericNotification({
            to: assignee.email,
            subject: `[IT Portal] Bạn được giao bước mới: "${esc(stepTitle)}"`,
            idempotencyKey: jobIdempotencyKey(job, [requestId, assigneeId, stepTitle, "step_assigned"]),
            html: emailLayout({
              badge: "BƯỚC MỚI ĐƯỢC GIAO",
              badgeStyle: "background:#E0E7FF;color:#3730A3;",
              bodyHtml: `
                <p style="margin:0 0 6px;font-size:18px;font-weight:700;color:#1E293B;">Bạn có bước mới cần xử lý</p>
                <p style="margin:0 0 28px;font-size:14px;color:#64748B;line-height:1.6;">Xin chào <strong>${esc(assignee.name ?? "")}</strong>, bạn vừa được giao một bước trong yêu cầu hỗ trợ.</p>
                <table width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #E2E8F0;border-radius:10px;overflow:hidden;margin-bottom:28px;">
                  <tr><td style="padding:10px 16px;font-size:11px;color:#64748B;text-transform:uppercase;letter-spacing:0.5px;border-bottom:1px solid #F1F5F9;width:38%;font-weight:600;">Yêu cầu</td><td style="padding:10px 16px;font-size:14px;color:#1E293B;border-bottom:1px solid #F1F5F9;">${esc(requestTitle)}</td></tr>
                  <tr style="background:#F8FAFC;"><td style="padding:10px 16px;font-size:11px;color:#64748B;text-transform:uppercase;letter-spacing:0.5px;width:38%;font-weight:600;${stepNote ? "border-bottom:1px solid #F1F5F9;" : ""}">Bước cần làm</td><td style="padding:10px 16px;font-size:14px;color:#1E293B;font-weight:700;${stepNote ? "border-bottom:1px solid #F1F5F9;" : ""}">${esc(stepTitle)}</td></tr>
                  ${stepNote ? `<tr><td style="padding:10px 16px;font-size:11px;color:#64748B;text-transform:uppercase;letter-spacing:0.5px;width:38%;font-weight:600;">Ghi chú</td><td style="padding:10px 16px;font-size:14px;color:#475569;">${esc(stepNote)}</td></tr>` : ""}
                </table>
                <div style="text-align:center;">
                  <a href="${FRONTEND_URL}/requests/${esc(requestId)}" style="display:inline-block;background:#10CFC9;color:#0F172A;font-size:14px;font-weight:700;padding:14px 32px;border-radius:8px;text-decoration:none;">Xem yêu cầu</a>
                </div>`,
            }),
          });
          break;
        }

        case "workflow_approval_request": {
          const { approverId, instanceId, nodeId, requestId } = job.data;
          const [approver, request] = await Promise.all([
            prisma.user.findUnique({ where: { id: approverId }, select: { email: true, name: true } }),
            prisma.request.findUnique({ where: { id: requestId }, select: { title: true } }),
          ]);
          if (!approver?.email) { logger.warn({ jobId: job.id, approverId }, "[Email] workflow_approval_request: approver email not found"); break; }
          await sendGenericNotification({
            to: approver.email,
            subject: `[IT Portal] Workflow cần phê duyệt: "${esc(request?.title ?? requestId)}"`,
            idempotencyKey: jobIdempotencyKey(job, [approverId, instanceId, nodeId, requestId, "workflow_approval_request"]),
            html: emailLayout({
              badge: "CẦN PHÊ DUYỆT",
              badgeStyle: "background:#FEF3C7;color:#92400E;",
              bodyHtml: `
                <p style="margin:0 0 6px;font-size:18px;font-weight:700;color:#1E293B;">Workflow đang chờ phê duyệt</p>
                <p style="margin:0 0 6px;font-size:14px;color:#64748B;">Xin chào <strong>${esc(approver.name ?? "")}</strong>,</p>
                <p style="margin:0 0 28px;font-size:14px;color:#334155;line-height:1.7;">Một bước phê duyệt trong workflow đang chờ bạn xử lý cho yêu cầu <strong>${esc(request?.title ?? requestId)}</strong>.</p>
                <div style="text-align:center;">
                  <a href="${FRONTEND_URL}/approvals/pending" style="display:inline-block;background:#10CFC9;color:#0F172A;font-size:14px;font-weight:700;padding:14px 32px;border-radius:8px;text-decoration:none;">Phê duyệt / Từ chối</a>
                </div>`,
            }),
          });
          break;
        }

        case "scheduled_report": {
          const recipient = await prisma.reportScheduleRunRecipient.findUnique({
            where: { id: job.data.recipientId },
            include: { run: { include: { schedule: true } } },
          });
          if (!recipient || recipient.status === "SENT") break;

          const claim = await prisma.reportScheduleRunRecipient.updateMany({
            where: { id: recipient.id, status: { in: ["PENDING", "FAILED"] } },
            data: { status: "SENDING", error: null },
          });
          if (claim.count !== 1) break;

          try {
            await sendGenericNotification({
              to: recipient.recipient,
              subject: `[EMS] Báo cáo định kỳ: ${recipient.run.schedule.name}`,
              idempotencyKey: recipient.idempotencyKey,
              html: emailLayout({
                badge: "BÁO CÁO ĐỊNH KỲ",
                badgeStyle: "background:#DBEAFE;color:#1E40AF;",
                bodyHtml: `
                  <p style="margin:0 0 6px;font-size:18px;font-weight:700;color:#1E293B;">Báo cáo định kỳ</p>
                  <p style="margin:0 0 16px;font-size:14px;color:#64748B;line-height:1.6;">Báo cáo định kỳ <strong>${esc(recipient.run.schedule.name)}</strong> đã được tạo.</p>
                  <p style="margin:0 0 20px;font-size:13px;color:#475569;">Loại báo cáo: <strong>${esc(recipient.run.schedule.reportType)}</strong> · Kỳ chạy: <strong>${esc(recipient.run.scheduledFor.toISOString())}</strong></p>
                  <pre style="white-space:pre-wrap;font-size:12px;border:1px solid #E2E8F0;padding:12px;border-radius:6px;background:#F8FAFC;max-height:480px;overflow:auto;">${esc(recipient.run.csv)}</pre>
                `,
              }),
            });
            await prisma.reportScheduleRunRecipient.update({
              where: { id: recipient.id },
              data: { status: "SENT", sentAt: new Date(), error: null },
            });
          } catch (err) {
            await prisma.reportScheduleRunRecipient.update({
              where: { id: recipient.id },
              data: { status: "FAILED", error: shortError(err) },
            });
            throw err;
          }
          break;
        }
        case "booking_approval_request": {
          const payload = job.data;
          console.log(`📥 PAYLOAD WORKER NHẬN ĐƯỢC [${job.name}]:`, { description: payload?.description, detail: payload?.detail });
          const { bookingId, title, roomName: rawRoomName, startTime, endTime, userId } = payload;
          const meetingDesc = payload?.description || payload?.detail || "";
          const roomName = (rawRoomName || "").replace(/\(\s*\)/g, "").trim() || "Phòng họp";
          const user = await prisma.user.findUnique({ where: { id: userId }, select: { email: true, name: true } });
          const defaultApprovers = ["it@coteccons.vn"];
          const targetEmails = process.env.ROOM_APPROVER_EMAILS
            ? process.env.ROOM_APPROVER_EMAILS.split(",").map((e: string) => e.trim().toLowerCase()).filter(Boolean)
            : defaultApprovers;

          const subject = `[EMS] Yêu cầu duyệt phòng: ${title}`;

          const fmtDateTime = (iso: string) => {
            const d = new Date(iso);
            return isNaN(d.getTime()) ? "—" : d.toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", hour12: false });
          };
          const timeRangeStr = `${fmtDateTime(startTime)} - ${fmtDateTime(endTime)}`;

          for (const email of targetEmails) {
            if (!email) continue;
            try {
              await sendGenericNotification({
                to: email,
                subject,
                idempotencyKey: jobIdempotencyKey(job, [bookingId, job.name, email, Date.now()]),
                html: emailLayout({
                  badge: "CẦN PHÊ DUYỆT",
                  badgeStyle: "background:#FEF3C7;color:#92400E;",
                  bodyHtml: `
                    <p style="margin:0 0 6px;font-size:18px;font-weight:700;color:#1E293B;">Yêu cầu phê duyệt</p>
                    <p style="margin:0 0 28px;font-size:14px;color:#64748B;line-height:1.6;">Xin chào Ban Quản trị phòng họp,<br/>Có một yêu cầu đặt phòng VIP mới từ <strong>${esc(user?.name || "Người dùng")}</strong> (<a href="mailto:${esc(user?.email || "")}" style="color:#2563EB;">${esc(user?.email || "—")}</a>) cần bạn phê duyệt.</p>
                    <table width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #E2E8F0;border-radius:8px;overflow:hidden;border-collapse:collapse;background:#FFFFFF;margin-bottom:24px;">
                      <tr>
                        <td width="35%" style="padding:12px 16px;border-bottom:1px solid #F1F5F9;color:#64748B;font-size:13px;vertical-align:top;">📍 Phòng họp</td>
                        <td width="65%" style="padding:12px 16px;border-bottom:1px solid #F1F5F9;color:#0F172A;font-size:14px;font-weight:500;vertical-align:top;">${esc(roomName)}</td>
                      </tr>
                      <tr>
                        <td width="35%" style="padding:12px 16px;border-bottom:1px solid #F1F5F9;color:#64748B;font-size:13px;vertical-align:top;">📝 Nội dung</td>
                        <td width="65%" style="padding:12px 16px;border-bottom:1px solid #F1F5F9;color:#0F172A;font-size:14px;vertical-align:top;">${renderMeetingDetails(meetingDesc)}</td>
                      </tr>
                      <tr>
                        <td width="35%" style="padding:12px 16px;color:#64748B;font-size:13px;vertical-align:top;">🗓️ Thời gian</td>
                        <td width="65%" style="padding:12px 16px;color:#0F172A;font-size:14px;font-weight:500;vertical-align:top;">${esc(timeRangeStr)}</td>
                      </tr>
                    </table>
                    <div style="text-align:center;">
                      <a href="${FRONTEND_URL}/booking/requests?bookingId=${bookingId}" style="display:inline-block;margin-top:24px;padding:10px 24px;background:#16315E;color:#FFFFFF;text-decoration:none;border-radius:6px;font-weight:600;font-size:14px;">Xem và Phê duyệt</a>
                    </div>
                  `,
                }),
              });

              // Song song gửi thông báo Microsoft Teams cho người duyệt
              teamsQueue.add("booking_approval_request", {
                recipientEmail: email,
                bookingId,
                title,
                roomName,
                startTime,
                endTime,
                requesterName: user?.name,
                requesterEmail: user?.email,
                description: meetingDesc,
              }, { jobId: `teams-booking-app-req-${bookingId}-${email}-${Date.now()}` }).catch((err) => {
                logger.warn({ err, email }, "[Email->Teams] Failed to enqueue booking_approval_request Teams notification");
              });
            } catch (error: any) {
              console.error('❌ LỖI GỬI MAIL:', error.response?.data || error.message);
              throw error;
            }
          }
          break;
        }

        case "booking_created": {
          const payload = job.data;
          console.log('📥 PAYLOAD WORKER NHẬN ĐƯỢC [booking_created]:', { description: payload?.description, detail: payload?.detail });
          const {
            bookingId, title, roomName: rawRoomName, startTime, endTime,
            userId, isUpdate, detail, description, teamsMeetingUrl,
            attendees: attendeeEmails = [],
            externalEmails: externalEmailsList = [],
          } = payload;
          const meetingDesc = description || detail;
          const roomName = (rawRoomName || "").replace(/\(\s*\)/g, "").trim() || "Phòng họp";

          const organizer = await prisma.user.findUnique({ where: { id: userId }, select: { email: true, name: true } });
          if (!organizer?.email) {
            logger.warn({ jobId: job.id, userId }, "[Email] booking_created: organizer not found, skipping");
            break;
          }

          const isUpdateFlag = !!isUpdate;
          const subjectPrefix = isUpdateFlag ? "Cập nhật đặt phòng" : "Xác nhận đặt phòng";
          const badge = isUpdateFlag ? "CẬP NHẬT" : "ĐẶT PHÒNG";
          const badgeStyle = isUpdateFlag ? "background:#DBEAFE;color:#1E40AF;" : "background:#D1FAE5;color:#065F46;";

          const fmtDateTime = (iso: string) => {
            const d = new Date(iso);
            return isNaN(d.getTime()) ? "—" : d.toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", hour12: false });
          };
          const timeDisplay = `${fmtDateTime(startTime)} - ${fmtDateTime(endTime)}`;

          const buildHtml = (recipientRole: "organizer" | "attendee" | "external" | "cc") => emailLayout({
            badge,
            badgeStyle,
            bodyHtml: `
              <p style="margin:0 0 8px;font-size:20px;font-weight:700;color:#1E293B;">${isUpdateFlag ? "Cập nhật đặt phòng thành công" : "Đặt phòng thành công"}</p>
              <p style="margin:0 0 24px;font-size:14px;color:#64748B;line-height:1.6;">
                Xin chào <strong>${esc(organizer.name ?? "Anh/Chị")}</strong>, ${
                  recipientRole !== "organizer"
                    ? `bạn được mời tham dự cuộc họp bởi <strong>${esc(organizer.name ?? organizer.email)}</strong>.`
                    : `lượt đặt phòng của bạn ${isUpdateFlag ? "đã được cập nhật" : "đặt"} thành công.`
                }
              </p>

              <div style="background:#FFFFFF;border:1px solid #E2E8F0;border-radius:8px;overflow:hidden;margin-bottom:24px;">
                <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;font-size:14px;">
                  <tr>
                    <td width="35%" style="padding:12px 16px;border-bottom:1px solid #F1F5F9;color:#64748B;font-size:13px;vertical-align:top;">📍 Phòng họp</td>
                    <td width="65%" style="padding:12px 16px;border-bottom:1px solid #F1F5F9;color:#0F172A;font-size:14px;font-weight:500;vertical-align:top;">${esc(roomName)}</td>
                  </tr>
                  <tr>
                    <td width="35%" style="padding:12px 16px;border-bottom:1px solid #F1F5F9;color:#64748B;font-size:13px;vertical-align:top;">📝 Nội dung</td>
                    <td width="65%" style="padding:12px 16px;border-bottom:1px solid #F1F5F9;color:#0F172A;font-size:14px;vertical-align:top;">${renderMeetingDetails(meetingDesc)}</td>
                  </tr>
                  <tr>
                    <td width="35%" style="padding:12px 16px;border-bottom:1px solid #F1F5F9;color:#64748B;font-size:13px;vertical-align:top;">🗓️ Thời gian</td>
                    <td width="65%" style="padding:12px 16px;border-bottom:1px solid #F1F5F9;color:#0F172A;font-size:14px;font-weight:500;vertical-align:top;">${esc(timeDisplay)}</td>
                  </tr>
                  <tr>
                    <td width="35%" style="padding:12px 16px;color:#64748B;font-size:13px;vertical-align:top;">👤 Người tổ chức</td>
                    <td width="65%" style="padding:12px 16px;color:#0F172A;font-size:14px;font-weight:500;vertical-align:top;">${esc(organizer.name ?? organizer.email)}</td>
                  </tr>
                </table>
              </div>

              <div style="background:#F0FDFA;border-left:4px solid #10CFC9;padding:14px 18px;border-radius:4px;margin-bottom:24px;">
                <p style="margin:0;font-size:13px;color:#0F172A;line-height:1.6;">
                  💡 <strong>Lưu ý:</strong> Lịch đã được đồng bộ vào Outlook — nhắc nhở tự động <strong>trước 15 phút</strong>.
                </p>
              </div>

              <div style="text-align:center;">
                ${teamsMeetingUrl ? `
                <a href="${esc(teamsMeetingUrl)}"
                   style="display:inline-block;margin-top:24px;padding:10px 24px;background:#16315E;color:#FFFFFF;text-decoration:none;border-radius:6px;font-weight:600;font-size:14px;margin-right:10px;">
                  🎥 Tham gia Microsoft Teams
                </a>` : ""}
                <a href="${FRONTEND_URL}/booking/requests?bookingId=${bookingId}"
                   style="display:inline-block;margin-top:24px;padding:10px 24px;background:#16315E;color:#FFFFFF;text-decoration:none;border-radius:6px;font-weight:600;font-size:14px;">
                  Xem chi tiết đặt phòng
                </a>
              </div>
            `,
          });

          const meetingTitle = title || `Họp phòng: ${roomName}`;
          const icsContent = [
            "BEGIN:VCALENDAR",
            "VERSION:2.0",
            "PRODID:-//Coteccons EMS//Meeting Booking System//EN",
            "CALSCALE:GREGORIAN",
            "METHOD:REQUEST",
            "BEGIN:VEVENT",
            `UID:booking-${bookingId || Date.now()}@coteccons.vn`,
            `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, "").split(".")[0]}Z`,
            `DTSTART:${new Date(startTime).toISOString().replace(/[-:]/g, "").split(".")[0]}Z`,
            `DTEND:${new Date(endTime).toISOString().replace(/[-:]/g, "").split(".")[0]}Z`,
            `SUMMARY:${meetingTitle.replace(/[\r\n]+/g, " ")}`,
            `DESCRIPTION:Đặt phòng họp ${roomName}.\\nThời gian: ${timeDisplay}`,
            `LOCATION:${roomName.replace(/[\r\n]+/g, " ")}`,
            "STATUS:CONFIRMED",
            `ORGANIZER;CN=${organizer.name || "Coteccons EMS"}:mailto:${organizer.email}`,
            `ATTENDEE;CUTYPE=INDIVIDUAL;ROLE=REQ-PARTICIPANT;PARTSTAT=ACCEPTED;CN=${organizer.email}:mailto:${organizer.email}`,
            "END:VEVENT",
            "END:VCALENDAR",
          ].join("\r\n");

          // ── Build deduplicated recipient list ──────────────────────────────
          const seenEmails = new Set<string>();
          type Recipient = { email: string; role: "organizer" | "attendee" | "external" | "cc" };
          const recipients: Recipient[] = [];

          const addRecipient = (email: string, role: Recipient["role"]) => {
            const lower = email.trim().toLowerCase();
            if (!lower || !lower.includes("@")) return;
            if (seenEmails.has(lower)) return;
            seenEmails.add(lower);
            recipients.push({ email: email.trim(), role });
          };

          addRecipient(payload.to || organizer.email, "organizer");
          for (const e of normalizeCcEmails(attendeeEmails)) addRecipient(e, "attendee");
          for (const e of normalizeCcEmails(externalEmailsList)) addRecipient(e, "external");
          const normalizedCcList = normalizeCcEmails(payload.cc || payload.ccEmails);
          for (const e of normalizedCcList) addRecipient(e, "cc");

          logger.info(
            { bookingId, isUpdate: isUpdateFlag, recipientCount: recipients.length },
            "[Email] booking_created: sending invite emails",
          );

          await Promise.allSettled(
            recipients.map(async ({ email, role }) => {
              const idempotencyKey = `booking-${bookingId}-${isUpdateFlag ? "update" : "invite"}-${email.toLowerCase()}-${Date.now()}`;
              try {
                await withEmailDeliveryLog(
                  {
                    idempotencyKey,
                    type: "GENERIC_NOTIFICATION",
                    to: email,
                    subject: `[EMS] ${subjectPrefix}: "${title}"`,
                    entityType: "booking",
                    entityId: bookingId,
                  },
                  async () => {
                    const mailer = await import("../lib/mailer");
                    await mailer.sendGenericNotification({
                      to: email,
                      subject: `[EMS] ${subjectPrefix}: "${title}"`,
                      idempotencyKey,
                      html: buildHtml(role),
                      attachments: [
                        {
                          filename: "meeting.ics",
                          content: icsContent,
                          contentType: "text/calendar; method=REQUEST; charset=UTF-8",
                        },
                      ],
                      icalEvent: {
                        filename: "meeting.ics",
                        method: "REQUEST",
                        content: icsContent,
                      },
                    });
                  },
                );
              } catch (err: any) {
                console.error('❌ LỖI GỬI MAIL:', err.response?.data || err.message);
                logger.error({ err, bookingId, email, role }, "[Email] booking_created: failed to send invite to recipient");
              }
            }),
          );

          // Song song gửi thông báo Microsoft Teams cho người đặt phòng
          if (organizer.email) {
            teamsQueue.add("booking_created", {
              recipientEmail: organizer.email,
              bookingId,
              title,
              roomName,
              startTime,
              endTime,
              organizerName: organizer.name,
              teamsMeetingUrl,
              isUpdate: isUpdateFlag,
            }, { jobId: `teams-booking-created-${bookingId}-${Date.now()}` }).catch((err) => {
              logger.warn({ err, bookingId }, "[Email->Teams] Failed to enqueue booking_created Teams notification");
            });
          }

          break;
        }

        case "teabreak_requested": {
          const { bookingId, roomName: rawRoomName, userEmail, startTime, endTime, attendeesNumber, teabreakBudget, description, adminEmail } = job.data;
          const roomName = (rawRoomName || "").replace(/\(\s*\)/g, "").trim() || "Phòng họp";
          const targetAdmin = adminEmail || process.env.ADMIN_EMAIL || "admin@coteccons.vn";
          
          const fmtDateTime = (iso: string) => {
            if (!iso) return "—";
            const d = new Date(iso);
            return isNaN(d.getTime()) ? "—" : d.toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", hour12: false });
          };
          const timeDisplay = endTime ? `${fmtDateTime(startTime)} - ${fmtDateTime(endTime)}` : fmtDateTime(startTime);
          
          const subject = `Yêu cầu Teabreak mới - ${roomName}`;

          try {
            await sendGenericNotification({
              to: targetAdmin,
              subject,
              idempotencyKey: jobIdempotencyKey(job, [bookingId, "teabreak_requested", Date.now()]),
              html: emailLayout({
                badge: "TEABREAK",
                badgeStyle: "background:#FEF3C7;color:#92400E;",
                bodyHtml: `
                  <p style="margin:0 0 16px;font-size:18px;font-weight:700;color:#1E293B;">Yêu cầu Teabreak mới</p>
                  <p style="margin:0 0 24px;font-size:14px;color:#334155;line-height:1.6;">
                    Có một yêu cầu chuẩn bị Teabreak mới từ <strong>${esc(userEmail || "Người dùng")}</strong>.
                  </p>
                  
                  <div style="background:#FFFFFF;border:1px solid #E2E8F0;border-radius:8px;overflow:hidden;margin-bottom:24px;">
                    <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;font-size:14px;">
                      <tr>
                        <td width="35%" style="padding:12px 16px;border-bottom:1px solid #F1F5F9;color:#64748B;font-size:13px;vertical-align:top;">📍 Phòng họp</td>
                        <td width="65%" style="padding:12px 16px;border-bottom:1px solid #F1F5F9;color:#0F172A;font-size:14px;font-weight:500;vertical-align:top;">${esc(roomName)}</td>
                      </tr>
                      <tr>
                        <td width="35%" style="padding:12px 16px;border-bottom:1px solid #F1F5F9;color:#64748B;font-size:13px;vertical-align:top;">🗓️ Thời gian</td>
                        <td width="65%" style="padding:12px 16px;border-bottom:1px solid #F1F5F9;color:#0F172A;font-size:14px;font-weight:500;vertical-align:top;">${esc(timeDisplay)}</td>
                      </tr>
                      <tr>
                        <td width="35%" style="padding:12px 16px;border-bottom:1px solid #F1F5F9;color:#64748B;font-size:13px;vertical-align:top;">👥 Số người</td>
                        <td width="65%" style="padding:12px 16px;border-bottom:1px solid #F1F5F9;color:#0F172A;font-size:14px;font-weight:500;vertical-align:top;">${attendeesNumber ? attendeesNumber : "—"}</td>
                      </tr>
                      <tr>
                        <td width="35%" style="padding:12px 16px;border-bottom:1px solid #F1F5F9;color:#64748B;font-size:13px;vertical-align:top;">☕ Dịch vụ Teabreak</td>
                        <td width="65%" style="padding:12px 16px;border-bottom:1px solid #F1F5F9;color:#0F172A;font-size:14px;font-weight:500;vertical-align:top;"><span style="color:#92400E;background:#FEF3C7;padding:3px 10px;border-radius:4px;font-weight:600;font-size:13px;border:1px solid #FDE68A;">Có</span></td>
                      </tr>
                      <tr>
                        <td width="35%" style="padding:12px 16px;color:#64748B;font-size:13px;vertical-align:top;">📝 Mô tả</td>
                        <td width="65%" style="padding:12px 16px;color:#0F172A;font-size:14px;vertical-align:top;">${renderMeetingDetails(description)}</td>
                      </tr>
                    </table>
                  </div>

                  <div style="text-align:center;margin-top:24px;">
                    <a href="${process.env.NEXT_PUBLIC_APP_URL || FRONTEND_URL}/booking/requests?bookingId=${bookingId}" style="display:inline-block;padding:12px 24px;background:#0F172A;color:#FFFFFF;text-decoration:none;border-radius:6px;font-weight:500;font-size:14px;">Xem chi tiết đặt phòng</a>
                  </div>
                `,
              }),
            });
          } catch (error: any) {
            console.error('❌ LỖI GỬI MAIL:', error.response?.data || error.message);
            throw error;
          }
          break;
        }

        case "booking_waiting_approval": {
          const payload = job.data;
          const { bookingId, title, roomName: rawRoomName, startTime, endTime, userId } = payload;
          const roomName = (rawRoomName || "").replace(/\(\s*\)/g, "").trim() || "Phòng họp";
          const user = await prisma.user.findUnique({ where: { id: userId }, select: { email: true, name: true } });
          if (!user?.email) break;

          const fmtDateTime = (iso: string) => {
            const d = new Date(iso);
            return isNaN(d.getTime()) ? "—" : d.toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", hour12: false });
          };
          const timeRangeStr = `${fmtDateTime(startTime)} - ${fmtDateTime(endTime)}`;

          await sendGenericNotification({
            to: user.email,
            subject: `[EMS] Đang chờ duyệt đặt phòng: "${esc(title)}"`,
            idempotencyKey: jobIdempotencyKey(job, [bookingId, "booking_waiting_approval", Date.now()]),
            html: emailLayout({
              badge: "CHỜ PHÊ DUYỆT",
              badgeStyle: "background:#FEF3C7;color:#92400E;",
              bodyHtml: `
                <p style="margin:0 0 6px;font-size:18px;font-weight:700;color:#1E293B;">Yêu cầu đang chờ duyệt</p>
                <p style="margin:0 0 24px;font-size:14px;color:#64748B;line-height:1.6;">Xin chào <strong>${esc(user.name ?? "")}</strong>,<br/>Yêu cầu đặt phòng của bạn đã được ghi nhận và đang chờ Admin phê duyệt.</p>
                <table width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #E2E8F0;border-radius:8px;overflow:hidden;border-collapse:collapse;background:#FFFFFF;margin-bottom:24px;">
                  <tr>
                    <td width="35%" style="padding:12px 16px;border-bottom:1px solid #F1F5F9;color:#64748B;font-size:13px;vertical-align:top;">📍 Phòng họp</td>
                    <td width="65%" style="padding:12px 16px;border-bottom:1px solid #F1F5F9;color:#0F172A;font-size:14px;font-weight:500;vertical-align:top;">${esc(roomName)}</td>
                  </tr>
                  <tr>
                    <td width="35%" style="padding:12px 16px;color:#64748B;font-size:13px;vertical-align:top;">🗓️ Thời gian</td>
                    <td width="65%" style="padding:12px 16px;color:#0F172A;font-size:14px;font-weight:500;vertical-align:top;">${esc(timeRangeStr)}</td>
                  </tr>
                </table>
                <div style="text-align:center;">
                  <a href="${FRONTEND_URL}/booking/requests?bookingId=${bookingId}" style="display:inline-block;padding:10px 24px;background:#16315E;color:#FFFFFF;text-decoration:none;border-radius:6px;font-weight:600;font-size:14px;">Xem tiến độ</a>
                </div>
              `,
            }),
          });
          break;
        }

        case "booking_step_approved": {
          const payload = job.data;
          const { bookingId, title, stepName, userId } = payload;
          const user = await prisma.user.findUnique({ where: { id: userId }, select: { email: true, name: true } });
          const recipientEmail = payload.to || user?.email;
          if (!recipientEmail) break;

          await sendGenericNotification({
            to: recipientEmail,
            subject: `[EMS] Đã duyệt ${stepName}: "${esc(title)}"`,
            idempotencyKey: jobIdempotencyKey(job, [bookingId, stepName, "booking_step_approved", Date.now()]),
            html: emailLayout({
              badge: "ĐÃ DUYỆT BƯỚC",
              badgeStyle: "background:#DCFCE7;color:#166534;",
              bodyHtml: `
                <p style="margin:0 0 6px;font-size:18px;font-weight:700;color:#1E293B;">Đã duyệt ${esc(stepName)}</p>
                <p style="margin:0 0 24px;font-size:14px;color:#64748B;line-height:1.6;">Xin chào <strong>${esc(user?.name ?? "")}</strong>,<br/>Yêu cầu đặt phòng của bạn đã được duyệt bước <strong>${esc(stepName)}</strong>.</p>
                <div style="text-align:center;">
                  <a href="${FRONTEND_URL}/booking/requests?bookingId=${bookingId}" style="display:inline-block;padding:10px 24px;background:#16315E;color:#FFFFFF;text-decoration:none;border-radius:6px;font-weight:600;font-size:14px;">Xem chi tiết</a>
                </div>
              `,
            }),
          });
          break;
        }

        case "booking_step_rejected": {
          const payload = job.data;
          const { bookingId, title, stepName, userId, reason } = payload;
          const user = await prisma.user.findUnique({ where: { id: userId }, select: { email: true, name: true } });
          const recipientEmail = payload.to || user?.email;
          if (!recipientEmail) break;

          const reasonHtml = reason && String(reason).trim()
            ? `
                <div style="margin:0 0 24px;padding:12px 16px;background:#FEF2F2;border-left:4px solid #EF4444;border-radius:4px;text-align:left;">
                  <p style="margin:0 0 4px;font-size:13px;font-weight:600;color:#991B1B;">Lý do từ chối:</p>
                  <p style="margin:0;font-size:14px;color:#7F1D1D;line-height:1.5;white-space:pre-wrap;">${esc(String(reason).trim())}</p>
                </div>
              `
            : "";

          await sendGenericNotification({
            to: recipientEmail,
            subject: `[EMS] Bị từ chối ${stepName}: "${esc(title)}"`,
            idempotencyKey: jobIdempotencyKey(job, [bookingId, stepName, "booking_step_rejected", Date.now()]),
            html: emailLayout({
              badge: "BỊ TỪ CHỐI BƯỚC",
              badgeStyle: "background:#FEE2E2;color:#991B1B;",
              bodyHtml: `
                <p style="margin:0 0 6px;font-size:18px;font-weight:700;color:#1E293B;">Từ chối ${esc(stepName)}</p>
                <p style="margin:0 0 20px;font-size:14px;color:#64748B;line-height:1.6;">Xin chào <strong>${esc(user?.name ?? "")}</strong>,<br/>Yêu cầu đặt phòng của bạn đã bị từ chối ở bước <strong>${esc(stepName)}</strong>.</p>
                ${reasonHtml}
                <div style="text-align:center;">
                  <a href="${FRONTEND_URL}/booking/requests?bookingId=${bookingId}" style="display:inline-block;padding:10px 24px;background:#16315E;color:#FFFFFF;text-decoration:none;border-radius:6px;font-weight:600;font-size:14px;">Xem chi tiết</a>
                </div>
              `,
            }),
          });
          break;
        }

        case "booking_cancelled": {
          const payload = job.data;
          const { bookingId, title, roomName: rawRoomName, startTime, endTime, userId, detail, description, reason } = payload;
          const meetingDesc = description || detail || "";
          const roomName = (rawRoomName || "").replace(/\(\s*\)/g, "").trim() || "Phòng họp";

          const organizer = await prisma.user.findUnique({ where: { id: userId }, select: { email: true, name: true } });
          const fmtDateTime = (iso: string) => {
            const d = new Date(iso);
            return isNaN(d.getTime()) ? "—" : d.toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", hour12: false });
          };
          const timeDisplay = `${fmtDateTime(startTime)} - ${fmtDateTime(endTime)}`;

          const reasonHtml = reason && String(reason).trim()
            ? `
                <div style="margin:0 0 20px;padding:12px 16px;background:#FEF2F2;border-left:4px solid #EF4444;border-radius:4px;text-align:left;">
                  <p style="margin:0 0 4px;font-size:13px;font-weight:600;color:#991B1B;">Lý do hủy phòng:</p>
                  <p style="margin:0;font-size:14px;color:#7F1D1D;line-height:1.5;white-space:pre-wrap;">${esc(String(reason).trim())}</p>
                </div>
              `
            : "";

          const bReq = await prisma.bookingRequest.findFirst({
            where: { bookingId },
            select: { attendees: true, cc: true, external: true },
          });

          const seenEmails = new Set<string>();
          const recipients: string[] = [];

          const addEmail = (raw: unknown) => {
            if (!raw) return;
            const emails = normalizeCcEmails(raw);
            for (const em of emails) {
              const lower = em.trim().toLowerCase();
              if (lower && lower.includes("@") && !seenEmails.has(lower)) {
                seenEmails.add(lower);
                recipients.push(em.trim());
              }
            }
          };

          if (payload.to) addEmail(payload.to);
          if (payload.userEmail) addEmail(payload.userEmail);
          if (payload.email) addEmail(payload.email);
          if (organizer?.email) addEmail(organizer.email);
          if (payload.cc || payload.ccEmails) addEmail(payload.cc || payload.ccEmails);
          if (bReq?.attendees) addEmail(bReq.attendees);
          if (bReq?.cc) addEmail(bReq.cc);
          if (bReq?.external) addEmail(bReq.external);

          if (recipients.length === 0) {
            logger.warn({ jobId: job.id, bookingId }, "[Email] booking_cancelled: no recipients found");
            break;
          }

          const meetingTitle = title || `Họp phòng: ${roomName}`;
          const icsCancelContent = [
            "BEGIN:VCALENDAR",
            "VERSION:2.0",
            "PRODID:-//Coteccons EMS//Meeting Booking System//EN",
            "CALSCALE:GREGORIAN",
            "METHOD:CANCEL",
            "BEGIN:VEVENT",
            `UID:booking-${bookingId || Date.now()}@coteccons.vn`,
            `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, "").split(".")[0]}Z`,
            `DTSTART:${new Date(startTime).toISOString().replace(/[-:]/g, "").split(".")[0]}Z`,
            `DTEND:${new Date(endTime).toISOString().replace(/[-:]/g, "").split(".")[0]}Z`,
            `SUMMARY:ĐÃ HỦY: ${meetingTitle.replace(/[\r\n]+/g, " ")}`,
            `DESCRIPTION:Cuộc họp tại phòng ${roomName} đã bị hủy.\\nThời gian: ${timeDisplay}`,
            `LOCATION:${roomName.replace(/[\r\n]+/g, " ")}`,
            "STATUS:CANCELLED",
            `ORGANIZER;CN=${organizer?.name || "Coteccons EMS"}:mailto:${organizer?.email || "no-reply@coteccons.vn"}`,
            "END:VEVENT",
            "END:VCALENDAR",
          ].join("\r\n");

          const cancelData: BookingEmailTemplateData = payload.data || {
            title: title || `Họp phòng: ${roomName}`,
            roomName: roomName,
            description: meetingDesc,
            startTime: startTime,
            endTime: endTime,
            organizerName: organizer?.name || payload.userName || "Người đặt phòng",
            organizerEmail: organizer?.email || payload.to,
            bookingId: bookingId,
          };

          const cancelHtml = generateBookingEmailTemplate(cancelData, "CANCELLED", reason);

          await Promise.allSettled(
            recipients.map(async (email) => {
              const idempotencyKey = `booking-${bookingId}-cancelled-${email.toLowerCase()}-${Date.now()}`;
              try {
                await withEmailDeliveryLog(
                  {
                    idempotencyKey,
                    type: "GENERIC_NOTIFICATION",
                    to: email,
                    subject: `[EMS] Đã hủy đặt phòng: ${title}`,
                    entityType: "booking",
                    entityId: bookingId,
                  },
                  async () => {
                    const mailer = await import("../lib/mailer");
                    await mailer.sendGenericNotification({
                      to: email,
                      subject: `[EMS] Đã hủy đặt phòng: ${title}`,
                      idempotencyKey,
                      html: cancelHtml,
                      attachments: [
                        {
                          filename: "meeting.ics",
                          content: icsCancelContent,
                          contentType: "text/calendar; method=CANCEL; charset=UTF-8",
                        },
                      ],
                      icalEvent: {
                        filename: "meeting.ics",
                        method: "CANCEL",
                        content: icsCancelContent,
                      },
                    });
                  },
                );
              } catch (err: any) {
                logger.error({ err, bookingId, email }, "[Email] booking_cancelled: failed to send cancel email");
              }
            }),
          );

          // Song song gửi thông báo Microsoft Teams khi hủy phòng
          if (organizer?.email) {
            teamsQueue.add("booking_cancelled", {
              recipientEmail: organizer.email,
              bookingId,
              title: meetingTitle,
              roomName,
              startTime,
              endTime,
              reason,
              organizerName: organizer.name,
            }, { jobId: `teams-booking-cancelled-${bookingId}-${Date.now()}` }).catch((err) => {
              logger.warn({ err, bookingId }, "[Email->Teams] Failed to enqueue booking_cancelled Teams notification");
            });
          }

          break;
        }

        case "booking_teabreak_notify": {
          const payload = job.data;
          const { bookingId, title, roomName: rawRoomName, startTime, endTime, userId, teabreakBudget } = payload;
          const meetingDesc = payload?.description || payload?.detail;
          const roomName = (rawRoomName || "").replace(/\(\s*\)/g, "").trim() || "Phòng họp";
          const requester = await prisma.user.findUnique({ where: { id: userId }, select: { email: true, name: true } });
          
          // Teabreak admin emails (informational only)
          const teabreakAdminEmails = ["it@coteccons.vn"];

          const fmtDateTime = (iso: string) => {
            const d = new Date(iso);
            return isNaN(d.getTime()) ? "—" : d.toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", hour12: false });
          };
          const timeRangeStr = `${fmtDateTime(startTime)} - ${fmtDateTime(endTime)}`;

          // Mail to teabreak admin with requester contact info
          for (const adminEmail of teabreakAdminEmails) {
            if (!adminEmail) continue;
            try {
              await sendGenericNotification({
                to: adminEmail,
                subject: `[EMS] Thông báo Tea break: "${title}"`,
                idempotencyKey: jobIdempotencyKey(job, [bookingId, "teabreak_notify_admin", adminEmail, Date.now()]),
                html: emailLayout({
                  badge: "THÔNG BÁO TEA BREAK",
                  badgeStyle: "background:#DBEAFE;color:#1E40AF;",
                  bodyHtml: `
                    <p style="margin:0 0 6px;font-size:18px;font-weight:700;color:#1E293B;">Thông báo yêu cầu Tea break</p>
                    <p style="margin:0 0 28px;font-size:14px;color:#64748B;line-height:1.6;">Xin chào,<br/>Có một yêu cầu đặt phòng họp kèm Tea break từ <strong>${esc(requester?.name || "Người dùng")}</strong>. Vui lòng liên hệ trực tiếp với người đặt để sắp xếp.</p>
                    <table width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #E2E8F0;border-radius:8px;overflow:hidden;border-collapse:collapse;background:#FFFFFF;margin-bottom:24px;">
                      <tr>
                        <td width="35%" style="padding:12px 16px;border-bottom:1px solid #F1F5F9;color:#64748B;font-size:13px;vertical-align:top;">👤 Người đặt</td>
                        <td width="65%" style="padding:12px 16px;border-bottom:1px solid #F1F5F9;color:#0F172A;font-size:14px;font-weight:500;vertical-align:top;">${esc(requester?.name || "—")} (<a href="mailto:${esc(requester?.email || "")}" style="color:#2563EB;">${esc(requester?.email || "—")}</a>)</td>
                      </tr>
                      <tr>
                        <td width="35%" style="padding:12px 16px;border-bottom:1px solid #F1F5F9;color:#64748B;font-size:13px;vertical-align:top;">📍 Phòng họp</td>
                        <td width="65%" style="padding:12px 16px;border-bottom:1px solid #F1F5F9;color:#0F172A;font-size:14px;font-weight:500;vertical-align:top;">${esc(roomName)}</td>
                      </tr>
                      <tr>
                        <td width="35%" style="padding:12px 16px;border-bottom:1px solid #F1F5F9;color:#64748B;font-size:13px;vertical-align:top;">🗓️ Thời gian</td>
                        <td width="65%" style="padding:12px 16px;border-bottom:1px solid #F1F5F9;color:#0F172A;font-size:14px;font-weight:500;vertical-align:top;">${esc(timeRangeStr)}</td>
                      </tr>
                      <tr>
                        <td width="35%" style="padding:12px 16px;border-bottom:1px solid #F1F5F9;color:#64748B;font-size:13px;vertical-align:top;">☕ Dịch vụ Teabreak</td>
                        <td width="65%" style="padding:12px 16px;border-bottom:1px solid #F1F5F9;color:#0F172A;font-size:14px;font-weight:500;vertical-align:top;"><span style="color:#92400E;background:#FEF3C7;padding:3px 10px;border-radius:4px;font-weight:600;font-size:13px;border:1px solid #FDE68A;">Có</span></td>
                      </tr>
                      <tr>
                        <td width="35%" style="padding:12px 16px;color:#64748B;font-size:13px;vertical-align:top;">📝 Nội dung</td>
                        <td width="65%" style="padding:12px 16px;color:#0F172A;font-size:14px;vertical-align:top;">${renderMeetingDetails(meetingDesc)}</td>
                      </tr>
                    </table>
                    <p style="margin:0 0 8px;font-size:13px;color:#64748B;">💬 Liên hệ người đặt qua Teams: <a href="https://teams.microsoft.com/l/chat/0/0?users=${encodeURIComponent(requester?.email || "")}" style="color:#2563EB;font-weight:600;">${esc(requester?.name || "Người dùng")}</a></p>
                  `,
                }),
              });
            } catch (error: any) {
              console.error('❌ LỖI GỬI MAIL TEABREAK NOTIFY:', error.response?.data || error.message);
            }

            // Song song gửi thông báo Microsoft Teams cho người phụ trách Tea break
            teamsQueue.add("booking_teabreak_notify", {
              recipientEmail: adminEmail,
              bookingId,
              title,
              roomName,
              startTime,
              endTime,
              requesterName: requester?.name,
              requesterEmail: requester?.email,
              teabreakBudget,
            }, { jobId: `teams-booking-teabreak-${bookingId}-${adminEmail}-${Date.now()}` }).catch((err) => {
              logger.warn({ err, adminEmail }, "[Email->Teams] Failed to enqueue booking_teabreak_notify Teams notification");
            });
          }

          // Also send a copy to the requester with teabreak admin contact info
          if (requester?.email) {
            const adminNames = teabreakAdminEmails.join(", ");
            try {
              await sendGenericNotification({
                to: requester.email,
                subject: `[EMS] Yêu cầu Tea break đã được gửi: "${title}"`,
                idempotencyKey: jobIdempotencyKey(job, [bookingId, "teabreak_notify_requester", Date.now()]),
                html: emailLayout({
                  badge: "TEA BREAK",
                  badgeStyle: "background:#DBEAFE;color:#1E40AF;",
                  bodyHtml: `
                    <p style="margin:0 0 6px;font-size:18px;font-weight:700;color:#1E293B;">Yêu cầu Tea break đã được gửi</p>
                    <p style="margin:0 0 28px;font-size:14px;color:#64748B;line-height:1.6;">Xin chào <strong>${esc(requester.name || "bạn")}</strong>,<br/>Thông tin Tea break của bạn đã được gửi đến bộ phận phụ trách. Vui lòng liên hệ trực tiếp để sắp xếp chi tiết.</p>
                    <table width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #E2E8F0;border-radius:8px;overflow:hidden;border-collapse:collapse;background:#FFFFFF;margin-bottom:24px;">
                      <tr>
                        <td width="35%" style="padding:12px 16px;border-bottom:1px solid #F1F5F9;color:#64748B;font-size:13px;vertical-align:top;">📍 Phòng họp</td>
                        <td width="65%" style="padding:12px 16px;border-bottom:1px solid #F1F5F9;color:#0F172A;font-size:14px;font-weight:500;vertical-align:top;">${esc(roomName)}</td>
                      </tr>
                      <tr>
                        <td width="35%" style="padding:12px 16px;border-bottom:1px solid #F1F5F9;color:#64748B;font-size:13px;vertical-align:top;">🗓️ Thời gian</td>
                        <td width="65%" style="padding:12px 16px;border-bottom:1px solid #F1F5F9;color:#0F172A;font-size:14px;font-weight:500;vertical-align:top;">${esc(timeRangeStr)}</td>
                      </tr>
                      <tr>
                        <td width="35%" style="padding:12px 16px;color:#64748B;font-size:13px;vertical-align:top;">📧 Người phụ trách</td>
                        <td width="65%" style="padding:12px 16px;color:#0F172A;font-size:14px;vertical-align:top;">${teabreakAdminEmails.map(e => `<a href="https://teams.microsoft.com/l/chat/0/0?users=${encodeURIComponent(e)}" style="color:#2563EB;font-weight:600;">${esc(e)}</a>`).join(", ")}</td>
                      </tr>
                    </table>
                    <p style="margin:0;font-size:13px;color:#64748B;">💬 Nhấn vào tên người phụ trách ở trên để chat trực tiếp qua Teams.</p>
                  `,
                }),
              });
            } catch (error: any) {
              console.error('❌ LỖI GỬI MAIL TEABREAK NOTIFY (requester):', error.response?.data || error.message);
            }
          }
          break;
        }

        case "booking_15min_confirmation": {
          const payload = job.data;
          const { bookingId, title, roomName: rawRoomName, startTime, endTime, userEmail, userName, confirmationToken } = payload;
          if (!userEmail) break;

          const roomName = (rawRoomName || "").replace(/\(\s*\)/g, "").trim() || "Phòng họp";
          const fmtDateTime = (iso: string) => {
            const d = new Date(iso);
            return isNaN(d.getTime()) ? "—" : d.toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", hour12: false });
          };
          const timeRangeStr = `${fmtDateTime(startTime)} - ${fmtDateTime(endTime)}`;

          const confirmUrl = `${FRONTEND_URL}/bookings/confirm?token=${confirmationToken}&action=confirm`;
          const cancelUrl = `${FRONTEND_URL}/bookings/confirm?token=${confirmationToken}&action=cancel`;

          await sendGenericNotification({
            to: userEmail,
            subject: `[EMS] Xác nhận tham dự cuộc họp trước 15 phút: "${esc(title)}"`,
            idempotencyKey: jobIdempotencyKey(job, [bookingId, "booking_15min_confirmation", Date.now()]),
            html: emailLayout({
              badge: "XÁC NHẬN GIỮ PHÒNG",
              badgeStyle: "background:#FEF3C7;color:#92400E;",
              bodyHtml: `
                <p style="margin:0 0 6px;font-size:18px;font-weight:700;color:#1E293B;">Xác nhận cuộc họp sắp diễn ra</p>
                <p style="margin:0 0 20px;font-size:14px;color:#334155;line-height:1.6;">
                  Xin chào <strong>${esc(userName || userEmail)}</strong>,<br/>
                  Cuộc họp của bạn sẽ bắt đầu trong <strong>15 phút nữa</strong>. Vui lòng nhấn nút <strong>XÁC NHẬN GIỮ PHÒNG</strong> bên dưới để hệ thống tiếp tục giữ phòng cho bạn.<br/>
                  <span style="color:#DC2626;font-weight:600;">⚠️ Nếu bạn không xác nhận trước giờ họp, phòng họp sẽ tự động bị gỡ bỏ khỏi lịch.</span>
                </p>

                <div style="background:#FFFFFF;border:1px solid #E2E8F0;border-radius:8px;overflow:hidden;margin-bottom:24px;">
                  <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;font-size:14px;">
                    <tr>
                      <td width="35%" style="padding:12px 16px;border-bottom:1px solid #F1F5F9;color:#64748B;font-size:13px;vertical-align:top;">📍 Phòng họp</td>
                      <td width="65%" style="padding:12px 16px;border-bottom:1px solid #F1F5F9;color:#0F172A;font-size:14px;font-weight:600;vertical-align:top;">${esc(roomName)}</td>
                    </tr>
                    <tr>
                      <td width="35%" style="padding:12px 16px;border-bottom:1px solid #F1F5F9;color:#64748B;font-size:13px;vertical-align:top;">🗓️ Thời gian</td>
                      <td width="65%" style="padding:12px 16px;border-bottom:1px solid #F1F5F9;color:#0F172A;font-size:14px;font-weight:500;vertical-align:top;">${esc(timeRangeStr)}</td>
                    </tr>
                    <tr>
                      <td width="35%" style="padding:12px 16px;color:#64748B;font-size:13px;vertical-align:top;">📝 Tiêu đề họp</td>
                      <td width="65%" style="padding:12px 16px;color:#0F172A;font-size:14px;font-weight:500;vertical-align:top;">${esc(title)}</td>
                    </tr>
                  </table>
                </div>

                <!-- CTA Action Buttons -->
                <div style="text-align:center;margin:28px 0 16px;">
                  <a href="${confirmUrl}" style="display:inline-block;padding:14px 32px;background:#10B981;color:#FFFFFF;text-decoration:none;border-radius:8px;font-weight:700;font-size:15px;margin-right:12px;box-shadow:0 4px 12px rgba(16,185,129,0.25);">
                    ✓ XÁC NHẬN GIỮ PHÒNG
                  </a>
                  <a href="${cancelUrl}" style="display:inline-block;padding:14px 24px;background:#EF4444;color:#FFFFFF;text-decoration:none;border-radius:8px;font-weight:600;font-size:14px;">
                    ✕ HỦY PHÒNG HỌP
                  </a>
                </div>
                <p style="text-align:center;margin:0;font-size:12px;color:#94A3B8;">Nếu bạn ấn Hủy, phòng họp sẽ lập tức được trả lại trên Calendar cho người khác đặt.</p>
              `,
            }),
          });

          // Song song gửi thông báo Microsoft Teams nhắc nhở 15 phút
          teamsQueue.add("booking_15min_confirmation", {
            recipientEmail: userEmail,
            bookingId,
            title,
            roomName,
            startTime,
            endTime,
            userName,
            confirmationToken,
          }, { jobId: `teams-booking-15min-${bookingId}-${Date.now()}` }).catch((err) => {
            logger.warn({ err, userEmail }, "[Email->Teams] Failed to enqueue booking_15min_confirmation Teams notification");
          });

          break;
        }

        case "booking_auto_cancelled": {
          const payload = job.data;
          const { bookingId, title, roomName: rawRoomName, startTime, userEmail, userName } = payload;
          if (!userEmail) break;

          const roomName = (rawRoomName || "").replace(/\(\s*\)/g, "").trim() || "Phòng họp";
          const fmtDateTime = (iso: string) => {
            const d = new Date(iso);
            return isNaN(d.getTime()) ? "—" : d.toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", hour12: false });
          };

          await sendGenericNotification({
            to: userEmail,
            subject: `[EMS] Thông báo: Lượt đặt phòng "${esc(title)}" đã bị hủy do chưa xác nhận`,
            idempotencyKey: jobIdempotencyKey(job, [bookingId, "booking_auto_cancelled", Date.now()]),
            html: emailLayout({
              badge: "TỰ ĐỘNG GỠ PHÒNG",
              badgeStyle: "background:#FEE2E2;color:#991B1B;",
              bodyHtml: `
                <p style="margin:0 0 6px;font-size:18px;font-weight:700;color:#991B1B;">Phòng họp đã tự động gỡ bỏ</p>
                <p style="margin:0 0 24px;font-size:14px;color:#334155;line-height:1.6;">
                  Xin chào <strong>${esc(userName || userEmail)}</strong>,<br/>
                  Lượt đặt phòng họp <strong>"${esc(title)}"</strong> tại <strong>${esc(roomName)}</strong> (vào lúc ${esc(fmtDateTime(startTime))}) đã <strong>tự động bị hủy và gỡ bỏ khỏi Calendar</strong> do hệ thống không nhận được xác nhận tham dự trước giờ họp.
                </p>
                <div style="background:#F8FAFC;border-left:4px solid #EF4444;padding:14px 16px;border-radius:4px;margin-bottom:24px;">
                  <p style="margin:0;font-size:13px;color:#475569;line-height:1.5;">
                    💡 Theo quy định sử dụng phòng họp: trước giờ họp 15 phút, người đặt cần nhấn xác nhận qua email. Nếu quá giờ họp mà không xác nhận, hệ thống sẽ tự động gỡ phòng để giải phóng tài nguyên cho các cuộc họp khác.
                  </p>
                </div>
                <div style="text-align:center;">
                  <a href="${FRONTEND_URL}/booking/calendar" style="display:inline-block;padding:12px 28px;background:#16315E;color:#FFFFFF;text-decoration:none;border-radius:6px;font-weight:600;font-size:14px;">Xem lịch phòng họp</a>
                </div>
              `,
            }),
          });

          // Song song gửi thông báo Microsoft Teams khi phòng tự động bị hủy
          teamsQueue.add("booking_auto_cancelled", {
            recipientEmail: userEmail,
            bookingId,
            title,
            roomName,
            startTime,
            userName,
          }, { jobId: `teams-booking-autocancel-${bookingId}-${Date.now()}` }).catch((err) => {
            logger.warn({ err, userEmail }, "[Email->Teams] Failed to enqueue booking_auto_cancelled Teams notification");
          });

          break;
        }

        case "booking_approved": {
          const parsed = bookingApprovedJobSchema.safeParse(job.data);
          const payload = parsed.success ? parsed.data : job.data;
          console.log('📥 PAYLOAD WORKER NHẬN ĐƯỢC [booking_approved]:', { description: payload?.description, detail: payload?.detail });
          const targetEmail = payload?.userEmail || payload?.email;
          if (!targetEmail) {
            logger.warn({ jobId: job.id, bookingId: payload?.bookingId }, "[Email] booking_approved: no recipient email found");
            break;
          }

          const rawRoom = payload.roomName || "Phòng họp";
          const room = rawRoom.replace(/\(\s*\)/g, "").trim() || "Phòng họp";
          const is12ARoom = room.trim().includes("12A");
          const timeText = payload.meetingTime || (payload.startTime && payload.endTime ? `${new Date(payload.startTime).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })} - ${new Date(payload.endTime).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}` : "");
          const meetingTitle = payload.subject || payload.title || `Họp phòng: ${room}`;
          const subject = `[EMS] Đặt phòng thành công: ${meetingTitle}`;

          // Chuẩn hóa CC cho Gmail & Outlook
          const normalizedCc = normalizeCcEmails(payload?.cc || payload?.ccEmails);
          const ccFormatted = normalizedCc.length > 0 ? normalizedCc.join(", ") : undefined;

          const startTime = payload.startTime || new Date().toISOString();
          const endTime = payload.endTime || new Date(Date.now() + 3600000).toISOString();

          const icsContent = [
            "BEGIN:VCALENDAR",
            "VERSION:2.0",
            "PRODID:-//Coteccons EMS//Meeting Booking System//EN",
            "CALSCALE:GREGORIAN",
            "METHOD:REQUEST",
            "BEGIN:VEVENT",
            `UID:booking-${payload.bookingId || Date.now()}@coteccons.vn`,
            `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, "").split(".")[0]}Z`,
            `DTSTART:${new Date(startTime).toISOString().replace(/[-:]/g, "").split(".")[0]}Z`,
            `DTEND:${new Date(endTime).toISOString().replace(/[-:]/g, "").split(".")[0]}Z`,
            `SUMMARY:${meetingTitle.replace(/[\r\n]+/g, " ")}`,
            `DESCRIPTION:Đã phê duyệt đặt phòng họp ${room}.\\nThời gian: ${timeText}`,
            `LOCATION:${room.replace(/[\r\n]+/g, " ")}`,
            "STATUS:CONFIRMED",
            `ORGANIZER;CN=Coteccons EMS:mailto:${process.env.SMTP_USER || "no-reply@coteccons.vn"}`,
            `ATTENDEE;CUTYPE=INDIVIDUAL;ROLE=REQ-PARTICIPANT;PARTSTAT=ACCEPTED;CN=${targetEmail}:mailto:${targetEmail}`,
            "END:VEVENT",
            "END:VCALENDAR",
          ].join("\r\n");

          const mailOptions = {
            to: targetEmail,
            cc: ccFormatted,
            subject,
            idempotencyKey: jobIdempotencyKey(job, [payload.bookingId, "booking_approved", targetEmail, Date.now()]),
            attachments: [
              {
                filename: "meeting.ics",
                content: icsContent,
                contentType: "text/calendar; method=REQUEST; charset=UTF-8",
              },
            ],
            icalEvent: {
              filename: "meeting.ics",
              method: "REQUEST",
              content: icsContent,
            },
            html: generateBookingEmailTemplate({
              title: meetingTitle,
              roomName: room,
              description: payload?.description || payload?.detail,
              startTime: startTime,
              endTime: endTime,
              organizerName: payload.userName || payload.organizerName,
              organizerEmail: targetEmail,
              bookingId: payload.bookingId,
            }, "APPROVED"),
          };

          console.log('DEBUG FINAL EMAIL PAYLOAD:', { roomName: room, cc: mailOptions.cc });
          try {
            await sendGenericNotification(mailOptions);
          } catch (error: any) {
            console.error('❌ LỖI GỬI MAIL:', error.response?.data || error.message);
            throw error;
          }

          // Song song gửi thông báo Microsoft Teams khi phòng được duyệt thành công
          teamsQueue.add("booking_approved", {
            recipientEmail: targetEmail,
            bookingId: payload.bookingId,
            title: meetingTitle,
            roomName: room,
            startTime,
            endTime,
            organizerName: payload.userName || payload.organizerName,
            teamsMeetingUrl: payload.teamsMeetingUrl,
          }, { jobId: `teams-booking-approved-${payload.bookingId}-${Date.now()}` }).catch((err) => {
            logger.warn({ err, targetEmail }, "[Email->Teams] Failed to enqueue booking_approved Teams notification");
          });

          break;
        }

        case "booking_rejected": {
          const parsed = bookingRejectedJobSchema.safeParse(job.data);
          const payload = parsed.success ? parsed.data : job.data;
          const {
            bookingId,
            userId,
            title,
            subject,
            roomName: rawRoomName,
            startTime,
            endTime,
            detail,
            description,
            reason,
          } = payload;

          console.log('📥 PAYLOAD WORKER NHẬN ĐƯỢC [booking_rejected]:', {
            bookingId,
            userId,
            description,
            detail,
            reason,
          });

          const meetingDesc = description || detail || "";
          const room = (rawRoomName || "Phòng họp").replace(/\(\s*\)/g, "").trim() || "Phòng họp";
          const meetingTitle = title || subject || `Họp phòng: ${room}`;
          const emailSubject = `[EMS] Từ chối đặt phòng: ${meetingTitle}`;

          const organizer = userId
            ? await prisma.user.findUnique({ where: { id: userId }, select: { email: true, name: true } })
            : null;

          const bReq = bookingId
            ? await prisma.bookingRequest.findFirst({
                where: { bookingId },
                select: { attendees: true, cc: true, external: true },
              })
            : null;

          const seenEmails = new Set<string>();
          const recipients: string[] = [];

          const addEmail = (raw: unknown) => {
            if (!raw) return;
            const emails = normalizeCcEmails(raw);
            for (const em of emails) {
              const lower = em.trim().toLowerCase();
              if (lower && lower.includes("@") && !seenEmails.has(lower)) {
                seenEmails.add(lower);
                recipients.push(em.trim());
              }
            }
          };

          if (payload.to) addEmail(payload.to);
          if (payload.userEmail) addEmail(payload.userEmail);
          if (payload.email) addEmail(payload.email);
          if (organizer?.email) addEmail(organizer.email);
          if (payload.cc || payload.ccEmails) addEmail(payload.cc || payload.ccEmails);
          if (bReq?.attendees) addEmail(bReq.attendees);
          if (bReq?.cc) addEmail(bReq.cc);
          if (bReq?.external) addEmail(bReq.external);

          if (recipients.length === 0) {
            logger.warn({ jobId: job.id, bookingId }, "[Email] booking_rejected: no recipients found");
            break;
          }

          const organizerEmail = organizer?.email || payload.to || payload.userEmail || payload.email || recipients[0];
          const organizerName = organizer?.name || payload.userName || payload.organizerName || "Người đặt phòng";

          const templateData: BookingEmailTemplateData = payload.data || {
            title: meetingTitle,
            roomName: room,
            description: meetingDesc,
            startTime: startTime || new Date().toISOString(),
            endTime: endTime || new Date(Date.now() + 3600000).toISOString(),
            organizerName,
            organizerEmail,
            bookingId,
          };

          const html = generateBookingEmailTemplate(templateData, "REJECTED", reason);

          console.log(`[booking_rejected] Gửi email từ chối tới ${recipients.length} người nhận:`, recipients);

          await Promise.allSettled(
            recipients.map(async (email) => {
              const idempotencyKey = `booking-${bookingId || "na"}-rejected-${email.toLowerCase()}-${Date.now()}`;
              try {
                await withEmailDeliveryLog(
                  {
                    idempotencyKey,
                    type: "GENERIC_NOTIFICATION",
                    to: email,
                    subject: emailSubject,
                    entityType: "booking",
                    entityId: bookingId,
                  },
                  async () => {
                    await sendGenericNotification({
                      to: email,
                      subject: emailSubject,
                      idempotencyKey,
                      html,
                      entityType: "BOOKING",
                      entityId: bookingId,
                    });
                  }
                );
              } catch (err: any) {
                console.error(`❌ LỖI GỬI MAIL TỪ CHỐI TỚI ${email}:`, err.response?.data || err.message);
                logger.error({ err, bookingId, email }, "[Email] booking_rejected: failed to send rejection email");
              }
            })
          );

          // Song song gửi thông báo Microsoft Teams khi phòng bị từ chối
          if (organizerEmail) {
            teamsQueue.add("booking_rejected", {
              recipientEmail: organizerEmail,
              bookingId,
              title: meetingTitle,
              roomName: room,
              startTime,
              endTime,
              reason,
              organizerName,
            }, { jobId: `teams-booking-rejected-${bookingId}-${Date.now()}` }).catch((err) => {
              logger.warn({ err, organizerEmail }, "[Email->Teams] Failed to enqueue booking_rejected Teams notification");
            });
          }

          break;
        }

        // ── Business Trip Notifications ──────────────────────────────────────
        // Mỗi case sinh 1 email với subject riêng theo trạng thái (xem business-trip-email.helper.ts):
        //   approval-request → ⏳ Yêu cầu phê duyệt | admin-queue → ✅ Đã phê duyệt | confirmed → ✅ Đã xác nhận dịch vụ
        //   rejected → ❌ Từ chối yêu cầu | request-update → ✏️ Yêu cầu bổ sung | cancelled → 🚫 Đã hủy chuyến công tác
        case "business_trip_approval_request":
        case "bt-approval-request": {
          await handleBusinessTripApprovalRequest(job.data, { jobId: job.id, attempt: job.attemptsMade });
          break;
        }

        case "business_trip_admin_queue":
        case "bt-admin-queue": {
          await handleBusinessTripAdminQueue(job.data, { jobId: job.id, attempt: job.attemptsMade });
          break;
        }

        case "business_trip_confirmed":
        case "bt-confirmed": {
          await handleBusinessTripConfirmed(job.data, { jobId: job.id, attempt: job.attemptsMade });
          break;
        }

        case "business_trip_rejected":
        case "bt-rejected": {
          await handleBusinessTripRejected(job.data, { jobId: job.id, attempt: job.attemptsMade });
          break;
        }

        case "business_trip_request_update":
        case "bt-request-update": {
          await handleBusinessTripRequestUpdate(job.data, { jobId: job.id, attempt: job.attemptsMade });
          break;
        }

        case "business_trip_resubmitted":
        case "bt-resubmitted": {
          await handleBusinessTripResubmitted(job.data, { jobId: job.id, attempt: job.attemptsMade });
          break;
        }

        case "business_trip_cancelled":
        case "bt-cancelled": {
          await handleBusinessTripCancelled(job.data, { jobId: job.id, attempt: job.attemptsMade });
          break;
        }

        case "business_trip_change_request":
        case "bt-change-request": {
          await handleBusinessTripChangeRequest(job.data, { jobId: job.id, attempt: job.attemptsMade });
          break;
        }

        case "business_trip_provisional_ticket":
        case "bt-provisional-ticket": {
          await handleBusinessTripProvisionalTicket(job.data, { jobId: job.id, attempt: job.attemptsMade });
          break;
        }

        case "business_trip_expense_claim_submitted":
        case "bt-expense-claim-submitted": {
          await handleBusinessTripExpenseClaimSubmitted(job.data, { jobId: job.id, attempt: job.attemptsMade });
          break;
        }

        case "business_trip_expense_claim_reviewed":
        case "bt-expense-claim-reviewed": {
          await handleBusinessTripExpenseClaimReviewed(job.data, { jobId: job.id, attempt: job.attemptsMade });
          break;
        }

        case "business_trip_admin_ticket_uploaded":
        case "bt-admin-ticket-uploaded": {
          await handleBusinessTripAdminTicketUploaded(job.data, { jobId: job.id, attempt: job.attemptsMade });
          break;
        }

        case "business_trip_cancel_requested":
        case "bt-cancel-requested": {
          await handleBusinessTripCancelOrRescheduleRequested(
            { ...job.data, type: "CANCEL" },
            { jobId: job.id, attempt: job.attemptsMade }
          );
          break;
        }

        case "business_trip_reschedule_requested":
        case "bt-reschedule-requested": {
          await handleBusinessTripCancelOrRescheduleRequested(
            { ...job.data, type: "RESCHEDULE" },
            { jobId: job.id, attempt: job.attemptsMade }
          );
          break;
        }

        case "business_trip_cancel_approved":
        case "bt-cancel-approved": {
          await handleBusinessTripCancelOrRescheduleReviewed(
            { ...job.data, type: "CANCEL", decision: "APPROVED" },
            { jobId: job.id, attempt: job.attemptsMade }
          );
          break;
        }

        case "business_trip_cancel_rejected":
        case "bt-cancel-rejected": {
          await handleBusinessTripCancelOrRescheduleReviewed(
            { ...job.data, type: "CANCEL", decision: "REJECTED" },
            { jobId: job.id, attempt: job.attemptsMade }
          );
          break;
        }

        case "business_trip_reschedule_approved":
        case "bt-reschedule-approved": {
          await handleBusinessTripCancelOrRescheduleReviewed(
            { ...job.data, type: "RESCHEDULE", decision: "APPROVED" },
            { jobId: job.id, attempt: job.attemptsMade }
          );
          break;
        }

        case "business_trip_reschedule_rejected":
        case "bt-reschedule-rejected": {
          await handleBusinessTripCancelOrRescheduleReviewed(
            { ...job.data, type: "RESCHEDULE", decision: "REJECTED" },
            { jobId: job.id, attempt: job.attemptsMade }
          );
          break;
        }

        case "business_trip_public_house_notify":
        case "bt-public-house-notify": {
          await handleBusinessTripPublicHouseNotify(
            job.data,
            { jobId: job.id, attempt: job.attemptsMade }
          );
          break;
        }

        case "business_trip_multi_passengers_notify":
        case "bt-multi-passengers-notify": {
          await handleBusinessTripMultiPassengersNotify(
            job.data,
            { jobId: job.id, attempt: job.attemptsMade }
          );
          break;
        }

        case "stationery_notification": {
          const payload = job.data ?? {};
          const { userId, type, targetId, ticketCode, ticketTitle, actorName, message, linkUrl, reason } = payload;
          const user = userId
            ? await prisma.user.findUnique({ where: { id: userId }, select: { email: true, name: true } })
            : null;
          const recipientEmail = payload.to || user?.email;
          if (!recipientEmail) {
            logger.warn({ jobId: job.id, userId, type }, "[Email] stationery_notification: không có email người nhận");
            break;
          }

          const badgeByType: Record<string, { badge: string; style: string }> = {
            STATIONERY_PENDING_APPROVAL: { badge: "CHỜ PHÊ DUYỆT", style: "background:#FEF3C7;color:#92400E;" },
            STATIONERY_APPROVED: { badge: "ĐÃ DUYỆT", style: "background:#DCFCE7;color:#166534;" },
            STATIONERY_REJECTED: { badge: "BỊ TỪ CHỐI", style: "background:#FEE2E2;color:#991B1B;" },
            STATIONERY_RETURNED: { badge: "YÊU CẦU CHỈNH SỬA", style: "background:#FFEDD5;color:#9A3412;" },
            STATIONERY_CANCELLED: { badge: "ĐÃ HỦY", style: "background:#F1F5F9;color:#475569;" },
            STATIONERY_COMPLETED: { badge: "HOÀN TẤT", style: "background:#CCFBF1;color:#115E59;" },
          };
          const badge = badgeByType[type] ?? { badge: "VĂN PHÒNG PHẨM", style: "background:#E0F2FE;color:#075985;" };
          const safePath = typeof linkUrl === "string" && linkUrl.startsWith("/") ? linkUrl : "/stationery";
          const reasonLabelByType: Record<string, string> = {
            STATIONERY_REJECTED: "Lý do từ chối:",
            STATIONERY_RETURNED: "Yêu cầu chỉnh sửa:",
            STATIONERY_CANCELLED: "Lý do hủy:",
          };
          const reasonLabel = reasonLabelByType[type];
          const reasonHtml =
            reasonLabel && reason && String(reason).trim()
              ? `
                <div style="margin:0 0 24px;padding:12px 16px;background:#FEF2F2;border-left:4px solid #EF4444;border-radius:4px;text-align:left;">
                  <p style="margin:0 0 4px;font-size:13px;font-weight:600;color:#991B1B;">${reasonLabel}</p>
                  <p style="margin:0;font-size:14px;color:#7F1D1D;line-height:1.5;white-space:pre-wrap;">${esc(String(reason).trim())}</p>
                </div>
              `
              : "";
          // Tránh lặp lý do: nếu đã có khối lý do riêng thì bỏ phần ": lý do" ở cuối message.
          const bodyMessage =
            reasonHtml && typeof message === "string" ? message.replace(/:\s[\s\S]*$/, "") : message;

          await sendGenericNotification({
            to: recipientEmail,
            subject: `[EMS] ${ticketTitle || `Yêu cầu VPP ${ticketCode ?? ""}`}`,
            idempotencyKey: jobIdempotencyKey(job, [targetId, type, recipientEmail]),
            entityType: "STATIONERY_REQUEST",
            entityId: targetId,
            html: emailLayout({
              badge: badge.badge,
              badgeStyle: badge.style,
              bodyHtml: `
                <p style="margin:0 0 6px;font-size:18px;font-weight:700;color:#1E293B;">${esc(ticketTitle)}</p>
                <p style="margin:0 0 20px;font-size:14px;color:#64748B;line-height:1.6;">Xin chào <strong>${esc(user?.name ?? "")}</strong>,<br/>${esc(bodyMessage)}.</p>
                ${reasonHtml}
                <p style="margin:0 0 24px;font-size:13px;color:#64748B;">Mã phiếu: <strong>${esc(ticketCode)}</strong>${actorName ? ` · Người thực hiện: <strong>${esc(actorName)}</strong>` : ""}</p>
                <div style="text-align:center;">
                  <a href="${FRONTEND_URL}${safePath}" style="display:inline-block;padding:10px 24px;background:#16315E;color:#FFFFFF;text-decoration:none;border-radius:6px;font-weight:600;font-size:14px;">Xem chi tiết</a>
                </div>
              `,
            }),
          });
          break;
        }

        default:
          throw new Error(`[Email] Unknown job name: ${job.name}`);
      }
    },
    { connection: redisConnection, concurrency: 5 }
  );

  worker.on("completed", (job) => logger.info({ jobId: job.id, name: job.name }, "[Email] Job completed"));
  worker.on("failed", (job, err: any) => {
    console.error('❌ LỖI GỬI MAIL:', err?.response?.data || err?.message);
    logger.error({ jobId: job?.id, name: job?.name, err: err?.message }, "[Email] Job failed");
  });

  logger.info("[Email] Worker started");
  return worker;
}
