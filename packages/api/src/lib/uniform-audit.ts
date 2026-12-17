/**
 * NHẬT KÝ THAY ĐỔI của module Đồng phục (BR-02): ai, lúc nào, dữ liệu trước → sau.
 *
 * ── Vì sao là middleware, không gọi tay trong từng route ─────────────────────
 * Module có ~30 API ghi dữ liệu, rải ở 6 router. Gọi tay từng chỗ thì chỗ nào
 * quên là mất nhật ký mà không ai biết. Middleware gắn một lần ở đầu router nên
 * API mới thêm sau cũng tự được ghi.
 *
 *   TRƯỚC khi route chạy : chụp bản ghi sắp bị sửa / xoá (bảng SNAPSHOTS)
 *   SAU khi trả lời 2xx  : ghi uniform_audit_logs với before + after (= body trả về)
 *
 * Ghi CẢ thao tác LỖI (Thy 05/11/2026 — trang Nhật ký là nơi tra sự cố: "bấm mà không được" phải thấy
 * ai bấm, lúc nào, gửi gì, lỗi gì). `only` chỉ lọc thao tác THÀNH CÔNG (vd. tự lưu đăng ký size quá dày);
 * thao tác lỗi thì luôn ghi.
 * Ghi nhật ký hỏng thì chỉ log cảnh báo, KHÔNG làm hỏng thao tác của người dùng.
 *
 * Luồng yêu cầu (tạo / gửi / chốt / cấp / nhận / huỷ) đã có audit_logs +
 * uniform_status_history riêng — router yêu cầu chỉ bật cho các API còn thiếu.
 */
import type { NextFunction, Request, Response } from "express";
import { Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import { logger } from "./logger";

export type AuditArea = "CATALOG" | "POLICY" | "STOCK" | "EMPLOYEE" | "REQUEST" | "PERMISSION" | "CAMPAIGN";

interface Snapshot {
  method: string;
  /** Khớp req.path (đường dẫn TRONG router). Nhóm 1 = id của bản ghi. */
  path: RegExp;
  /** Đường dẫn mẫu để hiển thị, vd. "PATCH /items/:id". */
  label?: string;
  load?: (id: string, req: Request) => Promise<unknown>;
  /** Id bản ghi nằm trong body (vd. userId, orgId) thay vì trên đường dẫn. */
  entityFrom?: (req: Request) => string | null;
  /** Thao tác chỉ đọc dù dùng POST (đọc file Excel, AI gợi ý…) ⇒ không ghi. */
  skip?: boolean;
}

const MAX_JSON_CHARS = 20_000;
const SECRET_KEYS = /pass(word)?|token|secret|api[-_]?key/i;

/** Bỏ trường nhạy cảm, cắt bớt JSON quá lớn (lưới định mức, danh sách dài). */
function clean(value: unknown): Prisma.InputJsonValue | undefined {
  if (value === undefined || value === null) return undefined;
  const json = JSON.stringify(value, (key, v) => (key && SECRET_KEYS.test(key) ? "[ẩn]" : v));
  if (json === undefined) return undefined;
  if (json.length > MAX_JSON_CHARS) {
    return { _truncated: true, _chars: json.length, preview: json.slice(0, 2000) };
  }
  return JSON.parse(json) as Prisma.InputJsonValue;
}

/** "/items/cmu123" ⇒ "/items/:id" để lọc nhật ký theo loại thao tác. */
function pathLabel(path: string): string {
  return path
    .split("/")
    .map((seg) => (/^c[a-z0-9]{20,}$/i.test(seg) || /^\d+$/.test(seg) ? ":id" : seg))
    .join("/");
}

export function auditUniformWrites(area: AuditArea, snapshots: Snapshot[] = [], opts: { only?: RegExp[] } = {}) {
  return async (req: Request, res: Response, next: NextFunction) => {
    if (req.method === "GET" || req.method === "HEAD" || req.method === "OPTIONS") return next();
    const started = Date.now();
    const loud = !opts.only || opts.only.some((re) => re.test(req.path)); // false ⇒ chỉ ghi khi lỗi

    const rule = snapshots.find((s) => s.method === req.method && s.path.test(req.path));
    if (rule?.skip) return next();
    const entityId = rule ? (rule.entityFrom ? rule.entityFrom(req) : req.path.match(rule.path)?.[1] ?? null) : firstId(req.path);

    let before: unknown;
    if (loud && rule?.load && entityId) {
      before = await rule.load(entityId, req).catch(() => undefined);
    }

    // Bắt body trả về làm "after" — route nào cũng trả { data } qua res.json.
    let responseBody: unknown;
    const originalJson = res.json.bind(res);
    res.json = (body: unknown) => {
      responseBody = body;
      return originalJson(body);
    };

    res.on("finish", () => {
      const failed = res.statusCode >= 400;
      if (!failed && !loud) return;
      const after = failed ? undefined : (responseBody as { data?: unknown } | undefined)?.data ?? responseBody;
      const afterId =
        after && typeof after === "object" && "id" in after && typeof (after as { id: unknown }).id === "string"
          ? (after as { id: string }).id
          : null;
      prisma.uniformAuditLog
        .create({
          data: {
            area,
            action: `${req.method} ${rule?.label ?? pathLabel(req.path)}`,
            entityId: entityId ?? afterId,
            actorId: req.user?.id ?? null,
            actorName: req.user?.name ?? null,
            actorEmail: req.user?.email || null,
            path: req.originalUrl.split("?")[0].slice(0, 300),
            ip: req.ip ?? null,
            durationMs: Date.now() - started,
            error: failed ? errorOf(responseBody, res.statusCode) : null,
            before: clean(before),
            after: clean(after),
            payload: req.is("multipart/form-data")
              ? { file: (req as Request & { file?: { originalname?: string } }).file?.originalname ?? null }
              : clean(req.body),
            statusCode: res.statusCode,
          },
        })
        .catch((err: unknown) => {
          logger.warn({ err: err instanceof Error ? err.message : String(err), area, path: req.path }, "[Uniform] không ghi được nhật ký thay đổi");
        });
    });

    next();
  };
}

/** Id đầu tiên trên đường dẫn (cuid) — để lọc theo bản ghi khi router không khai snapshot. */
function firstId(path: string): string | null {
  return path.split("/").find((seg) => /^c[a-z0-9]{20,}$/i.test(seg)) ?? null;
}

/** Lời báo lỗi người dùng thấy (AppError trả { error } hoặc { message }). */
function errorOf(body: unknown, status: number): string {
  const b = body as { error?: unknown; message?: unknown } | undefined;
  const msg = typeof b?.error === "string" ? b.error : typeof b?.message === "string" ? b.message : null;
  return (msg ?? `Lỗi HTTP ${status}`).slice(0, 500);
}

// ─── Bản ghi "trước" của từng router ─────────────────────────────────────────

const ID = "([^/]+)";

export const CATALOG_SNAPSHOTS: Snapshot[] = [
  { method: "PATCH", path: new RegExp(`^/items/${ID}$`), label: "/items/:id", load: (id) => prisma.uniformItem.findUnique({ where: { id } }) },
  { method: "PATCH", path: new RegExp(`^/sizes/${ID}$`), label: "/sizes/:id", load: (id) => prisma.uniformSize.findUnique({ where: { id } }) },
  { method: "DELETE", path: new RegExp(`^/sizes/${ID}$`), label: "/sizes/:id", load: (id) => prisma.uniformSize.findUnique({ where: { id } }) },
];

const loadPolicy = (id: string) =>
  prisma.uniformPolicy.findUnique({ where: { id }, include: { groups: { include: { lines: true } } } });

export const POLICY_SNAPSHOTS: Snapshot[] = [
  { method: "POST", path: /^\/parse-excel$/, skip: true },
  { method: "POST", path: /^\/ai-suggest$/, skip: true },
  { method: "POST", path: new RegExp(`^/${ID}/(?:save)$`), label: "/:id/save", load: loadPolicy },
  { method: "POST", path: new RegExp(`^/${ID}/(?:delete)$`), label: "/:id/delete", load: loadPolicy },
  { method: "POST", path: new RegExp(`^/${ID}/(?:activate)$`), label: "/:id/activate", load: loadPolicy },
  { method: "POST", path: new RegExp(`^/${ID}/(?:archive)$`), label: "/:id/archive", load: loadPolicy },
  {
    method: "POST",
    path: new RegExp(`^/[^/]+/attachments/${ID}/delete$`),
    label: "/:id/attachments/:attId/delete",
    load: (attId) => prisma.uniformPolicyAttachment.findUnique({ where: { id: attId } }),
  },
];

export const STOCK_SNAPSHOTS: Snapshot[] = [
  {
    method: "POST",
    path: new RegExp(`^/documents/${ID}/void$`),
    label: "/documents/:id/void",
    load: (id) => prisma.uniformStockDocument.findUnique({ where: { id }, include: { lines: true } }),
  },
];

export const EMPLOYEE_SNAPSHOTS: Snapshot[] = [
  {
    method: "PATCH",
    path: new RegExp(`^/external/${ID}$`),
    label: "/external/:id",
    load: (id) => prisma.uniformExternalEmployee.findUnique({ where: { id } }),
  },
];

const bodyField = (field: string) => (req: Request): string | null => {
  const v = (req.body as Record<string, unknown> | undefined)?.[field];
  return typeof v === "string" && v ? v : null;
};

/**
 * Router yêu cầu: ghi MỌI thao tác (Thy 05/11/2026 — tạo / gửi / chốt / cấp / nhận / đổi / trả / huỷ),
 * để trang Nhật ký đủ dấu vết khi tra sự cố. Trang chi tiết yêu cầu vẫn có lịch sử riêng.
 */
export const REQUEST_AUDIT_ONLY: RegExp[] | undefined = undefined;
export const REQUEST_SNAPSHOTS: Snapshot[] = [
  {
    method: "POST",
    path: /^\/site-commanders$/,
    label: "/site-commanders",
    entityFrom: bodyField("orgId"),
    load: (orgId) => prisma.uniformSiteCommander.findUnique({ where: { orgId } }),
  },
];

/** Phân quyền: "trước" = mọi vai trò + phạm vi hiện có của người được gán. */
const loadUserGrants = (userId: string) => {
  return Promise.all([
    prisma.uniformRoleAssignment.findMany({ where: { userId }, select: { role: true } }),
    prisma.uniformSecretaryScope.findMany({ where: { userId }, select: { scopeType: true, scopeValue: true } }),
  ]).then(([roles, scopes]) => ({ userId, roles: roles.map((r) => r.role), scopes }));
};

export const PERMISSION_SNAPSHOTS: Snapshot[] = [
  { method: "POST", path: /^\/roles$/, label: "/roles", entityFrom: bodyField("userId"), load: loadUserGrants },
  { method: "POST", path: /^\/scopes$/, label: "/scopes", entityFrom: bodyField("userId"), load: loadUserGrants },
];
