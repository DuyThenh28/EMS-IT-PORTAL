/**
 * RÀ SOÁT DANH SÁCH CHIẾN DỊCH (Thy + HC 09/11/2026).
 *
 * Sau khi thư ký đã gửi size và HC khoá sổ, trước khi gửi hàng về đơn vị (thường cách cả tháng), HC mở
 * "rà soát" để đối chiếu lại với Workday. Mỗi lần mở → chốt là MỘT đợt (UniformCampaignReview), ghi lịch sử.
 *
 *   · Nghỉ việc (Workday có ngày nghỉ, KỂ CẢ ngày trong tương lai) ⇒ không cấp: dòng size giữ lại nhưng
 *     declined = "Nghỉ việc từ dd/mm/yyyy (Workday)" ⇒ mọi chỗ đếm (đặt NCC, gửi hàng, Excel) tự trừ.
 *   · Chuyển đơn vị (đơn vị Workday hiện tại thuộc đơn vị KHÁC của chiến dịch) ⇒ chuyển dòng size sang đơn vị
 *     mới, GIỮ size; đơn vị cũ thấy ghi chú "đã chuyển sang …" (sự kiện REVIEW_MOVE_OUT).
 *   · Chuyển ra ngoài phạm vi chiến dịch ⇒ không cấp, ghi chú nơi chuyển đến.
 *   · Thư ký tự báo người Workday chưa cập nhật (reviewFlag MANUAL) rồi bấm "Xác nhận đã rà soát" + địa chỉ.
 * Đơn vị đã gửi hàng thì không đụng tới.
 */
import { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { AppError } from "../lib/app-error";
import { isUniformHc, type UniformActor } from "../lib/uniform-authz";
import { CAMPAIGN_STATUS } from "../lib/uniform-campaign";
import { notifyReviewOpened, notifyReviewUpdated } from "../lib/uniform-campaign-notify";
import { ownsUnit, parseDelivery } from "./uniform-campaign.service";
import { projectKeyOf } from "../lib/uniform-project";

type Tx = Prisma.TransactionClient;
type Unit = { id: string; name: string; orgIds: string[]; deptNames: string[]; shipStatus: string | null; status: string };
/** Đơn vị được rà soát: HC đã chốt, chưa gửi hàng (Thy 10/11/2026 — đơn vị đang đăng ký vẫn sửa bình thường, chỉ thấy nhãn). */
const REVIEWABLE = { status: "APPROVED", shipStatus: null } as const;
export type ReviewChange =
  | { kind: "QUIT"; key: string; name: string; from: Unit; date: Date }
  | { kind: "MOVE"; key: string; name: string; from: Unit; to: Unit }
  | { kind: "OUT"; key: string; name: string; from: Unit; dept: string | null }
  | { kind: "RESTORE"; key: string; name: string; from: Unit };

const dmy = (d: Date) => d.toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", day: "2-digit", month: "2-digit", year: "numeric" });
const inScope = (e: { orgStructureId: string | null; department: string | null }, u: Unit) =>
  (!!e.orgStructureId && u.orgIds.includes(e.orgStructureId)) || (!!e.department && u.deptNames.includes(e.department));
const WD_FLAGS = ["QUIT", "MOVED_OUT"];

function requireHc(actor: UniformActor) {
  if (!isUniformHc(actor)) throw new AppError("Chỉ Hành chính làm được thao tác này", 403);
}
async function who(actor: UniformActor) {
  return (await prisma.user.findUnique({ where: { id: actor.userId }, select: { name: true } }))?.name ?? "";
}
async function openRound(campaignId: string) {
  return prisma.uniformCampaignReview.findFirst({ where: { campaignId, closedAt: null }, orderBy: { round: "desc" } });
}

/**
 * Dò thay đổi so với Workday hiện tại (chưa ghi gì).
 * reviewOnly = chỉ người thuộc đơn vị HC đã chốt (để ÁP khi rà soát); false = mọi đơn vị (để HIỆN NHÃN).
 */
export async function detectChanges(campaignId: string, reviewOnly = true): Promise<ReviewChange[]> {
  const units = await prisma.uniformCampaignUnit.findMany({ where: { campaignId }, select: { id: true, name: true, orgIds: true, deptNames: true, shipStatus: true, status: true } });
  const unitById = new Map(units.map((u) => [u.id, u]));
  const entries = await prisma.uniformCampaignEntry.findMany({
    where: { campaignId, employeeKey: { startsWith: "PA:" } },
    select: { unitId: true, employeeKey: true, employeeName: true, declined: true, reviewFlag: true },
  });
  const byKey = new Map<string, typeof entries>();
  for (const e of entries) byKey.set(e.employeeKey, [...(byKey.get(e.employeeKey) ?? []), e]);
  const emps = await prisma.assetEmployee.findMany({
    where: { id: { in: [...byKey.keys()].map((k) => k.slice(3)) } },
    select: { id: true, name: true, department: true, orgStructureId: true, dateQuit: true },
  });
  const empById = new Map(emps.map((e) => [e.id, e]));
  const out: ReviewChange[] = [];
  for (const [key, rows] of byKey) {
    const from = unitById.get(rows[0].unitId);
    const e = empById.get(key.slice(3));
    if (!from || !e || from.shipStatus) continue; // đã gửi hàng — không đổi nữa
    if (reviewOnly && from.status !== REVIEWABLE.status) continue; // đơn vị chưa chốt — thư ký tự sửa, chỉ hiện nhãn
    // Thư ký đã tự đánh dấu không nhận (lý do riêng / báo tay) ⇒ tôn trọng, không ghi đè.
    if (rows.some((r) => r.declined && !WD_FLAGS.includes(r.reviewFlag ?? ""))) continue;
    // Thư ký báo chuyển sang đơn vị khác (Workday chưa cập nhật) ⇒ không tự kéo về theo Workday.
    if (rows.some((r) => r.reviewFlag === "MANUAL_IN")) continue;
    const flagged = rows.find((r) => WD_FLAGS.includes(r.reviewFlag ?? ""))?.reviewFlag ?? null;
    const name = rows[0].employeeName;
    if (e.dateQuit) {
      if (flagged !== "QUIT") out.push({ kind: "QUIT", key, name, from, date: e.dateQuit });
      continue;
    }
    if (inScope(e, from)) {
      if (flagged) out.push({ kind: "RESTORE", key, name, from }); // đi làm lại / Workday sửa ⇒ cấp lại
      continue;
    }
    const to = units.find((u) => u.id !== from.id && !u.shipStatus && inScope(e, u));
    if (to) out.push({ kind: "MOVE", key, name, from, to });
    else if (flagged !== "MOVED_OUT") out.push({ kind: "OUT", key, name, from, dept: e.department });
  }
  return out;
}

/** Ghi các thay đổi + lịch sử. Trả số đơn vị bị đụng tới. */
async function applyChanges(tx: Tx, campaignId: string, changes: ReviewChange[], actor: { userId: string | null }, actorName: string, round: number) {
  const now = new Date();
  const touched = new Set<string>();
  const ev = (unitId: string, type: string, note: string, data: Record<string, unknown>) =>
    tx.uniformCampaignEvent.create({ data: { campaignId, unitId, type, actorId: actor.userId, actorName, note, data: { round, ...data } as Prisma.InputJsonValue } });
  for (const c of changes) {
    const where = { campaignId, employeeKey: c.key };
    touched.add(c.from.id);
    if (c.kind === "QUIT") {
      const why = `Nghỉ việc từ ${dmy(c.date)} (Workday)`;
      await tx.uniformCampaignEntry.updateMany({ where, data: { declined: why, reviewFlag: "QUIT", reviewNote: why } });
      await ev(c.from.id, "REVIEW_QUIT", `${c.name}: ${why}`, { employeeKey: c.key, name: c.name });
    } else if (c.kind === "OUT") {
      const why = `Chuyển sang ${c.dept ?? "đơn vị khác"} (Workday)`;
      await tx.uniformCampaignEntry.updateMany({ where, data: { declined: why, reviewFlag: "MOVED_OUT", reviewNote: why } });
      await ev(c.from.id, "REVIEW_OUT", `${c.name}: ${why}`, { employeeKey: c.key, name: c.name });
    } else if (c.kind === "MOVE") {
      touched.add(c.to.id);
      const note = `Chuyển đến từ ${c.from.name} (Workday ${dmy(now)})`;
      await tx.uniformCampaignEntry.updateMany({ where, data: { unitId: c.to.id, declined: null, reviewFlag: "MOVED_IN", reviewNote: note } });
      await ev(c.from.id, "REVIEW_MOVE_OUT", `${c.name} chuyển sang ${c.to.name}`, { employeeKey: c.key, name: c.name, toUnitId: c.to.id, toName: c.to.name });
      await ev(c.to.id, "REVIEW_MOVE_IN", `${c.name} chuyển đến từ ${c.from.name}`, { employeeKey: c.key, name: c.name, fromUnitId: c.from.id, fromName: c.from.name });
    } else {
      await tx.uniformCampaignEntry.updateMany({ where, data: { declined: null, reviewFlag: null, reviewNote: null } });
      await ev(c.from.id, "REVIEW_RESTORE", `${c.name}: Workday cho thấy vẫn làm ở đơn vị — cấp lại`, { employeeKey: c.key, name: c.name });
    }
  }
  return touched;
}

const countOf = (changes: ReviewChange[]) => ({
  quit: changes.filter((c) => c.kind === "QUIT").length,
  moved: changes.filter((c) => c.kind === "MOVE").length,
  out: changes.filter((c) => c.kind === "OUT").length,
  restored: changes.filter((c) => c.kind === "RESTORE").length,
});

/** Xem trước khi mở / khi bấm Cập nhật từ Workday: thay đổi theo từng người. */
export async function previewReview(campaignId: string, actor: UniformActor) {
  requireHc(actor);
  const changes = await detectChanges(campaignId);
  const units = await prisma.uniformCampaignUnit.count({ where: { campaignId, ...REVIEWABLE } });
  return {
    ...countOf(changes), units,
    lines: changes.map((c) => ({
      kind: c.kind, name: c.name, from: c.from.name,
      to: c.kind === "MOVE" ? c.to.name : c.kind === "OUT" ? c.dept : null,
      date: c.kind === "QUIT" ? c.date : null,
    })),
  };
}

export async function openReview(campaignId: string, input: { deadline?: string | null; note?: string | null; notify?: boolean }, actor: UniformActor) {
  requireHc(actor);
  const c = await prisma.uniformCampaign.findUnique({ where: { id: campaignId } });
  if (!c) throw new AppError("Không tìm thấy kế hoạch", 404);
  if (![CAMPAIGN_STATUS.OPEN, CAMPAIGN_STATUS.CLOSED, CAMPAIGN_STATUS.ORDERED].includes(c.status as never)) throw new AppError("Kế hoạch chưa mở đăng ký", 400);
  if (await openRound(campaignId)) throw new AppError("Đang có đợt rà soát chưa chốt", 400);
  const targets = await prisma.uniformCampaignUnit.findMany({ where: { campaignId, ...REVIEWABLE }, select: { id: true } });
  if (!targets.length) throw new AppError("Chưa có đơn vị nào P.HC đã chốt mà chưa gửi hàng", 400);
  const deadline = input.deadline && /^\d{4}-\d{2}-\d{2}$/.test(input.deadline) ? new Date(`${input.deadline}T00:00:00.000Z`) : null;
  const changes = await detectChanges(campaignId);
  const name = await who(actor);
  const r = await prisma.$transaction(async (tx) => {
    const round = (await tx.uniformCampaignReview.count({ where: { campaignId } })) + 1;
    await applyChanges(tx, campaignId, changes, actor, name, round);
    // Tính SAU khi ghi: đơn vị vừa nhận người chuyển đến cũng phải rà soát.
    const all = await tx.uniformCampaignUnit.findMany({ where: { campaignId, ...REVIEWABLE }, select: { id: true } });
    const review = await tx.uniformCampaignReview.create({
      data: {
        campaignId, round, deadline, note: input.note ? String(input.note).trim().slice(0, 1000) : null,
        openedById: actor.userId, openedByName: name, openStats: { ...countOf(changes), units: all.length } as Prisma.InputJsonValue,
      },
    });
    await tx.uniformCampaignUnit.updateMany({ where: { id: { in: all.map((t) => t.id) } }, data: { reviewStatus: "PENDING", reviewedAt: null, reviewedByName: null } });
    await tx.uniformCampaignEvent.create({ data: { campaignId, type: "REVIEW_OPEN", actorId: actor.userId, actorName: name, note: `Mở rà soát lần ${round}`, data: { round, ...countOf(changes) } } });
    return { review, units: all.length };
  });
  if (input.notify !== false) notifyReviewOpened(campaignId, r.review.id).catch(() => undefined);
  return { round: r.review.round, units: r.units, ...countOf(changes) };
}

/** (Giữ cho tương thích) — giờ hệ thống tự áp sau mỗi lượt đồng bộ Workday, HC không cần bấm. */
export async function refreshReview(campaignId: string, actor: UniformActor) {
  requireHc(actor);
  const r = await openRound(campaignId);
  if (!r) throw new AppError("Chưa mở rà soát", 400);
  return applyWorkdayToRound(campaignId, r, { userId: actor.userId }, await who(actor), true);
}

/**
 * TỰ ĐỘNG theo Workday (Thy 20/11/2026): sau mỗi lượt đồng bộ Workday, mọi đợt rà soát đang mở tự nhận thay đổi
 * (nghỉ việc, chuyển công trường, đi làm lại) — HC không phải bấm "Cập nhật từ Workday", thư ký thấy ngay.
 */
export async function autoApplyWorkdayToReviews(opts: { notify?: boolean } = {}) {
  const rounds = await prisma.uniformCampaignReview.findMany({ where: { closedAt: null }, select: { id: true, campaignId: true, round: true } });
  let changed = 0;
  for (const r of rounds) {
    const n = await applyWorkdayToRound(r.campaignId, r, { userId: null }, "Workday (tự động)", opts.notify !== false);
    changed += n.quit + n.moved + n.out + n.restored;
  }
  return { rounds: rounds.length, changed };
}

async function applyWorkdayToRound(campaignId: string, r: { id: string; round: number }, actor: { userId: string | null }, name: string, notify: boolean) {
  const changes = await detectChanges(campaignId);
  if (!changes.length) return countOf(changes);
  await prisma.$transaction(async (tx) => {
    const touched = await applyChanges(tx, campaignId, changes, actor, name, r.round);
    // Đơn vị vừa có người chuyển đến / nghỉ thêm ⇒ thư ký phải xem lại; đơn vị HC mới chốt sau khi mở ⇒ vào đợt này.
    await tx.uniformCampaignUnit.updateMany({ where: { campaignId, ...REVIEWABLE, OR: [{ id: { in: [...touched] } }, { reviewStatus: null }] }, data: { reviewStatus: "PENDING", reviewedAt: null, reviewedByName: null } });
  });
  // Báo thư ký đơn vị có thay đổi mới (Thy 10/11/2026) — mỗi đơn vị một email, liệt kê từng người.
  const perUnit = new Map<string, string[]>();
  const add = (uid: string, line: string) => perUnit.set(uid, [...(perUnit.get(uid) ?? []), line]);
  for (const c of changes) {
    if (c.kind === "QUIT") add(c.from.id, `${c.name}: nghỉ việc từ ${dmy(c.date)} — không cấp`);
    else if (c.kind === "OUT") add(c.from.id, `${c.name}: chuyển sang ${c.dept ?? "đơn vị khác"} — không cấp`);
    else if (c.kind === "RESTORE") add(c.from.id, `${c.name}: vẫn làm ở đơn vị — cấp lại`);
    else { add(c.from.id, `${c.name}: chuyển sang ${c.to.name} — size đi theo người`); add(c.to.id, `${c.name}: chuyển đến từ ${c.from.name} — đã có size`); }
  }
  if (notify) notifyReviewUpdated(campaignId, r.id, perUnit).catch(() => undefined);
  return countOf(changes);
}

export async function closeReview(campaignId: string, actor: UniformActor) {
  requireHc(actor);
  const r = await openRound(campaignId);
  if (!r) throw new AppError("Chưa mở rà soát", 400);
  const changes = await detectChanges(campaignId);
  const name = await who(actor);
  await prisma.$transaction(async (tx) => {
    await applyChanges(tx, campaignId, changes, actor, name, r.round);
    const units = await tx.uniformCampaignUnit.findMany({ where: { campaignId, reviewStatus: { not: null } }, select: { reviewStatus: true } });
    // Số NGƯỜI (không phải số dòng món) theo từng loại, tính tới lúc chốt.
    const people = async (flag: string) => (await tx.uniformCampaignEntry.findMany({ where: { campaignId, reviewFlag: flag }, distinct: ["employeeKey"], select: { employeeKey: true } })).length;
    await tx.uniformCampaignReview.update({
      where: { id: r.id },
      data: {
        closedAt: new Date(), closedById: actor.userId, closedByName: name,
        closeStats: {
          units: units.length, confirmed: units.filter((u) => u.reviewStatus === "DONE").length,
          quit: await people("QUIT"), movedIn: await people("MOVED_IN"), out: await people("MOVED_OUT"), manual: await people("MANUAL"),
          added: (await people("NEW")) + (await people("NEW_LATE")), waitNext: await people("WAIT_NEXT"),
        } as Prisma.InputJsonValue,
      },
    });
    await tx.uniformCampaignUnit.updateMany({ where: { campaignId }, data: { reviewStatus: null } });
    await tx.uniformCampaignEvent.create({ data: { campaignId, type: "REVIEW_CLOSE", actorId: actor.userId, actorName: name, note: `Chốt rà soát lần ${r.round}` } });
  });
  return { ok: true };
}

async function pendingUnit(campaignId: string, unitId: string, actor: UniformActor) {
  const unit = await prisma.uniformCampaignUnit.findFirst({ where: { id: unitId, campaignId } });
  if (!unit) throw new AppError("Không tìm thấy đơn vị", 404);
  if (!ownsUnit(actor, unit) && !isUniformHc(actor)) throw new AppError("Đơn vị này không thuộc phạm vi của bạn", 403);
  const r = await openRound(campaignId);
  if (!r || !unit.reviewStatus) throw new AppError("P.HC chưa mở rà soát cho đơn vị này", 400);
  if (unit.shipStatus) throw new AppError("Đơn vị đã nhận hàng gửi về — không rà soát nữa", 400);
  return { unit, round: r };
}

/**
 * Thư ký báo người đã nghỉ / chuyển đi mà Workday chưa cập nhật (Thy 10/11/2026):
 *   kind QUIT  ⇒ không cấp ("Nghỉ việc … (thư ký báo)")
 *   kind MOVE + toUnitId ⇒ chuyển sang đơn vị khác TRONG chiến dịch, size đi theo (reviewFlag MANUAL_IN — app KHÔNG tự kéo về
 *                theo Workday ở lần cập nhật sau); đơn vị cũ vẫn thấy dòng "Đã chuyển đi", có nút Hoàn tác
 *   kind MOVE + toName (ngoài chiến dịch) ⇒ không cấp ("Chuyển sang X (thư ký báo)")
 *   input null ⇒ bỏ báo (cấp lại).
 */
export async function markPerson(campaignId: string, unitId: string, employeeKey: string, input: { kind?: string; toUnitId?: string | null; toName?: string | null; reason?: string | null } | null, actor: UniformActor) {
  const { unit, round } = await pendingUnit(campaignId, unitId, actor);
  const rows = await prisma.uniformCampaignEntry.findMany({ where: { campaignId, unitId, employeeKey } });
  if (!rows.length) throw new AppError("Người này không có trong danh sách đơn vị", 404);
  if (rows.some((r) => WD_FLAGS.includes(r.reviewFlag ?? ""))) throw new AppError("Workday đã ghi nhận người này — không cần báo", 400);
  const person = rows[0].employeeName;
  const name = await who(actor);
  const reason = String(input?.reason ?? "").replace(/\s+/g, " ").trim().slice(0, 200);
  const ev = (tx: Tx, uid: string, type: string, note: string, data: Record<string, unknown> = {}) =>
    tx.uniformCampaignEvent.create({ data: { campaignId, unitId: uid, type, actorId: actor.userId, actorName: name, note, data: { round: round.round, employeeKey, name: person, manual: true, ...data } as Prisma.InputJsonValue } });

  if (!input) {
    await prisma.$transaction(async (tx) => {
      await tx.uniformCampaignEntry.updateMany({ where: { campaignId, unitId, employeeKey }, data: { declined: null, reviewFlag: null, reviewNote: null } });
      await ev(tx, unit.id, "REVIEW_UNMARK", `${person}: bỏ báo, vẫn cấp`);
    });
    return { ok: true };
  }
  if (input.kind === "QUIT") {
    const why = `Nghỉ việc${reason ? ` — ${reason}` : ""}`;
    await prisma.$transaction(async (tx) => {
      await tx.uniformCampaignEntry.updateMany({ where: { campaignId, unitId, employeeKey }, data: { declined: `${why} (thư ký báo)`, reviewFlag: "MANUAL", reviewNote: `${why} (thư ký báo)` } });
      await ev(tx, unit.id, "REVIEW_MARK", `${person}: ${why}`);
    });
    return { ok: true };
  }
  if (input.kind !== "MOVE") throw new AppError("Chọn Đã nghỉ việc hoặc Chuyển sang đơn vị khác", 400);
  if (input.toUnitId) {
    const to = await prisma.uniformCampaignUnit.findFirst({ where: { id: input.toUnitId, campaignId } });
    if (!to || to.id === unit.id) throw new AppError("Đơn vị chuyển đến không hợp lệ", 400);
    if (to.shipStatus) throw new AppError(`${to.name} đã nhận hàng — không chuyển vào được`, 400);
    const note = `Chuyển đến từ ${unit.name} (thư ký báo${reason ? `: ${reason}` : ""})`;
    await prisma.$transaction(async (tx) => {
      await tx.uniformCampaignEntry.updateMany({ where: { campaignId, unitId, employeeKey }, data: { unitId: to.id, declined: null, reviewFlag: "MANUAL_IN", reviewNote: note } });
      await ev(tx, unit.id, "REVIEW_MOVE_OUT", `${person} chuyển sang ${to.name} (thư ký báo)`, { toUnitId: to.id, toName: to.name, reason });
      await ev(tx, to.id, "REVIEW_MOVE_IN", `${person} chuyển đến từ ${unit.name} (thư ký báo)`, { fromUnitId: unit.id, fromName: unit.name, reason });
      // Đơn vị nhận đã HC chốt ⇒ thư ký bên đó cũng phải xem lại.
      if (to.status === "APPROVED") await tx.uniformCampaignUnit.update({ where: { id: to.id }, data: { reviewStatus: "PENDING", reviewedAt: null, reviewedByName: null } });
    });
    return { ok: true };
  }
  const toName = String(input.toName ?? "").replace(/\s+/g, " ").trim().slice(0, 120);
  if (!toName) throw new AppError("Chọn đơn vị chuyển đến, hoặc ghi tên dự án / phòng ban mới", 400);
  const why = `Chuyển sang ${toName}${reason ? ` (${reason})` : ""}`;
  await prisma.$transaction(async (tx) => {
    await tx.uniformCampaignEntry.updateMany({ where: { campaignId, unitId, employeeKey }, data: { declined: `${why} (thư ký báo)`, reviewFlag: "MANUAL", reviewNote: `${why} (thư ký báo)` } });
    await ev(tx, unit.id, "REVIEW_MARK", `${person}: ${why}`);
  });
  return { ok: true };
}

/**
 * Ô "Chuyển sang" (Thy 10/11/2026): mọi dự án công trường + phòng ban trên Workday để thư ký gõ tìm. Đơn vị nào thuộc
 * một đơn vị của chiến dịch (chưa nhận hàng) thì kèm unitId ⇒ chuyển TRONG chiến dịch (size đi theo); còn lại = ngoài chiến dịch.
 */
export async function moveTargets(campaignId: string, unitId: string, actor: UniformActor) {
  const unit = await prisma.uniformCampaignUnit.findFirst({ where: { id: unitId, campaignId } });
  if (!unit) throw new AppError("Không tìm thấy đơn vị", 404);
  if (!ownsUnit(actor, unit) && !isUniformHc(actor)) throw new AppError("Đơn vị này không thuộc phạm vi của bạn", 403);
  const [units, orgs] = await Promise.all([
    prisma.uniformCampaignUnit.findMany({ where: { campaignId, id: { not: unitId }, shipStatus: null }, select: { id: true, name: true, orgIds: true } }),
    prisma.assetOrg.findMany({ select: { id: true, name: true, dept: true } }),
  ]);
  const unitOfOrg = new Map<string, { id: string; name: string }>();
  for (const u of units) for (const o of u.orgIds) unitOfOrg.set(o, u);
  const title = (s: string) => s.toLowerCase().replace(/(^|\s|\()\p{L}/gu, (m) => m.toUpperCase());
  const groups = new Map<string, { label: string; kind: "SITE" | "BO"; unit: { id: string; name: string } | null }>();
  for (const o of orgs) {
    if (!o.name || o.name === "(chưa rõ)") continue;
    let key: string, label: string;
    if (o.dept) { key = `BO:${o.name.split("|")[0]}`; label = o.name.split("|")[0]; }
    else {
      const pk = projectKeyOf(o.name);
      if (!pk) continue;
      const [co, prj] = pk.split("|");
      key = `PRJ:${pk}`; label = `Dự án ${title(prj ?? co)} · ${co}`;
    }
    const g = groups.get(key) ?? { label, kind: o.dept ? "BO" as const : "SITE" as const, unit: null };
    g.unit ??= unitOfOrg.get(o.id) ?? null;
    groups.set(key, g);
  }
  const out = [
    ...units.map((u) => ({ label: u.name, kind: "UNIT" as const, unitId: u.id })),
    ...[...groups.values()].filter((g) => !g.unit).map((g) => ({ label: g.label, kind: g.kind, unitId: null as string | null })),
  ];
  return out.sort((a, b) => (a.unitId ? 0 : 1) - (b.unitId ? 0 : 1) || a.label.localeCompare(b.label, "vi"));
}

/** Hoàn tác "chuyển sang đơn vị khác" do thư ký báo nhầm: đưa người đó (kèm size) về lại đơn vị cũ. */
export async function undoManualMove(campaignId: string, unitId: string, employeeKey: string, actor: UniformActor) {
  const { unit, round } = await pendingUnit(campaignId, unitId, actor);
  const rows = await prisma.uniformCampaignEntry.findMany({ where: { campaignId, employeeKey, reviewFlag: "MANUAL_IN" }, include: { unit: true } });
  if (!rows.length || rows[0].unitId === unit.id) throw new AppError("Không có chuyển đơn vị nào để hoàn tác", 400);
  if (rows[0].unit.shipStatus) throw new AppError("Đơn vị kia đã nhận hàng — không hoàn tác được", 400);
  const name = await who(actor);
  await prisma.$transaction(async (tx) => {
    await tx.uniformCampaignEntry.updateMany({ where: { campaignId, employeeKey }, data: { unitId: unit.id, reviewFlag: null, reviewNote: null } });
    // Bỏ dòng "Đã chuyển đi" ở đơn vị này: xoá sự kiện chuyển của chính lần báo này.
    await tx.uniformCampaignEvent.deleteMany({ where: { campaignId, type: { in: ["REVIEW_MOVE_OUT", "REVIEW_MOVE_IN"] }, data: { path: ["employeeKey"], equals: employeeKey } } });
    await tx.uniformCampaignEvent.create({ data: { campaignId, unitId: unit.id, type: "REVIEW_UNMOVE", actorId: actor.userId, actorName: name, note: `${rows[0].employeeName}: hoàn tác chuyển sang ${rows[0].unit.name}`, data: { round: round.round, employeeKey } } });
  });
  return { ok: true };
}

/**
 * HC: người mới thêm SAU khi đặt NCC mà tồn dư không đủ ⇒ "Chờ đợt sau" (không cấp lần này, giữ size để đợt sau);
 * wait=false ⇒ cấp lại từ tồn. Làm được khi đơn vị chưa gửi hàng (Thy 09/11/2026).
 */
export async function setWaitNext(campaignId: string, unitId: string, employeeKey: string, wait: boolean, actor: UniformActor) {
  requireHc(actor);
  const unit = await prisma.uniformCampaignUnit.findFirst({ where: { id: unitId, campaignId } });
  if (!unit) throw new AppError("Không tìm thấy đơn vị", 404);
  if (unit.shipStatus) throw new AppError("Đơn vị đã gửi hàng", 400);
  const rows = await prisma.uniformCampaignEntry.findMany({ where: { campaignId, unitId, employeeKey } });
  if (!rows.length || !rows.every((r) => r.reviewFlag === "NEW_LATE" || r.reviewFlag === "WAIT_NEXT")) throw new AppError("Chỉ áp dụng cho người mới thêm sau khi đặt NCC", 400);
  const name = await who(actor);
  await prisma.$transaction(async (tx) => {
    await tx.uniformCampaignEntry.updateMany({
      where: { campaignId, unitId, employeeKey },
      data: wait
        ? { declined: "Chờ đợt sau — tồn kế hoạch không đủ", reviewFlag: "WAIT_NEXT", reviewNote: "Chờ đợt sau — tồn kế hoạch không đủ" }
        : { declined: null, reviewFlag: "NEW_LATE", reviewNote: "Mới vào sau khi đặt NCC — lấy từ tồn kế hoạch" },
    });
    await tx.uniformCampaignEvent.create({ data: { campaignId, unitId, type: wait ? "REVIEW_WAIT" : "REVIEW_UNWAIT", actorId: actor.userId, actorName: name, note: `${rows[0].employeeName}: ${wait ? "chờ đợt sau" : "cấp từ tồn"}`, data: { employeeKey } } });
  });
  return { ok: true };
}

/** Thư ký xác nhận đã rà soát + địa chỉ giao nhận mới nhất. */
export async function confirmUnitReview(campaignId: string, unitId: string, delivery: unknown, actor: UniformActor) {
  const { unit, round } = await pendingUnit(campaignId, unitId, actor);
  const fields = parseDelivery(delivery);
  const name = await who(actor);
  await prisma.$transaction(async (tx) => {
    await tx.uniformCampaignUnit.update({ where: { id: unit.id }, data: { reviewStatus: "DONE", reviewedAt: new Date(), reviewedByName: name, ...fields } });
    await tx.uniformCampaignEvent.create({ data: { campaignId, unitId: unit.id, type: "REVIEW_CONFIRM", actorId: actor.userId, actorName: name, note: `Xác nhận đã rà soát lần ${round.round}`, data: { round: round.round, address: fields.deliveryAddress, receiver: `${fields.deliveryName} · ${fields.deliveryPhone}` } } });
  });
  return { ok: true };
}

/** Nhãn Workday (CHỈ ĐỂ BIẾT, chưa đổi số — Thy 10/11/2026): theo người, và đếm theo đơn vị cho Theo dõi đăng ký. */
export async function workdayLabels(campaignId: string) {
  const changes = await detectChanges(campaignId, false);
  const byKey = new Map<string, { kind: string; text: string }>();
  const byUnit = new Map<string, { quit: number; moved: number }>();
  for (const c of changes) {
    if (c.kind === "RESTORE") continue;
    const text = c.kind === "QUIT" ? `Nghỉ việc từ ${dmy(c.date)} (Workday)` : c.kind === "MOVE" ? `Đã chuyển sang ${c.to.name} (Workday)` : `Đã chuyển sang ${c.dept ?? "đơn vị khác"} (Workday)`;
    byKey.set(`${c.from.id}|${c.key}`, { kind: c.kind, text });
    const n = byUnit.get(c.from.id) ?? { quit: 0, moved: 0 };
    if (c.kind === "QUIT") n.quit++; else n.moved++;
    byUnit.set(c.from.id, n);
  }
  return { byKey, byUnit };
}

/** Phần rà soát trên màn đơn vị: đợt đang mở + người đã chuyển đi (để đơn vị cũ thấy ghi chú). */
export async function unitReviewInfo(campaignId: string, unitId: string) {
  const [r, last, movedOut] = await Promise.all([
    openRound(campaignId),
    prisma.uniformCampaignReview.findFirst({ where: { campaignId }, orderBy: { round: "desc" }, select: { round: true, closedAt: true } }),
    prisma.uniformCampaignEvent.findMany({ where: { campaignId, unitId, type: "REVIEW_MOVE_OUT" }, orderBy: { createdAt: "desc" }, select: { note: true, data: true, createdAt: true } }),
  ]);
  return {
    review: r ? { round: r.round, deadline: r.deadline, note: r.note } : null,
    /** Lần rà soát gần nhất (kể cả đã chốt) — để bảng So sánh rà soát vẫn hiện sau khi P.HC chốt (Thy 21/11/2026). */
    lastReview: last ? { round: last.round, closedAt: last.closedAt } : null,
    movedOut: movedOut.map((e) => {
      const d = (e.data ?? {}) as { name?: string; toName?: string };
      return { name: d.name ?? e.note ?? "", toName: d.toName ?? "", at: e.createdAt };
    }),
  };
}

/** Lịch sử các đợt rà soát của chiến dịch. */
export async function listReviews(campaignId: string) {
  return prisma.uniformCampaignReview.findMany({ where: { campaignId }, orderBy: { round: "desc" } });
}

/** Excel "Danh sách sau rà soát": mọi người kể cả người không cấp, cột Tình trạng để HC lọc. */
export async function reviewExport(campaignId: string, actor: UniformActor) {
  requireHc(actor);
  const c = await prisma.uniformCampaign.findUnique({ where: { id: campaignId }, include: { items: { orderBy: { sortOrder: "asc" } } } });
  if (!c) throw new AppError("Không tìm thấy kế hoạch", 404);
  const units = await prisma.uniformCampaignUnit.findMany({ where: { campaignId }, orderBy: [{ kind: "desc" }, { name: "asc" }] });
  const entries = await prisma.uniformCampaignEntry.findMany({ where: { campaignId }, orderBy: { employeeName: "asc" } });
  const round = await prisma.uniformCampaignReview.findFirst({ where: { campaignId }, orderBy: { round: "desc" } });
  const people: { unit: (typeof units)[number]; key: string; code: string | null; name: string; rows: typeof entries }[] = [];
  for (const u of units) {
    const byKey = new Map<string, typeof entries>();
    for (const e of entries.filter((x) => x.unitId === u.id)) byKey.set(e.employeeKey, [...(byKey.get(e.employeeKey) ?? []), e]);
    for (const [key, rows] of byKey) people.push({ unit: u, key, code: rows[0].employeeCode, name: rows[0].employeeName, rows });
  }
  // Chuyển trong chiến dịch: dòng size đã sang đơn vị mới ⇒ đơn vị cũ chỉ còn sự kiện. Đếm từ sự kiện để dựng lại
  // "số ban đầu" của từng đơn vị (Hoàn tác xoá cặp sự kiện nên số vẫn khớp).
  const moves = await prisma.uniformCampaignEvent.groupBy({
    by: ["unitId", "type"], where: { campaignId, type: { in: ["REVIEW_MOVE_OUT", "REVIEW_MOVE_IN"] } }, _count: { _all: true },
  });
  const moveCount = (unitId: string, type: string) => moves.find((m) => m.unitId === unitId && m.type === type)?._count._all ?? 0;
  const unitMoves = new Map(units.map((u) => [u.id, { out: moveCount(u.id, "REVIEW_MOVE_OUT"), in: moveCount(u.id, "REVIEW_MOVE_IN") }]));
  return { campaign: c, items: c.items, people, round, units, unitMoves };
}
