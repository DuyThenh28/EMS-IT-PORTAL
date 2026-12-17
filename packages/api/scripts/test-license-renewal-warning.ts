import "dotenv/config";
import { prisma } from "../src/lib/prisma";
import { handleLicenseCheck } from "../src/workers/license.worker";

async function main() {
  console.log("Starting license renewal warning verification script...");

  // 1. Get or create a test user
  let user = await prisma.user.findFirst({
    where: { email: "admin@coteccons.vn" }
  });

  if (!user) {
    console.error("Default admin user not found! Please seed the database first.");
    process.exit(1);
  }
  console.log(`Found test assignee: ${user.name} (${user.email})`);

  // 2. Clear old test licenses & requests if any
  await prisma.license.deleteMany({
    where: { name: "Test License Warning 7D" }
  });

  // 3. Create a test license expiring in 5 days
  const now = new Date();
  const renewalDate = new Date(now.getTime() + 5 * 24 * 60 * 60 * 1000); // 5 days in future

  const license = await prisma.license.create({
    data: {
      name: "Test License Warning 7D",
      manufacturer: "JetBrains",
      key: "JB-12345-WARN",
      type: "SUBSCRIPTION",
      purchaseDate: now,
      renewalDate: renewalDate,
      assigneeId: user.id,
      status: "ACTIVE",
      approvalStatus: "APPROVED",
      paymentStatus: "PAID",
      renewalNotified7d: false,
    }
  });
  console.log(`Created test license: ${license.name} (Renewal Date: ${renewalDate.toLocaleDateString()})`);

  // 4. Run the check
  console.log("Triggering license check...");
  await handleLicenseCheck();
  console.log("License check trigger finished.");

  // 5. Verify the license flag was updated
  const updatedLicense = await prisma.license.findUnique({
    where: { id: license.id }
  });

  if (!updatedLicense) {
    throw new Error("License was deleted or not found!");
  }

  console.log(`Updated license renewalNotified7d state: ${updatedLicense.renewalNotified7d}`);
  if (updatedLicense.renewalNotified7d !== true) {
    console.error("FAIL: renewalNotified7d is not true!");
    process.exit(1);
  }

  // 6. Verify the support request ticket was created
  const request = await prisma.request.findFirst({
    where: {
      title: `Gia hạn bản quyền: ${license.name}`,
      requesterId: user.id,
    },
    include: {
      steps: {
        orderBy: { order: "asc" }
      }
    }
  });

  if (!request) {
    console.error("FAIL: Support request ticket was not created!");
    process.exit(1);
  }

  console.log("✅ SUCCESS: Ticket created successfully!");
  console.log(`   Ticket Title: "${request.title}"`);
  console.log(`   Category: "${request.category}"`);
  console.log(`   Requester ID: "${request.requesterId}"`);
  console.log(`   Steps Count: ${request.steps.length}`);

  if (request.category !== "LICENSE") {
    console.error(`FAIL: Ticket category is "${request.category}", expected "LICENSE"`);
    process.exit(1);
  }

  const expectedSteps = [
    "Mô tả yêu cầu kỹ thuật",
    "Thanh toán"
  ];

  for (let i = 0; i < expectedSteps.length; i++) {
    const step = request.steps[i];
    if (!step) {
      console.error(`FAIL: Missing step at index ${i}`);
      process.exit(1);
    }
    console.log(`   Step ${step.order}: "${step.title}" (Status: ${step.status})`);
    if (step.title !== expectedSteps[i]) {
      console.error(`FAIL: Step title is "${step.title}", expected "${expectedSteps[i]}"`);
      process.exit(1);
    }
  }

  console.log("🎉 ALL VERIFICATION CHECKS PASSED!");
}

main()
  .catch((err) => {
    console.error("An error occurred during verification:", err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
