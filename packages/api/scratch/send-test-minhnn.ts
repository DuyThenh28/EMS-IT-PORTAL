import dotenv from "dotenv";
dotenv.config({ path: ".env" });

process.env.POWERAUTOMATE_EMAIL_URL = "https://defaultafc21379100b463d8325cd1686ae94.ca.environment.api.powerplatform.com:443/powerautomate/automations/direct/cu/04/workflows/8436ee2153d64d28bcca4772b6d96f08/triggers/manual/paths/invoke?api-version=1&sp=%2Ftriggers%2Fmanual%2Frun&sv=1.0&sig=j9PmGiy8wqA2oKCKyQgYuE-j5-mhlL7I1S3W3aCG2LU";
process.env.FRONTEND_URL = "https://ems.coteccons.vn";

import { sendClaimEmail, sendStatusChangeEmail, sendCompletionEmail } from "../src/lib/mailer";

async function run() {
  const email = "minhnn@coteccons.vn";

  const mockRequest: any = {
    id: "REQ-2026-TEST-EMS",
    title: "Yêu cầu thử nghiệm hệ thống EMS (3 trường hợp)",
    category: "SOFTWARE",
    priority: "HIGH",
    currentStep: "Xác minh thông tin & Cấu hình phần mềm",
    notes: "Đã kiểm tra hạ tầng phần mềm Office 365, cấp lại License chính thức và xác nhận ứng dụng chạy ổn định trên máy người dùng.",
    completedAt: new Date(),
    publicRequesterEmail: email,
    publicRequesterName: "Nguyễn Nhật Minh",
    lookupPhrase: "TEST-EMS-LOOKUP",
    requester: { name: "Nguyễn Nhật Minh", email },
    assignee: { name: "Coteccons IT Support", email: "support@coteccons.vn" },
  };

  console.log("=== 1. Sending Claim Email (Tiếp nhận) ===");
  await sendClaimEmail(mockRequest, undefined);
  console.log("Claim email sent OK!");

  console.log("\n=== 2. Sending Status Change Email (Đang xử lý) ===");
  await sendStatusChangeEmail(mockRequest, "IN_PROGRESS", undefined);
  console.log("Status change email sent OK!");

  console.log("\n=== 3. Sending Completion Email (Hoàn thành + Note) ===");
  await sendCompletionEmail(mockRequest, undefined);
  console.log("Completion email sent OK!");

  console.log("\n>>> ALL 3 TEST EMAILS SENT SUCCESSFULLY TO minhnn@coteccons.vn <<<");
}

run().catch((err) => {
  console.error("ERROR sending test emails:", err);
  process.exit(1);
});
