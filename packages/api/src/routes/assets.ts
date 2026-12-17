import { Router } from "express";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { randomUUID } from "crypto";
import { prisma } from "../lib/prisma";
import { requireRole } from "../middleware/auth";
import { handleError } from "../lib/handle-error";
import { AppError } from "../lib/app-error";
import { canViewRequest, type RequestAccessShape } from "../lib/request-authz";
import { isAdminRole, isITRole, normalizeRole } from "../lib/roles";
import { redis } from "../lib/redis";
import { syncEmployeesFromPa, syncOrgsFromPa } from "../services/pa-sync.service";
import { resolveRequesterEmployeeChain, type RequesterEmployeeChain } from "../lib/employee-supervisor";
import {
  sendApprovalRequest,
  sendITApprovalRequest,
  sendExportNotification,
  sendImportNotification,
  type ApprovalEmailOpts,
  type ITApprovalEmailOpts,
} from "../services/assetEmail";

export const assetsRouter = Router();

type TransferCreateResult = Prisma.AssetTransferGetPayload<{
  include: {
    origin:      { select: { id: true; name: true } };
    destination: { select: { id: true; name: true } };
    items:       { include: { asset: { select: { id: true; assetTag: true; name: true } } } };
  };
}>;

const APPROVAL_TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const IN_FLIGHT_TRANSFER_STATUSES = ["PENDING_APPROVAL", "PENDING_IT_APPROVAL", "PENDING_EXPORT", "PENDING_IMPORT"];
const SERIALIZABLE_TX = { isolationLevel: Prisma.TransactionIsolationLevel.Serializable };
const ASSET_NOTIFICATION_MAX_ATTEMPTS = 5;
const APPROVAL_VERIFY_WINDOW_MS = 15 * 60 * 1000;
const APPROVAL_VERIFY_MAX_FAILURES = 5;
const APPROVAL_TOKEN_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ASSET_INVENTORY_ROLES = ["IT", "DEPT_ADMIN", "ADMIN"] as const;
const ASSET_DIRECTORY_ROLES = ["IT", "ADMIN"] as const;
const ASSET_TRANSFER_READ_ROLES = ["IT", "DEPT_ADMIN", "SECURITY", "ADMIN"] as const;
const ASSET_TRANSFER_WRITE_ROLES = ["IT", "DEPT_ADMIN", "ADMIN"] as const;
const ASSET_IT_APPROVAL_ROLES = ["IT", "ADMIN"] as const;
export const STALE_ASSET_NOTIFICATION_ERROR = "Processing lease expired; manual review required before retry";
const ASSET_NOTIFICATION_DEFAULT_BATCH = 10;
const ASSET_NOTIFICATION_MAX_BATCH = 50;

type AssetNotificationKind = "ASSET_MANAGER_APPROVAL" | "ASSET_IT_APPROVAL";
type AssetNotificationPayload = ApprovalEmailOpts | ITApprovalEmailOpts;

async function enqueueAssetNotification(
  tx: Prisma.TransactionClient,
  kind: AssetNotificationKind,
  payload: AssetNotificationPayload,
): Promise<void> {
  await tx.$executeRaw`
    INSERT INTO "AssetNotificationOutbox" ("id", "kind", "payload")
    VALUES (${randomUUID()}, ${kind}, ${JSON.stringify(payload)}::jsonb)
  `;
}

async function deliverAssetNotification(id: string, kind: string, payload: AssetNotificationPayload): Promise<void> {
  const payloadWithKey = { ...payload, idempotencyKey: `asset-notification:${id}` };
  if (kind === "ASSET_MANAGER_APPROVAL") {
    await sendApprovalRequest(payloadWithKey as ApprovalEmailOpts);
    return;
  }
  if (kind === "ASSET_IT_APPROVAL") {
    await sendITApprovalRequest(payloadWithKey as ITApprovalEmailOpts);
    return;
  }
  throw new Error(`Unknown asset notification kind: ${kind}`);
}

export async function drainAssetNotificationOutbox(limit = 10): Promise<number> {
  const batchLimit = normalizeAssetNotificationLimit(limit);
  await prisma.$executeRaw`
    UPDATE "AssetNotificationOutbox"
    SET "status" = 'FAILED', "lastError" = ${STALE_ASSET_NOTIFICATION_ERROR}
    WHERE "status" = 'PROCESSING' AND "updatedAt" < CURRENT_TIMESTAMP - INTERVAL '15 minutes'
  `;
  const rows = await prisma.$queryRaw<Array<{ id: string; kind: string; payload: AssetNotificationPayload; attempts: number }>>`
    WITH picked AS (
      SELECT "id"
      FROM "AssetNotificationOutbox"
      WHERE "status" = 'PENDING' AND "nextAttemptAt" <= CURRENT_TIMESTAMP
      ORDER BY "createdAt" ASC
      LIMIT ${batchLimit}
      FOR UPDATE SKIP LOCKED
    )
    UPDATE "AssetNotificationOutbox" o
    SET "status" = 'PROCESSING'
    FROM picked
    WHERE o."id" = picked."id"
    RETURNING o."id", o."kind", o."payload", o."attempts"
  `;
  let sent = 0;
  for (const row of rows) {
    try {
      await deliverAssetNotification(row.id, row.kind, row.payload);
      await prisma.$executeRaw`
        UPDATE "AssetNotificationOutbox"
        SET "status" = 'SENT', "lastError" = NULL
        WHERE "id" = ${row.id} AND "status" = 'PROCESSING'
      `;
      sent++;
    } catch (err) {
      const attempts = row.attempts + 1;
      const status = attempts >= ASSET_NOTIFICATION_MAX_ATTEMPTS ? "FAILED" : "PENDING";
      const delayMinutes = Math.min(60, 2 ** attempts);
      await prisma.$executeRaw`
        UPDATE "AssetNotificationOutbox"
        SET
          "status" = ${status},
          "attempts" = ${attempts},
          "lastError" = ${err instanceof Error ? err.message.slice(0, 1000) : "Unknown error"},
          "nextAttemptAt" = CURRENT_TIMESTAMP + make_interval(mins => ${delayMinutes})
        WHERE "id" = ${row.id}
          AND "status" = 'PROCESSING'
      `;
    }
  }
  return sent;
}

export function normalizeAssetNotificationLimit(limit: number): number {
  if (!Number.isInteger(limit) || limit < 1) return ASSET_NOTIFICATION_DEFAULT_BATCH;
  return Math.min(limit, ASSET_NOTIFICATION_MAX_BATCH);
}

function kickAssetNotificationOutbox(): void {
  drainAssetNotificationOutbox().catch((err) => console.error("[asset-notification-outbox] drain failed:", err));
}

export function normalizeApprovalIp(ip?: string): string {
  const firstHop = (ip ?? "unknown").split(",")[0]?.trim().toLowerCase() || "unknown";
  const unwrapped = firstHop.startsWith("[") && firstHop.endsWith("]")
    ? firstHop.slice(1, -1)
    : firstHop;
  if (unwrapped.startsWith("::ffff:")) return unwrapped.slice("::ffff:".length);
  if (unwrapped === "::1") return "127.0.0.1";
  return unwrapped;
}

function approvalVerifyKeys(req: { ip?: string; params: { token?: string }; socket?: { remoteAddress?: string } }): string[] {
  const token = req.params.token ?? "";
  if (!APPROVAL_TOKEN_PATTERN.test(token)) throw new AppError("Token không hợp lệ", 400);
  const ip = normalizeApprovalIp(req.ip ?? req.socket?.remoteAddress);
  return [`asset-approval-verify:token:${token}`, `asset-approval-verify:token-ip:${token}:${ip}`];
}

async function consumeApprovalVerifierAttempt(req: { ip?: string; params: { token?: string }; socket?: { remoteAddress?: string } }): Promise<void> {
  const keys = approvalVerifyKeys(req);
  const counts = await redis.eval(
    `
      local counts = {}
      for index, key in ipairs(KEYS) do
        local count = redis.call("INCR", key)
        if count == 1 then
          redis.call("PEXPIRE", key, ARGV[1])
        end
        counts[index] = count
      end
      return counts
    `,
    keys.length,
    ...keys,
    APPROVAL_VERIFY_WINDOW_MS,
  ) as number[];
  if (counts.some((count) => count > APPROVAL_VERIFY_MAX_FAILURES)) {
    throw new AppError("Bạn đã nhập sai quá nhiều lần. Vui lòng thử lại sau.", 429);
  }
}

async function clearApprovalVerifierFailures(req: { ip?: string; params: { token?: string }; socket?: { remoteAddress?: string } }): Promise<void> {
  await redis.del(...approvalVerifyKeys(req));
}

async function nextTransferRequestNumber(tx: Prisma.TransactionClient): Promise<string> {
  const rows = await tx.$queryRaw<Array<{ day: string; counter: number }>>`
    INSERT INTO "daily_request_counters" ("date", "counter")
    VALUES (CURRENT_DATE, 1)
    ON CONFLICT ("date")
    DO UPDATE SET "counter" = "daily_request_counters"."counter" + 1
    RETURNING to_char("date", 'YYYYMMDD') AS "day", "counter";
  `;
  const row = rows[0];
  if (!row) throw new AppError("Không thể cấp mã phiếu chuyển", 500);
  const counter = Number(row.counter);
  if (!Number.isInteger(counter) || counter < 1) throw new AppError("Mã phiếu chuyển không hợp lệ", 500);
  return `TR-${row.day}-${String(counter).padStart(4, "0")}`;
}

function tokenExpiresAt(): Date {
  return new Date(Date.now() + APPROVAL_TOKEN_TTL_MS);
}

async function actorAssetLocationId(user: NonNullable<Express.Request["user"]>): Promise<string | null> {
  if (!user.departmentId) return null;
  const dept = await prisma.department.findUnique({
    where: { id: user.departmentId },
    select: { assetOrgId: true },
  });
  return dept?.assetOrgId ?? null;
}

async function releaseTransferAssets(tx: Prisma.TransactionClient, transferId: string, originId: string, assetIds: string[]): Promise<void> {
  if (assetIds.length === 0) return;
  const activeElsewhere = await tx.assetTransferItem.count({
    where: {
      assetId: { in: assetIds },
      transferId: { not: transferId },
      transfer: { status: { in: IN_FLIGHT_TRANSFER_STATUSES } },
    },
  });
  if (activeElsewhere > 0) {
    throw new AppError("Không thể hoàn tác phiếu vì tài sản đang thuộc phiếu chuyển khác", 409);
  }
  await tx.asset.updateMany({
    where: { id: { in: assetIds }, status: "IN_TRANSIT" },
    data:  { status: "IN_STOCK", locationId: originId },
  });
}

export async function expireStaleAssetTransfers(now = new Date()): Promise<number> {
  const stale = await prisma.assetTransfer.findMany({
    where: {
      OR: [
        { status: "PENDING_APPROVAL", approvalTokenExpiresAt: { lt: now } },
        { status: "PENDING_IT_APPROVAL", itApprovalTokenExpiresAt: { lt: now } },
      ],
    },
    select: { id: true },
    take: 50,
  });
  let expired = 0;
  for (const row of stale) {
    const didExpire = await prisma.$transaction(async (tx) => {
      const transfer = await tx.assetTransfer.findUnique({
        where: { id: row.id },
        include: { items: { select: { assetId: true } } },
      });
      if (!transfer) return false;
      const managerExpired = transfer.status === "PENDING_APPROVAL" &&
        !!transfer.approvalTokenExpiresAt && transfer.approvalTokenExpiresAt < now;
      const itExpired = transfer.status === "PENDING_IT_APPROVAL" &&
        !!transfer.itApprovalTokenExpiresAt && transfer.itApprovalTokenExpiresAt < now;
      if (!managerExpired && !itExpired) return false;

      await releaseTransferAssets(tx, transfer.id, transfer.originId, transfer.items.map((i) => i.assetId));
      const result = await tx.assetTransfer.updateMany({
        where: { id: transfer.id, status: transfer.status },
        data: {
          status: "CANCELLED",
          approvalToken: null,
          approvalTokenExpiresAt: null,
          itApprovalToken: null,
          itApprovalTokenExpiresAt: null,
          rejectionNote: managerExpired ? "Tự động huỷ do quá hạn duyệt" : transfer.rejectionNote,
          itRejectionNote: itExpired ? "Tự động huỷ do quá hạn duyệt cấp 2" : transfer.itRejectionNote,
        },
      });
      return result.count === 1;
    }, SERIALIZABLE_TX);
    if (didExpire) expired++;
  }
  return expired;
}

export function canLinkAssetToRequest(
  user: NonNullable<Express.Request["user"]>,
  request: RequestAccessShape,
): boolean {
  if (!isAdminRole(user.role) && !isITRole(user.role)) return false;
  return canViewRequest(user.role, user.id, user.departmentId, request);
}

export function canUseAssetCapability(
  role: unknown,
  capability: "inventory" | "directory" | "transfer-read" | "transfer-write" | "it-approval",
): boolean {
  const normalized = normalizeRole(role);
  const allowed = {
    inventory:        ASSET_INVENTORY_ROLES,
    directory:        ASSET_DIRECTORY_ROLES,
    "transfer-read":  ASSET_TRANSFER_READ_ROLES,
    "transfer-write": ASSET_TRANSFER_WRITE_ROLES,
    "it-approval":    ASSET_IT_APPROVAL_ROLES,
  }[capability];
  return (allowed as readonly string[]).includes(normalized);
}

export function canViewAssetGraphScope(role: unknown, scopedOrgId: string | null, assetScopeIds: Array<string | null | undefined>): boolean {
  if (isAdminRole(role)) return true;
  if (!isITRole(role)) return false;
  if (!scopedOrgId) return false;
  return assetScopeIds.some((id) => id === scopedOrgId);
}

const createAssetSchema = z.object({
  assetTag:      z.string().min(1).max(50).trim(),
  name:          z.string().min(1).max(200).trim(),
  category:      z.enum(["HARDWARE", "SOFTWARE", "LICENSE", "OTHER"]),
  type:          z.string().max(100).trim().optional().default(""),
  serialNumber:  z.string().max(100).trim().optional(),
  rfidTag:       z.string().max(100).trim().optional(),
  locationId:    z.string().optional(),
  locationAddress: z.string().optional(),
  status:        z.enum(["IN_STOCK", "IN_USE", "MAINTENANCE", "RETIRED", "DISPOSED"]).default("IN_STOCK"),
  assignedToId:  z.string().cuid().nullable().optional(),
  assignedDeptId: z.string().cuid().nullable().optional(),
  purchaseDate:  z.string().datetime().optional(),
  warrantyUntil: z.string().datetime().optional(),
  cost:          z.number().positive().optional(),
  vendor:        z.string().max(200).trim().optional(),
  metadata:      z.record(z.string(), z.unknown()).optional(),
});

const listAssetsSchema = z.object({
  page:     z.coerce.number().int().min(1).default(1),
  limit:    z.coerce.number().int().min(1).max(100).default(20),
  category: z.string().optional(),
  status:   z.string().optional(),
  locationId: z.string().optional(),
  assignedToId:   z.string().optional(),
  assignedDeptId: z.string().optional(),
  q:        z.string().optional(),
});

// GET /api/assets
assetsRouter.get("/", requireRole(...ASSET_INVENTORY_ROLES), async (req, res) => {
  try {
    const parsed = listAssetsSchema.safeParse(req.query);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
    const { page, limit, category, status, locationId, assignedToId, assignedDeptId, q } = parsed.data;

    const where: Record<string, unknown> = {};
    if (req.user!.role === "DEPT_ADMIN") {
      const scopedLocationId = await actorAssetLocationId(req.user!);
      if (!scopedLocationId) return res.status(403).json({ error: "Chưa gán công trường cho tài khoản" });
      if (locationId && locationId !== scopedLocationId) return res.status(403).json({ error: "Forbidden" });
      where.locationId = scopedLocationId;
    }
    if (category)   where.category   = category;
    if (status)     where.status     = status;
    if (locationId && req.user!.role !== "DEPT_ADMIN") where.locationId = locationId;
    if (assignedToId)   where.assignedToId   = assignedToId;
    if (assignedDeptId) where.assignedDeptId = assignedDeptId;
    if (q) {
      where.OR = [
        { name:      { contains: q, mode: "insensitive" } },
        { assetTag:  { contains: q, mode: "insensitive" } },
        { rfidTag:   { contains: q, mode: "insensitive" } },
        { type:      { contains: q, mode: "insensitive" } },
        { vendor:    { contains: q, mode: "insensitive" } },
        { serialNumber: { contains: q, mode: "insensitive" } },
      ];
    }

    const [total, assets] = await Promise.all([
      prisma.asset.count({ where }),
      prisma.asset.findMany({
        where,
        include: {
          assignedTo:   { select: { id: true, name: true, email: true } },
          assignedDept: { select: { id: true, displayName: true } },
          location:     { select: { id: true, name: true, type: true } },
        },
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);

    res.json({ data: assets, total, page, limit });
  } catch (err) {
    handleError(err, res, req);
  }
});

// NOTE: GET /:id is registered at the END of this file to avoid shadowing static sub-routes.

// POST /api/assets  — ADMIN only
assetsRouter.post("/", requireRole("ADMIN"), async (req, res) => {
  try {
    const body = createAssetSchema.safeParse(req.body);
    if (!body.success) return res.status(400).json({ error: body.error.flatten() });

    const { purchaseDate, warrantyUntil, assignedToId, assignedDeptId, metadata, locationAddress, ...rest } = body.data;

    const createData: Prisma.AssetUncheckedCreateInput = {
      ...rest,
      assignedToId:   assignedToId   ?? undefined,
      assignedDeptId: assignedDeptId ?? undefined,
      purchaseDate:   purchaseDate   ? new Date(purchaseDate)  : undefined,
      warrantyUntil:  warrantyUntil  ? new Date(warrantyUntil) : undefined,
      metadata:       metadata == null ? undefined : metadata as Prisma.InputJsonValue,
    };

    const asset = await prisma.$transaction(async (tx) => {
      if (createData.locationId && locationAddress) {
        const newAddr = String(locationAddress).trim();
        if (newAddr) {
          const updatedLocation = await tx.assetLocation.updateMany({
            where: { id: createData.locationId },
            data: { address: newAddr },
          });
          if (updatedLocation.count !== 1) throw new AppError("Vị trí tài sản không tồn tại", 400);
        }
      }

      return tx.asset.create({
        data: createData,
        include: {
          assignedTo:   { select: { id: true, name: true } },
          assignedDept: { select: { id: true, displayName: true } },
        },
      });
    });
    res.status(201).json(asset);
  } catch (err) {
    handleError(err, res, req);
  }
});

// PATCH /api/assets/:id  — ADMIN only
assetsRouter.patch("/:id", requireRole("ADMIN"), async (req, res) => {
  try {
    const body = createAssetSchema.partial().safeParse(req.body);
    if (!body.success) return res.status(400).json({ error: body.error.flatten() });

    const { purchaseDate, warrantyUntil, assignedToId, assignedDeptId, metadata, locationAddress, ...rest } = body.data;

    const updateData: Prisma.AssetUncheckedUpdateInput = {
      ...rest,
      assignedToId:   assignedToId   !== undefined ? assignedToId   : undefined,
      assignedDeptId: assignedDeptId !== undefined ? assignedDeptId : undefined,
      purchaseDate:   purchaseDate   ? new Date(purchaseDate)  : undefined,
      warrantyUntil:  warrantyUntil  ? new Date(warrantyUntil) : undefined,
      metadata:       metadata === undefined
        ? undefined
        : metadata === null
        ? Prisma.DbNull as unknown as Prisma.InputJsonValue
        : metadata as Prisma.InputJsonValue,
    };

    const asset = await prisma.$transaction(async (tx) => {
      const targetLocId = updateData.locationId !== undefined ? (updateData.locationId as string | null) : null;
      if (targetLocId && locationAddress) {
        const newAddr = String(locationAddress).trim();
        if (newAddr) {
          const updatedLocation = await tx.assetLocation.updateMany({
            where: { id: targetLocId },
            data: { address: newAddr },
          });
          if (updatedLocation.count !== 1) throw new AppError("Vị trí tài sản không tồn tại", 400);
        }
      } else if (locationAddress) {
        const existingAsset = await tx.asset.findUnique({
          where: { id: req.params.id },
          select: { locationId: true }
        });
        if (existingAsset?.locationId) {
          const newAddr = String(locationAddress).trim();
          if (newAddr) {
            const updatedLocation = await tx.assetLocation.updateMany({
              where: { id: existingAsset.locationId },
              data: { address: newAddr },
            });
            if (updatedLocation.count !== 1) throw new AppError("Vị trí tài sản không tồn tại", 400);
          }
        }
      }

      return tx.asset.update({
        where: { id: req.params.id },
        data:  updateData,
        include: {
          assignedTo:   { select: { id: true, name: true } },
          assignedDept: { select: { id: true, displayName: true } },
        },
      });
    });
    res.json(asset);
  } catch (err) {
    handleError(err, res, req);
  }
});

// POST /api/assets/:id/assign  — assign to user or dept
assetsRouter.post("/:id/assign", requireRole("ADMIN"), async (req, res) => {
  try {
    const schema = z.object({
      assignedToId:   z.string().cuid().nullable().optional(),
      assignedDeptId: z.string().cuid().nullable().optional(),
    });
    const body = schema.safeParse(req.body);
    if (!body.success) return res.status(400).json({ error: body.error.flatten() });

    if (body.data.assignedToId === undefined && body.data.assignedDeptId === undefined) {
      return res.status(400).json({ error: "Provide at least one of assignedToId or assignedDeptId (use null to unassign)" });
    }
    if (body.data.assignedToId && body.data.assignedDeptId) {
      return res.status(400).json({ error: "Cannot assign to both a user and a department simultaneously" });
    }
    const assignedToId = body.data.assignedToId ?? null;
    const assignedDeptId = body.data.assignedDeptId ?? null;
    const nextStatus = assignedToId || assignedDeptId ? "IN_USE" : "IN_STOCK";

    const asset = await prisma.asset.update({
      where: { id: req.params.id },
      data:  {
        assignedToId,
        assignedDeptId,
        status: nextStatus,
      },
      include: { assignedTo: { select: { id: true, name: true } } },
    });
    res.json(asset);
  } catch (err) {
    handleError(err, res, req);
  }
});

// POST /api/assets/:id/link-request
assetsRouter.post("/:id/link-request", requireRole(...ASSET_DIRECTORY_ROLES), async (req, res) => {
  try {
    const linkSchema = z.object({ requestId: z.string().cuid() });
    const linkBody = linkSchema.safeParse(req.body);
    if (!linkBody.success) return res.status(400).json({ error: linkBody.error.flatten() });
    const { requestId } = linkBody.data;

    const request = await prisma.request.findUnique({
      where:  { id: requestId },
      select: { requesterId: true, assigneeId: true, departmentId: true },
    });
    if (!request) throw new AppError("Request not found", 404);
    if (!canLinkAssetToRequest(req.user!, request)) throw new AppError("Forbidden", 403);

    const link = await prisma.assetRequest.upsert({
      where:  { assetId_requestId: { assetId: req.params.id, requestId } },
      create: { assetId: req.params.id, requestId },
      update: {},
    });
    res.status(201).json(link);
  } catch (err) {
    handleError(err, res, req);
  }
});

// DELETE /api/assets/:id  — ADMIN only
assetsRouter.delete("/:id", requireRole("ADMIN"), async (req, res) => {
  try {
    await prisma.asset.delete({ where: { id: req.params.id } });
    res.status(204).send();
  } catch (err) {
    handleError(err, res, req);
  }
});

// ─── Locations ────────────────────────────────────────────────────────────────

const locationSchema = z.object({
  name:    z.string().min(1).max(200).trim(),
  type:    z.enum(["CONSTRUCTION_SITE", "OFFICE", "WAREHOUSE"]),
  address: z.string().max(500).trim().optional(),
  orgId:   z.string().optional(),
});

// GET /api/assets/locations
assetsRouter.get("/locations", requireRole(...ASSET_INVENTORY_ROLES), async (req, res) => {
  try {
    let locations = await prisma.assetLocation.findMany({
      include: { _count: { select: { assets: true } } },
      orderBy: { name: "asc" },
    });

    if (locations.length === 0) {
      await prisma.$transaction(async (tx) => {
        const lock = await tx.$queryRaw<Array<{ locked: boolean }>>`SELECT pg_try_advisory_xact_lock(hashtext('asset_locations_seed')) AS locked`;
        if (!lock[0]?.locked) return;
        const existing = await tx.assetLocation.count();
        if (existing > 0) return;
        const orgs = await tx.assetOrg.findMany({
          where: {
            OR: [
              { businessUnit: null },
              { businessUnit: { not: "UNC" } },
            ],
          },
        });
        for (const org of orgs) {
          await tx.assetLocation.upsert({
            where:  { id: org.id },
            create: { id: org.id, name: org.name, type: org.dept ? "OFFICE" : "CONSTRUCTION_SITE", address: org.address ?? undefined, orgId: org.id },
            update: { name: org.name, type: org.dept ? "OFFICE" : "CONSTRUCTION_SITE", address: org.address ?? undefined },
          });
        }
      });
      locations = await prisma.assetLocation.findMany({
        include: { _count: { select: { assets: true } } },
        orderBy: { name: "asc" },
      });
    }

    const orgs = await prisma.assetOrg.findMany({
      select: { id: true, businessUnit: true },
    });
    const orgMap = new Map(orgs.map((o) => [o.id, o.businessUnit]));

    const mappedLocations = locations.map((loc) => ({
      ...loc,
      businessUnit: loc.orgId ? (orgMap.get(loc.orgId) ?? "CTD") : "CTD",
    }));

    res.json({ data: mappedLocations });
  } catch (err) { handleError(err, res, req); }
});

// POST /api/assets/locations — ADMIN only
assetsRouter.post("/locations", requireRole("ADMIN"), async (req, res) => {
  try {
    const body = locationSchema.safeParse(req.body);
    if (!body.success) return res.status(400).json({ error: body.error.flatten() });
    const loc = await prisma.assetLocation.create({ data: body.data });
    res.status(201).json(loc);
  } catch (err) { handleError(err, res, req); }
});

// PATCH /api/assets/locations/:id — ADMIN only
assetsRouter.patch("/locations/:id", requireRole("ADMIN"), async (req, res) => {
  try {
    const body = locationSchema.partial().safeParse(req.body);
    if (!body.success) return res.status(400).json({ error: body.error.flatten() });
    const loc = await prisma.assetLocation.update({ where: { id: req.params.id }, data: body.data });
    res.json(loc);
  } catch (err) { handleError(err, res, req); }
});

// DELETE /api/assets/locations/:id — ADMIN only
assetsRouter.delete("/locations/:id", requireRole("ADMIN"), async (req, res) => {
  try {
    await prisma.assetLocation.delete({ where: { id: req.params.id } });
    res.status(204).send();
  } catch (err) { handleError(err, res, req); }
});

// ─── Employees (read-only, from PA sync) ─────────────────────────────────────

// ── Classification helpers ────────────────────────────────────────────────────
type OrgNode = { id: string; name: string; parentId: string | null; dept: boolean };
type OrgMap  = Map<string, OrgNode>;

function buildOrgMap(orgs: OrgNode[]): OrgMap {
  return new Map(orgs.map(o => [o.id, o]));
}

function normalizeText(v?: string | null): string {
  return (v ?? "")
    .normalize("NFD").replace(/\p{Diacritic}/gu, "")
    .toLowerCase().replace(/\s+/g, " ").trim();
}

function isBUNode(name?: string | null): boolean {
  const v = (name ?? "").trim().toUpperCase();
  if (!v.startsWith("BU")) return false;
  return /^[0-9]/.test(v.slice(2).trim());
}

function isMatBao(code?: string | null, department?: string | null, orgStructureId?: string | null, orgMap?: OrgMap): boolean {
  const c = (code ?? "").trim().toUpperCase();
  if (c.startsWith("S") || c.startsWith("MB")) return true;
  if (normalizeText(department).includes("mat bao") || normalizeText(department).includes("matbao")) return true;
  if (orgStructureId && orgMap) {
    let cur: string | null = orgStructureId;
    for (let i = 0; i < 20; i++) {
      if (!cur) break;
      const node = orgMap.get(cur);
      if (!node) break;
      if (normalizeText(node.name).includes("mat bao") || normalizeText(node.name).includes("matbao")) return true;
      cur = node.parentId;
    }
  }
  return false;
}

function resolveWorkBlock(orgStructureId?: string | null, orgMap?: OrgMap): "van_phong" | "cong_truong" {
  if (!orgStructureId || !orgMap) return "van_phong";
  let cur: string | null = orgStructureId;
  for (let i = 0; i < 20; i++) {
    if (!cur) break;
    const node = orgMap.get(cur);
    if (!node) break;
    if (isBUNode(node.name)) return "cong_truong";
    cur = node.parentId;
  }
  return "van_phong";
}

function classifyEmployee(emp: { code?: string | null; department?: string | null; orgStructureId?: string | null }, orgMap: OrgMap) {
  const matBao    = isMatBao(emp.code, emp.department, emp.orgStructureId, orgMap);
  const workBlock = matBao ? "cong_truong" : resolveWorkBlock(emp.orgStructureId, orgMap);
  return { workBlock } as const;
}

// GET /api/assets/employees?q=&orgStructureId=&status=active|quit|probation&workBlock=van_phong|cong_truong&company=CTD|UNC&page=&limit=
const listEmployeesSchema = z.object({
  q:              z.string().optional(),
  orgStructureId: z.string().min(1).max(100).optional(),
  status:         z.enum(["active", "quit", "probation"]).optional(),
  workBlock:      z.enum(["van_phong", "cong_truong"]).optional(),
  company:        z.enum(["CTD", "UNC"]).optional(),
  page:           z.coerce.number().int().min(1).default(1),
  limit:          z.coerce.number().int().min(1).max(200).default(50),
});

assetsRouter.get("/employees", requireRole(...ASSET_DIRECTORY_ROLES), async (req, res) => {
  try {
    const parsed = listEmployeesSchema.safeParse(req.query);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
    const { q, orgStructureId, status, workBlock: wbFilter, company, page: pg, limit: lm } = parsed.data;

    const and: Record<string, unknown>[] = [];
    if (orgStructureId) and.push({ orgStructureId });
    if (q) {
      and.push({ OR: [
        { name:          { contains: q, mode: "insensitive" } },
        { businessEmail: { contains: q, mode: "insensitive" } },
        { department:    { contains: q, mode: "insensitive" } },
      ]});
    }
    if (status === "active") {
      const today = new Date(); today.setHours(0, 0, 0, 0);
      and.push({ OR: [{ dateQuit: null }, { dateQuit: { gt: today } }] });
    } else if (status === "quit") {
      const today = new Date(); today.setHours(0, 0, 0, 0);
      and.push({ dateQuit: { not: null, lte: today } });
    } else if (status === "probation") {
      const today = new Date(); today.setHours(0, 0, 0, 0);
      and.push({ OR: [{ dateQuit: null }, { dateQuit: { gt: today } }] });
      and.push({ OR: [{ officialDate: null }, { officialDate: { gt: today } }] });
    }

    if (company === "UNC") {
      and.push({
        OR: [
          { businessUnit: { contains: "UNC", mode: "insensitive" } },
          { businessUnit: { contains: "UNI", mode: "insensitive" } },
        ]
      });
    } else if (company === "CTD") {
      and.push({
        businessUnit: { equals: "CTD", mode: "insensitive" }
      });
    }

    const where = and.length > 0 ? { AND: and } : {};

    // Load all orgs once for classification (small table, ~hundreds of rows)
    const [allOrgs, employees] = await Promise.all([
      prisma.assetOrg.findMany({ select: { id: true, name: true, parentId: true, dept: true } }),
      prisma.assetEmployee.findMany({
        where,
        orderBy: { name: "asc" },
      }),
    ]);

    const orgMap = buildOrgMap(allOrgs);
    let enriched = employees.map(e => ({ ...e, ...classifyEmployee(e, orgMap) }));

    // Post-filter by workBlock (cannot do in DB without stored field)
    if (wbFilter) {
      enriched = enriched.filter(e => e.workBlock === wbFilter);
    }

    const total = enriched.length;
    const paginated = enriched.slice((pg - 1) * lm, pg * lm);

    res.json({ data: paginated, total, page: pg, limit: lm });
  } catch (err) { handleError(err, res, req); }
});

// GET /api/assets/employees/history/:idNumber — all stints for same person (by CCCD)
assetsRouter.get("/employees/history/:idNumber", requireRole(...ASSET_DIRECTORY_ROLES), async (req, res) => {
  try {
    const { idNumber } = req.params;
    const stints = await prisma.assetEmployee.findMany({
      where: { idNumber },
      orderBy: { dateEmployment: "desc" },
    });
    // Enrich each stint with dept flag + workBlock/quotaGroup from org tree
    const allOrgs = await prisma.assetOrg.findMany({ select: { id: true, name: true, parentId: true, dept: true } });
    const orgMap = buildOrgMap(allOrgs);
    const deptMap = new Map(allOrgs.map(o => [o.id, o.dept]));
    const enriched = stints.map(s => ({
      ...s,
      isDept: s.orgStructureId ? (deptMap.get(s.orgStructureId) ?? null) : null,
      ...classifyEmployee(s, orgMap),
    }));
    res.json({ idNumber, stints: enriched });
  } catch (err) { handleError(err, res, req); }
});

// ─── Org Tree ─────────────────────────────────────────────────────────────────

// GET /api/assets/orgs
assetsRouter.get("/orgs", requireRole(...ASSET_DIRECTORY_ROLES), async (req, res) => {
  try {
    const orgs = await prisma.assetOrg.findMany({ orderBy: { name: "asc" } });
    const departments = orgs.filter((o) => o.dept);
    const sites = orgs.filter((o) => !o.dept);

    const regionOf = (o: typeof sites[0]) => {
      const code = (o.costCenterCode ?? "").toUpperCase();
      if (code.startsWith("CS") || code.startsWith("CN") ) return code.startsWith("CS") ? "Miền Nam" : "Miền Bắc";
      if (code.startsWith("CC")) return "Miền Trung";
      return "Khác";
    };

    const sitesByRegion: Record<string, typeof sites> = {};
    for (const s of sites) {
      const r = regionOf(s);
      (sitesByRegion[r] ??= []).push(s);
    }

    res.json({ departments, sitesByRegion });
  } catch (err) { handleError(err, res, req); }
});

// ─── Transfers ───────────────────────────────────────────────────────────────

const createTransferSchema = z.object({
  originId:      z.string().min(1).max(100),
  destinationId: z.string().min(1).max(100),
  assetIds:      z.array(z.string().cuid()).min(1).refine((ids) => new Set(ids).size === ids.length, "assetIds không được trùng"),
  notes:         z.string().max(1000).optional(),
  contactPerson: z.string().max(200).optional(),
});

const listTransferSchema = z.object({
  page:   z.coerce.number().int().min(1).default(1),
  limit:  z.coerce.number().int().min(1).max(100).default(20),
  status: z.string().optional(),
  q:      z.string().optional(),
});

const approvalEmailSchema = z.object({
  email: z.string().trim().email().transform((v) => v.toLowerCase()),
});
const approvalRejectSchema = approvalEmailSchema.extend({
  note: z.string().min(1).max(500).trim(),
});

export function stripApprovalSecrets<T extends Record<string, unknown> | null>(transfer: T): T {
  if (!transfer) return transfer;
  const {
    approvalToken: _approvalToken,
    itApprovalToken: _itApprovalToken,
    approvalTokenExpiresAt: _approvalTokenExpiresAt,
    itApprovalTokenExpiresAt: _itApprovalTokenExpiresAt,
    managerEmail: _managerEmail,
    ...safe
  } = transfer;
  return safe as T;
}

export function isExpectedManagerEmail(transfer: { managerEmail?: string | null }, email: string): boolean {
  return !!transfer.managerEmail && transfer.managerEmail.toLowerCase() === email;
}

type SupervisorApprovalRecipient = {
  email: string;
  name?: string;
};

function supervisorApprovalRecipient(
  supervisor: RequesterEmployeeChain["directSupervisor"] | RequesterEmployeeChain["seniorManager"],
): SupervisorApprovalRecipient | null {
  const email = supervisor?.user?.email ?? supervisor?.businessEmail ?? null;
  if (!email) return null;
  return { email, name: supervisor?.user?.name ?? email };
}

function sameEmail(left: string | null | undefined, right: string | null | undefined): boolean {
  return !!left && !!right && left.toLowerCase() === right.toLowerCase();
}

async function seniorManagerApprovalRecipient(createdById: string): Promise<SupervisorApprovalRecipient | null> {
  const chain = await resolveRequesterEmployeeChain(createdById);
  return supervisorApprovalRecipient(chain.seniorManager);
}

export function isExpectedSeniorManagerEmail(seniorManager: SupervisorApprovalRecipient | null, email: string): boolean {
  return sameEmail(seniorManager?.email, email);
}

// GET /api/assets/transfers
assetsRouter.get("/transfers", requireRole(...ASSET_TRANSFER_READ_ROLES), async (req, res) => {
  try {
    await expireStaleAssetTransfers();
    const parsed = listTransferSchema.safeParse(req.query);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
    const { page, limit, status, q } = parsed.data;

    const where: Record<string, unknown> = {};
    if (req.user!.role === "DEPT_ADMIN" || req.user!.role === "SECURITY") {
      const scopedLocationId = await actorAssetLocationId(req.user!);
      if (!scopedLocationId) return res.status(403).json({ error: "Chưa gán công trường cho tài khoản" });
      where.OR = [{ originId: scopedLocationId }, { destinationId: scopedLocationId }];
    }
    if (status) where.status = status;
    if (q) where.requestNumber = { contains: q, mode: "insensitive" };

    const [total, transfers] = await Promise.all([
      prisma.assetTransfer.count({ where }),
      prisma.assetTransfer.findMany({
        where,
        include: {
          origin:      { select: { id: true, name: true, type: true } },
          destination: { select: { id: true, name: true, type: true } },
          createdBy:   { select: { id: true, name: true } },
          exportGuard: { select: { id: true, name: true } },
          importGuard: { select: { id: true, name: true } },
          items: {
            include: { asset: { select: { id: true, assetTag: true, name: true, rfidTag: true } } },
          },
        },
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);
    res.json({ data: transfers, total, page, limit });
  } catch (err) { handleError(err, res, req); }
});

// POST /api/assets/transfers — AGENT/DEPT_ADMIN/ADMIN
assetsRouter.post("/transfers", requireRole(...ASSET_TRANSFER_WRITE_ROLES), async (req, res) => {
  try {
    await expireStaleAssetTransfers();
    const body = createTransferSchema.safeParse(req.body);
    if (!body.success) return res.status(400).json({ error: body.error.flatten() });
    const { originId, destinationId, assetIds, notes, contactPerson } = body.data;
    if (originId === destinationId) return res.status(400).json({ error: "Điểm xuất và điểm nhập phải khác nhau" });
    const actorId = req.user!.id;
    if (req.user!.role === "DEPT_ADMIN") {
      const scopedLocationId = await actorAssetLocationId(req.user!);
      if (!scopedLocationId) return res.status(403).json({ error: "Chưa gán công trường cho tài khoản" });
      if (originId !== scopedLocationId) return res.status(403).json({ error: "Thư ký chỉ được tạo phiếu xuất từ công trường của mình" });
    }

    // Check PA supervisor chain: directSupervisorId -> step 1, seniorManagerId -> step 2.
    const [creator, employeeChain] = await Promise.all([
      prisma.user.findUnique({ where: { id: actorId }, select: { name: true } }),
      resolveRequesterEmployeeChain(actorId),
    ]);
    const directSupervisor = supervisorApprovalRecipient(employeeChain.directSupervisor);
    const managerEmail = directSupervisor?.email ?? null;
    const managerName  = directSupervisor?.name  ?? null;
    const needsApproval = !!managerEmail;

    const approvalToken = needsApproval ? randomUUID() : null;
    const approvalTokenExpiresAt = approvalToken ? tokenExpiresAt() : null;
    const initialStatus = needsApproval ? "PENDING_APPROVAL" : "PENDING_EXPORT";
    const base = (process.env.FRONTEND_URL ?? "http://localhost:3003").replace(/\/$/, "");

    const transfer = await prisma.$transaction(async (tx) => {
          const requestNumber = await nextTransferRequestNumber(tx);
          const lockedAssets = await tx.asset.updateMany({
            where: { id: { in: assetIds }, status: "IN_STOCK", locationId: originId },
            data:  { status: "IN_TRANSIT" },
          });
          if (lockedAssets.count !== assetIds.length) {
            throw new AppError("Một hoặc nhiều tài sản không còn ở điểm xuất hoặc không sẵn sàng chuyển", 409);
          }

          const t = await tx.assetTransfer.create({
            data: {
              requestNumber,
              originId,
              destinationId,
              createdById:  actorId,
              notes,
              contactPerson,
              status:        initialStatus,
              approvalToken: approvalToken ?? undefined,
              approvalTokenExpiresAt: approvalTokenExpiresAt ?? undefined,
              managerEmail:  managerEmail  ?? undefined,
              managerName:   managerName   ?? undefined,
              items: {
                create: assetIds.map((assetId) => ({ assetId, status: "PENDING" })),
              },
            },
            include: {
              origin:      { select: { id: true, name: true } },
              destination: { select: { id: true, name: true } },
              items: { include: { asset: { select: { id: true, assetTag: true, name: true } } } },
            },
          });
          if (needsApproval && approvalToken && managerEmail) {
            const viewUrl    = `${base}/asset-approval/${approvalToken}`;
            const approveUrl = `${base}/asset-approval/${approvalToken}`;
            const rejectUrl  = `${base}/asset-approval/${approvalToken}?action=reject`;
            await enqueueAssetNotification(tx, "ASSET_MANAGER_APPROVAL", {
              to:             managerEmail,
              managerName:    managerName ?? undefined,
              creatorName:    creator?.name ?? "Nhân viên",
              requestNumber:  t.requestNumber,
              origin:         t.origin.name,
              destination:    t.destination.name,
              equipmentCount: assetIds.length,
              notes,
              approveUrl,
              rejectUrl,
              viewUrl,
            });
          }
          return t;
    });

    kickAssetNotificationOutbox();

    res.status(201).json(transfer);
  } catch (err) { handleError(err, res, req); }
});

// POST /api/assets/transfers/:id/export — confirm export via RFID
assetsRouter.post("/transfers/:id/export", requireRole("SECURITY", "ADMIN"), async (req, res) => {
  try {
    const bodyParsed = z.object({
      scannedItemIds: z.array(z.string()).min(1).refine((ids) => new Set(ids).size === ids.length, "scannedItemIds không được trùng"),
    }).safeParse(req.body);
    if (!bodyParsed.success) return void res.status(400).json({ error: "scannedItemIds phải là mảng string và có ít nhất 1 item" });
    const { scannedItemIds } = bodyParsed.data;
    const guardId = req.user!.id;

    const transfer = await prisma.assetTransfer.findUnique({
      where:   { id: req.params.id },
      include: { items: { select: { id: true } }, createdBy: { select: { name: true, email: true } } },
    });
    if (!transfer)               return res.status(404).json({ error: "Transfer not found" });
    if (transfer.status !== "PENDING_EXPORT") return res.status(400).json({ error: "Transfer is not in PENDING_EXPORT state" });
    if (transfer.items.length === 0) return res.status(400).json({ error: "Phiếu không có thiết bị nào" });
    if (req.user!.role === "SECURITY") {
      const scopedLocationId = await actorAssetLocationId(req.user!);
      if (!scopedLocationId || transfer.originId !== scopedLocationId) return res.status(403).json({ error: "Forbidden" });
    }

    const validItemIds = new Set(transfer.items.map((i) => i.id));
    if (scannedItemIds.length !== transfer.items.length) {
      return res.status(400).json({ error: "Vui lòng quét đủ tất cả thiết bị trong phiếu" });
    }
    if (scannedItemIds.length) {
      const invalid = scannedItemIds.filter((id) => !validItemIds.has(id));
      if (invalid.length) return res.status(400).json({ error: `Mã item không thuộc phiếu này: ${invalid.slice(0, 3).join(", ")}` });
    }
    const itemIds = scannedItemIds;
    const guard   = await prisma.user.findUnique({ where: { id: guardId }, select: { name: true } });
    const now     = new Date();

    const updated = await prisma.$transaction(async (tx) => {
      const { count } = await tx.assetTransferItem.updateMany({
        where: { id: { in: itemIds }, transferId: req.params.id },
        data:  { status: "SCANNED_EXPORT", scannedAtExport: now },
      });
      if (count !== itemIds.length) throw new AppError("Một hoặc nhiều item đã thay đổi trong lúc xác nhận xuất kho", 409);
      const statusUpdate = await tx.assetTransfer.updateMany({
        where: { id: req.params.id, status: "PENDING_EXPORT" },
        data:  { status: "PENDING_IMPORT", exportGuardId: guardId, exportConfirmedAt: now },
      });
      if (statusUpdate.count !== 1) throw new AppError("Transfer is not in PENDING_EXPORT state", 409);
      const next = await tx.assetTransfer.findUnique({
        where: { id: req.params.id },
        include: {
          origin:      { select: { id: true, name: true } },
          destination: { select: { id: true, name: true } },
          items: { include: { asset: { select: { id: true, assetTag: true, name: true, rfidTag: true } } } },
        },
      });
      if (!next) throw new AppError("Transfer not found", 404);
      return next;
    });

    // Notify creator + all ADMINs (fire-and-forget)
    const admins = await prisma.user.findMany({ where: { role: "ADMIN" }, select: { email: true } });
    const notifyEmails = [...new Set([
      ...(transfer.createdBy?.email ? [transfer.createdBy.email] : []),
      ...admins.map((a) => a.email),
    ])];
    const confirmedAt = now.toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });
    for (const email of notifyEmails) {
      sendExportNotification({
        to:             email,
        requestNumber:  transfer.requestNumber,
        origin:         updated.origin.name,
        destination:    updated.destination.name,
        equipmentCount: itemIds.length,
        guardName:      guard?.name ?? "Bảo vệ",
        confirmedAt,
      }).catch((err) => console.error("[asset-email] export notify failed:", err));
    }

    res.json(updated);
  } catch (err) { handleError(err, res, req); }
});

// POST /api/assets/transfers/:id/import — confirm import via RFID
assetsRouter.post("/transfers/:id/import", requireRole("SECURITY", "ADMIN"), async (req, res) => {
  try {
    const bodyParsed = z.object({
      scannedItemIds: z.array(z.string()).min(1).refine((ids) => new Set(ids).size === ids.length, "scannedItemIds không được trùng"),
    }).safeParse(req.body);
    if (!bodyParsed.success) return void res.status(400).json({ error: "scannedItemIds phải là mảng string và có ít nhất 1 item" });
    const { scannedItemIds } = bodyParsed.data;
    const guardId = req.user!.id;

    const transfer = await prisma.assetTransfer.findUnique({
      where:   { id: req.params.id },
      include: { items: { select: { id: true, assetId: true } }, createdBy: { select: { name: true, email: true } } },
    });
    if (!transfer)               return res.status(404).json({ error: "Transfer not found" });
    if (transfer.status !== "PENDING_IMPORT") return res.status(400).json({ error: "Transfer is not in PENDING_IMPORT state" });
    if (transfer.items.length === 0) return res.status(400).json({ error: "Phiếu không có thiết bị nào" });
    if (req.user!.role === "SECURITY") {
      const scopedLocationId = await actorAssetLocationId(req.user!);
      if (!scopedLocationId || transfer.destinationId !== scopedLocationId) return res.status(403).json({ error: "Forbidden" });
    }

    const validItemIds = new Set(transfer.items.map((i) => i.id));
    if (scannedItemIds.length !== transfer.items.length) {
      return res.status(400).json({ error: "Vui lòng quét đủ tất cả thiết bị trong phiếu" });
    }
    if (scannedItemIds.length) {
      const invalid = scannedItemIds.filter((id) => !validItemIds.has(id));
      if (invalid.length) return res.status(400).json({ error: `Mã item không thuộc phiếu này: ${invalid.slice(0, 3).join(", ")}` });
    }
    const itemIds  = scannedItemIds;
    const scannedSet = new Set(itemIds);
    const assetIds = transfer.items.filter((i) => scannedSet.has(i.id)).map((i) => i.assetId);
    const guard = await prisma.user.findUnique({ where: { id: guardId }, select: { name: true } });
    const now   = new Date();

    const updated = await prisma.$transaction(async (tx) => {
      const { count } = await tx.assetTransferItem.updateMany({
        where: { id: { in: itemIds }, transferId: req.params.id },
        data:  { status: "SCANNED_IMPORT", scannedAtImport: now },
      });
      if (count !== itemIds.length) throw new AppError("Một hoặc nhiều item đã thay đổi trong lúc xác nhận nhập kho", 409);
      const statusUpdate = await tx.assetTransfer.updateMany({
        where: { id: req.params.id, status: "PENDING_IMPORT" },
        data:  { status: "COMPLETED", importGuardId: guardId, importConfirmedAt: now },
      });
      if (statusUpdate.count !== 1) throw new AppError("Transfer is not in PENDING_IMPORT state", 409);
      await tx.asset.updateMany({
        where: { id: { in: assetIds } },
        data:  { status: "IN_STOCK", locationId: transfer.destinationId },
      });
      const next = await tx.assetTransfer.findUnique({
        where: { id: req.params.id },
        include: {
          origin:      { select: { id: true, name: true } },
          destination: { select: { id: true, name: true } },
          items: { include: { asset: { select: { id: true, assetTag: true, name: true, rfidTag: true } } } },
        },
      });
      if (!next) throw new AppError("Transfer not found", 404);
      return next;
    });

    // Notify creator + all ADMINs (fire-and-forget)
    const admins = await prisma.user.findMany({ where: { role: "ADMIN" }, select: { email: true } });
    const notifyEmails = [...new Set([
      ...(transfer.createdBy?.email ? [transfer.createdBy.email] : []),
      ...admins.map((a) => a.email),
    ])];
    const confirmedAt = now.toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });
    for (const email of notifyEmails) {
      sendImportNotification({
        to:             email,
        requestNumber:  transfer.requestNumber,
        origin:         updated.origin.name,
        destination:    updated.destination.name,
        equipmentCount: itemIds.length,
        guardName:      guard?.name ?? "Bảo vệ",
        confirmedAt,
      }).catch((err) => console.error("[asset-email] import notify failed:", err));
    }

    res.json(updated);
  } catch (err) { handleError(err, res, req); }
});

// DELETE /api/assets/transfers/:id — revert assets if in-flight statuses
assetsRouter.delete("/transfers/:id", requireRole("ADMIN"), async (req, res) => {
  try {
    const transfer = await prisma.assetTransfer.findUnique({
      where: { id: req.params.id },
      include: { items: { select: { assetId: true } } },
    });
    if (!transfer) return res.status(404).json({ error: "Transfer not found" });

    const assetIds = transfer.items.map((i) => i.assetId);
    await prisma.$transaction(async (tx) => {
      if (IN_FLIGHT_TRANSFER_STATUSES.includes(transfer.status)) await releaseTransferAssets(tx, transfer.id, transfer.originId, assetIds);
      await tx.assetTransfer.delete({ where: { id: req.params.id } });
    }, SERIALIZABLE_TX);
    res.status(204).send();
  } catch (err) { handleError(err, res, req); }
});

// ─── Approval Routes ─────────────────────────────────────────────────────────
// Manager approval: public token plus recipient-email verifier.
// Level-2 approval reuses the legacy IT token/status fields to avoid a data migration.
// Runtime recipient is resolved from PA seniorManagerId.

// GET /api/assets/transfers/approval/it/:token
assetsRouter.get("/transfers/approval/it/:token", async (req, res) => {
  try {
    await expireStaleAssetTransfers();
    const verifier = approvalEmailSchema.safeParse(req.query);
    if (!verifier.success) return res.json({ requiresVerification: true });
    await consumeApprovalVerifierAttempt(req);
    const transfer = await prisma.assetTransfer.findFirst({
      where: { itApprovalToken: req.params.token, itApprovalTokenExpiresAt: { gt: new Date() } },
      include: {
        origin:      { select: { id: true, name: true } },
        destination: { select: { id: true, name: true } },
        createdBy:   { select: { name: true, email: true } },
        items:       { include: { asset: { select: { id: true, assetTag: true, name: true } } } },
      },
    });
    if (!transfer) return res.status(404).json({ error: "Phiếu không tìm thấy, token không hợp lệ hoặc đã hết hạn" });
    const seniorManager = await seniorManagerApprovalRecipient(transfer.createdById);
    if (!isExpectedSeniorManagerEmail(seniorManager, verifier.data.email)) {
      return res.status(403).json({ error: "Email không khớp người duyệt cấp 2" });
    }
    await clearApprovalVerifierFailures(req);
    res.json({ ...stripApprovalSecrets(transfer), requiresVerification: false });
  } catch (err) { handleError(err, res, req); }
});

// POST /api/assets/transfers/approval/it/:token/approve
assetsRouter.post("/transfers/approval/it/:token/approve", async (req, res) => {
  try {
    await expireStaleAssetTransfers();
    const verifier = approvalEmailSchema.safeParse(req.body);
    if (!verifier.success) return res.status(400).json({ error: "Vui lòng nhập email người duyệt cấp 2 hợp lệ" });
    await consumeApprovalVerifierAttempt(req);
    const transfer = await prisma.assetTransfer.findFirst({
      where:   { itApprovalToken: req.params.token, itApprovalTokenExpiresAt: { gt: new Date() } },
      include: { origin: { select: { name: true } }, destination: { select: { name: true } } },
    });
    if (!transfer) return res.status(404).json({ error: "Token không hợp lệ hoặc đã hết hạn" });
    const seniorManager = await seniorManagerApprovalRecipient(transfer.createdById);
    if (!isExpectedSeniorManagerEmail(seniorManager, verifier.data.email)) {
      return res.status(403).json({ error: "Email không khớp người duyệt cấp 2" });
    }
    await clearApprovalVerifierFailures(req);
    if (transfer.status !== "PENDING_IT_APPROVAL") {
      return res.status(400).json({ error: "Phiếu đã được xử lý" });
    }
    const result = await prisma.assetTransfer.updateMany({
      where: { id: transfer.id, status: "PENDING_IT_APPROVAL", itApprovalToken: req.params.token, itApprovalTokenExpiresAt: { gt: new Date() } },
      data:  { status: "PENDING_EXPORT", itApprovedAt: new Date(), itApprovedBy: seniorManager?.name ?? seniorManager?.email ?? "Quản lý cấp 2", itApprovalToken: null, itApprovalTokenExpiresAt: null },
    });
    if (result.count !== 1) return res.status(409).json({ error: "Phiếu đã được xử lý" });
    const updated = await prisma.assetTransfer.findUnique({ where: { id: transfer.id } });
    res.json({ message: "Đã duyệt phiếu xuất kho. Phiếu sẵn sàng thực hiện.", transfer: stripApprovalSecrets(updated) });
  } catch (err) { handleError(err, res, req); }
});

// POST /api/assets/transfers/approval/it/:token/reject
assetsRouter.post("/transfers/approval/it/:token/reject", async (req, res) => {
  try {
    await expireStaleAssetTransfers();
    const body = approvalRejectSchema.safeParse(req.body);
    if (!body.success) return res.status(400).json({ error: "Vui lòng nhập lý do từ chối (tối đa 500 ký tự)" });
    await consumeApprovalVerifierAttempt(req);

    const transfer = await prisma.assetTransfer.findFirst({
      where:   { itApprovalToken: req.params.token, itApprovalTokenExpiresAt: { gt: new Date() } },
      include: { items: { select: { assetId: true } } },
    });
    if (!transfer) return res.status(404).json({ error: "Token không hợp lệ hoặc đã hết hạn" });
    const seniorManager = await seniorManagerApprovalRecipient(transfer.createdById);
    if (!isExpectedSeniorManagerEmail(seniorManager, body.data.email)) {
      return res.status(403).json({ error: "Email không khớp người duyệt cấp 2" });
    }
    await clearApprovalVerifierFailures(req);
    if (transfer.status !== "PENDING_IT_APPROVAL") {
      return res.status(400).json({ error: "Phiếu đã được xử lý" });
    }
    await prisma.$transaction(async (tx) => {
      const result = await tx.assetTransfer.updateMany({
        where: { id: transfer.id, status: "PENDING_IT_APPROVAL", itApprovalToken: req.params.token, itApprovalTokenExpiresAt: { gt: new Date() } },
        data:  { status: "CANCELLED", itRejectedAt: new Date(), itRejectedBy: seniorManager?.name ?? seniorManager?.email ?? "Quản lý cấp 2", itRejectionNote: body.data.note, itApprovalToken: null, itApprovalTokenExpiresAt: null },
      });
      if (result.count !== 1) throw new AppError("Phiếu đã được xử lý", 409);
      await releaseTransferAssets(tx, transfer.id, transfer.originId, transfer.items.map((i) => i.assetId));
    }, SERIALIZABLE_TX);
    res.json({ message: "Đã từ chối phiếu xuất kho." });
  } catch (err) { handleError(err, res, req); }
});

// GET /api/assets/transfers/approval/:token — manager view
assetsRouter.get("/transfers/approval/:token", async (req, res) => {
  try {
    await expireStaleAssetTransfers();
    const verifier = approvalEmailSchema.safeParse(req.query);
    if (!verifier.success) return res.json({ requiresVerification: true });
    await consumeApprovalVerifierAttempt(req);
    const transfer = await prisma.assetTransfer.findFirst({
      where: { approvalToken: req.params.token, approvalTokenExpiresAt: { gt: new Date() } },
      include: {
        origin:      { select: { id: true, name: true } },
        destination: { select: { id: true, name: true } },
        createdBy:   { select: { name: true, email: true } },
        items:       { include: { asset: { select: { id: true, assetTag: true, name: true } } } },
      },
    });
    if (!transfer) return res.status(404).json({ error: "Phiếu không tìm thấy, token không hợp lệ hoặc đã hết hạn" });
    if (!isExpectedManagerEmail(transfer, verifier.data.email)) {
      return res.status(403).json({ error: "Email không khớp người duyệt phiếu" });
    }
    await clearApprovalVerifierFailures(req);
    res.json({ ...stripApprovalSecrets(transfer), requiresVerification: false });
  } catch (err) { handleError(err, res, req); }
});

// POST /api/assets/transfers/approval/:token/approve — manager approves
assetsRouter.post("/transfers/approval/:token/approve", async (req, res) => {
  try {
    await expireStaleAssetTransfers();
    const verifier = approvalEmailSchema.safeParse(req.body);
    if (!verifier.success) return res.status(400).json({ error: "Vui lòng nhập email người duyệt hợp lệ" });
    await consumeApprovalVerifierAttempt(req);
    const transfer = await prisma.assetTransfer.findFirst({
      where:   { approvalToken: req.params.token, approvalTokenExpiresAt: { gt: new Date() } },
      include: {
        origin:      { select: { name: true } },
        destination: { select: { name: true } },
        createdBy:   { select: { name: true } },
        items:       { select: { assetId: true } },
      },
    });
    if (!transfer) return res.status(404).json({ error: "Token không hợp lệ hoặc đã hết hạn" });
    if (!isExpectedManagerEmail(transfer, verifier.data.email)) {
      return res.status(403).json({ error: "Email không khớp người duyệt phiếu" });
    }
    await clearApprovalVerifierFailures(req);
    if (transfer.status !== "PENDING_APPROVAL") {
      return res.status(400).json({ error: "Phiếu đã được xử lý" });
    }

    const seniorManager = await seniorManagerApprovalRecipient(transfer.createdById);
    const needsSeniorManagerApproval = !!seniorManager?.email && !sameEmail(seniorManager.email, transfer.managerEmail);
    const itApprovalToken = needsSeniorManagerApproval ? randomUUID() : null;
    const itApprovalTokenExpiresAt = needsSeniorManagerApproval ? tokenExpiresAt() : null;
    const base = (process.env.FRONTEND_URL ?? "http://localhost:3003").replace(/\/$/, "");
    const updated = await prisma.$transaction(async (tx) => {
      const result = await tx.assetTransfer.updateMany({
        where: { id: transfer.id, status: "PENDING_APPROVAL", approvalToken: req.params.token, approvalTokenExpiresAt: { gt: new Date() } },
        data:  {
          status:          needsSeniorManagerApproval ? "PENDING_IT_APPROVAL" : "PENDING_EXPORT",
          approvedAt:      new Date(),
          approvedBy:      transfer.managerEmail ?? "Manager",
          approvalToken:   null,
          approvalTokenExpiresAt: null,
          itApprovalToken,
          itApprovalTokenExpiresAt,
        },
      });
      if (result.count !== 1) throw new AppError("Phiếu đã được xử lý", 409);
      if (needsSeniorManagerApproval && seniorManager && itApprovalToken) {
        await enqueueAssetNotification(tx, "ASSET_IT_APPROVAL", {
          to:             seniorManager.email,
          itName:         seniorManager.name,
          managerName:    transfer.managerName ?? transfer.managerEmail ?? "Manager",
          requestNumber:  transfer.requestNumber,
          origin:         transfer.origin.name,
          destination:    transfer.destination.name,
          equipmentCount: transfer.items.length,
          notes:          transfer.notes ?? undefined,
          approveUrl:     `${base}/asset-approval/it/${itApprovalToken}`,
          rejectUrl:      `${base}/asset-approval/it/${itApprovalToken}?action=reject`,
          viewUrl:        `${base}/asset-approval/it/${itApprovalToken}`,
        });
      }
      return tx.assetTransfer.findUnique({ where: { id: transfer.id } });
    }, SERIALIZABLE_TX);
    kickAssetNotificationOutbox();

    res.json({
      message: needsSeniorManagerApproval
        ? "Phê duyệt cấp 1 thành công. Đang chờ quản lý cấp 2 xác nhận."
        : "Phê duyệt cấp 1 thành công. Phiếu sẵn sàng thực hiện.",
      transfer: stripApprovalSecrets(updated),
    });
  } catch (err) { handleError(err, res, req); }
});

// POST /api/assets/transfers/approval/:token/reject — manager rejects
assetsRouter.post("/transfers/approval/:token/reject", async (req, res) => {
  try {
    await expireStaleAssetTransfers();
    const body = approvalRejectSchema.safeParse(req.body);
    if (!body.success) return res.status(400).json({ error: "Vui lòng nhập lý do từ chối (tối đa 500 ký tự)" });
    await consumeApprovalVerifierAttempt(req);

    const transfer = await prisma.assetTransfer.findFirst({
      where:   { approvalToken: req.params.token, approvalTokenExpiresAt: { gt: new Date() } },
      include: { items: { select: { assetId: true } } },
    });
    if (!transfer) return res.status(404).json({ error: "Token không hợp lệ hoặc đã hết hạn" });
    if (!isExpectedManagerEmail(transfer, body.data.email)) {
      return res.status(403).json({ error: "Email không khớp người duyệt phiếu" });
    }
    await clearApprovalVerifierFailures(req);
    if (transfer.status !== "PENDING_APPROVAL") {
      return res.status(400).json({ error: "Phiếu đã được xử lý" });
    }
    await prisma.$transaction(async (tx) => {
      const result = await tx.assetTransfer.updateMany({
        where: { id: transfer.id, status: "PENDING_APPROVAL", approvalToken: req.params.token, approvalTokenExpiresAt: { gt: new Date() } },
        data:  { status: "CANCELLED", rejectedAt: new Date(), rejectionNote: body.data.note, approvalToken: null, approvalTokenExpiresAt: null },
      });
      if (result.count !== 1) throw new AppError("Phiếu đã được xử lý", 409);
      await releaseTransferAssets(tx, transfer.id, transfer.originId, transfer.items.map((i) => i.assetId));
    }, SERIALIZABLE_TX);
    res.json({ message: "Đã từ chối phiếu xuất kho." });
  } catch (err) { handleError(err, res, req); }
});

// ─── PA Sync ─────────────────────────────────────────────────────────────────
// Logic ở services/pa-sync.service.ts — dùng chung với job đồng bộ hằng ngày.

// POST /api/assets/sync/orgs — pull orgs from Power Automate
assetsRouter.post("/sync/orgs", requireRole("ADMIN"), async (req, res) => {
  try {
    res.json(await syncOrgsFromPa({ trigger: "MANUAL", actorId: req.user?.id }));
  } catch (err) { handleError(err, res, req); }
});

// POST /api/assets/sync/employees
assetsRouter.post("/sync/employees", requireRole("ADMIN"), async (req, res) => {
  try {
    res.json(await syncEmployeesFromPa({ trigger: "MANUAL", actorId: req.user?.id }));
  } catch (err) { handleError(err, res, req); }
});

// POST /api/assets/sync/locations — map AssetOrg → AssetLocation
assetsRouter.post("/sync/locations", requireRole("ADMIN"), async (req, res) => {
  try {
    const orgs = await prisma.assetOrg.findMany({
      where: {
        OR: [
          { businessUnit: null },
          { businessUnit: { not: "UNC" } },
        ],
      },
    });

    let synced = 0;
    for (const org of orgs) {
      const type = org.dept ? "OFFICE" : "CONSTRUCTION_SITE";
      await prisma.assetLocation.upsert({
        where:  { id: org.id },
        create: { id: org.id, name: org.name, type, address: org.address ?? undefined, orgId: org.id },
        update: { name: org.name, type, address: org.address ?? undefined },
      });
      synced++;
    }

    res.json({ synced });
  } catch (err) { handleError(err, res, req); }
});

// GET /api/assets/:id/graph — CMDB-lite relationship map, registered before /:id.
assetsRouter.get("/:id/graph", requireRole(...ASSET_DIRECTORY_ROLES), async (req, res) => {
  try {
    const asset = await prisma.asset.findUnique({
      where: { id: req.params.id },
      include: {
        assignedTo:     { select: { id: true, name: true, email: true } },
        assignedDept:   { select: { id: true, displayName: true, assetOrgId: true } },
        location:       { select: { id: true, name: true, type: true, address: true, orgId: true } },
        linkedRequests: {
          include: { request: { select: { id: true, title: true, status: true, priority: true, createdAt: true } } },
          orderBy: { createdAt: "desc" },
          take:    25,
        },
      },
    });
    if (!asset) return res.status(404).json({ error: "Not found" });
    if (!isAdminRole(req.user!.role)) {
      const scopedOrgId = await actorAssetLocationId(req.user!);
      if (!scopedOrgId) throw new AppError("Chưa gán phòng ban tài sản cho tài khoản", 403);
      const canViewGraph = canViewAssetGraphScope(req.user!.role, scopedOrgId, [
        asset.location?.orgId,
        asset.assignedDept?.assetOrgId,
      ]);
      if (!canViewGraph) throw new AppError("Forbidden", 403);
    }

    const today = new Date(); today.setHours(0, 0, 0, 0);
    const employee = asset.assignedTo?.email
      ? await prisma.assetEmployee.findFirst({
          where: {
            businessEmail: { equals: asset.assignedTo.email, mode: "insensitive" },
            OR:            [{ dateQuit: null }, { dateQuit: { gt: today } }],
          },
          orderBy: { id: "asc" },
          select: {
            id:             true,
            code:           true,
            name:           true,
            department:     true,
            orgStructureId: true,
            jobTitle:       true,
            businessEmail:  true,
            businessUnit:   true,
          },
        })
      : null;

    const orgIds = [
      asset.assignedDept?.assetOrgId,
      asset.location?.orgId,
      employee?.orgStructureId,
    ].filter((id): id is string => Boolean(id));
    const orgs = orgIds.length
      ? await prisma.assetOrg.findMany({
          where:  { id: { in: [...new Set(orgIds)] } },
          select: { id: true, name: true, businessUnit: true, dept: true, address: true, parentId: true },
        })
      : [];
    const orgById = new Map(orgs.map((org) => [org.id, org]));

    const nodes: Array<{ id: string; type: string; label: string; data: Record<string, unknown> }> = [];
    const edges: Array<{ id: string; source: string; target: string; label: string }> = [];
    const seenNodes = new Set<string>();
    const seenEdges = new Set<string>();

    function addNode(id: string, type: string, label: string, data: Record<string, unknown> = {}) {
      if (seenNodes.has(id)) return;
      seenNodes.add(id);
      nodes.push({ id, type, label, data });
    }

    function addEdge(source: string, target: string, label: string) {
      const id = `${source}->${target}:${label}`;
      if (seenEdges.has(id)) return;
      seenEdges.add(id);
      edges.push({ id, source, target, label });
    }

    const assetNodeId = `asset:${asset.id}`;
    addNode(assetNodeId, "asset", asset.assetTag, {
      name:         asset.name,
      category:     asset.category,
      status:       asset.status,
      type:         asset.type,
      serialNumber: asset.serialNumber,
      rfidTag:      asset.rfidTag,
    });

    if (asset.assignedTo) {
      const userNodeId = `user:${asset.assignedTo.id}`;
      addNode(userNodeId, "user", asset.assignedTo.name, { email: asset.assignedTo.email });
      addEdge(assetNodeId, userNodeId, "assigned to");
    }

    if (employee) {
      const employeeNodeId = `employee:${employee.id}`;
      addNode(employeeNodeId, "employee", employee.name, {
        code:          employee.code,
        department:    employee.department,
        jobTitle:      employee.jobTitle,
        businessEmail: employee.businessEmail,
        businessUnit:  employee.businessUnit,
      });
      addEdge(assetNodeId, employeeNodeId, "employee directory match");

      const employeeOrg = employee.orgStructureId ? orgById.get(employee.orgStructureId) : null;
      if (employeeOrg) {
        const employeeOrgNodeId = `org:${employeeOrg.id}`;
        addNode(employeeOrgNodeId, "org", employeeOrg.name, {
          businessUnit: employeeOrg.businessUnit,
          dept:         employeeOrg.dept,
          address:      employeeOrg.address,
          parentId:     employeeOrg.parentId,
        });
        addEdge(employeeNodeId, employeeOrgNodeId, "belongs to org");
      }
    }

    if (asset.assignedDept) {
      const deptNodeId = `department:${asset.assignedDept.id}`;
      addNode(deptNodeId, "department", asset.assignedDept.displayName, {});
      addEdge(assetNodeId, deptNodeId, "assigned department");

      const deptOrg = asset.assignedDept.assetOrgId ? orgById.get(asset.assignedDept.assetOrgId) : null;
      if (deptOrg) {
        const deptOrgNodeId = `org:${deptOrg.id}`;
        addNode(deptOrgNodeId, "org", deptOrg.name, {
          businessUnit: deptOrg.businessUnit,
          dept:         deptOrg.dept,
          address:      deptOrg.address,
          parentId:     deptOrg.parentId,
        });
        addEdge(deptNodeId, deptOrgNodeId, "maps to org");
      }
    }

    if (asset.location) {
      const locationNodeId = `location:${asset.location.id}`;
      addNode(locationNodeId, "location", asset.location.name, {
        type:    asset.location.type,
        address: asset.location.address,
      });
      addEdge(assetNodeId, locationNodeId, "located at");

      const locationOrg = asset.location.orgId ? orgById.get(asset.location.orgId) : null;
      if (locationOrg) {
        const locationOrgNodeId = `org:${locationOrg.id}`;
        addNode(locationOrgNodeId, "org", locationOrg.name, {
          businessUnit: locationOrg.businessUnit,
          dept:         locationOrg.dept,
          address:      locationOrg.address,
          parentId:     locationOrg.parentId,
        });
        addEdge(locationNodeId, locationOrgNodeId, "site org");
      }
    }

    for (const link of asset.linkedRequests) {
      const requestNodeId = `request:${link.request.id}`;
      addNode(requestNodeId, "request", link.request.title, {
        status:    link.request.status,
        priority:  link.request.priority,
        createdAt: link.request.createdAt,
      });
      addEdge(assetNodeId, requestNodeId, "linked request");
    }

    res.json({
      assetId: asset.id,
      nodes,
      edges,
      summary: {
        nodes:          nodes.length,
        edges:          edges.length,
        linkedRequests: asset.linkedRequests.length,
        hasEmployeeMatch: Boolean(employee),
      },
    });
  } catch (err) {
    handleError(err, res, req);
  }
});

// GET /api/assets/:id — registered LAST to avoid shadowing /locations, /employees, /transfers, etc.
assetsRouter.get("/:id", requireRole(...ASSET_DIRECTORY_ROLES), async (req, res) => {
  try {
    const asset = await prisma.asset.findUnique({
      where: { id: req.params.id },
      include: {
        assignedTo:     { select: { id: true, name: true, email: true } },
        assignedDept:   { select: { id: true, displayName: true, assetOrgId: true } },
        location:       { select: { id: true, name: true, type: true, orgId: true } },
        linkedRequests: { include: { request: { select: { id: true, title: true, status: true } } } },
      },
    });
    if (!asset) return res.status(404).json({ error: "Not found" });
    if (!isAdminRole(req.user!.role)) {
      const scopedOrgId = await actorAssetLocationId(req.user!);
      if (!scopedOrgId) throw new AppError("Chưa gán phòng ban tài sản cho tài khoản", 403);
      const canViewAsset = canViewAssetGraphScope(req.user!.role, scopedOrgId, [
        asset.location?.orgId,
        asset.assignedDept?.assetOrgId,
      ]);
      if (!canViewAsset) throw new AppError("Forbidden", 403);
    }
    res.json(asset);
  } catch (err) {
    handleError(err, res, req);
  }
});
