import assert from "node:assert/strict";
import { sendCompletionEmail, sendStatusChangeEmail } from "./mailer";

async function testMailerUnit() {
  const reqWithPublicEmail = {
    id: "req-123",
    title: "Test Request Title",
    category: "Others",
    priority: "MEDIUM",
    notes: "Xử lý xong",
    completedAt: new Date(),
    publicRequesterEmail: "outlook_user@coteccons.vn",
    publicRequesterName: "Nguyen Van Outlook",
    requester: { name: "Public Intake", email: "public-intake@system.local" },
    assignee: { name: "IT Agent", email: "agent@coteccons.vn" },
  };

  // Test 1: Validation errors when POWERAUTOMATE_EMAIL_URL is missing
  delete process.env.POWERAUTOMATE_EMAIL_URL;

  await assert.rejects(
    () => sendCompletionEmail(reqWithPublicEmail as any, "test-idempotency-key"),
    (err: Error) => err.message.includes("POWERAUTOMATE_EMAIL_URL is required")
  );

  await assert.rejects(
    () => sendStatusChangeEmail(reqWithPublicEmail as any, "CLOSED", "test-idempotency-key-closed"),
    (err: Error) => err.message.includes("POWERAUTOMATE_EMAIL_URL is required")
  );

  await assert.rejects(
    () => sendStatusChangeEmail(reqWithPublicEmail as any, "RESOLVED", "test-idempotency-key-resolved"),
    (err: Error) => err.message.includes("POWERAUTOMATE_EMAIL_URL is required")
  );

  // Test 2: Validation of missing recipient
  const reqNoEmail = {
    ...reqWithPublicEmail,
    publicRequesterEmail: undefined,
    requester: { name: "No Email User", email: "" },
  };

  await assert.rejects(
    () => sendCompletionEmail(reqNoEmail as any, "test-idempotency-key"),
    (err: Error) => err.message.includes("requester email is missing")
  );

  console.log("Mailer selfcheck assertions passed successfully.");
}

testMailerUnit().catch((err) => {
  console.error("Mailer selfcheck failed:", err);
  process.exit(1);
});
