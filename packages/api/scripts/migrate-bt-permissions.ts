/**
 * Backfill idempotent quyền Business Trip từ role/extraRoles cũ.
 * CHỈ tạo bản ghi UserPermission — không sửa/xóa User.role hoặc User.extraRoles.
 * Không chạy tự động khi deploy; chỉ chạy thủ công sau khi migration đã được áp dụng.
 *
 * Chạy: npx ts-node --transpile-only -r dotenv/config scripts/migrate-bt-permissions.ts
 */
import { prisma } from "../src/lib/prisma";
import {
  BUSINESS_TRIP_PERMISSION_CATALOG,
  BUSINESS_TRIP_PERMISSIONS,
  type BusinessTripPermission,
} from "../src/constants/business-trip-permissions";

const CORE_ROLE_MAP: Record<string, BusinessTripPermission[]> = {
  ADMIN: Object.values(BUSINESS_TRIP_PERMISSIONS),
  IT: [
    BUSINESS_TRIP_PERMISSIONS.FULFILLMENT,
    BUSINESS_TRIP_PERMISSIONS.CHANGE_REVIEWER,
    BUSINESS_TRIP_PERMISSIONS.OPERATOR,
    BUSINESS_TRIP_PERMISSIONS.EXPENSE_REVIEWER,
    BUSINESS_TRIP_PERMISSIONS.ANALYTICS_VIEWER,
    BUSINESS_TRIP_PERMISSIONS.EXPORTER,
  ],
  AGENT: [
    BUSINESS_TRIP_PERMISSIONS.FULFILLMENT,
    BUSINESS_TRIP_PERMISSIONS.CHANGE_REVIEWER,
    BUSINESS_TRIP_PERMISSIONS.OPERATOR,
    BUSINESS_TRIP_PERMISSIONS.EXPENSE_REVIEWER,
    BUSINESS_TRIP_PERMISSIONS.ANALYTICS_VIEWER,
    BUSINESS_TRIP_PERMISSIONS.EXPORTER,
  ],
  DEPT_ADMIN: [
    BUSINESS_TRIP_PERMISSIONS.APPROVER_L2,
    BUSINESS_TRIP_PERMISSIONS.FULFILLMENT,
    BUSINESS_TRIP_PERMISSIONS.CHANGE_REVIEWER,
    BUSINESS_TRIP_PERMISSIONS.OPERATOR,
    BUSINESS_TRIP_PERMISSIONS.EXPENSE_REVIEWER,
  ],
};

const LEGACY_ROLE_MAP: Record<string, BusinessTripPermission[]> = {
  BOD: [
    BUSINESS_TRIP_PERMISSIONS.APPROVER_L1,
    BUSINESS_TRIP_PERMISSIONS.APPROVER_L2,
    BUSINESS_TRIP_PERMISSIONS.APPROVER_L3,
    BUSINESS_TRIP_PERMISSIONS.APPROVER_LEGACY_STEP,
    BUSINESS_TRIP_PERMISSIONS.FULFILLMENT,
    BUSINESS_TRIP_PERMISSIONS.CHANGE_REVIEWER,
    BUSINESS_TRIP_PERMISSIONS.OPERATOR,
    BUSINESS_TRIP_PERMISSIONS.EXPENSE_REVIEWER,
    BUSINESS_TRIP_PERMISSIONS.ANALYTICS_VIEWER,
    BUSINESS_TRIP_PERMISSIONS.EXPORTER,
  ],
  HC: [BUSINESS_TRIP_PERMISSIONS.FULFILLMENT, BUSINESS_TRIP_PERMISSIONS.CHANGE_REVIEWER],
  HR: [BUSINESS_TRIP_PERMISSIONS.FULFILLMENT, BUSINESS_TRIP_PERMISSIONS.CHANGE_REVIEWER],
  ADMINISTRATIVE: [BUSINESS_TRIP_PERMISSIONS.FULFILLMENT, BUSINESS_TRIP_PERMISSIONS.CHANGE_REVIEWER],
  LEVEL3_APPROVER: [BUSINESS_TRIP_PERMISSIONS.APPROVER_L3],
};

function normalize(value: unknown): string {
  return String(value ?? "").trim().toUpperCase();
}

async function main() {
  const users = await prisma.user.findMany({
    select: { id: true, email: true, role: true, extraRoles: true },
    orderBy: { email: "asc" },
  });
  const report: Array<{ email: string; permissions: string[]; created: number; skipped: number }> = [];

  for (const user of users) {
    const roles = [user.role, ...String(user.extraRoles || "").split(",")].map(normalize).filter(Boolean);
    const permissionSet = new Set<BusinessTripPermission>();
    for (const role of roles) {
      for (const permission of CORE_ROLE_MAP[role] ?? LEGACY_ROLE_MAP[role] ?? []) {
        if (BUSINESS_TRIP_PERMISSION_CATALOG.has(permission)) permissionSet.add(permission);
      }
    }
    if (permissionSet.size === 0) continue;

    let created = 0;
    let skipped = 0;
    for (const permission of permissionSet) {
      const existing = await prisma.userPermission.findFirst({
        where: { userId: user.id, permission, revokedAt: null },
        select: { id: true },
      });
      if (existing) {
        skipped++;
        continue;
      }
      await prisma.userPermission.create({
        data: {
          userId: user.id,
          permission,
          grantedBy: "backfill:business-trip-role-migration",
        },
      });
      created++;
    }
    report.push({ email: user.email, permissions: [...permissionSet], created, skipped });
  }

  console.log(JSON.stringify({ usersScanned: users.length, usersMapped: report.length, report }, null, 2));
}

main()
  .catch((err) => {
    console.error("[migrate-bt-permissions] failed", err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
