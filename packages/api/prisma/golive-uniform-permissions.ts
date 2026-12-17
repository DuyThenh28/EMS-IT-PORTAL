/**
 * GO-LIVE PHÂN QUYỀN ĐỒNG PHỤC (Thy 23/11/2026) — chạy MỘT LẦN lúc go-live:
 *   1. Bỏ quyền đồng phục của TÀI KHOẢN TEST (vai trò + phạm vi). Giữ tài khoản đăng nhập và quyền EMS chung.
 *   2. Mọi lượt gán CÒN LẠI (làm trước go-live) ⇒ "Người gán" = Hệ thống (grantedById = null).
 * Sau go-live, P.HC thật gán thì cột "Người gán" ghi tên người đó như bình thường.
 *
 *   pnpm --filter @ctd/api db:golive-uniform-permissions                       # chạy thử: chỉ liệt kê
 *   pnpm --filter @ctd/api db:golive-uniform-permissions -- --also a@x,b@y     # thêm email test ngoài quy tắc
 *   pnpm --filter @ctd/api db:golive-uniform-permissions -- --apply            # áp dụng (DB localhost)
 *   … -- --apply --confirm-host=<host DB>                                     # áp dụng trên DB KHÁC localhost
 *
 * Tài khoản test = email "uniform.…@coteccons.vn", id "test-…", và các email trong TEST_EMAILS / --also.
 * Tài khoản Admin EMS (vd thynm — Microsoft, vai trò ADMIN) vẫn toàn quyền module sau khi bỏ vai trò HC test:
 * isUniformAdmin() coi ADMIN / IT của EMS là quản trị module.
 */
import "dotenv/config";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

/** Email test ngoài quy tắc chung — vai trò đồng phục gán để chạy thử trước go-live. */
const TEST_EMAILS = [
  "thynm@coteccons.vn", // Admin EMS — vai trò HC chỉ để test; vẫn toàn quyền nhờ vai trò ADMIN của EMS
];
const isTestEmail = (email: string, extra: Set<string>) =>
  /^uniform\.[^@]+@coteccons\.vn$/i.test(email) || TEST_EMAILS.includes(email.toLowerCase()) || extra.has(email.toLowerCase());

async function main() {
  const apply = process.argv.includes("--apply");
  const alsoArg = process.argv.find((a) => a.startsWith("--also="))?.slice(7) ?? (process.argv.includes("--also") ? process.argv[process.argv.indexOf("--also") + 1] : "");
  const extra = new Set((alsoArg ?? "").split(",").map((x) => x.trim().toLowerCase()).filter(Boolean));
  const url = process.env.DIRECT_DATABASE_URL ?? process.env.DATABASE_URL ?? "";
  const host = url.match(/@([^:/?]+)/)?.[1] ?? "?";
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(host);
  const confirm = process.argv.find((a) => a.startsWith("--confirm-host="))?.slice(15);
  console.log(`DB: ${host}${local ? " (localhost)" : ""} · chế độ: ${apply ? "ÁP DỤNG" : "chạy thử (không sửa gì)"}`);
  if (apply && !local && confirm !== host) {
    console.error(`❌ DB không phải localhost. Thêm --confirm-host=${host} nếu chắc chắn đây là DB go-live.`);
    process.exit(1);
  }

  const holders = await prisma.user.findMany({
    where: { OR: [{ uniformRoles: { some: {} } }, { uniformScopes: { some: {} } }] },
    select: { id: true, email: true, name: true, role: true, uniformRoles: { select: { role: true } }, _count: { select: { uniformScopes: true } } },
    orderBy: { email: "asc" },
  });
  const tests = holders.filter((u) => u.id.startsWith("test-") || isTestEmail(u.email, extra));
  const testIds = tests.map((u) => u.id);

  console.log(`\n1) Bỏ quyền đồng phục của ${tests.length} tài khoản test:`);
  for (const u of tests) console.log(`   - ${u.email} (${u.name ?? ""}) · vai trò ${u.uniformRoles.map((r) => r.role).join(", ") || "—"} · ${u._count.uniformScopes} phạm vi · quyền EMS ${u.role} (giữ)`);
  const unknownExtra = [...extra].filter((e) => !holders.some((u) => u.email.toLowerCase() === e));
  if (unknownExtra.length) console.log(`   ⚠ --also không có quyền đồng phục: ${unknownExtra.join(", ")}`);

  const keepRoles = await prisma.uniformRoleAssignment.count({ where: { userId: { notIn: testIds }, grantedById: { not: null } } });
  const keepScopes = await prisma.uniformSecretaryScope.count({ where: { userId: { notIn: testIds }, grantedById: { not: null } } });
  const totalRoles = await prisma.uniformRoleAssignment.count({ where: { userId: { notIn: testIds } } });
  const totalScopes = await prisma.uniformSecretaryScope.count({ where: { userId: { notIn: testIds } } });
  console.log(`\n2) Người gán ⇒ "Hệ thống": ${keepRoles}/${totalRoles} vai trò và ${keepScopes}/${totalScopes} phạm vi đang ghi tên người gán (số còn lại vốn đã là Hệ thống).`);
  const byGrantor = await prisma.uniformRoleAssignment.groupBy({ by: ["grantedById"], where: { userId: { notIn: testIds }, grantedById: { not: null } }, _count: { _all: true } });
  const grantors = await prisma.user.findMany({ where: { id: { in: byGrantor.map((g) => g.grantedById!) } }, select: { id: true, email: true } });
  for (const g of byGrantor) console.log(`   - đang ghi ${grantors.find((x) => x.id === g.grantedById)?.email ?? g.grantedById}: ${g._count._all} vai trò`);

  if (!apply) {
    console.log("\nChạy thử xong — chưa sửa gì. Thêm --apply để áp dụng.");
    return;
  }
  const r = await prisma.$transaction(async (tx) => {
    const s1 = await tx.uniformSecretaryScope.deleteMany({ where: { userId: { in: testIds } } });
    const r1 = await tx.uniformRoleAssignment.deleteMany({ where: { userId: { in: testIds } } });
    const r2 = await tx.uniformRoleAssignment.updateMany({ where: { grantedById: { not: null } }, data: { grantedById: null } });
    const s2 = await tx.uniformSecretaryScope.updateMany({ where: { grantedById: { not: null } }, data: { grantedById: null } });
    return { s1: s1.count, r1: r1.count, r2: r2.count, s2: s2.count };
  });
  console.log(`\n✅ Đã bỏ ${r.r1} vai trò + ${r.s1} phạm vi của tài khoản test; đặt "Hệ thống" cho ${r.r2} vai trò + ${r.s2} phạm vi.`);
}

main()
  .catch((e) => { console.error(e); process.exit(1); })
  .finally(() => prisma.$disconnect());
