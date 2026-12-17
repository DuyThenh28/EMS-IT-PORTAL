import { prisma } from "./prisma";
import { type ReportFilters, toCsvRow } from "./report-utils";

const MAX_REPORT_ROWS = 5000;

function buildDateFilter(filters: ReportFilters) {
  const createdAt: Record<string, Date> = {};
  if (filters.from) createdAt.gte = filters.from;
  if (filters.to)   createdAt.lte = filters.to;
  return Object.keys(createdAt).length ? createdAt : undefined;
}

// ── INCIDENT_SUMMARY ─────────────────────────────────────────────────────────

async function incidentSummary(filters: ReportFilters) {
  const where: Record<string, unknown> = {};
  if (filters.departmentId) where.departmentId = filters.departmentId;
  const createdAt = buildDateFilter(filters);
  if (createdAt) where.createdAt = createdAt;

  const requests = await prisma.request.findMany({
    where,
    include: {
      requester:  { select: { name: true, email: true } },
      assignee:   { select: { name: true } },
      department: { select: { displayName: true } },
      csat:       { select: { score: true } },
    },
    orderBy: { createdAt: "desc" },
    take: MAX_REPORT_ROWS,
  });

  const headers = ["ID", "Tiêu đề", "Phòng ban", "Loại", "Ưu tiên", "Trạng thái",
    "Người YC", "Agent", "Thời gian tạo", "Thời gian xử lý xong", "SLA Breached", "CSAT"];

  const rows = requests.map((r) => [
    r.id,
    r.title,
    r.department?.displayName ?? "",
    r.category,
    r.priority,
    r.status,
    r.requester.email,
    r.assignee?.name ?? "",
    r.createdAt.toISOString(),
    r.completedAt?.toISOString() ?? "",
    r.slaBreached ? "Có" : "Không",
    r.csat?.score ?? "",
  ]);

  const csv = [toCsvRow(headers), ...rows.map(toCsvRow)].join("\r\n");
  return { data: requests, csv };
}

// ── SLA_PERFORMANCE ──────────────────────────────────────────────────────────

async function slaPerformance(filters: ReportFilters) {
  const where: Record<string, unknown> = {};
  if (filters.departmentId) where.departmentId = filters.departmentId;
  const createdAt = buildDateFilter(filters);
  if (createdAt) where.createdAt = createdAt;

  const [totals, breaches] = await Promise.all([
    prisma.request.groupBy({
      by: ["departmentId"],
      where,
      _count: { _all: true },
    }),
    prisma.request.groupBy({
      by: ["departmentId"],
      where: { ...where, OR: [{ slaBreached: true }, { status: { in: ["PENDING_APPROVAL", "OPEN", "IN_PROGRESS"] }, slaDeadline: { lte: new Date() } }] },
      _count: { _all: true },
    }),
  ]);
  const total = totals.reduce((sum, row) => sum + row._count._all, 0);
  const breached = breaches.reduce((sum, row) => sum + row._count._all, 0);
  const slaRate    = total > 0 ? (((total - breached) / total) * 100).toFixed(1) : "N/A";

  const deptIds = totals.map((row) => row.departmentId).filter((id): id is string => Boolean(id));
  const departments = deptIds.length
    ? await prisma.department.findMany({ where: { id: { in: deptIds } }, select: { id: true, displayName: true } })
    : [];
  const deptNames = new Map(departments.map((d) => [d.id, d.displayName]));
  const breachedByDept = new Map(breaches.map((row) => [row.departmentId ?? "", row._count._all]));
  const byDept = totals.map((row) => ({
    dept: row.departmentId ? deptNames.get(row.departmentId) ?? "N/A" : "N/A",
    total: row._count._all,
    breached: breachedByDept.get(row.departmentId ?? "") ?? 0,
  }));

  const headers = ["Phòng ban", "Tổng", "Vi phạm SLA", "Tỉ lệ tuân thủ (%)"];
  const rows = byDept.map((d) => [
    d.dept, d.total, d.breached,
    d.total > 0 ? (((d.total - d.breached) / d.total) * 100).toFixed(1) : "N/A",
  ]);

  const summary = [["Tổng request", "Vi phạm SLA", "Tỉ lệ tuân thủ (%)"], [total, breached, slaRate]];
  const csv = [...summary.map(toCsvRow), "", toCsvRow(headers), ...rows.map(toCsvRow)].join("\r\n");
  return { data: { total, breached, slaRate, byDept }, csv };
}

// ── ASSET_INVENTORY ──────────────────────────────────────────────────────────

async function assetInventory(filters: ReportFilters) {
  const where: Record<string, unknown> = {};
  if (filters.departmentId) where.assignedDeptId = filters.departmentId;

  const assets = await prisma.asset.findMany({
    where,
    include: {
      assignedTo:   { select: { name: true, email: true } },
      assignedDept: { select: { displayName: true } },
    },
    orderBy: { createdAt: "asc" },
    take: MAX_REPORT_ROWS,
  });

  const headers = ["Asset Tag", "Tên", "Loại", "Danh mục", "Trạng thái",
    "Assigned To", "Phòng ban", "Vendor", "Ngày mua", "Bảo hành đến", "Chi phí"];

  const rows = assets.map((a) => [
    a.assetTag, a.name, a.type, a.category, a.status,
    a.assignedTo?.email ?? "",
    a.assignedDept?.displayName ?? "",
    a.vendor ?? "",
    a.purchaseDate?.toISOString().split("T")[0] ?? "",
    a.warrantyUntil?.toISOString().split("T")[0] ?? "",
    a.cost ?? "",
  ]);

  const csv = [toCsvRow(headers), ...rows.map(toCsvRow)].join("\r\n");
  return { data: assets, csv };
}

// ── CSAT_SUMMARY ─────────────────────────────────────────────────────────────

async function csatSummary(filters: ReportFilters) {
  const where: Record<string, unknown> = {};
  if (filters.departmentId) where.request = { departmentId: filters.departmentId };
  const submittedAt = buildDateFilter(filters);
  if (submittedAt) where.submittedAt = submittedAt;

  const [responses, aggregate] = await Promise.all([
    prisma.csatResponse.findMany({
    where,
    include: {
      request: {
        select: {
          id: true, title: true,
          department: { select: { displayName: true } },
          assignee:   { select: { name: true } },
        },
      },
    },
    orderBy: { submittedAt: "desc" },
    take: MAX_REPORT_ROWS,
    }),
    prisma.csatResponse.aggregate({
      where,
      _avg: { score: true },
      _count: { _all: true },
    }),
  ]);

  const avg = aggregate._count._all > 0 && aggregate._avg.score != null
    ? aggregate._avg.score.toFixed(2)
    : "N/A";

  const headers = ["Request ID", "Tiêu đề", "Phòng ban", "Agent", "CSAT Score", "Nhận xét", "Ngày gửi"];
  const rows = responses.map((r) => [
    r.requestId, r.request.title,
    r.request.department?.displayName ?? "",
    r.request.assignee?.name ?? "",
    r.score,
    r.comment ?? "",
    r.submittedAt.toISOString(),
  ]);

  const summary = [["Tổng phản hồi", "Điểm TB"], [aggregate._count._all, avg]];
  const csv = [...summary.map(toCsvRow), "", toCsvRow(headers), ...rows.map(toCsvRow)].join("\r\n");
  return { data: { avg, total: aggregate._count._all, responses }, csv };
}

// ── Public API ────────────────────────────────────────────────────────────────

export async function generateReport(
  type: string,
  filters: ReportFilters,
): Promise<{ data: unknown; csv: string }> {
  switch (type) {
    case "INCIDENT_SUMMARY": return incidentSummary(filters);
    case "SLA_PERFORMANCE":  return slaPerformance(filters);
    case "ASSET_INVENTORY":  return assetInventory(filters);
    case "CSAT_SUMMARY":     return csatSummary(filters);
    default: throw new Error(`Unknown report type: ${type}`);
  }
}
