/**
 * GỘP HỒ SƠ TẠM "CCN-…" VÀO ĐÚNG NGƯỜI TRÊN WORKDAY (Thy xác nhận 06/10/2026).
 *
 *   pnpm --filter @ctd/api db:merge-uniform-ccn-duplicates              # chạy thử
 *   pnpm --filter @ctd/api db:merge-uniform-ccn-duplicates -- --apply   # gộp thật
 *
 * import-uniform-legacy.ts tạo hồ sơ tạm CCN-… cho dòng file Excel HC không có mã nhân viên và
 * không khớp ai trên Workday (tên gõ sai dấu, hoặc người mới Workday chưa có lúc nhập). Một người
 * thành HAI hồ sơ ⇒ lịch sử nhận đồ chia đôi ⇒ định mức sai (vd Đõ Minh Tân: hồ sơ tạm thấy
 * "chưa nhận thun, sổ tay" dù hồ sơ Workday đã nhận ⇒ cho xin trùng).
 *
 * Danh sách cặp do dò tên (bỏ dấu) + dấu hiệu thứ hai, Thy duyệt cả hai nhóm:
 *   A  trùng tên + trùng ĐÚNG ngày vào làm
 *   B  trùng tên + cùng công trường (ngày trong file Excel khác Workday)
 *
 * Gộp giống reconcile-uniform-legacy.ts ("HC ghi một người hai lần"): chuyển dòng cấp phát /
 * điều chỉnh định mức / size / MSNV cũ sang "PA:<mã Workday>", MSNV trên dòng cấp phát = mã
 * Workday; người Workday đã có size món đó thì giữ size của họ; xoá hồ sơ tạm. Tên trên dòng cấp
 * phát giữ nguyên (ảnh chụp lúc cấp).
 */
import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import { NO_CODE_PREFIX } from "../src/lib/uniform-constants";
import { CCN_PAIRS as PAIRS } from "./uniform-ccn-pairs";

const prisma = new PrismaClient();
const APPLY = process.argv.includes("--apply");

/**
 * Hồ sơ Mắt Bão nhập tay (uniform_external_employees, "MB:<id>") mà db:merge-matbao-to-workday không
 * ghép được vì tên trong file gõ khác Workday — [id nhập tay, mã Workday, ghi chú]. Thy 08/10/2026.
 */
const MB_PAIRS: [string, string, string][] = [
  ["cmuscqv1c000sbgu7jx1mio7t", "EE26004179", "Giàng Văn Thanh → Giảng Văn Thanh · cùng MSNV S02089, vào 20/07/2026 · GEO"],
];

async function main() {
  let merged = 0;
  for (const [ccnId, wdId, group] of PAIRS) {
    const from = `PA:${ccnId}`;
    const to = `PA:${wdId}`;
    const [stub, target] = await Promise.all([
      prisma.assetEmployee.findUnique({ where: { id: ccnId }, select: { id: true, name: true, code: true } }),
      prisma.assetEmployee.findUnique({ where: { id: wdId }, select: { id: true, name: true, code: true } }),
    ]);
    if (!stub) { console.log(`  – ${ccnId}: không còn (đã gộp?) — bỏ qua`); continue; }
    if (!target) { console.log(`  ✗ ${ccnId} ${stub.name}: không thấy ${wdId} trên Workday — bỏ qua`); continue; }
    const [lines, adj, sizes, aliases] = await Promise.all([
      prisma.uniformRequestLine.count({ where: { employeeKey: from } }),
      prisma.uniformEntitlementAdjustment.count({ where: { employeeKey: from } }),
      prisma.employeeUniformSize.count({ where: { employeeKey: from } }),
      prisma.uniformEmployeeAlias.count({ where: { employeeKey: from } }),
    ]);
    console.log(`  ${group} ${ccnId} ${stub.name} → ${wdId} ${target.name}: ${lines} dòng cấp · ${adj} điều chỉnh · ${sizes} size · ${aliases} mã cũ`);
    if (!APPLY) continue;

    await prisma.$transaction(async (tx) => {
      const code = target.code && !target.code.startsWith(NO_CODE_PREFIX) ? target.code : wdId;
      await tx.uniformRequestLine.updateMany({ where: { employeeKey: from }, data: { employeeKey: to, employeeCode: code } });
      await tx.uniformEntitlementAdjustment.updateMany({ where: { employeeKey: from }, data: { employeeKey: to } });
      for (const s of await tx.employeeUniformSize.findMany({ where: { employeeKey: from } })) {
        const has = await tx.employeeUniformSize.findUnique({ where: { employeeKey_itemId: { employeeKey: to, itemId: s.itemId } } });
        if (has) await tx.employeeUniformSize.delete({ where: { id: s.id } });
        else await tx.employeeUniformSize.update({ where: { id: s.id }, data: { employeeKey: to } });
      }
      await tx.uniformEmployeeAlias.updateMany({ where: { employeeKey: from }, data: { employeeKey: to, verifiedAt: new Date() } });
      // Mã file HC của hồ sơ tạm (vd "103206") làm MSNV cũ của người Workday — mã CCN-… thì không.
      if (stub.code && !stub.code.startsWith(NO_CODE_PREFIX) && !(await tx.uniformEmployeeAlias.findFirst({ where: { aliasCode: stub.code } }))) {
        await tx.uniformEmployeeAlias.create({ data: { aliasCode: stub.code, employeeKey: to, source: "HC_EXCEL", matchMethod: "MANUAL", note: `[Gộp vào Workday] ${ccnId} → ${wdId}` } });
      }
      await tx.assetEmployee.delete({ where: { id: ccnId } });
    });
    merged++;
  }

  for (const [extId, wdId, why] of MB_PAIRS) {
    const from = `MB:${extId}`;
    const to = `PA:${wdId}`;
    const [ext, target] = await Promise.all([
      prisma.uniformExternalEmployee.findUnique({ where: { id: extId }, select: { id: true, code: true, isActive: true } }),
      prisma.assetEmployee.findUnique({ where: { id: wdId }, select: { id: true, name: true, code: true } }),
    ]);
    if (!ext || !ext.isActive) { console.log(`  – MB ${extId}: không còn / đã gộp — bỏ qua`); continue; }
    if (!target) { console.log(`  ✗ MB ${extId}: không thấy ${wdId} trên Workday — bỏ qua`); continue; }
    const lines = await prisma.uniformRequestLine.count({ where: { employeeKey: from } });
    console.log(`  MB ${why}: ${lines} dòng cấp`);
    if (!APPLY) continue;
    await prisma.$transaction(async (tx) => {
      const code = target.code && !target.code.startsWith(NO_CODE_PREFIX) ? target.code : wdId;
      await tx.uniformRequestLine.updateMany({ where: { employeeKey: from }, data: { employeeKey: to, employeeCode: code } });
      await tx.uniformEntitlementAdjustment.updateMany({ where: { employeeKey: from }, data: { employeeKey: to } });
      for (const sz of await tx.employeeUniformSize.findMany({ where: { employeeKey: from } })) {
        const has = await tx.employeeUniformSize.findUnique({ where: { employeeKey_itemId: { employeeKey: to, itemId: sz.itemId } } });
        if (has) await tx.employeeUniformSize.delete({ where: { id: sz.id } });
        else await tx.employeeUniformSize.update({ where: { id: sz.id }, data: { employeeKey: to } });
      }
      await tx.uniformEmployeeAlias.updateMany({ where: { employeeKey: from }, data: { employeeKey: to, verifiedAt: new Date() } });
      if (ext.code && !ext.code.startsWith(NO_CODE_PREFIX) && !(await tx.uniformEmployeeAlias.findFirst({ where: { aliasCode: ext.code } }))) {
        await tx.uniformEmployeeAlias.create({ data: { aliasCode: ext.code, employeeKey: to, source: "MAT_BAO", matchMethod: "MANUAL", note: `[Gộp vào Workday] Mắt Bão → ${wdId}` } });
      }
      // Giống db:merge-matbao-to-workday: không xoá hồ sơ nhập tay, đánh dấu ngừng dùng để tra lại.
      await tx.uniformExternalEmployee.update({
        where: { id: extId },
        data: { isActive: false, note: `[Gộp vào Workday] ${wdId} (Thy duyệt: ${why}) — ${new Date().toISOString().slice(0, 10)}` },
      });
    });
    merged++;
  }
  console.log(APPLY ? `\n  ✓ đã gộp ${merged}/${PAIRS.length + MB_PAIRS.length} hồ sơ vào Workday` : "\n  (Chạy thử — thêm --apply để gộp.)");
}

main()
  .catch((e) => {
    console.error("❌", e.message ?? e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
