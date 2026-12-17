import "dotenv/config";
import { sendGenericNotification, emailLayout } from "../src/lib/mailer";

async function main() {
  const testEmail = (process.env.TEST_EMAIL || "hungnld@coteccons.vn").trim();
  console.log(`[Test Mailer] Đang gửi email thử nghiệm đến: ${testEmail}`);
  console.log(`[Config] POWERAUTOMATE_EMAIL_URL: ${process.env.POWERAUTOMATE_EMAIL_URL ? "Đã cấu hình" : "Chưa cấu hình (Thiếu Secret)"}`);

  const html = emailLayout({
    badge: "TEST ONLINE",
    badgeStyle: "background:#3B82F6;color:#FFFFFF;",
    bodyHtml: `
      <p style="font-size:16px;color:#1E293B;font-weight:600;">Xác nhận kết nối Mailer thành công!</p>
      <p style="font-size:14px;color:#64748B;line-height:1.6;">
        Email này được gửi tự động từ GitHub Actions để kiểm tra khả năng phát mail của hệ thống EMS trên môi trường online.
      </p>
      <div style="background:#F8FAFC;padding:12px;border-radius:6px;border:1px solid #E2E8F0;font-size:13px;font-family:monospace;margin-top:16px;">
        Timestamp: ${new Date().toISOString()}<br>
        Target: ${testEmail}
      </div>
    `,
  });

  try {
    await sendGenericNotification({
      to: testEmail,
      subject: `[Test Online] Mailer GitHub Actions Test - ${new Date().toLocaleString("vi-VN")}`,
      html,
    });
    console.log("✅ Gửi email test thành công!");
  } catch (err) {
    console.error("❌ Gửi email test thất bại:", err);
    process.exit(1);
  }
}

main();
