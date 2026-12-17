import { prisma } from "../lib/prisma";
import { logger } from "../lib/logger";
import { invalidateBtPermissionsCache } from "../middleware/bt-permissions.middleware";
import { BUSINESS_TRIP_PERMISSION_CATALOG, type BusinessTripPermission } from "../constants/business-trip-permissions";

function assertPermission(permission: string): asserts permission is BusinessTripPermission {
  if (!BUSINESS_TRIP_PERMISSION_CATALOG.has(permission as BusinessTripPermission)) {
    throw new Error(`Invalid Business Trip permission: ${permission}`);
  }
}

export async function listActiveBusinessTripPermissions(userId: string): Promise<string[]> {
  const now = new Date();
  const rows = await prisma.userPermission.findMany({
    where: { userId, revokedAt: null, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
    select: { permission: true },
  });
  return rows.map((row) => row.permission).filter((p) => BUSINESS_TRIP_PERMISSION_CATALOG.has(p as BusinessTripPermission));
}

export async function grantBusinessTripPermission(input: {
  userId: string;
  permission: string;
  grantedBy?: string | null;
  expiresAt?: Date | null;
}): Promise<void> {
  assertPermission(input.permission);
  const existing = await prisma.userPermission.findFirst({
    where: { userId: input.userId, permission: input.permission, revokedAt: null },
    select: { id: true },
  });
  if (existing) return;

  await prisma.userPermission.create({
    data: {
      userId: input.userId,
      permission: input.permission,
      grantedBy: input.grantedBy ?? null,
      expiresAt: input.expiresAt ?? null,
    },
  });
  await invalidateBtPermissionsCache(input.userId);
  logger.info({
    event: "business_trip.permission.granted",
    userId: input.userId,
    permission: input.permission,
    grantedBy: input.grantedBy ?? null,
    expiresAt: input.expiresAt ?? null,
  }, "[BusinessTrip][Audit] Permission granted");
}

export async function revokeBusinessTripPermission(input: {
  userId: string;
  permission: string;
  revokedBy?: string | null;
}): Promise<void> {
  assertPermission(input.permission);
  const now = new Date();
  await prisma.userPermission.updateMany({
    where: { userId: input.userId, permission: input.permission, revokedAt: null },
    data: { revokedAt: now, revokedBy: input.revokedBy ?? null },
  });
  await invalidateBtPermissionsCache(input.userId);
  logger.info({
    event: "business_trip.permission.revoked",
    userId: input.userId,
    permission: input.permission,
    revokedBy: input.revokedBy ?? null,
    revokedAt: now,
  }, "[BusinessTrip][Audit] Permission revoked");
}
