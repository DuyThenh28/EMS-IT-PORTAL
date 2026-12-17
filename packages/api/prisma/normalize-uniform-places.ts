/**
 * GỘP TÊN ĐƠN VỊ GÕ LỆCH của người nhập từ file Excel HC.
 *
 *   pnpm --filter @ctd/api db:normalize-uniform-places                          # chạy thử
 *   pnpm --filter @ctd/api db:normalize-uniform-places -- --apply               # gộp
 *   pnpm --filter @ctd/api db:normalize-uniform-places -- --apply --map "Marina HL=MARINA HẠ LONG 2"
 *
 * Cột "PB/ CT" trong file HC do thư ký gõ tay ⇒ cùng một công trường ra nhiều tên
 * ("APEC-CASINO MEP" / "APEC CASINO MEP" / "Apec Casino Mep") và bộ lọc Đơn vị tách
 * thành nhiều dòng. Script:
 *   1. TỰ gộp các tên chỉ khác hoa/thường, dấu gạch, khoảng trắng, ký tự đặc biệt —
 *      về cách ghi được dùng nhiều nhất.
 *   2. Gộp thêm theo `--map "tên A=tên B"` (lặp được) cho các cặp HC đã xác nhận là
 *      một đơn vị (vd "Marina HL" = "MARINA HẠ LONG 2"). Không tự đoán các cặp này.
 * Chỉ đụng người do script nhập tạo (đơn vị LEGACY-ORG-…, mã giữ chỗ CCN-…, Mắt Bão
 * có dấu nhập) — không sửa hồ sơ đồng bộ từ Power Automate.
 */
import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import { NO_CODE_PREFIX } from "../src/lib/uniform-constants";

const prisma = new PrismaClient();
const LEGACY_ORG_PREFIX = "LEGACY-ORG-";
const IMPORT_MARK = "[Nhập từ Excel HC]";
const fold = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/gi, "d").toLowerCase().replace(/[^a-z0-9]/g, "");

async function main() {
  const args = process.argv.slice(2);
  const apply = args.includes("--apply");
  const manual = new Map<string, string>(); // fold(tên A) → tên B
  args.forEach((a, i) => {
    if (a !== "--map") return;
    const [from, to] = (args[i + 1] ?? "").split("=").map((x) => x.trim());
    if (!from || !to) throw new Error(`--map cần dạng "tên A=tên B", nhận "${args[i + 1]}"`);
    manual.set(fold(from), to);
  });

  const emps = (await prisma.assetEmployee.findMany({ select: { id: true, department: true, orgStructureId: true } })).filter(
    (e) => e.department && (e.orgStructureId?.startsWith(LEGACY_ORG_PREFIX) || e.id.startsWith(NO_CODE_PREFIX)),
  );
  const exts = (await prisma.uniformExternalEmployee.findMany({ where: { note: { startsWith: IMPORT_MARK } }, select: { id: true, orgName: true } })).filter((e) => e.orgName);
  const names = [...emps.map((e) => e.department!), ...exts.map((e) => e.orgName!)];

  // Cách ghi phổ biến nhất trong mỗi nhóm (cùng fold); hoà thì lấy bản có chữ thường (dễ đọc hơn bản IN HOA).
  const groups = new Map<string, Map<string, number>>();
  for (const n of names) {
    const m = groups.get(fold(n)) ?? new Map<string, number>();
    m.set(n, (m.get(n) ?? 0) + 1);
    groups.set(fold(n), m);
  }
  const canonical = new Map<string, string>();
  for (const [k, m] of groups) {
    const best = [...m].sort((a, b) => b[1] - a[1] || Number(/[a-zà-ỹ]/.test(b[0])) - Number(/[a-zà-ỹ]/.test(a[0])))[0][0];
    canonical.set(k, best);
  }
  const target = (name: string) => {
    const k = fold(name);
    const viaMap = manual.get(k);
    return viaMap ? canonical.get(fold(viaMap)) ?? viaMap : canonical.get(k)!;
  };

  const changes = new Map<string, { to: string; n: number }>();
  for (const n of names) {
    const t = target(n);
    if (t !== n) changes.set(n, { to: t, n: (changes.get(n)?.n ?? 0) + 1 });
  }
  console.log(`  Tên đơn vị hiện có: ${new Set(names).size} · sau khi gộp: ${new Set(names.map(target)).size}`);
  for (const [from, { to, n }] of [...changes].sort((a, b) => a[1].to.localeCompare(b[1].to, "vi"))) console.log(`    ${from}  →  ${to}   (${n} người)`);
  if (!apply) {
    console.log("\n  (Chạy thử — chưa gộp. Thêm --apply để gộp.)");
    return;
  }

  let n = 0;
  for (const e of emps) {
    const t = target(e.department!);
    if (t === e.department) continue;
    // Đơn vị tạm LEGACY-ORG-… đặt id theo tên ⇒ gộp tên thì gộp luôn đơn vị.
    const orgId = `${LEGACY_ORG_PREFIX}${fold(t) || "unknown"}`;
    const old = e.orgStructureId ? await prisma.assetOrg.findUnique({ where: { id: e.orgStructureId } }) : null;
    await prisma.assetOrg.upsert({ where: { id: orgId }, update: { name: t }, create: { id: orgId, name: t, businessUnit: old?.businessUnit ?? "UNC", dept: old?.dept ?? false } });
    await prisma.assetEmployee.update({ where: { id: e.id }, data: { department: t, ...(e.orgStructureId?.startsWith(LEGACY_ORG_PREFIX) ? { orgStructureId: orgId } : {}) } });
    n++;
  }
  for (const e of exts) {
    const t = target(e.orgName!);
    if (t === e.orgName) continue;
    await prisma.uniformExternalEmployee.update({ where: { id: e.id }, data: { orgName: t } });
    n++;
  }
  // Tên đơn vị tạm theo đúng cách ghi chuẩn; xoá đơn vị tạm không còn ai.
  for (const org of await prisma.assetOrg.findMany({ where: { id: { startsWith: LEGACY_ORG_PREFIX } } })) {
    const used = await prisma.assetEmployee.findFirst({ where: { orgStructureId: org.id }, select: { department: true } });
    if (!used) await prisma.assetOrg.delete({ where: { id: org.id } });
    else if (used.department && used.department !== org.name) await prisma.assetOrg.update({ where: { id: org.id }, data: { name: used.department } });
  }
  console.log(`\n  ✓ đã đổi tên đơn vị cho ${n} người`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
