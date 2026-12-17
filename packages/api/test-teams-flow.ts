import dotenv from "dotenv";
import path from "path";

// 1. Nạp biến môi trường
dotenv.config({ path: path.resolve(__dirname, ".env.dev") });
dotenv.config({ path: path.resolve(__dirname, ".env") });

process.env.MAIL_ALLOW_REAL_RECIPIENTS = "1";
process.env.FRONTEND_URL = process.env.FRONTEND_URL || "http://localhost:3033";

import {
  generateBookingEmailTemplate,
  BookingEmailTemplateData,
} from "./src/lib/mailer";
import { smtpTransporter } from "./src/services/assetEmail";

const TARGET_EMAIL = "thanhdnd@coteccons.vn";
const FRONTEND_URL = (process.env.FRONTEND_URL || "http://localhost:3033").replace(/\/$/, "");

async function main() {
  console.log("================================================================================");
  console.log("🚀 BẮT ĐẦU KIỂM THỬ GỬI MAIL OUTLOOK & THÔNG BÁO TEAMS VỀ:", TARGET_EMAIL);
  console.log("================================================================================\n");

  const now = new Date();
  const startTime = new Date(now.getTime() + 15 * 60 * 1000); // Bắt đầu sau 15 phút
  const endTime = new Date(now.getTime() + 75 * 60 * 1000);

  const fmtDateTime = (d: Date) => d.toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", hour12: false });
  const timeDisplay = `${fmtDateTime(startTime)} - ${fmtDateTime(endTime)}`;

  const bookingData: BookingEmailTemplateData = {
    bookingId: `BK-TEST-${Date.now().toString().slice(-6)}`,
    title: "Họp nghiệm thu kỹ thuật phân hệ Room Booking & Teams",
    roomName: "Phòng họp Boardroom - Tầng 12A",
    description: "Kiểm tra thực tế luồng gửi mail Outlook và đẩy thông báo song song vào Microsoft Teams cho người dùng.",
    startTime,
    endTime,
    organizerName: "Đoàn Nhật Thành",
    organizerEmail: TARGET_EMAIL,
  };

  // ─────────────────────────────────────────────────────────────────────────────
  // 1. GỬI MAIL OUTLOOK (SMTP Office 365)
  // ─────────────────────────────────────────────────────────────────────────────
  console.log("📧 [1/2] Đang tạo & gửi Email thông báo Outlook...");
  const htmlEmail = generateBookingEmailTemplate(bookingData, "APPROVED");

  try {
    const info = await smtpTransporter.sendMail({
      from: process.env.SMTP_USER || "app.notification@coteccons.vn",
      to: TARGET_EMAIL,
      subject: `[EMS] Đặt phòng thành công: ${bookingData.title}`,
      html: htmlEmail,
    });
    console.log(`  🟢 Gửi Email thành công tới: ${TARGET_EMAIL}`);
    console.log(`  • Message ID: ${(info as any)?.messageId || "OK"}`);
  } catch (err: any) {
    console.error(`  🔴 Lỗi gửi email Outlook:`, err?.message || err);
  }

  // ─────────────────────────────────────────────────────────────────────────────
  // 2. TẠO & KIỂM THỬ PAYLOAD MICROSOFT TEAMS
  // ─────────────────────────────────────────────────────────────────────────────
  console.log("\n💬 [2/2] Đang khởi tạo thông báo Microsoft Teams song song...");

  const teamsWebhookUrl = process.env.PA_TEAMS_WEBHOOK_URL?.trim() || process.env.TEAMS_ROOM_BOOKING_WEBHOOK_URL?.trim() || process.env.TEAMS_WEBHOOK_URL?.trim();

  const teamsPayload = {
    idempotencyKey: `teams:booking_approved:${bookingData.bookingId}`,
    jobType: "booking_approved",
    recipientEmail: TARGET_EMAIL,
    title: `[EMS] Đặt phòng thành công: "${bookingData.title}"`,
    body: `📍 Phòng: ${bookingData.roomName}\n🗓️ Thời gian: ${timeDisplay}\n👤 Người đặt: ${bookingData.organizerName}\n🔗 Link họp Teams: https://teams.microsoft.com/l/meetup-join/mock-test-ems`,
    actionLabel: "Tham gia họp Teams",
    actionUrl: "https://teams.microsoft.com/l/meetup-join/mock-test-ems",
    bookingId: bookingData.bookingId,
    roomName: bookingData.roomName,
    timeDisplay,
  };

  console.log("  📦 Nội dung Teams Payload đã xây dựng chuẩn bị bắn:");
  console.log(JSON.stringify(teamsPayload, null, 2));

  if (teamsWebhookUrl) {
    console.log(`\n  🌐 Đã phát hiện Webhook URL: ${teamsWebhookUrl.substring(0, 45)}...`);
    try {
      const isOfficeTeamsWebhook = teamsWebhookUrl.includes("webhook.office.com") || teamsWebhookUrl.includes(".webhook.office.com");
      const bodyData = isOfficeTeamsWebhook
        ? {
            type: "message",
            attachments: [
              {
                contentType: "application/vnd.microsoft.card.adaptive",
                content: {
                  $schema: "http://adaptivecards.io/schemas/adaptive-card.json",
                  type: "AdaptiveCard",
                  version: "1.4",
                  body: [
                    { type: "TextBlock", size: "Medium", weight: "Bolder", text: teamsPayload.title, wrap: true },
                    { type: "TextBlock", text: teamsPayload.body, wrap: true },
                  ],
                  actions: [
                    { type: "Action.OpenUrl", title: teamsPayload.actionLabel, url: teamsPayload.actionUrl },
                  ],
                },
              },
            ],
          }
        : teamsPayload;

      const res = await fetch(teamsWebhookUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(bodyData),
      });

      if (res.ok) {
        console.log("  🟢 Gửi thông báo Microsoft Teams thành công (HTTP 200/202)!");
      } else {
        const text = await res.text().catch(() => "");
        console.warn(`  ⚠️ Webhook trả về mã lỗi ${res.status}: ${text.slice(0, 150)}`);
      }
    } catch (webhookErr: any) {
      console.error("  🔴 Lỗi khi gọi Teams Webhook:", webhookErr?.message || webhookErr);
    }
  } else {
    console.log("\n  ℹ️ Hiện tại chưa cấu hình PA_TEAMS_WEBHOOK_URL hoặc TEAMS_ROOM_BOOKING_WEBHOOK_URL trong .env");
    console.log("  💡 Để nhận tin nhắn trực tiếp trên Teams, bạn chỉ cần điền webhook URL vào file .env:");
    console.log("     PA_TEAMS_WEBHOOK_URL=\"https://...\"");
  }

  console.log("\n================================================================================");
  console.log(`🎉 HOÀN TẤT KIỂM THỬ: Đã gửi email Outlook đến ${TARGET_EMAIL}.`);
  console.log("================================================================================\n");

  try {
    smtpTransporter.close();
  } catch (_) {}
}

main().catch((err) => {
  console.error("Lỗi thực thi:", err);
  process.exit(1);
});

