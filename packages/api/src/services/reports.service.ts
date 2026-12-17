import { Response } from "express";
import { prisma } from "../lib/prisma";
import { safeCsvValue, toCsvRow } from "../lib/report-utils";

export async function exportCasesCSV(
  res: Response,
  opts: { from?: Date; to?: Date; departmentId?: string; ids?: string[] }
) {
  const where: Record<string, unknown> = {};
  if (opts.departmentId) where.departmentId = opts.departmentId;
  if (opts.ids?.length)  where.id = { in: opts.ids };
  if (opts.from || opts.to) {
    where.createdAt = {};
    if (opts.from) (where.createdAt as any).gte = opts.from;
    if (opts.to)   (where.createdAt as any).lte = opts.to;
  }

  const requests = await prisma.request.findMany({
    where,
    include: {
      requester:  { select: { name: true, email: true } },
      assignee:   { select: { name: true, email: true } },
      department: { select: { displayName: true } },
      csat:       { select: { score: true } },
    },
    orderBy: { createdAt: "desc" },
    take:    5000,
  });

  // UTF-8 BOM for Excel compatibility
  const BOM = "﻿";
  const headers = [
    "ID", "Tiêu đề", "Phòng ban", "Loại", "Ưu tiên", "Trạng thái",
    "Người YC", "Email YC", "Agent", "Email Agent",
    "Thời gian tạo", "Thời gian xử lý xong", "SLA Breach", "CSAT Score",
  ];

  const rows = requests.map((r) => [
    r.id,
    r.title,
    r.department?.displayName ?? "",
    r.category,
    r.priority,
    r.status,
    r.requester?.name  ?? "",
    r.requester?.email ?? "",
    r.assignee?.name   ?? "",
    r.assignee?.email  ?? "",
    r.createdAt.toISOString(),
    r.completedAt?.toISOString() ?? "",
    r.slaBreached ? "Có" : "Không",
    r.csat?.score?.toString() ?? "",
  ].map(safeCsvValue).join(","));

  const csv = BOM + toCsvRow(headers) + "\n" + rows.join("\n");

  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="cases_export_${Date.now()}.csv"`);
  res.send(csv);
}
