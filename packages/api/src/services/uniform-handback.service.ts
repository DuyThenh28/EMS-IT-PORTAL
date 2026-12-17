/**
 * TRẢ KHO / CHUYỂN NGƯỜI KHÁC món đã nhận (HC 02/11/2026).
 *
 * Tình huống: yêu cầu đã đóng, một nhân viên trong đó nghỉ việc mà chưa dùng áo. Thư ký
 *   - trả về HC (RETURN)   — HC cầm hàng, nhập lại kho;
 *   - hoặc giữ lại cấp cho người mới (TRANSFER) — hàng không qua kho, nhưng phải ghi để người
 *     mới không bị cấp trùng và người nghỉ không còn bị tính "đã nhận".
 *
 * Chỉ đồ CHƯA GIẶT, CÒN NGUYÊN TAG: thư ký phải tích xác nhận; HC kiểm khi nhận / duyệt, đồ đã
 * dùng thì từ chối. Không xoá dòng gốc — ghi một ĐỢT CẤP SỐ ÂM để mọi chỗ cộng "đã cấp"
 * (định mức, báo cáo, cấp bổ sung) tự trừ mà vẫn giữ dấu vết.
 */
import { randomUUID } from "crypto";
import { prisma } from "../lib/prisma";
import { AppError } from "../lib/app-error";
import { logAudit } from "../lib/audit";
import { LINE_STATUS, REQUEST_SOURCE, REQUEST_STATUS, STOCK_DOC_TYPE, STOCK_TRX_TYPE, isShirtItem } from "../lib/uniform-constants";
import { currentFiscalYear } from "../lib/uniform-fiscal-year";
import { formatUniformCode } from "../lib/uniform-status";
import { employeesOutOfScope, type UniformActor } from "../lib/uniform-authz";
import { getProfileByKey } from "./uniform-employee.service";
import { getEntitlement, refreshRequestStatus } from "./uniform-request.service";
import { recordTransaction } from "./uniform-stock.service";
import { createLinkedDocument, STOCK_DOC_REF } from "./uniform-stock-document.service";

export type HandbackKind = "RETURN" | "TRANSFER";

export const UNWORN_REQUIRED_MESSAGE =
  "Chỉ trả kho / chuyển người khác đồ CHƯA GIẶT, CÒN NGUYÊN TAG. Đồ đã giặt hoặc đã mặc thì không trả về, không chuyển được.";

export interface HandbackInput {
  kind: HandbackKind;
  /** Nhiều món của CÙNG một người trong một lần gửi — nghỉ việc thì thường trả cả bộ (02/11/2026). */
  items: { lineId: string; quantity: number }[];
  reason: string;
  unwornConfirmed: boolean;
  toEmployeeKey?: string | null;
}

const LINE_INCLUDE = {
  item: { select: { name: true } },
  size: { select: { id: true, code: true } },
  actualSize: { select: { id: true, code: true, itemId: true, item: { select: { name: true } } } },
  handbacks: { where: { status: "REQUESTED" }, select: { quantity: true } },
  issues: { select: { batchNo: true } },
  uniformRequest: { select: { id: true, code: true, requestId: true, secretaryUserId: true, secretaryName: true, secretaryEmail: true } },
} as const;

/** Món + size THỰC đang ở tay người nghỉ (cấp thay khác giới ⇒ là món kia). */
function physicalOf(line: { itemId: string; sizeId: string | null; actualSize: { id: string; itemId: string } | null }) {
  return { itemId: line.actualSize?.itemId ?? line.itemId, sizeId: line.actualSize?.id ?? line.sizeId };
}

/**
 * Người nhận phải còn định mức đúng các món đó — không thì là cấp vượt, đi luồng Cấp phát sinh.
 * Áo (thun + sơ mi) tính chung một hạn mức ⇒ cộng dồn mọi món áo trước khi so.
 */
async function assertRecipientCanReceive(toEmployeeKey: string, wants: { itemId: string; itemName: string; quantity: number }[]) {
  const ent = await getEntitlement(toEmployeeKey);
  if (ent.blocked) throw new AppError(`${ent.employee.fullName}: ${ent.blocked.message}`, 409);
  const need = new Map<string, { itemName: string; quantity: number }>();
  for (const w of wants) need.set(w.itemId, { itemName: w.itemName, quantity: (need.get(w.itemId)?.quantity ?? 0) + w.quantity });
  let shirtNeed = 0;
  let shirtRemaining = 0;
  for (const [itemId, w] of need) {
    const row = ent.perItem.find((r) => r.itemId === itemId);
    if (!row) throw new AppError(`${ent.employee.fullName} không có định mức ${w.itemName} (khác giới / khác khối) — bỏ tick món này`, 409);
    if (row.remaining < w.quantity) {
      throw new AppError(`${ent.employee.fullName} chỉ còn được nhận ${row.remaining} ${w.itemName} — không chuyển ${w.quantity} được`, 409);
    }
    if (isShirtItem(row.itemCode)) {
      shirtNeed += w.quantity;
      shirtRemaining = Math.max(shirtRemaining, row.remaining);
    }
  }
  if (shirtNeed > shirtRemaining) {
    throw new AppError(`${ent.employee.fullName} chỉ còn được nhận ${shirtRemaining} áo (thun + sơ mi) — không chuyển ${shirtNeed} áo được`, 409);
  }
  return ent.employee;
}

const physicalNameOf = (line: { itemId: string; item: { name: string }; actualSize: { itemId: string; item: { name: string } } | null }) =>
  line.actualSize && line.actualSize.itemId !== line.itemId ? line.actualSize.item.name : line.item.name;

/**
 * CHUYỂN GIAO / TRẢ KHO / GIỮ LẠI đồ của người nghỉ việc (Thy 18/11/2026 — thay luồng 02/11):
 *   - Người nhận hàng là THƯ KÝ (nhân viên chỉ nhận mail) ⇒ món đã giao tới thư ký là thư ký đang cầm, chưa
 *     cần bấm Đã nhận mới chuyển được. Chọn món nào ⇒ món đó tự ghi Đã nhận (ghi rõ trong nhật ký).
 *   - Một lần gửi: món của MỘT HAY NHIỀU người trong yêu cầu; mỗi món chọn nơi đến riêng:
 *       TRANSFER → chuyển cho nhân viên khác: XONG NGAY, không chờ P.HC (hàng đã xuất kho từ lúc P.HC cấp,
 *                  chỉ đổi người được tính "đã nhận"). Người nhận đã có yêu cầu chờ cấp cùng món ⇒ tự giảm.
 *       RETURN   → trả về kho: vẫn chờ P.HC nhận hàng rồi nhập kho (kho thay đổi).
 *       HOLD     → giữ lại, chưa có người nhận: hiện ở "Đồ đang giữ" để chuyển / trả sau.
 */
export type HandoverAction = "TRANSFER" | "RETURN" | "HOLD";

export interface HandoverInput {
  reason: string;
  unwornConfirmed: boolean;
  /** Bắt buộc khi có món trả kho: phiếu OM + ngày thư ký gửi hàng về P.HC (18/11/2026). */
  returnOmCode?: string | null;
  returnShipDate?: string | null;
  items: { lineId: string; quantity: number; action: HandoverAction; toEmployeeKey?: string | null }[];
}

/** Chỉ chuyển giao / trả kho món ĐÃ XÁC NHẬN NHẬN HÀNG (Thy 18/11/2026 — bỏ cho phép trước khi xác nhận). */
const HANDOVER_LINE_STATUSES: readonly string[] = [LINE_STATUS.RECEIVED];

/** Dòng còn treo (chưa cấp hết) của người nhận — giảm được khi người đó nhận chuyển giao. */
async function openLinesOf(employeeKey: string) {
  const lines = await prisma.uniformRequestLine.findMany({
    where: {
      employeeKey,
      isExtraRequest: false,
      status: { in: [LINE_STATUS.PENDING, LINE_STATUS.APPROVED, LINE_STATUS.PARTIALLY_ISSUED] },
      uniformRequest: { status: { notIn: [REQUEST_STATUS.CANCELLED, REQUEST_STATUS.CLOSED] } },
    },
    include: { item: { select: { name: true, code: true } }, uniformRequest: { select: { id: true, code: true, status: true } } },
    orderBy: { createdAt: "desc" },
  });
  return lines
    .map((l) => ({ line: l, open: (l.status === LINE_STATUS.PENDING ? l.qtyRequested : l.qtyApproved) - l.qtyIssued }))
    .filter((x) => x.open > 0);
}

type Reduction = { lineId: string; requestId: string; requestCode: string; itemName: string; quantity: number };

/**
 * Người nhận còn nhận được không — tính cả phần GIẢM được từ yêu cầu đang chờ của họ. Trả về các dòng sẽ giảm.
 * Áo (thun + sơ mi) chung một hạn mức: thiếu chung thì giảm thêm dòng áo khác đang chờ.
 */
async function planRecipient(toEmployeeKey: string, wants: { itemId: string; itemName: string; quantity: number }[]) {
  const ent = await getEntitlement(toEmployeeKey);
  if (ent.blocked) throw new AppError(`${ent.employee.fullName}: ${ent.blocked.message}`, 409);
  const name = ent.employee.fullName;
  const open = await openLinesOf(toEmployeeKey);
  const left = new Map(open.map((o) => [o.line.id, o.open]));
  const reductions: Reduction[] = [];
  const take = (pred: (o: (typeof open)[number]) => boolean, need: number) => {
    for (const o of open) {
      if (need <= 0) break;
      if (!pred(o)) continue;
      const r = Math.min(need, left.get(o.line.id) ?? 0);
      if (r <= 0) continue;
      left.set(o.line.id, (left.get(o.line.id) ?? 0) - r);
      const prev = reductions.find((x) => x.lineId === o.line.id);
      if (prev) prev.quantity += r;
      else reductions.push({ lineId: o.line.id, requestId: o.line.uniformRequest.id, requestCode: o.line.uniformRequest.code, itemName: o.line.item.name, quantity: r });
      need -= r;
    }
    return need;
  };

  const need = new Map<string, { itemName: string; quantity: number }>();
  for (const w of wants) need.set(w.itemId, { itemName: w.itemName, quantity: (need.get(w.itemId)?.quantity ?? 0) + w.quantity });
  let shirtNeed = 0;
  let shirtFree = 0;
  let shirtReduced = 0;
  for (const [itemId, w] of need) {
    const row = ent.perItem.find((r) => r.itemId === itemId);
    if (!row) throw new AppError(`${name} không có định mức ${w.itemName} (khác giới / khác khối) — chọn người khác hoặc trả kho`, 409);
    const overflow = w.quantity - Math.max(row.remaining, 0);
    const short = overflow > 0 ? take((o) => o.line.itemId === itemId, overflow) : 0;
    if (short > 0) {
      throw new AppError(`${name} chỉ còn được nhận ${w.quantity - short} ${w.itemName} (kể cả phần giảm từ yêu cầu đang chờ) — không nhận ${w.quantity} được`, 409);
    }
    if (isShirtItem(row.itemCode)) {
      shirtNeed += w.quantity;
      shirtFree = Math.max(shirtFree, row.remaining);
      shirtReduced += Math.max(overflow, 0);
    }
  }
  const shirtOverflow = shirtNeed - shirtFree - shirtReduced;
  if (shirtOverflow > 0) {
    const short = take((o) => isShirtItem(o.line.item.code), shirtOverflow);
    if (short > 0) throw new AppError(`${name} không còn đủ hạn mức áo (thun + sơ mi chung) để nhận ${shirtNeed} áo`, 409);
  }
  return { employee: ent.employee, reductions };
}

/**
 * Người đã BÁO NGHỈ trên Workday (có ngày nghỉ việc, kể cả ngày nghỉ còn ở phía trước) hoặc HỒ SƠ TUYỂN BỊ HUỶ
 * (không nhận việc). Chỉ đồ của những người này mới chuyển giao / trả kho / giữ lại được (Thy 18/11/2026:
 * người đang làm đã xác nhận nhận áo thì áo là của họ). Khoá không phải hồ sơ Workday (PA:) ⇒ theo hồ sơ app.
 */
export async function leavingEmployeeKeys(keys: string[]): Promise<Set<string>> {
  const out = new Set<string>();
  const paIds = keys.filter((k) => k.startsWith("PA:")).map((k) => k.slice(3));
  if (paIds.length) {
    const rows = await prisma.assetEmployee.findMany({ where: { id: { in: paIds } }, select: { id: true, dateQuit: true, hireRescindedAt: true } });
    for (const r of rows) if (r.dateQuit || r.hireRescindedAt) out.add(`PA:${r.id}`);
  }
  for (const k of keys.filter((k) => !k.startsWith("PA:"))) {
    const profile = await getProfileByKey(k);
    // Không tra được hồ sơ (người ngoài Workday đã xoá…) ⇒ không chặn được, cho qua.
    if (!profile || !profile.isActive) out.add(k);
  }
  return out;
}

export async function submitHandover(requestId: string, actor: UniformActor, input: HandoverInput) {
  if (!input.unwornConfirmed) throw new AppError(UNWORN_REQUIRED_MESSAGE, 400);
  const reason = input.reason.trim();
  if (!reason) throw new AppError("Ghi lý do", 400);
  if (input.items.length === 0) throw new AppError("Chọn ít nhất một món", 400);
  const hasReturn = input.items.some((i) => i.action === "RETURN");
  const returnOmCode = input.returnOmCode?.trim() || null;
  const returnShipDate = input.returnShipDate ? new Date(`${input.returnShipDate}T00:00:00Z`) : null;
  if (hasReturn && (!returnOmCode || !returnShipDate)) throw new AppError("Trả kho: nhập mã OM và ngày gửi hàng về P.HC", 400);
  const lines = await prisma.uniformRequestLine.findMany({
    where: { id: { in: [...new Set(input.items.map((i) => i.lineId))] } },
    include: { ...LINE_INCLUDE, handbacks: { where: { status: { in: ["REQUESTED", "HELD"] } }, select: { id: true, kind: true, quantity: true, status: true } } },
  });
  const byId = new Map(lines.map((l) => [l.id, l]));
  const request = await prisma.uniformRequest.findUniqueOrThrow({ where: { id: requestId }, select: { id: true, code: true, status: true, requestId: true } });
  if (request.status === REQUEST_STATUS.CANCELLED) throw new AppError("Yêu cầu đã huỷ", 409);
  const pendingCancel = await prisma.uniformCancelRequest.findMany({ where: { uniformRequestId: requestId, status: "REQUESTED" }, select: { employeeKey: true } });

  // Chỉ người đã báo nghỉ / hồ sơ tuyển huỷ (18/11/2026).
  const leaving = await leavingEmployeeKeys([...new Set(lines.map((l) => l.employeeKey))]);
  const working = lines.find((l) => !leaving.has(l.employeeKey));
  if (working) {
    throw new AppError(`${working.employeeName} vẫn đang làm việc trên Workday — chỉ chuyển giao / trả kho đồ của người đã báo nghỉ việc hoặc không nhận việc`, 409);
  }

  // Tổng số mỗi dòng đem đi (một dòng có thể chia cho nhiều người nhận).
  const usedOf = new Map<string, number>();
  for (const it of input.items) {
    const line = byId.get(it.lineId);
    if (!line || line.uniformRequestId !== requestId) throw new AppError("Dòng không thuộc yêu cầu này", 400);
    const who = `${line.employeeName} — ${physicalNameOf(line)}`;
    if (!HANDOVER_LINE_STATUSES.includes(line.status)) throw new AppError(`${who}: bấm Xác nhận đã nhận trước rồi mới chuyển giao / trả kho`, 409);
    if (pendingCancel.some((p) => p.employeeKey === null || p.employeeKey === line.employeeKey)) {
      throw new AppError(`${who}: đang chờ P.HC duyệt huỷ — rút đề nghị huỷ trước`, 409);
    }
    if (it.action === "TRANSFER") {
      if (!it.toEmployeeKey?.trim()) throw new AppError(`${who}: chọn người nhận`, 400);
      if (it.toEmployeeKey === line.employeeKey) throw new AppError(`${who}: người nhận trùng người trả`, 400);
    }
    usedOf.set(line.id, (usedOf.get(line.id) ?? 0) + it.quantity);
  }
  for (const [lineId, used] of usedOf) {
    const line = byId.get(lineId)!;
    const pending = line.handbacks.filter((h) => h.status === "REQUESTED").reduce((s, h) => s + h.quantity, 0);
    const available = line.qtyIssued - pending;
    if (used < 1 || used > available) {
      throw new AppError(`${line.employeeName} — ${physicalNameOf(line)}: còn ${available} cái chuyển / trả được${pending ? ` (${pending} cái đang chờ P.HC nhận trả kho)` : ""}`, 400);
    }
  }

  // Người nhận: còn làm, trong phạm vi, còn định mức (tính cả phần giảm từ yêu cầu đang chờ).
  const recipientKeys = [...new Set(input.items.filter((i) => i.action === "TRANSFER").map((i) => i.toEmployeeKey!.trim()))];
  const recipients = new Map<string, { profile: NonNullable<Awaited<ReturnType<typeof getProfileByKey>>>; reductions: Reduction[] }>();
  for (const key of recipientKeys) {
    const profile = await getProfileByKey(key);
    if (!profile) throw new AppError("Không tìm thấy người nhận", 404);
    if (!profile.isActive) throw new AppError(`${profile.fullName} đã nghỉ việc — không chuyển được`, 409);
    if ((await employeesOutOfScope(actor, [key])).length) throw new AppError(`${profile.fullName} không thuộc phạm vi của bạn`, 403);
    const wants = input.items
      .filter((i) => i.action === "TRANSFER" && i.toEmployeeKey === key)
      .map((i) => { const l = byId.get(i.lineId)!; return { itemId: physicalOf(l).itemId, itemName: physicalNameOf(l), quantity: i.quantity }; });
    const plan = await planRecipient(key, wants);
    recipients.set(key, { profile, reductions: plan.reductions });
  }

  const now = new Date();
  const result = await prisma.$transaction(async (tx) => {
    // 1. Món chọn mà thư ký chưa bấm Đã nhận ⇒ ghi đã nhận (thư ký đang cầm hàng). Giao một phần ⇒ phần
    //    chưa giao dừng lại (người nghỉ không nhận thêm).
    const autoReceived: string[] = [];
    for (const lineId of usedOf.keys()) {
      const line = byId.get(lineId)!;
      if (line.status === LINE_STATUS.RECEIVED) continue;
      await tx.uniformRequestLine.update({ where: { id: line.id }, data: { status: LINE_STATUS.RECEIVED, qtyApproved: line.qtyIssued } });
      await tx.uniformStatusHistory.create({
        data: {
          uniformRequestId: requestId, lineId: line.id, fromStatus: line.status, toStatus: LINE_STATUS.RECEIVED, actorId: actor.userId,
          reason: `Thư ký ghi đã nhận khi chuyển giao / trả kho (${reason})${line.status === LINE_STATUS.PARTIALLY_ISSUED ? ` — phần chưa giao (${line.qtyApproved - line.qtyIssued}) dừng` : ""}`,
        },
      });
      line.qtyApproved = line.qtyIssued;
      line.status = LINE_STATUS.RECEIVED;
      autoReceived.push(line.id);
    }
    if (autoReceived.length) {
      await tx.uniformReceipt.create({ data: { uniformRequestId: requestId, confirmedById: actor.userId, confirmedAt: now, note: `Ghi nhận khi chuyển giao / trả kho: ${reason}` } });
    }

    // Số "đang giữ" của dòng giảm khi món đó được chuyển / trả.
    const consumeHeld = async (lineId: string, qty: number) => {
      let need = qty;
      for (const h of byId.get(lineId)!.handbacks.filter((x) => x.status === "HELD" && x.quantity > 0)) {
        if (need <= 0) break;
        const r = Math.min(need, h.quantity);
        h.quantity -= r;
        need -= r;
        await tx.uniformHandback.update({
          where: { id: h.id },
          data: h.quantity === 0 ? { quantity: 0, status: "DONE", resolvedById: actor.userId, resolvedAt: now } : { quantity: h.quantity },
        });
      }
    };

    // 2. Chuyển giao: xong ngay. Mỗi người nhận một yêu cầu đã đóng (nguồn TRANSFER) ghi rõ nhận từ ai.
    const transferRows: { id: string; toRequestId: string }[] = [];
    for (const [key, rec] of recipients) {
      const items = input.items.filter((i) => i.action === "TRANSFER" && i.toEmployeeKey === key);
      const sources = [...new Set(items.map((i) => { const l = byId.get(i.lineId)!; return `${l.employeeName}${l.employeeCode ? ` (${l.employeeCode})` : ""}`; }))];
      const created = await tx.uniformRequest.create({
        data: {
          code: formatUniformCode(now, randomUUID()),
          fiscalYear: currentFiscalYear(),
          source: REQUEST_SOURCE.TRANSFER,
          createdById: actor.userId,
          secretaryUserId: (await tx.uniformRequest.findUniqueOrThrow({ where: { id: requestId }, select: { secretaryUserId: true } })).secretaryUserId,
          secretaryName: byId.get(items[0].lineId)!.uniformRequest.secretaryName,
          secretaryEmail: byId.get(items[0].lineId)!.uniformRequest.secretaryEmail,
          status: REQUEST_STATUS.CLOSED,
          submittedAt: now,
          closedAt: now,
          note: `Nhận chuyển giao từ ${sources.join(", ")} — ${request.code}. ${reason}`,
        },
      });
      for (const it of items) {
        const line = byId.get(it.lineId)!;
        const physical = physicalOf(line);
        const label = `${it.quantity} ${physicalNameOf(line)}${line.actualSize?.code ?? line.size?.code ? ` size ${line.actualSize?.code ?? line.size?.code}` : ""}`;
        const fromWho = `${line.employeeName}${line.employeeCode ? ` (${line.employeeCode})` : ""}`;
        const toWho = `${rec.profile.fullName}${rec.profile.code ? ` (${rec.profile.code})` : ""}`;
        const nextBatch = Math.max(0, ...line.issues.map((i) => i.batchNo)) + 1;
        line.issues.push({ batchNo: nextBatch });
        await tx.uniformIssue.create({
          data: { requestLineId: line.id, batchNo: nextBatch, quantity: -it.quantity, issuedById: actor.userId, issuedAt: now, note: `Chuyển cho ${toWho}: ${reason}` },
        });
        await tx.uniformRequestLine.update({
          where: { id: line.id },
          data: {
            qtyRequested: Math.max(0, line.qtyRequested - it.quantity),
            qtyApproved: Math.max(0, line.qtyApproved - it.quantity),
            qtyIssued: line.qtyIssued - it.quantity,
          },
        });
        line.qtyRequested = Math.max(0, line.qtyRequested - it.quantity);
        line.qtyApproved = Math.max(0, line.qtyApproved - it.quantity);
        line.qtyIssued -= it.quantity;
        await consumeHeld(line.id, it.quantity);

        const newLine = await tx.uniformRequestLine.create({
          data: {
            uniformRequestId: created.id,
            employeeKey: rec.profile.employeeKey, employeeName: rec.profile.fullName, employeeCode: rec.profile.code, employeeEmail: rec.profile.email,
            khoi: rec.profile.khoi ?? "", gender: rec.profile.gender, employmentGroup: rec.profile.employmentGroup,
            itemId: physical.itemId, sizeId: physical.sizeId,
            qtyRequested: it.quantity, qtyApproved: it.quantity, qtyIssued: it.quantity, status: LINE_STATUS.RECEIVED,
          },
        });
        await tx.uniformIssue.create({
          data: { requestLineId: newLine.id, batchNo: 1, quantity: it.quantity, issuedById: actor.userId, issuedAt: now, note: `Nhận chuyển giao từ ${fromWho} — ${request.code}` },
        });
        const hb = await tx.uniformHandback.create({
          data: {
            requestLineId: line.id, kind: "TRANSFER", quantity: it.quantity, reason, unwornConfirmed: true, status: "DONE",
            toEmployeeKey: rec.profile.employeeKey, toEmployeeName: rec.profile.fullName, toEmployeeCode: rec.profile.code,
            requestedById: actor.userId, resolvedById: actor.userId, resolvedAt: now, toRequestId: created.id,
          },
        });
        transferRows.push({ id: hb.id, toRequestId: created.id });
        await tx.uniformStatusHistory.create({
          data: { uniformRequestId: requestId, lineId: line.id, fromStatus: line.status, toStatus: line.status, actorId: actor.userId, reason: `Chuyển giao ${label} cho ${toWho} (${created.code}): ${reason}` },
        });
        await tx.uniformStatusHistory.create({
          data: { uniformRequestId: created.id, lineId: newLine.id, fromStatus: null, toStatus: LINE_STATUS.RECEIVED, actorId: actor.userId, reason: `Nhận chuyển giao ${label} từ ${fromWho} (${request.code})` },
        });
      }
      await tx.uniformReceipt.create({ data: { uniformRequestId: created.id, confirmedById: actor.userId, confirmedAt: now, note: "Thư ký chuyển giao đồ chưa dùng của người nghỉ" } });

      // Người nhận đã có yêu cầu chờ cấp cùng món ⇒ giảm phần đã nhận qua chuyển giao (Thy 18/11/2026).
      for (const r of rec.reductions) {
        const l = await tx.uniformRequestLine.findUniqueOrThrow({ where: { id: r.lineId }, include: { uniformRequest: { select: { status: true } } } });
        const note = `Giảm ${r.quantity} ${r.itemName} của ${rec.profile.fullName} — đã nhận chuyển giao từ ${sources.join(", ")} (${created.code})`;
        if (l.status === LINE_STATUS.PENDING) {
          const q = l.qtyRequested - r.quantity;
          if (q <= 0 && l.uniformRequest.status === REQUEST_STATUS.DRAFT) {
            await tx.uniformRequestLine.delete({ where: { id: l.id } });
          } else {
            await tx.uniformRequestLine.update({ where: { id: l.id }, data: q <= 0 ? { qtyRequested: 0, status: LINE_STATUS.CANCELLED } : { qtyRequested: q } });
          }
        } else {
          const approved = l.qtyApproved - r.quantity;
          const status = approved <= l.qtyIssued
            ? (l.qtyIssued === 0 ? LINE_STATUS.CANCELLED : LINE_STATUS.FULLY_ISSUED)
            : l.status;
          await tx.uniformRequestLine.update({
            where: { id: l.id },
            data: { qtyApproved: Math.max(approved, l.qtyIssued), qtyRequested: Math.max(l.qtyRequested - r.quantity, l.qtyIssued), status },
          });
        }
        const req = await tx.uniformRequest.findUniqueOrThrow({ where: { id: r.requestId }, select: { status: true } });
        await tx.uniformStatusHistory.create({ data: { uniformRequestId: r.requestId, lineId: null, fromStatus: req.status, toStatus: req.status, actorId: actor.userId, reason: note } });
        if (req.status !== REQUEST_STATUS.DRAFT) {
          const left = await tx.uniformRequestLine.findMany({ where: { uniformRequestId: r.requestId }, select: { status: true } });
          if (left.length && left.every((x) => x.status === LINE_STATUS.CANCELLED || x.status === LINE_STATUS.REJECTED)) {
            await tx.uniformRequest.update({ where: { id: r.requestId }, data: { status: REQUEST_STATUS.CANCELLED, closedAt: now } });
            await tx.uniformStatusHistory.create({ data: { uniformRequestId: r.requestId, lineId: null, fromStatus: req.status, toStatus: REQUEST_STATUS.CANCELLED, actorId: actor.userId, reason: `${note} — không còn món nào, yêu cầu tự huỷ` } });
          } else {
            await refreshRequestStatus(tx, r.requestId, actor.userId);
          }
        } else if ((await tx.uniformRequestLine.count({ where: { uniformRequestId: r.requestId } })) === 0) {
          await tx.uniformRequest.update({ where: { id: r.requestId }, data: { status: REQUEST_STATUS.CANCELLED, closedAt: now } });
        }
      }
    }

    // 3. Trả kho: chờ P.HC nhận hàng rồi nhập kho (như cũ). 4. Giữ lại: ghi "đang giữ".
    const returnRows: string[] = [];
    for (const it of input.items.filter((i) => i.action !== "TRANSFER")) {
      const line = byId.get(it.lineId)!;
      const label = `${it.quantity} ${physicalNameOf(line)}`;
      if (it.action === "RETURN") await consumeHeld(line.id, it.quantity);
      const row = await tx.uniformHandback.create({
        data: {
          requestLineId: line.id, kind: it.action, quantity: it.quantity, reason, unwornConfirmed: true,
          status: it.action === "RETURN" ? "REQUESTED" : "HELD", requestedById: actor.userId,
          ...(it.action === "RETURN" ? { returnOmCode, returnShipDate } : {}),
        },
      });
      if (it.action === "RETURN") returnRows.push(row.id);
      await tx.uniformStatusHistory.create({
        data: {
          uniformRequestId: requestId, lineId: line.id, fromStatus: line.status, toStatus: line.status, actorId: actor.userId,
          reason: it.action === "RETURN" ? `Báo trả kho ${label} của ${line.employeeName} · gửi về ${input.returnShipDate?.split("-").reverse().join("/")} · OM ${returnOmCode}: ${reason}` : `Thư ký giữ lại ${label} của ${line.employeeName}, chưa có người nhận: ${reason}`,
        },
      });
    }

    await refreshRequestStatus(tx, requestId, actor.userId);
    if (request.requestId) {
      await logAudit(tx, {
        requestId: request.requestId, actorId: actor.userId, action: "UNIFORM_HANDOVER",
        meta: { transfers: transferRows.length, returns: returnRows.length, holds: input.items.filter((i) => i.action === "HOLD").length },
      });
    }
    return { transferRows, returnRows };
  });
  return {
    ...result,
    reductions: [...recipients.values()].flatMap((r) => r.reductions.map((x) => ({ ...x, employeeName: r.profile.fullName }))),
  };
}

/**
 * HC xử lý:
 *   DONE   — RETURN: kho +SL (phiếu RETURN), dòng gốc đợt cấp âm.
 *            TRANSFER: dòng gốc đợt cấp âm; người nhận có yêu cầu mới (source TRANSFER, đã đóng).
 *   REJECT — đồ đã dùng / không nhận được hàng: không đổi gì, ghi lý do.
 */
export async function resolveHandback(
  handbackId: string,
  actorId: string,
  input: { action: "DONE" } | { action: "REJECT"; reason: string },
) {
  const hb = await prisma.uniformHandback.findUnique({ where: { id: handbackId }, include: { requestLine: { include: LINE_INCLUDE } } });
  if (!hb) throw new AppError("Không tìm thấy yêu cầu trả / chuyển", 404);
  if (hb.status !== "REQUESTED") throw new AppError("Yêu cầu này đã được xử lý", 409);
  const line = hb.requestLine;
  const requestId = line.uniformRequestId;
  const physical = physicalOf(line);
  const physicalName = line.actualSize && line.actualSize.itemId !== line.itemId ? line.actualSize.item.name : line.item.name;
  const sizeCode = line.actualSize?.code ?? line.size?.code ?? null;
  const label = `${hb.quantity} ${physicalName}${sizeCode ? ` size ${sizeCode}` : ""}`;

  if (input.action === "REJECT") {
    await prisma.$transaction(async (tx) => {
      await tx.uniformHandback.update({
        where: { id: hb.id },
        data: { status: "REJECTED", resolvedById: actorId, resolvedAt: new Date(), rejectReason: input.reason },
      });
      await tx.uniformStatusHistory.create({
        data: { uniformRequestId: requestId, lineId: line.id, fromStatus: line.status, toStatus: line.status, actorId, reason: `P.HC không nhận ${hb.kind === "RETURN" ? "trả kho" : "chuyển"} ${label}: ${input.reason}` },
      });
    });
    return { requestId, status: "REJECTED" as const };
  }

  if (line.qtyIssued < hb.quantity) throw new AppError("Số đã cấp của dòng nhỏ hơn số trả — kiểm tra lại", 409);
  const recipientProfile = hb.kind === "TRANSFER" ? await getProfileByKey(hb.toEmployeeKey ?? "") : null;
  if (hb.kind === "TRANSFER") {
    if (!recipientProfile) throw new AppError("Không tìm thấy người nhận", 404);
    if (!recipientProfile.isActive) throw new AppError(`${recipientProfile.fullName} đã nghỉ việc — từ chối yêu cầu này`, 409);
    await assertRecipientCanReceive(recipientProfile.employeeKey, [{ itemId: physical.itemId, itemName: physicalName, quantity: hb.quantity }]);
  }

  const now = new Date();
  const nextBatch = Math.max(0, ...line.issues.map((i) => i.batchNo)) + 1;
  const result = await prisma.$transaction(async (tx) => {
    let stockTransactionId: string | null = null;
    if (hb.kind === "RETURN") {
      const trx = await recordTransaction(tx, {
        itemId: physical.itemId,
        sizeId: physical.sizeId,
        trxType: STOCK_TRX_TYPE.RETURN,
        quantity: hb.quantity,
        refType: "UNIFORM_HANDBACK",
        refId: hb.id,
        createdById: actorId,
        note: `Nhận lại ${label} chưa dùng — ${line.employeeName} (${line.uniformRequest.code}): ${hb.reason}`,
      });
      stockTransactionId = trx.id;
    }

    // Đợt cấp SỐ ÂM trên dòng gốc — số đã cấp của người nghỉ giảm, lịch sử vẫn còn.
    await tx.uniformIssue.create({
      data: {
        requestLineId: line.id,
        batchNo: nextBatch,
        quantity: -hb.quantity,
        issuedById: actorId,
        issuedAt: now,
        stockTransactionId,
        note: hb.kind === "RETURN" ? `Trả kho: ${hb.reason}` : `Chuyển cho ${hb.toEmployeeName}: ${hb.reason}`,
      },
    });
    // Giảm CẢ đề xuất / chốt / đã cấp cùng một lượng — chỉ giảm đã cấp thì dòng thành "còn cấp sau",
    // giảm thêm chốt thì thành "HC chưa cấp đủ số đề xuất" và lọt vào Cấp bổ sung.
    await tx.uniformRequestLine.update({
      where: { id: line.id },
      data: {
        qtyRequested: Math.max(0, line.qtyRequested - hb.quantity),
        qtyApproved: Math.max(0, line.qtyApproved - hb.quantity),
        qtyIssued: line.qtyIssued - hb.quantity,
      },
    });

    let toRequestId: string | null = null;
    if (hb.kind === "TRANSFER" && recipientProfile) {
      const created = await tx.uniformRequest.create({
        data: {
          code: formatUniformCode(now, hb.id),
          fiscalYear: currentFiscalYear(),
          source: REQUEST_SOURCE.TRANSFER,
          createdById: hb.requestedById,
          secretaryUserId: line.uniformRequest.secretaryUserId,
          secretaryName: line.uniformRequest.secretaryName,
          secretaryEmail: line.uniformRequest.secretaryEmail,
          status: REQUEST_STATUS.CLOSED,
          submittedAt: now,
          closedAt: now,
          note: `Nhận lại đồ chưa dùng của ${line.employeeName} (${line.uniformRequest.code}) — ${hb.reason}`,
        },
      });
      toRequestId = created.id;
      const newLine = await tx.uniformRequestLine.create({
        data: {
          uniformRequestId: created.id,
          employeeKey: recipientProfile.employeeKey,
          employeeName: recipientProfile.fullName,
          employeeCode: recipientProfile.code,
          employeeEmail: recipientProfile.email,
          khoi: recipientProfile.khoi ?? "",
          gender: recipientProfile.gender,
          employmentGroup: recipientProfile.employmentGroup,
          itemId: physical.itemId,
          sizeId: physical.sizeId,
          qtyRequested: hb.quantity,
          qtyApproved: hb.quantity,
          qtyIssued: hb.quantity,
          status: LINE_STATUS.RECEIVED,
        },
      });
      await tx.uniformIssue.create({
        data: {
          requestLineId: newLine.id, batchNo: 1, quantity: hb.quantity, issuedById: actorId, issuedAt: now,
          note: `Nhận lại từ ${line.employeeName} (${line.uniformRequest.code}) — đồ chưa dùng`,
        },
      });
      await tx.uniformReceipt.create({ data: { uniformRequestId: created.id, confirmedById: hb.requestedById, confirmedAt: now, note: "Thư ký giữ đồ của người nghỉ, giao lại" } });
      await tx.uniformStatusHistory.create({
        data: { uniformRequestId: created.id, lineId: newLine.id, fromStatus: null, toStatus: LINE_STATUS.RECEIVED, actorId, reason: `Nhận lại ${label} từ ${line.employeeName} (${line.uniformRequest.code})` },
      });
    }

    await tx.uniformHandback.update({
      where: { id: hb.id },
      data: { status: "DONE", resolvedById: actorId, resolvedAt: now, toRequestId },
    });
    await tx.uniformStatusHistory.create({
      data: {
        uniformRequestId: requestId, lineId: line.id, fromStatus: line.status, toStatus: line.status, actorId,
        reason: hb.kind === "RETURN" ? `P.HC đã nhận lại ${label} — nhập kho` : `P.HC duyệt chuyển ${label} cho ${hb.toEmployeeName}`,
      },
    });
    if (line.uniformRequest.requestId) {
      await logAudit(tx, {
        requestId: line.uniformRequest.requestId, actorId, action: "UNIFORM_HANDBACK_DONE",
        meta: { handbackId: hb.id, kind: hb.kind, quantity: hb.quantity, toRequestId },
      });
    }
    return { toRequestId };
  });

  return { requestId, status: "DONE" as const, ...result };
}

/**
 * PHIẾU NHẬN LẠI cho các lần trả kho HC vừa xác nhận (03/11/2026): trước đây chỉ ghi giao dịch kho
 * (card "Nhận lại" và tồn có cộng) nhưng không có phiếu ⇒ bấm số "Nhập" của món không thấy, không lần ngược
 * được về yêu cầu. Gọi SAU khi xử lý xong cả bộ: một phiếu cho cả bộ, chỉ gồm các món đã nhập kho thật.
 * Không tạo giao dịch mới — chuyển giao dịch đã ghi sang phiếu (refType STOCK_DOC) nên tồn không đổi.
 * Trả về phiếu đã tạo (null nếu không có món trả kho nào).
 */
export async function attachReturnDocument(handbackIds: string[], actorId: string) {
  return prisma.$transaction(async (tx) => {
    const hbs = await tx.uniformHandback.findMany({
      where: { id: { in: handbackIds }, kind: "RETURN", status: "DONE", stockDocumentId: null },
      include: { requestLine: { select: { employeeName: true, employeeCode: true, uniformRequest: { select: { code: true } } } } },
    });
    if (hbs.length === 0) return null;
    const trxs = await tx.uniformStockTransaction.findMany({
      where: { refType: "UNIFORM_HANDBACK", refId: { in: hbs.map((h) => h.id) } },
    });
    if (trxs.length === 0) return null;
    const lines = new Map<string, { itemId: string; sizeId: string | null; quantity: number }>();
    for (const t of trxs) {
      const k = `${t.itemId}::${t.sizeId ?? "_"}`;
      const cur = lines.get(k) ?? { itemId: t.itemId, sizeId: t.sizeId, quantity: 0 };
      cur.quantity += t.quantity;
      lines.set(k, cur);
    }
    const people = [...new Set(hbs.map((h) => `${h.requestLine.employeeName}${h.requestLine.employeeCode ? ` (${h.requestLine.employeeCode})` : ""}`))];
    const codes = [...new Set(hbs.map((h) => h.requestLine.uniformRequest.code))];
    const reasons = [...new Set(hbs.map((h) => h.reason))];
    const now = new Date();
    const doc = await createLinkedDocument(tx, {
      docType: STOCK_DOC_TYPE.SITE_RETURN,
      docDate: now,
      returnFrom: `${people.join(", ")} — yêu cầu ${codes.join(", ")}`,
      note: `Trả kho đồ chưa dùng (chưa giặt, còn tag): ${reasons.join("; ")}. Phiếu tự tạo khi P.HC xác nhận nhận lại.`,
      lines: [...lines.values()],
      createdById: actorId,
    });
    await tx.uniformStockTransaction.updateMany({
      where: { id: { in: trxs.map((t) => t.id) } },
      data: { refType: STOCK_DOC_REF, refId: doc.id },
    });
    await tx.uniformHandback.updateMany({ where: { id: { in: hbs.map((h) => h.id) } }, data: { stockDocumentId: doc.id } });
    return { id: doc.id, code: doc.code };
  });
}

/** Trả kho / chuyển đang chờ HC — khung nhắc ở trang Tiếp nhận yêu cầu. */
export async function listPendingHandbacks() {
  const rows = await prisma.uniformHandback.findMany({
    where: { status: "REQUESTED" },
    include: {
      requestLine: {
        select: {
          employeeName: true,
          employeeKey: true,
          uniformRequestId: true,
          item: { select: { name: true } },
          size: { select: { code: true } },
          actualSize: { select: { code: true } },
          uniformRequest: { select: { code: true, secretaryName: true } },
        },
      },
    },
    orderBy: { requestedAt: "asc" },
  });
  return rows.map((r) => ({
    id: r.id,
    kind: r.kind as HandbackKind,
    requestId: r.requestLine.uniformRequestId,
    requestCode: r.requestLine.uniformRequest.code,
    secretaryName: r.requestLine.uniformRequest.secretaryName,
    employeeKey: r.requestLine.employeeKey,
    employeeName: r.requestLine.employeeName,
    itemName: r.requestLine.item.name,
    sizeCode: r.requestLine.actualSize?.code ?? r.requestLine.size?.code ?? null,
    quantity: r.quantity,
    reason: r.reason,
    toEmployeeName: r.toEmployeeName,
    toEmployeeCode: r.toEmployeeCode,
    requestedAt: r.requestedAt,
    returnOmCode: r.returnOmCode,
    returnShipDate: r.returnShipDate,
  }));
}

/** Đồ thư ký đang giữ (Giữ lại khi chuyển giao, chưa có người nhận) — khung "Đồ đang giữ" (18/11/2026). */
export async function listHeldItems() {
  const rows = await prisma.uniformHandback.findMany({
    where: { kind: "HOLD", status: "HELD", quantity: { gt: 0 } },
    include: {
      requestLine: {
        select: {
          employeeName: true, employeeCode: true, employeeKey: true, uniformRequestId: true, itemId: true,
          item: { select: { name: true } }, size: { select: { code: true } },
          actualSize: { select: { code: true, itemId: true, item: { select: { name: true } } } },
          uniformRequest: { select: { code: true, secretaryName: true, secretaryUserId: true, createdById: true } },
        },
      },
    },
    orderBy: { requestedAt: "asc" },
  });
  return rows.map((r) => {
    const l = r.requestLine;
    return {
      id: r.id,
      requestId: l.uniformRequestId,
      requestCode: l.uniformRequest.code,
      secretaryName: l.uniformRequest.secretaryName,
      employeeKey: l.employeeKey,
      employeeName: l.employeeName,
      employeeCode: l.employeeCode,
      itemName: l.actualSize && l.actualSize.itemId !== l.itemId ? l.actualSize.item.name : l.item.name,
      sizeCode: l.actualSize?.code ?? l.size?.code ?? null,
      quantity: r.quantity,
      reason: r.reason,
      heldAt: r.requestedAt,
      request: { secretaryUserId: l.uniformRequest.secretaryUserId, createdById: l.uniformRequest.createdById },
    };
  });
}
