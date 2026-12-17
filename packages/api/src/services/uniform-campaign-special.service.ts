/**
 * CẤP ĐẶC BIỆT TỪ TỒN KẾ HOẠCH (Thy 23/11/2026).
 *
 * Lãnh đạo / người bất kỳ cần áo kế hoạch ngoài danh sách đăng ký:
 *   · Thư ký đề nghị (đơn vị của mình trong kế hoạch) → REQUESTED → P.HC Duyệt (được đổi sang size khác còn dư)
 *     hoặc Từ chối kèm lý do. Thư ký rút lại được khi P.HC chưa xử lý.
 *   · P.HC tự tạo → vào thẳng SENT. Người nhận ở công trường/đơn vị ⇒ gửi qua THƯ KÝ đơn vị đó (kể cả đơn vị
 *     không tham gia kế hoạch — app tự tìm thư ký phụ trách); người ở trụ sở ⇒ "Nhận trực tiếp tại P.HC".
 *   · Duyệt / tạo ⇒ phiếu xuất CDX (STOCK_OUT, reason SPECIAL) trừ tồn ngay. Chỉ lấy TỒN DƯ = tồn còn − áo đã giữ
 *     cho các đơn vị chưa gửi hàng — không lấy mất áo của người đăng ký.
 *   · Xác nhận đã nhận (thư ký; P.HC khi nhận tại P.HC) BẮT BUỘC có ảnh chứng từ ký nhận.
 * Hết size ⇒ chọn size khác hoặc từ chối (không có hàng chờ).
 */
import { prisma } from "../lib/prisma";
import { AppError } from "../lib/app-error";
import { canViewAsHc, isUniformHc, type UniformActor } from "../lib/uniform-authz";
import { UNIT_STATUS, docCode, formsOf, tally } from "../lib/uniform-campaign";
import { createDoc, key, stockLevels } from "./uniform-campaign-stock.service";
import { secretariesCovering } from "./uniform-request.service";
import {
  notifySpecialCancelled, notifySpecialReceived, notifySpecialRejected, notifySpecialRequested, notifySpecialSent,
} from "../lib/uniform-campaign-notify";
import type { Prisma } from "@prisma/client";

type Tx = Prisma.TransactionClient;
type Db = Tx | typeof prisma;

export const SPECIAL_STATUS = { REQUESTED: "REQUESTED", REJECTED: "REJECTED", WITHDRAWN: "WITHDRAWN", SENT: "SENT", RECEIVED: "RECEIVED", CANCELLED: "CANCELLED" } as const;

const mine = (actor: UniformActor) => [actor.userId, ...(actor.peerUserIds ?? [])];
const ownsUnit = (actor: UniformActor, u: { secretaryUserId: string | null; coSecretaryIds?: string[] }) =>
  [u.secretaryUserId, ...(u.coSecretaryIds ?? [])].some((id) => !!id && mine(actor).includes(id));
const clip = (v: unknown, n: number) => String(v ?? "").trim().slice(0, n);

async function userName(db: Db, id: string) {
  return (await db.user.findUnique({ where: { id }, select: { name: true } }))?.name ?? "";
}

async function loadCampaign(id: string) {
  const c = await prisma.uniformCampaign.findUnique({ where: { id }, include: { items: { orderBy: { sortOrder: "asc" } } } });
  if (!c) throw new AppError("Không tìm thấy kế hoạch", 404);
  return c;
}

async function nextSpecialCode(tx: Tx) {
  const now = new Date();
  const head = docCode("CDS", now, 0).slice(0, 11); // "CDS-261123-"
  const last = await tx.uniformCampaignSpecial.findFirst({ where: { code: { startsWith: head } }, orderBy: { code: "desc" }, select: { code: true } });
  return docCode("CDS", now, last ? Number(last.code.slice(head.length)) + 1 : 1);
}

/**
 * Tồn DƯ theo khoá món|form|size = tồn còn − áo đã giữ cho đơn vị đã gửi/chốt danh sách nhưng CHƯA được gửi hàng
 * (cùng cách tính với người mới thêm sau khi đặt NCC ở shipUnit).
 */
export async function spareLevels(campaignId: string, db: Db = prisma) {
  const { left } = await stockLevels(campaignId, db);
  const waiting = await db.uniformCampaignEntry.findMany({
    where: { campaignId, unit: { shipStatus: null, status: { in: [UNIT_STATUS.SENT, UNIT_STATUS.APPROVED] } } },
  });
  const reserved = tally(waiting);
  const spare = new Map<string, number>();
  for (const [k, v] of left) spare.set(k, Math.max(0, v - (reserved.get(k) ?? 0)));
  return { left, spare };
}

async function assertSpare(tx: Tx, campaignId: string, k: string, qty: number) {
  const { spare } = await spareLevels(campaignId, tx);
  const have = spare.get(k) ?? 0;
  if (have < qty) {
    const [, form, size] = k.split("|");
    const label = `${form === "NAM" ? "nam " : form === "NU" ? "nữ " : ""}${size}`.trim() || "món này";
    throw new AppError(have
      ? `Tồn dư ${label} chỉ còn ${have} — giảm số lượng hoặc chọn size khác`
      : `Size ${label} đã hết tồn dư — chọn size khác hoặc từ chối`, 400);
  }
}

function checkItem(c: Awaited<ReturnType<typeof loadCampaign>>, itemId: string, form: string, size: string) {
  const item = c.items.find((i) => i.id === itemId);
  if (!item) throw new AppError("Chọn món", 400);
  const forms = formsOf(item);
  if (!forms.length) return { item, form: "", size: "" };
  if (!forms.includes(form as never)) throw new AppError("Chọn form", 400);
  const sizes = form === "NAM" ? item.sizesNam : form === "NU" ? item.sizesNu : item.sizesUni;
  if (!sizes.includes(size)) throw new AppError("Chọn size", 400);
  return { item, form, size };
}

/** Người nhận: PA:<id> ⇒ lấy tên / mã / phòng ban từ Workday (không tin dữ liệu gửi lên); không có ⇒ tên gõ tay. */
async function resolvePerson(employeeKey: unknown, name: unknown) {
  const k = clip(employeeKey, 80);
  if (k.startsWith("PA:")) {
    const e = await prisma.assetEmployee.findUnique({ where: { id: k.slice(3) }, select: { id: true, code: true, name: true, department: true, orgStructureId: true } });
    if (!e) throw new AppError("Không tìm thấy nhân viên trên Workday", 400);
    return { employeeKey: k, employeeCode: e.code, employeeName: e.name, employeeDept: e.department, orgStructureId: e.orgStructureId, department: e.department };
  }
  const n = clip(name, 120);
  if (!n) throw new AppError("Chọn người nhận (tra Workday) hoặc gõ tên người ngoài Workday", 400);
  return { employeeKey: null, employeeCode: null, employeeName: n, employeeDept: null, orgStructureId: null, department: null };
}

/** Đơn vị trong kế hoạch có người này: đã có dòng đăng ký, hoặc thuộc phạm vi (đơn vị / phòng ban) của đơn vị. */
async function campaignUnitOf(campaignId: string, p: { employeeKey: string | null; orgStructureId: string | null; department: string | null }) {
  if (!p.employeeKey) return null;
  const entry = await prisma.uniformCampaignEntry.findFirst({ where: { campaignId, employeeKey: p.employeeKey }, select: { unitId: true } });
  const units = await prisma.uniformCampaignUnit.findMany({ where: { campaignId } });
  if (entry) return units.find((u) => u.id === entry.unitId) ?? null;
  return units.find((u) => (!!p.orgStructureId && u.orgIds.includes(p.orgStructureId)) || (!!p.department && u.deptNames.includes(p.department))) ?? null;
}

// ─── Đọc ─────────────────────────────────────────────────────────────────────

function canSee(actor: UniformActor, s: { secretaryUserId: string | null; requestedById: string; unitId: string | null }, ownedUnitIds: Set<string>) {
  return canViewAsHc(actor) || (!!s.secretaryUserId && mine(actor).includes(s.secretaryUserId)) || mine(actor).includes(s.requestedById) || (!!s.unitId && ownedUnitIds.has(s.unitId));
}

export async function listSpecials(campaignId: string, actor: UniformActor) {
  const c = await loadCampaign(campaignId);
  const hc = canViewAsHc(actor);
  const units = await prisma.uniformCampaignUnit.findMany({ where: { campaignId }, select: { id: true, name: true, secretaryUserId: true, coSecretaryIds: true, secretaryName: true, kind: true }, orderBy: { name: "asc" } });
  const owned = units.filter((u) => ownsUnit(actor, u));
  const ownedIds = new Set(owned.map((u) => u.id));
  const rows = (await prisma.uniformCampaignSpecial.findMany({ where: { campaignId }, orderBy: { createdAt: "desc" } }))
    .filter((s) => canSee(actor, s, ownedIds));
  if (!hc && !owned.length && !rows.length) throw new AppError("Bạn không có đơn vị trong kế hoạch này", 403);
  const files = await prisma.uniformCampaignFile.findMany({ where: { campaignId, kind: "SPECIAL_RECEIPT", specialId: { in: rows.map((r) => r.id) } }, orderBy: { createdAt: "asc" }, select: { id: true, specialId: true, fileName: true, mimeType: true, createdAt: true } });
  const { left, spare } = c.receivedAt ? await spareLevels(campaignId) : { left: new Map<string, number>(), spare: new Map<string, number>() };
  return {
    campaign: { id: c.id, code: c.code, name: c.name, status: c.status, receivedAt: c.receivedAt },
    items: c.items,
    isHc: isUniformHc(actor),
    /** Đơn vị thư ký đề nghị được (đơn vị của mình trong kế hoạch). */
    myUnits: owned.map((u) => ({ id: u.id, name: u.name })),
    /** P.HC: mọi đơn vị trong kế hoạch, để chọn tay khi người nhận ngoài Workday. */
    units: hc ? units.map((u) => ({ id: u.id, name: u.name, secretaryName: u.secretaryName })) : [],
    spare: Object.fromEntries(spare),
    left: Object.fromEntries(left),
    rows: rows.map((r) => ({
      ...r,
      itemName: c.items.find((i) => i.id === r.itemId)?.name ?? "",
      receipts: files.filter((f) => f.specialId === r.id).map(({ specialId: _s, ...f }) => f),
      canConfirm: r.status === SPECIAL_STATUS.SENT && (r.delivery === "HC" ? isUniformHc(actor) : isUniformHc(actor) || (!!r.secretaryUserId && mine(actor).includes(r.secretaryUserId)) || (!!r.unitId && ownedIds.has(r.unitId))),
      canWithdraw: r.status === SPECIAL_STATUS.REQUESTED && !isUniformHc(actor) && (mine(actor).includes(r.requestedById) || (!!r.unitId && ownedIds.has(r.unitId))),
    })),
  };
}

/** P.HC chọn người nhận ⇒ gợi ý đơn vị + thư ký sẽ nhận hàng. */
export async function suggestRoute(campaignId: string, employeeKey: string, actor: UniformActor) {
  if (!isUniformHc(actor)) throw new AppError("Chỉ Hành chính làm được thao tác này", 403);
  const p = await resolvePerson(employeeKey, "");
  const unit = await campaignUnitOf(campaignId, p);
  if (unit) {
    const sec = unit.secretaryUserId ? [{ id: unit.secretaryUserId, name: unit.secretaryName ?? "", email: unit.secretaryEmail ?? "" }] : [];
    return { inCampaign: true, unitId: unit.id, unitName: unit.name, dept: p.employeeDept, secretaries: sec };
  }
  const sec = p.employeeKey ? await secretariesCovering([p.employeeKey]) : [];
  return { inCampaign: false, unitId: null, unitName: p.employeeDept, dept: p.employeeDept, secretaries: sec.map((s) => ({ id: s.id, name: s.name, email: s.email })) };
}

// ─── Ghi ─────────────────────────────────────────────────────────────────────

interface CreateInput {
  employeeKey?: string | null; employeeName?: string | null; itemId: string; form?: string; size?: string; qty?: number; reason: string;
  /** Thư ký: đơn vị của mình. P.HC: đơn vị trong kế hoạch (tuỳ chọn, người ngoài Workday). */
  unitId?: string | null;
  /** P.HC: SITE (qua thư ký) | HC (nhận tại P.HC). */
  delivery?: string;
  /** P.HC + SITE: thư ký nhận hàng (email) — mặc định thư ký gợi ý. */
  secretaryEmail?: string | null;
}

export async function createSpecial(campaignId: string, input: CreateInput, actor: UniformActor) {
  const c = await loadCampaign(campaignId);
  if (!c.receivedAt) throw new AppError("Hàng của kế hoạch chưa về — chưa có tồn để cấp", 400);
  const hc = isUniformHc(actor);
  const { item, form, size } = checkItem(c, input.itemId, clip(input.form, 4), clip(input.size, 12));
  const qty = Math.max(1, Math.min(10, Math.floor(Number(input.qty) || 1)));
  const reason = clip(input.reason, 300);
  if (!reason) throw new AppError("Ghi lý do / người duyệt (vd: Theo chỉ đạo TGĐ)", 400);
  const p = await resolvePerson(input.employeeKey, input.employeeName);
  const me = await userName(prisma, actor.userId);
  const base = {
    campaignId, employeeKey: p.employeeKey, employeeCode: p.employeeCode, employeeName: p.employeeName, employeeDept: p.employeeDept,
    itemId: item.id, form, size, qty, reason, requestedById: actor.userId, requestedByName: me,
  };

  // Thư ký: chỉ đơn vị của mình trong kế hoạch ⇒ chờ P.HC duyệt.
  if (!hc) {
    const unit = await prisma.uniformCampaignUnit.findFirst({ where: { id: clip(input.unitId, 40), campaignId } });
    if (!unit || !ownsUnit(actor, unit)) throw new AppError("Chọn đơn vị của bạn trong kế hoạch này", 403);
    const me2 = await prisma.user.findUnique({ where: { id: actor.userId }, select: { email: true } });
    const s = await prisma.$transaction(async (tx) => tx.uniformCampaignSpecial.create({
      data: { ...base, code: await nextSpecialCode(tx), status: SPECIAL_STATUS.REQUESTED, source: "SECRETARY", delivery: "SITE", unitId: unit.id, unitName: unit.name, secretaryUserId: actor.userId, secretaryName: me, secretaryEmail: me2?.email ?? unit.secretaryEmail },
    }));
    notifySpecialRequested(campaignId, s.id).catch(() => undefined);
    return { id: s.id, code: s.code };
  }

  // P.HC tự tạo ⇒ xuất luôn.
  const delivery = input.delivery === "HC" ? "HC" : "SITE";
  let unitId: string | null = null, unitName: string | null = null;
  let sec: { id: string; name: string; email: string } | null = null;
  if (delivery === "SITE") {
    const picked = input.unitId ? await prisma.uniformCampaignUnit.findFirst({ where: { id: clip(input.unitId, 40), campaignId } }) : await campaignUnitOf(campaignId, p);
    unitId = picked?.id ?? null;
    unitName = picked?.name ?? p.employeeDept;
    const email = clip(input.secretaryEmail, 160).toLowerCase();
    if (email) {
      const u = await prisma.user.findFirst({ where: { email: { equals: email, mode: "insensitive" } }, select: { id: true, name: true, email: true } });
      if (!u) throw new AppError(`${email} chưa có tài khoản trên app — chọn thư ký khác`, 400);
      sec = { id: u.id, name: u.name ?? email, email: u.email };
    } else if (picked?.secretaryUserId) {
      sec = { id: picked.secretaryUserId, name: picked.secretaryName ?? "", email: picked.secretaryEmail ?? "" };
    } else if (p.employeeKey) {
      const list = await secretariesCovering([p.employeeKey]);
      if (list[0]) sec = { id: list[0].id, name: list[0].name, email: list[0].email };
    }
    if (!sec) throw new AppError("Chưa tìm được thư ký nhận hàng — chọn thư ký, hoặc chọn Nhận trực tiếp tại P.HC", 400);
  }
  const s = await prisma.$transaction(async (tx) => {
    await assertSpare(tx, campaignId, key(item.id, form, size), qty);
    const code = await nextSpecialCode(tx);
    const doc = await createDoc(tx, campaignId, actor, {
      type: "STOCK_OUT", reason: "SPECIAL", status: "SENT", unitId, unitName: delivery === "HC" ? "Nhận tại P.HC" : unitName, recipient: p.employeeName,
      note: `${code} · ${reason}`, lines: [{ itemId: item.id, form, size, qty: -qty, employeeKey: p.employeeKey, employeeName: p.employeeName }],
    });
    return tx.uniformCampaignSpecial.create({
      data: {
        ...base, code, status: SPECIAL_STATUS.SENT, source: "HC", delivery, unitId, unitName,
        secretaryUserId: sec?.id ?? null, secretaryName: sec?.name ?? null, secretaryEmail: sec?.email ?? null,
        decidedAt: new Date(), decidedById: actor.userId, decidedByName: me, docId: doc.id, docCode: doc.code,
      },
    });
  });
  if (delivery === "SITE") notifySpecialSent(campaignId, s.id).catch(() => undefined);
  return { id: s.id, code: s.code };
}

async function loadSpecial(campaignId: string, sid: string) {
  const s = await prisma.uniformCampaignSpecial.findFirst({ where: { id: sid, campaignId } });
  if (!s) throw new AppError("Không tìm thấy lượt cấp đặc biệt", 404);
  return s;
}

/** P.HC duyệt đề nghị của thư ký — được đổi form/size (size đề nghị đã hết). */
export async function approveSpecial(campaignId: string, sid: string, input: { form?: string; size?: string; qty?: number }, actor: UniformActor) {
  if (!isUniformHc(actor)) throw new AppError("Chỉ Hành chính làm được thao tác này", 403);
  const c = await loadCampaign(campaignId);
  const s = await loadSpecial(campaignId, sid);
  if (s.status !== SPECIAL_STATUS.REQUESTED) throw new AppError("Đề nghị này đã được xử lý", 400);
  const { item, form, size } = checkItem(c, s.itemId, clip(input.form ?? s.form, 4), clip(input.size ?? s.size, 12));
  const qty = Math.max(1, Math.min(10, Math.floor(Number(input.qty ?? s.qty) || 1)));
  const me = await userName(prisma, actor.userId);
  await prisma.$transaction(async (tx) => {
    // Khoá lạc quan: hai P.HC bấm cùng lúc ⇒ người sau báo "đã xử lý".
    const n = await tx.uniformCampaignSpecial.updateMany({ where: { id: sid, status: SPECIAL_STATUS.REQUESTED }, data: { status: SPECIAL_STATUS.SENT } });
    if (!n.count) throw new AppError("Đề nghị này đã được xử lý", 400);
    await assertSpare(tx, campaignId, key(item.id, form, size), qty);
    const doc = await createDoc(tx, campaignId, actor, {
      type: "STOCK_OUT", reason: "SPECIAL", status: "SENT", unitId: s.unitId, unitName: s.unitName, recipient: s.employeeName,
      note: `${s.code} · ${s.reason}`, lines: [{ itemId: item.id, form, size, qty: -qty, employeeKey: s.employeeKey, employeeName: s.employeeName }],
    });
    const changed = form !== s.form || size !== s.size;
    await tx.uniformCampaignSpecial.update({
      where: { id: sid },
      data: {
        form, size, qty, requestedSize: changed ? [s.form === "NAM" ? "Nam" : s.form === "NU" ? "Nữ" : "", s.size].filter(Boolean).join(" ") : null,
        decidedAt: new Date(), decidedById: actor.userId, decidedByName: me, docId: doc.id, docCode: doc.code,
      },
    });
  });
  notifySpecialSent(campaignId, sid).catch(() => undefined);
  return { ok: true };
}

export async function rejectSpecial(campaignId: string, sid: string, reason: string, actor: UniformActor) {
  if (!isUniformHc(actor)) throw new AppError("Chỉ Hành chính làm được thao tác này", 403);
  const why = clip(reason, 300);
  if (!why) throw new AppError("Ghi lý do từ chối", 400);
  const me = await userName(prisma, actor.userId);
  const n = await prisma.uniformCampaignSpecial.updateMany({
    where: { id: sid, campaignId, status: SPECIAL_STATUS.REQUESTED },
    data: { status: SPECIAL_STATUS.REJECTED, decisionNote: why, decidedAt: new Date(), decidedById: actor.userId, decidedByName: me },
  });
  if (!n.count) throw new AppError("Đề nghị này đã được xử lý", 400);
  notifySpecialRejected(campaignId, sid).catch(() => undefined);
  return { ok: true };
}

/** Thư ký rút đề nghị khi P.HC chưa xử lý. */
export async function withdrawSpecial(campaignId: string, sid: string, actor: UniformActor) {
  const s = await loadSpecial(campaignId, sid);
  const unit = s.unitId ? await prisma.uniformCampaignUnit.findFirst({ where: { id: s.unitId } }) : null;
  if (!mine(actor).includes(s.requestedById) && !(unit && ownsUnit(actor, unit))) throw new AppError("Bạn không rút được đề nghị này", 403);
  const n = await prisma.uniformCampaignSpecial.updateMany({ where: { id: sid, status: SPECIAL_STATUS.REQUESTED }, data: { status: SPECIAL_STATUS.WITHDRAWN, decidedAt: new Date(), decidedByName: await userName(prisma, actor.userId) } });
  if (!n.count) throw new AppError("P.HC đã xử lý đề nghị này — không rút được", 400);
  return { ok: true };
}

/** P.HC huỷ lượt đã xuất nhưng chưa nhận ⇒ áo cộng lại vào tồn. */
export async function cancelSpecial(campaignId: string, sid: string, reason: string, actor: UniformActor) {
  if (!isUniformHc(actor)) throw new AppError("Chỉ Hành chính làm được thao tác này", 403);
  const why = clip(reason, 300);
  if (!why) throw new AppError("Ghi lý do huỷ", 400);
  const s = await loadSpecial(campaignId, sid);
  if (s.status !== SPECIAL_STATUS.SENT) throw new AppError("Chỉ huỷ được lượt đang gửi, chưa xác nhận nhận", 400);
  const me = await userName(prisma, actor.userId);
  await prisma.$transaction(async (tx) => {
    await tx.uniformCampaignSpecial.update({ where: { id: sid }, data: { status: SPECIAL_STATUS.CANCELLED, decisionNote: why, decidedAt: new Date(), decidedById: actor.userId, decidedByName: me } });
    if (s.docId) await tx.uniformCampaignDoc.update({ where: { id: s.docId }, data: { status: "CANCELLED" } });
    await tx.uniformCampaignEvent.create({ data: { campaignId, unitId: s.unitId, type: "DOC_CANCEL", actorId: actor.userId, actorName: me, note: s.docCode ?? s.code, data: { reason: `Huỷ cấp đặc biệt ${s.code}: ${why}` } } });
  });
  if (s.delivery === "SITE") notifySpecialCancelled(campaignId, sid).catch(() => undefined);
  return { ok: true };
}

/** Ai được tải ảnh / xác nhận: thư ký nhận hàng (hoặc đồng thư ký đơn vị) · P.HC. Nhận tại P.HC ⇒ chỉ P.HC. */
export async function assertCanConfirm(campaignId: string, sid: string, actor: UniformActor) {
  const s = await loadSpecial(campaignId, sid);
  if (isUniformHc(actor)) return s;
  if (s.delivery === "HC") throw new AppError("Lượt này nhận tại P.HC — P.HC xác nhận", 403);
  const unit = s.unitId ? await prisma.uniformCampaignUnit.findFirst({ where: { id: s.unitId } }) : null;
  if ((s.secretaryUserId && mine(actor).includes(s.secretaryUserId)) || (unit && ownsUnit(actor, unit))) return s;
  throw new AppError("Lượt cấp này không thuộc phạm vi của bạn", 403);
}

export async function confirmSpecial(campaignId: string, sid: string, actor: UniformActor) {
  const s = await assertCanConfirm(campaignId, sid, actor);
  if (s.status !== SPECIAL_STATUS.SENT) throw new AppError(s.status === SPECIAL_STATUS.RECEIVED ? "Đã xác nhận nhận rồi" : "Lượt này chưa được gửi", 400);
  if (!(await prisma.uniformCampaignFile.count({ where: { campaignId, specialId: sid, kind: "SPECIAL_RECEIPT" } })))
    throw new AppError("Chụp hoặc tải ảnh chứng từ ký nhận trước khi xác nhận", 400);
  const me = await userName(prisma, actor.userId);
  await prisma.$transaction(async (tx) => {
    const n = await tx.uniformCampaignSpecial.updateMany({ where: { id: sid, status: SPECIAL_STATUS.SENT }, data: { status: SPECIAL_STATUS.RECEIVED, receivedAt: new Date(), receivedById: actor.userId, receivedByName: me } });
    if (!n.count) throw new AppError("Đã xác nhận nhận rồi", 400);
    if (s.docId) await tx.uniformCampaignDoc.update({ where: { id: s.docId }, data: { status: "RECEIVED", doneAt: new Date(), doneById: actor.userId, doneByName: me } });
  });
  if (s.delivery === "SITE" && !isUniformHc(actor)) notifySpecialReceived(campaignId, sid).catch(() => undefined);
  return { ok: true };
}

/** Việc cần làm (trang Đồng phục): P.HC = đề nghị chờ duyệt; thư ký = lượt đang gửi chờ mình xác nhận. */
export async function specialTodo(actor: UniformActor) {
  const where: Prisma.UniformCampaignSpecialWhereInput = isUniformHc(actor)
    ? { status: SPECIAL_STATUS.REQUESTED }
    : canViewAsHc(actor) ? { id: "__none__" } : { status: SPECIAL_STATUS.SENT, delivery: "SITE", secretaryUserId: { in: mine(actor) } };
  const rows = await prisma.uniformCampaignSpecial.findMany({ where, select: { campaignId: true }, orderBy: { createdAt: "asc" } });
  // Chỉ dẫn thẳng vào một kế hoạch khi mọi việc nằm trong đúng kế hoạch đó; nhiều kế hoạch ⇒ về danh sách (có nhãn từng dòng).
  const ids = new Set(rows.map((r) => r.campaignId));
  return { count: rows.length, campaignId: ids.size === 1 ? rows[0].campaignId : null };
}

/** Cổng route: thư ký được gán nhận một lượt cấp đặc biệt dù không có đơn vị trong kế hoạch. */
export async function isSpecialSecretary(actor: UniformActor) {
  return (await prisma.uniformCampaignSpecial.count({ where: { secretaryUserId: { in: mine(actor) } } })) > 0;
}
