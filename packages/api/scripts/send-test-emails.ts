/**
 * Manual test script — sends one sample email per template type to hungnld@coteccons.vn.
 * Run: npx tsx scripts/send-test-emails.ts
 */
import "dotenv/config";
import {
  sendApprovalRequestEmail,
  sendCompletionEmail,
  sendClaimEmail,
  sendStatusChangeEmail,
  sendGenericNotification,
  emailLayout,
} from "../src/lib/mailer";
import { generateApprovalToken } from "../src/services/approval-token.service";

const TO = "hungnld@coteccons.vn";
const FRONTEND_URL = (process.env.FRONTEND_URL ?? "http://localhost:3003").replace(/\/$/, "");

const FAKE_REQUEST = {
  id:          "cmtest1234567890abc",
  title:       "[TEST] Máy tính xách tay không lên nguồn",
  category:    "HARDWARE",
  priority:    "HIGH",
  description: "Laptop Dell XPS 15 bị tắt đột ngột và không thể khởi động lại. Đã thử sạc pin và khởi động lại nhưng không được. Cần hỗ trợ kiểm tra phần cứng.",
  notes:       "Đã kiểm tra adapter nguồn — bình thường. Nguyên nhân nghi ngờ là RAM bị lỏng. Đã tháo và lắp lại RAM, máy hoạt động bình thường.",
  completedAt: new Date(),
  requester:   { name: "Hung, Nguyen Le Duy", email: TO },
  assignee:    { name: "Duc, Tran Minh", email: "ductml@coteccons.vn" },
};

async function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

async function main() {
  console.log(`Sending test emails to ${TO}...\n`);

  // 1. Approval request (with inline approve/reject buttons)
  console.log("1. approval_request...");
  const fakeApprovalId = "approval-test-001";
  const fakeApproverId = "cmra3kac2000289ofv9kn7k8n";
  const approvalToken  = generateApprovalToken(fakeApprovalId, fakeApproverId);
  await sendApprovalRequestEmail({
    to:                  TO,
    approvalId:          fakeApprovalId,
    approvalToken,
    requestId:           FAKE_REQUEST.id,
    requestTitle:        FAKE_REQUEST.title,
    requestDescription:  FAKE_REQUEST.description,
    requestCategory:     FAKE_REQUEST.category,
    requestPriority:     FAKE_REQUEST.priority,
    requestFormData:     {
      "Loại thiết bị":   "Laptop Dell XPS 15",
      "Số sê-ri":        "SN-2024-ABC123",
      "Vị trí":          "Tầng 12, Phòng 1204",
      "Mô tả sự cố":     "Không lên nguồn sau khi tắt đột ngột",
    },
    catalogItemName:     "Sửa chữa phần cứng",
    departmentName:      "Bộ phận Công nghệ thông tin",
    requesterName:       FAKE_REQUEST.requester.name,
    requesterEmail:      FAKE_REQUEST.requester.email,
    idempotencyKey:      `test-approval-${Date.now()}`,
  });
  console.log("   ✓ sent");
  await sleep(1500);

  // 2. Completion email
  console.log("2. completion...");
  await sendCompletionEmail(FAKE_REQUEST as any, `test-completion-${Date.now()}`);
  console.log("   ✓ sent");
  await sleep(1500);

  // 3. Claim email
  console.log("3. claim...");
  await sendClaimEmail(FAKE_REQUEST as any, `test-claim-${Date.now()}`);
  console.log("   ✓ sent");
  await sleep(1500);

  // 4. Status change — IN_PROGRESS
  console.log("4. status_change (IN_PROGRESS)...");
  await sendStatusChangeEmail(FAKE_REQUEST as any, "IN_PROGRESS", `test-inprogress-${Date.now()}`);
  console.log("   ✓ sent");
  await sleep(1500);

  // 5. Status change — ON_HOLD
  console.log("5. status_change (ON_HOLD)...");
  await sendStatusChangeEmail(FAKE_REQUEST as any, "ON_HOLD", `test-onhold-${Date.now()}`);
  console.log("   ✓ sent");
  await sleep(1500);

  // 6. Comment notification
  console.log("6. comment...");
  await sendGenericNotification({
    to:             TO,
    subject:        `[IT Portal] Có phản hồi mới cho yêu cầu "${FAKE_REQUEST.title}"`,
    idempotencyKey: `test-comment-${Date.now()}`,
    entityType:     "REQUEST",
    entityId:       FAKE_REQUEST.id,
    html: emailLayout({
      badge: "PHẢN HỒI MỚI",
      badgeStyle: "background:#E0E7FF;color:#3730A3;",
      bodyHtml: `
        <p style="margin:0 0 6px;font-size:18px;font-weight:700;color:#1E293B;">Có phản hồi mới cho yêu cầu của bạn</p>
        <p style="margin:0 0 20px;font-size:14px;color:#64748B;">Yêu cầu <strong>${FAKE_REQUEST.title}</strong> vừa có bình luận mới.</p>
        <blockquote style="border-left:4px solid #10CFC9;padding:14px 18px;background:#F0FDFA;border-radius:0 8px 8px 0;margin:0 0 28px;font-size:14px;color:#134E4A;line-height:1.7;">
          Xin chào anh/chị, em đã kiểm tra và phát hiện vấn đề ở RAM. Đã xử lý xong, anh/chị có thể thử lại. Nếu còn vấn đề vui lòng phản hồi nhé!
        </blockquote>
        <div style="text-align:center;">
          <a href="${FRONTEND_URL}/requests/${FAKE_REQUEST.id}" style="display:inline-block;background:#10CFC9;color:#0F172A;font-size:14px;font-weight:700;padding:14px 32px;border-radius:8px;text-decoration:none;">Xem yêu cầu</a>
        </div>`,
    }),
  });
  console.log("   ✓ sent");
  await sleep(1500);

  // 7. CSAT invite
  console.log("7. csat_invite...");
  const fakeToken = "fake-csat-token-for-test-only";
  await sendGenericNotification({
    to:             TO,
    subject:        `[IT Portal] Đánh giá hỗ trợ cho "${FAKE_REQUEST.title}"`,
    idempotencyKey: `test-csat-${Date.now()}`,
    entityType:     "REQUEST",
    entityId:       FAKE_REQUEST.id,
    html: emailLayout({
      badge: "ĐÁNH GIÁ CHẤT LƯỢNG",
      badgeStyle: "background:#FEF3C7;color:#92400E;",
      bodyHtml: `
        <p style="margin:0 0 6px;font-size:18px;font-weight:700;color:#1E293B;">Yêu cầu đã được xử lý xong!</p>
        <p style="margin:0 0 24px;font-size:14px;color:#64748B;line-height:1.6;">Xin chào <strong>${FAKE_REQUEST.requester.name}</strong>, yêu cầu <strong>${FAKE_REQUEST.title}</strong> đã hoàn thành. Bạn có thể dành 1 phút để đánh giá chất lượng hỗ trợ?</p>
        <div style="text-align:center;margin-bottom:28px;">
          <a href="${FRONTEND_URL}/feedback?token=${fakeToken}" style="display:inline-block;background:#10CFC9;color:#0F172A;font-size:14px;font-weight:700;padding:14px 32px;border-radius:8px;text-decoration:none;">Đánh giá ngay</a>
          <p style="margin:12px 0 0;font-size:11px;color:#94A3B8;">Link có hiệu lực trong 7 ngày.</p>
        </div>`,
    }),
  });
  console.log("   ✓ sent");

  await sleep(1500);

  // 8. Step assigned notification
  console.log("8. step_assigned...");
  await sendGenericNotification({
    to:             TO,
    subject:        `[IT Portal] Bạn được giao bước mới: "Kiểm tra phần cứng"`,
    idempotencyKey: `test-step-assigned-${Date.now()}`,
    entityType:     "REQUEST",
    entityId:       FAKE_REQUEST.id,
    html: emailLayout({
      badge: "BƯỚC MỚI ĐƯỢC GIAO",
      badgeStyle: "background:#E0E7FF;color:#3730A3;",
      bodyHtml: `
        <p style="margin:0 0 6px;font-size:18px;font-weight:700;color:#1E293B;">Bạn có bước mới cần xử lý</p>
        <p style="margin:0 0 28px;font-size:14px;color:#64748B;line-height:1.6;">Xin chào <strong>${FAKE_REQUEST.assignee.name}</strong>, bạn vừa được giao một bước trong yêu cầu hỗ trợ.</p>
        <table width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #E2E8F0;border-radius:10px;overflow:hidden;margin-bottom:28px;">
          <tr><td style="padding:10px 16px;font-size:11px;color:#64748B;text-transform:uppercase;letter-spacing:0.5px;border-bottom:1px solid #F1F5F9;width:38%;font-weight:600;">Yêu cầu</td><td style="padding:10px 16px;font-size:14px;color:#1E293B;border-bottom:1px solid #F1F5F9;">${FAKE_REQUEST.title}</td></tr>
          <tr style="background:#F8FAFC;"><td style="padding:10px 16px;font-size:11px;color:#64748B;text-transform:uppercase;letter-spacing:0.5px;border-bottom:1px solid #F1F5F9;width:38%;font-weight:600;">Bước cần làm</td><td style="padding:10px 16px;font-size:14px;color:#1E293B;font-weight:700;border-bottom:1px solid #F1F5F9;">Kiểm tra phần cứng</td></tr>
          <tr><td style="padding:10px 16px;font-size:11px;color:#64748B;text-transform:uppercase;letter-spacing:0.5px;width:38%;font-weight:600;">Ghi chú</td><td style="padding:10px 16px;font-size:14px;color:#475569;">Đã tháo RAM kiểm tra, nghi bị lỏng chân tiếp xúc. Anh kiểm tra lại và cắm chắc tay hơn.</td></tr>
        </table>
        <div style="text-align:center;">
          <a href="${FRONTEND_URL}/requests/${FAKE_REQUEST.id}" style="display:inline-block;background:#10CFC9;color:#0F172A;font-size:14px;font-weight:700;padding:14px 32px;border-radius:8px;text-decoration:none;">Xem yêu cầu</a>
        </div>`,
    }),
  });
  console.log("   ✓ sent");

  console.log(`\nAll 8 test emails sent to ${TO} ✓`);
}

main().catch((err) => {
  console.error("Error:", err.message);
  process.exit(1);
});
