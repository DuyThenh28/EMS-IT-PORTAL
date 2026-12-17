/**
 * CHIẾN DỊCH ĐỒNG PHỤC — đợt 2–3: nhận hàng NCC, phân bổ về đơn vị, thư ký xác nhận nhận hàng,
 * TỒN CHIẾN DỊCH (nhập thêm, xuất từ tồn, phiếu trả của thư ký), lịch sử (Thy 03–04/11/2026).
 *
 * Tồn chiến dịch KHÔNG vào kho đồng phục thường, không tính định mức. Mọi biến động là một phiếu
 * (UniformCampaignDoc) có mã tự sinh; số tồn = tổng dòng phiếu còn hiệu lực (stockEffect).
 */
import { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { AppError } from "../lib/app-error";
import { canViewAsHc, isUniformHc, type UniformActor } from "../lib/uniform-authz";
import { CAMPAIGN_STATUS, DOC_PREFIX, UNIT_STATUS, docCode, formsOf, genderMismatchNote, qtyOf, stockBucket, stockEffect, tally } from "../lib/uniform-campaign";
import { notifyShipped, notifyShipIssue, notifyShipReceived, notifyReturnCreated, notifyReturnHandled, notifyStockOut } from "../lib/uniform-campaign-notify";
import { getProfilesByKeys, loadAliasMap } from "./uniform-employee.service";

type Tx = Prisma.TransactionClient;
export const key = (itemId: string, form: string | null, size: string | null) => `${itemId}|${form ?? ""}|${size ?? ""}`;

function requireHc(actor: UniformActor) {
  if (!isUniformHc(actor)) throw new AppError("Chỉ Hành chính làm được thao tác này", 403);
}
const ownsUnit = (actor: UniformActor, u: { secretaryUserId: string | null; coSecretaryIds?: string[] }) =>
  [u.secretaryUserId, ...(u.coSecretaryIds ?? [])].some((id) => !!id && (id === actor.userId || (actor.peerUserIds ?? []).includes(id)));

async function nameOf(db: Tx | typeof prisma, userId: string) {
  return (await db.user.findUnique({ where: { id: userId }, select: { name: true } }))?.name ?? "";
}

export async function nextCode(tx: Tx, prefix: string) {
  const now = new Date();
  const head = docCode(prefix, now, 0).slice(0, prefix.length + 8); // "CDN-261217-"
  const last = await tx.uniformCampaignDoc.findFirst({ where: { code: { startsWith: head } }, orderBy: { code: "desc" }, select: { code: true } });
  return docCode(prefix, now, last ? Number(last.code.slice(head.length)) + 1 : 1);
}

async function loadCampaign(id: string) {
  const c = await prisma.uniformCampaign.findUnique({ where: { id }, include: { items: { orderBy: { sortOrder: "asc" } } } });
  if (!c) throw new AppError("Không tìm thấy kế hoạch", 404);
  return c;
}

/** Tồn hiện tại theo khoá món|form|size + chia cột (dư sau phân bổ / nhập thêm / trả về / đã xuất). */
export async function stockLevels(campaignId: string, db: Tx | typeof prisma = prisma) {
  const docs = await db.uniformCampaignDoc.findMany({ where: { campaignId }, include: { lines: true } });
  const left = new Map<string, number>();
  const parts = new Map<string, { base: number; in: number; back: number; out: number }>();
  for (const d of docs) for (const l of d.lines) {
    const k = key(l.itemId, l.form, l.size);
    const eff = stockEffect(d, l);
    left.set(k, (left.get(k) ?? 0) + eff);
    const p = parts.get(k) ?? { base: 0, in: 0, back: 0, out: 0 };
    const b = stockBucket(d, l);
    if (b === "out") p.out += -eff; else p[b] += eff;
    parts.set(k, p);
  }
  return { left, parts, docs };
}

export async function createDoc(tx: Tx, campaignId: string, actor: UniformActor, data: {
  type: string; reason?: string | null; status?: string; unitId?: string | null; unitName?: string | null; recipient?: string | null;
  omCode?: string | null; externalNo?: string | null; note?: string | null;
  lines: { itemId: string; form: string | null; size: string | null; qty: number; pending?: boolean; employeeKey?: string | null; employeeName?: string | null; reason?: string | null }[];
}) {
  const lines = data.lines.filter((l) => l.qty !== 0);
  if (lines.length === 0) throw new AppError("Phiếu không có dòng nào", 400);
  return tx.uniformCampaignDoc.create({
    data: {
      campaignId, code: await nextCode(tx, DOC_PREFIX[data.type]), type: data.type, reason: data.reason ?? null, status: data.status ?? "DONE",
      unitId: data.unitId ?? null, unitName: data.unitName ?? null, recipient: data.recipient ?? null, omCode: data.omCode ?? null,
      externalNo: data.externalNo ?? null, note: data.note ?? null, createdById: actor.userId, createdByName: await nameOf(tx, actor.userId),
      lines: { create: lines.map((l) => ({ itemId: l.itemId, form: l.form ?? "", size: l.size ?? "", qty: l.qty, pending: !!l.pending, employeeKey: l.employeeKey ?? null, employeeName: l.employeeName ?? null, reason: l.reason ?? null })) },
    },
  });
}

export async function assertStock(tx: Tx, campaignId: string, need: Map<string, number>, itemName: (id: string) => string) {
  const { left } = await stockLevels(campaignId, tx);
  for (const [k, n] of need) {
    if (n <= 0) continue;
    const have = left.get(k) ?? 0;
    if (have < n) {
      const [itemId, form, size] = k.split("|");
      throw new AppError(`Tồn không đủ ${itemName(itemId)} ${form === "NAM" ? "nam" : form === "NU" ? "nữ" : ""} ${size}: còn ${have}, cần ${n}`.replace(/\s+/g, " "), 400);
    }
  }
}

// ─── Nhận hàng từ NCC + phân bổ ──────────────────────────────────────────────

/** Màn "Nhận hàng & phân bổ" (HC): số đặt, số thực nhận, tồn, từng đơn vị cần gửi bao nhiêu. */
export async function getShipping(campaignId: string, actor: UniformActor) {
  if (!canViewAsHc(actor)) throw new AppError("Chỉ Hành chính xem được", 403);
  const c = await loadCampaign(campaignId);
  const units = await prisma.uniformCampaignUnit.findMany({ where: { campaignId, status: { in: [UNIT_STATUS.SENT, UNIT_STATUS.APPROVED] } }, orderBy: [{ kind: "desc" }, { name: "asc" }] });
  const entries = await prisma.uniformCampaignEntry.findMany({ where: { campaignId, unitId: { in: units.map((u) => u.id) } } });
  const reserves = await prisma.uniformCampaignReserve.findMany({ where: { campaignId } });
  const ordered = tally(entries, true);
  for (const r of reserves) ordered.set(key(r.itemId, r.form, r.size), (ordered.get(key(r.itemId, r.form, r.size)) ?? 0) + r.qty);
  const { left, docs } = await stockLevels(campaignId);
  const received = new Map<string, number>();
  for (const d of docs.filter((x) => x.type === "RECEIVE")) for (const l of d.lines) received.set(key(l.itemId, l.form, l.size), (received.get(key(l.itemId, l.form, l.size)) ?? 0) + l.qty);
  const perUnit = units.map((u) => {
    const need = tally(entries.filter((e) => e.unitId === u.id), u.status === UNIT_STATUS.SENT);
    return {
      id: u.id, name: u.name, kind: u.kind, status: u.status, secretaryName: u.secretaryName, shipStatus: u.shipStatus, omCode: u.omCode,
      shippedAt: u.shippedAt, receivedAt: u.receivedAt, shipIssues: u.shipIssues,
      need: Object.fromEntries(need), total: [...need.values()].reduce((a, b) => a + b, 0),
    };
  });
  return {
    campaign: { id: c.id, code: c.code, name: c.name, status: c.status, supplierName: c.supplierName, etaDate: c.etaDate, receivedAt: c.receivedAt },
    items: c.items, ordered: Object.fromEntries(ordered), received: Object.fromEntries(received), left: Object.fromEntries(left), units: perUnit,
  };
}

export async function receiveFromSupplier(campaignId: string, rows: { itemId: string; form: string; size: string; qty: number }[], externalNo: string | null, actor: UniformActor) {
  requireHc(actor);
  const c = await loadCampaign(campaignId);
  if (c.status !== CAMPAIGN_STATUS.ORDERED) throw new AppError("Ghi nhận đặt NCC trước khi nhập hàng", 400);
  if (c.receivedAt) throw new AppError("Đã nhập số thực nhận. NCC giao bù thì dùng Nhập thêm ở Tồn kế hoạch", 400);
  const ids = new Set(c.items.map((i) => i.id));
  const lines = (rows ?? []).filter((r) => ids.has(r.itemId)).map((r) => ({ itemId: r.itemId, form: r.form ?? "", size: r.size ?? "", qty: Math.max(0, Math.floor(Number(r.qty) || 0)) }));
  await prisma.$transaction(async (tx) => {
    const doc = await createDoc(tx, campaignId, actor, { type: "RECEIVE", reason: "NCC", externalNo: externalNo?.trim() || null, note: `Nhận hàng từ ${c.supplierName ?? "NCC"}`, lines });
    await tx.uniformCampaign.update({ where: { id: campaignId }, data: { receivedAt: new Date() } });
    await tx.uniformCampaignEvent.create({ data: { campaignId, type: "RECEIVE", actorId: actor.userId, actorName: doc.createdByName, note: doc.code } });
  });
  return { ok: true };
}

/** Gửi hàng về một đơn vị (bắt buộc mã OM). Trừ tồn đúng số đã chốt. */
export async function shipUnit(campaignId: string, unitId: string, omCode: string, actor: UniformActor) {
  requireHc(actor);
  const c = await loadCampaign(campaignId);
  if (!c.receivedAt) throw new AppError("Nhập số thực nhận từ NCC trước khi gửi hàng", 400);
  const unit = await prisma.uniformCampaignUnit.findFirst({ where: { id: unitId, campaignId } });
  if (!unit) throw new AppError("Không tìm thấy đơn vị", 404);
  if (unit.status !== UNIT_STATUS.APPROVED) throw new AppError("Chốt danh sách đơn vị trước khi gửi hàng", 400);
  if (unit.shipStatus) throw new AppError("Đơn vị này đã gửi hàng", 400);
  // Đang rà soát mà thư ký chưa xác nhận ⇒ chưa gửi (danh sách / địa chỉ có thể còn đổi) — Thy 09/11/2026.
  if (unit.reviewStatus === "PENDING") throw new AppError("Đơn vị đang rà soát danh sách — chờ thư ký xác nhận hoặc P.HC chốt rà soát rồi mới gửi hàng", 400);
  const om = String(omCode ?? "").trim().slice(0, 60);
  if (!om) throw new AppError("Chưa nhập mã OM", 400);
  const entries = await prisma.uniformCampaignEntry.findMany({ where: { unitId } });
  const need = tally(entries);
  const names = new Map(c.items.map((i) => [i.id, i.name]));
  // Người mới thêm SAU khi đặt NCC (NEW_LATE, Thy 09/11/2026): chỉ lấy tồn DƯ = tồn còn − áo đã dành cho mọi đơn vị
  // chưa gửi (kể cả đơn vị này) — không lấy mất áo của người đăng ký từ đầu.
  const late = entries.filter((e) => e.reviewFlag === "NEW_LATE");
  if (late.length) {
    const others = await prisma.uniformCampaignEntry.findMany({ where: { campaignId, unit: { shipStatus: null } } });
    const reserved = tally(others.filter((e) => e.reviewFlag !== "NEW_LATE"));
    const { left } = await stockLevels(campaignId);
    for (const [k, n] of tally(late)) {
      const spare = (left.get(k) ?? 0) - (reserved.get(k) ?? 0);
      if (n > spare) {
        const size = k.split("|")[2];
        const who = [...new Set(late.filter((e) => `${e.itemId}|${e.form ?? ""}|${e.size ?? ""}` === k).map((e) => e.employeeName))].join(", ");
        throw new AppError(`Tồn dư không đủ size ${size} cho người mới thêm sau khi đặt NCC (${who}): dư ${Math.max(0, spare)}, cần ${n}. Bấm "Chờ đợt sau" cho họ ở danh sách đơn vị rồi gửi hàng.`, 400);
      }
    }
  }
  await prisma.$transaction(async (tx) => {
    await assertStock(tx, campaignId, need, (id) => names.get(id) ?? "");
    const doc = await createDoc(tx, campaignId, actor, {
      type: "ALLOCATE", status: "SENT", unitId, unitName: unit.name, omCode: om,
      lines: [...need].map(([k, n]) => { const [itemId, form, size] = k.split("|"); return { itemId, form, size, qty: -n }; }),
    });
    await tx.uniformCampaignUnit.update({ where: { id: unitId }, data: { shipStatus: "SENT", omCode: om, shippedAt: new Date() } });
    await tx.uniformCampaignEvent.create({ data: { campaignId, unitId, type: "SHIP", actorId: actor.userId, actorName: doc.createdByName, note: `${doc.code} · OM ${om}` } });
  });
  notifyShipped(campaignId, unitId).catch(() => undefined);
  return { ok: true };
}

/** Thư ký xác nhận nhận hàng. issues rỗng = nhận đủ; có ⇒ "Báo vấn đề", HC đổi từ tồn. */
export async function confirmShipment(campaignId: string, unitId: string, issues: { employeeKey: string; itemId: string; kind: string; size?: string | null }[], actor: UniformActor | null) {
  const unit = await prisma.uniformCampaignUnit.findFirst({ where: { id: unitId, campaignId } });
  if (!unit) throw new AppError("Không tìm thấy đơn vị", 404);
  if (actor && !ownsUnit(actor, unit) && !isUniformHc(actor)) throw new AppError("Đơn vị này không thuộc phạm vi của bạn", 403);
  if (!unit.shipStatus) throw new AppError("Đơn vị chưa có hàng chờ nhận", 400);
  // XÁC NHẬN TRƯỚC, BÁO VẤN ĐỀ SAU (Thy 05/11): báo vấn đề / trả hàng chỉ khi đơn vị đã xác nhận nhận hàng.
  if ((issues ?? []).length && !unit.receivedAt) throw new AppError("Xác nhận đã nhận hàng trước rồi mới báo vấn đề", 400);
  if (!(issues ?? []).length && unit.shipStatus === "RECEIVED") throw new AppError("Đơn vị đã xác nhận nhận hàng", 400);
  const entries = await prisma.uniformCampaignEntry.findMany({ where: { unitId }, select: { employeeKey: true, employeeName: true, itemId: true, size: true } });
  // Sai size: size đổi phải KHÁC size đã đăng ký (Thy 04/11 — trước cho chọn lại đúng size cũ).
  for (const i of issues ?? []) {
    if (i.kind !== "SIZE") continue;
    const e = entries.find((x) => x.employeeKey === i.employeeKey && x.itemId === i.itemId);
    if (!i.size) throw new AppError(`${e?.employeeName ?? "Nhân viên"}: chưa chọn size cần đổi sang`, 400);
    if (e?.size && i.size === e.size) throw new AppError(`${e.employeeName}: size đổi trùng size đã đăng ký (${e.size})`, 400);
  }
  const clean = (issues ?? []).slice(0, 200).filter((i) => entries.some((e) => e.employeeKey === i.employeeKey && e.itemId === i.itemId))
    .map((i) => ({ employeeKey: i.employeeKey, itemId: i.itemId, name: entries.find((e) => e.employeeKey === i.employeeKey)!.employeeName, kind: ["SIZE", "SHORT", "DEFECT"].includes(i.kind) ? i.kind : "SIZE", size: i.size ?? null }));
  const prev = (Array.isArray(unit.shipIssues) ? unit.shipIssues : []) as ShipIssue[];
  const same = (a: { employeeKey: string; itemId: string }, b: { employeeKey: string; itemId: string }) => a.employeeKey === b.employeeKey && a.itemId === b.itemId;

  // Báo vấn đề sau khi đã nhận: đơn vị chuyển ISSUE; HC xử lý hết (stockOut gắn phiếu) ⇒ tự về RECEIVED.
  if (clean.length) {
    const merged = [...prev.filter((p) => p.doc || !clean.some((c) => same(c, p))), ...clean.filter((c) => !prev.some((p) => p.doc && same(c, p)))];
    await prisma.$transaction(async (tx) => {
      await tx.uniformCampaignUnit.update({ where: { id: unitId }, data: { shipStatus: "ISSUE", shipIssues: merged as unknown as Prisma.InputJsonValue } });
      await tx.uniformCampaignEvent.create({ data: { campaignId, unitId, type: "SHIP_ISSUE", actorId: actor?.userId ?? null, actorName: actor ? await nameOf(tx, actor.userId) : "Hệ thống", note: `${clean.length} vấn đề`, data: { issues: clean } as unknown as Prisma.InputJsonValue } });
    });
    notifyShipIssue(campaignId, unitId).catch(() => undefined);
    return { ok: true, reported: clean.length };
  }
  const open = prev.filter((i) => !i.doc);
  if (open.length) throw new AppError(`Còn ${open.length} vấn đề P.HC chưa xử lý (${open.map((i) => i.name).join(", ")}) — chờ P.HC xử lý rồi xác nhận`, 400);
  // Người bấm xác nhận phải có ảnh chứng từ ký nhận (Thy 09/11/2026). Hệ thống tự xác nhận sau 7 ngày (actor null) thì không.
  if (actor && !(await prisma.uniformCampaignFile.count({ where: { campaignId, unitId, kind: "RECEIPT" } })))
    throw new AppError("Chụp hoặc tải ảnh chứng từ ký nhận trước khi xác nhận", 400);
  // Đơn vị cũ báo vấn đề khi CHƯA xác nhận (luồng trước 05/11) vẫn xác nhận được ở đây.
  await prisma.$transaction(async (tx) => {
    await tx.uniformCampaignUnit.update({ where: { id: unitId }, data: { shipStatus: "RECEIVED", receivedAt: unit.receivedAt ?? new Date() } });
    await tx.uniformCampaignDoc.updateMany({ where: { campaignId, unitId, type: "ALLOCATE", status: "SENT" }, data: { status: "RECEIVED", doneAt: new Date(), doneById: actor?.userId ?? null, doneByName: actor ? await nameOf(tx, actor.userId) : "Hệ thống (tự xác nhận sau 7 ngày)" } });
    await tx.uniformCampaignEvent.create({ data: { campaignId, unitId, type: "SHIP_RECEIVED", actorId: actor?.userId ?? null, actorName: actor ? await nameOf(tx, actor.userId) : "Hệ thống", note: prev.length ? `sau ${prev.length} vấn đề đã xử lý` : null } });
  });
  // Báo HC (16/11/2026): NCC giao thẳng công trường ⇒ HC chỉ biết hàng đã tới qua xác nhận của thư ký.
  notifyShipReceived(campaignId, unitId, !actor).catch(() => undefined);
  return { ok: true };
}

/** Worker: đơn vị không bấm nhận sau 7 ngày ⇒ tự xác nhận. Đơn vị đang báo vấn đề KHÔNG tự xác nhận. */
export async function autoConfirmShipments(now = new Date()) {
  const due = await prisma.uniformCampaignUnit.findMany({ where: { shipStatus: "SENT", shippedAt: { lt: new Date(now.getTime() - 7 * 86400_000) } }, select: { id: true, campaignId: true } });
  for (const u of due) await confirmShipment(u.campaignId, u.id, [], null).catch(() => undefined);
  return due.length;
}

// ─── Tồn chiến dịch ──────────────────────────────────────────────────────────

const DOC_LABEL: Record<string, string> = { RECEIVE: "Nhập", ALLOCATE: "Phân bổ", STOCK_IN: "Nhập", STOCK_OUT: "Xuất", RETURN: "Phiếu trả" };
const REASON_LABEL: Record<string, string> = {
  NCC: "NCC giao về P.HC", NCC_BU: "NCC giao bù / giao thêm", RET_DIRECT: "Đơn vị trả trực tiếp", RET: "Đơn vị trả về",
  LATE: "Cấp người đến sau", SWAP: "Đổi size", BAD: "Thay áo lỗi", SPECIAL: "Cấp đặc biệt",
};

export async function getStock(campaignId: string, actor: UniformActor) {
  if (!canViewAsHc(actor)) throw new AppError("Chỉ Hành chính xem được tồn kế hoạch", 403);
  const c = await loadCampaign(campaignId);
  const { left, parts, docs } = await stockLevels(campaignId);
  const units = await prisma.uniformCampaignUnit.findMany({ where: { campaignId, shipStatus: { not: null } }, select: { id: true, name: true, secretaryName: true, shipStatus: true, shipIssues: true } });
  const events = await prisma.uniformCampaignEvent.findMany({ where: { campaignId, type: { in: ["RETURN_SHORT", "DOC_CANCEL", "SHIP_ISSUE"] } }, orderBy: { createdAt: "asc" } });
  const unitNames = new Map((await prisma.uniformCampaignUnit.findMany({ where: { campaignId }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
  const history = [
    ...docs.map((d) => {
      // Đổi size: −1 size mới, +1 size cũ ⇒ tổng 0 nhưng tồn từng size có đổi ⇒ xét từng dòng.
      const moved = d.lines.some((l) => stockEffect(d, l) !== 0);
      const changes = d.type !== "RETURN" || d.status === "RECEIVED";
      return {
        at: d.createdAt, code: d.code, docId: d.id, type: d.type, typeLabel: d.type === "STOCK_OUT" && d.reason === "SWAP" ? "Xuất + nhập" : d.type === "RETURN" ? "Gửi phiếu trả" : DOC_LABEL[d.type],
        reason: REASON_LABEL[d.reason ?? ""] ?? d.reason, status: d.status, unitName: d.unitName, recipient: d.recipient, note: d.note, externalNo: d.externalNo, omCode: d.omCode,
        lines: d.lines.map((l) => ({ itemId: l.itemId, form: l.form, size: l.size, qty: l.qty, pending: l.pending, good: l.good, employeeName: l.employeeName })),
        by: d.createdByName, role: d.type === "RETURN" ? "Thư ký" : "Hành chính", changesStock: changes && d.status !== "CANCELLED" && moved,
        doneAt: d.doneAt, doneBy: d.doneByName,
      };
    }),
    ...events.map((e) => ({ at: e.createdAt, code: e.type === "SHIP_ISSUE" ? "" : e.note ?? "", docId: null, type: e.type, typeLabel: e.type === "RETURN_SHORT" ? "Báo thiếu" : e.type === "DOC_CANCEL" ? "Huỷ phiếu" : "Báo vấn đề khi nhận hàng", reason: null, status: "", unitName: unitNames.get(e.unitId ?? "") ?? null, recipient: null, note: e.type === "SHIP_ISSUE" ? e.note : (e.data as { reason?: string } | null)?.reason ?? null, externalNo: null, omCode: null, lines: [], by: e.actorName, role: e.type === "SHIP_ISSUE" ? "Thư ký" : "Hành chính", changesStock: false, doneAt: null, doneBy: null })),
  ].sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime()); // mới nhất lên đầu (Thy 05/11)
  const pending = docs.filter((d) => (d.type === "RETURN" || (d.type === "STOCK_OUT" && d.reason === "SWAP")) && d.status === "SENT")
    .map((d) => ({ id: d.id, code: d.code, type: d.type, unitName: d.unitName, recipient: d.recipient, at: d.createdAt, by: d.createdByName, lines: d.lines.filter((l) => l.pending).map((l) => ({ id: l.id, itemId: l.itemId, form: l.form, size: l.size, qty: l.qty, employeeName: l.employeeName, reason: l.reason })) }));
  return {
    campaign: { id: c.id, code: c.code, name: c.name, status: c.status, receivedAt: c.receivedAt }, items: c.items,
    left: Object.fromEntries(left), parts: Object.fromEntries(parts), history, pending,
    issues: await openIssues(campaignId, units),
    shippedUnits: units.map((u) => ({ id: u.id, name: u.name, secretaryName: u.secretaryName })),
  };
}

function cleanLines(c: { items: { id: string }[] }, rows: { itemId: string; form?: string; size?: string; qty: number }[]) {
  const ids = new Set(c.items.map((i) => i.id));
  return (rows ?? []).filter((r) => ids.has(r.itemId)).map((r) => ({ itemId: r.itemId, form: r.form ?? "", size: r.size ?? "", qty: Math.max(0, Math.floor(Number(r.qty) || 0)) })).filter((r) => r.qty > 0);
}

/** Nhập thêm: NCC giao bù / giao thêm, hoặc đơn vị mang áo về không qua phiếu trả. */
export async function stockIn(campaignId: string, input: { reason: string; unitId?: string | null; rows: { itemId: string; form: string; size: string; qty: number }[]; externalNo?: string | null; note?: string | null }, actor: UniformActor) {
  requireHc(actor);
  const c = await loadCampaign(campaignId);
  if (!c.receivedAt) throw new AppError("Nhập số thực nhận từ NCC trước", 400);
  const reason = input.reason === "RET_DIRECT" ? "RET_DIRECT" : "NCC_BU";
  const unit = reason === "RET_DIRECT" && input.unitId ? await prisma.uniformCampaignUnit.findFirst({ where: { id: input.unitId, campaignId } }) : null;
  if (reason === "RET_DIRECT" && !unit) throw new AppError("Chọn đơn vị trả", 400);
  const lines = cleanLines(c, input.rows);
  const doc = await prisma.$transaction((tx) => createDoc(tx, campaignId, actor, { type: "STOCK_IN", reason, unitId: unit?.id, unitName: unit?.name, externalNo: input.externalNo?.trim() || null, note: input.note?.trim() || null, lines }));
  return { code: doc.code };
}

/** Xuất từ tồn: LATE cấp người đến sau · SWAP đổi size (xuất size mới, chờ nhận về size cũ) · BAD thay áo lỗi. */
export async function stockOut(campaignId: string, input: { reason: string; unitId: string; recipient: string; itemId: string; form: string; size: string; qty?: number; backSize?: string | null; note?: string | null; issue?: { employeeKey: string; itemId: string } | null }, actor: UniformActor) {
  requireHc(actor);
  const c = await loadCampaign(campaignId);
  const reason = ["LATE", "SWAP", "BAD"].includes(input.reason) ? input.reason : "LATE";
  const unit = await prisma.uniformCampaignUnit.findFirst({ where: { id: input.unitId, campaignId } });
  if (!unit) throw new AppError("Chọn đơn vị nhận", 400);
  const item = c.items.find((i) => i.id === input.itemId);
  if (!item) throw new AppError("Chọn món", 400);
  const recipient = String(input.recipient ?? "").trim().slice(0, 160);
  if (!recipient) throw new AppError("Nhập người nhận", 400);
  const qty = reason === "SWAP" ? 1 : Math.max(1, Math.min(50, Math.floor(Number(input.qty) || 1)));
  const form = formsOf(item).length ? input.form : "";
  const size = formsOf(item).length ? input.size : "";
  const ek = input.issue?.employeeKey ?? null;
  const lines: Parameters<typeof createDoc>[3]["lines"] = [{ itemId: item.id, form, size, qty: -qty, employeeKey: ek, employeeName: recipient }];
  if (reason === "SWAP") {
    if (!input.backSize) throw new AppError("Chọn size cũ thư ký gửi trả", 400);
    if (input.backSize === size) throw new AppError("Size mới trùng size cũ", 400);
    lines.push({ itemId: item.id, form, size: input.backSize, qty: 1, pending: true, employeeKey: ek, employeeName: recipient, reason: "Áo size cũ (đổi size)" });
  }
  const doc = await prisma.$transaction(async (tx) => {
    await assertStock(tx, campaignId, new Map([[key(item.id, form, size), qty]]), () => item.name);
    return createDoc(tx, campaignId, actor, { type: "STOCK_OUT", reason, status: reason === "SWAP" ? "SENT" : "DONE", unitId: unit.id, unitName: unit.name, recipient, note: input.note?.trim() || null, lines });
  });
  // Đánh dấu ĐÚNG vấn đề vừa xử lý (Thy 04/11 — trước xử lý một vấn đề là cả đơn vị thành "đã nhận", các vấn đề
  // còn lại biến mất).
  if (unit.shipStatus === "ISSUE") {
    const list = (Array.isArray(unit.shipIssues) ? unit.shipIssues : []) as ShipIssue[];
    const ref = input.issue;
    const next = list.map((i) => (ref && i.employeeKey === ref.employeeKey && i.itemId === ref.itemId && !i.doc ? { ...i, doc: doc.code } : i));
    // Đơn vị đã xác nhận nhận hàng (luồng 05/11) + HC xử lý hết vấn đề ⇒ về lại "đã nhận", không bắt thư ký bấm lần nữa.
    // Đơn vị cũ báo khi chưa xác nhận thì vẫn chờ thư ký bấm Xác nhận.
    const allDone = !!unit.receivedAt && next.every((i) => i.doc);
    await prisma.uniformCampaignUnit.update({ where: { id: unit.id }, data: { shipIssues: next as unknown as Prisma.InputJsonValue, ...(allDone ? { shipStatus: "RECEIVED" } : {}) } });
  }
  notifyStockOut(campaignId, doc.id).catch(() => undefined);
  return { code: doc.code };
}

/** HC nhận lại: áo size cũ (đổi size) hoặc hàng trả của thư ký. good[lineId] = áo còn mới; short = báo thiếu (phiếu trả quay lại thư ký). */
export async function receiveBack(campaignId: string, docId: string, input: { good?: Record<string, boolean>; short?: boolean; note?: string | null }, actor: UniformActor) {
  requireHc(actor);
  const doc = await prisma.uniformCampaignDoc.findFirst({ where: { id: docId, campaignId }, include: { lines: true } });
  if (!doc || doc.status !== "SENT" || !(doc.type === "RETURN" || doc.type === "STOCK_OUT")) throw new AppError("Phiếu không ở trạng thái chờ nhận lại", 400);
  const who = await nameOf(prisma, actor.userId);
  await prisma.$transaction(async (tx) => {
    if (input.short) {
      await tx.uniformCampaignDoc.update({ where: { id: docId }, data: { status: "SHORT", doneAt: new Date(), doneById: actor.userId, doneByName: who } });
      await tx.uniformCampaignEvent.create({ data: { campaignId, unitId: doc.unitId, type: "RETURN_SHORT", actorId: actor.userId, actorName: who, note: doc.code, data: { reason: input.note ?? "P.HC chưa nhận đủ áo" } } });
      return;
    }
    for (const l of doc.lines.filter((x) => x.pending)) {
      const good = input.good?.[l.id] !== false;
      if (!good) await tx.uniformCampaignDocLine.update({ where: { id: l.id }, data: { good: false } });
    }
    await tx.uniformCampaignDoc.update({ where: { id: docId }, data: { status: "RECEIVED", doneAt: new Date(), doneById: actor.userId, doneByName: who } });
  });
  if (doc.type === "RETURN") notifyReturnHandled(campaignId, docId).catch(() => undefined);
  return { ok: true };
}

/** Huỷ phiếu nhập thêm / xuất từ tồn lập nhầm (chưa giao). Tồn giữ nguyên như trước khi lập. */
export async function cancelDoc(campaignId: string, docId: string, reason: string, actor: UniformActor) {
  requireHc(actor);
  const doc = await prisma.uniformCampaignDoc.findFirst({ where: { id: docId, campaignId }, include: { lines: true } });
  if (!doc || !["STOCK_IN", "STOCK_OUT"].includes(doc.type) || doc.status === "CANCELLED" || doc.status === "RECEIVED") throw new AppError("Phiếu này không huỷ được", 400);
  if (doc.reason === "SPECIAL") throw new AppError("Phiếu cấp đặc biệt — huỷ ở trang Cấp đặc biệt", 400);
  const why = String(reason ?? "").trim().slice(0, 300);
  if (!why) throw new AppError("Cần ghi lý do huỷ", 400);
  const who = await nameOf(prisma, actor.userId);
  await prisma.$transaction(async (tx) => {
    await tx.uniformCampaignDoc.update({ where: { id: docId }, data: { status: "CANCELLED" } });
    // Huỷ phiếu nhập làm tồn âm ⇒ không cho.
    const { left } = await stockLevels(campaignId, tx);
    for (const v of left.values()) if (v < 0) throw new AppError("Huỷ phiếu này làm tồn âm (hàng đã xuất)", 400);
    await tx.uniformCampaignEvent.create({ data: { campaignId, unitId: doc.unitId, type: "DOC_CANCEL", actorId: actor.userId, actorName: who, note: doc.code, data: { reason: why } } });
  });
  return { ok: true };
}

// ─── Thư ký: nhận hàng + phiếu trả ───────────────────────────────────────────

/** Phần "Nhận hàng" trên màn đơn vị của thư ký. */
export async function getUnitShipment(campaignId: string, unitId: string, actor: UniformActor) {
  const unit = await prisma.uniformCampaignUnit.findFirst({ where: { id: unitId, campaignId } });
  if (!unit) throw new AppError("Không tìm thấy đơn vị", 404);
  if (!ownsUnit(actor, unit) && !canViewAsHc(actor)) throw new AppError("Đơn vị này không thuộc phạm vi của bạn", 403);
  const c = await loadCampaign(campaignId);
  const docs = await prisma.uniformCampaignDoc.findMany({ where: { campaignId, unitId, type: { in: ["RETURN", "STOCK_OUT"] }, NOT: { reason: "SPECIAL" } }, include: { lines: true }, orderBy: { createdAt: "desc" } }); // cấp đặc biệt: trang riêng
  const shipIssues = await issueProgress(campaignId, unitId, unit.shipIssues);
  return {
    campaignStatus: c.status, eta: c.etaDate, supplierName: c.supplierName, orderedAt: c.orderedAt,
    shipStatus: unit.shipStatus, omCode: unit.omCode, shippedAt: unit.shippedAt, receivedAt: unit.receivedAt,
    deliveryAddress: unit.deliveryAddress,
    /** Ảnh chứng từ ký nhận đã tải (Thy 09/11/2026). */
    receipts: await prisma.uniformCampaignFile.findMany({ where: { campaignId, unitId, kind: "RECEIPT" }, orderBy: { createdAt: "asc" }, select: { id: true, fileName: true, mimeType: true, createdAt: true } }),
    // Từng vấn đề đã báo + tiến độ xử lý (Thy 04/11): chờ HC · HC đã gửi áo thay, chờ gửi lại áo cũ · xong.
    shipIssues,
    timeline: await unitTimeline(campaignId, unit, c, docs, shipIssues),
    docs: docs.map((d) => ({ id: d.id, code: d.code, type: d.type, reason: d.reason, reasonLabel: REASON_LABEL[d.reason ?? ""] ?? null, status: d.status, recipient: d.recipient, at: d.createdAt, doneAt: d.doneAt, lines: d.lines.map((l) => ({ itemId: l.itemId, form: l.form, size: l.size, qty: l.qty, pending: l.pending, good: l.good, employeeName: l.employeeName, reason: l.reason })) })),
  };
}

type TlLine = { name: string | null; form: string; size: string; qty?: number; note?: string | null; state?: string };
type TlItem = { at: Date; side: "HC" | "UNIT" | "SYSTEM"; by: string | null; email?: string | null; title: string; code?: string | null; lines?: TlLine[];
  status?: { text: string; tone: "wait" | "you" | "done" | "bad" } | null };

/**
 * Diễn biến nhận hàng của một đơn vị (Thy 05/11): mỗi việc một dòng, ghi rõ AI làm (HC / thư ký / hệ thống),
 * người nào, size nào, đang chờ ai. Thay cho banner + danh sách phiếu rời trước đây.
 */
async function unitTimeline(
  campaignId: string,
  unit: { id: string; secretaryUserId: string | null; coSecretaryIds: string[]; receivedAt: Date | null },
  c: { orderedAt: Date | null; etaDate: Date | null },
  docs: Prisma.UniformCampaignDocGetPayload<{ include: { lines: true } }>[],
  issues: Awaited<ReturnType<typeof issueProgress>>,
): Promise<TlItem[]> {
  const unitId = unit.id;
  const [events, alloc] = await Promise.all([
    prisma.uniformCampaignEvent.findMany({ where: { campaignId, unitId, type: { in: ["SHIP", "SHIP_ISSUE", "SHIP_RECEIVED", "RETURN_SHORT", "DOC_CANCEL"] } }, orderBy: { createdAt: "asc" } }),
    prisma.uniformCampaignDoc.findFirst({ where: { campaignId, unitId, type: "ALLOCATE" }, include: { lines: true } }),
  ]);
  // Cột Người làm = họ tên + email (Thy 05/11).
  const ids = [...new Set([...events.map((e) => e.actorId), ...docs.map((d) => d.createdById)].filter((x): x is string => !!x))];
  const mail = new Map((await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, email: true } })).map((u) => [u.id, u.email]));
  const emailOf = (id: string | null) => (id ? mail.get(id) ?? null : null);
  const owners = new Set([unit.secretaryUserId, ...(unit.coSecretaryIds ?? [])].filter(Boolean));
  const sideOf = (id: string | null): TlItem["side"] => (!id ? "SYSTEM" : owners.has(id) ? "UNIT" : "HC");
  const day = (d: Date | null) => (d ? d.toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" }) : "");
  const out: TlItem[] = [];
  // Đặt NCC là việc nội bộ HC ⇒ không hiện trong lịch sử của thư ký (Thy 05/11); khung trạng thái vẫn báo đang vận chuyển.
  const issueLine = (i: { employeeKey: string; itemId: string; name: string; kind: string; size: string | null }): TlLine => {
    const p = issues.find((x) => x.employeeKey === i.employeeKey && x.itemId === i.itemId);
    return {
      name: i.name, form: p?.form ?? "", size: p?.oldSize ?? "",
      note: i.kind === "SIZE" ? `không vừa, cần đổi sang ${i.size ?? ""}` : i.kind === "SHORT" ? "thiếu hàng" : "áo lỗi may",
      state: !p ? undefined : p.state === "OPEN" ? "Chờ P.HC xử lý" : p.state === "WAIT_BACK" ? `P.HC đã gửi áo thay (${p.doc})` : `P.HC đã xử lý (${p.doc})`,
    };
  };
  const issueEvents = events.filter((e) => e.type === "SHIP_ISSUE");
  const listed = new Set<string>();
  for (const e of issueEvents) for (const i of ((e.data as { issues?: ShipIssue[] } | null)?.issues ?? [])) listed.add(`${i.employeeKey}|${i.itemId}`);
  const firstOld = issueEvents.find((x) => !(x.data as { issues?: unknown } | null)?.issues);
  for (const e of events) {
    const side = sideOf(e.actorId);
    const reason = (e.data as { reason?: string } | null)?.reason ?? null;
    if (e.type === "SHIP") {
      const n = (alloc?.lines ?? []).reduce((a, l) => a + Math.abs(l.qty), 0);
      out.push({ at: e.createdAt, side, by: e.actorName, email: emailOf(e.actorId), title: `P.HC gửi hàng về đơn vị${n ? ` · ${n} cái` : ""}`, code: alloc?.omCode ? `Mã OM ${alloc.omCode}` : null });
    } else if (e.type === "SHIP_ISSUE") {
      // Sự kiện cũ chưa lưu chi tiết ⇒ gán các vấn đề chưa thuộc lần báo nào vào lần báo cũ đầu tiên.
      const list = (e.data as { issues?: ShipIssue[] } | null)?.issues ?? (e === firstOld ? issues.filter((i) => !listed.has(`${i.employeeKey}|${i.itemId}`)) : []);
      out.push({ at: e.createdAt, side, by: e.actorName, email: emailOf(e.actorId), title: `Báo P.HC ${e.note ?? "vấn đề"} khi nhận hàng`, lines: list.map(issueLine) });
    } else if (e.type === "SHIP_RECEIVED") {
      out.push({ at: e.createdAt, side, by: e.actorName, email: emailOf(e.actorId), title: side === "SYSTEM" ? "Hệ thống tự xác nhận đã nhận hàng (quá 7 ngày không bấm)" : "Xác nhận đã nhận hàng", status: { text: "Đã nhận hàng", tone: "done" } });
    } else if (e.type === "RETURN_SHORT") {
      out.push({ at: e.createdAt, side, by: e.actorName, email: emailOf(e.actorId), title: "P.HC báo chưa nhận đủ áo trả về", code: e.note, lines: reason ? [{ name: null, form: "", size: "", note: reason }] : undefined });
    } else if (e.type === "DOC_CANCEL") {
      out.push({ at: e.createdAt, side, by: e.actorName, email: emailOf(e.actorId), title: "P.HC huỷ phiếu", code: e.note, lines: reason ? [{ name: null, form: "", size: "", note: reason }] : undefined });
    }
  }
  // Đơn vị nhận hàng trước khi có sự kiện SHIP_RECEIVED ⇒ vẫn hiện dòng xác nhận theo receivedAt.
  if (unit.receivedAt && !events.some((e) => e.type === "SHIP_RECEIVED")) out.push({ at: unit.receivedAt, side: "UNIT", by: null, title: "Xác nhận đã nhận hàng", status: { text: "Đã nhận hàng", tone: "done" } });
  for (const d of docs) {
    if (d.type === "RETURN") {
      out.push({
        at: d.createdAt, side: "UNIT", by: d.createdByName, email: emailOf(d.createdById), title: "Gửi phiếu trả áo về P.HC", code: d.code,
        lines: d.lines.filter((l) => l.pending).map((l) => ({ name: l.employeeName, form: l.form, size: l.size, qty: l.qty, note: l.reason })),
        status: d.status === "SENT" ? { text: "Chờ P.HC nhận lại", tone: "wait" }
          : d.status === "RECEIVED" ? { text: `P.HC đã nhận lại ${day(d.doneAt)}${d.doneByName ? ` · ${d.doneByName}` : ""}`, tone: "done" }
          : d.status === "SHORT" ? { text: "P.HC báo thiếu — kiểm lại", tone: "bad" } : d.status === "CANCELLED" ? { text: "Đã huỷ", tone: "bad" } : null,
      });
    } else {
      const back = d.lines.find((l) => l.pending);
      const swap = d.reason === "SWAP";
      out.push({
        at: d.createdAt, side: "HC", by: d.createdByName, email: emailOf(d.createdById), code: d.code,
        title: swap ? "P.HC đổi size từ tồn kế hoạch" : d.reason === "BAD" ? "P.HC gửi áo thay áo lỗi" : "P.HC xuất bù từ tồn kế hoạch",
        lines: d.lines.filter((l) => !l.pending).map((l) => ({ name: (l.employeeName ?? d.recipient ?? "").replace(/^[A-Z]{1,4}\d{5,}\s·\s/, "") || null, form: l.form, size: l.size, qty: Math.abs(l.qty), note: swap && back ? `áo mới ${l.size} · gửi lại áo cũ ${back.size} về P.HC` : d.note })),
        status: d.status === "CANCELLED" ? { text: "Đã huỷ", tone: "bad" }
          : swap && d.status === "SENT" ? { text: `Chờ đơn vị gửi lại áo cũ ${back?.size ?? ""}`, tone: "wait" }
          : swap && d.status === "RECEIVED" ? { text: `P.HC đã nhận lại áo cũ ${day(d.doneAt)}`, tone: "done" } : null,
      });
    }
  }
  return out.sort((a, b) => b.at.getTime() - a.at.getTime());
}

/** Thư ký gửi phiếu trả: người nghỉ việc / không nhận / chuyển đơn vị sau khi hàng về. */
export async function createReturn(campaignId: string, unitId: string, rows: { employeeKey: string; itemId: string; reason: string }[], actor: UniformActor) {
  const unit = await prisma.uniformCampaignUnit.findFirst({ where: { id: unitId, campaignId } });
  if (!unit) throw new AppError("Không tìm thấy đơn vị", 404);
  if (!ownsUnit(actor, unit) && !isUniformHc(actor)) throw new AppError("Đơn vị này không thuộc phạm vi của bạn", 403);
  if (!unit.receivedAt) throw new AppError("Xác nhận đã nhận hàng trước rồi mới trả hàng về P.HC", 400);
  const entries = await prisma.uniformCampaignEntry.findMany({ where: { unitId } });
  const lines = (rows ?? []).slice(0, 200).map((r) => {
    const e = entries.find((x) => x.employeeKey === r.employeeKey && x.itemId === r.itemId && !x.declined);
    if (!e) throw new AppError("Người này không có trong danh sách đã nhận", 400);
    const why = String(r.reason ?? "").trim().slice(0, 200);
    if (!why) throw new AppError(`Cần lý do trả của ${e.employeeName}`, 400);
    return { itemId: e.itemId, form: e.form, size: e.size, qty: qtyOf(e), pending: true, employeeKey: e.employeeKey, employeeName: e.employeeName, reason: why };
  });
  const doc = await prisma.$transaction((tx) => createDoc(tx, campaignId, actor, { type: "RETURN", reason: "RET", status: "SENT", unitId, unitName: unit.name, lines }));
  notifyReturnCreated(campaignId, doc.id).catch(() => undefined);
  return { code: doc.code };
}

/**
 * Dữ liệu file Chi tiết cấp phát: người có nhận (không "không nhận") ở các đơn vị HC ĐÃ gửi hàng (có mã OM),
 * kèm MSNV cũ + nhóm hợp đồng như báo cáo xuất hàng. Size theo đăng ký đã chốt.
 */
export async function issuanceExport(campaignId: string, actor: UniformActor) {
  if (!canViewAsHc(actor)) throw new AppError("Chỉ Hành chính xuất được file chi tiết", 403);
  const c = await loadCampaign(campaignId);
  const [units, totalUnits] = await Promise.all([
    prisma.uniformCampaignUnit.findMany({ where: { campaignId, shipStatus: { not: null } }, orderBy: [{ shippedAt: "asc" }, { name: "asc" }] }),
    prisma.uniformCampaignUnit.count({ where: { campaignId, status: UNIT_STATUS.APPROVED } }),
  ]);
  if (units.length === 0) throw new AppError("Chưa gửi hàng về đơn vị nào — chưa có mã OM để xuất", 400);
  const entries = await prisma.uniformCampaignEntry.findMany({ where: { campaignId, unitId: { in: units.map((u) => u.id) }, declined: null }, orderBy: { employeeName: "asc" } });
  const keys = [...new Set(entries.map((e) => e.employeeKey))];
  const [aliases, profiles] = await Promise.all([
    loadAliasMap(keys.filter((k) => k.startsWith("PA:"))),
    getProfilesByKeys(keys.filter((k) => k.startsWith("PA:"))),
  ]);
  const GROUP: Record<string, string> = { THU_VIEC: "Thử việc", CHINH_THUC: "Chính thức" };
  // Size THỰC cấp: đã đổi size qua phiếu Xuất từ tồn ⇒ ghi size mới, ghi chú "đổi từ …".
  const swaps = await swapsOf(campaignId, units.map((u) => u.id));
  for (const e of entries) {
    const sw = swaps.get(`${e.employeeKey}|${e.itemId}`);
    if (sw) Object.assign(e, { size: sw.size, swapNote: `Đổi từ ${sw.from ?? e.size} (${sw.code})` });
  }
  const people: {
    unitName: string; kind: string; secretaryName: string; shippedAt: Date | null; omCode: string;
    code: string | null; oldCodes: string; name: string; gender: string | null; group: string; note: string; entries: typeof entries;
  }[] = [];
  for (const u of units) {
    const byPerson = new Map<string, typeof entries>();
    for (const e of entries) if (e.unitId === u.id) byPerson.set(e.employeeKey, [...(byPerson.get(e.employeeKey) ?? []), e]);
    for (const [key, list] of byPerson) {
      const f = list[0];
      const ext = f.external as { type?: string; company?: string } | null;
      const prof = profiles.get(key);
      people.push({
        unitName: u.name, kind: u.kind, secretaryName: u.secretaryName ?? (u.proxyById ? "P.HC nhập thay" : ""), shippedAt: u.shippedAt, omCode: u.omCode ?? "",
        code: f.employeeCode, oldCodes: (aliases.get(key) ?? []).filter((x) => x !== f.employeeCode).join(", "), name: f.employeeName, gender: f.gender,
        group: ext ? "" : GROUP[prof?.employmentGroup ?? ""] ?? "",
        note: [
          ext ? `Ngoài Workday${ext.type ? ` · ${ext.type}` : ""}${ext.company ? ` · ${ext.company}` : ""}` : "",
          genderMismatchNote(f.gender, list),
          list.some((x) => (x.extraQty ?? 0) > 1 && x.extraDecision === "APPROVED") ? "Xin thêm — P.HC đồng ý" : "",
          ...list.map((x) => (x as { swapNote?: string }).swapNote ?? ""),
        ].filter(Boolean).join("; "),
        entries: list,
      });
    }
  }
  return {
    campaign: { code: c.code, name: c.name, orderCode: c.orderCode, supplierName: c.supplierName },
    items: c.items, people, shippedUnits: units.length, totalUnits: Math.max(totalUnits, units.length),
  };
}

type ShipIssue = { employeeKey: string; itemId: string; name: string; kind: string; size: string | null; doc?: string };

/**
 * Vấn đề thư ký báo khi nhận hàng, CHƯA xử lý — kèm form + size đã đăng ký và MSNV để hộp "Xuất từ tồn"
 * điền sẵn (đổi size: size mới = size thư ký xin, size cũ = size đã đăng ký) — HC không phải nhập lại.
 */
async function openIssues(campaignId: string, units: { id: string; name: string; secretaryName: string | null; shipStatus: string | null; shipIssues: unknown }[]) {
  const bad = units.filter((u) => u.shipStatus === "ISSUE");
  if (bad.length === 0) return [];
  const entries = await prisma.uniformCampaignEntry.findMany({ where: { campaignId, unitId: { in: bad.map((u) => u.id) } }, select: { unitId: true, employeeKey: true, itemId: true, employeeCode: true, form: true, size: true } });
  return bad.map((u) => ({
    unitId: u.id, unitName: u.name, secretaryName: u.secretaryName,
    issues: ((Array.isArray(u.shipIssues) ? u.shipIssues : []) as ShipIssue[]).filter((i) => !i.doc).map((i) => {
      const e = entries.find((x) => x.unitId === u.id && x.employeeKey === i.employeeKey && x.itemId === i.itemId);
      return { ...i, code: e?.employeeCode ?? null, form: e?.form ?? "", oldSize: e?.size ?? null };
    }),
  })).filter((u) => u.issues.length > 0);
}

/**
 * Đổi size đã làm cho từng người (phiếu Xuất từ tồn · Đổi size, chưa huỷ, có employeeKey):
 * khoá "employeeKey|itemId" → size mới, size cũ, mã phiếu, HC đã nhận lại áo cũ chưa.
 * Dùng cho danh sách của thư ký, file Chi tiết cấp phát (ghi size THỰC sau khi đổi).
 */
export async function swapsOf(campaignId: string, unitIds?: string[]) {
  const docs = await prisma.uniformCampaignDoc.findMany({
    where: { campaignId, type: "STOCK_OUT", reason: "SWAP", status: { not: "CANCELLED" }, ...(unitIds ? { unitId: { in: unitIds } } : {}) },
    include: { lines: true }, orderBy: { createdAt: "asc" },
  });
  const map = new Map<string, { size: string; from: string | null; code: string; backDone: boolean }>();
  for (const d of docs) {
    const out = d.lines.find((l) => l.qty < 0 && l.employeeKey);
    if (!out) continue;
    const back = d.lines.find((l) => l.pending);
    map.set(`${out.employeeKey}|${out.itemId}`, { size: out.size, from: back?.size ?? null, code: d.code, backDone: d.status === "RECEIVED" });
  }
  return map;
}

async function issueProgress(campaignId: string, unitId: string, raw: unknown) {
  const list = (Array.isArray(raw) ? raw : []) as ShipIssue[];
  if (list.length === 0) return [];
  const [entries, docs] = await Promise.all([
    prisma.uniformCampaignEntry.findMany({ where: { unitId }, select: { employeeKey: true, itemId: true, form: true, size: true } }),
    prisma.uniformCampaignDoc.findMany({ where: { campaignId, unitId, code: { in: list.map((i) => i.doc).filter(Boolean) as string[] } }, select: { code: true, status: true, reason: true } }),
  ]);
  return list.map((i) => {
    const e = entries.find((x) => x.employeeKey === i.employeeKey && x.itemId === i.itemId);
    const d = docs.find((x) => x.code === i.doc);
    const state = !d || d.status === "CANCELLED" ? "OPEN" : d.reason === "SWAP" && d.status === "SENT" ? "WAIT_BACK" : "DONE";
    return { ...i, form: e?.form ?? "", oldSize: e?.size ?? null, state };
  });
}
