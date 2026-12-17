/**
 * HUỶ YÊU CẦU / HUỶ MỘT NHÂN VIÊN trong yêu cầu (Thy 17/11/2026).
 *
 *   - P.HC CHƯA cấp (chưa nhập mã OM + ngày gửi) ⇒ thư ký tự huỷ ngay.
 *   - P.HC ĐÃ cấp (nhập ngày giao + mã OM) ⇒ thư ký KHÔNG huỷ được nữa (HC 19/11/2026, bỏ Đề nghị huỷ);
 *     chỉ P.HC tự huỷ. Đề nghị huỷ cũ còn chờ thì P.HC vẫn duyệt: Duyệt = hàng chưa đi / đã thu về ⇒ món đã cấp NHẬP LẠI KHO (đợt cấp số âm +
 *     phiếu nhận lại, như Trả kho). Từ chối = hàng đã đi ⇒ thư ký nhận hàng rồi dùng Trả kho.
 *   - Món đã bấm Đã nhận không huỷ được — dùng Trả kho.
 *
 * Phạm vi: cả yêu cầu (employeeKey null) hoặc phần của một nhân viên.
 */
import { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { AppError } from "../lib/app-error";
import { logAudit } from "../lib/audit";
import { LINE_STATUS, REQUEST_STATUS, STOCK_DOC_TYPE, STOCK_TRX_TYPE } from "../lib/uniform-constants";
import { recordStatusChange, refreshRequestStatus } from "./uniform-request.service";
import { recordTransaction } from "./uniform-stock.service";
import { createLinkedDocument, STOCK_DOC_REF } from "./uniform-stock-document.service";

export const CANCEL_STATUS = { REQUESTED: "REQUESTED", APPROVED: "APPROVED", REJECTED: "REJECTED", WITHDRAWN: "WITHDRAWN" } as const;

/** Dòng đã xong, không còn gì để huỷ. */
const DONE_LINE: readonly string[] = [LINE_STATUS.RECEIVED, LINE_STATUS.CANCELLED, LINE_STATUS.REJECTED];

type LoadedRequest = Prisma.UniformRequestGetPayload<{ include: { lines: { include: { actualSize: { select: { id: true; itemId: true } }; issues: { select: { batchNo: true; quantity: true; deliveryDate: true; issuedAt: true } } } } } }>;

async function loadRequest(requestId: string): Promise<LoadedRequest> {
  const request = await prisma.uniformRequest.findUnique({
    where: { id: requestId },
    include: { lines: { include: { actualSize: { select: { id: true, itemId: true } }, issues: { select: { batchNo: true, quantity: true, deliveryDate: true, issuedAt: true } } } } },
  });
  if (!request) throw new AppError("Không tìm thấy yêu cầu", 404);
  return request;
}

export interface CancelPlan {
  /** DIRECT = huỷ ngay; APPROVAL = đã cấp hàng ⇒ phải chờ P.HC duyệt. */
  mode: "DIRECT" | "APPROVAL";
  lines: LoadedRequest["lines"];
  issuedQty: number;
  employeeName: string | null;
}

/** Phần sẽ bị huỷ + có cần P.HC duyệt không. Ném lỗi khi không huỷ được. */
export function planCancel(request: LoadedRequest, employeeKey: string | null): CancelPlan {
  if (request.status === REQUEST_STATUS.CLOSED) throw new AppError("Yêu cầu đã đóng — không huỷ được", 409);
  if (request.status === REQUEST_STATUS.CANCELLED) throw new AppError("Yêu cầu đã huỷ", 409);
  const scope = employeeKey ? request.lines.filter((l) => l.employeeKey === employeeKey) : request.lines;
  if (employeeKey && scope.length === 0) throw new AppError("Nhân viên này không có trong yêu cầu", 404);
  const lines = scope.filter((l) => !DONE_LINE.includes(l.status));
  if (lines.length === 0) {
    throw new AppError(
      scope.some((l) => l.status === LINE_STATUS.RECEIVED)
        ? "Đã xác nhận nhận hàng — không huỷ được nữa, dùng Chuyển giao / trả kho"
        : "Không còn món nào để huỷ",
      409,
    );
  }
  if (lines.some((l) => l.status === LINE_STATUS.EXCHANGE_PENDING)) {
    throw new AppError("Còn món đang chờ đổi size — xử lý đổi size trước rồi mới huỷ", 409);
  }
  const issuedQty = lines.reduce((s, l) => s + Math.max(l.qtyIssued, 0), 0);
  return {
    mode: issuedQty > 0 ? "APPROVAL" : "DIRECT",
    lines,
    issuedQty,
    employeeName: employeeKey ? scope[0].employeeName : null,
  };
}

/** Ngày theo giờ VN (YYYY-MM-DD). Ngày giao hàng lưu là 00:00 UTC của ngày P.HC chọn. */
const vnDay = (d: Date) => d.toLocaleDateString("sv-SE", { timeZone: "Asia/Ho_Chi_Minh" });
const viDate = (day: string) => day.split("-").reverse().join("/");

/**
 * Ngày giao sớm nhất của các món đã cấp trong phần sẽ huỷ (Thy 18/11/2026): thư ký chỉ được đề nghị huỷ TRƯỚC ngày
 * này. Từ ngày giao trở đi hàng coi như đã tới — nhận hàng rồi đổi size / chuyển giao / trả kho.
 */
export function earliestDeliveryDay(lines: LoadedRequest["lines"]): string | null {
  const days = lines
    .flatMap((l) => l.issues.filter((i) => i.quantity > 0))
    .map((i) => (i.deliveryDate ? i.deliveryDate.toISOString().slice(0, 10) : vnDay(i.issuedAt)));
  return days.length ? days.sort()[0] : null;
}

/** Đề nghị huỷ đang chờ P.HC chặn phần này? (cả yêu cầu chặn mọi người; một người chỉ chặn người đó) */
export async function pendingCancelFor(requestId: string) {
  return prisma.uniformCancelRequest.findMany({ where: { uniformRequestId: requestId, status: CANCEL_STATUS.REQUESTED } });
}

/** Cấp phát bị chặn khi phần đó đang chờ P.HC duyệt huỷ (tránh xuất kho thêm trong lúc xin huỷ). */
export async function assertNoPendingCancel(requestId: string, employeeKeys: string[]) {
  const pending = await pendingCancelFor(requestId);
  const hit = pending.find((p) => p.employeeKey === null || employeeKeys.includes(p.employeeKey));
  if (hit) {
    throw new AppError(
      hit.employeeKey
        ? `${hit.employeeName ?? "Nhân viên"} đang chờ P.HC duyệt huỷ — duyệt / từ chối đề nghị huỷ trước khi cấp`
        : "Yêu cầu đang chờ P.HC duyệt huỷ — duyệt / từ chối đề nghị huỷ trước khi cấp",
      409,
    );
  }
}

/**
 * Thực hiện huỷ trong transaction: dòng chưa xong ⇒ CANCELLED; món đã cấp (chưa nhận) ⇒ nhập lại kho
 * bằng đợt cấp số âm, gom một phiếu nhận lại. Trả về phiếu (nếu có hàng nhập lại).
 */
async function applyCancel(
  tx: Prisma.TransactionClient,
  request: LoadedRequest,
  plan: CancelPlan,
  employeeKey: string | null,
  actorId: string,
  note: string,
  refId: string,
) {
  const now = new Date();
  const trxIds: string[] = [];
  const docLines = new Map<string, { itemId: string; sizeId: string | null; quantity: number }>();
  for (const line of plan.lines) {
    // Huỷ riêng một người, dòng chưa từng cấp gì ⇒ XOÁ khỏi yêu cầu (Thy 18/11/2026: để lại dòng "Đã huỷ" làm rối
    // danh sách). Nhật ký yêu cầu vẫn ghi. Dòng đã có đợt cấp (vd cấp rồi nhập lại kho) thì giữ để còn dấu vết kho.
    if (employeeKey && line.issues.length === 0) {
      await tx.uniformRequestLine.delete({ where: { id: line.id } });
      if (line.adjustmentId) await tx.uniformEntitlementAdjustment.delete({ where: { id: line.adjustmentId } });
      continue;
    }
    if (line.qtyIssued > 0) {
      const itemId = line.actualSize?.itemId ?? line.itemId;
      const sizeId = line.actualSize?.id ?? line.sizeId;
      const trx = await recordTransaction(tx, {
        itemId,
        sizeId,
        trxType: STOCK_TRX_TYPE.RETURN,
        quantity: line.qtyIssued,
        refType: "UNIFORM_CANCEL",
        refId,
        createdById: actorId,
        note: `Huỷ — nhập lại ${line.qtyIssued} món của ${line.employeeName} (${request.code})`,
      });
      trxIds.push(trx.id);
      const k = `${itemId}::${sizeId ?? "_"}`;
      const cur = docLines.get(k) ?? { itemId, sizeId, quantity: 0 };
      cur.quantity += line.qtyIssued;
      docLines.set(k, cur);
      await tx.uniformIssue.create({
        data: {
          requestLineId: line.id,
          batchNo: Math.max(0, ...line.issues.map((i) => i.batchNo)) + 1,
          quantity: -line.qtyIssued,
          issuedById: actorId,
          issuedAt: now,
          stockTransactionId: trx.id,
          note: `Huỷ, nhập lại kho: ${note}`,
        },
      });
    }
    await tx.uniformRequestLine.update({
      where: { id: line.id },
      data: { status: LINE_STATUS.CANCELLED, qtyIssued: 0, adjustmentId: null },
    });
    // Cấp phát sinh đã chốt kèm điều chỉnh định mức — huỷ thì bỏ, kẻo người này được cộng định mức oan.
    if (line.adjustmentId) await tx.uniformEntitlementAdjustment.delete({ where: { id: line.adjustmentId } });
    await recordStatusChange(tx, request.id, line.id, line.status, LINE_STATUS.CANCELLED, actorId, note);
  }

  let doc: { id: string; code: string } | null = null;
  if (trxIds.length > 0) {
    const people = [...new Set(plan.lines.filter((l) => l.qtyIssued > 0).map((l) => `${l.employeeName}${l.employeeCode ? ` (${l.employeeCode})` : ""}`))];
    const created = await createLinkedDocument(tx, {
      docType: STOCK_DOC_TYPE.SITE_RETURN,
      docDate: now,
      returnFrom: `${people.join(", ")} — yêu cầu ${request.code}`,
      note: `Huỷ ${employeeKey ? "phần của nhân viên" : "yêu cầu"} — hàng chưa giao, nhập lại kho. ${note}. Phiếu tự tạo khi P.HC duyệt huỷ.`,
      lines: [...docLines.values()],
      createdById: actorId,
    });
    await tx.uniformStockTransaction.updateMany({ where: { id: { in: trxIds } }, data: { refType: STOCK_DOC_REF, refId: created.id } });
    doc = { id: created.id, code: created.code };
  }

  // Trạng thái yêu cầu: cả yêu cầu ⇒ Đã huỷ. Một người ⇒ tính lại; mọi dòng đều huỷ / từ chối ⇒ Đã huỷ.
  const after = await tx.uniformRequestLine.findMany({ where: { uniformRequestId: request.id }, select: { status: true } });
  const allCancelled = after.every((l) => l.status === LINE_STATUS.CANCELLED || l.status === LINE_STATUS.REJECTED);
  if (!employeeKey || allCancelled) {
    await tx.uniformRequest.update({ where: { id: request.id }, data: { status: REQUEST_STATUS.CANCELLED, closedAt: now } });
    await recordStatusChange(tx, request.id, null, request.status, REQUEST_STATUS.CANCELLED, actorId, note);
    if (request.requestId) await tx.request.update({ where: { id: request.requestId }, data: { status: "CANCELLED" } });
  } else {
    const removed = plan.lines.filter((l) => l.issues.length === 0);
    const what = removed.length ? ` — xoá ${removed.length} dòng của ${removed[0].employeeName} khỏi yêu cầu` : "";
    await recordStatusChange(tx, request.id, null, request.status, request.status, actorId, `${note}${what}`);
    await refreshRequestStatus(tx, request.id, actorId);
  }
  if (request.requestId) {
    await logAudit(tx, {
      requestId: request.requestId,
      actorId,
      action: employeeKey ? "UNIFORM_REQUEST_EMPLOYEE_CANCELLED" : "UNIFORM_REQUEST_CANCELLED",
      toValue: REQUEST_STATUS.CANCELLED,
      meta: { reason: note, employeeKey, returnedDocument: doc?.code ?? null },
    });
  }
  return doc;
}

/** Nháp: xoá hẳn dòng của một người (chưa có gì xảy ra); hết người ⇒ huỷ nháp. */
async function removeFromDraft(request: LoadedRequest, employeeKey: string, actorId: string, reason: string) {
  const lines = request.lines.filter((l) => l.employeeKey === employeeKey);
  const who = `${lines[0].employeeName}${lines[0].employeeCode ? ` (${lines[0].employeeCode})` : ""}`;
  const note = `Bỏ ${who} khỏi nháp: ${reason}`;
  return prisma.$transaction(async (tx) => {
    await tx.uniformRequestLine.deleteMany({ where: { id: { in: lines.map((l) => l.id) } } });
    const adj = lines.map((l) => l.adjustmentId).filter((x): x is string => !!x);
    if (adj.length) await tx.uniformEntitlementAdjustment.deleteMany({ where: { id: { in: adj } } });
    const left = request.lines.length - lines.length;
    if (left === 0) {
      await tx.uniformRequest.update({ where: { id: request.id }, data: { status: REQUEST_STATUS.CANCELLED, closedAt: new Date() } });
      await recordStatusChange(tx, request.id, null, request.status, REQUEST_STATUS.CANCELLED, actorId, note);
      if (request.requestId) await tx.request.update({ where: { id: request.requestId }, data: { status: "CANCELLED" } });
    } else {
      await recordStatusChange(tx, request.id, null, request.status, request.status, actorId, note);
    }
  });
}

// Đề nghị huỷ (REQUESTED) không còn tạo mới từ 19/11/2026 — đề nghị cũ còn chờ vẫn duyệt / từ chối / rút được.
export type CancelOutcome = { result: "CANCELLED"; returnedDocument: { id: string; code: string } | null };

/**
 * Một cửa cho nút Huỷ. `asHc` = P.HC tự huỷ (không cần duyệt — P.HC là người duyệt; món đã cấp nhập lại kho).
 * Thư ký: chưa cấp ⇒ huỷ ngay; đã cấp ⇒ tạo đề nghị huỷ chờ P.HC.
 */
export async function cancelOrRequest(
  requestId: string,
  employeeKey: string | null,
  actorId: string,
  reason: string,
  asHc: boolean,
): Promise<CancelOutcome> {
  const why = reason.trim();
  if (!why) throw new AppError("Huỷ bắt buộc ghi lý do", 400);
  const request = await loadRequest(requestId);

  if (request.status === REQUEST_STATUS.DRAFT && employeeKey) {
    if (!request.lines.some((l) => l.employeeKey === employeeKey)) throw new AppError("Nhân viên này không có trong yêu cầu", 404);
    await removeFromDraft(request, employeeKey, actorId, why);
    return { result: "CANCELLED", returnedDocument: null };
  }

  const plan = planCancel(request, employeeKey);
  const pending = await pendingCancelFor(requestId);
  if (!asHc && plan.mode === "APPROVAL") {
    // HC 19/11/2026: P.HC đã nhập ngày giao + mã OM (đã cấp) ⇒ thư ký không huỷ / đề nghị huỷ nữa.
    const delivery = earliestDeliveryDay(plan.lines);
    throw new AppError(
      `P.HC đã gửi hàng${delivery ? ` (giao ngày ${viDate(delivery)})` : ""} — không huỷ được nữa. Nhận hàng rồi dùng Đổi size hoặc Chuyển giao / trả kho`,
      409,
    );
  }

  const note = `${asHc ? "P.HC huỷ" : "Thư ký huỷ"}${employeeKey ? ` phần của ${plan.employeeName}` : ""}: ${why}`;
  const doc = await prisma.$transaction(async (tx) => {
    const d = await applyCancel(tx, request, plan, employeeKey, actorId, note, requestId);
    // P.HC tự huỷ thì các đề nghị huỷ đang chờ (cùng phạm vi) coi như đã duyệt.
    const covered = pending.filter((p) => employeeKey === null || p.employeeKey === employeeKey);
    if (covered.length) {
      await tx.uniformCancelRequest.updateMany({
        where: { id: { in: covered.map((p) => p.id) } },
        data: { status: CANCEL_STATUS.APPROVED, resolvedById: actorId, resolvedAt: new Date(), stockDocumentId: d?.id ?? null },
      });
    }
    return d;
  });
  return { result: "CANCELLED", returnedDocument: doc };
}

/** Thư ký rút đề nghị huỷ còn chờ. */
export async function withdrawCancel(cancelId: string, actorId: string) {
  const row = await prisma.uniformCancelRequest.findUnique({ where: { id: cancelId } });
  if (!row) throw new AppError("Không tìm thấy đề nghị huỷ", 404);
  if (row.status !== CANCEL_STATUS.REQUESTED) throw new AppError("Đề nghị huỷ này đã được xử lý", 409);
  await prisma.$transaction(async (tx) => {
    await tx.uniformCancelRequest.update({ where: { id: cancelId }, data: { status: CANCEL_STATUS.WITHDRAWN, resolvedById: actorId, resolvedAt: new Date() } });
    const req = await tx.uniformRequest.findUniqueOrThrow({ where: { id: row.uniformRequestId }, select: { status: true } });
    await recordStatusChange(tx, row.uniformRequestId, null, req.status, req.status, actorId, `Rút đề nghị huỷ ${row.employeeName ?? "cả yêu cầu"}`);
  });
  return { requestId: row.uniformRequestId };
}

/** P.HC duyệt / từ chối đề nghị huỷ. */
export async function resolveCancel(
  cancelId: string,
  actorId: string,
  input: { action: "APPROVE" } | { action: "REJECT"; reason: string },
) {
  const row = await prisma.uniformCancelRequest.findUnique({ where: { id: cancelId } });
  if (!row) throw new AppError("Không tìm thấy đề nghị huỷ", 404);
  if (row.status !== CANCEL_STATUS.REQUESTED) throw new AppError("Đề nghị huỷ này đã được xử lý", 409);
  const scopeName = row.employeeName ?? "cả yêu cầu";

  if (input.action === "REJECT") {
    const why = input.reason.trim();
    if (!why) throw new AppError("Từ chối bắt buộc ghi lý do", 400);
    await prisma.$transaction(async (tx) => {
      await tx.uniformCancelRequest.update({
        where: { id: cancelId },
        data: { status: CANCEL_STATUS.REJECTED, resolvedById: actorId, resolvedAt: new Date(), rejectReason: why },
      });
      const req = await tx.uniformRequest.findUniqueOrThrow({ where: { id: row.uniformRequestId }, select: { status: true } });
      await recordStatusChange(tx, row.uniformRequestId, null, req.status, req.status, actorId, `P.HC không duyệt huỷ ${scopeName}: ${why}`);
    });
    return { requestId: row.uniformRequestId, status: CANCEL_STATUS.REJECTED, returnedDocument: null };
  }

  const request = await loadRequest(row.uniformRequestId);
  const plan = planCancel(request, row.employeeKey);
  const note = `P.HC duyệt huỷ ${scopeName} (thư ký đề nghị: ${row.reason})`;
  const doc = await prisma.$transaction(async (tx) => {
    const d = await applyCancel(tx, request, plan, row.employeeKey, actorId, note, cancelId);
    await tx.uniformCancelRequest.update({
      where: { id: cancelId },
      data: { status: CANCEL_STATUS.APPROVED, resolvedById: actorId, resolvedAt: new Date(), stockDocumentId: d?.id ?? null },
    });
    // Duyệt huỷ cả yêu cầu ⇒ đề nghị huỷ từng người còn chờ cũng xong theo.
    if (!row.employeeKey) {
      await tx.uniformCancelRequest.updateMany({
        where: { uniformRequestId: row.uniformRequestId, status: CANCEL_STATUS.REQUESTED },
        data: { status: CANCEL_STATUS.APPROVED, resolvedById: actorId, resolvedAt: new Date() },
      });
    }
    return d;
  });
  return { requestId: row.uniformRequestId, status: CANCEL_STATUS.APPROVED, returnedDocument: doc };
}

/** Đề nghị huỷ chờ P.HC — tab trên trang Yêu cầu đồng phục onboard. */
export async function listPendingCancels() {
  const rows = await prisma.uniformCancelRequest.findMany({
    where: { status: CANCEL_STATUS.REQUESTED },
    orderBy: { requestedAt: "asc" },
    include: {
      uniformRequest: {
        select: {
          id: true, code: true, secretaryName: true, omCode: true, deliveryDate: true,
          lines: { select: { employeeKey: true, employeeName: true, qtyIssued: true, status: true } },
        },
      },
    },
  });
  return rows.map((r) => {
    const lines = r.uniformRequest.lines.filter((l) => (r.employeeKey ? l.employeeKey === r.employeeKey : true) && !DONE_LINE.includes(l.status));
    return {
      id: r.id,
      requestId: r.uniformRequest.id,
      code: r.uniformRequest.code,
      secretaryName: r.uniformRequest.secretaryName,
      omCode: r.uniformRequest.omCode,
      deliveryDate: r.uniformRequest.deliveryDate,
      employeeKey: r.employeeKey,
      employeeName: r.employeeName,
      people: new Set(lines.map((l) => l.employeeKey)).size,
      employeeKeys: [...new Set(lines.map((l) => l.employeeKey))],
      issuedQty: lines.reduce((s, l) => s + Math.max(l.qtyIssued, 0), 0),
      reason: r.reason,
      requestedAt: r.requestedAt,
    };
  });
}
