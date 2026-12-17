import { URL } from "url";
import * as https from "https";
import { withEmailDeliveryLog, EmailDeliveryType, hashEmail } from "../lib/email-delivery-log";

const POWER_AUTOMATE_AGENT = new https.Agent({ keepAlive: false, maxSockets: 20 });

function validateRecipientEmail(to: string): void {
  if (!to || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
    throw new Error(`[AssetEmail] invalid recipient email "${to}"`);
  }
}

function canonicalEventTime(value: string): string {
  const trimmed = value.trim();
  const time = Date.parse(trimmed);
  return Number.isFinite(time) ? new Date(time).toISOString() : trimmed.replace(/\s+/g, " ");
}

import nodemailer, { type SendMailOptions } from "nodemailer";
import { logger } from "../lib/logger";
import { applyMailSafety } from "../lib/mail-safety";

export const smtpTransporter = nodemailer.createTransport({
  host: process.env.SMTP_HOST || "smtp.office365.com",
  port: parseInt(process.env.SMTP_PORT || "587", 10),
  secure: false, // true for 465, false for other ports
  auth: {
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS,
  },
  tls: { rejectUnauthorized: false },
});

// Mọi mail của app đi qua transporter này ⇒ chốt an toàn đặt ở đây là đủ: ngoài
// production, người nhận được chuyển về hộp test (xem lib/mail-safety.ts).
const rawSendMail = smtpTransporter.sendMail.bind(smtpTransporter) as (mail: SendMailOptions, ...rest: unknown[]) => unknown;
smtpTransporter.sendMail = ((mail: SendMailOptions, ...rest: unknown[]) =>
  rawSendMail(applyMailSafety(mail), ...rest)) as typeof smtpTransporter.sendMail;

export async function verifySmtp(): Promise<void> {
  try {
    await smtpTransporter.verify();
    logger.info("[SMTP] Mail server connection verified successfully.");
  } catch (err) {
    logger.fatal({ err }, "[SMTP] Failed to connect to mail server.");
    throw err;
  }
}

export async function sendEmail(
  to: string,
  subject: string,
  body: string,
  idempotencyKey?: string,
  meta?: {
    type: EmailDeliveryType;
    entityType?: string;
    entityId?: string;
    bcc?: string | null;
    cc?: string | string[] | null;
    attachments?: Array<{ filename: string; content: string | Buffer; contentType?: string }>;
    icalEvent?: { filename?: string; method?: string; content: string };
  },
): Promise<void> {
  const recipient = to.trim();
  validateRecipientEmail(recipient);

  const ccJoined = Array.isArray(meta?.cc)
    ? meta.cc.filter(Boolean).join(", ")
    : (typeof meta?.cc === "string" && meta.cc.trim() ? meta.cc.trim() : undefined);

  const execSend = async () => {
    try {
      await smtpTransporter.sendMail({
        from: process.env.SMTP_USER,
        to: recipient,
        cc: ccJoined || undefined,
        bcc: meta?.bcc || undefined,
        subject,
        html: body,
        attachments: meta?.attachments,
        icalEvent: meta?.icalEvent,
      });
    } catch (error: any) {
      console.error('❌ LỖI GỬI MAIL:', error.response?.data || error.message);
      throw error;
    }
  };

  if (!meta) return execSend();

  return withEmailDeliveryLog({
    idempotencyKey,
    type: meta.type,
    to: recipient,
    subject,
    entityType: meta.entityType,
    entityId: meta.entityId,
    requestBodySize: Buffer.byteLength(body),
  }, execSend);
}

function esc(s: string): string {
  return String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function safeUrl(u: string): string {
  try {
    const p = new URL(u);
    if (!["http:", "https:"].includes(p.protocol)) throw new Error("invalid protocol");
    return p.toString().replace(/"/g, "%22");
  } catch { return "#"; }
}

function approvalButtons(approveUrl: string, rejectUrl: string): string {
  return `
<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin-bottom:16px">
  <tr>
    <td width="49%" valign="top">
      <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%">
        <tr><td bgcolor="#16A34A" align="center" style="border-radius:8px;background:#16A34A">
          <a href="${safeUrl(approveUrl)}" style="display:block;color:#FFFFFF;text-decoration:none;padding:15px 10px;font-weight:700;font-size:15px;font-family:'Segoe UI',Tahoma,Arial,sans-serif;text-align:center">&#10003;&#160;Phê duyệt</a>
        </td></tr>
      </table>
    </td>
    <td width="2%">&nbsp;</td>
    <td width="49%" valign="top">
      <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%">
        <tr><td align="center" style="border-radius:8px;border:2px solid #DC2626">
          <a href="${safeUrl(rejectUrl)}" style="display:block;color:#DC2626;text-decoration:none;padding:13px 10px;font-weight:700;font-size:15px;font-family:'Segoe UI',Tahoma,Arial,sans-serif;text-align:center">&#10005;&#160;Từ chối</a>
        </td></tr>
      </table>
    </td>
  </tr>
</table>`;
}

function infoTable(rows: { label: string; value: string; mono?: boolean }[], notes?: string): string {
  const rowsHtml = rows.map((r, i) => {
    const bg = i % 2 === 1 ? ' bgcolor="#FAFAFA" style="background:#FAFAFA"' : "";
    const val = r.mono
      ? `<span style="font-weight:700;color:#16315E;font-size:14px;font-family:'Courier New',Courier,monospace">${esc(r.value)}</span>`
      : `<span style="font-weight:500;color:#374151;font-size:14px">${esc(r.value)}</span>`;
    return `<tr${bg}><td style="padding:13px 20px;color:#6B7280;font-size:13px;width:38%;border-bottom:1px solid #F3F4F6;vertical-align:top">${r.label}</td><td style="padding:13px 20px;border-bottom:1px solid #F3F4F6">${val}</td></tr>`;
  }).join("");
  const noteRow = notes
    ? `<tr><td style="padding:13px 20px;color:#6B7280;font-size:13px;vertical-align:top">Ghi chú</td><td style="padding:13px 20px;color:#374151;font-size:14px;line-height:1.5">${esc(notes)}</td></tr>`
    : "";
  return `
<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="border:1px solid #E5E7EB;margin-bottom:28px">
  <tr bgcolor="#F8FAFC">
    <td colspan="2" style="padding:11px 20px;border-bottom:1px solid #E5E7EB;background:#F8FAFC">
      <p style="margin:0;color:#9CA3AF;font-size:11px;font-weight:700;letter-spacing:1.5px;text-transform:uppercase">Thông tin phiếu</p>
    </td>
  </tr>
  ${rowsHtml}
  ${noteRow}
</table>`;
}

function emailShell(header: { color: string; badge: string; badgeBg: string; badgeText: string; title: string }, body: string): string {
  return `<!DOCTYPE html>
<html lang="vi">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#EBEDF2;font-family:'Segoe UI',Tahoma,Arial,sans-serif">
<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="background:#EBEDF2">
  <tr><td align="center" style="padding:40px 16px">
    <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="560" style="background:#ffffff">
      <tr><td bgcolor="${header.color}" height="5" style="font-size:0;line-height:0;background:${header.color}">&nbsp;</td></tr>
      <tr><td bgcolor="#16315E" style="padding:28px 40px;background:#16315E">
        <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%">
          <tr>
            <td>
              <p style="margin:0 0 8px;color:#10CFC9;font-size:11px;font-weight:700;letter-spacing:3px;text-transform:uppercase">COTECCONS EMS</p>
              <p style="margin:0;color:#FFFFFF;font-size:21px;font-weight:700;line-height:1.3">${header.title}</p>
            </td>
            <td align="right" valign="top" style="padding-top:4px">
              <table role="presentation" cellpadding="0" cellspacing="0" border="0">
                <tr><td bgcolor="${header.badgeBg}" style="padding:6px 16px;border-radius:20px;background:${header.badgeBg}">
                  <span style="color:${header.badgeText};font-size:11px;font-weight:700;letter-spacing:1px;white-space:nowrap">${header.badge}</span>
                </td></tr>
              </table>
            </td>
          </tr>
        </table>
      </td></tr>
      <tr><td style="padding:36px 40px">${body}</td></tr>
      <tr><td bgcolor="#F9FAFB" style="padding:18px 40px;border-top:2px solid #F3F4F6;background:#F9FAFB">
        <p style="margin:0;color:#9CA3AF;font-size:11px;text-align:center">Coteccons EMS &mdash; Hệ thống quản lý tài sản thiết bị nội bộ &bull; Không trả lời email này</p>
      </td></tr>
    </table>
  </td></tr>
</table>
</body>
</html>`;
}

// ─── Public API ───────────────────────────────────────────────────────────────

export interface ApprovalEmailOpts {
  to: string;
  managerName?: string;
  creatorName: string;
  requestNumber: string;
  origin: string;
  destination: string;
  equipmentCount: number;
  notes?: string;
  approveUrl: string;
  rejectUrl: string;
  viewUrl: string;
  idempotencyKey?: string;
}

export async function sendApprovalRequest(opts: ApprovalEmailOpts): Promise<void> {
  const body = `
    <p style="margin:0 0 6px;color:#111827;font-size:15px;font-weight:600">Xin chào${opts.managerName ? `, <strong>${esc(opts.managerName)}</strong>` : ""},</p>
    <p style="margin:0 0 28px;color:#4B5563;font-size:14px;line-height:1.6"><strong style="color:#111827">${esc(opts.creatorName)}</strong> đã tạo phiếu xuất kho và cần bạn phê duyệt trước khi thực hiện.</p>
    ${infoTable([
      { label: "Mã phiếu",       value: opts.requestNumber, mono: true },
      { label: "Từ kho",         value: opts.origin },
      { label: "Đến kho",        value: opts.destination },
      { label: "Số thiết bị",    value: `${opts.equipmentCount} thiết bị` },
    ], opts.notes)}
    <p style="text-align:center;margin:0 0 24px"><a href="${safeUrl(opts.viewUrl)}" style="color:#10CFC9;font-size:13px;text-decoration:none;font-weight:600">Xem chi tiết phiếu &rarr;</a></p>
    ${approvalButtons(opts.approveUrl, opts.rejectUrl)}
    <p style="color:#9CA3AF;font-size:12px;text-align:center;margin:0;line-height:1.6">Link này chỉ dùng <strong>một lần</strong> và sẽ hết hiệu lực sau khi phiếu được xử lý.</p>`;

  const html = emailShell(
    { color: "#10CFC9", badge: "CHỜ DUYỆT", badgeBg: "#1D3A6E", badgeText: "#10CFC9", title: "Yêu cầu duyệt phiếu xuất kho" },
    body,
  );
  await sendEmail(
    opts.to,
    `[EMS] Yêu cầu duyệt phiếu xuất kho ${opts.requestNumber}`,
    html,
    opts.idempotencyKey,
    { type: "ASSET_MANAGER_APPROVAL", entityType: "ASSET_TRANSFER", entityId: opts.requestNumber },
  );
}

export interface ITApprovalEmailOpts {
  to: string;
  itName?: string;
  managerName: string;
  requestNumber: string;
  origin: string;
  destination: string;
  equipmentCount: number;
  notes?: string;
  approveUrl: string;
  rejectUrl: string;
  viewUrl: string;
  idempotencyKey?: string;
}

export async function sendITApprovalRequest(opts: ITApprovalEmailOpts): Promise<void> {
  const body = `
    <p style="margin:0 0 6px;color:#111827;font-size:15px;font-weight:600">Xin chào${opts.itName ? `, <strong>${esc(opts.itName)}</strong>` : ""},</p>
    <p style="margin:0 0 28px;color:#4B5563;font-size:14px;line-height:1.6">Phiếu xuất kho <strong style="color:#111827">${esc(opts.requestNumber)}</strong> đã được quản lý cấp 1 <strong style="color:#111827">${esc(opts.managerName)}</strong> phê duyệt và đang chờ quản lý cấp 2 xác nhận.</p>
    ${infoTable([
      { label: "Mã phiếu",       value: opts.requestNumber, mono: true },
      { label: "Từ kho",         value: opts.origin },
      { label: "Đến kho",        value: opts.destination },
      { label: "Số thiết bị",    value: `${opts.equipmentCount} thiết bị` },
      { label: "Quản lý cấp 1",  value: opts.managerName },
    ], opts.notes)}
    <p style="text-align:center;margin:0 0 24px"><a href="${safeUrl(opts.viewUrl)}" style="color:#10CFC9;font-size:13px;text-decoration:none;font-weight:600">Xem chi tiết phiếu &rarr;</a></p>
    ${approvalButtons(opts.approveUrl, opts.rejectUrl)}
    <p style="color:#9CA3AF;font-size:12px;text-align:center;margin:0;line-height:1.6">Link này chỉ dùng <strong>một lần</strong> và sẽ hết hiệu lực sau khi phiếu được xử lý.</p>`;

  const html = emailShell(
    { color: "#6366F1", badge: "CHỜ CẤP 2 DUYỆT", badgeBg: "#312E81", badgeText: "#A5B4FC", title: "Duyệt cấp 2 — Phiếu xuất kho" },
    body,
  );
  await sendEmail(
    opts.to,
    `[EMS] Yêu cầu duyệt cấp 2 phiếu xuất kho ${opts.requestNumber}`,
    html,
    opts.idempotencyKey,
    { type: "ASSET_IT_APPROVAL", entityType: "ASSET_TRANSFER", entityId: opts.requestNumber },
  );
}

export interface ExportNotificationOpts {
  to: string;
  requestNumber: string;
  origin: string;
  destination: string;
  equipmentCount: number;
  guardName: string;
  confirmedAt: string;
  idempotencyKey?: string;
}

export async function sendExportNotification(opts: ExportNotificationOpts): Promise<void> {
  const body = `
    <p style="margin:0 0 28px;color:#4B5563;font-size:14px;line-height:1.6">Phiếu xuất kho đã được bảo vệ xác nhận. Thiết bị đã rời kho và đang trên đường đến <strong style="color:#111827">${esc(opts.destination)}</strong>.</p>
    ${infoTable([
      { label: "Mã phiếu",       value: opts.requestNumber, mono: true },
      { label: "Từ kho",         value: opts.origin },
      { label: "Đến kho",        value: opts.destination },
      { label: "Số thiết bị",    value: `${opts.equipmentCount} thiết bị` },
      { label: "Bảo vệ xác nhận", value: opts.guardName },
      { label: "Thời gian xuất", value: opts.confirmedAt },
    ])}
    <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%">
      <tr><td bgcolor="#F0FDF4" align="center" style="padding:16px 24px;border:1px solid #BBF7D0;border-radius:8px;background:#F0FDF4">
        <p style="margin:0;color:#166534;font-size:14px;font-weight:600">Vui lòng chuẩn bị tiếp nhận thiết bị tại <strong>${esc(opts.destination)}</strong></p>
      </td></tr>
    </table>`;

  const html = emailShell(
    { color: "#16A34A", badge: "✓ ĐÃ XUẤT", badgeBg: "#14532D", badgeText: "#86EFAC", title: "Xuất kho thành công" },
    body,
  );
  await sendEmail(
    opts.to,
    `[EMS] Xuất kho thành công — ${opts.requestNumber}`,
    html,
    opts.idempotencyKey ?? `asset-export:${opts.requestNumber}:${canonicalEventTime(opts.confirmedAt)}:${hashEmail(opts.to).slice(0, 16)}`,
    { type: "ASSET_EXPORT_NOTIFICATION", entityType: "ASSET_TRANSFER", entityId: opts.requestNumber },
  );
}

export interface ImportNotificationOpts {
  to: string;
  requestNumber: string;
  origin: string;
  destination: string;
  equipmentCount: number;
  guardName: string;
  confirmedAt: string;
  idempotencyKey?: string;
}

export async function sendImportNotification(opts: ImportNotificationOpts): Promise<void> {
  const body = `
    <p style="margin:0 0 28px;color:#4B5563;font-size:14px;line-height:1.6">Phiếu chuyển giao đã hoàn tất. Thiết bị đã được nhập vào kho tại <strong style="color:#111827">${esc(opts.destination)}</strong>.</p>
    ${infoTable([
      { label: "Mã phiếu",       value: opts.requestNumber, mono: true },
      { label: "Từ kho",         value: opts.origin },
      { label: "Đến kho",        value: opts.destination },
      { label: "Số thiết bị",    value: `${opts.equipmentCount} thiết bị` },
      { label: "Bảo vệ xác nhận", value: opts.guardName },
      { label: "Thời gian nhập", value: opts.confirmedAt },
    ])}
    <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%">
      <tr><td bgcolor="#EFF6FF" align="center" style="padding:16px 24px;border:1px solid #BFDBFE;border-radius:8px;background:#EFF6FF">
        <p style="margin:0;color:#1E40AF;font-size:14px;font-weight:700;letter-spacing:0.3px">Phiếu ${esc(opts.requestNumber)} — HOÀN THÀNH</p>
      </td></tr>
    </table>`;

  const html = emailShell(
    { color: "#0EA5E9", badge: "✓ HOÀN THÀNH", badgeBg: "#0C4A6E", badgeText: "#7DD3FC", title: "Hoàn thành — Nhập kho" },
    body,
  );
  await sendEmail(
    opts.to,
    `[EMS] Nhập kho hoàn thành — ${opts.requestNumber}`,
    html,
    opts.idempotencyKey ?? `asset-import:${opts.requestNumber}:${canonicalEventTime(opts.confirmedAt)}:${hashEmail(opts.to).slice(0, 16)}`,
    { type: "ASSET_IMPORT_NOTIFICATION", entityType: "ASSET_TRANSFER", entityId: opts.requestNumber },
  );
}
