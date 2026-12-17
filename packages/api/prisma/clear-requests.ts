import dotenv from "dotenv";
import path from "path";
import fs from "fs";

// Try to load env files from various locations
const envPaths = [
  path.resolve(__dirname, "../.env.dev"),
  path.resolve(__dirname, "../.env"),
  path.resolve(__dirname, "../../../.env.dev"),
  path.resolve(__dirname, "../../../.env"),
];

let loaded = false;
for (const envPath of envPaths) {
  if (fs.existsSync(envPath)) {
    dotenv.config({ path: envPath });
    console.log(`💡 Loaded environment from ${envPath}`);
    loaded = true;
    break;
  }
}

if (!loaded) {
  // Fallback to default dotenv config
  dotenv.config();
}

// Self-healing: if running on host machine, replace host.docker.internal with localhost
if (process.env.DATABASE_URL && process.env.DATABASE_URL.includes("host.docker.internal")) {
  process.env.DATABASE_URL = process.env.DATABASE_URL.replace("host.docker.internal", "localhost");
  console.log("🔄 Replaced 'host.docker.internal' with 'localhost' in DATABASE_URL for host connection.");
}

if (process.env.DIRECT_DATABASE_URL && process.env.DIRECT_DATABASE_URL.includes("host.docker.internal")) {
  process.env.DIRECT_DATABASE_URL = process.env.DIRECT_DATABASE_URL.replace("host.docker.internal", "localhost");
}

import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  console.log("⏳ Clearing all request-related data from the database...");

  // 1. Nullify non-cascading relations to Request
  console.log("- Updating document requests to remove request links...");
  const docResult = await prisma.documentRequest.updateMany({
    data: {
      linkedRequestId: null,
    },
  });
  console.log(`  Updated ${docResult.count} document requests.`);

  console.log("- Updating bot side effects to remove request links...");
  const botResult = await prisma.botSideEffect.updateMany({
    data: {
      requestId: null,
    },
  });
  console.log(`  Updated ${botResult.count} bot side effects.`);

  // 2. Delete Workflow Instances (which do not have a defined Prisma relation, but reference requestId)
  console.log("- Deleting workflow instances...");
  const wfResult = await prisma.workflowInstance.deleteMany();
  console.log(`  Deleted ${wfResult.count} workflow instances.`);

  // 3. Delete all Requests (this will cascade delete attachments, comments, audit logs, approvals, watchers, steps, etc.)
  console.log("- Deleting all requests and cascading relations...");
  const requestResult = await prisma.request.deleteMany();
  console.log(`  Deleted ${requestResult.count} requests.`);

  // 4. Clear daily request counters
  console.log("- Clearing daily request counters...");
  const counterResult = await prisma.dailyRequestCounter.deleteMany();
  console.log(`  Deleted ${counterResult.count} counter records.`);

  // 5. Delete all Licenses
  console.log("- Deleting all licenses...");
  const licenseResult = await prisma.license.deleteMany();
  console.log(`  Deleted ${licenseResult.count} licenses.`);

  console.log("🎉 All request-related data has been cleared successfully!");
}

main()
  .catch((error) => {
    console.error("❌ Error clearing requests:", error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
