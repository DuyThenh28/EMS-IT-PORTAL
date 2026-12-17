/**
 * /api/uniform/extra-issues — CẤP PHÁT SINH HC nhập thẳng (Thy 20/10/2026).
 * Xem: HC + người xem báo cáo. Ghi (tạo / huỷ phiếu): chỉ HC — trừ / hoàn kho ngay.
 */
import { Router } from "express";
import { requireAuth } from "../middleware/auth";
import { attachUniformActor, requireHc, requireUniformAccess } from "../middleware/uniform-auth";
import { handleError } from "../lib/handle-error";
import { AppError } from "../lib/app-error";
import { canViewUniformReports, employeeKeysInScope, resolveReportScope } from "../lib/uniform-authz";
import { auditUniformWrites } from "../lib/uniform-audit";
import { cancelExtraIssueSchema, createExtraIssueSchema, fiscalYearListSchema } from "../schemas-uniform";
import * as service from "../services/uniform-extra-issue.service";
import { lastSizesByEmployee } from "../services/uniform-topup.service";

const router = Router();
router.use(requireAuth, attachUniformActor, requireUniformAccess);
router.use(auditUniformWrites("STOCK"));

// GET /api/uniform/extra-issues?fiscalYear=2026,2027&kind=EVENT|EXTRA&search=&cancelled=1
router.get("/", async (req, res) => {
  try {
    if (!canViewUniformReports(req.uniformActor!)) throw new AppError("Bạn không có quyền xem cấp phát sinh", 403);
    const fy = req.query.fiscalYear ? fiscalYearListSchema.safeParse(req.query.fiscalYear) : null;
    if (fy && !fy.success) throw new AppError("Năm tài chính không hợp lệ", 400);
    const kind = req.query.kind === "EVENT" || req.query.kind === "EXTRA" ? req.query.kind : undefined;
    const rows = await service.listExtraIssues({
      fiscalYears: fy?.success ? fy.data : undefined,
      kind,
      search: typeof req.query.search === "string" ? req.query.search.slice(0, 100) : undefined,
      includeCancelled: req.query.cancelled === "1",
      employeeKeys: await employeeKeysInScope(resolveReportScope(req.uniformActor!)),
    });
    res.json({ data: rows });
  } catch (err) {
    handleError(err, res, req);
  }
});

// GET /api/uniform/extra-issues/last-sizes?key=PA:EE1&key=PA:EE2 — size lần nhận gần nhất từng món,
// điền sẵn size khi cấp sự kiện theo người (22/10/2026).
router.get("/last-sizes", requireHc, async (req, res) => {
  try {
    const raw = req.query.key;
    const keys = (Array.isArray(raw) ? raw : raw ? [raw] : []).filter((k): k is string => typeof k === "string" && k.length <= 120);
    if (keys.length > 300) throw new AppError("Tối đa 300 người", 400);
    res.json({ data: keys.length ? await lastSizesByEmployee([...new Set(keys)]) : {} });
  } catch (err) {
    handleError(err, res, req);
  }
});

// POST /api/uniform/extra-issues — HC nhập phiếu, trừ kho ngay
router.post("/", requireHc, async (req, res) => {
  try {
    const parsed = createExtraIssueSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ", 400);
    const d = parsed.data;
    const toLine = (l: (typeof d.lines)[number]) => ({ itemId: l.itemId, sizeId: l.sizeId ?? null, quantity: l.quantity });
    const created = await service.createExtraIssue({
      ...d,
      lines: d.lines.map(toLine),
      recipients: d.recipients?.map((r) => ({ employeeKey: r.employeeKey, items: r.items.map(toLine) })),
      createdById: req.user!.id,
    });
    res.status(201).json({ data: created });
  } catch (err) {
    handleError(err, res, req);
  }
});

// POST /api/uniform/extra-issues/:id/cancel — huỷ phiếu nhập nhầm, hoàn kho
router.post("/:id/cancel", requireHc, async (req, res) => {
  try {
    const parsed = cancelExtraIssueSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ", 400);
    res.json({ data: await service.cancelExtraIssue(req.params.id, req.user!.id, parsed.data.reason) });
  } catch (err) {
    handleError(err, res, req);
  }
});

export { router as uniformExtraIssuesRouter };
