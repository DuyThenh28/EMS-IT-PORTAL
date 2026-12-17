import assert from "node:assert/strict";
import { prisma } from "../lib/prisma";
import { handleLicenseCheck } from "./license.worker";

// ANSI helpers
const G = "\x1b[32m", R = "\x1b[31m", C = "\x1b[36m", B = "\x1b[1m", Z = "\x1b[0m";
const section = (t: string) => console.log(`\n${B}${C}══ ${t} ══${Z}`);

let passed = 0, failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) { console.log(`  ${G}✔${Z} ${name}`); passed++; }
  else    { console.error(`  ${R}✘${Z} ${name}${detail ? " — " + detail : ""}`); failed++; }
}

const daysFromNow = (d: number) => new Date(Date.now() + d * 86_400_000);
const daysAgo     = (d: number) => new Date(Date.now() - d * 86_400_000);
const iso         = (d: Date)   => new Date(d.toISOString());

async function main() {
  console.log(`\n${B}License Worker Full Self-Check${Z}\n${"─".repeat(50)}`);

  // Resolve a test user
  let user = await prisma.user.findFirst({ where: { role: "ADMIN" } });
  if (!user) user = await prisma.user.findFirst();
  if (!user) user = await prisma.user.create({
    data: { name: "Selfcheck User", email: "selfcheck@example.com", role: "ADMIN" },
  });
  console.log(`User: ${user.name} (${user.email})`);

  const ids: string[] = [];

  try {
    // ── TEST 1: ACTIVE license past expiry → status = EXPIRED, all flags true ──
    section("TEST 1 — Expired: ACTIVE → EXPIRED auto-transition");
    const t1 = await prisma.license.create({ data: {
      name: "[Test-1] Expired yesterday", manufacturer: "T", key: "K1", type: "SUBSCRIPTION",
      purchaseDate: daysAgo(60), expiryDate: iso(daysAgo(1)), status: "ACTIVE", assigneeId: user.id,
    }});
    ids.push(t1.id);
    await handleLicenseCheck();
    const r1 = await prisma.license.findUniqueOrThrow({ where: { id: t1.id } });
    check("status → EXPIRED",           r1.status === "EXPIRED");
    check("expiryNotified30d = true",   r1.expiryNotified30d);
    check("expiryNotified7d  = true",   r1.expiryNotified7d);
    check("expiryNotified3d  = true",   r1.expiryNotified3d);

    // ── TEST 2: 30d milestone ────────────────────────────────────────────────
    section("TEST 2 — Expiry warning: 30d milestone");
    const t2 = await prisma.license.create({ data: {
      name: "[Test-2] Expires in 29d", manufacturer: "T", key: "K2", type: "SUBSCRIPTION",
      purchaseDate: daysAgo(10), expiryDate: iso(daysFromNow(29)), status: "ACTIVE", assigneeId: user.id,
    }});
    ids.push(t2.id);
    await handleLicenseCheck();
    const r2 = await prisma.license.findUniqueOrThrow({ where: { id: t2.id } });
    check("status still ACTIVE",        r2.status === "ACTIVE");
    check("expiryNotified30d = true",   r2.expiryNotified30d);
    check("expiryNotified7d  = false",  !r2.expiryNotified7d);
    check("expiryNotified3d  = false",  !r2.expiryNotified3d);

    // ── TEST 3: 7d milestone ─────────────────────────────────────────────────
    section("TEST 3 — Expiry warning: 7d milestone (backfills 30d)");
    const t3 = await prisma.license.create({ data: {
      name: "[Test-3] Expires in 6d", manufacturer: "T", key: "K3", type: "SUBSCRIPTION",
      purchaseDate: daysAgo(20), expiryDate: iso(daysFromNow(6)), status: "ACTIVE", assigneeId: user.id,
    }});
    ids.push(t3.id);
    await handleLicenseCheck();
    const r3 = await prisma.license.findUniqueOrThrow({ where: { id: t3.id } });
    check("expiryNotified30d = true (backfilled)", r3.expiryNotified30d);
    check("expiryNotified7d  = true",              r3.expiryNotified7d);
    check("expiryNotified3d  = false",             !r3.expiryNotified3d);

    // ── TEST 4: 3d milestone ─────────────────────────────────────────────────
    section("TEST 4 — Expiry warning: 3d milestone (backfills all)");
    const t4 = await prisma.license.create({ data: {
      name: "[Test-4] Expires in 2d", manufacturer: "T", key: "K4", type: "SUBSCRIPTION",
      purchaseDate: daysAgo(25), expiryDate: iso(daysFromNow(2)), status: "ACTIVE", assigneeId: user.id,
    }});
    ids.push(t4.id);
    await handleLicenseCheck();
    const r4 = await prisma.license.findUniqueOrThrow({ where: { id: t4.id } });
    check("expiryNotified30d = true", r4.expiryNotified30d);
    check("expiryNotified7d  = true", r4.expiryNotified7d);
    check("expiryNotified3d  = true", r4.expiryNotified3d);

    // ── TEST 5: 45d — safe, no notification ─────────────────────────────────
    section("TEST 5 — Expiry: 45d (outside all windows, no notification)");
    const t5 = await prisma.license.create({ data: {
      name: "[Test-5] Expires in 45d", manufacturer: "T", key: "K5", type: "SUBSCRIPTION",
      purchaseDate: daysAgo(5), expiryDate: iso(daysFromNow(45)), status: "ACTIVE", assigneeId: user.id,
    }});
    ids.push(t5.id);
    await handleLicenseCheck();
    const r5 = await prisma.license.findUniqueOrThrow({ where: { id: t5.id } });
    check("expiryNotified30d = false", !r5.expiryNotified30d);
    check("expiryNotified7d  = false", !r5.expiryNotified7d);
    check("expiryNotified3d  = false", !r5.expiryNotified3d);

    // ── TEST 6: Expiry idempotency ───────────────────────────────────────────
    section("TEST 6 — Expiry idempotency: re-run should NOT re-notify");
    const snap = await prisma.license.findUniqueOrThrow({ where: { id: t2.id } });
    await handleLicenseCheck();
    const idm = await prisma.license.findUniqueOrThrow({ where: { id: t2.id } });
    check("30d flag still true",  idm.expiryNotified30d === snap.expiryNotified30d);
    check("7d  flag unchanged",   idm.expiryNotified7d  === snap.expiryNotified7d);
    check("3d  flag unchanged",   idm.expiryNotified3d  === snap.expiryNotified3d);

    // ── TEST 7: Renewal due (renewalDate <= now) ─────────────────────────────
    section("TEST 7 — Renewal due: renewalDate past, renewalNotified false → notify");
    const t7 = await prisma.license.create({ data: {
      name: "[Test-7] Renewal due yesterday", manufacturer: "T", key: "K7", type: "SUBSCRIPTION",
      purchaseDate: daysAgo(365), expiryDate: iso(daysFromNow(60)),
      renewalDate: iso(daysAgo(1)),   // due yesterday
      status: "ACTIVE", renewalNotified: false, assigneeId: user.id,
    }});
    ids.push(t7.id);
    await handleLicenseCheck();
    const r7 = await prisma.license.findUniqueOrThrow({ where: { id: t7.id } });
    check("renewalNotified = true", r7.renewalNotified);

    // ── TEST 8: Renewal 7d warning → notify + auto-create ticket ────────────
    section("TEST 8 — Renewal warning: renewalDate in 5d → notify + create ticket");
    const reqCountBefore = await prisma.request.count({
      where: { title: { contains: "[Test-8]" } },
    });

    const t8 = await prisma.license.create({ data: {
      name: "[Test-8] Renewal Warning 7d", manufacturer: "T", key: "K8", type: "SUBSCRIPTION",
      purchaseDate: daysAgo(300), expiryDate: iso(daysFromNow(90)),
      renewalDate: iso(daysFromNow(5)),   // renewal in 5 days
      status: "ACTIVE", renewalNotified7d: false, assigneeId: user.id,
    }});
    ids.push(t8.id);
    await handleLicenseCheck();
    const r8 = await prisma.license.findUniqueOrThrow({ where: { id: t8.id } });
    check("renewalNotified7d = true", r8.renewalNotified7d);

    // Check ticket creation
    const renewalReq = await prisma.request.findFirst({
      where: { title: { contains: "[Test-8]" } },
      include: { steps: true },
    });
    check("Auto-created renewal Request",     renewalReq !== null);
    check("Ticket priority = HIGH",           renewalReq?.priority === "HIGH");
    check("Ticket status = OPEN",             renewalReq?.status === "OPEN");
    check("Ticket category = LICENSE",        renewalReq?.category === "LICENSE");
    check("Ticket has 2 steps",               (renewalReq?.steps?.length ?? 0) === 2,
          `got ${renewalReq?.steps?.length ?? 0}`);
    const stepTitles = renewalReq?.steps?.map(s => s.title) ?? [];
    check('Step 1: "Mô tả yêu cầu kỹ thuật"', stepTitles.includes("Mô tả yêu cầu kỹ thuật"));
    check('Step 2: "Thanh toán"',              stepTitles.includes("Thanh toán"));

    // Cleanup the auto-created ticket
    if (renewalReq) {
      await prisma.requestStep.deleteMany({ where: { requestId: renewalReq.id } });
      await prisma.request.delete({ where: { id: renewalReq.id } });
    }

    // ── TEST 9: Renewal 20d — outside window, no notification ───────────────
    section("TEST 9 — Renewal warning: 20d (outside 7d window, no notification)");
    const t9 = await prisma.license.create({ data: {
      name: "[Test-9] Renewal 20d safe", manufacturer: "T", key: "K9", type: "SUBSCRIPTION",
      purchaseDate: daysAgo(300), expiryDate: iso(daysFromNow(120)),
      renewalDate: iso(daysFromNow(20)),
      status: "ACTIVE", renewalNotified7d: false, assigneeId: user.id,
    }});
    ids.push(t9.id);
    await handleLicenseCheck();
    const r9 = await prisma.license.findUniqueOrThrow({ where: { id: t9.id } });
    check("renewalNotified7d = false (not in window)", !r9.renewalNotified7d);

    // ── TEST 10: Renewal idempotency ─────────────────────────────────────────
    section("TEST 10 — Renewal idempotency: re-run does NOT re-notify or re-create ticket");
    const reqCountBeforeRerun = await prisma.request.count({
      where: { title: { contains: "Gia hạn bản quyền" } },
    });
    await handleLicenseCheck();
    const reqCountAfterRerun = await prisma.request.count({
      where: { title: { contains: "Gia hạn bản quyền" } },
    });
    check("No duplicate renewal ticket on re-run",
          reqCountAfterRerun === reqCountBeforeRerun,
          `before=${reqCountBeforeRerun}, after=${reqCountAfterRerun}`);
    const r8again = await prisma.license.findUniqueOrThrow({ where: { id: t8.id } });
    check("renewalNotified7d still true (not reset)", r8again.renewalNotified7d === true);
    const r7again = await prisma.license.findUniqueOrThrow({ where: { id: t7.id } });
    check("renewalNotified still true (not reset)",   r7again.renewalNotified === true);

  } finally {
    console.log("\n\nCleaning up...");
    await prisma.license.deleteMany({ where: { id: { in: ids } } });
    console.log("Done.");
  }

  // Summary
  const total = passed + failed;
  console.log(`\n${"═".repeat(50)}`);
  if (failed === 0) {
    console.log(`${G}${B}✔ All ${total} checks passed!${Z}`);
  } else {
    console.log(`${R}${B}✘ ${failed}/${total} checks FAILED${Z}`);
    process.exit(1);
  }
}

main()
  .catch((err) => { console.error(`\n${R}Crashed:${Z}`, err); process.exit(1); })
  .finally(() => prisma.$disconnect());
