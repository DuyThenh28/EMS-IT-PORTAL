/**
 * BÁO CÁO XUẤT HÀNG (cấp phát) theo năm tài chính — HC tải về đối chiếu.
 *
 * Nguồn: từng LƯỢT CẤP (uniform_issues) có ngày cấp trong năm tài chính ⇒ khớp với
 * cột "Xuất cấp" của kho. Mỗi lượt = một dòng chi tiết: ngày gửi, OM, yêu cầu,
 * nhân viên, đơn vị, loại cấp, món, size THỰC, số lượng, đã nhận chưa.
 * Bảng "theo vật phẩm" tính trên các dòng yêu cầu của năm: đề xuất → HC chốt →
 * đã cấp → còn chờ cấp (dòng còn mở, chốt rồi mà chưa cấp đủ).
 */
import { prisma } from "../lib/prisma";
import { fiscalYearsRange } from "../lib/uniform-fiscal-year";
import { LINE_STATUS, REQUEST_STATUS } from "../lib/uniform-constants";
import { loadAliasMap } from "./uniform-employee.service";
import { projectKeyOf } from "../lib/uniform-project";

const NO_PLACE = "Chưa rõ đơn vị";

export function kindOf(line: { isExtraRequest: boolean; employmentGroup: string | null }): string {
  if (line.isExtraRequest) return "Phát sinh";
  return line.employmentGroup === "THU_VIEC" ? "Thử việc" : "Chính thức";
}

export interface IssuanceRow {
  issuedAt: Date;
  deliveryDate: Date | null;
  omCode: string | null;
  batchNo: number;
  requestCode: string;
  requestId: string;
  employeeName: string;
  employeeCode: string | null;
  /** MSNV cũ (file Excel HC, BR-83), nối bằng dấu phẩy nếu nhiều mã. */
  employeeOldCode: string | null;
  place: string;
  khoi: string;
  kind: string;
  itemName: string;
  itemOrder: number;
  /** Thứ tự của món thực cấp (khi cấp thay) — để gom theo món thực. */
  substituteOrder: number | null;
  sizeCode: string | null;
  /** Cấp THAY bằng món khác giới (vd nữ nhận Thun nam) — tên món thực xuất kho; null = đúng món. */
  actualItemName: string | null;
  /** Ghi chú HC khi cấp thay. */
  actualNote: string | null;
  quantity: number;
  secretaryName: string | null;
  received: boolean;
  /** Năm tài chính của YÊU CẦU (cột FY của file Excel). */
  fiscalYear: number;
  employeeKey: string;
  employmentGroup: string | null;
  /** Dòng cấp phát sinh (xin vượt định mức) — Excel tách sang sheet "Cấp phát sinh". */
  isExtra: boolean;
  extraReason: string | null;
  submittedAt: Date | null;
}

/**
 * Nhận một hoặc nhiều năm (03/10/2026: bộ lọc năm tài chính cho chọn nhiều năm).
 * Nhiều năm = MỘT kỳ liền từ đầu năm sớm nhất đến cuối năm muộn nhất — chọn cách
 * quãng (2025 & 2027) vẫn tính cả 2026 ở giữa, để khớp với báo cáo tồn kho cùng kỳ.
 */
export async function getIssuanceReportDetail(
  fiscalYears: number | number[],
  filter: { place?: string; /** Phạm vi của quản lý — null/undefined = toàn bộ. */ employeeKeys?: string[] | null } = {},
) {
  const span = fiscalYearsRange(fiscalYears);
  const range = { from: span.from, to: span.to };

  const issues = await prisma.uniformIssue.findMany({
    where: {
      issuedAt: { gte: range.from, lte: range.to },
      ...(filter.employeeKeys ? { requestLine: { employeeKey: { in: filter.employeeKeys } } } : {}),
    },
    include: {
      requestLine: {
        include: {
          item: { select: { name: true, sortOrder: true } },
          size: { select: { code: true } },
          actualSize: { select: { code: true, itemId: true, item: { select: { name: true, sortOrder: true } } } },
          uniformRequest: { select: { id: true, code: true, secretaryName: true, fiscalYear: true, submittedAt: true } },
        },
      },
    },
    orderBy: [{ issuedAt: "desc" }],
  });

  // Đơn vị lấy theo hồ sơ nhân viên (asset_employees) — cùng nguồn với danh sách yêu cầu.
  const paIds = [...new Set(issues.map((i) => i.requestLine.employeeKey).filter((k) => k.startsWith("PA:")).map((k) => k.slice(3)))];
  const emps = paIds.length
    ? await prisma.assetEmployee.findMany({ where: { id: { in: paIds } }, select: { id: true, department: true } })
    : [];
  const deptOf = new Map(emps.map((e) => [e.id, e.department]));
  // Mắt Bão nhập tay (MB:…) ⇒ đơn vị trong hồ sơ nhập tay — trước 20/10/2026 hiện "Chưa rõ đơn vị".
  const mbIds = [...new Set(issues.map((i) => i.requestLine.employeeKey).filter((k) => k.startsWith("MB:")).map((k) => k.slice(3)))];
  const mbOrg = new Map(
    (mbIds.length ? await prisma.uniformExternalEmployee.findMany({ where: { id: { in: mbIds } }, select: { id: true, orgName: true } }) : [])
      .map((m) => [m.id, m.orgName]),
  );
  const placeOf = (key: string) =>
    (key.startsWith("PA:") ? deptOf.get(key.slice(3)) : key.startsWith("MB:") ? mbOrg.get(key.slice(3)) : null) ?? NO_PLACE;
  const aliasMap = await loadAliasMap(issues.map((i) => i.requestLine.employeeKey));

  const allRows: IssuanceRow[] = issues.map((i) => {
    const l = i.requestLine;
    const sub = l.actualSize && l.actualSize.itemId !== l.itemId ? l.actualSize.item : null;
    return {
      issuedAt: i.issuedAt,
      deliveryDate: i.deliveryDate,
      omCode: i.omCode,
      batchNo: i.batchNo,
      requestCode: l.uniformRequest.code,
      requestId: l.uniformRequest.id,
      employeeName: l.employeeName,
      employeeCode: l.employeeCode,
      employeeOldCode: (aliasMap.get(l.employeeKey) ?? []).filter((c) => c !== l.employeeCode).join(", ") || null,
      place: placeOf(l.employeeKey),
      khoi: l.khoi,
      kind: kindOf(l),
      itemName: l.item.name,
      itemOrder: l.item.sortOrder,
      sizeCode: (l.actualSize ?? l.size)?.code ?? null,
      actualItemName: sub?.name ?? null,
      actualNote: sub ? l.actualNote : null,
      substituteOrder: sub?.sortOrder ?? null,
      quantity: i.quantity,
      secretaryName: l.uniformRequest.secretaryName,
      received: l.status === LINE_STATUS.RECEIVED,
      fiscalYear: l.uniformRequest.fiscalYear,
      employeeKey: l.employeeKey,
      employmentGroup: l.employmentGroup,
      isExtra: l.isExtraRequest,
      extraReason: l.extraReason,
      submittedAt: l.uniformRequest.submittedAt,
    };
  });

  const places = [...new Set(allRows.map((r) => r.place))].sort((a, b) => a.localeCompare(b, "vi"));
  const rows = filter.place ? allRows.filter((r) => r.place === filter.place) : allRows;

  // Theo đơn vị
  const byPlaceMap = new Map<string, { place: string; quantity: number; employees: Set<string>; pendingReceipt: number; omCodes: Set<string> }>();
  for (const r of rows) {
    const cur = byPlaceMap.get(r.place) ?? { place: r.place, quantity: 0, employees: new Set(), pendingReceipt: 0, omCodes: new Set() };
    cur.quantity += r.quantity;
    cur.employees.add(`${r.employeeCode ?? r.employeeName}`);
    if (!r.received) cur.pendingReceipt += r.quantity;
    if (r.omCode) cur.omCodes.add(r.omCode);
    byPlaceMap.set(r.place, cur);
  }
  const byPlace = [...byPlaceMap.values()]
    .map((p) => ({ place: p.place, quantity: p.quantity, employees: p.employees.size, pendingReceipt: p.pendingReceipt, omCount: p.omCodes.size }))
    .sort((a, b) => b.quantity - a.quantity);

  // Theo vật phẩm × size (số đã xuất) — theo MÓN THỰC rời kho: nữ nhận Thun nam L cộng vào Thun nam L,
  // kèm "trong đó cấp thay" để HC biết bao nhiêu áo nam đã phát cho nữ (13/10/2026).
  const bySizeMap = new Map<string, { itemName: string; itemOrder: number; sizeCode: string | null; quantity: number; substituted: number }>();
  for (const r of rows) {
    const name = r.actualItemName ?? r.itemName;
    const key = `${name}::${r.sizeCode ?? "_"}`;
    const cur = bySizeMap.get(key) ?? { itemName: name, itemOrder: r.substituteOrder ?? r.itemOrder, sizeCode: r.sizeCode, quantity: 0, substituted: 0 };
    cur.quantity += r.quantity;
    if (r.actualItemName) cur.substituted += r.quantity;
    bySizeMap.set(key, cur);
  }
  const bySize = [...bySizeMap.values()].sort((a, b) => a.itemOrder - b.itemOrder || (a.sizeCode ?? "").localeCompare(b.sizeCode ?? ""));

  // Theo vật phẩm: đề xuất → chốt → đã cấp → còn chờ cấp (yêu cầu của năm tài chính)
  const lines = await prisma.uniformRequestLine.findMany({
    where: {
      uniformRequest: { fiscalYear: { in: span.spanYears }, status: { notIn: [REQUEST_STATUS.CANCELLED, REQUEST_STATUS.DRAFT] } },
      status: { not: LINE_STATUS.CANCELLED },
      ...(filter.employeeKeys ? { employeeKey: { in: filter.employeeKeys } } : {}),
    },
    select: {
      employeeKey: true, qtyRequested: true, qtyApproved: true, qtyIssued: true, status: true,
      item: { select: { name: true, sortOrder: true } },
    },
  });
  const byItemMap = new Map<string, { itemName: string; order: number; requested: number; approved: number; issued: number; waiting: number }>();
  for (const l of lines) {
    if (filter.place && placeOf(l.employeeKey) !== filter.place) continue;
    const cur = byItemMap.get(l.item.name) ?? { itemName: l.item.name, order: l.item.sortOrder, requested: 0, approved: 0, issued: 0, waiting: 0 };
    cur.requested += l.qtyRequested;
    const decided = l.status !== LINE_STATUS.PENDING;
    if (decided) cur.approved += l.qtyApproved;
    cur.issued += l.qtyIssued;
    if (decided && l.status !== LINE_STATUS.REJECTED) cur.waiting += Math.max(l.qtyApproved - l.qtyIssued, 0);
    byItemMap.set(l.item.name, cur);
  }
  const byItem = [...byItemMap.values()].sort((a, b) => a.order - b.order);

  return {
    /** Năm muộn nhất của kỳ — giữ cho chỗ cũ chỉ biết một năm. */
    fiscalYear: span.last,
    fiscalYears: span.fiscalYears,
    shortLabel: span.shortLabel,
    label: span.label,
    contiguous: span.contiguous,
    from: range.from,
    to: range.to,
    places,
    summary: {
      quantity: rows.reduce((s, r) => s + r.quantity, 0),
      employees: new Set(rows.map((r) => r.employeeCode ?? r.employeeName)).size,
      omCount: new Set(rows.map((r) => r.omCode).filter(Boolean)).size,
      pendingReceipt: rows.filter((r) => !r.received).reduce((s, r) => s + r.quantity, 0),
    },
    byPlace,
    byItem,
    bySize,
    rows,
  };
}

// ─── Site / BO (Thy 20/10/2026) ──────────────────────────────────────────────

export type UnitKind = "SITE" | "BO";

const normName = (v: string) => v.normalize("NFC").replace(/\s+/g, " ").trim().toUpperCase();

/**
 * Công trường (Site) hay văn phòng (BO) của từng lượt cấp — chia hai bảng ở sheet Tổng hợp của báo cáo xuất hàng.
 * Mắt Bão KHÔNG thành bảng riêng: họ làm ở đâu tính vào đó (Thy 20/10/2026).
 *   1. Người Workday (PA:…) ⇒ đơn vị Workday của họ: asset_orgs.dept (true = phòng ban ⇒ BO).
 *   2. Không có ⇒ tên đơn vị trùng một asset_orgs ⇒ theo dept của đơn vị đó (Mắt Bão nhập tay, sự kiện).
 *   3. Còn lại ⇒ khối của dòng (VP ⇒ BO, SITE ⇒ Site); tên dạng "CTD|DỰ ÁN…" ⇒ Site; Mắt Bão mặc định Site.
 */
export async function unitKindResolver(entries: { employeeKey: string | null; khoi: string | null; place: string }[]) {
  const paIds = [...new Set(entries.map((e) => e.employeeKey).filter((k): k is string => !!k && k.startsWith("PA:")).map((k) => k.slice(3)))];
  const emps = paIds.length
    ? await prisma.assetEmployee.findMany({ where: { id: { in: paIds } }, select: { id: true, orgStructureId: true } })
    : [];
  const orgIds = [...new Set(emps.map((e) => e.orgStructureId).filter((x): x is string => !!x))];
  const names = [...new Set(entries.map((e) => e.place).filter(Boolean))];
  const orgs = orgIds.length || names.length
    ? await prisma.assetOrg.findMany({ where: { OR: [{ id: { in: orgIds } }, { name: { in: names } }] }, select: { id: true, name: true, dept: true } })
    : [];
  const deptById = new Map(orgs.map((o) => [o.id, o.dept]));
  const deptByName = new Map(orgs.map((o) => [normName(o.name), o.dept]));
  const orgOfEmp = new Map(emps.map((e) => [e.id, e.orgStructureId]));

  return (e: { employeeKey: string | null; khoi: string | null; place: string }): UnitKind => {
    const org = e.employeeKey?.startsWith("PA:") ? orgOfEmp.get(e.employeeKey.slice(3)) : null;
    const byId = org ? deptById.get(org) : undefined;
    if (byId !== undefined) return byId ? "BO" : "SITE";
    const byName = e.place ? deptByName.get(normName(e.place)) : undefined;
    if (byName !== undefined) return byName ? "BO" : "SITE";
    if (e.khoi === "VP") return "BO";
    if (e.khoi === "SITE" || e.khoi === "MAT_BAO" || projectKeyOf(e.place)) return "SITE";
    return "BO";
  };
}

/** Tên dòng của bảng Site (sheet Tổng hợp báo cáo xuất hàng): gom theo DỰ ÁN ("CTD|ECOPARK VINH") — các tổ đội / văn phòng công trường cùng dự án cộng chung. */
export function siteLabelOf(place: string): string {
  return projectKeyOf(place) ?? place;
}

/** Thứ tự cột món: đồ nam → đồ nữ → món không theo giới (Thun nam, Sơ mi nam, Thun nữ, Sổ tay, VPP). */
export async function itemColumns() {
  const items = await prisma.uniformItem.findMany({
    where: { isActive: true },
    select: { id: true, name: true, gender: true, hasSize: true, sortOrder: true },
  });
  const rank = (g: string | null) => (g === "NAM" ? 0 : g === "NU" ? 1 : 2);
  return items.sort((a, b) => rank(a.gender) - rank(b.gender) || a.sortOrder - b.sortOrder);
}
