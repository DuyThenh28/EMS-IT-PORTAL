/**
 * NẠP ẢNH CHỤP DỮ LIỆU ĐỒNG PHỤC (prisma/seed-uniform-snapshot.data.ts) VÀO DB.
 *
 *   pnpm --filter @ctd/api db:seed-uniform-snapshot
 *
 * Đưa module đồng phục về ĐÚNG trạng thái lúc chụp — chạy lại bao nhiêu lần cũng
 * ra cùng một kết quả:
 *   1. XOÁ SẠCH dữ liệu đồng phục hiện có (yêu cầu + vỏ Request, kho, định mức,
 *      danh mục, phân quyền, đổi size…). Nhật ký (uniform_audit_logs, sync runs)
 *      được giữ nguyên.
 *   2. Đổ lại từ ảnh chụp, giữ nguyên id.
 *
 * Người dùng ghép theo EMAIL: máy đã có tài khoản thì dùng tài khoản đó (không
 * đổi mật khẩu); chưa có thì tạo mới với mật khẩu test `test123456`.
 * Nhân sự / đơn vị (asset_employees, asset_orgs) chỉ upsert — không xoá dữ liệu
 * Power Automate có sẵn.
 *
 * ⚠️ Chỉ chạy trên DB localhost. Ép chạy nơi khác: UNIFORM_SNAPSHOT_FORCE=1.
 */
import "dotenv/config";
import { Prisma, PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { UNIFORM_SNAPSHOT } from "./seed-uniform-snapshot.data";
import { UNIFORM_REQUEST_CATEGORY } from "../src/lib/uniform-constants";

const prisma = new PrismaClient();
const TEST_PASSWORD = "test123456";
type Row = Record<string, unknown>;

function assertLocalDatabase(): void {
  if (process.env.UNIFORM_SNAPSHOT_FORCE === "1") return;
  const url = process.env.DIRECT_DATABASE_URL ?? process.env.DATABASE_URL ?? "";
  if (!/@(localhost|127\.0\.0\.1|\[::1\])[:/]/.test(url)) {
    console.error(
      "❌ DATABASE_URL không trỏ về localhost — từ chối nạp ảnh chụp (script này XOÁ dữ liệu đồng phục trước khi nạp).\n" +
        "   Chắc chắn muốn chạy: UNIFORM_SNAPSHOT_FORCE=1 pnpm --filter @ctd/api db:seed-uniform-snapshot",
    );
    process.exit(1);
  }
}

/** Trường Json của từng model — null phải gửi là Prisma.DbNull, không phải null trần. */
const JSON_FIELDS = new Map<string, Set<string>>(
  Prisma.dmmf.datamodel.models.map((m) => [m.name, new Set(m.fields.filter((f) => f.type === "Json").map((f) => f.name))]),
);

/** Đổi id người dùng của máy chụp sang id trên máy này; null ở trường Json ⇒ DbNull. */
function prepare(model: string, rows: readonly Row[], userMap: Map<string, string>): Row[] {
  const jsonFields = JSON_FIELDS.get(model) ?? new Set<string>();
  return rows.map((row) => {
    const out: Row = {};
    for (const [k, v] of Object.entries(row)) {
      if (typeof v === "string" && userMap.has(v)) out[k] = userMap.get(v);
      else if (v === null && jsonFields.has(k)) out[k] = Prisma.DbNull;
      else out[k] = v;
    }
    return out;
  });
}

async function main() {
  assertLocalDatabase();
  const S = UNIFORM_SNAPSHOT;
  console.log(`Nạp ảnh chụp đồng phục lúc ${S.exportedAt}…`);

  // ── 1. Người dùng: ghép theo email ─────────────────────────────────────────
  const userMap = new Map<string, string>();
  const hash = await bcrypt.hash(TEST_PASSWORD, 10);
  for (const u of S.users as Row[]) {
    const email = String(u.email);
    const existing = await prisma.user.findUnique({ where: { email }, select: { id: true } });
    const target =
      existing ??
      (await prisma.user.create({
        data: { email, name: String(u.name), role: String(u.role), extraRoles: String(u.extraRoles ?? ""), passwordHash: hash },
        select: { id: true },
      }));
    userMap.set(String(u.id), target.id);
  }

  // ── 2. Xoá dữ liệu đồng phục hiện có (con trước, cha sau) ───────────────────
  await prisma.uniformSizeExchange.deleteMany();
  await prisma.uniformStatusHistory.deleteMany();
  await prisma.uniformReceipt.deleteMany();
  await prisma.uniformIssue.deleteMany();
  await prisma.uniformRequestLine.deleteMany();
  await prisma.uniformRequest.deleteMany();
  await prisma.request.deleteMany({ where: { category: UNIFORM_REQUEST_CATEGORY } });
  await prisma.uniformEntitlementAdjustment.deleteMany();
  await prisma.uniformStockDocumentLine.deleteMany();
  await prisma.uniformStockDocument.deleteMany();
  await prisma.uniformStockTransaction.deleteMany();
  await prisma.uniformSupplier.deleteMany();
  await prisma.uniformSiteCommander.deleteMany();
  await prisma.uniformSecretaryScope.deleteMany();
  await prisma.uniformRoleAssignment.deleteMany();
  await prisma.employeeUniformSize.deleteMany();
  await prisma.uniformEmployeeAlias.deleteMany();
  await prisma.uniformExternalEmployee.deleteMany();
  await prisma.uniformPolicyLine.deleteMany();
  await prisma.uniformPolicyGroup.deleteMany();
  await prisma.uniformPolicyAttachment.deleteMany();
  await prisma.uniformPolicy.deleteMany();
  await prisma.uniformSize.deleteMany();
  await prisma.uniformItem.deleteMany();
  await prisma.uniformBuRegion.deleteMany();

  // ── 3. Nhân sự / đơn vị: upsert, cha trước con ──────────────────────────────
  const orgs = S.assetOrgs as Row[];
  const byId = new Map(orgs.map((o) => [String(o.id), o]));
  const depth = (o: Row): number => (o.parentId && byId.has(String(o.parentId)) ? 1 + depth(byId.get(String(o.parentId))!) : 0);
  for (const o of [...orgs].sort((a, b) => depth(a) - depth(b))) {
    const data = prepare("AssetOrg", [o], userMap)[0] as Prisma.AssetOrgUncheckedCreateInput;
    await prisma.assetOrg.upsert({ where: { id: String(o.id) }, create: data, update: data });
  }
  for (const e of prepare("AssetEmployee", S.assetEmployees, userMap)) {
    const data = e as Prisma.AssetEmployeeUncheckedCreateInput;
    await prisma.assetEmployee.upsert({ where: { id: String(e.id) }, create: data, update: data });
  }

  // ── 4. Đổ lại theo thứ tự khoá ngoại ────────────────────────────────────────
  const put = async (model: string, rows: readonly Row[], create: (data: Row[]) => Promise<unknown>) => {
    if (rows.length === 0) return;
    await create(prepare(model, rows, userMap));
    console.log(`  ${model.padEnd(30)} ${rows.length}`);
  };
  /* eslint-disable @typescript-eslint/no-explicit-any */
  await put("UniformBuRegion", S.buRegions, (data) => prisma.uniformBuRegion.createMany({ data: data as any }));
  await put("UniformItem", S.items, (data) => prisma.uniformItem.createMany({ data: data as any }));
  await put("UniformSize", S.sizes, (data) => prisma.uniformSize.createMany({ data: data as any }));
  // Phiên bản định mức trỏ về bản gốc (basedOnId) ⇒ tạo trước không có liên kết, nối sau.
  await put("UniformPolicy", (S.policies as Row[]).map((p) => ({ ...p, basedOnId: null })), (data) => prisma.uniformPolicy.createMany({ data: data as any }));
  for (const p of S.policies as Row[]) {
    if (p.basedOnId) await prisma.uniformPolicy.update({ where: { id: String(p.id) }, data: { basedOnId: String(p.basedOnId) } });
  }
  await put("UniformPolicyGroup", S.policyGroups, (data) => prisma.uniformPolicyGroup.createMany({ data: data as any }));
  await put("UniformPolicyLine", S.policyLines, (data) => prisma.uniformPolicyLine.createMany({ data: data as any }));
  await put("UniformExternalEmployee", S.externalEmployees, (data) => prisma.uniformExternalEmployee.createMany({ data: data as any }));
  await put("UniformEmployeeAlias", S.aliases, (data) => prisma.uniformEmployeeAlias.createMany({ data: data as any }));
  await put("EmployeeUniformSize", S.employeeSizes, (data) => prisma.employeeUniformSize.createMany({ data: data as any }));
  await put("UniformRoleAssignment", S.roleAssignments, (data) => prisma.uniformRoleAssignment.createMany({ data: data as any }));
  await put("UniformSecretaryScope", S.secretaryScopes, (data) => prisma.uniformSecretaryScope.createMany({ data: data as any }));
  await put("UniformSiteCommander", S.siteCommanders, (data) => prisma.uniformSiteCommander.createMany({ data: data as any }));
  await put("UniformSupplier", S.suppliers, (data) => prisma.uniformSupplier.createMany({ data: data as any }));
  await put("UniformStockTransaction", S.stockTransactions, (data) => prisma.uniformStockTransaction.createMany({ data: data as any }));
  await put("UniformStockDocument", S.stockDocuments, (data) => prisma.uniformStockDocument.createMany({ data: data as any }));
  await put("UniformStockDocumentLine", S.stockDocumentLines, (data) => prisma.uniformStockDocumentLine.createMany({ data: data as any }));
  await put("UniformEntitlementAdjustment", S.adjustments, (data) => prisma.uniformEntitlementAdjustment.createMany({ data: data as any }));
  await put("Request", S.requestShells, (data) => prisma.request.createMany({ data: data as any }));
  await put("UniformRequest", S.requests, (data) => prisma.uniformRequest.createMany({ data: data as any }));
  await put("UniformRequestLine", S.requestLines, (data) => prisma.uniformRequestLine.createMany({ data: data as any }));
  await put("UniformIssue", S.issues, (data) => prisma.uniformIssue.createMany({ data: data as any }));
  await put("UniformReceipt", S.receipts, (data) => prisma.uniformReceipt.createMany({ data: data as any }));
  await put("UniformStatusHistory", S.statusHistory, (data) => prisma.uniformStatusHistory.createMany({ data: data as any }));
  await put("UniformSizeExchange", S.sizeExchanges, (data) => prisma.uniformSizeExchange.createMany({ data: data as any }));
  /* eslint-enable @typescript-eslint/no-explicit-any */

  const created = [...userMap.values()].length;
  console.log(`✅ Xong. ${created} tài khoản được ghép theo email (tài khoản mới có mật khẩu ${TEST_PASSWORD}).`);
}

main()
  .catch((err) => {
    console.error("❌ Nạp ảnh chụp thất bại:", err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
