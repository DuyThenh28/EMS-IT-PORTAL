import dotenv from "dotenv";
dotenv.config({ path: ".env" });

import { sendClaimEmail, sendCompletionEmail } from "./src/lib/mailer";

async function run() {
  const email = "minhnn@coteccons.vn";
  
  const mockRequest: any = {
    id: "cmttxw0ye001r7rbyigg2dvnu",
    title: "ABCD",
    category: "OTHER",
    priority: "HIGH",
    notes: "Đã xử lý xong phần mềm và cập nhật hệ thống",
    completedAt: new Date("2026-09-11T13:52:46").toISOString(),
    requester: { name: "Minh Nguyễn", email },
    publicRequesterEmail: email,
    assignee: { name: "Admin Coteccons.vn", email: "admin@coteccons.vn" },
  };

  console.log("Sending Claim Email (Đã tiếp nhận)...");
  // Pass undefined for idempotencyKey to bypass DB log in development if DB is off
  await sendClaimEmail(mockRequest, undefined);
  console.log("Claim sent successfully.");

  console.log("Sending Completion Email (Đã hoàn thành)...");
  await sendCompletionEmail(mockRequest, undefined);
  console.log("Completion sent successfully.");
}

run().catch(console.error);
