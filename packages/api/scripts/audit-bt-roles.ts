/**
 * audit-bt-roles.ts — Script CHỈ ĐỌC (read-only) kiểm toán phân quyền module Business Trip.
 * - Không ghi DB, không gửi mail, không enqueue BullMQ.
 * - In bản đồ quyền BT của từng user có role/extraRoles đặc quyền hoặc trùng email cấu hình
 *   (Hành Chính / Giám Đốc QTNNL / PIC Nhà công vụ), đánh dấu các quyền [LEGACY_COMPAT].
 *
 * Chạy: npx ts-node --transpile-only -r dotenv/config scripts/audit-bt-roles.ts
 */
import { prisma } from "../src/lib/prisma";
import { can } from "../src/policies/business-trip.policy";
import { assertBusinessTripProdConfig } from "../src/lib/business-trip-prod-config";
import { listActiveBusinessTripPermissions } from "../src/services/business-trip-permissions.service";

const LEGACY_ROLES = new Set(["BOD", "DEPT_ADMIN"]);

async function main() {
  const configOk = assertBusinessTripProdConfig();
  console.log(`NODE_ENV=${process.env.NODE_ENV ?? "(unset)"} | prodConfigOk=${configOk}`);
  console.log(`ALLOW_SELF_APPROVAL=${process.env.ALLOW_SELF_APPROVAL ?? "(unset)"} | BT_EMAIL_TEST_MODE=${process.env.BT_EMAIL_TEST_MODE ?? "(unset)"}`);
  console.log(`BT_LEVEL3_APPROVER_EMAIL set=${Boolean(process.env.BT_LEVEL3_APPROVER_EMAIL?.trim())} | BT_ADMIN_THY_EMAIL set=${Boolean(process.env.BT_ADMIN_THY_EMAIL?.trim())}`);
  console.log("");

  const users = await prisma.user.findMany({
    select: { id: true, email: true, name: true, role: true, extraRoles: true, departmentId: true },
    orderBy: { email: "asc" },
  });

  const rows: Array<Record<string, string>> = [];
  const roleCounts: Record<string, number> = {};

  for (const u of users) {
    const extraRoles = String(u.extraRoles || "")
      .split(",")
      .map((r) => r.trim())
      .filter(Boolean);
    for (const r of [u.role, ...extraRoles]) roleCounts[r.toUpperCase()] = (roleCounts[r.toUpperCase()] ?? 0) + 1;
    const perms = await listActiveBusinessTripPermissions(u.id);
    const policyUser = { ...u, extraRoles, btPermissions: perms };
    const viewAll = can(policyUser, "view_all");
    if (perms.length === 0 && !viewAll) continue; // USER thường: chỉ thấy đơn liên quan — bỏ qua

    const legacy = [u.role, ...extraRoles].some((r) => LEGACY_ROLES.has(r.toUpperCase()));
    rows.push({
      email: u.email,
      role: u.role,
      extraRoles: extraRoles.join(",") || "-",
      permissions: perms.join(",") || "-",
      viewAll: String(viewAll),
      reports: String(can(policyUser, "view_all_reports")),
      legacyCompat: legacy ? "YES" : "",
    });
  }

  console.log(`Tổng user: ${users.length} | User có quyền BT đặc quyền: ${rows.length}`);
  console.log("Phân bố role:", roleCounts);
  console.table(rows);
  const legacyCount = rows.filter((r) => r.legacyCompat).length;
  console.log(`\n[LEGACY_COMPAT] Số user đang hưởng quyền tương thích (BOD/DEPT_ADMIN): ${legacyCount}`);
}

main()
  .catch((err) => {
    console.error("[audit-bt-roles] Lỗi:", err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
