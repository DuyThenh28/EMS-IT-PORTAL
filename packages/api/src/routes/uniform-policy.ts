/**
 * Chính sách & bảng định mức (màn hình U-09) + điều chỉnh ngoại lệ.
 *
 * BR-12: thêm chính sách mới phải làm được bằng cách NHẬP DỮ LIỆU —
 * không sửa code, không deploy lại. Đây là các endpoint để làm việc đó.
 */
import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { requireAuth } from "../middleware/auth";
import { attachUniformActor, requireHc, requireUniformAccess, requireUniformAdmin } from "../middleware/uniform-auth";
import multer from "multer";
import crypto from "crypto";
import fs from "fs";
import path from "path";
import * as policyAdmin from "../services/uniform-policy-admin.service";
import { buildXlsxBook, readXlsxSheet } from "../lib/xlsx-lite";
import { savePolicyDraftSchema } from "../schemas-uniform";
import { handleError } from "../lib/handle-error";
import { AppError } from "../lib/app-error";
import { employeesOutOfScope } from "../lib/uniform-authz";
import { createAdjustmentSchema, createPolicySchema, fiscalYearSchema } from "../schemas-uniform";
import * as policyService from "../services/uniform-policy.service";
import { currentFiscalYear, fiscalYearOf, fiscalYearRange } from "../lib/uniform-fiscal-year";
import { policyResolutionStrategy } from "../lib/uniform-constants";
import { getProfileByKey } from "../services/uniform-employee.service";
import { auditUniformWrites, POLICY_SNAPSHOTS } from "../lib/uniform-audit";

const router = Router();
router.use(requireAuth, attachUniformActor, requireUniformAccess);
// BR-02: mọi thao tác ghi thành công ⇒ uniform_audit_logs (lib/uniform-audit.ts).
router.use(auditUniformWrites("POLICY", POLICY_SNAPSHOTS));

// GET /api/uniform/policies
router.get("/", async (req, res) => {
  try {
    const policies = await policyService.listPolicies();
    res.json({
      data: policies,
      meta: {
        // Hiện rõ đang chạy chiến lược nào — OQ-31 chưa chốt nên người dùng
        // cần biết con số đang được tính theo cách hiểu nào.
        policyStrategy: policyResolutionStrategy(),
        currentFiscalYear: currentFiscalYear(),
      },
    });
  } catch (err) {
    handleError(err, res, req);
  }
});

// ─── HC tự quản định mức: bản nháp · Excel mẫu · AI gợi ý · văn bản căn cứ ───

/** Văn bản căn cứ lưu RIÊNG, không qua /uploads công khai. */
const POLICY_STORAGE = path.join(process.cwd(), "storage", "uniform-policies");
const DOC_EXT = new Set([".pdf", ".docx", ".doc", ".xlsx", ".xls", ".txt", ".png", ".jpg", ".jpeg"]);
const memUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (!DOC_EXT.has(ext)) return cb(new Error("Chỉ nhận PDF, Word, Excel, ảnh hoặc .txt"));
    cb(null, true);
  },
});
const single = (req: import("express").Request, res: import("express").Response) =>
  new Promise<Express.Multer.File>((resolve, reject) =>
    memUpload.single("file")(req, res, (err: unknown) => {
      if (err) return reject(new AppError(err instanceof Error ? err.message : "Không nhận được file", 400));
      if (!req.file) return reject(new AppError("Chưa chọn file", 400));
      resolve(req.file);
    }),
  );
/** Tên file tiếng Việt từ multer bị đọc thành latin1 — trả về UTF-8. */
const fileNameOf = (f: Express.Multer.File) => Buffer.from(f.originalname, "latin1").toString("utf8");

// POST /api/uniform/policies/drafts — "Tạo phiên bản mới" (sao chép bản đang chạy)
router.post("/drafts", requireHc, async (req, res) => {
  try {
    const sourceId = typeof req.body?.sourceId === "string" ? req.body.sourceId : null;
    res.status(201).json({ data: await policyAdmin.createDraftFrom(sourceId, req.user!.id) });
  } catch (err) {
    handleError(err, res, req);
  }
});

// GET /api/uniform/policies/ai-status — màn hình biết có hiện nút AI hay không
router.get("/ai-status", requireHc, (_req, res) => {
  res.json({ data: { configured: policyAdmin.isAiConfigured() } });
});

// GET /api/uniform/policies/template.xlsx?policyId= — file mẫu (điền sẵn số của bản đó)
router.get("/template.xlsx", requireHc, async (req, res) => {
  try {
    const policyId = typeof req.query.policyId === "string" ? req.query.policyId : null;
    const buf = await buildXlsxBook(await policyAdmin.templateSheets(policyId));
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", 'attachment; filename="dinh-muc-dong-phuc.xlsx"');
    res.send(buf);
  } catch (err) {
    handleError(err, res, req);
  }
});

// POST /api/uniform/policies/parse-excel — đọc file mẫu → nhóm định mức (CHƯA lưu)
router.post("/parse-excel", requireHc, async (req, res) => {
  try {
    const file = await single(req, res);
    const { rows } = await readXlsxSheet(file.buffer, "Định mức").catch((e) => {
      throw new AppError(e instanceof Error ? e.message : "Không đọc được file Excel", 400);
    });
    res.json({ data: await policyAdmin.parseTemplateRows(rows) });
  } catch (err) {
    handleError(err, res, req);
  }
});

// POST /api/uniform/policies/ai-suggest — AI đọc văn bản → GỢI Ý nhóm định mức (CHƯA lưu)
router.post("/ai-suggest", requireHc, async (req, res) => {
  try {
    const file = await single(req, res);
    const text = await policyAdmin.extractText(file.buffer, file.mimetype, fileNameOf(file));
    if (text.replace(/\s/g, "").length < 50) {
      throw new AppError("Không lấy được chữ từ file (có thể là bản scan ảnh) — hãy dùng bản Word / PDF có chữ, hoặc nhập qua Excel", 400);
    }
    res.json({ data: await policyAdmin.suggestFromText(text) });
  } catch (err) {
    handleError(err, res, req);
  }
});

// POST /api/uniform/policies/:id/save — lưu bản nháp (thông tin + toàn bộ lưới)
router.post("/:id/save", requireHc, async (req, res) => {
  try {
    const parsed = savePolicyDraftSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ", 400);
    const d = parsed.data;
    const saved = await policyAdmin.updateDraft(req.params.id, {
      name: d.name,
      effectiveFrom: fiscalYearRange(d.effectiveFiscalYear).from,
      sourceDoc: d.sourceDoc ?? null,
      note: d.note ?? null,
      groups: d.groups.map((g) => ({
        ...g,
        maxTotal: g.maxTotal ?? null,
        sourceNote: g.sourceNote ?? null,
        lines: g.lines.map((l) => ({ itemId: l.itemId, quantity: l.quantity, maxPerItem: l.maxPerItem ?? null })),
      })),
    });
    res.json({ data: saved });
  } catch (err) {
    handleError(err, res, req);
  }
});

// POST /api/uniform/policies/:id/delete — xoá bản nháp (kèm văn bản đã đính)
router.post("/:id/delete", requireHc, async (req, res) => {
  try {
    const atts = await policyAdmin.deleteDraft(req.params.id);
    for (const a of atts) fs.promises.unlink(path.join(POLICY_STORAGE, a.storedName)).catch(() => {});
    res.json({ data: { deleted: true } });
  } catch (err) {
    handleError(err, res, req);
  }
});

// POST /api/uniform/policies/:id/attachments — đính văn bản căn cứ
router.post("/:id/attachments", requireHc, async (req, res) => {
  try {
    const policy = await prisma.uniformPolicy.findUnique({ where: { id: req.params.id } });
    if (!policy) throw new AppError("Không tìm thấy chính sách", 404);
    const file = await single(req, res);
    const storedName = crypto.randomBytes(16).toString("hex") + path.extname(file.originalname).toLowerCase();
    await fs.promises.mkdir(POLICY_STORAGE, { recursive: true });
    await fs.promises.writeFile(path.join(POLICY_STORAGE, storedName), file.buffer);
    const att = await prisma.uniformPolicyAttachment.create({
      data: { policyId: policy.id, fileName: fileNameOf(file), mimeType: file.mimetype, size: file.size, storedName, uploadedById: req.user!.id },
    });
    res.status(201).json({ data: att });
  } catch (err) {
    handleError(err, res, req);
  }
});

// GET /api/uniform/policies/:id/attachments/:attId — tải văn bản (ai xem được chính sách đều tải được)
router.get("/:id/attachments/:attId", async (req, res) => {
  try {
    const att = await prisma.uniformPolicyAttachment.findFirst({ where: { id: req.params.attId, policyId: req.params.id } });
    if (!att) throw new AppError("Không tìm thấy văn bản", 404);
    const file = path.join(POLICY_STORAGE, att.storedName);
    if (!file.startsWith(POLICY_STORAGE) || !fs.existsSync(file)) throw new AppError("File không còn trên máy chủ", 404);
    res.setHeader("Content-Type", att.mimeType || "application/octet-stream");
    res.setHeader("Content-Disposition", `attachment; filename*=UTF-8''${encodeURIComponent(att.fileName)}`);
    fs.createReadStream(file).pipe(res);
  } catch (err) {
    handleError(err, res, req);
  }
});

// POST /api/uniform/policies/:id/attachments/:attId/delete — gỡ văn bản (chỉ ở bản nháp)
router.post("/:id/attachments/:attId/delete", requireHc, async (req, res) => {
  try {
    const policy = await prisma.uniformPolicy.findUnique({ where: { id: req.params.id } });
    if (!policy) throw new AppError("Không tìm thấy chính sách", 404);
    if (policy.status !== "DRAFT") throw new AppError("Văn bản của chính sách đã kích hoạt được giữ làm căn cứ — không gỡ được", 409);
    const att = await prisma.uniformPolicyAttachment.findFirst({ where: { id: req.params.attId, policyId: policy.id } });
    if (!att) throw new AppError("Không tìm thấy văn bản", 404);
    await prisma.uniformPolicyAttachment.delete({ where: { id: att.id } });
    fs.promises.unlink(path.join(POLICY_STORAGE, att.storedName)).catch(() => {});
    res.json({ data: { deleted: true } });
  } catch (err) {
    handleError(err, res, req);
  }
});

// GET /api/uniform/policies/:id
router.get("/:id", async (req, res) => {
  try {
    const policy = await policyService.getPolicy(req.params.id);
    if (!policy) throw new AppError("Không tìm thấy chính sách", 404);
    const attachments = await prisma.uniformPolicyAttachment.findMany({ where: { policyId: policy.id }, orderBy: { createdAt: "asc" } });
    res.json({ data: { ...policy, attachments, effectiveFiscalYear: fiscalYearOf(policy.effectiveFrom) } });
  } catch (err) {
    handleError(err, res, req);
  }
});

// POST /api/uniform/policies — tạo bản chính sách mới (luôn ở trạng thái DRAFT)
router.post("/", requireUniformAdmin, async (req, res) => {
  try {
    const parsed = createPolicySchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ", 400);
    const { groups, ...policy } = parsed.data;

    for (const group of groups) {
      if (group.mode === "TOTAL_CAP" && !(group.maxTotal && group.maxTotal > 0)) {
        throw new AppError(
          `Nhóm ${group.khoi}/${group.gender}/${group.employmentGroup}: chế độ trần tổng bắt buộc khai maxTotal > 0`,
          400,
        );
      }
    }

    const created = await prisma.uniformPolicy.create({
      data: {
        ...policy,
        // ❌ Không cho tạo thẳng ở trạng thái ACTIVE. Phải đi qua bước xác nhận.
        status: "DRAFT",
        groups: {
          create: groups.map((g) => ({
            khoi: g.khoi,
            gender: g.gender,
            employmentGroup: g.employmentGroup,
            legalEntity: g.legalEntity,
            mode: g.mode,
            maxTotal: g.maxTotal ?? null,
            sourceNote: g.sourceNote ?? null,
            lines: { create: g.lines.map((l) => ({ itemId: l.itemId, quantity: l.quantity, maxPerItem: l.maxPerItem ?? null })) },
          })),
        },
      },
      include: { groups: { include: { lines: true } } },
    });
    res.status(201).json({ data: created });
  } catch (err) {
    handleError(err, res, req);
  }
});

/**
 * POST /api/uniform/policies/:id/activate
 *
 * Cửa DUY NHẤT đưa một bảng định mức vào sử dụng thật.
 * 05-policy-data.md: "Bản 0.1 — chưa được HC xác nhận. Không dùng làm căn cứ lập
 * trình." Seed vì vậy luôn tạo DRAFT; chỉ thao tác này mới kích hoạt.
 */
router.post("/:id/activate", requireHc, async (req, res) => {
  try {
    // HC tự kích hoạt (HC 29/09/2026): bản nháp → ACTIVE, bản đang chạy tự đóng
    // hiệu lực vào ngày trước ngày hiệu lực mới ⇒ năm cũ vẫn tra đúng bản cũ.
    const result = await policyAdmin.activateDraft(req.params.id, req.user!.id);
    res.json({ data: result.policy, closedPrevious: result.closedPrevious });
  } catch (err) {
    handleError(err, res, req);
  }
});

// POST /api/uniform/policies/:id/archive
router.post("/:id/archive", requireUniformAdmin, async (req, res) => {
  try {
    const updated = await policyService.archivePolicy(req.params.id);
    res.json({ data: updated });
  } catch (err) {
    handleError(err, res, req);
  }
});

// ─── Điều chỉnh định mức ngoại lệ ────────────────────────────────────────────

// GET /api/uniform/policies/adjustments/:employeeKey?fiscalYear=2027
router.get("/adjustments/:employeeKey", async (req, res) => {
  try {
    const fy = req.query.fiscalYear ? fiscalYearSchema.parse(req.query.fiscalYear) : currentFiscalYear();
    // BR-01: chỉ nhân viên trong phạm vi (trước đây không kiểm — 07/10/2026).
    if ((await employeesOutOfScope(req.uniformActor!, [req.params.employeeKey])).length) {
      throw new AppError("Nhân viên này nằm ngoài phạm vi của bạn", 403);
    }
    const rows = await prisma.uniformEntitlementAdjustment.findMany({
      where: { employeeKey: req.params.employeeKey, fiscalYear: fy },
      include: { item: { select: { code: true, name: true } } },
      orderBy: { createdAt: "desc" },
    });
    res.json({ data: rows });
  } catch (err) {
    handleError(err, res, req);
  }
});

/**
 * POST /api/uniform/policies/adjustments
 *
 * Ngoại lệ định mức (business spec §5.4): dương = cấp thêm ngoài định mức
 * (áo hỏng do công việc — OQ-30), âm = giảm trừ.
 *
 * ⚠️ Bắt buộc có người duyệt: chỉ HC trở lên tạo được, và mọi bản ghi đều ghi
 *    audit (BR-02). Đây KHÔNG phải bảng số dư — không ai được sửa số tồn định mức.
 */
router.post("/adjustments", requireHc, async (req, res) => {
  try {
    const parsed = createAdjustmentSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ", 400);
    const data = parsed.data;

    const item = await prisma.uniformItem.findUnique({ where: { id: data.itemId }, select: { id: true } });
    if (!item) throw new AppError("Không tìm thấy vật phẩm", 400);
    if (!(await getProfileByKey(data.employeeKey))) throw new AppError("Không tìm thấy nhân viên", 404);

    const created = await prisma.uniformEntitlementAdjustment.create({
      data: {
        employeeKey: data.employeeKey,
        fiscalYear: data.fiscalYear,
        itemId: data.itemId,
        quantity: data.quantity,
        reason: data.reason,
        note: data.note ?? null,
        approvedById: req.user!.id,
      },
    });
    res.status(201).json({ data: created });
  } catch (err) {
    handleError(err, res, req);
  }
});

export { router as uniformPolicyRouter };
