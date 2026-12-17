import { Worker } from "bullmq";
import { prisma } from "../lib/prisma";
import { notify } from "../lib/notifier";
import { licenseQueue } from "../lib/queue";
import { logger } from "../lib/logger";

const redisConnection = {
  url: process.env.REDIS_URL || "redis://localhost:6379",
  maxRetriesPerRequest: null,
  enableReadyCheck: false,
  lazyConnect: true,
};

const KNOWN_JOBS = new Set(["license_check"]);

export async function scheduleLicenseCheck() {
  await licenseQueue.upsertJobScheduler(
    "license-check-daily",
    { pattern: "0 0 * * *" }, // Run daily at midnight
    { name: "license_check", data: {} }
  );
}

export function startLicenseWorker() {
  const worker = new Worker(
    "license",
    async (job) => {
      if (!KNOWN_JOBS.has(job.name)) throw new Error(`[License] Unknown job name: ${job.name}`);
      if (job.name === "license_check") {
        await handleLicenseCheck();
      }
    },
    { connection: redisConnection, concurrency: 1 }
  );

  worker.on("completed", (job) =>
    logger.info({ jobId: job.id, name: job.name }, "[License] Job completed")
  );
  worker.on("failed", (job, err) =>
    logger.error({ jobId: job?.id, name: job?.name, err: err.message }, "[License] Job failed")
  );

  logger.info("[License] Worker started");
  return worker;
}

export async function handleLicenseCheck() {
  const now = new Date();

  // 1. Process Expired Licenses (expiryDate has passed, and status is ACTIVE)
  const expiredLicenses = await prisma.license.findMany({
    where: {
      status: "ACTIVE",
      expiryDate: { lt: now },
    },
    include: {
      assignee: { select: { id: true, email: true, notifPref: true } },
    },
  });

  for (const license of expiredLicenses) {
    try {
      await prisma.$transaction(async (tx) => {
        // Atomic update to avoid double-processing
        const count = await tx.license.updateMany({
          where: { id: license.id, status: "ACTIVE" },
          data: { status: "EXPIRED", expiryNotified30d: true, expiryNotified7d: true, expiryNotified3d: true },
        });
        if (count.count === 0) return;

        if (license.assignee) {
          const formattedExpiry = license.expiryDate
            ? new Date(license.expiryDate).toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })
            : "";
          await notify(
            license.assignee,
            "license_expired",
            {
              licenseId: license.id,
              licenseName: license.name,
              expiryDate: formattedExpiry,
            }
          );
        }
      });
    } catch (err: any) {
      logger.error({ err: err.message, licenseId: license.id }, "[License] Error processing expired license");
    }
  }

  // 2. Process Expiring Licenses (expiryDate is within 30 days, status is ACTIVE, and at least one milestone is due but not yet notified)
  const warningDate = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
  const expiringLicenses = await prisma.license.findMany({
    where: {
      status: "ACTIVE",
      expiryDate: { gte: now, lte: warningDate },
      OR: [
        { expiryNotified30d: false },
        { expiryDate: { lte: new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000) }, expiryNotified7d: false },
        { expiryDate: { lte: new Date(now.getTime() + 3 * 24 * 60 * 60 * 1000) }, expiryNotified3d: false },
      ]
    },
    include: {
      assignee: { select: { id: true, email: true, notifPref: true } },
    },
  });

  for (const license of expiringLicenses) {
    if (!license.expiryDate) continue;

    // Calculate actual remaining days
    const diffTime = license.expiryDate.getTime() - now.getTime();
    const daysRemaining = Math.ceil(diffTime / (1000 * 60 * 60 * 24));

    let milestone: 30 | 7 | 3 | null = null;
    let updateFields: Record<string, boolean> = {};

    if (daysRemaining <= 3) {
      if (!license.expiryNotified3d) {
        milestone = 3;
        updateFields = {
          expiryNotified3d: true,
          expiryNotified7d: true,
          expiryNotified30d: true,
        };
      }
    } else if (daysRemaining <= 7) {
      if (!license.expiryNotified7d) {
        milestone = 7;
        updateFields = {
          expiryNotified7d: true,
          expiryNotified30d: true,
        };
      }
    } else if (daysRemaining <= 30) {
      if (!license.expiryNotified30d) {
        milestone = 30;
        updateFields = {
          expiryNotified30d: true,
        };
      }
    }

    if (!milestone) continue;

    try {
      await prisma.$transaction(async (tx) => {
        const count = await tx.license.updateMany({
          where: {
            id: license.id,
            ...(milestone === 3 ? { expiryNotified3d: false } : {}),
            ...(milestone === 7 ? { expiryNotified7d: false } : {}),
            ...(milestone === 30 ? { expiryNotified30d: false } : {}),
          },
          data: updateFields,
        });
        if (count.count === 0) return;

        if (license.assignee) {
          const formattedExpiry = new Date(license.expiryDate!).toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });

          await notify(
            license.assignee,
            "license_expiring",
            {
              licenseId: license.id,
              licenseName: license.name,
              expiryDate: formattedExpiry,
              daysRemaining: milestone,
            }
          );
        }
      });
    } catch (err: any) {
      logger.error({ err: err.message, licenseId: license.id, milestone }, "[License] Error processing expiring license");
    }
  }

  // 3. Process Renewal Due Licenses (renewalDate <= now, and renewalNotified is false)
  const renewalLicenses = await prisma.license.findMany({
    where: {
      renewalDate: { lte: now },
      renewalNotified: false,
    },
    include: {
      assignee: { select: { id: true, email: true, notifPref: true } },
    },
  });

  for (const license of renewalLicenses) {
    try {
      await prisma.$transaction(async (tx) => {
        const count = await tx.license.updateMany({
          where: { id: license.id, renewalNotified: false },
          data: { renewalNotified: true },
        });
        if (count.count === 0) return;

        if (license.assignee && license.renewalDate) {
          const formattedRenewal = new Date(license.renewalDate).toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });
          await notify(
            license.assignee,
            "license_renewal",
            {
              licenseId: license.id,
              licenseName: license.name,
              renewalDate: formattedRenewal,
            }
          );
        }
      });
    } catch (err: any) {
      logger.error({ err: err.message, licenseId: license.id }, "[License] Error processing renewal license");
    }
  }

  // 4. Process Renewal Warning Licenses (renewalDate is within 7 days, status is ACTIVE, and renewalNotified7d is false)
  const warningRenewalDate = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
  const warningRenewalLicenses = await prisma.license.findMany({
    where: {
      status: "ACTIVE",
      renewalDate: { gte: now, lte: warningRenewalDate },
      renewalNotified7d: false,
    },
    include: {
      assignee: { select: { id: true, email: true, notifPref: true } },
    },
  });

  for (const license of warningRenewalLicenses) {
    if (!license.renewalDate) continue;

    try {
      await prisma.$transaction(async (tx) => {
        // Atomic update to avoid double-processing
        const count = await tx.license.updateMany({
          where: { id: license.id, renewalNotified7d: false },
          data: { renewalNotified7d: true },
        });
        if (count.count === 0) return;

        const formattedRenewal = new Date(license.renewalDate!).toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });

        if (license.assignee) {
          // A. Notice via mail/Teams
          await notify(
            license.assignee,
            "license_renewal_warning",
            {
              licenseId: license.id,
              licenseName: license.name,
              renewalDate: formattedRenewal,
              daysRemaining: 7,
            }
          );

          // B. Create a ticket for the assignee
          await tx.request.create({
            data: {
              title: `Gia hạn bản quyền: ${license.name}`,
              description: `Yêu cầu gia hạn bản quyền ${license.name}. Hạn gia hạn: ${formattedRenewal}.\n Vui lòng hoàn tất thanh toán trước hạn.`,
              category: "LICENSE",
              priority: "HIGH",
              status: "OPEN",
              assigneeId: license.assignee.id,
              requesterId: license.assignee.id,
              steps: {
                create: [
                  { order: 1, title: "Mô tả yêu cầu kỹ thuật", status: "PENDING" },
                  { order: 2, title: "Thanh toán", status: "PENDING" },
                ]
              }
            }
          });
        }
      });
    } catch (err: any) {
      logger.error({ err: err.message, licenseId: license.id }, "[License] Error processing renewal warning license");
    }
  }
}
