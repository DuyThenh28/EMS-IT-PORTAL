import assert from "node:assert/strict";
import { prisma } from "../lib/prisma";
import { handleLicenseCheck } from "./license.worker";

async function main() {
  console.log("Starting License Worker Self-Check...");

  // 1. Get or create a dummy user
  let user = await prisma.user.findFirst();
  if (!user) {
    user = await prisma.user.create({
      data: {
        name: "Test User",
        email: "test.user@example.com",
        role: "USER",
      },
    });
    console.log("Created temporary user:", user.id);
  }

  const now = new Date();

  // Helper to get dates relative to now
  const daysFromNow = (days: number) => {
    return new Date(now.getTime() + days * 24 * 60 * 60 * 1000);
  };

  // Helper to format ISO dates
  const toIsoDate = (d: Date) => new Date(d.toISOString());

  // 2. Create mock licenses
  console.log("Creating mock licenses...");
  const lic30d = await prisma.license.create({
    data: {
      name: "Test License 30d",
      manufacturer: "TestMfg",
      key: "KEY-30D",
      type: "SUBSCRIPTION",
      purchaseDate: now,
      expiryDate: toIsoDate(daysFromNow(30)),
      status: "ACTIVE",
      assigneeId: user.id,
    },
  });

  const lic7d = await prisma.license.create({
    data: {
      name: "Test License 7d",
      manufacturer: "TestMfg",
      key: "KEY-7D",
      type: "SUBSCRIPTION",
      purchaseDate: now,
      expiryDate: toIsoDate(daysFromNow(7)),
      status: "ACTIVE",
      assigneeId: user.id,
    },
  });

  const lic3d = await prisma.license.create({
    data: {
      name: "Test License 3d",
      manufacturer: "TestMfg",
      key: "KEY-3D",
      type: "SUBSCRIPTION",
      purchaseDate: now,
      expiryDate: toIsoDate(daysFromNow(3)),
      status: "ACTIVE",
      assigneeId: user.id,
    },
  });

  const licNormal = await prisma.license.create({
    data: {
      name: "Test License 45d (normal)",
      manufacturer: "TestMfg",
      key: "KEY-45D",
      type: "SUBSCRIPTION",
      purchaseDate: now,
      expiryDate: toIsoDate(daysFromNow(45)),
      status: "ACTIVE",
      assigneeId: user.id,
    },
  });

  try {
    // 3. Run the license check logic
    console.log("Running handleLicenseCheck()...");
    await handleLicenseCheck();

    // 4. Assertions
    console.log("Running assertions...");

    const updatedLic30d = await prisma.license.findUniqueOrThrow({ where: { id: lic30d.id } });
    const updatedLic7d = await prisma.license.findUniqueOrThrow({ where: { id: lic7d.id } });
    const updatedLic3d = await prisma.license.findUniqueOrThrow({ where: { id: lic3d.id } });
    const updatedLicNormal = await prisma.license.findUniqueOrThrow({ where: { id: licNormal.id } });

    // License 30d should have 30d notified, but not 7d or 3d
    console.log("Verifying Test License 30d...");
    assert.equal(updatedLic30d.expiryNotified30d, true, "30d warning should be triggered");
    assert.equal(updatedLic30d.expiryNotified7d, false, "7d warning should not be triggered");
    assert.equal(updatedLic30d.expiryNotified3d, false, "3d warning should not be triggered");

    // License 7d should have 30d and 7d notified, but not 3d
    console.log("Verifying Test License 7d...");
    assert.equal(updatedLic7d.expiryNotified30d, true, "30d warning should be marked triggered");
    assert.equal(updatedLic7d.expiryNotified7d, true, "7d warning should be triggered");
    assert.equal(updatedLic7d.expiryNotified3d, false, "3d warning should not be triggered");

    // License 3d should have all three notified
    console.log("Verifying Test License 3d...");
    assert.equal(updatedLic3d.expiryNotified30d, true, "30d warning should be marked triggered");
    assert.equal(updatedLic3d.expiryNotified7d, true, "7d warning should be marked triggered");
    assert.equal(updatedLic3d.expiryNotified3d, true, "3d warning should be triggered");

    // License 45d (normal) should have none notified
    console.log("Verifying Test License 45d...");
    assert.equal(updatedLicNormal.expiryNotified30d, false, "30d warning should not be triggered");
    assert.equal(updatedLicNormal.expiryNotified7d, false, "7d warning should not be triggered");
    assert.equal(updatedLicNormal.expiryNotified3d, false, "3d warning should not be triggered");

    console.log("Selfcheck passed successfully!");
  } finally {
    // 5. Cleanup
    console.log("Cleaning up mock licenses...");
    await prisma.license.deleteMany({
      where: {
        id: {
          in: [lic30d.id, lic7d.id, lic3d.id, licNormal.id],
        },
      },
    });
    console.log("Cleanup finished.");
  }
}

main().catch((err) => {
  console.error("Self-check failed with error:", err);
  process.exit(1);
});
