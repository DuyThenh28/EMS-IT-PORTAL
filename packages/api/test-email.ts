import { sendClaimEmail, sendCompletionEmail } from "./src/lib/mailer";
import dotenv from "dotenv";

dotenv.config({ path: ".env.dev" });

async function run() {
  const mockRequest = {
    id: "REQ-TEST-1234",
    title: "Test Mail Flow (Claim & Completion)",
    category: "SOFTWARE",
    publicRequesterEmail: "minhnn@coteccons.vn",
    publicRequesterName: "Minh NN",
    lookupPhrase: "TEST-LOOKUP-PHRASE",
    assignee: {
      name: "IT Support",
      email: "it-support@coteccons.vn"
    },
  } as any;

  console.log("Sending Claim Email to minhnn...");
  try {
    await sendClaimEmail(mockRequest);
    console.log("Claim Email sent successfully!");
  } catch (err) {
    console.error("Failed to send claim email:", err);
  }

  console.log("\nSending Completion Email to minhnn...");
  try {
    await sendCompletionEmail(mockRequest);
    console.log("Completion Email sent successfully!");
  } catch (err) {
    console.error("Failed to send completion email:", err);
  }
}

run();
