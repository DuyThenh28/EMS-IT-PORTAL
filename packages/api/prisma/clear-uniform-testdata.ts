/**
 * DỌN DỮ LIỆU TEST CỦA MODULE ĐỒNG PHỤC — giữ nguyên dữ liệu thật nhập từ file HC.
 *
 *   pnpm --filter @ctd/api db:clear-uniform-testdata              # chạy thử, chỉ đếm
 *   pnpm --filter @ctd/api db:clear-uniform-testdata -- --apply   # xoá thật
 *
 * "Test" = do các script seed tạo (seed-uniform-testdata / snapshot / demo):
 *   · nhân viên asset_employees KHÔNG thuộc đơn vị nhập từ file HC (LEGACY-ORG-…)
 *     và không phải mã giữ chỗ CCN-…
 *   · Mắt Bão uniform_external_employees không mang dấu "[Nhập từ Excel HC]"
 *   · yêu cầu PORTAL mà mọi người nhận đều là nhân viên test, kèm vỏ Request,
 *     giao dịch kho của các lần cấp đó, size / điều chỉnh / mã cũ của nhân viên test
 *   · đơn vị asset_orgs test không còn ai dùng
 * GIỮ: tài khoản đăng nhập test (để còn vào xem), danh mục, chính sách, kho nhập tay.
 *
 * Hồ sơ test trùng mã với người thật trên Workday (seed đặt mã EE… bừa, vd EE26004001
 * trùng Nguyễn Quốc Bảo) mà đã giữ dòng cấp phát thật ⇒ KHÔNG xoá, mà đổi thành hồ sơ
 * thật theo Workday (cần <tmp>/workday-workers.json từ db:fetch-workday-workers).
 *
 * ⚠️ Chỉ chạy trên DB localhost.
 */
import "dotenv/config";
import { existsSync, readFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { PrismaClient } from "@prisma/client";
import { NO_CODE_PREFIX } from "../src/lib/uniform-constants";
import type { WorkdayWorker } from "./fetch-workday-workers";

const prisma = new PrismaClient();
const LEGACY_ORG_PREFIX = "LEGACY-ORG-";
const IMPORT_MARK = "[Nhập từ Excel HC]";
const UNC_COMPANY = "CTDGROUP_0002";
const placeKey = (v: unknown) =>
  String(v ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/gi, "d").toLowerCase().replace(/[^a-z0-9]/g, "");
const toDate = (s: string | null) => (s ? new Date(`${s}T00:00:00Z`) : null);

async function main() {
  const apply = process.argv.includes("--apply");
  const url = process.env.DIRECT_DATABASE_URL ?? process.env.DATABASE_URL ?? "";
  if (!/@(localhost|127\.0\.0\.1|\[::1\])[:/]/.test(url)) {
    console.error("❌ Chỉ chạy trên DB localhost.");
    process.exit(1);
  }

  const emps = await prisma.assetEmployee.findMany();
  const testEmps = emps.filter((e) => !e.orgStructureId?.startsWith(LEGACY_ORG_PREFIX) && !e.id.startsWith(NO_CODE_PREFIX));
  const testExt = await prisma.uniformExternalEmployee.findMany({ where: { OR: [{ note: null }, { NOT: { note: { startsWith: IMPORT_MARK } } }] } });
  const testKeys = new Set([...testEmps.map((e) => `PA:${e.id}`), ...testExt.map((e) => `MB:${e.id}`)]);

  // Hồ sơ test đã nhận dòng cấp phát THẬT (trùng mã Workday) ⇒ cứu, không xoá.
  const legacyKeys = new Set(
    (await prisma.uniformRequestLine.findMany({
      where: { employeeKey: { in: [...testKeys] }, uniformRequest: { source: "LEGACY_IMPORT" } },
      select: { employeeKey: true },
    })).map((l) => l.employeeKey),
  );
  const rescue = testEmps.filter((e) => legacyKeys.has(`PA:${e.id}`));
  for (const e of rescue) testKeys.delete(`PA:${e.id}`);

  const testRequests = (
    await prisma.uniformRequest.findMany({
      where: { source: { not: "LEGACY_IMPORT" } },
      select: { id: true, code: true, requestId: true, lines: { select: { id: true, employeeKey: true, issues: { select: { stockTransactionId: true } } } } },
    })
  ).filter((r) => r.lines.every((l) => testKeys.has(l.employeeKey) || rescue.some((e) => `PA:${e.id}` === l.employeeKey)));
  const lineIds = testRequests.flatMap((r) => r.lines.map((l) => l.id));
  const trxIds = testRequests.flatMap((r) => r.lines.flatMap((l) => l.issues.map((i) => i.stockTransactionId))).filter((x): x is string => !!x);
  const shellIds = testRequests.map((r) => r.requestId).filter((x): x is string => !!x);
  const allTestKeys = [...testKeys, ...rescue.map((e) => `PA:${e.id}`)];

  console.log(`
  Nhân viên test (PA)        : ${testEmps.length - rescue.length}
  Mắt Bão test               : ${testExt.length}
  Yêu cầu test               : ${testRequests.length} (${lineIds.length} dòng, ${trxIds.length} giao dịch kho, ${shellIds.length} vỏ Request)
  Hồ sơ test trùng người thật: ${rescue.map((e) => `${e.id} ${e.name}`).join(", ") || "không"} ⇒ đổi thành hồ sơ Workday`);
  if (!apply) {
    console.log("\n  (Chạy thử — chưa xoá. Thêm --apply để xoá.)");
    return;
  }

  const wdPath = join(tmpdir(), "workday-workers.json");
  const wd = existsSync(wdPath) ? new Map((JSON.parse(readFileSync(wdPath, "utf8")) as WorkdayWorker[]).map((w) => [w.id, w])) : new Map<string, WorkdayWorker>();

  await prisma.$transaction(async (tx) => {
    // 1. Yêu cầu test (dòng / đợt cấp / nhận hàng / lịch sử xoá theo cascade) + giao dịch kho + vỏ Request.
    await tx.uniformRequest.deleteMany({ where: { id: { in: testRequests.map((r) => r.id) } } });
    await tx.uniformStockTransaction.deleteMany({ where: { OR: [{ id: { in: trxIds } }, { refType: "UNIFORM_ISSUE", refId: { in: lineIds } }] } });
    await tx.botSideEffect.updateMany({ where: { requestId: { in: shellIds } }, data: { requestId: null } });
    await tx.documentRequest.updateMany({ where: { linkedRequestId: { in: shellIds } }, data: { linkedRequestId: null } });
    await tx.request.deleteMany({ where: { id: { in: shellIds } } });

    // 2. Dữ liệu theo người của nhân viên test.
    await tx.employeeUniformSize.deleteMany({ where: { employeeKey: { in: allTestKeys } } });
    await tx.uniformEntitlementAdjustment.deleteMany({ where: { employeeKey: { in: [...testKeys] } } });
    await tx.uniformEmployeeAlias.deleteMany({ where: { employeeKey: { in: [...testKeys] } } });
    await tx.uniformEmployeeAlias.deleteMany({ where: { employeeKey: { in: rescue.map((e) => `PA:${e.id}`) }, source: { not: "HC_EXCEL" } } });

    // 3. Cứu hồ sơ trùng người thật: lấy thông tin Workday, đơn vị theo Workday.
    for (const e of rescue) {
      const w = wd.get(e.id);
      const line = await tx.uniformRequestLine.findFirst({ where: { employeeKey: `PA:${e.id}` }, select: { khoi: true, employeeName: true } });
      const orgName = w?.orgName ?? "(chưa rõ)";
      const orgId = `${LEGACY_ORG_PREFIX}${placeKey(orgName) || "unknown"}`;
      await tx.assetOrg.upsert({ where: { id: orgId }, update: {}, create: { id: orgId, name: orgName, businessUnit: "UNC", dept: line?.khoi === "VP" } });
      await tx.assetEmployee.update({
        where: { id: e.id },
        data: {
          name: w?.name ?? line?.employeeName ?? e.name, gender: w?.gender ?? e.gender, department: orgName, orgStructureId: orgId,
          dateEmployment: toDate(w?.hireDate ?? null), officialDate: toDate(w?.probationEnd ?? null), dateQuit: toDate(w?.terminationDate ?? null),
          businessEmail: w?.email ?? null, jobTitle: w?.title ?? null, mobilePhone: null, idNumber: null, dob: null,
          directSupervisorId: null, seniorManagerId: null, orgManagerId: null, employeeLevel: null,
          businessUnit: w?.companyId === UNC_COMPANY ? "UNC" : "CTD",
        },
      });
      // Size mặc định lấy lại từ chính đợt cấp thật.
      for (const l of await tx.uniformRequestLine.findMany({ where: { employeeKey: `PA:${e.id}`, sizeId: { not: null } }, select: { itemId: true, sizeId: true, actualSizeId: true } })) {
        await tx.employeeUniformSize.upsert({
          where: { employeeKey_itemId: { employeeKey: `PA:${e.id}`, itemId: l.itemId } },
          update: {},
          create: { employeeKey: `PA:${e.id}`, itemId: l.itemId, sizeId: l.actualSizeId ?? l.sizeId!, updatedById: (await tx.user.findFirstOrThrow({ where: { role: "ADMIN" } })).id },
        });
      }
    }

    // 4. Nhân viên / đơn vị test.
    await tx.assetEmployee.deleteMany({ where: { id: { in: testEmps.filter((e) => !rescue.includes(e)).map((e) => e.id) } } });
    await tx.uniformExternalEmployee.deleteMany({ where: { id: { in: testExt.map((e) => e.id) } } });
    const usedOrgs = new Set((await tx.assetEmployee.findMany({ select: { orgStructureId: true } })).map((e) => e.orgStructureId));
    const testOrgIds = (await tx.assetOrg.findMany({ where: { NOT: { id: { startsWith: LEGACY_ORG_PREFIX } } }, select: { id: true } }))
      .map((o) => o.id)
      .filter((id) => !usedOrgs.has(id));
    await tx.uniformSiteCommander.deleteMany({ where: { orgId: { in: testOrgIds } } });
    await tx.assetOrg.deleteMany({ where: { id: { in: testOrgIds } } });
  }, { timeout: 120_000 });
  console.log("\n  ✓ đã dọn dữ liệu test");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
