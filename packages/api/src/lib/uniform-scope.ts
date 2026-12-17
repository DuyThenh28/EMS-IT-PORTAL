/**
 * Mở phạm vi PROJECT thành các đơn vị — tách khỏi middleware/uniform-auth.ts (08/10/2026) để service
 * (uniform-topup: email tuần) dùng được mà không kéo theo middleware Express.
 */
import { prisma } from "./prisma";
import { SCOPE_TYPE } from "./uniform-constants";
import { inNode, normalizeNodeKey } from "./uniform-project";

/**
 * Phạm vi "cả dự án" / "cụm" (PROJECT = một nhánh đường dẫn đơn vị Workday, lib/uniform-project.ts)
 * ⇒ thêm một phạm vi ORG cho MỖI đơn vị hiện nằm trong nhánh. Mở lúc nạp
 * quyền (mỗi request) nên đơn vị mới mở của dự án tự vào phạm vi, và mọi chỗ đang đọc ORG
 * (tìm kiếm, cần cấp, định mức, lịch sử, báo cáo) không phải biết tới loại PROJECT.
 */
export async function expandProjectScopes<T extends { scopeType: string; scopeValue: string }>(
  scopes: T[],
): Promise<Array<T | { scopeType: string; scopeValue: string }>> {
  const keys = [...new Set(
    scopes.filter((s) => s.scopeType.trim().toUpperCase() === SCOPE_TYPE.PROJECT).map((s) => normalizeNodeKey(s.scopeValue)).filter((k): k is string => !!k),
  )];
  if (keys.length === 0) return scopes;
  const prefixes = [...new Set(keys.map((k) => k.split("|")[0]))];
  const orgs = await prisma.assetOrg.findMany({
    where: { OR: prefixes.map((p) => ({ name: { startsWith: `${p}|`, mode: "insensitive" as const } })) },
    select: { id: true, name: true },
  });
  const extra = orgs
    .filter((o) => keys.some((k) => inNode(o.name, k)))
    .map((o) => ({ scopeType: SCOPE_TYPE.ORG as string, scopeValue: o.id }));
  return [...scopes, ...extra];
}

