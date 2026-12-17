/**
 * DỮ LIỆU DEMO MODULE ĐỒNG PHỤC CHO BUỔI GIỚI THIỆU HC + THƯ KÝ (20/11/2026) — CHỈ CHẠY TRÊN DB LOCAL.
 *
 *   npx ts-node --transpile-only --project tsconfig.seed.json prisma/seed-uniform-demo.ts
 *
 * Tạo bằng chính các hàm nghiệp vụ của app (tạo / gửi / chốt / cấp / nhận / đổi size / trả kho, kế hoạch: mở /
 * đăng ký / gửi / trả lại / chốt / khoá sổ / đặt NCC / nhập hàng / gửi hàng / nhận hàng) nên trạng thái, lịch sử,
 * kho khớp như dùng thật; sau đó lùi ngày cho giống đã diễn ra từ trước. Email TẮT trong lúc chạy.
 * Mọi bản ghi demo mang chữ [DEMO] (ghi chú yêu cầu, tên kế hoạch, lý do) để còn nhận ra.
 * Thư ký demo = Hồng (Champarama, giả lập); P.HC = tài khoản HC chính.
 */
import "dotenv/config";

// Tắt email: không có URL Power Automate / SMTP thì mọi lần gửi đều hỏng ngay và bị bỏ qua.
process.env.POWERAUTOMATE_EMAIL_URL = "";
process.env.SMTP_USER = "";
process.env.SMTP_PASS = "";

import { prisma } from "../src/lib/prisma";
import { loadUniformActor } from "../src/middleware/uniform-auth";
import * as req from "../src/services/uniform-request.service";
import * as hb from "../src/services/uniform-handback.service";
import * as cancel from "../src/services/uniform-cancel.service";
import * as camp from "../src/services/uniform-campaign.service";
import * as stock from "../src/services/uniform-campaign-stock.service";
import type { UniformActor } from "../src/lib/uniform-authz";

const HC_ID = "cmuw4ozp40001vzvi3pxxwh3w";
const HONG_ID = "cmuc5bmzx000dhnmg8vp0565k";
const HONG_NAME = "Hồng — Thư ký Champarama (giả lập)";
const DAY = 86_400_000;
const ago = (n: number, h = 9) => { const d = new Date(Date.now() - n * DAY); d.setUTCHours(h - 7, 0, 0, 0); return d; };
const ymd = (d: Date) => new Date(d.getTime() + 7 * 3600_000).toISOString().slice(0, 10);
const PA = (id: string) => `PA:${id}`;

let hc: UniformActor;
let hong: UniformActor;
const actors = new Map<string, UniformActor>();
async function actorOf(userId: string) {
  if (!actors.has(userId)) {
    const u = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { role: true } });
    actors.set(userId, await loadUniformActor(userId, u.role));
  }
  return actors.get(userId)!;
}

// ─── Danh mục onboard ────────────────────────────────────────────────────────
const items = new Map<string, { id: string; sizes: Map<string, string> }>();
async function loadItems() {
  for (const code of ["THUN_NAM", "SOMI_NAM", "THUN_NU", "SOTAY"]) {
    const it = await prisma.uniformItem.findUniqueOrThrow({ where: { code }, include: { sizes: true } });
    items.set(code, { id: it.id, sizes: new Map(it.sizes.map((s) => [s.code, s.id])) });
  }
}
const line = (emp: string, code: string, size: string | null, qty: number, extra?: string) => ({
  employeeKey: PA(emp), itemId: items.get(code)!.id, sizeId: size ? items.get(code)!.sizes.get(size)! : null, qtyRequested: qty,
  ...(extra ? { isExtraRequest: true, extraReason: extra } : {}),
});
const fullSet = (emp: string, thun: string, somi: string, somiQty = 3) => [
  line(emp, "THUN_NAM", thun, 2), line(emp, "SOMI_NAM", somi, somiQty), line(emp, "SOTAY", null, 1),
];

/** Lịch sử trạng thái vừa ghi (chưa lùi ngày) ⇒ đặt về `at`. Gọi ngay sau mỗi bước. */
async function stamp(requestId: string, at: Date) {
  const fresh = new Date(Date.now() - 30 * 60_000);
  await prisma.uniformStatusHistory.updateMany({ where: { uniformRequestId: requestId, createdAt: { gt: fresh } }, data: { createdAt: at } });
}

async function create(note: string, lines: ReturnType<typeof line>[], at: Date) {
  const r = await req.createRequest({
    createdById: HONG_ID, createdByName: HONG_NAME, secretaryUserId: HONG_ID, secretaryName: HONG_NAME,
    note: `[DEMO] ${note}`, lines,
  });
  await prisma.uniformRequest.update({ where: { id: r.id }, data: { createdAt: at } });
  await prisma.uniformRequestLine.updateMany({ where: { uniformRequestId: r.id }, data: { createdAt: at } });
  if (r.requestId) await prisma.request.update({ where: { id: r.requestId }, data: { createdAt: at } });
  await stamp(r.id, at);
  return r.id;
}
async function submit(id: string, at: Date) {
  await req.submitRequest(id, HONG_ID);
  await prisma.uniformRequest.update({ where: { id }, data: { submittedAt: at } });
  await stamp(id, at);
}
async function approve(id: string, at: Date, reject: Record<string, string> = {}) {
  const r = await prisma.uniformRequest.findUniqueOrThrow({ where: { id }, include: { lines: { include: { item: true } } } });
  await req.approveLines(id, r.lines.map((l) => ({
    lineId: l.id, qtyApproved: reject[l.item.code] ? 0 : l.qtyRequested, rejectReason: reject[l.item.code] ?? null,
  })), HC_ID);
  await stamp(id, at);
}
async function issue(id: string, at: Date, om: string, only?: string[]) {
  const r = await prisma.uniformRequest.findUniqueOrThrow({ where: { id }, include: { lines: { include: { item: true } } } });
  const todo = r.lines.filter((l) => l.qtyApproved > l.qtyIssued && (!only || only.includes(l.item.code)));
  await req.issueLines(id, todo.map((l) => ({ lineId: l.id, quantity: l.qtyApproved - l.qtyIssued })), HC_ID, { deliveryDate: new Date(`${ymd(at)}T00:00:00Z`), omCode: om });
  await prisma.uniformIssue.updateMany({ where: { requestLineId: { in: todo.map((l) => l.id) }, issuedAt: { gt: new Date(Date.now() - 30 * 60_000) } }, data: { issuedAt: at } });
  await stamp(id, at);
}
async function receive(id: string, at: Date, later = false) {
  if (!(await prisma.uniformReceipt.count({ where: { uniformRequestId: id } }))) await req.confirmReceipt(id, HONG_ID, null, { tried: true });
  if (later) {
    // Đổi size chỉ cho trong 3 ngày sau "Đã nhận" (tính theo lịch sử) ⇒ để mốc nhận là hôm nay, đổi xong mới lùi.
    await prisma.uniformReceipt.updateMany({ where: { uniformRequestId: id }, data: { confirmedAt: new Date() } });
    await prisma.uniformStatusHistory.updateMany({ where: { uniformRequestId: id, toStatus: "RECEIVED" }, data: { createdAt: new Date() } });
    return;
  }
  await prisma.uniformReceipt.updateMany({ where: { uniformRequestId: id }, data: { confirmedAt: at } });
  const r = await prisma.uniformRequest.findUniqueOrThrow({ where: { id } });
  if (r.closedAt) await prisma.uniformRequest.update({ where: { id }, data: { closedAt: at } });
  await stamp(id, at);
}
async function backReceipt(id: string, at: Date) {
  await prisma.uniformReceipt.updateMany({ where: { uniformRequestId: id }, data: { confirmedAt: at } });
  await prisma.uniformStatusHistory.updateMany({ where: { uniformRequestId: id, toStatus: "RECEIVED" }, data: { createdAt: at } });
}
async function lineOf(id: string, emp: string, code: string) {
  return prisma.uniformRequestLine.findFirstOrThrow({ where: { uniformRequestId: id, employeeKey: PA(emp), item: { code } } });
}

async function seedOnboard() {
  console.log("\n== ONBOARD ==");
  // 1. Nháp — thư ký soạn dở, chưa gửi.
  const draft = await create("Nháp — chưa gửi P.HC", [line("EE10000071", "THUN_NAM", "XL", 2)], ago(0, 8));
  console.log("1 nháp", draft);

  // 2. Chờ P.HC chốt. (20/11: bỏ dòng "xin cấp thêm" — thư ký không còn xin vượt định mức trong yêu cầu, việc đó
  // P.HC nhập ở trang Cấp phát sinh.)
  const waiting = await create("Chờ P.HC chốt", fullSet("EE21000754", "M", "M", 1), ago(2));
  await submit(waiting, ago(2));
  console.log("2 chờ chốt", waiting);

  // 3. P.HC đã chốt, chờ cấp — từ chối sổ tay.
  const toIssue = await create("P.HC đã chốt, chờ gửi hàng — từ chối 1 món", fullSet("EE24001377", "L", "L"), ago(5));
  await submit(toIssue, ago(5));
  await approve(toIssue, ago(3), { SOTAY: "[DEMO] Đã nhận sổ tay ở dự án trước" });
  console.log("3 chờ cấp", toIssue);

  // 4. Cấp một phần — đã gửi thun, sơ mi hết size chờ đợt sau.
  const partial = await create("Cấp một phần — sơ mi chờ đợt sau", fullSet("EE22000882", "XL", "XL"), ago(9));
  await submit(partial, ago(9));
  await approve(partial, ago(8));
  await issue(partial, ago(6), "OM-DEMO-1101", ["THUN_NAM", "SOTAY"]);
  console.log("4 cấp một phần", partial);

  // 5. Đã gửi hàng, còn hạn xác nhận (gửi 3 ngày trước).
  const inTime = await create("Đã gửi hàng — còn hạn xác nhận", fullSet("EE23001277", "M", "M"), ago(7));
  await submit(inTime, ago(7));
  await approve(inTime, ago(5));
  await issue(inTime, ago(3), "OM-DEMO-1102");
  console.log("5 còn hạn", inTime);

  // 6. Quá hạn — nhắc lần 1 (gửi 13 ngày trước).
  const late1 = await create("Quá hạn xác nhận — nhắc lần 1", fullSet("EE18000652", "L", "L"), ago(17));
  await submit(late1, ago(17));
  await approve(late1, ago(15));
  await issue(late1, ago(13), "OM-DEMO-1103");
  console.log("6 nhắc lần 1", late1);

  // 7. Quá hạn — nhắc lần 2 (gửi 14 ngày trước; mai hệ thống tự xác nhận).
  const late2 = await create("Quá hạn xác nhận — nhắc lần 2", fullSet("EE18000653", "XL", "XL"), ago(18));
  await submit(late2, ago(18));
  await approve(late2, ago(16));
  await issue(late2, ago(14), "OM-DEMO-1104");
  console.log("7 nhắc lần 2", late2);

  // 8. Hoàn tất — đã nhận.
  const done = await create("Hoàn tất — đã xác nhận nhận hàng", fullSet("EE24001429", "L", "XL"), ago(12));
  await submit(done, ago(12));
  await approve(done, ago(10));
  await issue(done, ago(8), "OM-DEMO-1105");
  await receive(done, ago(4));
  console.log("8 hoàn tất", done);
  await seedOnboard2();
}

/** 10. Đổi size — P.HC đã gửi size mới, chờ thư ký nhận lại (thun M → L). Dùng Đỗ Xuân Đạt — Mai Anh để lại cho
 *  danh sách "Cần cấp đồng phục" (người duy nhất của Champarama thuộc diện mới vào). */
async function seedCase10() {
  const E = "EE22000890";
  const exDone = await create("Đổi size — P.HC đã gửi size mới", fullSet(E, "M", "M", 1), ago(20));
  await submit(exDone, ago(20));
  await approve(exDone, ago(18));
  await issue(exDone, ago(16), "OM-DEMO-1107");
  await receive(exDone, ago(12), true);
  const thun = await lineOf(exDone, E, "THUN_NAM");
  await req.requestSizeExchange(exDone, HONG_ID, [{ lineId: thun.id, toSizeId: items.get("THUN_NAM")!.sizes.get("L")!, reason: "[DEMO] Áo chật, xin size lớn hơn" }], { returnOmCode: "OM-DEMO-2202", returnShipDate: ymd(ago(0)) });
  const exRow = await prisma.uniformSizeExchange.findFirstOrThrow({ where: { requestLineId: thun.id, status: "REQUESTED" } });
  await req.resolveExchange(exRow.id, HC_ID, { action: "DONE", omCode: "OM-DEMO-1108", deliveryDate: new Date(`${ymd(ago(0))}T00:00:00Z`) });
  await prisma.uniformSizeExchange.update({ where: { id: exRow.id }, data: { requestedAt: ago(10), resolvedAt: ago(7), deliveryDate: new Date(`${ymd(ago(7))}T00:00:00Z`), returnShipDate: new Date(`${ymd(ago(10))}T00:00:00Z`) } });
  await stamp(exDone, ago(7));
  await backReceipt(exDone, ago(12));
  console.log("10 đổi size xong", exDone);
}

/** Sửa 20/11 chiều: bỏ dòng xin cấp thêm + Đạt khỏi ca 2, xoá ca 10 cũ (Mai Anh) kèm giao dịch kho, làm lại ca 10. */
async function fix1120() {
  const waiting = await prisma.uniformRequest.findFirstOrThrow({ where: { note: { startsWith: "[DEMO] Chờ P.HC chốt" } } });
  for (const key of [PA("EE26005001"), PA("EE22000890")]) {
    if (await prisma.uniformRequestLine.count({ where: { uniformRequestId: waiting.id, employeeKey: key } }))
      await cancel.cancelOrRequest(waiting.id, key, HONG_ID, "[DEMO] Bỏ khỏi bộ demo", false);
  }
  await prisma.uniformRequest.update({ where: { id: waiting.id }, data: { note: "[DEMO] Chờ P.HC chốt" } });
  const old = await prisma.uniformRequest.findFirst({ where: { note: "[DEMO] Đổi size — P.HC đã gửi size mới" }, include: { lines: true } });
  if (old && old.lines.some((l) => l.employeeKey === PA("EE26005010"))) {
    const lineIds = old.lines.map((l) => l.id);
    await prisma.uniformRequest.delete({ where: { id: old.id } }); // kéo theo dòng, đợt cấp, đổi size, nhận hàng, lịch sử
    const trx = await prisma.uniformStockTransaction.deleteMany({ where: { refType: "UNIFORM_ISSUE", refId: { in: lineIds } } });
    if (old.requestId) {
      await prisma.request.delete({ where: { id: old.requestId } }).catch((e) => console.log("  vỏ Request:", e.message));
    }
    console.log("xoá ca 10 cũ", old.code, "giao dịch kho", trx.count);
  }
  await seedCase10();
}

async function findOrCreate(note: string, lines: ReturnType<typeof line>[], at: Date) {
  const had = await prisma.uniformRequest.findFirst({ where: { note: `[DEMO] ${note}` } });
  return had?.id ?? (await create(note, lines, at));
}

async function seedOnboard2() {

  // 9. Đổi size — chờ P.HC (sơ mi L → XL, đã gửi áo cũ về).
  const exPending = await findOrCreate("Đổi size — chờ P.HC gửi size mới", fullSet("EE21000834", "L", "L"), ago(14));
  if ((await prisma.uniformRequest.findUniqueOrThrow({ where: { id: exPending } })).status === "DRAFT") {
    await submit(exPending, ago(14));
    await approve(exPending, ago(12));
    await issue(exPending, ago(10), "OM-DEMO-1106");
  }
  await receive(exPending, ago(2), true);
  const somi = await lineOf(exPending, "EE21000834", "SOMI_NAM");
  await req.requestSizeExchange(exPending, HONG_ID, [{ lineId: somi.id, toSizeId: items.get("SOMI_NAM")!.sizes.get("XL")!, reason: "[DEMO] Mặc thử bị chật vai" }], { returnOmCode: "OM-DEMO-2201", returnShipDate: ymd(ago(1)) });
  await prisma.uniformSizeExchange.updateMany({ where: { requestLineId: somi.id }, data: { requestedAt: ago(1) } });
  await stamp(exPending, ago(1));
  await backReceipt(exPending, ago(2));
  console.log("9 đổi size chờ", exPending);

  await seedCase10();

  // 11–12. Người nghỉ việc: trả kho (chờ P.HC nhận) + chuyển áo cho nhân viên khác.
  const son = await prisma.uniformRequestLine.findMany({ where: { employeeKey: PA("EE25001950"), status: "RECEIVED" }, include: { item: true } });
  if (son.length) {
    await hb.submitHandover(son[0].uniformRequestId, hong, {
      reason: "[DEMO] Nghỉ việc 20/08 — áo chưa mặc, trả về P.HC", unwornConfirmed: true,
      returnOmCode: "OM-DEMO-3301", returnShipDate: ymd(ago(1)),
      items: son.map((l) => ({ lineId: l.id, quantity: 1, action: "RETURN" as const })),
    });
    console.log("11 trả kho chờ P.HC", son[0].uniformRequestId);
  }
  const hieu = await prisma.uniformRequestLine.findMany({ where: { employeeKey: PA("EE26003462"), status: "RECEIVED" }, include: { item: true }, orderBy: { createdAt: "asc" } });
  const hieuShirt = hieu.find((l) => l.item.code === "SOMI_NAM");
  const hieuThun = hieu.find((l) => l.item.code === "THUN_NAM");
  if (hieuShirt) {
    await hb.submitHandover(hieuShirt.uniformRequestId, hong, {
      reason: "[DEMO] Người nghỉ việc để lại áo còn mới — chuyển cho nhân viên mới", unwornConfirmed: true,
      items: [{ lineId: hieuShirt.id, quantity: 1, action: "TRANSFER", toEmployeeKey: PA("EE22001040") }],
    });
    console.log("12 chuyển áo", hieuShirt.uniformRequestId);
  }
  if (hieuThun) {
    const r = await hb.submitHandover(hieuThun.uniformRequestId, hong, {
      reason: "[DEMO] Nghỉ việc — trả thun về P.HC", unwornConfirmed: true,
      returnOmCode: "OM-DEMO-3302", returnShipDate: ymd(ago(6)),
      items: [{ lineId: hieuThun.id, quantity: 1, action: "RETURN" }],
    });
    for (const id of r.returnRows) await hb.resolveHandback(id, HC_ID, { action: "DONE" });
    await prisma.uniformHandback.updateMany({ where: { id: { in: r.returnRows } }, data: { requestedAt: ago(6), resolvedAt: ago(3) } });
    console.log("13 trả kho đã nhận", hieuThun.uniformRequestId);
  }
}

// ─── Kế hoạch đồng phục khác ─────────────────────────────────────────────────
const U = {
  HONG: `SEC:${HONG_ID}`,
  COSMO: "SEC:cmuulpfrp000r9dkikye14i2i",
  HANTEX: "SEC:cmuulpgbc004z9dkijrn862fo",
  SUNHN: "SEC:cmuulpgc300579dkieihkjbtw",
  MARRIOTT: "SEC:cmv669v1k0087oprzevq343dh",
  GEO: "SEC:cmuulpgef005v9dkifq905ktk",
  FINOPS: "ORG:CTD_ORG-2026-00029",
};
const DELIVERY: Record<string, { name?: string; phone: string; province: string; ward: string; street: string }> = {
  [U.HONG]: { name: "Hồng", phone: "0905123456", province: "Tỉnh Khánh Hòa", ward: "Phường Nha Trang", street: "Văn phòng BCH dự án Champarama, Trần Phú" },
  [U.COSMO]: { phone: "0935222333", province: "Thành phố Đà Nẵng", ward: "Phường Hải Châu", street: "Lô A2 công trường Cosmo, đường Bạch Đằng" },
  [U.HANTEX]: { phone: "0909888777", province: "Thành phố Hồ Chí Minh", ward: "Phường Sài Gòn", street: "Công trường Hantex, 12 Tôn Đức Thắng" },
  [U.SUNHN]: { phone: "0912666555", province: "Tỉnh Ninh Bình", ward: "Phường Phủ Lý", street: "Ban chỉ huy dự án Sun Hà Nam" },
  [U.MARRIOTT]: { phone: "0988111222", province: "Thành phố Hà Nội", ward: "Phường Cầu Giấy", street: "Công trường Marriott" },
};

const SIZES_NAM = ["M", "L", "L", "XL", "M", "XXL", "L", "S"];
const SIZES_NU = ["S", "M", "S", "L"];

async function addFile(campaignId: string, kind: string, src: string, mime: string, unitId?: string) {
  const storedName = `demo-${campaignId.slice(-8)}-${kind.toLowerCase()}${unitId ? `-${unitId.slice(-6)}` : ""}${src.slice(src.lastIndexOf("."))}`;
  const fileName = kind === "SAMPLE" ? "Mau-ao.png" : kind === "RECEIPT" ? "Bien-ban-giao-nhan.jpg" : "Bang-size.png";
  await prisma.uniformCampaignFile.create({ data: { campaignId, kind, fileName, mimeType: mime, size: 50_000, storedName, uploadedById: HC_ID, unitId: unitId ?? null } });
  copies.push([src, storedName]);
}
const copies: [string, string][] = [];

async function unitsOf(campaignId: string) {
  const list = await prisma.uniformCampaignUnit.findMany({ where: { campaignId } });
  return new Map(list.map((u) => [u.key, u]));
}

/** Thư ký chọn size cho `share` phần người của đơn vị (1 = đủ). Một người không nhận; tuỳ chọn một người xin thêm. */
async function fill(campaignId: string, unitId: string, actor: UniformActor, share = 1, opts: { extra?: boolean; decline?: boolean } = {}) {
  const sheet = await camp.getUnitSheet(campaignId, unitId, actor) as unknown as { people: { employeeKey: string; gender: string | null }[] };
  const c = await prisma.uniformCampaign.findUniqueOrThrow({ where: { id: campaignId }, include: { items: { orderBy: { sortOrder: "asc" } } } });
  const people = sheet.people.slice(0, Math.ceil(sheet.people.length * share));
  const rows = people.map((p, i) => {
    if (opts.decline && i === 1) return { employeeKey: p.employeeKey, declined: "[DEMO] Đã có áo cùng mẫu từ dự án cũ" };
    const choices: Record<string, { form?: string; size?: string; extraQty?: number; extraReason?: string }> = {};
    for (const it of c.items) {
      if (it.sizeKind === "NONE") continue;
      const nu = p.gender === "NU" && (it.sizeKind === "SPLIT" || it.sizeKind === "FEMALE");
      const form = it.sizeKind === "UNISEX" ? "UNI" : nu ? "NU" : "NAM";
      const list = form === "NU" ? it.sizesNu : form === "UNI" ? it.sizesUni : it.sizesNam;
      const want = (nu ? SIZES_NU : SIZES_NAM)[i % (nu ? SIZES_NU.length : SIZES_NAM.length)];
      choices[it.id] = { form, size: list.includes(want) ? want : list[Math.min(1, list.length - 1)] };
      if (opts.extra && i === 0 && it.allowExtra) Object.assign(choices[it.id], { extraQty: 2, extraReason: "[DEMO] Làm ca ngày + ca đêm, xin thêm 1 áo để thay" });
    }
    return { employeeKey: p.employeeKey, choices };
  });
  for (let i = 0; i < rows.length; i += 12) await camp.saveUnitEntries(campaignId, unitId, rows.slice(i, i + 12), actor);
  return rows.length;
}
async function send(campaignId: string, unit: { id: string; key: string; secretaryUserId: string | null; secretaryName: string | null }) {
  const a = await actorOf(unit.secretaryUserId!);
  const d = DELIVERY[unit.key];
  await camp.submitUnit(campaignId, unit.id, a, { ...d, name: d.name ?? unit.secretaryName?.split(",")[0] ?? "Thư ký" });
}
async function fillSend(campaignId: string, unit: { id: string; key: string; secretaryUserId: string | null; secretaryName: string | null }, opts: { extra?: boolean; decline?: boolean } = {}) {
  await fill(campaignId, unit.id, await actorOf(unit.secretaryUserId!), 1, opts);
  await send(campaignId, unit);
}
async function approveAll(campaignId: string, unitId: string) {
  const pend = await prisma.uniformCampaignEntry.findMany({ where: { unitId, extraQty: { not: null }, declined: null } });
  await camp.approveUnit(campaignId, unitId, Object.fromEntries(pend.map((p) => [`${p.employeeKey}|${p.itemId}`, "APPROVED" as const])), hc);
}
async function newCampaign(name: string, note: string, deadline: Date, itemsIn: camp.CampaignInput["items"], unitKeys: string[], allowExternal = false) {
  return camp.createCampaign({ name: `[DEMO] ${name}`, note, deadline: ymd(deadline), includeSite: true, includeOffice: true, allowExternal, chartMode: "ONE", unitKeys, items: itemsIn } as camp.CampaignInput, hc);
}
/** Lùi các mốc thời gian của kế hoạch + nhật ký (nhật ký ghi lúc chạy ⇒ giãn đều từ `from` tới `to`). */
async function backdateCampaign(id: string, data: Record<string, Date | null>, from: Date, to: Date) {
  await prisma.uniformCampaign.update({ where: { id }, data: { ...data, createdAt: from } });
  const ev = await prisma.uniformCampaignEvent.findMany({ where: { campaignId: id }, orderBy: { createdAt: "asc" } });
  const step = ev.length > 1 ? (to.getTime() - from.getTime()) / (ev.length - 1) : 0;
  for (const [i, e] of ev.entries()) await prisma.uniformCampaignEvent.update({ where: { id: e.id }, data: { createdAt: new Date(from.getTime() + i * step) } });
}

async function seedCampaigns() {
  console.log("\n== KẾ HOẠCH ==");
  const IMG = process.env.DEMO_IMG_DIR!;

  // C1 — Nháp, chưa mở.
  const c1 = await newCampaign("Áo mưa bộ công trường 2027", "Áo mưa bộ cấp cho nhân sự công trường trước mùa mưa.", new Date(Date.now() + 21 * DAY),
    [{ name: "Áo mưa bộ", sizeKind: "UNISEX", sizesUni: ["M", "L", "XL", "XXL"] }], [U.COSMO, U.SUNHN, U.MARRIOTT]);
  await addFile(c1.id, "SAMPLE", `${IMG}/sample-thun.png`, "image/png");
  console.log("C1 nháp", c1.code);

  // C2 — Đang đăng ký, còn 3 ngày: đủ trạng thái đơn vị.
  const c2 = await newCampaign("Áo polo kỷ niệm 33 năm", "Mỗi người 1 áo polo + 1 nón. Chọn size theo bảng size đính kèm; ai cần thêm áo thì ghi lý do.", new Date(Date.now() + 3 * DAY),
    [{ name: "Áo polo kỷ niệm", sizeKind: "SPLIT", sizesNam: ["S", "M", "L", "XL", "XXL"], sizesNu: ["S", "M", "L", "XL"], allowExtra: true, maxExtra: 3 }, { name: "Nón kết", sizeKind: "NONE" }],
    [U.HONG, U.COSMO, U.HANTEX, U.SUNHN, U.MARRIOTT, U.GEO, U.FINOPS]);
  await addFile(c2.id, "SAMPLE", `${IMG}/sample-polo.png`, "image/png");
  await addFile(c2.id, "CHART", `${IMG}/chart.png`, "image/png");
  await camp.openCampaign(c2.id, hc);
  let u = await unitsOf(c2.id);
  await fillSend(c2.id, u.get(U.COSMO)!, { extra: true });                                   // Đã gửi, chờ chốt + xin thêm
  await fillSend(c2.id, u.get(U.SUNHN)!, { decline: true }); await approveAll(c2.id, u.get(U.SUNHN)!.id); // Đã chốt
  await fillSend(c2.id, u.get(U.HANTEX)!);
  await camp.returnUnit(c2.id, u.get(U.HANTEX)!.id, "[DEMO] Thiếu 1 người mới vào tuần này — bổ sung rồi gửi lại", hc); // Bị trả lại
  await fillSend(c2.id, u.get(U.HONG)!);
  await camp.returnUnit(c2.id, u.get(U.HONG)!.id, "[DEMO] Kiểm tra lại size anh Nguyễn Văn Hòa (đăng ký S nhưng áo onboard là XL)", hc); // Thư ký demo thấy bị trả lại
  await fill(c2.id, u.get(U.MARRIOTT)!.id, await actorOf(u.get(U.MARRIOTT)!.secretaryUserId!), 0.5); // Đang nhập
  // GEO: chưa làm; FINANCE OPERATIONS: chưa có thư ký.
  await backdateCampaign(c2.id, { openedAt: ago(6) }, ago(7), ago(0, 8));
  console.log("C2 đang đăng ký", c2.code);

  // C3 — Đã khoá sổ + đặt NCC, chờ hàng về.
  const c3 = await newCampaign("Áo khoác gió mùa đông", "Áo khoác gió cho công trường phía Bắc và miền Trung.", new Date(Date.now() + 1 * DAY),
    [{ name: "Áo khoác gió", sizeKind: "SPLIT", sizesNam: ["M", "L", "XL", "XXL"], sizesNu: ["S", "M", "L"] }], [U.HONG, U.COSMO, U.HANTEX]);
  await addFile(c3.id, "SAMPLE", `${IMG}/sample-khoac.png`, "image/png");
  await addFile(c3.id, "CHART", `${IMG}/chart.png`, "image/png");
  await camp.openCampaign(c3.id, hc);
  u = await unitsOf(c3.id);
  await fillSend(c3.id, u.get(U.HONG)!); await approveAll(c3.id, u.get(U.HONG)!.id);
  await fillSend(c3.id, u.get(U.COSMO)!); await approveAll(c3.id, u.get(U.COSMO)!.id);
  await camp.closeCampaign(c3.id, false, hc);                                                // Hantex ⇒ Không gửi kịp
  const k3 = await prisma.uniformCampaignItem.findFirstOrThrow({ where: { campaignId: c3.id } });
  await camp.saveReserves(c3.id, [{ itemId: k3.id, form: "NAM", size: "L", qty: 5 }, { itemId: k3.id, form: "NAM", size: "XL", qty: 3 }, { itemId: k3.id, form: "NU", size: "M", qty: 2 }], hc);
  await camp.markOrdered(c3.id, { supplierName: "[DEMO] Công ty May Thời Trang Phương Nam", poNumber: "PO-DEMO-2611", etaDate: ymd(new Date(Date.now() + 10 * DAY)) }, hc);
  await backdateCampaign(c3.id, { deadline: new Date(`${ymd(ago(6))}T00:00:00Z`), openedAt: ago(20), closedAt: ago(5), orderedAt: ago(3) }, ago(21), ago(3));
  console.log("C3 đã đặt NCC", c3.code);

  // C4 — Đã gửi hàng: chờ nhận / đã nhận có biên bản / báo vấn đề.
  const c4 = await newCampaign("Áo thun Ngày hội an toàn 2026", "Áo thun mặc trong Ngày hội an toàn lao động toàn công ty.", new Date(Date.now() + 1 * DAY),
    [{ name: "Áo thun an toàn", sizeKind: "UNISEX", sizesUni: ["S", "M", "L", "XL", "XXL"] }], [U.HONG, U.COSMO, U.SUNHN]);
  await addFile(c4.id, "SAMPLE", `${IMG}/sample-thun.png`, "image/png");
  await addFile(c4.id, "CHART", `${IMG}/chart.png`, "image/png");
  await camp.openCampaign(c4.id, hc);
  u = await unitsOf(c4.id);
  for (const k of [U.HONG, U.COSMO, U.SUNHN]) { await fillSend(c4.id, u.get(k)!); await approveAll(c4.id, u.get(k)!.id); }
  await camp.closeCampaign(c4.id, false, hc);
  await camp.markOrdered(c4.id, { supplierName: "[DEMO] Công ty In Áo Đất Việt", poNumber: "PO-DEMO-2610" }, hc);
  const entries = await prisma.uniformCampaignEntry.findMany({ where: { campaignId: c4.id, declined: null } });
  const tally = new Map<string, number>();
  for (const e of entries) { const k = `${e.itemId}|${e.form ?? ""}|${e.size ?? ""}`; tally.set(k, (tally.get(k) ?? 0) + 1); }
  await stock.receiveFromSupplier(c4.id, [...tally].map(([k, n]) => { const [itemId, form, size] = k.split("|"); return { itemId, form, size, qty: n + 3 }; }), "PGH-DEMO-0915", hc);
  await stock.shipUnit(c4.id, u.get(U.COSMO)!.id, "OM-DEMO-0412", hc);
  await stock.shipUnit(c4.id, u.get(U.SUNHN)!.id, "OM-DEMO-0413", hc);
  await stock.shipUnit(c4.id, u.get(U.HONG)!.id, "OM-DEMO-0414", hc);
  // Cosmo: đã nhận đủ, có ảnh biên bản.
  await addFile(c4.id, "RECEIPT", `${IMG}/receipt.jpg`, "image/jpeg", u.get(U.COSMO)!.id);
  await stock.confirmShipment(c4.id, u.get(U.COSMO)!.id, [], await actorOf(u.get(U.COSMO)!.secretaryUserId!));
  // Sun Hà Nam: đã nhận, báo 1 sai size + 1 thiếu áo.
  await addFile(c4.id, "RECEIPT", `${IMG}/receipt.jpg`, "image/jpeg", u.get(U.SUNHN)!.id);
  const sunA = await actorOf(u.get(U.SUNHN)!.secretaryUserId!);
  await stock.confirmShipment(c4.id, u.get(U.SUNHN)!.id, [], sunA);
  const sunE = await prisma.uniformCampaignEntry.findMany({ where: { unitId: u.get(U.SUNHN)!.id, declined: null }, orderBy: { employeeName: "asc" } });
  await stock.confirmShipment(c4.id, u.get(U.SUNHN)!.id, [
    { employeeKey: sunE[0].employeeKey, itemId: sunE[0].itemId, kind: "SIZE", size: sunE[0].size === "XL" ? "XXL" : "XL" },
    { employeeKey: sunE[1].employeeKey, itemId: sunE[1].itemId, kind: "SHORT" },
  ], sunA);
  await backdateCampaign(c4.id, { deadline: new Date(`${ymd(ago(25))}T00:00:00Z`), openedAt: ago(40), closedAt: ago(24), orderedAt: ago(22), receivedAt: ago(8) }, ago(41), ago(1));
  await prisma.uniformCampaignUnit.updateMany({ where: { campaignId: c4.id }, data: { shippedAt: ago(2) } });
  await prisma.uniformCampaignUnit.updateMany({ where: { campaignId: c4.id, shipStatus: { not: "SENT" } }, data: { receivedAt: ago(1) } });
  console.log("C4 đã gửi hàng", c4.code);
}

async function main() {
  const url = process.env.DATABASE_URL ?? "";
  if (!/@(localhost|127\.0\.0\.1)[:/]/.test(url)) throw new Error("Chỉ chạy trên DB local");
  if (!process.env.DEMO_IMG_DIR) throw new Error("Thiếu DEMO_IMG_DIR (thư mục ảnh demo)");
  hc = await actorOf(HC_ID);
  hong = await actorOf(HONG_ID);
  await loadItems();
  const only = process.argv[2];
  if (!only || only === "onboard") await seedOnboard();
  if (only === "onboard2") await seedOnboard2();
  if (only === "fix-1120") await fix1120();
  if (!only || only === "campaign") await seedCampaigns();
  console.log("\nCOPY", JSON.stringify(copies));
}

main().catch((e) => { console.error("LỖI:", e?.message ?? e); process.exitCode = 1; }).finally(() => prisma.$disconnect());
