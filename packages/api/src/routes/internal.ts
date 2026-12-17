import { Router } from "express";
import { compare as bcryptCompare, hash as bcryptHash } from "bcryptjs";
import { prisma } from "../lib/prisma";
import { logger } from "../lib/logger";
import { requireInternalSecret } from "../middleware/auth";
import { orgIdToDeptId } from "../lib/asset-org-department";
import { verifyApprovalToken } from "../services/approval-token.service";
import { approveRequest, rejectRequest } from "../services/approvals.service";

// Lookup AssetEmployee by businessEmail (dedup: latest dateEmployment where dateQuit IS NULL).
// Falls back to directSupervisor → seniorManager org chain if employee's own orgStructureId is null.
async function resolveEmployeeDept(email: string): Promise<string | null> {
  const employees = await prisma.assetEmployee.findMany({
    where: { businessEmail: { equals: email, mode: "insensitive" }, dateQuit: null },
    orderBy: { dateEmployment: "desc" },
    take: 1,
    select: { orgStructureId: true, directSupervisorId: true, seniorManagerId: true },
  });
  const emp = employees[0];
  if (!emp) return null;

  // Level 0: own orgStructureId
  if (emp.orgStructureId) {
    const deptId = await orgIdToDeptId(emp.orgStructureId);
    if (deptId) return deptId;
  }

  // Level 1: direct supervisor's org
  if (emp.directSupervisorId) {
    const supervisor = await prisma.assetEmployee.findUnique({
      where: { id: emp.directSupervisorId },
      select: { orgStructureId: true },
    });
    if (supervisor?.orgStructureId) {
      const deptId = await orgIdToDeptId(supervisor.orgStructureId);
      if (deptId) return deptId;
    }
  }

  // Level 2: senior manager's org
  if (emp.seniorManagerId) {
    const seniorMgr = await prisma.assetEmployee.findUnique({
      where: { id: emp.seniorManagerId },
      select: { orgStructureId: true },
    });
    if (seniorMgr?.orgStructureId) {
      const deptId = await orgIdToDeptId(seniorMgr.orgStructureId);
      if (deptId) return deptId;
    }
  }

  return null;
}

const router = Router();
// Defense-in-depth: enforce internal secret at the router level even though
// the global middleware in index.ts already protects all routes below it.
router.use(requireInternalSecret);

// POST /api/internal/users/upsert — called by NextAuth signIn callback
// Auto-creates USER on first SSO login. Pre-provisioned accounts keep their assigned role and get azureId linked on first login.
router.post("/users/upsert", async (req, res) => {
  if (!req.body || typeof req.body !== "object") { res.status(400).json({ error: "JSON body required" }); return; }
  const { azureId: rawAzureId, email: rawEmail, name: rawName } = req.body;
  const name = rawName && typeof rawName === "string" ? rawName.normalize("NFKC").trim().slice(0, 200) : undefined;
  if (!rawEmail || typeof rawEmail !== "string") { res.status(400).json({ error: "email required" }); return; }
  if (!rawAzureId || typeof rawAzureId !== "string" || !rawAzureId.trim()) {
    res.status(400).json({ error: "azureId required" }); return;
  }
  const azureId = rawAzureId.normalize("NFKC").trim();
  const email = rawEmail.normalize("NFKC").trim().toLowerCase();
  if (!email) { res.status(400).json({ error: "email invalid" }); return; }
  try {
    // 1. Find by azureId (returning user)
    let user = await prisma.user.findUnique({ where: { azureId } });

    // 2. Not found by azureId — check if pre-provisioned by email (first login)
    if (!user) {
      const byEmail = await prisma.user.findUnique({ where: { email } });
      if (byEmail) {
        // Link azureId to pre-provisioned account — atomic conditional update (no P2025 on miss)
        const deptId = await resolveEmployeeDept(email).catch(() => null);
        const { count } = await prisma.user.updateMany({
          where: { email, azureId: null },
          data: { azureId, name: name || byEmail.name, ...(deptId ? { departmentId: deptId } : {}) },
        });
        // Re-fetch regardless (covers both: we won the race, or concurrent request already linked)
        const linked = await prisma.user.findUnique({ where: { azureId } });
        if (!linked) {
          // Concurrent request linked this email to a different azureId
          res.status(409).json({ error: "Account already linked to a different Azure identity" });
          return;
        }
        if (linked.email !== email) {
          res.status(409).json({ error: "Account already linked to a different Azure identity" });
          return;
        }
        // Backfill departmentId if winner has none
        if (!linked.departmentId && deptId) {
          await prisma.user.updateMany({ where: { id: linked.id, departmentId: null }, data: { departmentId: deptId } });
          linked.departmentId = deptId;
        }
        user = linked;
      }
    }

    // 3. Still not found → auto-create with USER role, resolve dept from AssetEmployee
    if (!user) {
      const deptId = await resolveEmployeeDept(email).catch(() => null);
      try {
        user = await prisma.user.create({
          data: {
            azureId,
            email,
            name: name || email,
            role: "USER",
            ...(deptId ? { departmentId: deptId } : {}),
          },
        });
      } catch (createErr: any) {
        // Concurrent first-login race — re-fetch winner and verify identity
        if (createErr?.code === "P2002") {
          const winner = await prisma.user.findUnique({ where: { azureId } })
            ?? await prisma.user.findUnique({ where: { email } });
          if (!winner) throw createErr;
          // Identity mismatch: the winning record belongs to a different identity
          if (winner.email !== email || (winner.azureId && winner.azureId !== azureId)) {
            res.status(409).json({ error: "Account already linked to a different Azure identity" });
            return;
          }
          user = winner;
        } else {
          throw createErr;
        }
      }
    }

    res.json({ id: user!.id, email: user!.email, name: user!.name, role: user!.role, departmentId: user!.departmentId ?? null });
  } catch (err) {
    logger.error({ err }, "[Internal] upsert error");
    res.status(500).json({ error: "Internal error" });
  }
});

// GET /api/internal/users/by-azure/:azureId — called by NextAuth jwt callback
router.get("/users/by-azure/:azureId", async (req, res) => {
  try {
    const azureId = req.params.azureId?.normalize("NFKC").trim();
    if (!azureId) { res.status(400).json({ error: "azureId required" }); return; }
    if (azureId.length > 256) { res.status(400).json({ error: "azureId too long" }); return; }
    const user = await prisma.user.findUnique({
      where: { azureId },
      select: { id: true, role: true, departmentId: true },
    });
    if (!user) { res.status(404).json({ error: "Not found" }); return; }
    res.json(user);
  } catch (err) {
    logger.error({ err }, "[Internal] by-azure error");
    res.status(500).json({ error: "Internal error" });
  }
});

// GET /api/internal/users/by-id/:id/role — called for role re-sync on token refresh
router.get("/users/by-id/:id/role", async (req, res) => {
  const id = req.params.id?.trim();
  if (!id || id.length > 128) { res.status(400).json({ error: "id invalid" }); return; }
  try {
    const user = await prisma.user.findUnique({
      where: { id },
      select: { role: true, departmentId: true, extraRoles: true },
    });
    if (!user) { res.status(404).json({ error: "Not found" }); return; }
    res.json({ role: user.role, departmentId: user.departmentId ?? null, extraRoles: user.extraRoles ?? "" });
  } catch (err) {
    logger.error({ err }, "[Internal] by-id error");
    res.status(500).json({ error: "Internal error" });
  }
});

// POST /api/internal/users/by-email — called by test-credentials provider (non-production only)
router.post("/users/by-email", async (req, res) => {
  if (process.env.ENABLE_TEST_AUTH !== "true") {
    res.status(404).json({ error: "Not found" }); return;
  }
  if (!req.body || typeof req.body !== "object") { res.status(400).json({ error: "JSON body required" }); return; }
  const { email: rawEmail } = req.body;
  if (!rawEmail || typeof rawEmail !== "string") { res.status(400).json({ error: "email required" }); return; }
  const email = rawEmail.normalize("NFKC").trim().toLowerCase();
  if (!email) { res.status(400).json({ error: "email invalid" }); return; }
  try {
    let user = await prisma.user.findUnique({
      where: { email },
      select: { id: true, email: true, name: true, role: true, departmentId: true },
    });
    if (!user) {
      const dept = await prisma.department.findFirst({ select: { id: true } });
      let role: "ADMIN" | "IT" | "AGENT" | "USER" = "USER";
      if (email.includes("admin")) role = "ADMIN";
      else if (email.includes("it")) role = "IT";
      else if (email.includes("hr") || email.includes("agent")) role = "AGENT";
      user = await prisma.user.create({
        data: {
          email,
          name: email.split("@")[0],
          role,
          departmentId: dept?.id ?? null,
        },
        select: { id: true, email: true, name: true, role: true, departmentId: true },
      });
    }
    res.json(user);
  } catch (err) {
    logger.error({ err }, "[Internal] by-email error");
    res.status(500).json({ error: "Internal error" });
  }
});

// GET /api/internal/overdue-requests — called by PA scheduled flow (every morning)
// Returns requests OPEN/IN_PROGRESS for > 24h + IT staff email list
router.get("/overdue-requests", async (_req, res) => {
  try {
    const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const [requests, itStaff] = await Promise.all([
      prisma.request.findMany({
        where: { status: { in: ["OPEN", "IN_PROGRESS"] }, createdAt: { lt: cutoff } },
        select: {
          id: true, title: true, category: true, status: true, createdAt: true,
          requester: { select: { name: true, email: true } },
          assignee: { select: { name: true } },
        },
        orderBy: { createdAt: "asc" },
      }),
      prisma.user.findMany({
        where: { role: { in: ["IT", "AGENT", "ADMIN"] } },
        select: { email: true, name: true },
      }),
    ]);
    res.json({
      count: requests.length,
      requests,
      itStaffEmails: itStaff.map((u) => u.email),
    });
  } catch (err) {
    logger.error({ err }, "[Internal] overdue-requests error");
    res.status(500).json({ error: "Internal error" });
  }
});

// GET /api/internal/daily-summary — called by PA scheduled flow (every evening)
// Returns overdue requests (>24h) split by unclaimed (OPEN) and claimed (IN_PROGRESS)
router.get("/daily-summary", async (_req, res) => {
  try {
    const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000);

    const [unclaimed, claimed, admins] = await Promise.all([
      prisma.request.findMany({
        where: { status: "OPEN", createdAt: { lt: cutoff } },
        select: {
          id: true, title: true, category: true, createdAt: true,
          requester: { select: { name: true } },
        },
        orderBy: { createdAt: "asc" },
      }),
      prisma.request.findMany({
        where: { status: "IN_PROGRESS", createdAt: { lt: cutoff } },
        select: {
          id: true, title: true, category: true, createdAt: true,
          requester: { select: { name: true } },
          assignee: { select: { name: true } },
        },
        orderBy: { createdAt: "asc" },
      }),
      prisma.user.findMany({ where: { role: "ADMIN" }, select: { email: true, name: true } }),
    ]);

    res.json({
      date: cutoff.toISOString().split("T")[0],
      totalOverdue: unclaimed.length + claimed.length,
      unclaimed: { count: unclaimed.length, requests: unclaimed },
      claimed: { count: claimed.length, requests: claimed },
      adminEmails: admins.map((a) => a.email),
    });
  } catch (err) {
    logger.error({ err }, "[Internal] daily-summary error");
    res.status(500).json({ error: "Internal error" });
  }
});

// POST /api/internal/approvals/decide — one-click approve/reject from email link (no session required)
// Token is a short-lived JWT (3d) signed with NEXTAUTH_SECRET, containing approvalId + approverId.
router.post("/approvals/decide", async (req, res) => {
  if (!req.body || typeof req.body !== "object") { res.status(400).json({ error: "JSON body required" }); return; }
  const { token, decision, comment: rawComment } = req.body;
  if (!token || typeof token !== "string") { res.status(400).json({ error: "token required" }); return; }
  if (decision !== "approve" && decision !== "reject") { res.status(400).json({ error: "decision phải là 'approve' hoặc 'reject'" }); return; }
  const comment = rawComment && typeof rawComment === "string" ? rawComment.normalize("NFC").trim().slice(0, 500) || undefined : undefined;
  try {
    const { approvalId, approverId } = verifyApprovalToken(token);
    if (decision === "approve") {
      await approveRequest(approvalId, approverId, comment);
    } else {
      await rejectRequest(approvalId, approverId, comment);
    }
    res.json({ ok: true, decision });
  } catch (err: any) {
    const statusCode = err?.status ?? err?.statusCode;
    if (statusCode && statusCode < 500) { res.status(statusCode).json({ error: err.message }); return; }
    logger.error({ err }, "[Internal] approvals/decide error");
    res.status(500).json({ error: "Internal error" });
  }
});

// POST /api/internal/auth/credentials — verify email+password, return user if valid
router.post("/auth/credentials", async (req, res) => {
  if (!req.body || typeof req.body !== "object") { res.status(400).json({ error: "JSON body required" }); return; }
  const { email: rawEmail, password } = req.body;
  if (!rawEmail || typeof rawEmail !== "string" || !password || typeof password !== "string") {
    res.status(400).json({ error: "email và password bắt buộc" }); return;
  }
  const email = rawEmail.normalize("NFKC").trim().toLowerCase();
  if (!email) { res.status(400).json({ error: "email không hợp lệ" }); return; }
  try {
    let user = await prisma.user.findUnique({
      where: { email },
      select: { id: true, email: true, name: true, role: true, departmentId: true, passwordHash: true },
    });

    if (process.env.NODE_ENV !== "production") {
      if (!user) {
        const dept = await prisma.department.findFirst({ select: { id: true } });
        let role: "ADMIN" | "IT" | "AGENT" | "USER" = "USER";
        if (email.includes("admin")) role = "ADMIN";
        else if (email.includes("it")) role = "IT";
        else if (email.includes("hr") || email.includes("agent")) role = "AGENT";
        const passwordHash = await bcryptHash(password, 10);
        user = await prisma.user.create({
          data: {
            email,
            name: email.split("@")[0],
            role,
            departmentId: dept?.id ?? null,
            passwordHash,
          },
          select: { id: true, email: true, name: true, role: true, departmentId: true, passwordHash: true },
        });
      } else if (!user.passwordHash) {
        const passwordHash = await bcryptHash(password, 10);
        await prisma.user.update({
          where: { id: user.id },
          data: { passwordHash },
        });
        user.passwordHash = passwordHash;
      }
    }

    if (!user || !user.passwordHash) {
      // Use dummy compare to prevent timing attacks
      await bcryptCompare("dummy", "$2a$12$dummyhashfortimingnormalization000000000000000000000000");
      res.status(401).json({ error: "Email hoặc mật khẩu không đúng" }); return;
    }
    const valid = await bcryptCompare(password, user.passwordHash);
    if (!valid) {
      console.warn(`[API Internal] password mismatch (bcryptCompare=false) for email=${email}`);
      res.status(401).json({ error: "Email hoặc mật khẩu không đúng" }); return;
    }
    console.log(`[API Internal] password VALID, login success for email=${email}, role=${user.role}`);
    const { passwordHash: _, ...safeUser } = user;
    res.json(safeUser);
  } catch (err) {
    console.error("[API Internal] auth/credentials error:", err);
    logger.error({ err }, "[Internal] auth/credentials error");
    res.status(500).json({ error: "Internal error" });
  }
});

export { router as internalRouter };
