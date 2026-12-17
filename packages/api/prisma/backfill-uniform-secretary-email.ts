/**
 * Điền email thư ký phụ trách cho yêu cầu đồng phục còn trống (18/11/2026) — trước đây lúc tạo chỉ chép tên.
 * Lấy email tài khoản thư ký phụ trách (không có thì người tạo). Bỏ qua dữ liệu nhập từ Excel (LEGACY_IMPORT).
 * Chạy thử: npx ts-node --transpile-only prisma/backfill-uniform-secretary-email.ts
 * Ghi thật: thêm --apply
 */
import { prisma } from "../src/lib/prisma";

async function main() {
  const apply = process.argv.includes("--apply");
  const rows = await prisma.uniformRequest.findMany({
    where: { secretaryEmail: null, source: { not: "LEGACY_IMPORT" } },
    select: { id: true, code: true, status: true, secretaryUserId: true, createdById: true },
  });
  const users = await prisma.user.findMany({
    where: { id: { in: [...new Set(rows.map((r) => r.secretaryUserId ?? r.createdById))] } },
    select: { id: true, email: true },
  });
  const emailOf = new Map(users.map((u) => [u.id, u.email]));
  const plan = rows.map((r) => ({ ...r, email: emailOf.get(r.secretaryUserId ?? r.createdById) ?? null })).filter((r) => r.email);
  const byStatus = plan.reduce<Record<string, number>>((m, r) => ({ ...m, [r.status]: (m[r.status] ?? 0) + 1 }), {});
  console.log(`Trống email: ${rows.length} · điền được: ${plan.length}`, byStatus);
  if (!apply) return console.log("Chạy thử — thêm --apply để ghi.");
  for (const r of plan) await prisma.uniformRequest.update({ where: { id: r.id }, data: { secretaryEmail: r.email } });
  console.log(`Đã điền ${plan.length} yêu cầu.`);
}

main().catch((e) => { console.error(e); process.exitCode = 1; }).finally(() => prisma.$disconnect());
