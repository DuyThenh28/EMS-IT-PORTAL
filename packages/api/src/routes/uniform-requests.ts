/**
 * Yêu cầu cấp phát: tạo (U-01), theo dõi (U-02), hộp đến của HC (U-04),
 * chốt số lượng & cấp nhiều đợt (U-05), xác nhận đã nhận (U-06).
 */
import { prisma } from "../lib/prisma";
import { REQUEST_STATUS } from "../lib/uniform-constants";
import { COMPANIES, companyEmployeeKeys, intersectCompany, parseCompany } from "../lib/uniform-company";
import { Router } from "express";
import { requireAuth } from "../middleware/auth";
import { attachUniformActor, requireHc, requireHcView, requireRequestCreator, requireSecretary, requireUniformAccess } from "../middleware/uniform-auth";
import { handleError } from "../lib/handle-error";
import { AppError } from "../lib/app-error";
import {
  canConfirmReceipt,
  canViewAsHc,
  canViewUniformRequest,
  canViewUniformReports,
  canManageUniformRoles,
  employeeKeysInScope,
  employeesOutOfScope,
  isRecruiterOnly,
  ownerIdsOf,
  resolveEmployeeScope,
  type UniformActor,
  isRequesterRole,
  isSiteHelper,
  isUniformHc,
} from "../lib/uniform-authz";
import { currentFiscalYear } from "../lib/uniform-fiscal-year";
import {
  approveLinesSchema,
  cancelRequestSchema,
  resolveCancelSchema,
  confirmReceiptSchema,
  sizeExchangeRequestSchema,
  resolveExchangeSchema,
  createRequestSchema,
  issueBatchSchema,
  issueLinesSchema,
  listRequestsSchema,
  siteCommanderSchema,
  handbackRequestSchema,
  resolveHandbackSchema,
  resolveHandbackBatchSchema,
} from "../schemas-uniform";
import * as service from "../services/uniform-request.service";
import * as handback from "../services/uniform-handback.service";
import * as cancelSvc from "../services/uniform-cancel.service";
import { logger } from "../lib/logger";
import {
  notifyBatchIssued,
  notifyRequestIssued,
  notifyRequestSubmitted,
  notifyDraftPrepared,
  type NotifyOutcome,
  notifyReceiptConfirmed,
  notifySizeExchangeRequested,
  notifySizeExchangeResolved,
  notifyHandbackRequested,
  notifyHandbackResolved,
  notifyCancelResolved,
  notifyCancelledBySecretary,
} from "../lib/uniform-notify";
import { auditUniformWrites, REQUEST_AUDIT_ONLY, REQUEST_SNAPSHOTS } from "../lib/uniform-audit";

/**
 * Gửi email nhưng KHÔNG cho lỗi gửi mail làm hỏng nghiệp vụ.
 *
 * Yêu cầu đã lưu vào database rồi; nếu Power Automate lỗi mà ta ném lỗi ra thì
 * người dùng tưởng thao tác thất bại và bấm lại, sinh dữ liệu trùng. Ngược lại
 * cũng không được im lặng báo thành công — kết quả thật trả về trong trường
 * `notification` để màn hình nói rõ "đã gửi" hay "chưa gửi được".
 */
async function safeNotify(
  run: () => Promise<NotifyOutcome>,
  requestId: string,
  stage: string,
): Promise<NotifyOutcome> {
  try {
    return await run();
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    logger.error({ err: reason, requestId, stage }, "[Uniform] gửi email thất bại");
    return { sent: false, to: null, cc: [], reason };
  }
}

const router = Router();
router.use(requireAuth, attachUniformActor, requireUniformAccess);

/**
 * Tuyển dụng XEM (không sửa) yêu cầu đã gửi của người mới khối VP do admin phòng ban tạo — biết size để chuẩn bị
 * onboard (Thy 30/10/2026). Trả khoá nhân viên trong phạm vi; null = không áp dụng.
 */
async function recruiterViewKeys(actor: UniformActor): Promise<string[] | null> {
  if (canViewAsHc(actor) || !actor.uniformRoles.includes("RECRUITER")) return null;
  return employeeKeysInScope(resolveEmployeeScope(actor));
}
// BR-02: mọi thao tác ghi thành công ⇒ uniform_audit_logs (lib/uniform-audit.ts).
router.use(auditUniformWrites("REQUEST", REQUEST_SNAPSHOTS, { only: REQUEST_AUDIT_ONLY }));

// GET /api/uniform/requests
router.get("/", async (req, res) => {
  try {
    const parsed = listRequestsSchema.safeParse(req.query);
    if (!parsed.success) throw new AppError(parsed.error.issues[0]?.message ?? "Tham số không hợp lệ", 400);
    const actor = req.uniformActor!;

    // Thư ký chỉ thấy yêu cầu của mình (tự tạo hoặc được tạo giùm); HC thấy tất cả (có thể lọc "của tôi").
    // Mail nhóm (30/10/2026): "của mình" gồm cả yêu cầu của mail nhóm và bạn cùng nhóm.
    const ownerId = !canViewAsHc(actor) ? ownerIdsOf(actor) : parsed.data.mine ? actor.userId : undefined;

    const result = await service.listRequests({
      status: parsed.data.staleDays ? service.OVERDUE_FILTER : parsed.data.status,
      fiscalYear: parsed.data.fiscalYear,
      search: parsed.data.search,
      place: parsed.data.place,
      khoi: parsed.data.khoi,
      // HC xem hộp "gửi đến" (không lọc "của tôi") ⇒ bỏ nháp của thư ký.
      excludeDrafts: !ownerId,
      limit: parsed.data.limit,
      offset: parsed.data.offset,
      ownerId,
      alsoViewKeys: canViewAsHc(actor) ? null : await recruiterViewKeys(actor),
      // ?company=CTD|UNC — HC xem riêng từng công ty (13/10/2026).
      employeeKeys: await intersectCompany(null, parseCompany(req)),
      // ?followUp=0 ⇒ trả danh sách ngay, "Còn N cấp sau" lấy sau qua /follow-up (06/10/2026).
      withFollowUp: req.query.followUp !== "0",
    });
    res.json({ ...result, meta: { currentFiscalYear: currentFiscalYear() } });
  } catch (err) {
    handleError(err, res, req);
  }
});

/**
 * GET /api/uniform/requests/company-counts — số yêu cầu HC còn phải xử lý (chờ chốt / đang cấp) theo
 * công ty, hiện trên thanh chuyển CTD | UNC để HC đang xem bên này vẫn biết bên kia còn việc.
 * Khai báo TRƯỚC "/:id".
 */
router.get("/company-counts", requireHcView, async (req, res) => {
  try {
    const open = [REQUEST_STATUS.SUBMITTED, REQUEST_STATUS.IN_PROGRESS, REQUEST_STATUS.PARTIALLY_ISSUED];
    const counts: Record<string, number> = {};
    for (const c of COMPANIES) {
      const keys = [...(await companyEmployeeKeys(c))];
      counts[c] = await prisma.uniformRequest.count({
        where: { status: { in: open }, lines: { some: { employeeKey: { in: keys } } } },
      });
    }
    res.json({ data: counts });
  } catch (err) {
    handleError(err, res, req);
  }
});

/**
 * GET /api/uniform/requests/follow-up?ids=a,b,… — nhãn "Còn N cấp sau" cho các yêu cầu đang hiện
 * trên trang (tách khỏi danh sách vì chậm). Cùng quy tắc xem như danh sách: thư ký chỉ yêu cầu
 * của mình. Khai báo TRƯỚC "/:id".
 */
router.get("/follow-up", async (req, res) => {
  try {
    const ids = String(req.query.ids ?? "").split(",").map((x) => x.trim()).filter(Boolean).slice(0, 100);
    if (ids.length === 0) {
      res.json({ data: {} });
      return;
    }
    const actor = req.uniformActor!;
    const ownerId = canViewAsHc(actor) ? undefined : ownerIdsOf(actor);
    const map = await service.followUpsFor(ids, ownerId, ownerId ? await recruiterViewKeys(actor) : null);
    res.json({ data: Object.fromEntries(map) });
  } catch (err) {
    handleError(err, res, req);
  }
});

// GET /api/uniform/requests/:id
/**
 * GET /api/uniform/requests/issue-queue — hàng chờ cấp của HC, gom theo đơn vị ở giao diện.
 * POST /api/uniform/requests/issue-batch — cấp MỘT ĐỢT (một OM, một ngày) cho nhiều yêu cầu.
 * GET  /api/uniform/requests/om-codes — mã OM đã dùng gần đây.
 * Khai báo TRƯỚC "/:id".
 */
router.get("/issue-queue", requireHc, async (req, res) => {
  try {
    const company = parseCompany(req);
    const keys = company ? await companyEmployeeKeys(company) : null;
    const rows = await service.listIssueQueue();
    res.json({ data: keys ? rows.filter((r) => r.lines.some((l) => keys.has(l.employeeKey))) : rows });
  } catch (err) {
    handleError(err, res, req);
  }
});

/**
 * GET /api/uniform/requests/follow-up-pending — tab "Cấp bổ sung" của HC (02/11/2026): yêu cầu HC chốt bớt
 * mà người đó còn được nhận, chưa có yêu cầu cấp nốt. Lọc công ty như hàng chờ cấp. Khai báo TRƯỚC "/:id".
 */
router.get("/follow-up-pending", requireHc, async (req, res) => {
  try {
    const company = parseCompany(req);
    const keys = company ? await companyEmployeeKeys(company) : null;
    const rows = await service.listPendingFollowUps();
    res.json({ data: keys ? rows.filter((r) => r.employees.some((e) => keys.has(e.key))) : rows });
  } catch (err) {
    handleError(err, res, req);
  }
});

// GET /api/uniform/requests/om-codes — mã OM đã dùng, gợi ý cho ô nhập khi cấp.
router.get("/om-codes", requireHc, async (req, res) => {
  try {
    res.json({ data: await service.listRecentOmCodes() });
  } catch (err) {
    handleError(err, res, req);
  }
});

// POST /api/uniform/requests/site-commanders — HC khai / sửa email chỉ huy trưởng
// của một đơn vị (ghi đè người quản lý tự động). email = null ⇒ bỏ khai tay.
router.post("/site-commanders", requireHc, async (req, res) => {
  try {
    const parsed = siteCommanderSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ", 400);
    res.json({ data: await service.setSiteCommander(parsed.data.orgId, parsed.data.email, req.user!.id) });
  } catch (err) {
    handleError(err, res, req);
  }
});

router.post("/issue-batch", requireHc, async (req, res) => {
  try {
    const parsed = issueBatchSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ", 400);
    const result = await service.issueBatch(parsed.data.requestIds, req.user!.id, {
      omCode: parsed.data.omCode,
      deliveryDate: parsed.data.deliveryDate,
    });
    // Mỗi thư ký nhận MỘT mail cho cả phiếu OM (liệt kê mọi nhân viên của họ),
    // CC trưởng phòng HC + chỉ huy trưởng công trường. Lỗi mail không làm hỏng việc cấp.
    let notified = 0;
    try {
      notified = (await notifyBatchIssued(parsed.data.requestIds, result.omCode)).sent;
    } catch (err) {
      logger.error({ err, requestIds: parsed.data.requestIds }, "[Uniform] gửi mail cấp theo đợt thất bại");
    }
    res.json({ data: result, notified });
  } catch (err) {
    handleError(err, res, req);
  }
});

/**
 * GET /api/uniform/requests/me — vai trò của người đang xem, để giao diện hiện
 * đúng việc của họ (vd panel "cần cấp tiếp" chỉ cho THƯ KÝ — HC không tạo yêu
 * cầu cấp tiếp, HC nhận yêu cầu). Khai báo TRƯỚC "/:id", không thì "me" bị hiểu là id.
 */
router.get("/me", (req, res) => {
  const actor = req.uniformActor!;
  res.json({
    data: {
      roles: actor.uniformRoles,
      isHc: isUniformHc(actor),
      // Trưởng phòng HC (27/10/2026): thấy trang của HC nhưng chỉ xem — giao diện ẩn mọi nút thao tác.
      isHcHead: !isUniformHc(actor) && canViewAsHc(actor),
      // Thư ký "thật": có vai trò SECRETARY hoặc Tuyển dụng. isUniformSecretary() coi HC cũng là thư ký
      // (để HC tạo được yêu cầu) — ở đây cần phân biệt nên không dùng hàm đó.
      isSecretary: isRequesterRole(actor),
      // Tuyển dụng (12/10/2026): chỉ tạo đợt thử việc cho người mới khối văn phòng.
      isRecruiter: isRecruiterOnly(actor),
      // Báo cáo: HC + Quản lý (xem và xuất). Kho: chỉ HC.
      canViewReports: canViewUniformReports(actor),
      canManageRoles: canManageUniformRoles(actor),
      // Nhân viên công trường: chỉ soạn nháp giùm thư ký của dự án mình (07/10/2026).
      isSiteHelper: isSiteHelper(actor),
      siteProject: actor.siteHelper?.project ?? null,
      // Mail nhóm (30/10/2026): yêu cầu của các id này coi như của mình — giao diện mở nút xác nhận nhận hàng.
      peerUserIds: actor.peerUserIds ?? [],
    },
  });
});

/**
 * GET /api/uniform/requests/secretaries?keys=PA:a,PA:b — thư ký đang phụ trách TẤT CẢ các nhân viên
 * này, để người tạo giùm chọn (07/10/2026). Người hỏi phải được thấy các nhân viên đó.
 */
router.get("/secretaries", requireRequestCreator, async (req, res) => {
  try {
    const keys = String(req.query.keys ?? "").split(",").map((k) => k.trim()).filter(Boolean).slice(0, 500);
    if (keys.length === 0) {
      res.json({ data: [] });
      return;
    }
    const actor = req.uniformActor!;
    if (!isUniformHc(actor) && (await employeesOutOfScope(actor, keys)).length) {
      throw new AppError("Có nhân viên nằm ngoài phạm vi của bạn", 403);
    }
    res.json({ data: await service.secretariesCovering(keys) });
  } catch (err) {
    handleError(err, res, req);
  }
});

/**
 * Đổi size (chốt 30/09/2026) — khai báo TRƯỚC "/:id".
 * GET  /api/uniform/requests/exchanges                 — HC: đổi size đang chờ
 * POST /api/uniform/requests/exchanges/:exId/resolve   — HC: đã nhận lại áo cũ + gửi size mới / không đổi được
 */
router.get("/exchanges", requireHc, async (req, res) => {
  try {
    const company = parseCompany(req);
    const keys = company ? await companyEmployeeKeys(company) : null;
    const rows = await service.listPendingExchanges();
    res.json({ data: keys ? rows.filter((r) => keys.has(r.employeeKey)) : rows });
  } catch (err) {
    handleError(err, res, req);
  }
});

router.post("/exchanges/:exId/resolve", requireHc, async (req, res) => {
  try {
    const parsed = resolveExchangeSchema.safeParse(req.body ?? {});
    if (!parsed.success) throw new AppError(parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ", 400);
    const result = await service.resolveExchange(req.params.exId, req.user!.id, parsed.data);
    const notification = await safeNotify(
      () => notifySizeExchangeResolved(result.requestId, req.params.exId),
      result.requestId,
      "exchange-resolve",
    );
    res.json({ data: result, notification });
  } catch (err) {
    handleError(err, res, req);
  }
});

/**
 * Trả kho / chuyển người khác (HC 02/11/2026) — khai báo TRƯỚC "/:id".
 * GET  /api/uniform/requests/handbacks                 — HC: đang chờ xử lý
 * POST /api/uniform/requests/handbacks/:hbId/resolve   — HC: đã nhận lại / duyệt chuyển, hoặc từ chối
 */
router.get("/handbacks", requireHc, async (req, res) => {
  try {
    const company = parseCompany(req);
    const keys = company ? await companyEmployeeKeys(company) : null;
    const rows = await handback.listPendingHandbacks();
    res.json({ data: keys ? rows.filter((r) => keys.has(r.employeeKey)) : rows });
  } catch (err) {
    handleError(err, res, req);
  }
});

/** Lập phiếu Nhận lại; lỗi thì chỉ ghi log — kho đã cộng đúng, chỉ thiếu phiếu (03/11/2026). */
async function attachReturnDocumentSafe(ids: string[], actorId: string) {
  try {
    return await handback.attachReturnDocument(ids, actorId);
  } catch (err) {
    console.error("[uniform] lập phiếu Nhận lại cho trả kho lỗi:", err);
    return null;
  }
}

// GET /api/uniform/requests/handbacks/held — đồ thư ký đang giữ của người nghỉ, chưa có người nhận (18/11/2026).
// P.HC xem hết; thư ký xem yêu cầu của mình.
router.get("/handbacks/held", async (req, res) => {
  try {
    const actor = req.uniformActor!;
    const company = parseCompany(req);
    const keys = company ? await companyEmployeeKeys(company) : null;
    let rows = await handback.listHeldItems();
    if (!canViewAsHc(actor)) rows = rows.filter((r) => canConfirmReceipt(actor, r.request));
    if (keys) rows = rows.filter((r) => keys.has(r.employeeKey));
    res.json({ data: rows.map(({ request: _r, ...rest }) => rest) });
  } catch (err) {
    handleError(err, res, req);
  }
});

router.post("/handbacks/:hbId/resolve", requireHc, async (req, res) => {
  try {
    const parsed = resolveHandbackSchema.safeParse(req.body ?? {});
    if (!parsed.success) throw new AppError(parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ", 400);
    const result = await handback.resolveHandback(req.params.hbId, req.user!.id, parsed.data);
    const document = await attachReturnDocumentSafe([req.params.hbId], req.user!.id);
    const notification = await safeNotify(() => notifyHandbackResolved([req.params.hbId]), result.requestId, "handback-resolve");
    res.json({ data: { ...result, document }, notification });
  } catch (err) {
    handleError(err, res, req);
  }
});

// POST /api/uniform/requests/handbacks/resolve — HC xử lý CẢ BỘ một lần thư ký gửi; một mail báo thư ký.
router.post("/handbacks/resolve", requireHc, async (req, res) => {
  try {
    const parsed = resolveHandbackBatchSchema.safeParse(req.body ?? {});
    if (!parsed.success) throw new AppError(parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ", 400);
    const { ids, ...input } = parsed.data;
    const done: string[] = [];
    let requestId: string | null = null;
    let failure: unknown = null;
    for (const id of ids) {
      try {
        requestId = (await handback.resolveHandback(id, req.user!.id, input)).requestId;
        done.push(id);
      } catch (err) {
        failure = err;
        break;
      }
    }
    // Món đã nhập kho (kể cả khi dừng giữa chừng) ⇒ một phiếu Nhận lại cho cả bộ.
    const document = input.action === "DONE" ? await attachReturnDocumentSafe(done, req.user!.id) : null;
    // Món đã xử lý trước khi lỗi vẫn báo thư ký — số liệu đã đổi thật.
    const notification = done.length && requestId
      ? await safeNotify(() => notifyHandbackResolved(done), requestId, "handback-resolve")
      : null;
    if (failure) {
      const msg = failure instanceof Error ? failure.message : String(failure);
      throw new AppError(done.length ? `Đã xử lý ${done.length}/${ids.length} món, dừng ở món tiếp theo: ${msg}` : msg, failure instanceof AppError ? failure.status : 500);
    }
    res.json({ data: { done, document, notification } });
  } catch (err) {
    handleError(err, res, req);
  }
});

/**
 * Đề nghị huỷ (17/11/2026) — khai báo TRƯỚC "/:id".
 * GET  /api/uniform/requests/cancel-requests                 — P.HC: đang chờ duyệt
 * POST /api/uniform/requests/cancel-requests/:cid/resolve    — P.HC: duyệt (nhập lại kho) / từ chối
 * POST /api/uniform/requests/cancel-requests/:cid/withdraw   — thư ký rút đề nghị
 */
router.get("/cancel-requests", requireHcView, async (req, res) => {
  try {
    const company = parseCompany(req);
    const keys = company ? await companyEmployeeKeys(company) : null;
    const rows = await cancelSvc.listPendingCancels();
    res.json({ data: keys ? rows.filter((r) => r.employeeKeys.some((k) => keys.has(k))) : rows });
  } catch (err) {
    handleError(err, res, req);
  }
});

router.post("/cancel-requests/:cid/resolve", requireHc, async (req, res) => {
  try {
    const parsed = resolveCancelSchema.safeParse(req.body ?? {});
    if (!parsed.success) throw new AppError(parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ", 400);
    const result = await cancelSvc.resolveCancel(req.params.cid, req.user!.id, parsed.data);
    const notification = await safeNotify(() => notifyCancelResolved(req.params.cid), result.requestId, "cancel-resolve");
    res.json({ data: result, notification });
  } catch (err) {
    handleError(err, res, req);
  }
});

router.post("/cancel-requests/:cid/withdraw", async (req, res) => {
  try {
    const row = await prisma.uniformCancelRequest.findUnique({
      where: { id: req.params.cid },
      select: { requestedById: true, uniformRequest: { select: { createdById: true, secretaryUserId: true } } },
    });
    if (!row) throw new AppError("Không tìm thấy đề nghị huỷ", 404);
    const me = req.uniformActor!.userId;
    if (![row.requestedById, row.uniformRequest.createdById, row.uniformRequest.secretaryUserId].includes(me)) {
      throw new AppError("Chỉ thư ký phụ trách / người đề nghị rút được", 403);
    }
    res.json({ data: await cancelSvc.withdrawCancel(req.params.cid, req.user!.id) });
  } catch (err) {
    handleError(err, res, req);
  }
});

router.get("/:id", async (req, res) => {
  try {
    const request = await service.getRequest(req.params.id);
    if (!request) throw new AppError("Không tìm thấy yêu cầu", 404);
    const actor = req.uniformActor!;
    const viewable = canViewUniformRequest(actor, request)
      // Tuyển dụng: chỉ xem yêu cầu đã gửi có người mới trong khối VP (30/10/2026).
      || (actor.uniformRoles.includes("RECRUITER") && request.status !== REQUEST_STATUS.DRAFT
        && (await employeesOutOfScope(actor, request.lines.map((l) => l.employeeKey))).length < new Set(request.lines.map((l) => l.employeeKey)).size);
    if (!viewable) {
      throw new AppError("Bạn không có quyền xem yêu cầu này", 403);
    }
    res.json({ data: request });
  } catch (err) {
    handleError(err, res, req);
  }
});

// POST /api/uniform/requests — thư ký tạo yêu cầu (BR-30, BR-31)
router.post("/", requireRequestCreator, async (req, res) => {
  try {
    const parsed = createRequestSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ", 400);
    const actor = req.uniformActor!;
    // Phạm vi + thư ký phụ trách (07/10/2026): server tự kiểm, không tin ô tìm kiếm ở giao diện.
    const owner = await service.resolveOnBehalf(actor, parsed.data.lines.map((l) => l.employeeKey), parsed.data);
    const created = await service.createRequest({
      createdById: req.user!.id,
      createdByName: req.user!.name,
      secretaryUserId: owner.secretaryUserId,
      secretaryName: owner.secretaryName,
      secretaryEmail: owner.secretaryEmail,
      departmentId: parsed.data.departmentId ?? req.user!.departmentId ?? null,
      fiscalYear: parsed.data.fiscalYear,
      note: parsed.data.note,
      lines: parsed.data.lines.map((l) => ({
        employeeKey: l.employeeKey,
        itemId: l.itemId,
        sizeId: l.sizeId ?? null,
        qtyRequested: l.qtyRequested,
      })),
      attachments: parsed.data.attachments,
      uploadToken: parsed.data.uploadToken,
    });
    // Nhân viên công trường soạn nháp ⇒ báo thư ký phụ trách vào kiểm tra và gửi HC. (HC / thư ký tạo
    // giùm thường gửi ngay — mail "Yêu cầu mới" đã CC thư ký phụ trách.)
    const notification = isSiteHelper(actor) && owner.secretaryUserId
      ? await safeNotify(() => notifyDraftPrepared(created.id), created.id, "draft-prepared")
      : null;
    res.status(201).json({ data: created, notification });
  } catch (err) {
    handleError(err, res, req);
  }
});

// POST /api/uniform/requests/:id/submit — gửi cho HC
router.post("/:id/submit", requireSecretary, async (req, res) => {
  try {
    const request = await service.getRequest(req.params.id);
    if (!request) throw new AppError("Không tìm thấy yêu cầu", 404);
    // Người tạo, hoặc THƯ KÝ PHỤ TRÁCH khi người khác soạn giùm (07/10/2026). Nhân viên công trường
    // không qua được requireSecretary ⇒ không tự gửi.
    if (request.createdById !== req.user!.id && request.secretaryUserId !== req.user!.id) {
      throw new AppError("Chỉ người tạo hoặc thư ký phụ trách mới gửi được yêu cầu này", 403);
    }
    const updated = await service.submitRequest(req.params.id, req.user!.id);

    // Email báo Hành chính. KHÔNG để lỗi gửi mail làm hỏng việc gửi yêu cầu —
    // yêu cầu đã lưu, HC vẫn thấy trên hệ thống. Nhưng cũng KHÔNG báo thành công
    // giả: kết quả gửi trả về cho màn hình hiện đúng như thật.
    const notified = await safeNotify(() => notifyRequestSubmitted(req.params.id), req.params.id, "submit");
    res.json({ data: updated, notification: notified });
  } catch (err) {
    handleError(err, res, req);
  }
});

/**
 * POST /api/uniform/requests/:id/approve
 * BR-32: chỉ HC chốt số lượng. Thư ký chỉ đề xuất.
 * ❌ Không trừ kho ở bước này (BR-33) — kho chỉ bị trừ khi tạo Issue.
 */
router.post("/:id/approve", requireHc, async (req, res) => {
  try {
    const parsed = approveLinesSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ", 400);
    const updated = await service.approveLines(
      req.params.id,
      parsed.data.decisions.map((d) => ({
        lineId: d.lineId,
        qtyApproved: d.qtyApproved,
        rejectReason: d.rejectReason ?? null,
        actualSizeId: d.actualSizeId ?? null,
        actualNote: d.actualNote ?? null,
      })),
      req.user!.id,
    );
    res.json({ data: updated });
  } catch (err) {
    handleError(err, res, req);
  }
});

/**
 * POST /api/uniform/requests/:id/issue
 * Một đợt cấp. Đợt bổ sung dùng đúng endpoint này — tạo Issue MỚI gắn vào
 * RequestLine CŨ, không tạo Request mới (BR-34).
 */
router.post("/:id/issue", requireHc, async (req, res) => {
  try {
    const parsed = issueLinesSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ", 400);
    const updated = await service.issueLines(
      req.params.id,
      parsed.data.issues.map((i) => ({ lineId: i.lineId, quantity: i.quantity, note: i.note ?? null })),
      req.user!.id,
      {
        ...(parsed.data.deliveryDate !== undefined ? { deliveryDate: parsed.data.deliveryDate ?? null } : {}),
        ...(parsed.data.omCode !== undefined ? { omCode: parsed.data.omCode ?? null } : {}),
      },
    );

    // Email báo thư ký kèm ngày gửi hàng + mã OM, CC trưởng phòng HC.
    const notified = await safeNotify(() => notifyRequestIssued(req.params.id), req.params.id, "issue");
    res.json({ data: updated, notification: notified });
  } catch (err) {
    handleError(err, res, req);
  }
});

// POST /api/uniform/requests/:id/receive — thư ký bấm "Đã nhận" (BR-35)
router.post("/:id/receive", async (req, res) => {
  try {
    const parsed = confirmReceiptSchema.safeParse(req.body ?? {});
    if (!parsed.success) throw new AppError(parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ", 400);
    const request = await service.getRequest(req.params.id);
    if (!request) throw new AppError("Không tìm thấy yêu cầu", 404);
    if (!canConfirmReceipt(req.uniformActor!, request)) {
      throw new AppError("Bạn không có quyền xác nhận yêu cầu này", 403);
    }
    const { request: updated, exchangeCount, receiptId } = await service.confirmReceipt(req.params.id, req.user!.id, parsed.data.note, {
      tried: parsed.data.tried,
      exchanges: parsed.data.exchanges,
    });
    // Có dòng đổi size ⇒ báo HC. Đã nhận ⇒ báo HC + trưởng phòng HC (HC 12/10/2026).
    // Lỗi mail không làm hỏng việc xác nhận.
    const notification = exchangeCount > 0
      ? await safeNotify(() => notifySizeExchangeRequested(req.params.id), req.params.id, "exchange-request")
      : receiptId
        ? await safeNotify(() => notifyReceiptConfirmed(req.params.id, { receiptId }), req.params.id, "receipt-confirmed")
        : undefined;
    res.json({ data: updated, notification });
  } catch (err) {
    handleError(err, res, req);
  }
});

// POST /api/uniform/requests/:id/exchange — thư ký yêu cầu đổi size món ĐÃ NHẬN (HC 03/10/2026)
router.post("/:id/exchange", async (req, res) => {
  try {
    const parsed = sizeExchangeRequestSchema.safeParse(req.body ?? {});
    if (!parsed.success) throw new AppError(parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ", 400);
    const request = await service.getRequest(req.params.id);
    if (!request) throw new AppError("Không tìm thấy yêu cầu", 404);
    const overrideReason = parsed.data.overrideReason;
    if (overrideReason) {
      // Đổi NGOÀI HẠN — chỉ HC (07/10/2026).
      if (!isUniformHc(req.uniformActor!)) throw new AppError("Chỉ Hành chính được đổi size ngoài hạn", 403);
    } else if (!canConfirmReceipt(req.uniformActor!, request)) {
      // Cùng quyền với xác nhận nhận hàng: thư ký phụ trách / người trong phạm vi.
      throw new AppError("Bạn không có quyền đổi size trên yêu cầu này", 403);
    }
    const { request: updated } = await service.requestSizeExchange(req.params.id, req.user!.id, parsed.data.exchanges, {
      overrideReason,
      returnOmCode: parsed.data.returnOmCode,
      returnShipDate: parsed.data.returnShipDate,
    });
    // HC tự đổi ngoài hạn ⇒ không cần mail "yêu cầu đổi size" gửi chính HC.
    const notification = overrideReason
      ? null
      : await safeNotify(() => notifySizeExchangeRequested(req.params.id), req.params.id, "exchange-request");
    res.json({ data: updated, notification });
  } catch (err) {
    handleError(err, res, req);
  }
});

// POST /api/uniform/requests/:id/handback — chuyển giao / trả kho / giữ lại đồ của người nghỉ việc (18/11/2026).
// Chuyển giao xong ngay (không chờ P.HC); trả kho chờ P.HC nhận hàng. Cùng quyền với xác nhận nhận hàng; P.HC làm thay được.
router.post("/:id/handback", async (req, res) => {
  try {
    const parsed = handbackRequestSchema.safeParse(req.body ?? {});
    if (!parsed.success) throw new AppError(parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ", 400);
    const request = await service.getRequest(req.params.id);
    if (!request) throw new AppError("Không tìm thấy yêu cầu", 404);
    if (!isUniformHc(req.uniformActor!) && !canConfirmReceipt(req.uniformActor!, request)) {
      throw new AppError("Bạn không có quyền chuyển giao / trả đồ trên yêu cầu này", 403);
    }
    const result = await handback.submitHandover(req.params.id, req.uniformActor!, parsed.data);
    // Trả kho: một mail cho P.HC theo từng người trả (mẫu mail ghi tên một người).
    let notification: NotifyOutcome | null = null;
    if (result.returnRows.length) {
      const rows = await prisma.uniformHandback.findMany({ where: { id: { in: result.returnRows } }, select: { id: true, requestLine: { select: { employeeKey: true } } } });
      const groups = new Map<string, string[]>();
      for (const r of rows) groups.set(r.requestLine.employeeKey, [...(groups.get(r.requestLine.employeeKey) ?? []), r.id]);
      for (const ids of groups.values()) {
        notification = await safeNotify(() => notifyHandbackRequested(ids), req.params.id, "handback-request");
      }
    }
    res.json({ data: result, notification });
  } catch (err) {
    handleError(err, res, req);
  }
});

// POST /api/uniform/requests/:id/close — HC đóng yêu cầu (23/10/2026): phần đã cấp coi như đã nhận,
// phần chưa cấp dừng lại. Bắt buộc lý do.
router.post("/:id/close", requireHc, async (req, res) => {
  try {
    const parsed = cancelRequestSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError("Đóng yêu cầu bắt buộc ghi lý do", 400);
    res.json({ data: await service.closeRequestByHc(req.params.id, req.user!.id, parsed.data.reason) });
  } catch (err) {
    handleError(err, res, req);
  }
});

// POST /api/uniform/requests/:id/remove-employee — HC xoá người có hồ sơ tuyển bị huỷ trên Workday (16/11/2026)
router.post("/:id/remove-employee", requireHc, async (req, res) => {
  try {
    const employeeKey = typeof req.body?.employeeKey === "string" ? req.body.employeeKey.trim() : "";
    if (!employeeKey) throw new AppError("Thiếu nhân viên cần xoá", 400);
    res.json({ data: await service.removeRescindedEmployee(req.params.id, employeeKey, req.user!.id) });
  } catch (err) {
    handleError(err, res, req);
  }
});

// POST /api/uniform/requests/:id/cancel — huỷ cả yêu cầu hoặc một nhân viên (employeeKey).
// Thư ký: P.HC chưa cấp (chưa có mã OM + ngày gửi) ⇒ huỷ ngay; đã cấp ⇒ không huỷ được (HC 19/11/2026, bỏ
// Đề nghị huỷ). P.HC huỷ thẳng — món đã cấp chưa nhận thì nhập lại kho.
router.post("/:id/cancel", async (req, res) => {
  try {
    const parsed = cancelRequestSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ", 400);
    const request = await service.getRequest(req.params.id);
    if (!request) throw new AppError("Không tìm thấy yêu cầu", 404);
    const actor = req.uniformActor!;
    const asHc = isUniformHc(actor);
    const mine = request.createdById === actor.userId || request.secretaryUserId === actor.userId;
    // Nhân viên công trường chỉ huỷ NHÁP của mình (07/10/2026).
    const secretaryMay = mine && (!isSiteHelper(actor) || request.status === "DRAFT");
    if (!asHc && !secretaryMay) {
      throw new AppError(
        mine ? "Thư ký đã gửi yêu cầu này cho Hành chính — liên hệ thư ký để huỷ" : "Bạn không có quyền huỷ yêu cầu này",
        403,
      );
    }
    const wasStatus = request.status;
    // Chụp các món sắp huỷ cho mail báo P.HC — huỷ riêng một người chưa cấp gì thì dòng bị xoá (18/11/2026).
    const employeeKey = parsed.data.employeeKey ?? null;
    const snapshot = request.lines
      .filter((l) => (!employeeKey || l.employeeKey === employeeKey) && !["RECEIVED", "CANCELLED", "REJECTED"].includes(l.status))
      .map((l) => ({ employeeName: l.employeeName, item: l.item.name, size: l.actualSize?.code ?? l.size?.code ?? "—", qty: l.qtyApproved || l.qtyRequested }));
    const result = await cancelSvc.cancelOrRequest(req.params.id, parsed.data.employeeKey ?? null, req.user!.id, parsed.data.reason, asHc);
    let notification: NotifyOutcome | null = null;
    if (!asHc && wasStatus !== "DRAFT") {
      // P.HC đã thấy yêu cầu (có thể đã chốt, đang soạn hàng) ⇒ báo để khỏi chuẩn bị.
      notification = await safeNotify(
        () => notifyCancelledBySecretary(req.params.id, employeeKey, parsed.data.reason, snapshot),
        req.params.id, "cancel-direct",
      );
    }
    res.json({ data: result, notification });
  } catch (err) {
    handleError(err, res, req);
  }
});

export { router as uniformRequestsRouter };
