/**
 * XUẤT ẢNH CHỤP DỮ LIỆU ĐỒNG PHỤC → prisma/seed-uniform-snapshot.data.ts
 *
 *   pnpm --filter @ctd/api db:export-uniform-snapshot
 *
 * Chụp nguyên trạng DB hiện tại của module đồng phục (danh mục, định mức, phân
 * quyền, kho, yêu cầu, đổi size…) để máy khác nạp lại đúng trạng thái đó bằng
 * `db:seed-uniform-snapshot`. Người dùng ghi theo EMAIL (id mỗi máy một khác),
 * KHÔNG ghi mật khẩu.
 *
 * Không chụp: nhật ký (uniform_audit_logs, uniform_sync_runs), log email, file
 * đính kèm (văn bản căn cứ, ảnh cấp phát sinh — file nằm trên đĩa, không trong DB).
 */
import "dotenv/config";
import fs from "fs";
import path from "path";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  const [
    items, sizes, policies, policyGroups, policyLines, buRegions, externalEmployees, aliases, employeeSizes,
    roleAssignments, secretaryScopes, siteCommanders, suppliers, stockDocuments, stockDocumentLines,
    stockTransactions, adjustments, requests, requestLines, issues, receipts, statusHistory, sizeExchanges,
  ] = await Promise.all([
    prisma.uniformItem.findMany({ orderBy: { sortOrder: "asc" } }),
    prisma.uniformSize.findMany({ orderBy: [{ itemId: "asc" }, { sortOrder: "asc" }] }),
    prisma.uniformPolicy.findMany({ orderBy: { createdAt: "asc" } }),
    prisma.uniformPolicyGroup.findMany(),
    prisma.uniformPolicyLine.findMany(),
    prisma.uniformBuRegion.findMany(),
    prisma.uniformExternalEmployee.findMany(),
    prisma.uniformEmployeeAlias.findMany(),
    prisma.employeeUniformSize.findMany(),
    prisma.uniformRoleAssignment.findMany(),
    prisma.uniformSecretaryScope.findMany(),
    prisma.uniformSiteCommander.findMany(),
    prisma.uniformSupplier.findMany(),
    prisma.uniformStockDocument.findMany({ orderBy: { createdAt: "asc" } }),
    prisma.uniformStockDocumentLine.findMany(),
    prisma.uniformStockTransaction.findMany({ orderBy: { createdAt: "asc" } }),
    prisma.uniformEntitlementAdjustment.findMany(),
    prisma.uniformRequest.findMany({ orderBy: { createdAt: "asc" } }),
    prisma.uniformRequestLine.findMany(),
    prisma.uniformIssue.findMany(),
    prisma.uniformReceipt.findMany(),
    prisma.uniformStatusHistory.findMany({ orderBy: { createdAt: "asc" } }),
    prisma.uniformSizeExchange.findMany(),
  ]);

  // Vỏ Request của các yêu cầu đồng phục (D1) — bỏ các khoá sang bảng khác của lõi.
  const shellIds = requests.map((r) => r.requestId).filter((x): x is string => !!x);
  const requestShells = (await prisma.request.findMany({ where: { id: { in: shellIds } } })).map((r) => ({
    ...r,
    departmentId: null,
    catalogItemId: null,
    botInboundEventId: null,
    assigneeId: null,
  }));

  // Nhân sự + đơn vị mà dữ liệu đồng phục nhắc tới (qua dòng yêu cầu, phạm vi, CHT).
  const paIds = new Set<string>();
  for (const k of [...requestLines.map((l) => l.employeeKey), ...employeeSizes.map((s) => s.employeeKey), ...adjustments.map((a) => a.employeeKey)]) {
    if (k.startsWith("PA:")) paIds.add(k.slice(3));
  }
  const assetEmployees = await prisma.assetEmployee.findMany({
    where: {
      OR: [
        { id: { in: [...paIds] } },
        { orgStructureId: { in: [...secretaryScopes.filter((s) => s.scopeType === "ORG").map((s) => s.scopeValue), ...siteCommanders.map((c) => c.orgId)] } },
      ],
    },
  });
  const orgIds = new Set<string>([
    ...assetEmployees.map((e) => e.orgStructureId).filter((x): x is string => !!x),
    ...secretaryScopes.filter((s) => s.scopeType === "ORG").map((s) => s.scopeValue),
    ...siteCommanders.map((c) => c.orgId),
  ]);
  // Kéo cả đơn vị cha để cây tổ chức không đứt.
  let frontier = [...orgIds];
  while (frontier.length) {
    const rows = await prisma.assetOrg.findMany({ where: { id: { in: frontier } }, select: { parentId: true } });
    frontier = rows.map((r) => r.parentId).filter((p): p is string => !!p && !orgIds.has(p));
    frontier.forEach((p) => orgIds.add(p));
  }
  const assetOrgs = await prisma.assetOrg.findMany({ where: { id: { in: [...orgIds] } } });

  // Mọi id người dùng xuất hiện ở bất kỳ đâu trong ảnh chụp ⇒ ghi lại email để ghép.
  const allRows: unknown[] = [
    items, sizes, policies, policyGroups, policyLines, externalEmployees, aliases, employeeSizes, roleAssignments,
    secretaryScopes, siteCommanders, suppliers, stockDocuments, stockDocumentLines, stockTransactions, adjustments,
    requests, requestLines, issues, receipts, statusHistory, sizeExchanges, requestShells,
  ];
  const users = await prisma.user.findMany({ select: { id: true, email: true, name: true, role: true, extraRoles: true } });
  const json = JSON.stringify(allRows);
  const referencedUsers = users.filter((u) => json.includes(`"${u.id}"`));

  const snapshot = {
    exportedAt: new Date().toISOString(),
    users: referencedUsers,
    assetOrgs, assetEmployees, buRegions,
    items, sizes, policies, policyGroups, policyLines,
    externalEmployees, aliases, employeeSizes,
    roleAssignments, secretaryScopes, siteCommanders,
    suppliers, stockDocuments, stockDocumentLines, stockTransactions,
    adjustments, requestShells, requests, requestLines, issues, receipts, statusHistory, sizeExchanges,
  };

  const out = path.join(__dirname, "seed-uniform-snapshot.data.ts");
  const counts = Object.entries(snapshot)
    .filter(([, v]) => Array.isArray(v))
    .map(([k, v]) => ` *   ${k.padEnd(20)} ${(v as unknown[]).length}`)
    .join("\n");
  fs.writeFileSync(
    out,
    `/* eslint-disable */
/**
 * ẢNH CHỤP DỮ LIỆU ĐỒNG PHỤC — TỰ SINH, KHÔNG SỬA TAY.
 * Sinh lại: pnpm --filter @ctd/api db:export-uniform-snapshot
 * Nạp vào DB: pnpm --filter @ctd/api db:seed-uniform-snapshot
 * Chụp lúc: ${snapshot.exportedAt}
${counts}
 */
export const UNIFORM_SNAPSHOT: Record<string, any> = ${JSON.stringify(snapshot, null, 1)};
`,
    "utf8",
  );
  console.log(`✅ Đã ghi ${path.relative(process.cwd(), out)}\n${counts.replace(/ \* /g, "")}`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
