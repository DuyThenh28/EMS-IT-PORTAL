/**
 * Nhật ký module Đồng phục — chỉ đọc, cho HC / quản trị.
 *
 *   GET /api/uniform/audit?area=&entityId=&limit=&offset=  — thay đổi dữ liệu (BR-02)
 *   GET /api/uniform/audit/sync-runs?limit=                 — lịch sử đồng bộ Workday
 */
import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { requireAuth } from "../middleware/auth";
import { attachUniformActor, requireUniformAccess, requireUniformAdmin } from "../middleware/uniform-auth";
import { handleError } from "../lib/handle-error";
import { AppError } from "../lib/app-error";

const router = Router();
// Thy 05/10/2026: nhật ký thay đổi + lịch sử đồng bộ Workday CHỈ Admin (ADMIN/IT hệ thống hoặc ADMIN
// module) — Hành chính không xem.
router.use(requireAuth, attachUniformActor, requireUniformAccess, requireUniformAdmin);

const listSchema = z.object({
  area: z.enum(["CATALOG", "POLICY", "STOCK", "EMPLOYEE", "REQUEST", "PERMISSION", "CAMPAIGN"]).optional(),
  entityId: z.string().trim().max(100).optional(),
  search: z.string().trim().max(100).optional(),
  result: z.enum(["ok", "fail"]).optional(),
  days: z.coerce.number().int().min(1).max(3650).optional(),
  format: z.enum(["json", "csv"]).default("json"),
  limit: z.coerce.number().int().min(1).max(100).default(30),
  offset: z.coerce.number().int().min(0).default(0),
});

type AuditRow = Awaited<ReturnType<typeof prisma.uniformAuditLog.findMany>>[number];

/**
 * Tên dễ đọc cho bản ghi bị tác động (Thy 05/11/2026): mã yêu cầu DP-…, tên chiến dịch / đơn vị, mã phiếu,
 * thay cho id cuid. Lấy từ đường dẫn thật + body trả về.
 */
async function targets(rows: AuditRow[]): Promise<Map<string, string>> {
  const req = new Set<string>(); const camp = new Set<string>(); const unit = new Set<string>();
  const parts = (p: string | null) => (p ?? "").split("/");
  for (const r of rows) {
    const s = parts(r.path);
    const at = (k: string) => { const i = s.indexOf(k); return i >= 0 ? s[i + 1] : undefined; };
    const rid = at("requests"); if (rid && /^c[a-z0-9]{20,}$/i.test(rid)) req.add(rid);
    const cid = at("campaigns"); if (cid && /^c[a-z0-9]{20,}$/i.test(cid)) camp.add(cid);
    const uid = at("units"); if (uid) unit.add(uid);
  }
  const [rq, cp, un] = await Promise.all([
    req.size ? prisma.uniformRequest.findMany({ where: { id: { in: [...req] } }, select: { id: true, code: true } }) : [],
    camp.size ? prisma.uniformCampaign.findMany({ where: { id: { in: [...camp] } }, select: { id: true, code: true, name: true } }) : [],
    unit.size ? prisma.uniformCampaignUnit.findMany({ where: { id: { in: [...unit] } }, select: { id: true, name: true } }) : [],
  ]);
  const names = new Map<string, string>();
  for (const x of rq) names.set(x.id, x.code);
  for (const x of cp) names.set(x.id, x.name);
  for (const x of un) names.set(x.id, x.name);
  const out = new Map<string, string>();
  for (const r of rows) {
    const s = parts(r.path);
    const bits = s.map((seg) => names.get(seg)).filter(Boolean) as string[];
    const after = r.after as Record<string, unknown> | null;
    const payload = r.payload as Record<string, unknown> | null;
    const code = [after?.code, payload?.code].find((v) => typeof v === "string") as string | undefined;
    if (code && !bits.includes(code)) bits.push(code);
    if (!bits.length) {
      const name = [after?.name, payload?.name, after?.fullName, payload?.fullName].find((v) => typeof v === "string") as string | undefined;
      if (name) bits.push(name);
    }
    if (bits.length) out.set(r.id, bits.join(" › "));
  }
  return out;
}

const csvCell = (v: unknown) => {
  const s = v === null || v === undefined ? "" : typeof v === "string" ? v : JSON.stringify(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

router.get("/", async (req, res) => {
  try {
    const parsed = listSchema.safeParse(req.query);
    if (!parsed.success) throw new AppError(parsed.error.issues[0]?.message ?? "Tham số không hợp lệ", 400);
    const { area, entityId, search, result, days, format, limit, offset } = parsed.data;
    const ci = (v: string) => ({ contains: v, mode: "insensitive" as const });
    const where = {
      ...(area ? { area } : {}),
      ...(entityId ? { entityId } : {}),
      ...(result === "ok" ? { statusCode: { lt: 400 } } : result === "fail" ? { statusCode: { gte: 400 } } : {}),
      ...(days ? { createdAt: { gte: new Date(Date.now() - days * 86400_000) } } : {}),
      // Tìm theo người làm (tên / email), thao tác, lời lỗi, id bản ghi hoặc đường dẫn (mã yêu cầu nằm trong after/payload).
      ...(search
        ? { OR: [{ actorName: ci(search) }, { actorEmail: ci(search) }, { action: ci(search) }, { error: ci(search) }, { entityId: ci(search) }, { path: ci(search) }] }
        : {}),
    };
    if (format === "csv") {
      const rows = await prisma.uniformAuditLog.findMany({ where, orderBy: { createdAt: "desc" }, take: 5000 });
      const t = await targets(rows);
      const head = ["Thời gian", "Người làm", "Email", "Nhóm", "Thao tác", "Đối tượng", "Kết quả", "Mã HTTP", "Lỗi", "Đường dẫn", "IP", "Thời gian xử lý (ms)", "Dữ liệu gửi lên"];
      const lines = rows.map((r) => [
        r.createdAt.toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" }), r.actorName ?? "Hệ thống", r.actorEmail, r.area, r.action, t.get(r.id) ?? r.entityId,
        r.statusCode < 400 ? "Thành công" : "Lỗi", r.statusCode, r.error, r.path, r.ip, r.durationMs, r.payload,
      ].map(csvCell).join(","));
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader("Content-Disposition", `attachment; filename="nhat-ky-dong-phuc-${new Date().toISOString().slice(0, 10)}.csv"`);
      res.send("\uFEFF" + [head.join(","), ...lines].join("\r\n"));
      return;
    }
    const [rows, total, failed] = await Promise.all([
      prisma.uniformAuditLog.findMany({ where, orderBy: { createdAt: "desc" }, take: limit, skip: offset }),
      prisma.uniformAuditLog.count({ where }),
      prisma.uniformAuditLog.count({ where: { ...where, statusCode: { gte: 400 } } }),
    ]);
    const t = await targets(rows);
    res.json({ data: rows.map((r) => ({ ...r, target: t.get(r.id) ?? null })), total, failed });
  } catch (err) {
    handleError(err, res, req);
  }
});

router.get("/sync-runs", async (req, res) => {
  try {
    const limit = Math.min(Math.max(Number(req.query.limit) || 30, 1), 100);
    const rows = await prisma.uniformSyncRun.findMany({ orderBy: { startedAt: "desc" }, take: limit });
    const actorIds = [...new Set(rows.map((r) => r.actorId).filter((id): id is string => !!id))];
    const users = actorIds.length ? await prisma.user.findMany({ where: { id: { in: actorIds } }, select: { id: true, name: true } }) : [];
    const nameOf = new Map(users.map((u) => [u.id, u.name]));
    res.json({ data: rows.map((r) => ({ ...r, actorName: r.actorId ? nameOf.get(r.actorId) ?? null : null })) });
  } catch (err) {
    handleError(err, res, req);
  }
});

export { router as uniformAuditRouter };
