/**
 * SMOKE TEST CHẠM DATABASE cho những gì chốt ở buổi họp HC 22/09/2026.
 *
 * Chạy:  pnpm --filter @ctd/api run uniform:smoke
 *
 * Khác `check:uniform` (selfcheck hàm thuần, không cần DB): script này gọi thẳng
 * service với dữ liệu thật trong DB dev, để kiểm những thứ chỉ sai khi có dữ liệu:
 * tìm bằng MSNV cũ, suy miền từ BU, danh mục tách theo giới tính, tách người tạo
 * khỏi thư ký phụ trách, ngày gửi hàng + mã OM, và tồn kho theo năm tài chính.
 *
 * ⚠️ Script GHI dữ liệu (kích hoạt chính sách, tạo một yêu cầu test) — chỉ chạy
 *    trên DB dev đã seed bằng `db:seed-uniform-testdata`.
 */
import "dotenv/config";
import { prisma } from "../src/lib/prisma";
import * as employeeService from "../src/services/uniform-employee.service";
import * as requestService from "../src/services/uniform-request.service";
import * as stockService from "../src/services/uniform-stock.service";
import { buildSecretaryDigests, listTopupCandidates } from "../src/services/uniform-topup.service";

const SMOKE_NOTE = "[smoke] Admin tao gium thu ky";

async function main() {
  console.log("════ 1. KICH HOAT CHINH SACH ════");
  await prisma.uniformPolicy.updateMany({ where: { status: "DRAFT" }, data: { status: "ACTIVE" } });
  const pols = await prisma.uniformPolicy.findMany({ select: { code: true, status: true } });
  console.log("  " + pols.map((p) => `${p.code}=${p.status}`).join(" · "));

  console.log("\n════ 2. TIM BANG MSNV CU (BR-80) ════");
  for (const q of ["004404", "EE24001404", "nguyen"]) {
    const rows = await employeeService.searchEmployees({ query: q, limit: 5 });
    console.log(`  go "${q}" -> ${rows.length} nguoi: ${rows.map((r) => `${r.code}/${r.fullName}`).join(", ") || "(khong ra)"}`);
    if (rows[0]) console.log(`      MSNV cu cua nguoi dau: [${rows[0].aliasCodes.join(", ") || "khong co"}]`);
  }

  console.log("\n════ 3. MIEN SUY TU BU ════");
  for (const key of ["PA:EE24001404", "PA:EE26000101", "PA:EE25002002", "PA:EE26002004"]) {
    const p = await employeeService.getProfileByKey(key);
    const org = p ? await prisma.assetEmployee.findUnique({ where: { id: key.slice(3) }, select: { orgStructureId: true } }) : null;
    const bu = org?.orgStructureId
      ? (await prisma.assetOrg.findUnique({ where: { id: org.orgStructureId }, select: { businessUnit: true } }))?.businessUnit
      : null;
    console.log(`  ${p?.code?.padEnd(12)} BU="${bu}"  ->  mien=${p?.region ?? "null"}  phong="${p?.department}"`);
  }

  console.log("\n════ 4. DINH MUC — mon phai tach theo gioi tinh, co so tay/VPP ════");
  for (const key of ["PA:EE24001404", "PA:EE24001405", "PA:EE26000101", "PA:EE25002002", "PA:EE24002003"]) {
    const v = await requestService.getEntitlement(key); // kỳ định mức đang chạy (05/10/2026)
    const dims = `${v.explain.khoi}/${v.explain.gender}/${v.explain.employmentGroup}`;
    const q = v.perItem.filter((r) => r.entitled).map((r) => `${r.itemCode}=${r.entitled}`).join(" ");
    console.log(`  ${key.slice(3).padEnd(12)} ${dims.padEnd(24)} ${v.blocked ? "CHAN: " + v.blocked.message : q}`);
  }

  console.log("\n════ 5. TAO YEU CAU — nguoi tao khac thu ky phu trach ════");
  // Dọn yêu cầu của lần chạy trước. Không dọn thì lần chạy thứ hai báo "chỉ còn
  // được nhận 0" — đúng nghiệp vụ nhưng làm script không chạy lại được.
  const stale = await prisma.uniformRequest.findMany({
    // Khớp cả ghi chú của những bản smoke cũ, không chỉ đúng chuỗi hiện tại.
    where: { note: { contains: "tao gium thu ky" } },
    select: { id: true, requestId: true },
  });
  if (stale.length > 0) {
    await prisma.uniformRequest.deleteMany({ where: { id: { in: stale.map((r) => r.id) } } });
    const shellIds = stale.map((r) => r.requestId).filter((x): x is string => !!x);
    if (shellIds.length > 0) {
      await prisma.auditLog.deleteMany({ where: { requestId: { in: shellIds } } });
      await prisma.request.deleteMany({ where: { id: { in: shellIds } } });
    }
    console.log(`  (da don ${stale.length} yeu cau cua lan chay truoc)`);
  }
  const admin = await prisma.user.findUniqueOrThrow({ where: { email: "admin@coteccons.vn" } });
  const tk = await prisma.user.findUniqueOrThrow({ where: { email: "uniform.tk.vp@coteccons.vn" } });
  const thun = await prisma.uniformItem.findUniqueOrThrow({ where: { code: "THUN_NAM" }, include: { sizes: true } });
  const sizeL = thun.sizes.find((s) => s.code === "L")!;

  const created = await requestService.createRequest({
    createdById: admin.id,
    createdByName: admin.name,
    secretaryUserId: tk.id,
    secretaryName: tk.name,
    secretaryEmail: tk.email,
    note: SMOKE_NOTE,
    lines: [{ employeeKey: "PA:EE24001404", itemId: thun.id, sizeId: sizeL.id, qtyRequested: 1, isExtraRequest: false, extraReason: null }],
  });
  const row = await prisma.uniformRequest.findUniqueOrThrow({
    where: { id: created.id },
    select: { code: true, createdById: true, secretaryUserId: true, secretaryName: true, secretaryEmail: true },
  });
  console.log(`  ${row.code}: nguoi tao=${admin.name} · thu ky phu trach=${row.secretaryName} <${row.secretaryEmail}>`);
  console.log(`  tach dung? ${row.createdById !== row.secretaryUserId ? "CO" : "KHONG"}`);

  console.log("\n════ 6. CHOT roi CAP — ngay gui hang + ma OM o buoc CAP ════");
  await requestService.submitRequest(created.id, admin.id);
  const line = await prisma.uniformRequestLine.findFirstOrThrow({ where: { uniformRequestId: created.id } });

  await requestService.approveLines(created.id, [{ lineId: line.id, qtyApproved: 1, rejectReason: null }], admin.id);
  const afterApprove = await prisma.uniformRequest.findUniqueOrThrow({
    where: { id: created.id },
    select: { status: true, deliveryDate: true, omCode: true },
  });
  console.log(
    `  sau CHOT: ${afterApprove.status} · ngay gui hang=${afterApprove.deliveryDate ?? "chua co"} · ma OM=${afterApprove.omCode ?? "chua co"}`,
  );

  await requestService.issueLines(
    created.id,
    [{ lineId: line.id, quantity: 1, note: null }],
    admin.id,
    { deliveryDate: new Date("2026-09-30T00:00:00.000Z"), omCode: "OM-2026-0912" },
  );
  const afterIssue = await prisma.uniformRequest.findUniqueOrThrow({
    where: { id: created.id },
    select: { status: true, deliveryDate: true, omCode: true },
  });
  console.log(
    `  sau CAP : ${afterIssue.status} · ngay gui hang=${afterIssue.deliveryDate?.toISOString().slice(0, 10)} · ma OM=${afterIssue.omCode}`,
  );

  console.log("\n════ 7. TON KHO THEO NAM TAI CHINH ════");
  const fy = await stockService.getStockByFiscalYear(2027);
  console.log(`  FY${fy.fiscalYear}: ${fy.from.toISOString().slice(0, 10)} -> ${fy.to.toISOString().slice(0, 10)}`);
  console.log(`  ${"Loai ao".padEnd(16)} ${"Nhap".padStart(6)} ${"Xuat".padStart(6)} ${"Ton".padStart(6)}`);
  for (const it of fy.items) {
    console.log(`  ${it.itemName.padEnd(16)} ${String(it.received).padStart(6)} ${String(it.issued).padStart(6)} ${String(it.balance).padStart(6)}`);
    if (it.itemCode === "THUN_NAM" || it.itemCode === "SOMI_NAM") {
      for (const sz of it.sizes) {
        console.log(`    - size ${(sz.sizeCode ?? "—").padEnd(9)} ${String(sz.received).padStart(6)} ${String(sz.issued).padStart(6)} ${String(sz.balance).padStart(6)}`);
      }
    }
  }
  console.log(`  ${"TONG".padEnd(16)} ${String(fy.totals.received).padStart(6)} ${String(fy.totals.issued).padStart(6)} ${String(fy.totals.balance).padStart(6)}`);


  console.log("\n════ 8. VUA PASS THU VIEC — CAN CAP TIEP (viec 9) ════");
  const all = await listTopupCandidates({});
  console.log(`  toan cong ty: ${all.length} nguoi`);
  for (const c of all) {
    const items = c.items.map((i) => `${i.itemCode}x${i.remaining}`).join(" ");
    console.log(
      `    ${(c.code ?? "").padEnd(12)} ${c.fullName.padEnd(18)} pass ${c.daysSincePassed} ngay truoc · ` +
        `${c.hasIssued ? "da nhan mot phan" : "chua nhan gi"} · con: ${items}`,
    );
  }

  console.log("  pham vi thu ky cong truong A (chi ORG-CT-A):");
  const scoped = await listTopupCandidates({ scope: { all: false, orgIds: ["ORG-CT-A"], deptNames: [] } });
  console.log(`    ${scoped.length} nguoi: ${scoped.map((c) => c.code).join(", ") || "(khong ai)"}`);

  console.log("  cua so 10 ngay (dung cho email tuan):");
  const recent = await listTopupCandidates({ withinDays: 10 });
  console.log(`    ${recent.length} nguoi: ${recent.map((c) => c.code).join(", ") || "(khong ai)"}`);

  console.log("  gom theo tung thu ky:");
  const digests = await buildSecretaryDigests({});
  for (const dg of digests) {
    console.log(`    ${dg.email.padEnd(34)} ${dg.candidates.length} nguoi`);
  }
  if (digests.length === 0) console.log("    (khong thu ky nao co viec)");
}

main()
  .catch((e) => {
    console.error("LOI:", e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
