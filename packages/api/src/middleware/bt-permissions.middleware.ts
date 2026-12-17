import type { NextFunction, Request, Response } from "express";
import { prisma } from "../lib/prisma";
import { redis } from "../lib/redis";
import { logger } from "../lib/logger";
import { BUSINESS_TRIP_PERMISSION_CATALOG, type BusinessTripPermission } from "../constants/business-trip-permissions";

const CACHE_TTL_SECONDS = 45;
const cacheKey = (userId: string) => `bt:perms:${userId}`;

type BtPermissionUser = {
  id?: string;
  role?: string;
  email?: string;
  extraRoles?: string | null;
  btPermissions?: string[];
  /** User model currently has no isActive column; retained for future additive activation field. */
  isActive?: boolean;
};

type BtAuthRequest = Request & {
  user?: BtPermissionUser;
};

export async function invalidateBtPermissionsCache(userId: string): Promise<void> {
  if (!userId) return;
  try {
    await redis.del(cacheKey(userId));
  } catch (err) {
    logger.warn({ err, userId }, "[BusinessTrip] Permission cache invalidation failed");
  }
}

async function readPermissions(userId: string): Promise<string[]> {
  const now = new Date();
  let cached: string | null = null;
  try {
    cached = await redis.get(cacheKey(userId));
  } catch (err) {
    // Redis is an optimization only: permission reads must continue from PostgreSQL.
    logger.warn({ err, userId }, "[BusinessTrip] Permission cache read failed; falling back to PostgreSQL");
  }
  if (cached) {
    try {
      const parsed = JSON.parse(cached);
      if (Array.isArray(parsed)) return parsed.filter((p) => BUSINESS_TRIP_PERMISSION_CATALOG.has(p));
    } catch {
      // Ignore malformed cache and refresh from PostgreSQL.
    }
  }

  const rows = await prisma.userPermission.findMany({
    where: {
      userId,
      revokedAt: null,
      OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
    },
    select: { permission: true },
  });
  const permissions = rows
    .map((row) => row.permission)
    .filter((permission): permission is BusinessTripPermission =>
      BUSINESS_TRIP_PERMISSION_CATALOG.has(permission as BusinessTripPermission)
    );

  try {
    await redis.set(cacheKey(userId), JSON.stringify(permissions), "EX", CACHE_TTL_SECONDS);
  } catch (err) {
    logger.warn({ err, userId }, "[BusinessTrip] Permission cache write failed");
  }
  return permissions;
}

/** Loads only Business Trip permissions. It is intentionally not mounted globally. */
export async function loadBusinessTripPermissions(req: Request, res: Response, next: NextFunction): Promise<void> {
  const user = (req as BtAuthRequest).user;
  if (!user?.id) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }

  // User currently has no isActive column in the shared schema. If a future
  // additive projection supplies it, fail closed for explicitly disabled users.
  if (user.isActive === false) {
    res.status(403).json({ error: "Tài khoản đã bị khóa" });
    return;
  }

  try {
    const permissions = await readPermissions(user.id);
    user.btPermissions = permissions.length > 0 || process.env.NODE_ENV === "production"
      ? permissions
      : undefined;
    next();
  } catch (err) {
    logger.error({ err, userId: user.id }, "[BusinessTrip] Unable to load permissions");
    res.status(503).json({ error: "Không thể tải quyền Business Trip" });
  }
}
