/**
 * CHIẾN DỊCH ĐỒNG PHỤC — /api/uniform/campaigns (Thy 04/11/2026).
 *
 * HC: tạo / sửa / mở đăng ký, theo dõi, nhắc, đổi hạn, gán thư ký, nhập thay, chốt / trả lại đơn vị,
 *     khoá sổ, tổng hợp + dự phòng, 2 file Excel, ghi nhận đặt NCC.
 * Thư ký: xem chiến dịch có đơn vị của mình, chọn size, gửi HC, rút lại.
 *
 * Người được gán "chỉ chiến dịch này" không có vai trò module ⇒ cổng riêng: có vai trò module HOẶC là
 * thư ký của một đơn vị trong chiến dịch (route tự kiểm từng đơn vị).
 */
import { Router, type Request, type Response, type NextFunction } from "express";
import multer from "multer";
import crypto from "crypto";
import fs from "fs";
import path from "path";
import { prisma } from "../lib/prisma";
import { requireAuth } from "../middleware/auth";
import { attachUniformActor } from "../middleware/uniform-auth";
import { canViewAsHc, hasAnyUniformAccess, isUniformHc } from "../lib/uniform-authz";
import { receiveListFileName, receiveListXlsx, unitReceiveList } from "../lib/uniform-campaign-receive-list";
import { auditUniformWrites } from "../lib/uniform-audit";
import { handleError } from "../lib/handle-error";
import { AppError } from "../lib/app-error";
import { buildXlsxBook, type SheetRow } from "../lib/xlsx-lite";
import { formsOf, genderMismatchNote, genderVi, qtyOf } from "../lib/uniform-campaign";
import * as svc from "../services/uniform-campaign.service";
import * as stock from "../services/uniform-campaign-stock.service";
import * as review from "../services/uniform-campaign-review.service";
import * as special from "../services/uniform-campaign-special.service";
import { getHcDelivery, saveHcDelivery } from "../lib/uniform-support";

const router = Router();

async function campaignGate(req: Request, res: Response, next: NextFunction) {
  const actor = req.uniformActor;
  if (actor && hasAnyUniformAccess(actor)) return next();
  if (actor) {
    const ids = [actor.userId, ...(actor.peerUserIds ?? [])];
    const any = await prisma.uniformCampaignUnit.count({ where: { OR: [{ secretaryUserId: { in: ids } }, { coSecretaryIds: { hasSome: ids } }] } });
    if (any > 0) return next();
    // Thư ký được P.HC giao nhận một lượt cấp đặc biệt (đơn vị không tham gia kế hoạch) — Thy 23/11/2026.
    if (await special.isSpecialSecretary(actor)) return next();
  }
  res.status(403).json({ error: "Bạn không có quyền vào kế hoạch đồng phục" });
}
router.use(requireAuth, attachUniformActor, campaignGate);
// Lưu nháp (tự lưu) quá dày ⇒ không ghi nhật ký module; mọi thao tác chính đã có UniformCampaignEvent.
router.use(auditUniformWrites("CAMPAIGN", [], { only: [/^\/([^/]+)?$/, /\/(open|close|order|eta|reserves|remind|deadline|files|receive|stock\/in|stock\/out|docs\/[^/]+\/(receive|cancel))$/, /\/units\/[^/]+\/(submit|withdraw|approve|return|assign|reopen|ship|confirm|return-slip|receipts(\/[^/]+)?|review-mark|review-unmove|review-confirm|review-wait)$/, /\/(review-open|review-refresh|review-close|new-hires)$/, /\/special(\/[^/]+\/(approve|reject|withdraw|cancel|confirm|receipts))?$/] }));

const wrap = (fn: (req: Request, res: Response) => Promise<unknown>) => async (req: Request, res: Response) => {
  try {
    const data = await fn(req, res);
    if (!res.headersSent) res.json({ data });
  } catch (err) {
    handleError(err, res, req);
  }
};
const A = (req: Request) => req.uniformActor!;

// ─── File mẫu áo / bảng size ─────────────────────────────────────────────────
const STORAGE = path.join(process.cwd(), "uploads", ".private", "uniform-campaigns");
const EXT = new Set([".pdf", ".png", ".jpg", ".jpeg", ".webp"]);
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => (EXT.has(path.extname(file.originalname).toLowerCase()) ? cb(null, true) : cb(new Error("Chỉ nhận PDF hoặc ảnh"))),
});
const parseFile = (req: Request, res: Response) =>
  new Promise<Express.Multer.File>((resolve, reject) =>
    upload.single("file")(req, res, (err: unknown) => {
      if (err) return reject(new AppError(err instanceof multer.MulterError && err.code === "LIMIT_FILE_SIZE" ? "File quá 50 MB" : err instanceof Error ? err.message : "Không nhận được file", 400));
      if (!req.file) return reject(new AppError("Chưa chọn file", 400));
      resolve(req.file);
    }));

// ─── Danh sách / tạo / sửa ───────────────────────────────────────────────────
router.get("/", wrap((req) => svc.listCampaigns(A(req))));
// Số kế hoạch đang cần thư ký làm — thẻ trên trang chính sáng / xám (18/11/2026). -1 = P.HC (luôn sáng).
// Việc cần làm: cấp đặc biệt chờ P.HC duyệt / chờ thư ký xác nhận nhận (Thy 23/11/2026).
router.get("/special-todo", wrap((req) => special.specialTodo(A(req))));
router.get("/active-count", wrap(async (req) => ({ count: await svc.activeCampaignCount(A(req)) })));
router.get("/suppliers", wrap(() => svc.listSuppliers()));
// Nơi nhận hàng của HC — điền dòng "Phòng Hành chính" của file Đặt hàng NCC (Thy 16/11/2026).
router.get("/hc-delivery", wrap(() => getHcDelivery()));
router.post("/hc-delivery", wrap((req) => {
  if (!isUniformHc(A(req))) throw new AppError("Chỉ Hành chính sửa được nơi nhận hàng", 403);
  return saveHcDelivery(req.body, A(req).userId);
}));
/** Phạm vi + tiêu chí từ query (dùng chung /audience và /audience/people). */
function audienceScope(req: Request) {
  let unitKeys: string[] = [];
  try { const v = JSON.parse(String(req.query.units ?? "[]")); if (Array.isArray(v)) unitKeys = v.map(String); } catch { /* bỏ qua — coi như tất cả */ }
  let workerTypes: string[] = [];
  try { const v = JSON.parse(String(req.query.types ?? "[]")); if (Array.isArray(v)) workerTypes = v.map(String); } catch { /* bỏ qua — mọi loại */ }
  const q = (k: string) => (typeof req.query[k] === "string" && req.query[k] ? String(req.query[k]) : null);
  const criteria = svc.parseCriteria({ levelMin: q("lvMin"), levelMax: q("lvMax"), workerTypes, hiredFrom: q("from"), hiredTo: q("to"), tenureValue: q("tenure"), tenureUnit: q("tenureUnit"), tenureCutoff: q("cutoff") });
  return { includeSite: req.query.site !== "0", includeOffice: req.query.office !== "0", unitKeys, ...criteria };
}
router.get("/audience", wrap((req) => svc.previewAudience(audienceScope(req), A(req))));
// Danh sách người đã lọc theo tiêu chí (18/11/2026) — 50 dòng một trang.
router.get("/audience/people", wrap((req) => svc.previewAudiencePeople(audienceScope(req), A(req), {
  q: typeof req.query.q === "string" ? req.query.q : null,
  offset: Number(req.query.offset ?? 0) || 0,
})));
router.post("/", wrap((req) => svc.createCampaign(req.body, A(req))));
router.get("/:id", wrap((req) => svc.getCampaign(req.params.id, A(req))));
router.put("/:id", wrap((req) => svc.updateCampaign(req.params.id, req.body, A(req))));
// Ngày đặt hàng + cho bổ sung người mới — đổi được ở mọi giai đoạn (Thy 20/11/2026).
router.post("/:id/new-hires", wrap((req) => svc.updateNewHireSettings(req.params.id, req.body ?? {}, A(req))));
router.get("/:id/delete-preview", wrap((req) => svc.previewDelete(req.params.id, A(req))));
router.delete("/:id", wrap(async (req) => {
  const r = await svc.deleteCampaign(req.params.id, A(req));
  for (const n of r.storedNames) fs.promises.unlink(path.join(STORAGE, n)).catch(() => undefined);
  return { ok: true, code: r.code };
}));
router.get("/:id/open-preview", wrap((req) => svc.previewOpen(req.params.id, A(req))));
router.post("/:id/open", wrap((req) => svc.openCampaign(req.params.id, A(req))));
router.get("/:id/events", wrap((req) => svc.listEvents(req.params.id, A(req))));

router.post("/:id/files", wrap(async (req, res) => {
  const actor = A(req);
  if (!actor.uniformRoles.includes("HC") && !["ADMIN", "IT"].includes(actor.coreRole)) throw new AppError("Chỉ Hành chính tải file lên", 403);
  const file = await parseFile(req, res);
  const kind = String(req.body.kind ?? "");
  if (!["SAMPLE", "CHART", "CHART_NAM", "CHART_NU"].includes(kind)) throw new AppError("Loại file không hợp lệ", 400);
  const c = await prisma.uniformCampaign.findUnique({ where: { id: req.params.id } });
  if (!c) throw new AppError("Không tìm thấy kế hoạch", 404);
  const storedName = crypto.randomBytes(16).toString("hex") + path.extname(file.originalname).toLowerCase();
  await fs.promises.mkdir(STORAGE, { recursive: true });
  await fs.promises.writeFile(path.join(STORAGE, storedName), file.buffer);
  // Mỗi loại chỉ một file — tải lên là thay bản cũ.
  const old = await prisma.uniformCampaignFile.findMany({ where: { campaignId: c.id, kind } });
  const created = await prisma.uniformCampaignFile.create({
    data: { campaignId: c.id, kind, fileName: Buffer.from(file.originalname, "latin1").toString("utf8"), mimeType: file.mimetype, size: file.size, storedName, uploadedById: actor.userId },
  });
  await prisma.uniformCampaignFile.deleteMany({ where: { id: { in: old.map((o) => o.id) } } });
  for (const o of old) fs.promises.unlink(path.join(STORAGE, o.storedName)).catch(() => undefined);
  return created;
}));

router.get("/:id/files/:fileId", async (req, res) => {
  try {
    const f = await prisma.uniformCampaignFile.findFirst({ where: { id: req.params.fileId, campaignId: req.params.id } });
    if (!f) throw new AppError("Không tìm thấy file", 404);
    const full = path.join(STORAGE, f.storedName);
    if (!fs.existsSync(full)) throw new AppError("File không còn trên máy chủ", 404);
    res.setHeader("Content-Type", f.mimeType);
    const disp = req.query.download ? "attachment" : "inline";
    res.setHeader("Content-Disposition", `${disp}; filename="file${path.extname(f.storedName)}"; filename*=UTF-8''${encodeURIComponent(f.fileName)}`);
    fs.createReadStream(full).pipe(res);
  } catch (err) {
    handleError(err, res, req);
  }
});

// ─── Theo dõi (HC) ───────────────────────────────────────────────────────────
router.post("/:id/remind", wrap((req) => svc.remindUnits(req.params.id, req.body.unitIds ?? null, req.body.message ?? null, A(req))));
router.post("/:id/deadline", wrap((req) => svc.changeDeadline(req.params.id, req.body.date, req.body.unitIds ?? null, req.body.reason ?? null, req.body.notify !== false, A(req))));
// ─── Rà soát danh sách trước khi gửi hàng (Thy 09/11/2026) ───────────────────
router.get("/:id/review-preview", wrap((req) => review.previewReview(req.params.id, A(req))));
router.get("/:id/reviews", wrap((req) => review.listReviews(req.params.id)));
router.post("/:id/review-open", wrap((req) => review.openReview(req.params.id, { deadline: req.body?.deadline ?? null, note: req.body?.note ?? null, notify: req.body?.notify !== false }, A(req))));
router.post("/:id/review-refresh", wrap((req) => review.refreshReview(req.params.id, A(req))));
router.post("/:id/review-close", wrap((req) => review.closeReview(req.params.id, A(req))));
router.post("/:id/units/:unitId/review-mark", wrap((req) => review.markPerson(req.params.id, req.params.unitId, String(req.body?.employeeKey ?? ""), req.body?.mark ?? null, A(req))));
router.get("/:id/units/:unitId/move-targets", wrap((req) => review.moveTargets(req.params.id, req.params.unitId, A(req))));
router.post("/:id/units/:unitId/review-unmove", wrap((req) => review.undoManualMove(req.params.id, req.params.unitId, String(req.body?.employeeKey ?? ""), A(req))));
router.post("/:id/units/:unitId/review-wait", wrap((req) => review.setWaitNext(req.params.id, req.params.unitId, String(req.body?.employeeKey ?? ""), req.body?.wait !== false, A(req))));
router.post("/:id/units/:unitId/review-confirm", wrap((req) => review.confirmUnitReview(req.params.id, req.params.unitId, req.body?.delivery, A(req))));
router.get("/:id/close-preview", wrap((req) => svc.previewClose(req.params.id, A(req))));
router.post("/:id/close", wrap((req) => svc.closeCampaign(req.params.id, req.body.notify !== false, A(req))));
router.get("/:id/summary", wrap((req) => svc.getSummary(req.params.id, A(req))));
router.put("/:id/reserves", wrap((req) => svc.saveReserves(req.params.id, req.body.rows ?? [], A(req))));
router.post("/:id/order", wrap((req) => svc.markOrdered(req.params.id, req.body, A(req))));
router.post("/:id/eta", wrap((req) => svc.setEta(req.params.id, req.body.date ?? null, A(req))));

// ─── Đơn vị ──────────────────────────────────────────────────────────────────
router.get("/:id/units/:unitId", wrap((req) => svc.getUnitSheet(req.params.id, req.params.unitId, A(req))));
router.put("/:id/units/:unitId/entries", wrap((req) => svc.saveUnitEntries(req.params.id, req.params.unitId, req.body.rows ?? [], A(req))));
router.post("/:id/units/:unitId/submit", wrap((req) => svc.submitUnit(req.params.id, req.params.unitId, A(req), req.body?.delivery)));

// ─── Ảnh chứng từ ký nhận (Thy 09/11/2026) ───────────────────────────────────
// Thư ký đơn vị (hoặc HC) tải 1–5 ảnh / PDF khi xác nhận nhận hàng; xoá được khi chưa xác nhận.
const parseFiles = (req: Request, res: Response) =>
  new Promise<Express.Multer.File[]>((resolve, reject) =>
    upload.array("files", 5)(req, res, (err: unknown) => {
      if (err) return reject(new AppError(err instanceof multer.MulterError && err.code === "LIMIT_FILE_SIZE" ? "File quá 50 MB" : err instanceof multer.MulterError && err.code === "LIMIT_UNEXPECTED_FILE" ? "Tối đa 5 ảnh mỗi lần" : err instanceof Error ? err.message : "Không nhận được file", 400));
      const files = (req.files as Express.Multer.File[] | undefined) ?? [];
      if (!files.length) return reject(new AppError("Chưa chọn ảnh", 400));
      resolve(files);
    }));
const receiptUnit = async (req: Request) => {
  const unit = await prisma.uniformCampaignUnit.findFirst({ where: { id: req.params.unitId, campaignId: req.params.id } });
  if (!unit) throw new AppError("Không tìm thấy đơn vị", 404);
  const actor = A(req);
  if (!svc.ownsUnit(actor, unit) && !isUniformHc(actor)) throw new AppError("Đơn vị này không thuộc phạm vi của bạn", 403);
  if (!unit.shipStatus) throw new AppError("Đơn vị chưa có hàng gửi về", 400);
  return unit;
};
router.post("/:id/units/:unitId/receipts", wrap(async (req, res) => {
  const unit = await receiptUnit(req);
  const files = await parseFiles(req, res);
  const have = await prisma.uniformCampaignFile.count({ where: { unitId: unit.id, kind: "RECEIPT" } });
  // CÓ ẢNH RỒI LÀ KHOÁ (Thy 09/11/2026 — không để thêm mãi): đơn vị đã xác nhận mà đã có ảnh ⇒ không tải thêm.
  // Đã xác nhận mà CHƯA có ảnh (hệ thống tự xác nhận sau 7 ngày) ⇒ được bổ sung MỘT lần.
  if (unit.receivedAt && have > 0) throw new AppError("Đơn vị đã có ảnh chứng từ — không thêm được nữa", 400);
  if (have + files.length > 5) throw new AppError(`Mỗi đơn vị tối đa 5 ảnh chứng từ (đang có ${have})`, 400);
  await fs.promises.mkdir(STORAGE, { recursive: true });
  const out = [];
  for (const file of files) {
    const storedName = crypto.randomBytes(16).toString("hex") + path.extname(file.originalname).toLowerCase();
    await fs.promises.writeFile(path.join(STORAGE, storedName), file.buffer);
    out.push(await prisma.uniformCampaignFile.create({
      data: { campaignId: unit.campaignId, unitId: unit.id, kind: "RECEIPT", fileName: Buffer.from(file.originalname, "latin1").toString("utf8"), mimeType: file.mimetype, size: file.size, storedName, uploadedById: A(req).userId },
      select: { id: true, fileName: true, mimeType: true, createdAt: true },
    }));
  }
  return out;
}));
router.delete("/:id/units/:unitId/receipts/:fileId", wrap(async (req) => {
  const unit = await receiptUnit(req);
  if (unit.receivedAt) throw new AppError("Đơn vị đã xác nhận nhận hàng — không xoá ảnh chứng từ được", 400);
  const f = await prisma.uniformCampaignFile.findFirst({ where: { id: req.params.fileId, unitId: unit.id, kind: "RECEIPT" } });
  if (!f) throw new AppError("Không tìm thấy ảnh", 404);
  await prisma.uniformCampaignFile.delete({ where: { id: f.id } });
  fs.promises.unlink(path.join(STORAGE, f.storedName)).catch(() => undefined);
  return { ok: true };
}));
router.post("/:id/units/:unitId/withdraw", wrap((req) => svc.withdrawUnit(req.params.id, req.params.unitId, A(req))));
router.post("/:id/units/:unitId/approve", wrap((req) => svc.approveUnit(req.params.id, req.params.unitId, req.body.decisions ?? {}, A(req))));
router.post("/:id/units/:unitId/return", wrap((req) => svc.returnUnit(req.params.id, req.params.unitId, req.body.reason, A(req))));
router.post("/:id/units/:unitId/assign", wrap((req) => svc.assignUnitSecretary(req.params.id, req.params.unitId, req.body.email, req.body.scope === "unit" ? "unit" : "camp", A(req))));
router.get("/:id/units/:unitId/suggest", wrap((req) => svc.suggestSecretaries(req.params.id, req.params.unitId, A(req))));
router.post("/:id/units/:unitId/reopen", wrap((req) => svc.reopenUnit(req.params.id, req.params.unitId, req.body.date, A(req))));

// ─── Đợt 2–3: nhận hàng, phân bổ, tồn chiến dịch, phiếu trả ──────────────────
router.get("/:id/shipping", wrap((req) => stock.getShipping(req.params.id, A(req))));
router.post("/:id/receive", wrap((req) => stock.receiveFromSupplier(req.params.id, req.body.rows ?? [], req.body.externalNo ?? null, A(req))));
router.post("/:id/units/:unitId/ship", wrap((req) => stock.shipUnit(req.params.id, req.params.unitId, req.body.omCode, A(req))));
router.get("/:id/units/:unitId/shipment", wrap((req) => stock.getUnitShipment(req.params.id, req.params.unitId, A(req))));
router.post("/:id/units/:unitId/confirm", wrap((req) => stock.confirmShipment(req.params.id, req.params.unitId, req.body.issues ?? [], A(req))));
router.post("/:id/units/:unitId/return-slip", wrap((req) => stock.createReturn(req.params.id, req.params.unitId, req.body.rows ?? [], A(req))));
router.get("/:id/stock", wrap((req) => stock.getStock(req.params.id, A(req))));
router.post("/:id/stock/in", wrap((req) => stock.stockIn(req.params.id, req.body, A(req))));
router.post("/:id/stock/out", wrap((req) => stock.stockOut(req.params.id, req.body, A(req))));
router.post("/:id/docs/:docId/receive", wrap((req) => stock.receiveBack(req.params.id, req.params.docId, req.body, A(req))));
router.post("/:id/docs/:docId/cancel", wrap((req) => stock.cancelDoc(req.params.id, req.params.docId, req.body.reason, A(req))));

// ─── 2 file Excel ────────────────────────────────────────────────────────────
function sendXlsx(res: Response, filename: string, buf: Buffer) {
  res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  const ascii = filename.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D").replace(/[^\x20-\x7e]/g, "_");
  res.setHeader("Content-Disposition", `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(filename)}`);
  res.send(buf);
}
/**
 * Tên file khi tải về (Thy 04/11): "<Loại file> - <Tên chiến dịch> - <Mã> - <ngày xuất>.xlsx", có dấu tiếng Việt,
 * đọc là biết file gì, của chiến dịch nào, xuất hôm nào. Bỏ ký tự Windows cấm trong tên file.
 */
function exportName(kind: string, c: { name: string; code: string }, extra?: string) {
  const clean = (x: string) => x.replace(/[\\/:*?"<>|\r\n\t]+/g, " ").replace(/\s+/g, " ").trim();
  const name = clean(c.name).slice(0, 80).trim();
  const now = new Date(Date.now() + 7 * 3600_000);
  const day = `${String(now.getUTCDate()).padStart(2, "0")}.${String(now.getUTCMonth() + 1).padStart(2, "0")}.${now.getUTCFullYear()}`;
  return `${[kind + (extra ? ` (${extra})` : ""), name, c.code, day].filter(Boolean).join(" - ")}.xlsx`;
}
const FORM_VI: Record<string, string> = { NAM: "Form nam", NU: "Form nữ", UNI: "Unisex", "": "" };

/**
 * File đặt hàng gửi NCC. HC 16/11/2026: NCC GIAO THẲNG VỀ TỪNG CÔNG TRƯỜNG; chỉ khối VĂN PHÒNG (và hàng dự phòng)
 * giao về Phòng Hành chính. Ba sheet:
 *   1. Tổng đặt NCC — món × form × size: Đăng ký | Dự phòng | Đặt NCC (như cũ).
 *   2. Giao hàng — mỗi điểm giao (Phòng Hành chính, từng công trường) kèm người nhận / SĐT / địa chỉ thư ký nhập
 *      và số lượng món × size. Cộng các điểm = cột Đặt NCC.
 *   3. Danh sách người nhận — từng người, size từng món, theo điểm giao — để NCC đóng gói, ghi tên.
 */
// Danh sách nhận hàng của đơn vị (Thy 23/11/2026) — thư ký đối chiếu khi hàng tới; P.HC tải để xem.
router.get("/:id/units/:unitId/receive-list.xlsx", async (req, res) => {
  try {
    const d = await unitReceiveList(req.params.id, req.params.unitId);
    if (!svc.ownsUnit(A(req), d.unit) && !canViewAsHc(A(req))) throw new AppError("Đơn vị này không thuộc phạm vi của bạn", 403);
    sendXlsx(res, receiveListFileName(d), await receiveListXlsx(d));
  } catch (err) {
    handleError(err, res, req);
  }
});

// ─── Cấp đặc biệt từ tồn kế hoạch (Thy 23/11/2026) ──────────────────────────
router.get("/:id/special", wrap((req) => special.listSpecials(req.params.id, A(req))));
router.post("/:id/special", wrap((req) => special.createSpecial(req.params.id, req.body ?? {}, A(req))));
router.get("/:id/special/route", wrap((req) => special.suggestRoute(req.params.id, String(req.query.employeeKey ?? ""), A(req))));
router.post("/:id/special/:sid/approve", wrap((req) => special.approveSpecial(req.params.id, req.params.sid, req.body ?? {}, A(req))));
router.post("/:id/special/:sid/reject", wrap((req) => special.rejectSpecial(req.params.id, req.params.sid, String(req.body?.reason ?? ""), A(req))));
router.post("/:id/special/:sid/withdraw", wrap((req) => special.withdrawSpecial(req.params.id, req.params.sid, A(req))));
router.post("/:id/special/:sid/cancel", wrap((req) => special.cancelSpecial(req.params.id, req.params.sid, String(req.body?.reason ?? ""), A(req))));
router.post("/:id/special/:sid/confirm", wrap((req) => special.confirmSpecial(req.params.id, req.params.sid, A(req))));
router.post("/:id/special/:sid/receipts", wrap(async (req, res) => {
  const s = await special.assertCanConfirm(req.params.id, req.params.sid, A(req));
  if (s.status !== "SENT") throw new AppError("Lượt này không ở trạng thái chờ xác nhận nhận", 400);
  const files = await parseFiles(req, res);
  const have = await prisma.uniformCampaignFile.count({ where: { specialId: s.id, kind: "SPECIAL_RECEIPT" } });
  if (have + files.length > 5) throw new AppError(`Mỗi lượt tối đa 5 ảnh chứng từ (đang có ${have})`, 400);
  await fs.promises.mkdir(STORAGE, { recursive: true });
  const out = [];
  for (const file of files) {
    const storedName = crypto.randomBytes(16).toString("hex") + path.extname(file.originalname).toLowerCase();
    await fs.promises.writeFile(path.join(STORAGE, storedName), file.buffer);
    out.push(await prisma.uniformCampaignFile.create({
      data: { campaignId: s.campaignId, specialId: s.id, kind: "SPECIAL_RECEIPT", fileName: Buffer.from(file.originalname, "latin1").toString("utf8"), mimeType: file.mimetype, size: file.size, storedName, uploadedById: A(req).userId },
      select: { id: true, fileName: true, mimeType: true, createdAt: true },
    }));
  }
  return out;
}));

router.get("/:id/export/order.xlsx", async (req, res) => {
  try {
    const d = await svc.exportData(req.params.id, A(req));
    const HC_POINT = "Phòng Hành chính";
    // Thứ tự món × form × size cố định — dùng chung cho cả 3 sheet.
    const combos: { key: string; itemId: string; item: string; form: string; size: string }[] = [];
    for (const it of d.items) {
      const forms = formsOf(it).length ? formsOf(it) : [""];
      for (const f of forms) {
        const sizes = f === "NAM" ? it.sizesNam : f === "NU" ? it.sizesNu : f === "UNI" ? it.sizesUni : [""];
        for (const sz of sizes) combos.push({ key: `${it.id}|${f}|${sz}`, itemId: it.id, item: it.name, form: f, size: sz });
      }
    }

    // ── Sheet 1: tổng đặt NCC ──
    const rows: SheetRow[] = [
      { cells: [`ĐẶT HÀNG NCC — ${d.campaign.name}`], kind: "title" },
      { cells: ["Mã kế hoạch", d.campaign.code], kind: "meta" },
      { cells: ["Đơn vị tính vào", `${d.unitsCounted} đơn vị đã gửi / đã chốt`], kind: "meta" },
      { cells: ["Giao hàng", `Công trường: NCC giao thẳng về từng công trường. Khối văn phòng + dự phòng: giao về ${HC_POINT}. Chi tiết ở sheet "Giao hàng".`], kind: "meta" },
      { cells: [] },
      { cells: ["Món", "Form", "Size", "Đăng ký", "Dự phòng", "Đặt NCC"], kind: "header" },
    ];
    let grand = 0;
    for (const it of d.items) {
      const forms = formsOf(it).length ? formsOf(it) : [""];
      for (const f of forms) {
        let sub = 0;
        for (const c of combos.filter((x) => x.itemId === it.id && x.form === f)) {
          const reg = d.registered[c.key] ?? 0, res_ = d.reserves[c.key] ?? 0;
          if (!reg && !res_) continue;
          rows.push({ cells: [it.name, FORM_VI[f], c.size || "—", reg, res_, reg + res_], kind: "data" });
          sub += reg + res_;
        }
        if (sub) rows.push({ cells: [`Tổng ${it.name}${f ? ` · ${FORM_VI[f].toLowerCase()}` : ""}`, "", "", "", "", sub], kind: "subtotal" });
        grand += sub;
      }
    }
    rows.push({ cells: ["Tổng cộng", "", "", "", "", grand], kind: "total" });

    // ── Điểm giao (Thy 20/11/2026): mỗi công trường VÀ mỗi phòng ban khối văn phòng là một điểm, người nhận là
    //    thư ký đơn vị. Văn phòng giao về địa chỉ P.HC (chỉ khác người nhận / SĐT). Hàng dự phòng = điểm P.HC. ──
    type Point = { name: string; receiver: string; phone: string; address: string; kind: "HC" | "OFFICE" | "SITE"; qty: Map<string, number> };
    const hcInfo = await getHcDelivery();
    const hcPoint: Point = { name: `${HC_POINT} (dự phòng)`, receiver: hcInfo.name, phone: hcInfo.phone, address: hcInfo.address, kind: "HC", qty: new Map() };
    const officeUnits = d.units.filter((u) => u.kind !== "SITE");
    const secEmails = officeUnits.flatMap((u) => (u.secretaryEmail ?? "").split(/[,;]/)).map((x) => x.trim()).filter(Boolean);
    const secPhones = await svc.secretaryPhones(secEmails);
    const firstOf = (x: string | null | undefined) => (x ?? "").split(/[,;]/)[0]?.trim() ?? "";
    const sitePoints: Point[] = [];
    const officePoints: Point[] = [];
    const pointOfUnit = new Map<string, Point>();
    for (const u of d.units) {
      if (u.kind === "SITE") {
        const p: Point = { name: u.name, receiver: u.deliveryName ?? "", phone: u.deliveryPhone ?? "", address: u.deliveryAddress ?? "", kind: "SITE", qty: new Map() };
        sitePoints.push(p);
        pointOfUnit.set(u.id, p);
      } else {
        const receiver = u.deliveryName || firstOf(u.secretaryName);
        const phone = u.deliveryPhone || secPhones.get(firstOf(u.secretaryEmail).toLowerCase()) || "";
        const p: Point = { name: u.name, receiver, phone, address: hcInfo.address, kind: "OFFICE", qty: new Map() };
        officePoints.push(p);
        pointOfUnit.set(u.id, p);
      }
    }
    for (const e of d.entries) {
      const p = pointOfUnit.get(e.unitId);
      if (!p || e.declined) continue;
      const k = `${e.itemId}|${e.form ?? ""}|${e.size ?? ""}`;
      p.qty.set(k, (p.qty.get(k) ?? 0) + qtyOf(e, true));
    }
    for (const [k, q] of Object.entries(d.reserves)) if (q) hcPoint.qty.set(k, (hcPoint.qty.get(k) ?? 0) + q);
    const byName = (a: Point, b: Point) => a.name.localeCompare(b.name, "vi");
    const points = [hcPoint, ...officePoints.sort(byName), ...sitePoints.sort(byName)]
      .filter((p) => [...p.qty.values()].some((q) => q > 0));

    // ── Sheet 2: giao hàng theo điểm ──
    // Thông tin điểm giao GỘP Ô dọc theo các dòng của điểm đó; cuối mỗi điểm có dòng cộng riêng từng món × form
    // (áo nam / áo nữ) rồi dòng cộng cả điểm; cuối sheet là tổng nam / nữ và tổng cộng (nền vàng).
    const ship: SheetRow[] = [
      { cells: [`GIAO HÀNG THEO ĐỊA ĐIỂM — ${d.campaign.name}`], kind: "title" },
      { cells: ["Mã kế hoạch", d.campaign.code], kind: "meta" },
      { cells: ["Cách giao", `Công trường: NCC giao thẳng về công trường. Khối văn phòng: giao về địa chỉ ${HC_POINT}, ghi tên thư ký phòng ban nhận. Hàng dự phòng: giao ${HC_POINT}.`], kind: "meta" },
      { cells: [] },
      { cells: ["STT", "Điểm giao", "Người nhận", "SĐT", "Địa chỉ giao", "Món", "Form", "Size", "SL"], kind: "header" },
    ];
    // Nhóm cộng: món × form (Áo thun · form nam). Món không size / unisex thì theo món.
    const groupKey = (c: (typeof combos)[number]) => `${c.itemId}|${c.form}`;
    const groupLabel = (c: (typeof combos)[number]) => `${c.item}${c.form ? ` · ${FORM_VI[c.form].toLowerCase()}` : ""}`;
    const groupOrder: { key: string; label: string }[] = [];
    for (const c of combos) if (!groupOrder.some((g) => g.key === groupKey(c))) groupOrder.push({ key: groupKey(c), label: groupLabel(c) });
    const grandBy = new Map<string, number>();
    let shipTotal = 0;
    points.forEach((p, i) => {
      const missing = p.kind === "HC" ? "(P.HC chưa nhập ở trang Tổng hợp)" : p.kind === "OFFICE" ? "(chưa có thư ký)" : "(thư ký chưa nhập)";
      const receiver = p.kind === "SITE" || p.kind === "OFFICE" ? (p.receiver ? `${p.receiver}${p.kind === "OFFICE" ? " — Thư ký" : ""}` : missing) : p.receiver || missing;
      const address = p.address || missing;
      const lines = combos.filter((c) => (p.qty.get(c.key) ?? 0) > 0);
      const subBy = new Map<string, number>();
      // Thông tin điểm giao gộp ô xuống hết cả các dòng "Tổng món · form" của điểm đó (Thy 21/11/2026).
      const groupsHere = new Set(lines.map((c) => groupKey(c))).size;
      const span = lines.length + groupsHere;
      lines.forEach((c, j) => {
        const q = p.qty.get(c.key)!;
        subBy.set(groupKey(c), (subBy.get(groupKey(c)) ?? 0) + q);
        ship.push({
          cells: j === 0 ? [i + 1, p.name, receiver, p.phone, address, c.item, FORM_VI[c.form], c.size || "—", q] : ["", "", "", "", "", c.item, FORM_VI[c.form], c.size || "—", q],
          kind: "data",
          merges: j === 0 && span > 1 ? [0, 1, 2, 3, 4].map((col) => ({ col, down: span })) : undefined,
        });
      });
      let sub = 0;
      for (const g of groupOrder) {
        const q = subBy.get(g.key) ?? 0;
        if (!q) continue;
        // Luôn có dòng tổng từng món · form, kể cả điểm chỉ có nam (Thy 21/11/2026) — nền vàng nhạt cho nổi.
        ship.push({ cells: ["", "", "", "", "", `Tổng ${g.label}`, "", "", q], kind: "subtotal", merges: [{ col: 5, span: 3 }] });
        grandBy.set(g.key, (grandBy.get(g.key) ?? 0) + q);
        sub += q;
      }
      // Tổng mỗi điểm giao: nền xanh dương nhạt cho nổi (Thy 21/11/2026).
      ship.push({ cells: [`Tổng ${p.name}`, "", "", "", "", "", "", "", sub], kind: "point", merges: [{ col: 0, span: 8 }] });
      shipTotal += sub;
    });
    ship.push({ cells: [] });
    for (const g of groupOrder) {
      const q = grandBy.get(g.key) ?? 0;
      if (q) ship.push({ cells: [`Tổng ${g.label}`, "", "", "", "", "", "", "", q], kind: "grand", merges: [{ col: 0, span: 8 }] });
    }
    ship.push({ cells: [`TỔNG CỘNG ${points.length} ĐIỂM GIAO`, "", "", "", "", "", "", "", shipTotal], kind: "grand", merges: [{ col: 0, span: 8 }] });
    if (shipTotal !== grand) {
      ship.push({ cells: [`Lưu ý: tổng các điểm giao (${shipTotal}) khác tổng đặt NCC (${grand}) — kiểm tra lại đơn vị chưa chốt.`], kind: "note" });
    }

    // ── Sheet 3: danh sách người nhận (để NCC đóng gói theo tên) ──
    const cols = d.items.map((it) => ({ id: it.id, name: it.name, hasSize: formsOf(it).length > 0 }));
    const before = ["STT", "Điểm giao", "MSNV", "Họ tên", "Giới tính", "Đơn vị", "Khối"];
    const top: (string | number)[] = [...before];
    const bottom: (string | number)[] = before.map(() => "");
    const merges: { col: number; span?: number; down?: number }[] = before.map((_, i) => ({ col: i, down: 2 }));
    for (const c of cols) {
      if (c.hasSize) { merges.push({ col: top.length, span: 2 }); top.push(c.name, ""); bottom.push("Size", "SL"); }
      else { merges.push({ col: top.length, down: 2 }); top.push(c.name); bottom.push(""); }
    }
    merges.push({ col: top.length, down: 2 }); top.push("Ghi chú"); bottom.push("");
    const FORM_SHORT: Record<string, string> = { NAM: "Nam", NU: "Nữ", UNI: "" };
    const unitById = new Map(d.units.map((u) => [u.id, u]));
    type Person = { point: string; order: number; code: string; name: string; gender: string | null; unit: string; kind: string; entries: typeof d.entries };
    const byPerson = new Map<string, Person>();
    for (const e of d.entries) {
      const u = unitById.get(e.unitId);
      const p = pointOfUnit.get(e.unitId);
      if (!u || !p || e.declined) continue;
      const key = `${e.unitId}|${e.employeeKey}`;
      const row = byPerson.get(key) ?? {
        point: p.name, order: p.kind === "SITE" ? 1 : 0,
        code: e.employeeCode ?? "", name: e.employeeName, gender: e.gender, unit: u.name, kind: u.kind === "SITE" ? "Công trường" : "Văn phòng", entries: [],
      };
      row.entries.push(e);
      byPerson.set(key, row);
    }
    const people = [...byPerson.values()].sort((a, b) =>
      a.order - b.order || a.point.localeCompare(b.point, "vi") || a.unit.localeCompare(b.unit, "vi") || a.name.localeCompare(b.name, "vi"));
    const totals = cols.map(() => 0);
    const list: SheetRow[] = [
      { cells: [`DANH SÁCH NGƯỜI NHẬN — ${d.campaign.name}`], kind: "title" },
      { cells: ["Mã kế hoạch", d.campaign.code], kind: "meta" },
      { cells: [`Đóng gói theo từng người, ghi tên; gom theo điểm giao như sheet "Giao hàng". Không gồm hàng dự phòng.`], kind: "note" },
      { cells: [] },
      { cells: top, kind: "header", merges },
      { cells: bottom, kind: "header" },
      ...people.map((p, i) => {
        const itemCells = cols.flatMap((c, k) => {
          const es = p.entries.filter((x) => x.itemId === c.id);
          const q = es.reduce((n, x) => n + qtyOf(x, true), 0);
          totals[k] += q;
          if (!c.hasSize) return [q || ""];
          if (!q) return ["", ""];
          return [es.map((x) => [FORM_SHORT[x.form ?? ""], x.size].filter(Boolean).join(" ")).join(", "), q];
        });
        return { cells: [i + 1, p.point, p.code, p.name, genderVi(p.gender), p.unit, p.kind, ...itemCells, genderMismatchNote(p.gender, p.entries)], kind: "data" } as SheetRow;
      }),
      { cells: ["Tổng cộng", "", "", `${people.length} người`, "", "", "", ...cols.flatMap((c, k) => (c.hasSize ? ["", totals[k]] : [totals[k]])), ""], kind: "total" },
    ];
    const itemWidths = cols.flatMap((c) => (c.hasSize ? [10, 6] : [9]));

    const buf = await buildXlsxBook([
      { name: "Tổng đặt NCC", rows, colWidths: [30, 12, 8, 10, 10, 10], centerCols: [2] },
      { name: "Giao hàng", rows: ship, colWidths: [6, 36, 26, 14, 48, 22, 10, 8, 8], centerCols: [0, 7, 8] },
      { name: "Danh sách người nhận", rows: list, autoFilter: true, colWidths: [6, 30, 13, 26, 10, 30, 12, ...itemWidths, 32], centerCols: [4, ...itemWidths.map((_, k) => before.length + k)] },
    ]);
    sendXlsx(res, exportName("Đặt hàng NCC", d.campaign), buf);
  } catch (err) {
    handleError(err, res, req);
  }
});

/**
 * File CHI TIẾT CẤP PHÁT (Thy 04/11): xuất SAU khi HC gửi hàng về đơn vị (có mã OM) — cùng khuôn với
 * "Chi tiết cấp phát đồng phục" của báo cáo xuất hàng: logo, tiêu đề, kỳ, đơn vị, ngày xuất, tiêu đề cột 2 tầng
 * (món có size = "Size | SL"). Mỗi dòng = một nhân viên trong một lần gửi hàng (một mã OM). Màn Tổng hợp chỉ
 * còn File đặt hàng gửi NCC (số theo size, chưa có tên người).
 */
/**
 * Trang "Tổng hợp" (Thy 10/11/2026): mỗi đơn vị một dòng — số người ban đầu → nghỉ / chuyển đi / chuyển đến / mới
 * → số đang làm sau rà soát, để HC chốt số. Ban đầu = hiện có − mới − chuyển đến + chuyển đi trong chiến dịch
 * (người chuyển trong chiến dịch đã mang dòng size sang đơn vị mới, đơn vị cũ chỉ còn sự kiện).
 *   Đang làm = Ban đầu − Nghỉ − Chuyển đi + Chuyển đến + Mới = Được cấp + Không nhận + Chờ đợt sau.
 */
export function reviewSummarySheet(d: Awaited<ReturnType<typeof review.reviewExport>>) {
  type Row = { quit: number; outExt: number; added: number; issued: number; declined: number; waitNext: number; total: number };
  const per = new Map<string, Row>(d.units.map((u) => [u.id, { quit: 0, outExt: 0, added: 0, issued: 0, declined: 0, waitNext: 0, total: 0 }]));
  for (const p of d.people) {
    const r = per.get(p.unit.id);
    if (!r) continue;
    r.total++;
    const flag = p.rows.find((x) => x.reviewFlag)?.reviewFlag ?? null;
    const note = p.rows.find((x) => x.reviewNote)?.reviewNote ?? "";
    if (flag === "QUIT" || (flag === "MANUAL" && note.startsWith("Nghỉ việc"))) { r.quit++; continue; }
    if (flag === "MOVED_OUT" || flag === "MANUAL") { r.outExt++; continue; }
    if (flag === "NEW" || flag === "NEW_LATE" || flag === "WAIT_NEXT") r.added++;
    if (flag === "WAIT_NEXT") r.waitNext++;
    else if (p.rows.some((x) => x.declined)) r.declined++;
    else r.issued++;
  }
  const blank = (n: number) => n || "";
  const dmy = (x: Date) => new Date(x).toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });
  const sum = { start: 0, quit: 0, movedOut: 0, outExt: 0, movedIn: 0, added: 0, active: 0, issued: 0, declined: 0, waitNext: 0 };
  const data: SheetRow[] = d.units.map((u, i) => {
    const r = per.get(u.id)!;
    const mv = d.unitMoves.get(u.id) ?? { in: 0, out: 0 };
    const start = r.total - r.added - mv.in + mv.out;
    const active = r.total - r.quit - r.outExt;
    const line = { start, quit: r.quit, movedOut: mv.out, outExt: r.outExt, movedIn: mv.in, added: r.added, active, issued: r.issued, declined: r.declined, waitNext: r.waitNext };
    for (const k of Object.keys(sum) as (keyof typeof sum)[]) sum[k] += line[k];
    const confirm = u.reviewStatus === "PENDING" ? "Chưa xác nhận"
      : u.reviewedAt ? `${u.reviewedByName ?? ""} · ${dmy(u.reviewedAt)}`.replace(/^ · /, "") : "";
    return {
      cells: [i + 1, u.name, u.kind === "SITE" ? "Công trường" : "Văn phòng", u.secretaryName ?? "", start,
        blank(r.quit), blank(mv.out + r.outExt), blank(mv.in), blank(r.added), active,
        blank(r.issued), blank(r.declined), blank(r.waitNext), confirm],
    };
  });
  const head1 = ["STT", "Đơn vị", "Khối", "Thư ký", "Ban đầu", "Thay đổi khi rà soát", "", "", "", "Đang làm sau rà soát", "Trong đó", "", "", "Thư ký xác nhận rà soát"];
  const head2 = ["", "", "", "", "", "Nghỉ việc", "Chuyển đi", "Chuyển đến", "Mới vào", "", "Được cấp", "Không nhận", "Chờ đợt sau", ""];
  const merges: { col: number; span?: number; down?: number }[] = [
    ...[0, 1, 2, 3, 4].map((col) => ({ col, down: 2 })), { col: 5, span: 4 }, { col: 9, down: 2 }, { col: 10, span: 3 }, { col: 13, down: 2 },
  ];
  const rows: SheetRow[] = [
    { cells: [], kind: "logo" },
    { cells: [`TỔNG HỢP RÀ SOÁT THEO ĐƠN VỊ — ${d.campaign.name.toUpperCase()}`], kind: "title" },
    { cells: ["Kế hoạch", d.campaign.code], kind: "meta" },
    { cells: ["Rà soát", d.round ? `Lần ${d.round.round}${d.round.closedAt ? ` · chốt ${dmy(d.round.closedAt)}` : " · đang mở"}` : "Chưa rà soát"], kind: "meta" },
    { cells: ["Ngày xuất", dmy(new Date())], kind: "meta" },
    { cells: ["Số người, tính từ danh sách ban đầu qua mọi lần rà soát. Đang làm = Ban đầu − Nghỉ việc − Chuyển đi + Chuyển đến + Mới vào. Chi tiết từng người ở trang \"Sau rà soát\"."], kind: "note" },
    { cells: [] },
    { cells: head1, kind: "header", merges },
    { cells: head2, kind: "header" },
    ...data,
    { cells: ["Tổng cộng", "", "", "", sum.start, sum.quit, sum.movedOut + sum.outExt, sum.movedIn, sum.added, sum.active, sum.issued, sum.declined, sum.waitNext, ""], kind: "total" },
  ];
  return { name: "Tổng hợp", rows, autoFilter: true, colWidths: [6, 34, 12, 24, 10, 10, 11, 11, 10, 12, 10, 11, 11, 26], centerCols: [4, 5, 6, 7, 8, 9, 10, 11, 12] };
}

// Danh sách sau rà soát: mọi người kể cả người không cấp, cột Tình trạng để lọc (Thy 09/11/2026).
router.get("/:id/export/review.xlsx", async (req, res) => {
  try {
    const d = await review.reviewExport(req.params.id, A(req));
    const STATE: Record<string, string> = { QUIT: "Nghỉ việc", MOVED_OUT: "Chuyển đi", MOVED_IN: "Chuyển đến", MANUAL: "Thư ký báo không cấp", MANUAL_IN: "Chuyển đến (thư ký báo)", NEW: "Mới", NEW_LATE: "Mới", WAIT_NEXT: "Chờ đợt sau" };
    const cols = d.items.map((it) => ({ id: it.id, name: it.name, hasSize: formsOf(it).length > 0 }));
    const before = ["STT", "MSNV", "Họ tên", "Giới tính", "Đơn vị", "Khối", "Thư ký", "Người nhận hàng", "SĐT nhận hàng", "Địa chỉ giao nhận"];
    const after = ["Tình trạng", "Ghi chú"];
    const top: (string | number)[] = [...before];
    const bottom: (string | number)[] = before.map(() => "");
    const merges: { col: number; span?: number; down?: number }[] = before.map((_, i) => ({ col: i, down: 2 }));
    for (const c of cols) {
      if (c.hasSize) { merges.push({ col: top.length, span: 2 }); top.push(c.name, ""); bottom.push("Size", "SL"); }
      else { merges.push({ col: top.length, down: 2 }); top.push(c.name); bottom.push(""); }
    }
    for (const a of after) { merges.push({ col: top.length, down: 2 }); top.push(a); bottom.push(""); }
    const FORM_SHORT: Record<string, string> = { NAM: "Nam", NU: "Nữ", UNI: "" };
    const totals = cols.map(() => 0);
    const rows: SheetRow[] = [
      { cells: [], kind: "logo" },
      { cells: [`DANH SÁCH SAU RÀ SOÁT — ${d.campaign.name.toUpperCase()}`], kind: "title" },
      { cells: ["Kế hoạch", d.campaign.code], kind: "meta" },
      { cells: ["Rà soát", d.round ? `Lần ${d.round.round}${d.round.closedAt ? ` · chốt ${new Date(d.round.closedAt).toLocaleDateString("vi-VN")}` : " · đang mở"}` : "Chưa rà soát"], kind: "meta" },
      { cells: ["Ngày xuất", new Date().toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })], kind: "meta" },
      { cells: ["Mỗi dòng là một người. Người nghỉ việc / chuyển đi có SL = 0 — lọc cột Tình trạng để bỏ."], kind: "note" },
      { cells: [] },
      { cells: top, kind: "header", merges },
      { cells: bottom, kind: "header" },
      ...d.people.map((p, i) => {
        const flag = p.rows.find((r) => r.reviewFlag)?.reviewFlag ?? null;
        const declined = p.rows.find((r) => r.declined)?.declined ?? null;
        const itemCells = cols.flatMap((c, k) => {
          const e = p.rows.find((x) => x.itemId === c.id);
          const q = e ? qtyOf(e) : 0;
          totals[k] += q;
          if (!c.hasSize) return [q];
          if (!e) return ["", ""];
          return [[FORM_SHORT[e.form ?? ""], e.size].filter(Boolean).join(" "), q];
        });
        const state = flag ? STATE[flag] : declined ? "Không nhận" : "Đang làm";
        const gender = p.rows[0]?.gender ?? null;
        const note = [p.rows.find((r) => r.reviewNote)?.reviewNote ?? declined ?? "", genderMismatchNote(gender, p.rows)].filter(Boolean).join("; ");
        return { cells: [i + 1, p.code ?? "", p.name, genderVi(gender), p.unit.name, p.unit.kind === "SITE" ? "Công trường" : "Văn phòng", p.unit.secretaryName ?? "", p.unit.deliveryName ?? "", p.unit.deliveryPhone ?? "", p.unit.deliveryAddress ?? "", ...itemCells, state, note] } as SheetRow;
      }),
      { cells: ["Tổng cộng (người được cấp)", "", "", "", "", "", "", "", "", "", ...cols.flatMap((c, k) => (c.hasSize ? ["", totals[k]] : [totals[k]])), "", ""], kind: "total" },
    ];
    const itemWidths = cols.flatMap((c) => (c.hasSize ? [10, 6] : [9]));
    const buf = await buildXlsxBook([reviewSummarySheet(d), {
      name: "Sau rà soát", rows, autoFilter: true,
      colWidths: [6, 13, 26, 10, 30, 12, 24, 22, 13, 40, ...itemWidths, 20, 40],
      centerCols: [3, ...itemWidths.map((_, k) => before.length + k)],
    }]);
    sendXlsx(res, exportName("Danh sách sau rà soát", d.campaign), buf);
  } catch (err) {
    handleError(err, res, req);
  }
});

router.get("/:id/export/issuance.xlsx", async (req, res) => {
  try {
    const d = await stock.issuanceExport(req.params.id, A(req));
    const dmy = (x: Date | null) => (x ? new Date(x).toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" }) : "");
    const cols = d.items.map((it) => ({ id: it.id, name: it.name, hasSize: formsOf(it).length > 0 }));
    const before = ["STT", "Mã kế hoạch", "MSNV", "MSNV cũ", "Họ tên", "Giới tính", "Đơn vị", "Khối", "Nhóm HĐ"];
    const after = ["Thư ký", "Ngày cấp", "Mã OM", "Ghi chú"];
    const top: (string | number)[] = [...before];
    const bottom: (string | number)[] = before.map(() => "");
    const merges: { col: number; span?: number; down?: number }[] = before.map((_, i) => ({ col: i, down: 2 }));
    for (const c of cols) {
      if (c.hasSize) { merges.push({ col: top.length, span: 2 }); top.push(c.name, ""); bottom.push("Size", "SL"); }
      else { merges.push({ col: top.length, down: 2 }); top.push(c.name); bottom.push(""); }
    }
    for (const a of after) { merges.push({ col: top.length, down: 2 }); top.push(a); bottom.push(""); }
    const FORM_SHORT: Record<string, string> = { NAM: "Nam", NU: "Nữ", UNI: "" };
    const totals = cols.map(() => 0);
    const rows: SheetRow[] = [
      { cells: [], kind: "logo" },
      { cells: [`CHI TIẾT CẤP PHÁT ĐỒNG PHỤC — ${d.campaign.name.toUpperCase()}`], kind: "title" },
      { cells: ["Kế hoạch", `${d.campaign.code}${d.campaign.orderCode ? ` · đơn đặt ${d.campaign.orderCode}` : ""}${d.campaign.supplierName ? ` · NCC ${d.campaign.supplierName}` : ""}`], kind: "meta" },
      { cells: ["Đơn vị", d.shippedUnits === d.totalUnits ? `Tất cả đơn vị (${d.totalUnits})` : `${d.shippedUnits}/${d.totalUnits} đơn vị đã gửi hàng`], kind: "meta" },
      { cells: ["Ngày xuất", dmy(new Date())], kind: "meta" },
      { cells: ["Mỗi dòng là một nhân viên trong một lần gửi hàng (một ngày cấp, một mã OM). Chỉ gồm đơn vị P.HC đã gửi hàng."], kind: "note" },
      { cells: [] },
      { cells: top, kind: "header", merges },
      { cells: bottom, kind: "header" },
      ...d.people.map((p, i) => {
        const itemCells = cols.flatMap((c, k) => {
          const e = p.entries.find((x) => x.itemId === c.id);
          const q = e ? qtyOf(e) : 0;
          totals[k] += q;
          if (!c.hasSize) return [q || ""];
          if (!e || !q) return ["", ""];
          return [[FORM_SHORT[e.form ?? ""], e.size].filter(Boolean).join(" "), q];
        });
        return {
          cells: [i + 1, d.campaign.code, p.code ?? "", p.oldCodes, p.name, genderVi(p.gender), p.unitName, p.kind === "SITE" ? "Công trường" : "Văn phòng", p.group,
            ...itemCells, p.secretaryName, dmy(p.shippedAt), p.omCode, p.note],
        } as SheetRow;
      }),
      { cells: ["Tổng cộng", "", "", "", "", "", "", "", "", ...cols.flatMap((c, k) => (c.hasSize ? ["", totals[k]] : [totals[k]])), "", "", "", ""], kind: "total" },
    ];
    const itemWidths = cols.flatMap((c) => (c.hasSize ? [10, 6] : [9]));
    const buf = await buildXlsxBook([{
      name: "Chi tiết", rows, autoFilter: true,
      colWidths: [6, 13, 13, 13, 26, 10, 30, 12, 11, ...itemWidths, 26, 11, 18, 34],
      centerCols: [5, ...itemWidths.map((_, k) => before.length + k)],
    }]);
    sendXlsx(res, exportName("Chi tiết cấp phát", d.campaign, d.shippedUnits < d.totalUnits ? `${d.shippedUnits} trên ${d.totalUnits} đơn vị` : undefined), buf);
  } catch (err) {
    handleError(err, res, req);
  }
});

export { router as uniformCampaignsRouter };
